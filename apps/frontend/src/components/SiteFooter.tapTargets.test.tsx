import { fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import SiteFooter from './SiteFooter';
import { useThemePreferenceStore } from '../stores/themePreferenceStore';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string) =>
      ({
        'pricing.navLabel': 'Pricing',
        'auth.signIn': 'Sign In',
        'pricing.getStarted': 'Start free',
      })[key] ?? key,
  }),
}));

beforeEach(() => {
  vi.stubGlobal(
    'fetch',
    vi.fn(() => Promise.resolve(new Response(null, { status: 200 }))),
  );
  useThemePreferenceStore.setState({ preference: 'system' });
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

function mountFooter() {
  return render(
    <MemoryRouter>
      <SiteFooter />
    </MemoryRouter>,
  );
}

describe('SiteFooter & ThemeToggle 44px tap targets (default OFF switch)', () => {
  it('leaves footer links, studio credit, and theme toggle unchanged when VITE_FOOTER_THEME_44PX_ENABLED is unset', () => {
    mountFooter();

    const footer = screen.getByRole('contentinfo');
    const links = within(footer).getAllByRole('link');
    expect(links.length).toBeGreaterThanOrEqual(20);
    for (const link of links) {
      expect(link.className).not.toContain('min-h-[44px]');
    }

    const cookieSettings = within(footer).getByRole('button', { name: 'Cookie settings' });
    expect(cookieSettings.className).not.toContain('min-h-[44px]');

    const themeButton = within(footer).getByRole('button', { name: /Theme: System theme/i });
    expect(themeButton.className).not.toContain('min-h-[44px]');
    expect(themeButton.className).not.toContain('min-w-[44px]');
  });

  it('applies 44px tap targets across footer links, studio credit, newsletter link, and theme toggle when enabled', () => {
    vi.stubEnv('VITE_FOOTER_THEME_44PX_ENABLED', 'true');
    mountFooter();

    const footer = screen.getByRole('contentinfo');
    const links = within(footer).getAllByRole('link');
    expect(links.length).toBeGreaterThanOrEqual(20);
    for (const link of links) {
      expect(link.className).toContain('min-h-[44px]');
      expect(link.className).toContain('inline-flex');
      expect(link.className).toContain('items-center');
    }

    const guideLink = within(footer).getByRole('link', { name: 'Guide' });
    expect(guideLink.className).toContain('min-w-[44px]');

    const cookieSettings = within(footer).getByRole('button', { name: 'Cookie settings' });
    expect(cookieSettings.className).toContain('min-h-[44px]');
    expect(cookieSettings.className).toContain('min-w-[44px]');
    expect(cookieSettings.className).toContain('inline-flex');

    const studioCredit = within(footer).getByRole('link', { name: /Built by JMS Dev Lab/i });
    expect(studioCredit.className).toContain('min-h-[44px]');

    const newsletterLink = within(footer).getByRole('link', { name: /Get the methodology field guide/i });
    expect(newsletterLink.className).toContain('min-h-[44px]');

    const themeButton = within(footer).getByRole('button', { name: /Theme: System theme/i });
    expect(themeButton.className).toContain('min-h-[44px]');
    expect(themeButton.className).toContain('min-w-[44px]');

    fireEvent.click(themeButton);
    expect(within(footer).getByRole('button', { name: /Theme: Light theme/i })).toBeInTheDocument();
  });
});
