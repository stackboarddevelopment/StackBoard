import {
  CanvasPlacementError,
  confirmCanvasPlacementPayment,
  findCanvasPlacementIdentifiersByPaymentIntent,
  handleCanvasPlacementDisputeClosedByPaymentIntent,
  handleCanvasPlacementDisputeCreatedByPaymentIntent,
  handleCanvasPlacementFailedOrCancelledByPaymentIntent,
  handleCanvasPlacementRefundByPaymentIntent,
} from './canvas.service.js';
import { config } from '../config/env.config.js';
import {
  confirmSubscriptionPayment,
  findSubscriptionUserIdByPaymentIntent,
  handleStripeInvoicePaid,
  handleStripeInvoicePaymentFailed,
  handleStripeSubscriptionStatusSync,
  handleSubscriptionDisputeByPaymentIntent,
  handleSubscriptionFailedOrCancelledByPaymentIntent,
  handleSubscriptionRefundByPaymentIntent,
} from './subscription.service.js';
import {
  confirmSupportDonationPayment,
  handleSupportDonationFailedOrCancelledByPaymentIntent,
  handleSupportDonationRefundByPaymentIntent,
} from './support.service.js';
import { getRedisClient } from '../config/redis.config.js';
import { logger } from '../utils/logger.js';
import Stripe from 'stripe';

const WEBHOOK_DEDUP_TTL_SECONDS = 86400;

const stripe = new Stripe(config.stripe.secretKey || '', {
  apiVersion: '2025-02-24.acacia' as any,
});

function verifyStripeWebhookEvent(rawBody: Buffer, signature: string): Stripe.Event {
  if (!config.stripe.webhookSecret) {
    const err: any = new Error('Stripe webhook secret is not configured.');
    err.code = 'WEBHOOK_SECRET_MISSING';
    throw err;
  }

  return stripe.webhooks.constructEvent(rawBody, signature, config.stripe.webhookSecret);
}

async function isWebhookEventAlreadyProcessed(eventId: string): Promise<boolean> {
  try {
    const redis = getRedisClient();
    const existing = await redis.get(`stripe:webhook:event:${eventId}`);
    return Boolean(existing);
  } catch {
    return false;
  }
}

async function markWebhookEventProcessed(eventId: string): Promise<void> {
  try {
    const redis = getRedisClient();
    await redis.set(`stripe:webhook:event:${eventId}`, '1', 'EX', WEBHOOK_DEDUP_TTL_SECONDS);
  } catch {}
}

async function handlePaymentIntentSucceeded(intent: Stripe.PaymentIntent): Promise<boolean> {
  const metadataType = intent.metadata?.type || '';
  if (metadataType === 'support_donation') {
    await confirmSupportDonationPayment(intent.id, intent);
    logger.app.info(`[StripeWebhook] Confirmed support donation via PaymentIntent ${intent.id}`);
    return true;
  }

  const dbCanvasRef = await findCanvasPlacementIdentifiersByPaymentIntent(intent.id);

  if (metadataType === 'canvas_placement' || dbCanvasRef !== null) {
    const canvasUuid = intent.metadata?.canvasUuid || dbCanvasRef?.canvasUuid || '';
    const placementUuid = intent.metadata?.placementUuid || dbCanvasRef?.placementUuid || '';
    const userId = Number(intent.metadata?.userId || dbCanvasRef?.userId || 0);

    if (!canvasUuid || !placementUuid || !Number.isInteger(userId) || userId <= 0) {
      logger.system.warn(`[StripeWebhook] Missing canvas placement identifiers for PaymentIntent ${intent.id}`);
      return false;
    }

    try {
      await confirmCanvasPlacementPayment({
        canvasUuid,
        paymentIntentId: intent.id,
        placementUuid,
        userId,
        verifiedIntent: intent,
      });
      logger.app.info(`[StripeWebhook] Confirmed canvas placement ${placementUuid} via PaymentIntent ${intent.id}`);
      return true;
    } catch (err: any) {
      if (err instanceof CanvasPlacementError && (err.code === 'PIXEL_OVERLAP_REFUNDED' || err.statusCode < 500)) {
        logger.app.warn(`[StripeWebhook] Canvas placement ${placementUuid} finalized with non-retryable status (${err.code}): ${err.message}`);
        return true;
      }
      throw err;
    }
  }

  const dbSubUserId = await findSubscriptionUserIdByPaymentIntent(intent.id);
  const subUserId = Number(intent.metadata?.userId || dbSubUserId || 0);

  if (Number.isInteger(subUserId) && subUserId > 0 && (intent.metadata?.planId || dbSubUserId !== null)) {
    await confirmSubscriptionPayment(subUserId, intent.id, intent);
    logger.app.info(`[StripeWebhook] Confirmed subscription for user ${subUserId} via PaymentIntent ${intent.id}`);
    return true;
  }

  logger.system.warn(`[StripeWebhook] No matching canvas placement or subscription found for PaymentIntent ${intent.id}`);
  return false;
}

