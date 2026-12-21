import { Prisma } from '@prisma/client';
import { prisma } from './prisma.js';
import { sendEmailWithResult } from './email.js';
import { isPermanentEmailFailure } from './lifecycleEmail.js';

export const TRIAL_ENDED_NOTICE_TYPE = 'trial_ended_free';
export const TRIAL_ENDED_NOTICE_WINDOW_DAYS = 7;
export const TRIAL_ENDED_NOTICE_WINDOW_MS = TRIAL_ENDED_NOTICE_WINDOW_DAYS * 24 * 60 * 60 * 1000;
export const MAX_TRIAL_ENDED_NOTICE_ATTEMPTS = 3;

const RETRY_DELAY_MS = 15 * 60 * 1000;
const CLAIM_STALE_MS = 15 * 60 * 1000;

export const TERMINAL_TRIAL_NOTICE_STATUSES = [
  'sent',
  'accepted',
  'delivered',
  'skipped',
  'failed_permanent',
  'bounced',
  'complained',
  'suppressed',
] as const;

const TERMINAL_STATUSES = new Set<string>(TERMINAL_TRIAL_NOTICE_STATUSES);

export interface TrialEndedNoticeCandidate {
  id: string;
  email: string;
  name: string;
  plan: string;
  emailVerified: boolean;
  legacyPricing?: boolean;
  trialEndsAt: Date | null;
  subscription?: { status: string } | null;
  emailPreference?: { providerSuppressedAt?: Date | null } | null;
}

export interface TrialEndedEmailContent {
  subject: string;
  html: string;
  text: string;
  pricingUrl: string;
}

export type TrialEndedNoticeOutcome = 'accepted' | 'skipped' | 'failed';

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

function firstNameOf(name: string): string {
  const trimmed = name.trim();
  if (!trimmed) return 'there';
  return trimmed.split(/\s+/)[0] || 'there';
}

function pricingUrl(): string {
  const appUrl = (process.env.APP_URL || 'https://qualcanvas.com').replace(/\/$/, '');
  return `${appUrl}/pricing`;
}

export function trialEndedEventKey(trialEndsAt: Date): string {
  return `${TRIAL_ENDED_NOTICE_TYPE}_v1:${trialEndsAt.toISOString()}`;
}

/**
 * An account is eligible for the trial-ended Free plan notice only when:
 * - their email is verified (unverified accounts never received the Pro trial overlay)
 * - they are on the Free plan (paid or comped accounts keep their tier)
 * - they are not a grandfathered legacyPricing Pro user
 * - they have no Stripe Subscription row (excludes active, trialing, past_due, and canceled-paid accounts)
 * - their trialEndsAt has elapsed within the bounded 7-day window (prevents historical backfill spam)
 */
export function isEligibleForTrialEndedNotice(
  user: TrialEndedNoticeCandidate | null | undefined,
  now = new Date(),
): user is TrialEndedNoticeCandidate & { trialEndsAt: Date } {
  if (!user) return false;
  if (user.emailVerified !== true) return false;
  if (user.plan !== 'free') return false;
  if (user.legacyPricing === true) return false;
  if (user.subscription != null) return false;
  if (!(user.trialEndsAt instanceof Date) || Number.isNaN(user.trialEndsAt.getTime())) return false;

  const endedAtMs = user.trialEndsAt.getTime();
  const nowMs = now.getTime();
  if (endedAtMs > nowMs) return false;
  if (endedAtMs < nowMs - TRIAL_ENDED_NOTICE_WINDOW_MS) return false;

  return true;
}

