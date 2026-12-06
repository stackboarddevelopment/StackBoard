import { config } from '../config/env.config.js';
import { logger } from '../utils/logger.js';
import { processStripeWebhookEvent, verifyStripeWebhookEvent } from '../services/stripe-webhook.service.js';
import type { Request, Response } from 'express';
import { sendError, sendSuccess } from '../utils/response.util.js';
import type Stripe from 'stripe';

async function stripeWebhookHandler(req: Request, res: Response): Promise<void> {
  if (!config.stripe.webhookSecret) {
    logger.system.error('[StripeWebhook] STRIPE_WEBHOOK_SECRET is not configured');
    sendError(res, 'Stripe webhook endpoint is not configured.', 500, { code: 'WEBHOOK_NOT_CONFIGURED' });
    return;
  }

  const signature = req.headers['stripe-signature'];
  if (typeof signature !== 'string' || signature.trim().length === 0) {
    sendError(res, 'Missing Stripe signature header.', 400, { code: 'MISSING_STRIPE_SIGNATURE' });
    return;
  }

  if (!Buffer.isBuffer(req.body)) {
    sendError(res, 'Webhook payload must be a raw request body.', 400, { code: 'INVALID_RAW_BODY' });
    return;
  }

  let event: Stripe.Event;
  try {
    event = verifyStripeWebhookEvent(req.body, signature);
  } catch (err: any) {
    logger.system.warn(`[StripeWebhook] Signature verification failed: ${err?.message || 'Invalid signature'}`);
    sendError(res, 'Invalid Stripe webhook signature.', 400, { code: 'INVALID_STRIPE_SIGNATURE' });
    return;
  }

  try {
    const result = await processStripeWebhookEvent(event);
    sendSuccess(res, {
      duplicate: Boolean(result.duplicate),
      handled: result.handled,
      received: true,
      type: result.type,
    });
  } catch (err: any) {
    logger.system.error(`[StripeWebhook] Failed processing event ${event.id} (${event.type}):`, err);
    sendError(res, 'Webhook processing failed.', 500, { code: 'WEBHOOK_PROCESSING_FAILED' });
  }
}

export {
  stripeWebhookHandler
};
