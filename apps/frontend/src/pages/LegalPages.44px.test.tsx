import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import PrivacyPage from './PrivacyPage';
import CookiePolicyPage from './CookiePolicyPage';
import AccessibilityStatementPage from './AccessibilityStatementPage';
import TermsPage from './TermsPage';

vi.mock('../components/marketing/PageShell', () => ({
  default: ({ children }: { children: React.ReactNode }) => <main>{children}</main>,
}));

vi.mock('../utils/analytics', () => ({
  trackEvent: vi.fn(),
}));

describe('Legal pages 44px flag', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('keeps main markup when VITE_LEGAL_PAGES_44PX_ENABLED is OFF', () => {
    vi.stubEnv('VITE_LEGAL_PAGES_44PX_ENABLED', '');

    const { unmount: unmountPrivacy } = render(
      <MemoryRouter>
        <PrivacyPage />
      </MemoryRouter>,
    );
    expect(screen.getAllByRole('main')).toHaveLength(1);
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
    expect(screen.getByRole('link', { name: /Back to home/i }).className).not.toContain('min-h-11');
    expect(screen.queryByTestId('privacy-summary')).not.toBeInTheDocument();
    unmountPrivacy();

    const { unmount: unmountCookies } = render(
      <MemoryRouter>
        <CookiePolicyPage />
      </MemoryRouter>,
    );
    expect(screen.getAllByRole('main')).toHaveLength(1);
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
    expect(screen.getByRole('link', { name: /QualCanvas/i }).className).not.toContain('min-h-11');
    expect(screen.queryByTestId('cookies-summary')).not.toBeInTheDocument();
    unmountCookies();

    const { unmount: unmountA11y } = render(
      <MemoryRouter>
        <AccessibilityStatementPage />
      </MemoryRouter>,
    );
    expect(screen.getAllByRole('main')).toHaveLength(1);
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
    expect(screen.queryByRole('link', { name: /Back to home/i })).not.toBeInTheDocument();
    unmountA11y();

    render(
      <MemoryRouter>
        <TermsPage />
      </MemoryRouter>,
    );
    expect(screen.getAllByRole('main')).toHaveLength(1);
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
    expect(screen.getByRole('link', { name: /Back to home/i }).className).not.toContain('min-h-11');
  });

  it('enforces 44px targets and adds summaries on Privacy and Cookies when VITE_LEGAL_PAGES_44PX_ENABLED is true', () => {
    vi.stubEnv('VITE_LEGAL_PAGES_44PX_ENABLED', 'true');

    const { unmount: unmountPrivacy } = render(
      <MemoryRouter>
        <PrivacyPage />
      </MemoryRouter>,
    );
    expect(screen.getAllByRole('main')).toHaveLength(1);
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
    expect(screen.getByRole('link', { name: /Back to home/i }).className).toContain('min-h-11');
    expect(screen.getByRole('link', { name: /Back to home/i }).className).toContain('inline-flex items-center');
    expect(screen.getByRole('link', { name: 'Trust' }).className).toContain('min-h-11');
    expect(screen.getByRole('link', { name: 'Cookies' }).className).toContain('min-h-11');
    expect(screen.getByRole('link', { name: 'Terms' }).className).toContain('min-h-11');
    expect(screen.getByTestId('privacy-summary')).toBeInTheDocument();
    unmountPrivacy();

    const { unmount: unmountCookies } = render(
      <MemoryRouter>
        <CookiePolicyPage />
      </MemoryRouter>,
    );
    expect(screen.getAllByRole('main')).toHaveLength(1);
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
    expect(screen.getByRole('link', { name: /QualCanvas/i }).className).toContain('min-h-11');
    expect(screen.getByRole('link', { name: 'Trust' }).className).toContain('min-h-11');
    expect(screen.getByRole('link', { name: 'Privacy' }).className).toContain('min-h-11');
    expect(screen.getByRole('link', { name: 'Terms' }).className).toContain('min-h-11');
    expect(screen.getByRole('button', { name: 'Cookie settings' }).className).toContain('min-h-11');
    expect(screen.getByTestId('cookies-summary')).toBeInTheDocument();
    unmountCookies();

    const { unmount: unmountA11y } = render(
      <MemoryRouter>
        <AccessibilityStatementPage />
      </MemoryRouter>,
    );
    expect(screen.getAllByRole('main')).toHaveLength(1);
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
    expect(screen.getByRole('link', { name: /Back to home/i }).className).toContain('min-h-11');
    expect(screen.getByRole('link', { name: 'accessibility@qualcanvas.com' }).className).toContain('min-h-11');
    unmountA11y();

    render(
      <MemoryRouter>
        <TermsPage />
      </MemoryRouter>,
    );
    expect(screen.getAllByRole('main')).toHaveLength(1);
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
    expect(screen.getByRole('link', { name: /Back to home/i }).className).toContain('min-h-11');
  });
});
