import { Router } from 'express';
import type { Response } from 'express';
import type { Prisma } from '@prisma/client';
import bcrypt from 'bcryptjs';
import crypto from 'crypto';
import { OAuth2Client } from 'google-auth-library';
import { prisma } from '../lib/prisma.js';
import { signUserToken } from '../utils/jwt.js';
import { setAuthCookie, clearAuthCookie } from '../utils/authCookie.js';
import { logAudit } from '../middleware/auditLog.js';
import { authLimiter } from '../middleware/authLimiter.js';
import { auth } from '../middleware/auth.js';
import { sha256 } from '../utils/hashing.js';
import { nanoid } from 'nanoid';
import { AppError } from '../middleware/errorHandler.js';
import {
  RESET_LINK_LIFETIME_HOURS,
  sendPasswordResetEmail,
  sendVerificationEmail,
} from '../lib/email.js';
import { isProTrialActive, issueVerificationToken } from '../lib/trialConfirmSwitch.js';
import { grantOneTimeTrial } from '../lib/oneTimeTrial.js';
import { isEligibleForTrialEndedNotice, notifyExpiredTrialForUser } from '../lib/trialExpiryNotice.js';
import { logError } from '../lib/logger.js';
import { trackActivationEvent } from '../lib/jms-events.js';
import { deleteStoredUploads } from '../utils/fileCleanup.js';
import {
  claimUnverifiedAccount,
  resetPasswordWithToken,
  VerificationTokenAlreadyUsedError,
} from '../lib/accountClaim.js';
import { answerAccessReview, getAccessReview, reviewAccess } from '../lib/accessHold.js';
import { deviceSummary } from '../utils/deviceSummary.js';
import { releaseUnusedSeats } from '../utils/seats.js';
import { ENTITLED_SUBSCRIPTION_STATUSES } from '../lib/subscriptionStatus.js';
import { isStripeSubscriptionId } from '../lib/stripeIds.js';
import { z } from 'zod';

const BCRYPT_ROUNDS = 12;

// Email addresses accepted on signup and profile change. `.email()` gives the
// syntactic check; the refinement rejects any character outside printable
// ASCII so that a zero-width space (or NUL, or NBSP) cannot smuggle a `.edu`
// suffix past the academic-domain check used for the Student plan.
const PRINTABLE_ASCII = /^[\x21-\x7e]+$/;
const emailSchema = z
  .string()
  .trim()
  .max(254)
  .email()
  .refine((value) => PRINTABLE_ASCII.test(value));

function isValidEmailAddress(value: unknown): value is string {
  return typeof value === 'string' && emailSchema.safeParse(value).success;
}
const GOOGLE_CLIENT_ID = process.env.GOOGLE_CLIENT_ID || '';

// New email/Google signups get 14 days of Pro features. The trial is in-app
// (no Stripe customer needed up front) — auth middleware reads trialEndsAt
// and treats users as 'pro' until the date elapses, then they fall back to
// free-tier limits unless they've upgraded.
const TRIAL_LENGTH_DAYS = 14;
function trialEndDate(): Date {
  return new Date(Date.now() + TRIAL_LENGTH_DAYS * 24 * 60 * 60 * 1000);
}

// Mint the backwards-compatibility access code for a new account.
//
// MUST be called BEFORE opening the signup transaction, never inside it.
// bcrypt at 12 rounds is ~250ms of CPU on a libuv worker thread, and the pool
// has 4 threads by default. Twenty concurrent signups therefore queue this hash
// for many seconds each — and when the call sat between `tx.user.create` and
// `tx.dashboardAccess.create` it burned that wait with the interactive
// transaction already open. Measured against the local Postgres: 20 parallel
// signups with the hash inside the transaction gave 20/20
// `P2028 Transaction already closed ... timeout for this transaction was
// 5000 ms, however 5093 ms passed`, which errorHandler renders as HTTP 500.
// With the identical workload hashed first and the transaction reduced to two
// inserts: 20/20 succeeded, and 50/50 succeeded.
async function mintAccessCodeCredential(): Promise<{ sha256Index: string; bcryptHash: string }> {
  const accessCode = `USR-${nanoid(12)}`;
  return {
    sha256Index: sha256(accessCode),
    bcryptHash: await bcrypt.hash(accessCode, BCRYPT_ROUNDS),
  };
}

// Decide the plan to hold a user on at sign-in.
//
// Downgrade only on POSITIVE evidence that a subscription has lapsed — a
// Subscription row that exists and is not entitled (lib/subscriptionStatus.ts:
// active, trialing, or past_due while Stripe retries the card). The previous rule
// ("no active subscription => free") also downgraded accounts that have NO
// Subscription row at all, which is every plan granted out of band: comped
// accounts, institutional licences, anything set by hand. Those were silently
// rewritten to free on the owner's next sign-in with nothing recorded.
// Genuine lapses are already handled where the evidence lives — the Stripe
// webhooks in billingRoutes.ts and the stripeReconciliation job both write the
// downgrade — so this path only ever needs to catch a webhook that was missed,
// and for that the row is present with a terminal status.
function planAfterSubscriptionCheck(
  user: { plan: string; legacyPricing: boolean },
  subscription: { status: string } | null,
): string {
  if (user.legacyPricing) return user.plan;
  const lapsed = subscription !== null && !ENTITLED_SUBSCRIPTION_STATUSES.has(subscription.status);
  return lapsed ? 'free' : user.plan;
}

// Persist a sign-in plan change, and record WHY. A plan change the user did not
// ask for and cannot see is the thing that made this hard to diagnose in
// production, so it leaves an audit row like every other account-level event.
async function persistPlanChange(
  user: { id: string; plan: string },
  nextPlan: string,
  subscription: { status: string } | null,
  ctx: { ip: string; path: string; method?: string },
): Promise<void> {
  if (nextPlan === user.plan) return;
  await prisma.user.update({ where: { id: user.id }, data: { plan: nextPlan } });
  logAudit({
    action: 'auth.plan_downgraded',
    resource: 'user',
    actorType: 'system',
    actorId: user.id,
    ip: ctx.ip,
    method: ctx.method ?? 'POST',
    path: ctx.path,
    meta: JSON.stringify({
      from: user.plan,
      to: nextPlan,
      subscriptionStatus: subscription?.status ?? null,
      reason: 'subscription_not_active_at_login',
    }),
  });
}

export const userAuthRoutes = Router();

