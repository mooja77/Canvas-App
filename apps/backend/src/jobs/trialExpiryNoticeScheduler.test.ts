import { beforeEach, describe, expect, it, vi } from 'vitest';
import { TERMINAL_TRIAL_NOTICE_STATUSES, TRIAL_ENDED_NOTICE_TYPE } from '../lib/trialExpiryNotice.js';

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

import { SWEEP_BATCH_LIMIT, processExpiredTrialNotices } from './trialExpiryNoticeScheduler.js';

describe('trialExpiryNoticeScheduler', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('excludes already-notified users and queries verified free users without subscriptions in the 7-day window', async () => {
    const now = new Date('2026-12-17T15:00:00.000Z');
    mockPrisma.user.findMany.mockResolvedValueOnce([{ id: 'u1' }, { id: 'u2' }, { id: 'u3' }]);
    mockNotifyExpiredTrialForUser
      .mockResolvedValueOnce('accepted')
      .mockResolvedValueOnce('skipped')
      .mockResolvedValueOnce('failed');

    const summary = await processExpiredTrialNotices(now);

    expect(mockPrisma.user.findMany).toHaveBeenCalledTimes(1);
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
          emailDeliveries: {
            none: {
              type: TRIAL_ENDED_NOTICE_TYPE,
              status: { in: [...TERMINAL_TRIAL_NOTICE_STATUSES] },
            },
          },
        }),
        orderBy: [{ id: 'asc' }],
        take: SWEEP_BATCH_LIMIT,
      }),
    );
    expect(summary).toEqual({ checked: 3, accepted: 1, skipped: 1, failed: 1 });
  });

  it('paginates with a stable id keyset cursor across multiple batches so user #101+ is never starved', async () => {
    const now = new Date('2026-12-17T15:00:00.000Z');
    const batch1 = Array.from({ length: SWEEP_BATCH_LIMIT }, (_, i) => ({
      id: `user-${String(i + 1).padStart(3, '0')}`,
    }));
    const batch2 = [{ id: 'user-101' }, { id: 'user-102' }];

    mockPrisma.user.findMany.mockResolvedValueOnce(batch1).mockResolvedValueOnce(batch2);
    mockNotifyExpiredTrialForUser.mockResolvedValue('accepted');

    const summary = await processExpiredTrialNotices(now);

    expect(mockPrisma.user.findMany).toHaveBeenCalledTimes(2);
    // Batch 1 has no cursor and no skip
    const firstQuery = mockPrisma.user.findMany.mock.calls[0][0];
    expect(firstQuery.where.id).toBeUndefined();
    expect(firstQuery.skip).toBeUndefined();
    expect(firstQuery.orderBy).toEqual([{ id: 'asc' }]);

    // Batch 2 advances via keyset cursor id > 'user-100' with no skip
    const secondQuery = mockPrisma.user.findMany.mock.calls[1][0];
    expect(secondQuery.where.id).toEqual({ gt: 'user-100' });
    expect(secondQuery.skip).toBeUndefined();
    expect(secondQuery.orderBy).toEqual([{ id: 'asc' }]);

    expect(mockNotifyExpiredTrialForUser).toHaveBeenCalledTimes(102);
    expect(mockNotifyExpiredTrialForUser).toHaveBeenCalledWith('user-101', now);
    expect(mockNotifyExpiredTrialForUser).toHaveBeenCalledWith('user-102', now);
    expect(summary).toEqual({ checked: 102, accepted: 102, skipped: 0, failed: 0 });
  });
});
