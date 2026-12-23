import { describe, it, expect, vi, beforeEach, afterEach, type Mock } from 'vitest';
import type { Request, Response, NextFunction } from 'express';

// QC_TRIAL_CONFIRM_ENABLED through the real routes and the real auth
// middleware, against a small store that remembers what was written.

type Row = Record<string, unknown>;
type Where = Record<string, unknown>;

const { db, prismaFake, stripe } = vi.hoisted(() => {
  const db = { user: [] as Row[], access: [] as Row[], audit: [] as Row[] };
  const same = (a: unknown, b: unknown) => (a instanceof Date && b instanceof Date ? +a === +b : a === b);
  const matches = (row: Row, where: Where) =>
    Object.entries(where).every(([key, want]) =>
      key === 'subscription' ? !row.subscription : key === 'dashboardAccess' ? true : same(row[key], want),
    );
  const user = {
    findUnique: vi.fn(async ({ where }: { where: Where }) => {
      const row = db.user.find((r) => matches(r, where));
      return row
        ? {
            subscription: null,
            legacyPricing: false,
            ...row,
            dashboardAccess: db.access.find((a) => a.userId === row.id) ?? null,
          }
        : null;
    }),
    create: vi.fn(async ({ data }: { data: Row }) => {
      const row = { id: `new-${db.user.length}`, role: 'researcher', emailVerified: false, ...data };
      db.user.push(row);
      return row;
    }),
    update: vi.fn(async ({ where, data }: { where: Where; data: Row }) =>
      Object.assign(db.user.find((r) => matches(r, where))!, data),
    ),
    updateMany: vi.fn(async ({ where, data }: { where: Where; data: Row }) => {
      const rows = db.user.filter((r) => matches(r, where));
      rows.forEach((r) => Object.assign(r, data));
      return { count: rows.length };
    }),
  };
  const gone = { findMany: async () => [], deleteMany: async () => ({ count: 0 }) };
  const prismaFake: Row = {
    user,
    dashboardAccess: {
      findFirst: async ({ where }: { where: Where }) => db.access.find((a) => matches(a, where)) ?? null,
      findUnique: async ({ where }: { where: Where }) => db.access.find((a) => matches(a, where)) ?? null,
      updateMany: async ({ where, data }: { where: Where; data: Row }) => {
        const rows = db.access.filter((a) => matches(a, where));
        rows.forEach((a) => Object.assign(a, data));
        return { count: rows.length };
      },
    },
    auditLog: {
      create: async ({ data }: { data: Row }) => db.audit.push(data),
      findFirst: async ({ where }: { where: { actorId: string; OR: [{ action: { in: string[] } }, Row] } }) =>
        db.audit.find(
          (a) =>
            a.actorId === where.actorId &&
            (where.OR[0].action.in.includes(a.action as string) || matches(a, where.OR[1])),
        ) ?? null,
    },
    subscription: { findUnique: async () => null },
    emailPreference: { findUnique: async () => null, updateMany: async () => ({ count: 0 }) },
    codingCanvas: {
      count: async () => 0,
      findUnique: async () => ({ id: 'c1', userId: 'u1', dashboardAccessId: 'd1', deletedAt: null }),
      findMany: async () => [],
      updateMany: async () => ({ count: 0 }),
    },
    canvasTranscript: { count: async () => 0 },
    canvasQuestion: { count: async () => 0 },
    canvasShare: { count: async () => 0, create: async ({ data }: { data: Row }) => ({ id: 's1', ...data }), ...gone },
    canvasCollaborator: gone,
    teamMember: gone,
    userAiConfig: gone,
    integration: gone,
    accessHold: { ...gone, findFirst: async () => null, create: async ({ data }: { data: Row }) => data },
    team: { create: async ({ data }: { data: Row }) => ({ id: 't1', ...data }) },
    reportSchedule: { create: async ({ data }: { data: Row }) => ({ id: 'r1', ...data }) },
  };
  prismaFake.$transaction = async (fn: (tx: unknown) => unknown) => fn(prismaFake);
  const stripe = {
    prices: { retrieve: vi.fn(async () => Promise.reject(new Error('reached Stripe'))) },
    billingPortal: { sessions: { create: vi.fn(async () => ({ url: 'https://billing.example/portal' })) } },
  };
  return { db, prismaFake, stripe };
});

