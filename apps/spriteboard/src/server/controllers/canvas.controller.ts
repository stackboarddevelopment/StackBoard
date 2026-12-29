import { config } from '../config/env.config.js';
import { getActiveCanvas } from '../services/canvas.service.js';
import {
  getCanvasPixels,
  getUserCooldownRemainingMs,
  PixelPlacementError,
  placePixelsOnCanvas,
} from '../services/canvas-storage.service.js';
import { getValidatedCurrentUser } from '../middlewares/auth.middleware.js';
import { logger } from '../utils/logger.js';
import type { Request, Response } from 'express';

async function getActiveCanvasHandler(_req: Request, res: Response): Promise<void> {
  try {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    const canvas = await getActiveCanvas();
    res.status(200).json({
      canvas,
      ok: true,
    });
  } catch (error) {
    logger.app.error('[SpriteBoardCanvas] Error loading active canvas:', error);
    res.status(500).json({ error: 'Unable to load active canvas.', ok: false });
  }
}

async function getActiveCanvasStateHandler(req: Request, res: Response): Promise<void> {
  try {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    const canvas = await getActiveCanvas();
    if (!canvas) {
      res.status(200).json({
        canvas: null,
        cooldownRemainingMs: 0,
        ok: true,
        pixels: [],
        wsUrl: config.wsUrl,
      });
      return;
    }

    const user = await getValidatedCurrentUser(req);
    const [pixels, cooldownRemainingMs] = await Promise.all([
      getCanvasPixels(canvas),
      user ? getUserCooldownRemainingMs(canvas.uuid, user.id) : Promise.resolve(0),
    ]);

    res.status(200).json({
      canvas,
      cooldownRemainingMs,
      ok: true,
      pixels,
      wsUrl: config.wsUrl,
    });
  } catch (error) {
    logger.app.error('[SpriteBoardCanvas] Error loading active canvas state:', error);
    res.status(500).json({ error: 'Unable to load active canvas state.', ok: false });
  }
}

async function placeActiveCanvasPixelsHandler(req: Request, res: Response): Promise<void> {
  try {
    const user = await getValidatedCurrentUser(req, res);
    if (!user || typeof user.id !== 'number') {
      res.status(401).json({ error: 'Authentication required to place pixels.', ok: false });
      return;
    }

    const canvas = await getActiveCanvas();
    if (!canvas) {
      res.status(404).json({ error: 'No active canvas available.', ok: false });
      return;
    }

    const requestedUuid = typeof req.body?.canvasUuid === 'string' ? req.body.canvasUuid.trim().toLowerCase() : '';
    if (requestedUuid && requestedUuid !== canvas.uuid.toLowerCase()) {
      res.status(409).json({ error: 'Active canvas has changed. Please reload.', ok: false });
      return;
    }

    const result = await placePixelsOnCanvas(canvas, user.id, req.body?.pixels);
    res.status(200).json({
      canvasUuid: canvas.uuid,
      cooldownRemainingMs: result.cooldownRemainingMs,
      ok: true,
      placed: result.placed,
    });
  } catch (error) {
    if (error instanceof PixelPlacementError) {
      res.status(error.statusCode).json({
        cooldownRemainingMs: error.cooldownRemainingMs,
        error: error.message,
        ok: false,
      });
      return;
    }
    logger.app.error('[SpriteBoardCanvas] Error placing pixels:', error);
    res.status(500).json({ error: 'Unable to place pixels right now.', ok: false });
  }
}

export {
  getActiveCanvasHandler,
  getActiveCanvasStateHandler,
  placeActiveCanvasPixelsHandler
};
