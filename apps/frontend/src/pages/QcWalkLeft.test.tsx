import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';

const mockNavigate = vi.fn();
const authState = {
  authenticated: false,
  plan: null as string | null,
  authType: null as 'legacy' | 'email' | null,
  email: null as string | null,
};

vi.mock('react-router-dom', () => ({
  useNavigate: () => mockNavigate,
  useSearchParams: () => [new URLSearchParams()],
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

vi.mock('../services/api', () => ({
  billingApi: { createCheckout: vi.fn() },
  authApi: { forgotPassword: vi.fn() },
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

import ForgotPasswordPage from './ForgotPasswordPage';
import PricingPage from './PricingPage';

describe('Mobile touch targets and plain 404 wording', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.unstubAllEnvs();
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllEnvs();
  });

  it('uses plain wording without an em-dash in public/404.html and 44px buttons in cookie-consent.css', () => {
    const html404 = readFileSync(resolve(__dirname, '../../public/404.html'), 'utf8');
    expect(html404).toContain('<h1>This page has moved or never existed.</h1>');
    expect(html404).not.toContain('\u2014');

    const cookieCss = readFileSync(resolve(__dirname, '../../public/cookie-consent.css'), 'utf8');
    expect(cookieCss).toMatch(/#cookie-consent-banner\s+\.cc-btn\s*\{[^}]*min-height:\s*44px;/);
  });

  it('keeps ForgotPasswordPage and PricingPage classes unchanged when VITE_QC_WALK_EASE_ENABLED is OFF', () => {
    vi.stubEnv('VITE_QC_WALK_EASE_ENABLED', '');

    render(<ForgotPasswordPage />);
    expect(screen.getByRole('link', { name: 'Back to Sign In' }).className).not.toContain('min-h-[44px]');
    expect(screen.getByRole('button', { name: 'Send Reset Link' }).className).not.toContain('min-h-[44px]');
    cleanup();

    render(<PricingPage />);
    expect(screen.getByRole('button', { name: 'Monthly' }).className).not.toContain('min-h-[44px]');
    expect(screen.getByRole('button', { name: /Annual/i }).className).not.toContain('min-h-[44px]');
    expect(screen.getAllByRole('button', { name: 'Start free' })[0].className).not.toContain('min-h-[44px]');
  });

  it('applies 44px targets on ForgotPasswordPage and PricingPage when VITE_QC_WALK_EASE_ENABLED is ON', () => {
    vi.stubEnv('VITE_QC_WALK_EASE_ENABLED', 'true');

    render(<ForgotPasswordPage />);
    expect(screen.getByRole('link', { name: 'Back to Sign In' }).className).toContain('min-h-[44px]');
    expect(screen.getByRole('button', { name: 'Send Reset Link' }).className).toContain('min-h-[44px]');
    expect(screen.getByLabelText(/Email address/i).className).toContain('text-base');
    cleanup();

    const { container } = render(<PricingPage />);
    expect(screen.getByRole('button', { name: 'Monthly' }).className).toContain('min-h-[44px]');
    expect(screen.getByRole('button', { name: /Annual/i }).className).toContain('min-h-[44px]');
    expect(screen.getAllByRole('button', { name: 'Start free' })[0].className).toContain('min-h-[44px]');
    expect(container.querySelector('.pt-8.sm\\:pt-16')).not.toBeNull();
  });

  it('keeps the mobile cookie bar single-row at 44px and skips auto-open on auth routes', () => {
    const cookieCss = readFileSync(resolve(__dirname, '../../public/cookie-consent.css'), 'utf8');
    expect(cookieCss).toContain('flex-direction: row;');
    expect(cookieCss).toContain('min-height: 44px;');
    expect(cookieCss).toContain('flex: 1 1 0;');

    const appBanner = readFileSync(resolve(__dirname, '../../public/cookie-consent-app.js'), 'utf8');
    expect(appBanner).toContain('isAuthRoute');
    expect(appBanner).toContain('login|register|forgot-password|reset-password|verify-email');
    expect(appBanner).toContain('!isAuthRoute');
  });
});
