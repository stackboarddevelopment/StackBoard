import { appPool } from '../config/database.config.js';
import { config } from '../config/env.config.js';
import { getS3Object, uploadToS3 } from './s3.service.js';
import type {
  CanvasItem,
  CanvasLifecycleState,
  CanvasStatus,
  CanvasVisibilityMode,
} from '../types/canvas.types.js';
import { logger } from '../utils/logger.js';
import type { RowDataPacket } from 'mysql2';

interface CanvasRow extends RowDataPacket {
  created_at: Date | string;
  description: string | null;
  end_date: Date | string | null;
  height: number;
  id: number;
  is_active: number;
  is_visible: number;
  name: string;
  palette: unknown;
  pixel_batch_limit: number;
  start_date: Date | string | null;
  status: CanvasStatus;
  thumbnail_url: string | null;
  updated_at: Date | string;
  uuid: string;
  visibility_mode: string;
  width: number;
}

const HEX_COLOR_REGEX = /^#[0-9a-fA-F]{3,8}$/;
const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const VALID_VISIBILITY_MODES = new Set<CanvasVisibilityMode>([
  'HIDDEN',
  'VISIBLE_ON_START',
  'ALWAYS_VISIBLE',
]);

function parseDbTimestampToIso(value: Date | string | null | undefined): string | null {
  if (!value) {
    return null;
  }
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value.toISOString();
  }
  const raw = String(value).trim();
  if (!raw) {
    return null;
  }
  const normalized = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}/.test(raw)
    ? `${raw.replace(' ', 'T')}Z`
    : raw;
  const parsed = new Date(normalized);
  return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString();
}

function computeLifecycleState(
  startIso: string | null,
  endIso: string | null,
  nowMs: number = Date.now()
): CanvasLifecycleState {
  const endMs = endIso ? new Date(endIso).getTime() : null;
  const startMs = startIso ? new Date(startIso).getTime() : null;

  if (endMs !== null && nowMs >= endMs) {
    return 'ARCHIVED';
  }
  if (startMs !== null && nowMs < startMs) {
    return 'SCHEDULED';
  }
  return 'ACTIVE';
}

function parsePalette(raw: unknown): string[] {
  let parsed: unknown = raw;
  if (typeof raw === 'string') {
    try {
      parsed = JSON.parse(raw);
    } catch {
      return [];
    }
  }
  if (!Array.isArray(parsed)) {
    return [];
  }
  return parsed
    .filter((entry): entry is string => typeof entry === 'string')
    .map((color) => color.trim())
    .filter((color) => HEX_COLOR_REGEX.test(color));
}

function mapCanvasRow(row: CanvasRow): CanvasItem {
  const startDate = parseDbTimestampToIso(row.start_date);
  const endDate = parseDbTimestampToIso(row.end_date);
  const createdAt = parseDbTimestampToIso(row.created_at) || new Date().toISOString();
  const updatedAt = parseDbTimestampToIso(row.updated_at) || createdAt;
  const visibilityMode = VALID_VISIBILITY_MODES.has(row.visibility_mode as CanvasVisibilityMode)
    ? (row.visibility_mode as CanvasVisibilityMode)
    : row.is_visible
      ? 'ALWAYS_VISIBLE'
      : 'HIDDEN';

  return {
    createdAt,
    description: row.description ?? null,
    endDate,
    height: Number(row.height),
    id: Number(row.id),
    isActive: Boolean(row.is_active),
    isVisible: visibilityMode !== 'HIDDEN',
    lifecycleState: computeLifecycleState(startDate, endDate),
    name: row.name,
    palette: parsePalette(row.palette),
    pixelBatchLimit: Number(row.pixel_batch_limit),
    startDate,
    status: row.status,
    thumbnailUrl: row.thumbnail_url ?? null,
    updatedAt,
    uuid: row.uuid,
    visibilityMode,
    width: Number(row.width),
  };
}

