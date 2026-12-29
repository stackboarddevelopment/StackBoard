import {
  activateCanvas,
  CanvasValidationError,
  createCanvas,
  deleteCanvas,
  listCanvases,
  updateCanvas,
} from '../services/spriteboard-canvas.service.js';
import { logger } from '../utils/logger.js';
import type { Request, Response } from 'express';

function handleCanvasError(res: Response, error: unknown, context: string): void {
  if (error instanceof CanvasValidationError) {
    res.status(error.statusCode).json({ error: error.message, ok: false });
    return;
  }
  logger.app.error(`[SpriteBoardCanvases] Error in ${context}:`, error);
  res.status(500).json({ error: 'Unable to process canvas request.', ok: false });
}

async function listCanvasesHandler(_req: Request, res: Response): Promise<void> {
  try {
    const data = await listCanvases();
    res.status(200).json({
      canvases: data.canvases,
      maxCanvases: data.maxCanvases,
      ok: true,
    });
  } catch (error) {
    handleCanvasError(res, error, 'listCanvasesHandler');
  }
}

async function createCanvasHandler(req: Request, res: Response): Promise<void> {
  try {
    const canvas = await createCanvas(req.body || {});
    res.status(201).json({
      canvas,
      message: 'Canvas created successfully.',
      ok: true,
    });
  } catch (error) {
    handleCanvasError(res, error, 'createCanvasHandler');
  }
}

async function updateCanvasHandler(req: Request, res: Response): Promise<void> {
  try {
    const canvas = await updateCanvas(String(req.params.uuid || ''), req.body || {});
    res.status(200).json({
      canvas,
      message: 'Canvas updated successfully.',
      ok: true,
    });
  } catch (error) {
    handleCanvasError(res, error, 'updateCanvasHandler');
  }
}

async function activateCanvasHandler(req: Request, res: Response): Promise<void> {
  try {
    const canvas = await activateCanvas(String(req.params.uuid || ''));
    res.status(200).json({
      canvas,
      message: 'Canvas activated successfully.',
      ok: true,
    });
  } catch (error) {
    handleCanvasError(res, error, 'activateCanvasHandler');
  }
}

async function deleteCanvasHandler(req: Request, res: Response): Promise<void> {
  try {
    await deleteCanvas(String(req.params.uuid || ''));
    res.status(200).json({
      message: 'Canvas deleted successfully.',
      ok: true,
    });
  } catch (error) {
    handleCanvasError(res, error, 'deleteCanvasHandler');
  }
}

export {
  activateCanvasHandler,
  createCanvasHandler,
  deleteCanvasHandler,
  listCanvasesHandler,
  updateCanvasHandler
};
