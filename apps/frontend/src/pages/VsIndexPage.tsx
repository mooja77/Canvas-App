import { useEffect } from 'react';
import { Link } from 'react-router-dom';
import { usePageMeta } from '../hooks/usePageMeta';
import { trackEvent } from '../utils/analytics';
import PageShell from '../components/marketing/PageShell';
import Eyebrow from '../components/marketing/Eyebrow';
import DisplayHeading from '../components/marketing/DisplayHeading';
import HairlineRule from '../components/marketing/HairlineRule';

/**
 * /vs — index page for the comparison surfaces per docs/refresh/06-pages/15.
 *
 * Three /vs/[competitor] pages ship via MDX during Phase 3 follow-on. They
 * each need paragraph-level legal review (R15) before publish. Until then,
 * this index lists what's coming and offers the quick-verdict summary
 * directly.
 *
 * Voice rule: every claim sourced + dated. The honesty is the marketing.
 */

interface VsTarget {
  slug: string;
  competitor: string;
  shortLabel: string;
  quickVerdict: string;
  plainQuickVerdict: string;
  pricing: string;
  pricingSource: string;
  status: 'draft' | 'review' | 'published';
}

const TARGETS: VsTarget[] = [
  {
    slug: 'nvivo',
    competitor: 'NVivo (Lumivero)',
    shortLabel: 'NVivo',
    quickVerdict:
      'NVivo is the most-cited tool in the field. If your committee already reads NVivo papers, that lineage is real. If you are starting fresh, QualCanvas is the cleaner option: pricing is on the page, the codebook is real-time-shared, no lock-in via QDPX in both directions.',
    plainQuickVerdict:
      'NVivo is widely cited in qualitative research. If your committee already works in NVivo, that familiarity helps. If you are starting fresh, QualCanvas shows all prices upfront, shares your codebook in real time, and imports or exports QDPX files cleanly.',
    pricing: 'Pro $15/mo or $144/yr; NVivo pricing varies by licence and is not listed on its product page',
    pricingSource: 'lumivero.com/products/nvivo, checked 3 November 2026',
    status: 'published',
  },
  {
    slug: 'atlas-ti',
    competitor: 'ATLAS.ti',
    shortLabel: 'ATLAS.ti',
    quickVerdict:
      'ATLAS.ti is an established desktop and web tool with strong multimedia support. QualCanvas keeps AI to suggestions you accept or reject, and publishes every price and its security and AI policies on this site. If your supervisor or team already uses ATLAS.ti, use it; .qdpx lets you move a project between the two.',
    plainQuickVerdict:
      'ATLAS.ti is an established desktop and web tool with strong multimedia support. QualCanvas keeps AI to suggestions you approve or reject, and publishes all prices, security notes, and AI policies openly. Use QDPX files to move projects between both tools.',
    pricing: 'Pro $15/mo or $144/yr; ATLAS.ti student licences last one year, price on its site',
    pricingSource: 'atlasti.com/student-licenses, checked 3 November 2026',
    status: 'published',
  },
  {
    slug: 'dedoose',
    competitor: 'Dedoose',
    shortLabel: 'Dedoose',
    quickVerdict:
      "Dedoose's active-month billing is genuinely flexible. If you code in bursts (a month here, a month there) Dedoose can be cheaper. QualCanvas is steadier — pay-as-you-need, academic discount applied automatically for recognised institution emails, real-time collab built in instead of as an upgrade.",
    plainQuickVerdict:
      "Dedoose's active-month billing is flexible if you code in short bursts. QualCanvas keeps pricing steady, applies the academic discount automatically for recognised institution emails, and includes real-time sharing.",
    pricing: 'Pro $15/mo or $144/yr vs Dedoose $17.95 per active month (student $12.95)',
    pricingSource: 'dedoose.com/home/pricing, checked 3 November 2026',
    status: 'published',
  },
];

export function isVsPageEaseEnabled(): boolean {
  return import.meta.env?.VITE_VS_PAGE_EASE_ENABLED === 'true';
}

