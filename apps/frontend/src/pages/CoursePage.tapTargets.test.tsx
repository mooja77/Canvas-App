import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import CoursePage from './CoursePage';

vi.mock('../components/marketing/PageShell', () => ({
  default: ({ children }: { children: ReactNode }) => <div>{children}</div>,
}));
vi.mock('../components/training/YouTubeVideoCard', () => ({
  YouTubeVideoCard: () => <div data-testid="video-card" />,
}));
vi.mock('../hooks/usePageMeta', () => ({
  usePageMeta: vi.fn(),
}));
vi.mock('../utils/analytics', () => ({
  trackEvent: vi.fn(),
}));

describe('CoursePage 44px tap targets switch', () => {
  afterEach(() => {
    cleanup();
    window.localStorage.clear();
    vi.unstubAllEnvs();
  });

  it('keeps default classes unchanged when VITE_MOBILE_COURSE_44PX_ENABLED is off', () => {
    vi.stubEnv('VITE_MOBILE_COURSE_44PX_ENABLED', 'false');
    render(
      <MemoryRouter>
        <CoursePage />
      </MemoryRouter>,
    );

    expect(screen.getByRole('link', { name: 'Start Module 1' }).className).not.toContain('min-h-11');
    expect(screen.getByRole('link', { name: 'Browse all 17 videos' }).className).not.toContain('min-h-11');
    expect(screen.getByRole('link', { name: 'Open free practice workspace' }).className).not.toContain('min-h-11');

    const completeButton = screen.getByRole('button', { name: 'Mark module complete' });
    expect(completeButton.className).not.toContain('min-h-11');
    expect(screen.getByRole('button', { name: 'Next module' }).className).not.toContain('min-h-11');

    const firstModuleButton = screen.getByRole('button', { name: /Module 1/i });
    expect(firstModuleButton.className).not.toContain('min-h-11');

    const firstRadio = screen.getAllByRole('radio')[0];
    expect(firstRadio.closest('label')?.className).not.toContain('min-h-11');

    fireEvent.click(completeButton);
    expect(screen.getByRole('button', { name: 'Reset course progress' }).className).not.toContain('min-h-11');

    fireEvent.click(screen.getByRole('button', { name: 'Next module' }));
    expect(screen.getByRole('button', { name: 'Previous module' }).className).not.toContain('min-h-11');
  });

  it('adds min-h-11 tap targets when VITE_MOBILE_COURSE_44PX_ENABLED is true', () => {
    vi.stubEnv('VITE_MOBILE_COURSE_44PX_ENABLED', 'true');
    render(
      <MemoryRouter>
        <CoursePage />
      </MemoryRouter>,
    );

    expect(screen.getByRole('link', { name: 'Start Module 1' }).className).toContain('min-h-11');
    expect(screen.getByRole('link', { name: 'Browse all 17 videos' }).className).toContain('min-h-11');
    expect(screen.getByRole('link', { name: 'Open free practice workspace' }).className).toContain('min-h-11');

    const completeButton = screen.getByRole('button', { name: 'Mark module complete' });
    expect(completeButton.className).toContain('min-h-11');
    expect(screen.getByRole('button', { name: 'Next module' }).className).toContain('min-h-11');

    const firstModuleButton = screen.getByRole('button', { name: /Module 1/i });
    expect(firstModuleButton.className).toContain('min-h-11');

    const firstRadio = screen.getAllByRole('radio')[0];
    expect(firstRadio.closest('label')?.className).toContain('min-h-11');

    fireEvent.click(completeButton);
    expect(screen.getByRole('button', { name: 'Reset course progress' }).className).toContain('min-h-11');

    fireEvent.click(screen.getByRole('button', { name: 'Next module' }));
    expect(screen.getByRole('button', { name: 'Previous module' }).className).toContain('min-h-11');
  });
});
