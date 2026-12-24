import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';

const getUsers = vi.fn();

vi.mock('../services/api', () => ({
  adminApi: {
    getUsers: (...args: unknown[]) => getUsers(...args),
  },
}));

import { UsersTab } from './AdminPage';

describe('admin Users tab', () => {
  beforeEach(() => {
    getUsers.mockReset();
  });

  it('shows an error message with retry instead of an empty state when loading users fails', async () => {
    getUsers.mockRejectedValueOnce(new Error('Network error'));

    render(<UsersTab adminKey="k" />);

    expect(await screen.findByText("Couldn't load users.")).toBeInTheDocument();
    expect(screen.queryByText('No users found.')).not.toBeInTheDocument();

    getUsers.mockResolvedValueOnce({
      data: {
        data: {
          users: [
            {
              id: 'u1',
              email: 'alice@example.org',
              name: 'Alice',
              plan: 'pro',
              signupDate: '2026-10-01T10:00:00.000Z',
              status: 'active',
            },
          ],
          total: 1,
        },
      },
    });

    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));

    expect(await screen.findByText('alice@example.org')).toBeInTheDocument();
    expect(getUsers).toHaveBeenCalledTimes(2);
  });
});
