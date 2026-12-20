import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { TrainingPage } from './TrainingPage';

vi.mock('../components/marketing/PageShell', () => ({
  default: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));
vi.mock('../components/training/YouTubeVideoCard', () => ({
  YouTubeVideoCard: () => <div data-testid="video-card" />,
}));
vi.mock('../utils/analytics', () => ({
  trackEvent: vi.fn(),
}));

describe('TrainingPage 44px tap targets and 16px search switch', () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllEnvs();
  });

  it('keeps default hero CTA and search classes when the switch is off', () => {
    vi.stubEnv('VITE_MOBILE_TRAINING_44PX_ENABLED', 'false');
    render(
      <MemoryRouter>
        <TrainingPage />
      </MemoryRouter>,
    );

    expect(screen.getByRole('link', { name: 'Follow the first-project path' }).className).not.toContain('min-h-[44px]');
    expect(screen.getByRole('link', { name: 'Browse all videos' }).className).not.toContain('min-h-[44px]');
    expect(screen.getByRole('searchbox', { name: 'Search videos and outcomes' }).className).not.toContain(
      'min-h-[44px]',
    );
  });

  it('raises hero CTAs to 44px and search input to 44px/16px when enabled', () => {
    vi.stubEnv('VITE_MOBILE_TRAINING_44PX_ENABLED', 'true');
    render(
      <MemoryRouter>
        <TrainingPage />
      </MemoryRouter>,
    );

    expect(screen.getByRole('link', { name: 'Follow the first-project path' }).className).toContain('min-h-[44px]');
    expect(screen.getByRole('link', { name: 'Browse all videos' }).className).toContain('min-h-[44px]');
    const search = screen.getByRole('searchbox', { name: 'Search videos and outcomes' });
    expect(search.className).toContain('min-h-[44px]');
    expect(search.className).toContain('text-base');
  });
});
