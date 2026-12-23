import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type { Request, Response, NextFunction } from 'express';
import { createHash, randomBytes } from 'crypto';
import { createServer } from 'http';

// Password reset against a small stateful store, so each test reads back what
// is left on the account instead of which calls were made.

type Row = Record<string, unknown>;

const { db, prismaFake } = vi.hoisted(() => {
  const db = {
    user: [] as Row[],
    dashboardAccess: [] as Row[],
    codingCanvas: [] as Row[],
    canvasCollaborator: [] as Row[],
    canvasShare: [] as Row[],
    team: [] as Row[],
    teamMember: [] as Row[],
    userAiConfig: [] as Row[],
    integration: [] as Row[],
    accessHold: [] as Row[],
    emailPreference: [] as Row[],
    subscription: [] as Row[],
  };
  const relation: Record<string, (row: Row) => Row | null> = {
    canvas: (row) => db.codingCanvas.find((c) => c.id === row.canvasId) ?? null,
    dashboardAccess: (row) =>
      db.dashboardAccess.find((a) => a.id === row.dashboardAccessId || a.userId === row.id) ?? null,
    team: (row) => db.team.find((t) => t.id === row.teamId) ?? null,
  };
  function matches(row: Row | null, where: Row = {}): boolean {
    if (!row) return false;
    return Object.entries(where).every(([key, want]) => {
      if (key === 'OR') return (want as Row[]).some((w) => matches(row, w));
      if (key === 'canvasId_userId') return matches(row, want as Row);
      if (key in relation) {
        const w = want as Row;
        return matches(relation[key](row), 'is' in w ? (w.is as Row) : w);
      }
      if (want && typeof want === 'object' && 'not' in (want as Row)) return row[key] !== (want as Row).not;
      if (want && typeof want === 'object' && 'in' in (want as Row))
        return ((want as Row).in as unknown[]).includes(row[key]);
      return row[key] === want;
    });
  }
  const newestFirst = (rows: Row[], yes: boolean) => (yes ? rows.reverse() : rows);
  // The unique indexes the restore can meet.
  const taken: Record<string, (a: Row, b: Row) => boolean> = {
    canvasCollaborator: (a, b) => a.canvasId === b.canvasId && a.userId === b.userId,
    userAiConfig: (a, b) => a.userId === b.userId,
  };
  const model = (name: keyof typeof db) => ({
    findUnique: async ({ where, include }: { where: Row; include?: Row }) => {
      const row = db[name].find((r) => matches(r, where));
      if (!row) return null;
      return {
        ...row,
        ...(include?.dashboardAccess ? { dashboardAccess: relation.dashboardAccess(row) } : {}),
        ...(include?.subscription ? { subscription: null } : {}),
      };
    },
    // Rows are kept in the order they were made, so newest first is reversed.
    findMany: async ({ where, select, orderBy }: { where: Row; select?: Row; orderBy?: Row }) =>
      newestFirst(structuredClone(db[name].filter((r) => matches(r, where))), orderBy?.createdAt === 'desc').map((r) =>
        select ? Object.fromEntries(Object.keys(select).map((key) => [key, r[key]])) : r,
      ),
    findFirst: async ({ where }: { where: Row }) => db[name].find((r) => matches(r, where)) ?? null,
    count: async () => 0,
    create: async ({ data }: { data: Row }) => {
      const row = { id: `${name}-${db[name].length + 1}`, ...(name === 'accessHold' ? { answer: null } : {}), ...data };
      db[name].push(row);
      return row;
    },
    createMany: async ({ data }: { data: Row[] }) => {
      const fresh = data.filter((row) => !db[name].some((r) => r.id === row.id || taken[name]?.(r, row)));
      db[name].push(...fresh);
      return { count: fresh.length };
    },
    update: async ({ where, data }: { where: Row; data: Row }) => {
      const row = db[name].find((r) => matches(r, where));
      if (!row) throw new Error(`${name} not found`);
      return { ...Object.assign(row, data) };
    },
    updateMany: async ({ where, data }: { where: Row; data: Row }) => {
      const rows = db[name].filter((r) => matches(r, where));
      rows.forEach((r) => Object.assign(r, data));
      return { count: rows.length };
    },
    deleteMany: async ({ where }: { where: Row }) => {
      const gone = db[name].filter((r) => matches(r, where));
      db[name] = db[name].filter((r) => !gone.includes(r));
      return { count: gone.length };
    },
  });
  const prismaFake: Row = Object.fromEntries((Object.keys(db) as (keyof typeof db)[]).map((n) => [n, model(n)]));
  for (const name of ['canvasTranscript', 'canvasQuestion']) prismaFake[name] = { count: async () => 0 };
  prismaFake.$transaction = async (fn: (tx: unknown) => unknown) => {
    const before = structuredClone(db);
    try {
      return await fn(prismaFake);
    } catch (error) {
      Object.assign(db, before);
      throw error;
    }
  };
  return { db, prismaFake };
});

