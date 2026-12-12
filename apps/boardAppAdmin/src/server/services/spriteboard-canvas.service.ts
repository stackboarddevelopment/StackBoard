import type {
  AdminCanvasInput,
  AdminCanvasItem,
  CanvasLifecycleState,
  CanvasVisibilityMode,
} from '../types/canvas.types.js';
import { deleteFromS3, sanitizeAndUploadToS3 } from './s3.service.js';
import { getAppByCode, recordAdminAuditLog } from './admin-rbac.service.js';
import { getAppDatabasePool } from '../config/database.config.js';
import { randomUUID } from 'crypto';
import type { ResultSetHeader, RowDataPacket } from 'mysql2';

interface CanvasRow extends RowDataPacket {
  created_at: Date | string;
  description: string | null;
  end_date: Date | string | null;
  height: number;
  id: number;
  is_active: number | boolean;
  is_visible: number | boolean;
  name: string;
  palette: string | string[];
  pixel_batch_limit: number;
  start_date: Date | string | null;
  status: string;
  thumbnail_url: string | null;
  updated_at: Date | string;
  uuid: string;
  visibility_mode: string;
  width: number;
}

class CanvasServiceError extends Error {
  statusCode: number;

  constructor(message: string, statusCode: number) {
    super(message);
    this.statusCode = statusCode;
  }
}

const VALID_VISIBILITY_MODES = new Set<CanvasVisibilityMode>([
  'HIDDEN',
  'VISIBLE_ON_START',
  'ALWAYS_VISIBLE',
]);

const HEX_COLOR_PATTERN = /^#[0-9A-Fa-f]{6}$/;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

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

function toMysqlUtcTimestamp(isoValue: string | null | undefined): string | null {
  if (!isoValue) {
    return null;
  }
  const parsed = new Date(isoValue);
  if (Number.isNaN(parsed.getTime())) {
    throw new CanvasServiceError('Invalid date format provided.', 400);
  }
  return parsed.toISOString().slice(0, 19).replace('T', ' ');
}

function parsePalette(rawPalette: string | string[]): string[] {
  if (Array.isArray(rawPalette)) {
    return rawPalette.map((color) => String(color).trim().toUpperCase()).filter(Boolean);
  }
  try {
    const parsed = JSON.parse(rawPalette);
    if (Array.isArray(parsed)) {
      return parsed.map((color) => String(color).trim().toUpperCase()).filter(Boolean);
    }
  } catch {
    return [];
  }
  return [];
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

function lifecycleToDbStatus(lifecycle: CanvasLifecycleState): 'scheduled' | 'active' | 'archived' {
  if (lifecycle === 'ARCHIVED') {
    return 'archived';
  }
  if (lifecycle === 'SCHEDULED') {
    return 'scheduled';
  }
  return 'active';
}

function mapCanvasRow(row: CanvasRow): AdminCanvasItem {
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
    description: row.description,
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
    thumbnailUrl: row.thumbnail_url,
    updatedAt,
    uuid: row.uuid,
    visibilityMode,
    width: Number(row.width),
  };
}

async function resolveSpriteboardContext(): Promise<{ appId: number; pool: ReturnType<typeof getAppDatabasePool> }> {
  const app = await getAppByCode('spriteboard');
  if (!app || !app.db_name) {
    throw new CanvasServiceError('Spriteboard application database is not configured.', 500);
  }
  return {
    appId: app.id,
    pool: getAppDatabasePool(app.db_name),
  };
}

