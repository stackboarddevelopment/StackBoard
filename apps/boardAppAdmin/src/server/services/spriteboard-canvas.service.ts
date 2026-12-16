import {
  CANVAS_SIZE_PRESETS,
  CANVAS_TEMPLATE_CATALOG,
  type CanvasSizePreset,
  type CanvasSnapshotPixelInput,
  type CanvasTemplateItem,
  acquireDistributedLock,
  buildCanvasSnapshotArtifacts,
  findCanvasSizePreset,
  isValidCanvasTemplateForSize,
  releaseDistributedLock,
  resolveCanvasTemplateFilePath,
} from '@boardstack/shared/server';
import crypto from 'crypto';
import { deleteFromS3, uploadToS3 } from './s3.service.js';
import { getAppByCode } from './admin-rbac.service.js';
import { getAppDatabasePool } from '../config/database.config.js';
import { getRedisClient } from '../config/redis.config.js';
import { logger } from '../utils/logger.js';
import type { Pool, ResultSetHeader, RowDataPacket } from 'mysql2/promise';

const DEFAULT_PIXEL_PRICE_CENTS = 100;
const MAX_CANVASES = 10;
const MAX_CANVAS_DIMENSION = 2000;
const MAX_PIXEL_PRICE_CENTS = 100000;
const MIN_CANVAS_DIMENSION = 512;
const MIN_PIXEL_PRICE_CENTS = 50;
const SNAPSHOT_PIXEL_BATCH_SIZE = 20000;
const SNAPSHOT_UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SPRITEBOARD_APP_CODE = 'spriteboard';
const SPRITEBOARD_CANVAS_LOCK_KEY = 'lock:spriteboard:canvases';
const SPRITEBOARD_EVENTS_CHANNEL = 'spriteboard:events';

class CanvasServiceError extends Error {
  public readonly code: string;
  public readonly statusCode: number;

  constructor(statusCode: number, code: string, message: string) {
    super(message);
    this.code = code;
    this.statusCode = statusCode;
  }
}

interface CanvasRow extends RowDataPacket {
  completed_at: string | null;
  created_at: string;
  created_by: number | null;
  height: number;
  id: number;
  is_active: number;
  is_completed: number;
  latest_snapshot_uuid: string | null;
  name: string;
  painted_pixels?: number;
  pixel_price_cents: number;
  template_image: string | null;
  updated_at: string;
  uuid: string;
  width: number;
}

interface CountRow extends RowDataPacket {
  total: number;
}

interface SnapshotPixelRow extends RowDataPacket {
  author_name: string | null;
  color: string;
  country: string;
  created_at: string;
  id: number;
  is_anonymous: number;
  message: string;
  title: string;
  x: number;
  y: number;
}

interface SnapshotRow extends RowDataPacket {
  created_at: string;
  created_by: number | null;
  data_key: string;
  data_size_bytes: number;
  height: number;
  id: number;
  image_key: string;
  name: string;
  painted_pixels: number;
  source_canvas_id: number | null;
  source_canvas_uuid: string | null;
  template_image: string | null;
  total_pixels: number;
  trigger_type: 'auto_completed' | 'manual';
  uuid: string;
  width: number;
}

interface SpriteboardSnapshotItem {
  created_at: string;
  created_by: number | null;
  data_key: string;
  data_size_bytes: number;
  height: number;
  id: number;
  image_key: string;
  name: string;
  painted_pixels: number;
  source_canvas_id: number | null;
  source_canvas_uuid: string | null;
  template_image: string | null;
  total_pixels: number;
  trigger_type: 'auto_completed' | 'manual';
  uuid: string;
  width: number;
}

interface SpriteboardCanvas {
  completed_at: string | null;
  created_at: string;
  created_by: number | null;
  height: number;
  id: number;
  is_active: boolean;
  is_completed: boolean;
  latest_snapshot_uuid: string | null;
  name: string;
  painted_pixels: number;
  pixel_price_cents: number;
  template_image: string | null;
  updated_at: string;
  uuid: string;
  width: number;
}

