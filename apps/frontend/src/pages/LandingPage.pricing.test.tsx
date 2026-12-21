import { describe, it, expect, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { PUBLISHED_PRICES_USD } from '@qualcanvas/shared';

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
vi.mock('../hooks/usePageMeta', () => ({ usePageMeta: vi.fn() }));

import LandingPage from './LandingPage';

describe('LandingPage shows real prices', () => {
  it('shows the published monthly prices in the hero and the pricing section', () => {
    const { container } = render(
      <MemoryRouter>
        <LandingPage />
      </MemoryRouter>,
    );
    const hero = screen.getByTestId('hero-prices');
    for (const tier of ['student', 'pro', 'team'] as const) {
      expect(hero.textContent).toContain(`$${PUBLISHED_PRICES_USD[tier].monthly}`);
    }
    const section = within(container).getByText('Simple pricing, free to start.').closest('section')!;
    for (const tier of ['student', 'pro', 'team'] as const) {
      expect(section.textContent).toContain(`$${PUBLISHED_PRICES_USD[tier].monthly}`);
    }
    expect(section.textContent).toContain('$0');
  });
});
