import type { Prisma } from '@prisma/client';
import bcrypt from 'bcryptjs';
import { nanoid } from 'nanoid';
import { prisma } from './prisma.js';
import { grantOneTimeTrial } from './oneTimeTrial.js';
import { pauseAccess } from './accessHold.js';
import { closeAccountSockets } from './socket.js';
import { sha256 } from '../utils/hashing.js';

/**
 * Hand an account whose email address was never verified to the person who has
 * just PROVEN they own that address (a Google ID token with email_verified).
 *
 * Why this exists. Anyone can sign up with any address; until the address is
 * verified, nothing proves the person who chose the password owns the inbox.
 * The Google path used to find such an account by email, mark it verified and
 * log the Google user in. If the password account was created by someone else
 * (an "account pre-claim"), both people then shared one account: the attacker
 * kept their cookie session and their password, and read everything the real
 * owner put in afterwards.
 *
 * Design. The research content is kept: in the common, innocent case the
 * password account belongs to the same person, who signed up and never clicked
 * the link, and deleting their work would be the worse failure. What is removed
 * is every way the unproven party could keep getting in or keep receiving data:
 *
 *  - every session issued so far (sessionsInvalidAt; also enforced on the legacy
 *    access-code JWT path in middleware/auth.ts);
 *  - the password, and any outstanding reset or verification token, so the only
 *    way back to a password is a reset link sent to the verified inbox;
 *  - the account's access code (DashboardAccess), which is a second credential.
 *    A legacy code-holder who linked someone else's address keeps nothing;
 *  - any live socket on the account or its canvases.
 *
 * Collaborators, share links, team members, the AI key and provider connections
 * are paused, not deleted (lib/accessHold.ts). An unverified address does not
 * mean a stranger: an owner who has just changed address looks the same, and
 * may have a team. They are asked "Did you set up this workspace?" when they
 * reach their canvases, unless the claim itself was the answer "no".
 */
export interface AccountClaimResult {
  sessionsInvalidAt: Date;
  hadPassword: boolean;
  accessCodeRotated: boolean;
  /** Someone or something else had access, and it is now paused. */
  accessPaused: boolean;
}

/**
 * Thrown (and the whole claim rolled back) when `consumeVerificationTokenHash`
 * was given and that token is no longer on the account: it was already used,
 * replaced by a newer link, or the address was verified in the meantime.
 */
export class VerificationTokenAlreadyUsedError extends Error {
  constructor() {
    super('Verification token already used');
    this.name = 'VerificationTokenAlreadyUsedError';
  }
}

/**
 * Run inside the caller's decision point, before the new session is signed.
 * `freshAccessCode` is minted by the caller (bcrypt runs outside the
 * transaction; see mintAccessCodeCredential in userAuthRoutes.ts).
 *
 * `opts.consumeVerificationTokenHash`: the email-confirmation page claims the
 * account on the strength of a verification link. The link must be single-use,
 * so the claim first consumes exactly that token (compare-and-set inside the
 * same transaction). Two concurrent submissions of one link cannot both act.
 */
