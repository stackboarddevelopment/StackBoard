import crypto from 'crypto';
import { getRedisClient } from '../config/redis.config.js';
import { getSpriteBoardPool } from '../config/database.config.js';
import type { ResultSetHeader, RowDataPacket } from 'mysql2/promise';

const REDIS_EVENTS_CHANNEL = 'spriteboard:canvas:events';
const ACTIVE_CANVAS_CACHE_KEY = 'spriteboard:canvas:active_meta';
const DIRTY_CANVASES_SET_KEY = 'spriteboard:jsonl:dirty_canvases';

async function publishCanvasChanged(canvasUuid: string, cleanupRedisState = false): Promise<void> {
  try {
    const redis = getRedisClient();
    const pipeline = redis.pipeline();
    pipeline.del(ACTIVE_CANVAS_CACHE_KEY);
    if (cleanupRedisState) {
      pipeline.del(
        `spriteboard:canvas:${canvasUuid}:pixels`,
        `spriteboard:canvas:${canvasUuid}:hydrated`,
        `spriteboard:canvas:${canvasUuid}:jsonl_buffer`
      );
      pipeline.srem(DIRTY_CANVASES_SET_KEY, canvasUuid);
    }
    const envelope = JSON.stringify({
      canvas_uuid: '*',
      payload: {
        canvas_uuid: canvasUuid,
        ts: Date.now(),
        type: 'canvas_changed',
      },
    });
    pipeline.publish(REDIS_EVENTS_CHANNEL, envelope);
    await pipeline.exec();
  } catch {}
}

const MAX_CANVASES = 10;
const MIN_DIMENSION = 16;
const MAX_DIMENSION = 2000;
const MIN_COLORS = 2;
const MAX_COLORS = 64;
const MIN_BATCH_LIMIT = 1;
const MAX_BATCH_LIMIT = 500;
const MIN_COOLDOWN_SECONDS = 0;
const MAX_COOLDOWN_SECONDS = 3600;
const HEX_COLOR_PATTERN = /^#[0-9A-F]{6}$/;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

interface CanvasRow extends RowDataPacket {
  colors_json: string | string[];
  cooldown_seconds: number;
  created_at: string;
  height: number;
  id: number;
  is_active: number | boolean;
  name: string;
  pixel_batch_limit: number;
  updated_at: string;
  uuid: string;
  width: number;
}

interface CanvasItem {
  colors: string[];
  cooldown_seconds: number;
  created_at: string;
  height: number;
  id: number;
  is_active: boolean;
  name: string;
  pixel_batch_limit: number;
  updated_at: string;
  uuid: string;
  width: number;
}

interface CanvasMutationInput {
  colors: unknown;
  cooldown_seconds?: unknown;
  height: unknown;
  is_active?: unknown;
  name: unknown;
  pixel_batch_limit?: unknown;
  width: unknown;
}

class CanvasValidationError extends Error {
  public readonly statusCode: number;

  constructor(message: string, statusCode = 400) {
    super(message);
    this.name = 'CanvasValidationError';
    this.statusCode = statusCode;
  }
}

function parseColorsField(raw: unknown): string[] {
  if (Array.isArray(raw)) {
    return raw.map((item) => String(item).trim().toUpperCase());
  }
  if (typeof raw === 'string') {
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        return parsed.map((item) => String(item).trim().toUpperCase());
      }
    } catch {
      return [];
    }
  }
  return [];
}

function mapCanvasRow(row: CanvasRow): CanvasItem {
  return {
    colors: parseColorsField(row.colors_json),
    cooldown_seconds: Number(row.cooldown_seconds),
    created_at: row.created_at,
    height: Number(row.height),
    id: Number(row.id),
    is_active: Boolean(row.is_active),
    name: row.name,
    pixel_batch_limit: Number(row.pixel_batch_limit),
    updated_at: row.updated_at,
    uuid: row.uuid,
    width: Number(row.width),
  };
}

function validateUuid(uuid: string): string {
  const clean = String(uuid || '').trim().toLowerCase();
  if (!UUID_PATTERN.test(clean)) {
    throw new CanvasValidationError('Invalid canvas UUID.', 400);
  }
  return clean;
}

