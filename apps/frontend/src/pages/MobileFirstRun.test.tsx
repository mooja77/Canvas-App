import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';

const authState = {
  authenticated: false,
  plan: null as string | null,
  authType: null as 'legacy' | 'email' | null,
  email: null as string | null,
};

vi.mock('react-router-dom', () => ({
  useNavigate: () => vi.fn(),
  useLocation: () => ({ pathname: '/training', search: '', hash: '' }),
  Link: ({ to, children, ...rest }: { to: string; children: React.ReactNode; [key: string]: unknown }) => (
    <a href={typeof to === 'string' ? to : '#'} {...rest}>
      {children}
    </a>
  ),
}));

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));

vi.mock('../stores/authStore', () => ({
  useAuthStore: (selector?: (s: typeof authState) => unknown) => (selector ? selector(authState) : authState),
}));

vi.mock('../utils/analytics', () => ({
  trackEvent: vi.fn(),
}));

vi.mock('../hooks/usePageMeta', () => ({
  usePageMeta: vi.fn(),
}));

vi.mock('../components/marketing/PageShell', () => ({
  default: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));

vi.mock('../components/marketing/StudioCredit', () => ({
  default: () => <span>StudioCredit</span>,
}));

vi.mock('../components/marketing/StatusIndicator', () => ({
  default: () => <span>Status</span>,
}));

vi.mock('../components/marketing/ThemeToggle', () => ({
  default: () => <button type="button">Theme</button>,
}));

import SiteFooter from '../components/SiteFooter';
import { TrainingPage } from './TrainingPage';
import { isMobileFirstRunEnabled, isProtectedWorkspacePath } from '../utils/mobileFirstRun';

const repoRoot = resolve(__dirname, '../../../..');

function readRepoFile(rel: string): string {
  return readFileSync(resolve(repoRoot, rel), 'utf8');
}

describe('Mobile first-run layout and signed-out workspace redirects', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.unstubAllEnvs();
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllEnvs();
    window.location.hash = '';
  });

  it('keeps VITE_MOBILE_FIRST_RUN_ENABLED off by default and classifies workspace routes', () => {
    expect(isMobileFirstRunEnabled()).toBe(false);
    vi.stubEnv('VITE_MOBILE_FIRST_RUN_ENABLED', 'true');
    expect(isMobileFirstRunEnabled()).toBe(true);

    expect(isProtectedWorkspacePath('/canvas')).toBe(true);
    expect(isProtectedWorkspacePath('/canvas/abc')).toBe(true);
    expect(isProtectedWorkspacePath('/team')).toBe(true);
    expect(isProtectedWorkspacePath('/repository')).toBe(true);
    expect(isProtectedWorkspacePath('/account')).toBe(true);
    expect(isProtectedWorkspacePath('/login')).toBe(false);
    expect(isProtectedWorkspacePath('/pricing')).toBe(false);
    expect(isProtectedWorkspacePath('/')).toBe(false);
  });

  it('keeps SiteFooter links unchanged when switch is off and raises them to 44px when on', () => {
    const { unmount } = render(<SiteFooter />);
    const offLink = screen.getByRole('link', { name: 'Guide' });
    expect(offLink.className).not.toContain('min-h-[44px]');
    unmount();

    vi.stubEnv('VITE_MOBILE_FIRST_RUN_ENABLED', 'true');
    render(<SiteFooter />);
    const onLink = screen.getByRole('link', { name: 'Guide' });
    expect(onLink.className).toContain('min-h-[44px]');
    expect(onLink.className).toContain('min-w-[44px]');
  });

  it('keeps TrainingPage categories expanded when switch is off and collapses secondary categories with 44px links when on', () => {
    const { unmount } = render(<TrainingPage />);
    const offChannel = screen.getByRole('link', { name: /Visit the QualCanvas YouTube channel/i });
    expect(offChannel.className).not.toContain('min-h-[44px]');
    expect(screen.queryAllByRole('button', { expanded: false })).toHaveLength(0);
    unmount();

    vi.stubEnv('VITE_MOBILE_FIRST_RUN_ENABLED', 'true');
    render(<TrainingPage />);
    const onChannel = screen.getByRole('link', { name: /Visit the QualCanvas YouTube channel/i });
    expect(onChannel.className).toContain('min-h-[44px]');
    const onPlaylistLinks = screen.getAllByRole('link', { name: /Open playlist on YouTube/i });
    for (const link of onPlaylistLinks) {
      expect(link.className).toContain('min-h-[44px]');
    }

    const collapsedButtons = screen.getAllByRole('button', { expanded: false });
    expect(collapsedButtons.length).toBeGreaterThan(0);
    expect(collapsedButtons[0].className).toContain('min-h-[44px]');

    fireEvent.click(collapsedButtons[0]);
    expect(collapsedButtons[0].getAttribute('aria-expanded')).toBe('true');

    const searchInput = screen.getByLabelText(/Search videos and outcomes/i);
    fireEvent.change(searchInput, { target: { value: 'QDPX' } });
    expect(screen.queryAllByRole('button', { expanded: false })).toHaveLength(0);
  });

  it('opens collapsed training groups when pressing a lesson link or loading a lesson hash', () => {
    vi.stubEnv('VITE_MOBILE_FIRST_RUN_ENABLED', 'true');
    const { container, unmount } = render(<TrainingPage />);
    expect(document.getElementById('video-03')).toBeNull();

    const lesson03Link = container.querySelector('a[href="#video-03"]');
    expect(lesson03Link).not.toBeNull();
    fireEvent.click(lesson03Link!);
    expect(document.getElementById('video-03')).not.toBeNull();
    unmount();

    window.location.hash = '#video-14';
    render(<TrainingPage />);
    expect(document.getElementById('video-14')).not.toBeNull();
  });

  it('wires VITE_MOBILE_FIRST_RUN_ENABLED in App.tsx, Dockerfile, and deploy-frontend.yml', () => {
    const app = readRepoFile('apps/frontend/src/App.tsx');
    const dockerfile = readRepoFile('Dockerfile');
    const workflow = readRepoFile('.github/workflows/deploy-frontend.yml');

    expect(app).toContain('isMobileFirstRunEnabled()');
    expect(app).toContain('isProtectedWorkspacePath(pathname)');
    expect(app).toContain('Taking you to sign in…');
    expect(dockerfile).toContain('ARG VITE_MOBILE_FIRST_RUN_ENABLED=""');
    expect(dockerfile).toContain('VITE_MOBILE_FIRST_RUN_ENABLED=${VITE_MOBILE_FIRST_RUN_ENABLED}');
    expect(workflow).toContain('VITE_MOBILE_FIRST_RUN_ENABLED: ${{ vars.VITE_MOBILE_FIRST_RUN_ENABLED }}');
  });
});
