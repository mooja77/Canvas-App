import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';

// Mock react-router-dom
const mockNavigate = vi.fn();
const mockSearchParams = new URLSearchParams();
const mockSetSearchParams = vi.fn();
vi.mock('react-router-dom', () => ({
  useNavigate: () => mockNavigate,
  useSearchParams: () => [mockSearchParams, mockSetSearchParams],
  Link: ({ to, children, ...props }: { to: string; children: React.ReactNode; [key: string]: unknown }) => (
    <a href={to} {...props}>
      {children}
    </a>
  ),
}));

// Mock i18next
vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string) => {
      const translations: Record<string, string> = {
        'account.title': 'Account',
        'account.profile': 'Profile',
        'account.planSection': 'Plan',
        'account.usageSection': 'Usage',
        'account.changePassword': 'Change Password',
        'account.dangerZone': 'Danger Zone',
        'account.saveChanges': 'Save Changes',
        'account.name': 'Name',
        'common.loading': 'Loading...',
      };
      return translations[key] || key;
    },
  }),
}));

// Mock authStore
vi.mock('../stores/authStore', () => ({
  useAuthStore: () => ({
    authenticated: true,
    logout: vi.fn(),
    authType: 'email',
  }),
}));

// Mock APIs
const mockGetMe = vi.fn();
const mockAnswerAccessReview = vi.fn();
const mockGetSchedules = vi.fn().mockResolvedValue({ data: { data: [] } });
const mockGetSettings = vi.fn();
const mockGetPreferences = vi.fn();
const mockGetIntegrations = vi.fn();
const mockDisconnectIntegration = vi.fn();
vi.mock('../services/api', () => ({
  canvasApi: {
    getIntegrations: (...a: unknown[]) => mockGetIntegrations(...a),
    disconnectIntegration: (...a: unknown[]) => mockDisconnectIntegration(...a),
  },
  authApi: {
    getMe: (...args: unknown[]) => mockGetMe(...args),
    updateProfile: vi.fn(),
    changePassword: vi.fn(),
    deleteAccount: vi.fn(),
    resendVerification: vi.fn().mockResolvedValue({ data: { success: true } }),
    answerAccessReview: (...args: unknown[]) => mockAnswerAccessReview(...args),
  },
  billingApi: {
    createPortal: vi.fn(),
  },
  aiSettingsApi: {
    getSettings: (...args: unknown[]) => mockGetSettings(...args),
    updateSettings: vi.fn(),
    deleteSettings: vi.fn(),
  },
  reportApi: {
    getSchedules: (...args: unknown[]) => mockGetSchedules(...args),
    listSchedules: vi.fn().mockResolvedValue({ data: { data: [] } }),
    createSchedule: vi.fn(),
    updateSchedule: vi.fn(),
    deleteSchedule: vi.fn(),
    generateReport: vi.fn(),
  },
  emailApi: {
    getPreferences: (...args: unknown[]) => mockGetPreferences(...args),
    updatePreferences: vi.fn(),
  },
}));

// Mock react-hot-toast
vi.mock('react-hot-toast', () => ({
  default: { success: vi.fn(), error: vi.fn() },
}));

import AccountPage from './AccountPage';
import toast from 'react-hot-toast';
import { reportApi } from '../services/api';

const mockProfile = {
  user: {
    id: 'user-1',
    email: 'alice@university.edu',
    name: 'Alice Researcher',
    role: 'user',
    plan: 'pro',
    emailVerified: true,
    createdAt: '2025-06-01T00:00:00Z',
  },
  subscription: {
    status: 'active',
    currentPeriodEnd: '2026-07-01T00:00:00Z',
    cancelAtPeriodEnd: false,
  },
  usage: {
    canvasCount: 3,
    totalTranscripts: 12,
    totalCodes: 25,
    totalShares: 2,
  },
  authType: 'email',
};

