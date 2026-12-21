import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderEmailWithJmsFooter } from './emailFooter.js';

const { mockPrisma, mockSendEmailWithResult } = vi.hoisted(() => ({
  mockPrisma: {
    user: {
      findUnique: vi.fn(),
    },
    emailDelivery: {
      findUnique: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      updateMany: vi.fn(),
    },
    $transaction: vi.fn(),
  },
  mockSendEmailWithResult: vi.fn(),
}));

vi.mock('./prisma.js', () => ({ prisma: mockPrisma }));
vi.mock('./email.js', () => ({ sendEmailWithResult: mockSendEmailWithResult }));

import {
  TRIAL_ENDED_NOTICE_TYPE,
  buildTrialEndedFreeEmail,
  isEligibleForTrialEndedNotice,
  notifyExpiredTrialForUser,
  trialEndedEventKey,
} from './trialExpiryNotice.js';

const NOW = new Date('2026-12-17T15:00:00.000Z');
const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

function makeUser(overrides: Record<string, unknown> = {}) {
  return {
    id: 'user-trial-1',
    email: 'researcher@example.edu',
    name: 'Sarah Connor',
    plan: 'free',
    emailVerified: true,
    legacyPricing: false,
    trialEndsAt: new Date(NOW.getTime() - 2 * HOUR_MS),
    subscription: null,
    emailPreference: { providerSuppressedAt: null },
    ...overrides,
  };
}

