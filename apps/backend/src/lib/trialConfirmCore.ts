import crypto from 'node:crypto';

export const LEGACY_VERIFICATION_TTL_MS = 24 * 60 * 60 * 1000;
export const VERIFICATION_LINK_TTL_MS = 7 * 24 * 60 * 60 * 1000;

const V2_DB_PREFIX = 'v2:';
const V2_TOKEN_PREFIX = 'v2.';

function sha256Hex(value: string): string {
  return crypto.createHash('sha256').update(value).digest('hex');
}

/**
 * Default-OFF switch for QC-TRIAL-CONFIRM-1.
 * Set QC_TRIAL_CONFIRM_ENABLED=1 to enable.
 */
export function isTrialConfirmEnabled(): boolean {
  return process.env.QC_TRIAL_CONFIRM_ENABLED === '1';
}

/**
 * The fixed moment the switch was turned on, e.g. 2027-01-05T09:00:00Z. The
 * one-time trial (lib/oneTimeTrial.ts) is for trials that ended before it, so
 * set it once and never move it. Unset, unreadable or in the future: no grants.
 */
export function trialConfirmStartedAt(nowMs = Date.now()): Date | null {
  if (!isTrialConfirmEnabled()) return null;
  const startedAt = new Date(process.env.QC_TRIAL_CONFIRM_STARTED_AT || '');
  return startedAt.getTime() <= nowMs ? startedAt : null;
}

export function isProTrialActive(
  user: { emailVerified?: boolean | null; plan: string; trialEndsAt?: Date | null },
  nowMs = Date.now(),
): boolean {
  const emailGateSatisfied = isTrialConfirmEnabled() || user.emailVerified === true;
  return (
    emailGateSatisfied && user.plan === 'free' && user.trialEndsAt instanceof Date && user.trialEndsAt.getTime() > nowMs
  );
}

function verificationSigningKey(dbEpoch: string): Buffer {
  const secret = process.env.JWT_SECRET || 'qualcanvas-verification-signing-fallback';
  return crypto.createHmac('sha256', secret).update(dbEpoch).digest();
}

function signV2Token(email: string, dbEpoch: string, expMs: number, nonce: string): string {
  const normalizedEmail = email.toLowerCase().trim();
  const sig = crypto
    .createHmac('sha256', verificationSigningKey(dbEpoch))
    .update(`${normalizedEmail}|${expMs}|${nonce}`)
    .digest('hex');
  return `${V2_TOKEN_PREFIX}${expMs}.${nonce}.${sig}`;
}

export interface IssuedVerificationToken {
  token: string;
  dbHash: string;
  expiresAt: Date;
}

export function issueVerificationToken(opts: {
  email: string;
  existingDbHash?: string | null;
  existingExpiry?: Date | null;
  nowMs?: number;
}): IssuedVerificationToken {
  const nowMs = opts.nowMs ?? Date.now();
  if (!isTrialConfirmEnabled()) {
    const token = crypto.randomBytes(32).toString('hex');
    return {
      token,
      dbHash: sha256Hex(token),
      expiresAt: new Date(nowMs + LEGACY_VERIFICATION_TTL_MS),
    };
  }

  const dbHash =
    opts.existingDbHash && opts.existingDbHash.startsWith(V2_DB_PREFIX)
      ? opts.existingDbHash
      : `${V2_DB_PREFIX}${crypto.randomBytes(32).toString('hex')}`;
  const expMs = nowMs + VERIFICATION_LINK_TTL_MS;
  const maxExpiryMs =
    opts.existingExpiry instanceof Date && opts.existingExpiry.getTime() > expMs
      ? opts.existingExpiry.getTime()
      : expMs;
  const nonce = crypto.randomBytes(12).toString('hex');
  const token = signV2Token(opts.email, dbHash, expMs, nonce);

  return {
    token,
    dbHash,
    expiresAt: new Date(maxExpiryMs),
  };
}

export function matchVerificationToken(
  user: {
    email: string;
    verificationTokenHash: string | null;
    verificationTokenExpiry: Date | null;
  },
  token: string,
  nowMs = Date.now(),
): string | null {
  if (!user.verificationTokenHash || !user.verificationTokenExpiry) return null;
  if (user.verificationTokenExpiry.getTime() <= nowMs) return null;

  if (token.startsWith(V2_TOKEN_PREFIX)) {
    if (!user.verificationTokenHash.startsWith(V2_DB_PREFIX)) return null;
    const parts = token.split('.');
    if (parts.length !== 4) return null;
    const [, expRaw, nonce, sig] = parts;
    const expMs = Number(expRaw);
    if (!Number.isFinite(expMs) || expMs <= nowMs) return null;
    if (!/^[a-f0-9]{24}$/.test(nonce) || !/^[a-f0-9]{64}$/.test(sig)) return null;
    const expected = signV2Token(user.email, user.verificationTokenHash, expMs, nonce);
    const a = Buffer.from(token);
    const b = Buffer.from(expected);
    return a.length === b.length && crypto.timingSafeEqual(a, b) ? user.verificationTokenHash : null;
  }

  const a = Buffer.from(user.verificationTokenHash);
  const b = Buffer.from(sha256Hex(token));
  return a.length === b.length && crypto.timingSafeEqual(a, b) ? user.verificationTokenHash : null;
}

export function verificationLinkExpiryLabel(): string {
  return isTrialConfirmEnabled() ? '7 days' : '24 hours';
}
