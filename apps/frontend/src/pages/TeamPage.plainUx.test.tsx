import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen } from '@testing-library/react';

const { mockTeamApi, getMockPlan, setMockPlan } = vi.hoisted(() => {
  let mockPlan = 'pro';
  return {
    mockTeamApi: {
      list: vi.fn(),
      get: vi.fn(),
      create: vi.fn(),
      invite: vi.fn(),
      removeMember: vi.fn(),
      deleteTeam: vi.fn(),
    },
    getMockPlan: () => mockPlan,
    setMockPlan: (plan: string) => {
      mockPlan = plan;
    },
  };
});

vi.mock('react-router-dom', () => ({
  Link: ({ to, children, ...props }: { to: string; children: React.ReactNode; [key: string]: unknown }) => (
    <a href={to} {...props}>
      {children}
    </a>
  ),
}));

vi.mock('react-hot-toast', () => ({
  default: { success: vi.fn(), error: vi.fn() },
}));

vi.mock('../services/api', () => ({
  teamApi: mockTeamApi,
}));

vi.mock('../stores/authStore', () => ({
  useAuthStore: (selector?: (s: Record<string, unknown>) => unknown) => {
    const state = { plan: getMockPlan(), userId: 'user-1' };
    if (typeof selector === 'function') return selector(state);
    return state;
  },
}));

import TeamPage from './TeamPage';

describe('TeamPage plain first-run UX switch', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mockTeamApi.list.mockResolvedValue({ data: { data: [] } });
    setMockPlan('pro');
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('keeps existing copy unchanged by default when switch is off (non-Team plan)', async () => {
    render(<TeamPage />);

    expect(await screen.findByText('Team features require a Team plan')).toBeInTheDocument();
    expect(
      screen.getByText('Team plans unlock multi-coder canvases, intercoder reliability, and real-time collaboration.'),
    ).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Upgrade to Team' })).toBeInTheDocument();
    expect(
      screen.queryByText('Add colleagues to share projects and code interviews together.'),
    ).not.toBeInTheDocument();
    expect(screen.queryByText('Work on the same project together')).not.toBeInTheDocument();
  });

  it('keeps existing copy unchanged by default when switch is off (Team plan, no team)', async () => {
    setMockPlan('team');
    render(<TeamPage />);

    expect(await screen.findByText('Set up your team in 3 steps')).toBeInTheDocument();
    expect(
      screen.getByText("You'll do this once. Members can then collaborate on any canvas you share."),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Create Team' })).toBeInTheDocument();
    expect(screen.queryByText('Create your team')).not.toBeInTheDocument();
  });

  it('shows plain words and one clear next step when switch is on (non-Team plan)', async () => {
    vi.stubEnv('VITE_TEAM_FIRST_RUN_PLAIN_UX', 'true');
    render(<TeamPage />);

    expect(await screen.findByRole('main')).toBeInTheDocument();
    expect(screen.getByText('Add colleagues to share projects and code interviews together.')).toBeInTheDocument();
    expect(screen.getByText('Work on the same project together')).toBeInTheDocument();
    expect(
      screen.getByText(
        'Switch to the Team plan to invite colleagues, code the same interviews, and compare where you agree.',
      ),
    ).toBeInTheDocument();
    const cta = screen.getByRole('link', { name: 'See Team plan options' });
    expect(cta).toHaveAttribute('href', '/pricing');
    expect(screen.queryByText('Team features require a Team plan')).not.toBeInTheDocument();
  });

  it('shows plain words and one clear next step when switch is on (Team plan, no team)', async () => {
    vi.stubEnv('VITE_TEAM_FIRST_RUN_PLAIN_UX', 'true');
    setMockPlan('team');
    render(<TeamPage />);

    expect(await screen.findByRole('main')).toBeInTheDocument();
    expect(screen.getByText('Add colleagues to share projects and code interviews together.')).toBeInTheDocument();
    expect(screen.getByText('Create your team')).toBeInTheDocument();
    expect(
      screen.getByText('Start by giving your team a name. Next, add colleagues by email and share a project.'),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Create team' })).toBeInTheDocument();
    expect(screen.queryByText('Set up your team in 3 steps')).not.toBeInTheDocument();
  });
});