// POST /api/auth/signup — email/password registration
userAuthRoutes.post('/auth/signup', authLimiter, async (req, res, next) => {
  try {
    const { email, password, name, marketingConsent } = req.body;

    if (!isValidEmailAddress(email)) {
      return res.status(400).json({ success: false, error: 'Valid email is required' });
    }
    if (!password || typeof password !== 'string' || password.length < 12) {
      return res.status(400).json({ success: false, error: 'Password must be at least 12 characters' });
    }
    if (!name || typeof name !== 'string' || name.trim().length < 1 || name.length > 100) {
      return res.status(400).json({ success: false, error: 'Name is required (1-100 characters)' });
    }

    const normalizedEmail = email.toLowerCase().trim();

    // Check for existing user without disclosing whether the address is registered.
    // Run a dummy hash so response timing matches new-account creation.
    const existing = await prisma.user.findUnique({ where: { email: normalizedEmail } });
    if (existing) {
      await bcrypt.hash(password, BCRYPT_ROUNDS);
      return res.status(400).json({
        success: false,
        error: 'Could not create account. If you already have an account, sign in or reset your password.',
      });
    }

    // Both bcrypt hashes are computed here, before the transaction opens, and
    // concurrently with each other — see mintAccessCodeCredential for the
    // measurement behind that.
    const [passwordHash, accessCredential] = await Promise.all([
      bcrypt.hash(password, BCRYPT_ROUNDS),
      mintAccessCodeCredential(),
    ]);
    const initialEmailOptIn = marketingConsent === true;
    const {
      token: verifyToken,
      dbHash: verifyTokenHash,
      expiresAt: verifyExpiry,
    } = issueVerificationToken({ email: normalizedEmail });

    // Create the account, verification state, consent record and linked
    // DashboardAccess together so registration cannot persist only a subset.
    const result = await prisma.$transaction(async (tx: Prisma.TransactionClient) => {
      const user = await tx.user.create({
        data: {
          email: normalizedEmail,
          passwordHash,
          name: name.trim(),
          plan: 'free',
          trialEndsAt: trialEndDate(),
          verificationTokenHash: verifyTokenHash,
          verificationTokenExpiry: verifyExpiry,
          signupDevice: deviceSummary(req.headers['user-agent']),
          emailPreference: {
            create: {
              unsubscribeToken: crypto.randomBytes(24).toString('hex'),
              lifecycle: initialEmailOptIn,
              productUpdates: initialEmailOptIn,
              trainingTips: initialEmailOptIn,
              inactivityNudges: initialEmailOptIn,
              unsubscribedAt: initialEmailOptIn ? null : new Date(),
            },
          },
        },
      });

      // Create a DashboardAccess for backward compat with existing canvas routes
      await tx.dashboardAccess.create({
        data: {
          accessCode: accessCredential.sha256Index,
          accessCodeHash: accessCredential.bcryptHash,
          name: name.trim(),
          role: 'researcher',
          expiresAt: new Date('2099-12-31'),
          userId: user.id,
        },
      });

      return user;
    });

    // Send verification email. Token + email go in the URL fragment (#) so
    // they're stripped from browser Referer headers, server access logs, and
    // any analytics that capture URLs. Frontend reads from window.location.hash.
    const appUrl = process.env.APP_URL || 'http://localhost:5174';
    const verifyUrl = `${appUrl}/verify-email#token=${verifyToken}&email=${encodeURIComponent(normalizedEmail)}`;
    await sendVerificationEmail(normalizedEmail, verifyUrl);

    const jwt = signUserToken(result.id, result.role, result.plan);

    const rawIp = req.ip || req.socket.remoteAddress || 'unknown';
    logAudit({
      action: 'auth.signup',
      resource: 'user',
      actorType: 'user',
      actorId: result.id,
      ip: sha256(rawIp),
      method: 'POST',
      path: '/api/auth/signup',
    });
    void trackActivationEvent('sign_up', result.email, { method: 'email', user_id: result.id });

    setAuthCookie(res, jwt);
    res.status(201).json({
      success: true,
      data: {
        user: {
          id: result.id,
          email: result.email,
          name: result.name,
          role: result.role,
          plan: result.plan,
          emailVerified: result.emailVerified,
        },
      },
    });
  } catch (err) {
    next(err);
  }
});

// POST /api/auth/email-login — email/password login
userAuthRoutes.post('/auth/email-login', authLimiter, async (req, res, next) => {
  try {
    const { email, password } = req.body;

    if (!email || typeof email !== 'string') {
      return res.status(400).json({ success: false, error: 'Email is required' });
    }
    if (!password || typeof password !== 'string') {
      return res.status(400).json({ success: false, error: 'Password is required' });
    }

    const normalizedEmail = email.toLowerCase().trim();
    const rawIp = req.ip || req.socket.remoteAddress || 'unknown';
    const hashedIp = sha256(rawIp);

    const user = await prisma.user.findUnique({ where: { email: normalizedEmail } });
    if (!user) {
      logAudit({
        action: 'auth.failed',
        resource: 'user',
        actorType: 'anonymous',
        ip: hashedIp,
        method: 'POST',
        path: '/api/auth/email-login',
        meta: JSON.stringify({ reason: 'unknown_email' }),
      });
      return res.status(401).json({ success: false, error: 'Invalid email or password' });
    }

    const valid = await bcrypt.compare(password, user.passwordHash);
    if (!valid) {
      logAudit({
        action: 'auth.failed',
        resource: 'user',
        actorType: 'anonymous',
        actorId: user.id,
        ip: hashedIp,
        method: 'POST',
        path: '/api/auth/email-login',
        meta: JSON.stringify({ reason: 'invalid_password' }),
      });
      return res.status(401).json({ success: false, error: 'Invalid email or password' });
    }

    // Refresh plan from subscription status
    const subscription = await prisma.subscription.findUnique({ where: { userId: user.id } });
    const currentPlan = planAfterSubscriptionCheck(user, subscription);
    await persistPlanChange(user, currentPlan, subscription, {
      ip: hashedIp,
      path: '/api/auth/email-login',
    });
    await grantOneTimeTrial(user.id);

    const jwt = signUserToken(user.id, user.role, currentPlan);
    // The password may have been changed while it was being checked. This
    // writes nothing new, but waits for a change in progress and then misses.
    const unchanged = await prisma.user.updateMany({
      where: { id: user.id, passwordHash: user.passwordHash },
      data: { passwordHash: user.passwordHash },
    });
    if (unchanged.count !== 1) {
      return res.status(401).json({ success: false, error: 'Invalid email or password' });
    }

    logAudit({
      action: 'auth.login',
      resource: 'user',
      actorType: 'user',
      actorId: user.id,
      ip: hashedIp,
      method: 'POST',
      path: '/api/auth/email-login',
    });

    setAuthCookie(res, jwt);
    res.json({
      success: true,
      data: {
        user: {
          id: user.id,
          email: user.email,
          name: user.name,
          role: user.role,
          plan: currentPlan,
          emailVerified: user.emailVerified,
        },
      },
    });
  } catch (err) {
    next(err);
  }
});

