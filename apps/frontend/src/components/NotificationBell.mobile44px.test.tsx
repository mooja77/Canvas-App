import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

const getNotifications = vi.fn();
vi.mock('../services/api', () => ({
  notificationApi: {
    getNotifications: (...args: unknown[]) => getNotifications(...args),
    markAsRead: vi.fn(),
    markAllAsRead: vi.fn(),
  },
}));
vi.mock('../stores/authStore', () => {
  const state = {
    authenticated: true,
    authType: 'email',
    userId: 'u1',
    email: 'a@example.com',
    dashboardAccessId: null,
  };
  const useAuthStore = (selector: (s: typeof state) => unknown) => selector(state);
  useAuthStore.getState = () => state;
  return { useAuthStore };
});

import NotificationBell from './NotificationBell';

afterEach(() => {
  cleanup();
  getNotifications.mockReset();
  vi.unstubAllEnvs();
});

describe('NotificationBell VITE_MOBILE_NOTIFICATION_BELL_44PX_ENABLED', () => {
  it('keeps existing classes unchanged when switch is OFF (default)', async () => {
    vi.stubEnv('VITE_MOBILE_NOTIFICATION_BELL_44PX_ENABLED', '');
    getNotifications.mockResolvedValue({
      data: {
        data: [
          {
            id: 'n1',
            type: 'comment',
            title: 'New comment',
            message: 'Looks good',
            read: false,
            metadata: {},
            createdAt: new Date().toISOString(),
          },
        ],
        unreadCount: 1,
      },
    });

    render(<NotificationBell />);
    fireEvent.click(screen.getByTitle('Notifications'));
    const markAll = await screen.findByRole('button', { name: 'Mark all as read' });
    expect(markAll.classList.contains('min-h-[44px]')).toBe(false);
  });

  it('applies 44px touch target and viewport max-width when switch is ON', async () => {
    vi.stubEnv('VITE_MOBILE_NOTIFICATION_BELL_44PX_ENABLED', 'true');
    getNotifications.mockResolvedValue({
      data: {
        data: [
          {
            id: 'n1',
            type: 'comment',
            title: 'New comment',
            message: 'Looks good',
            read: false,
            metadata: {},
            createdAt: new Date().toISOString(),
          },
        ],
        unreadCount: 1,
      },
    });

    render(<NotificationBell />);
    fireEvent.click(screen.getByTitle('Notifications'));
    const markAll = await screen.findByRole('button', { name: 'Mark all as read' });
    expect(markAll.classList.contains('min-h-[44px]')).toBe(true);
    expect(markAll.closest('.w-64')?.classList.contains('max-w-[calc(100vw-2rem)]')).toBe(true);
  });
});
