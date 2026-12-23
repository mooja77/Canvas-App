import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import React from 'react';

const mockNavigate = vi.fn();
let mockSearchParams = new URLSearchParams();

const authState = {
  authenticated: false,
  plan: 'free' as string | null,
  authType: null as 'legacy' | 'email' | null,
  email: null as string | null,
  setAuth: vi.fn(),
  setEmailAuth: vi.fn(),
};

vi.mock('react-router-dom', () => ({
  useNavigate: () => mockNavigate,
  useSearchParams: () => [mockSearchParams],
  useLocation: () => ({ pathname: '/', search: '', hash: '' }),
  Link: ({ to, children, ...rest }: { to: string; children: React.ReactNode; [key: string]: unknown }) => (
    <a href={typeof to === 'string' ? to : '#'} {...rest}>
      {children}
    </a>
  ),
}));

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string) => key,
  }),
}));

vi.mock('../stores/authStore', () => ({
  useAuthStore: (selector?: (s: typeof authState) => unknown) => (selector ? selector(authState) : authState),
}));

vi.mock('../services/api', () => ({
  billingApi: { createCheckout: vi.fn() },
  authApi: {
    emailLogin: vi.fn(),
    emailSignup: vi.fn(),
    login: vi.fn(),
    googleLogin: vi.fn(),
  },
}));

vi.mock('react-hot-toast', () => ({
  default: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }),
}));

vi.mock('../utils/analytics', () => ({
  trackEvent: vi.fn(),
}));

vi.mock('../hooks/usePageMeta', () => ({
  usePageMeta: vi.fn(),
}));

import PricingPage from './PricingPage';
import SupportPage from './SupportPage';
import GuidePage from './GuidePage';
import LandingPage from './LandingPage';
import LoginPage from './LoginPage';
import { isQcWalkEaseEnabled } from '../utils/qcWalkEase';

describe('QC-EASE-FIX (VITE_QC_WALK_EASE_ENABLED)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.unstubAllEnvs();
    vi.stubGlobal(
      'IntersectionObserver',
      class {
        observe = vi.fn();
        disconnect = vi.fn();
      },
    );
    authState.authenticated = false;
    authState.plan = 'free';
    mockSearchParams = new URLSearchParams();
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it('defaults VITE_QC_WALK_EASE_ENABLED to OFF and preserves existing behavior', () => {
    vi.stubEnv('VITE_QC_WALK_EASE_ENABLED', '');
    expect(isQcWalkEaseEnabled()).toBe(false);

    // 1. PricingPage still shows Current plan when OFF
    render(<PricingPage />);
    expect(screen.getByRole('button', { name: 'Current plan' })).toBeDisabled();
    cleanup();

    // 2. SupportPage still shows chat copy and Back to canvas when OFF
    render(<SupportPage />);
    expect(screen.getByText(/Use the chat button at the bottom right/i)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Back to canvas' })).toHaveAttribute('href', '/canvas');
    cleanup();

    // 3. GuidePage still uses 01-login.png and flex-wrap header when OFF
    const { container: guideContainer } = render(<GuidePage />);
    const loginImg = screen.getByAltText('QualCanvas login page');
    expect(loginImg).toHaveAttribute('src', '/guide/01-login.png');
    expect(guideContainer.querySelector('header > div')?.className).toContain('flex-wrap');
    cleanup();

    // 4. LandingPage + SiteFooter keep UK spelling and synthetic caption when OFF
    render(<LandingPage />);
    expect(screen.getByText(/desktop licence/i)).toBeInTheDocument();
    expect(screen.getByText(/opened on a synthetic primary care triage study/i)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Training centre' })).toBeInTheDocument();
    cleanup();

    // 5. LoginPage register mode hides persistent 12-char rule when OFF
    mockSearchParams = new URLSearchParams('mode=register');
    render(<LoginPage />);
    expect(screen.queryByText('Use at least 12 characters.')).not.toBeInTheDocument();
  });

  it('(1) PricingPage hides Current plan when signed out and shows Start free when ON, while keeping Current plan when signed in', () => {
    vi.stubEnv('VITE_QC_WALK_EASE_ENABLED', 'true');
    authState.authenticated = false;
    authState.plan = 'free';

    render(<PricingPage />);
    expect(screen.queryByRole('button', { name: 'Current plan' })).not.toBeInTheDocument();
    // The first "Start free" is on the Free plan card; the second is at the foot of the page.
    expect(screen.getAllByRole('button', { name: 'Start free' })[0]).toBeEnabled();
    expect(screen.getAllByRole('button', { name: 'Start free' })).toHaveLength(2);
    cleanup();

    authState.authenticated = true;
    authState.plan = 'free';
    render(<PricingPage />);
    expect(screen.getByRole('button', { name: 'Current plan' })).toBeDisabled();
  });

  it('(2) SupportPage removes missing chat button promise and shows Back to home when signed out', () => {
    vi.stubEnv('VITE_QC_WALK_EASE_ENABLED', 'true');
    authState.authenticated = false;

    render(<SupportPage />);
    expect(screen.queryByText(/chat button/i)).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'support@qualcanvas.com' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Back to home' })).toHaveAttribute('href', '/');
    cleanup();

    authState.authenticated = true;
    render(<SupportPage />);
    expect(screen.getByRole('link', { name: 'Back to canvas' })).toHaveAttribute('href', '/canvas');
  });

  it('(3) GuidePage uses dark-mode login screenshot and a single-row 44px header when ON', () => {
    vi.stubEnv('VITE_QC_WALK_EASE_ENABLED', 'true');

    const { container } = render(<GuidePage />);
    const loginImg = screen.getByAltText('QualCanvas login page');
    expect(loginImg).toHaveAttribute('src', '/guide/01-login-dark.png');

    const headerRow = container.querySelector('header > div');
    expect(headerRow?.className).toContain('flex-nowrap');
    expect(screen.getByRole('button', { name: 'Guide contents' }).className).toContain('min-h-[44px]');
    expect(screen.getByRole('link', { name: 'Get Started' }).className).toContain('min-h-[44px]');
  });

  it('(4) LandingPage and SiteFooter use US spelling and plain hero caption when ON', () => {
    vi.stubEnv('VITE_QC_WALK_EASE_ENABLED', 'true');

    render(<LandingPage />);
    expect(screen.getByText(/desktop license/i)).toBeInTheDocument();
    expect(screen.queryByText(/desktop licence/i)).not.toBeInTheDocument();
    expect(
      screen.getByText('Real QualCanvas workspace shown with a sample primary care triage study (P01 to P03).'),
    ).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Training center' })).toBeInTheDocument();
  });

  it('(5) LoginPage applies 44px Google wrapper and shows persistent 12-character rule on register when ON', () => {
    vi.stubEnv('VITE_QC_WALK_EASE_ENABLED', 'true');
    vi.stubEnv('VITE_GOOGLE_CLIENT_ID', 'test-google-client-id');
    mockSearchParams = new URLSearchParams('mode=register');

    const { container } = render(<LoginPage />);
    const passwordInput = screen.getByPlaceholderText('At least 12 characters');
    expect(passwordInput).toHaveAttribute('aria-describedby', 'register-password-rule');
    expect(screen.getByText('Use at least 12 characters.')).toBeInTheDocument();

    const googleWrapper = container.querySelector('[class*="min-h-[44px]"][class*="iframe"]');
    expect(googleWrapper).toBeTruthy();
  });
});
