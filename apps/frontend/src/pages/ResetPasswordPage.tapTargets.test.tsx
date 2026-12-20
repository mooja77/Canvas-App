import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import ResetPasswordPage from './ResetPasswordPage';

const mockResetPassword = vi.fn();
vi.mock('../services/api', () => ({
  authApi: {
    resetPassword: (...args: unknown[]) => mockResetPassword(...args),
  },
}));

vi.mock('react-hot-toast', () => ({
  default: {
    success: vi.fn(),
    error: vi.fn(),
  },
}));

function mountResetPassword(initialEntry = '/reset-password#token=abc&email=user@example.com') {
  return render(
    <MemoryRouter initialEntries={[initialEntry]}>
      <ResetPasswordPage />
    </MemoryRouter>,
  );
}

describe('ResetPasswordPage 44px tap targets and 16px inputs (default OFF switch)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.location.hash = '';
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    window.location.hash = '';
  });

  it('keeps existing classes unchanged on the form view when VITE_MOBILE_RESET_PASSWORD_44PX_ENABLED is unset', () => {
    window.location.hash = '#token=abc&email=user@example.com';
    mountResetPassword();

    const newPassword = screen.getByLabelText(/New Password/i);
    const confirmPassword = screen.getByLabelText(/Confirm Password/i);
    const submitButton = screen.getByRole('button', { name: 'Reset Password' });

    expect(newPassword.className).not.toContain('min-h-11');
    expect(newPassword.className).not.toContain('text-base');
    expect(confirmPassword.className).not.toContain('min-h-11');
    expect(confirmPassword.className).not.toContain('text-base');
    expect(submitButton.className).not.toContain('min-h-11');
  });

  it('keeps existing classes unchanged on the invalid link view when switch is unset', () => {
    mountResetPassword('/reset-password');

    const link = screen.getByRole('link', { name: 'Request a new reset link' });
    expect(link.className).not.toContain('min-h-11');
    expect(link.className).not.toContain('inline-flex');
  });

  it('applies min-h-11 and text-base sm:text-sm on form inputs and min-h-11 on buttons when enabled', async () => {
    vi.stubEnv('VITE_MOBILE_RESET_PASSWORD_44PX_ENABLED', 'true');
    window.location.hash = '#token=abc&email=user@example.com';
    mockResetPassword.mockResolvedValue({});

    mountResetPassword();

    const newPassword = screen.getByLabelText(/New Password/i);
    const confirmPassword = screen.getByLabelText(/Confirm Password/i);
    const submitButton = screen.getByRole('button', { name: 'Reset Password' });

    expect(newPassword.className).toContain('min-h-11');
    expect(newPassword.className).toContain('text-base');
    expect(newPassword.className).toContain('sm:text-sm');

    expect(confirmPassword.className).toContain('min-h-11');
    expect(confirmPassword.className).toContain('text-base');
    expect(confirmPassword.className).toContain('sm:text-sm');

    expect(submitButton.className).toContain('min-h-11');

    fireEvent.change(newPassword, { target: { value: 'a-very-strong-password-123' } });
    fireEvent.change(confirmPassword, { target: { value: 'a-very-strong-password-123' } });
    fireEvent.click(submitButton);

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Go to Sign In' })).toBeInTheDocument();
    });

    const signInButton = screen.getByRole('button', { name: 'Go to Sign In' });
    expect(signInButton.className).toContain('min-h-11');
  });

  it('applies inline-flex items-center min-h-11 on the invalid link CTA when enabled', () => {
    vi.stubEnv('VITE_MOBILE_RESET_PASSWORD_44PX_ENABLED', 'true');
    mountResetPassword('/reset-password');

    const link = screen.getByRole('link', { name: 'Request a new reset link' });
    expect(link.className).toContain('min-h-11');
    expect(link.className).toContain('inline-flex');
    expect(link.className).toContain('items-center');
  });

  it('keeps existing classes unchanged on the done view button when switch is unset', async () => {
    window.location.hash = '#token=abc&email=user@example.com';
    mockResetPassword.mockResolvedValue({});

    mountResetPassword();

    fireEvent.change(screen.getByLabelText(/New Password/i), {
      target: { value: 'a-very-strong-password-123' },
    });
    fireEvent.change(screen.getByLabelText(/Confirm Password/i), {
      target: { value: 'a-very-strong-password-123' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Reset Password' }));

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Go to Sign In' })).toBeInTheDocument();
    });

    const signInButton = screen.getByRole('button', { name: 'Go to Sign In' });
    expect(signInButton.className).not.toContain('min-h-11');
  });
});
