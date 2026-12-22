import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

vi.mock('../hooks/usePageMeta', () => ({
  usePageMeta: vi.fn(),
}));

vi.mock('../utils/analytics', () => ({
  trackEvent: vi.fn(),
}));

import TrustPage, { isTrustPlainUxEnabled } from './TrustPage';

function renderTrustPage() {
  return render(
    <MemoryRouter>
      <TrustPage />
    </MemoryRouter>,
  );
}

describe('TrustPage plain UX switch', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('defaults OFF when VITE_TRUST_PLAIN_UX is unset', () => {
    expect(isTrustPlainUxEnabled()).toBe(false);
  });

  it('stays OFF for non-true values', () => {
    vi.stubEnv('VITE_TRUST_PLAIN_UX', '1');
    expect(isTrustPlainUxEnabled()).toBe(false);
    vi.stubEnv('VITE_TRUST_PLAIN_UX', 'TRUE');
    expect(isTrustPlainUxEnabled()).toBe(false);
    vi.stubEnv('VITE_TRUST_PLAIN_UX', 'false');
    expect(isTrustPlainUxEnabled()).toBe(false);
  });

  it('enables only when VITE_TRUST_PLAIN_UX is strictly true', () => {
    vi.stubEnv('VITE_TRUST_PLAIN_UX', 'true');
    expect(isTrustPlainUxEnabled()).toBe(true);
  });

  it('keeps existing copy unchanged when switch is OFF', () => {
    renderTrustPage();

    expect(screen.getByRole('heading', { level: 1, name: 'Trust & Security' })).toBeInTheDocument();
    expect(screen.getByText('Live service check')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'API health endpoint' })).toBeInTheDocument();
    expect(screen.getByText('Hosting & data residency')).toBeInTheDocument();
    expect(screen.getByText('Sub-processors')).toBeInTheDocument();
    expect(screen.getByText('Google OAuth 2.0 (no data sharing — identity only)')).toBeInTheDocument();
    expect(
      screen.getByText(
        'Last updated: 2026-07-18. This page is informational and does not constitute a contract. For binding commitments, see the DPA + Subscription Agreement.',
      ),
    ).toBeInTheDocument();
    expect(screen.queryByText('Ready to try QualCanvas?')).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Start a free account' })).not.toBeInTheDocument();
  });

  it('shows plain words and one clear next step when switch is ON', () => {
    vi.stubEnv('VITE_TRUST_PLAIN_UX', 'true');
    const { container } = renderTrustPage();

    expect(screen.getByRole('heading', { level: 1, name: 'Security and data safety' })).toBeInTheDocument();
    expect(screen.getByText('Ready to try QualCanvas?')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Start a free account' })).toHaveAttribute('href', '/login?mode=register');
    expect(screen.getByText('Service status')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Check live status' })).toBeInTheDocument();
    expect(screen.getByText('Where your data lives')).toBeInTheDocument();
    expect(screen.getByText('How we protect it')).toBeInTheDocument();
    expect(screen.getByText('Sign-in and access')).toBeInTheDocument();
    expect(screen.getByText('Who helps run QualCanvas')).toBeInTheDocument();
    expect(screen.getByText('Google sign-in (we only read your sign-in identity)')).toBeInTheDocument();
    expect(screen.getByText('Sign-in only')).toBeInTheDocument();
    expect(screen.getByText('Activity logs')).toBeInTheDocument();
    expect(screen.getByText('Your data rights (GDPR)')).toBeInTheDocument();
    expect(
      screen.getByText('Last updated: 2026-07-18. Contract terms are in our DPA and Subscription Agreement.'),
    ).toBeInTheDocument();

    expect(screen.queryByText('Trust & Security')).not.toBeInTheDocument();
    expect(screen.queryByText('Live service check')).not.toBeInTheDocument();
    expect(container.textContent).not.toContain('—');
  });
});