interface SpriteboardCanvasListResult {
  activeCanvas: SpriteboardCanvas | null;
  appId: number;
  canvases: SpriteboardCanvas[];
  limits: {
    defaultPixelPriceCents: number;
    maxActive: number;
    maxCanvases: number;
    maxDimension: number;
    maxPixelPriceCents: number;
    minDimension: number;
    minPixelPriceCents: number;
  };
  sizePresets: CanvasSizePreset[];
  templates: CanvasTemplateItem[];
}

function serializeCanvas(row: CanvasRow): SpriteboardCanvas {
  return {
    completed_at: row.completed_at ?? null,
    created_at: row.created_at,
    created_by: row.created_by !== null && row.created_by !== undefined ? Number(row.created_by) : null,
    height: Number(row.height),
    id: Number(row.id),
    is_active: Boolean(row.is_active),
    is_completed: Boolean(row.is_completed),
    latest_snapshot_uuid: row.latest_snapshot_uuid ? String(row.latest_snapshot_uuid) : null,
    name: String(row.name),
    painted_pixels: Number(row.painted_pixels || 0),
    pixel_price_cents: Number(row.pixel_price_cents ?? DEFAULT_PIXEL_PRICE_CENTS),
    template_image: row.template_image ? String(row.template_image) : null,
    updated_at: row.updated_at,
    uuid: String(row.uuid),
    width: Number(row.width),
  };
}

function serializeSnapshotRow(row: SnapshotRow): SpriteboardSnapshotItem {
  return {
    created_at: row.created_at,
    created_by: row.created_by !== null && row.created_by !== undefined ? Number(row.created_by) : null,
    data_key: String(row.data_key),
    data_size_bytes: Number(row.data_size_bytes || 0),
    height: Number(row.height),
    id: Number(row.id),
    image_key: String(row.image_key),
    name: String(row.name),
    painted_pixels: Number(row.painted_pixels || 0),
    source_canvas_id: row.source_canvas_id !== null && row.source_canvas_id !== undefined ? Number(row.source_canvas_id) : null,
    source_canvas_uuid: row.source_canvas_uuid ? String(row.source_canvas_uuid) : null,
    template_image: row.template_image ? String(row.template_image) : null,
    total_pixels: Number(row.total_pixels || 0),
    trigger_type: row.trigger_type === 'auto_completed' ? 'auto_completed' : 'manual',
    uuid: String(row.uuid),
    width: Number(row.width),
  };
}

async function getSpriteboardPoolAndAppId(): Promise<{ appId: number; pool: Pool }> {
  const app = await getAppByCode(SPRITEBOARD_APP_CODE);
  if (!app || !app.db_name) {
    throw new CanvasServiceError(503, 'SPRITEBOARD_APP_UNAVAILABLE', 'SpriteBoard database is not configured.');
  }
  return {
    appId: Number(app.id),
    pool: getAppDatabasePool(app.db_name),
  };
}

function validateCanvasInput(input: {
  height: unknown;
  name: unknown;
  pixelPriceCents?: unknown;
  templateImage?: unknown;
  width: unknown;
}): {
  height: number;
  name: string;
  pixelPriceCents: number;
  templateImage: string;
  width: number;
} {
  const name = String(input.name ?? '').trim();
  if (name.length < 1 || name.length > 120) {
    throw new CanvasServiceError(400, 'INVALID_CANVAS_NAME', 'Canvas name must be between 1 and 120 characters.');
  }

  const width = Number(input.width);
  const height = Number(input.height);
  const preset = Number.isInteger(width) && Number.isInteger(height) ? findCanvasSizePreset(width, height) : null;
  if (!preset) {
    throw new CanvasServiceError(
      400,
      'INVALID_CANVAS_SIZE',
      'Canvas size must match one of the supported fixed presets (512 to 2000 px).'
    );
  }

  const templateImage = typeof input.templateImage === 'string' ? input.templateImage.trim() : '';
  if (!templateImage || !isValidCanvasTemplateForSize(templateImage, preset.width, preset.height)) {
    throw new CanvasServiceError(
      400,
      'INVALID_TEMPLATE_IMAGE',
      'Please select a valid template image matching the chosen canvas size.'
    );
  }

  const rawPrice = input.pixelPriceCents === undefined || input.pixelPriceCents === null || input.pixelPriceCents === ''
    ? DEFAULT_PIXEL_PRICE_CENTS
    : Number(input.pixelPriceCents);

  if (!Number.isInteger(rawPrice) || rawPrice < MIN_PIXEL_PRICE_CENTS || rawPrice > MAX_PIXEL_PRICE_CENTS) {
    throw new CanvasServiceError(
      400,
      'INVALID_PIXEL_PRICE',
      `Pixel price must be an integer in cents between ${MIN_PIXEL_PRICE_CENTS} and ${MAX_PIXEL_PRICE_CENTS}.`
    );
  }

  return {
    height: preset.height,
    name,
    pixelPriceCents: rawPrice,
    templateImage,
    width: preset.width,
  };
}

