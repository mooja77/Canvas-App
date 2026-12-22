import { describe, it, expect, afterEach, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';

vi.mock('../hooks/usePageMeta', () => ({
  usePageMeta: vi.fn(),
}));

vi.mock('../utils/analytics', () => ({
  trackEvent: vi.fn(),
}));

vi.mock('../components/marketing/PageShell', () => ({
  default: ({ children }: { children: ReactNode }) => <div>{children}</div>,
}));

import CitePage, { isCitePlainUxEnabled } from './CitePage';

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('CitePage plain UX switch', () => {
  it('defaults OFF when VITE_CITE_PLAIN_UX is unset', () => {
    expect(isCitePlainUxEnabled()).toBe(false);
  });

  it('stays OFF for non-true values', () => {
    vi.stubEnv('VITE_CITE_PLAIN_UX', '1');
    expect(isCitePlainUxEnabled()).toBe(false);

    vi.stubEnv('VITE_CITE_PLAIN_UX', 'TRUE');
    expect(isCitePlainUxEnabled()).toBe(false);

    vi.stubEnv('VITE_CITE_PLAIN_UX', 'false');
    expect(isCitePlainUxEnabled()).toBe(false);
  });

  it('enables only when VITE_CITE_PLAIN_UX is strictly true', () => {
    vi.stubEnv('VITE_CITE_PLAIN_UX', 'true');
    expect(isCitePlainUxEnabled()).toBe(true);
  });

  it('keeps original copy unchanged when flag is OFF', () => {
    vi.stubEnv('VITE_CITE_PLAIN_UX', 'false');
    render(<CitePage />);

    expect(screen.getByText(/Pick a format\. Copy\. Paste into your manuscript\./)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Copy' })).toBeInTheDocument();
    expect(screen.getByText(/send the right version string\./)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Copy citation' })).not.toBeInTheDocument();
  });

  it('shows plain-words copy with a clear next step when flag is ON', () => {
    vi.stubEnv('VITE_CITE_PLAIN_UX', 'true');
    render(<CitePage />);

    expect(
      screen.getByText(
        'Choose a citation format below, select Copy citation, and paste it into your manuscript or reference manager. Citing QualCanvas helps other researchers find the tool and check how your analysis was done.',
      ),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Copy citation' })).toBeInTheDocument();
    expect(screen.getByText(/send the exact version details\./)).toBeInTheDocument();
    expect(screen.queryByText(/version string/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Pick a format\. Copy\. Paste into your manuscript\./)).not.toBeInTheDocument();
  });
});