// POST /api/auth/google — Google OAuth login/signup
userAuthRoutes.post('/auth/google', authLimiter, async (req, res, next) => {
  try {
    const { credential } = req.body;
    if (!credential || typeof credential !== 'string') {
      return res.status(400).json({ success: false, error: 'Google credential is required' });
    }
    if (!GOOGLE_CLIENT_ID) {
      return res.status(500).json({ success: false, error: 'Google OAuth is not configured' });
    }

    const client = new OAuth2Client(GOOGLE_CLIENT_ID);
    let payload;
    try {
      const ticket = await client.verifyIdToken({
        idToken: credential,
        audience: GOOGLE_CLIENT_ID,
      });
      payload = ticket.getPayload();
    } catch {
      return res.status(401).json({ success: false, error: 'Invalid Google credential' });
    }

    if (!payload || !payload.email) {
      return res.status(401).json({ success: false, error: 'Unable to extract email from Google token' });
    }

    if (payload.email_verified !== true) {
      return res.status(401).json({ success: false, error: 'Google account email is not verified' });
    }

    const { email, name: googleName, sub: googleId } = payload;
    const normalizedEmail = email.toLowerCase().trim();
    const rawIp = req.ip || req.socket.remoteAddress || 'unknown';
    const hashedIp = sha256(rawIp);

    let user = await prisma.user.findUnique({ where: { email: normalizedEmail } });
    let accountSecured = false;

    if (!user) {
      // Hashed before the transaction opens for the same reason as /auth/signup.
      const accessCredential = await mintAccessCodeCredential();
      // Create new user via Google OAuth
      user = await prisma.$transaction(async (tx: Prisma.TransactionClient) => {
        const newUser = await tx.user.create({
          data: {
            email: normalizedEmail,
            passwordHash: '',
            name: googleName || normalizedEmail.split('@')[0],
            plan: 'free',
            trialEndsAt: trialEndDate(),
            emailVerified: true,
            emailPreference: {
              create: {
                unsubscribeToken: crypto.randomBytes(24).toString('hex'),
                unsubscribedAt: new Date(),
              },
            },
          },
        });

        // Create a DashboardAccess for backward compat with existing canvas routes
        await tx.dashboardAccess.create({
          data: {
            accessCode: accessCredential.sha256Index,
            accessCodeHash: accessCredential.bcryptHash,
            name: googleName || normalizedEmail.split('@')[0],
            role: 'researcher',
            expiresAt: new Date('2099-12-31'),
            userId: newUser.id,
          },
        });

        return newUser;
      });
      logAudit({
        action: 'auth.signup',
        resource: 'user',
        actorType: 'user',
        actorId: user!.id,
        ip: hashedIp,
        method: 'POST',
        path: '/api/auth/google',
        meta: JSON.stringify({ provider: 'google', googleId }),
      });
      void trackActivationEvent('sign_up', user!.email, { method: 'google', user_id: user!.id });
    } else {
      if (!user.emailVerified) {
        // Google has just proven this person owns the address; whoever set the
        // password never did. Keep the research, revoke every credential, and
        // pause other people's access until the owner says whether they set the
        // workspace up (/auth/me carries the question). See lib/accountClaim.ts.
        const preference = await prisma.emailPreference.findUnique({ where: { userId: user.id } });
        const freshAccessCode = await mintAccessCodeCredential();
        const claim = await claimUnverifiedAccount(user, freshAccessCode, preference?.lifecycle ? new Date() : null);
        user = claim.user;
        accountSecured = true;
        logAudit({
          action: 'auth.unverified_account_claimed',
          resource: 'user',
          actorType: 'user',
          actorId: user.id,
          ip: hashedIp,
          method: 'POST',
          path: '/api/auth/google',
          meta: JSON.stringify({ provider: 'google', ...claim.result }),
        });
      }
      logAudit({
        action: 'auth.login',
        resource: 'user',
        actorType: 'user',
        actorId: user.id,
        ip: hashedIp,
        method: 'POST',
        path: '/api/auth/google',
        meta: JSON.stringify({ provider: 'google' }),
      });
    }

    // user is guaranteed non-null (either found or created in transaction above)
    user = user!;
    // Refresh plan from subscription status
    const subscription = await prisma.subscription.findUnique({ where: { userId: user.id } });
    const currentPlan = planAfterSubscriptionCheck(user, subscription);
    await persistPlanChange(user, currentPlan, subscription, { ip: hashedIp, path: '/api/auth/google' });

    const jwt = signUserToken(user.id, user.role, currentPlan);

    setAuthCookie(res, jwt);
    res.json({
      success: true,
      data: {
        user: {
          id: user.id,
          email: user.email,
          name: user.name,
          role: user.role,
          plan: currentPlan,
          emailVerified: user.emailVerified,
        },
        ...(accountSecured ? { accountSecured: true } : {}),
      },
    });
  } catch (err) {
    next(err);
  }
});

// POST /api/auth/forgot-password — initiate password reset
userAuthRoutes.post('/auth/forgot-password', authLimiter, async (req, res, next) => {
  const responseStart = Date.now();
  try {
    const { email } = req.body;
    if (!email || typeof email !== 'string') {
      return res.status(400).json({ success: false, error: 'Email is required' });
    }

    const normalizedEmail = email.toLowerCase().trim();
    const user = await prisma.user.findUnique({ where: { email: normalizedEmail } });

    if (user) {
      // Generate a reset token (stored hashed, sent plain). Any prior unused
      // token is overwritten here — reissuing a reset invalidates older ones
      // so an attacker who captured an earlier link can't reuse it.
      const resetToken = crypto.randomBytes(32).toString('hex');
      const resetTokenHash = sha256(resetToken);
      const resetExpiry = new Date(Date.now() + RESET_LINK_LIFETIME_HOURS * 60 * 60 * 1000); // 1 hour

      await prisma.user.update({
        where: { id: user.id },
        data: { resetTokenHash, resetTokenExpiry: resetExpiry },
      });

      // Token + email go in the URL fragment so they're stripped from Referer
      // and server logs (frontend reads from window.location.hash).
      const appUrl = process.env.APP_URL || 'http://localhost:5174';
      const resetUrl = `${appUrl}/reset-password#token=${resetToken}&email=${encodeURIComponent(normalizedEmail)}`;

      await sendPasswordResetEmail(normalizedEmail, resetUrl);
    }

    // Equalize timing so observers can't distinguish the "user exists" branch
    // (DB update + email send) from the "user does not exist" branch by
    // measuring response latency. 400ms is longer than either branch takes.
    const elapsed = Date.now() - responseStart;
    const targetMs = 400;
    if (elapsed < targetMs) {
      await new Promise((resolve) => setTimeout(resolve, targetMs - elapsed));
    }

    res.json({ success: true, message: 'If an account exists, a reset link has been sent' });
  } catch (err) {
    next(err);
  }
});

