import type { ValidatedAdminSession } from '../middlewares/auth.middleware.js';
import {
  CanvasServiceError,
  createAdminCanvas,
  deleteAdminCanvas,
  deleteAdminCanvasThumbnail,
  getAdminCanvasByUuid,
  listAdminCanvases,
  updateAdminCanvas,
  uploadAdminCanvasThumbnail,
} from '../services/spriteboard-canvas.service.js';
import type { Request, Response } from 'express';

function handleControllerError(res: Response, err: unknown): void {
  if (err instanceof CanvasServiceError) {
    res.status(err.statusCode).json({ error: err.message, ok: false });
    return;
  }
  const message = err instanceof Error ? err.message : 'Unexpected server error.';
  res.status(400).json({ error: message, ok: false });
}

async function listSpriteboardCanvasesHandler(_req: Request, res: Response): Promise<void> {
  try {
    const canvases = await listAdminCanvases();
    res.setHeader('Cache-Control', 'no-store');
    res.json({ canvases, ok: true });
  } catch (err) {
    handleControllerError(res, err);
  }
}

async function getSpriteboardCanvasHandler(req: Request, res: Response): Promise<void> {
  try {
    const canvas = await getAdminCanvasByUuid(String(req.params.uuid || ''));
    res.setHeader('Cache-Control', 'no-store');
    res.json({ canvas, ok: true });
  } catch (err) {
    handleControllerError(res, err);
  }
}

async function createSpriteboardCanvasHandler(req: Request, res: Response): Promise<void> {
  const session = (req as any).adminSession as ValidatedAdminSession;
  try {
    const canvas = await createAdminCanvas(req.body, session.user.id, req.ip);
    res.status(201).json({ canvas, ok: true });
  } catch (err) {
    handleControllerError(res, err);
  }
}

async function updateSpriteboardCanvasHandler(req: Request, res: Response): Promise<void> {
  const session = (req as any).adminSession as ValidatedAdminSession;
  try {
    const canvas = await updateAdminCanvas(
      String(req.params.uuid || ''),
      req.body,
      session.user.id,
      req.ip
    );
    res.json({ canvas, ok: true });
  } catch (err) {
    handleControllerError(res, err);
  }
}

async function deleteSpriteboardCanvasHandler(req: Request, res: Response): Promise<void> {
  const session = (req as any).adminSession as ValidatedAdminSession;
  try {
    await deleteAdminCanvas(String(req.params.uuid || ''), session.user.id, req.ip);
    res.json({ ok: true });
  } catch (err) {
    handleControllerError(res, err);
  }
}

async function uploadSpriteboardCanvasThumbnailHandler(req: Request, res: Response): Promise<void> {
  const session = (req as any).adminSession as ValidatedAdminSession;
  const file = req.file;
  if (!file || !file.buffer) {
    res.status(400).json({ error: 'Thumbnail image file is required.', ok: false });
    return;
  }
  try {
    const canvas = await uploadAdminCanvasThumbnail(
      String(req.params.uuid || ''),
      file.buffer,
      file.originalname || 'thumbnail.png',
      session.user.id,
      req.ip
    );
    res.json({ canvas, ok: true });
  } catch (err) {
    handleControllerError(res, err);
  }
}

async function deleteSpriteboardCanvasThumbnailHandler(req: Request, res: Response): Promise<void> {
  const session = (req as any).adminSession as ValidatedAdminSession;
  try {
    const canvas = await deleteAdminCanvasThumbnail(
      String(req.params.uuid || ''),
      session.user.id,
      req.ip
    );
    res.json({ canvas, ok: true });
  } catch (err) {
    handleControllerError(res, err);
  }
}

export {
  createSpriteboardCanvasHandler,
  deleteSpriteboardCanvasHandler,
  deleteSpriteboardCanvasThumbnailHandler,
  getSpriteboardCanvasHandler,
  listSpriteboardCanvasesHandler,
  updateSpriteboardCanvasHandler,
  uploadSpriteboardCanvasThumbnailHandler,
};
