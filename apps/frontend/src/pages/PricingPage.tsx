import { useState, useEffect, useRef } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useAuthStore } from '../stores/authStore';
import {
  isAcademicEmail,
  PLAN_LIMITS,
  PUBLISHED_PRICES_USD,
  annualPricePerMonth,
  annualSavingPercent,
  annualSavingUsd,
  formatUsdAmount,
  maxAnnualSavingPercent,
} from '@qualcanvas/shared';
import { apiErrorMessage, billingApi } from '../services/api';
import { usePageMeta } from '../hooks/usePageMeta';
import PageShell from '../components/marketing/PageShell';
import Eyebrow from '../components/marketing/Eyebrow';
import DisplayHeading from '../components/marketing/DisplayHeading';
import HairlineRule from '../components/marketing/HairlineRule';
import TierCardV2 from '../components/marketing/TierCardV2';
import ComparisonTable from '../components/marketing/ComparisonTable';
import CompetitorRow from '../components/marketing/CompetitorRow';
import FAQ from '../components/marketing/FAQ';
import CTAStripe from '../components/marketing/CTAStripe';
import { trackEvent } from '../utils/analytics';
import { isQcWalkEaseEnabled } from '../utils/qcWalkEase';
import { PRICING_FAQS } from '../content/marketingFaqs';
import toast from 'react-hot-toast';
import { useFocusTrap } from '../hooks/useFocusTrap';
import { isUpgradePathPlainUxEnabled } from '../utils/nextPlan';

function getPriceIds() {
  return {
    student: {
      monthly: import.meta.env.VITE_STRIPE_STUDENT_MONTHLY_PRICE_ID || '',
      annual: import.meta.env.VITE_STRIPE_STUDENT_ANNUAL_PRICE_ID || '',
    },
    solo: {
      monthly: import.meta.env.VITE_STRIPE_SOLO_MONTHLY_PRICE_ID || '',
      annual: import.meta.env.VITE_STRIPE_SOLO_ANNUAL_PRICE_ID || '',
    },
    pro: {
      monthly: import.meta.env.VITE_STRIPE_PRO_MONTHLY_PRICE_ID || '',
      annual: import.meta.env.VITE_STRIPE_PRO_ANNUAL_PRICE_ID || '',
    },
    team: {
      monthly: import.meta.env.VITE_STRIPE_TEAM_MONTHLY_PRICE_ID || '',
      annual: import.meta.env.VITE_STRIPE_TEAM_ANNUAL_PRICE_ID || '',
    },
  };
}

/** Collaborators per canvas, from the cap the server enforces. */
function collaboratorCap(max: number): string {
  if (max === 0) return '—';
  return Number.isFinite(max) ? String(max) : 'Unlimited';
}

/**
 * Who can code, from PLAN_LIMITS.maxCoders (the cap the server enforces) and
 * whether the tier allows sharing at all. Pro is a one-person plan.
 */
function coderCap(tier: 'free' | 'student' | 'solo' | 'pro' | 'team'): string {
  const l = PLAN_LIMITS[tier];
  if (l.maxCollaborators === 0) return '—';
  if (l.maxCoders === 0) return 'Just you';
  return Number.isFinite(l.maxCoders) ? `You + ${l.maxCoders}` : 'Unlimited';
}

const RESEARCH_DESK_EMAIL = 'mailto:research@qualcanvas.com?subject=Institution%20plan%20inquiry';

/**
 * The amount a card is charged for a paid tier at the selected period, plus
 * the line under it. The big figure is always a real charge ($5 a month, or
 * $48 a year), never a per-month equivalent of an annual price: showing "$4"
 * for Student while every other page said "$5" read as two different prices.
 */
function tierPrice(tier: 'student' | 'solo' | 'pro' | 'team', period: 'monthly' | 'annual') {
  const p = PUBLISHED_PRICES_USD[tier];
  const seat = tier === 'team' ? 'per seat ' : '';
  if (period === 'monthly') {
    return {
      price: `$${formatUsdAmount(p.monthly)}`,
      pricePeriod: `${seat}a month, or $${formatUsdAmount(p.annual)} ${seat}a year`,
    };
  }
  return {
    price: `$${formatUsdAmount(p.annual)}`,
    pricePeriod: `${seat}a year, which works out at $${formatUsdAmount(annualPricePerMonth(tier))} a month (save ${annualSavingPercent(tier)}%)`,
  };
}

