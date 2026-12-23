import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import CanvasPage from './CanvasPage';
import { useAuthStore } from '../stores/authStore';

const { getMe, answerAccessReview } = vi.hoisted(() => ({ getMe: vi.fn(), answerAccessReview: vi.fn() }));

vi.mock('../services/api', () => {
  const quiet = new Proxy({}, { get: () => () => new Promise(() => {}) });
  return {
    authApi: { getMe, answerAccessReview },
    onboardingApi: quiet,
    canvasApi: quiet,
    default: quiet,
    canvasClient: quiet,
  };
});
// The question replaces the workspace, so what is inside the workspace does not matter here.
vi.mock('../components/canvas/CodingCanvas', () => ({ default: () => <p>Workspace</p> }));
vi.mock('../components/canvas/StatusBar', () => ({ default: () => null }));
vi.mock('../components/canvas/ActivityBar', () => ({ default: () => null }));
vi.mock('../components/canvas/ActivitySidebar', () => ({ default: () => null }));
vi.mock('../components/AiSetupBanner', () => ({ default: () => null }));
vi.mock('../components/billing/SeatShortfallBanner', () => ({ default: () => null }));
vi.mock('../components/SetupWizard', () => ({ default: () => null }));
vi.mock('../components/onboarding/OnboardingFlow', () => ({ default: () => null }));
vi.mock('../components/onboarding/OnboardingChecklist', () => ({ default: () => null }));

const user = { id: 'u1', plan: 'team', effectivePlan: 'team', trialEndsAt: null };
const accessReview = {
  people: [{ name: 'Sam Lee', email: 'sam@example.com' }],
  shareLinks: 0,
  aiKey: false,
  connections: 0,
};

describe('CanvasPage after sign-in', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useAuthStore.getState().setEmailAuth({
      email: 'owner@example.com',
      name: 'Owner',
      role: 'researcher',
      plan: 'team',
      userId: 'u1',
      emailVerified: true,
    });
  });

  const open = () =>
    render(
      <MemoryRouter initialEntries={['/canvas']}>
        <CanvasPage />
      </MemoryRouter>,
    );

  it('asks the question again while it is unanswered, then opens the workspace', async () => {
    getMe.mockResolvedValue({ data: { data: { user, accessReview } } });
    answerAccessReview.mockResolvedValue({});
    open();
    fireEvent.click(await screen.findByRole('button', { name: 'Yes, keep everything' }));
    expect(await screen.findByText('Workspace')).toBeInTheDocument();
    expect(answerAccessReview).toHaveBeenCalledWith('yes');
  });

  it('opens the workspace as usual when there is nothing to ask', async () => {
    getMe.mockResolvedValue({ data: { data: { user, accessReview: null } } });
    open();
    await waitFor(() => expect(getMe).toHaveBeenCalled());
    expect(screen.getByText('Workspace')).toBeInTheDocument();
    expect(screen.queryByText('Did you set up this workspace?')).not.toBeInTheDocument();
  });
});