vi.hoisted(() => {
  process.env.GOOGLE_CLIENT_ID = 'test-google-client-id';
});
vi.mock('google-auth-library', () => ({
  OAuth2Client: class {
    verifyIdToken = async () => ({
      getPayload: () => ({ email: 'owner@example.com', name: 'Owner', sub: 'g-1', email_verified: true }),
    });
  },
}));
vi.mock('../../lib/prisma.js', () => ({ prisma: prismaFake }));
vi.mock('../../middleware/authLimiter.js', () => ({
  authLimiter: (_req: Request, _res: Response, next: NextFunction) => next(),
}));
vi.mock('../../middleware/auditLog.js', () => ({ logAudit: vi.fn() }));
vi.mock('bcryptjs', async (original) => {
  const { default: bcrypt } = await original<typeof import('bcryptjs')>();
  // Real hashing at the lowest cost, so the tests stay quick on a busy machine.
  return { default: { ...bcrypt, hash: (value: string) => bcrypt.hash(value, 4) } };
});
vi.mock('../../lib/email.js', () => ({
  RESET_LINK_LIFETIME_HOURS: 1,
  sendVerificationEmail: vi.fn().mockResolvedValue(true),
  sendPasswordResetEmail: vi.fn().mockResolvedValue(true),
}));
vi.mock('../../utils/seats.js', () => ({
  releaseUnusedSeats: vi.fn().mockResolvedValue(null),
  editorHasSeat: vi.fn().mockResolvedValue(true),
}));

import bcrypt from 'bcryptjs';
import request from 'supertest';
import express from 'express';
import cookieParser from 'cookie-parser';
import { io as connect, type Socket } from 'socket.io-client';
import { prisma } from '../../lib/prisma.js';
import { logAudit } from '../../middleware/auditLog.js';
import { releaseUnusedSeats } from '../../utils/seats.js';
import { emailVerificationRoutes } from '../../routes/emailVerificationRoutes.js';
import { authRoutes } from '../../routes/authRoutes.js';
import { userAuthRoutes } from '../../routes/userAuthRoutes.js';
import { errorHandler } from '../../middleware/errorHandler.js';
import { signUserToken } from '../../utils/jwt.js';
import { sendPasswordResetEmail } from '../../lib/email.js';
import { initSocketServer } from '../../lib/socket.js';

const sha = (value: string) => createHash('sha256').update(value).digest('hex');
const EMAIL = 'owner@example.com';
const oldPassword = randomBytes(12).toString('hex');
const newPassword = randomBytes(12).toString('hex');
const oldCode = randomBytes(12).toString('hex');

const app = express();
app.use(express.json());
app.use(cookieParser());
app.use('/api', authRoutes);
app.use('/api', userAuthRoutes);
app.use('/api', emailVerificationRoutes);
app.use(errorHandler);

