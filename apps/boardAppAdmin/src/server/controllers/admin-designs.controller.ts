import { centralPool, getAppDatabasePool } from '../config/database.config.js';
import { config } from '../config/env.config.js';
import crypto from 'crypto';
import { deleteFromS3 } from '../services/s3.service.js';
import { encodeRgbPng, parseHexColorToRgb } from '../utils/png.util.js';
import { getAppByCode, recordAdminAuditLog, type AppRow } from '../services/admin-rbac.service.js';
import { getClientIp } from '../utils/ip.util.js';
import { getRedisClient, isRedisReady } from '../config/redis.config.js';
import { getRequestedScope, type ValidatedAdminSession } from '../middlewares/auth.middleware.js';
import { logger } from '../utils/logger.js';
import type { Pool } from 'mysql2/promise';
import type { Request, Response } from 'express';
import type { ResultSetHeader, RowDataPacket } from 'mysql2';
import { sendDesignModerationEmail } from '../services/mail.service.js';
import { sendError, sendSuccess } from '../utils/response.util.js';

const ADMIN_PLACEMENT_PREVIEW_CACHE_PREFIX = 'admin:placement:preview:v1:';
const CACHE_INVAL_CHANNEL = 'boardstack:cache:inval:v1';
const CANVAS_CACHE_CHUNK_PREFIX = 'canvas:chunk:v1:';
const CANVAS_CACHE_DATA_PREFIX = 'canvas:data:v1:';
const CANVAS_CACHE_DATA_V2_PREFIX = 'canvas:data:v2:';
const CANVAS_CACHE_GRID_PREFIX = 'canvas:grid:v1:';
const CANVAS_CACHE_LIST_KEY = 'canvas:list:public:v1';
const CANVAS_CACHE_META_PREFIX = 'canvas:meta:v1:';
const CANVAS_CACHE_METAPL_PREFIX = 'canvas:metapl:v1:';
const CANVAS_CACHE_PREVIEW_PREFIX = 'canvas:preview:v1:';
const CANVAS_CHUNK_SIZE = 256;
const DESIGN_UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PLACEMENT_PREVIEW_CACHE_PREFIX = 'placement:preview:v1:';

interface AdminDesignRow extends RowDataPacket {
  amount_cents: number;
  canvas_id: number;
  canvas_name: string;
  canvas_type: string;
  canvas_uuid: string;
  click_count: number;
  completed_at: string | null;
  created_at: string;
  currency: string;
  file_size_bytes: number;
  height: number;
  hidden_at: string | null;
  hidden_by_user_id: number | null;
  hidden_reason: string | null;
  hover_count: number;
  id: number;
  is_hidden: number;
  link_url: string | null;
  mime_type: string;
  original_filename: string;
  pixel_count: number;
  redirect_count: number;
  reports_pending: number;
  reports_total: number;
  s3_key: string;
  s3_url: string;
  title: string | null;
  user_id: number | null;
  uuid: string;
  width: number;
  x: number;
  y: number;
}

function getAdminSession(req: Request): ValidatedAdminSession {
  return (req as any).adminSession as ValidatedAdminSession;
}

async function resolveDesignsAppScope(
  req: Request,
  res: Response
): Promise<{ app: AppRow; dbPool: Pool } | null> {
  const scopeCode = getRequestedScope(req);
  if (scopeCode !== 'spriteboard') {
    sendError(res, 'Designs management is only supported for SpriteBoard.', 400);
    return null;
  }

  const app = await getAppByCode(scopeCode);
  if (!app) {
    sendError(res, 'Application not found.', 404);
    return null;
  }

  const resolvedDbName = String(app.db_name || config.db.spriteBoardName || '').trim();
  if (!resolvedDbName) {
    sendError(res, 'Target application database is not configured.', 500);
    return null;
  }

  return {
    app,
    dbPool: getAppDatabasePool(resolvedDbName),
  };
}

function getAffectedChunksForRect(
  x: number,
  y: number,
  width: number,
  height: number
): Array<[number, number]> {
  const minCx = Math.max(0, Math.min(7, Math.floor(x / CANVAS_CHUNK_SIZE)));
  const maxCx = Math.max(0, Math.min(7, Math.floor((x + Math.max(1, width) - 1) / CANVAS_CHUNK_SIZE)));
  const minCy = Math.max(0, Math.min(7, Math.floor(y / CANVAS_CHUNK_SIZE)));
  const maxCy = Math.max(0, Math.min(7, Math.floor((y + Math.max(1, height) - 1) / CANVAS_CHUNK_SIZE)));
  const coords: Array<[number, number]> = [];
  for (let cy = minCy; cy <= maxCy; cy += 1) {
    for (let cx = minCx; cx <= maxCx; cx += 1) {
      coords.push([cx, cy]);
    }
  }
  return coords;
}

