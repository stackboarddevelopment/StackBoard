import { appPool } from '../config/database.config.js';
import { config } from '../config/env.config.js';
import crypto from 'crypto';
import { deleteFromS3, sanitizeAndUploadToS3 } from './s3.service.js';
import { ensureUserAppProfile, invalidateUserCache } from './user.service.js';
import { logger } from '../utils/logger.js';
import type { RowDataPacket } from 'mysql2';

const STAMP_MIN_DIMENSION = 4;
const STAMP_MAX_DIMENSION = 256;
const STAMP_COOLDOWN_SECONDS = 180;
const STAMP_BASE_COINS = 25;
const STAMP_TRANSPARENT_BYTE = 255;
const MAX_STAMP_COORD = 1_000_000;
const MAX_BONUS_PIXEL_BATCH = 200;
const SQL_BATCH_SIZE = 2000;

class StampError extends Error {
  public readonly code: string;
  public readonly retryAfterSeconds?: number;
  public readonly statusCode: number;

  constructor(
    statusCode: number,
    code: string,
    message: string,
    retryAfterSeconds?: number
  ) {
    super(message);
    this.name = 'StampError';
    this.statusCode = statusCode;
    this.code = code;
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

interface StampConfigResult {
  baseCoins: number;
  cooldownSeconds: number;
  maxDimension: number;
  minDimension: number;
  retryAfterSeconds: number;
}

interface ApplyImageStampParams {
  fileBuffer: Buffer;
  height: number;
  originalName: string;
  pixelsBase64: string;
  userId: number;
  username: string;
  width: number;
  x: number;
  y: number;
}

interface ApplyImageStampResult {
  coinCost: number;
  coinsBalance: number;
  cooldownSeconds: number;
  height: number;
  imageUrl: string;
  stampUuid: string;
  visiblePixels: number;
  width: number;
  x: number;
  y: number;
}

function calculateStampCoinCost(visiblePixels: number): number {
  if (!Number.isFinite(visiblePixels) || visiblePixels <= 0) {
    return 0;
  }
  return STAMP_BASE_COINS + Math.ceil(visiblePixels * 0.18 + Math.pow(visiblePixels, 1.15) * 0.04);
}

async function getStampConfigForUser(userId?: number): Promise<StampConfigResult> {
  let retryAfterSeconds = 0;

  if (userId && userId > 0) {
    const [canvasRows] = await appPool.query<RowDataPacket[]>(
      "SELECT id FROM canvases WHERE status = 'active' LIMIT 1"
    );
    if (canvasRows.length > 0) {
      const canvasId = Number(canvasRows[0].id);
      const [stampRows] = await appPool.query<RowDataPacket[]>(
        `SELECT TIMESTAMPDIFF(SECOND, created_at, CURRENT_TIMESTAMP) AS elapsed_secs
         FROM canvas_stamps
         WHERE canvas_id = ? AND user_id = ?
         ORDER BY created_at DESC
         LIMIT 1`,
        [canvasId, userId]
      );
      if (stampRows.length > 0) {
        const elapsed = Math.max(0, Number(stampRows[0].elapsed_secs || 0));
        retryAfterSeconds = Math.max(0, STAMP_COOLDOWN_SECONDS - elapsed);
      }
    }
  }

  return {
    baseCoins: STAMP_BASE_COINS,
    cooldownSeconds: STAMP_COOLDOWN_SECONDS,
    maxDimension: STAMP_MAX_DIMENSION,
    minDimension: STAMP_MIN_DIMENSION,
    retryAfterSeconds,
  };
}

async function notifyWsServerStamp(payload: {
  canvasId: number;
  height: number;
  pixelsBase64: string;
  userId: number;
  username: string;
  width: number;
  x: number;
  y: number;
}): Promise<void> {
  const base = config.wsInternalUrl.replace(/\/+$/, '');
  if (!base) {
    return;
  }
  const ts = String(Math.floor(Date.now() / 1000));
  const bodyStr = JSON.stringify(payload);
  const sig = crypto
    .createHmac('sha256', config.sessionSecret)
    .update(`${ts}.${bodyStr}`)
    .digest('hex');

  try {
    const res = await fetch(`${base}/internal/stamp`, {
      body: bodyStr,
      headers: {
        'Content-Type': 'application/json',
        'x-internal-signature': sig,
        'x-internal-timestamp': ts,
      },
      method: 'POST',
    });
    if (!res.ok) {
      logger.app.warn(`[Stamp] Internal WS stamp sync failed with status ${res.status}`);
    }
  } catch (err) {
    logger.app.warn('[Stamp] Failed to notify WS server for stamp sync:', err);
  }
}

async function applyImageStamp(params: ApplyImageStampParams): Promise<ApplyImageStampResult> {
  const { fileBuffer, height, originalName, pixelsBase64, userId, username, width, x, y } = params;

  if (
    !Number.isInteger(x) ||
    !Number.isInteger(y) ||
    !Number.isInteger(width) ||
    !Number.isInteger(height)
  ) {
    throw new StampError(400, 'INVALID_COORDS', 'Coordinates and dimensions must be integers.');
  }

  if (
    width < STAMP_MIN_DIMENSION ||
    width > STAMP_MAX_DIMENSION ||
    height < STAMP_MIN_DIMENSION ||
    height > STAMP_MAX_DIMENSION
  ) {
    throw new StampError(
      400,
      'INVALID_DIMENSIONS',
      `Stamp dimensions must be between ${STAMP_MIN_DIMENSION} and ${STAMP_MAX_DIMENSION} pixels.`
    );
  }

  if (
    Math.abs(x) > MAX_STAMP_COORD ||
    Math.abs(y) > MAX_STAMP_COORD ||
    Math.abs(x + width - 1) > MAX_STAMP_COORD ||
    Math.abs(y + height - 1) > MAX_STAMP_COORD
  ) {
    throw new StampError(400, 'OUT_OF_BOUNDS', 'Stamp placement exceeds allowed canvas bounds.');
  }

  if (!pixelsBase64 || typeof pixelsBase64 !== 'string') {
    throw new StampError(400, 'INVALID_PIXEL_DATA', 'Quantized pixel data is required.');
  }

  const decoded = Buffer.from(pixelsBase64.trim(), 'base64');
  if (decoded.length !== width * height) {
    throw new StampError(
      400,
      'INVALID_PIXEL_DATA',
      'Quantized pixel payload length does not match stamp dimensions.'
    );
  }

  const upload = await sanitizeAndUploadToS3({
    allowedCategories: ['image'],
    allowedMimeTypes: ['image/png', 'image/jpeg', 'image/webp', 'image/gif'],
    body: fileBuffer,
    folder: 'stamps',
    maxSizeBytes: 5 * 1024 * 1024,
    originalName: originalName || 'stamp.png',
    prefix: `stamp_${userId}`,
  });

  await ensureUserAppProfile(userId);
  const conn = await appPool.getConnection();
  const stampUuid = crypto.randomUUID();
  let canvasId = 0;
  let coinCost = 0;
  let coinsBalance = 0;
  let visiblePixels = 0;

  try {
    await conn.beginTransaction();

    const [canvasRows] = await conn.query<RowDataPacket[]>(
      `SELECT id, status, is_read_only, pixel_batch_limit,
              (starts_at IS NOT NULL AND starts_at > CURRENT_TIMESTAMP) AS not_started
       FROM canvases
       WHERE status = 'active'
       LIMIT 1`
    );

    if (canvasRows.length === 0) {
      throw new StampError(404, 'NO_ACTIVE_CANVAS', 'There is no active canvas.');
    }

    const activeCanvas = canvasRows[0];
    canvasId = Number(activeCanvas.id);
    if (Boolean(activeCanvas.is_read_only)) {
      throw new StampError(403, 'CANVAS_READ_ONLY', 'Canvas is currently in read-only mode.');
    }
    if (Number(activeCanvas.not_started || 0) !== 0) {
      throw new StampError(403, 'CANVAS_NOT_STARTED', 'Canvas placement has not started yet.');
    }

    const [[paletteRows], [unlockedRows]] = await Promise.all([
      conn.query<RowDataPacket[]>(
        'SELECT color_index, pack_id FROM canvas_palette_colors WHERE canvas_id = ? AND is_enabled = TRUE',
        [canvasId]
      ),
      conn.query<RowDataPacket[]>(
        'SELECT item_id FROM user_unlocked_items WHERE user_id = ?',
        [userId]
      ),
    ]);
    const colorPackMap = new Map<number, string | null>(
      paletteRows.map((r) => [Number(r.color_index), r.pack_id ? String(r.pack_id) : null])
    );
    const unlockedSet = new Set<string>(unlockedRows.map((r) => String(r.item_id)));

    const pixelsToWrite: Array<{ colorIndex: number; px: number; py: number }> = [];
    for (let dy = 0; dy < height; dy++) {
      for (let dx = 0; dx < width; dx++) {
        const colorIndex = decoded[dy * width + dx];
        if (colorIndex === STAMP_TRANSPARENT_BYTE) {
          continue;
        }
        if (!colorPackMap.has(colorIndex)) {
          throw new StampError(
            400,
            'INVALID_COLOR',
            'Stamp contains a color that is not enabled in the active canvas palette.'
          );
        }
        const requiredPack = colorPackMap.get(colorIndex);
        if (requiredPack && !unlockedSet.has(requiredPack)) {
          throw new StampError(
            403,
            'LOCKED_COLOR',
            'Stamp contains a color from a locked content pack. Unlock it in the shop first.'
          );
        }
        pixelsToWrite.push({
          colorIndex,
          px: x + dx,
          py: y + dy,
        });
      }
    }

    visiblePixels = pixelsToWrite.length;
    if (visiblePixels === 0) {
      throw new StampError(
        400,
        'EMPTY_STAMP',
        'Image has no visible opaque pixels to stamp.'
      );
    }

    coinCost = calculateStampCoinCost(visiblePixels);

    const [profileRows] = await conn.query<RowDataPacket[]>(
      'SELECT coins_balance, bonus_pixel_batch FROM user_app_profiles WHERE user_id = ? LIMIT 1 FOR UPDATE',
      [userId]
    );

    const currentCoins = Number(profileRows[0]?.coins_balance || 0);
    const bonusBatch = Math.min(
      MAX_BONUS_PIXEL_BATCH,
      Number(profileRows[0]?.bonus_pixel_batch || 0)
    );
    const baseBatch = Number(activeCanvas.pixel_batch_limit || 10);

    await conn.query(
      `INSERT IGNORE INTO canvas_participants (canvas_id, user_id, available_pixels, last_recharge_at)
       VALUES (?, ?, ?, CURRENT_TIMESTAMP(3))`,
      [canvasId, userId, baseBatch + bonusBatch]
    );

    const [partRows] = await conn.query<RowDataPacket[]>(
      `SELECT (is_blocked = TRUE AND (blocked_until IS NULL OR blocked_until > CURRENT_TIMESTAMP)) AS effectively_blocked
       FROM canvas_participants
       WHERE canvas_id = ? AND user_id = ?
       LIMIT 1
       FOR UPDATE`,
      [canvasId, userId]
    );

    if (Number(partRows[0]?.effectively_blocked || 0) !== 0) {
      throw new StampError(
        403,
        'USER_BLOCKED',
        'Your account is blocked from placing pixels on this canvas.'
      );
    }

    const [recentStamps] = await conn.query<RowDataPacket[]>(
      `SELECT TIMESTAMPDIFF(SECOND, created_at, CURRENT_TIMESTAMP) AS elapsed_secs
       FROM canvas_stamps
       WHERE canvas_id = ? AND user_id = ?
       ORDER BY created_at DESC
       LIMIT 1`,
      [canvasId, userId]
    );

    if (recentStamps.length > 0) {
      const elapsed = Math.max(0, Number(recentStamps[0].elapsed_secs || 0));
      if (elapsed < STAMP_COOLDOWN_SECONDS) {
        const remaining = STAMP_COOLDOWN_SECONDS - elapsed;
        throw new StampError(
          429,
          'STAMP_COOLDOWN',
          `Please wait ${remaining} seconds before stamping another image.`,
          remaining
        );
      }
    }

    const [memberRows] = await conn.query<RowDataPacket[]>(
      'SELECT alliance_id FROM alliance_members WHERE canvas_id = ? AND user_id = ? LIMIT 1',
      [canvasId, userId]
    );
    const userAllianceId = memberRows.length > 0 ? Number(memberRows[0].alliance_id) : null;

    const [hqConflictRows] = await conn.query<RowDataPacket[]>(
      `SELECT id, name
       FROM alliances
       WHERE canvas_id = ?
         AND hq_x IS NOT NULL
         AND hq_y IS NOT NULL
         AND (? IS NULL OR id != ?)
         AND hq_x < ?
         AND (hq_x + hq_width) > ?
         AND hq_y < ?
         AND (hq_y + hq_height) > ?
       LIMIT 1`,
      [canvasId, userAllianceId, userAllianceId, x + width, x, y + height, y]
    );

    if (hqConflictRows.length > 0) {
      throw new StampError(
        403,
        'HQ_PROTECTED',
        'You cannot stamp images over another alliance headquarters.'
      );
    }

    if (currentCoins < coinCost) {
      throw new StampError(
        402,
        'INSUFFICIENT_COINS',
        `You need ${coinCost} coins to stamp this image.`
      );
    }

    coinsBalance = currentCoins - coinCost;

    await conn.query(
      'UPDATE user_app_profiles SET coins_balance = ? WHERE user_id = ?',
      [coinsBalance, userId]
    );

    await conn.query(
      `INSERT INTO coin_transactions (
        user_id, delta, balance_after, reason, package_id, stripe_payment_intent_id
      ) VALUES (?, ?, ?, 'image_stamp', ?, NULL)`,
      [userId, -coinCost, coinsBalance, `${width}x${height}`]
    );

    for (let offset = 0; offset < pixelsToWrite.length; offset += SQL_BATCH_SIZE) {
      const slice = pixelsToWrite.slice(offset, offset + SQL_BATCH_SIZE);
      const pixelValues = slice.map((p) => [canvasId, p.px, p.py, p.colorIndex, userId]);
      const historyValues = slice.map((p) => [canvasId, p.px, p.py, p.colorIndex, userId]);

      await conn.query(
        `INSERT INTO canvas_pixels (canvas_id, x, y, color_index, updated_by)
         VALUES ?
         ON DUPLICATE KEY UPDATE
           color_index = VALUES(color_index),
           custom_hex = NULL,
           updated_by = VALUES(updated_by),
           updated_at = CURRENT_TIMESTAMP(3)`,
        [pixelValues]
      );

      await conn.query(
        'INSERT INTO canvas_pixel_history (canvas_id, x, y, color_index, user_id) VALUES ?',
        [historyValues]
      );
    }

    await conn.query(
      `UPDATE canvas_participants
       SET pixels_placed_count = pixels_placed_count + ?,
           first_placed_at = COALESCE(first_placed_at, CURRENT_TIMESTAMP),
           last_placed_at = CURRENT_TIMESTAMP
       WHERE canvas_id = ? AND user_id = ?`,
      [visiblePixels, canvasId, userId]
    );

    if (userAllianceId !== null) {
      await conn.query(
        `UPDATE alliance_members
         SET pixels_placed_count = pixels_placed_count + ?
         WHERE alliance_id = ? AND canvas_id = ? AND user_id = ?`,
        [visiblePixels, userAllianceId, canvasId, userId]
      );
      await conn.query(
        `UPDATE alliances
         SET total_pixels_placed = total_pixels_placed + ?
         WHERE id = ? AND canvas_id = ?`,
        [visiblePixels, userAllianceId, canvasId]
      );
    }

    await conn.query(
      `INSERT INTO canvas_stamps (
        uuid, canvas_id, user_id, x, y, width, height, visible_pixels, coin_cost, image_s3_key, image_url
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [stampUuid, canvasId, userId, x, y, width, height, visiblePixels, coinCost, upload.key, upload.url]
    );

    await conn.commit();
  } catch (error) {
    try {
      await conn.rollback();
    } catch {}
    void deleteFromS3(upload.key);
    throw error;
  } finally {
    conn.release();
  }

  await invalidateUserCache(userId);
  await notifyWsServerStamp({
    canvasId,
    height,
    pixelsBase64: pixelsBase64.trim(),
    userId,
    username,
    width,
    x,
    y,
  });

  return {
    coinCost,
    coinsBalance,
    cooldownSeconds: STAMP_COOLDOWN_SECONDS,
    height,
    imageUrl: upload.url,
    stampUuid,
    visiblePixels,
    width,
    x,
    y,
  };
}

export {
  STAMP_BASE_COINS,
  STAMP_COOLDOWN_SECONDS,
  STAMP_MAX_DIMENSION,
  STAMP_MIN_DIMENSION,
  STAMP_TRANSPARENT_BYTE,
  StampError,
  applyImageStamp,
  calculateStampCoinCost,
  getStampConfigForUser,
};

export type {
  ApplyImageStampParams,
  ApplyImageStampResult,
  StampConfigResult,
};
