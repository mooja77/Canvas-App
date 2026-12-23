import { prisma } from './prisma.js';
import { AppError } from '../middleware/errorHandler.js';
import { isTrialConfirmEnabled } from './trialConfirmCore.js';

export {
  LEGACY_VERIFICATION_TTL_MS,
  VERIFICATION_LINK_TTL_MS,
  isTrialConfirmEnabled,
  isProTrialActive,
  issueVerificationToken,
  matchVerificationToken,
  verificationLinkExpiryLabel,
  type IssuedVerificationToken,
} from './trialConfirmCore.js';

/**
 * Synchronous guard when the route has already loaded `user.emailVerified`.
 * Enforced only when QC_TRIAL_CONFIRM_ENABLED=1.
 */
export function assertVerifiedEmail(emailVerified: boolean | null | undefined, actionDescription: string): void {
  if (!isTrialConfirmEnabled()) return;
  if (emailVerified !== true) {
    throw new AppError(
      `Please confirm your email address before you ${actionDescription}. Check your inbox or click "Send again" in your workspace.`,
      403,
      { code: 'EMAIL_VERIFICATION_REQUIRED' },
    );
  }
}

/**
 * Async guard for routes that only have `userId` on `req`.
 * Enforced only when QC_TRIAL_CONFIRM_ENABLED=1.
 */
export async function requireVerifiedEmail(
  userId: string | undefined,
  actionDescription: string,
  db: { user: { findUnique: typeof prisma.user.findUnique } } = prisma,
): Promise<void> {
  if (!isTrialConfirmEnabled()) return;
  if (!userId) return;
  const user = await db.user.findUnique({
    where: { id: userId },
    select: { emailVerified: true },
  });
  assertVerifiedEmail(user?.emailVerified, actionDescription);
}
