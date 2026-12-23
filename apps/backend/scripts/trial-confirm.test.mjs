import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import test from 'node:test';
import { pathToFileURL } from 'node:url';

const root = resolve(import.meta.dirname, '../../..');
const core = await import(
  pathToFileURL(resolve(root, 'apps/backend/src/lib/trialConfirmCore.ts')).href
);

function withSwitch(val, fn) {
  const prev = process.env.QC_TRIAL_CONFIRM_ENABLED;
  try {
    if (val === undefined) delete process.env.QC_TRIAL_CONFIRM_ENABLED;
    else process.env.QC_TRIAL_CONFIRM_ENABLED = val;
    return fn();
  } finally {
    if (prev === undefined) delete process.env.QC_TRIAL_CONFIRM_ENABLED;
    else process.env.QC_TRIAL_CONFIRM_ENABLED = prev;
  }
}

test('switch defaults OFF and keeps existing unverified trial behavior when OFF', () => {
  const future = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
  withSwitch(undefined, () => {
    assert.equal(core.isTrialConfirmEnabled(), false);
    assert.equal(core.isProTrialActive({ emailVerified: false, plan: 'free', trialEndsAt: future }), false);
    assert.equal(core.isProTrialActive({ emailVerified: true, plan: 'free', trialEndsAt: future }), true);
    assert.equal(core.verificationLinkExpiryLabel(), '24 hours');
  });
  withSwitch('true', () => {
    assert.equal(core.isTrialConfirmEnabled(), false);
  });
});

test('with switch ON, Pro trial works from sign-up before email confirmation and stops after expiry', () => {
  const now = 1_770_000_000_000;
  const future = new Date(now + 14 * 24 * 60 * 60 * 1000);
  const past = new Date(now - 1_000);
  withSwitch('1', () => {
    assert.equal(core.isTrialConfirmEnabled(), true);
    assert.equal(core.isProTrialActive({ emailVerified: false, plan: 'free', trialEndsAt: future }, now), true);
    assert.equal(core.isProTrialActive({ emailVerified: false, plan: 'free', trialEndsAt: past }, now), false);
    assert.equal(core.isProTrialActive({ emailVerified: false, plan: 'pro', trialEndsAt: future }, now), false);
    assert.equal(core.verificationLinkExpiryLabel(), '7 days');
  });
});

test('7-day multi-link verification: any unexpired link works, resending never kills an earlier link', () => {
  const t0 = 1_770_000_000_000;
  const t1 = t0 + 2 * 24 * 60 * 60 * 1000; // day 2 resend
  const t6 = t0 + 6 * 24 * 60 * 60 * 1000; // day 6: both links still valid
  const t8 = t0 + 8 * 24 * 60 * 60 * 1000; // day 8: link 1 expired, link 2 still valid

  withSwitch('1', () => {
    const first = core.issueVerificationToken({ email: 'researcher@example.edu', nowMs: t0 });
    assert.equal(first.expiresAt.getTime() - t0, 7 * 24 * 60 * 60 * 1000);
    assert.ok(first.token.startsWith('v2.'));

    const second = core.issueVerificationToken({
      email: 'researcher@example.edu',
      existingDbHash: first.dbHash,
      existingExpiry: first.expiresAt,
      nowMs: t1,
    });
    assert.equal(second.dbHash, first.dbHash, 'resend must preserve v2 epoch so earlier links survive');
    assert.notEqual(second.token, first.token);
    assert.equal(second.expiresAt.getTime() - t1, 7 * 24 * 60 * 60 * 1000);

    const dbUser = {
      email: 'researcher@example.edu',
      verificationTokenHash: second.dbHash,
      verificationTokenExpiry: second.expiresAt,
    };

    // On day 6, BOTH link 1 and link 2 match and return the DB hash for atomic consume
    assert.equal(core.matchVerificationToken(dbUser, first.token, t6), second.dbHash);
    assert.equal(core.matchVerificationToken(dbUser, second.token, t6), second.dbHash);

    // On day 8, link 1 has expired (>7 days from t0) while link 2 is still valid (<7 days from t1)
    assert.equal(core.matchVerificationToken(dbUser, first.token, t8), null);
    assert.equal(core.matchVerificationToken(dbUser, second.token, t8), second.dbHash);

    // Wrong email cannot use either link
    assert.equal(
      core.matchVerificationToken({ ...dbUser, email: 'other@example.edu' }, second.token, t6),
      null,
    );

    // After confirmation clears verificationTokenHash, no link works
    assert.equal(
      core.matchVerificationToken({ ...dbUser, verificationTokenHash: null }, second.token, t6),
      null,
    );
  });
});

