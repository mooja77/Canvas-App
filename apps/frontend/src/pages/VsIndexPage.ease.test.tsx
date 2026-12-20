import { describe, it, expect, afterEach, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import type { ReactNode } from 'react';

vi.mock('../hooks/usePageMeta', () => ({
  usePageMeta: vi.fn(),
}));

vi.mock('../utils/analytics', () => ({
  trackEvent: vi.fn(),
}));

vi.mock('../components/marketing/PageShell', () => ({
  default: ({ children }: { children: ReactNode }) => <main>{children}</main>,
}));

import VsIndexPage, { isVsPageEaseEnabled } from './VsIndexPage';

afterEach(() => {
  vi.unstubAllEnvs();
});

function renderPage() {
  return render(
    <MemoryRouter>
      <VsIndexPage />
    </MemoryRouter>,
  );
}

describe('VsIndexPage ease switch', () => {
  it('defaults OFF when VITE_VS_PAGE_EASE_ENABLED is unset', () => {
    expect(isVsPageEaseEnabled()).toBe(false);
  });

  it('stays OFF for non-true values', () => {
    vi.stubEnv('VITE_VS_PAGE_EASE_ENABLED', '1');
    expect(isVsPageEaseEnabled()).toBe(false);

    vi.stubEnv('VITE_VS_PAGE_EASE_ENABLED', 'TRUE');
    expect(isVsPageEaseEnabled()).toBe(false);

    vi.stubEnv('VITE_VS_PAGE_EASE_ENABLED', 'false');
    expect(isVsPageEaseEnabled()).toBe(false);
  });

  it('enables only when VITE_VS_PAGE_EASE_ENABLED is strictly true', () => {
    vi.stubEnv('VITE_VS_PAGE_EASE_ENABLED', 'true');
    expect(isVsPageEaseEnabled()).toBe(true);
  });

  it('renders original layout and copy unchanged when flag is OFF', () => {
    vi.stubEnv('VITE_VS_PAGE_EASE_ENABLED', 'false');
    renderPage();

    expect(
      screen.getByText(/Three sourced comparisons against the most-used qualitative-analysis tools/),
    ).toBeInTheDocument();
    expect(screen.queryByRole('navigation', { name: 'Jump to tool comparison' })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Start free' })).not.toBeInTheDocument();
    expect(screen.getByText(/Longer answers:/)).toBeInTheDocument();
  });

  it('renders quick-jump bar, 44px touch targets, plain copy without em-dashes, and clear next step when flag is ON', () => {
    vi.stubEnv('VITE_VS_PAGE_EASE_ENABLED', 'true');
    const { container } = renderPage();

    expect(
      screen.getByText(
        'Compare QualCanvas with NVivo, ATLAS.ti, and Dedoose. Check prices, QDPX project import and export, and what moves over cleanly. Every fact includes its source and date.',
      ),
    ).toBeInTheDocument();

    const jumpNav = screen.getByRole('navigation', { name: 'Jump to tool comparison' });
    expect(jumpNav).toBeInTheDocument();
    for (const label of ['NVivo', 'ATLAS.ti', 'Dedoose']) {
      const link = screen.getByRole('link', { name: label });
      expect(link.className).toContain('min-h-[44px]');
    }

    const startFreeLink = screen.getByRole('link', { name: 'Start free' });
    expect(startFreeLink).toHaveAttribute('href', '/login?mode=register');
    expect(startFreeLink.className).toContain('min-h-[44px]');

    const pricingLink = screen.getByRole('link', { name: 'See plans and prices' });
    expect(pricingLink).toHaveAttribute('href', '/pricing');
    expect(pricingLink.className).toContain('min-h-[44px]');

    const emailLink = screen.getByRole('link', { name: 'Email compare@qualcanvas.com' });
    expect(emailLink.className).toContain('min-h-[44px]');

    expect(container.textContent).not.toContain('\u2014');
    expect(container.textContent).not.toMatch(/Thank you/i);
  });
});
