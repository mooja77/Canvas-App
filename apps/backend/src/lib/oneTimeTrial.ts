import { AUDIT_RETENTION_DAYS } from '../jobs/auditRetention.js';
import { prisma } from './prisma.js';
import { logError } from './logger.js';
import { isTrialConfirmEnabled, trialConfirmStartedAt } from './trialConfirmCore.js';

const DAY_MS = 24 * 60 * 60 * 1000;
export const ONE_TIME_TRIAL_MS = 14 * DAY_MS;

/** Everything that has ever marked an address confirmed leaves one of these. */
const CONFIRMED_ACTIONS = [
  'auth.email_verified',
  'auth.unverified_account_claimed',
  'auth.email_verification_disowned',
  'auth.email_verification_secured_for_reset',
];

/**
 * Before this change the Pro trial only worked once the address was confirmed,
 * so people who never confirmed never had it. Each gets 14 days from their next
 * sign-in, once. Returns the new end date, or null when nothing changed.
 *
 * Once only: it needs a trial that ended before the fixed switch-on date, and
 * moves that date past it. The old value is part of the write, so two requests
 * together grant one trial.
 *
 * Someone who confirmed, had the trial and later changed address is unconfirmed
 * again but gets nothing. Changing address always sets `sessionsInvalidAt`, so
 * an account without it was never confirmed. With it (a password change sets it
 * too) the audit log decides, as long as the log still covers the whole life of
 * the account.
 *
 * Never throws: signing in must not depend on it.
 */
export async function grantOneTimeTrial(userId: string, now = new Date()): Promise<Date | null> {
  if (!isTrialConfirmEnabled()) return null;
  const startedAt = trialConfirmStartedAt(now.getTime());
  if (!startedAt) return null;

  try {
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: {
        plan: true,
        emailVerified: true,
        legacyPricing: true,
        trialEndsAt: true,
        createdAt: true,
        sessionsInvalidAt: true,
        subscription: { select: { id: true } },
      },
    });
    if (!user || user.emailVerified || user.plan !== 'free' || user.legacyPricing || user.subscription) return null;
    if (!user.trialEndsAt || user.trialEndsAt >= startedAt) return null;

    if (user.sessionsInvalidAt) {
      if (user.createdAt.getTime() < now.getTime() - AUDIT_RETENTION_DAYS * DAY_MS) return null;
      const confirmedBefore = await prisma.auditLog.findFirst({
        where: {
          actorId: userId,
          OR: [{ action: { in: CONFIRMED_ACTIONS } }, { action: 'auth.signup', path: '/api/auth/google' }],
        },
        select: { id: true },
      });
      if (confirmedBefore) return null;
    }

    const trialEndsAt = new Date(now.getTime() + ONE_TIME_TRIAL_MS);
    const granted = await prisma.user.updateMany({
      where: {
        id: userId,
        plan: 'free',
        emailVerified: false,
        trialEndsAt: user.trialEndsAt,
        subscription: { is: null },
      },
      data: { trialEndsAt },
    });
    return granted.count === 1 ? trialEndsAt : null;
  } catch (error) {
    logError(error as Error, { action: 'oneTimeTrial.grant', userId });
    return null;
  }
}
