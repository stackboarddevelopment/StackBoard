import {
  CanvasServiceError,
  createSpriteboardCanvas,
  deleteSpriteboardCanvas,
  getSpriteboardTemplateImagePath,
  getSpriteboardTemplatesCatalog,
  listSpriteboardCanvases,
  setSpriteboardCanvasActive,
  updateSpriteboardCanvas,
} from '../services/spriteboard-canvas.service.js';
import { getClientIp } from '../utils/ip.util.js';
import { logger } from '../utils/logger.js';
import { recordAdminAuditLog } from '../services/admin-rbac.service.js';
import type { Request, Response } from 'express';
import { sendError, sendSuccess } from '../utils/response.util.js';
import type { ValidatedAdminSession } from '../middlewares/auth.middleware.js';

function getAdminSession(req: Request): ValidatedAdminSession {
  return (req as any).adminSession as ValidatedAdminSession;
}

function parseCanvasId(rawId: unknown): number | null {
  const parsed = Number(rawId);
  if (!Number.isInteger(parsed) || parsed <= 0) {
    return null;
  }
  return parsed;
}

function handleCanvasError(res: Response, error: unknown, fallbackMessage: string): void {
  if (error instanceof CanvasServiceError) {
    sendError(res, error.message, error.statusCode, { code: error.code });
    return;
  }
  logger.system.error('[SpriteBoardCanvases] Unexpected error:', error);
  sendError(res, fallbackMessage, 500);
}

async function listSpriteboardCanvasesHandler(_req: Request, res: Response): Promise<void> {
  try {
    const result = await listSpriteboardCanvases();
    sendSuccess(res, {
      activeCanvas: result.activeCanvas,
      canvases: result.canvases,
      limits: result.limits,
      sizePresets: result.sizePresets,
      templates: result.templates,
    });
  } catch (error) {
    handleCanvasError(res, error, 'Failed to load SpriteBoard canvases.');
  }
}

async function listSpriteboardTemplatesHandler(_req: Request, res: Response): Promise<void> {
  try {
    const catalog = getSpriteboardTemplatesCatalog();
    sendSuccess(res, {
      sizePresets: catalog.sizePresets,
      templates: catalog.templates,
    });
  } catch (error) {
    handleCanvasError(res, error, 'Failed to load canvas templates.');
  }
}

async function getSpriteboardTemplateImageHandler(req: Request, res: Response): Promise<void> {
  const sizeKey = String(req.params.size || '').trim();
  const filename = String(req.params.filename || '').trim();
  const variant = req.query.variant === 'thumb' ? 'thumb' : 'full';
  const filePath = getSpriteboardTemplateImagePath(sizeKey, filename, variant);
  if (!filePath) {
    sendError(res, 'Template image not found.', 404, { code: 'TEMPLATE_IMAGE_NOT_FOUND' });
    return;
  }

  res.setHeader('Content-Type', 'image/png');
  res.setHeader('Cache-Control', 'public, max-age=86400');
  res.sendFile(filePath);
}

async function createSpriteboardCanvasHandler(req: Request, res: Response): Promise<void> {
  const session = getAdminSession(req);
  const clientIp = getClientIp(req);
  try {
    const { height, isActive, name, pixelPriceCents, templateImage, width } = req.body || {};
    const result = await createSpriteboardCanvas({
      actorUserId: session.user.id,
      height,
      isActive: Boolean(isActive),
      name,
      pixelPriceCents,
      templateImage,
      width,
    });

    await recordAdminAuditLog({
      action: 'spriteboard.canvas.create',
      actorUserId: session.user.id,
      appId: result.appId,
      details: {
        height: result.canvas.height,
        isActive: result.canvas.is_active,
        name: result.canvas.name,
        pixelPriceCents: result.canvas.pixel_price_cents,
        templateImage: result.canvas.template_image,
        uuid: result.canvas.uuid,
        width: result.canvas.width,
      },
      ipAddress: clientIp,
      resourceId: String(result.canvas.id),
      resourceType: 'spriteboard_canvas',
    });

    sendSuccess(
      res,
      {
        activeCanvas: result.activeCanvas,
        canvas: result.canvas,
      },
      201
    );
  } catch (error) {
    handleCanvasError(res, error, 'Failed to create SpriteBoard canvas.');
  }
}

