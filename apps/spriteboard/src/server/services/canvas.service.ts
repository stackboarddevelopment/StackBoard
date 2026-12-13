import { appPool } from '../config/database.config.js';
import { config } from '../config/env.config.js';
import { getS3Object } from './s3.service.js';
import type { RowDataPacket } from 'mysql2';

interface CanvasRow extends RowDataPacket {
  background_color: string;
  description: string | null;
  ends_at: string | null;
  generation: number;
  height: number;
  id: number;
  is_read_only: number;
  name: string;
  pixel_batch_limit: number;
  pixel_recharge_seconds: number;
  slug: string;
  starts_at: string | null;
  status: string;
  uuid: string;
  width: number;
}

interface PaletteColorRow extends RowDataPacket {
  color_index: number;
  hex_color: string;
  is_enabled: number;
  name: string | null;
  sort_order: number;
}

interface ScheduledActionRow extends RowDataPacket {
  action_type: string;
  id: number;
  scheduled_at: string;
  target_height: number | null;
  target_width: number | null;
}

interface ActiveScheduledAction {
  actionType: string;
  id: number;
  scheduledAt: string;
  targetHeight: number | null;
  targetWidth: number | null;
}

interface ActiveCanvasData {
  backgroundColor: string;
  description: string | null;
  endsAt: string | null;
  generation: number;
  height: number;
  id: number;
  isReadOnly: boolean;
  name: string;
  palette: Array<{
    colorIndex: number;
    hexColor: string;
    isEnabled: boolean;
    name: string | null;
    sortOrder: number;
  }>;
  pixelBatchLimit: number;
  pixelRechargeSeconds: number;
  scheduledActions: ActiveScheduledAction[];
  slug: string;
  startsAt: string | null;
  status: string;
  uuid: string;
  width: number;
}

interface ActiveCanvasBootstrap {
  canvas: ActiveCanvasData | null;
  chunkSize: number;
  wsUrl: string;
}

interface SnapshotRow extends RowDataPacket {
  binary_s3_key: string | null;
  canvas_id: number;
  canvas_name: string;
  created_at: string;
  events_count: number;
  generation: number;
  height: number;
  image_s3_key: string | null;
  jsonl_s3_key: string | null;
  painted_pixels_count: number;
  snapshot_type: string;
  uuid: string;
  width: number;
}

interface PublicSnapshotItem {
  canvasId: number;
  canvasName: string;
  createdAt: string;
  eventsCount: number;
  generation: number;
  hasTimelapse: boolean;
  height: number;
  paintedPixelsCount: number;
  previewUrl: string | null;
  snapshotType: string;
  uuid: string;
  width: number;
}

interface PublicSnapshotDetail extends PublicSnapshotItem {
  pixels: Array<[number, number, string]>;
}

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function isValidSnapshotUuid(uuid: string): boolean {
  return UUID_REGEX.test(uuid);
}

async function s3BodyToBuffer(body: unknown): Promise<Buffer> {
  if (!body) {
    return Buffer.alloc(0);
  }
  const maybeTransform = body as { transformToByteArray?: () => Promise<Uint8Array> };
  if (typeof maybeTransform.transformToByteArray === 'function') {
    const arr = await maybeTransform.transformToByteArray();
    return Buffer.from(arr);
  }
  const chunks: Buffer[] = [];
  for await (const chunk of body as AsyncIterable<Uint8Array | string>) {
    chunks.push(typeof chunk === 'string' ? Buffer.from(chunk, 'utf8') : Buffer.from(chunk));
  }
  return Buffer.concat(chunks);
}

function serializeSnapshotRow(row: SnapshotRow): PublicSnapshotItem {
  return {
    canvasId: Number(row.canvas_id),
    canvasName: row.canvas_name,
    createdAt: row.created_at,
    eventsCount: Number(row.events_count || 0),
    generation: Number(row.generation),
    hasTimelapse: Boolean(row.jsonl_s3_key),
    height: Number(row.height),
    paintedPixelsCount: Number(row.painted_pixels_count),
    previewUrl: row.image_s3_key ? `/api/snapshots/${row.uuid}/preview` : null,
    snapshotType: row.snapshot_type,
    uuid: row.uuid,
    width: Number(row.width),
  };
}