vi.mock('../../lib/prisma.js', () => ({ prisma: prismaFake }));
vi.mock('../../lib/stripe.js', () => ({ getStripe: () => stripe }));
vi.mock('../../middleware/authLimiter.js', () => ({
  authLimiter: (_req: Request, _res: Response, next: NextFunction) => next(),
}));
vi.mock('bcryptjs', async (original) => {
  const { default: bcrypt } = await original<typeof import('bcryptjs')>();
  // Real hashing at the lowest cost, so the tests stay quick on a busy machine.
  return { default: { ...bcrypt, hash: (value: string) => bcrypt.hash(value, 4) } };
});
vi.mock('../../lib/email.js', () => ({
  RESET_LINK_LIFETIME_HOURS: 1,
  sendVerificationEmail: vi.fn().mockResolvedValue(true),
  sendPasswordResetEmail: vi.fn().mockResolvedValue(true),
  sendTeamInviteEmail: vi.fn().mockResolvedValue(true),
  sendEmailWithResult: vi.fn().mockResolvedValue({ accepted: true }),
}));
const { google } = vi.hoisted(() => {
  process.env.GOOGLE_CLIENT_ID = 'test-client';
  return { google: vi.fn() };
});
vi.mock('google-auth-library', () => ({
  OAuth2Client: class {
    verifyIdToken = google;
  },
}));

import { createHash, randomBytes } from 'crypto';
import bcrypt from 'bcryptjs';
import request from 'supertest';
import express from 'express';
import cookieParser from 'cookie-parser';
import { auth } from '../../middleware/auth.js';
import { userAuthRoutes } from '../../routes/userAuthRoutes.js';
import { emailVerificationRoutes } from '../../routes/emailVerificationRoutes.js';
import { billingRoutes } from '../../routes/billingRoutes.js';
import { shareRoutes } from '../../routes/shareRoutes.js';
import { collaborationRoutes } from '../../routes/collaborationRoutes.js';
import { teamRoutes } from '../../routes/teamRoutes.js';
import { reportRoutes } from '../../routes/reportRoutes.js';
import { seatRoutes } from '../../routes/seatRoutes.js';
import { errorHandler } from '../../middleware/errorHandler.js';
import { signUserToken, signResearcherToken } from '../../utils/jwt.js';
import * as email from '../../lib/email.js';

const app = express();
app.use(express.json());
app.use(cookieParser());
app.use('/api', userAuthRoutes, emailVerificationRoutes, billingRoutes);
app.use('/api', auth, shareRoutes, collaborationRoutes, teamRoutes, reportRoutes, seatRoutes);
app.use(errorHandler);

const DAY = 24 * 60 * 60 * 1000;
const EMAIL = 'researcher@example.com';
const password = randomBytes(12).toString('hex');
const linkToken = randomBytes(32).toString('hex');
const ago = (days: number) => new Date(Date.now() - days * DAY);

async function account(fields: Row = {}) {
  db.user = [
    {
      id: 'u1',
      email: EMAIL,
      name: 'Researcher',
      role: 'researcher',
      plan: 'free',
      emailVerified: false,
      passwordHash: await bcrypt.hash(password, 4),
      trialEndsAt: ago(30),
      createdAt: ago(44),
      sessionsInvalidAt: null,
      stripeCustomerId: null,
      verificationTokenHash: createHash('sha256').update(linkToken).digest('hex'),
      verificationTokenExpiry: new Date(Date.now() + DAY),
      ...fields,
    },
  ];
  db.access = [{ id: 'd1', userId: 'u1', name: 'Researcher', role: 'researcher', expiresAt: new Date('2099-12-31') }];
  db.audit = [];
}

const trialDaysLeft = () => (+(db.user[0].trialEndsAt as Date) - Date.now()) / DAY;
const signIn = () => request(app).post('/api/auth/email-login').send({ email: EMAIL, password });
const session = () => `jwt=${signUserToken('u1', 'researcher', 'free')}`;
const me = () => request(app).get('/api/auth/me').set('Cookie', session());

beforeEach(async () => {
  vi.clearAllMocks();
  vi.stubEnv('QC_TRIAL_CONFIRM_ENABLED', '1');
  vi.stubEnv('QC_TRIAL_CONFIRM_STARTED_AT', ago(1).toISOString());
  await account();
});
afterEach(() => vi.unstubAllEnvs());