// POST /api/auth/reset-password — complete password reset
userAuthRoutes.post('/auth/reset-password', authLimiter, async (req, res, next) => {
  try {
    const { email, token, newPassword } = req.body;

    if (!email || !token || !newPassword) {
      return res.status(400).json({ success: false, error: 'Email, token, and new password are required' });
    }
    if (typeof newPassword !== 'string' || newPassword.length < 12) {
      return res.status(400).json({ success: false, error: 'Password must be at least 12 characters' });
    }

    const normalizedEmail = email.toLowerCase().trim();
    const user = await prisma.user.findUnique({ where: { email: normalizedEmail } });
    if (!user) {
      return res.status(400).json({ success: false, error: 'Invalid reset request' });
    }

    const tokenHash = sha256(token);
    let tokenValid = false;
    try {
      if (user.resetTokenHash) {
        tokenValid = crypto.timingSafeEqual(Buffer.from(user.resetTokenHash), Buffer.from(tokenHash));
      }
    } catch {
      tokenValid = false;
    }
    if (!tokenValid || !user.resetTokenExpiry || user.resetTokenExpiry < new Date()) {
      return res.status(400).json({ success: false, error: 'Invalid or expired reset token' });
    }

    const passwordHash = await bcrypt.hash(newPassword, BCRYPT_ROUNDS);

    let accessPaused: boolean;
    try {
      ({ accessPaused } = await resetPasswordWithToken(user, tokenHash, passwordHash));
    } catch (error) {
      if (error instanceof VerificationTokenAlreadyUsedError) {
        return res.status(400).json({ success: false, error: 'Invalid or expired reset token' });
      }
      throw error;
    }
    if (!user.emailVerified) {
      logAudit({
        action: 'auth.unverified_account_claimed',
        resource: 'user',
        actorType: 'user',
        actorId: user.id,
        ip: sha256(req.ip || req.socket.remoteAddress || 'unknown'),
        method: 'POST',
        path: '/api/auth/reset-password',
        meta: JSON.stringify({ provider: 'password_reset', accessPaused }),
      });
    }
    if (accessPaused) {
      // One question before they carry on, so sign them in to answer it.
      setAuthCookie(res, signUserToken(user.id, user.role, user.plan));
      return res.json({
        success: true,
        message: 'Password has been reset successfully',
        data: {
          accessReview: await getAccessReview(user.id),
          user: {
            id: user.id,
            email: user.email,
            name: user.name,
            role: user.role,
            plan: user.plan,
            emailVerified: true,
          },
        },
      });
    }

    // Clear the cookie on the response so the legitimate user's current
    // browser session is also logged out; they'll re-authenticate with the
    // new password.
    clearAuthCookie(res);

    res.json({ success: true, message: 'Password has been reset successfully' });
  } catch (err) {
    next(err);
  }
});

// POST /api/auth/access-review — the answer to "Did you set up this workspace?"
userAuthRoutes.post('/auth/access-review', auth, async (req, res, next) => {
  try {
    const userId = req.userId;
    if (!userId) throw new AppError('Email account required', 403);
    const { answer } = req.body ?? {};
    if (answer !== 'yes' && answer !== 'no') {
      return res.status(400).json({ success: false, error: 'Please choose yes or no.' });
    }
    const recorded = await answerAccessReview(userId, answer);
    if (recorded) {
      if (answer === 'no') void releaseUnusedSeats(userId);
      logAudit({
        action: `auth.access_review_${answer}`,
        resource: 'user',
        actorType: 'user',
        actorId: userId,
        ip: sha256(req.ip || req.socket.remoteAddress || 'unknown'),
        method: 'POST',
        path: '/api/auth/access-review',
      });
    }
    res.json({ success: true });
  } catch (err) {
    next(err);
  }
});

// POST /api/auth/verify-email (+ /details) live in emailVerificationRoutes.ts:
// a verification link asks "did you create this account?" before it acts.

// POST /api/auth/resend-verification — resend verification email
userAuthRoutes.post('/auth/resend-verification', auth, async (req, res, next) => {
  try {
    const userId = req.userId;
    if (!userId) throw new AppError('Email account required', 403);

    const user = await prisma.user.findUnique({ where: { id: userId } });
    if (!user) throw new AppError('User not found', 404);

    if (user.emailVerified) {
      return res.json({ success: true, message: 'Email is already verified' });
    }

    // Generate new verification token (when QC_TRIAL_CONFIRM_ENABLED=1 this
    // preserves the user's v2 epoch so earlier unexpired links keep working).
    const {
      token: verifyToken,
      dbHash: verifyTokenHash,
      expiresAt: verifyExpiry,
    } = issueVerificationToken({
      email: user.email,
      existingDbHash: user.verificationTokenHash,
      existingExpiry: user.verificationTokenExpiry,
    });

    await prisma.user.update({
      where: { id: user.id },
      data: { verificationTokenHash: verifyTokenHash, verificationTokenExpiry: verifyExpiry },
    });

    // Token + email in URL fragment (see signup handler for rationale).
    const appUrl = process.env.APP_URL || 'http://localhost:5174';
    const verifyUrl = `${appUrl}/verify-email#token=${verifyToken}&email=${encodeURIComponent(user.email)}`;
    await sendVerificationEmail(user.email, verifyUrl);

    res.json({ success: true, message: 'Verification email sent' });
  } catch (err) {
    next(err);
  }
});

// POST /api/auth/logout — clear the jwt cookie. Idempotent; doesn't require
// a valid session (so clients can safely call it on 401s / expired sessions).
userAuthRoutes.post('/auth/logout', (_req, res) => {
  clearAuthCookie(res);
  res.json({ success: true });
});