function validateCanvasPayload(input: CanvasMutationInput): {
  colors: string[];
  cooldown_seconds: number;
  height: number;
  is_active: boolean;
  name: string;
  pixel_batch_limit: number;
  width: number;
} {
  const name = typeof input.name === 'string' ? input.name.trim() : '';
  if (name.length < 2 || name.length > 100) {
    throw new CanvasValidationError('Canvas name must be between 2 and 100 characters.');
  }

  const width = Number(input.width);
  const height = Number(input.height);
  if (!Number.isInteger(width) || width < MIN_DIMENSION || width > MAX_DIMENSION) {
    throw new CanvasValidationError(`Canvas width must be an integer between ${MIN_DIMENSION} and ${MAX_DIMENSION}.`);
  }
  if (!Number.isInteger(height) || height < MIN_DIMENSION || height > MAX_DIMENSION) {
    throw new CanvasValidationError(`Canvas height must be an integer between ${MIN_DIMENSION} and ${MAX_DIMENSION}.`);
  }

  const rawColors = Array.isArray(input.colors)
    ? input.colors
    : (typeof input.colors === 'string' ? input.colors.split(/[\s,;]+/).filter(Boolean) : []);
  const normalizedColors: string[] = [];
  const seen = new Set<string>();
  for (const raw of rawColors) {
    const clean = String(raw || '').trim().toUpperCase();
    const withHash = clean.startsWith('#') ? clean : `#${clean}`;
    if (!HEX_COLOR_PATTERN.test(withHash)) {
      throw new CanvasValidationError(`Invalid hexadecimal color: ${String(raw)}`);
    }
    if (!seen.has(withHash)) {
      seen.add(withHash);
      normalizedColors.push(withHash);
    }
  }

  if (normalizedColors.length < MIN_COLORS || normalizedColors.length > MAX_COLORS) {
    throw new CanvasValidationError(`Canvas palette must include between ${MIN_COLORS} and ${MAX_COLORS} unique hex colors.`);
  }

  const pixelBatchLimit = input.pixel_batch_limit === undefined || input.pixel_batch_limit === ''
    ? 10
    : Number(input.pixel_batch_limit);
  if (!Number.isInteger(pixelBatchLimit) || pixelBatchLimit < MIN_BATCH_LIMIT || pixelBatchLimit > MAX_BATCH_LIMIT) {
    throw new CanvasValidationError(`Pixel batch limit must be an integer between ${MIN_BATCH_LIMIT} and ${MAX_BATCH_LIMIT}.`);
  }

  const cooldownSeconds = input.cooldown_seconds === undefined || input.cooldown_seconds === ''
    ? 15
    : Number(input.cooldown_seconds);
  if (!Number.isInteger(cooldownSeconds) || cooldownSeconds < MIN_COOLDOWN_SECONDS || cooldownSeconds > MAX_COOLDOWN_SECONDS) {
    throw new CanvasValidationError(`Cooldown must be an integer between ${MIN_COOLDOWN_SECONDS} and ${MAX_COOLDOWN_SECONDS} seconds.`);
  }

  return {
    colors: normalizedColors,
    cooldown_seconds: cooldownSeconds,
    height,
    is_active: Boolean(input.is_active),
    name,
    pixel_batch_limit: pixelBatchLimit,
    width,
  };
}

async function listCanvases(): Promise<{ canvases: CanvasItem[]; maxCanvases: number }> {
  const db = getSpriteBoardPool();
  const [rows] = await db.execute<CanvasRow[]>(
    `SELECT id, uuid, name, width, height, colors_json, pixel_batch_limit, cooldown_seconds, is_active, created_at, updated_at
     FROM canvases
     ORDER BY is_active DESC, created_at DESC`
  );
  return {
    canvases: rows.map(mapCanvasRow),
    maxCanvases: MAX_CANVASES,
  };
}