describe('Account read recovery', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetMe.mockReset().mockResolvedValue({ data: { data: mockProfile } });
    mockGetSchedules.mockReset().mockResolvedValue({ data: { data: [] } });
    mockGetSettings.mockResolvedValue({ data: { data: null } });
    mockGetPreferences.mockResolvedValue({ data: { data: null } });
    mockGetIntegrations.mockResolvedValue({ data: { integrations: [] } });
  });

  it('keeps a named error and safe exits, then retries without duplicate reads', async () => {
    let resolveRetry!: (value: unknown) => void;
    mockGetMe.mockRejectedValueOnce(new Error('offline')).mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveRetry = resolve;
        }),
    );
    render(<AccountPage />);
    expect(await screen.findByRole('alert')).toHaveTextContent('We couldn’t load your account');
    expect(screen.getByRole('link', { name: 'Back to canvas' })).toHaveAttribute('href', '/canvas');
    expect(screen.getByRole('link', { name: 'Email for help' })).toHaveAttribute(
      'href',
      'mailto:support@qualcanvas.com',
    );
    const retry = screen.getByRole('button', { name: 'Try loading account again' });
    expect(retry).toHaveClass('min-h-11');
    fireEvent.click(retry);
    const pending = await screen.findByRole('button', { name: 'Trying again…' });
    expect(pending).toBeDisabled();
    fireEvent.click(pending);
    expect(mockGetMe).toHaveBeenCalledTimes(2);
    await act(async () => resolveRetry({ data: { data: mockProfile } }));
    expect(await screen.findByText('Profile')).toBeInTheDocument();
    expect(screen.queryByText('We couldn’t load your account')).not.toBeInTheDocument();
    expect(mockGetSchedules).toHaveBeenCalledTimes(1);
    expect(mockGetPreferences).toHaveBeenCalledTimes(1);
  });

  it.each([null, {}, { user: {} }])('treats malformed profile %j as recoverable, not a blank page', async (data) => {
    mockGetMe.mockResolvedValueOnce({ data: { data } });
    render(<AccountPage />);
    expect(await screen.findByRole('alert')).toHaveTextContent('We couldn’t load your account');
    expect(screen.getByRole('button', { name: 'Try loading account again' })).toBeEnabled();
  });

  it('does not let a response from an unmounted page overwrite a fresh account read', async () => {
    let resolveOld!: (value: unknown) => void;
    mockGetMe.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveOld = resolve;
        }),
    );
    const first = render(<AccountPage />);
    first.unmount();
    render(<AccountPage />);
    expect(await screen.findByDisplayValue('Alice Researcher')).toBeInTheDocument();
    await act(async () =>
      resolveOld({ data: { data: { ...mockProfile, user: { ...mockProfile.user, name: 'Old page' } } } }),
    );
    expect(screen.getByDisplayValue('Alice Researcher')).toBeInTheDocument();
    expect(screen.queryByDisplayValue('Old page')).not.toBeInTheDocument();
  });

  it('never labels a failed schedule read as empty and independently retries it', async () => {
    let resolveRetry!: (value: unknown) => void;
    mockGetSchedules.mockRejectedValueOnce(new Error('offline')).mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveRetry = resolve;
        }),
    );
    render(<AccountPage />);
    expect(await screen.findByRole('alert')).toHaveTextContent('We couldn’t load your report schedules');
    expect(screen.queryByText('No report schedules configured.')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Add Schedule' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Try loading schedules again' }));
    expect(await screen.findByText('Loading report schedules…')).toBeInTheDocument();
    expect(screen.queryByText('No report schedules configured.')).not.toBeInTheDocument();
    await act(async () => resolveRetry({ data: { data: [] } }));
    expect(await screen.findByText('No report schedules configured.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Add Schedule' })).toBeEnabled();
    expect(mockGetMe).toHaveBeenCalledTimes(1);
  });

  it.each([{}, null, [null], [{ id: 'schedule', frequency: 'weekly', enabled: 'true' }]])(
    'does not turn malformed schedules %j into an empty list',
    async (data) => {
      mockGetSchedules.mockResolvedValueOnce({ data: { data } });
      render(<AccountPage />);
      expect(await screen.findByRole('alert')).toHaveTextContent('We couldn’t load your report schedules');
      expect(screen.queryByText('No report schedules configured.')).not.toBeInTheDocument();
    },
  );

  it('still loads legacy access-code accounts without email preferences or usage', async () => {
    mockGetMe.mockResolvedValueOnce({
      data: {
        data: {
          user: { name: 'Legacy researcher', role: 'user', plan: 'pro' },
          authType: 'legacy',
          subscription: null,
          usage: null,
        },
      },
    });
    mockGetPreferences.mockRejectedValueOnce(new Error('Legacy preferences absent'));
    render(<AccountPage />);
    expect(await screen.findByText('Legacy researcher')).toBeInTheDocument();
    expect(screen.queryByText('We couldn’t load your account')).not.toBeInTheDocument();
    expect(screen.queryByText('Email Preferences')).not.toBeInTheDocument();
  });
});

