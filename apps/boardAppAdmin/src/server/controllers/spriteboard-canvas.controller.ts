import {
  CanvasServiceError,
  activateCanvas,
  cancelScheduledAction,
  createCanvas,
  createManualSnapshot,
  createScheduledAction,
  deactivateCanvas,
  deleteCanvas,
  expandCanvas,
  getCanvasDetail,
  listCanvases,
  resetCanvas,
  toggleReadOnly,
  updateCanvas,
  updatePalette,
  updateParticipantBlock,
} from '../services/spriteboard-canvas.service.js';
import { getClientIp } from '../utils/ip.util.js';
import { logger } from '../utils/logger.js';
import type { Request, Response } from 'express';
import { sendError, sendSuccess } from '../utils/response.util.js';
import type { ValidatedAdminSession } from '../middlewares/auth.middleware.js';

function getActorUserId(req: Request): number {
  const session = (req as any).adminSession as ValidatedAdminSession;
  return session.user.id;
}

function parseCanvasId(req: Request): number | null {
  const id = Number(req.params.id);
  return Number.isInteger(id) && id > 0 ? id : null;
}

function handleControllerError(res: Response, err: unknown, fallbackMessage: string): void {
  if (err instanceof CanvasServiceError) {
    sendError(res, err.message, err.status, { code: err.code });
    return;
  }
  logger.app.error(`[SpriteboardAdmin] ${fallbackMessage}:`, err);
  sendError(res, fallbackMessage, 500);
}

async function listCanvasesHandler(_req: Request, res: Response): Promise<void> {
  try {
    const canvases = await listCanvases();
    sendSuccess(res, { canvases });
  } catch (err) {
    handleControllerError(res, err, 'Failed to list canvases.');
  }
}

async function getCanvasDetailHandler(req: Request, res: Response): Promise<void> {
  const id = parseCanvasId(req);
  if (!id) {
    sendError(res, 'Invalid canvas ID.', 400);
    return;
  }
  try {
    const detail = await getCanvasDetail(id);
    sendSuccess(res, detail);
  } catch (err) {
    handleControllerError(res, err, 'Failed to fetch canvas details.');
  }
}

async function createCanvasHandler(req: Request, res: Response): Promise<void> {
  try {
    const detail = await createCanvas(req.body || {}, getActorUserId(req), getClientIp(req));
    sendSuccess(res, detail, 201);
  } catch (err) {
    handleControllerError(res, err, 'Failed to create canvas.');
  }
}

async function updateCanvasHandler(req: Request, res: Response): Promise<void> {
  const id = parseCanvasId(req);
  if (!id) {
    sendError(res, 'Invalid canvas ID.', 400);
    return;
  }
  try {
    const detail = await updateCanvas(id, req.body || {}, getActorUserId(req), getClientIp(req));
    sendSuccess(res, detail);
  } catch (err) {
    handleControllerError(res, err, 'Failed to update canvas.');
  }
}

async function activateCanvasHandler(req: Request, res: Response): Promise<void> {
  const id = parseCanvasId(req);
  if (!id) {
    sendError(res, 'Invalid canvas ID.', 400);
    return;
  }
  try {
    const detail = await activateCanvas(id, getActorUserId(req), getClientIp(req));
    sendSuccess(res, detail);
  } catch (err) {
    handleControllerError(res, err, 'Failed to activate canvas.');
  }
}

async function deactivateCanvasHandler(req: Request, res: Response): Promise<void> {
  const id = parseCanvasId(req);
  if (!id) {
    sendError(res, 'Invalid canvas ID.', 400);
    return;
  }
  const nextStatus = req.body?.status === 'archived' || req.body?.status === 'draft' ? req.body.status : 'ended';
  try {
    const detail = await deactivateCanvas(id, nextStatus, getActorUserId(req), getClientIp(req));
    sendSuccess(res, detail);
  } catch (err) {
    handleControllerError(res, err, 'Failed to deactivate canvas.');
  }
}

async function toggleReadOnlyHandler(req: Request, res: Response): Promise<void> {
  const id = parseCanvasId(req);
  if (!id) {
    sendError(res, 'Invalid canvas ID.', 400);
    return;
  }
  try {
    const isReadOnly = Boolean(req.body?.isReadOnly);
    const reason = typeof req.body?.reason === 'string' ? req.body.reason : null;
    const detail = await toggleReadOnly(id, isReadOnly, reason, getActorUserId(req), getClientIp(req));
    sendSuccess(res, detail);
  } catch (err) {
    handleControllerError(res, err, 'Failed to toggle read-only mode.');
  }
}

async function expandCanvasHandler(req: Request, res: Response): Promise<void> {
  const id = parseCanvasId(req);
  if (!id) {
    sendError(res, 'Invalid canvas ID.', 400);
    return;
  }
  try {
    const detail = await expandCanvas(
      id,
      Number(req.body?.width),
      Number(req.body?.height),
      typeof req.body?.reason === 'string' ? req.body.reason : null,
      getActorUserId(req),
      getClientIp(req)
    );
    sendSuccess(res, detail);
  } catch (err) {
    handleControllerError(res, err, 'Failed to expand canvas.');
  }
}