function normalizeAndValidateInput(input: AdminCanvasInput): {
  description: string | null;
  endMysql: string | null;
  endIso: string | null;
  height: number;
  isActive: boolean;
  name: string;
  palette: string[];
  pixelBatchLimit: number;
  startMysql: string | null;
  startIso: string | null;
  visibilityMode: CanvasVisibilityMode;
  width: number;
} {
  const name = typeof input.name === 'string' ? input.name.trim() : '';
  if (!name || name.length > 120) {
    throw new CanvasServiceError('Canvas name must be between 1 and 120 characters.', 400);
  }

  const descriptionRaw = typeof input.description === 'string' ? input.description.trim() : '';
  if (descriptionRaw.length > 500) {
    throw new CanvasServiceError('Canvas description must not exceed 500 characters.', 400);
  }
  const description = descriptionRaw.length > 0 ? descriptionRaw : null;

  const width = Number(input.width);
  const height = Number(input.height);
  if (!Number.isInteger(width) || width < 16 || width > 4096) {
    throw new CanvasServiceError('Canvas width must be an integer between 16 and 4096.', 400);
  }
  if (!Number.isInteger(height) || height < 16 || height > 4096) {
    throw new CanvasServiceError('Canvas height must be an integer between 16 and 4096.', 400);
  }

  const pixelBatchLimit = Number(input.pixelBatchLimit);
  if (!Number.isInteger(pixelBatchLimit) || pixelBatchLimit < 1 || pixelBatchLimit > 1000) {
    throw new CanvasServiceError('Pixel batch limit must be an integer between 1 and 1000.', 400);
  }

  if (!Array.isArray(input.palette) || input.palette.length === 0) {
    throw new CanvasServiceError('Color palette must include at least one valid hexadecimal color.', 400);
  }
  const uniqueColors: string[] = [];
  const seenColors = new Set<string>();
  for (const rawColor of input.palette) {
    const color = String(rawColor || '').trim().toUpperCase();
    if (!HEX_COLOR_PATTERN.test(color)) {
      throw new CanvasServiceError(`Invalid hexadecimal color in palette: ${color}`, 400);
    }
    if (!seenColors.has(color)) {
      seenColors.add(color);
      uniqueColors.push(color);
    }
  }
  if (uniqueColors.length > 64) {
    throw new CanvasServiceError('Color palette cannot exceed 64 colors.', 400);
  }

  const visibilityMode = input.visibilityMode;
  if (!VALID_VISIBILITY_MODES.has(visibilityMode)) {
    throw new CanvasServiceError('Invalid visibility mode.', 400);
  }

  const startIso = input.startDate ? parseDbTimestampToIso(input.startDate) : null;
  if (input.startDate && !startIso) {
    throw new CanvasServiceError('Invalid start date provided.', 400);
  }

  const endIso = input.endDate ? parseDbTimestampToIso(input.endDate) : null;
  if (input.endDate && !endIso) {
    throw new CanvasServiceError('Invalid end date provided.', 400);
  }

  if (startIso && endIso && new Date(endIso).getTime() <= new Date(startIso).getTime()) {
    throw new CanvasServiceError('End date must be later than start date.', 400);
  }

  return {
    description,
    endIso,
    endMysql: toMysqlUtcTimestamp(endIso),
    height,
    isActive: input.isActive !== undefined ? Boolean(input.isActive) : true,
    name,
    palette: uniqueColors,
    pixelBatchLimit,
    startIso,
    startMysql: toMysqlUtcTimestamp(startIso),
    visibilityMode,
    width,
  };
}

function validateUuid(uuid: string): string {
  const clean = String(uuid || '').trim();
  if (!UUID_PATTERN.test(clean)) {
    throw new CanvasServiceError('Invalid canvas UUID.', 400);
  }
  return clean;
}

async function listAdminCanvases(): Promise<AdminCanvasItem[]> {
  const { pool } = await resolveSpriteboardContext();
  const [rows] = await pool.execute<CanvasRow[]>(
    `SELECT id, uuid, name, description, width, height, pixel_batch_limit, palette,
            thumbnail_url, start_date, end_date, status, visibility_mode, is_active, is_visible,
            created_at, updated_at
     FROM canvases
     ORDER BY created_at DESC, id DESC`
  );
  return rows.map(mapCanvasRow);
}

