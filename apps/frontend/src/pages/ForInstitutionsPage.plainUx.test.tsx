import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (k: string) => k }) }));
vi.mock('../hooks/usePageMeta', () => ({ usePageMeta: vi.fn() }));
vi.mock('../utils/analytics', () => ({ trackEvent: vi.fn() }));

import ForInstitutionsPage from './ForInstitutionsPage';

function renderPage() {
  return render(
    <MemoryRouter>
      <ForInstitutionsPage />
    </MemoryRouter>,
  );
}

describe('ForInstitutionsPage plain UX switch', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('keeps the original copy unchanged when the switch is OFF (default)', () => {
    renderPage();

    expect(screen.getByRole('main')).toBeInTheDocument();
    expect(
      screen.getByRole('heading', {
        level: 1,
        name: 'Department-wide qualitative research, without forking your IT review.',
      }),
    ).toBeInTheDocument();
    expect(screen.getByText(/We identify unavailable controls before procurement begins\./)).toBeInTheDocument();
    expect(screen.getByText('The three documents your committee will want.')).toBeInTheDocument();
    expect(screen.getByText('Procurement reads this list.')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Data residency' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'IRB compliance' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'License administration' })).toBeInTheDocument();
  });

  it('shows plain-language copy and a clear next step when VITE_FOR_INSTITUTIONS_FIRST_RUN_PLAIN_UX is true', () => {
    vi.stubEnv('VITE_FOR_INSTITUTIONS_FIRST_RUN_PLAIN_UX', 'true');
    renderPage();

    expect(screen.getByRole('main')).toBeInTheDocument();
    expect(
      screen.getByRole('heading', {
        level: 1,
        name: 'Run qualitative research across your department with clear IT answers.',
      }),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        'See where data is stored, how access works, and what is not built yet. Email our research desk when you are ready for a written review.',
      ),
    ).toBeInTheDocument();
    expect(screen.getByText('Start with these three checks')).toBeInTheDocument();
    expect(screen.getByText('Key facts your review committee needs.')).toBeInTheDocument();
    expect(screen.getByText('Check what works today before you buy.')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Where data lives' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Ethics and privacy review' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Sign-in and team access' })).toBeInTheDocument();
    expect(screen.queryByText(/without forking your IT review/i)).not.toBeInTheDocument();
    expect(screen.getAllByRole('link', { name: 'Email the research desk' }).length).toBeGreaterThanOrEqual(1);
  });
});