async function seed(emailVerified: boolean) {
  Object.assign(db, {
    user: [
      {
        id: 'u1',
        email: EMAIL,
        name: 'Owner',
        role: 'researcher',
        plan: 'free',
        legacyPricing: false,
        emailVerified,
        passwordHash: await bcrypt.hash(oldPassword, 4),
        resetTokenHash: null,
        resetTokenExpiry: null,
        sessionsInvalidAt: null,
      },
      { id: 'u2', email: 'second@example.com', name: 'Second', sessionsInvalidAt: null },
      { id: 'u3', email: 'third@example.com', name: 'Third', sessionsInvalidAt: null },
    ],
    dashboardAccess: [
      {
        id: 'd1',
        userId: 'u1',
        accessCode: sha(oldCode),
        accessCodeHash: await bcrypt.hash(oldCode, 4),
        expiresAt: new Date('2099-12-31'),
      },
    ],
    codingCanvas: [
      { id: 'c1', userId: 'u1', dashboardAccessId: 'd1', deletedAt: null },
      { id: 'c2', userId: 'u2', dashboardAccessId: 'd2', deletedAt: null },
    ],
    canvasCollaborator: [
      { id: 'k1', canvasId: 'c1', userId: 'u2', role: 'editor', invitedBy: 'u1' },
      { id: 'k2', canvasId: 'c2', userId: 'u3', role: 'editor' },
    ],
    canvasShare: [
      { id: 's1', canvasId: 'c1' },
      { id: 's2', canvasId: 'c2' },
    ],
    team: [{ id: 't1', ownerId: 'u1' }],
    teamMember: [
      { id: 'm1', teamId: 't1', userId: 'u1' },
      { id: 'm2', teamId: 't1', userId: 'u2' },
    ],
    userAiConfig: [
      { id: 'a1', userId: 'u1' },
      { id: 'a2', userId: 'u2' },
    ],
    integration: [
      { id: 'i1', userId: 'u1' },
      { id: 'i2', userId: 'u2' },
    ],
    subscription: [],
    accessHold: [],
    emailPreference: [{ id: 'p1', userId: 'u1', lifecycle: true }],
  });
}

const ids = (name: keyof typeof db) => db[name].map((r) => r.id);

/** Ask for a reset the way a person does, and return the token from the email. */
async function requestReset(): Promise<string> {
  expect((await request(app).post('/api/auth/forgot-password').send({ email: EMAIL })).status).toBe(200);
  const link = String(vi.mocked(sendPasswordResetEmail).mock.calls.at(-1)?.[1]);
  return /token=([a-f0-9]+)/.exec(link)![1];
}
const reset = (token: string) =>
  request(app).post('/api/auth/reset-password').send({ email: EMAIL, token, newPassword });
const signIn = (password: string) => request(app).post('/api/auth/email-login').send({ email: EMAIL, password });

const GRANTS = ['userAiConfig', 'integration', 'canvasShare', 'canvasCollaborator', 'teamMember'] as const;
const onlyOthers = () => {
  expect(ids('userAiConfig')).toEqual(['a2']);
  expect(ids('integration')).toEqual(['i2']);
  expect(ids('canvasShare')).toEqual(['s2']);
  expect(ids('canvasCollaborator')).toEqual(['k2']);
  expect(ids('teamMember')).toEqual(['m1']);
  expect(ids('codingCanvas')).toEqual(['c1', 'c2']);
};
const me = (cookie: string[]) => request(app).get('/api/auth/me').set('Cookie', cookie);
const answer = (cookie: string[], value: unknown) =>
  request(app).post('/api/auth/access-review').set('Cookie', cookie).send({ answer: value });
const cookieOf = (res: request.Response) => res.headers['set-cookie'] as unknown as string[];