function isCanvasPubliclyVisible(canvas: CanvasItem): boolean {
  if (!canvas.isActive || canvas.visibilityMode === 'HIDDEN') {
    return false;
  }
  if (canvas.visibilityMode === 'VISIBLE_ON_START' && canvas.lifecycleState === 'SCHEDULED') {
    return false;
  }
  return true;
}

async function listVisibleCanvases(): Promise<CanvasItem[]> {
  const [rows] = await appPool.execute<CanvasRow[]>(
    `SELECT id, uuid, name, description, width, height, pixel_batch_limit, palette,
            thumbnail_url, start_date, end_date, status, visibility_mode, is_active, is_visible,
            created_at, updated_at
     FROM canvases
     WHERE is_active = TRUE AND visibility_mode != 'HIDDEN'
     ORDER BY created_at DESC, id ASC`
  );
  return rows.map(mapCanvasRow).filter(isCanvasPubliclyVisible);
}

async function getVisibleCanvasByUuid(uuid: string): Promise<CanvasItem | null> {
  const cleanUuid = uuid.trim();
  if (!UUID_REGEX.test(cleanUuid)) {
    return null;
  }

  const [rows] = await appPool.execute<CanvasRow[]>(
    `SELECT id, uuid, name, description, width, height, pixel_batch_limit, palette,
            thumbnail_url, start_date, end_date, status, visibility_mode, is_active, is_visible,
            created_at, updated_at
     FROM canvases
     WHERE uuid = ? AND is_active = TRUE AND visibility_mode != 'HIDDEN'
     LIMIT 1`,
    [cleanUuid]
  );

  if (!rows[0]) {
    return null;
  }
  const mapped = mapCanvasRow(rows[0]);
  return isCanvasPubliclyVisible(mapped) ? mapped : null;
}

async function fetchSnapshotFromWsServer(uuid: string): Promise<Buffer | null> {
  const baseUrl = config.wsInternalUrl.replace(/\/+$/, '');
  if (!baseUrl) {
    return null;
  }

  const response = await fetch(`${baseUrl}/snapshots/${encodeURIComponent(uuid)}.bin`, {
    method: 'GET',
  });
  if (!response.ok) {
    return null;
  }

  const bytes = Buffer.from(await response.arrayBuffer());
  if (bytes.length < 9 || bytes[0] !== 0x01) {
    return null;
  }
  return bytes;
}

async function getCanvasBinarySnapshot(
  uuid: string
): Promise<{ buffer: Buffer; canvas: CanvasItem } | { error: string; status: number }> {
  const canvas = await getVisibleCanvasByUuid(uuid);
  if (!canvas) {
    return { error: 'Canvas not found.', status: 404 };
  }

  if (canvas.lifecycleState === 'SCHEDULED') {
    return { error: 'Canvas is scheduled and not available yet.', status: 403 };
  }

  const snapshotKey = `spriteboard/snapshots/${canvas.uuid}.bin`;

  if (canvas.lifecycleState === 'ARCHIVED') {
    try {
      const existing = await getS3Object(snapshotKey);
      if (existing.Body) {
        const bytes = Buffer.from(await existing.Body.transformToByteArray());
        if (bytes.length >= 9 && bytes[0] === 0x01) {
          return { buffer: bytes, canvas };
        }
      }
    } catch {
    }

    const fromWs = await fetchSnapshotFromWsServer(canvas.uuid);
    if (!fromWs) {
      return { error: 'Snapshot is not available.', status: 502 };
    }

    try {
      await uploadToS3({
        body: fromWs,
        cacheControl: 'public, max-age=31536000',
        contentType: 'application/octet-stream',
        key: snapshotKey,
      });
    } catch (err) {
      logger.app.warn(`[Canvas] Failed caching archived snapshot in S3 for ${canvas.uuid}:`, err);
    }

    return { buffer: fromWs, canvas };
  }

  const liveSnapshot = await fetchSnapshotFromWsServer(canvas.uuid);
  if (!liveSnapshot) {
    return { error: 'Snapshot is not available.', status: 502 };
  }
  return { buffer: liveSnapshot, canvas };
}

export {
  getCanvasBinarySnapshot,
  getVisibleCanvasByUuid,
  listVisibleCanvases,
};
