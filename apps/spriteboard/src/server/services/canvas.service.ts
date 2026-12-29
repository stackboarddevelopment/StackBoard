import { getRedisClient } from '../config/redis.config.js';
import { pool } from '../config/database.config.js';
import type { RowDataPacket } from 'mysql2/promise';

const ACTIVE_CANVAS_CACHE_KEY = 'spriteboard:canvas:active_meta';
const ACTIVE_CANVAS_CACHE_TTL_SECONDS = 30;
const NONE_SENTINEL = '__NONE__';

interface ActiveCanvasRow extends RowDataPacket {
  colors_json: string | string[];
  cooldown_seconds: number;
  created_at: string;
  height: number;
  is_active: number | boolean;
  name: string;
  pixel_batch_limit: number;
  updated_at: string;
  uuid: string;
  width: number;
}

interface ActiveCanvasPayload {
  colors: string[];
  cooldown_seconds: number;
  created_at: string;
  height: number;
  is_active: boolean;
  name: string;
  pixel_batch_limit: number;
  updated_at: string;
  uuid: string;
  width: number;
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

async function getActiveCanvas(): Promise<ActiveCanvasPayload | null> {
  const redis = getRedisClient();
  try {
    const cached = await redis.get(ACTIVE_CANVAS_CACHE_KEY);
    if (cached === NONE_SENTINEL) {
      return null;
    }
    if (cached) {
      return JSON.parse(cached) as ActiveCanvasPayload;
    }
  } catch {}

  const [rows] = await pool.execute<ActiveCanvasRow[]>(
    `SELECT uuid, name, width, height, colors_json, pixel_batch_limit, cooldown_seconds, is_active, created_at, updated_at
     FROM canvases
     WHERE is_active = TRUE
     ORDER BY updated_at DESC
     LIMIT 1`
  );

  if (rows.length === 0) {
    try {
      await redis.set(ACTIVE_CANVAS_CACHE_KEY, NONE_SENTINEL, 'EX', ACTIVE_CANVAS_CACHE_TTL_SECONDS);
    } catch {}
    return null;
  }

  const row = rows[0];
  const payload: ActiveCanvasPayload = {
    colors: parseColorsField(row.colors_json),
    cooldown_seconds: Number(row.cooldown_seconds),
    created_at: row.created_at,
    height: Number(row.height),
    is_active: Boolean(row.is_active),
    name: row.name,
    pixel_batch_limit: Number(row.pixel_batch_limit),
    updated_at: row.updated_at,
    uuid: row.uuid,
    width: Number(row.width),
  };

  try {
    await redis.set(ACTIVE_CANVAS_CACHE_KEY, JSON.stringify(payload), 'EX', ACTIVE_CANVAS_CACHE_TTL_SECONDS);
  } catch {}

  return payload;
}

export {
  ACTIVE_CANVAS_CACHE_KEY,
  getActiveCanvas
};

export type {
  ActiveCanvasPayload
};