describe('password reset', () => {
  beforeEach(() => vi.clearAllMocks());

  it('address not confirmed: old sign-ins end, access pauses, and the reply asks who set it up', async () => {
    await seed(false);
    const session = `jwt=${signUserToken('u1', 'researcher', 'free')}`;
    const res = await reset(await requestReset());
    expect(res.status).toBe(200);
    expect(res.body.data.accessReview).toEqual({
      people: [{ name: 'Second', email: 'second@example.com' }],
      shareLinks: 1,
      aiKey: true,
      connections: 1,
    });
    expect(res.body.data.user).toMatchObject({ id: 'u1', emailVerified: true });
    onlyOthers();
    expect(releaseUnusedSeats).not.toHaveBeenCalled();

    expect((await signIn(oldPassword)).status).toBe(401);
    const again = '/api/auth/resend-verification';
    expect((await request(app).post(again).set('Cookie', session)).status).toBe(401);
    expect((await request(app).post(again).set('x-dashboard-code', oldCode)).status).toBe(401);
    // The reset itself signs the owner in, so they can answer.
    expect((await me(cookieOf(res))).status).toBe(200);
  });

  it('asks again at the next sign-in when the page was closed, and stays paused until then', async () => {
    await seed(false);
    await reset(await requestReset());
    const cookie = cookieOf(await signIn(newPassword));
    expect((await me(cookie)).body.data.accessReview.shareLinks).toBe(1);
    expect((await answer(cookie, 'maybe')).status).toBe(400);
    onlyOthers();
    expect((await me(cookie)).body.data.accessReview).not.toBeNull();
  });

  it('Yes puts everything back exactly as it was, in one press', async () => {
    await seed(false);
    const before = structuredClone(db);
    const cookie = cookieOf(await reset(await requestReset()));
    expect((await answer(cookie, 'yes')).status).toBe(200);
    for (const name of GRANTS) {
      expect(new Set(db[name].map((r) => JSON.stringify(r))), name).toEqual(
        new Set(before[name].map((r) => JSON.stringify(r))),
      );
    }
    expect((await me(cookie)).body.data.accessReview).toBeNull();
    // The old ways in stay closed whatever the answer.
    expect((await signIn(oldPassword)).status).toBe(401);
    expect(db.dashboardAccess[0].accessCode).not.toBe(sha(oldCode));
    expect(db.emailPreference[0].lifecycle).toBe(true);
  });

  it('Yes keeps a newer AI key and leaves out people and canvases deleted meanwhile', async () => {
    await seed(false);
    const cookie = cookieOf(await reset(await requestReset()));
    db.userAiConfig.push({ id: 'newer', userId: 'u1' });
    db.user = db.user.filter((u) => u.id !== 'u2');
    expect((await answer(cookie, 'yes')).status).toBe(200);
    expect(ids('userAiConfig')).toEqual(['a2', 'newer']);
    expect(ids('canvasCollaborator')).toEqual(['k2']);
    expect(ids('teamMember')).toEqual(['m1']);
    expect(ids('canvasShare')).toEqual(['s2', 's1']);
  });

  it('Yes keeps the newest AI key and role when the question was seen again in between', async () => {
    await seed(false);
    const cookie = cookieOf(await reset(await requestReset()));
    db.userAiConfig.push({ id: 'newer', userId: 'u1' });
    db.canvasCollaborator.push({ id: 'again', canvasId: 'c1', userId: 'u2', role: 'viewer', invitedBy: 'u1' });
    expect((await me(cookie)).body.data.accessReview.people).toHaveLength(1);
    onlyOthers();
    expect((await answer(cookie, 'yes')).status).toBe(200);
    expect(ids('userAiConfig')).toEqual(['a2', 'newer']);
    expect(ids('canvasCollaborator')).toEqual(['k2', 'again']);
  });

  it('No leaves it all off, keeps the record, stops optional email and frees the seats', async () => {
    await seed(false);
    const cookie = cookieOf(await reset(await requestReset()));
    expect((await answer(cookie, 'no')).status).toBe(200);
    onlyOthers();
    expect(db.accessHold).toHaveLength(1);
    expect(JSON.parse(db.accessHold[0].data as string).collaborators[0].id).toBe('k1');
    expect(db.emailPreference[0].lifecycle).toBe(false);
    expect(releaseUnusedSeats).toHaveBeenCalledWith('u1');
    expect((await me(cookie)).body.data.accessReview).toBeNull();
    // A later press, or an old open page, cannot bring it back.
    expect((await answer(cookie, 'yes')).status).toBe(200);
    onlyOthers();
  });

  it('asks nothing when nobody else has access', async () => {
    await seed(false);
    Object.assign(db, { canvasShare: [], canvasCollaborator: [], teamMember: [], userAiConfig: [], integration: [] });
    const res = await reset(await requestReset());
    expect(res.body.data).toBeUndefined();
    const signedIn = await signIn(newPassword);
    expect(signedIn.body.data.user.emailVerified).toBe(true);
    expect((await me(cookieOf(signedIn))).body.data.accessReview).toBeNull();
    expect(db.accessHold).toMatchObject([{ answer: 'yes' }]);
  });

  it.each(['yes', 'no'] as const)('access added by a request already running is paused too, then %s', async (reply) => {
    await seed(false);
    const cookie = cookieOf(await reset(await requestReset()));
    db.canvasShare.push({ id: 'late', canvasId: 'c1' });
    db.canvasCollaborator.push({ id: 'late', canvasId: 'c1', userId: 'u3', role: 'editor', invitedBy: 'u1' });
    const { accessReview } = (await me(cookie)).body.data;
    expect(accessReview.shareLinks).toBe(2);
    expect(accessReview.people).toHaveLength(2);
    onlyOthers();
    db.canvasShare.push({ id: 'later', canvasId: 'c1' });
    await answer(cookie, reply);
    expect(ids('canvasShare').sort()).toEqual(reply === 'yes' ? ['late', 'later', 's1', 's2'] : ['s2']);
    expect(ids('canvasCollaborator').sort()).toEqual(reply === 'yes' ? ['k1', 'k2', 'late'] : ['k2']);
  });

  it('a share link added between the read and the delete is not lost', async () => {
    await seed(false);
    const token = await requestReset();
    const read = prisma.canvasShare.findMany.bind(prisma.canvasShare) as (args: unknown) => Promise<unknown>;
    const spy = vi.spyOn(prisma.canvasShare, 'findMany').mockImplementationOnce((async (args: unknown) => {
      const rows = await read(args);
      db.canvasShare.push({ id: 'between', canvasId: 'c1' });
      return rows;
    }) as never);
    const cookie = cookieOf(await reset(token));
    spy.mockRestore();
    expect(ids('canvasShare')).toEqual(['s2', 'between']);
    expect((await me(cookie)).body.data.accessReview.shareLinks).toBe(2);
    onlyOthers();
    await answer(cookie, 'yes');
    expect(ids('canvasShare').sort()).toEqual(['between', 's1', 's2']);
  });

  it('a sign-in that started before the reset does not finish after it', async () => {
    await seed(false);
    const token = await requestReset();
    const compare = vi.spyOn(bcrypt, 'compare').mockImplementationOnce(async () => {
      await reset(token);
      return true;
    });
    const late = await signIn(oldPassword);
    compare.mockRestore();
    expect(late.status).toBe(401);
    expect(late.headers['set-cookie']).toBeUndefined();
  });

  it('a confirmed owner who forgot their password keeps everything', async () => {
    await seed(true);
    const before = structuredClone(db);
    const token = await requestReset();
    const res = await reset(token);
    expect(res.status).toBe(200);
    expect(res.body.data).toBeUndefined();
    expect(logAudit).not.toHaveBeenCalled();

    for (const name of [
      'userAiConfig',
      'integration',
      'canvasShare',
      'canvasCollaborator',
      'teamMember',
      'dashboardAccess',
    ] as const) {
      expect(db[name], name).toEqual(before[name]);
    }
    expect((await signIn(oldPassword)).status).toBe(401);
    const cookie = cookieOf(await signIn(newPassword));
    expect((await me(cookie)).body.data.accessReview).toBeNull();
  });

  it('asking for a link, a wrong link and an expired link change nothing', async () => {
    await seed(false);
    const token = await requestReset();
    expect((await reset(randomBytes(32).toString('hex'))).status).toBe(400);
    db.user[0].resetTokenExpiry = new Date(Date.now() - 1000);
    expect((await reset(token)).status).toBe(400);
    expect(ids('userAiConfig')).toEqual(['a1', 'a2']);
    expect(ids('canvasShare')).toEqual(['s1', 's2']);
    expect((await signIn(oldPassword)).status).toBe(200);
  });

  it('one link works once, even when sent twice together', async () => {
    await seed(false);
    const token = await requestReset();
    const statuses = (await Promise.all([reset(token), reset(token)])).map((r) => r.status).sort();
    expect(statuses).toEqual([200, 400]);
    expect((await reset(token)).status).toBe(400);
  });

  describe('live connections', () => {
    const http = createServer();
    const clients: Socket[] = [];
    let server: ReturnType<typeof initSocketServer>;

    beforeEach(async () => {
      server = initSocketServer(http);
      await new Promise<void>((done) => http.listen(0, done));
    });
    afterEach(async () => {
      clients.splice(0).forEach((c) => c.disconnect());
      await server.close();
    });

    async function join(userId: string, canvasId: string): Promise<Socket> {
      const { port } = http.address() as { port: number };
      const client = connect(`http://localhost:${port}`, {
        transports: ['websocket'],
        auth: { token: signUserToken(userId, 'researcher', 'free') },
        forceNew: true,
        reconnection: false,
      });
      clients.push(client);
      const joined = new Promise((done, fail) => {
        client.once('presence:current', done);
        client.once('connect_error', fail);
      });
      client.emit('canvas:join', { canvasId });
      await joined;
      return client;
    }

    it('close with the reset, and only on this account', async () => {
      await seed(false);
      const own = await join('u1', 'c1');
      const guest = await join('u2', 'c1');
      const elsewhere = await join('u2', 'c2');
      const closed = Promise.all([own, guest].map((c) => new Promise((done) => c.once('disconnect', done))));
      expect((await reset(await requestReset())).status).toBe(200);
      await closed;
      expect(elsewhere.connected).toBe(true);
    });
  });
});

