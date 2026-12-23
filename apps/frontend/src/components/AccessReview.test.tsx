import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import AccessReview from './AccessReview';
import ResetPasswordPage from '../pages/ResetPasswordPage';
import { useAuthStore } from '../stores/authStore';

const { answerAccessReview, resetPassword } = vi.hoisted(() => ({
  answerAccessReview: vi.fn(),
  resetPassword: vi.fn(),
}));
vi.mock('../services/api', () => ({ authApi: { answerAccessReview, resetPassword } }));
vi.mock('react-hot-toast', () => ({ default: { success: vi.fn(), error: vi.fn() } }));

const review = {
  people: [
    { name: 'Aoife Byrne', email: 'aoife@example.com' },
    { name: 'Sam Lee', email: 'sam@example.com' },
  ],
  shareLinks: 1,
  aiKey: true,
  connections: 0,
};

beforeEach(() => {
  vi.clearAllMocks();
  answerAccessReview.mockResolvedValue({});
});

describe('AccessReview', () => {
  it('shows who and what is paused, and nothing that is not there', () => {
    render(<AccessReview review={review} onDone={vi.fn()} />);
    expect(screen.getByRole('heading', { name: 'Did you set up this workspace?' })).toBeInTheDocument();
    expect(screen.getByText('aoife@example.com')).toBeInTheDocument();
    expect(screen.getByText('sam@example.com')).toBeInTheDocument();
    expect(screen.getByText('2 people, 1 share link, 1 AI key')).toBeInTheDocument();
    expect(screen.queryByText(/connected account/)).not.toBeInTheDocument();
    // Google sign-in sets no password, so none is mentioned.
    expect(screen.queryByText(/new password/)).not.toBeInTheDocument();
  });

  it('Yes is one press', async () => {
    const onDone = vi.fn();
    render(<AccessReview review={review} onDone={onDone} />);
    fireEvent.click(screen.getByRole('button', { name: 'Yes, keep everything' }));
    await waitFor(() => expect(onDone).toHaveBeenCalledTimes(1));
    expect(answerAccessReview).toHaveBeenCalledWith('yes');
  });

  it('No says what happened, then carries on', async () => {
    const onDone = vi.fn();
    render(<AccessReview review={review} onDone={onDone} />);
    fireEvent.click(screen.getByRole('button', { name: 'No, start clean' }));
    expect(await screen.findByRole('heading', { name: 'Only you have access now' })).toBeInTheDocument();
    expect(answerAccessReview).toHaveBeenCalledWith('no');
    expect(onDone).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Go to my canvases' }));
    expect(onDone).toHaveBeenCalledTimes(1);
  });

  it('stays on the question when saving fails', async () => {
    answerAccessReview.mockRejectedValueOnce(new Error('offline'));
    const onDone = vi.fn();
    render(<AccessReview review={review} onDone={onDone} />);
    fireEvent.click(screen.getByRole('button', { name: 'Yes, keep everything' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('That did not save. Please try again.');
    expect(screen.getByRole('button', { name: 'Yes, keep everything' })).toBeEnabled();
    expect(onDone).not.toHaveBeenCalled();
  });
});

describe('after a password reset', () => {
  const setNewPassword = async (data?: object) => {
    resetPassword.mockResolvedValue({ data: { success: true, data } });
    window.location.hash = '#token=abc&email=owner@example.com';
    render(
      <MemoryRouter initialEntries={['/reset-password']}>
        <Routes>
          <Route path="/reset-password" element={<ResetPasswordPage />} />
          <Route path="/canvas" element={<p>Canvases</p>} />
        </Routes>
      </MemoryRouter>,
    );
    for (const label of [/New Password/i, /Confirm Password/i]) {
      fireEvent.change(screen.getByLabelText(label), { target: { value: 'a long enough password' } });
    }
    fireEvent.click(screen.getByRole('button', { name: 'Reset Password' }));
  };

  it('asks the question when the server says so, then opens the canvases', async () => {
    const user = { id: 'u1', email: 'owner@example.com', name: 'Owner', role: 'researcher', plan: 'team' };
    await setNewPassword({ accessReview: review, user: { ...user, emailVerified: true } });
    const yes = await screen.findByRole('button', { name: 'Yes, keep everything' });
    expect(screen.getByText(/Your new password is saved\./)).toBeInTheDocument();
    fireEvent.click(yes);
    expect(await screen.findByText('Canvases')).toBeInTheDocument();
    expect(useAuthStore.getState()).toMatchObject({ authenticated: true, userId: 'u1', emailVerified: true });
  });

  it('goes straight to sign-in otherwise', async () => {
    await setNewPassword();
    expect(await screen.findByRole('button', { name: 'Go to Sign In' })).toBeInTheDocument();
    expect(screen.queryByText('Did you set up this workspace?')).not.toBeInTheDocument();
  });
});
