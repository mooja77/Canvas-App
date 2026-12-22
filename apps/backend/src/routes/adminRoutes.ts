import { Router, Request, Response, NextFunction } from 'express';
import type { Prisma } from '@prisma/client';
import { timingSafeEqual } from 'crypto';
import rateLimit from 'express-rate-limit';
import { buildActivationFunnel } from '../lib/activationFunnel.js';
import { prisma } from '../lib/prisma.js';
import { monthlyRecurringRevenue } from '../lib/revenue.js';
import { isStripeSubscriptionId } from '../lib/stripeIds.js';
import { createEmailCampaign, getEmailStats, listEmailCampaigns, sendCampaign } from '../lib/lifecycleEmail.js';
import { getRealUserIds, isTestAccountEmail } from '../utils/testAccounts.js';
import { SETUP_STEPS } from '../lib/onboardingObservations.js';

export const adminRoutes = Router();

// ─── Test user filtering ───
//
// The rules live in utils/testAccounts.ts. This file used to carry two
// definitions of "fixture account" that disagreed with each other: a substring
// predicate behind the user list and an anchored Prisma clause behind the
// funnel. The same page reported two different real-user counts, and four
// seeded fixtures leaked into the activation cohort. Both now derive from
// isTestAccountEmail, so they cannot drift apart again.
const isTestEmail = isTestAccountEmail;

/**
 * Prisma filter selecting non-fixture accounts, derived from the predicate
 * rather than restating it. Call once per request; see getRealUserIds for why
 * it reads the table and when that stops being the right trade.
 */
async function realUserFilter(): Promise<Prisma.UserWhereInput> {
  return { id: { in: await getRealUserIds(prisma) } };
}

// ─── Rate limit: 30 req/min ───
const isTestEnv = process.env.NODE_ENV === 'test' || process.env.E2E_TEST === 'true';
const adminLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 30,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, error: 'Too many admin requests, please try again later' },
  skip: () => isTestEnv,
});
adminRoutes.use(adminLimiter);

// ─── Admin key auth middleware (timing-safe comparison) ───
function adminAuth(req: Request, res: Response, next: NextFunction) {
  const adminKey = process.env.ADMIN_API_KEY;
  if (!adminKey) {
    return res.status(503).json({ success: false, error: 'Admin API not configured' });
  }
  const provided = req.headers['x-admin-key'] as string | undefined;
  if (!provided) {
    return res.status(403).json({ success: false, error: 'Forbidden' });
  }
  // Timing-safe comparison to prevent brute-force via response time analysis
  let keysMatch = false;
  try {
    const a = Buffer.from(provided);
    const b = Buffer.from(adminKey);
    keysMatch = a.length === b.length && timingSafeEqual(a, b);
  } catch {
    keysMatch = false;
  }
  if (!keysMatch) {
    return res.status(403).json({ success: false, error: 'Forbidden' });
  }
  next();
}
adminRoutes.use(adminAuth);

// Observed setup funnel: unique real actors, never client checklist JSON or canvas owners.
adminRoutes.get('/onboarding', async (_req, res, next) => {
  try {
    const since = new Date(Date.now() - 90 * 24 * 60 * 60 * 1000);
    const users = (
      await prisma.user.findMany({
        where: { createdAt: { gte: since } },
        select: { id: true, email: true, firstValueAt: true },
      })
    ).filter((user) => !isTestAccountEmail(user.email));
    const observations = await prisma.auditLog.findMany({
      where: {
        timestamp: { gte: since },
        actorId: { in: users.map((user) => user.id) },
        actorType: 'user',
        action: { in: SETUP_STEPS.map((step) => `onboarding.${step}`) },
      },
      select: { actorId: true, action: true },
    });
    res.json({
      success: true,
      data: {
        cohortStartedAt: since.toISOString(),
        signups: users.length,
        ahaReached: users.filter((user) => user.firstValueAt).length,
        steps: SETUP_STEPS.map((id) => ({
          id,
          users: new Set(observations.filter((row) => row.action === `onboarding.${id}`).map((row) => row.actorId))
            .size,
        })),
        evidence:
          'successful server operations; unique real actors; observations retained for the audit retention window',
      },
    });
  } catch (error) {
    next(error);
  }
});

// ─── Email Campaigns & Lifecycle Stats ───
adminRoutes.get('/email/stats', async (_req: Request, res: Response) => {
  try {
    const data = await getEmailStats();
    res.json({ success: true, data });
  } catch (err) {
    res.status(500).json({ success: false, error: (err as Error).message || 'Failed to load email stats' });
  }
});

adminRoutes.get('/email/campaigns', async (_req: Request, res: Response) => {
  try {
    const data = await listEmailCampaigns();
    res.json({ success: true, data });
  } catch (err) {
    res.status(500).json({ success: false, error: (err as Error).message || 'Failed to load campaigns' });
  }
});

