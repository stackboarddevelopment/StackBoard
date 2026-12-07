import {
  confirmSupportDonationPayment,
  createSupportDonationIntent,
  SupportDonationError,
} from '../services/support.service.js';
import { getValidatedCurrentUser } from '../middlewares/auth.middleware.js';
import { logger } from '../utils/logger.js';
import type { Request, Response } from 'express';
import { sendError, sendSuccess } from '../utils/response.util.js';

async function createSupportIntentHandler(req: Request, res: Response): Promise<void> {
  try {
    const user = await getValidatedCurrentUser(req, res);
    const rawAmountCents = Number(req.body?.amountCents);
    if (!Number.isInteger(rawAmountCents)) {
      sendError(res, 'Donation amount must be a whole number of cents.', 400, { code: 'INVALID_AMOUNT' });
      return;
    }

    const result = await createSupportDonationIntent({
      amountCents: rawAmountCents,
      donorEmail: user?.email || null,
      donorName: user?.username || null,
      userId: user?.id || null,
    });

    res.setHeader('Cache-Control', 'no-store, private');
    sendSuccess(res, result);
  } catch (error: any) {
    if (error instanceof SupportDonationError) {
      sendError(res, error.message, error.statusCode, { code: error.code });
      return;
    }
    logger.app.error('[Support] Error creating donation payment intent:', error);
    sendError(res, 'Failed to initialize payment gateway. Please try again later.', 500, {
      code: 'SUPPORT_INTENT_ERROR',
    });
  }
}

async function confirmSupportPaymentHandler(req: Request, res: Response): Promise<void> {
  try {
    const { paymentIntentId } = req.body || {};
    if (!paymentIntentId || typeof paymentIntentId !== 'string') {
      sendError(res, 'PaymentIntent ID is required.', 400, { code: 'MISSING_PAYMENT_INTENT' });
      return;
    }

    const result = await confirmSupportDonationPayment(paymentIntentId.trim());
    res.setHeader('Cache-Control', 'no-store, private');
    sendSuccess(res, result);
  } catch (error: any) {
    if (error instanceof SupportDonationError) {
      sendError(res, error.message, error.statusCode, { code: error.code });
      return;
    }
    if (error?.code === 'resource_missing' || error?.statusCode === 404) {
      sendError(res, 'Payment reference was not found.', 404, { code: 'PAYMENT_NOT_FOUND' });
      return;
    }
    logger.app.error('[Support] Error confirming donation payment:', error);
    sendError(res, 'Failed to confirm donation payment. Please try again later.', 500, {
      code: 'SUPPORT_CONFIRM_ERROR',
    });
  }
}

export {
  confirmSupportPaymentHandler,
  createSupportIntentHandler
};
