import { Router } from 'express';
import { prisma } from '../lib/prisma.js';
import { AppError } from '../middleware/errorHandler.js';
import { getAuthId, getAuthUserId, getOwnedCanvas } from '../utils/routeHelpers.js';
import { getPlanLimits, allowanceMessage } from '../config/plans.js';
import { validateParams, canvasIdParam, canvasIdUserIdParams } from '../middleware/validation.js';
import { revokeCanvasAccess } from '../lib/socket.js';
import { requireVerifiedEmail } from '../lib/trialConfirmSwitch.js';
import {
  canvasOwnerUserId,
  ensureSeatFor,
  releaseUnusedSeats,
  seatConfirmation,
  withSeatLock,
} from '../utils/seats.js';

export const collaborationRoutes = Router();

// ─── POST /api/canvas/:id/collaborators — Invite a collaborator ───
// Accepts either an email (the Share-modal invite flow — researchers know
// their colleague's email, not their internal user id) or a raw userId.
collaborationRoutes.post('/canvas/:id/collaborators', validateParams(canvasIdParam), async (req, res, next) => {
  try {
    const dashboardAccessId = getAuthId(req);
    const userId = getAuthUserId(req);
    await requireVerifiedEmail(userId, 'invite collaborators');
    const canvas = await getOwnedCanvas(req.params.id, dashboardAccessId, userId, { requireOwner: true });

    const { userId: bodyUserId, email, role } = req.body;
    let targetUserId: string | undefined = typeof bodyUserId === 'string' ? bodyUserId : undefined;
    if (!targetUserId && typeof email === 'string' && email.trim()) {
      const byEmail = await prisma.user.findUnique({
        where: { email: email.trim().toLowerCase() },
        select: { id: true },
      });
      if (!byEmail) {
        throw new AppError(
          'No QualCanvas account found with that email. Ask your colleague to sign up first, then invite them.',
          404,
        );
      }
      targetUserId = byEmail.id;
    }
    if (!targetUserId) {
      throw new AppError('email or userId is required', 400);
    }

    // Role validation must FAIL CLOSED. This used to be
    // `validRoles.includes(role) ? role : 'editor'`, so any value the server did
    // not recognise - 'coder' (the word the UI shows the user), 'admin',
    // 'viewer_readonly', a typo - was silently granted full editor write access
    // and returned 201 as though the requested role had been applied. A
    // permission boundary that resolves unknown input to the MORE privileged
    // side is a defect regardless of who can reach it today.
    const validRoles = ['editor', 'viewer'];
    if (role !== undefined && role !== null && !validRoles.includes(role)) {
      throw new AppError(`Invalid role. Valid roles are: ${validRoles.join(', ')}.`, 400);
    }
    // An omitted role still means "editor" - that is the documented default of
    // the invite API, not an unrecognised value being coerced.
    const assignedRole = typeof role === 'string' && validRoles.includes(role) ? role : 'editor';

    // Verify the target user exists
    const targetUser = await prisma.user.findUnique({ where: { id: targetUserId } });
    if (!targetUser) {
      throw new AppError('User not found', 404);
    }
    // Cannot add yourself
    if (userId && targetUserId === userId) {
      throw new AppError('Cannot add yourself as a collaborator', 400);
    }
    // Anyone can sign up with any address, so an unverified account proves
    // nothing about who is behind it. Granting it a canvas would hand the
    // research to whoever registered the colleague's email first.
    if (!targetUser.emailVerified) {
      throw new AppError(
        'That colleague has not verified their email address yet. Ask them to click the link in their QualCanvas verification email, then invite them again.',
        409,
      );
    }

    // Plan limit — only for a NEW seat.
    //
    // This POST is also the only role-change path in the product (the upsert
    // below updates the role of an existing collaborator). Counting seats
    // without excluding the target meant an owner sitting exactly at the cap
    // could not demote a collaborator to viewer or promote a viewer to editor:
    // they got PLAN_LIMIT_EXCEEDED current:3 max:3 for an operation that adds
    // no seat at all, describing a limit they were not exceeding.
    const existing = await prisma.canvasCollaborator.findUnique({
      where: { canvasId_userId: { canvasId: canvas.id, userId: targetUserId } },
      select: { id: true, role: true },
    });
    if (!existing) {
      const plan = req.userPlan || 'free';
      const limits = getPlanLimits(plan);
      const currentCount = await prisma.canvasCollaborator.count({
        where: { canvasId: canvas.id },
      });
      if (currentCount >= limits.maxCollaborators) {
        return res.status(403).json({
          success: false,
          error: allowanceMessage(plan, 'Collaborators', limits.maxCollaborators, (l) => l.maxCollaborators, {
            deleteHint: 'remove a collaborator from this canvas',
          }),
          code: 'PLAN_LIMIT_EXCEEDED',
          limit: 'maxCollaborators',
          current: currentCount,
          max: limits.maxCollaborators,
          upgrade: true,
        });
      }
    }

    const upsert = () =>
      prisma.canvasCollaborator.upsert({
        where: {
          canvasId_userId: { canvasId: canvas.id, userId: targetUserId },
        },
        update: { role: assignedRole },
        create: {
          canvasId: canvas.id,
          userId: targetUserId,
          role: assignedRole,
          invitedBy: userId || dashboardAccessId,
        },
      });

    // Seats (utils/seats.ts): a coder works with the owner's paid features, so
    // on a plan billed per seat a NEW coder needs a paid seat. Viewers are
    // free. Without `confirmSeatCharge` this answers 402 SEAT_REQUIRED with a
    // price preview; the Stripe quantity changes only after the owner confirms
    // and the prorated charge succeeds, and only then is the coder added.
    const ownerUserId = await canvasOwnerUserId(canvas.id);
    const becomesEditor = assignedRole === 'editor' && existing?.role !== 'editor';
    const collaborator =
      becomesEditor && ownerUserId
        ? await withSeatLock(ownerUserId, async () => {
            await ensureSeatFor(ownerUserId, targetUserId!, seatConfirmation(req.body));
            return upsert();
          })
        : await upsert();
    // Demoting a coder to viewer can free a paid seat: credit it back now.
    if (ownerUserId && existing?.role === 'editor' && assignedRole === 'viewer') {
      await releaseUnusedSeats(ownerUserId);
    }
    // If this was a role change, force any existing socket to rejoin with the
    // new authorization state before it can publish another mutation.
    await revokeCanvasAccess(canvas.id, targetUserId);

    res.status(201).json({ success: true, data: collaborator });
  } catch (err) {
    next(err);
  }
});