adminRoutes.post('/email/campaigns', async (req: Request, res: Response) => {
  try {
    const { title, subject, previewText, bodyHtml, ctaLabel, ctaUrl, audience } = req.body || {};
    if (!title || !subject || !bodyHtml) {
      return res.status(400).json({ success: false, error: 'title, subject, and bodyHtml are required' });
    }
    const campaign = await createEmailCampaign({ title, subject, previewText, bodyHtml, ctaLabel, ctaUrl, audience });
    res.status(201).json({ success: true, data: campaign });
  } catch (err) {
    res.status(500).json({ success: false, error: (err as Error).message || 'Failed to create campaign' });
  }
});

adminRoutes.post('/email/campaigns/:id/send', async (req: Request, res: Response) => {
  try {
    const result = await sendCampaign(req.params.id);
    res.json({ success: true, data: result });
  } catch (err) {
    const message = (err as Error).message || 'Failed to send campaign';
    res.status(message.includes('not found') ? 404 : 400).json({ success: false, error: message });
  }
});

// ─── Real-user pilot feedback ───
function parsePilotTaskResults(value: string): { taskId: string; outcome: string }[] {
  try {
    const parsed = JSON.parse(value);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

adminRoutes.get('/pilot/feedback', async (req: Request, res: Response) => {
  try {
    const page = Math.max(1, parseInt(req.query.page as string) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(req.query.limit as string) || 25));
    const skip = (page - 1) * limit;

    const [entries, total, scoreAggregate, roleGroups, outcomeRows] = await Promise.all([
      prisma.pilotFeedback.findMany({ orderBy: { createdAt: 'desc' }, skip, take: limit }),
      prisma.pilotFeedback.count(),
      prisma.pilotFeedback.aggregate({ _avg: { recommendationScore: true } }),
      prisma.pilotFeedback.groupBy({ by: ['participantRole'], _count: { id: true } }),
      prisma.pilotFeedback.findMany({ select: { taskResults: true } }),
    ]);

    const taskOutcomes: Record<string, Record<string, number>> = {};
    for (const row of outcomeRows) {
      const results = parsePilotTaskResults(row.taskResults);
      for (const result of results) {
        taskOutcomes[result.taskId] ||= {};
        taskOutcomes[result.taskId][result.outcome] = (taskOutcomes[result.taskId][result.outcome] || 0) + 1;
      }
    }

    res.json({
      success: true,
      data: {
        entries: entries.map((entry) => ({
          ...entry,
          taskResults: parsePilotTaskResults(entry.taskResults),
        })),
        total,
        averageRecommendationScore: scoreAggregate._avg.recommendationScore,
        roles: Object.fromEntries(roleGroups.map((group) => [group.participantRole, group._count.id])),
        taskOutcomes,
        page,
        limit,
      },
    });
  } catch (err) {
    res.status(500).json({ success: false, error: (err as Error).message || 'Failed to load pilot feedback' });
  }
});

// ─── GET /dashboard — Aggregate metrics ───
adminRoutes.get('/dashboard', async (_req: Request, res: Response) => {
  try {
    const realUsersWhere = await realUserFilter();
    const now = new Date();
    const thirtyDaysAgo = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
    const sevenDaysAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
    const twentyFourHoursAgo = new Date(now.getTime() - 24 * 60 * 60 * 1000);

    const [
      totalUsers,
      totalAllUsers,
      newSignups7d,
      newSignups30d,
      activeUsersByCanvas,
      errorCount24h,
      planGroups,
      subscriptions,
      computedNodeTypes,
      aiFeatures,
      webhookCount24h,
      lastWebhookEvent,
    ] = await Promise.all([
      prisma.user.count({ where: realUsersWhere }),
      prisma.user.count(),
      prisma.user.count({ where: { ...realUsersWhere, createdAt: { gte: sevenDaysAgo } } }),
      prisma.user.count({ where: { ...realUsersWhere, createdAt: { gte: thirtyDaysAgo } } }),
      prisma.codingCanvas.findMany({
        where: { updatedAt: { gte: thirtyDaysAgo }, userId: { not: null } },
        select: { userId: true },
        distinct: ['userId'],
      }),
      prisma.auditLog.count({
        where: {
          timestamp: { gte: twentyFourHoursAgo },
          OR: [{ action: { contains: 'error' } }, { action: { contains: 'failed' } }],
        },
      }),
      prisma.user.groupBy({ by: ['plan'], where: realUsersWhere, _count: { id: true } }),
      prisma.subscription.findMany({
        where: { status: 'active' },
        include: { user: { select: { plan: true, email: true } } },
      }),
      prisma.canvasComputedNode.groupBy({ by: ['nodeType'], _count: { id: true } }),
      prisma.aiUsage.groupBy({ by: ['feature'], _count: { id: true } }),
      prisma.webhookEvent.count({ where: { createdAt: { gte: twentyFourHoursAgo } } }).catch(() => 0),
      prisma.webhookEvent.findFirst({ orderBy: { createdAt: 'desc' } }).catch(() => null),
    ]);

    // Get emails of active canvas users to filter out test accounts
    const activeUserIds = activeUsersByCanvas.map((c: { userId: string | null }) => c.userId!).filter(Boolean);
    const activeUserEmails = activeUserIds.length
      ? await prisma.user.findMany({
          where: { id: { in: activeUserIds } },
          select: { email: true },
        })
      : [];
    const activeUsers = activeUserEmails.filter((u: { email: string }) => !isTestEmail(u.email)).length;
    const testUsers = totalAllUsers - totalUsers;

    // MRR from each real subscription's Stripe price and seats (lib/revenue.ts),
    // not a hard-coded table: {pro: 12, team: 29} was below the published prices.
    const { mrr } = await monthlyRecurringRevenue(subscriptions.filter((sub) => !isTestEmail(sub.user.email)));

    const planDistribution: Record<string, number> = {};
    for (const g of planGroups) {
      planDistribution[g.plan] = g._count.id;
    }

    const topFeatures = [
      ...computedNodeTypes.map((n: { nodeType: string; _count: { id: number } }) => ({
        name: n.nodeType,
        source: 'computed_node',
        count: n._count.id,
      })),
      ...aiFeatures.map((a: { feature: string; _count: { id: number } }) => ({
        name: a.feature,
        source: 'ai_usage',
        count: a._count.id,
      })),
    ].sort((a: { count: number }, b: { count: number }) => b.count - a.count);

    res.json({
      success: true,
      data: {
        totalUsers,
        testUsers,
        activeUsers,
        newSignups7d,
        newSignups30d,
        mrr,
        errorCount24h,
        activeSessions: 0,
        webhookEvents24h: webhookCount24h,
        lastWebhookAt: (lastWebhookEvent as { createdAt: Date } | null)?.createdAt || null,
        planDistribution,
        topFeatures,
      },
    });
  } catch (err) {
    console.error('Admin dashboard error:', err);
    res.status(500).json({ success: false, error: 'Failed to load dashboard metrics' });
  }
});

// ─── GET /users — Paginated user list with per-user usage data ───
adminRoutes.get('/users', async (req: Request, res: Response) => {
  try {
    const page = Math.max(1, parseInt(req.query.page as string) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(req.query.limit as string) || 20));
    const search = (req.query.search as string) || '';
    const skip = (page - 1) * limit;

    const where = search
      ? {
          OR: [{ email: { contains: search } }, { name: { contains: search } }],
        }
      : {};

    const [users, total] = await Promise.all([
      prisma.user.findMany({
        where,
        select: {
          id: true,
          email: true,
          name: true,
          plan: true,
          createdAt: true,
          _count: { select: { codingCanvases: true } },
        },
        orderBy: { createdAt: 'desc' },
        skip,
        take: limit,
      }),
      prisma.user.count({ where }),
    ]);

    const userIds = users.map((u: { id: string }) => u.id);

    // Parallel queries for per-user enrichment
    const [lastLogins, lastActions, actionCounts, sessionCounts, userFeatures, userCanvasData] = await Promise.all([
      // Last login per user
      prisma.auditLog.findMany({
        where: { actorId: { in: userIds }, action: { contains: 'login' } },
        orderBy: { timestamp: 'desc' },
        distinct: ['actorId'],
        select: { actorId: true, timestamp: true },
      }),
      // Last activity (any action) per user
      prisma.auditLog.findMany({
        where: { actorId: { in: userIds } },
        orderBy: { timestamp: 'desc' },
        distinct: ['actorId'],
        select: { actorId: true, timestamp: true },
      }),
      // Total actions per user
      prisma.auditLog.groupBy({
        by: ['actorId'],
        where: { actorId: { in: userIds } },
        _count: { id: true },
      }),
      // Session count (logins) per user
      prisma.auditLog.groupBy({
        by: ['actorId'],
        where: { actorId: { in: userIds }, action: { contains: 'login' } },
        _count: { id: true },
      }),
      // Top features per user: computed nodes used
      prisma.canvasComputedNode.findMany({
        where: { canvas: { userId: { in: userIds } } },
        select: { nodeType: true, canvas: { select: { userId: true } } },
      }),
      // Per-user canvas stats: transcripts, codings, questions
      prisma.codingCanvas.findMany({
        where: { userId: { in: userIds } },
        select: {
          userId: true,
          _count: { select: { transcripts: true, codings: true, questions: true } },
        },
      }),
    ]);

    const lastLoginMap = new Map(lastLogins.map((l) => [l.actorId, l.timestamp]));
    const lastActiveMap = new Map(lastActions.map((l) => [l.actorId, l.timestamp]));
    const actionCountMap = new Map(actionCounts.map((a) => [a.actorId, a._count.id]));
    const sessionCountMap = new Map(sessionCounts.map((s) => [s.actorId, s._count.id]));

    // Build top features per user (top 3 most-used computed node types)
    const featuresByUser = new Map<string, Map<string, number>>();
    for (const node of userFeatures) {
      const uid = node.canvas?.userId;
      if (!uid) continue;
      if (!featuresByUser.has(uid)) featuresByUser.set(uid, new Map());
      const fm = featuresByUser.get(uid)!;
      fm.set(node.nodeType, (fm.get(node.nodeType) || 0) + 1);
    }

    // Build per-user usage object (aggregate across canvases)
    const usageByUser = new Map<string, { transcripts: number; codings: number; codes: number }>();
    for (const c of userCanvasData) {
      const uid = c.userId;
      if (!uid) continue;
      if (!usageByUser.has(uid)) usageByUser.set(uid, { transcripts: 0, codings: 0, codes: 0 });
      const u = usageByUser.get(uid)!;
      u.transcripts += c._count.transcripts;
      u.codings += c._count.codings;
      u.codes += c._count.questions;
    }

    const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);

    const data = users.map((u) => {
      const lastLogin = lastLoginMap.get(u.id) || null;
      const lastActive = lastActiveMap.get(u.id) || lastLogin || null;

      // Top 3 features for this user
      const fm = featuresByUser.get(u.id);
      const topFeatures = fm
        ? [...fm.entries()]
            .sort((a, b) => b[1] - a[1])
            .slice(0, 3)
            .map(([name, count]) => ({ name, count }))
        : [];

      const usage = usageByUser.get(u.id) || { transcripts: 0, codings: 0, codes: 0 };

      return {
        id: u.id,
        email: u.email,
        name: u.name,
        plan: u.plan,
        signupDate: u.createdAt,
        lastLogin,
        lastActive,
        sessionCount: sessionCountMap.get(u.id) || 0,
        totalActions: actionCountMap.get(u.id) || 0,
        topFeatures,
        status: lastActive && lastActive >= thirtyDaysAgo ? 'active' : 'inactive',
        canvasCount: u._count.codingCanvases,
        usage: {
          canvases: u._count.codingCanvases,
          transcripts: usage.transcripts,
          codings: usage.codings,
          codes: usage.codes,
        },
        isTest: isTestEmail(u.email),
      };
    });

    const realUsersCount = data.filter((u) => !u.isTest).length;
    const testUsersCount = data.filter((u) => u.isTest).length;

    res.json({
      success: true,
      data,
      realUsers: realUsersCount,
      testUsers: testUsersCount,
      pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
    });
  } catch (err) {
    console.error('Admin users list error:', err);
    res.status(500).json({ success: false, error: 'Failed to load users' });
  }
});

