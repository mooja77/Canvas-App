import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { PUBLISHED_PRICES_USD, formatUsdAmount } from '@qualcanvas/shared';
import UpgradePrompt from './UpgradePrompt';

const mockNavigate = vi.fn();
vi.mock('react-router-dom', async () => {
  const actual = await vi.importActual<typeof import('react-router-dom')>('react-router-dom');
  return { ...actual, useNavigate: () => mockNavigate };
});

function fireLimit(detail: {
  error: string;
  code?: string;
  limit?: string;
  current?: number;
  max?: number;
  upgrade?: boolean;
}) {
  act(() => {
    window.dispatchEvent(
      new CustomEvent('plan-limit-exceeded', {
        detail: {
          code: 'PLAN_LIMIT_EXCEEDED',
          limit: 'maxCanvases',
          current: 2,
          max: 2,
          upgrade: true,
          ...detail,
        },
      }),
    );
  });
}

afterEach(() => {
  vi.unstubAllEnvs();
  sessionStorage.clear();
  mockNavigate.mockClear();
});

describe('UpgradePrompt plain UX switch', () => {
  it('keeps the 5-minute cooldown and existing copy when switch is off', () => {
    render(
      <MemoryRouter>
        <UpgradePrompt />
      </MemoryRouter>,
    );
    fireLimit({ error: 'First limit message.' });
    expect(screen.getByText('First limit message.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Maybe Later' }));

    fireLimit({ error: 'Second limit message.' });
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
  });

  it('re-opens on repeat hits, lists Solo/Student/Pro prices from shared plan config, and targets /pricing?plan=', () => {
    vi.stubEnv('VITE_UPGRADE_PATH_PLAIN_UX_ENABLED', 'true');
    const soloPrice = formatUsdAmount(PUBLISHED_PRICES_USD.solo.monthly);

    render(
      <MemoryRouter>
        <UpgradePrompt />
      </MemoryRouter>,
    );

    fireLimit({ error: 'You reached your 2 canvases limit.' });
    expect(screen.getByText(new RegExp(`Solo is \\$${soloPrice}/month`))).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Not now' }));
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();

    // Repeat hit opens immediately without 5-minute cooldown.
    fireLimit({ error: 'Still at your limit.', limit: 'maxCanvases', current: 5, max: 5 });
    expect(screen.getByText('Still at your limit.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'View Pro plan' }));
    expect(mockNavigate).toHaveBeenCalledWith('/pricing?plan=pro');
  });

  it('hides the paid upgrade pitch when detail.upgrade is false', () => {
    vi.stubEnv('VITE_UPGRADE_PATH_PLAIN_UX_ENABLED', 'true');
    render(
      <MemoryRouter>
        <UpgradePrompt />
      </MemoryRouter>,
    );

    fireLimit({ error: 'Daily AI fair-use limit reached.', upgrade: false });
    expect(screen.getByText('Daily AI fair-use limit reached.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /View / })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Not now' })).toBeInTheDocument();
  });
});