describe('other ways the address is confirmed ask the same question', () => {
  beforeEach(() => vi.clearAllMocks());

  const google = () => request(app).post('/api/auth/google').send({ credential: 'google-token' });
  const verify = (decision: string) => {
    Object.assign(db.user[0], {
      verificationTokenHash: sha('link'),
      verificationTokenExpiry: new Date(Date.now() + 60_000),
    });
    return request(app).post('/api/auth/verify-email').send({ email: EMAIL, token: 'link', decision });
  };

  it('Google sign-in: everything is paused, old ways in are closed, and Yes puts it all back', async () => {
    await seed(false);
    const before = structuredClone(db);
    const session = [`jwt=${signUserToken('u1', 'researcher', 'free')}`];
    const res = await google();
    expect(res.status).toBe(200);
    expect(res.body.data.accountSecured).toBe(true);
    onlyOthers();
    expect((await me(session)).status).toBe(401);
    expect((await signIn(oldPassword)).status).toBe(401);
    expect(db.dashboardAccess[0].accessCode).not.toBe(sha(oldCode));

    const cookie = cookieOf(res);
    expect((await me(cookie)).body.data.accessReview).toMatchObject({ people: [{ name: 'Second' }], shareLinks: 1 });
    expect((await answer(cookie, 'yes')).status).toBe(200);
    for (const name of GRANTS) {
      expect(new Set(db[name].map((r) => JSON.stringify(r))), name).toEqual(
        new Set(before[name].map((r) => JSON.stringify(r))),
      );
    }
  });

  it('Google sign-in: No leaves it off, and the next sign-in asks nothing', async () => {
    await seed(false);
    expect((await answer(cookieOf(await google()), 'no')).status).toBe(200);
    onlyOthers();
    expect((await me(cookieOf(await google()))).body.data.accessReview).toBeNull();
  });

  it('Google sign-in on a confirmed account pauses and asks nothing', async () => {
    await seed(true);
    const before = structuredClone(db);
    const cookie = cookieOf(await google());
    expect((await me(cookie)).body.data.accessReview).toBeNull();
    for (const name of GRANTS) expect(db[name], name).toEqual(before[name]);
    expect((await signIn(oldPassword)).status).toBe(200);
  });

  it('a password sign-in that started before Google sign-in does not finish after it', async () => {
    await seed(false);
    const compare = vi.spyOn(bcrypt, 'compare').mockImplementationOnce(async () => {
      await google();
      return true;
    });
    const late = await signIn(oldPassword);
    compare.mockRestore();
    expect(late.status).toBe(401);
  });

  it('an access-code sign-in that started before a reset does not finish after it', async () => {
    await seed(false);
    db.dashboardAccess[0].role = 'researcher';
    const withCode = () => request(app).post('/api/auth').send({ dashboardCode: oldCode });
    expect((await withCode()).status).toBe(200);
    const token = await requestReset();
    const compare = vi.spyOn(bcrypt, 'compare').mockImplementationOnce(async () => {
      await reset(token);
      return true;
    });
    const late = await withCode();
    compare.mockRestore();
    expect(late.status).toBe(401);
    expect(late.headers['set-cookie']).toBeUndefined();
  });

  it('confirmation page, forgotten password: paused, then asked at the next sign-in', async () => {
    await seed(false);
    expect((await verify('reset')).body.data.outcome).toBe('reset_sent');
    onlyOthers();
    const link = String(vi.mocked(sendPasswordResetEmail).mock.calls.at(-1)?.[1]);
    expect((await reset(/token=([a-f0-9]+)/.exec(link)![1])).status).toBe(200);
    const cookie = cookieOf(await signIn(newPassword));
    expect((await me(cookie)).body.data.accessReview).toMatchObject({ shareLinks: 1, aiKey: true });
    expect((await answer(cookie, 'yes')).status).toBe(200);
    expect(ids('teamMember')).toHaveLength(2);
  });

  it('confirmation page, "No, this was not me": switched off, record kept, nothing more to ask', async () => {
    await seed(false);
    expect((await verify('no')).body.data.outcome).toBe('secured');
    onlyOthers();
    expect(db.accessHold).toMatchObject([{ userId: 'u1', answer: 'no' }]);
    expect((await me(cookieOf(await google()))).body.data.accessReview).toBeNull();
  });
});