// ─── GET /users/:id — Full user detail ───
adminRoutes.get('/users/:id', async (req: Request, res: Response) => {
  try {
    const { id } = req.params;

    const user = await prisma.user.findUnique({
      where: { id },
      include: {
        subscription: true,
        codingCanvases: {
          select: {
            id: true,
            name: true,
            createdAt: true,
            updatedAt: true,
            _count: {
              select: {
                transcripts: true,
                codings: true,
                computedNodes: true,
              },
            },
          },
          orderBy: { updatedAt: 'desc' },
        },
      },
    });

    if (!user) {
      return res.status(404).json({ success: false, error: 'User not found' });
    }

    const [recentActivity, aiUsageStats] = await Promise.all([
      prisma.auditLog.findMany({
        where: { actorId: id },
        orderBy: { timestamp: 'desc' },
        take: 20,
      }),
      prisma.aiUsage.groupBy({
        by: ['feature'],
        where: { userId: id },
        _count: { id: true },
        _sum: { inputTokens: true, outputTokens: true, costCents: true },
      }),
    ]);

    // Remove sensitive fields
    const { passwordHash: _pw, resetTokenHash: _rt, resetTokenExpiry: _re, ...safeUser } = user;

    res.json({
      success: true,
      data: {
        ...safeUser,
        recentActivity,
        aiUsageStats: aiUsageStats.map((a) => ({
          feature: a.feature,
          count: a._count.id,
          totalInputTokens: a._sum.inputTokens || 0,
          totalOutputTokens: a._sum.outputTokens || 0,
          totalCostCents: a._sum.costCents || 0,
        })),
      },
    });
  } catch (err) {
    console.error('Admin user detail error:', err);
    res.status(500).json({ success: false, error: 'Failed to load user details' });
  }
});