async function getActiveCanvas(): Promise<ActiveCanvasBootstrap> {
  const [canvasRows] = await appPool.execute<CanvasRow[]>(
    `SELECT id, uuid, slug, name, description, width, height, background_color,
            pixel_batch_limit, pixel_recharge_seconds, status, is_read_only,
            generation,
            DATE_FORMAT(starts_at, '%Y-%m-%dT%H:%i:%sZ') AS starts_at,
            DATE_FORMAT(ends_at, '%Y-%m-%dT%H:%i:%sZ') AS ends_at
     FROM canvases
     WHERE status = 'active'
     LIMIT 1`
  );

  const row = canvasRows[0];
  if (!row) {
    return {
      canvas: null,
      chunkSize: 64,
      wsUrl: config.wsPublicUrl,
    };
  }

  const [paletteRows] = await appPool.execute<PaletteColorRow[]>(
    `SELECT color_index, hex_color, name, sort_order, is_enabled
     FROM canvas_palette_colors
     WHERE canvas_id = ?
     ORDER BY sort_order ASC, color_index ASC`,
    [row.id]
  );

  const [scheduledRows] = await appPool.execute<ScheduledActionRow[]>(
    `SELECT id, action_type,
            DATE_FORMAT(scheduled_at, '%Y-%m-%dT%H:%i:%sZ') AS scheduled_at,
            target_width, target_height
     FROM canvas_scheduled_actions
     WHERE canvas_id = ? AND status = 'pending'
     ORDER BY scheduled_at ASC, id ASC`,
    [row.id]
  );

  return {
    canvas: {
      backgroundColor: row.background_color,
      description: row.description,
      endsAt: row.ends_at,
      generation: Number(row.generation),
      height: Number(row.height),
      id: Number(row.id),
      isReadOnly: Boolean(row.is_read_only),
      name: row.name,
      palette: paletteRows.map((color) => ({
        colorIndex: Number(color.color_index),
        hexColor: color.hex_color,
        isEnabled: Boolean(color.is_enabled),
        name: color.name,
        sortOrder: Number(color.sort_order),
      })),
      pixelBatchLimit: Number(row.pixel_batch_limit),
      pixelRechargeSeconds: Number(row.pixel_recharge_seconds),
      scheduledActions: scheduledRows.map((action) => ({
        actionType: action.action_type,
        id: Number(action.id),
        scheduledAt: action.scheduled_at,
        targetHeight: action.target_height !== null ? Number(action.target_height) : null,
        targetWidth: action.target_width !== null ? Number(action.target_width) : null,
      })),
      slug: row.slug,
      startsAt: row.starts_at,
      status: row.status,
      uuid: row.uuid,
      width: Number(row.width),
    },
    chunkSize: 64,
    wsUrl: config.wsPublicUrl,
  };
}

async function listPublicSnapshots(): Promise<PublicSnapshotItem[]> {
  const [rows] = await appPool.execute<SnapshotRow[]>(
    `SELECT s.uuid, s.canvas_id, c.name AS canvas_name, s.generation, s.snapshot_type,
            s.width, s.height, s.image_s3_key, s.binary_s3_key, s.jsonl_s3_key,
            s.painted_pixels_count, s.events_count,
            DATE_FORMAT(s.created_at, '%Y-%m-%dT%H:%i:%sZ') AS created_at
     FROM canvas_snapshots s
     INNER JOIN canvases c ON c.id = s.canvas_id
     ORDER BY s.created_at DESC, s.id DESC
     LIMIT 100`
  );
  return rows.map(serializeSnapshotRow);
}

async function getPublicSnapshotByUuid(uuid: string): Promise<PublicSnapshotDetail | null> {
  if (!isValidSnapshotUuid(uuid)) {
    return null;
  }
  const [rows] = await appPool.execute<SnapshotRow[]>(
    `SELECT s.uuid, s.canvas_id, c.name AS canvas_name, s.generation, s.snapshot_type,
            s.width, s.height, s.image_s3_key, s.binary_s3_key, s.jsonl_s3_key,
            s.painted_pixels_count, s.events_count,
            DATE_FORMAT(s.created_at, '%Y-%m-%dT%H:%i:%sZ') AS created_at
     FROM canvas_snapshots s
     INNER JOIN canvases c ON c.id = s.canvas_id
     WHERE s.uuid = ?
     LIMIT 1`,
    [uuid]
  );
  const row = rows[0];
  if (!row || !row.binary_s3_key) {
    return null;
  }

  const obj = await getS3Object(row.binary_s3_key);
  const raw = await s3BodyToBuffer(obj.Body);
  const parsed = JSON.parse(raw.toString('utf8')) as {
    pixels?: Array<[number, number, string]>;
  };

  return {
    ...serializeSnapshotRow(row),
    pixels: Array.isArray(parsed.pixels) ? parsed.pixels : [],
  };
}

async function getSnapshotPreviewBuffer(uuid: string): Promise<{ buffer: Buffer; contentType: string } | null> {
  if (!isValidSnapshotUuid(uuid)) {
    return null;
  }
  const [rows] = await appPool.execute<SnapshotRow[]>(
    `SELECT image_s3_key
     FROM canvas_snapshots
     WHERE uuid = ?
     LIMIT 1`,
    [uuid]
  );
  const row = rows[0];
  if (!row || !row.image_s3_key) {
    return null;
  }

  const obj = await getS3Object(row.image_s3_key);
  const buffer = await s3BodyToBuffer(obj.Body);
  return {
    buffer,
    contentType: obj.ContentType || 'image/png',
  };
}

async function getSnapshotTimelapseText(uuid: string): Promise<{ body: string; contentType: string } | null> {
  if (!isValidSnapshotUuid(uuid)) {
    return null;
  }
  const [rows] = await appPool.execute<SnapshotRow[]>(
    `SELECT jsonl_s3_key
     FROM canvas_snapshots
     WHERE uuid = ?
     LIMIT 1`,
    [uuid]
  );
  const row = rows[0];
  if (!row || !row.jsonl_s3_key) {
    return null;
  }

  const obj = await getS3Object(row.jsonl_s3_key);
  const buffer = await s3BodyToBuffer(obj.Body);
  return {
    body: buffer.toString('utf8'),
    contentType: 'application/x-ndjson; charset=utf-8',
  };
}

export {
  getActiveCanvas,
  getPublicSnapshotByUuid,
  getSnapshotPreviewBuffer,
  getSnapshotTimelapseText,
  isValidSnapshotUuid,
  listPublicSnapshots
};

export type {
  ActiveCanvasBootstrap,
  ActiveCanvasData,
  PublicSnapshotDetail,
  PublicSnapshotItem
};
