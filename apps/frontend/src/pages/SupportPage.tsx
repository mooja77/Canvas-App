import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { usePageMeta } from '../hooks/usePageMeta';
import { useAuthStore } from '../stores/authStore';
import { isQcWalkEaseEnabled } from '../utils/qcWalkEase';
import { isQcWalkFixEnabled } from '../utils/qcWalkFix';

/**
 * Help screen. Served by the support shell (support-shell.html), the only
 * shell that loads the JMS support chat widget, so the chat button appears here
 * and on /account but never beside research data.
 */
export default function SupportPage() {
  const qcWalkEase = isQcWalkEaseEnabled();
  const walkFix = isQcWalkFixEnabled();
  const authenticated = useAuthStore((s) => s.authenticated);
  const [hasChatWidget, setHasChatWidget] = useState(false);

  useEffect(() => {
    if (!walkFix) return;
    const check = () => setHasChatWidget(Boolean(document.getElementById('jms-chat-btn')));
    check();
    const timer = window.setTimeout(check, 800);
    return () => window.clearTimeout(timer);
  }, [walkFix]);

  usePageMeta(
    'Help | QualCanvas',
    walkFix
      ? 'Get help with QualCanvas by email or through the user guide.'
      : qcWalkEase
        ? 'Get help with QualCanvas by email or read the user guide.'
        : 'Get help with QualCanvas: chat with support or email us.',
  );

  if (walkFix) {
    return (
      <main className="min-h-screen bg-gray-50 dark:bg-gray-900">
        <div className="max-w-2xl mx-auto px-4 py-10 pb-28">
          <div className="flex items-center justify-between gap-4 mb-6">
            <h1 className="text-2xl font-bold text-gray-900 dark:text-white">Help</h1>
            <Link
              to={authenticated ? '/canvas' : '/'}
              className="inline-flex min-h-[44px] items-center px-2 text-sm font-medium text-brand-600 dark:text-brand-400 hover:underline"
            >
              {authenticated ? 'Back to canvas' : 'Back to QualCanvas'}
            </Link>
          </div>
          <p className="mb-4 text-gray-700 dark:text-gray-300">
            {hasChatWidget ? (
              <>
                Use the chat button at the bottom right of this page to ask a question, or email{' '}
                <a className="underline" href="mailto:support@qualcanvas.com?subject=QualCanvas%20help">
                  support@qualcanvas.com
                </a>
                . We reply within two business days.
              </>
            ) : (
              <>
                Email{' '}
                <a className="underline" href="mailto:support@qualcanvas.com?subject=QualCanvas%20help">
                  support@qualcanvas.com
                </a>{' '}
                to ask a question. We reply within two business days.
              </>
            )}
          </p>
          <p className="text-sm text-gray-600 dark:text-gray-400">
            {hasChatWidget
              ? 'The chat is only available on this page and on your account page, so it never sits beside your transcripts. Please do not paste participant data or transcript text into the chat or an email.'
              : 'Please do not paste participant data or transcript text into an email.'}
          </p>
          <p className="mt-6 text-sm">
            <Link
              to="/guide"
              className="inline-flex min-h-[44px] items-center font-medium text-brand-600 dark:text-brand-400 hover:underline"
            >
              Read the user guide
            </Link>
          </p>
        </div>
      </main>
    );
  }

  return (
    <main className="min-h-screen bg-gray-50 dark:bg-gray-900">
      <div className="max-w-2xl mx-auto px-4 py-12">
        <div className="flex items-center justify-between mb-8">
          <h1 className="text-2xl font-bold text-gray-900 dark:text-white">Help</h1>
          {qcWalkEase ? (
            <Link
              to={authenticated ? '/canvas' : '/'}
              className="inline-flex min-h-[44px] items-center text-sm text-brand-600 dark:text-brand-400 hover:underline"
            >
              {authenticated ? 'Back to canvas' : 'Back to home'}
            </Link>
          ) : (
            <Link
              to="/canvas"
              className="inline-flex min-h-[44px] items-center text-sm text-brand-600 dark:text-brand-400 hover:underline"
            >
              Back to canvas
            </Link>
          )}
        </div>
        {qcWalkEase ? (
          <>
            <p className="mb-4 text-gray-700 dark:text-gray-300">
              Email{' '}
              <a
                className="inline-flex min-h-[44px] items-center underline"
                href="mailto:support@qualcanvas.com?subject=QualCanvas%20help"
              >
                support@qualcanvas.com
              </a>{' '}
              with your question. We reply within two business days.
            </p>
            <p className="text-sm text-gray-600 dark:text-gray-400">
              Please do not paste participant data or transcript text into an email.
            </p>
          </>
        ) : (
          <>
            <p className="mb-4 text-gray-700 dark:text-gray-300">
              Use the chat button at the bottom right of this page to ask a question (if the cookie banner is open,
              choose an option there first so the button is visible), or email{' '}
              <a className="underline" href="mailto:support@qualcanvas.com?subject=QualCanvas%20help">
                support@qualcanvas.com
              </a>
              . We reply within two business days.
            </p>
            <p className="text-sm text-gray-600 dark:text-gray-400">
              The chat is only available on this page and on your account page, so it never sits beside your
              transcripts. Please do not paste participant data or transcript text into the chat or an email.
            </p>
          </>
        )}
        <section className="mt-6 space-y-2">
          <h2 className="text-base font-semibold text-gray-900 dark:text-white">Account, billing &amp; printing</h2>
          <ul className="space-y-1 text-sm">
            <li>
              <a href="/help/forgotten-password.html" className="text-brand-600 dark:text-brand-400 hover:underline">
                Reset a forgotten password
              </a>
            </li>
            <li>
              <a href="/help/cancel.html" className="text-brand-600 dark:text-brand-400 hover:underline">
                Cancel your subscription
              </a>
            </li>
            <li>
              <a href="/help/export-account.html" className="text-brand-600 dark:text-brand-400 hover:underline">
                Export your account data (JSON)
              </a>
            </li>
            <li>
              <a href="/help/print.html" className="text-brand-600 dark:text-brand-400 hover:underline">
                Print a report
              </a>
            </li>
          </ul>
        </section>
        <p className="mt-6 text-sm">
          <Link
            to="/guide"
            className="inline-flex min-h-[44px] items-center text-brand-600 dark:text-brand-400 hover:underline"
          >
            Read the user guide
          </Link>
        </p>
      </div>
    </main>
  );
}