export function buildTrialEndedFreeEmail(user: Pick<TrialEndedNoticeCandidate, 'name'>): TrialEndedEmailContent {
  const greetingName = firstNameOf(user.name);
  const safeName = escapeHtml(greetingName);
  const upgradeUrl = pricingUrl();
  const safeUpgradeUrl = escapeHtml(upgradeUrl);
  const subject = 'Your QualCanvas Pro trial has ended';

  const html = `
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
</head>
<body style="margin: 0; padding: 0; background-color: #f4f4f7; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color: #f4f4f7; padding: 40px 0;">
    <tr>
      <td align="center">
        <table role="presentation" width="600" cellpadding="0" cellspacing="0" style="background-color: #ffffff; border-radius: 8px; overflow: hidden; box-shadow: 0 2px 8px rgba(0,0,0,0.08);">
          <tr>
            <td style="background-color: #4f46e5; padding: 28px 40px; text-align: center;">
              <h1 style="margin: 0; color: #ffffff; font-size: 24px; font-weight: 600;">QualCanvas</h1>
            </td>
          </tr>
          <tr>
            <td style="padding: 36px 40px; color: #1f2937; font-size: 15px; line-height: 1.6;">
              <p style="margin: 0 0 16px;">Hi ${safeName},</p>
              <p style="margin: 0 0 16px;">
                Your 14-day QualCanvas Pro trial has ended, and your account is now on the Free plan.
              </p>
              <p style="margin: 0 0 16px;">
                All of your existing canvases, transcripts, and codes are safe and still accessible.
              </p>
              <p style="margin: 0 0 8px;">Your Free plan includes:</p>
              <ul style="margin: 0 0 20px; padding-left: 20px;">
                <li style="margin: 0 0 6px;">Up to 2 canvases</li>
                <li style="margin: 0 0 6px;">Up to 5 transcripts per canvas (10,000 words each)</li>
                <li style="margin: 0 0 6px;">Up to 10 codes</li>
                <li style="margin: 0 0 6px;">4 basic analyses (stats, word cloud, sentiment, and search)</li>
                <li style="margin: 0;">CSV export and 1 audio import</li>
              </ul>
              <p style="margin: 0 0 20px;">
                If you want unlimited transcripts and codes, AI tools, or sharing, you can upgrade anytime on our pricing page.
              </p>
              <table role="presentation" cellpadding="0" cellspacing="0" style="margin: 24px 0;">
                <tr>
                  <td style="border-radius: 6px; background-color: #4f46e5;">
                    <a href="${safeUpgradeUrl}" target="_blank" style="display: inline-block; padding: 12px 28px; color: #ffffff; text-decoration: none; font-size: 15px; font-weight: 600;">View plans and upgrade</a>
                  </td>
                </tr>
              </table>
              <p style="margin: 0 0 20px; word-break: break-all; color: #4f46e5; font-size: 13px;">${safeUpgradeUrl}</p>
              <p style="margin: 0;">Thanks,<br />The QualCanvas team</p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`.trim();

  const text = [
    `Hi ${greetingName},`,
    '',
    'Your 14-day QualCanvas Pro trial has ended, and your account is now on the Free plan.',
    '',
    'All of your existing canvases, transcripts, and codes are safe and still accessible.',
    '',
    'Your Free plan includes:',
    '- Up to 2 canvases',
    '- Up to 5 transcripts per canvas (10,000 words each)',
    '- Up to 10 codes',
    '- 4 basic analyses (stats, word cloud, sentiment, and search)',
    '- CSV export and 1 audio import',
    '',
    `If you want unlimited transcripts and codes, AI tools, or sharing, you can upgrade anytime on our pricing page: ${upgradeUrl}`,
    '',
    'Thanks,',
    'The QualCanvas team',
  ].join('\n');

  return { subject, html, text, pricingUrl: upgradeUrl };
}

function isUniqueConstraintError(error: unknown): boolean {
  if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
    return true;
  }
  return Boolean(
    error && typeof error === 'object' && 'code' in error && (error as { code?: string }).code === 'P2002',
  );
}

async function claimTrialEndedDelivery(
  userId: string,
  email: string,
  trialEndsAt: Date,
  eventKey: string,
  subject: string,
  now: Date,
) {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const emailDelivery = (prisma as any).emailDelivery;
  if (!emailDelivery) return null;

  let existing = await emailDelivery.findUnique({
    where: { userId_eventKey: { userId, eventKey } },
  });

  if (!existing) {
    try {
      return await emailDelivery.create({
        data: {
          userId,
          campaignId: null,
          type: TRIAL_ENDED_NOTICE_TYPE,
          eventKey,
          subject,
          status: 'claimed',
          attemptCount: 1,
          claimedAt: now,
          metadata: JSON.stringify({
            email: email.toLowerCase(),
            trialEndsAt: trialEndsAt.toISOString(),
          }),
        },
      });
    } catch (error) {
      if (!isUniqueConstraintError(error)) throw error;
      existing = await emailDelivery.findUnique({
        where: { userId_eventKey: { userId, eventKey } },
      });
    }
  }

  if (!existing) return null;
  if (TERMINAL_STATUSES.has(existing.status)) return null;
  if ((existing.attemptCount || 0) >= MAX_TRIAL_ENDED_NOTICE_ATTEMPTS) return null;

  const staleBefore = new Date(now.getTime() - CLAIM_STALE_MS);
  const retryDue =
    ['failed', 'failed_retryable'].includes(existing.status) && (!existing.retryAt || existing.retryAt <= now);
  const staleClaim =
    ['pending', 'claimed'].includes(existing.status) && (!existing.claimedAt || existing.claimedAt <= staleBefore);
  if (!retryDue && !staleClaim) return null;

  const claimed = await emailDelivery.updateMany({
    where: {
      id: existing.id,
      status: existing.status,
      attemptCount: existing.attemptCount || 0,
      ...(retryDue ? { OR: [{ retryAt: null }, { retryAt: { lte: now } }] } : {}),
      ...(staleClaim ? { OR: [{ claimedAt: null }, { claimedAt: { lte: staleBefore } }] } : {}),
    },
    data: {
      status: 'claimed',
      attemptCount: { increment: 1 },
      claimedAt: now,
      retryAt: null,
      error: null,
    },
  });

  if (claimed.count !== 1) return null;
  return emailDelivery.findUnique({ where: { id: existing.id } });
}