async function invalidateCanvasPixelsCache(
  canvasUuid?: string,
  chunks?: Array<[number, number]>,
  placementUuid?: string
): Promise<void> {
  if (!isRedisReady()) {
    return;
  }
  try {
    const redis = getRedisClient();
    const keys = [CANVAS_CACHE_LIST_KEY];
    if (canvasUuid) {
      keys.push(
        `${CANVAS_CACHE_META_PREFIX}${canvasUuid}`,
        `${CANVAS_CACHE_METAPL_PREFIX}${canvasUuid}`,
        `${CANVAS_CACHE_DATA_PREFIX}${canvasUuid}`,
        `${CANVAS_CACHE_DATA_V2_PREFIX}${canvasUuid}`,
        `${CANVAS_CACHE_GRID_PREFIX}${canvasUuid}`,
        `${CANVAS_CACHE_PREVIEW_PREFIX}${canvasUuid}`
      );
      if (chunks && chunks.length > 0) {
        for (const [cx, cy] of chunks) {
          keys.push(`${CANVAS_CACHE_CHUNK_PREFIX}${canvasUuid}:${cx}:${cy}`);
        }
      } else {
        for (let cy = 0; cy < 8; cy += 1) {
          for (let cx = 0; cx < 8; cx += 1) {
            keys.push(`${CANVAS_CACHE_CHUNK_PREFIX}${canvasUuid}:${cx}:${cy}`);
          }
        }
      }
    }
    if (placementUuid) {
      keys.push(
        `${PLACEMENT_PREVIEW_CACHE_PREFIX}${placementUuid}`,
        `${ADMIN_PLACEMENT_PREVIEW_CACHE_PREFIX}${placementUuid}`
      );
    }
    await redis.del(...keys);
    if (canvasUuid) {
      await redis.publish(
        CACHE_INVAL_CHANNEL,
        JSON.stringify({
          canvasUuid,
          chunks,
          placementUuids: placementUuid ? [placementUuid] : undefined,
          scope: 'canvas_pixels',
        })
      );
    }
  } catch {}
}

