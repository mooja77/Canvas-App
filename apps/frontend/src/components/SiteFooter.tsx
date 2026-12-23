import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useAuthStore } from '../stores/authStore';
import StudioCredit from './marketing/StudioCredit';
import StatusIndicator from './marketing/StatusIndicator';
import ThemeToggle from './marketing/ThemeToggle';
import { isQcWalkEaseEnabled } from '../utils/qcWalkEase';
import { isMobileFirstRunEnabled } from '../utils/mobileFirstRun';

/**
 * Shared footer used across the marketing surface.
 *
 * Layout (post-refresh):
 *  - 4-col link grid (Product / Account / Legal / Company)
 *  - Copyright row
 *  - Bottom rail: Built by JMS Dev Lab → · Colophon · Status · ThemeToggle
 *  - Newsletter line (monthly methodology cadence, see open-decision #14)
 *
 * Spec: docs/refresh/06-pages/14-site-footer.md
 *
 * The duplicate "JMS Dev Lab" link in the Company column has moved to the
 * bottom rail (StudioCredit) so the credit reads as confidence, not promotion.
 */
export default function SiteFooter() {
  const { t } = useTranslation();
  const authenticated = useAuthStore((s) => s.authenticated);
  const tapTarget44Enabled =
    import.meta.env.VITE_FOOTER_THEME_44PX_ENABLED === 'true' || isMobileFirstRunEnabled();
  const qcWalkEase = isQcWalkEaseEnabled();
  const listClass = tapTarget44Enabled ? 'space-y-0 text-sm' : 'space-y-2 text-sm';
  const linkClass = tapTarget44Enabled
    ? 'inline-flex min-h-[44px] min-w-[44px] items-center text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white'
    : 'text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white';
  const newsletterLinkClass = tapTarget44Enabled
    ? 'inline-flex min-h-[44px] items-center text-xs text-gray-500 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white'
    : 'text-xs text-gray-500 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white';

  return (
    <footer className="max-w-6xl mx-auto px-4 py-10 border-t border-gray-200 dark:border-gray-800">
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-8 mb-8">
        <div>
          <h3 className="text-xs font-semibold uppercase tracking-wider text-gray-600 dark:text-gray-300 mb-3">
            Product
          </h3>
          <ul className={listClass}>
            <li>
              <Link to="/training" className={linkClass}>
                {qcWalkEase ? 'Training center' : 'Training centre'}
              </Link>
            </li>
            <li>
              <Link to="/guide" className={linkClass}>
                Guide
              </Link>
            </li>
            <li>
              <Link to="/pricing" className={linkClass}>
                {t('pricing.navLabel')}
              </Link>
            </li>
            <li>
              <Link to="/methodology" className={linkClass}>
                Methodology
              </Link>
            </li>
            <li>
              <Link to="/vs" className={linkClass}>
                Comparisons
              </Link>
            </li>
            <li>
              <a href="/nvivo-alternatives" className={linkClass}>
                NVivo alternatives
              </a>
            </li>
            <li>
              <a href="/free-qualitative-coding-software" className={linkClass}>
                Free coding software
              </a>
            </li>
            <li>
              <a href="/intercoder-reliability-software" className={linkClass}>
                Intercoder reliability
              </a>
            </li>
            <li>
              <Link to="/changelog" className={linkClass}>
                Changelog
              </Link>
            </li>
            <li>
              <Link to="/pilot" className={linkClass}>
                Join the research pilot
              </Link>
            </li>
          </ul>
        </div>

        <div>
          <h3 className="text-xs font-semibold uppercase tracking-wider text-gray-600 dark:text-gray-300 mb-3">
            Account
          </h3>
          <ul className={listClass}>
            {authenticated ? (
              <li>
                <Link to="/canvas" className={linkClass}>
                  Go to Canvas
                </Link>
              </li>
            ) : (
              <>
                <li>
                  <Link to="/login" className={linkClass}>
                    {t('auth.signIn')}
                  </Link>
                </li>
                <li>
                  <Link to="/login?mode=register" className={linkClass}>
                    {t('pricing.getStarted')}
                  </Link>
                </li>
              </>
            )}
            <li>
              <Link to="/account" className={linkClass}>
                Account settings
              </Link>
            </li>
          </ul>
        </div>

        <div>
          <h3 className="text-xs font-semibold uppercase tracking-wider text-gray-600 dark:text-gray-300 mb-3">
            Legal
          </h3>
          <ul className={listClass}>
            <li>
              <Link to="/terms" className={linkClass}>
                Terms of Service
              </Link>
            </li>
            <li>
              <Link to="/privacy" className={linkClass}>
                Privacy Policy
              </Link>
            </li>
            <li>
              <Link to="/trust" className={linkClass}>
                Trust &amp; Security
              </Link>
            </li>
            <li>
              <Link to="/cookies" className={linkClass}>
                Cookie Policy
              </Link>
            </li>
            <li>
              <button
                type="button"
                className={linkClass}
                onClick={() => window.dispatchEvent(new Event('qualcanvas:open-cookie-preferences'))}
              >
                Cookie settings
              </button>
            </li>
            <li>
              <Link to="/accessibility-statement" className={linkClass}>
                Accessibility
              </Link>
            </li>
          </ul>
        </div>

        <div>
          <h3 className="text-xs font-semibold uppercase tracking-wider text-gray-600 dark:text-gray-300 mb-3">
            Company
          </h3>
          <ul className={listClass}>
            <li>
              <Link to="/cite" className={linkClass}>
                How to cite
              </Link>
            </li>
            <li>
              <Link to="/customers" className={linkClass}>
                Customers
              </Link>
            </li>
            <li>
              <Link to="/for-teams" className={linkClass}>
                For teams
              </Link>
            </li>
            <li>
              <Link to="/colophon" className={linkClass}>
                Colophon
              </Link>
            </li>
            <li>
              <a href="mailto:support@qualcanvas.com?subject=QualCanvas%20question" className={linkClass}>
                Contact
              </a>
            </li>
          </ul>
        </div>
      </div>

      <div className="flex items-center justify-between pt-6 border-t border-gray-200/70 dark:border-gray-800/70 text-xs text-gray-500 dark:text-gray-400">
        <span>&copy; {new Date().getFullYear()} QualCanvas. All rights reserved.</span>
        <span>Built for qualitative researchers</span>
      </div>

      {/* Bottom rail — studio credit, status, theme toggle. The discreet
          JMS Dev Lab attribution lives here, replacing the buried link
          that was in the Company column pre-refresh. */}
      <div className="mt-6 pt-6 border-t border-gray-200/40 dark:border-gray-800/40 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
          <StudioCredit location="footer" />
          <StatusIndicator />
        </div>
        <div className="flex items-center gap-3">
          <a href="/subscribe" className={newsletterLinkClass}>
            Get the methodology field guide by email, one chapter a month
          </a>
          <ThemeToggle />
        </div>
      </div>
    </footer>
  );
}