describe('AccountPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetSchedules.mockReset().mockResolvedValue({ data: { data: [] } });
    mockSearchParams.delete('session_id');
    mockGetMe.mockResolvedValue({ data: { data: mockProfile } });
    mockGetSettings.mockResolvedValue({ data: { data: null } });
    mockGetPreferences.mockResolvedValue({
      data: {
        data: {
          lifecycle: true,
          productUpdates: true,
          trainingTips: true,
          inactivityNudges: true,
          unsubscribedAt: null,
        },
      },
    });
  });

  it('shows the server’s reason when a report schedule cannot be added or switched on', async () => {
    const refused = { response: { data: { error: 'Please confirm your email first.' } } };
    vi.mocked(reportApi.createSchedule).mockRejectedValue(refused);
    vi.mocked(reportApi.updateSchedule).mockRejectedValue(refused);
    mockGetSchedules.mockResolvedValue({ data: { data: [{ id: 's1', frequency: 'weekly', enabled: false }] } });
    render(<AccountPage />);
    const add = await screen.findByRole('button', { name: 'Add Schedule' });
    await waitFor(() => expect(add).toBeEnabled());
    fireEvent.click(add);
    await waitFor(() => expect(toast.error).toHaveBeenCalledTimes(1));
    fireEvent.click(await screen.findByRole('switch', { name: 'Send the weekly report' }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledTimes(2));
    expect(vi.mocked(toast.error).mock.calls).toEqual([
      ['Please confirm your email first.'],
      ['Please confirm your email first.'],
    ]);
  });

  it('asks who set the workspace up before showing the account, then loads it fresh', async () => {
    const accessReview = {
      people: [{ name: 'Sam Lee', email: 'sam@example.com' }],
      shareLinks: 0,
      aiKey: true,
      connections: 0,
    };
    mockGetMe.mockResolvedValueOnce({ data: { data: { ...mockProfile, accessReview } } });
    mockAnswerAccessReview.mockResolvedValue({});
    render(<AccountPage />);
    const yes = await screen.findByRole('button', { name: 'Yes, keep everything' });
    expect(screen.getByText('1 person, 1 AI key')).toBeInTheDocument();
    expect(screen.queryByText('Profile')).not.toBeInTheDocument();
    fireEvent.click(yes);
    expect(await screen.findByText('Profile')).toBeInTheDocument();
    expect(mockAnswerAccessReview).toHaveBeenCalledWith('yes');
    expect(mockGetMe).toHaveBeenCalledTimes(2);
  });

  it('renders user profile section', async () => {
    render(<AccountPage />);

    await waitFor(() => {
      expect(screen.getByText('Profile')).toBeInTheDocument();
    });

    // Should show Name label
    expect(screen.getByText('Name')).toBeInTheDocument();
  });

  it('shows current plan', async () => {
    render(<AccountPage />);

    await waitFor(() => {
      expect(screen.getByText('Pro')).toBeInTheDocument();
    });

    expect(screen.getByText('Plan')).toBeInTheDocument();
  });

  it('shows usage stats', async () => {
    render(<AccountPage />);

    await waitFor(() => {
      expect(screen.getByText('Usage')).toBeInTheDocument();
    });

    expect(screen.getByText('Canvases')).toBeInTheDocument();
    expect(screen.getByText('Transcripts')).toBeInTheDocument();
    expect(screen.getByText('Codes')).toBeInTheDocument();
  });

  it('Change Password section present', async () => {
    render(<AccountPage />);

    // Form labels now carry visible "*" required markers; match by prefix
    // to stay tolerant of decoration (mirrors LoginPage test pattern).
    await waitFor(() => {
      expect(screen.getByLabelText(/^Current password/)).toBeInTheDocument();
    });

    expect(screen.getAllByText('Change Password').length).toBeGreaterThanOrEqual(1);
    expect(screen.getByLabelText(/^New password/)).toBeInTheDocument();
    expect(screen.getByLabelText(/^Confirm new password/)).toBeInTheDocument();
  });

  it('Delete account section present', async () => {
    render(<AccountPage />);

    await waitFor(() => {
      expect(screen.getByText('Danger Zone')).toBeInTheDocument();
    });

    expect(screen.getByRole('button', { name: 'Delete Account' })).toBeInTheDocument();
  });

  it('AI Settings section present for email auth users', async () => {
    render(<AccountPage />);

    await waitFor(() => {
      expect(screen.getByText('AI Settings')).toBeInTheDocument();
    });

    // No key yet: one button opens the "Connect your AI account" wizard.
    expect(await screen.findByRole('button', { name: 'Connect your AI account' })).toBeInTheDocument();
  });

  it('shows Manage subscription link for paid users', async () => {
    render(<AccountPage />);

    await waitFor(() => {
      expect(screen.getByText('Manage subscription')).toBeInTheDocument();
    });
  });

  it('shows subscription status for paid users', async () => {
    render(<AccountPage />);

    await waitFor(() => {
      expect(screen.getByText('active')).toBeInTheDocument();
    });

    expect(screen.getByText('Next billing date')).toBeInTheDocument();
  });

  // ─── Legacy provider credentials ───
  // The erasure panel is the only route a user has to credentials an earlier
  // build stored. It was previously unmounted, so it existed but could not be
  // reached; this asserts it is actually rendered on the account page.
  it('renders the legacy provider credentials section', async () => {
    mockGetIntegrations.mockResolvedValue({ data: { integrations: [] } });
    render(<AccountPage />);

    expect(await screen.findByText('Legacy provider credentials')).toBeInTheDocument();
  });

  it('reaches the credentials API when the account page loads', async () => {
    mockGetIntegrations.mockResolvedValue({ data: { integrations: [] } });
    render(<AccountPage />);

    await waitFor(() => {
      expect(mockGetIntegrations).toHaveBeenCalled();
    });
  });
});

