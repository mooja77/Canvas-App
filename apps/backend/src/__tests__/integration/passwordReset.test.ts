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
      return row[key] === want;
    });
  }
  const model = (name: keyof typeof db) => ({
    findUnique: async ({ where, include }: { where: Row; include?: Row }) => {
      const row = db[name].find((r) => matches(r, where));
      if (!row) return null;
      return include?.dashboardAccess ? { ...row, dashboardAccess: relation.dashboardAccess(row) } : { ...row };
    },
    findMany: async ({ where }: { where: Row }) => db[name].filter((r) => matches(r, where)),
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
app.use('/api', userAuthRoutes);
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
      { id: 'k1', canvasId: 'c1', userId: 'u2', role: 'editor' },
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

describe('password reset', () => {
  beforeEach(() => vi.clearAllMocks());

  it('leaves only the new password on an account whose address was never confirmed', async () => {
    await seed(false);
    const session = `jwt=${signUserToken('u1', 'researcher', 'free')}`;
    const token = await requestReset();
    expect((await reset(token)).status).toBe(200);

    expect(ids('userAiConfig')).toEqual(['a2']);
    expect(ids('integration')).toEqual(['i2']);
    expect(ids('canvasShare')).toEqual(['s2']);
    expect(ids('canvasCollaborator')).toEqual(['k2']);
    expect(ids('teamMember')).toEqual(['m1']);
    // The research itself stays.
    expect(ids('codingCanvas')).toEqual(['c1', 'c2']);

    expect((await signIn(oldPassword)).status).toBe(401);
    const signedIn = await signIn(newPassword);
    expect(signedIn.status).toBe(200);
    expect(signedIn.body.data.user.emailVerified).toBe(true);
    const again = '/api/auth/resend-verification';
    expect((await request(app).post(again).set('Cookie', session)).status).toBe(401);
    expect((await request(app).post(again).set('x-dashboard-code', oldCode)).status).toBe(401);
    expect((await request(app).post(again).set('Cookie', signedIn.headers['set-cookie'])).status).toBe(200);
  });

  it('a confirmed owner who forgot their password keeps everything', async () => {
    await seed(true);
    const before = structuredClone(db);
    const token = await requestReset();
    expect((await reset(token)).status).toBe(200);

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
    expect((await signIn(newPassword)).status).toBe(200);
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
