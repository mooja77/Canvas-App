import { fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import GuidePage from './GuidePage';

beforeEach(() => {
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      observe = vi.fn();
      disconnect = vi.fn();
    },
  );
  Element.prototype.scrollIntoView = vi.fn();
});

afterEach(() => {
  vi.unstubAllEnvs();
});

function mount() {
  return render(
    <MemoryRouter>
      <GuidePage />
    </MemoryRouter>,
  );
}

describe('GuidePage quick-jump index (default OFF switch)', () => {
  it('stays hidden when VITE_GUIDE_QUICK_JUMP_ENABLED is unset (default OFF)', () => {
    mount();
    expect(screen.queryByTestId('guide-quick-jump')).not.toBeInTheDocument();
  });

  it('renders a collapsible quick-jump index with 44px touch targets when enabled', () => {
    vi.stubEnv('VITE_GUIDE_QUICK_JUMP_ENABLED', 'true');
    mount();

    const quickJump = screen.getByTestId('guide-quick-jump');
    expect(quickJump.tagName).toBe('DETAILS');

    const summary = quickJump.querySelector('summary');
    expect(summary).not.toBeNull();
    expect(summary?.className).toContain('min-h-[44px]');

    const nav = within(quickJump).getByRole('navigation', { name: 'Quick-jump sections' });
    const buttons = within(nav).getAllByRole('button');
    expect(buttons.length).toBeGreaterThanOrEqual(8);
    for (const btn of buttons) {
      expect(btn.className).toContain('min-h-[44px]');
    }

    fireEvent.click(within(nav).getByRole('button', { name: /Analysis Tools/i }));
    expect(screen.getByRole('heading', { name: 'Analysis Tools' })).toHaveFocus();
  });

  it('keeps sidebar nav, setup help link, and bottom CTA at 44px minimum height', () => {
    mount();
    const sidebar = screen.getByRole('navigation', { name: 'Guide contents' });
    for (const btn of within(sidebar).getAllByRole('button')) {
      expect(btn.className).toContain('min-h-[44px]');
    }
    expect(screen.getByRole('link', { name: /email us for setup help/i }).className).toContain('min-h-[44px]');
    expect(screen.getByRole('link', { name: 'Create Free Account' }).className).toContain('min-h-[44px]');
  });
});