async function getAdminCanvasByUuid(uuid: string): Promise<AdminCanvasItem> {
  const cleanUuid = validateUuid(uuid);
  const { pool } = await resolveSpriteboardContext();
  const [rows] = await pool.execute<CanvasRow[]>(
    `SELECT id, uuid, name, description, width, height, pixel_batch_limit, palette,
            thumbnail_url, start_date, end_date, status, visibility_mode, is_active, is_visible,
            created_at, updated_at
     FROM canvases
     WHERE uuid = ?
     LIMIT 1`,
    [cleanUuid]
  );
  if (rows.length === 0) {
    throw new CanvasServiceError('Canvas not found.', 404);
  }
  return mapCanvasRow(rows[0]);
}

async function createAdminCanvas(
  input: AdminCanvasInput,
  actorUserId: number,
  ipAddress?: string
): Promise<AdminCanvasItem> {
  const normalized = normalizeAndValidateInput(input);
  const { appId, pool } = await resolveSpriteboardContext();
  const uuid = randomUUID();
  const lifecycle = computeLifecycleState(normalized.startIso, normalized.endIso);
  const dbStatus = lifecycleToDbStatus(lifecycle);
  const isVisible = normalized.visibilityMode !== 'HIDDEN';

  await pool.execute<ResultSetHeader>(
    `INSERT INTO canvases
       (uuid, name, description, width, height, pixel_batch_limit, palette, thumbnail_url,
        start_date, end_date, status, visibility_mode, is_active, is_visible)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      uuid,
      normalized.name,
      normalized.description,
      normalized.width,
      normalized.height,
      normalized.pixelBatchLimit,
      JSON.stringify(normalized.palette),
      input.thumbnailUrl || null,
      normalized.startMysql,
      normalized.endMysql,
      dbStatus,
      normalized.visibilityMode,
      normalized.isActive,
      isVisible,
    ]
  );

  const created = await getAdminCanvasByUuid(uuid);

  await recordAdminAuditLog({
    action: 'canvas.create',
    actorUserId,
    appId,
    details: {
      height: created.height,
      lifecycleState: created.lifecycleState,
      name: created.name,
      visibilityMode: created.visibilityMode,
      width: created.width,
    },
    ipAddress,
    resourceId: created.uuid,
    resourceType: 'canvas',
  });

  return created;
}

async function updateAdminCanvas(
  uuid: string,
  input: AdminCanvasInput,
  actorUserId: number,
  ipAddress?: string
): Promise<AdminCanvasItem> {
  const cleanUuid = validateUuid(uuid);
  const existing = await getAdminCanvasByUuid(cleanUuid);
  const normalized = normalizeAndValidateInput(input);
  const { appId, pool } = await resolveSpriteboardContext();
  const lifecycle = computeLifecycleState(normalized.startIso, normalized.endIso);
  const dbStatus = lifecycleToDbStatus(lifecycle);
  const isVisible = normalized.visibilityMode !== 'HIDDEN';

  let nextThumbnailUrl = existing.thumbnailUrl;
  if (input.thumbnailUrl !== undefined) {
    nextThumbnailUrl = input.thumbnailUrl ? String(input.thumbnailUrl).trim() : null;
  }

  await pool.execute<ResultSetHeader>(
    `UPDATE canvases
     SET name = ?,
         description = ?,
         width = ?,
         height = ?,
         pixel_batch_limit = ?,
         palette = ?,
         thumbnail_url = ?,
         start_date = ?,
         end_date = ?,
         status = ?,
         visibility_mode = ?,
         is_active = ?,
         is_visible = ?
     WHERE uuid = ?`,
    [
      normalized.name,
      normalized.description,
      normalized.width,
      normalized.height,
      normalized.pixelBatchLimit,
      JSON.stringify(normalized.palette),
      nextThumbnailUrl,
      normalized.startMysql,
      normalized.endMysql,
      dbStatus,
      normalized.visibilityMode,
      normalized.isActive,
      isVisible,
      cleanUuid,
    ]
  );

  if (existing.thumbnailUrl && existing.thumbnailUrl !== nextThumbnailUrl) {
    await deleteFromS3(existing.thumbnailUrl).catch(() => {});
  }

  const updated = await getAdminCanvasByUuid(cleanUuid);

  await recordAdminAuditLog({
    action: 'canvas.update',
    actorUserId,
    appId,
    details: {
      lifecycleState: updated.lifecycleState,
      name: updated.name,
      visibilityMode: updated.visibilityMode,
    },
    ipAddress,
    resourceId: updated.uuid,
    resourceType: 'canvas',
  });

  return updated;
}

async function deleteAdminCanvas(
  uuid: string,
  actorUserId: number,
  ipAddress?: string
): Promise<void> {
  const cleanUuid = validateUuid(uuid);
  const existing = await getAdminCanvasByUuid(cleanUuid);
  const { appId, pool } = await resolveSpriteboardContext();

  await pool.execute<ResultSetHeader>('DELETE FROM canvases WHERE uuid = ?', [cleanUuid]);

  if (existing.thumbnailUrl) {
    await deleteFromS3(existing.thumbnailUrl).catch(() => {});
  }
  await deleteFromS3(`spriteboard/snapshots/${cleanUuid}.bin`).catch(() => {});

  await recordAdminAuditLog({
    action: 'canvas.delete',
    actorUserId,
    appId,
    details: { name: existing.name },
    ipAddress,
    resourceId: cleanUuid,
    resourceType: 'canvas',
  });
}

async function uploadAdminCanvasThumbnail(
  uuid: string,
  fileBuffer: Buffer,
  originalName: string,
  actorUserId: number,
  ipAddress?: string
): Promise<AdminCanvasItem> {
  const cleanUuid = validateUuid(uuid);
  const existing = await getAdminCanvasByUuid(cleanUuid);
  const { appId, pool } = await resolveSpriteboardContext();

  const uploaded = await sanitizeAndUploadToS3({
    allowedCategories: ['image'],
    allowedMimeTypes: ['image/png', 'image/jpeg', 'image/jpg', 'image/webp'],
    body: fileBuffer,
    cacheControl: 'public, max-age=31536000',
    folder: 'spriteboard/thumbnails',
    maxSizeBytes: 5 * 1024 * 1024,
    minSizeBytes: 64,
    originalName,
    prefix: `canvas-${cleanUuid}`,
  });

  await pool.execute<ResultSetHeader>(
    'UPDATE canvases SET thumbnail_url = ? WHERE uuid = ?',
    [uploaded.url, cleanUuid]
  );

  if (existing.thumbnailUrl && existing.thumbnailUrl !== uploaded.url) {
    await deleteFromS3(existing.thumbnailUrl).catch(() => {});
  }

  const updated = await getAdminCanvasByUuid(cleanUuid);

  await recordAdminAuditLog({
    action: 'canvas.thumbnail.upload',
    actorUserId,
    appId,
    details: { thumbnailUrl: uploaded.url },
    ipAddress,
    resourceId: cleanUuid,
    resourceType: 'canvas',
  });

  return updated;
}

async function deleteAdminCanvasThumbnail(
  uuid: string,
  actorUserId: number,
  ipAddress?: string
): Promise<AdminCanvasItem> {
  const cleanUuid = validateUuid(uuid);
  const existing = await getAdminCanvasByUuid(cleanUuid);
  const { appId, pool } = await resolveSpriteboardContext();

  await pool.execute<ResultSetHeader>(
    'UPDATE canvases SET thumbnail_url = NULL WHERE uuid = ?',
    [cleanUuid]
  );

  if (existing.thumbnailUrl) {
    await deleteFromS3(existing.thumbnailUrl).catch(() => {});
  }

  const updated = await getAdminCanvasByUuid(cleanUuid);

  await recordAdminAuditLog({
    action: 'canvas.thumbnail.delete',
    actorUserId,
    appId,
    details: { name: existing.name },
    ipAddress,
    resourceId: cleanUuid,
    resourceType: 'canvas',
  });

  return updated;
}

export {
  CanvasServiceError,
  createAdminCanvas,
  deleteAdminCanvas,
  deleteAdminCanvasThumbnail,
  getAdminCanvasByUuid,
  listAdminCanvases,
  updateAdminCanvas,
  uploadAdminCanvasThumbnail,
};
