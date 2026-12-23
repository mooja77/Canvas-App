import { useState, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { PLAN_LIMITS, PUBLISHED_PRICES_USD, formatUsdAmount } from '@qualcanvas/shared';
import { useFocusTrap } from '../hooks/useFocusTrap';

interface PlanLimitDetail {
  error: string;
  code: string;
  limit: string;
  current: number;
  max: number;
  upgrade: boolean;
}

export function isUpgradePathPlainUxEnabled(): boolean {
  return import.meta.env.VITE_UPGRADE_PATH_PLAIN_UX_ENABLED === 'true';
}

function resolveTargetPlan(detail: PlanLimitDetail): { id: 'solo' | 'pro' | 'team'; label: string } {
  if (detail.limit === 'intercoder') return { id: 'team', label: 'Team' };
  if (detail.limit === 'maxCanvases' && detail.current >= PLAN_LIMITS.solo.maxCanvases) {
    return { id: 'pro', label: 'Pro' };
  }
  return { id: 'solo', label: 'Solo' };
}

export default function UpgradePrompt() {
  // Keep Tab inside the dialog and give focus back to the trigger on close.
  const dialogRef = useRef<HTMLDivElement>(null);
  const [show, setShow] = useState(false);
  const [detail, setDetail] = useState<PlanLimitDetail | null>(null);
  // The `active` argument matters here: this component stays mounted and the
  // dialog appears conditionally, so the effect must re-run when it opens.
  // Without it the trap initialises once against a null ref and never engages.
  useFocusTrap(dialogRef, show && !!detail);
  const navigate = useNavigate();
  const modalRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handler = (e: CustomEvent<PlanLimitDetail>) => {
      if (!isUpgradePathPlainUxEnabled()) {
        // Frequency cap: skip if shown in last 5 minutes
        const lastShown = sessionStorage.getItem('upgrade-prompt-last-shown');
        if (lastShown && Date.now() - parseInt(lastShown) < 5 * 60 * 1000) return;
        sessionStorage.setItem('upgrade-prompt-last-shown', Date.now().toString());
      }
      setDetail(e.detail);
      setShow(true);
    };
    window.addEventListener('plan-limit-exceeded', handler as EventListener);
    return () => window.removeEventListener('plan-limit-exceeded', handler as EventListener);
  }, []);

  useEffect(() => {
    if (!show) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setShow(false);
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [show]);

  useEffect(() => {
    if (!show) return;
    const modal = modalRef.current;
    if (!modal) return;

    const focusableEls = modal.querySelectorAll<HTMLElement>(
      'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])',
    );
    if (focusableEls.length === 0) return;

    const firstEl = focusableEls[0];
    const lastEl = focusableEls[focusableEls.length - 1];

    // Focus first focusable element
    firstEl.focus();

    const handleTab = (e: KeyboardEvent) => {
      if (e.key !== 'Tab') return;
      if (e.shiftKey) {
        if (document.activeElement === firstEl) {
          e.preventDefault();
          lastEl.focus();
        }
      } else {
        if (document.activeElement === lastEl) {
          e.preventDefault();
          firstEl.focus();
        }
      }
    };

    document.addEventListener('keydown', handleTab);
    return () => document.removeEventListener('keydown', handleTab);
  }, [show]);

  if (!show || !detail) return null;

  const plainUx = isUpgradePathPlainUxEnabled();
  const showPaidPitch = !plainUx || detail.upgrade !== false;
  const targetPlan = resolveTargetPlan(detail);
  const soloPrice = formatUsdAmount(PUBLISHED_PRICES_USD.solo.monthly);
  const studentPrice = formatUsdAmount(PUBLISHED_PRICES_USD.student.monthly);
  const proPrice = formatUsdAmount(PUBLISHED_PRICES_USD.pro.monthly);
  const analysisCount = PLAN_LIMITS.student.allowedAnalysisTypes.length;

  return (
    <div
      ref={dialogRef}
      // z-[10050], above every other layer in the app. At z-50 this sat BEHIND
      // the ~20 canvas panels that use z-[9999], the context menu and product
      // tour at z-[10000] and the walkthrough at z-[10001]. The alertdialog was
      // in the DOM but elementFromPoint at the centre of the upgrade card
      // returned the panel underneath, so clicking "View Plans" was intercepted
      // - every upgrade CTA fired during real work was dead, and the user saw
      // only a toast. An invisible dialog that also traps focus is worse than
      // no dialog, so this has to outrank everything it can be raised over.
      className="fixed inset-0 z-[10050] flex items-center justify-center bg-black/50 backdrop-blur-sm"
      role="alertdialog"
      aria-modal="true"
    >
      <div
        ref={modalRef}
        className="relative bg-white dark:bg-gray-800 rounded-2xl shadow-2xl max-w-md w-full mx-4 p-6"
      >
        <button
          onClick={() => setShow(false)}
          className="absolute top-3 right-3 text-gray-400 hover:text-gray-600 dark:hover:text-gray-300"
          aria-label="Close"
        >
          <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
          </svg>
        </button>
        <div className="text-center">
          <div className="inline-flex items-center justify-center w-12 h-12 bg-amber-100 dark:bg-amber-900/30 rounded-full mb-4">
            <svg
              className="w-6 h-6 text-amber-600 dark:text-amber-400"
              fill="none"
              viewBox="0 0 24 24"
              strokeWidth={1.5}
              stroke="currentColor"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                d="M12 9v3.75m-9.303 3.376c-.866 1.5.217 3.374 1.948 3.374h14.71c1.73 0 2.813-1.874 1.948-3.374L13.949 3.378c-.866-1.5-3.032-1.5-3.898 0L2.697 16.126ZM12 15.75h.007v.008H12v-.008Z"
              />
            </svg>
          </div>
          <h3 className="text-lg font-semibold text-gray-900 dark:text-white mb-2">Plan Limit Reached</h3>
          <p className="text-gray-600 dark:text-gray-300 mb-6">{detail.error}</p>
          {/* The pitch must not contradict the refusal above it. This block used
              to read "Upgrade to Pro from $12/mo" and list Pro's benefits only,
              while the server's own copy (config/plans.ts, derived from
              PLAN_LIMITS) says most gated features are "available on the
              Student, Pro, and Team plans" — so a verified student was quoted
              $15 for what Student includes at $5. Every claim below is
              tier-labelled and pinned to PLAN_LIMITS by UpgradePrompt.test.tsx. */}
          {showPaidPitch && (
            <div className="bg-brand-50 dark:bg-brand-900/20 rounded-lg p-4 mb-6 text-left">
              {plainUx ? (
                <p className="text-sm font-medium text-brand-800 dark:text-brand-200 mb-2">
                  Solo is ${soloPrice}/month ({PLAN_LIMITS.solo.maxCanvases} canvases, unlimited transcripts and codes,
                  all {analysisCount} analyses, file upload, AI on your own key). Verified students pay $
                  {studentPrice}/month. Pro (${proPrice}/month) adds unlimited canvases and share codes.
                </p>
              ) : (
                <p className="text-sm font-medium text-brand-800 dark:text-brand-200 mb-2">
                  Paid plans start at $5/mo — Student, with a verified academic email. Pro is $15/mo ($12 on annual
                  billing).
                </p>
              )}
              <ul className="text-sm text-brand-700 dark:text-brand-300 space-y-1">
                <li>
                  All 13 analysis tools, auto-code, ethics and cases — <span className="font-medium">Student and up</span>
                </li>
                <li>
                  CSV, PNG, HTML, Markdown, Word, Excel and QDPX exports —{' '}
                  <span className="font-medium">Student and up</span>
                </li>
                <li>
                  Unlimited canvases — <span className="font-medium">Pro and Team</span>
                </li>
                <li>
                  Intercoder agreement (κ / α) — <span className="font-medium">Team</span>
                </li>
              </ul>
              <p className="text-xs text-brand-600 dark:text-brand-400 mt-2">
                40% off Pro and Team with a verified academic email
              </p>
            </div>
          )}
          <div className="flex gap-3">
            <button
              onClick={() => setShow(false)}
              className="flex-1 py-2.5 border border-gray-300 dark:border-gray-600 text-gray-700 dark:text-gray-300 rounded-lg hover:bg-gray-50 dark:hover:bg-gray-700 text-sm font-medium transition-colors"
            >
              {plainUx ? 'Not now' : 'Maybe Later'}
            </button>
            {showPaidPitch && (
              <button
                onClick={() => {
                  setShow(false);
                  navigate(plainUx ? `/pricing?plan=${targetPlan.id}` : '/pricing');
                }}
                className="flex-1 py-2.5 bg-brand-600 hover:bg-brand-700 text-white rounded-lg text-sm font-medium transition-colors"
              >
                {plainUx ? `View ${targetPlan.label} plan` : 'View Plans'}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