/**
 * Pricing page — refresh per docs/refresh/06-pages/02-pricing.md.
 *
 * Preserves the legacy Stripe wiring and downgrade-modal logic verbatim:
 *   - VITE_STRIPE_PRO_* / VITE_STRIPE_TEAM_* env vars
 *   - billingApi.createCheckout(priceId, tier) flow
 *   - Pro→Team / Team→Pro / Pro→Free downgrade warning modal
 *
 * Replaces the visual chrome (Tier 2), adds a 4th "Institutions" card,
 * adds an academic discount strip, replaces the binary checkmark table with a
 * categorical ComparisonTable, and surfaces a sourced CompetitorRow strip
 * versus NVivo / ATLAS.ti / Dedoose. The "Most Popular" badge is gone —
 * confidence sells in 2026 (Linear's pricing page makes the same move).
 */
export default function PricingPage() {
  // Keep Tab inside the dialog and give focus back to the trigger on close.
  const dialogRef = useRef<HTMLDivElement>(null);
  const [period, setPeriod] = useState<'monthly' | 'annual'>('monthly');
  const [loading, setLoading] = useState(false);
  const [showDowngradeWarning, setShowDowngradeWarning] = useState(false);
  // The `active` argument matters here: this component stays mounted and the
  // dialog appears conditionally, so the effect must re-run when it opens.
  // Without it the trap initialises once against a null ref and never engages.
  useFocusTrap(dialogRef, showDowngradeWarning);
  const [_pendingTier, setPendingTier] = useState<'pro' | 'team' | null>(null);
  const navigate = useNavigate();
  const { authenticated, plan, authType, email } = useAuthStore();
  usePageMeta(
    `QualCanvas pricing: Free, Student $${PUBLISHED_PRICES_USD.student.monthly}, Pro $${PUBLISHED_PRICES_USD.pro.monthly}, Team $${PUBLISHED_PRICES_USD.team.monthly}`,
    `Free plan, Student $${PUBLISHED_PRICES_USD.student.monthly}, Pro $${PUBLISHED_PRICES_USD.pro.monthly} and Team $${PUBLISHED_PRICES_USD.team.monthly} per seat a month. Read-only viewers are free. 40% academic discount on Pro and Team.`,
  );

  useEffect(() => {
    trackEvent('pricing_viewed', { app_name: 'QualCanvas' });
    trackEvent('marketing_page_viewed', { page: '/pricing' });
  }, []);

  const priceIds = getPriceIds();
  const soloEnabled = Boolean(priceIds.solo.monthly);
  // Set by the upgrade dialog. It only marks a card; checkout still needs a press.
  const [searchParams] = useSearchParams();
  const selectedPlan = isUpgradePathPlainUxEnabled() ? searchParams.get('plan') : null;
  const isSelected = (tier: string) => selectedPlan === tier && plan !== tier;

  const handleUpgrade = async (tier: 'student' | 'solo' | 'pro' | 'team') => {
    trackEvent('cta_clicked', {
      cta_label: `Start ${tier}`,
      location: 'pricing_card',
      target_route: 'stripe_checkout',
    });
    if (!authenticated) {
      trackEvent('signup_started', { source_page: '/pricing', plan: tier });
      navigate('/login?mode=register');
      return;
    }
    if (authType === 'legacy') {
      // Legacy (access-code) users have no Stripe userId and can't checkout
      // until they link an email. Take them to /account (which has the "Link
      // an email" form) rather than just flashing an ephemeral toast.
      toast('Link an email to your account to upgrade.');
      navigate('/account');
      return;
    }

    const priceId = priceIds[tier][period];
    if (!priceId) {
      toast.error('Upgrades are not available right now. Try again in a few minutes.');
      return;
    }

    setLoading(true);
    try {
      const res = await billingApi.createCheckout(priceId, tier);
      const { url } = res.data.data;
      if (url) {
        window.location.href = url;
      }
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    } catch (err: any) {
      toast.error(
        apiErrorMessage(err, "We couldn't open checkout just now. Nothing was charged. Try again in a moment."),
      );
    } finally {
      setLoading(false);
    }
  };

  // Student is the verified-academic tier ($5/mo). The CTA gates on a
  // recognised institution email: unauthenticated visitors are sent to
  // register; authenticated users without one are told it's
  // academic-only rather than silently allowed to check out at the student
  // price. The backend separately refuses to stack the 40% academic coupon on the
  // student price (already-academic pricing).
  const handleStudentSelect = () => {
    if (!authenticated) {
      trackEvent('cta_clicked', { cta_label: 'Start student', location: 'pricing_card', target_route: '/login' });
      trackEvent('signup_started', { source_page: '/pricing', plan: 'student' });
      navigate('/login?mode=register');
      return;
    }
    if (authType === 'legacy') {
      toast('Link an email to your account to upgrade.');
      navigate('/account');
      return;
    }
    if (!isAcademicEmail(email || '')) {
      toast.error('The Student plan requires a verified academic email address.');
      return;
    }
    handleUpgrade('student');
  };

  const handleFreeSelect = () => {
    if (plan === 'pro' || plan === 'team') {
      setPendingTier(null);
      setShowDowngradeWarning(true);
    } else {
      trackEvent('cta_clicked', {
        cta_label: 'Start free',
        location: 'pricing_card',
        target_route: authenticated ? '/canvas' : '/login',
      });
      trackEvent('signup_started', { source_page: '/pricing', plan: 'free' });
      navigate(authenticated ? '/canvas' : '/login?mode=register');
    }
  };

  const qcWalkEase = isQcWalkEaseEnabled();
  const isCurrentPlan = (tier: string) => (qcWalkEase ? authenticated && plan === tier : plan === tier);

  // Shown in place of the upgrade button on whichever tier the user is already
  // on, so we never invite them to re-checkout a plan they already have (the
  // card also carries a "Current" badge via TierCardV2's isCurrent).
  const currentPlanCta = (
    <button
      type="button"
      disabled
      aria-disabled="true"
      className="w-full inline-flex items-center justify-center px-4 py-2.5 rounded-lg border border-gray-200 dark:border-gray-700 text-gray-400 dark:text-gray-500 text-sm font-medium cursor-default"
    >
      Current plan
    </button>
  );

  return (
    <PageShell>
      <div className="max-w-6xl mx-auto px-4 sm:px-6 pt-8 sm:pt-16 pb-12">
        {/* ─── Hero ─── */}
        <div className="max-w-3xl mb-4 sm:mb-12">
          <HairlineRule className="mb-3 sm:mb-6" />
          <Eyebrow className="mb-2 sm:mb-3">Pricing</Eyebrow>
          <DisplayHeading as="h1" size="lg" className="mb-3 sm:mb-5">
            QualCanvas plans and prices.
          </DisplayHeading>
          <p className="text-base sm:text-lg text-gray-600 dark:text-gray-300 leading-snug sm:leading-relaxed">
            Start free. Upgrade when your dissertation does. Prices are in US dollars.
          </p>
        </div>

        {/* Billing toggle */}
        <div className="flex items-center gap-3 mb-4 sm:mb-10">
          <div className="inline-flex items-center bg-gray-100 dark:bg-gray-800 rounded-lg p-1">
            <button
              type="button"
              aria-pressed={period === 'monthly'}
              onClick={() => {
                setPeriod('monthly');
                trackEvent('pricing_toggle_changed', { new_value: 'monthly' });
              }}
              className={`${qcWalkEase ? 'min-h-[44px] ' : ''}px-4 py-2 text-sm font-medium rounded-md transition-colors ${
                period === 'monthly'
                  ? 'bg-white dark:bg-gray-700 shadow-sm text-gray-900 dark:text-white'
                  : 'text-gray-600 dark:text-gray-400'
              }`}
            >
              Monthly
            </button>
            <button
              type="button"
              aria-pressed={period === 'annual'}
              onClick={() => {
                setPeriod('annual');
                trackEvent('pricing_toggle_changed', { new_value: 'annual' });
              }}
              className={`${qcWalkEase ? 'min-h-[44px] ' : ''}px-4 py-2 text-sm font-medium rounded-md transition-colors ${
                period === 'annual'
                  ? 'bg-white dark:bg-gray-700 shadow-sm text-gray-900 dark:text-white'
                  : 'text-gray-600 dark:text-gray-400'
              }`}
            >
              Annual
              {/* Derived from PUBLISHED_PRICES_USD: Team saves 18%, not 20%, so a flat
                  "Save 20%" was false for Team. */}
              <span className="ml-1.5 text-xs text-ochre-800 dark:text-ochre-300 font-semibold">
                Save up to {maxAnnualSavingPercent()}%
              </span>
            </button>
          </div>
        </div>

        {/* ─── Tier cards (Solo appears once VITE_STRIPE_SOLO_MONTHLY_PRICE_ID is configured) ─── */}
        <h2 className="sr-only">QualCanvas plans</h2>
        <div className={`grid grid-cols-1 sm:grid-cols-2 ${soloEnabled ? 'lg:grid-cols-6' : 'lg:grid-cols-5'} gap-4`}>
          <TierCardV2
            name="Free"
            price="$0"
            audience="For trying it out"
            features={['2 canvases', '10 codes', 'CSV export', '4 analysis tools']}
            isCurrent={isCurrentPlan('free')}
            cta={
              isCurrentPlan('free') ? (
                currentPlanCta
              ) : (
                <button
                  onClick={handleFreeSelect}
                  className={`w-full inline-flex items-center justify-center ${qcWalkEase ? 'min-h-[44px] ' : ''}px-4 py-2.5 rounded-lg border border-gray-300 dark:border-gray-600 text-gray-700 dark:text-gray-200 text-sm font-medium hover:bg-gray-50 dark:hover:bg-gray-800 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ochre-400 focus-visible:ring-offset-2`}
                >
                  Start free
                </button>
              )
            }
          />

          <TierCardV2
            name="Student"
            price={tierPrice('student', period).price}
            pricePeriod={tierPrice('student', period).pricePeriod}
            audience="Verified academic email, for students"
            features={['5 canvases', 'AI auto-code', 'All 13 analysis tools', 'Ethics + cases']}
            isCurrent={isCurrentPlan('student')}
            isSelected={isSelected('student')}
            footnote="Requires a verified academic email."
            cta={
              isCurrentPlan('student') ? (
                currentPlanCta
              ) : (
                <button
                  onClick={handleStudentSelect}
                  disabled={loading}
                  className="w-full inline-flex items-center justify-center px-4 py-2.5 rounded-lg border border-gray-300 dark:border-gray-600 text-gray-700 dark:text-gray-200 text-sm font-medium hover:bg-gray-50 dark:hover:bg-gray-800 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ochre-400 focus-visible:ring-offset-2 disabled:opacity-50"
                >
                  {loading ? 'Loading…' : 'Start Student'}
                </button>
              )
            }
          />

          {soloEnabled && (
            <TierCardV2
              name="Solo"
              price={tierPrice('solo', period).price}
              pricePeriod={tierPrice('solo', period).pricePeriod}
              audience="Code your whole project on one plan"
              features={[
                '5 canvases',
                'Unlimited transcripts & codes',
                '50,000 words / transcript',
                'All 13 analysis tools',
                'AI on your own key',
                'CSV, Word & Excel export',
              ]}
              isCurrent={isCurrentPlan('solo')}
              isSelected={isSelected('solo')}
              cta={
                isCurrentPlan('solo') ? (
                  currentPlanCta
                ) : (
                  <button
                    onClick={() => handleUpgrade('solo')}
                    disabled={loading}
                    className="w-full inline-flex items-center justify-center px-4 py-2.5 rounded-lg border border-gray-300 dark:border-gray-600 text-gray-700 dark:text-gray-200 text-sm font-medium hover:bg-gray-50 dark:hover:bg-gray-800 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ochre-400 focus-visible:ring-offset-2 disabled:opacity-50"
                  >
                    {loading ? 'Loading…' : 'Start Solo'}
                  </button>
                )
              }
            />
          )}

          <TierCardV2
            name="Pro"
            price={tierPrice('pro', period).price}
            pricePeriod={tierPrice('pro', period).pricePeriod}
            audience="For one researcher"
            features={[
              'One coder: you',
              'Unlimited free viewers',
              'Unlimited canvases',
              '50,000 words / transcript',
              'All 13 analysis tools',
              'Auto-code',
              'Ethics + cases',
              '5 share codes',
            ]}
            isCurrent={isCurrentPlan('pro')}
            isSelected={isSelected('pro')}
            cta={
              isCurrentPlan('pro') ? (
                currentPlanCta
              ) : (
                <button
                  onClick={() => {
                    if (plan === 'team') {
                      setPendingTier('pro');
                      setShowDowngradeWarning(true);
                    } else {
                      handleUpgrade('pro');
                    }
                  }}
                  disabled={loading}
                  className="w-full inline-flex items-center justify-center px-4 py-2.5 rounded-lg bg-ochre-500 hover:bg-ochre-600 text-ink-950 text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ochre-400 focus-visible:ring-offset-2 disabled:opacity-50"
                >
                  {loading ? 'Loading…' : 'Start Pro'}
                </button>
              )
            }
          />

          <TierCardV2
            name="Team"
            price={tierPrice('team', period).price}
            pricePeriod={tierPrice('team', period).pricePeriod}
            audience="For research groups"
            features={[
              'Everything in Pro',
              'A seat for you and each coder',
              'Intercoder κ + α (on demand)',
              'Unlimited share codes',
              'Team admin',
              'Priority support',
            ]}
            isCurrent={isCurrentPlan('team')}
            isSelected={isSelected('team')}
            cta={
              isCurrentPlan('team') ? (
                currentPlanCta
              ) : (
                <button
                  onClick={() => handleUpgrade('team')}
                  disabled={loading}
                  className="w-full inline-flex items-center justify-center px-4 py-2.5 rounded-lg border border-gray-300 dark:border-gray-600 text-gray-700 dark:text-gray-200 text-sm font-medium hover:bg-gray-50 dark:hover:bg-gray-800 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ochre-400 focus-visible:ring-offset-2 disabled:opacity-50"
                >
                  {loading ? 'Loading…' : 'Start Team'}
                </button>
              )
            }
          />

          <TierCardV2
            name="Institutions"
            price="Custom"
            pricePeriod="Discuss volume needs"
            audience="For departments and faculties"
            features={[
              'Everything in Team',
              'Volume licensing discussion',
              'Procurement support',
              'DPA + sub-processor information',
              'Institutional onboarding',
              'Research-desk contact',
            ]}
            cta={
              <a
                href={RESEARCH_DESK_EMAIL}
                onClick={() =>
                  trackEvent('cta_clicked', {
                    cta_label: 'Email the research desk',
                    location: 'pricing_card',
                    target_route: 'research_desk',
                  })
                }
                className="w-full inline-flex items-center justify-center px-4 py-2.5 rounded-lg border border-gray-300 dark:border-gray-600 text-gray-700 dark:text-gray-200 text-sm font-medium hover:bg-gray-50 dark:hover:bg-gray-800 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ochre-400 focus-visible:ring-offset-2"
              >
                Email the research desk
              </a>
            }
          />
        </div>

        {/* Academic discount strip */}
        <div className="mt-6 text-center text-sm text-gray-600 dark:text-gray-400">
          <span className="font-medium text-gray-900 dark:text-white">
            Students: ${PUBLISHED_PRICES_USD.student.monthly} a month on the Student plan.
          </span>{' '}
          Faculty and staff get{' '}
          <span className="font-medium text-gray-900 dark:text-white">
            40% off Pro and Team with a verified academic email
          </span>
          , applied automatically at checkout.
        </div>
      </div>

      {/* ─── Comparison table ─── */}
      <div className="max-w-6xl mx-auto px-4 sm:px-6 pb-12">
        <div className="mb-10">
          <HairlineRule className="mb-4" />
          <Eyebrow className="mb-3">Full comparison</Eyebrow>
          <DisplayHeading as="h2" size="md">
            Side by side.
          </DisplayHeading>
        </div>
        <ComparisonTable
          columns={['Feature', 'Free', 'Student', 'Pro', 'Team', 'Institutions']}
          groups={[
            {
              heading: 'Workspace',
              rows: [
                { feature: 'Canvases', values: ['2', '5', 'Unlimited', 'Unlimited', 'Unlimited'] },
                {
                  feature: 'Transcripts per canvas',
                  values: ['5', 'Unlimited', 'Unlimited', 'Unlimited', 'Unlimited'],
                },
                { feature: 'Words per transcript', values: ['10,000', '50,000', '50,000', '50,000', '50,000'] },
                { feature: 'Codes', values: ['10', 'Unlimited', 'Unlimited', 'Unlimited', 'Unlimited'] },
              ],
            },
            {
              heading: 'Coding & analysis',
              rows: [
                { feature: 'Auto-code (AI-assisted)', values: ['—', '✓', '✓', '✓', '✓'] },
                { feature: 'Analysis tools', values: ['4', 'All 13', 'All 13', 'All 13', 'All 13'] },
                { feature: 'Cases + cross-case', values: ['—', '✓', '✓', '✓', '✓'] },
                { feature: 'Intercoder reliability (κ + α)', values: ['—', '—', '—', '✓', '✓'] },
              ],
            },
            {
              heading: 'Collaboration',
              rows: [
                { feature: 'Share codes', values: ['—', '2', '5', 'Unlimited', 'Unlimited'] },
                // Pro is one person: the owner is its only coder. On Team every
                // coder (editing collaborator or team member) is a paid seat.
                // Viewers are free on both. Caps come from PLAN_LIMITS
                // (maxCollaborators, maxCoders), the numbers the server enforces;
                // prices from PUBLISHED_PRICES_USD.
                {
                  feature: 'People per canvas (coders + viewers)',
                  values: [
                    collaboratorCap(PLAN_LIMITS.free.maxCollaborators),
                    collaboratorCap(PLAN_LIMITS.student.maxCollaborators),
                    collaboratorCap(PLAN_LIMITS.pro.maxCollaborators),
                    collaboratorCap(PLAN_LIMITS.team.maxCollaborators),
                    'Unlimited',
                  ],
                },
                {
                  feature: 'Coders',
                  values: [coderCap('free'), coderCap('student'), coderCap('pro'), coderCap('team'), 'Unlimited'],
                },
                {
                  feature: 'Price per coder',
                  values: [
                    '—',
                    '—',
                    'One person',
                    period === 'annual'
                      ? `$${PUBLISHED_PRICES_USD.team.annual}/seat/yr`
                      : `$${PUBLISHED_PRICES_USD.team.monthly}/seat/mo`,
                    'Custom',
                  ],
                },
                { feature: 'Read-only viewers', values: ['—', '—', 'Free', 'Free', 'Free'] },
                { feature: 'Team management', values: ['—', '—', '—', '✓', '✓'] },
                { feature: 'SSO + SCIM', values: ['—', '—', '—', '—', 'Not available'] },
              ],
            },
            {
              heading: 'Ethics + compliance',
              rows: [
                { feature: 'Ethics + consent tracking', values: ['—', '✓', '✓', '✓', '✓'] },
                { feature: 'Audit log', values: ['90 days', '90 days', '90 days', '90 days', '90 days'] },
                { feature: 'DPA available', values: ['—', '✓', '✓', '✓', '✓'] },
                { feature: 'BAA available', values: ['—', '—', '—', '—', 'Not available'] },
                { feature: 'EU residency option', values: ['—', '—', '—', '—', 'Not available'] },
              ],
            },
            {
              heading: 'Export + import',
              // Every row here is asserted against `allowedExportFormats` in
              // shared/types/plans.ts by PricingPage.test.tsx.
              rows: [
                { feature: 'CSV export', values: ['✓', '✓', '✓', '✓', '✓'] },
                { feature: 'PNG / HTML / Markdown', values: ['—', '✓', '✓', '✓', '✓'] },
                // `docx` and `xlsx` have been in every paid tier's
                // allowedExportFormats all along but were advertised nowhere,
                // so the refusal a Free user gets ("XLSX export is available on
                // the Student, Pro, and Team plans") pointed at a page that
                // never named the format they had just been refused.
                { feature: 'Word + Excel reports', values: ['—', '✓', '✓', '✓', '✓'] },
                { feature: 'QDPX import & export (NVivo / ATLAS.ti)', values: ['—', '✓', '✓', '✓', '✓'] },
              ],
            },
            {
              heading: 'AI',
              rows: [
                // Not "Unlimited": every paid tier shares the same 1,000/day
                // fair-use ceiling (AI_REQUESTS_PER_DAY_FAIR_USE in
                // shared/types/plans.ts, enforced by checkAiAccess),
                // and that module's own comment names "Unlimited" here as a
                // false claim. PricingPage.test.tsx pins the number to it.
                {
                  feature: 'AI text analysis',
                  values: ['—', '1,000/day fair use', '1,000/day fair use', '1,000/day fair use', 'Custom'],
                },
                // No plan includes transcription minutes or hours, and none ever
                // will: JMS Dev Lab holds no paid AI key (decision 28 Sep 2026).
                // Every recording is transcribed on the researcher's own OpenAI
                // key and OpenAI bills them directly. Do not add an hours row.
                {
                  feature: 'Audio transcription (with your own OpenAI key)',
                  values: [
                    PLAN_LIMITS.free.fileUploadEnabled
                      ? '✓'
                      : PLAN_LIMITS.free.maxAudioImports > 0
                        ? `${PLAN_LIMITS.free.maxAudioImports} file`
                        : '—',
                    PLAN_LIMITS.student.fileUploadEnabled ? '✓' : '—',
                    PLAN_LIMITS.pro.fileUploadEnabled ? '✓' : '—',
                    PLAN_LIMITS.team.fileUploadEnabled ? '✓' : '—',
                    '✓',
                  ],
                },
                {
                  feature: 'AI runs on your own OpenAI, Anthropic or Google account (the provider bills you)',
                  values: ['—', '✓', '✓', '✓', '✓'],
                },
              ],
            },
            {
              heading: 'Support',
              rows: [
                {
                  feature: 'Email response',
                  values: ['Best effort', 'Best effort', '48h', '24h priority', 'Dedicated'],
                },
                { feature: 'Academic pricing', values: ['—', 'Built in', '40% off', '40% off', 'Custom'] },
              ],
            },
          ]}
        />
      </div>

      {/* ─── CompetitorRow strip ─── */}
      <div className="max-w-6xl mx-auto px-4 sm:px-6 py-12">
        <CompetitorRow
          eyebrow="How we compare"
          qualcanvas={{
            pricing: `$${PUBLISHED_PRICES_USD.student.monthly}–$${PUBLISHED_PRICES_USD.team.monthly}/mo · published`,
            note: `On this page. $${PUBLISHED_PRICES_USD.student.monthly} students, 40% academic discount.`,
          }}
          competitors={[
            { name: 'NVivo', pricing: '~$1,200/yr · gated', href: 'https://shop.lumivero.com', vsSlug: 'nvivo' },
            {
              name: 'ATLAS.ti',
              pricing: '~$5/mo student · gated',
              href: 'https://atlasti.com/student-licenses',
              vsSlug: 'atlas-ti',
            },
            {
              name: 'Dedoose',
              pricing: '$17.95 active month',
              href: 'https://www.dedoose.com/home/pricing',
              vsSlug: 'dedoose',
            },
          ]}
          footnote="Competitor prices verified 2026-05-14 from each vendor's public page where available; third-party sourced otherwise. See /vs for the full side-by-side comparison."
        />

        <div
          className="mt-10 rounded-xl border border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-900/60 p-6"
          data-testid="student-price-comparison"
        >
          <div className="mb-4">
            <Eyebrow className="mb-1.5">Student pricing side by side</Eyebrow>
            <h2 className="text-xl font-semibold text-gray-900 dark:text-white">
              QualCanvas Student is ${PUBLISHED_PRICES_USD.student.annual}/year (${PUBLISHED_PRICES_USD.student.monthly}
              /month)
            </h2>
          </div>
          <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="Student pricing comparison table">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-gray-200 dark:border-gray-700 text-xs uppercase tracking-wider text-gray-500 dark:text-gray-400">
                  <th className="py-2.5 pr-4 font-medium">Tool</th>
                  <th className="py-2.5 px-4 font-medium">Student price</th>
                  <th className="py-2.5 pl-4 font-medium">Notes</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100 dark:divide-gray-800 text-gray-700 dark:text-gray-300">
                <tr className="bg-ochre-50/50 dark:bg-ochre-900/15 font-medium text-gray-900 dark:text-white">
                  <td className="py-3 pr-4">QualCanvas Student</td>
                  <td className="py-3 px-4">
                    ${PUBLISHED_PRICES_USD.student.annual}/year (${PUBLISHED_PRICES_USD.student.monthly}/month) USD
                  </td>
                  <td className="py-3 pl-4">
                    Verified academic email, browser-based, all 13 analysis tools, QDPX import and export.
                  </td>
                </tr>
                <tr>
                  <td className="py-3 pr-4">NVivo Student</td>
                  <td className="py-3 px-4">EUR 115/year (Desktop), EUR 170/year (AI Cloud)</td>
                  <td className="py-3 pl-4">Published on shop.lumivero.com/qda-and-research/nvivo (EUR).</td>
                </tr>
                <tr>
                  <td className="py-3 pr-4">Dedoose Student</td>
                  <td className="py-3 px-4">$12.95/active month (USD)</td>
                  <td className="py-3 pl-4">
                    Published on dedoose.com/home/pricing (about $155/year if active all 12 months).
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* ─── Annual savings callout ─── */}
      <div className="max-w-6xl mx-auto px-4 sm:px-6 py-8 text-center">
        {period === 'annual' && (
          <p className="text-sm text-emerald-700 dark:text-emerald-400 mt-3 font-medium">
            Save ${annualSavingUsd('pro')}/year on Pro · ${annualSavingUsd('team')}/seat/year on Team with annual
            billing.
          </p>
        )}
      </div>

      {/* ─── FAQ ─── */}
      <div className="max-w-3xl mx-auto px-4 sm:px-6 py-16">
        <div className="mb-10">
          <HairlineRule className="mb-4" />
          <Eyebrow className="mb-3">Frequently asked</Eyebrow>
        </div>
        <FAQ items={PRICING_FAQS} />
      </div>

      {/* ─── CTA stripe ─── */}
      <CTAStripe
        headline="Start coding. Free."
        sub="No credit card. Academic discount automatic. Cancel any time."
        primary={
          <button
            onClick={handleFreeSelect}
            className="
              inline-flex items-center justify-center
              bg-ochre-400 hover:bg-ochre-300 active:bg-ochre-500
              text-ink-950 font-semibold
              px-8 py-3.5 rounded-lg
              transition-colors duration-150
              focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ochre-300 focus-visible:ring-offset-2 focus-visible:ring-offset-ink-900
            "
          >
            Start free
          </button>
        }
        secondary={
          <a
            href={RESEARCH_DESK_EMAIL}
            className="
              inline-flex items-center justify-center
              text-gray-300 hover:text-white
              underline-offset-4 hover:underline decoration-ochre-400
              font-medium px-4 py-3
            "
          >
            Talk to research desk →
          </a>
        }
      />

      {/* ─── Downgrade warning modal (preserved verbatim from legacy) ─── */}
      {showDowngradeWarning && (
        <div
          ref={dialogRef}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm"
          role="alertdialog"
          aria-modal="true"
        >
          <div className="bg-white dark:bg-gray-800 rounded-2xl shadow-2xl max-w-md w-full mx-4 p-6 modal-enter">
            <h3 className="text-lg font-semibold text-gray-900 dark:text-white mb-2">Downgrade plan?</h3>
            <p className="text-sm text-gray-600 dark:text-gray-300 mb-4">
              Downgrading will limit your account to the Free plan limits:
            </p>
            <ul className="text-sm text-gray-600 dark:text-gray-400 space-y-1 mb-6 list-disc list-inside">
              <li>2 canvases, 5 transcripts, 10 codes</li>
              <li>Stats, word cloud, sentiment &amp; search analysis only</li>
              <li>No sharing, auto-code, or ethics panel</li>
            </ul>
            <p className="text-sm text-gray-500 dark:text-gray-400 mb-6">
              Your existing data is preserved, but you won't be able to create new resources beyond the limits. Manage
              your subscription from Account settings.
            </p>
            <div className="flex gap-3">
              <button
                onClick={() => setShowDowngradeWarning(false)}
                className="flex-1 py-2.5 bg-ochre-500 hover:bg-ochre-600 text-ink-950 rounded-lg text-sm font-medium transition-colors"
              >
                Keep current plan
              </button>
              <button
                onClick={() => {
                  setShowDowngradeWarning(false);
                  if (authenticated) {
                    navigate('/account');
                  }
                }}
                className="flex-1 py-2.5 border border-gray-300 dark:border-gray-600 text-gray-700 dark:text-gray-300 rounded-lg hover:bg-gray-50 dark:hover:bg-gray-700 text-sm font-medium transition-colors"
              >
                Manage in Account
              </button>
            </div>
          </div>
        </div>
      )}
    </PageShell>
  );
}
