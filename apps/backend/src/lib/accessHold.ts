import type { Prisma } from '@prisma/client';
import { prisma } from './prisma.js';

/**
 * Pausing who and what can reach an account, until its owner answers
 * "Did you set up this workspace?".
 *
 * A password reset or a Google sign-in on an account whose address is not
 * confirmed proves the inbox, not who set the workspace up. It may be the owner, who changed address
 * a minute ago and has a team. So the grants are moved out of the live tables
 * into one AccessHold row: every check in the app then refuses them with no
 * special case, and nothing is lost.
 *
 *   yes - the rows go back as they were, ids and dates included (seats are
 *         given out by date).
 *   no  - they stay in the hold, switched off for good.
 *
 * Until there is an answer the question is asked again at every sign-in.
 */

interface HeldAccess {
  collaborators: Prisma.CanvasCollaboratorCreateManyInput[];
  shares: Prisma.CanvasShareCreateManyInput[];
  members: Prisma.TeamMemberCreateManyInput[];
  aiConfigs: Prisma.UserAiConfigCreateManyInput[];
  integrations: Prisma.IntegrationCreateManyInput[];
}

export interface AccessReview {
  people: { name: string; email: string }[];
  shareLinks: number;
  aiKey: boolean;
  connections: number;
}

type Db = Pick<Prisma.TransactionClient, 'accessHold' | 'user'>;

function grantsOf(userId: string) {
  const canvas = { OR: [{ userId }, { dashboardAccess: { is: { userId } } }] };
  return {
    collaborators: { canvas, userId: { not: userId } },
    shares: { canvas },
    members: { team: { ownerId: userId }, userId: { not: userId } },
    own: { userId },
  };
}

/**
 * Move everything that lets others in, or data out, into a hold. Returns whether
 * there was anything. Rows are deleted by the ids just read, so one added in
 * between is left for reviewAccess and never lost.
 */
async function moveAccessToHold(
  tx: Prisma.TransactionClient,
  userId: string,
  answer: 'no' | null,
  keepEmpty: boolean,
): Promise<boolean> {
  const where = grantsOf(userId);
  const held: HeldAccess = {
    collaborators: await tx.canvasCollaborator.findMany({ where: where.collaborators }),
    shares: await tx.canvasShare.findMany({ where: where.shares }),
    members: await tx.teamMember.findMany({ where: where.members }),
    aiConfigs: await tx.userAiConfig.findMany({ where: where.own }),
    integrations: await tx.integration.findMany({ where: where.own }),
  };
  const read = (rows: { id?: string }[]) => ({ where: { id: { in: rows.map((row) => row.id as string) } } });
  await tx.canvasCollaborator.deleteMany(read(held.collaborators));
  await tx.canvasShare.deleteMany(read(held.shares));
  await tx.teamMember.deleteMany(read(held.members));
  await tx.userAiConfig.deleteMany(read(held.aiConfigs));
  await tx.integration.deleteMany(read(held.integrations));

  const found = Object.values(held).some((rows) => rows.length > 0);
  if (found || keepEmpty) {
    await tx.accessHold.create({
      data: { userId, data: JSON.stringify(held), answer, answeredAt: answer && new Date() },
    });
  }
  return found;
}

/**
 * Pause access as an account changes hands. A hold is kept even when there was
 * nothing to pause, so the next look (reviewAccess) also catches a request that
 * was already running. Pass 'no' when the owner has already answered: it all
 * goes off, the record is kept, and nothing is asked.
 */
export function pauseAccess(
  tx: Prisma.TransactionClient,
  userId: string,
  answer: 'no' | null = null,
): Promise<boolean> {
  return moveAccessToHold(tx, userId, answer, answer === null);
}

/** Wait for any other pause or answer on this account to finish. Changes nothing. */
async function lockAccount(tx: Prisma.TransactionClient, userId: string): Promise<void> {
  await tx.user.updateMany({ where: { id: userId }, data: { id: userId } });
}

/**
 * The question for a signed-in owner, or null. Someone else's request that
 * passed its sign-in check just before the pause can add access just after it;
 * that is moved into the hold here. If there turns out to be nothing at all,
 * the hold is closed and nothing is asked.
 */
export async function reviewAccess(userId: string): Promise<AccessReview | null> {
  if (!(await isAccessPaused(userId))) return null;
  await prisma.$transaction(async (tx) => {
    await lockAccount(tx, userId);
    if (await tx.accessHold.findFirst({ where: { userId, answer: null }, select: { id: true } })) {
      await moveAccessToHold(tx, userId, null, false);
    }
  });
  const review = await getAccessReview(userId);
  if (review && review.people.length + review.shareLinks + review.connections === 0 && !review.aiKey) {
    await answerAccessReview(userId, 'yes');
    return null;
  }
  return review;
}

