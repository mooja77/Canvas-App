import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import NotFoundPage from './NotFoundPage';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));

describe('NotFoundPage 44px tap target switch', () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllEnvs();
  });

  it('keeps default CTA link classes when the switch is off', () => {
    vi.stubEnv('VITE_MOBILE_NOT_FOUND_44PX_ENABLED', 'false');
    render(
      <MemoryRouter>
        <NotFoundPage />
      </MemoryRouter>,
    );

    expect(screen.getByRole('link', { name: 'notFound.goHome' }).className).not.toContain('min-h-[44px]');
    expect(screen.getByRole('link', { name: 'notFound.openCanvas' }).className).not.toContain('min-h-[44px]');
  });

  it('raises both CTA links to min-h-[44px] when enabled', () => {
    vi.stubEnv('VITE_MOBILE_NOT_FOUND_44PX_ENABLED', 'true');
    render(
      <MemoryRouter>
        <NotFoundPage />
      </MemoryRouter>,
    );

    expect(screen.getByRole('link', { name: 'notFound.goHome' }).className).toContain('min-h-[44px]');
    expect(screen.getByRole('link', { name: 'notFound.openCanvas' }).className).toContain('min-h-[44px]');
  });
});
