import { config } from '../config/env.config.js';
import {
  getCanvasBinarySnapshot,
  getVisibleCanvasByUuid,
  listVisibleCanvases,
} from '../services/canvas.service.js';
import { logger } from '../utils/logger.js';
import type { Request, Response } from 'express';

async function listCanvasesHandler(_req: Request, res: Response): Promise<void> {
  try {
    const canvases = await listVisibleCanvases();
    res.json({
      canvases,
      ok: true,
    });
  } catch (error) {
    logger.app.error('[Canvas] Error listing canvases:', error);
    res.status(500).json({
      error: 'Failed to load canvases.',
      ok: false,
    });
  }
}

async function getCanvasByUuidHandler(req: Request, res: Response): Promise<void> {
  try {
    const uuid = String(req.params.uuid || '').trim();
    const canvas = await getVisibleCanvasByUuid(uuid);
    if (!canvas) {
      res.status(404).json({
        error: 'Canvas not found.',
        ok: false,
      });
      return;
    }

    res.json({
      canvas,
      ok: true,
      wsUrl: canvas.lifecycleState === 'ACTIVE' ? config.wsPublicUrl : '',
    });
  } catch (error) {
    logger.app.error('[Canvas] Error loading canvas by uuid:', error);
    res.status(500).json({
      error: 'Failed to load canvas.',
      ok: false,
    });
  }
}

async function getCanvasSnapshotHandler(req: Request, res: Response): Promise<void> {
  try {
    const uuid = String(req.params.uuid || '').trim();
    const result = await getCanvasBinarySnapshot(uuid);
    if ('error' in result) {
      res.status(result.status).json({
        error: result.error,
        ok: false,
      });
      return;
    }

    res.setHeader('Content-Type', 'application/octet-stream');
    res.setHeader(
      'Cache-Control',
      result.canvas.lifecycleState === 'ARCHIVED' ? 'public, max-age=31536000' : 'no-store'
    );
    res.send(result.buffer);
  } catch (error) {
    logger.app.error('[Canvas] Error serving canvas snapshot:', error);
    res.status(500).json({
      error: 'Failed to load canvas snapshot.',
      ok: false,
    });
  }
}

export {
  getCanvasByUuidHandler,
  getCanvasSnapshotHandler,
  listCanvasesHandler,
};