async function updateSpriteboardCanvasHandler(req: Request, res: Response): Promise<void> {
  const session = getAdminSession(req);
  const clientIp = getClientIp(req);
  const canvasId = parseCanvasId(req.params.id);
  if (!canvasId) {
    sendError(res, 'Invalid canvas identifier.', 400, { code: 'INVALID_CANVAS_ID' });
    return;
  }

  try {
    const { height, name, pixelPriceCents, templateImage, width } = req.body || {};
    const result = await updateSpriteboardCanvas({
      height,
      id: canvasId,
      name,
      pixelPriceCents,
      templateImage,
      width,
    });

    await recordAdminAuditLog({
      action: 'spriteboard.canvas.update',
      actorUserId: session.user.id,
      appId: result.appId,
      details: {
        height: result.canvas.height,
        name: result.canvas.name,
        pixelPriceCents: result.canvas.pixel_price_cents,
        templateImage: result.canvas.template_image,
        uuid: result.canvas.uuid,
        width: result.canvas.width,
      },
      ipAddress: clientIp,
      resourceId: String(result.canvas.id),
      resourceType: 'spriteboard_canvas',
    });

    sendSuccess(res, {
      activeCanvas: result.activeCanvas,
      canvas: result.canvas,
    });
  } catch (error) {
    handleCanvasError(res, error, 'Failed to update SpriteBoard canvas.');
  }
}

async function setSpriteboardCanvasActiveHandler(req: Request, res: Response): Promise<void> {
  const session = getAdminSession(req);
  const clientIp = getClientIp(req);
  const canvasId = parseCanvasId(req.params.id);
  if (!canvasId) {
    sendError(res, 'Invalid canvas identifier.', 400, { code: 'INVALID_CANVAS_ID' });
    return;
  }

  const active = req.body?.active;
  if (typeof active !== 'boolean') {
    sendError(res, 'Active flag must be a boolean.', 400, { code: 'INVALID_ACTIVE_FLAG' });
    return;
  }

  try {
    const result = await setSpriteboardCanvasActive({
      active,
      id: canvasId,
    });

    await recordAdminAuditLog({
      action: active ? 'spriteboard.canvas.activate' : 'spriteboard.canvas.deactivate',
      actorUserId: session.user.id,
      appId: result.appId,
      details: {
        isActive: result.canvas.is_active,
        name: result.canvas.name,
        uuid: result.canvas.uuid,
      },
      ipAddress: clientIp,
      resourceId: String(result.canvas.id),
      resourceType: 'spriteboard_canvas',
    });

    sendSuccess(res, {
      activeCanvas: result.activeCanvas,
      canvas: result.canvas,
    });
  } catch (error) {
    handleCanvasError(res, error, 'Failed to update SpriteBoard canvas active state.');
  }
}

async function deleteSpriteboardCanvasHandler(req: Request, res: Response): Promise<void> {
  const session = getAdminSession(req);
  const clientIp = getClientIp(req);
  const canvasId = parseCanvasId(req.params.id);
  if (!canvasId) {
    sendError(res, 'Invalid canvas identifier.', 400, { code: 'INVALID_CANVAS_ID' });
    return;
  }

  try {
    const result = await deleteSpriteboardCanvas(canvasId);

    await recordAdminAuditLog({
      action: 'spriteboard.canvas.delete',
      actorUserId: session.user.id,
      appId: result.appId,
      details: {
        name: result.deletedCanvas.name,
        uuid: result.deletedCanvas.uuid,
        wasActive: result.deletedCanvas.is_active,
      },
      ipAddress: clientIp,
      resourceId: String(result.deletedCanvas.id),
      resourceType: 'spriteboard_canvas',
    });

    sendSuccess(res, {
      activeCanvas: result.activeCanvas,
      deletedId: result.deletedCanvas.id,
    });
  } catch (error) {
    handleCanvasError(res, error, 'Failed to delete SpriteBoard canvas.');
  }
}

export {
  createSpriteboardCanvasHandler,
  deleteSpriteboardCanvasHandler,
  getSpriteboardTemplateImageHandler,
  listSpriteboardCanvasesHandler,
  listSpriteboardTemplatesHandler,
  setSpriteboardCanvasActiveHandler,
  updateSpriteboardCanvasHandler
};
