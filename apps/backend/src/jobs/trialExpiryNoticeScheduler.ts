import { prisma } from '../lib/prisma.js';
import { logError } from '../lib/logger.js';
import { TRIAL_ENDED_NOTICE_WINDOW_MS, notifyExpiredTrialForUser } from '../lib/trialExpiryNotice.js';

const CHECK_INTERVAL_MS = 60 * 60 * 1000;
const INITIAL_DELAY_MS = 20_000;
const SWEEP_BATCH_LIMIT = 100;

let schedulerInterval: ReturnType<typeof setInterval> | null = null;
let initialTimer: ReturnType<typeof setTimeout> | null = null;

export interface TrialExpirySweepSummary {
  checked: number;
  accepted: number;
  skipped: number;
  failed: number;
}

/**
 * Find recently expired unpaid trials (within the bounded 7-day window) and
 * send the one-time account notice email saying the account moved to Free.
 *
 * Always runs regardless of marketing/lifecycle email switches because this is
 * a transactional account notice.
 */
export async function processExpiredTrialNotices(now = new Date()): Promise<TrialExpirySweepSummary> {
  const windowStart = new Date(now.getTime() - TRIAL_ENDED_NOTICE_WINDOW_MS);

  const candidates = await prisma.user.findMany({
    where: {
      emailVerified: true,
      plan: 'free',
      legacyPricing: false,
      trialEndsAt: {
        lte: now,
        gte: windowStart,
      },
      subscription: { is: null },
    },
    orderBy: { trialEndsAt: 'desc' },
    take: SWEEP_BATCH_LIMIT,
    select: { id: true },
  });

  const summary: TrialExpirySweepSummary = {
    checked: candidates.length,
    accepted: 0,
    skipped: 0,
    failed: 0,
  };

  for (const candidate of candidates) {
    try {
      const outcome = await notifyExpiredTrialForUser(candidate.id, now);
      summary[outcome] += 1;
    } catch (err) {
      summary.failed += 1;
      logError(err as Error, { action: 'trialExpiryNotice.processUser', userId: candidate.id });
    }
  }

  return summary;
}

export function startTrialExpiryNoticeScheduler(): void {
  if (schedulerInterval) return;

  console.log(`[TrialExpiryNoticeScheduler] Started (checking every hour, batch ${SWEEP_BATCH_LIMIT})`);
  schedulerInterval = setInterval(() => {
    processExpiredTrialNotices().catch((err) => logError(err as Error, { action: 'trialExpiryNotice.sweep' }));
  }, CHECK_INTERVAL_MS);

  initialTimer = setTimeout(() => {
    initialTimer = null;
    processExpiredTrialNotices().catch((err) => logError(err as Error, { action: 'trialExpiryNotice.initialRun' }));
  }, INITIAL_DELAY_MS);
}

export function stopTrialExpiryNoticeScheduler(): void {
  if (initialTimer) {
    clearTimeout(initialTimer);
    initialTimer = null;
  }
  if (!schedulerInterval) return;
  clearInterval(schedulerInterval);
  schedulerInterval = null;
  console.log('[TrialExpiryNoticeScheduler] Stopped');
}