/**
 * Send the one-time transactional trial-ended Free plan notice email for a user.
 *
 * Guarantees:
 * - Always sent for eligible unpaid expired trials (NOT gated by marketing opt-in
 *   or lifecycle email feature switches).
 * - Idempotent per (userId, trialEndsAt) via EmailDelivery's unique constraint.
 * - Claims the delivery row in a short DB write before network I/O so no DB
 *   transaction or row lock is held while calling the email provider.
 * - Never throws on provider failure so it never blocks the Free plan downgrade.
 */
export async function notifyExpiredTrialForUser(userId: string, now = new Date()): Promise<TrialEndedNoticeOutcome> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const emailDelivery = (prisma as any).emailDelivery;
  if (!emailDelivery) return 'skipped';

  const freshUser = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      id: true,
      email: true,
      name: true,
      plan: true,
      emailVerified: true,
      legacyPricing: true,
      trialEndsAt: true,
      subscription: { select: { status: true } },
      emailPreference: { select: { providerSuppressedAt: true } },
    },
  });

  if (!isEligibleForTrialEndedNotice(freshUser, now)) {
    return 'skipped';
  }

  // Respect hard provider-level suppression (bounce/complaint), but NEVER gate
  // on marketing opt-in or unsubscribe preferences.
  if (freshUser.emailPreference?.providerSuppressedAt) {
    return 'skipped';
  }

  const eventKey = trialEndedEventKey(freshUser.trialEndsAt);
  const content = buildTrialEndedFreeEmail(freshUser);

  const delivery = await claimTrialEndedDelivery(
    freshUser.id,
    freshUser.email,
    freshUser.trialEndsAt,
    eventKey,
    content.subject,
    now,
  );
  if (!delivery) return 'skipped';

  let result;
  try {
    result = await sendEmailWithResult(freshUser.email, content.subject, content.html, {
      footer: { kind: 'service', campaign: 'trial-ended-free' },
      tags: [
        { name: 'delivery_kind', value: 'account' },
        { name: 'delivery_id', value: delivery.id },
        { name: 'notice_type', value: TRIAL_ENDED_NOTICE_TYPE },
      ],
      idempotencyKey: `qualcanvas-trial-ended-${delivery.id}`,
    });
  } catch (err) {
    result = {
      accepted: false,
      provider: 'none' as const,
      error: err instanceof Error ? err.message : 'Email send threw unexpectedly',
    };
  }

  if (result.accepted) {
    const acceptedAt = new Date();
    await emailDelivery.update({
      where: { id: delivery.id },
      data: {
        status: 'accepted',
        error: null,
        provider: result.provider,
        providerMessageId: result.messageId || null,
        acceptedAt,
        sentAt: acceptedAt,
        claimedAt: null,
        retryAt: null,
      },
    });
    return 'accepted';
  }

  const error = (result.error || 'Email provider returned failure').slice(0, 500);
  const permanent = isPermanentEmailFailure(error) || (delivery.attemptCount || 1) >= MAX_TRIAL_ENDED_NOTICE_ATTEMPTS;
  await emailDelivery.update({
    where: { id: delivery.id },
    data: {
      status: permanent ? 'failed_permanent' : 'failed_retryable',
      error,
      provider: result.provider,
      claimedAt: null,
      retryAt: permanent ? null : new Date(now.getTime() + RETRY_DELAY_MS),
    },
  });
  return 'failed';
}
