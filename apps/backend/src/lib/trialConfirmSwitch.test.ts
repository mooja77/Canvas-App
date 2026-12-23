import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  LEGACY_VERIFICATION_TTL_MS,
  VERIFICATION_LINK_TTL_MS,
  assertVerifiedEmail,
  isProTrialActive,
  isTrialConfirmEnabled,
  issueVerificationToken,
  matchVerificationToken,
  requireVerifiedEmail,
  verificationLinkExpiryLabel,
} from './trialConfirmSwitch.js';

describe('trialConfirmSwitch (QC-TRIAL-CONFIRM-1)', () => {
  const originalSwitch = process.env.QC_TRIAL_CONFIRM_ENABLED;

  afterEach(() => {
    if (originalSwitch === undefined) delete process.env.QC_TRIAL_CONFIRM_ENABLED;
    else process.env.QC_TRIAL_CONFIRM_ENABLED = originalSwitch;
  });

  it('defaults OFF and preserves legacy 24h + verified-only trial gating', () => {
    delete process.env.QC_TRIAL_CONFIRM_ENABLED;
    const now = 1_770_000_000_000;
    const future = new Date(now + 10 * 24 * 60 * 60 * 1000);

    expect(isTrialConfirmEnabled()).toBe(false);
    expect(isProTrialActive({ emailVerified: false, plan: 'free', trialEndsAt: future }, now)).toBe(false);
    expect(isProTrialActive({ emailVerified: true, plan: 'free', trialEndsAt: future }, now)).toBe(true);
    expect(verificationLinkExpiryLabel()).toBe('24 hours');

    const issued = issueVerificationToken({ email: 'a@example.com', nowMs: now });
    expect(issued.expiresAt.getTime() - now).toBe(LEGACY_VERIFICATION_TTL_MS);
    expect(() => assertVerifiedEmail(false, 'share a canvas publicly')).not.toThrow();
  });

  it('enables Pro trial from sign-up, 7-day multi-link verification, and direct emailVerified guards when ON', async () => {
    process.env.QC_TRIAL_CONFIRM_ENABLED = '1';
    const t0 = 1_770_000_000_000;
    const t1 = t0 + 2 * 24 * 60 * 60 * 1000;
    const t6 = t0 + 6 * 24 * 60 * 60 * 1000;
    const t8 = t0 + 8 * 24 * 60 * 60 * 1000;
    const future = new Date(t0 + 14 * 24 * 60 * 60 * 1000);

    expect(isTrialConfirmEnabled()).toBe(true);
    expect(isProTrialActive({ emailVerified: false, plan: 'free', trialEndsAt: future }, t0)).toBe(true);
    expect(verificationLinkExpiryLabel()).toBe('7 days');

    const first = issueVerificationToken({ email: 'student@uni.edu', nowMs: t0 });
    expect(first.expiresAt.getTime() - t0).toBe(VERIFICATION_LINK_TTL_MS);

    const second = issueVerificationToken({
      email: 'student@uni.edu',
      existingDbHash: first.dbHash,
      existingExpiry: first.expiresAt,
      nowMs: t1,
    });
    expect(second.dbHash).toBe(first.dbHash);

    const userRow = {
      email: 'student@uni.edu',
      verificationTokenHash: second.dbHash,
      verificationTokenExpiry: second.expiresAt,
    };
    expect(matchVerificationToken(userRow, first.token, t6)).toBe(second.dbHash);
    expect(matchVerificationToken(userRow, second.token, t6)).toBe(second.dbHash);
    expect(matchVerificationToken(userRow, first.token, t8)).toBeNull();
    expect(matchVerificationToken(userRow, second.token, t8)).toBe(second.dbHash);

    expect(() => assertVerifiedEmail(false, 'start a paid plan')).toThrow(
      /Please confirm your email address before you start a paid plan/,
    );
    expect(() => assertVerifiedEmail(true, 'start a paid plan')).not.toThrow();

    const mockDb = {
      user: {
        findUnique: vi.fn().mockResolvedValue({ emailVerified: false }),
      },
    };
    await expect(requireVerifiedEmail('u1', 'share a canvas publicly', mockDb as never)).rejects.toThrow(
      /Please confirm your email address before you share a canvas publicly/,
    );
  });
});
