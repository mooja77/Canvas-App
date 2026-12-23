import {
  PLAN_LABELS,
  PLAN_LIMITS,
  PUBLISHED_PRICES_USD,
  formatUsdAmount,
  isAcademicEmail,
  type PlanTier,
} from '@qualcanvas/shared';

export type PaidPlan = Exclude<PlanTier, 'free'>;

export interface PlanLimit {
  error: string;
  limit: string;
  current: number;
  max: number;
  upgrade?: boolean;
}

/** Default off. Off is exactly the earlier dialog and pricing page. */
export function isUpgradePathPlainUxEnabled(): boolean {
  return import.meta.env.VITE_UPGRADE_PATH_PLAIN_UX_ENABLED === 'true';
}

/** Cheapest first. */
const UPGRADE_ORDER: PlanTier[] = ['free', 'student', 'solo', 'pro', 'team'];

/** How much of `limit` a plan includes. A feature that is on or off counts as 1 or 0. */
function allowance(plan: PlanTier, { limit, error }: PlanLimit): number {
  const value: unknown = (PLAN_LIMITS[plan] as unknown as Record<string, unknown>)[limit];
  if (typeof value === 'number') return value;
  if (typeof value === 'boolean') return value ? 1 : 0;
  if (Array.isArray(value)) {
    // The refusal opens with what was asked for: "QDPX export is available on ...".
    const asked = error.trim().split(/\s+/)[0]?.toLowerCase();
    if (limit === 'allowedExportFormats' && PLAN_LIMITS.team.allowedExportFormats.includes(asked)) {
      return value.includes(asked) ? 1 : 0;
    }
    return value.length;
  }
  return 0;
}

/**
 * `plans` is what the person pays for and what a trial gives them; the higher one counts.
 * The first plan above it that lifts this limit, or null when none does.
 * Student is only for academic addresses, and Solo only once the pricing page sells it.
 */
export function nextPlanFor(detail: PlanLimit, plans: (string | null)[], email: string | null): PaidPlan | null {
  if (detail.upgrade === false) return null;
  const own = Math.max(0, ...plans.map((plan) => UPGRADE_ORDER.indexOf(plan as PlanTier)));
  const isList = Array.isArray((PLAN_LIMITS.free as unknown as Record<string, unknown>)[detail.limit]);
  const ownAllowance = allowance(UPGRADE_ORDER[own], detail);
  // Their own plan already allows more, so this is the canvas owner's limit.
  if (!isList && ownAllowance > detail.max) return null;
  const needed = Math.max(ownAllowance, detail.current);
  const next = UPGRADE_ORDER.slice(own + 1).find((plan) => {
    if (plan === 'student' && !isAcademicEmail(email || '')) return false;
    if (plan === 'solo' && !import.meta.env.VITE_STRIPE_SOLO_MONTHLY_PRICE_ID) return false;
    return allowance(plan, detail) > needed;
  });
  return (next as PaidPlan | undefined) ?? null;
}

const COUNTED: Record<string, string> = {
  maxCanvases: 'canvases',
  maxTranscriptsPerCanvas: 'transcripts per canvas',
  maxWordsPerTranscript: 'words per transcript',
  maxCodes: 'codes per canvas',
  maxShares: 'share codes',
  maxAudioImports: 'audio and video imports',
  maxCollaborators: 'viewers',
};

const INCLUDED: Record<string, string> = {
  autoCodeEnabled: 'auto-code',
  ethicsEnabled: 'the Ethics panel',
  casesEnabled: 'cases',
  intercoderEnabled: 'intercoder agreement',
  aiEnabled: 'AI features on your own key',
  fileUploadEnabled: 'file uploads',
  repositoryEnabled: 'the Research Repository',
};

/** "Pro includes unlimited canvases, for $15 a month." */
export function nextPlanLine(plan: PaidPlan, limit: string): string {
  const limits = PLAN_LIMITS[plan];
  const value: unknown = (limits as unknown as Record<string, unknown>)[limit];
  let gives = INCLUDED[limit] ?? 'this';
  if (COUNTED[limit] && typeof value === 'number') {
    gives = `${Number.isFinite(value) ? value.toLocaleString('en-US') : 'unlimited'} ${COUNTED[limit]}`;
  } else if (limit === 'allowedAnalysisTypes') {
    gives = `all ${limits.allowedAnalysisTypes.length} analysis tools`;
  } else if (limit === 'allowedExportFormats') {
    gives = `${limits.allowedExportFormats.map((format) => format.toUpperCase()).join(', ')} export`;
  }
  const seat = plan === 'team' ? ' per seat' : '';
  return `${PLAN_LABELS[plan]} includes ${gives}, for $${formatUsdAmount(PUBLISHED_PRICES_USD[plan].monthly)}${seat} a month.`;
}
