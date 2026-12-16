import { config } from '../config/env.config.js';
import {
  confirmPixelPayment,
  createPixelPaymentIntent,
  getActiveCanvas,
  listCanvasPixels,
  PixelServiceError,
} from '../services/canvas.service.js';
import {
  getCanvasSnapshotByUuid,
  getSnapshotDataBuffer,
  getSnapshotImageBuffer,
  listCanvasSnapshots,
} from '../services/snapshot.service.js';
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

async function listSnapshotsHandler(_req: Request, res: Response): Promise<void> {
  try {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
    const snapshots = await listCanvasSnapshots();
    sendSuccess(res, { snapshots });
  } catch (error) {
    handlePixelError(res, error, 'Failed to load canvas snapshots.');
  }
}

async function getSnapshotHandler(req: Request, res: Response): Promise<void> {
  try {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
    const snapshot = await getCanvasSnapshotByUuid(String(req.params.uuid || ''));
    if (!snapshot) {
      sendError(res, 'Snapshot not found.', 404, { code: 'SNAPSHOT_NOT_FOUND' });
      return;
    }
    sendSuccess(res, { snapshot });
  } catch (error) {
    handlePixelError(res, error, 'Failed to load snapshot.');
  }
}

async function getSnapshotImageHandler(req: Request, res: Response): Promise<void> {
  try {
    const buffer = await getSnapshotImageBuffer(String(req.params.uuid || ''));
    if (!buffer) {
      sendError(res, 'Snapshot image not found.', 404, { code: 'SNAPSHOT_IMAGE_NOT_FOUND' });
      return;
    }
    res.setHeader('Content-Type', 'image/png');
    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    res.send(buffer);
  } catch (error) {
    handlePixelError(res, error, 'Failed to load snapshot image.');
  }
}

async function getSnapshotDataHandler(req: Request, res: Response): Promise<void> {
  try {
    const buffer = await getSnapshotDataBuffer(String(req.params.uuid || ''));
    if (!buffer) {
      sendError(res, 'Snapshot data not found.', 404, { code: 'SNAPSHOT_DATA_NOT_FOUND' });
      return;
    }
    res.setHeader('Content-Type', 'application/x-ndjson; charset=utf-8');
    res.setHeader('Content-Encoding', 'gzip');
    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    res.send(buffer);
  } catch (error) {
    handlePixelError(res, error, 'Failed to load snapshot data.');
  }
}

export {
  confirmPixelPaymentHandler,
  createPixelPaymentIntentHandler,
  getActiveCanvasHandler,
  getSnapshotDataHandler,
  getSnapshotHandler,
  getSnapshotImageHandler,
  listSnapshotsHandler
};