describe('one-time trial for people who signed up earlier and never confirmed', () => {
  it('starts at password sign-in, lasts 14 days, sends no email', async () => {
    expect((await signIn()).status).toBe(200);
    expect(trialDaysLeft()).toBeCloseTo(14, 2);
    const profile = await me();
    expect(profile.body.data.user.effectivePlan).toBe('pro');
    for (const send of Object.values(email)) if (vi.isMockFunction(send)) expect(send).not.toHaveBeenCalled();
  });

  it('starts for someone already signed in, and the plan header agrees with the profile', async () => {
    const res = await me();
    expect(res.body.data.user.effectivePlan).toBe('pro');
    expect(res.headers['x-user-plan']).toBe('pro');
    expect(+new Date(res.body.data.user.trialEndsAt)).toBe(+(db.user[0].trialEndsAt as Date));
    expect(trialDaysLeft()).toBeCloseTo(14, 2);
  });

  it('happens once: not again after it ends, and once when two requests arrive together', async () => {
    await Promise.all([me(), me(), signIn()]);
    // Sign-in also makes a no-change update on the password, so count only the trial writes.
    const { updateMany } = prismaFake.user as { updateMany: Mock<(args: { data: Row }) => Promise<{ count: number }>> };
    const counts = await Promise.all(
      updateMany.mock.results.filter((_r, i) => 'trialEndsAt' in updateMany.mock.calls[i][0].data).map((r) => r.value),
    );
    expect(counts.filter((c) => c.count === 1)).toHaveLength(1);

    vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + 15 * DAY });
    try {
      const ended = db.user[0].trialEndsAt;
      await signIn();
      expect((await me()).body.data.user.effectivePlan).toBe('free');
      expect(db.user[0].trialEndsAt).toBe(ended);
    } finally {
      vi.useRealTimers();
    }
  });

  it('is given before Google marks the address confirmed', async () => {
    google.mockResolvedValue({
      getPayload: () => ({ email: EMAIL, name: 'Researcher', sub: 'g1', email_verified: true }),
    });
    expect((await request(app).post('/api/auth/google').send({ credential: 'x' })).status).toBe(200);
    expect(db.user[0].emailVerified).toBe(true);
    expect(trialDaysLeft()).toBeCloseTo(14, 2);
  });

  it('is given before a password reset marks the address confirmed', async () => {
    await account({
      resetTokenHash: createHash('sha256').update(linkToken).digest('hex'),
      resetTokenExpiry: new Date(Date.now() + DAY),
    });
    const res = await request(app)
      .post('/api/auth/reset-password')
      .send({ email: EMAIL, token: linkToken, newPassword: randomBytes(12).toString('hex') });
    expect(res.status).toBe(200);
    expect(db.user[0].emailVerified).toBe(true);
    expect(trialDaysLeft()).toBeCloseTo(14, 2);
  });

  it.each(['yes', 'reset'])(
    'is given before the confirmation page (%s) marks the address confirmed',
    async (decision) => {
      const res = await request(app)
        .post('/api/auth/verify-email')
        .send({ email: EMAIL, token: linkToken, decision, password });
      expect(res.status).toBe(200);
      expect(db.user[0].emailVerified).toBe(true);
      expect(trialDaysLeft()).toBeCloseTo(14, 2);
    },
  );

  it('goes to someone who only changed their password', async () => {
    await account({ sessionsInvalidAt: ago(20) });
    await signIn();
    expect(trialDaysLeft()).toBeCloseTo(14, 2);
  });

  it.each([
    ['confirmed by link', { action: 'auth.email_verified' }],
    ['confirmed by Google', { action: 'auth.unverified_account_claimed' }],
    ['signed up with Google', { action: 'auth.signup', path: '/api/auth/google' }],
  ])('not again for someone who %s, had the trial and then changed address', async (_how, row) => {
    await account({ sessionsInvalidAt: ago(5) });
    db.audit = [{ actorId: 'u1', ...row }];
    await signIn();
    expect(trialDaysLeft()).toBeLessThan(0);
  });

  it('not for a changed address on an account older than the audit log', async () => {
    await account({ sessionsInvalidAt: ago(5), createdAt: ago(200), trialEndsAt: ago(186) });
    await signIn();
    expect(trialDaysLeft()).toBeLessThan(0);
  });

  it.each([
    ['already confirmed', { emailVerified: true }],
    ['a past subscriber', { subscription: { id: 'sub', status: 'canceled' } }],
    ['without a trial on record', { trialEndsAt: null }],
    ['whose trial ended after the switch-on date', { trialEndsAt: ago(0.5) }],
  ])('not for an account %s', async (_what, fields) => {
    await account(fields);
    const before = db.user[0].trialEndsAt;
    await signIn();
    expect(db.user[0].trialEndsAt).toBe(before);
  });

  it.each([
    ['the switch is off', 'QC_TRIAL_CONFIRM_ENABLED'],
    ['no switch-on date is set', 'QC_TRIAL_CONFIRM_STARTED_AT'],
  ])('not when %s', async (_why, name) => {
    vi.stubEnv(name, '');
    await signIn();
    await me();
    expect(trialDaysLeft()).toBeLessThan(0);
  });
});