describe('trialExpiryNotice', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv('APP_URL', 'https://qualcanvas.com');
    vi.stubEnv('LIFECYCLE_EMAIL_SEND_ENABLED', 'false');
    vi.stubEnv('LIFECYCLE_EMAIL_AUTOMATION_ENABLED', 'false');
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  describe('isEligibleForTrialEndedNotice', () => {
    it('returns true for a verified free user whose trial ended within the last 7 days with no subscription', () => {
      expect(isEligibleForTrialEndedNotice(makeUser(), NOW)).toBe(true);
    });

    it('excludes active paid, comped, and grandfathered legacyPricing accounts', () => {
      for (const plan of ['student', 'solo', 'pro', 'team']) {
        expect(isEligibleForTrialEndedNotice(makeUser({ plan }), NOW)).toBe(false);
      }
      // Comped account (pro with no Stripe subscription row)
      expect(isEligibleForTrialEndedNotice(makeUser({ plan: 'pro', subscription: null }), NOW)).toBe(false);
      // Grandfathered legacyPricing account
      expect(isEligibleForTrialEndedNotice(makeUser({ legacyPricing: true }), NOW)).toBe(false);
    });

    it('excludes canceled-paid and active Stripe subscription accounts', () => {
      for (const status of ['active', 'trialing', 'past_due', 'canceled']) {
        expect(isEligibleForTrialEndedNotice(makeUser({ subscription: { status } }), NOW)).toBe(false);
      }
    });

    it('excludes unverified accounts, active trials, null trialEndsAt, and trials older than 7 days', () => {
      expect(isEligibleForTrialEndedNotice(makeUser({ emailVerified: false }), NOW)).toBe(false);
      expect(isEligibleForTrialEndedNotice(makeUser({ trialEndsAt: null }), NOW)).toBe(false);
      expect(isEligibleForTrialEndedNotice(makeUser({ trialEndsAt: new Date(NOW.getTime() + HOUR_MS) }), NOW)).toBe(
        false,
      );
      expect(isEligibleForTrialEndedNotice(makeUser({ trialEndsAt: new Date(NOW.getTime() - 8 * DAY_MS) }), NOW)).toBe(
        false,
      );
    });
  });

  describe('buildTrialEndedFreeEmail copy rules', () => {
    it('meets plain, friendly US-English copy rules with "Thanks," sign-off and zero em-dashes or "Thank you"', () => {
      const content = buildTrialEndedFreeEmail({ name: 'Sarah Connor' });
      const rendered = renderEmailWithJmsFooter(content.html, {
        kind: 'service',
        campaign: 'trial-ended-free',
      });

      expect(content.subject).toBe('Your QualCanvas Pro trial has ended');
      expect(content.subject).not.toContain('—');

      for (const body of [content.html, content.text, rendered.html, rendered.text]) {
        expect(body).toContain('Hi Sarah,');
        expect(body).toContain('14-day QualCanvas Pro trial has ended');
        expect(body).toContain('Free plan');
        expect(body).toContain('safe');
        expect(body).toContain('2 canvases');
        expect(body).toContain('5 transcripts per canvas');
        expect(body).toContain('10,000 words');
        expect(body).toContain('10 codes');
        expect(body).toContain('4 basic analyses');
        expect(body).toContain('CSV export');
        expect(body).toContain('1 audio import');
        expect(body).toContain('https://qualcanvas.com/pricing');
        expect(body).toContain('Thanks,');
        expect(body).not.toMatch(/thank you/i);
        expect(body).not.toContain('—');
        expect(body).not.toContain('&mdash;');
      }
    });

    it('escapes HTML characters in the user name', () => {
      const content = buildTrialEndedFreeEmail({ name: '<script>alert(1)</script>' });
      expect(content.html).not.toContain('<script>');
      expect(content.html).toContain('&lt;script&gt;');
    });
  });

  describe('notifyExpiredTrialForUser', () => {
    it('sends once for an eligible expired trial even when lifecycle/marketing email switches are off', async () => {
      const user = makeUser();
      const eventKey = trialEndedEventKey(user.trialEndsAt);
      mockPrisma.user.findUnique.mockResolvedValue(user);
      mockPrisma.emailDelivery.findUnique.mockResolvedValueOnce(null);
      mockPrisma.emailDelivery.create.mockResolvedValueOnce({
        id: 'del-1',
        userId: user.id,
        eventKey,
        status: 'claimed',
        attemptCount: 1,
      });
      mockSendEmailWithResult.mockResolvedValueOnce({
        accepted: true,
        provider: 'resend',
        messageId: 're_123',
      });
      mockPrisma.emailDelivery.update.mockResolvedValueOnce({ id: 'del-1', status: 'accepted' });

      const outcome = await notifyExpiredTrialForUser(user.id, NOW);

      expect(outcome).toBe('accepted');
      expect(mockPrisma.$transaction).not.toHaveBeenCalled();
      expect(mockPrisma.emailDelivery.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          userId: user.id,
          type: TRIAL_ENDED_NOTICE_TYPE,
          eventKey,
          status: 'claimed',
          attemptCount: 1,
        }),
      });
      expect(mockSendEmailWithResult).toHaveBeenCalledTimes(1);
      expect(mockSendEmailWithResult).toHaveBeenCalledWith(
        user.email,
        'Your QualCanvas Pro trial has ended',
        expect.stringContaining('Thanks,'),
        expect.objectContaining({
          footer: { kind: 'service', campaign: 'trial-ended-free' },
          idempotencyKey: 'qualcanvas-trial-ended-del-1',
        }),
      );
      expect(mockPrisma.emailDelivery.update).toHaveBeenCalledWith({
        where: { id: 'del-1' },
        data: expect.objectContaining({
          status: 'accepted',
          provider: 'resend',
          providerMessageId: 're_123',
        }),
      });
    });

    it('is idempotent and skips when already accepted or claimed by a concurrent call', async () => {
      const user = makeUser();
      const eventKey = trialEndedEventKey(user.trialEndsAt);

      // Case 1: Already accepted
      mockPrisma.user.findUnique.mockResolvedValueOnce(user);
      mockPrisma.emailDelivery.findUnique.mockResolvedValueOnce({
        id: 'del-1',
        status: 'accepted',
        attemptCount: 1,
      });
      expect(await notifyExpiredTrialForUser(user.id, NOW)).toBe('skipped');
      expect(mockSendEmailWithResult).not.toHaveBeenCalled();

      // Case 2: Concurrent unique-constraint race (P2002) while another worker holds a fresh claim
      mockPrisma.user.findUnique.mockResolvedValueOnce(user);
      mockPrisma.emailDelivery.findUnique.mockResolvedValueOnce(null).mockResolvedValueOnce({
        id: 'del-1',
        eventKey,
        status: 'claimed',
        attemptCount: 1,
        claimedAt: new Date(NOW.getTime() - 1000),
      });
      mockPrisma.emailDelivery.create.mockRejectedValueOnce({ code: 'P2002' });

      expect(await notifyExpiredTrialForUser(user.id, NOW)).toBe('skipped');
      expect(mockSendEmailWithResult).not.toHaveBeenCalled();
    });

    it('never sends to active paid, comped, or canceled-paid accounts', async () => {
      for (const override of [
        { plan: 'pro' },
        { plan: 'team' },
        { plan: 'student' },
        { plan: 'free', legacyPricing: true },
        { plan: 'free', subscription: { status: 'canceled' } },
      ]) {
        mockPrisma.user.findUnique.mockResolvedValueOnce(makeUser(override));
        expect(await notifyExpiredTrialForUser('user-trial-1', NOW)).toBe('skipped');
      }
      expect(mockPrisma.emailDelivery.create).not.toHaveBeenCalled();
      expect(mockSendEmailWithResult).not.toHaveBeenCalled();
    });

    it('records failed_retryable and does not throw when email delivery fails', async () => {
      const user = makeUser();
      mockPrisma.user.findUnique.mockResolvedValueOnce(user);
      mockPrisma.emailDelivery.findUnique.mockResolvedValueOnce(null);
      mockPrisma.emailDelivery.create.mockResolvedValueOnce({
        id: 'del-fail-1',
        userId: user.id,
        status: 'claimed',
        attemptCount: 1,
      });
      mockSendEmailWithResult.mockRejectedValueOnce(new Error('Resend timeout'));
      mockPrisma.emailDelivery.update.mockResolvedValueOnce({ id: 'del-fail-1', status: 'failed_retryable' });

      const outcome = await notifyExpiredTrialForUser(user.id, NOW);

      expect(outcome).toBe('failed');
      expect(mockPrisma.emailDelivery.update).toHaveBeenCalledWith({
        where: { id: 'del-fail-1' },
        data: expect.objectContaining({
          status: 'failed_retryable',
          error: 'Resend timeout',
          claimedAt: null,
        }),
      });
    });
  });
});
