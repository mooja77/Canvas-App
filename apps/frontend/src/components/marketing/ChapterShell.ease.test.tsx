import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

vi.mock('../../utils/analytics', () => ({
  trackEvent: vi.fn(),
}));

import ChapterShell, { isChapterShellEaseEnabled } from './ChapterShell';

class MockIntersectionObserver {
  observe = vi.fn();
  unobserve = vi.fn();
  disconnect = vi.fn();
}

beforeEach(() => {
  global.IntersectionObserver = MockIntersectionObserver as unknown as typeof IntersectionObserver;
});

afterEach(() => {
  vi.unstubAllEnvs();
});

function renderChapter() {
  return render(
    <MemoryRouter>
      <ChapterShell
        number="Chapter 02"
        title="Thematic analysis"
        subtitle="Coding interviews step by step."
        readMin={8}
        updated="Nov 2026"
        sections={[
          { id: 'overview', label: 'Overview' },
          { id: 'coding', label: 'Coding transcripts' },
        ]}
        prev={{ slug: 'foundations', title: 'Foundations' }}
        next={{ slug: 'grounded-theory', title: 'Grounded theory' }}
      >
        <h2 id="overview">Overview</h2>
        <p>Start by reading the transcript once.</p>
        <h2 id="coding">Coding transcripts</h2>
        <p>Tag key passages with short names.</p>
      </ChapterShell>
    </MemoryRouter>,
  );
}

describe('ChapterShell ease switch', () => {
  it('defaults OFF when VITE_CHAPTER_SHELL_EASE_ENABLED is unset', () => {
    expect(isChapterShellEaseEnabled()).toBe(false);
  });

  it('stays OFF for non-true values', () => {
    vi.stubEnv('VITE_CHAPTER_SHELL_EASE_ENABLED', '1');
    expect(isChapterShellEaseEnabled()).toBe(false);

    vi.stubEnv('VITE_CHAPTER_SHELL_EASE_ENABLED', 'TRUE');
    expect(isChapterShellEaseEnabled()).toBe(false);

    vi.stubEnv('VITE_CHAPTER_SHELL_EASE_ENABLED', 'false');
    expect(isChapterShellEaseEnabled()).toBe(false);
  });

  it('enables only when VITE_CHAPTER_SHELL_EASE_ENABLED is strictly true', () => {
    vi.stubEnv('VITE_CHAPTER_SHELL_EASE_ENABLED', 'true');
    expect(isChapterShellEaseEnabled()).toBe(true);
  });

  it('renders original layout and copy unchanged when flag is OFF', () => {
    vi.stubEnv('VITE_CHAPTER_SHELL_EASE_ENABLED', 'false');
    renderChapter();

    expect(screen.queryByRole('link', { name: /All methodology chapters/ })).not.toBeInTheDocument();
    expect(screen.getByText(/Free tier\. No credit card\./)).toBeInTheDocument();

    const backLink = screen.getByRole('link', { name: /Back to the field guide/ });
    expect(backLink.className).not.toContain('min-h-[44px]');
  });

  it('renders 44px touch targets, top index link, primary CTA button, and stacked mobile chapter nav when flag is ON', () => {
    vi.stubEnv('VITE_CHAPTER_SHELL_EASE_ENABLED', 'true');
    const { container } = renderChapter();

    const allChapters = screen.getByRole('link', { name: /All methodology chapters/ });
    expect(allChapters).toHaveAttribute('href', '/methodology');
    expect(allChapters.className).toContain('min-h-[44px]');

    const summary = container.querySelector('details summary');
    expect(summary?.className).toContain('min-h-[44px]');

    const tocLinks = container.querySelectorAll('details a');
    expect(tocLinks.length).toBe(2);
    tocLinks.forEach((link) => {
      expect(link.className).toContain('min-h-[44px]');
    });

    const primaryCta = screen.getByRole('link', { name: /Start with a sample project/ });
    expect(primaryCta).toHaveAttribute('href', '/login?mode=register');
    expect(primaryCta.className).toContain('min-h-[44px]');
    expect(primaryCta.className).toContain('bg-ochre-600');

    expect(
      screen.getByText('Free plan, no card needed. Opens with a sample study so you can try coding right away.'),
    ).toBeInTheDocument();

    const prevLink = screen.getByRole('link', { name: /Foundations/ });
    const nextLink = screen.getByRole('link', { name: /Grounded theory/ });
    expect(prevLink.className).toContain('min-h-[44px]');
    expect(nextLink.className).toContain('min-h-[44px]');

    const backLink = screen.getByRole('link', { name: /Back to the field guide/ });
    expect(backLink.className).toContain('min-h-[44px]');

    expect(container.textContent).not.toContain('\u2014');
    expect(container.textContent).not.toMatch(/Thank you/i);
  });
});