async function listAdminDesignsHandler(req: Request, res: Response): Promise<void> {
  try {
    const resolved = await resolveDesignsAppScope(req, res);
    if (!resolved) return;

    const canvasFilter = typeof req.query.canvas === 'string' ? req.query.canvas.trim() : '';
    const visibilityFilter = typeof req.query.visibility === 'string' ? req.query.visibility.trim().toLowerCase() : 'all';
    const search = typeof req.query.search === 'string' ? req.query.search.trim().toLowerCase() : '';

    const hasPagination = req.query.limit !== undefined || req.query.offset !== undefined;
    const safeLimit = hasPagination ? Math.min(100, Math.max(1, Math.floor(Number(req.query.limit) || 25))) : 200;
    const safeOffset = hasPagination ? Math.max(0, Math.floor(Number(req.query.offset) || 0)) : 0;
    const queryLimit = hasPagination ? safeLimit + 1 : safeLimit;

    const whereParts: string[] = ["p.status = 'completed'"];
    const whereParams: any[] = [];

    if (canvasFilter && canvasFilter !== 'all') {
      whereParts.push('c.uuid = ?');
      whereParams.push(canvasFilter);
    }

    if (visibilityFilter === 'visible') {
      whereParts.push('p.is_hidden = 0');
    } else if (visibilityFilter === 'hidden') {
      whereParts.push('p.is_hidden = 1');
    }

    if (search) {
      const searchLike = `%${search}%`;
      const [matchingUserRows] = await centralPool.execute<RowDataPacket[]>(
        'SELECT id FROM users WHERE LOWER(username) LIKE ? OR LOWER(email) LIKE ? LIMIT 500',
        [searchLike, searchLike]
      );
      const matchingUserIds = matchingUserRows
        .map((row) => Number(row.id))
        .filter((id) => id > 0);

      let searchClause = "(LOWER(COALESCE(p.title, '')) LIKE ? OR LOWER(COALESCE(p.link_url, '')) LIKE ? OR LOWER(c.name) LIKE ? OR LOWER(p.uuid) LIKE ? OR LOWER(COALESCE(p.hidden_reason, '')) LIKE ?";
      whereParams.push(searchLike, searchLike, searchLike, searchLike, searchLike);

      if (matchingUserIds.length > 0) {
        const userPlaceholders = matchingUserIds.map(() => '?').join(', ');
        searchClause += ` OR p.user_id IN (${userPlaceholders})`;
        whereParams.push(...matchingUserIds);
      }

      searchClause += ')';
      whereParts.push(searchClause);
    }

    const [[canvasRows], [summaryRows], [rawDesignRows]] = await Promise.all([
      resolved.dbPool.execute<RowDataPacket[]>(
        'SELECT uuid, name FROM canvases ORDER BY created_at ASC, id ASC'
      ),
      resolved.dbPool.execute<RowDataPacket[]>(
        `SELECT
           COUNT(*) AS total_designs,
           COALESCE(SUM(CASE WHEN is_hidden = 1 THEN 1 ELSE 0 END), 0) AS hidden_designs,
           COALESCE(SUM(pixel_count), 0) AS total_pixels
         FROM canvas_placements
         WHERE status = 'completed'`
      ),
      resolved.dbPool.execute<AdminDesignRow[]>(
        `SELECT
           p.id,
           p.uuid,
           p.canvas_id,
           p.user_id,
           p.title,
           p.link_url,
           p.original_filename,
           p.mime_type,
           p.s3_key,
           p.s3_url,
           p.file_size_bytes,
           p.x,
           p.y,
           p.width,
           p.height,
           p.pixel_count,
           p.amount_cents,
           p.currency,
           p.is_hidden,
           p.hidden_at,
           p.hidden_reason,
           p.hidden_by_user_id,
           p.hover_count,
           p.click_count,
           p.redirect_count,
           p.created_at,
           p.completed_at,
           c.uuid AS canvas_uuid,
           c.name AS canvas_name,
           c.canvas_type AS canvas_type,
           COALESCE(r.reports_pending, 0) AS reports_pending,
           COALESCE(r.reports_total, 0) AS reports_total
         FROM canvas_placements p
         INNER JOIN canvases c ON c.id = p.canvas_id
         LEFT JOIN (
           SELECT
             placement_id,
             COUNT(*) AS reports_total,
             SUM(CASE WHEN status = 'pending' THEN 1 ELSE 0 END) AS reports_pending
           FROM placement_reports
           GROUP BY placement_id
         ) r ON r.placement_id = p.id
         WHERE ${whereParts.join(' AND ')}
         ORDER BY COALESCE(p.completed_at, p.created_at) DESC, p.id DESC
         LIMIT ${queryLimit} OFFSET ${safeOffset}`,
        whereParams
      ),
    ]);

    const hasMore = hasPagination && rawDesignRows.length > safeLimit;
    const designRows = hasMore ? rawDesignRows.slice(0, safeLimit) : rawDesignRows;

    const userIds = Array.from(
      new Set(
        designRows
          .map((row) => (row.user_id ? Number(row.user_id) : 0))
          .filter((id) => id > 0)
      )
    );

    const userMap = new Map<number, { email: string; username: string }>();
    if (userIds.length > 0) {
      const placeholders = userIds.map(() => '?').join(', ');
      const [users] = await centralPool.execute<RowDataPacket[]>(
        `SELECT id, username, email FROM users WHERE id IN (${placeholders})`,
        userIds
      );
      for (const u of users) {
        userMap.set(Number(u.id), {
          email: String(u.email || ''),
          username: String(u.username || ''),
        });
      }
    }

    const totalDesigns = Number(summaryRows[0]?.total_designs || 0);
    const hiddenDesigns = Number(summaryRows[0]?.hidden_designs || 0);
    const visibleDesigns = Math.max(0, totalDesigns - hiddenDesigns);
    const totalPixels = Number(summaryRows[0]?.total_pixels || 0);

    const pagedDesigns = designRows.map((row) => {
      const ownerId = row.user_id ? Number(row.user_id) : null;
      const owner = ownerId ? userMap.get(ownerId) || null : null;
      return {
        amount_cents: Number(row.amount_cents) || 0,
        canvas_name: String(row.canvas_name || ''),
        canvas_type: String(row.canvas_type || 'logo').toLowerCase(),
        canvas_uuid: String(row.canvas_uuid || ''),
        click_count: Number(row.click_count) || 0,
        completed_at: row.completed_at ? String(row.completed_at) : null,
        created_at: String(row.created_at || ''),
        currency: String(row.currency || 'USD'),
        file_size_bytes: Number(row.file_size_bytes) || 0,
        height: Number(row.height) || 1,
        hidden_at: row.hidden_at ? String(row.hidden_at) : null,
        hidden_reason: row.hidden_reason ? String(row.hidden_reason) : null,
        hover_count: Number(row.hover_count) || 0,
        is_hidden: Boolean(row.is_hidden),
        link_url: row.link_url ? String(row.link_url) : null,
        mime_type: String(row.mime_type || ''),
        original_filename: String(row.original_filename || ''),
        owner_email: owner?.email || '',
        owner_username: owner?.username || (ownerId ? `User #${ownerId}` : 'Unknown'),
        pixel_count: Number(row.pixel_count) || 0,
        redirect_count: Number(row.redirect_count) || 0,
        reports_pending: Number(row.reports_pending) || 0,
        reports_total: Number(row.reports_total) || 0,
        s3_url: String(row.s3_url || ''),
        title: row.title ? String(row.title) : null,
        user_id: ownerId,
        uuid: String(row.uuid || ''),
        width: Number(row.width) || 1,
        x: Number(row.x) || 0,
        y: Number(row.y) || 0,
      };
    });

    sendSuccess(res, {
      appBaseUrl: resolved.app.base_url || '',
      canvases: canvasRows.map((c) => ({
        name: String(c.name || ''),
        uuid: String(c.uuid || ''),
      })),
      designs: pagedDesigns,
      hasMore,
      summary: {
        hiddenDesigns,
        totalDesigns,
        totalPixels,
        visibleDesigns,
      },
    });
  } catch (error) {
    logger.app.error('[AdminDesigns] Error listing designs:', error);
    sendError(res, 'Failed to load designs.', 500);
  }
}

