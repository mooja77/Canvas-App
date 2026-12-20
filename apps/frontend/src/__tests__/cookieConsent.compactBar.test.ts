import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

const SCRIPT = readFileSync(resolve(process.cwd(), 'public/cookie-consent.js'), 'utf8');

function loadScript(pathname = '/') {
  const realWindow = window;
  const fakeLocation = {
    pathname,
    reload: () => {},
  };
  const windowProxy = new Proxy(realWindow, {
    get(target, prop) {
      if (prop === 'location') return fakeLocation;
      if (prop === 'ResizeObserver') return undefined;
      const value = Reflect.get(target, prop);
      return typeof value === 'function' ? value.bind(target) : value;
    },
    set(target, prop, value) {
      return Reflect.set(target, prop, value);
    },
  });
  new Function('window', SCRIPT)(windowProxy);
}

function getBanner(): HTMLElement | null {
  return document.getElementById('cookie-consent-banner');
}

function getCompactStyle(): HTMLElement | null {
  return document.getElementById('cc-compact-bar-style');
}

describe('cookie-consent.js compact bottom bar opt-in switch', () => {
  beforeEach(() => {
    localStorage.clear();
    document.body.innerHTML = '';
    document.body.className = '';
    document.documentElement.removeAttribute('data-compact-cookie-banner');
    document.getElementById('cc-compact-bar-style')?.remove();
    document.getElementById('google-tag-manager')?.remove();
    delete (window as unknown as { __QC_COMPACT_COOKIE_BANNER__?: boolean }).__QC_COMPACT_COOKIE_BANNER__;
  });

  afterEach(() => {
    localStorage.clear();
    document.body.innerHTML = '';
    document.body.className = '';
    document.documentElement.removeAttribute('data-compact-cookie-banner');
    document.getElementById('cc-compact-bar-style')?.remove();
    delete (window as unknown as { __QC_COMPACT_COOKIE_BANNER__?: boolean }).__QC_COMPACT_COOKIE_BANNER__;
  });

  it('keeps default full-width banner unchanged when switch is OFF', () => {
    loadScript('/');

    const banner = getBanner();
    expect(banner).not.toBeNull();
    expect(banner?.className).toBe('');
    expect(banner?.getAttribute('data-compact-bar')).toBeNull();
    expect(document.body.classList.contains('cookie-consent-visible')).toBe(true);
    expect(document.body.classList.contains('cookie-consent-compact-bar')).toBe(false);
    expect(getCompactStyle()).toBeNull();
    expect(banner?.textContent).toContain('Optional analytics and error reporting load only if you accept.');
  });

  it('enables compact mobile bottom bar with >=44px side-by-side buttons and safe-area clearance when window.__QC_COMPACT_COOKIE_BANNER__ is true', () => {
    (window as unknown as { __QC_COMPACT_COOKIE_BANNER__?: boolean }).__QC_COMPACT_COOKIE_BANNER__ = true;

    loadScript('/');

    const banner = getBanner();
    expect(banner).not.toBeNull();
    expect(banner?.classList.contains('cc-compact-bar')).toBe(true);
    expect(banner?.getAttribute('data-compact-bar')).toBe('true');
    expect(document.body.classList.contains('cookie-consent-visible')).toBe(true);
    expect(document.body.classList.contains('cookie-consent-compact-bar')).toBe(true);
    expect(banner?.textContent).toContain('Optional analytics only if accepted.');
    expect(document.getElementById('cc-reject')).not.toBeNull();
    expect(document.getElementById('cc-accept')).not.toBeNull();

    const style = getCompactStyle();
    expect(style).not.toBeNull();
    expect(style?.textContent).toContain('@media (max-width: 640px)');
    expect(style?.textContent).toContain('flex-direction: row');
    expect(style?.textContent).toContain('min-height: 44px');
    expect(style?.textContent).toContain('env(safe-area-inset-bottom, 0px)');
    expect(style?.textContent).toContain('padding-bottom: calc(var(--cookie-consent-height, 56px)');
  });

  it('enables compact bottom bar via data-compact-cookie-banner="true" on <html> and cleans up classes on dismiss', () => {
    document.documentElement.setAttribute('data-compact-cookie-banner', 'true');

    loadScript('/pricing');

    expect(getBanner()?.classList.contains('cc-compact-bar')).toBe(true);
    expect(document.body.classList.contains('cookie-consent-compact-bar')).toBe(true);

    document.getElementById('cc-reject')?.click();

    expect(getBanner()).toBeNull();
    expect(document.body.classList.contains('cookie-consent-visible')).toBe(false);
    expect(document.body.classList.contains('cookie-consent-compact-bar')).toBe(false);
  });
});