async function resetCanvasHandler(req: Request, res: Response): Promise<void> {
  const id = parseCanvasId(req);
  if (!id) {
    sendError(res, 'Invalid canvas ID.', 400);
    return;
  }
  try {
    const detail = await resetCanvas(
      id,
      typeof req.body?.reason === 'string' ? req.body.reason : null,
      getActorUserId(req),
      getClientIp(req)
    );
    sendSuccess(res, detail);
  } catch (err) {
    handleControllerError(res, err, 'Failed to reset canvas.');
  }
}

async function updatePaletteHandler(req: Request, res: Response): Promise<void> {
  const id = parseCanvasId(req);
  if (!id) {
    sendError(res, 'Invalid canvas ID.', 400);
    return;
  }
  try {
    const detail = await updatePalette(id, req.body?.colors, getActorUserId(req), getClientIp(req));
    sendSuccess(res, detail);
  } catch (err) {
    handleControllerError(res, err, 'Failed to update canvas palette.');
  }
}

async function createManualSnapshotHandler(req: Request, res: Response): Promise<void> {
  const id = parseCanvasId(req);
  if (!id) {
    sendError(res, 'Invalid canvas ID.', 400);
    return;
  }
  try {
    const detail = await createManualSnapshot(id, getActorUserId(req), getClientIp(req));
    sendSuccess(res, detail, 201);
  } catch (err) {
    handleControllerError(res, err, 'Failed to create canvas snapshot.');
  }
}

async function updateParticipantBlockHandler(req: Request, res: Response): Promise<void> {
  const id = parseCanvasId(req);
  const userId = Number(req.params.userId);
  if (!id || !Number.isInteger(userId) || userId <= 0) {
    sendError(res, 'Invalid canvas or user ID.', 400);
    return;
  }
  try {
    const detail = await updateParticipantBlock(
      id,
      userId,
      Boolean(req.body?.isBlocked),
      typeof req.body?.reason === 'string' ? req.body.reason : null,
      typeof req.body?.blockedUntil === 'string' ? req.body.blockedUntil : null,
      getActorUserId(req),
      getClientIp(req)
    );
    sendSuccess(res, detail);
  } catch (err) {
    handleControllerError(res, err, 'Failed to update participant status.');
  }
}

async function deleteCanvasHandler(req: Request, res: Response): Promise<void> {
  const id = parseCanvasId(req);
  if (!id) {
    sendError(res, 'Invalid canvas ID.', 400);
    return;
  }
  try {
    await deleteCanvas(id, getActorUserId(req), getClientIp(req));
    sendSuccess(res, { deletedId: id });
  } catch (err) {
    handleControllerError(res, err, 'Failed to delete canvas.');
  }
}

async function createScheduledActionHandler(req: Request, res: Response): Promise<void> {
  const id = parseCanvasId(req);
  if (!id) {
    sendError(res, 'Invalid canvas ID.', 400);
    return;
  }
  try {
    const detail = await createScheduledAction(
      id,
      {
        actionType: req.body?.actionType,
        reason: typeof req.body?.reason === 'string' ? req.body.reason : null,
        replaceActionId:
          req.body?.replaceActionId !== undefined && req.body?.replaceActionId !== null && req.body?.replaceActionId !== ''
            ? Number(req.body.replaceActionId)
            : undefined,
        scheduledAt: String(req.body?.scheduledAt || ''),
        targetHeight: req.body?.targetHeight !== undefined ? Number(req.body.targetHeight) : undefined,
        targetWidth: req.body?.targetWidth !== undefined ? Number(req.body.targetWidth) : undefined,
      },
      getActorUserId(req),
      getClientIp(req)
    );
    sendSuccess(res, detail, 201);
  } catch (err) {
    handleControllerError(res, err, 'Failed to schedule canvas action.');
  }
}

async function cancelScheduledActionHandler(req: Request, res: Response): Promise<void> {
  const id = parseCanvasId(req);
  const actionId = Number(req.params.actionId);
  if (!id || !Number.isInteger(actionId) || actionId <= 0) {
    sendError(res, 'Invalid canvas or action ID.', 400);
    return;
  }
  try {
    const detail = await cancelScheduledAction(id, actionId, getActorUserId(req), getClientIp(req));
    sendSuccess(res, detail);
  } catch (err) {
    handleControllerError(res, err, 'Failed to cancel scheduled action.');
  }
}

export {
  activateCanvasHandler,
  cancelScheduledActionHandler,
  createCanvasHandler,
  createManualSnapshotHandler,
  createScheduledActionHandler,
  deactivateCanvasHandler,
  deleteCanvasHandler,
  expandCanvasHandler,
  getCanvasDetailHandler,
  listCanvasesHandler,
  resetCanvasHandler,
  toggleReadOnlyHandler,
  updateCanvasHandler,
  updatePaletteHandler,
  updateParticipantBlockHandler
};
