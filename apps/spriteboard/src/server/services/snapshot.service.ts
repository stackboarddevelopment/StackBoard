import {
  type CanvasSnapshotPixelInput,
  acquireDistributedLock,
  buildCanvasSnapshotArtifacts,
  releaseDistributedLock,
} from '@boardstack/shared/server';
import { appPool } from '../config/database.config.js';
import crypto from 'crypto';
import { getRedisClient } from '../config/redis.config.js';
import { getS3ObjectBuffer, uploadToS3 } from './s3.service.js';
import { logger } from '../utils/logger.js';
import type { ResultSetHeader, RowDataPacket } from 'mysql2';

const PIXEL_BATCH_SIZE = 20000;
const SPRITEBOARD_EVENTS_CHANNEL = 'spriteboard:events';
const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

interface CanvasSnapshotRow extends RowDataPacket {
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

interface CanvasSnapshotItem {
  created_at: string;
  data_size_bytes: number;
  data_url: string;
  height: number;
  id: number;
  image_url: string;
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

interface CanvasSourceRow extends RowDataPacket {
  completed_at: string | null;
  created_at: string;
  height: number;
  id: number;
  is_active: number;
  is_completed: number;
  latest_snapshot_uuid: string | null;
  name: string;
  pixel_price_cents: number;
  template_image: string | null;
  updated_at: string;
  uuid: string;
  width: number;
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

function isValidSnapshotUuid(rawUuid: string): boolean {
  return UUID_REGEX.test(String(rawUuid || '').trim());
}

function serializeSnapshot(row: CanvasSnapshotRow): CanvasSnapshotItem {
  const uuid = String(row.uuid);
  return {
    created_at: row.created_at,
    data_size_bytes: Number(row.data_size_bytes || 0),
    data_url: `/api/snapshots/${encodeURIComponent(uuid)}/data`,
    height: Number(row.height),
    id: Number(row.id),
    image_url: `/api/snapshots/${encodeURIComponent(uuid)}/image`,
    name: String(row.name),
    painted_pixels: Number(row.painted_pixels || 0),
    source_canvas_id: row.source_canvas_id !== null && row.source_canvas_id !== undefined ? Number(row.source_canvas_id) : null,
    source_canvas_uuid: row.source_canvas_uuid ? String(row.source_canvas_uuid) : null,
    template_image: row.template_image ? String(row.template_image) : null,
    total_pixels: Number(row.total_pixels || 0),
    trigger_type: row.trigger_type === 'auto_completed' ? 'auto_completed' : 'manual',
    uuid,
    width: Number(row.width),
  };
}

async function listCanvasSnapshots(): Promise<CanvasSnapshotItem[]> {
  const [rows] = await appPool.execute<CanvasSnapshotRow[]>(
    `SELECT id, uuid, source_canvas_id, source_canvas_uuid, name, width, height, total_pixels, painted_pixels, template_image, trigger_type, image_key, data_key, data_size_bytes, created_by, created_at
     FROM canvas_snapshots
     ORDER BY created_at DESC, id DESC`
  );
  return rows.map(serializeSnapshot);
}

async function getCanvasSnapshotByUuid(uuid: string): Promise<CanvasSnapshotItem | null> {
  const cleanUuid = String(uuid || '').trim().toLowerCase();
  if (!isValidSnapshotUuid(cleanUuid)) {
    return null;
  }
  const [rows] = await appPool.execute<CanvasSnapshotRow[]>(
    `SELECT id, uuid, source_canvas_id, source_canvas_uuid, name, width, height, total_pixels, painted_pixels, template_image, trigger_type, image_key, data_key, data_size_bytes, created_by, created_at
     FROM canvas_snapshots
     WHERE uuid = ?
     LIMIT 1`,
    [cleanUuid]
  );
  return rows[0] ? serializeSnapshot(rows[0]) : null;
}

async function getSnapshotImageBuffer(uuid: string): Promise<Buffer | null> {
  const cleanUuid = String(uuid || '').trim().toLowerCase();
  if (!isValidSnapshotUuid(cleanUuid)) {
    return null;
  }
  const [rows] = await appPool.execute<CanvasSnapshotRow[]>(
    'SELECT image_key FROM canvas_snapshots WHERE uuid = ? LIMIT 1',
    [cleanUuid]
  );
  if (!rows[0]?.image_key) {
    return null;
  }
  const obj = await getS3ObjectBuffer(rows[0].image_key);
  return obj ? obj.body : null;
}

async function getSnapshotDataBuffer(uuid: string): Promise<Buffer | null> {
  const cleanUuid = String(uuid || '').trim().toLowerCase();
  if (!isValidSnapshotUuid(cleanUuid)) {
    return null;
  }
  const [rows] = await appPool.execute<CanvasSnapshotRow[]>(
    'SELECT data_key FROM canvas_snapshots WHERE uuid = ? LIMIT 1',
    [cleanUuid]
  );
  if (!rows[0]?.data_key) {
    return null;
  }
  const obj = await getS3ObjectBuffer(rows[0].data_key);
  return obj ? obj.body : null;
}

async function loadAllCanvasPixelsInBatches(canvasId: number): Promise<CanvasSnapshotPixelInput[]> {
  const pixels: CanvasSnapshotPixelInput[] = [];
  let lastId = 0;

  while (true) {
    const [rows] = await appPool.execute<SnapshotPixelRow[]>(
      `SELECT id, x, y, color, title, message, country, is_anonymous, author_name, created_at
       FROM canvas_pixels
       WHERE canvas_id = ? AND id > ?
       ORDER BY id ASC
       LIMIT ${PIXEL_BATCH_SIZE}`,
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

    if (rows.length < PIXEL_BATCH_SIZE) {
      break;
    }
  }

  return pixels;
}

async function publishCanvasCompletedEvent(
  activeCanvasRow: CanvasSourceRow,
  snapshotUuid: string
): Promise<void> {
  try {
    const redis = getRedisClient();
    const activeCanvas = {
      completed_at: activeCanvasRow.completed_at,
      created_at: activeCanvasRow.created_at,
      height: Number(activeCanvasRow.height),
      id: Number(activeCanvasRow.id),
      is_active: Boolean(activeCanvasRow.is_active),
      is_completed: Boolean(activeCanvasRow.is_completed),
      latest_snapshot_uuid: snapshotUuid,
      name: String(activeCanvasRow.name),
      pixel_price_cents: Number(activeCanvasRow.pixel_price_cents),
      template_image: activeCanvasRow.template_image ? String(activeCanvasRow.template_image) : null,
      updated_at: activeCanvasRow.updated_at,
      uuid: String(activeCanvasRow.uuid),
      width: Number(activeCanvasRow.width),
    };
    const payload = JSON.stringify({
      action: 'completed',
      activeCanvas,
      changedCanvasId: activeCanvas.id,
      event: 'canvas:changed',
      snapshotUuid,
      timestamp: Date.now(),
    });
    await redis.publish(SPRITEBOARD_EVENTS_CHANNEL, payload);
  } catch (err) {
    logger.app.warn('[Snapshot] Failed to publish Redis canvas completed event:', err);
  }
}

async function createAutoSnapshotForCompletedCanvas(canvasId: number): Promise<CanvasSnapshotItem | null> {
  const lockKey = `lock:spriteboard:snapshot:${canvasId}`;
  let redis: ReturnType<typeof getRedisClient> | null = null;
  let lockToken: string | null = null;
  try {
    redis = getRedisClient();
    lockToken = await acquireDistributedLock(redis as any, lockKey, 120);
  } catch (err) {
    logger.app.warn('[Snapshot] Redis lock unavailable during auto-snapshot:', err);
  }

  try {
    const [canvasRows] = await appPool.execute<CanvasSourceRow[]>(
      `SELECT id, uuid, name, width, height, pixel_price_cents, template_image, is_active, is_completed, completed_at, latest_snapshot_uuid, created_at, updated_at
       FROM canvases
       WHERE id = ?
       LIMIT 1`,
      [canvasId]
    );
    const canvasRow = canvasRows[0];
    if (!canvasRow) {
      return null;
    }

    const [existingRows] = await appPool.execute<CanvasSnapshotRow[]>(
      `SELECT id, uuid, source_canvas_id, source_canvas_uuid, name, width, height, total_pixels, painted_pixels, template_image, trigger_type, image_key, data_key, data_size_bytes, created_by, created_at
       FROM canvas_snapshots
       WHERE source_canvas_id = ? AND trigger_type = 'auto_completed'
       ORDER BY id DESC
       LIMIT 1`,
      [canvasId]
    );

    if (existingRows[0]) {
      const existing = serializeSnapshot(existingRows[0]);
      await appPool.execute(
        'UPDATE canvases SET is_completed = TRUE, completed_at = COALESCE(completed_at, CURRENT_TIMESTAMP), latest_snapshot_uuid = COALESCE(latest_snapshot_uuid, ?) WHERE id = ?',
        [existing.uuid, canvasId]
      );
      return existing;
    }

    const pixels = await loadAllCanvasPixelsInBatches(canvasId);
    const snapshotUuid = crypto.randomUUID();
    const createdAtIso = new Date().toISOString();

    const artifacts = buildCanvasSnapshotArtifacts({
      canvas: {
        height: Number(canvasRow.height),
        name: String(canvasRow.name),
        templateImage: canvasRow.template_image ? String(canvasRow.template_image) : null,
        width: Number(canvasRow.width),
      },
      createdAt: createdAtIso,
      pixels,
      snapshotUuid,
      triggerType: 'auto_completed',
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

    const [insertRes] = await appPool.execute<ResultSetHeader>(
      `INSERT INTO canvas_snapshots (
        uuid, source_canvas_id, source_canvas_uuid, name, width, height, total_pixels, painted_pixels, template_image, trigger_type, image_key, data_key, data_size_bytes, created_by
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'auto_completed', ?, ?, ?, NULL)`,
      [
        snapshotUuid,
        canvasId,
        String(canvasRow.uuid),
        String(canvasRow.name),
        Number(canvasRow.width),
        Number(canvasRow.height),
        artifacts.totalPixels,
        artifacts.paintedPixels,
        canvasRow.template_image ? String(canvasRow.template_image) : null,
        imageKey,
        dataKey,
        artifacts.dataSizeBytes,
      ]
    );

    await appPool.execute(
      'UPDATE canvases SET is_completed = TRUE, completed_at = COALESCE(completed_at, CURRENT_TIMESTAMP), latest_snapshot_uuid = ? WHERE id = ?',
      [snapshotUuid, canvasId]
    );

    const [updatedCanvasRows] = await appPool.execute<CanvasSourceRow[]>(
      `SELECT id, uuid, name, width, height, pixel_price_cents, template_image, is_active, is_completed, completed_at, latest_snapshot_uuid, created_at, updated_at
       FROM canvases
       WHERE id = ?
       LIMIT 1`,
      [canvasId]
    );
    if (updatedCanvasRows[0] && Boolean(updatedCanvasRows[0].is_active)) {
      await publishCanvasCompletedEvent(updatedCanvasRows[0], snapshotUuid);
    }

    const [createdRows] = await appPool.execute<CanvasSnapshotRow[]>(
      `SELECT id, uuid, source_canvas_id, source_canvas_uuid, name, width, height, total_pixels, painted_pixels, template_image, trigger_type, image_key, data_key, data_size_bytes, created_by, created_at
       FROM canvas_snapshots
       WHERE id = ?
       LIMIT 1`,
      [insertRes.insertId]
    );

    return createdRows[0] ? serializeSnapshot(createdRows[0]) : null;
  } finally {
    if (redis && lockToken) {
      await releaseDistributedLock(redis as any, lockKey, lockToken).catch(() => {});
    }
  }
}

export {
  createAutoSnapshotForCompletedCanvas,
  getCanvasSnapshotByUuid,
  getSnapshotDataBuffer,
  getSnapshotImageBuffer,
  isValidSnapshotUuid,
  listCanvasSnapshots
};

export type {
  CanvasSnapshotItem
};
