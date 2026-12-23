import { Router } from 'express';
import { prisma } from '../lib/prisma.js';
import { sha256, verifyAccessCode, hashAccessCode } from '../utils/hashing.js';
import { signResearcherToken } from '../utils/jwt.js';
import { setAuthCookie } from '../utils/authCookie.js';
import { logAudit } from '../middleware/auditLog.js';
import { authLimiter } from '../middleware/authLimiter.js';
import { trackJmsEvent } from '../lib/jms-events.js';
import { nanoid } from 'nanoid';

export const authRoutes = Router();

// POST /api/auth — authenticate with a dashboard code
authRoutes.post('/auth', authLimiter, async (req, res, next) => {
  try {
    const { dashboardCode } = req.body;
    const rawIp = req.ip || req.socket.remoteAddress || 'unknown';
    const hashedIp = sha256(rawIp);

    if (!dashboardCode || typeof dashboardCode !== 'string') {
      return res.status(400).json({ success: false, error: 'Access code is required' });
    }

    // Try SHA-256 hashed lookup
    const sha256Index = sha256(dashboardCode);
    let access = await prisma.dashboardAccess.findUnique({
      where: { accessCode: sha256Index },
    });

    if (!access) {
      logAudit({
        action: 'auth.failed',
        resource: 'auth',
        actorType: 'anonymous',
        ip: hashedIp,
        method: 'POST',
        path: '/api/auth',
        meta: JSON.stringify({ reason: 'unknown_code' }),
      });
      return res.status(401).json({ success: false, error: 'Invalid dashboard code' });
    }

    if (!access.accessCodeHash) {
      logAudit({
        action: 'auth.failed',
        resource: 'auth',
        actorType: 'anonymous',
        actorId: access.id,
        ip: hashedIp,
        method: 'POST',
        path: '/api/auth',
        meta: JSON.stringify({ reason: 'migration_required' }),
      });
      return res.status(401).json({ success: false, error: 'Account requires migration — please contact support' });
    }

    const valid = await verifyAccessCode(dashboardCode, access.accessCodeHash);
    if (!valid) {
      logAudit({
        action: 'auth.failed',
        resource: 'auth',
        actorType: 'anonymous',
        actorId: access.id,
        ip: hashedIp,
        method: 'POST',
        path: '/api/auth',
        meta: JSON.stringify({ reason: 'invalid_credentials' }),
      });
      return res.status(401).json({ success: false, error: 'Invalid dashboard code' });
    }

    if (new Date() > access.expiresAt) {
      logAudit({
        action: 'auth.failed',
        resource: 'auth',
        actorType: 'anonymous',
        actorId: access.id,
        ip: hashedIp,
        method: 'POST',
        path: '/api/auth',
        meta: JSON.stringify({ reason: 'expired' }),
      });
      return res.status(401).json({ success: false, error: 'Access code has expired' });
    }

    const jwt = signResearcherToken(access.id, access.role);
    // The code may have been replaced while it was being checked. This writes
    // nothing new, but waits for a change in progress and then misses.
    const unchanged = await prisma.dashboardAccess.updateMany({
      where: { id: access.id, accessCode: sha256Index },
      data: { accessCode: sha256Index },
    });
    if (unchanged.count !== 1) {
      return res.status(401).json({ success: false, error: 'Invalid dashboard code' });
    }

    logAudit({
      action: 'auth.success',
      resource: 'auth',
      actorType: 'researcher',
      actorId: access.id,
      ip: hashedIp,
      method: 'POST',
      path: '/api/auth',
    });

    setAuthCookie(res, jwt);
    res.json({
      success: true,
      data: {
        name: access.name,
        role: access.role,
        dashboardAccessId: access.id,
      },
    });
  } catch (err) {
    next(err);
  }
});

// POST /api/auth/register — create a new dashboard access (local development only)
authRoutes.post('/auth/register', authLimiter, async (req, res, next) => {
  try {
    // Public production registration must go through /auth/signup so every
    // account has a unique, verifiable identity and can be metered/revoked.
    // Legacy access-code registration grants grandfathered Pro access and is
    // therefore never safe as a public production endpoint, even if an
    // environment variable is accidentally enabled.
    if (process.env.NODE_ENV === 'production') {
      return res.status(403).json({
        success: false,
        error: 'Legacy registration is disabled. Create an email account instead.',
      });
    }

    const { name, role } = req.body;
    if (!name || typeof name !== 'string' || name.trim().length < 1 || name.length > 100) {
      return res.status(400).json({ success: false, error: 'Name is required (1-100 characters)' });
    }

    const validRoles = ['researcher', 'policymaker', 'funder'];
    const sanitizedRole = validRoles.includes(role) ? role : 'researcher';

    const code = `CANVAS-${nanoid(8)
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, 'X')}`;
    const { sha256Index, bcryptHash } = await hashAccessCode(code);

    const access = await prisma.dashboardAccess.create({
      data: {
        accessCode: sha256Index,
        accessCodeHash: bcryptHash,
        name,
        role: sanitizedRole,
        expiresAt: new Date(Date.now() + 365 * 24 * 60 * 60 * 1000), // 1 year
      },
    });

    const jwt = signResearcherToken(access.id, access.role);

    setAuthCookie(res, jwt);

    // Mirror to JMS admin-portal so the Command Centre can see real
    // QualCanvas signups in ingest_events. Best-effort, no await wait.
    void trackJmsEvent({
      name: 'sign_up',
      properties: {
        method: 'access_code',
        role: access.role,
        dashboard_access_id: access.id,
      },
    });

    res.status(201).json({
      success: true,
      data: {
        accessCode: code,
        name: access.name,
        role: access.role,
        dashboardAccessId: access.id,
      },
    });
  } catch (err) {
    next(err);
  }
});