// ─── GET /billing — Billing metrics ───
adminRoutes.get('/billing', async (_req: Request, res: Response) => {
  try {
    const realUsersWhere = await realUserFilter();
    const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);

    const [allSubs, canceledRecent, totalFree, recentTransactions] = await Promise.all([
      prisma.subscription.findMany({
        include: { user: { select: { plan: true, email: true } } },
      }),
      prisma.subscription.count({
        where: {
          status: 'canceled',
          updatedAt: { gte: thirtyDaysAgo },
        },
      }),
      prisma.user.count({ where: { ...realUsersWhere, plan: 'free' } }),
      prisma.subscription.findMany({
        orderBy: { updatedAt: 'desc' },
        take: 50,
        include: { user: { select: { email: true, plan: true } } },
      }),
    ]);

    // Filter to real (non-test) active subscriptions only
    const realActiveSubs = allSubs.filter((s) => s.status === 'active' && !isTestEmail(s.user.email));
    // Priced from Stripe (the source billing charges), seats included.
    // Complimentary rows ("comp_...") are never sent to Stripe and are not paying.
    const revenue = await monthlyRecurringRevenue(realActiveSubs);
    const mrr = revenue.mrr;
    const planCounts = revenue.byPlan;

    const totalPaying = realActiveSubs.length - revenue.complimentary.count;
    const realSubs = allSubs.filter((s) => !isTestEmail(s.user.email));
    const totalSubsForChurn = realSubs.length || 1;
    const churnRate30d = parseFloat((canceledRecent / totalSubsForChurn).toFixed(4));

    const planBreakdown = Object.entries(planCounts).map(([plan, data]) => ({
      plan,
      count: data.count,
      revenue: data.revenue,
    }));

    res.json({
      success: true,
      data: {
        mrr,
        arr: Math.round(mrr * 12 * 100) / 100,
        mrrSource: revenue.source,
        mrrBasis: revenue.basis,
        totalPaying,
        totalComplimentary: revenue.complimentary.count,
        complimentaryByPlan: revenue.complimentary.byPlan,
        totalFree,
        churnRate30d,
        planBreakdown,
        recentTransactions: recentTransactions
          .filter((t) => !isTestEmail(t.user.email))
          .slice(0, 10)
          .map((t) => ({
            id: t.id,
            userId: t.userId,
            userEmail: t.user.email,
            plan: t.user.plan,
            status: t.status,
            stripeSubscriptionId: t.stripeSubscriptionId,
            complimentary: !isStripeSubscriptionId(t.stripeSubscriptionId),
            currentPeriodStart: t.currentPeriodStart,
            currentPeriodEnd: t.currentPeriodEnd,
            cancelAtPeriodEnd: t.cancelAtPeriodEnd,
            updatedAt: t.updatedAt,
          })),
      },
    });
  } catch (err) {
    console.error('Admin billing error:', err);
    res.status(500).json({ success: false, error: 'Failed to load billing metrics' });
  }
});