// GET /api/auth/me — current user profile + usage
userAuthRoutes.get('/auth/me', auth, async (req, res, next) => {
  try {
    const userId = req.userId;
    const dashboardAccessId = req.dashboardAccessId;

    // Email-authenticated user
    if (userId) {
      const user = await prisma.user.findUnique({
        where: { id: userId },
        include: { subscription: true },
      });
      if (!user) throw new AppError('User not found', 404);

      // Validate plan matches subscription status (auto-downgrade if expired/canceled).
      // Same positive-evidence rule as sign-in: an account with no Subscription
      // row at all keeps its plan. Reading /account must never be what silently
      // strips a comped or institutionally licensed user of their tier.
      const validPlan = planAfterSubscriptionCheck(user, user.subscription);
      await persistPlanChange(user, validPlan, user.subscription, {
        ip: sha256(req.ip || req.socket.remoteAddress || 'unknown'),
        path: '/api/auth/me',
        method: 'GET',
      });
      user.plan = validPlan;
      const grantedTrialEndsAt = await grantOneTimeTrial(user.id);
      if (grantedTrialEndsAt) user.trialEndsAt = grantedTrialEndsAt;

      // Count resources for usage.
      //
      // LIVE resources only. Trashed canvases are hidden from GET /canvas and
      // no longer consume a plan slot (see checkCanvasLimit), so counting them
      // here would make the account page contradict the cap the server is
      // actually enforcing.
      const owned = { OR: [{ userId }, ...(dashboardAccessId ? [{ dashboardAccessId }] : [])] };
      const inLiveCanvas = { canvas: { ...owned, deletedAt: null } };
      const [canvasCount, totalTranscripts, totalCodes, totalShares, legacyCanvasCount] = await Promise.all([
        prisma.codingCanvas.count({ where: { ...owned, deletedAt: null } }),
        prisma.canvasTranscript.count({ where: inLiveCanvas }),
        prisma.canvasQuestion.count({ where: inLiveCanvas }),
        prisma.canvasShare.count({ where: inLiveCanvas }),
        // Canvases owned only through the legacy access code. Deleting the
        // account does not cascade these, so the delete dialog must say so and
        // let the user choose.
        // NO `deletedAt` filter. Deletion acts on every legacy canvas including
        // trashed ones, so this count - which is the number the delete dialog
        // shows the user - has to describe the same set. When it filtered to
        // live canvases only, the dialog said "1 canvas" and three were
        // destroyed; and a lone trashed canvas made the count 0, so the choice
        // was never offered and participant data quietly survived deletion.
        prisma.codingCanvas.count({ where: { userId: null, dashboardAccess: { userId } } }),
      ]);

      // Trial overlay: same logic as auth middleware — free users with an
      // active trialEndsAt are effectively on Pro until expiry. The frontend
      // uses effectivePlan for UI gating (what features to show) and
      // trialEndsAt to render a countdown banner.
      const trialActive = isProTrialActive(user);
      const effectivePlan = trialActive ? 'pro' : user.plan;
      // The auth middleware set this before a trial granted just above.
      res.setHeader('X-User-Plan', effectivePlan);

      // Only expose trialEndsAt for accounts that have never held a Stripe
      // subscription and are not grandfathered legacyPricing users, so a
      // canceled-paid user is never mislabeled as an expired trial.
      const exposedTrialEndsAt = user.subscription || user.legacyPricing ? null : user.trialEndsAt;

      if (isEligibleForTrialEndedNotice(user)) {
        void notifyExpiredTrialForUser(user.id).catch((err) => {
          logError(err as Error, { action: 'trialExpiryNotice.onAuthMe', userId: user.id });
        });
      }

      return res.json({
        success: true,
        data: {
          user: {
            id: user.id,
            email: user.email,
            name: user.name,
            role: user.role,
            plan: user.plan,
            effectivePlan,
            trialEndsAt: exposedTrialEndsAt,
            emailVerified: user.emailVerified,
            createdAt: user.createdAt,
            hasPassword: Boolean(user.passwordHash),
          },
          subscription: user.subscription
            ? {
                status: user.subscription.status,
                currentPeriodEnd: user.subscription.currentPeriodEnd,
                cancelAtPeriodEnd: user.subscription.cancelAtPeriodEnd,
              }
            : null,
          usage: { canvasCount, totalTranscripts, totalCodes, totalShares, legacyCanvasCount },
          accessReview: await reviewAccess(user.id),
          authType: 'email',
        },
      });
    }

    // Legacy user
    if (dashboardAccessId) {
      const access = await prisma.dashboardAccess.findUnique({ where: { id: dashboardAccessId } });
      if (!access) throw new AppError('Account not found', 404);

      return res.json({
        success: true,
        data: {
          user: {
            name: access.name,
            role: access.role,
            plan: 'pro', // Grandfathered
          },
          subscription: null,
          usage: null,
          authType: 'legacy',
        },
      });
    }

    throw new AppError('Authentication required', 401);
  } catch (err) {
    next(err);
  }
});

// POST /api/auth/link-account — legacy user adds email to their account
userAuthRoutes.post('/auth/link-account', auth, async (req, res, next) => {
  try {
    const dashboardAccessId = req.dashboardAccessId;
    if (!dashboardAccessId) throw new AppError('Authentication required', 401);

    const { email, password, name } = req.body;
    // Same guard as signup and profile change: a linked email becomes a
    // grandfathered Pro user, so it must not be smuggleable either.
    if (!isValidEmailAddress(email)) {
      return res.status(400).json({ success: false, error: 'Valid email is required' });
    }
    if (!password || typeof password !== 'string' || password.length < 12) {
      return res.status(400).json({ success: false, error: 'Password must be at least 12 characters' });
    }

    const normalizedEmail = email.toLowerCase().trim();
    const existing = await prisma.user.findUnique({ where: { email: normalizedEmail } });
    if (existing) {
      return res.status(409).json({ success: false, error: 'An account with this email already exists' });
    }

    const access = await prisma.dashboardAccess.findUnique({ where: { id: dashboardAccessId } });
    if (!access) throw new AppError('Account not found', 404);
    if (access.userId) {
      throw new AppError('This access-code account is already linked to an email account', 409);
    }

    const passwordHash = await bcrypt.hash(password, BCRYPT_ROUNDS);
    const {
      token: verifyToken,
      dbHash: verifyTokenHash,
      expiresAt: verifyExpiry,
    } = issueVerificationToken({ email: normalizedEmail });

    const user = await prisma.$transaction(async (tx: Prisma.TransactionClient) => {
      const newUser = await tx.user.create({
        data: {
          email: normalizedEmail,
          passwordHash,
          name: name?.trim() || access.name,
          plan: 'pro', // Grandfathered
          legacyPricing: true,
          verificationTokenHash: verifyTokenHash,
          verificationTokenExpiry: verifyExpiry,
          signupDevice: deviceSummary(req.headers['user-agent']),
          emailPreference: {
            create: {
              unsubscribeToken: crypto.randomBytes(24).toString('hex'),
              unsubscribedAt: new Date(),
            },
          },
        },
      });

      // The userId:null predicate prevents two simultaneous link requests from
      // reassigning the same legacy workspace. A failed claim rolls the newly
      // created user back with the surrounding transaction.
      const claimed = await tx.dashboardAccess.updateMany({
        where: { id: dashboardAccessId, userId: null },
        data: { userId: newUser.id },
      });
      if (claimed.count !== 1) {
        throw new AppError('This access-code account is already linked to an email account', 409);
      }

      // Link all canvases to the new user
      await tx.codingCanvas.updateMany({
        where: { dashboardAccessId },
        data: { userId: newUser.id },
      });

      return newUser;
    });

    const appUrl = process.env.APP_URL || 'http://localhost:5174';
    const verifyUrl = `${appUrl}/verify-email#token=${verifyToken}&email=${encodeURIComponent(normalizedEmail)}`;
    await sendVerificationEmail(normalizedEmail, verifyUrl);

    const jwt = signUserToken(user.id, user.role, user.plan);

    setAuthCookie(res, jwt);
    res.json({
      success: true,
      data: {
        user: {
          id: user.id,
          email: user.email,
          name: user.name,
          role: user.role,
          plan: user.plan,
        },
      },
    });
  } catch (err) {
    next(err);
  }
});