async function getAdminDesignPreviewHandler(req: Request, res: Response): Promise<void> {
  try {
    const resolved = await resolveDesignsAppScope(req, res);
    if (!resolved) return;

    const designUuid = String(req.params.uuid || '').trim();
    if (!DESIGN_UUID_REGEX.test(designUuid)) {
      sendError(res, 'Invalid design UUID.', 400);
      return;
    }

    const cacheKey = `${ADMIN_PLACEMENT_PREVIEW_CACHE_PREFIX}${designUuid}`;
    let png: Buffer | null = null;
    if (isRedisReady()) {
      try {
        const cached = await getRedisClient().getBuffer(cacheKey);
        if (cached && cached.length > 0) {
          png = cached;
        }
      } catch {}
    }

    if (!png) {
      const [rows] = await resolved.dbPool.execute<RowDataPacket[]>(
        `SELECT x, y, width, height, pixels_json
         FROM canvas_placements
         WHERE uuid = ? AND status = 'completed'
         LIMIT 1`,
        [designUuid]
      );

      if (rows.length === 0) {
        sendError(res, 'Design not found.', 404);
        return;
      }

      const row = rows[0];
      const rectX = Number(row.x) || 0;
      const rectY = Number(row.y) || 0;
      const width = Math.max(1, Number(row.width) || 1);
      const height = Math.max(1, Number(row.height) || 1);
      const rgbBuffer = new Uint8Array(width * height * 3);
      rgbBuffer.fill(255);

      let parsedPixels: Array<{ color: string; x: number; y: number }> = [];
      try {
        const raw = JSON.parse(String(row.pixels_json || '[]'));
        if (Array.isArray(raw)) {
          parsedPixels = raw;
        }
      } catch {}

      for (const px of parsedPixels) {
        const lx = Number(px.x) - rectX;
        const ly = Number(px.y) - rectY;
        if (lx < 0 || lx >= width || ly < 0 || ly >= height) {
          continue;
        }
        const [r, g, b] = parseHexColorToRgb(String(px.color || '#000000'));
        const offset = (ly * width + lx) * 3;
        rgbBuffer[offset] = r;
        rgbBuffer[offset + 1] = g;
        rgbBuffer[offset + 2] = b;
      }

      png = encodeRgbPng(width, height, rgbBuffer);
      if (isRedisReady()) {
        try {
          await getRedisClient().set(cacheKey, png, 'EX', 604800);
        } catch {}
      }
    }

    const etag = `W/"apl-${crypto.createHash('sha256').update(png).digest('hex').slice(0, 16)}"`;
    res.setHeader('ETag', etag);
    res.setHeader('Content-Type', 'image/png');
    res.setHeader('Cache-Control', 'private, max-age=31536000, immutable');

    const ifNoneMatch = req.headers['if-none-match'];
    if (ifNoneMatch) {
      const target = etag.replace(/^W\//i, '');
      const rawHeader = Array.isArray(ifNoneMatch) ? ifNoneMatch.join(',') : ifNoneMatch;
      const matched = rawHeader
        .split(',')
        .map((part) => part.trim())
        .some((candidate) => candidate === '*' || candidate.replace(/^W\//i, '') === target);
      if (matched) {
        res.status(304).end();
        return;
      }
    }

    res.status(200).send(png);
  } catch (error) {
    logger.app.error('[AdminDesigns] Error rendering design preview:', error);
    sendError(res, 'Failed to render design preview.', 500);
  }
}

async function toggleAdminDesignVisibilityHandler(req: Request, res: Response): Promise<void> {
  try {
    const resolved = await resolveDesignsAppScope(req, res);
    if (!resolved) return;

    const designUuid = String(req.params.uuid || '').trim();
    if (!DESIGN_UUID_REGEX.test(designUuid)) {
      sendError(res, 'Invalid design UUID.', 400);
      return;
    }

    if (typeof req.body?.isHidden !== 'boolean') {
      sendError(res, 'Boolean isHidden is required.', 400);
      return;
    }

    const isHidden = Boolean(req.body.isHidden);
    const reasonRaw = typeof req.body?.reason === 'string' ? req.body.reason.replace(/[\0\r\n\t]+/g, ' ').trim() : '';
    const hiddenReason = isHidden ? (reasonRaw.slice(0, 255) || null) : null;

    const [rows] = await resolved.dbPool.execute<RowDataPacket[]>(
      `SELECT p.id, p.uuid, p.canvas_id, p.user_id, p.title, p.status, p.x, p.y, p.width, p.height, c.uuid AS canvas_uuid, c.name AS canvas_name
       FROM canvas_placements p
       INNER JOIN canvases c ON c.id = p.canvas_id
       WHERE p.uuid = ?
       LIMIT 1`,
      [designUuid]
    );

    if (rows.length === 0 || rows[0].status !== 'completed') {
      sendError(res, 'Design not found.', 404);
      return;
    }

    const design = rows[0];
    const session = getAdminSession(req);

    if (isHidden) {
      await resolved.dbPool.execute(
        'UPDATE canvas_placements SET is_hidden = TRUE, hidden_at = NOW(), hidden_reason = ?, hidden_by_user_id = ? WHERE id = ?',
        [hiddenReason, session.user.id, Number(design.id)]
      );
    } else {
      await resolved.dbPool.execute(
        'UPDATE canvas_placements SET is_hidden = FALSE, hidden_at = NULL, hidden_reason = NULL, hidden_by_user_id = NULL WHERE id = ?',
        [Number(design.id)]
      );
    }

    await resolved.dbPool.execute(
      'UPDATE canvases SET updated_at = CURRENT_TIMESTAMP WHERE id = ?',
      [Number(design.canvas_id)]
    );

    const canvasUuid = String(design.canvas_uuid || '');
    const affectedChunks = getAffectedChunksForRect(
      Number(design.x) || 0,
      Number(design.y) || 0,
      Number(design.width) || 1,
      Number(design.height) || 1
    );
    await invalidateCanvasPixelsCache(canvasUuid, affectedChunks, designUuid);

    await recordAdminAuditLog({
      action: isHidden ? 'design.hide' : 'design.show',
      actorUserId: session.user.id,
      appId: resolved.app.id,
      details: {
        canvasName: String(design.canvas_name || ''),
        canvasUuid,
        hiddenReason,
        isHidden,
        title: design.title ? String(design.title) : null,
        uuid: designUuid,
      },
      ipAddress: getClientIp(req),
      resourceId: designUuid,
      resourceType: 'canvas_design',
      targetUserId: design.user_id ? Number(design.user_id) : null,
    });

    if (design.user_id) {
      try {
        const [ownerRows] = await centralPool.execute<RowDataPacket[]>(
          'SELECT email, username FROM users WHERE id = ? LIMIT 1',
          [Number(design.user_id)]
        );
        if (ownerRows.length > 0 && ownerRows[0].email) {
          const appBaseUrl = String(resolved.app.base_url || '').replace(/\/+$/, '');
          await sendDesignModerationEmail({
            action: isHidden ? 'hidden' : 'restored',
            canvasName: String(design.canvas_name || ''),
            designTitle: design.title ? String(design.title) : null,
            designsUrl: appBaseUrl ? `${appBaseUrl}/designs` : '',
            reason: hiddenReason,
            toEmail: String(ownerRows[0].email),
            username: String(ownerRows[0].username || 'User'),
          });
        }
      } catch (mailErr) {
        logger.app.warn('[AdminDesigns] Failed to send design moderation email:', mailErr);
      }
    }

    sendSuccess(res, {
      hiddenReason,
      isHidden,
      uuid: designUuid,
    });
  } catch (error) {
    logger.app.error('[AdminDesigns] Error toggling design visibility:', error);
    sendError(res, 'Failed to update design visibility.', 500);
  }
}

async function deleteAdminDesignHandler(req: Request, res: Response): Promise<void> {
  try {
    const resolved = await resolveDesignsAppScope(req, res);
    if (!resolved) return;

    const designUuid = String(req.params.uuid || '').trim();
    if (!DESIGN_UUID_REGEX.test(designUuid)) {
      sendError(res, 'Invalid design UUID.', 400);
      return;
    }

    const conn = await resolved.dbPool.getConnection();
    let rollbackHandled = false;
    let s3KeyToDelete = '';
    let canvasUuid = '';
    let canvasName = '';
    let designTitle: string | null = null;
    let ownerUserId: number | null = null;
    let pixelCount = 0;
    let affectedChunks: Array<[number, number]> = [];

    try {
      await conn.beginTransaction();

      const [rows] = await conn.query<RowDataPacket[]>(
        `SELECT p.id, p.uuid, p.canvas_id, p.user_id, p.title, p.s3_key, p.pixel_count, p.status,
                p.x, p.y, p.width, p.height,
                c.uuid AS canvas_uuid, c.name AS canvas_name
         FROM canvas_placements p
         INNER JOIN canvases c ON c.id = p.canvas_id
         WHERE p.uuid = ?
         LIMIT 1
         FOR UPDATE`,
        [designUuid]
      );

      if (rows.length === 0 || rows[0].status !== 'completed') {
        await conn.rollback();
        rollbackHandled = true;
        sendError(res, 'Design not found.', 404);
        return;
      }

      const design = rows[0];
      const placementId = Number(design.id);
      const canvasId = Number(design.canvas_id);
      s3KeyToDelete = design.s3_key ? String(design.s3_key) : '';
      canvasUuid = String(design.canvas_uuid || '');
      canvasName = String(design.canvas_name || '');
      designTitle = design.title ? String(design.title) : null;
      ownerUserId = design.user_id ? Number(design.user_id) : null;
      pixelCount = Number(design.pixel_count) || 0;
      affectedChunks = getAffectedChunksForRect(
        Number(design.x) || 0,
        Number(design.y) || 0,
        Number(design.width) || 1,
        Number(design.height) || 1
      );

      const [delResult] = await conn.query<ResultSetHeader>('DELETE FROM canvas_pixels WHERE placement_id = ?', [placementId]);
      await conn.query('DELETE FROM canvas_placements WHERE id = ?', [placementId]);
      await conn.query(
        'UPDATE canvases SET placed_pixels_count = GREATEST(0, CAST(placed_pixels_count AS SIGNED) - ?), updated_at = CURRENT_TIMESTAMP WHERE id = ?',
        [Number(delResult.affectedRows || 0), canvasId]
      );

      await conn.commit();
    } catch (err) {
      if (!rollbackHandled) {
        try {
          await conn.rollback();
        } catch {}
      }
      throw err;
    } finally {
      conn.release();
    }

    if (s3KeyToDelete) {
      await deleteFromS3(s3KeyToDelete).catch(() => {});
    }

    await invalidateCanvasPixelsCache(canvasUuid, affectedChunks, designUuid);

    const session = getAdminSession(req);
    await recordAdminAuditLog({
      action: 'design.delete',
      actorUserId: session.user.id,
      appId: resolved.app.id,
      details: {
        canvasName,
        canvasUuid,
        pixelCount,
        title: designTitle,
        uuid: designUuid,
      },
      ipAddress: getClientIp(req),
      resourceId: designUuid,
      resourceType: 'canvas_design',
      targetUserId: ownerUserId,
    });

    sendSuccess(res, {
      deletedUuid: designUuid,
    });
  } catch (error) {
    logger.app.error('[AdminDesigns] Error deleting design:', error);
    sendError(res, 'Failed to delete design.', 500);
  }
}

async function listAdminDesignReportsHandler(req: Request, res: Response): Promise<void> {
  try {
    const resolved = await resolveDesignsAppScope(req, res);
    if (!resolved) return;

    const designUuid = String(req.params.uuid || '').trim();
    if (!DESIGN_UUID_REGEX.test(designUuid)) {
      sendError(res, 'Invalid design UUID.', 400);
      return;
    }

    const [designRows] = await resolved.dbPool.execute<RowDataPacket[]>(
      `SELECT p.id, p.uuid, p.title, p.is_hidden, p.status, c.uuid AS canvas_uuid, c.name AS canvas_name
       FROM canvas_placements p
       INNER JOIN canvases c ON c.id = p.canvas_id
       WHERE p.uuid = ?
       LIMIT 1`,
      [designUuid]
    );

    if (designRows.length === 0 || designRows[0].status !== 'completed') {
      sendError(res, 'Design not found.', 404);
      return;
    }

    const design = designRows[0];
    const placementId = Number(design.id);

    const statusFilter = typeof req.query.status === 'string' ? req.query.status.trim().toLowerCase() : 'all';
    const search = typeof req.query.search === 'string' ? req.query.search.trim().toLowerCase() : '';
    const hasPagination = req.query.limit !== undefined || req.query.offset !== undefined;
    const safeLimit = hasPagination ? Math.min(100, Math.max(1, Math.floor(Number(req.query.limit) || 25))) : 200;
    const safeOffset = hasPagination ? Math.max(0, Math.floor(Number(req.query.offset) || 0)) : 0;
    const queryLimit = hasPagination ? safeLimit + 1 : safeLimit;

    const whereParts: string[] = ['pr.placement_id = ?'];
    const whereParams: any[] = [placementId];

    if (statusFilter === 'pending' || statusFilter === 'resolved' || statusFilter === 'dismissed') {
      whereParts.push('pr.status = ?');
      whereParams.push(statusFilter);
    }

    if (search) {
      const searchLike = `%${search}%`;
      const [matchingUserRows] = await centralPool.execute<RowDataPacket[]>(
        'SELECT id FROM users WHERE LOWER(username) LIKE ? OR LOWER(email) LIKE ? LIMIT 500',
        [searchLike, searchLike]
      );
      const matchingUserIds = matchingUserRows
        .map((row) => Number(row.id))
        .filter((id) => id > 0);

      let searchClause = "(LOWER(pr.reason) LIKE ? OR LOWER(COALESCE(pr.details, '')) LIKE ? OR LOWER(COALESCE(pr.resolution_note, '')) LIKE ? OR LOWER(pr.status) LIKE ? OR LOWER(pr.uuid) LIKE ?";
      whereParams.push(searchLike, searchLike, searchLike, searchLike, searchLike);

      if (matchingUserIds.length > 0) {
        const userPlaceholders = matchingUserIds.map(() => '?').join(', ');
        searchClause += ` OR pr.reporter_user_id IN (${userPlaceholders})`;
        whereParams.push(...matchingUserIds);
      }

      searchClause += ')';
      whereParts.push(searchClause);
    }

    const [[summaryRows], [rawReportRows]] = await Promise.all([
      resolved.dbPool.execute<RowDataPacket[]>(
        `SELECT
           COUNT(*) AS total,
           COALESCE(SUM(CASE WHEN status = 'pending' THEN 1 ELSE 0 END), 0) AS pending,
           COALESCE(SUM(CASE WHEN status = 'resolved' THEN 1 ELSE 0 END), 0) AS resolved,
           COALESCE(SUM(CASE WHEN status = 'dismissed' THEN 1 ELSE 0 END), 0) AS dismissed
         FROM placement_reports
         WHERE placement_id = ?`,
        [placementId]
      ),
      resolved.dbPool.execute<RowDataPacket[]>(
        `SELECT
           pr.id,
           pr.uuid,
           pr.placement_id,
           pr.canvas_id,
           pr.reporter_user_id,
           pr.reason,
           pr.details,
           pr.status,
           pr.reviewed_by_user_id,
           pr.reviewed_at,
           pr.resolution_note,
           pr.created_at,
           pr.updated_at
         FROM placement_reports pr
         WHERE ${whereParts.join(' AND ')}
         ORDER BY CASE WHEN pr.status = 'pending' THEN 0 ELSE 1 END ASC, pr.created_at DESC, pr.id DESC
         LIMIT ${queryLimit} OFFSET ${safeOffset}`,
        whereParams
      ),
    ]);

    const hasMore = hasPagination && rawReportRows.length > safeLimit;
    const reportRows = hasMore ? rawReportRows.slice(0, safeLimit) : rawReportRows;

    const userIds = Array.from(
      new Set(
        reportRows
          .flatMap((row) => [
            row.reporter_user_id ? Number(row.reporter_user_id) : 0,
            row.reviewed_by_user_id ? Number(row.reviewed_by_user_id) : 0,
          ])
          .filter((id) => id > 0)
      )
    );

    const userMap = new Map<number, { email: string; username: string }>();
    if (userIds.length > 0) {
      const placeholders = userIds.map(() => '?').join(', ');
      const [users] = await centralPool.execute<RowDataPacket[]>(
        `SELECT id, username, email FROM users WHERE id IN (${placeholders})`,
        userIds
      );
      for (const u of users) {
        userMap.set(Number(u.id), {
          email: String(u.email || ''),
          username: String(u.username || ''),
        });
      }
    }

    const reports = reportRows.map((row) => {
      const reporterId = row.reporter_user_id ? Number(row.reporter_user_id) : null;
      const reviewerId = row.reviewed_by_user_id ? Number(row.reviewed_by_user_id) : null;
      const reporter = reporterId ? userMap.get(reporterId) || null : null;
      const reviewer = reviewerId ? userMap.get(reviewerId) || null : null;
      return {
        created_at: String(row.created_at || ''),
        details: row.details ? String(row.details) : null,
        reason: String(row.reason || 'other'),
        reporter_email: reporter?.email || null,
        reporter_user_id: reporterId,
        reporter_username: reporter?.username || null,
        resolution_note: row.resolution_note ? String(row.resolution_note) : null,
        reviewed_at: row.reviewed_at ? String(row.reviewed_at) : null,
        reviewer_username: reviewer?.username || null,
        status: String(row.status || 'pending'),
        uuid: String(row.uuid || ''),
      };
    });

    sendSuccess(res, {
      design: {
        canvas_name: String(design.canvas_name || ''),
        canvas_uuid: String(design.canvas_uuid || ''),
        is_hidden: Boolean(design.is_hidden),
        title: design.title ? String(design.title) : null,
        uuid: String(design.uuid || ''),
      },
      hasMore,
      reports,
      summary: {
        dismissed: Number(summaryRows[0]?.dismissed || 0),
        pending: Number(summaryRows[0]?.pending || 0),
        resolved: Number(summaryRows[0]?.resolved || 0),
        total: Number(summaryRows[0]?.total || 0),
      },
    });
  } catch (error) {
    logger.app.error('[AdminDesigns] Error listing design reports:', error);
    sendError(res, 'Failed to load design reports.', 500);
  }
}

async function updateAdminDesignReportStatusHandler(req: Request, res: Response): Promise<void> {
  try {
    const resolved = await resolveDesignsAppScope(req, res);
    if (!resolved) return;

    const designUuid = String(req.params.uuid || '').trim();
    const reportUuid = String(req.params.reportUuid || '').trim();
    if (!DESIGN_UUID_REGEX.test(designUuid) || !DESIGN_UUID_REGEX.test(reportUuid)) {
      sendError(res, 'Invalid identifier.', 400);
      return;
    }

    const nextStatus = typeof req.body?.status === 'string' ? req.body.status.trim().toLowerCase() : '';
    if (nextStatus !== 'pending' && nextStatus !== 'resolved' && nextStatus !== 'dismissed') {
      sendError(res, 'Invalid report status.', 400);
      return;
    }

    const noteRaw = typeof req.body?.resolutionNote === 'string'
      ? req.body.resolutionNote.replace(/[\0\r\n\t]+/g, ' ').trim()
      : '';
    const resolutionNote = noteRaw ? noteRaw.slice(0, 255) : null;

    const [rows] = await resolved.dbPool.execute<RowDataPacket[]>(
      `SELECT pr.id, pr.uuid, pr.status, p.uuid AS design_uuid, p.user_id AS owner_user_id
       FROM placement_reports pr
       INNER JOIN canvas_placements p ON p.id = pr.placement_id
       WHERE pr.uuid = ? AND p.uuid = ?
       LIMIT 1`,
      [reportUuid, designUuid]
    );

    if (rows.length === 0) {
      sendError(res, 'Report not found.', 404);
      return;
    }

    const session = getAdminSession(req);
    const reportId = Number(rows[0].id);

    if (nextStatus === 'pending') {
      await resolved.dbPool.execute(
        'UPDATE placement_reports SET status = ?, reviewed_by_user_id = NULL, reviewed_at = NULL, resolution_note = NULL WHERE id = ?',
        ['pending', reportId]
      );
    } else {
      await resolved.dbPool.execute(
        'UPDATE placement_reports SET status = ?, reviewed_by_user_id = ?, reviewed_at = NOW(), resolution_note = ? WHERE id = ?',
        [nextStatus, session.user.id, resolutionNote, reportId]
      );
    }

    await recordAdminAuditLog({
      action: 'design.report.update',
      actorUserId: session.user.id,
      appId: resolved.app.id,
      details: {
        designUuid,
        reportUuid,
        resolutionNote: nextStatus === 'pending' ? null : resolutionNote,
        status: nextStatus,
      },
      ipAddress: getClientIp(req),
      resourceId: reportUuid,
      resourceType: 'placement_report',
      targetUserId: rows[0].owner_user_id ? Number(rows[0].owner_user_id) : null,
    });

    sendSuccess(res, {
      designUuid,
      reportUuid,
      resolutionNote: nextStatus === 'pending' ? null : resolutionNote,
      status: nextStatus,
    });
  } catch (error) {
    logger.app.error('[AdminDesigns] Error updating design report status:', error);
    sendError(res, 'Failed to update report status.', 500);
  }
}

export {
  deleteAdminDesignHandler,
  getAdminDesignPreviewHandler,
  listAdminDesignReportsHandler,
  listAdminDesignsHandler,
  toggleAdminDesignVisibilityHandler,
  updateAdminDesignReportStatusHandler
};