// ─── GET /health — System health ───
adminRoutes.get('/health', async (_req: Request, res: Response) => {
  let dbConnected = false;
  let dbResponseMs = 0;
  let status: 'healthy' | 'degraded' | 'unhealthy' = 'unhealthy';

  try {
    const start = Date.now();
    await prisma.$queryRawUnsafe('SELECT 1');
    dbResponseMs = Date.now() - start;
    dbConnected = true;
    status = dbResponseMs < 1000 ? 'healthy' : 'degraded';
  } catch {
    status = 'unhealthy';
  }

  let version = '1.0.0';
  try {
    // Dynamic import of package.json
    const { createRequire } = await import('module');
    const require = createRequire(import.meta.url);
    const pkg = require('../../package.json');
    version = pkg.version || version;
  } catch {
    // keep default
  }

  res.json({
    success: true,
    data: {
      status,
      uptime: process.uptime(),
      dbConnected,
      dbResponseMs,
      memoryUsageMb: parseFloat((process.memoryUsage().heapUsed / 1024 / 1024).toFixed(2)),
      version,
      nodeVersion: process.version,
    },
  });
});

// ─── GET /activity — Activity log ───
adminRoutes.get('/activity', async (req: Request, res: Response) => {
  try {
    const page = Math.max(1, parseInt(req.query.page as string) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(req.query.limit as string) || 20));
    const type = (req.query.type as string) || '';
    const skip = (page - 1) * limit;

    const where = type ? { action: type } : {};

    const [entries, total] = await Promise.all([
      prisma.auditLog.findMany({
        where,
        orderBy: { timestamp: 'desc' },
        skip,
        take: limit,
      }),
      prisma.auditLog.count({ where }),
    ]);

    // Look up user emails for entries with actorId
    const actorIds = [...new Set(entries.map((e) => e.actorId).filter(Boolean))] as string[];
    const users = actorIds.length
      ? await prisma.user.findMany({
          where: { id: { in: actorIds } },
          select: { id: true, email: true },
        })
      : [];
    const emailMap = new Map(users.map((u: { id: string; email: string }) => [u.id, u.email]));

    const data = entries.map((e) => ({
      ...e,
      userEmail: e.actorId ? emailMap.get(e.actorId) || null : null,
    }));

    res.json({ success: true, data, pagination: { page, limit, total, totalPages: Math.ceil(total / limit) } });
  } catch (err) {
    console.error('Admin activity error:', err);
    res.status(500).json({ success: false, error: 'Failed to load activity log' });
  }
});