async function createCanvas(input: CanvasMutationInput): Promise<CanvasItem> {
  const validated = validateCanvasPayload(input);
  const db = getSpriteBoardPool();
  const conn = await db.getConnection();

  try {
    await conn.beginTransaction();

    const [countRows] = await conn.execute<RowDataPacket[]>(
      'SELECT COUNT(*) AS total FROM canvases FOR UPDATE'
    );
    const total = Number(countRows[0]?.total || 0);
    if (total >= MAX_CANVASES) {
      throw new CanvasValidationError(`Maximum limit of ${MAX_CANVASES} canvases reached.`, 409);
    }

    if (validated.is_active) {
      await conn.execute('UPDATE canvases SET is_active = FALSE WHERE is_active = TRUE');
    }

    const uuid = crypto.randomUUID();
    const [insertResult] = await conn.execute<ResultSetHeader>(
      `INSERT INTO canvases (uuid, name, width, height, colors_json, pixel_batch_limit, cooldown_seconds, is_active)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        uuid,
        validated.name,
        validated.width,
        validated.height,
        JSON.stringify(validated.colors),
        validated.pixel_batch_limit,
        validated.cooldown_seconds,
        validated.is_active ? 1 : 0,
      ]
    );

    const [rows] = await conn.execute<CanvasRow[]>(
      `SELECT id, uuid, name, width, height, colors_json, pixel_batch_limit, cooldown_seconds, is_active, created_at, updated_at
       FROM canvases
       WHERE id = ?
       LIMIT 1`,
      [insertResult.insertId]
    );

    await conn.commit();
    const saved = mapCanvasRow(rows[0]);
    await publishCanvasChanged(saved.uuid);
    return saved;
  } catch (error) {
    await conn.rollback();
    throw error;
  } finally {
    conn.release();
  }
}

async function updateCanvas(uuid: string, input: CanvasMutationInput): Promise<CanvasItem> {
  const cleanUuid = validateUuid(uuid);
  const validated = validateCanvasPayload(input);
  const db = getSpriteBoardPool();
  const conn = await db.getConnection();

  try {
    await conn.beginTransaction();

    const [existingRows] = await conn.execute<CanvasRow[]>(
      'SELECT id, is_active FROM canvases WHERE uuid = ? LIMIT 1 FOR UPDATE',
      [cleanUuid]
    );
    if (existingRows.length === 0) {
      throw new CanvasValidationError('Canvas not found.', 404);
    }

    const nextActive = input.is_active === undefined ? Boolean(existingRows[0].is_active) : validated.is_active;
    if (nextActive) {
      await conn.execute('UPDATE canvases SET is_active = FALSE WHERE is_active = TRUE AND uuid <> ?', [cleanUuid]);
    }

    await conn.execute(
      `UPDATE canvases
       SET name = ?, width = ?, height = ?, colors_json = ?, pixel_batch_limit = ?, cooldown_seconds = ?, is_active = ?
       WHERE uuid = ?`,
      [
        validated.name,
        validated.width,
        validated.height,
        JSON.stringify(validated.colors),
        validated.pixel_batch_limit,
        validated.cooldown_seconds,
        nextActive ? 1 : 0,
        cleanUuid,
      ]
    );

    const [rows] = await conn.execute<CanvasRow[]>(
      `SELECT id, uuid, name, width, height, colors_json, pixel_batch_limit, cooldown_seconds, is_active, created_at, updated_at
       FROM canvases
       WHERE uuid = ?
       LIMIT 1`,
      [cleanUuid]
    );

    await conn.commit();
    const saved = mapCanvasRow(rows[0]);
    await publishCanvasChanged(saved.uuid);
    return saved;
  } catch (error) {
    await conn.rollback();
    throw error;
  } finally {
    conn.release();
  }
}

async function activateCanvas(uuid: string): Promise<CanvasItem> {
  const cleanUuid = validateUuid(uuid);
  const db = getSpriteBoardPool();
  const conn = await db.getConnection();

  try {
    await conn.beginTransaction();

    const [existingRows] = await conn.execute<CanvasRow[]>(
      'SELECT id FROM canvases WHERE uuid = ? LIMIT 1 FOR UPDATE',
      [cleanUuid]
    );
    if (existingRows.length === 0) {
      throw new CanvasValidationError('Canvas not found.', 404);
    }

    await conn.execute('UPDATE canvases SET is_active = FALSE WHERE is_active = TRUE');
    await conn.execute('UPDATE canvases SET is_active = TRUE WHERE uuid = ?', [cleanUuid]);

    const [rows] = await conn.execute<CanvasRow[]>(
      `SELECT id, uuid, name, width, height, colors_json, pixel_batch_limit, cooldown_seconds, is_active, created_at, updated_at
       FROM canvases
       WHERE uuid = ?
       LIMIT 1`,
      [cleanUuid]
    );

    await conn.commit();
    const saved = mapCanvasRow(rows[0]);
    await publishCanvasChanged(saved.uuid);
    return saved;
  } catch (error) {
    await conn.rollback();
    throw error;
  } finally {
    conn.release();
  }
}

async function deleteCanvas(uuid: string): Promise<void> {
  const cleanUuid = validateUuid(uuid);
  const db = getSpriteBoardPool();
  const [result] = await db.execute<ResultSetHeader>('DELETE FROM canvases WHERE uuid = ?', [cleanUuid]);
  if (result.affectedRows === 0) {
    throw new CanvasValidationError('Canvas not found.', 404);
  }
  await publishCanvasChanged(cleanUuid, true);
}

export {
  activateCanvas,
  CanvasValidationError,
  createCanvas,
  deleteCanvas,
  listCanvases,
  MAX_CANVASES,
  updateCanvas
};

export type {
  CanvasItem,
  CanvasMutationInput
};