// ─── Usage meter accuracy ───
// The meter used to hardcode the retired pre-2026 Free caps (1 canvas / 2
// transcripts / 5 codes) and, worse, divide ACCOUNT-WIDE totals by PER-CANVAS
// caps — so a fully compliant Free user saw 100% red across the board.
describe('AccountPage usage meter', () => {
  const freeProfile = (usage: Record<string, number>) => ({
    ...mockProfile,
    user: { ...mockProfile.user, plan: 'free' },
    subscription: null,
    usage,
  });

  beforeEach(() => {
    vi.clearAllMocks();
    mockSearchParams.delete('session_id');
    mockGetSettings.mockResolvedValue({ data: { data: null } });
    mockGetPreferences.mockResolvedValue({
      data: {
        data: {
          lifecycle: true,
          productUpdates: true,
          trainingTips: true,
          inactivityNudges: true,
          unsubscribedAt: null,
        },
      },
    });
  });

  it('uses the real Free canvas cap of 2, not the retired cap of 1', async () => {
    mockGetMe.mockResolvedValue({
      data: { data: freeProfile({ canvasCount: 2, totalTranscripts: 0, totalCodes: 0, totalShares: 0 }) },
    });
    render(<AccountPage />);

    expect(await screen.findByTestId('usage-canvases-value')).toHaveTextContent('2/2');
  });

  it('does not divide account-wide transcript and code totals by per-canvas caps', async () => {
    // A compliant Free user: 2 canvases, each holding fewer than 5 transcripts
    // and fewer than 10 codes. Account-wide totals therefore exceed the
    // per-canvas caps without the user breaching anything.
    mockGetMe.mockResolvedValue({
      data: { data: freeProfile({ canvasCount: 2, totalTranscripts: 8, totalCodes: 18, totalShares: 0 }) },
    });
    render(<AccountPage />);

    const transcripts = await screen.findByTestId('usage-transcripts-value');
    expect(transcripts).toHaveTextContent('8');
    expect(transcripts.textContent).not.toContain('/');

    const codes = screen.getByTestId('usage-codes-value');
    expect(codes).toHaveTextContent('18');
    expect(codes.textContent).not.toContain('/');

    // The real per-canvas caps are still surfaced, just not as a meter.
    expect(screen.getByTestId('usage-transcripts-hint')).toHaveTextContent('5 per canvas');
    expect(screen.getByTestId('usage-codes-hint')).toHaveTextContent('10 per canvas');
  });

  it('meters share codes, which really are an account-wide cap', async () => {
    mockGetMe.mockResolvedValue({
      data: { data: freeProfile({ canvasCount: 1, totalTranscripts: 1, totalCodes: 1, totalShares: 0 }) },
    });
    render(<AccountPage />);

    expect(await screen.findByTestId('usage-shares-value')).toHaveTextContent('0/0');
  });

  it('shows uncapped counts for Pro rather than pretending there is no data', async () => {
    mockGetMe.mockResolvedValue({ data: { data: mockProfile } });
    render(<AccountPage />);

    const canvases = await screen.findByTestId('usage-canvases-value');
    expect(canvases).toHaveTextContent('3');
    expect(canvases.textContent).not.toContain('/');
    expect(screen.getByTestId('usage-shares-value')).toHaveTextContent('2/5');
  });

  it('applies the Student caps rather than falling through to no caps at all', async () => {
    mockGetMe.mockResolvedValue({
      data: {
        data: {
          ...mockProfile,
          user: { ...mockProfile.user, plan: 'student' },
          usage: { canvasCount: 4, totalTranscripts: 30, totalCodes: 90, totalShares: 1 },
        },
      },
    });
    render(<AccountPage />);

    expect(await screen.findByTestId('usage-canvases-value')).toHaveTextContent('4/5');
    expect(screen.getByTestId('usage-shares-value')).toHaveTextContent('1/2');
    // Student has no transcript or code cap at all.
    expect(screen.queryByTestId('usage-transcripts-hint')).not.toBeInTheDocument();
  });

  it('labels Preview report, shows unverified email notices with Resend, and toasts schedule toggle', async () => {
    mockGetMe.mockResolvedValue({
      data: {
        data: {
          ...mockProfile,
          user: { ...mockProfile.user, emailVerified: false },
        },
      },
    });
    mockGetSchedules.mockResolvedValue({
      data: { data: [{ id: 's1', frequency: 'weekly', enabled: true, lastSent: null }] },
    });
    mockGetPreferences.mockResolvedValue({
      data: {
        data: {
          lifecycle: true,
          trainingTips: true,
          inactivityNudges: false,
          productUpdates: true,
          unsubscribedAt: null,
        },
      },
    });
    vi.mocked(reportApi.updateSchedule).mockResolvedValue({ data: { success: true } } as never);

    render(<AccountPage />);

    expect(await screen.findByRole('button', { name: 'Preview report' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Send Now' })).not.toBeInTheDocument();
    expect(screen.getAllByText(/Confirm your email first\./)).toHaveLength(2);
    expect(screen.getAllByRole('button', { name: 'Resend verification' }).length).toBeGreaterThanOrEqual(3);

    const sw = screen.getByRole('switch', { name: /Send the weekly report/i });
    fireEvent.click(sw);
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Schedule paused'));
  });
});
