import { Router } from 'express';
import type { Request, Response, NextFunction } from 'express';
import { isAcademicEmail } from '@qualcanvas/shared';
import { prisma } from '../lib/prisma.js';
import { ENTITLED_SUBSCRIPTION_STATUSES } from '../lib/subscriptionStatus.js';
import { getStripe } from '../lib/stripe.js';
import { auth } from '../middleware/auth.js';
import { AppError } from '../middleware/errorHandler.js';
import { SEAT_PLANS } from '../utils/seats.js';
import { assertVerifiedEmail } from '../lib/trialConfirmSwitch.js';

/** Owner + distinct coders/team members already working with this account. */
async function seatsNeededAtCheckout(userId: string): Promise<number> {
  const owned = { OR: [{ userId }, { dashboardAccess: { userId } }] };
  const [editors, members] = await Promise.all([
    prisma.canvasCollaborator.findMany({
      where: { role: 'editor', userId: { not: userId }, canvas: owned },
      select: { userId: true },
      distinct: ['userId'],
    }),
    prisma.teamMember.findMany({
      where: { userId: { not: userId }, team: { ownerId: userId } },
      select: { userId: true },
      distinct: ['userId'],
    }),
  ]);
  return 1 + new Set([...editors, ...members].map((r) => r.userId)).size;
}

export const billingRoutes = Router();

type QcPlan = 'student' | 'solo' | 'pro' | 'team';
const QC_PLANS: readonly QcPlan[] = ['student', 'solo', 'pro', 'team'];

/**
 * Resolve the QualCanvas plan tier from a Stripe Price, trusting ONLY Stripe —
 * never client-supplied input. Our prices are tagged metadata.app='qualcanvas'
 * + metadata.plan; we fall back to the product name for any grandfathered /
 * untagged price. Returns null for unknown or foreign prices (this is a Stripe
 * account shared across JMS products), so callers can reject them.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function deriveQualcanvasPlan(stripe: ReturnType<typeof getStripe>, price: any): Promise<QcPlan | null> {
  if (!price) return null;
  let resolvedPrice = price;
  if (!price.metadata && !price.product && typeof price.id === 'string') {
    try {
      resolvedPrice = await stripe.prices.retrieve(price.id, { expand: ['product'] });
    } catch {
      return null;
    }
  }
  const meta = resolvedPrice.metadata || {};
  if (meta.app === 'qualcanvas' && QC_PLANS.includes(meta.plan)) return meta.plan as QcPlan;
  try {
    let product = typeof resolvedPrice.product === 'object' ? resolvedPrice.product : null;
    if (!product && typeof resolvedPrice.product === 'string')
      product = await stripe.products.retrieve(resolvedPrice.product);
    const name = String(product?.name || '').toLowerCase();
    if (!name.startsWith('qualcanvas')) return null;
    if (name.includes('student')) return 'student';
    if (name.includes('solo')) return 'solo';
    if (name.includes('team')) return 'team';
    if (name.includes('pro')) return 'pro';
  } catch {
    /* fall through to null */
  }
  return null;
}

// POST /api/billing/create-checkout — create a Stripe Checkout session
/**
 * The plan a user falls back to when their subscription ends.
 *
 * Legacy access-code holders who linked an email were grandfathered to Pro
 * without ever paying (`legacyPricing = true`, `plan = 'pro'`). Writing 'free'
 * here destroyed that permanently: the three read paths built to protect them
 * all do `legacyPricing ? user.plan : 'free'`, so they faithfully preserved the
 * 'free' that had already overwritten their entitlement. If such a user bought
 * a tier and later cancelled or lapsed, they were silently demoted to 2
 * canvases and 10 codes with no way back.
 *
 * No schema change is needed - legacyPricing already records who they are.
 */
export async function planAfterSubscriptionEnds(userId: string): Promise<string> {
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { legacyPricing: true } });
  return user?.legacyPricing ? 'pro' : 'free';
}

