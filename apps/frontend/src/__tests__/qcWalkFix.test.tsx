import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import App from '../App';
import { isQcWalkFixEnabled, loginUrlWithNext, safeReturnPath } from '../utils/qcWalkFix';

const REPO_ROOT = resolve(process.cwd(), '../..');

describe('VITE_QC_WALK_FIX_ENABLED', () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllEnvs();
    delete document.documentElement.dataset.shell;
    delete document.documentElement.dataset.qcWalkFix;
    window.history.pushState({}, '', '/');
  });

  it('defaults OFF when unset, empty, or non-true', () => {
    vi.stubEnv('VITE_QC_WALK_FIX_ENABLED', '');
    expect(isQcWalkFixEnabled()).toBe(false);

    vi.stubEnv('VITE_QC_WALK_FIX_ENABLED', 'false');
    expect(isQcWalkFixEnabled()).toBe(false);

    vi.stubEnv('VITE_QC_WALK_FIX_ENABLED', '1');
    expect(isQcWalkFixEnabled()).toBe(false);
  });

  it('enables only when strictly "true"', () => {
    vi.stubEnv('VITE_QC_WALK_FIX_ENABLED', 'true');
    expect(isQcWalkFixEnabled()).toBe(true);
  });

  it('safeReturnPath keeps same-site paths with query/hash and blocks external or loop paths', () => {
    expect(safeReturnPath('/canvas/abc?x=1#h')).toBe('/canvas/abc?x=1#h');
    expect(safeReturnPath('/team')).toBe('/team');
    expect(safeReturnPath('/account?tab=billing')).toBe('/account?tab=billing');
    expect(safeReturnPath('/repository#recent')).toBe('/repository#recent');

    expect(safeReturnPath('https://evil.example/canvas')).toBe('/canvas');
    expect(safeReturnPath('//evil.example/canvas')).toBe('/canvas');
    expect(safeReturnPath('/\\evil.example/canvas')).toBe('/canvas');
    expect(safeReturnPath('/login')).toBe('/canvas');
    expect(safeReturnPath('/signin')).toBe('/canvas');
    expect(safeReturnPath('')).toBe('/canvas');
    expect(safeReturnPath(null)).toBe('/canvas');
  });

  it.each([
    '/.//evil.example',
    '/..//evil.example',
    '/x/..//evil.example',
    '/%2e//evil.example',
    '/%2e%2e//evil.example',
    '/.//login',
    '//evil.example',
    '///evil.example',
    ' //evil.example',
    '/\\evil.example',
    '\\/evil.example',
    '/\t/evil.example',
    'javascript:alert(1)',
    'https://evil.example/',
    'HTTPS:evil.example',
    '/login',
    '/login/',
    '/LOGIN?next=/x',
    '/./login',
    '/canvas/../login',
  ])('safeReturnPath sends %j to /canvas', (raw) => {
    expect(safeReturnPath(raw)).toBe('/canvas');
  });

  it.each([
    '/canvas/abc?x=1#h',
    '/team',
    '/account?tab=billing',
    '/canvas//x',
    '/%2f%2fevil.example',
    '/%5cevil.example',
    '/%09/evil.example',
  ])('safeReturnPath keeps %j unchanged and on this site', (raw) => {
    const path = safeReturnPath(raw);
    expect(path).toBe(raw);
    expect(new URL(path, 'https://qualcanvas.com').origin).toBe('https://qualcanvas.com');
  });

  it('loginUrlWithNext carries requested path, query and hash to /login', () => {
    expect(loginUrlWithNext('/canvas', '', '')).toBe('/login');
    expect(loginUrlWithNext('/canvas/abc', '?x=1', '#h')).toBe('/login?next=%2Fcanvas%2Fabc%3Fx%3D1%23h');
    expect(loginUrlWithNext('/team', '', '')).toBe('/login?next=%2Fteam');
  });

  it('renders /support (Help) instead of redirecting to itself when switch is ON', async () => {
    vi.stubEnv('VITE_QC_WALK_FIX_ENABLED', 'true');
    document.documentElement.dataset.shell = 'support';
    window.history.pushState({}, '', '/support');

    render(<App />);
    expect(await screen.findByRole('heading', { name: 'Help' })).toBeTruthy();
  });

  it('renders /forgot-password (Reset your password) instead of redirecting to itself when switch is ON', async () => {
    vi.stubEnv('VITE_QC_WALK_FIX_ENABLED', 'true');
    document.documentElement.dataset.shell = 'app';
    window.history.pushState({}, '', '/forgot-password');

    render(<App />);
    expect(await screen.findByRole('heading', { name: /reset your password/i })).toBeTruthy();
  });

  it('is declared in Dockerfile, deploy-frontend.yml, and public/_redirects has the short addresses', () => {
    const dockerfile = readFileSync(resolve(REPO_ROOT, 'Dockerfile'), 'utf8');
    const deployWorkflow = readFileSync(resolve(REPO_ROOT, '.github/workflows/deploy-frontend.yml'), 'utf8');
    const redirects = readFileSync(resolve(REPO_ROOT, 'apps/frontend/public/_redirects'), 'utf8');

    expect(dockerfile).toContain('ARG VITE_QC_WALK_FIX_ENABLED=""');
    expect(dockerfile).toContain('ENV VITE_QC_WALK_FIX_ENABLED=${VITE_QC_WALK_FIX_ENABLED}');
    expect(deployWorkflow).toContain('VITE_QC_WALK_FIX_ENABLED: ${{ vars.VITE_QC_WALK_FIX_ENABLED }}');

    for (const line of [
      '/signin /login 301',
      '/sign-in /login 301',
      '/sign-up /login?mode=register 301',
      '/help /support 301',
      '/contact /support 301',
      '/Support /support 301',
      '/Forgot-Password /forgot-password 301',
      '/features /guide 301',
      '/app /canvas 302',
      '/dashboard /canvas 302',
      '/billing /account 302',
      '/settings /account 302',
    ]) {
      expect(redirects).toContain(line);
    }
  });
});