test('confirming email never restarts trialEndsAt', () => {
  const verifyRoute = readFileSync(
    resolve(root, 'apps/backend/src/routes/emailVerificationRoutes.ts'),
    'utf8',
  );
  assert.doesNotMatch(verifyRoute, /trialEndsAt/);
  assert.match(verifyRoute, /matchVerificationToken\(user,\s*token\)/);
});

test('every sensitive action checks emailVerified directly (not the plan)', () => {
  const checks = [
    ['apps/backend/src/routes/shareRoutes.ts', /requireVerifiedEmail\(userId,\s*'share a canvas publicly'\)/],
    ['apps/backend/src/routes/collaborationRoutes.ts', /requireVerifiedEmail\(userId,\s*'invite collaborators'\)/],
    ['apps/backend/src/routes/collaborationRoutes.ts', /if\s*\(!targetUser\.emailVerified\)/],
    ['apps/backend/src/routes/teamRoutes.ts', /requireVerifiedEmail\(userId,\s*'create a team'\)/],
    ['apps/backend/src/routes/teamRoutes.ts', /requireVerifiedEmail\(userId,\s*'invite team members'\)/],
    ['apps/backend/src/routes/teamRoutes.ts', /if\s*\(!targetUser\.emailVerified\)/],
    ['apps/backend/src/routes/billingRoutes.ts', /assertVerifiedEmail\(user\.emailVerified,\s*'start a paid plan'\)/],
    ['apps/backend/src/routes/billingRoutes.ts', /assertVerifiedEmail\(user\.emailVerified,\s*'manage billing'\)/],
    ['apps/backend/src/routes/billingRoutes.ts', /plan === 'student' && \(!user\.emailVerified \|\| !isAcademicEmail\(user\.email\)\)/],
    ['apps/backend/src/routes/billingRoutes.ts', /user\.emailVerified &&\s*isAcademicEmail\(user\.email\)/],
    ['apps/backend/src/routes/seatRoutes.ts', /requireVerifiedEmail\(ownerId,\s*'change paid seats'\)/],
    ['apps/backend/src/routes/seatRoutes.ts', /requireVerifiedEmail\(ownerId,\s*'upgrade to a paid Team plan'\)/],
    ['apps/backend/src/routes/reportRoutes.ts', /requireVerifiedEmail\(userId,\s*'schedule report emails'\)/],
    ['apps/backend/src/routes/reportRoutes.ts', /requireVerifiedEmail\(userId,\s*'enable report emails'\)/],
    ['apps/backend/src/jobs/reportScheduler.ts', /isTrialConfirmEnabled\(\) && schedule\.user\?\.emailVerified !== true/],
    ['apps/backend/src/lib/lifecycleEmail.ts', /if\s*\(!currentUser\?\.emailVerified/],
    ['apps/backend/src/lib/trialExpiryNotice.ts', /if\s*\(user\.emailVerified !== true\)/],
  ];
  for (const [relPath, pattern] of checks) {
    const content = readFileSync(resolve(root, relPath), 'utf8');
    assert.match(content, pattern, `Expected ${relPath} to match ${pattern}`);
  }
});

test('frontend confirm line uses exact copy, inline non-covering layout, and default-off switch', () => {
  const sw = readFileSync(resolve(root, 'apps/frontend/src/utils/trialConfirmSwitch.ts'), 'utf8');
  assert.match(sw, /import\.meta\.env\.VITE_QC_TRIAL_CONFIRM_ENABLED === 'true'/);

  const page = readFileSync(resolve(root, 'apps/frontend/src/pages/CanvasPage.tsx'), 'utf8');
  assert.match(page, /Confirm your email when you have a minute\./);
  assert.match(page, /'Send again'/);
  assert.match(page, /data-testid="confirm-email-line"[\s\S]{0,160}flex-shrink-0/);
  assert.doesNotMatch(page, /data-testid="confirm-email-line"[\s\S]{0,160}\b(fixed|absolute)\b/);
});
