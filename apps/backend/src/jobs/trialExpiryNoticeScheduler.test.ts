import { beforeEach, describe, expect, it, vi } from 'vitest';

const { mockPrisma, mockNotifyExpiredTrialForUser } = vi.hoisted(() => ({
  mockPrisma: {
    user: {
      findMany: vi.fn(),
    },
  },
  mockNotifyExpiredTrialForUser: vi.fn(),
}));

vi.mock('../lib/prisma.js', () => ({ prisma: mockPrisma }));
vi.mock('../lib/trialExpiryNotice.js', async () => {
  const actual = await vi.importActual<typeof import('../lib/trialExpiryNotice.js')>('../lib/trialExpiryNotice.js');
  return {
    ...actual,
    notifyExpiredTrialForUser: mockNotifyExpiredTrialForUser,
  };
});

import { processExpiredTrialNotices } from './trialExpiryNoticeScheduler.js';

describe('trialExpiryNoticeScheduler', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('queries only verified free users without subscriptions in the 7-day expired window and tallies outcomes', async () => {
    const now = new Date('2026-12-17T15:00:00.000Z');
    mockPrisma.user.findMany.mockResolvedValueOnce([{ id: 'u1' }, { id: 'u2' }, { id: 'u3' }]);
    mockNotifyExpiredTrialForUser
      .mockResolvedValueOnce('accepted')
      .mockResolvedValueOnce('skipped')
      .mockResolvedValueOnce('failed');

    const summary = await processExpiredTrialNotices(now);

    expect(mockPrisma.user.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          emailVerified: true,
          plan: 'free',
          legacyPricing: false,
          subscription: { is: null },
          trialEndsAt: {
            lte: now,
            gte: new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000),
          },
        }),
      }),
    );
    expect(summary).toEqual({ checked: 3, accepted: 1, skipped: 1, failed: 1 });
  });
});