// PUT /api/auth/profile — update name/email
userAuthRoutes.put('/auth/profile', auth, async (req, res, next) => {
  try {
    const userId = req.userId;
    if (!userId) throw new AppError('Email account required', 403);

    const { name, email } = req.body;
    const currentUser = await prisma.user.findUnique({ where: { id: userId } });
    if (!currentUser) throw new AppError('User not found', 404);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const updateData: any = {};

    if (name !== undefined) {
      if (typeof name !== 'string' || name.trim().length < 1 || name.length > 100) {
        return res.status(400).json({ success: false, error: 'Name must be 1-100 characters' });
      }
      updateData.name = name.trim();
    }

    let emailChanged = false;
    if (email !== undefined) {
      if (!isValidEmailAddress(email)) {
        return res.status(400).json({ success: false, error: 'Valid email is required' });
      }
      const normalizedEmail = email.toLowerCase().trim();
      if (normalizedEmail !== currentUser.email) {
        const existing = await prisma.user.findUnique({ where: { email: normalizedEmail } });
        if (existing && existing.id !== userId) {
          return res.status(409).json({ success: false, error: 'Email already in use' });
        }
        const {
          token: verifyToken,
          dbHash: verifyTokenHash,
          expiresAt: verifyExpiry,
        } = issueVerificationToken({ email: normalizedEmail });
        updateData.email = normalizedEmail;
        updateData.emailVerified = false;
        updateData.verificationTokenHash = verifyTokenHash;
        updateData.verificationTokenExpiry = verifyExpiry;
        updateData.sessionsInvalidAt = new Date();
        updateData.pendingVerificationToken = verifyToken;
        emailChanged = true;
      }
    }

    if (Object.keys(updateData).length === 0) {
      return res.status(400).json({ success: false, error: 'No fields to update' });
    }

    const pendingVerificationToken = updateData.pendingVerificationToken as string | undefined;
    delete updateData.pendingVerificationToken;

    const user = await prisma.user.update({
      where: { id: userId },
      data: updateData,
    });

    if (emailChanged) {
      const appUrl = process.env.APP_URL || 'http://localhost:5174';
      const verifyUrl = `${appUrl}/verify-email#token=${pendingVerificationToken}&email=${encodeURIComponent(user.email)}`;
      await sendVerificationEmail(user.email, verifyUrl);
      clearAuthCookie(res);
    }

    res.json({
      success: true,
      data: { id: user.id, email: user.email, name: user.name, emailVerified: user.emailVerified },
    });
  } catch (err) {
    next(err);
  }
});

// PUT /api/auth/change-password — change password
userAuthRoutes.put('/auth/change-password', auth, async (req, res, next) => {
  try {
    const userId = req.userId;
    if (!userId) throw new AppError('Email account required', 403);

    const { currentPassword, newPassword } = req.body;
    if (!currentPassword || !newPassword) {
      return res.status(400).json({ success: false, error: 'Current and new passwords are required' });
    }
    if (typeof newPassword !== 'string' || newPassword.length < 12) {
      return res.status(400).json({ success: false, error: 'New password must be at least 12 characters' });
    }

    const user = await prisma.user.findUnique({ where: { id: userId } });
    if (!user) throw new AppError('User not found', 404);

    const valid = await bcrypt.compare(currentPassword, user.passwordHash);
    if (!valid) {
      return res.status(401).json({ success: false, error: 'Current password is incorrect' });
    }

    const passwordHash = await bcrypt.hash(newPassword, BCRYPT_ROUNDS);
    // Invalidate all prior sessions (other devices, stolen tokens) on password
    // change. Clear the cookie so this session has to re-authenticate too.
    await prisma.user.update({
      where: { id: userId },
      data: { passwordHash, sessionsInvalidAt: new Date() },
    });
    clearAuthCookie(res);

    res.json({ success: true, message: 'Password changed successfully' });
  } catch (err) {
    next(err);
  }
});

// Every relation that hangs off CodingCanvas. Keep this exhaustive: the page
// promises "a portable JSON archive of your account, canvases, research
// content, and audit history", and a relation missing here is research the
// user cannot get back out.
//
// `journalEntries` was absent, so the reflexivity journal - which the panel
// itself calls "an audit trail for your analytical choices", and which exists
// nowhere else in any export - was silently excluded. It was easy to miss
// because schema.prisma declares it after CodingCanvas's `@@index` block
// rather than with the other relations.
const CANVAS_EXPORT_INCLUDE = {
  transcripts: true,
  questions: true,
  memos: true,
  codings: true,
  nodePositions: true,
  cases: true,
  relations: true,
  computedNodes: true,
  shares: true,
  consentRecords: true,
  aiSuggestions: true,
  fileUploads: true,
  textEmbeddings: true,
  chatMessages: true,
  summaries: true,
  collaborators: true,
  documents: true,
  trainingDocuments: true,
  journalEntries: true,
  artifacts: true,
} as const;

function sendArchive(res: Response, archive: Record<string, unknown>): void {
  const stamp = new Date().toISOString().slice(0, 10);
  res.setHeader('Content-Disposition', `attachment; filename="qualcanvas-export-${stamp}.json"`);
  res.type('application/json').send(JSON.stringify(archive, null, 2));
}

