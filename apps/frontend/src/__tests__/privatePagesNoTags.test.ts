import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const STORAGE_KEY = 'jms_cookie_consent';
const read = (file: string) => readFileSync(resolve(process.cwd(), file), 'utf8');
const source = read('public/cookie-consent.js');
// The banner used on private pages. It has no tag code (see appShell.test.ts).
const APP_BANNER = '/cookie-consent-app.js';

const PUBLIC_PATHS = ['/', '/pricing', '/methodology/example', '/vs/nvivo', '/trust/ai', '/guide', '/cookies'];
const PRIVATE_PATHS = [
  '/reset-password?token=example',
  '/verify-email?token=example',
  '/login?mode=register',
  '/canvas/example',
  '/account',
  '/a-page-added-later',
];

/** Runs cookie-consent.js against a stand-in page and records what it does. */
function openPage(path: string, choice: 'accepted' | 'rejected' | null) {
  const listeners: Record<string, Array<(event: any) => void>> = {};
  const headElements: any[] = [];
  const bodyElements: any[] = [];
  const moves: string[] = [];
  const addressChanges: string[] = [];
  const store = new Map<string, string>();
  if (choice) store.set(STORAGE_KEY, choice);

  const element = (tag: string): any => ({
    tag,
    id: '',
    style: { setProperty() {}, removeProperty() {} },
    children: [] as any[],
    clicks: [] as Array<() => void>,
    dataset: {},
    classList: { add() {}, remove() {}, toggle() {}, contains: () => false },
    setAttribute(this: any, name: string, value: string) {
      this[name] = value;
    },
    getAttribute(this: any, name: string) {
      return this[name] ?? null;
    },
    appendChild(this: any, child: any) {
      this.children.push(child);
      return child;
    },
    addEventListener(this: any, type: string, fn: () => void) {
      if (type === 'click') this.clicks.push(fn);
    },
    removeEventListener() {},
    querySelector: () => null,
    querySelectorAll: () => [],
    getBoundingClientRect: () => ({ height: 0, top: 0, bottom: 0 }),
    focus() {},
    remove() {},
  });
  const all = (list: any[]): any[] => list.flatMap((item) => [item, ...all(item.children)]);
  // Banners written as an HTML string: hand out one stand-in per id.
  const parsed: Record<string, any> = {};
  const find = (id: string) => {
    const items = all([...headElements, ...bodyElements]);
    if (items.some((item) => String(item.innerHTML).includes(`id="${id}"`))) {
      return (parsed[id] ??= element('parsed'));
    }
    return items.find((item) => item.id === id) ?? null;
  };
  const container = (list: any[]) => ({
    ...element('container'),
    appendChild(this: any, child: any) {
      list.push(child);
      return child;
    },
  });

  const origin = 'https://app.example';
  const location: any = {
    href: origin + path,
    origin,
    hostname: 'app.example',
    protocol: 'https:',
    pathname: new URL(origin + path).pathname,
    search: new URL(origin + path).search,
    hash: new URL(origin + path).hash,
    assign: (href: string) => moves.push(`assign ${href}`),
    replace: (href: string) => moves.push(`replace ${href}`),
    reload: () => moves.push('reload'),
  };
  const on = (type: string, fn: (event: any) => void) => (listeners[type] ??= []).push(fn);
  const changeAddress = (_state: unknown, _unused: string, url?: string) => {
    if (url) addressChanges.push(url);
  };
  const win: any = {
    location,
    history: { pushState: changeAddress, replaceState: changeAddress },
    addEventListener: on,
    removeEventListener() {},
    requestAnimationFrame: (fn: () => void) => fn(),
    // Tags may wait for the first idle moment. Here it comes at once.
    requestIdleCallback: (fn: () => void) => fn(),
    setTimeout: (fn: () => void) => fn(),
    matchMedia: () => ({ matches: false, addEventListener() {} }),
    innerHeight: 800,
    getComputedStyle: () => ({ bottom: '0px' }),
  };
  win.top = win;
  win.self = win;
  const doc: any = {
    ...element('document'),
    readyState: 'complete',
    documentElement: element('html'),
    head: container(headElements),
    body: container(bodyElements),
    createElement: element,
    createTextNode: () => element('text'),
    getElementById: find,
    getElementsByTagName: () => [{ parentNode: { insertBefore: (child: any) => headElements.push(child) } }],
    addEventListener: on,
  };
  const localStorage = {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => void store.set(key, value),
    removeItem: (key: string) => void store.delete(key),
  };

  new Function(
    'window',
    'document',
    'localStorage',
    'location',
    'history',
    'navigator',
    'setTimeout',
    `with (window) { ${source} }`,
  )(win, doc, localStorage, location, win.history, { language: 'en' }, win.setTimeout);
  // Tags may also wait for the visitor's first touch or for the page to load.
  for (const type of ['load', 'pointerdown', 'scroll']) {
    for (const fn of listeners[type] ?? []) fn({ type });
  }

  return {
    win,
    moves,
    addressChanges,
    find,
    tags: () =>
      all([...headElements, ...bodyElements])
        .filter((item) => item.tag === 'script' || item.tag === 'img')
        .map((item) => String(item.src)),
    referrerPolicy: () => headElements.find((item) => item.name === 'referrer')?.content,
    clickLink(href: string) {
      const event = {
        button: 0,
        defaultPrevented: false,
        preventDefault() {
          this.defaultPrevented = true;
        },
        target: {
          closest: () => ({
            href: new URL(href, location.href).href,
            hasAttribute: () => false,
          }),
        },
      };
      for (const fn of listeners.click ?? []) fn(event);
      return event.defaultPrevented;
    },
  };
}

describe('optional tags stay off private pages', () => {
  it.each(PRIVATE_PATHS)('loads nothing on %s, even after Accept', (path: string) => {
    const page = openPage(path, 'accepted');
    expect(page.tags()).toEqual([APP_BANNER]);
  });

  it.each(PRIVATE_PATHS)('does not show the marketing banner on %s', (path: string) => {
    expect(openPage(path, null).find('cookie-consent-banner')).toBeNull();
  });

  it('sends only the site name as the referrer from a private page', () => {
    expect(openPage(PRIVATE_PATHS[0], null).referrerPolicy()).toBe('strict-origin');
  });

  it.each(PUBLIC_PATHS)('on %s, tags wait for Accept', (path: string) => {
    expect(openPage(path, null).tags()).toEqual([]);
    expect(openPage(path, 'rejected').tags()).toEqual([]);
    expect(openPage(path, 'accepted').tags().join(' ')).toContain('googletagmanager.com/gtm.js');
  });

  it('opens a private page with a full page load, so a tag is never carried in', () => {
    const page = openPage(PUBLIC_PATHS[0], 'accepted');
    const target = PRIVATE_PATHS[0];

    expect(page.clickLink(target)).toBe(true);
    page.win.history.pushState(null, '', target);
    expect(page.addressChanges).toEqual([]);
    expect(page.moves[0]).toBe(`assign https://app.example${target}`);
  });

  it('leaves moves between public pages alone', () => {
    const page = openPage(PUBLIC_PATHS[0], 'accepted');

    expect(page.clickLink(PUBLIC_PATHS[1])).toBe(false);
    page.win.history.pushState(null, '', PUBLIC_PATHS[1]);
    expect(page.addressChanges).toEqual([PUBLIC_PATHS[1]]);
    expect(page.moves).toEqual([]);
  });
  it.each(['app-shell.html', 'support-shell.html'])('%s sends only the site name as the referrer', (file: string) => {
    expect(read(file)).toContain('<meta name="referrer" content="strict-origin" />');
  });
});