// ─── GET /api/canvas/:id/collaborators — List collaborators ───
collaborationRoutes.get('/canvas/:id/collaborators', validateParams(canvasIdParam), async (req, res, next) => {
  try {
    const dashboardAccessId = getAuthId(req);
    const userId = getAuthUserId(req);
    const canvas = await getOwnedCanvas(req.params.id, dashboardAccessId, userId);

    const collaborators = await prisma.canvasCollaborator.findMany({
      where: { canvasId: canvas.id },
      orderBy: { createdAt: 'asc' },
    });

    // Enrich with user names
    const userIds = collaborators.map((c) => c.userId);
    const users = await prisma.user.findMany({
      where: { id: { in: userIds } },
      select: { id: true, name: true, email: true },
    });
    const userMap = new Map<string, { id: string; name: string; email: string }>(users.map((u) => [u.id, u]));

    const enriched = collaborators.map((c) => ({
      ...c,
      userName: userMap.get(c.userId)?.name || 'Unknown',
      userEmail: userMap.get(c.userId)?.email || '',
    }));

    res.json({ success: true, data: enriched });
  } catch (err) {
    next(err);
  }
});

// ─── DELETE /api/canvas/:id/collaborators/:userId — Remove collaborator ───
collaborationRoutes.delete(
  '/canvas/:id/collaborators/:userId',
  validateParams(canvasIdUserIdParams),
  async (req, res, next) => {
    try {
      const dashboardAccessId = getAuthId(req);
      const userId = getAuthUserId(req);
      const canvas = await getOwnedCanvas(req.params.id, dashboardAccessId, userId, { requireOwner: true });

      const targetUserId = req.params.userId;

      const existing = await prisma.canvasCollaborator.findUnique({
        where: {
          canvasId_userId: { canvasId: canvas.id, userId: targetUserId },
        },
      });

      if (!existing) {
        throw new AppError('Collaborator not found', 404);
      }

      await prisma.canvasCollaborator.delete({
        where: { id: existing.id },
      });
      await revokeCanvasAccess(canvas.id, targetUserId);
      // Removing access always succeeds; any seat it frees is credited back
      // (best effort — reconciliation retries if Stripe is unreachable).
      if (existing.role === 'editor') {
        const ownerUserId = await canvasOwnerUserId(canvas.id);
        if (ownerUserId) await releaseUnusedSeats(ownerUserId);
      }

      res.json({ success: true, message: 'Collaborator removed' });
    } catch (err) {
      next(err);
    }
  },
);