// GET /api/auth/export — portable account and research-data archive
userAuthRoutes.get('/auth/export', auth, async (req, res, next) => {
  try {
    const userId = req.userId;
    const sessionAccessId = req.dashboardAccessId;

    // Access-code-only sessions used to get a flat 403 here, which left a whole
    // class of user - the grandfathered legacy accounts - with no way to obtain
    // their own data at all. They own canvases and generate audit history like
    // anyone else, so they get the same archive, minus the email-account fields
    // they do not have.
    if (!userId) {
      if (!sessionAccessId) throw new AppError('Authentication required', 401);
      const access = await prisma.dashboardAccess.findUnique({
        where: { id: sessionAccessId },
        select: { id: true, name: true, role: true, createdAt: true, expiresAt: true },
      });
      if (!access) throw new AppError('Account not found', 404);

      const [canvases, auditLogs] = await Promise.all([
        prisma.codingCanvas.findMany({
          where: { dashboardAccessId: sessionAccessId },
          include: CANVAS_EXPORT_INCLUDE,
          orderBy: { createdAt: 'asc' },
        }),
        prisma.auditLog.findMany({ where: { actorId: sessionAccessId }, orderBy: { timestamp: 'asc' } }),
      ]);

      return sendArchive(res, {
        format: 'qualcanvas-account-export',
        version: 1,
        exportedAt: new Date().toISOString(),
        authType: 'legacy',
        account: { ...access, plan: 'pro' },
        canvases,
        auditLogs,
      });
    }

    // AuditLog rows are keyed to whichever actor performed the action, and for
    // a linked legacy account that is the DashboardAccess id, not the user id.
    // Querying `actorId = userId` alone returned `auditLogs: []` for an account
    // whose access-code sign-ins were all on record - the export claimed there
    // was no audit history when there was.
    const linkedAccess = await prisma.dashboardAccess.findUnique({
      where: { userId },
      select: { id: true, name: true, role: true, createdAt: true, expiresAt: true },
    });
    const actorIds = linkedAccess ? [userId, linkedAccess.id] : [userId];

    const [
      account,
      canvases,
      auditLogs,
      notifications,
      reportSchedules,
      calendarEvents,
      trainingAttempts,
      researchRepositories,
      canvasTemplates,
    ] = await Promise.all([
      prisma.user.findUnique({
        where: { id: userId },
        select: {
          id: true,
          email: true,
          emailVerified: true,
          name: true,
          role: true,
          plan: true,
          createdAt: true,
          updatedAt: true,
          trialEndsAt: true,
          onboardingState: true,
          onboardingCompletedAt: true,
          subscription: true,
          emailPreference: {
            select: {
              lifecycle: true,
              productUpdates: true,
              trainingTips: true,
              inactivityNudges: true,
              unsubscribedAt: true,
              createdAt: true,
              updatedAt: true,
            },
          },
        },
      }),
      prisma.codingCanvas.findMany({
        where: { OR: [{ userId }, { dashboardAccess: { userId } }] },
        include: CANVAS_EXPORT_INCLUDE,
        orderBy: { createdAt: 'asc' },
      }),
      prisma.auditLog.findMany({ where: { actorId: { in: actorIds } }, orderBy: { timestamp: 'asc' } }),
      prisma.notification.findMany({ where: { userId }, orderBy: { createdAt: 'asc' } }),
      prisma.reportSchedule.findMany({ where: { userId }, orderBy: { createdAt: 'asc' } }),
      prisma.calendarEvent.findMany({ where: { userId }, orderBy: { createdAt: 'asc' } }),
      prisma.trainingAttempt.findMany({ where: { userId }, orderBy: { createdAt: 'asc' } }),
      // User-owned and cascade-deleted with the account, so it is the user's
      // data and it was not in the archive.
      prisma.researchRepository.findMany({
        where: { userId },
        include: { insights: true },
        orderBy: { createdAt: 'asc' },
      }),
      prisma.canvasTemplate.findMany({ where: { createdBy: userId }, orderBy: { createdAt: 'asc' } }),
    ]);

    if (!account) throw new AppError('User not found', 404);
    return sendArchive(res, {
      format: 'qualcanvas-account-export',
      version: 1,
      exportedAt: new Date().toISOString(),
      authType: 'email',
      account,
      legacyAccess: linkedAccess,
      canvases,
      auditLogs,
      notifications,
      reportSchedules,
      calendarEvents,
      trainingAttempts,
      researchRepositories,
      canvasTemplates,
    });
  } catch (err) {
    next(err);
  }
});