/** Is this account waiting for an answer? */
export async function isAccessPaused(userId: string): Promise<boolean> {
  return (await prisma.accessHold.findFirst({ where: { userId, answer: null }, select: { id: true } })) !== null;
}

/** What the question shows, or null when there is nothing to ask. */
export async function getAccessReview(userId: string, db: Db = prisma): Promise<AccessReview | null> {
  const holds = await db.accessHold.findMany({ where: { userId, answer: null } });
  if (holds.length === 0) return null;
  const held = holds.map((hold) => JSON.parse(hold.data) as HeldAccess);
  const ids = new Set(held.flatMap((h) => [...h.collaborators, ...h.members].map((row) => row.userId)));
  return {
    people: await db.user.findMany({
      where: { id: { in: [...ids] } },
      select: { name: true, email: true },
      orderBy: { name: 'asc' },
    }),
    shareLinks: held.reduce((n, h) => n + h.shares.length, 0),
    aiKey: held.some((h) => h.aiConfigs.length > 0),
    connections: held.reduce((n, h) => n + h.integrations.length, 0),
  };
}

/** Record the answer. False when there was nothing left to answer (a second press). */
export async function answerAccessReview(userId: string, answer: 'yes' | 'no'): Promise<boolean> {
  return prisma.$transaction(async (tx) => {
    await lockAccount(tx, userId);
    // Newest first: restoring skips duplicates, so the latest key or role wins.
    const holds = await tx.accessHold.findMany({
      where: { userId, answer: null },
      orderBy: { createdAt: 'desc' },
    });
    const taken = await tx.accessHold.updateMany({
      where: { id: { in: holds.map((hold) => hold.id) }, answer: null },
      data: { answer, answeredAt: new Date() },
    });
    if (taken.count === 0) return false;
    if (taken.count !== holds.length) throw new Error('Access review changed while it was being answered');

    if (answer === 'no') {
      await moveAccessToHold(tx, userId, 'no', false);
      // Optional email was agreed to by whoever set the workspace up.
      await tx.emailPreference.updateMany({
        where: { userId },
        data: {
          lifecycle: false,
          productUpdates: false,
          trainingTips: false,
          inactivityNudges: false,
          unsubscribedAt: new Date(),
        },
      });
      return true;
    }
    for (const hold of holds) await restore(tx, JSON.parse(hold.data) as HeldAccess);
    return true;
  });
}

/**
 * Put rows back. People, canvases and teams deleted in the meantime are left
 * out, and anything the owner has set up again since (a new AI key, a new
 * invite to the same person) wins over the old row.
 */
async function restore(tx: Prisma.TransactionClient, held: HeldAccess): Promise<void> {
  const existing = async (rows: { id: string }[]) => new Set(rows.map((row) => row.id));
  const idIn = (ids: (string | null | undefined)[]) => ({
    where: { id: { in: [...new Set(ids.filter((id): id is string => Boolean(id)))] } },
    select: { id: true },
  });
  const users = await existing(
    await tx.user.findMany(
      idIn([
        ...held.collaborators.flatMap((row) => [row.userId, row.invitedBy]),
        ...held.members.map((row) => row.userId),
      ]),
    ),
  );
  const canvases = await existing(
    await tx.codingCanvas.findMany(idIn([...held.collaborators, ...held.shares].map((row) => row.canvasId))),
  );
  const teams = await existing(await tx.team.findMany(idIn(held.members.map((row) => row.teamId))));

  await tx.canvasCollaborator.createMany({
    data: held.collaborators
      .filter((row) => users.has(row.userId) && canvases.has(row.canvasId))
      .map((row) => ({ ...row, invitedBy: row.invitedBy && users.has(row.invitedBy) ? row.invitedBy : null })),
    skipDuplicates: true,
  });
  await tx.canvasShare.createMany({
    data: held.shares.filter((row) => canvases.has(row.canvasId)),
    skipDuplicates: true,
  });
  await tx.teamMember.createMany({
    data: held.members.filter((row) => users.has(row.userId) && teams.has(row.teamId)),
    skipDuplicates: true,
  });
  await tx.userAiConfig.createMany({ data: held.aiConfigs, skipDuplicates: true });
  await tx.integration.createMany({ data: held.integrations, skipDuplicates: true });
}