export default function VsIndexPage() {
  const easeEnabled = isVsPageEaseEnabled();
  usePageMeta(
    'NVivo, ATLAS.ti & Dedoose Alternative | Compare QualCanvas',
    'Looking for an NVivo, ATLAS.ti, or Dedoose alternative? Compare pricing, QDPX import and export, student rates ($48/yr), and browser-based qualitative coding.',
  );

  useEffect(() => {
    trackEvent('marketing_page_viewed', { page: '/vs' });
  }, []);

  // Deep links from /pricing land here as /vs#nvivo etc. The browser's native
  // anchor scroll fires before React renders the sections, so scroll to the
  // target ourselves once the content is on the page.
  useEffect(() => {
    const hash = window.location.hash.slice(1);
    if (!hash) return;
    const el = document.getElementById(hash);
    if (el) requestAnimationFrame(() => el.scrollIntoView({ behavior: 'smooth', block: 'start' }));
  }, []);

  return (
    <PageShell>
      <article className="max-w-4xl mx-auto px-4 sm:px-6 pt-16 pb-24">
        <HairlineRule className="mb-6" />
        <Eyebrow className="mb-3">Comparisons</Eyebrow>
        <DisplayHeading size="lg" className="mb-7">
          A browser-based alternative to NVivo, ATLAS.ti, and Dedoose.
        </DisplayHeading>
        <p className="text-lg text-gray-600 dark:text-gray-300 leading-relaxed max-w-2xl">
          {easeEnabled
            ? 'Compare QualCanvas with NVivo, ATLAS.ti, and Dedoose. Check prices, QDPX project import and export, and what moves over cleanly. Every fact includes its source and date.'
            : 'Three sourced comparisons against the most-used qualitative-analysis tools, including pricing, QDPX project import and export, and what moves over cleanly. Every claim has a date and a source link.'}
        </p>

        {easeEnabled && (
          <nav aria-label="Jump to tool comparison" className="mt-8 flex flex-wrap gap-3">
            {TARGETS.map((t) => (
              <a
                key={t.slug}
                href={`#${t.slug}`}
                className="min-h-[44px] inline-flex items-center px-4 py-2 rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800/60 text-sm font-medium text-gray-800 dark:text-gray-200 hover:border-ochre-500 hover:text-ochre-700 dark:hover:text-ochre-400 transition-colors"
              >
                {t.shortLabel}
              </a>
            ))}
          </nav>
        )}

        {/* Quick verdicts */}
        <div className={easeEnabled ? 'mt-12 space-y-8' : 'mt-16 space-y-10'}>
          {TARGETS.map((t) => (
            <section
              key={t.slug}
              id={t.slug}
              className={
                easeEnabled
                  ? 'scroll-mt-24 rounded-2xl p-6 sm:p-8 bg-white dark:bg-gray-800/60 ring-1 ring-gray-200 dark:ring-gray-700'
                  : 'scroll-mt-24 rounded-2xl p-8 bg-white dark:bg-gray-800/60 ring-1 ring-gray-200 dark:ring-gray-700'
              }
            >
              <div className="flex items-baseline justify-between gap-4 mb-4">
                <h2
                  className="font-display text-2xl sm:text-3xl text-gray-900 dark:text-white"
                  style={{ fontFeatureSettings: '"ss01"', fontVariationSettings: "'opsz' 72, 'wght' 580" }}
                >
                  QualCanvas vs. {t.competitor}
                </h2>
                {t.status === 'draft' && (
                  <span className="text-xs font-medium uppercase tracking-wider text-gray-500 dark:text-gray-400 flex-shrink-0">
                    Full page · drafting
                  </span>
                )}
              </div>
              <p className="text-base text-gray-700 dark:text-gray-300 leading-relaxed mb-4">
                {easeEnabled ? t.plainQuickVerdict : t.quickVerdict}
              </p>
              <div className="text-xs text-gray-500 dark:text-gray-400 leading-relaxed">
                <strong className="font-semibold text-gray-900 dark:text-white">Pricing today:</strong> {t.pricing}.{' '}
                <em className="text-gray-500 dark:text-gray-400">Source: {t.pricingSource}.</em>
              </div>
            </section>
          ))}
        </div>

        {easeEnabled && (
          <section
            aria-label="Start with QualCanvas"
            className="mt-12 rounded-2xl p-6 sm:p-8 bg-ochre-50/70 dark:bg-gray-800/80 ring-1 ring-ochre-200 dark:ring-gray-700"
          >
            <h2
              className="font-display text-2xl sm:text-3xl text-gray-900 dark:text-white mb-2"
              style={{ fontFeatureSettings: '"ss01"', fontVariationSettings: "'opsz' 72, 'wght' 580" }}
            >
              Try QualCanvas on a real project
            </h2>
            <p className="text-base text-gray-700 dark:text-gray-300 leading-relaxed mb-6">
              Start on the free plan with no card needed. Import or export QDPX files anytime.
            </p>
            <div className="flex flex-col sm:flex-row gap-3">
              <Link
                to="/login?mode=register"
                onClick={() =>
                  trackEvent('cta_clicked', {
                    cta_label: 'Start free',
                    location: 'vs_index',
                    target_route: '/login?mode=register',
                  })
                }
                className="min-h-[44px] inline-flex items-center justify-center px-6 py-3 rounded-xl bg-ochre-600 hover:bg-ochre-700 text-white font-medium text-base transition-colors"
              >
                Start free
              </Link>
              <Link
                to="/pricing"
                onClick={() =>
                  trackEvent('cta_clicked', {
                    cta_label: 'See plans and prices',
                    location: 'vs_index',
                    target_route: '/pricing',
                  })
                }
                className="min-h-[44px] inline-flex items-center justify-center px-5 py-3 rounded-xl border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-900 text-gray-900 dark:text-white font-medium text-base hover:bg-gray-50 dark:hover:bg-gray-800 transition-colors"
              >
                See plans and prices
              </Link>
            </div>
          </section>
        )}

        {/* Note on the longer pages */}
        {easeEnabled ? (
          <div className="mt-12 pt-8 border-t border-gray-200 dark:border-gray-800 text-sm text-gray-600 dark:text-gray-400 leading-relaxed">
            <p className="font-medium text-gray-900 dark:text-white mb-2">More comparison guides</p>
            <ul className="flex flex-wrap gap-x-4 gap-y-1">
              <li>
                <a
                  className="min-h-[44px] inline-flex items-center underline decoration-ochre-500 underline-offset-2 hover:text-gray-900 dark:hover:text-white"
                  href="/nvivo-alternatives"
                >
                  NVivo alternatives compared
                </a>
              </li>
              <li>
                <a
                  className="min-h-[44px] inline-flex items-center underline decoration-ochre-500 underline-offset-2 hover:text-gray-900 dark:hover:text-white"
                  href="/free-qualitative-coding-software"
                >
                  Free qualitative coding software for students
                </a>
              </li>
              <li>
                <a
                  className="min-h-[44px] inline-flex items-center underline decoration-ochre-500 underline-offset-2 hover:text-gray-900 dark:hover:text-white"
                  href="/intercoder-reliability-software"
                >
                  Intercoder reliability software
                </a>
              </li>
            </ul>
            <p className="mt-3">
              Competitor facts are read from their own pages on the date shown. Have a specific question?{' '}
              <a
                className="min-h-[44px] inline-flex items-center underline decoration-ochre-500 underline-offset-2 hover:text-gray-900 dark:hover:text-white"
                href="mailto:compare@qualcanvas.com"
              >
                Email compare@qualcanvas.com
              </a>
            </p>
          </div>
        ) : (
          <div className="mt-16 pt-10 border-t border-gray-200 dark:border-gray-800 text-sm text-gray-500 dark:text-gray-400 leading-relaxed">
            <p>
              Longer answers:{' '}
              <a className="underline" href="/nvivo-alternatives">
                NVivo alternatives compared
              </a>
              ,{' '}
              <a className="underline" href="/free-qualitative-coding-software">
                free qualitative coding software for students
              </a>{' '}
              and{' '}
              <a className="underline" href="/intercoder-reliability-software">
                intercoder reliability software
              </a>
              . Competitor facts are read from their own pages on the date shown and can change.
            </p>
            <p className="mt-3">
              Want a specific question answered ahead of the full pages? Email{' '}
              <a
                className="underline decoration-ochre-500 underline-offset-2 hover:text-gray-900 dark:hover:text-white"
                href="mailto:compare@qualcanvas.com"
              >
                compare@qualcanvas.com
              </a>
              .
            </p>
          </div>
        )}
      </article>
    </PageShell>
  );
}
