import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import FAQ from './FAQ';

const SAMPLE_ITEMS = [
  {
    question: 'Do you offer institutional licensing?',
    answer:
      'Review the [institutions page](/for-institutions) or visit [our vendor docs](https://example.com/docs) for details.',
  },
];

describe('FAQ 44px mobile tap targets switch', () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllEnvs();
  });

  it('keeps default summary and link classes when the switch is unset', () => {
    render(
      <MemoryRouter>
        <FAQ items={SAMPLE_ITEMS} />
      </MemoryRouter>,
    );

    const summary = screen.getByText('Do you offer institutional licensing?').closest('summary');
    const internalLink = screen.getByRole('link', { name: 'institutions page' });
    const externalLink = screen.getByRole('link', { name: 'our vendor docs' });

    expect(summary).not.toBeNull();
    expect(summary?.className).not.toContain('min-h-11');
    expect(internalLink.className).toBe(
      'underline decoration-ochre-500 underline-offset-2 hover:text-gray-900 dark:hover:text-white',
    );
    expect(externalLink.className).toBe(
      'underline decoration-ochre-500 underline-offset-2 hover:text-gray-900 dark:hover:text-white',
    );
  });

  it('keeps default summary and link classes when the switch is off', () => {
    vi.stubEnv('VITE_MOBILE_FAQ_44PX_ENABLED', 'false');
    render(
      <MemoryRouter>
        <FAQ items={SAMPLE_ITEMS} />
      </MemoryRouter>,
    );

    const summary = screen.getByText('Do you offer institutional licensing?').closest('summary');
    const internalLink = screen.getByRole('link', { name: 'institutions page' });
    const externalLink = screen.getByRole('link', { name: 'our vendor docs' });

    expect(summary).not.toBeNull();
    expect(summary?.className).not.toContain('min-h-11');
    expect(internalLink.className).toBe(
      'underline decoration-ochre-500 underline-offset-2 hover:text-gray-900 dark:hover:text-white',
    );
    expect(externalLink.className).toBe(
      'underline decoration-ochre-500 underline-offset-2 hover:text-gray-900 dark:hover:text-white',
    );
  });

  it('applies 44px touch target classes to summary and answer links when enabled', () => {
    vi.stubEnv('VITE_MOBILE_FAQ_44PX_ENABLED', 'true');
    render(
      <MemoryRouter>
        <FAQ items={SAMPLE_ITEMS} />
      </MemoryRouter>,
    );

    const summary = screen.getByText('Do you offer institutional licensing?').closest('summary');
    const internalLink = screen.getByRole('link', { name: 'institutions page' });
    const externalLink = screen.getByRole('link', { name: 'our vendor docs' });

    expect(summary).not.toBeNull();
    expect(summary?.className).toContain('min-h-11');
    expect(internalLink.className).toContain('inline-flex');
    expect(internalLink.className).toContain('min-h-11');
    expect(internalLink.className).toContain('items-center');
    expect(externalLink.className).toContain('inline-flex');
    expect(externalLink.className).toContain('min-h-11');
    expect(externalLink.className).toContain('items-center');
  });
});
