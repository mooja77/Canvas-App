/**
 * Cookie Consent Manager for JMS Dev Lab
 * Integrates with Google Tag Manager Consent Mode v2
 * GDPR/ePrivacy compliant for EU (Ireland)
 */
(function () {
  'use strict';

  var CONSENT_KEY = 'jms_cookie_consent';

  // Defence in depth only. App routes are served app-shell.html, which never
  // references this file, so this normally cannot run there. It can still be
  // reached from a stale service-worker copy of the old shared index.html; in
  // that case do nothing at all (no consent default, no GTM, no Plausible).
  // Mirrors APP_ROUTE_PATTERNS in src/utils/appShell.ts (unit-tested).
  if (
    /^\/(account|admin|canvas(\/[^/]+)?|forgot-password|repository|reset-password|support|team|verify-email)\/?$/.test(
      window.location.pathname,
    )
  ) {
    return;
  }

  // Default consent state — deny all until user accepts
  window.dataLayer = window.dataLayer || [];
  function gtag() {
    dataLayer.push(arguments);
  }

  // Do not load GTM itself before consent. Consent Mode's denied state keeps
  // well-configured Google tags cookieless, but it cannot stop an unrelated or
  // misconfigured tag in the GTM container from attempting to run. Deferring
  // the container is the enforceable privacy boundary.
  function loadGoogleTagManager() {
    if (document.getElementById('google-tag-manager')) return;

    window.dataLayer.push({ 'gtm.start': new Date().getTime(), event: 'gtm.js' });
    var script = document.createElement('script');
    script.id = 'google-tag-manager';
    script.async = true;
    script.src = 'https://www.googletagmanager.com/gtm.js?id=GTM-NPTXDRDH';
    document.head.appendChild(script);
  }

  // Plausible is optional analytics too: it is requested only after Accept
  // (now, or on a later visit with a stored accepted choice). The queue shim in
  // index.html keeps window.plausible() calls harmless until then.
  function loadPlausible() {
    if (document.getElementById('plausible-analytics')) return;
    var script = document.createElement('script');
    script.id = 'plausible-analytics';
    script.defer = true;
    script.setAttribute('data-domain', 'qualcanvas.com');
    script.setAttribute(
      'data-exclude',
      '/canvas, /canvas/**, /account, /admin, /repository, /team, /forgot-password, /reset-password, /verify-email',
    );
    script.src = 'https://plausible.io/js/script.exclusions.tagged-events.outbound-links.js';
    document.head.appendChild(script);
  }

  function readConsent() {
    try {
      return localStorage.getItem(CONSENT_KEY);
    } catch (_error) {
      return null;
    }
  }

  function writeConsent(value) {
    try {
      localStorage.setItem(CONSENT_KEY, value);
    } catch (_error) {
      // A blocked localStorage write must not prevent the current page from
      // applying the user's choice. The banner will reappear next visit.
    }
  }

  function grantAnalyticsConsent() {
    gtag('consent', 'update', {
      analytics_storage: 'granted',
      ad_storage: 'granted',
      ad_user_data: 'granted',
      ad_personalization: 'granted',
    });
    loadGoogleTagManager();
    loadPlausible();
  }

  function denyAnalyticsConsent() {
    gtag('consent', 'update', {
      analytics_storage: 'denied',
      ad_storage: 'denied',
      ad_user_data: 'denied',
      ad_personalization: 'denied',
    });
  }

  function clearOptionalAnalyticsCookies() {
    var optionalPrefixes = ['_ga', '_gid', '_gat', '_gcl_', '_fbp', '_fbc'];
    document.cookie.split(';').forEach(function (rawCookie) {
      var name = rawCookie.split('=')[0].trim();
      if (
        !optionalPrefixes.some(function (prefix) {
          return name.indexOf(prefix) === 0;
        })
      )
        return;
      var expired = name + '=; Max-Age=0; path=/; SameSite=Lax';
      document.cookie = expired;
      // Production analytics cookies may have been written for the parent
      // domain. Expire both host-only and parent-domain variants.
      document.cookie = expired + '; domain=qualcanvas.com';
      document.cookie = expired + '; domain=.qualcanvas.com';
    });
  }

  // Set default consent BEFORE GTM loads any tags
  gtag('consent', 'default', {
    analytics_storage: 'denied',
    ad_storage: 'denied',
    ad_user_data: 'denied',
    ad_personalization: 'denied',
    functionality_storage: 'granted',
    security_storage: 'granted',
    wait_for_update: 500,
  });

  // Check if consent was already given
  var consent = readConsent();
  if (consent === 'accepted') {
    grantAnalyticsConsent();
  }

  function isCompactCookieBannerEnabled() {
    if (window.__QC_COMPACT_COOKIE_BANNER__ === true) return true;
    var root = document.documentElement;
    return Boolean(root && root.getAttribute('data-compact-cookie-banner') === 'true');
  }

  function injectCompactBarStyles() {
    if (document.getElementById('cc-compact-bar-style')) return;
    var style = document.createElement('style');
    style.id = 'cc-compact-bar-style';
    style.textContent =
      '@media (max-width: 640px) {' +
      '#cookie-consent-banner.cc-compact-bar {' +
      'padding: 6px 10px calc(6px + env(safe-area-inset-bottom, 0px));' +
      '}' +
      '#cookie-consent-banner.cc-compact-bar .cc-inner {' +
      'flex-direction: row;' +
      'flex-wrap: nowrap;' +
      'align-items: center;' +
      'gap: 8px;' +
      '}' +
      '#cookie-consent-banner.cc-compact-bar p {' +
      'font-size: 12px;' +
      'line-height: 1.25;' +
      'min-width: 0;' +
      'flex: 1 1 auto;' +
      '}' +
      '#cookie-consent-banner.cc-compact-bar .cc-buttons {' +
      'flex-shrink: 0;' +
      'justify-content: flex-end;' +
      'gap: 6px;' +
      '}' +
      '#cookie-consent-banner.cc-compact-bar .cc-btn {' +
      'flex: 0 0 auto;' +
      'min-height: 44px;' +
      'min-width: 64px;' +
      'padding: 0 12px;' +
      'font-size: 13px;' +
      'white-space: nowrap;' +
      '}' +
      'body.cookie-consent-visible.cookie-consent-compact-bar {' +
      'padding-bottom: calc(var(--cookie-consent-height, 56px) + env(safe-area-inset-bottom, 0px));' +
      '}' +
      '}';
    document.head.appendChild(style);
  }

  // Create and show banner after DOM is ready
  function showBanner() {
    var existingBanner = document.getElementById('cookie-consent-banner');
    if (existingBanner) {
      var existingButton = existingBanner.querySelector('button');
      if (existingButton) existingButton.focus();
      return;
    }

    var currentConsent = readConsent();
    var isCanvas = window.location.pathname.indexOf('/canvas') === 0;
    var compactBar = !isCanvas && isCompactCookieBannerEnabled();
    var banner = document.createElement('div');
    banner.id = 'cookie-consent-banner';
    banner.setAttribute('role', 'region');
    banner.setAttribute('aria-label', 'Cookie consent');
    // In the canvas workspace the full-width bar covered the status bar (which
    // holds the coding stats). Use a compact floating card there instead;
    // marketing pages keep the standard full-width banner unless the opt-in
    // compact bottom bar switch is enabled.
    if (isCanvas) {
      banner.className = 'cc-compact';
      document.body.classList.add('cookie-consent-compact');
    } else if (compactBar) {
      injectCompactBarStyles();
      banner.className = 'cc-compact-bar';
      banner.setAttribute('data-compact-bar', 'true');
      document.body.classList.add('cookie-consent-visible', 'cookie-consent-compact-bar');
    } else {
      document.body.classList.add('cookie-consent-visible');
    }
    var preferenceSummary = compactBar
      ? currentConsent === 'accepted'
        ? 'Optional analytics on. '
        : currentConsent === 'rejected'
          ? 'Optional analytics off. '
          : 'Optional analytics only if accepted. '
      : currentConsent === 'accepted'
        ? 'Optional analytics and error reporting are currently on. '
        : currentConsent === 'rejected'
          ? 'Optional analytics and error reporting are currently off. '
          : 'Optional analytics and error reporting load only if you accept. ';
    banner.innerHTML =
      '<div class="cc-inner">' +
      '<p>' +
      preferenceSummary +
      '<a href="/cookies" aria-label="Cookie Policy">Cookies</a></p>' +
      '<div class="cc-buttons">' +
      '<button id="cc-reject" class="cc-btn cc-btn-reject" type="button" aria-label="Reject non-essential cookies">Reject</button>' +
      '<button id="cc-accept" class="cc-btn cc-btn-accept" type="button" aria-label="Accept all cookies">Accept</button>' +
      '</div>' +
      '</div>';
    document.body.appendChild(banner);

    var resizeObserver;
    function updateBannerHeight() {
      document.documentElement.style.setProperty(
        '--cookie-consent-height',
        banner.getBoundingClientRect().height + 'px',
      );
    }
    updateBannerHeight();
    if (window.ResizeObserver) {
      resizeObserver = new ResizeObserver(updateBannerHeight);
      resizeObserver.observe(banner);
    }

    function dismissBanner() {
      if (resizeObserver) resizeObserver.disconnect();
      document.body.classList.remove('cookie-consent-visible', 'cookie-consent-compact', 'cookie-consent-compact-bar');
      document.documentElement.style.removeProperty('--cookie-consent-height');
      banner.remove();
    }

    document.getElementById('cc-accept').addEventListener('click', function () {
      writeConsent('accepted');
      grantAnalyticsConsent();
      // Lets the app start Sentry error reporting for this visit.
      window.dispatchEvent(new Event('qualcanvas:consent-accepted'));
      dismissBanner();
    });

    document.getElementById('cc-reject').addEventListener('click', function () {
      var wasAccepted = readConsent() === 'accepted';
      writeConsent('rejected');
      // Re-read rather than trust the write: a blocked localStorage write
      // leaves the previous value in place.
      var persisted = readConsent() === 'rejected';
      denyAnalyticsConsent();
      clearOptionalAnalyticsCookies();
      // Close the error-reporting client now, even if the page stays up.
      window.dispatchEvent(new Event('qualcanvas:consent-rejected'));
      if (wasAccepted && !persisted) {
        // Storage still says "accepted". A reload would re-inject GTM from
        // that stored choice with no banner to say the withdrawal failed, so
        // keep the banner up and stay on this page (Consent Mode is denied
        // for the rest of it).
        return;
      }
      dismissBanner();
      // Once GTM has executed, removing its script element cannot unload the
      // running container. Reload only for a withdrawal from an accepted
      // state; a first-time rejection remains instantaneous.
      if (wasAccepted) window.location.reload();
    });
  }

  window.addEventListener('qualcanvas:open-cookie-preferences', showBanner);

  // Existing choices remain quiet on normal page loads. The footer can still
  // call showBanner through the event above so either choice can be changed.
  if (consent !== 'accepted' && consent !== 'rejected') {
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', showBanner);
    } else {
      showBanner();
    }
  }
})();