/**
 * How each figure is counted. The command centre shows the limitations word
 * for word, so only change them together with its list.
 */
function usageCoverage() {
  const partCounted = (source: string, definition: string, limitations: string[]) => ({
    status: 'partial' as const,
    evidenceSources: [source],
    definition,
    earliestTrustworthyCoverageDate: null,
    limitations: [
      ...limitations,
      'People who use an access code instead of an account are not counted.',
      'Our own and test accounts are left out by their email address, so one we do not recognise can still be counted.',
    ],
  });
  const closed = 'Accounts that have been closed or deleted are not counted.';
  const deleted = 'Work on records that were later deleted is not counted.';
  const created = 'Canvases, transcripts, codings and analyses created in this period.';
  return {
    activeUsers: partCounted('AuditLog', 'People who used the app while signed in, each counted once.', [closed]),
    totalSessions: partCounted('AuditLog', 'One visit is one person using the app on one day (UTC).', [
      'A second visit by the same person on the same day is not counted separately.',
      closed,
    ]),
    totalActions: partCounted('Study records', created, [deleted]),
    featureBreakdown: partCounted('Study records', created, [deleted]),
  };
}

// ─── GET /usage — Aggregate usage analytics ───
adminRoutes.get('/usage', async (req: Request, res: Response) => {
  try {
    const periodParam = (req.query.period as string) || '30d';
    const daysMatch = periodParam.match(/^(\d+)d$/);
    const days = daysMatch ? Math.min(365, Math.max(1, parseInt(daysMatch[1]))) : 30;
    const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
    const realUsersWhere = await realUserFilter();
    const cohortWhere = { ...realUsersWhere, createdAt: { gte: since } };

    // AuditLog.actorId and AiUsage.userId carry no relation to User, so the
    // real-user exclusion every other aggregate expresses as a relation filter
    // has to be an id list here. Legacy access-code actors (dashboardAccess
    // ids) fall outside it, exactly as their userId-less canvases fall outside
    // `user: { is: realUsersWhere }`. Before this, the feature/AI/action/top-user
    // breakdowns counted demo, smoke and internal accounts that the headline
    // counts next to them excluded.
    const realUserIds = await getRealUserIds(prisma);
    const byRealUser = { in: realUserIds };

    // Starter templates seed a coded sample study on every new project. Those
    // rows are ours, not the researcher's: counted, every template user would
    // "add a transcript" and "code" the moment the project opened. A null
    // sourceType is an ordinary transcript, so the null case is spelled out
    // (NOT (sourceType = 'sample') is NULL, i.e. false, for those rows).
    const ownTranscript = { OR: [{ sourceType: null }, { sourceType: { not: 'sample' } }] };
    const ownCoding = { source: { not: 'sample' }, transcript: { is: ownTranscript } };

    const [
      cohortUsers,
      activeCanvasUsers,
      totalCanvasesCreated,
      totalTranscriptsCreated,
      totalCodingsCreated,
      totalComputedRuns,
      computedByType,
      aiByFeature,
      actionsByDay,
      canvasMilestones,
      transcriptMilestones,
      codingMilestones,
      aiCostTotal,
      topUsers,
    ] = await Promise.all([
      // Real-user signup cohort for this reporting window.
      prisma.user.findMany({
        where: cohortWhere,
        select: { id: true, createdAt: true },
        orderBy: { createdAt: 'asc' },
      }),
      // Active users (canvas updated in period)
      prisma.codingCanvas.findMany({
        where: { updatedAt: { gte: since }, user: { is: realUsersWhere } },
        select: { userId: true },
        distinct: ['userId'],
      }),
      // Real-user content created in period. Demo, smoke and internal accounts
      // must not inflate the growth dashboard.
      prisma.codingCanvas.count({ where: { createdAt: { gte: since }, user: { is: realUsersWhere } } }),
      prisma.canvasTranscript.count({
        where: { createdAt: { gte: since }, canvas: { user: { is: realUsersWhere } }, ...ownTranscript },
      }),
      prisma.canvasTextCoding.count({
        where: { createdAt: { gte: since }, canvas: { user: { is: realUsersWhere } }, ...ownCoding },
      }),
      prisma.canvasComputedNode.count({
        where: { updatedAt: { gte: since }, canvas: { user: { is: realUsersWhere } } },
      }),
      // Computed nodes by type in period
      prisma.canvasComputedNode.groupBy({
        by: ['nodeType'],
        where: { createdAt: { gte: since }, canvas: { user: { is: realUsersWhere } } },
        _count: { id: true },
      }),
      // AI usage by feature in period
      prisma.aiUsage.groupBy({
        by: ['feature'],
        where: { createdAt: { gte: since }, userId: byRealUser },
        _count: { id: true },
        _sum: { inputTokens: true, outputTokens: true, costCents: true },
      }),
      // Daily actions (audit log volume by day)
      prisma.auditLog.groupBy({
        by: ['action'],
        where: { timestamp: { gte: since }, actorId: byRealUser },
        _count: { id: true },
      }),
      // First-use milestones for the same signup cohort. The pure aggregator
      // below deduplicates each user and selects their earliest timestamp.
      prisma.codingCanvas.findMany({
        where: { user: { is: cohortWhere } },
        select: { userId: true, createdAt: true },
      }),
      prisma.canvasTranscript.findMany({
        where: { canvas: { user: { is: cohortWhere } }, ...ownTranscript },
        select: { createdAt: true, canvas: { select: { userId: true } } },
      }),
      // A coding belongs to whoever made it. A cohort member invited as a
      // Coder on someone else's canvas activates through their own codings,
      // which live on a canvas the cohort filter would otherwise never select;
      // only an unattributed (legacy/AI) coding falls back to the canvas owner.
      prisma.canvasTextCoding.findMany({
        where: {
          OR: [{ coder: { is: cohortWhere } }, { coderUserId: null, canvas: { user: { is: cohortWhere } } }],
          ...ownCoding,
        },
        select: { createdAt: true, coderUserId: true, canvas: { select: { userId: true } } },
      }),
      // Total AI cost in period
      prisma.aiUsage.aggregate({
        where: { createdAt: { gte: since }, userId: byRealUser },
        _sum: { costCents: true, inputTokens: true, outputTokens: true },
      }),
      // Top 10 most active users by action count in period
      prisma.auditLog.groupBy({
        by: ['actorId'],
        where: { timestamp: { gte: since }, actorId: byRealUser },
        _count: { id: true },
        orderBy: { _count: { id: 'desc' } },
        take: 10,
      }),
    ]);

    const activeUsers = activeCanvasUsers.length;

    // People who used the app, and the days each of them used it. Every
    // signed-in request leaves an audit row with the person and the time.
    // Filtered here, not in SQL, so the one real-user rule applies.
    const realUserIdSet = new Set(realUserIds);
    const personDays = await prisma.$queryRaw<Array<{ actorId: string; days: number }>>`
      SELECT "actorId", COUNT(DISTINCT date_trunc('day', "timestamp"))::int AS days
      FROM "AuditLog"
      WHERE "timestamp" >= ${since} AND "actorType" = 'user' AND "actorId" IS NOT NULL
        AND ("statusCode" IS NULL OR "statusCode" < 400)
      GROUP BY "actorId"`;
    const realPersonDays = personDays.filter((row) => realUserIdSet.has(row.actorId));
    const analysesCreated = computedByType.reduce((sum, row) => sum + row._count.id, 0);
    const createdByFeature = [
      { feature: 'canvases', uses: totalCanvasesCreated },
      { feature: 'transcripts', uses: totalTranscriptsCreated },
      { feature: 'codings', uses: totalCodingsCreated },
      { feature: 'analyses', uses: analysesCreated },
    ];
    const activation = buildActivationFunnel(cohortUsers, {
      canvas: canvasMilestones,
      transcript: transcriptMilestones.map((row) => ({ userId: row.canvas.userId, createdAt: row.createdAt })),
      coding: codingMilestones.map((row) => ({
        userId: row.canvas.userId,
        coderUserId: row.coderUserId,
        createdAt: row.createdAt,
      })),
    });

    // Build daily signup trend
    const signupTrend: Record<string, number> = {};
    for (const u of cohortUsers) {
      const day = u.createdAt.toISOString().slice(0, 10);
      signupTrend[day] = (signupTrend[day] || 0) + 1;
    }

    // Resolve top user emails
    const topUserIds = topUsers.map((t) => t.actorId).filter((id): id is string => Boolean(id));
    const topUserEmails = topUserIds.length
      ? await prisma.user.findMany({ where: { id: { in: topUserIds } }, select: { id: true, email: true, name: true } })
      : [];
    const topUserMap = new Map(topUserEmails.map((u) => [u.id, { email: u.email, name: u.name }]));

    // Action breakdown
    const actionBreakdown = actionsByDay
      .map((a) => ({ action: a.action, count: a._count.id }))
      .sort((a, b) => b.count - a.count);

    res.json({
      success: true,
      data: {
        period: `${days}d`,
        since: since.toISOString(),
        // The three figures the command centre reads, with how each is counted.
        activeUsers: realPersonDays.length,
        totalSessions: realPersonDays.reduce((sum, row) => sum + Number(row.days), 0),
        totalActions: createdByFeature.reduce((sum, row) => sum + row.uses, 0),
        featureBreakdown: createdByFeature,
        coverage: usageCoverage(),
        users: {
          newSignups: cohortUsers.length,
          activeUsers,
          signupTrend,
        },
        activation,
        content: {
          canvasesCreated: totalCanvasesCreated,
          transcriptsCreated: totalTranscriptsCreated,
          codingsCreated: totalCodingsCreated,
          computedNodeRuns: totalComputedRuns,
        },
        features: {
          computedNodes: computedByType
            .map((n) => ({ type: n.nodeType, count: n._count.id }))
            .sort((a, b) => b.count - a.count),
          aiUsage: aiByFeature
            .map((a) => ({
              feature: a.feature,
              count: a._count.id,
              inputTokens: a._sum.inputTokens || 0,
              outputTokens: a._sum.outputTokens || 0,
              costCents: a._sum.costCents || 0,
            }))
            .sort((a, b) => b.count - a.count),
        },
        ai: {
          totalCostCents: aiCostTotal._sum.costCents || 0,
          totalInputTokens: aiCostTotal._sum.inputTokens || 0,
          totalOutputTokens: aiCostTotal._sum.outputTokens || 0,
        },
        actionBreakdown,
        topUsers: topUsers.map((t) => {
          const actorId = t.actorId || '';
          const info: { email: string; name: string } = (topUserMap.get(actorId) as
            | { email: string; name: string }
            | undefined) || { email: 'unknown', name: 'unknown' };
          return {
            userId: actorId,
            email: info.email,
            name: info.name,
            actionCount: t._count.id,
            isTest: isTestEmail(info.email),
          };
        }),
      },
    });
  } catch (err) {
    console.error('Admin usage error:', err);
    res.status(500).json({ success: false, error: 'Failed to load usage analytics' });
  }
});

