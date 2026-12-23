/**
 * Password reset on a real database: the pause and the restore go through
 * stored JSON, which a mocked Prisma cannot vouch for (dates, unique indexes,
 * foreign keys, row locks). Skipped unless QC_INTEGRATION_DATABASE_URL points
 * at a migrated database (see postgres-races.test.ts for the commands).
 */
import { describe, it, expect, vi, beforeEach, afterAll } from 'vitest';

const DB_URL = vi.hoisted(() => {
  const url = process.env.QC_INTEGRATION_DATABASE_URL;
  if (url) process.env.DATABASE_URL = url;
  return url;
});

import { randomUUID } from 'crypto';
import { prisma } from '../../lib/prisma.js';
import { resetPasswordWithToken } from '../../lib/accountClaim.js';
import { answerAccessReview, getAccessReview, isAccessPaused, reviewAccess } from '../../lib/accessHold.js';

describe.skipIf(!DB_URL)('password reset on Postgres', () => {
  const made: string[] = [];
  let owner = '';
  let guest = '';
  let canvasId = '';

  const user = async (name: string) => {
    const created = await prisma.user.create({
      data: {
        email: `reset-${randomUUID()}@qualcanvas.test`,
        passwordHash: 'old-hash',
        name,
        plan: 'team',
        resetTokenHash: 'link',
        dashboardAccess: {
          create: { accessCode: randomUUID(), name, role: 'researcher', expiresAt: new Date('2099-12-31') },
        },
      },
      include: { dashboardAccess: true },
    });
    made.push(created.id);
    return created;
  };

  const grants = async () => ({
    collaborators: await prisma.canvasCollaborator.findMany({ where: { canvasId } }),
    shares: await prisma.canvasShare.findMany({ where: { canvasId } }),
    members: await prisma.teamMember.findMany({ where: { team: { ownerId: owner } }, orderBy: { role: 'asc' } }),
    ai: await prisma.userAiConfig.findMany({ where: { userId: owner } }),
    integrations: await prisma.integration.findMany({ where: { userId: owner } }),
  });

  beforeEach(async () => {
    const o = await user('Owner');
    const g = await user('Guest');
    owner = o.id;
    guest = g.id;
    const canvas = await prisma.codingCanvas.create({
      data: { name: 'Canvas', userId: owner, dashboardAccessId: o.dashboardAccess!.id },
    });
    canvasId = canvas.id;
    const past = new Date('2026-05-04T10:20:30.456Z');
    await prisma.canvasCollaborator.create({ data: { canvasId, userId: guest, invitedBy: owner, createdAt: past } });
    await prisma.canvasShare.create({
      data: { canvasId, shareCode: randomUUID(), createdBy: owner, expiresAt: new Date('2027-05-04'), createdAt: past },
    });
    await prisma.team.create({
      data: {
        name: 'Lab',
        ownerId: owner,
        members: {
          create: [
            { userId: owner, role: 'owner' },
            { userId: guest, joinedAt: past },
          ],
        },
      },
    });
    await prisma.userAiConfig.create({
      data: { userId: owner, apiKeyEncrypted: 'c', apiKeyIv: 'i', apiKeyTag: 't', shareWithCollaborators: true },
    });
    await prisma.integration.create({ data: { userId: owner, provider: 'zoom', accessToken: 'x' } });
  });

  afterAll(async () => {
    await prisma.dashboardAccess.deleteMany({ where: { userId: { in: made } } });
    await prisma.user.deleteMany({ where: { id: { in: made } } });
    await prisma.$disconnect();
  });

  const reset = (hash = 'new-hash') => resetPasswordWithToken({ id: owner, emailVerified: false }, 'link', hash);

  it('pauses every grant, then Yes restores each row with the same id and dates', async () => {
    const before = await grants();
    expect(await reset()).toEqual({ accessPaused: true });
    const paused = await grants();
    expect(paused).toEqual({
      collaborators: [],
      shares: [],
      members: before.members.filter((row) => row.userId === owner),
      ai: [],
      integrations: [],
    });
    expect(await getAccessReview(owner)).toMatchObject({
      people: [{ name: 'Guest' }],
      shareLinks: 1,
      aiKey: true,
      connections: 1,
    });

    expect(await Promise.all([answerAccessReview(owner, 'yes'), answerAccessReview(owner, 'yes')])).toContain(true);
    expect(await grants()).toEqual(before);
    expect(await isAccessPaused(owner)).toBe(false);
  });

  it('Yes keeps a grant that was made again in the meantime', async () => {
    await reset();
    await prisma.canvasCollaborator.create({ data: { canvasId, userId: guest, role: 'viewer' } });
    expect(await answerAccessReview(owner, 'yes')).toBe(true);
    const { collaborators, members } = await grants();
    expect(collaborators.map((row) => row.role)).toEqual(['viewer']);
    expect(members).toHaveLength(2);
  });

  it('No leaves them off and keeps the record; a later Yes changes nothing', async () => {
    await reset();
    expect(await answerAccessReview(owner, 'no')).toBe(true);
    expect(await answerAccessReview(owner, 'yes')).toBe(false);
    expect((await grants()).collaborators).toEqual([]);
    expect(await prisma.accessHold.count({ where: { userId: owner, answer: 'no' } })).toBe(1);
  });

  it('two pages asking at once pause late access once, and Yes restores it', async () => {
    await reset();
    await prisma.canvasShare.create({
      data: { canvasId, shareCode: randomUUID(), createdBy: owner, expiresAt: new Date('2027-05-04') },
    });
    const asked = await Promise.all([reviewAccess(owner), reviewAccess(owner)]);
    expect(asked.map((review) => review?.shareLinks)).toEqual([2, 2]);
    expect((await grants()).shares).toEqual([]);
    expect(await answerAccessReview(owner, 'yes')).toBe(true);
    expect((await grants()).shares).toHaveLength(2);
  });

  it('a link used twice together works once', async () => {
    const results = await Promise.allSettled([reset('one'), reset('two')]);
    expect(results.map((r) => r.status).sort()).toEqual(['fulfilled', 'rejected']);
    expect(await prisma.accessHold.count({ where: { userId: owner } })).toBe(1);
  });
});
