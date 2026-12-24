import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { PLAN_LABELS, PUBLISHED_PRICES_USD, formatUsdAmount } from '@qualcanvas/shared';
import PricingPage from '../pages/PricingPage';
import { billingApi } from '../services/api';
import { useAuthStore } from '../stores/authStore';
import type { PaidPlan } from '../utils/nextPlan';
import UpgradePrompt from './UpgradePrompt';

const signIn = (plan: string, email = 'person@example.com', effectivePlan = plan) =>
  act(() => useAuthStore.setState({ authenticated: true, authType: 'email', plan, effectivePlan, email }));

/** The dialog over a page with typed work, and the real pricing page behind its button. */
function open(detail: { limit: string; current?: number; max?: number; upgrade?: boolean; error?: string }) {
  render(
    <MemoryRouter initialEntries={['/canvas']}>
      <UpgradePrompt />
      <Routes>
        <Route path="/canvas" element={<textarea aria-label="Notes" />} />
        <Route path="/pricing" element={<PricingPage />} />
      </Routes>
    </MemoryRouter>,
  );
  hit(detail);
}
function hit(detail: { limit: string; current?: number; max?: number; upgrade?: boolean; error?: string }) {
  act(() => {
    window.dispatchEvent(
      new CustomEvent('plan-limit-exceeded', {
        detail: {
          error: 'You reached a limit.',
          code: 'PLAN_LIMIT_EXCEEDED',
          current: 0,
          max: 0,
          upgrade: true,
          ...detail,
        },
      }),
    );
  });
}

const start = useAuthStore.getState();

beforeEach(() => {
  sessionStorage.clear();
  vi.stubEnv('VITE_UPGRADE_PATH_PLAIN_UX_ENABLED', 'true');
  vi.stubEnv('VITE_STRIPE_SOLO_MONTHLY_PRICE_ID', 'price_solo_test');
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  act(() => useAuthStore.setState(start, true));
});

describe('with the switch off', () => {
  it('keeps the earlier dialog, its five-minute pause and an unmarked pricing page', () => {
    vi.stubEnv('VITE_UPGRADE_PATH_PLAIN_UX_ENABLED', '');
    signIn('solo');
    open({ limit: 'maxCanvases', current: 5, max: 5 });
    fireEvent.click(screen.getByRole('button', { name: 'Maybe Later' }));
    hit({ limit: 'maxCanvases', current: 5, max: 5 });
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();

    sessionStorage.clear();
    hit({ limit: 'maxCanvases', current: 5, max: 5 });
    fireEvent.click(screen.getByRole('button', { name: 'View Plans' }));
    expect(screen.getByRole('heading', { name: 'QualCanvas plans and prices.' })).toBeInTheDocument();
    expect(screen.queryByText('Selected plan')).not.toBeInTheDocument();
  });
});

describe('with the switch on', () => {
  const cases: [string, string, { limit: string; current?: number; max?: number; error?: string }, PaidPlan][] = [
    ['Free at its canvases', 'free', { limit: 'maxCanvases', current: 2, max: 2 }, 'solo'],
    ['Free with more canvases than Solo allows', 'free', { limit: 'maxCanvases', current: 6, max: 2 }, 'pro'],
    ['Solo at its canvases', 'solo', { limit: 'maxCanvases', current: 5, max: 5 }, 'pro'],
    ['Solo adding a viewer', 'solo', { limit: 'maxCollaborators', current: 0, max: 0 }, 'pro'],
    [
      'Solo exporting QDPX',
      'solo',
      { limit: 'allowedExportFormats', error: 'QDPX export is available on Pro.' },
      'pro',
    ],
    ['Pro at its share codes', 'pro', { limit: 'maxShares', current: 5, max: 5 }, 'team'],
    ['Pro comparing coders', 'pro', { limit: 'intercoderEnabled' }, 'team'],
  ];

  it.each(cases)('%s: the button opens pricing with the next plan up marked', async (_name, plan, detail, next) => {
    const checkout = vi.spyOn(billingApi, 'createCheckout');
    signIn(plan);
    open(detail);
    const dialog = screen.getByRole('alertdialog');
    expect(dialog).toHaveTextContent(`$${formatUsdAmount(PUBLISHED_PRICES_USD[next].monthly)}`);

    fireEvent.click(within(dialog).getByRole('button', { name: `View ${PLAN_LABELS[next]} plan` }));

    const badge = await screen.findByText('Selected plan');
    expect(within(badge.parentElement!).getByRole('heading', { name: PLAN_LABELS[next] })).toBeInTheDocument();
    expect(screen.getAllByText('Selected plan')).toHaveLength(1);
    expect(checkout).not.toHaveBeenCalled();
  });

  it.each([
    ['Team', 'team', { limit: 'maxShares', current: 9, max: 9 }],
    ['a limit no plan lifts', 'pro', { limit: 'maxWordsPerTranscript', current: 60000, max: 50000 }],
    ["the canvas owner's limit, not their own", 'pro', { limit: 'maxCodes', current: 10, max: 10 }],
    ['the shared daily AI limit', 'solo', { limit: 'aiRequestsPerDay', current: 1000, max: 1000, upgrade: false }],
  ])('%s: gives the reason and offers no plan', (_name, plan, detail) => {
    signIn(plan);
    open(detail);
    expect(screen.getByText('You reached a limit.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^View/ })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Not now' })).toBeInTheDocument();
  });

  it('counts a trial as the plan it gives', () => {
    signIn('free', 'person@example.com', 'pro');
    open({ limit: 'maxShares', current: 5, max: 5 });
    expect(screen.getByRole('button', { name: 'View Team plan' })).toBeInTheDocument();
  });

  it('offers Student to an academic address, and never Solo while it is not on sale', () => {
    vi.stubEnv('VITE_STRIPE_SOLO_MONTHLY_PRICE_ID', '');
    signIn('free', 'person@mit.edu');
    open({ limit: 'maxCanvases', current: 2, max: 2 });
    expect(screen.getByRole('button', { name: 'View Student plan' })).toBeInTheDocument();
    signIn('free');
    expect(screen.getByRole('button', { name: 'View Pro plan' })).toBeInTheDocument();
  });

  it('"Not now" keeps what was typed, and the next limit still gets an answer', async () => {
    signIn('free');
    open({ limit: 'maxCodes', current: 10, max: 10 });
    fireEvent.change(screen.getByLabelText('Notes'), { target: { value: 'half a thought' } });
    fireEvent.click(screen.getByRole('button', { name: 'Not now' }));
    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
    expect(screen.getByLabelText('Notes')).toHaveValue('half a thought');
    hit({ limit: 'maxCodes', current: 10, max: 10 });
    expect(screen.getByRole('alertdialog')).toBeInTheDocument();
  });
});
