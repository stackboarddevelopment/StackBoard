import {
  CanvasPlacementError,
  cancelCanvasPlacementIntent,
  confirmCanvasPlacementPayment,
  createCanvasPlacementIntent,
  createPlaceSessionForCanvas,
  createSecretPixelIntent,
  deleteUserCanvasDesigns,
  generateUserDesignsAnalyticsPdf,
  getCanvasBinaryChunkByUuid,
  getCanvasBinaryGridByUuid,
  getCanvasMetaAndPlacementsByUuid,
  getCanvasPlacementByIdentifier,
  getCanvasWithPixelsByUuid,
  getRandomCanvasPlacement,
  getUserPlacementVotesMap,
  isValidCanvasUuid,
  listPublicCanvases,
  listUserCanvasDesigns,
  recordCanvasPlacementEvent,
  refillPlaceQuotaForCanvas,
  renderCanvasPreviewPngByUuid,
  renderPlacementPreviewPngByUuid,
  reportCanvasPlacement,
  updateUserCanvasDesignMetadata,
  voteCanvasPlacement,
} from '../services/canvas.service.js';
import type { CanvasPlacementEventType } from '../types/canvas.types.js';
import { config } from '../config/env.config.js';
import { ContentModerationError } from '../services/moderation.service.js';
import crypto from 'crypto';
import { FileSanitizationError } from '../utils/sanitizer.util.js';
import { getClientIp } from '../utils/ip.util.js';
import { getCurrentUser, getValidatedCurrentUser } from '../middlewares/auth.middleware.js';
import { logger } from '../utils/logger.js';
import { promisify } from 'node:util';
import type { Request, Response } from 'express';
import { sendError, sendSuccess } from '../utils/response.util.js';
import zlib from 'zlib';

const gunzipAsync = promisify(zlib.gunzip);