billingRoutes.post('/billing/create-checkout', auth, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const userId = req.userId;
    if (!userId) throw new AppError('Email account required for billing', 403);

    const stripe = getStripe();
    // NB: the client `plan` is deliberately ignored — the tier is derived from
    // the price on Stripe below. Trusting req.body.plan let a user pay the $5
    // Student price while claiming Team, and stack the .edu coupon on Student.
    const { priceId } = req.body;

    if (!priceId || typeof priceId !== 'string') {
      return res.status(400).json({ success: false, error: 'Price ID is required' });
    }

    const user = await prisma.user.findUnique({ where: { id: userId } });
    if (!user) throw new AppError('User not found', 404);
    assertVerifiedEmail(user.emailVerified, 'start a paid plan');

    // Resolve the plan from the price itself. This rejects unknown/foreign
    // price IDs on the shared Stripe account and pins the coupon/entitlement to
    // what the user is actually paying for.
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    let price: any;
    try {
      price = await stripe.prices.retrieve(priceId, { expand: ['product'] });
    } catch {
      throw new AppError('Invalid price', 400);
    }
    const plan = await deriveQualcanvasPlan(stripe, price);
    if (!plan) throw new AppError('Unrecognized plan price', 400);
    if (plan === 'student' && (!user.emailVerified || !isAcademicEmail(user.email))) {
      throw new AppError('The Student plan requires a verified academic email address', 403);
    }

    const recordedSubscription = await prisma.subscription.findUnique({ where: { userId } });
    if (
      recordedSubscription &&
      ['active', 'trialing', 'past_due', 'unpaid', 'incomplete'].includes(recordedSubscription.status)
    ) {
      throw new AppError('An active subscription already exists. Manage it from the billing portal.', 409);
    }

    // Create or retrieve Stripe customer
    let customerId = user.stripeCustomerId;
    if (!customerId) {
      const customer = await stripe.customers.create({
        email: user.email,
        name: user.name,
        metadata: { userId: user.id },
      });
      customerId = customer.id;
      await prisma.user.update({
        where: { id: userId },
        data: { stripeCustomerId: customerId },
      });
    }

    // Defend against an earlier checkout that reached Stripe but whose
    // webhook never reached us. Creating another subscription would bill the
    // customer twice and overwrite the sole local subscription record.
    const stripeSubscriptions = await stripe.subscriptions.list({
      customer: customerId,
      status: 'all',
      limit: 100,
    });
    const blockingStatuses = new Set(['active', 'trialing', 'past_due', 'unpaid', 'incomplete']);
    if (stripeSubscriptions.data.some((subscription) => blockingStatuses.has(subscription.status))) {
      throw new AppError('An active subscription already exists. Manage it from the billing portal.', 409);
    }

    // Auto-apply the academic discount for recognised institution domains.
    // The Student ($5) and Solo ($9.99) tiers must NOT stack the 40% coupon on
    // top. The coupon applies only to the full-price Pro/Team plans. `plan` is
    // server-derived from the price, so this can't be bypassed by a forged
    // request body.
    const discounts: { coupon: string }[] = [];
    if (
      user.emailVerified &&
      isAcademicEmail(user.email) &&
      plan !== 'student' &&
      plan !== 'solo' &&
      process.env.STRIPE_ACADEMIC_COUPON_ID
    ) {
      discounts.push({ coupon: process.env.STRIPE_ACADEMIC_COUPON_ID });
    }

    // Team is billed per editing seat. Someone who already works with coders
    // (for example during their trial) starts with a seat for each of them;
    // Stripe Checkout shows the quantity and lets them lower it. Pro is a
    // one-person plan and is always bought as one seat. Coders left without a
    // seat either way get the one-off grace period (utils/seats.ts).
    const seats = SEAT_PLANS.has(plan) ? await seatsNeededAtCheckout(userId) : 1;
    const appUrl = process.env.APP_URL || 'http://localhost:5174';
    const session = await stripe.checkout.sessions.create({
      customer: customerId,
      mode: 'subscription',
      line_items: [
        SEAT_PLANS.has(plan)
          ? { price: priceId, quantity: seats, adjustable_quantity: { enabled: true, minimum: 1, maximum: 1000 } }
          : { price: priceId, quantity: 1 },
      ],
      ...(discounts.length > 0 ? { discounts } : {}),
      success_url: `${appUrl}/account?session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: `${appUrl}/pricing`,
      metadata: { userId: user.id, plan },
    });

    res.json({ success: true, data: { url: session.url } });
  } catch (err) {
    next(err);
  }
});

// POST /api/billing/create-portal — create a Stripe Customer Portal session
billingRoutes.post('/billing/create-portal', auth, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const userId = req.userId;
    if (!userId) throw new AppError('Email account required for billing', 403);

    const stripe = getStripe();
    const user = await prisma.user.findUnique({ where: { id: userId } });
    if (!user?.stripeCustomerId) throw new AppError('No billing account found', 404);
    assertVerifiedEmail(user.emailVerified, 'manage billing');

    const appUrl = process.env.APP_URL || 'http://localhost:5174';
    const session = await stripe.billingPortal.sessions.create({
      customer: user.stripeCustomerId,
      return_url: `${appUrl}/account`,
    });

    res.json({ success: true, data: { url: session.url } });
  } catch (err) {
    next(err);
  }
});

// GET /api/billing/subscription — get subscription details
billingRoutes.get('/billing/subscription', auth, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const userId = req.userId;
    if (!userId) throw new AppError('Email account required for billing', 403);

    const subscription = await prisma.subscription.findUnique({ where: { userId } });

    res.json({
      success: true,
      data: subscription
        ? {
            status: subscription.status,
            currentPeriodStart: subscription.currentPeriodStart,
            currentPeriodEnd: subscription.currentPeriodEnd,
            cancelAtPeriodEnd: subscription.cancelAtPeriodEnd,
          }
        : null,
    });
  } catch (err) {
    next(err);
  }
});

const nowSecs = () => Math.floor(Date.now() / 1000);

// Statuses that keep the paid tier (past_due included while Stripe retries the
// card). Defined once in lib/subscriptionStatus.ts so the webhook,
// reconciliation, sign-in and /auth/me cannot disagree; re-exported here for
// existing importers.
export { ENTITLED_SUBSCRIPTION_STATUSES };

// POST /api/billing/webhook — Stripe webhook handler
// This route needs raw body, registered separately in index.ts
/**
 * Subscription id for an invoice, across Stripe API versions.
 * From 2025-03-31.basil onward (this account is on 2026-02-25.clover) the
 * top-level `invoice.subscription` field is gone and the id lives at
 * `invoice.parent.subscription_details.subscription`. Reading only the legacy
 * field made every invoice.* handler a silent no-op. Accepts either a string
 * id or an expanded subscription object; returns null for non-subscription
 * (one-off) invoices.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function invoiceSubscriptionId(invoice: any): string | null {
  const ref = invoice?.parent?.subscription_details?.subscription ?? invoice?.subscription ?? null;
  if (!ref) return null;
  if (typeof ref === 'string') return ref;
  return typeof ref.id === 'string' ? ref.id : null;
}

export async function handleStripeWebhook(req: Request, res: Response) {
  const stripe = getStripe();
  const sig = req.headers['stripe-signature'] as string;
  const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET;

  if (!webhookSecret) {
    console.error('STRIPE_WEBHOOK_SECRET not configured');
    return res.status(500).json({ error: 'Webhook not configured' });
  }

  let event;
  try {
    event = stripe.webhooks.constructEvent(req.body, sig, webhookSecret);
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Unknown error';
    console.error('Webhook signature verification failed:', message);
    return res.status(400).json({ error: 'Invalid signature' });
  }

  // Idempotency: only successfully processed events are persisted. A failed
  // delivery must remain retryable by Stripe.
  const existing = await prisma.webhookEvent.findUnique({ where: { id: event.id } });
  if (existing) {
    return res.json({ received: true });
  }

  try {
    switch (event.type) {
      case 'checkout.session.completed': {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const session = event.data.object as any;
        const userId = session.metadata?.userId;
        const subscriptionId = session.subscription as string;

        // This Stripe account is shared across JMS products, so every product's
        // checkouts arrive here. Only act on a session whose metadata.userId is
        // a QualCanvas user (and, when both are known, whose customer is that
        // user's Stripe customer). Anything else is another product's event:
        // acknowledge it with 200 and change nothing — a 5xx would make Stripe
        // retry it for days and eventually disable this endpoint.
        let owned = false;
        if (userId && subscriptionId) {
          const owner = await prisma.user.findUnique({
            where: { id: String(userId) },
            select: { stripeCustomerId: true },
          });
          const customerMismatch =
            !!owner?.stripeCustomerId &&
            typeof session.customer === 'string' &&
            session.customer !== owner.stripeCustomerId;
          owned = !!owner && !customerMismatch;
          if (!owned) {
            console.info(
              `[Stripe Webhook] Ignoring ${event.type} (${event.id}) — not a QualCanvas checkout (no matching user/customer)`,
            );
          }
        }

        if (owned) {
          const sub = await stripe.subscriptions.retrieve(subscriptionId, {
            expand: ['items.data.price.product'],
          });
          const item = sub.items.data[0];
          // Entitlement is derived from the subscribed price, not client metadata.
          const plan = await deriveQualcanvasPlan(stripe, item?.price);
          if (!plan) {
            throw new Error('Checkout referenced an unrecognized QualCanvas subscription price');
          }
          const periodStart = item?.current_period_start ?? nowSecs();
          const periodEnd = item?.current_period_end ?? nowSecs() + 30 * 24 * 3600;
          // Record the status Stripe reports NOW, not a hard-coded 'active': a
          // delayed or retried delivery of this event after the subscription
          // was cancelled used to re-activate it and re-grant the paid plan.
          const status = sub.status;
          const entitled = ENTITLED_SUBSCRIPTION_STATUSES.has(status);
          await prisma.$transaction([
            prisma.subscription.upsert({
              where: { userId },
              create: {
                userId,
                stripeSubscriptionId: subscriptionId,
                stripePriceId: item?.price?.id || '',
                status,
                cancelAtPeriodEnd: sub.cancel_at_period_end || false,
                currentPeriodStart: new Date(periodStart * 1000),
                currentPeriodEnd: new Date(periodEnd * 1000),
                quantity: item?.quantity ?? 1,
              },
              update: {
                stripeSubscriptionId: subscriptionId,
                stripePriceId: item?.price?.id || '',
                status,
                cancelAtPeriodEnd: sub.cancel_at_period_end || false,
                currentPeriodStart: new Date(periodStart * 1000),
                currentPeriodEnd: new Date(periodEnd * 1000),
                quantity: item?.quantity ?? 1,
              },
            }),
            prisma.user.update({
              where: { id: userId },
              data: { plan: entitled ? plan : await planAfterSubscriptionEnds(userId) },
            }),
          ]);
        }
        break;
      }

      case 'customer.subscription.updated':
      case 'customer.subscription.pending_update_applied': {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const payload = event.data.object as any;
        const existingSub = await prisma.subscription.findUnique({
          where: { stripeSubscriptionId: payload.id },
        });
        // Apply Stripe's CURRENT state, not the event snapshot. Stripe does not
        // order deliveries, so an older snapshot (e.g. quantity 2 after a later
        // change to 3, or 'active' after cancellation) must never win. Only our
        // own subscriptions are fetched; other products' events stay a no-op.
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const sub: any = existingSub
          ? await stripe.subscriptions.retrieve(payload.id, { expand: ['items.data.price.product'] })
          : payload;
        // Stripe does not guarantee delivery order. A cancelled subscription can
        // never become active again, so an 'active'/'past_due' update arriving
        // after .deleted is stale: applying it re-granted the paid plan and
        // blocked the user from re-subscribing (create-checkout 409s on it).
        const staleAfterCancel = existingSub?.status === 'canceled' && sub.status !== 'canceled';
        if (staleAfterCancel) {
          console.info(`[Stripe Webhook] Ignoring stale ${event.type} (${event.id}) for cancelled ${sub.id}`);
        }
        if (existingSub && !staleAfterCancel) {
          const item = sub.items.data[0];
          // Period fields live on the subscription ITEM in this API version;
          // reading sub.current_period_* yields undefined → Invalid Date.
          const periodStart = item?.current_period_start ?? nowSecs();
          const periodEnd = item?.current_period_end ?? nowSecs() + 30 * 24 * 3600;
          await prisma.subscription.update({
            where: { stripeSubscriptionId: sub.id },
            data: {
              status: sub.status,
              currentPeriodStart: new Date(periodStart * 1000),
              currentPeriodEnd: new Date(periodEnd * 1000),
              cancelAtPeriodEnd: sub.cancel_at_period_end || false,
              stripePriceId: item?.price?.id || existingSub.stripePriceId,
              quantity: item?.quantity ?? existingSub.quantity,
            },
          });
          if (ENTITLED_SUBSCRIPTION_STATUSES.has(sub.status)) {
            // Re-derive the tier from the (possibly changed) price so a plan
            // switch in the Customer Portal actually updates entitlements.
            const plan = await deriveQualcanvasPlan(stripe, item?.price);
            if (plan) {
              await prisma.user.update({ where: { id: existingSub.userId }, data: { plan } });
            }
          } else {
            await prisma.user.update({
              where: { id: existingSub.userId },
              data: { plan: await planAfterSubscriptionEnds(existingSub.userId) },
            });
          }
        }
        break;
      }

      case 'customer.subscription.deleted': {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const sub = event.data.object as any;
        const subRow = await prisma.subscription.findUnique({
          where: { stripeSubscriptionId: sub.id },
          include: { user: true },
        });
        if (subRow) {
          const fallbackPlan = await planAfterSubscriptionEnds(subRow.userId);
          await prisma.$transaction([
            prisma.subscription.update({
              where: { stripeSubscriptionId: sub.id },
              data: { status: 'canceled' },
            }),
            prisma.user.update({
              where: { id: subRow.userId },
              data: { plan: fallbackPlan },
            }),
          ]);
        }
        break;
      }

      case 'invoice.payment_succeeded': {
        // Recurring renewal succeeded — Stripe doesn't fire customer.subscription.updated
        // on routine renewals (only on plan changes), so without this handler the
        // Subscription.currentPeriodEnd would stay stuck at the original signup
        // date. Refresh from Stripe so UI showing "renews on X" is accurate, and
        // restore the paid tier (e.g. after recovering from a past_due dunning).
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const invoice = event.data.object as any;
        const subscriptionId = invoiceSubscriptionId(invoice);
        if (subscriptionId) {
          const subRow = await prisma.subscription.findUnique({
            where: { stripeSubscriptionId: subscriptionId },
          });
          if (subRow) {
            const sub = await stripe.subscriptions.retrieve(subscriptionId, {
              expand: ['items.data.price.product'],
            });
            const item = sub.items.data[0];
            if (item) {
              await prisma.subscription.update({
                where: { stripeSubscriptionId: subscriptionId },
                data: {
                  status: sub.status,
                  currentPeriodStart: new Date(item.current_period_start * 1000),
                  currentPeriodEnd: new Date(item.current_period_end * 1000),
                  quantity: item.quantity ?? subRow.quantity,
                },
              });
              if (ENTITLED_SUBSCRIPTION_STATUSES.has(sub.status)) {
                const plan = await deriveQualcanvasPlan(stripe, item.price);
                if (plan) {
                  await prisma.user.update({ where: { id: subRow.userId }, data: { plan } });
                }
              }
            }
          }
        }
        break;
      }

      case 'invoice.payment_failed': {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const invoice = event.data.object as any;
        const subscriptionId = invoiceSubscriptionId(invoice);
        if (subscriptionId) {
          const failedSub = await prisma.subscription.findUnique({
            where: { stripeSubscriptionId: subscriptionId },
          });
          if (failedSub) {
            // Mark past_due but DO NOT demote the plan. Stripe Smart Retries
            // usually recover the payment within days (an expired card, a
            // temporary decline); demoting on the first failure stripped paying
            // users of access with no restore path. Final cancellation is
            // handled by customer.subscription.deleted.
            await prisma.subscription.update({
              where: { stripeSubscriptionId: subscriptionId },
              data: { status: 'past_due' },
            });
          }
        }
        break;
      }
    }

    // Record only after successful handling. The unique event id also makes
    // concurrent successful deliveries converge safely.
    try {
      await prisma.webhookEvent.create({ data: { id: event.id, type: event.type } });
    } catch (recordError) {
      const code = (recordError as { code?: string }).code;
      if (code !== 'P2002') throw recordError;
    }
    console.log(`[Stripe Webhook] Processed: ${event.type} (${event.id})`);
    return res.json({ received: true });
  } catch (err) {
    // A non-2xx response tells Stripe to retry transient failures. Because the
    // event was not persisted above, the next delivery will be processed.
    const message = err instanceof Error ? err.message : 'Unknown error';
    const stack = err instanceof Error ? err.stack : undefined;
    console.error(`[Stripe Webhook] FAILED ${event.type} (${event.id}) — ${message}`, stack);
    return res.status(500).json({ received: false, processed: false, error: 'Webhook processing failed' });
  }
}