export async function claimUnverifiedAccount(
  user: { id: string; passwordHash: string },
  freshAccessCode: { sha256Index: string; bcryptHash: string },
  lifecycleCohortStartedAt: Date | null,
  opts: {
    consumeVerificationTokenHash?: string;
    /** The inbox owner has already said they did not set the workspace up: ask nothing. */
    disowned?: boolean;
  } = {},
): Promise<{ user: Awaited<ReturnType<typeof prisma.user.update>>; result: AccountClaimResult }> {
  // The claim marks the address confirmed, after which nobody could tell that
  // this account never had its trial. Must stay ahead of the transaction.
  await grantOneTimeTrial(user.id);

  const out = await prisma.$transaction(async (tx: Prisma.TransactionClient) => {
    if (opts.consumeVerificationTokenHash !== undefined) {
      const consumed = await tx.user.updateMany({
        where: { id: user.id, emailVerified: false, verificationTokenHash: opts.consumeVerificationTokenHash },
        data: { verificationTokenHash: null, verificationTokenExpiry: null },
      });
      if (consumed.count !== 1) throw new VerificationTokenAlreadyUsedError();
    } else {
      // Take the row lock before reading the clock (see resetPasswordWithToken).
      await tx.user.updateMany({ where: { id: user.id }, data: { emailVerified: true } });
    }
    // Also before the clock: an access-code sign-in waits on this row (POST /auth).
    const rotated = await tx.dashboardAccess.updateMany({
      where: { userId: user.id },
      data: { accessCode: freshAccessCode.sha256Index, accessCodeHash: freshAccessCode.bcryptHash },
    });
    // Every token issued before this instant is rejected (tokens carry a
    // millisecond issue time, utils/jwt.ts tokenIssuedAtMs); the session the
    // caller signs straight after this is issued later and stays valid.
    const sessionsInvalidAt = new Date();
    const updated = await tx.user.update({
      where: { id: user.id },
      data: {
        emailVerified: true,
        passwordHash: '',
        resetTokenHash: null,
        resetTokenExpiry: null,
        verificationTokenHash: null,
        verificationTokenExpiry: null,
        sessionsInvalidAt,
        lifecycleCohortStartedAt,
      },
    });
    const accessPaused = await pauseAccess(tx, user.id, opts.disowned ? 'no' : null);
    return {
      updated,
      result: {
        sessionsInvalidAt,
        hadPassword: user.passwordHash !== '',
        accessCodeRotated: rotated.count > 0,
        accessPaused,
      },
    };
  });

  await closeAccountSockets(user.id);

  return { user: out.updated, result: out.result };
}

/**
 * A replacement access code for claimUnverifiedAccount, in the same format as
 * the one minted at sign-up (userAuthRoutes.ts mintAccessCodeCredential). Call
 * it BEFORE the claim: bcrypt must not run inside the transaction.
 */
export async function mintReplacementAccessCode(): Promise<{ sha256Index: string; bcryptHash: string }> {
  const accessCode = `USR-${nanoid(12)}`;
  return { sha256Index: sha256(accessCode), bcryptHash: await bcrypt.hash(accessCode, 12) };
}

/**
 * Set a new password from a reset link. The link is used up, the password
 * changes and every session ends together, so a link works once.
 *
 * On a confirmed account that is all. When the address is not confirmed, the
 * link has now confirmed it, the access code is replaced, and everyone else's
 * access is paused until the owner says whether they set the workspace up
 * (lib/accessHold.ts). `accessPaused` says whether there is anything to ask.
 */
export async function resetPasswordWithToken(
  user: { id: string; emailVerified: boolean },
  tokenHash: string,
  passwordHash: string,
): Promise<{ accessPaused: boolean }> {
  const freshAccessCode = user.emailVerified ? null : await mintReplacementAccessCode();
  // Before the address is marked confirmed, as in claimUnverifiedAccount.
  if (!user.emailVerified) await grantOneTimeTrial(user.id);
  const accessPaused = await prisma.$transaction(async (tx: Prisma.TransactionClient) => {
    const consumed = await tx.user.updateMany({
      where: { id: user.id, emailVerified: user.emailVerified, resetTokenHash: tokenHash },
      data: { resetTokenHash: null, resetTokenExpiry: null },
    });
    if (consumed.count !== 1) throw new VerificationTokenAlreadyUsedError();
    if (freshAccessCode) {
      await tx.dashboardAccess.updateMany({
        where: { userId: user.id },
        data: { accessCode: freshAccessCode.sha256Index, accessCodeHash: freshAccessCode.bcryptHash },
      });
    }
    await tx.user.update({
      where: { id: user.id },
      data: {
        passwordHash,
        // Read after both rows are locked: a sign-in that checked the old password
        // before this point has an earlier issue time, a later one waits for
        // this transaction and is refused (email-login, POST /auth).
        sessionsInvalidAt: new Date(),
        ...(freshAccessCode
          ? {
              emailVerified: true,
              verificationTokenHash: null,
              verificationTokenExpiry: null,
              lifecycleCohortStartedAt: null,
            }
          : {}),
      },
    });
    return freshAccessCode ? pauseAccess(tx, user.id) : false;
  });
  await closeAccountSockets(user.id);
  return { accessPaused };
}