// ─── GET /features — Feature usage ───
adminRoutes.get('/features', async (_req: Request, res: Response) => {
  try {
    const [computedNodes, aiUsage] = await Promise.all([
      prisma.canvasComputedNode.groupBy({
        by: ['nodeType'],
        _count: { id: true },
      }),
      prisma.aiUsage.groupBy({
        by: ['feature'],
        _count: { id: true },
      }),
    ]);

    // For computed nodes, also count unique canvases
    const computedCanvasCounts = await Promise.all(
      computedNodes.map(async (n) => {
        const uniqueCanvases = await prisma.canvasComputedNode.findMany({
          where: { nodeType: n.nodeType },
          select: { canvasId: true },
          distinct: ['canvasId'],
        });
        return { nodeType: n.nodeType, uniqueCanvases: uniqueCanvases.length };
      }),
    );
    const canvasCountMap = new Map(computedCanvasCounts.map((c) => [c.nodeType, c.uniqueCanvases]));

    // For AI usage, also count unique users
    const aiUserCounts = await Promise.all(
      aiUsage.map(async (a) => {
        const uniqueUsers = await prisma.aiUsage.findMany({
          where: { feature: a.feature, userId: { not: null } },
          select: { userId: true },
          distinct: ['userId'],
        });
        return { feature: a.feature, uniqueUsers: uniqueUsers.length };
      }),
    );
    const userCountMap = new Map(aiUserCounts.map((c) => [c.feature, c.uniqueUsers]));

    const features = [
      ...computedNodes.map((n) => ({
        name: n.nodeType,
        source: 'computed_node' as const,
        totalUsage: n._count.id,
        uniqueCanvases: canvasCountMap.get(n.nodeType) || 0,
        uniqueUsers: 0,
      })),
      ...aiUsage.map((a) => ({
        name: a.feature,
        source: 'ai_usage' as const,
        totalUsage: a._count.id,
        uniqueCanvases: 0,
        uniqueUsers: userCountMap.get(a.feature) || 0,
      })),
    ].sort((a, b) => b.totalUsage - a.totalUsage);

    res.json({ success: true, data: features });
  } catch (err) {
    console.error('Admin features error:', err);
    res.status(500).json({ success: false, error: 'Failed to load feature usage' });
  }
});