async function handlePaymentIntentFailedOrCancelled(
  intent: Stripe.PaymentIntent,
  nextStatus: 'cancelled' | 'failed'
): Promise<boolean> {
  const [canvasHandled, subHandled, supportHandled] = await Promise.all([
    handleCanvasPlacementFailedOrCancelledByPaymentIntent(intent.id, nextStatus),
    handleSubscriptionFailedOrCancelledByPaymentIntent(intent.id, nextStatus),
    handleSupportDonationFailedOrCancelledByPaymentIntent(intent.id, nextStatus),
  ]);

  if (canvasHandled || subHandled || supportHandled) {
    logger.app.info(`[StripeWebhook] Marked ${nextStatus} for PaymentIntent ${intent.id}`);
    return true;
  }

  return false;
}

async function handleChargeRefunded(charge: Stripe.Charge): Promise<boolean> {
  const paymentIntentId = typeof charge.payment_intent === 'string'
    ? charge.payment_intent
    : charge.payment_intent?.id || '';

  if (!paymentIntentId) {
    logger.system.warn(`[StripeWebhook] Refunded charge ${charge.id} has no associated PaymentIntent`);
    return false;
  }

  const isFullRefund = Boolean(charge.refunded || (charge.amount > 0 && charge.amount_refunded >= charge.amount));
  const [canvasHandled, subHandled, supportHandled] = await Promise.all([
    handleCanvasPlacementRefundByPaymentIntent(paymentIntentId, isFullRefund),
    handleSubscriptionRefundByPaymentIntent(paymentIntentId, isFullRefund),
    handleSupportDonationRefundByPaymentIntent(paymentIntentId),
  ]);

  if (canvasHandled || subHandled || supportHandled) {
    logger.app.info(`[StripeWebhook] Processed ${isFullRefund ? 'full' : 'partial'} refund for PaymentIntent ${paymentIntentId}`);
    return true;
  }

  logger.system.warn(`[StripeWebhook] Refunded PaymentIntent ${paymentIntentId} matched no local record`);
  return false;
}

async function acquireWebhookProcessingLock(eventId: string): Promise<boolean> {
  try {
    const redis = getRedisClient();
    const res = await redis.set(`stripe:webhook:lock:${eventId}`, '1', 'EX', 120, 'NX');
    return res === 'OK';
  } catch {
    return true;
  }
}

async function releaseWebhookProcessingLock(eventId: string): Promise<void> {
  try {
    const redis = getRedisClient();
    await redis.del(`stripe:webhook:lock:${eventId}`);
  } catch {}
}

async function resolveDisputePaymentIntentId(dispute: Stripe.Dispute): Promise<string> {
  const directPi = typeof dispute.payment_intent === 'string'
    ? dispute.payment_intent
    : dispute.payment_intent?.id || '';
  if (directPi) {
    return directPi;
  }

  const chargeId = typeof dispute.charge === 'string'
    ? dispute.charge
    : dispute.charge?.id || '';
  if (!chargeId) {
    return '';
  }

  try {
    const charge = await stripe.charges.retrieve(chargeId);
    return typeof charge.payment_intent === 'string'
      ? charge.payment_intent
      : charge.payment_intent?.id || '';
  } catch {
    return '';
  }
}

function extractInvoiceDetails(invoice: Stripe.Invoice): {
  amountPaidCents: number;
  currency: string;
  customerId: string;
  isRenewal: boolean;
  paymentIntentId: string;
  periodEndUnix: number;
  subscriptionId: string;
} {
  const rawInvoice = invoice as any;
  const subRef = rawInvoice.subscription ?? rawInvoice.parent?.subscription_details?.subscription;
  const subscriptionId = typeof subRef === 'string' ? subRef : (subRef?.id || '');
  const customerId = typeof invoice.customer === 'string' ? invoice.customer : (invoice.customer?.id || '');
  const piRef = rawInvoice.payment_intent ?? rawInvoice.payments?.data?.[0]?.payment?.payment_intent;
  const paymentIntentId = typeof piRef === 'string' ? piRef : (piRef?.id || '');
  const periodEndUnix = Number(invoice.lines?.data?.[0]?.period?.end || 0);

  return {
    amountPaidCents: Number(invoice.amount_paid || 0),
    currency: String(invoice.currency || 'usd').toUpperCase(),
    customerId,
    isRenewal: rawInvoice.billing_reason === 'subscription_cycle',
    paymentIntentId,
    periodEndUnix,
    subscriptionId,
  };
}

