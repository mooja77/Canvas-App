import { lazy, Suspense, useEffect } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { usePageMeta } from '../hooks/usePageMeta';
import { trackEvent } from '../utils/analytics';
import { isQcWalkEaseEnabled } from '../utils/qcWalkEase';
import PageShell from '../components/marketing/PageShell';
import DisplayHeading from '../components/marketing/DisplayHeading';
import FAQ from '../components/marketing/FAQ';
import CTAStripe from '../components/marketing/CTAStripe';
import { ProductClip, ProductScreenshot, OldWayDiagram } from '../components/marketing/ProductMedia';
import { PUBLISHED_PRICES_USD } from '@qualcanvas/shared';
import { LANDING_FAQS } from '../content/marketingFaqs';

// Lazy: the interactive demo (with IndexedDB + idb-keyval) loads after first
// paint so it does not bloat the initial bundle. SSR / no-JS visitors get the
// static placeholder rendered as the Suspense fallback below.
const InteractiveDemo = lazy(() => import('../components/marketing/InteractiveDemo'));

export default function LandingPage() {
  const navigate = useNavigate();
  usePageMeta(
    'QualCanvas — Qualitative coding software on a visual canvas',
    'Code interview transcripts, group codes into themes and write memos in your browser. For students, academics and teams. Free plan; paid plans from $5 a month.',
  );

  useEffect(() => {
    trackEvent('marketing_page_viewed', { page: '/' });
  }, []);

  const qcWalkEase = isQcWalkEaseEnabled();
  const handleStartFree = (location: string) => {
    trackEvent('cta_clicked', { cta_label: 'Start free', location, target_route: '/login' });
    trackEvent('signup_started', { source_page: '/', plan: 'free' });
    navigate('/login?mode=register');
  };

  return (
    <PageShell>
      {/* 1. Hero: Live visual canvas first */}
      <section className="max-w-6xl mx-auto px-4 sm:px-6 pt-8 sm:pt-16 pb-10 sm:pb-20">
        <div className="max-w-3xl mb-6 sm:mb-10">
          <DisplayHeading size="xl" className="mb-4 sm:mb-5 !text-[36px] sm:!text-[58px] lg:!text-[68px]">
            Code interviews on a visual canvas, not in nested folders.
          </DisplayHeading>
          <p className="text-base sm:text-xl text-gray-600 dark:text-gray-300 max-w-2xl leading-relaxed mb-5 sm:mb-7">
            Put transcripts, codes, themes, memos, and charts on one spatial board in your browser. Highlight a quote
            and watch it link straight to its theme.
          </p>
          <div className="flex flex-wrap items-center gap-4">
            <button
              type="button"
              onClick={() => handleStartFree('landing_hero')}
              className="
                inline-flex items-center justify-center min-h-[48px]
                bg-ochre-500 hover:bg-ochre-600 active:bg-ochre-700
                text-ink-950 font-semibold
                px-8 py-3 rounded-lg shadow-sm
                transition-colors duration-150
                focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ochre-400 focus-visible:ring-offset-2
              "
            >
              Start free
            </button>
            <Link
              to="/pricing"
              onClick={() =>
                trackEvent('cta_clicked', {
                  cta_label: 'See pricing',
                  location: 'landing_hero',
                  target_route: '/pricing',
                })
              }
              className="
                inline-flex items-center min-h-[44px] px-2
                text-base font-medium text-ochre-700 dark:text-ochre-400
                underline-offset-4 hover:underline decoration-ochre-500
                focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ochre-400 focus-visible:ring-offset-2
                rounded
              "
            >
              See pricing
            </Link>
          </div>
          <p className="text-sm text-gray-600 dark:text-gray-400 mt-4">
            <span data-testid="hero-prices" className="block font-medium text-gray-800 dark:text-gray-200 mb-1">
              Free, then Student ${PUBLISHED_PRICES_USD.student.monthly}, Pro ${PUBLISHED_PRICES_USD.pro.monthly} or
              Team ${PUBLISHED_PRICES_USD.team.monthly} a month.
            </span>
            Free plan, no card needed. New accounts get 14 days of Pro features after email verification.
          </p>
        </div>

        <figure
          aria-labelledby="hero-canvas-caption"
          className="rounded-2xl bg-ink-950 p-2 sm:p-3 shadow-2xl shadow-ink-950/15 ring-1 ring-ink-900/10"
        >
          <ProductClip
            videoSrc="/product/clip-coding-transcript.mp4"
            posterStem="hero-canvas-workspace"
            label="QualCanvas coding clip"
            priority
            alt="Real QualCanvas workspace showing anonymized primary care triage transcripts P01 and P02 with colored inline highlights linked by curved edges to theme and code nodes, reflexive memos, and a live frequency chart."
            className="rounded-xl bg-white"
          />
          <figcaption
            id="hero-canvas-caption"
            className="px-2 pt-3 pb-1 text-xs sm:text-sm text-gray-300 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1"
          >
            <span>
              {qcWalkEase
                ? 'Real QualCanvas workspace shown with a sample primary care triage study (P01 to P03).'
                : 'Real QualCanvas workspace opened on a synthetic primary care triage study (P01 to P03).'}
            </span>
            <span className="text-gray-400">Transcripts, codes, memos, and live charts on one board.</span>
          </figcaption>
        </figure>
      </section>

      {/* 2. Try coding right here (lazy interactive sandbox, placed high for mobile visitors) */}
      <section
        className="border-y border-gray-200 dark:border-gray-800 bg-gray-50/70 dark:bg-gray-900/50 py-10 sm:py-20"
        aria-label="Interactive coding demo"
      >
        <div className="max-w-6xl mx-auto px-4 sm:px-6">
          <div className="max-w-2xl mb-6 sm:mb-8">
            <DisplayHeading as="h2" size="md" className="mb-2">
              Try coding a passage right here.
            </DisplayHeading>
            <p className="text-base text-gray-600 dark:text-gray-300">
              Highlight any words in the excerpt below to apply a code. No account needed.
            </p>
          </div>
          <Suspense fallback={<DemoPlaceholder onStart={() => handleStartFree('landing_demo')} />}>
            <InteractiveDemo />
          </Suspense>
        </div>
      </section>

      {/* 3. Pricing (exact published USD prices from shared/types/pricing.ts) */}
      <section className="border-b border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-950 py-10 sm:py-20">
        <div className="max-w-6xl mx-auto px-4 sm:px-6">
          <div className="max-w-2xl mb-6 sm:mb-10">
            <DisplayHeading as="h2" size="md" className="mb-2 sm:mb-3">
              Simple pricing, free to start.
            </DisplayHeading>
            <p className="text-base text-gray-600 dark:text-gray-300">
              Start on the Free plan with no time limit. Upgrade only when your study grows.
            </p>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
            {[
              {
                name: 'Free',
                price: '$0',
                yearly: 'No time limit',
                bullet: '2 canvases, 5 transcripts each, 10 codes, CSV export, 4 analysis tools.',
              },
              {
                name: 'Student',
                price: `$${PUBLISHED_PRICES_USD.student.monthly}`,
                yearly: `or $${PUBLISHED_PRICES_USD.student.annual} a year`,
                bullet:
                  'Verified academic email, 5 canvases, unlimited transcripts and codes, all 13 tools, AI auto-code.',
              },
              {
                name: 'Pro',
                price: `$${PUBLISHED_PRICES_USD.pro.monthly}`,
                yearly: `or $${PUBLISHED_PRICES_USD.pro.annual} a year`,
                bullet: 'One researcher, unlimited canvases, free read-only viewers, all 13 tools, all exports.',
              },
              {
                name: 'Team',
                price: `$${PUBLISHED_PRICES_USD.team.monthly}`,
                yearly: `per seat, or $${PUBLISHED_PRICES_USD.team.annual} a year`,
                bullet: 'Everything in Pro plus unlimited coders, intercoder κ and α, and 5 GB storage.',
              },
            ].map((tier) => (
              <div
                key={tier.name}
                className="rounded-xl p-4 sm:p-5 ring-1 ring-gray-200 dark:ring-gray-700 bg-white dark:bg-gray-800/60 flex flex-col"
              >
                <div className="flex items-baseline justify-between mb-1.5 sm:mb-2">
                  <span className="text-base font-semibold text-gray-900 dark:text-white">{tier.name}</span>
                  <span
                    className="font-display text-2xl text-gray-900 dark:text-white"
                    style={{ fontVariationSettings: "'opsz' 48, 'wght' 580" }}
                  >
                    {tier.price}
                    {tier.price !== '$0' && (
                      <span className="text-sm font-normal text-gray-500 dark:text-gray-400">/mo</span>
                    )}
                  </span>
                </div>
                <p className="text-xs text-gray-600 dark:text-gray-300 mb-2 sm:mb-3">{tier.yearly}</p>
                <p className="text-sm text-gray-600 dark:text-gray-400 leading-relaxed">{tier.bullet}</p>
              </div>
            ))}
          </div>
          <p className="text-center text-sm text-gray-600 dark:text-gray-400 mt-6 sm:mt-8">
            Prices in US dollars.{' '}
            <span className="font-medium text-gray-800 dark:text-gray-200">
              40% off Pro and Team with a verified academic email.
            </span>{' '}
            Applied automatically at checkout.
          </p>
          <p className="text-center mt-2">
            <Link
              to="/pricing"
              className="inline-flex items-center min-h-[44px] px-2 text-sm font-medium text-ochre-700 dark:text-ochre-400 hover:underline decoration-ochre-500 underline-offset-4"
            >
              Compare all plans and limits
            </Link>
          </p>
        </div>
      </section>

      {/* 4. Side-by-side: Old list-and-folder way vs. QualCanvas visual canvas */}
      <section className="border-b border-gray-200 dark:border-gray-800 bg-gray-50/70 dark:bg-gray-900/50 py-10 sm:py-20">
        <div className="max-w-6xl mx-auto px-4 sm:px-6">
          <div className="max-w-2xl mb-6 sm:mb-10">
            <DisplayHeading as="h2" size="md" className="mb-2 sm:mb-3">
              See the whole study at once.
            </DisplayHeading>
            <p className="text-base sm:text-lg text-gray-600 dark:text-gray-300 leading-relaxed">
              NVivo-style desktop tools split transcripts, node trees, memos, and query tables into separate windows.
              QualCanvas lays them out side by side so relationships stay visible while you code.
            </p>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 lg:gap-8 items-start">
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-base font-semibold text-gray-800 dark:text-gray-200">
                  The old list-and-folder way
                </h3>
                <span className="text-xs font-medium text-gray-500 dark:text-gray-400">
                  Nested trees and split panes
                </span>
              </div>
              <OldWayDiagram />
              <p className="text-sm text-gray-600 dark:text-gray-400 leading-relaxed">
                One transcript open at a time, codes buried in nested folders, and memos hidden in separate tabs.
              </p>
            </div>

            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-base font-semibold text-ink-950 dark:text-white">The QualCanvas canvas</h3>
                <span className="text-xs font-medium text-ochre-700 dark:text-ochre-400">
                  Spatial browser workspace
                </span>
              </div>
              <div className="rounded-xl overflow-hidden border border-gray-200 dark:border-gray-700 bg-white shadow-md">
                <ProductScreenshot
                  stem="hero-canvas-workspace"
                  sizes="(min-width: 1024px) 560px, calc(100vw - 32px)"
                  alt="QualCanvas visual canvas showing P01 and P02 transcripts beside nested code nodes, relation links, reflexive memos, and a code frequency bar chart."
                />
              </div>
              <p className="text-sm text-gray-600 dark:text-gray-400 leading-relaxed">
                Read multiple interviews side by side, trace colored links to parent themes, and keep reflexive memos
                right next to the quotes that sparked them.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* 5. How it works: 4 visual steps with real screenshots and clips */}
      <section className="max-w-6xl mx-auto px-4 sm:px-6 py-10 sm:py-24">
        <div className="max-w-2xl mb-8 sm:mb-14">
          <DisplayHeading as="h2" size="md" className="mb-2 sm:mb-3">
            How it works, from raw transcript to export.
          </DisplayHeading>
          <p className="text-base sm:text-lg text-gray-600 dark:text-gray-300 leading-relaxed">
            Four clear steps in one browser tab, whether you are starting fresh or bringing an existing study over.
          </p>
        </div>

        <ol className="space-y-10 sm:space-y-20">
          {/* Step 1 */}
          <li className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
            <div className="lg:col-span-5 space-y-3">
              <span className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-ochre-500/15 text-ochre-700 dark:text-ochre-300 text-sm font-semibold">
                1
              </span>
              <h3 className="font-display text-2xl sm:text-3xl text-gray-900 dark:text-white">
                Import transcripts or QDPX
              </h3>
              <p className="text-base text-gray-600 dark:text-gray-300 leading-relaxed">
                Drop in PDF, DOCX, text, CSV, VTT or SRT captions, or QDPX projects from NVivo and ATLAS.ti. Every
                source lands as a readable card on your board.
              </p>
              <p className="text-sm text-gray-600 dark:text-gray-400 leading-relaxed">
                Free includes one audio file. Transcribe with your own OpenAI key.
              </p>
            </div>
            <div className="lg:col-span-7">
              <div className="rounded-xl overflow-hidden border border-gray-200 dark:border-gray-700 bg-white shadow-lg shadow-ink-950/5">
                <ProductScreenshot
                  stem="hero-canvas-workspace"
                  sizes="(min-width: 1024px) 640px, calc(100vw - 32px)"
                  alt="Imported interview transcripts P01, P02, and P03 displayed as cards alongside the code tree and spatial workspace."
                />
              </div>
            </div>
          </li>

          {/* Step 2 */}
          <li className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
            <div className="lg:col-span-7 order-2 lg:order-1">
              <div className="rounded-xl overflow-hidden border border-gray-200 dark:border-gray-700 bg-white shadow-lg shadow-ink-950/5">
                <ProductClip
                  videoSrc="/product/clip-coding-transcript.mp4"
                  posterStem="hero-canvas-workspace"
                  label="inline coding clip"
                  alt="Selecting a passage in transcript P01 and applying a code so the highlight and canvas connection appear immediately."
                />
              </div>
            </div>
            <div className="lg:col-span-5 order-1 lg:order-2 space-y-3">
              <span className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-ochre-500/15 text-ochre-700 dark:text-ochre-300 text-sm font-semibold">
                2
              </span>
              <h3 className="font-display text-2xl sm:text-3xl text-gray-900 dark:text-white">
                Highlight and code inline
              </h3>
              <p className="text-base text-gray-600 dark:text-gray-300 leading-relaxed">
                Select any span in a transcript and tag it with an existing code or create a new one on the spot. Move,
                merge, or split codes as your understanding shifts.
              </p>
              <p className="text-sm text-gray-600 dark:text-gray-400 leading-relaxed">
                On paid plans, you can also ask your own AI provider for coding suggestions and accept or reject each
                one yourself.
              </p>
            </div>
          </li>

          {/* Step 3 */}
          <li className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
            <div className="lg:col-span-5 space-y-3">
              <span className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-ochre-500/15 text-ochre-700 dark:text-ochre-300 text-sm font-semibold">
                3
              </span>
              <h3 className="font-display text-2xl sm:text-3xl text-gray-900 dark:text-white">
                Build themes and run live analyses
              </h3>
              <p className="text-base text-gray-600 dark:text-gray-300 leading-relaxed">
                Group codes under parent themes, draw labelled relationships between them, pin reflexive memos beside
                the data, and drop any of 13 built-in analyses directly onto the canvas.
              </p>
              <div className="pt-2">
                <div className="rounded-lg overflow-hidden border border-gray-200 dark:border-gray-700 bg-white shadow-sm">
                  <ProductScreenshot
                    stem="step-3-analysis-matrix"
                    sizes="(min-width: 1024px) 440px, calc(100vw - 32px)"
                    alt="Close-up of the Code Frequency Summary bar chart and table running directly on the canvas beside parent themes and reflexive memos."
                  />
                </div>
              </div>
            </div>
            <div className="lg:col-span-7">
              <div className="rounded-xl overflow-hidden border border-gray-200 dark:border-gray-700 bg-white shadow-lg shadow-ink-950/5">
                <ProductClip
                  videoSrc="/product/clip-canvas-pan-themes.mp4"
                  posterStem="step-2-visual-themes"
                  label="theme organization clip"
                  alt="Panning across connected parent themes, child codes, reflexive memos, and a live code frequency summary chart on the QualCanvas board."
                />
              </div>
            </div>
          </li>

          {/* Step 4 */}
          <li className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
            <div className="lg:col-span-7 order-2 lg:order-1">
              <div className="rounded-xl overflow-hidden border border-gray-200 dark:border-gray-700 bg-white shadow-lg shadow-ink-950/5">
                <ProductClip
                  videoSrc="/product/clip-export-flow.mp4"
                  posterStem="step-4-export-qdpx"
                  label="export flow clip"
                  alt="Opening the QualCanvas Export menu showing Export PNG, Word Report, Excel, AI Disclosure statement, Export QDPX, and Import QDPX for NVivo and ATLAS.ti."
                />
              </div>
            </div>
            <div className="lg:col-span-5 order-1 lg:order-2 space-y-3">
              <span className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-ochre-500/15 text-ochre-700 dark:text-ochre-300 text-sm font-semibold">
                4
              </span>
              <h3 className="font-display text-2xl sm:text-3xl text-gray-900 dark:text-white">
                Import &amp; export QDPX
              </h3>
              <p className="text-base text-gray-600 dark:text-gray-300 leading-relaxed">
                Move existing projects in from NVivo or ATLAS.ti with QDPX import, and export back out any time.
                Download Word reports, Excel workbooks, CSV tables, or high-resolution PNG maps for your supervisor or
                committee.
              </p>
            </div>
          </li>
        </ol>

        {/* Compact research workflow extras (preserves test-verified research features) */}
        <div
          className="mt-10 sm:mt-16 pt-8 sm:pt-10 border-t border-gray-200 dark:border-gray-800 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 sm:gap-6"
          data-testid="research-extras"
        >
          {[
            {
              iconPath:
                'M19.5 14.25v-2.625a3.375 3.375 0 0 0-3.375-3.375h-1.5A1.125 1.125 0 0 1 13.5 7.125v-1.5a3.375 3.375 0 0 0-3.375-3.375H8.25m0 12.75h7.5m-7.5 3H12M10.5 2.25H5.625c-.621 0-1.125.504-1.125 1.125v17.25c0 .621.504 1.125 1.125 1.125h12.75c.621 0 1.125-.504 1.125-1.125V11.25a9 9 0 0 0-9-9Z',
              title: 'Methods statement',
              body: 'Draft a methods section from your codebook, coding counts, and audit log (paid plans, with your own AI key).',
            },
            {
              iconPath:
                'M4.26 10.147a60.438 60.438 0 0 0-.491 6.347A48.62 48.62 0 0 1 12 20.904a48.62 48.62 0 0 1 8.232-4.41 60.46 60.46 0 0 0-.491-6.347m-15.482 0a50.636 50.636 0 0 0-2.658-.813A59.906 59.906 0 0 1 12 3.493a59.903 59.903 0 0 1 10.399 5.84c-.896.248-1.783.52-2.658.814m-15.482 0A50.717 50.717 0 0 1 12 13.489a50.702 50.702 0 0 1 7.74-3.342M6.75 15a.75.75 0 1 0 0-1.5.75.75 0 0 0 0 1.5Zm0 0v-3.675A55.378 55.378 0 0 1 12 8.443m-7.007 11.55A5.981 5.981 0 0 0 6.75 15.75v-1.5',
              title: 'Coder training',
              body: 'Set a gold-standard coded transcript so new coders can practice and check agreement before coding live data.',
            },
            {
              iconPath:
                'm20.25 7.5-.625 10.632a2.25 2.25 0 0 1-2.247 2.118H6.622a2.25 2.25 0 0 1-2.247-2.118L3.75 7.5M10 11.25h4M3.375 7.5h17.25c.621 0 1.125-.504 1.125-1.125v-1.5c0-.621-.504-1.125-1.125-1.125H3.375c-.621 0-1.125.504-1.125 1.125v1.5c0 .621.504 1.125 1.125 1.125Z',
              title: 'Research repository',
              body: 'Save key insights, quotes, and themes across projects so findings stay searchable beyond one study (paid plans).',
            },
            {
              iconPath:
                'm14.74 9-.346 9m-4.788 0L9.26 9m9.968-3.21c.342.052.682.107 1.022.166m-1.022-.165L18.16 19.673a2.25 2.25 0 0 1-2.244 2.077H8.084a2.25 2.25 0 0 1-2.244-2.077L4.772 5.79m14.456 0a48.108 48.108 0 0 0-3.478-.397m-12 .562c.34-.059.68-.114 1.022-.165m0 0a48.11 48.11 0 0 1 3.478-.397m7.5 0v-.916c0-1.18-.91-2.164-2.09-2.201a51.964 51.964 0 0 0-3.32 0c-1.18.037-2.09 1.022-2.09 2.201v.916m7.5 0a48.667 48.667 0 0 0-7.5 0',
              title: '30-day trash recovery',
              body: 'Deleted canvases stay recoverable in Trash for 30 days before permanent removal, on every plan.',
            },
          ].map((item) => (
            <div
              key={item.title}
              className="rounded-xl border border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-900/60 p-5"
            >
              <svg
                className="h-5 w-5 text-ochre-600 dark:text-ochre-400 mb-3"
                fill="none"
                viewBox="0 0 24 24"
                strokeWidth={1.75}
                stroke="currentColor"
                aria-hidden="true"
              >
                <path strokeLinecap="round" strokeLinejoin="round" d={item.iconPath} />
              </svg>
              <h3 className="text-base font-semibold text-gray-900 dark:text-white mb-1.5">{item.title}</h3>
              <p className="text-sm text-gray-600 dark:text-gray-400 leading-relaxed">{item.body}</p>
            </div>
          ))}
        </div>
      </section>

      {/* 6. Who it is for */}
      <section className="border-t border-gray-200 dark:border-gray-800 bg-gray-50/70 dark:bg-gray-900/50 py-10 sm:py-20">
        <div className="max-w-6xl mx-auto px-4 sm:px-6">
          <div className="max-w-2xl mb-6 sm:mb-10">
            <DisplayHeading as="h2" size="md" className="mb-2 sm:mb-3">
              Built for how qualitative teams actually work.
            </DisplayHeading>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 sm:gap-6">
            {[
              {
                iconPath:
                  'M12 6.042A8.967 8.967 0 0 0 6 3.75c-1.052 0-2.062.18-3 .512v14.25A8.987 8.987 0 0 1 6 18c2.305 0 4.408.867 6 2.292m0-14.25a8.966 8.966 0 0 1 6-2.292c1.052 0 2.062.18 3 .512v14.25A8.987 8.987 0 0 0 18 18a8.967 8.967 0 0 0-6 2.292m0-14.25v14.25',
                title: 'PhD and Master’s students',
                body: qcWalkEase
                  ? 'Code dissertation interviews in any browser without buying a desktop license or fighting lab machines. Student plan is $5 a month with a verified academic email.'
                  : 'Code dissertation interviews in any browser without buying a desktop licence or fighting lab machines. Student plan is $5 a month with a verified academic email.',
              },
              {
                iconPath:
                  'M9.75 3.104v5.714a2.25 2.25 0 0 1-.659 1.591L5 14.5M9.75 3.104c-.251.023-.501.05-.75.082m.75-.082a24.301 24.301 0 0 1 4.5 0m0 0v5.714c0 .597.237 1.17.659 1.591L19.8 15.3M14.25 3.104c.251.023.501.05.75.082M19.8 15.3l-1.57.393A9.065 9.065 0 0 1 12 15a9.065 9.065 0 0 0-6.23-.693L5 14.5m14.8.8 1.402 1.402c1.232 1.232.65 3.318-1.067 3.611A48.309 48.309 0 0 1 12 21c-2.773 0-5.491-.235-8.135-.687-1.718-.293-2.3-2.379-1.067-3.61L5 14.5',
                title: 'Qualitative researchers and academics',
                body: 'Run reflexive thematic analysis, grounded theory, or cross-case matrices with audit trails, 13 analysis tools, QDPX round-tripping, and a 40% academic discount.',
              },
              {
                iconPath:
                  'M18 18.72a9.094 9.094 0 0 0 3.741-.479 3 3 0 0 0-4.682-2.72m.94 3.198.001.031c0 .225-.012.447-.037.666A11.944 11.944 0 0 1 12 21c-2.17 0-4.207-.576-5.963-1.584A6.062 6.062 0 0 1 6 18.719m12 0a5.971 5.971 0 0 0-.941-3.197m0 0A5.995 5.995 0 0 0 12 12.75a5.995 5.995 0 0 0-5.058 2.772m0 0a3 3 0 0 0-4.681 2.72 8.986 8.986 0 0 0 3.74.477m.94-3.197a5.971 5.971 0 0 0-.94 3.197M15 6.75a3 3 0 1 1-6 0 3 3 0 0 1 6 0Zm6 3a2.25 2.25 0 1 1-4.5 0 2.25 2.25 0 0 1 4.5 0Zm-13.5 0a2.25 2.25 0 1 1-4.5 0 2.25 2.25 0 0 1 4.5 0Z',
                title: 'UX and multi-coder research teams',
                body: 'Code together on shared canvases, invite unlimited free read-only viewers, and measure agreement with live Cohen’s κ and Krippendorff’s α.',
              },
            ].map((audience) => (
              <div
                key={audience.title}
                className="rounded-xl border border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-900/60 p-6"
              >
                <svg
                  className="h-6 w-6 text-ochre-600 dark:text-ochre-400 mb-4"
                  fill="none"
                  viewBox="0 0 24 24"
                  strokeWidth={1.75}
                  stroke="currentColor"
                  aria-hidden="true"
                >
                  <path strokeLinecap="round" strokeLinejoin="round" d={audience.iconPath} />
                </svg>
                <h3 className="text-lg font-semibold text-gray-900 dark:text-white mb-2">{audience.title}</h3>
                <p className="text-sm sm:text-base text-gray-600 dark:text-gray-400 leading-relaxed">{audience.body}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* 7. Common questions (synced 1:1 with FAQPage JSON-LD) */}
      <section className="max-w-3xl mx-auto px-4 sm:px-6 py-10 sm:py-20">
        <div className="mb-6 sm:mb-10">
          <DisplayHeading as="h2" size="md">
            Questions and answers.
          </DisplayHeading>
        </div>
        <FAQ items={LANDING_FAQS} />
      </section>

      {/* 8. Final CTA */}
      <CTAStripe
        headline="Open your first canvas."
        sub="Free plan with no card. 14 days of Pro features for new accounts. Cancel any time."
        primary={
          <button
            type="button"
            onClick={() => handleStartFree('landing_footer_cta')}
            className="
              inline-flex items-center justify-center min-h-[48px]
              bg-ochre-400 hover:bg-ochre-300 active:bg-ochre-500
              text-ink-950 font-semibold
              px-8 py-3 rounded-lg
              transition-colors duration-150
              focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ochre-300 focus-visible:ring-offset-2 focus-visible:ring-offset-ink-900
            "
          >
            Start free
          </button>
        }
      />
    </PageShell>
  );
}

function DemoPlaceholder({ onStart }: { onStart: () => void }) {
  return (
    <div className="relative rounded-2xl overflow-hidden ring-1 ring-gray-200 dark:ring-gray-700 bg-white dark:bg-gray-900 shadow-lg shadow-ink-900/5">
      <div className="grid grid-cols-1 lg:grid-cols-[1fr_280px]">
        <div className="p-6 sm:p-10 border-b lg:border-b-0 lg:border-r border-gray-200 dark:border-gray-800">
          <div className="text-xs font-semibold text-gray-500 dark:text-gray-400 mb-3">
            Sample excerpt: returning to graduate school after caregiving
          </div>
          <blockquote
            className="text-base sm:text-lg leading-relaxed text-gray-800 dark:text-gray-200"
            style={{ fontVariationSettings: "'wght' 400" }}
          >
            Coming back to school felt like reaching for a self I had put somewhere I could not quite find. The first
            week, I sat in seminar and listened to people use words I used to use, and I thought I would have to learn
            this language again. It was not the language. It was that I had been{' '}
            <span className="bg-ochre-200/60 dark:bg-ochre-900/40 px-1 py-0.5 rounded">
              someone else for three years
            </span>
            . Someone who got up at four in the morning to give my mother her medications.
          </blockquote>
          <p className="mt-4 text-xs text-gray-500 dark:text-gray-400">Loading the interactive coder...</p>
        </div>
        <aside className="p-6 sm:p-8 bg-gray-50 dark:bg-gray-800/40" aria-label="Codebook preview">
          <div className="text-xs font-semibold text-gray-500 dark:text-gray-400 mb-4">Codebook</div>
          <ul className="space-y-3 text-sm">
            <li className="flex items-center gap-3">
              <span aria-hidden="true" className="w-2 h-2 rounded-full bg-ochre-500" />
              <span className="flex-1 text-gray-900 dark:text-gray-100 font-medium">identity-as-resistance</span>
              <span className="text-xs text-gray-500 dark:text-gray-400">1 span</span>
            </li>
            <li className="flex items-center gap-3 opacity-60">
              <span aria-hidden="true" className="w-2 h-2 rounded-full bg-gray-400" />
              <span className="flex-1 text-gray-700 dark:text-gray-300">caregiving</span>
              <span className="text-xs text-gray-500 dark:text-gray-400">2 spans</span>
            </li>
            <li className="flex items-center gap-3 opacity-60">
              <span aria-hidden="true" className="w-2 h-2 rounded-full bg-gray-400" />
              <span className="flex-1 text-gray-700 dark:text-gray-300">transition / return</span>
              <span className="text-xs text-gray-500 dark:text-gray-400">1 span</span>
            </li>
          </ul>
          <p className="mt-6 text-xs text-gray-500 dark:text-gray-400 leading-relaxed">
            Ready to code your own interviews?{' '}
            <button
              type="button"
              onClick={onStart}
              className="inline-flex items-center min-h-[44px] px-1 text-ochre-700 dark:text-ochre-400 hover:underline decoration-ochre-500 underline-offset-2 font-medium"
            >
              Start free
            </button>
          </p>
        </aside>
      </div>
    </div>
  );
}
