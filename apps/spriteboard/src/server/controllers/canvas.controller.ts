import { FileSanitizationError } from '../utils/sanitizer.util.js';
import { getActiveCanvas, getPixelInfo } from '../services/canvas.service.js';
import { getValidatedCurrentUser } from '../middlewares/auth.middleware.js';
import { logger } from '../utils/logger.js';
import type { Request, Response } from 'express';
import { StampError, applyImageStamp, getStampConfigForUser } from '../services/stamp.service.js';
import { updateActiveAccountInSession } from '../services/auth.service.js';

async function getActiveCanvasHandler(req: Request, res: Response): Promise<void> {
  try {
    const user = await getValidatedCurrentUser(req);
    const data = await getActiveCanvas(user?.id);
    res.status(200).json({
      activeShields: data.activeShields,
      canvas: data.canvas,
      chunkSize: data.chunkSize,
      gadgets: data.gadgets,
      ok: true,
      unlockedItems: data.unlockedItems,
      wsUrl: data.wsUrl,
    });
  } catch (error) {
    logger.app.error('[Canvas] Failed to load active canvas:', error);
    res.status(500).json({ error: 'Failed to load active canvas.', ok: false });
  }
}

async function getStampConfigHandler(req: Request, res: Response): Promise<void> {
  try {
    const user = await getValidatedCurrentUser(req);
    const data = await getStampConfigForUser(user?.id);
    res.status(200).json({
      ...data,
      ok: true,
    });
  } catch (error) {
    logger.app.error('[Stamp] Failed to load stamp config:', error);
    res.status(500).json({ code: 'INTERNAL_ERROR', error: 'Failed to load stamp config.', ok: false });
  }
}

async function applyImageStampHandler(req: Request, res: Response): Promise<void> {
  try {
    const user = await getValidatedCurrentUser(req, res);
    if (!user) {
      res.status(401).json({ code: 'UNAUTHORIZED', error: 'Authentication required.', ok: false });
      return;
    }

    const file = req.file;
    if (!file || !file.buffer || file.buffer.length === 0) {
      res.status(400).json({ code: 'NO_FILE', error: 'Please attach an image file.', ok: false });
      return;
    }

    const x = Number(req.body?.x);
    const y = Number(req.body?.y);
    const width = Number(req.body?.width);
    const height = Number(req.body?.height);
    const pixelsBase64 = typeof req.body?.pixelsBase64 === 'string' ? req.body.pixelsBase64 : '';

    const result = await applyImageStamp({
      fileBuffer: file.buffer,
      height,
      originalName: file.originalname || 'stamp.png',
      pixelsBase64,
      userId: user.id,
      username: user.username,
      width,
      x,
      y,
    });

    updateActiveAccountInSession(res, req, {
      coins_balance: result.coinsBalance,
    });

    res.status(201).json({
      ...result,
      coins_balance: result.coinsBalance,
      ok: true,
    });
  } catch (error) {
    if (error instanceof FileSanitizationError) {
      res.status(400).json({
        code: error.code,
        error: error.message,
        ok: false,
      });
      return;
    }
    if (error instanceof StampError) {
      res.status(error.statusCode).json({
        code: error.code,
        error: error.message,
        ...(typeof error.retryAfterSeconds === 'number'
          ? { retryAfterSeconds: error.retryAfterSeconds }
          : {}),
        ok: false,
      });
      return;
    }
    logger.app.error('[Stamp] Failed to apply image stamp:', error);
    res.status(500).json({
      code: 'INTERNAL_ERROR',
      error: 'Unexpected failure applying image stamp.',
      ok: false,
    });
  }
}

async function getPixelInfoHandler(req: Request, res: Response): Promise<void> {
  const x = Number(req.query.x);
  const y = Number(req.query.y);

  if (
    !Number.isInteger(x) ||
    !Number.isInteger(y) ||
    Math.abs(x) > 1_000_000 ||
    Math.abs(y) > 1_000_000
  ) {
    res.status(400).json({ code: 'INVALID_COORDS', error: 'Invalid pixel coordinates.', ok: false });
    return;
  }

  try {
    const result = await getPixelInfo(x, y);
    res.status(200).json({
      ...result,
      ok: true,
    });
  } catch (error) {
    logger.app.error('[Canvas] Failed to load pixel info:', error);
    res.status(500).json({ code: 'INTERNAL_ERROR', error: 'Failed to load pixel information.', ok: false });
  }
}

export {
  applyImageStampHandler,
  getActiveCanvasHandler,
  getPixelInfoHandler,
  getStampConfigHandler,
};