// DELETE /api/auth/account — delete account
userAuthRoutes.delete('/auth/account', auth, async (req, res, next) => {
  try {
    const userId = req.userId;
    const sessionAccessId = req.dashboardAccessId;

    // Access-code-only erasure.
    //
    // These accounts held real participant data and had no self-serve way to
    // erase any of it: this route, /auth/export, /auth/profile and
    // /auth/change-password all answered 403 "Email account required", and the
    // Account page rendered no Danger Zone at all. "Link an email first" is not
    // an acceptable precondition for a deletion request - it makes the user
    // create MORE personal data in order to remove some.
    //
    // The session cookie is already proof that the holder knows the access
    // code, so the confirmation here is an intent check, not an auth check -
    // the analogue of typing your email on the account path.
    if (!userId) {
      if (!sessionAccessId) throw new AppError('Authentication required', 401);
      const { confirmation: legacyConfirmation } = req.body ?? {};
      if (typeof legacyConfirmation !== 'string' || legacyConfirmation.trim().toUpperCase() !== 'DELETE') {
        return res.status(400).json({
          success: false,
          error: 'Type DELETE to confirm erasure of this access-code account and all its canvases',
        });
      }

      const access = await prisma.dashboardAccess.findUnique({
        where: { id: sessionAccessId },
        select: { id: true, userId: true },
      });
      if (!access) throw new AppError('Account not found', 404);
      if (access.userId) {
        // Linked to an email account: that account owns the data and its own
        // deletion flow (password confirmation, Stripe cancellation) has to run.
        throw new AppError('This access code is linked to an email account — sign in with the email to delete it', 409);
      }

      const canvases = await prisma.codingCanvas.findMany({
        where: { dashboardAccessId: sessionAccessId },
        select: { id: true },
      });
      // Physical media first; the DashboardAccess delete cascades the rows and
      // would otherwise leave orphaned files with no record pointing at them.
      await deleteStoredUploads({ canvasId: { in: canvases.map((c) => c.id) } });
      await prisma.dashboardAccess.delete({ where: { id: sessionAccessId } });
      clearAuthCookie(res);

      return res.json({
        success: true,
        message: 'Account deleted',
        canvasesDeleted: canvases.length,
        accessCodeRevoked: true,
      });
    }

    const { password, confirmation, deleteLegacyCanvases } = req.body;

    const user = await prisma.user.findUnique({
      where: { id: userId },
      include: { subscription: true },
    });
    if (!user) throw new AppError('User not found', 404);

    if (user.passwordHash) {
      if (!password || typeof password !== 'string') {
        return res.status(400).json({ success: false, error: 'Password confirmation required' });
      }
      const valid = await bcrypt.compare(password, user.passwordHash);
      if (!valid) {
        return res.status(401).json({ success: false, error: 'Password is incorrect' });
      }
    } else if (typeof confirmation !== 'string' || confirmation.trim().toLowerCase() !== user.email.toLowerCase()) {
      return res.status(400).json({ success: false, error: 'Enter your account email to confirm deletion' });
    }

    // Cancel Stripe subscription if active. Complimentary rows ("comp_...")
    // were never in Stripe, so there is nothing there to cancel.
    const stripeSubscriptionId = user.subscription?.stripeSubscriptionId;
    if (stripeSubscriptionId && isStripeSubscriptionId(stripeSubscriptionId)) {
      const { getStripe } = await import('../lib/stripe.js');
      const stripe = getStripe();
      try {
        await stripe.subscriptions.cancel(stripeSubscriptionId);
      } catch (err: unknown) {
        // A stale local record must not make a valid privacy deletion
        // impossible when Stripe already has no such subscription.
        const code = (err as { code?: string })?.code;
        if (code !== 'resource_missing') throw err;
      }
    }

    // Canvases owned only through the legacy DashboardAccess row have a NULL
    // userId, so `prisma.user.delete` does not cascade them - DashboardAccess.user
    // is ON DELETE SET NULL. They survive, still openable with the original
    // access code.
    //
    // That retention is deliberate: this is research data, and a coder may
    // still need it. But it must be the user's choice, and it must be
    // consistent. Previously the upload sweep used the WIDE filter while the
    // canvases themselves survived, so retained canvases silently lost their
    // media and kept only the interview text.
    // Must match the count that produced the dialog EXACTLY, including
    // `deletedAt: null`. It did not: the count at the /auth/me usage block
    // filtered out trashed canvases while this query did not, so a user shown
    // "Also delete 1 canvas created with your access code" had three destroyed,
    // two of them restorable from the trash. The mirror was as bad - with the
    // only legacy canvas in the trash the count was 0, the checkbox never
    // rendered, and participant data survived a request to permanently delete
    // everything, with no choice offered.
    //
    // Trashed canvases are still the user's data and are still restorable, so
    // the honest fix is to count and act on the same set: all of them.
    const legacyCanvasWhere = { userId: null, dashboardAccess: { userId } } as const;
    const legacyCanvases = await prisma.codingCanvas.findMany({
      where: legacyCanvasWhere,
      select: { id: true },
    });
    const legacyCanvasIds = legacyCanvases.map((canvas) => canvas.id);
    const removeLegacy = deleteLegacyCanvases === true;

    const directCanvases = await prisma.codingCanvas.findMany({
      where: { userId },
      select: { id: true },
    });

    // Only sweep media for canvases that are actually going away.
    //
    // Scope this by CANVAS, never by uploader. An `OR: [{ userId }, ...]` here
    // reached every FileUpload the account ever created, wherever it lived:
    // a recording uploaded to a COLLABORATOR'S canvas was destroyed along with
    // the owner's project, and a recording on a legacy canvas the user had just
    // asked to KEEP was destroyed while the canvas itself survived - leaving
    // the interview text with its audio missing. Neither owner was asked or
    // told. FileUpload.user is ON DELETE SET NULL precisely so the row can
    // outlive the uploader; the wide filter was overriding that on purpose.
    const canvasIdsBeingDeleted = removeLegacy
      ? [...directCanvases.map((c) => c.id), ...legacyCanvasIds]
      : directCanvases.map((c) => c.id);
    await deleteStoredUploads({ canvasId: { in: canvasIdsBeingDeleted } });

    if (removeLegacy && legacyCanvasIds.length > 0) {
      // Explicitly requested, so remove them outright rather than leaving
      // orphans the user can no longer reach.
      await prisma.codingCanvas.deleteMany({ where: { id: { in: legacyCanvasIds } } });
    }

    // The linked DashboardAccess row, captured before the cascade nulls its
    // userId. `DashboardAccess.user` is ON DELETE SET NULL, so `user.delete`
    // orphans this row rather than removing it - leaving the person's real
    // name, their role, an expiresAt of 2099-12-31, and a LIVE accessCodeHash
    // behind. That is not a stale artefact: POST /auth with the original code
    // still returned 200 and minted a working session on an account that had
    // been deleted with deleteLegacyCanvases:true.
    const linkedAccess = await prisma.dashboardAccess.findUnique({
      where: { userId },
      select: { id: true },
    });

    // Cascade delete database records after physical media is gone.
    await prisma.user.delete({ where: { id: userId } });

    const retainedLegacyCanvases = removeLegacy ? 0 : legacyCanvasIds.length;
    let accessCodeRevoked = false;
    if (linkedAccess) {
      if (retainedLegacyCanvases === 0) {
        // Nothing hangs off it any more (the user's own canvases went with the
        // cascade, legacy ones were deleted above), so the credential and the
        // name go too. The Cascade on CodingCanvas.dashboardAccess is why this
        // is only safe once the retained set is empty.
        await prisma.dashboardAccess.delete({ where: { id: linkedAccess.id } });
        accessCodeRevoked = true;
      } else {
        // The user asked to KEEP these canvases, and the access code is the
        // only remaining way to reach them, so it has to keep working. The
        // display name is personal data with no such justification - scrub it.
        await prisma.dashboardAccess.update({
          where: { id: linkedAccess.id },
          data: { name: 'Deleted account' },
        });
      }
    }

    clearAuthCookie(res);

    res.json({
      success: true,
      message: 'Account deleted',
      // Reported so the caller can tell the user what was kept and how to
      // reach it, rather than leaving data they do not know still exists.
      legacyCanvasesRetained: retainedLegacyCanvases,
      legacyCanvasesDeleted: removeLegacy ? legacyCanvasIds.length : 0,
      // False means the original access code still opens the retained canvases.
      accessCodeRevoked,
    });
  } catch (err) {
    next(err);
  }
});

// POST /api/auth/admin/seed-demo — seed demo access code (protected by admin secret)
//
// Secret is read from the X-Admin-Secret header rather than the request body.
// Headers are less likely than bodies to surface in error logs, request-trace
// dumps, and crash handlers — and we still accept body.secret for
// backwards-compatibility with any existing one-shot scripts.
userAuthRoutes.post('/auth/admin/seed-demo', async (req, res, next) => {
  try {
    const headerSecret = req.headers['x-admin-secret'];
    const secret = (typeof headerSecret === 'string' ? headerSecret : null) ?? req.body?.secret;
    if (!process.env.ADMIN_SEED_SECRET || secret !== process.env.ADMIN_SEED_SECRET) {
      return res.status(403).json({ success: false, error: 'Unauthorized' });
    }
    const demoCode = process.env.DEMO_ACCESS_CODE;
    if (!demoCode || demoCode.length < 16) {
      throw new AppError('DEMO_ACCESS_CODE must be configured with at least 16 characters', 503);
    }
    const sha256Index = sha256(demoCode);
    const bcryptHash = await bcrypt.hash(demoCode, BCRYPT_ROUNDS);
    await prisma.dashboardAccess.upsert({
      where: { accessCode: sha256Index },
      update: {},
      create: {
        accessCode: sha256Index,
        accessCodeHash: bcryptHash,
        name: 'Demo Researcher',
        role: 'researcher',
        expiresAt: new Date('2027-12-31'),
      },
    });
    res.json({ success: true, message: 'Demo access code seeded' });
  } catch (err) {
    next(err);
  }
});
