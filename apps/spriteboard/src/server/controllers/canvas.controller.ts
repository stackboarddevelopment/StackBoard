import { config } from '../config/env.config.js';
import {
  confirmPixelPayment,
  createPixelPaymentIntent,
  getActiveCanvas,
  listCanvasPixels,
  PixelServiceError,
} from '../services/canvas.service.js';
import { getValidatedCurrentUser } from '../middlewares/auth.middleware.js';
import { logger } from '../utils/logger.js';
import type { Request, Response } from 'express';
import { sendError, sendSuccess } from '../utils/response.util.js';

function handlePixelError(res: Response, error: unknown, fallbackMessage: string): void {
  if (error instanceof PixelServiceError) {
    sendError(res, error.message, error.statusCode, { code: error.code });
    return;
  }
  logger.system.error('[Canvas] Unexpected pixel error:', error);
  sendError(res, fallbackMessage, 500);
}

async function getActiveCanvasHandler(_req: Request, res: Response): Promise<void> {
  try {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
    const canvas = await getActiveCanvas();
    const pixels = canvas ? await listCanvasPixels(canvas.id) : [];
    sendSuccess(res, {
      canvas,
      pixels,
      publishableKey: config.stripe.publishableKey,
      wsUrl: config.wsUrl,
    });
  } catch (error) {
    handlePixelError(res, error, 'Failed to load active canvas.');
  }
}

async function createPixelPaymentIntentHandler(req: Request, res: Response): Promise<void> {
  try {
    const user = await getValidatedCurrentUser(req, res);
    const { authorName, canvasId, country, isAnonymous, message, title, x, y } = req.body || {};
    const resolvedAuthorName = Boolean(isAnonymous)
      ? null
      : (String(authorName ?? '').trim() || user?.username || '');

    const result = await createPixelPaymentIntent({
      authorName: resolvedAuthorName,
      canvasId,
      country,
      isAnonymous: Boolean(isAnonymous),
      message,
      title,
      userEmail: user?.email || null,
      userId: user?.id ?? null,
      x,
      y,
    });

    sendSuccess(res, result);
  } catch (error) {
    handlePixelError(res, error, 'Failed to initialize pixel payment.');
  }
}

async function confirmPixelPaymentHandler(req: Request, res: Response): Promise<void> {
  try {
    const { paymentIntentId } = req.body || {};
    if (!paymentIntentId || typeof paymentIntentId !== 'string') {
      sendError(res, 'PaymentIntent ID is required.', 400, { code: 'INVALID_PAYMENT_INTENT' });
      return;
    }

    const pixel = await confirmPixelPayment(paymentIntentId);
    sendSuccess(res, { pixel });
  } catch (error) {
    handlePixelError(res, error, 'Failed to confirm pixel payment.');
  }
}

export {
  confirmPixelPaymentHandler,
  createPixelPaymentIntentHandler,
  getActiveCanvasHandler
};