function normalizeEtagValue(tag: string): string {
  return tag.trim().replace(/^W\//i, '');
}

function isEtagMatch(ifNoneMatchHeader: string | string[] | undefined, etag: string): boolean {
  if (!ifNoneMatchHeader || !etag) {
    return false;
  }
  const raw = Array.isArray(ifNoneMatchHeader) ? ifNoneMatchHeader.join(',') : ifNoneMatchHeader;
  const target = normalizeEtagValue(etag);
  return raw
    .split(',')
    .map((part) => part.trim())
    .some((candidate) => candidate === '*' || normalizeEtagValue(candidate) === target);
}

async function listCanvasesHandler(req: Request, res: Response): Promise<void> {
  const lang = typeof req.query.lang === 'string' ? req.query.lang.trim().toLowerCase() : undefined;
  const allCanvases = await listPublicCanvases(lang);
  const hasPagination = req.query.limit !== undefined || req.query.offset !== undefined;
  const safeLimit = hasPagination ? Math.min(100, Math.max(1, Math.floor(Number(req.query.limit) || 24))) : allCanvases.length;
  const safeOffset = hasPagination ? Math.max(0, Math.floor(Number(req.query.offset) || 0)) : 0;
  const canvases = hasPagination ? allCanvases.slice(safeOffset, safeOffset + safeLimit) : allCanvases;
  const hasMore = hasPagination ? safeOffset + canvases.length < allCanvases.length : false;
  const digest = crypto
    .createHash('sha256')
    .update(allCanvases.map((c) => `${c.uuid}:${c.updated_at}:${c.is_closed}`).join('|') + `|${lang || 'es'}|${safeLimit}|${safeOffset}`)
    .digest('hex')
    .slice(0, 16);
  const etag = `W/"list-${digest}"`;

  res.setHeader('ETag', etag);
  res.setHeader('Cache-Control', 'public, max-age=15, stale-while-revalidate=60');
  if (isEtagMatch(req.headers['if-none-match'], etag)) {
    res.status(304).end();
    return;
  }

  sendSuccess(res, { canvases, hasMore });
}

async function getCanvasByUuidHandler(req: Request, res: Response): Promise<void> {
  const uuid = String(req.params.uuid || '').trim();
  if (!isValidCanvasUuid(uuid)) {
    sendError(res, 'Invalid canvas identifier.', 400);
    return;
  }

  const lang = typeof req.query.lang === 'string' ? req.query.lang.trim().toLowerCase() : undefined;
  const isMetaOnly = req.query.meta === '1' || req.query.meta === 'true';

  if (isMetaOnly) {
    const metaResult = await getCanvasMetaAndPlacementsByUuid(uuid, lang);
    if (!metaResult) {
      sendError(res, 'Canvas not found.', 404);
      return;
    }

    const user = await getValidatedCurrentUser(req);
    if (user && metaResult.placements.length > 0) {
      const votesMap = await getUserPlacementVotesMap(
        user.id,
        metaResult.placements.map((pl) => pl.id)
      );
      const placements = metaResult.placements.map((pl) => ({
        ...pl,
        user_vote: votesMap.get(pl.id) || null,
      }));
      const voteSignature = placements
        .map((pl) => `${pl.id}:${pl.user_vote || 'none'}`)
        .join('|');
      const userDigest = crypto
        .createHash('sha256')
        .update(`${metaResult.etag}:${user.id}:${voteSignature}`)
        .digest('hex')
        .slice(0, 12);
      const userEtag = `W/"mu-${userDigest}"`;

      res.setHeader('ETag', userEtag);
      res.setHeader('Cache-Control', 'private, no-cache');
      if (isEtagMatch(req.headers['if-none-match'], userEtag)) {
        res.status(304).end();
        return;
      }

      sendSuccess(res, {
        canvas: metaResult.canvas,
        onDemandPlacements: metaResult.onDemandPlacements,
        placements,
        placementsCount: metaResult.placementsCount,
      });
      return;
    }

    res.setHeader('ETag', metaResult.etag);
    res.setHeader('Cache-Control', 'public, max-age=0, must-revalidate');
    if (isEtagMatch(req.headers['if-none-match'], metaResult.etag)) {
      res.status(304).end();
      return;
    }

    sendSuccess(res, {
      canvas: metaResult.canvas,
      onDemandPlacements: metaResult.onDemandPlacements,
      placements: metaResult.placements,
      placementsCount: metaResult.placementsCount,
    });
    return;
  }

  const result = await getCanvasWithPixelsByUuid(uuid, lang);
  if (!result) {
    sendError(res, 'Canvas not found.', 404);
    return;
  }

  const user = await getValidatedCurrentUser(req);
  if (user && result.placements.length > 0) {
    const votesMap = await getUserPlacementVotesMap(
      user.id,
      result.placements.map((pl) => pl.id)
    );
    const placements = result.placements.map((pl) => ({
      ...pl,
      user_vote: votesMap.get(pl.id) || null,
    }));
    const voteSignature = placements
      .map((pl) => `${pl.id}:${pl.user_vote || 'none'}`)
      .join('|');
    const userDigest = crypto
      .createHash('sha256')
      .update(`${result.etag}:${user.id}:${voteSignature}`)
      .digest('hex')
      .slice(0, 12);
    const userEtag = `W/"u-${userDigest}"`;

    res.setHeader('ETag', userEtag);
    res.setHeader('Cache-Control', 'private, no-cache');
    if (isEtagMatch(req.headers['if-none-match'], userEtag)) {
      res.status(304).end();
      return;
    }

    sendSuccess(res, {
      canvas: result.canvas,
      occupiedHiddenCoords: result.occupiedHiddenCoords,
      placements,
      pixels: result.pixels,
    });
    return;
  }

  res.setHeader('ETag', result.etag);
  res.setHeader('Cache-Control', 'public, max-age=0, must-revalidate');
  if (isEtagMatch(req.headers['if-none-match'], result.etag)) {
    res.status(304).end();
    return;
  }

  sendSuccess(res, {
    canvas: result.canvas,
    occupiedHiddenCoords: result.occupiedHiddenCoords,
    placements: result.placements,
    pixels: result.pixels,
  });
}

async function getCanvasGridHandler(req: Request, res: Response): Promise<void> {
  const uuid = String(req.params.uuid || '').trim();
  if (!isValidCanvasUuid(uuid)) {
    sendError(res, 'Invalid canvas identifier.', 400);
    return;
  }

  const grid = await getCanvasBinaryGridByUuid(uuid);
  if (!grid) {
    sendError(res, 'Canvas not found.', 404);
    return;
  }

  const hasVersion = typeof req.query.v === 'string' && req.query.v.trim().length > 0;
  res.setHeader('ETag', grid.etag);
  res.setHeader(
    'Cache-Control',
    grid.canvasType === 'place'
      ? 'public, max-age=0, must-revalidate'
      : hasVersion
        ? 'public, max-age=31536000, immutable'
        : 'public, max-age=15, stale-while-revalidate=60'
  );
  res.setHeader('Vary', 'Accept-Encoding');
  res.setHeader('Content-Type', 'application/octet-stream');

  if (isEtagMatch(req.headers['if-none-match'], grid.etag)) {
    res.status(304).end();
    return;
  }

  if (req.acceptsEncodings('gzip')) {
    res.setHeader('Content-Encoding', 'gzip');
    res.status(200).send(grid.gzipped);
    return;
  }

  res.status(200).send(await gunzipAsync(grid.gzipped));
}

async function getCanvasChunkHandler(req: Request, res: Response): Promise<void> {
  const uuid = String(req.params.uuid || '').trim();
  if (!isValidCanvasUuid(uuid)) {
    sendError(res, 'Invalid canvas identifier.', 400);
    return;
  }

  const cx = Number(req.params.cx);
  const cy = Number(req.params.cy);
  if (!Number.isInteger(cx) || !Number.isInteger(cy) || cx < 0 || cy < 0 || cx >= 8 || cy >= 8) {
    sendError(res, 'Invalid chunk coordinates.', 400);
    return;
  }

  const chunk = await getCanvasBinaryChunkByUuid(uuid, cx, cy);
  if (!chunk) {
    sendError(res, 'Canvas chunk not found.', 404);
    return;
  }

  const hasVersion = typeof req.query.v === 'string' && req.query.v.trim().length > 0;
  res.setHeader('ETag', chunk.etag);
  res.setHeader(
    'Cache-Control',
    chunk.canvasType === 'place'
      ? 'public, max-age=0, must-revalidate'
      : hasVersion
        ? 'public, max-age=31536000, immutable'
        : 'public, max-age=15, stale-while-revalidate=60'
  );
  res.setHeader('Vary', 'Accept-Encoding');

  if (isEtagMatch(req.headers['if-none-match'], chunk.etag)) {
    res.status(304).end();
    return;
  }

  if (chunk.empty) {
    res.status(204).end();
    return;
  }

  res.setHeader('Content-Type', 'application/octet-stream');

  if (req.acceptsEncodings('gzip')) {
    res.setHeader('Content-Encoding', 'gzip');
    res.status(200).send(chunk.gzipped);
    return;
  }

  res.status(200).send(await gunzipAsync(chunk.gzipped));
}

async function getCanvasPreviewHandler(req: Request, res: Response): Promise<void> {
  const uuid = String(req.params.uuid || '').trim();
  if (!isValidCanvasUuid(uuid)) {
    sendError(res, 'Invalid canvas identifier.', 400);
    return;
  }

  const preview = await renderCanvasPreviewPngByUuid(uuid);
  if (!preview) {
    sendError(res, 'Canvas not found.', 404);
    return;
  }

  const hasVersion = typeof req.query.v === 'string' && req.query.v.trim().length > 0;
  res.setHeader('ETag', preview.etag);
  res.setHeader('Content-Type', 'image/png');
  res.setHeader(
    'Cache-Control',
    preview.canvasType === 'place'
      ? 'public, max-age=0, must-revalidate'
      : hasVersion
        ? 'public, max-age=31536000, immutable'
        : 'public, max-age=15, stale-while-revalidate=60'
  );
  if (isEtagMatch(req.headers['if-none-match'], preview.etag)) {
    res.status(304).end();
    return;
  }

  res.status(200).send(preview.png);
}

async function createCanvasPlacementIntentHandler(req: Request, res: Response): Promise<void> {
  const user = getCurrentUser(req);
  if (!user) {
    sendError(res, 'Authentication required.', 401, { code: 'AUTH_REQUIRED' });
    return;
  }

  const uuid = String(req.params.uuid || '').trim();
  if (!isValidCanvasUuid(uuid)) {
    sendError(res, 'Invalid canvas identifier.', 400, { code: 'INVALID_CANVAS_UUID' });
    return;
  }

  const file = req.file;
  if (!file || !file.buffer) {
    sendError(res, 'Logo image file is required.', 400, { code: 'FILE_REQUIRED' });
    return;
  }

  const x = Number(req.body?.x);
  const y = Number(req.body?.y);
  const width = Number(req.body?.width);
  const height = Number(req.body?.height);

  let parsedPixels: unknown;
  try {
    parsedPixels = typeof req.body?.pixels === 'string' ? JSON.parse(req.body.pixels) : req.body?.pixels;
  } catch {
    sendError(res, 'Invalid pixels payload.', 400, { code: 'INVALID_PIXELS_JSON' });
    return;
  }

  try {
    const result = await createCanvasPlacementIntent({
      canvasUuid: uuid,
      fileBuffer: file.buffer,
      ipAddress: getClientIp(req),
      linkUrl: req.body?.linkUrl,
      originalName: file.originalname || 'logo',
      pixels: parsedPixels,
      rect: { height, width, x, y },
      title: req.body?.title,
      userEmail: user.email,
      userId: user.id,
    });

    sendSuccess(res, result);
  } catch (err: any) {
    if (err instanceof FileSanitizationError) {
      sendError(res, err.message, 400, { code: err.code });
      return;
    }
    if (err instanceof ContentModerationError) {
      sendError(res, err.message, err.statusCode, { code: err.code });
      return;
    }
    if (err instanceof CanvasPlacementError) {
      sendError(res, err.message, err.statusCode, { code: err.code });
      return;
    }
    logger.app.error('[Canvas] Error creating placement intent:', err);
    sendError(res, 'Failed to initialize canvas space purchase.', 500, { code: 'PLACEMENT_INTENT_ERROR' });
  }
}

async function createSecretPixelIntentHandler(req: Request, res: Response): Promise<void> {
  const user = getCurrentUser(req);
  if (!user) {
    sendError(res, 'Authentication required.', 401, { code: 'AUTH_REQUIRED' });
    return;
  }

  const uuid = String(req.params.uuid || '').trim();
  if (!isValidCanvasUuid(uuid)) {
    sendError(res, 'Invalid canvas identifier.', 400, { code: 'INVALID_CANVAS_UUID' });
    return;
  }

  const x = Number(req.body?.x);
  const y = Number(req.body?.y);

  try {
    const result = await createSecretPixelIntent({
      authorName: req.body?.authorName,
      canvasUuid: uuid,
      countryCode: req.body?.countryCode,
      ipAddress: getClientIp(req),
      isAnonymous: req.body?.isAnonymous,
      message: req.body?.message,
      userEmail: user.email,
      userId: user.id,
      x,
      y,
    });

    sendSuccess(res, result);
  } catch (err: any) {
    if (err instanceof ContentModerationError) {
      sendError(res, err.message, err.statusCode, { code: err.code });
      return;
    }
    if (err instanceof CanvasPlacementError) {
      sendError(res, err.message, err.statusCode, { code: err.code });
      return;
    }
    logger.app.error('[Canvas] Error creating secret pixel intent:', err);
    sendError(res, 'Failed to initialize secret pixel unlock.', 500, { code: 'SECRET_INTENT_ERROR' });
  }
}

async function confirmCanvasPlacementHandler(req: Request, res: Response): Promise<void> {
  const user = getCurrentUser(req);
  if (!user) {
    sendError(res, 'Authentication required.', 401, { code: 'AUTH_REQUIRED' });
    return;
  }

  const uuid = String(req.params.uuid || '').trim();
  if (!isValidCanvasUuid(uuid)) {
    sendError(res, 'Invalid canvas identifier.', 400, { code: 'INVALID_CANVAS_UUID' });
    return;
  }

  const paymentIntentId = typeof req.body?.paymentIntentId === 'string' ? req.body.paymentIntentId.trim() : '';
  const placementUuid = typeof req.body?.placementUuid === 'string' ? req.body.placementUuid.trim() : '';

  if (!paymentIntentId || !placementUuid || !isValidCanvasUuid(placementUuid)) {
    sendError(res, 'Valid paymentIntentId and placementUuid are required.', 400, { code: 'INVALID_CONFIRM_PARAMS' });
    return;
  }

  try {
    const result = await confirmCanvasPlacementPayment({
      canvasUuid: uuid,
      paymentIntentId,
      placementUuid,
      userId: user.id,
    });
    sendSuccess(res, result);
  } catch (err: any) {
    if (err instanceof CanvasPlacementError) {
      sendError(res, err.message, err.statusCode, { code: err.code });
      return;
    }
    logger.app.error('[Canvas] Error confirming placement payment:', err);
    sendError(res, 'Failed to confirm canvas space purchase.', 500, { code: 'PLACEMENT_CONFIRM_ERROR' });
  }
}

async function recordCanvasPlacementEventHandler(req: Request, res: Response): Promise<void> {
  const placementUuid = String(req.params.placementUuid || '').trim();
  const eventType = String(req.body?.type || '').trim() as CanvasPlacementEventType;

  if (!isValidCanvasUuid(placementUuid)) {
    sendError(res, 'Invalid placement identifier.', 400, { code: 'INVALID_PLACEMENT_UUID' });
    return;
  }

  if (eventType !== 'hover' && eventType !== 'click' && eventType !== 'redirect') {
    sendError(res, 'Invalid canvas event type.', 400, { code: 'INVALID_EVENT_TYPE' });
    return;
  }

  await recordCanvasPlacementEvent(placementUuid, eventType);
  sendSuccess(res, { ok: true });
}

async function listMyDesignsHandler(req: Request, res: Response): Promise<void> {
  const user = getCurrentUser(req);
  if (!user) {
    sendError(res, 'Authentication required.', 401, { code: 'AUTH_REQUIRED' });
    return;
  }

  const limit = req.query.limit !== undefined ? Number(req.query.limit) : 25;
  const offset = req.query.offset !== undefined ? Number(req.query.offset) : 0;
  const search = typeof req.query.search === 'string' ? req.query.search : '';
  const result = await listUserCanvasDesigns(user.id, { limit, offset, search });
  sendSuccess(res, result);
}

async function getMyDesignPreviewHandler(req: Request, res: Response): Promise<void> {
  const user = getCurrentUser(req);
  if (!user) {
    sendError(res, 'Authentication required.', 401, { code: 'AUTH_REQUIRED' });
    return;
  }

  const placementUuid = String(req.params.placementUuid || '').trim();
  if (!isValidCanvasUuid(placementUuid)) {
    sendError(res, 'Invalid design identifier.', 400, { code: 'INVALID_DESIGN_UUID' });
    return;
  }

  const preview = await renderPlacementPreviewPngByUuid(placementUuid, user.id);
  if (!preview) {
    sendError(res, 'Design not found.', 404, { code: 'DESIGN_NOT_FOUND' });
    return;
  }

  res.setHeader('ETag', preview.etag);
  res.setHeader('Content-Type', 'image/png');
  res.setHeader('Cache-Control', 'private, max-age=31536000, immutable');
  if (isEtagMatch(req.headers['if-none-match'], preview.etag)) {
    res.status(304).end();
    return;
  }

  res.status(200).send(preview.png);
}

async function deleteMyDesignsHandler(req: Request, res: Response): Promise<void> {
  const user = getCurrentUser(req);
  if (!user) {
    sendError(res, 'Authentication required.', 401, { code: 'AUTH_REQUIRED' });
    return;
  }

  try {
    const result = await deleteUserCanvasDesigns(user.id, req.body?.placementUuids);
    sendSuccess(res, result);
  } catch (err: any) {
    if (err instanceof CanvasPlacementError) {
      sendError(res, err.message, err.statusCode, { code: err.code });
      return;
    }
    logger.app.error('[Canvas] Error deleting user designs:', err);
    sendError(res, 'Failed to delete selected designs.', 500, { code: 'DESIGN_DELETE_ERROR' });
  }
}

async function updateMyDesignMetadataHandler(req: Request, res: Response): Promise<void> {
  const user = getCurrentUser(req);
  if (!user) {
    sendError(res, 'Authentication required.', 401, { code: 'AUTH_REQUIRED' });
    return;
  }

  const placementUuid = String(req.params.placementUuid || '').trim();

  try {
    const result = await updateUserCanvasDesignMetadata({
      authorName: req.body?.authorName,
      countryCode: req.body?.countryCode,
      ipAddress: getClientIp(req),
      isAnonymous: req.body?.isAnonymous,
      linkUrl: req.body?.linkUrl,
      placementUuid,
      title: req.body?.title,
      userId: user.id,
    });
    sendSuccess(res, result);
  } catch (err: any) {
    if (err instanceof ContentModerationError) {
      sendError(res, err.message, err.statusCode, { code: err.code });
      return;
    }
    if (err instanceof CanvasPlacementError) {
      sendError(res, err.message, err.statusCode, { code: err.code });
      return;
    }
    logger.app.error('[Canvas] Error updating design metadata:', err);
    sendError(res, 'Failed to update design details.', 500, { code: 'DESIGN_UPDATE_ERROR' });
  }
}

async function cancelCanvasPlacementHandler(req: Request, res: Response): Promise<void> {
  const user = getCurrentUser(req);
  if (!user) {
    sendError(res, 'Authentication required.', 401, { code: 'AUTH_REQUIRED' });
    return;
  }

  const canvasUuid = String(req.params.uuid || '').trim();
  const placementUuid = String(req.params.placementUuid || '').trim();

  try {
    const result = await cancelCanvasPlacementIntent({
      canvasUuid,
      placementUuid,
      userId: user.id,
    });
    sendSuccess(res, result);
  } catch (err: any) {
    if (err instanceof CanvasPlacementError) {
      sendError(res, err.message, err.statusCode, { code: err.code });
      return;
    }
    logger.app.error('[Canvas] Error cancelling placement intent:', err);
    sendError(res, 'Failed to cancel placement reservation.', 500, { code: 'PLACEMENT_CANCEL_ERROR' });
  }
}

async function exportMyDesignsPdfHandler(req: Request, res: Response): Promise<void> {
  const user = getCurrentUser(req);
  if (!user) {
    sendError(res, 'Authentication required.', 401, { code: 'AUTH_REQUIRED' });
    return;
  }

  try {
    const pdfBuffer = await generateUserDesignsAnalyticsPdf({
      labels: req.body?.labels,
      placementUuids: req.body?.placementUuids,
      userId: user.id,
    });

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', 'attachment; filename="spriteboard-estadisticas-publicaciones.pdf"');
    res.setHeader('Cache-Control', 'no-store');
    res.status(200).send(pdfBuffer);
  } catch (err: any) {
    if (err instanceof CanvasPlacementError) {
      sendError(res, err.message, err.statusCode, { code: err.code });
      return;
    }
    logger.app.error('[Canvas] Error generating analytics PDF report:', err);
    sendError(res, 'Failed to export analytics PDF.', 500, { code: 'DESIGN_PDF_ERROR' });
  }
}

async function voteCanvasPlacementHandler(req: Request, res: Response): Promise<void> {
  const user = getCurrentUser(req);
  if (!user) {
    sendError(res, 'Authentication required.', 401, { code: 'AUTH_REQUIRED' });
    return;
  }

  const placementUuid = String(req.params.placementUuid || '').trim();
  const vote = String(req.body?.vote || '').trim();

  if (vote !== 'like' && vote !== 'dislike') {
    sendError(res, 'Invalid vote value.', 400, { code: 'INVALID_VOTE' });
    return;
  }

  try {
    const result = await voteCanvasPlacement({
      placementUuid,
      userId: user.id,
      vote,
    });
    sendSuccess(res, result);
  } catch (err: any) {
    if (err instanceof CanvasPlacementError) {
      sendError(res, err.message, err.statusCode, { code: err.code });
      return;
    }
    logger.app.error('[Canvas] Error recording placement vote:', err);
    sendError(res, 'Failed to record design vote.', 500, { code: 'VOTE_ERROR' });
  }
}

async function getPlaceSessionHandler(req: Request, res: Response): Promise<void> {
  const uuid = String(req.params.uuid || '').trim();
  if (!isValidCanvasUuid(uuid)) {
    sendError(res, 'Invalid canvas identifier.', 400, { code: 'INVALID_CANVAS_UUID' });
    return;
  }

  const user = await getValidatedCurrentUser(req, res);

  try {
    const result = await createPlaceSessionForCanvas({
      canvasUuid: uuid,
      iat: user?.iat ?? null,
      sid: user?.sid ?? null,
      userId: user?.id ?? null,
    });
    res.setHeader('Cache-Control', 'no-store, private');
    sendSuccess(res, result);
  } catch (err: any) {
    if (err instanceof CanvasPlacementError) {
      sendError(res, err.message, err.statusCode, { code: err.code });
      return;
    }
    logger.app.error('[Canvas] Error creating place session:', err);
    sendError(res, 'Failed to initialize live place session.', 500, { code: 'PLACE_SESSION_ERROR' });
  }
}

async function refillPlaceQuotaHandler(req: Request, res: Response): Promise<void> {
  if (!config.adsense.enabled) {
    sendError(res, 'Ad-based pixel quota refill is currently disabled.', 403, { code: 'ADS_DISABLED' });
    return;
  }

  const uuid = String(req.params.uuid || '').trim();
  if (!isValidCanvasUuid(uuid)) {
    sendError(res, 'Invalid canvas identifier.', 400, { code: 'INVALID_CANVAS_UUID' });
    return;
  }

  const user = getCurrentUser(req);
  if (!user) {
    sendError(res, 'Authentication required.', 401, { code: 'UNAUTHORIZED' });
    return;
  }

  try {
    const result = await refillPlaceQuotaForCanvas({
      canvasUuid: uuid,
      userId: user.id,
    });
    res.setHeader('Cache-Control', 'no-store, private');
    sendSuccess(res, result);
  } catch (err: any) {
    if (err instanceof CanvasPlacementError) {
      sendError(res, err.message, err.statusCode, {
        ...(err.details || {}),
        code: err.code,
      });
      return;
    }
    logger.app.error('[Canvas] Error refilling place quota:', err);
    sendError(res, 'Failed to refill pixel quota.', 500, { code: 'REFILL_ERROR' });
  }
}

async function reportCanvasPlacementHandler(req: Request, res: Response): Promise<void> {
  const user = await getValidatedCurrentUser(req, res);
  const placementUuid = String(req.params.placementUuid || '').trim();
  const reason = req.body?.reason;
  const details = req.body?.details;

  try {
    const result = await reportCanvasPlacement({
      details,
      ipAddress: getClientIp(req),
      placementUuid,
      reason,
      userId: user?.id ?? null,
    });
    sendSuccess(res, result, 201);
  } catch (err: any) {
    if (err instanceof CanvasPlacementError) {
      sendError(res, err.message, err.statusCode, { code: err.code });
      return;
    }
    logger.app.error('[Canvas] Error submitting placement report:', err);
    sendError(res, 'Failed to submit content report.', 500, { code: 'REPORT_ERROR' });
  }
}

async function getCanvasPlacementDetailHandler(req: Request, res: Response): Promise<void> {
  const uuid = String(req.params.uuid || '').trim();
  const identifier = String(req.params.identifier || '').trim();
  if (!isValidCanvasUuid(uuid) || !identifier) {
    sendError(res, 'Invalid canvas or placement identifier.', 400);
    return;
  }

  const user = await getValidatedCurrentUser(req);
  const placement = await getCanvasPlacementByIdentifier({
    canvasUuid: uuid,
    identifier,
    userId: user?.id ?? null,
  });

  if (!placement) {
    sendError(res, 'Placement not found.', 404);
    return;
  }

  res.setHeader('Cache-Control', user ? 'private, no-cache' : 'public, max-age=15');
  sendSuccess(res, { placement });
}

async function getRandomCanvasPlacementHandler(req: Request, res: Response): Promise<void> {
  const uuid = String(req.params.uuid || '').trim();
  if (!isValidCanvasUuid(uuid)) {
    sendError(res, 'Invalid canvas identifier.', 400);
    return;
  }

  const excludeRaw = Number(req.query.exclude);
  const excludeId = Number.isInteger(excludeRaw) && excludeRaw > 0 ? excludeRaw : null;
  const user = await getValidatedCurrentUser(req);
  const placement = await getRandomCanvasPlacement({
    canvasUuid: uuid,
    excludeId,
    userId: user?.id ?? null,
  });

  if (!placement) {
    sendError(res, 'No placements available.', 404);
    return;
  }

  res.setHeader('Cache-Control', 'no-store');
  sendSuccess(res, { placement });
}

export {
  cancelCanvasPlacementHandler,
  confirmCanvasPlacementHandler,
  createCanvasPlacementIntentHandler,
  createSecretPixelIntentHandler,
  deleteMyDesignsHandler,
  exportMyDesignsPdfHandler,
  getCanvasByUuidHandler,
  getCanvasChunkHandler,
  getCanvasGridHandler,
  getCanvasPlacementDetailHandler,
  getCanvasPreviewHandler,
  getMyDesignPreviewHandler,
  getPlaceSessionHandler,
  getRandomCanvasPlacementHandler,
  listCanvasesHandler,
  listMyDesignsHandler,
  recordCanvasPlacementEventHandler,
  refillPlaceQuotaHandler,
  reportCanvasPlacementHandler,
  updateMyDesignMetadataHandler,
  voteCanvasPlacementHandler
};