async function withCanvasWriteLock<T>(fn: () => Promise<T>): Promise<T> {
  let redis: ReturnType<typeof getRedisClient> | null = null;
  let lockToken: string | null = null;
  try {
    redis = getRedisClient();
    lockToken = await acquireDistributedLock(redis as any, SPRITEBOARD_CANVAS_LOCK_KEY, 10);
  } catch (err) {
    logger.system.warn('[SpriteBoardCanvas] Redis lock unavailable, relying on database transaction:', err);
  }

  try {
    return await fn();
  } finally {
    if (redis && lockToken) {
      await releaseDistributedLock(redis as any, SPRITEBOARD_CANVAS_LOCK_KEY, lockToken).catch(() => {});
    }
  }
}

async function publishCanvasChangedEvent(
  action: 'activated' | 'completed' | 'created' | 'deactivated' | 'deleted' | 'updated',
  activeCanvas: SpriteboardCanvas | null,
  changedCanvasId: number
): Promise<void> {
  try {
    const redis = getRedisClient();
    const payload = JSON.stringify({
      action,
      activeCanvas,
      changedCanvasId,
      event: 'canvas:changed',
      timestamp: Date.now(),
    });
    await redis.publish(SPRITEBOARD_EVENTS_CHANNEL, payload);
  } catch (err) {
    logger.system.warn('[SpriteBoardCanvas] Failed to publish Redis canvas change event:', err);
  }
}

const CANVAS_SELECT_WITH_COUNTS = `
  SELECT
    c.id, c.uuid, c.name, c.width, c.height, c.pixel_price_cents, c.template_image,
    c.is_active, c.is_completed, c.completed_at, c.latest_snapshot_uuid,
    c.created_by, c.created_at, c.updated_at,
    COALESCE(cp.painted_pixels, 0) AS painted_pixels
  FROM canvases c
  LEFT JOIN (
    SELECT canvas_id, COUNT(*) AS painted_pixels
    FROM canvas_pixels
    GROUP BY canvas_id
  ) cp ON cp.canvas_id = c.id
`;

async function fetchActiveCanvas(pool: Pool): Promise<SpriteboardCanvas | null> {
  const [rows] = await pool.execute<CanvasRow[]>(
    `${CANVAS_SELECT_WITH_COUNTS} WHERE c.is_active = TRUE LIMIT 1`
  );
  return rows[0] ? serializeCanvas(rows[0]) : null;
}

async function fetchCanvasById(pool: Pool, id: number): Promise<SpriteboardCanvas | null> {
  const [rows] = await pool.execute<CanvasRow[]>(
    `${CANVAS_SELECT_WITH_COUNTS} WHERE c.id = ? LIMIT 1`,
    [id]
  );
  return rows[0] ? serializeCanvas(rows[0]) : null;
}

function getSpriteboardTemplatesCatalog(): {
  sizePresets: CanvasSizePreset[];
  templates: CanvasTemplateItem[];
} {
  return {
    sizePresets: CANVAS_SIZE_PRESETS,
    templates: CANVAS_TEMPLATE_CATALOG,
  };
}

function getSpriteboardTemplateImagePath(
  sizeKey: string,
  filename: string,
  variant: 'full' | 'thumb' = 'full'
): string | null {
  return resolveCanvasTemplateFilePath(sizeKey, filename, variant);
}