async function handleDisputeCreated(dispute: Stripe.Dispute): Promise<boolean> {
  const paymentIntentId = await resolveDisputePaymentIntentId(dispute);
  if (!paymentIntentId) {
    logger.system.warn(`[StripeWebhook] Dispute ${dispute.id} has no associated PaymentIntent`);
    return false;
  }

  const [canvasHandled, subHandled] = await Promise.all([
    handleCanvasPlacementDisputeCreatedByPaymentIntent(paymentIntentId, dispute.reason),
    handleSubscriptionDisputeByPaymentIntent(paymentIntentId, 'opened'),
  ]);

  if (canvasHandled || subHandled) {
    logger.app.warn(`[StripeWebhook] Dispute ${dispute.id} opened for PaymentIntent ${paymentIntentId}`);
    return true;
  }

  logger.system.warn(`[StripeWebhook] Disputed PaymentIntent ${paymentIntentId} matched no local record`);
  return false;
}

async function handleDisputeClosed(dispute: Stripe.Dispute): Promise<boolean> {
  const paymentIntentId = await resolveDisputePaymentIntentId(dispute);
  if (!paymentIntentId) {
    logger.system.warn(`[StripeWebhook] Closed dispute ${dispute.id} has no associated PaymentIntent`);
    return false;
  }

  let outcome: 'lost' | 'won' | null = null;
  if (dispute.status === 'lost') {
    outcome = 'lost';
  } else if (dispute.status === 'won' || dispute.status === 'warning_closed') {
    outcome = 'won';
  }

  if (!outcome) {
    return false;
  }

  const [canvasHandled, subHandled] = await Promise.all([
    handleCanvasPlacementDisputeClosedByPaymentIntent(paymentIntentId, outcome),
    handleSubscriptionDisputeByPaymentIntent(paymentIntentId, outcome),
  ]);

  if (canvasHandled || subHandled) {
    logger.app.info(`[StripeWebhook] Dispute ${dispute.id} closed as ${outcome} for PaymentIntent ${paymentIntentId}`);
    return true;
  }

  return false;
}

async function processStripeWebhookEvent(
  event: Stripe.Event
): Promise<{ duplicate?: boolean; handled: boolean; type: string }> {
  if (await isWebhookEventAlreadyProcessed(event.id)) {
    return {
      duplicate: true,
      handled: true,
      type: event.type,
    };
  }

  const lockAcquired = await acquireWebhookProcessingLock(event.id);
  if (!lockAcquired) {
    return {
      duplicate: true,
      handled: true,
      type: event.type,
    };
  }

  let handled = false;

  try {
    if (await isWebhookEventAlreadyProcessed(event.id)) {
      return {
        duplicate: true,
        handled: true,
        type: event.type,
      };
    }

    switch (event.type) {
      case 'payment_intent.succeeded': {
        handled = await handlePaymentIntentSucceeded(event.data.object as Stripe.PaymentIntent);
        break;
      }
      case 'payment_intent.payment_failed': {
        handled = await handlePaymentIntentFailedOrCancelled(event.data.object as Stripe.PaymentIntent, 'failed');
        break;
      }
      case 'payment_intent.canceled': {
        handled = await handlePaymentIntentFailedOrCancelled(event.data.object as Stripe.PaymentIntent, 'cancelled');
        break;
      }
      case 'charge.refunded': {
        handled = await handleChargeRefunded(event.data.object as Stripe.Charge);
        break;
      }
      case 'charge.dispute.created': {
        handled = await handleDisputeCreated(event.data.object as Stripe.Dispute);
        break;
      }
      case 'charge.dispute.closed': {
        handled = await handleDisputeClosed(event.data.object as Stripe.Dispute);
        break;
      }
      case 'invoice.payment_failed': {
        const inv = extractInvoiceDetails(event.data.object as Stripe.Invoice);
        handled = await handleStripeInvoicePaymentFailed({
          customerId: inv.customerId,
          subscriptionId: inv.subscriptionId,
        });
        break;
      }
      case 'invoice.paid': {
        const inv = extractInvoiceDetails(event.data.object as Stripe.Invoice);
        handled = await handleStripeInvoicePaid(inv);
        break;
      }
      case 'customer.subscription.updated':
      case 'customer.subscription.deleted': {
        handled = await handleStripeSubscriptionStatusSync(event.data.object as Stripe.Subscription);
        break;
      }
      default: {
        logger.system.info(`[StripeWebhook] Ignored unhandled event type: ${event.type}`);
        handled = false;
        break;
      }
    }

    await markWebhookEventProcessed(event.id);
  } finally {
    await releaseWebhookProcessingLock(event.id);
  }

  return {
    handled,
    type: event.type,
  };
}

export {
  processStripeWebhookEvent,
  verifyStripeWebhookEvent
};
