import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

const { authState, uiState } = vi.hoisted(() => ({
  authState: {
    trialEndsAt: null as string | null,
    plan: 'free' as string | null,
    authType: 'email' as 'email' | 'legacy' | null,
  },
  uiState: { lastTrialBannerDismissalDate: null as string | null, dismissTrialBannerToday: vi.fn() },
}));

vi.mock('../stores/authStore', () => ({
  useAuthStore: (selector: (s: typeof authState) => unknown) => selector(authState),
}));
vi.mock('../stores/uiStore', () => ({
  useUIStore: (selector: (s: typeof uiState) => unknown) => selector(uiState),
}));

import TrialBanner from './TrialBanner';

const daysFromNow = (d: number) => new Date(Date.now() + d * 24 * 60 * 60 * 1000).toISOString();

describe('TrialBanner 44px mobile tap targets switch', () => {
  beforeEach(() => {
    authState.trialEndsAt = daysFromNow(3);
    authState.plan = 'free';
    authState.authType = 'email';
    uiState.lastTrialBannerDismissalDate = null;
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllEnvs();
  });

  it('keeps default CTA and dismiss button classes when the switch is off', () => {
    vi.stubEnv('VITE_MOBILE_TRIAL_BANNER_44PX_ENABLED', 'false');
    render(
      <MemoryRouter>
        <TrialBanner />
      </MemoryRouter>,
    );

    const cta = screen.getByRole('link', { name: 'Choose a plan' });
    const dismiss = screen.getByRole('button', { name: 'Dismiss trial banner for today' });

    expect(cta.className).toBe(
      'rounded-md px-3 py-1 text-xs font-semibold ring-1 ring-current/20 hover:bg-current/10 transition-colors',
    );
    expect(dismiss.className).toBe('rounded p-0.5 hover:bg-current/10 transition-colors');
  });

  it('keeps default classes when the switch is unset', () => {
    render(
      <MemoryRouter>
        <TrialBanner />
      </MemoryRouter>,
    );

    const cta = screen.getByRole('link', { name: 'Choose a plan' });
    const dismiss = screen.getByRole('button', { name: 'Dismiss trial banner for today' });

    expect(cta.className).not.toContain('min-h-11');
    expect(dismiss.className).not.toContain('min-h-11');
    expect(dismiss.className).not.toContain('min-w-11');
  });

  it('applies 44px touch target classes to CTA and dismiss button when enabled', () => {
    vi.stubEnv('VITE_MOBILE_TRIAL_BANNER_44PX_ENABLED', 'true');
    render(
      <MemoryRouter>
        <TrialBanner />
      </MemoryRouter>,
    );

    const cta = screen.getByRole('link', { name: 'Choose a plan' });
    const dismiss = screen.getByRole('button', { name: 'Dismiss trial banner for today' });

    expect(cta.className).toContain('min-h-11');
    expect(cta.className).toContain('inline-flex');
    expect(cta.className).toContain('items-center');
    expect(dismiss.className).toContain('min-h-11');
    expect(dismiss.className).toContain('min-w-11');
    expect(dismiss.className).toContain('inline-flex');
    expect(dismiss.className).toContain('items-center');
    expect(dismiss.className).toContain('justify-center');
  });
});