async function listSpriteboardCanvases(): Promise<SpriteboardCanvasListResult> {
  const { appId, pool } = await getSpriteboardPoolAndAppId();
  const [rows] = await pool.execute<CanvasRow[]>(
    `${CANVAS_SELECT_WITH_COUNTS} ORDER BY c.is_active DESC, c.created_at DESC, c.id DESC`
  );
  const canvases = rows.map(serializeCanvas);
  const activeCanvas = canvases.find((c) => c.is_active) || null;
  return {
    activeCanvas,
    appId,
    canvases,
    limits: {
      defaultPixelPriceCents: DEFAULT_PIXEL_PRICE_CENTS,
      maxActive: 1,
      maxCanvases: MAX_CANVASES,
      maxDimension: MAX_CANVAS_DIMENSION,
      maxPixelPriceCents: MAX_PIXEL_PRICE_CENTS,
      minDimension: MIN_CANVAS_DIMENSION,
      minPixelPriceCents: MIN_PIXEL_PRICE_CENTS,
    },
    sizePresets: CANVAS_SIZE_PRESETS,
    templates: CANVAS_TEMPLATE_CATALOG,
  };
}

async function createSpriteboardCanvas(params: {
  actorUserId: number | null;
  height: unknown;
  isActive?: boolean;
  name: unknown;
  pixelPriceCents?: unknown;
  templateImage?: unknown;
  width: unknown;
}): Promise<{ activeCanvas: SpriteboardCanvas | null; appId: number; canvas: SpriteboardCanvas }> {
  const { height, name, pixelPriceCents, templateImage, width } = validateCanvasInput({
    height: params.height,
    name: params.name,
    pixelPriceCents: params.pixelPriceCents,
    templateImage: params.templateImage,
    width: params.width,
  });
  const shouldActivate = Boolean(params.isActive);
  const { appId, pool } = await getSpriteboardPoolAndAppId();

  return withCanvasWriteLock(async () => {
    const conn = await pool.getConnection();
    let insertedId = 0;
    try {
      await conn.beginTransaction();

      const [countRows] = await conn.execute<CountRow[]>(
        'SELECT COUNT(*) AS total FROM canvases FOR UPDATE'
      );
      const total = Number(countRows[0]?.total || 0);
      if (total >= MAX_CANVASES) {
        throw new CanvasServiceError(
          409,
          'MAX_CANVASES_REACHED',
          `Maximum limit of ${MAX_CANVASES} canvases has been reached.`
        );
      }

      if (shouldActivate) {
        await conn.execute('UPDATE canvases SET is_active = FALSE WHERE is_active = TRUE');
      }

      const canvasUuid = crypto.randomUUID();
      const [result] = await conn.execute<ResultSetHeader>(
        `INSERT INTO canvases (uuid, name, width, height, pixel_price_cents, template_image, is_active, created_by)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [canvasUuid, name, width, height, pixelPriceCents, templateImage, shouldActivate ? 1 : 0, params.actorUserId ?? null]
      );
      insertedId = result.insertId;
      await conn.commit();
    } catch (err) {
      await conn.rollback();
      throw err;
    } finally {
      conn.release();
    }

    const canvas = await fetchCanvasById(pool, insertedId);
    if (!canvas) {
      throw new CanvasServiceError(500, 'CANVAS_CREATE_FAILED', 'Failed to retrieve newly created canvas.');
    }

    const activeCanvas = await fetchActiveCanvas(pool);
    await publishCanvasChangedEvent(shouldActivate ? 'activated' : 'created', activeCanvas, canvas.id);

    return { activeCanvas, appId, canvas };
  });
}

async function updateSpriteboardCanvas(params: {
  height: unknown;
  id: number;
  name: unknown;
  pixelPriceCents?: unknown;
  templateImage?: unknown;
  width: unknown;
}): Promise<{ activeCanvas: SpriteboardCanvas | null; appId: number; canvas: SpriteboardCanvas }> {
  const { height, name, pixelPriceCents, templateImage, width } = validateCanvasInput({
    height: params.height,
    name: params.name,
    pixelPriceCents: params.pixelPriceCents,
    templateImage: params.templateImage,
    width: params.width,
  });
  const { appId, pool } = await getSpriteboardPoolAndAppId();

  return withCanvasWriteLock(async () => {
    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();

      const [existingRows] = await conn.execute<CanvasRow[]>(
        'SELECT id, uuid, name, width, height, pixel_price_cents, template_image, is_active, created_by, created_at, updated_at FROM canvases WHERE id = ? FOR UPDATE',
        [params.id]
      );
      if (!existingRows[0]) {
        throw new CanvasServiceError(404, 'CANVAS_NOT_FOUND', 'Canvas not found.');
      }

      await conn.execute(
        'UPDATE canvases SET name = ?, width = ?, height = ?, pixel_price_cents = ?, template_image = ? WHERE id = ?',
        [name, width, height, pixelPriceCents, templateImage, params.id]
      );
      await conn.commit();
    } catch (err) {
      await conn.rollback();
      throw err;
    } finally {
      conn.release();
    }

    const canvas = await fetchCanvasById(pool, params.id);
    if (!canvas) {
      throw new CanvasServiceError(404, 'CANVAS_NOT_FOUND', 'Canvas not found.');
    }

    const activeCanvas = await fetchActiveCanvas(pool);
    if (canvas.is_active) {
      await publishCanvasChangedEvent('updated', activeCanvas, canvas.id);
    }

    return { activeCanvas, appId, canvas };
  });
}

async function setSpriteboardCanvasActive(params: {
  active: boolean;
  id: number;
}): Promise<{ activeCanvas: SpriteboardCanvas | null; appId: number; canvas: SpriteboardCanvas }> {
  const { appId, pool } = await getSpriteboardPoolAndAppId();

  return withCanvasWriteLock(async () => {
    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();

      const [existingRows] = await conn.execute<CanvasRow[]>(
        'SELECT id, uuid, name, width, height, pixel_price_cents, template_image, is_active, created_by, created_at, updated_at FROM canvases WHERE id = ? FOR UPDATE',
        [params.id]
      );
      if (!existingRows[0]) {
        throw new CanvasServiceError(404, 'CANVAS_NOT_FOUND', 'Canvas not found.');
      }

      if (params.active) {
        await conn.execute('UPDATE canvases SET is_active = FALSE WHERE is_active = TRUE AND id <> ?', [params.id]);
        await conn.execute('UPDATE canvases SET is_active = TRUE WHERE id = ?', [params.id]);
      } else {
        await conn.execute('UPDATE canvases SET is_active = FALSE WHERE id = ?', [params.id]);
      }

      await conn.commit();
    } catch (err) {
      await conn.rollback();
      throw err;
    } finally {
      conn.release();
    }

    const canvas = await fetchCanvasById(pool, params.id);
    if (!canvas) {
      throw new CanvasServiceError(404, 'CANVAS_NOT_FOUND', 'Canvas not found.');
    }

    const activeCanvas = await fetchActiveCanvas(pool);
    await publishCanvasChangedEvent(params.active ? 'activated' : 'deactivated', activeCanvas, canvas.id);

    return { activeCanvas, appId, canvas };
  });
}

async function deleteSpriteboardCanvas(
  id: number
): Promise<{ activeCanvas: SpriteboardCanvas | null; appId: number; deletedCanvas: SpriteboardCanvas }> {
  const { appId, pool } = await getSpriteboardPoolAndAppId();

  return withCanvasWriteLock(async () => {
    const conn = await pool.getConnection();
    let deletedCanvas: SpriteboardCanvas | null = null;
    try {
      await conn.beginTransaction();

      const [existingRows] = await conn.execute<CanvasRow[]>(
        'SELECT id, uuid, name, width, height, pixel_price_cents, template_image, is_active, created_by, created_at, updated_at FROM canvases WHERE id = ? FOR UPDATE',
        [id]
      );
      if (!existingRows[0]) {
        throw new CanvasServiceError(404, 'CANVAS_NOT_FOUND', 'Canvas not found.');
      }

      deletedCanvas = serializeCanvas(existingRows[0]);
      await conn.execute('DELETE FROM canvases WHERE id = ?', [id]);
      await conn.commit();
    } catch (err) {
      await conn.rollback();
      throw err;
    } finally {
      conn.release();
    }

    const activeCanvas = await fetchActiveCanvas(pool);
    if (deletedCanvas.is_active) {
      await publishCanvasChangedEvent('deleted', null, deletedCanvas.id);
    }

    return { activeCanvas, appId, deletedCanvas };
  });
}

async function loadCanvasPixelsInBatches(pool: Pool, canvasId: number): Promise<CanvasSnapshotPixelInput[]> {
  const pixels: CanvasSnapshotPixelInput[] = [];
  let lastId = 0;

  while (true) {
    const [rows] = await pool.execute<SnapshotPixelRow[]>(
      `SELECT id, x, y, color, title, message, country, is_anonymous, author_name, created_at
       FROM canvas_pixels
       WHERE canvas_id = ? AND id > ?
       ORDER BY id ASC
       LIMIT ${SNAPSHOT_PIXEL_BATCH_SIZE}`,
      [canvasId, lastId]
    );
    if (rows.length === 0) {
      break;
    }

    for (const row of rows) {
      const isAnonymous = Boolean(row.is_anonymous);
      pixels.push({
        authorName: isAnonymous ? null : (row.author_name ? String(row.author_name) : null),
        color: String(row.color || '#ef4444'),
        country: String(row.country || ''),
        createdAt: row.created_at ? new Date(row.created_at).toISOString() : new Date().toISOString(),
        isAnonymous,
        message: String(row.message || ''),
        title: String(row.title || ''),
        x: Number(row.x),
        y: Number(row.y),
      });
      lastId = Number(row.id);
    }

    if (rows.length < SNAPSHOT_PIXEL_BATCH_SIZE) {
      break;
    }
  }

  return pixels;
}

async function listSpriteboardSnapshots(): Promise<{ appId: number; snapshots: SpriteboardSnapshotItem[] }> {
  const { appId, pool } = await getSpriteboardPoolAndAppId();
  const [rows] = await pool.execute<SnapshotRow[]>(
    `SELECT id, uuid, source_canvas_id, source_canvas_uuid, name, width, height, total_pixels, painted_pixels, template_image, trigger_type, image_key, data_key, data_size_bytes, created_by, created_at
     FROM canvas_snapshots
     ORDER BY created_at DESC, id DESC`
  );
  return {
    appId,
    snapshots: rows.map(serializeSnapshotRow),
  };
}

async function createManualSpriteboardSnapshot(params: {
  actorUserId: number | null;
  canvasId: number;
  markCompleted: boolean;
}): Promise<{
  activeCanvas: SpriteboardCanvas | null;
  appId: number;
  canvas: SpriteboardCanvas;
  snapshot: SpriteboardSnapshotItem;
}> {
  const { appId, pool } = await getSpriteboardPoolAndAppId();
  const lockKey = `lock:spriteboard:snapshot:${params.canvasId}`;
  let redis: ReturnType<typeof getRedisClient> | null = null;
  let lockToken: string | null = null;
  try {
    redis = getRedisClient();
    lockToken = await acquireDistributedLock(redis as any, lockKey, 120);
  } catch (err) {
    logger.system.warn('[SpriteBoardSnapshot] Redis lock unavailable, continuing without lock:', err);
  }

  try {
    const existingCanvas = await fetchCanvasById(pool, params.canvasId);
    if (!existingCanvas) {
      throw new CanvasServiceError(404, 'CANVAS_NOT_FOUND', 'Canvas not found.');
    }

    const pixels = await loadCanvasPixelsInBatches(pool, params.canvasId);
    const snapshotUuid = crypto.randomUUID();
    const createdAtIso = new Date().toISOString();

    const artifacts = buildCanvasSnapshotArtifacts({
      canvas: {
        height: existingCanvas.height,
        name: existingCanvas.name,
        templateImage: existingCanvas.template_image,
        width: existingCanvas.width,
      },
      createdAt: createdAtIso,
      pixels,
      snapshotUuid,
      triggerType: 'manual',
    });

    const imageKey = `snapshots/${snapshotUuid}/preview.png`;
    const dataKey = `snapshots/${snapshotUuid}/data.jsonl.gz`;

    await Promise.all([
      uploadToS3({
        body: artifacts.previewPngBuffer,
        cacheControl: 'public, max-age=31536000, immutable',
        contentType: 'image/png',
        key: imageKey,
      }),
      uploadToS3({
        body: artifacts.dataGzipBuffer,
        cacheControl: 'public, max-age=31536000, immutable',
        contentEncoding: 'gzip',
        contentType: 'application/x-ndjson; charset=utf-8',
        key: dataKey,
      }),
    ]);

    const [insertRes] = await pool.execute<ResultSetHeader>(
      `INSERT INTO canvas_snapshots (
        uuid, source_canvas_id, source_canvas_uuid, name, width, height, total_pixels, painted_pixels, template_image, trigger_type, image_key, data_key, data_size_bytes, created_by
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'manual', ?, ?, ?, ?)`,
      [
        snapshotUuid,
        existingCanvas.id,
        existingCanvas.uuid,
        existingCanvas.name,
        existingCanvas.width,
        existingCanvas.height,
        artifacts.totalPixels,
        artifacts.paintedPixels,
        existingCanvas.template_image,
        imageKey,
        dataKey,
        artifacts.dataSizeBytes,
        params.actorUserId ?? null,
      ]
    );

    if (params.markCompleted) {
      await pool.execute(
        'UPDATE canvases SET is_completed = TRUE, completed_at = COALESCE(completed_at, CURRENT_TIMESTAMP), latest_snapshot_uuid = ? WHERE id = ?',
        [snapshotUuid, params.canvasId]
      );
    } else {
      await pool.execute(
        'UPDATE canvases SET latest_snapshot_uuid = ? WHERE id = ?',
        [snapshotUuid, params.canvasId]
      );
    }

    const updatedCanvas = await fetchCanvasById(pool, params.canvasId);
    if (!updatedCanvas) {
      throw new CanvasServiceError(404, 'CANVAS_NOT_FOUND', 'Canvas not found.');
    }

    const [snapRows] = await pool.execute<SnapshotRow[]>(
      `SELECT id, uuid, source_canvas_id, source_canvas_uuid, name, width, height, total_pixels, painted_pixels, template_image, trigger_type, image_key, data_key, data_size_bytes, created_by, created_at
       FROM canvas_snapshots
       WHERE id = ?
       LIMIT 1`,
      [insertRes.insertId]
    );
    if (!snapRows[0]) {
      throw new CanvasServiceError(500, 'SNAPSHOT_CREATE_FAILED', 'Failed to retrieve created snapshot.');
    }

    const activeCanvas = await fetchActiveCanvas(pool);
    if (updatedCanvas.is_active) {
      await publishCanvasChangedEvent(params.markCompleted ? 'completed' : 'updated', activeCanvas, updatedCanvas.id);
    }

    return {
      activeCanvas,
      appId,
      canvas: updatedCanvas,
      snapshot: serializeSnapshotRow(snapRows[0]),
    };
  } finally {
    if (redis && lockToken) {
      await releaseDistributedLock(redis as any, lockKey, lockToken).catch(() => {});
    }
  }
}

async function setSpriteboardCanvasCompleted(params: {
  completed: boolean;
  id: number;
}): Promise<{ activeCanvas: SpriteboardCanvas | null; appId: number; canvas: SpriteboardCanvas }> {
  const { appId, pool } = await getSpriteboardPoolAndAppId();

  return withCanvasWriteLock(async () => {
    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();

      const [existingRows] = await conn.execute<CanvasRow[]>(
        'SELECT id, uuid, name, width, height, is_active, is_completed FROM canvases WHERE id = ? FOR UPDATE',
        [params.id]
      );
      const row = existingRows[0];
      if (!row) {
        throw new CanvasServiceError(404, 'CANVAS_NOT_FOUND', 'Canvas not found.');
      }

      if (!params.completed) {
        const [countRows] = await conn.execute<CountRow[]>(
          'SELECT COUNT(*) AS total FROM canvas_pixels WHERE canvas_id = ?',
          [params.id]
        );
        const paintedCount = Number(countRows[0]?.total || 0);
        const totalCapacity = Number(row.width) * Number(row.height);
        if (totalCapacity > 0 && paintedCount >= totalCapacity) {
          throw new CanvasServiceError(
            409,
            'CANVAS_FULL_CANNOT_REOPEN',
            'This canvas is 100% painted and cannot be reopened for purchases.'
          );
        }
        await conn.execute(
          'UPDATE canvases SET is_completed = FALSE, completed_at = NULL WHERE id = ?',
          [params.id]
        );
      } else {
        await conn.execute(
          'UPDATE canvases SET is_completed = TRUE, completed_at = COALESCE(completed_at, CURRENT_TIMESTAMP) WHERE id = ?',
          [params.id]
        );
      }

      await conn.commit();
    } catch (err) {
      await conn.rollback();
      throw err;
    } finally {
      conn.release();
    }

    const updatedCanvas = await fetchCanvasById(pool, params.id);
    if (!updatedCanvas) {
      throw new CanvasServiceError(404, 'CANVAS_NOT_FOUND', 'Canvas not found.');
    }

    const activeCanvas = await fetchActiveCanvas(pool);
    if (updatedCanvas.is_active) {
      await publishCanvasChangedEvent(params.completed ? 'completed' : 'updated', activeCanvas, updatedCanvas.id);
    }

    return { activeCanvas, appId, canvas: updatedCanvas };
  });
}

async function deleteSpriteboardSnapshot(uuid: string): Promise<{
  appId: number;
  deletedSnapshot: SpriteboardSnapshotItem;
}> {
  const cleanUuid = String(uuid || '').trim().toLowerCase();
  if (!SNAPSHOT_UUID_REGEX.test(cleanUuid)) {
    throw new CanvasServiceError(400, 'INVALID_SNAPSHOT_UUID', 'Invalid snapshot UUID.');
  }

  const { appId, pool } = await getSpriteboardPoolAndAppId();
  const [rows] = await pool.execute<SnapshotRow[]>(
    `SELECT id, uuid, source_canvas_id, source_canvas_uuid, name, width, height, total_pixels, painted_pixels, template_image, trigger_type, image_key, data_key, data_size_bytes, created_by, created_at
     FROM canvas_snapshots
     WHERE uuid = ?
     LIMIT 1`,
    [cleanUuid]
  );

  if (!rows[0]) {
    throw new CanvasServiceError(404, 'SNAPSHOT_NOT_FOUND', 'Snapshot not found.');
  }

  const deletedSnapshot = serializeSnapshotRow(rows[0]);
  await pool.execute('DELETE FROM canvas_snapshots WHERE uuid = ?', [cleanUuid]);
  await pool.execute('UPDATE canvases SET latest_snapshot_uuid = NULL WHERE latest_snapshot_uuid = ?', [cleanUuid]);

  await Promise.all([
    deleteFromS3(deletedSnapshot.image_key),
    deleteFromS3(deletedSnapshot.data_key),
  ]);

  return { appId, deletedSnapshot };
}

export {
  CanvasServiceError,
  DEFAULT_PIXEL_PRICE_CENTS,
  MAX_CANVASES,
  MAX_CANVAS_DIMENSION,
  MAX_PIXEL_PRICE_CENTS,
  MIN_CANVAS_DIMENSION,
  MIN_PIXEL_PRICE_CENTS,
  SPRITEBOARD_EVENTS_CHANNEL,
  createManualSpriteboardSnapshot,
  createSpriteboardCanvas,
  deleteSpriteboardCanvas,
  deleteSpriteboardSnapshot,
  getSpriteboardTemplateImagePath,
  getSpriteboardTemplatesCatalog,
  listSpriteboardCanvases,
  listSpriteboardSnapshots,
  setSpriteboardCanvasActive,
  setSpriteboardCanvasCompleted,
  updateSpriteboardCanvas
};

export type {
  SpriteboardCanvas,
  SpriteboardCanvasListResult,
  SpriteboardSnapshotItem
};