describe('what an unconfirmed account can and cannot do', () => {
  const blocked = [
    ['share', '/api/canvas/c1/share', {}],
    ['invite a collaborator', '/api/canvas/c1/collaborators', { email: 'colleague@example.com' }],
    ['create a team', '/api/teams', { name: 'Lab' }],
    ['schedule report emails', '/api/reports/schedule', { frequency: 'weekly' }],
    ['start a paid plan', '/api/billing/create-checkout', { priceId: 'price_x' }],
    ['change seats', '/api/billing/seats', { quantity: 2 }],
  ] as const;
  const post = (path: string, body: object, cookie = session()) =>
    request(app).post(path).set('Cookie', cookie).send(body);

  it.each(blocked)('cannot %s', async (_what, path, body) => {
    await account({ trialEndsAt: new Date(Date.now() + 5 * DAY), plan: path === '/api/teams' ? 'team' : 'free' });
    const res = await post(path, body);
    expect(res.status).toBe(403);
    expect(res.body.code).toBe('EMAIL_VERIFICATION_REQUIRED');
    expect(stripe.prices.retrieve).not.toHaveBeenCalled();
  });

  it.each(blocked)(
    'is not stopped by this check when confirmed, or with the switch off (%s)',
    async (_w, path, body) => {
      await account({ emailVerified: true });
      expect((await post(path, body)).body.code).not.toBe('EMAIL_VERIFICATION_REQUIRED');
      await account();
      vi.stubEnv('QC_TRIAL_CONFIRM_ENABLED', '');
      expect((await post(path, body)).body.code).not.toBe('EMAIL_VERIFICATION_REQUIRED');
    },
  );

  it.each(blocked.slice(0, 2))(
    'cannot %s from an access-code session on the same account',
    async (_what, path, body) => {
      const code = `jwt=${signResearcherToken('d1', 'researcher')}`;
      const res = await post(path, body, code);
      expect(res.status).toBe(403);
      expect(res.body.code).toBe('EMAIL_VERIFICATION_REQUIRED');
    },
  );

  it('an access code with no email account behind it can still share', async () => {
    db.access[0].userId = null;
    const res = await post('/api/canvas/c1/share', {}, `jwt=${signResearcherToken('d1', 'researcher')}`);
    expect(res.status).toBe(201);
  });

  it('a paying customer who changed address can still open billing', async () => {
    await account({ plan: 'pro', stripeCustomerId: 'cus_1' });
    const res = await post('/api/billing/create-portal', {});
    expect(res.status).toBe(200);
    expect(res.body.data.url).toBe('https://billing.example/portal');
  });
});

describe('linking an email to an access code', () => {
  it.each([
    ['1', 7],
    ['', 1],
  ])('sends a link that works for as long as the email says (switch "%s": %i days)', async (enabled, days) => {
    vi.stubEnv('QC_TRIAL_CONFIRM_ENABLED', enabled);
    db.access[0].userId = null;
    const res = await request(app)
      .post('/api/auth/link-account')
      .set('Cookie', `jwt=${signResearcherToken('d1', 'researcher')}`)
      .send({ email: 'linked@example.com', password, name: 'Linked' });
    expect(res.status).toBe(200);
    const [to, link] = vi.mocked(email.sendVerificationEmail).mock.calls[0];
    const token = new URLSearchParams(link.split('#')[1]).get('token');

    vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + (days - 0.1) * DAY });
    try {
      const body = { email: to, token, decision: 'yes', password };
      expect((await request(app).post('/api/auth/verify-email').send(body)).status).toBe(200);
    } finally {
      vi.useRealTimers();
    }
  });
});
