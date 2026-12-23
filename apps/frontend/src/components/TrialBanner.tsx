import { Link } from 'react-router-dom';
import { useAuthStore } from '../stores/authStore';
import { useUIStore } from '../stores/uiStore';

const DAY_MS = 24 * 60 * 60 * 1000;

type BannerState = 'mid-trial' | 'last-day' | 'expired';

/**
 * Trial countdown banner shown on the canvas page.
 *
 * Reads the user's effective plan + trialEndsAt from authStore (hydrated
 * from /auth/me by CanvasPage). Three escalation levels — mid-trial,
 * last-day, expired — each with copy and CTA tuned to the urgency.
 *
 * Dismissal is per-day (uiStore.lastTrialBannerDismissalDate stores
 * 'YYYY-MM-DD'). The banner re-appears the next day so users get nudged
 * again as the trial nears expiry, but not spammed multiple times the
 * same day. Long-expired (>7 days past) banners stop showing — those
 * users have either churned or are using QualCanvas at the free tier
 * permanently, and we don't need to keep nagging.
 */
function computeBannerState({
  trialEndsAt,
  plan,
  lastDismissalDate,
}: {
  trialEndsAt: string | null;
  plan: string | null;
  lastDismissalDate: string | null;
}): BannerState | null {
  if (!trialEndsAt) return null;
  // The trial overlay only ever applies to plan === 'free' — that is the rule
  // both backend copies enforce (middleware/auth.ts and middleware/planLimits.ts
  // resolveRequestPlan). Anything else is a paying subscriber, and telling a
  // Student they are "limited to the Free tier" is simply false. Listing the
  // paid tiers by name meant every tier added after this file was written
  // (Student) silently inherited the trial nag; match the backend predicate
  // instead so the next tier does not repeat it.
  if (plan !== 'free') return null;

  const todayKey = new Date().toISOString().slice(0, 10);
  if (lastDismissalDate === todayKey) return null;

  const ms = new Date(trialEndsAt).getTime() - Date.now();
  const daysRemaining = Math.ceil(ms / DAY_MS);

  if (daysRemaining > 7) return null; // first half of trial: silent
  if (daysRemaining > 1) return 'mid-trial'; // last week of trial
  if (daysRemaining === 1) return 'last-day'; // less than 24h left
  if (daysRemaining > -7) return 'expired'; // up to 7 days post-expiry
  return null; // long-expired: stop nagging
}

const COPY: Record<
  BannerState,
  {
    tone: string;
    message: (daysLeft: number) => string;
    cta: string;
  }
> = {
  'mid-trial': {
    tone: 'border-blue-200 bg-blue-50 text-blue-800 dark:border-blue-800 dark:bg-blue-900/30 dark:text-blue-200',
    message: (d) =>
      `You have ${d} day${d === 1 ? '' : 's'} left of your Pro trial. Choose a plan to keep the Pro features, or stay on the Free plan. Your work stays either way.`,
    cta: 'Choose a plan',
  },
  'last-day': {
    tone: 'border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-700 dark:bg-amber-900/30 dark:text-amber-200',
    message: () =>
      'You have 1 day left of your Pro trial. Choose a plan to keep the Pro features, or stay on the Free plan. Your work stays either way.',
    cta: 'Choose a plan',
  },
  expired: {
    tone: 'border-amber-200 bg-amber-50 text-amber-900 dark:border-amber-700 dark:bg-amber-900/30 dark:text-amber-200',
    message: () =>
      'Your Pro trial ended and your account is now on the Free plan. All your existing work is safe. Free includes up to 2 canvases, 5 transcripts per canvas, 10 codes, and 4 basic analyses. You can upgrade anytime.',
    cta: 'Upgrade',
  },
};

export default function TrialBanner() {
  const mobileTouchTargets = import.meta.env.VITE_MOBILE_TRIAL_BANNER_44PX_ENABLED === 'true';
  const trialEndsAt = useAuthStore((s) => s.trialEndsAt);
  const plan = useAuthStore((s) => s.plan);
  const authType = useAuthStore((s) => s.authType);
  const lastDismissalDate = useUIStore((s) => s.lastTrialBannerDismissalDate);
  const dismissToday = useUIStore((s) => s.dismissTrialBannerToday);

  // Legacy access-code users are grandfathered to Pro and never have a
  // trialEndsAt — short-circuit before reading anything.
  if (authType !== 'email') return null;

  const state = computeBannerState({ trialEndsAt, plan, lastDismissalDate });
  if (!state) return null;

  const daysLeft = trialEndsAt ? Math.max(0, Math.ceil((new Date(trialEndsAt).getTime() - Date.now()) / DAY_MS)) : 0;
  const { tone, message, cta } = COPY[state];

  return (
    <div
      role="status"
      aria-live={state === 'last-day' || state === 'expired' ? 'polite' : 'off'}
      className={`flex-shrink-0 border-b ${tone}`}
    >
      <div className="px-4 py-2 flex items-center justify-between gap-3 text-sm">
        <div className="flex items-center gap-2">
          <svg
            className="h-4 w-4 flex-shrink-0"
            fill="none"
            viewBox="0 0 24 24"
            strokeWidth={1.5}
            stroke="currentColor"
            aria-hidden="true"
          >
            {state === 'expired' ? (
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                d="M12 9v3.75m9-.75a9 9 0 1 1-18 0 9 9 0 0 1 18 0Zm-9 3.75h.008v.008H12v-.008Z"
              />
            ) : (
              <path strokeLinecap="round" strokeLinejoin="round" d="M12 6v6h4.5m4.5 0a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z" />
            )}
          </svg>
          <span>{message(daysLeft)}</span>
        </div>
        <div className="flex items-center gap-2 flex-shrink-0">
          <Link
            to="/pricing"
            className={`rounded-md px-3 py-1 text-xs font-semibold ring-1 ring-current/20 hover:bg-current/10 transition-colors${mobileTouchTargets ? ' inline-flex min-h-11 items-center' : ''}`}
          >
            {cta}
          </Link>
          <button
            onClick={dismissToday}
            className={`rounded p-0.5 hover:bg-current/10 transition-colors${mobileTouchTargets ? ' inline-flex min-h-11 min-w-11 items-center justify-center' : ''}`}
            title="Dismiss for today"
            aria-label="Dismiss trial banner for today"
          >
            <svg
              className="h-4 w-4"
              fill="none"
              viewBox="0 0 24 24"
              strokeWidth={1.5}
              stroke="currentColor"
              aria-hidden="true"
            >
              <path strokeLinecap="round" strokeLinejoin="round" d="M6 18 18 6M6 6l12 12" />
            </svg>
          </button>
        </div>
      </div>
    </div>
  );
}
