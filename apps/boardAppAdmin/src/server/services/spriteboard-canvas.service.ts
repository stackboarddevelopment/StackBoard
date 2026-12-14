import { centralPool, getAppDatabasePool } from '../config/database.config.js';
import { config } from '../config/env.config.js';
import crypto from 'crypto';
import { getAppByCode, recordAdminAuditLog } from './admin-rbac.service.js';
import { logger } from '../utils/logger.js';
import type { Pool, ResultSetHeader, RowDataPacket } from 'mysql2/promise';

interface CanvasDbRow extends RowDataPacket {
  activated_at: string | null;
  created_at: string;
  created_by: number | null;
  ended_at: string | null;
  ends_at: string | null;
  id: number;
  is_read_only: number;
  name: string;
  pixel_batch_limit: number;
  pixel_recharge_seconds: number;
  slug: string;
  starts_at: string | null;
  status: 'active' | 'archived' | 'draft' | 'ended' | 'scheduled';
  updated_at: string;
  updated_by: number | null;
  uuid: string;
}

interface PaletteRow extends RowDataPacket {
  canvas_id: number;
  color_index: number;
  hex_color: string;
  id: number;
  is_enabled: number;
  name: string | null;
  sort_order: number;
}

interface CountRow extends RowDataPacket {
  canvas_id: number;
  cnt: number;
}

interface ParticipantRow extends RowDataPacket {
  available_pixels: number;
  blocked_reason: string | null;
  blocked_until: string | null;
  canvas_id: number;
  is_blocked: number;
  last_placed_at: string | null;
  pixels_placed_count: number;
  user_id: number;
}

interface CentralUserBriefRow extends RowDataPacket {
  email: string;
  id: number;
  username: string;
}

interface EventRow extends RowDataPacket {
  actor_user_id: number | null;
  canvas_id: number;
  created_at: string;
  event_type: string;
  id: number;
  next_state: unknown;
  previous_state: unknown;
  reason: string | null;
}

interface PaletteColorInput {
  colorIndex?: number;
  hexColor: string;
  isEnabled?: boolean;
  name?: string | null;
  sortOrder?: number;
}

interface CreateCanvasInput {
  activateNow?: boolean;
  endsAt?: string | null;
  name: string;
  palette?: PaletteColorInput[];
  pixelBatchLimit?: number;
  pixelRechargeSeconds?: number;
  slug?: string;
  startsAt?: string | null;
}

interface UpdateCanvasInput {
  endsAt?: string | null;
  name?: string;
  pixelBatchLimit?: number;
  pixelRechargeSeconds?: number;
  startsAt?: string | null;
}

class CanvasServiceError extends Error {
  public code: string;
  public status: number;

  constructor(message: string, status = 400, code = 'INVALID_CANVAS_REQUEST') {
    super(message);
    this.status = status;
    this.code = code;
  }
}

const HEX_COLOR_REGEX = /^#[0-9A-Fa-f]{6}$/;
const SLUG_REGEX = /^[a-z0-9-]+$/;

function generateCanvasSlug(name: string): string {
  const base = name
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 68);
  const suffix = crypto.randomBytes(3).toString('hex');
  return base ? `${base}-${suffix}` : `canvas-${suffix}`;
}

const DEFAULT_PALETTE: Array<{ hexColor: string; name: string }> = [
  { hexColor: '#FFFFFF', name: 'White' },
  { hexColor: '#E4E4E4', name: 'Light Gray' },
  { hexColor: '#888888', name: 'Gray' },
  { hexColor: '#222222', name: 'Black' },
  { hexColor: '#FFA7D1', name: 'Pink' },
  { hexColor: '#E50000', name: 'Red' },
  { hexColor: '#E59500', name: 'Orange' },
  { hexColor: '#A06A42', name: 'Brown' },
  { hexColor: '#E5D900', name: 'Yellow' },
  { hexColor: '#94E044', name: 'Lime' },
  { hexColor: '#02BE01', name: 'Green' },
  { hexColor: '#00D3DD', name: 'Cyan' },
  { hexColor: '#0083C7', name: 'Blue' },
  { hexColor: '#0000EA', name: 'Dark Blue' },
  { hexColor: '#CF6EE4', name: 'Lavender' },
  { hexColor: '#820080', name: 'Purple' },
];

async function getSpriteboardContext(): Promise<{ appId: number; pool: Pool }> {
  const app = await getAppByCode('spriteboard');
  if (!app || !app.db_name) {
    throw new CanvasServiceError('Spriteboard database is not configured.', 500, 'APP_NOT_CONFIGURED');
  }
  return {
    appId: app.id,
    pool: getAppDatabasePool(app.db_name),
  };
}

function normalizeMysqlDateTime(raw: unknown): string | null {
  if (raw === null || raw === undefined || raw === '') {
    return null;
  }
  if (typeof raw !== 'string') {
    throw new CanvasServiceError('Invalid date format.');
  }
  const trimmed = raw.trim();
  if (!trimmed) {
    return null;
  }
  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) {
    throw new CanvasServiceError('Invalid date format.');
  }
  return parsed.toISOString().slice(0, 19).replace('T', ' ');
}

function normalizeHex(raw: unknown, fallback?: string): string {
  const str = typeof raw === 'string' ? raw.trim().toUpperCase() : (fallback || '');
  if (!HEX_COLOR_REGEX.test(str)) {
    throw new CanvasServiceError('Color must be a valid 6-digit hex code (#RRGGBB).');
  }
  return str;
}

async function notifySpriteboardWs(params: {
  actorUserId: number | null;
  canvasId: number;
  data?: Record<string, unknown>;
  event: 'canvas_switched' | 'canvas_updated' | 'participant_updated';
  userId?: number;
}): Promise<void> {
  const baseUrl = config.spriteboardWsInternalUrl.trim().replace(/\/+$/, '');
  if (!baseUrl) {
    return;
  }

  const body = JSON.stringify({
    actorUserId: params.actorUserId,
    canvasId: params.canvasId,
    data: params.data || {},
    event: params.event,
    userId: params.userId ?? null,
  });

  const timestamp = String(Math.floor(Date.now() / 1000));
  const signature = crypto
    .createHmac('sha256', config.sessionSecret)
    .update(`${timestamp}.${body}`)
    .digest('hex');

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 5000);
  try {
    const res = await fetch(`${baseUrl}/internal/sync`, {
      body,
      headers: {
        'Content-Type': 'application/json',
        'X-Internal-Signature': signature,
        'X-Internal-Timestamp': timestamp,
      },
      method: 'POST',
      signal: controller.signal,
    });
    if (!res.ok) {
      logger.system.warn(`[SpriteboardSync] WS server responded with status ${res.status}`);
    }
  } catch (err) {
    logger.system.warn('[SpriteboardSync] Failed to notify Spriteboard WS server:', err);
  } finally {
    clearTimeout(timeout);
  }
}

function serializeCanvas(
  row: CanvasDbRow,
  paletteRows: PaletteRow[],
  counts?: { paintedPixelsCount: number; participantsCount: number }
) {
  return {
    activatedAt: row.activated_at,
    createdAt: row.created_at,
    endedAt: row.ended_at,
    endsAt: row.ends_at,
    id: Number(row.id),
    isReadOnly: Boolean(row.is_read_only),
    name: row.name,
    paintedPixelsCount: counts?.paintedPixelsCount ?? 0,
    palette: paletteRows.map((p) => ({
      colorIndex: Number(p.color_index),
      hexColor: p.hex_color,
      id: Number(p.id),
      isEnabled: Boolean(p.is_enabled),
      name: p.name,
      sortOrder: Number(p.sort_order),
    })),
    participantsCount: counts?.participantsCount ?? 0,
    pixelBatchLimit: Number(row.pixel_batch_limit),
    pixelRechargeSeconds: Number(row.pixel_recharge_seconds),
    slug: row.slug,
    startsAt: row.starts_at,
    status: row.status,
    updatedAt: row.updated_at,
    uuid: row.uuid,
  };
}

async function listCanvases() {
  const { pool } = await getSpriteboardContext();

  const [canvasRows] = await pool.execute<CanvasDbRow[]>(
    'SELECT * FROM canvases ORDER BY (status = \'active\') DESC, created_at DESC, id DESC'
  );
  if (canvasRows.length === 0) {
    return [];
  }

  const [paletteRows] = await pool.execute<PaletteRow[]>(
    'SELECT * FROM canvas_palette_colors ORDER BY canvas_id ASC, sort_order ASC, color_index ASC'
  );
  const [pixelCounts] = await pool.execute<CountRow[]>(
    'SELECT canvas_id, COUNT(*) AS cnt FROM canvas_pixels GROUP BY canvas_id'
  );
  const [partCounts] = await pool.execute<CountRow[]>(
    'SELECT canvas_id, COUNT(*) AS cnt FROM canvas_participants GROUP BY canvas_id'
  );

  const paletteByCanvas = new Map<number, PaletteRow[]>();
  for (const row of paletteRows) {
    const list = paletteByCanvas.get(row.canvas_id) || [];
    list.push(row);
    paletteByCanvas.set(row.canvas_id, list);
  }

  const pixelMap = new Map(pixelCounts.map((r) => [Number(r.canvas_id), Number(r.cnt)]));
  const partMap = new Map(partCounts.map((r) => [Number(r.canvas_id), Number(r.cnt)]));

  return canvasRows.map((row) =>
    serializeCanvas(row, paletteByCanvas.get(row.id) || [], {
      paintedPixelsCount: pixelMap.get(row.id) || 0,
      participantsCount: partMap.get(row.id) || 0,
    })
  );
}

async function getCanvasDetail(canvasId: number) {
  const { pool } = await getSpriteboardContext();

  const [canvasRows] = await pool.execute<CanvasDbRow[]>(
    'SELECT * FROM canvases WHERE id = ? LIMIT 1',
    [canvasId]
  );
  const canvas = canvasRows[0];
  if (!canvas) {
    throw new CanvasServiceError('Canvas not found.', 404, 'CANVAS_NOT_FOUND');
  }

  const [paletteRows] = await pool.execute<PaletteRow[]>(
    'SELECT * FROM canvas_palette_colors WHERE canvas_id = ? ORDER BY sort_order ASC, color_index ASC',
    [canvasId]
  );
  const [pixelCountRows] = await pool.execute<CountRow[]>(
    'SELECT canvas_id, COUNT(*) AS cnt FROM canvas_pixels WHERE canvas_id = ? GROUP BY canvas_id',
    [canvasId]
  );
  const [partCountRows] = await pool.execute<CountRow[]>(
    'SELECT canvas_id, COUNT(*) AS cnt FROM canvas_participants WHERE canvas_id = ? GROUP BY canvas_id',
    [canvasId]
  );
  const [participants] = await pool.execute<ParticipantRow[]>(
    `SELECT canvas_id, user_id, available_pixels, pixels_placed_count, is_blocked, blocked_reason, blocked_until, last_placed_at
     FROM canvas_participants
     WHERE canvas_id = ?
     ORDER BY is_blocked DESC, pixels_placed_count DESC
     LIMIT 50`,
    [canvasId]
  );
  const [events] = await pool.execute<EventRow[]>(
    `SELECT id, canvas_id, actor_user_id, event_type, previous_state, next_state, reason, created_at
     FROM canvas_events
     WHERE canvas_id = ?
     ORDER BY created_at DESC, id DESC
     LIMIT 50`,
    [canvasId]
  );

  const userIds = Array.from(
    new Set([
      ...participants.map((p) => Number(p.user_id)),
      ...events.map((e) => Number(e.actor_user_id)).filter((id) => id > 0),
    ])
  );

  const usersMap = new Map<number, { email: string; username: string }>();
  if (userIds.length > 0) {
    const placeholders = userIds.map(() => '?').join(',');
    const [userRows] = await centralPool.execute<CentralUserBriefRow[]>(
      `SELECT id, username, email FROM users WHERE id IN (${placeholders})`,
      userIds
    );
    for (const u of userRows) {
      usersMap.set(Number(u.id), { email: u.email, username: u.username });
    }
  }

  return {
    canvas: serializeCanvas(canvas, paletteRows, {
      paintedPixelsCount: Number(pixelCountRows[0]?.cnt || 0),
      participantsCount: Number(partCountRows[0]?.cnt || 0),
    }),
    events: events.map((ev) => ({
      actorUserId: ev.actor_user_id,
      actorUsername: ev.actor_user_id ? (usersMap.get(Number(ev.actor_user_id))?.username || null) : null,
      createdAt: ev.created_at,
      eventType: ev.event_type,
      id: Number(ev.id),
      nextState: ev.next_state,
      previousState: ev.previous_state,
      reason: ev.reason,
    })),
    participants: participants.map((p) => ({
      availablePixels: Number(p.available_pixels),
      blockedReason: p.blocked_reason,
      blockedUntil: p.blocked_until,
      email: usersMap.get(Number(p.user_id))?.email || '',
      isBlocked: Boolean(p.is_blocked),
      lastPlacedAt: p.last_placed_at,
      pixelsPlacedCount: Number(p.pixels_placed_count),
      userId: Number(p.user_id),
      username: usersMap.get(Number(p.user_id))?.username || `user_${p.user_id}`,
    })),
  };
}

async function createCanvas(input: CreateCanvasInput, actorUserId: number, ipAddress: string) {
  const name = typeof input.name === 'string' ? input.name.trim() : '';
  const rawSlug = typeof input.slug === 'string' ? input.slug.trim().toLowerCase() : '';
  const slug = rawSlug || generateCanvasSlug(name);
  const batchLimit = input.pixelBatchLimit !== undefined ? Number(input.pixelBatchLimit) : 10;
  const rechargeSeconds = input.pixelRechargeSeconds !== undefined ? Number(input.pixelRechargeSeconds) : 10;
  const startsAt = normalizeMysqlDateTime(input.startsAt);
  const endsAt = normalizeMysqlDateTime(input.endsAt);

  if (!name || name.length > 120) {
    throw new CanvasServiceError('Canvas name is required (max 120 characters).');
  }
  if (!slug || slug.length > 80 || !SLUG_REGEX.test(slug)) {
    throw new CanvasServiceError('Canvas slug must contain lowercase letters, numbers, and hyphens only.');
  }
  if (!Number.isInteger(batchLimit) || batchLimit < 1 || batchLimit > 200) {
    throw new CanvasServiceError('Pixel batch limit must be between 1 and 200.');
  }
  if (!Number.isInteger(rechargeSeconds) || rechargeSeconds < 0 || rechargeSeconds > 86400) {
    throw new CanvasServiceError('Pixel recharge seconds must be between 0 and 86400.');
  }
  if (startsAt && endsAt && new Date(endsAt) <= new Date(startsAt)) {
    throw new CanvasServiceError('End date must be after start date.');
  }

  const rawPalette: PaletteColorInput[] = Array.isArray(input.palette) && input.palette.length > 0
    ? input.palette
    : DEFAULT_PALETTE;
  if (rawPalette.length > 64) {
    throw new CanvasServiceError('Palette cannot exceed 64 colors.');
  }

  const seenHex = new Set<string>();
  const normalizedPalette = rawPalette.map((item, idx) => {
    const hexColor = normalizeHex(item.hexColor);
    if (seenHex.has(hexColor)) {
      throw new CanvasServiceError(`Duplicate hex color in palette: ${hexColor}`);
    }
    seenHex.add(hexColor);
    return {
      colorIndex: idx,
      hexColor,
      isEnabled: item.isEnabled !== undefined ? Boolean(item.isEnabled) : true,
      name: typeof item.name === 'string' && item.name.trim() ? item.name.trim().slice(0, 60) : null,
      sortOrder: idx,
    };
  });

  const { appId, pool } = await getSpriteboardContext();
  const conn = await pool.getConnection();
  let createdId = 0;

  try {
    await conn.beginTransaction();

    if (input.activateNow) {
      const [prevActives] = await conn.execute<CanvasDbRow[]>(
        "SELECT * FROM canvases WHERE status = 'active' FOR UPDATE"
      );
      for (const prev of prevActives) {
        await conn.execute(
          "UPDATE canvases SET status = 'ended', ended_at = CURRENT_TIMESTAMP, updated_by = ? WHERE id = ?",
          [actorUserId, prev.id]
        );
        await conn.execute(
          `INSERT INTO canvas_events (canvas_id, actor_user_id, event_type, previous_state, next_state, reason)
           VALUES (?, ?, 'deactivated', ?, ?, 'Replaced by newly activated canvas')`,
          [prev.id, actorUserId, JSON.stringify({ status: 'active' }), JSON.stringify({ status: 'ended' })]
        );
      }
    }

    const uuid = crypto.randomUUID();
    const initialStatus = input.activateNow ? 'active' : (startsAt ? 'scheduled' : 'draft');

    const [insertRes] = await conn.execute<ResultSetHeader>(
      `INSERT INTO canvases (
         uuid, slug, name, pixel_batch_limit, pixel_recharge_seconds, status,
         is_read_only, starts_at, ends_at, activated_at, created_by, updated_by
       ) VALUES (?, ?, ?, ?, ?, ?, FALSE, ?, ?, ?, ?, ?)`,
      [
        uuid,
        slug,
        name,
        batchLimit,
        rechargeSeconds,
        initialStatus,
        startsAt,
        endsAt,
        input.activateNow ? new Date().toISOString().slice(0, 19).replace('T', ' ') : null,
        actorUserId,
        actorUserId,
      ]
    );
    createdId = insertRes.insertId;

    for (const color of normalizedPalette) {
      await conn.execute(
        `INSERT INTO canvas_palette_colors (canvas_id, color_index, hex_color, name, sort_order, is_enabled)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [createdId, color.colorIndex, color.hexColor, color.name, color.sortOrder, color.isEnabled]
      );
    }

    await conn.execute(
      `INSERT INTO canvas_events (canvas_id, actor_user_id, event_type, next_state)
       VALUES (?, ?, 'created', ?)`,
      [createdId, actorUserId, JSON.stringify({ name, slug, status: initialStatus })]
    );

    await conn.commit();
  } catch (err: any) {
    await conn.rollback();
    if (err?.code === 'ER_DUP_ENTRY') {
      throw new CanvasServiceError('A canvas with this slug already exists.', 409, 'DUPLICATE_SLUG');
    }
    throw err;
  } finally {
    conn.release();
  }

  await recordAdminAuditLog({
    action: 'spriteboard.canvas.create',
    actorUserId,
    appId,
    details: { activateNow: Boolean(input.activateNow), name, slug },
    ipAddress,
    resourceId: String(createdId),
    resourceType: 'canvas',
  });

  if (input.activateNow) {
    await notifySpriteboardWs({
      actorUserId,
      canvasId: createdId,
      data: { name, slug },
      event: 'canvas_switched',
    });
  }

  return getCanvasDetail(createdId);
}

async function updateCanvas(
  canvasId: number,
  input: UpdateCanvasInput,
  actorUserId: number,
  ipAddress: string
) {
  const { appId, pool } = await getSpriteboardContext();
  const conn = await pool.getConnection();
  let wasActive = false;

  try {
    await conn.beginTransaction();

    const [rows] = await conn.execute<CanvasDbRow[]>(
      'SELECT * FROM canvases WHERE id = ? FOR UPDATE',
      [canvasId]
    );
    const existing = rows[0];
    if (!existing) {
      throw new CanvasServiceError('Canvas not found.', 404, 'CANVAS_NOT_FOUND');
    }

    wasActive = existing.status === 'active';
    const nextName = input.name !== undefined ? String(input.name).trim() : existing.name;
    const nextBatch = input.pixelBatchLimit !== undefined
      ? Number(input.pixelBatchLimit)
      : Number(existing.pixel_batch_limit);
    const nextRecharge = input.pixelRechargeSeconds !== undefined
      ? Number(input.pixelRechargeSeconds)
      : Number(existing.pixel_recharge_seconds);
    const nextStartsAt = input.startsAt !== undefined
      ? normalizeMysqlDateTime(input.startsAt)
      : existing.starts_at;
    const nextEndsAt = input.endsAt !== undefined
      ? normalizeMysqlDateTime(input.endsAt)
      : existing.ends_at;

    if (!nextName || nextName.length > 120) {
      throw new CanvasServiceError('Canvas name is required (max 120 characters).');
    }
    if (!Number.isInteger(nextBatch) || nextBatch < 1 || nextBatch > 200) {
      throw new CanvasServiceError('Pixel batch limit must be between 1 and 200.');
    }
    if (!Number.isInteger(nextRecharge) || nextRecharge < 0 || nextRecharge > 86400) {
      throw new CanvasServiceError('Pixel recharge seconds must be between 0 and 86400.');
    }
    if (nextStartsAt && nextEndsAt && new Date(nextEndsAt) <= new Date(nextStartsAt)) {
      throw new CanvasServiceError('End date must be after start date.');
    }

    await conn.execute(
      `UPDATE canvases
       SET name = ?, pixel_batch_limit = ?,
           pixel_recharge_seconds = ?, starts_at = ?, ends_at = ?, updated_by = ?
       WHERE id = ?`,
      [nextName, nextBatch, nextRecharge, nextStartsAt, nextEndsAt, actorUserId, canvasId]
    );

    await conn.execute(
      `INSERT INTO canvas_events (canvas_id, actor_user_id, event_type, previous_state, next_state)
       VALUES (?, ?, 'config_updated', ?, ?)`,
      [
        canvasId,
        actorUserId,
        JSON.stringify({
          endsAt: existing.ends_at,
          name: existing.name,
          pixelBatchLimit: existing.pixel_batch_limit,
          pixelRechargeSeconds: existing.pixel_recharge_seconds,
          startsAt: existing.starts_at,
        }),
        JSON.stringify({
          endsAt: nextEndsAt,
          name: nextName,
          pixelBatchLimit: nextBatch,
          pixelRechargeSeconds: nextRecharge,
          startsAt: nextStartsAt,
        }),
      ]
    );

    await conn.commit();
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }

  await recordAdminAuditLog({
    action: 'spriteboard.canvas.update',
    actorUserId,
    appId,
    details: { ...input },
    ipAddress,
    resourceId: String(canvasId),
    resourceType: 'canvas',
  });

  if (wasActive) {
    await notifySpriteboardWs({
      actorUserId,
      canvasId,
      event: 'canvas_updated',
    });
  }

  return getCanvasDetail(canvasId);
}

async function activateCanvas(canvasId: number, actorUserId: number, ipAddress: string) {
  const { appId, pool } = await getSpriteboardContext();
  const conn = await pool.getConnection();

  try {
    await conn.beginTransaction();

    const [targetRows] = await conn.execute<CanvasDbRow[]>(
      'SELECT * FROM canvases WHERE id = ? FOR UPDATE',
      [canvasId]
    );
    const target = targetRows[0];
    if (!target) {
      throw new CanvasServiceError('Canvas not found.', 404, 'CANVAS_NOT_FOUND');
    }

    const [prevActives] = await conn.execute<CanvasDbRow[]>(
      "SELECT * FROM canvases WHERE status = 'active' AND id != ? FOR UPDATE",
      [canvasId]
    );
    for (const prev of prevActives) {
      await conn.execute(
        "UPDATE canvases SET status = 'ended', ended_at = CURRENT_TIMESTAMP, updated_by = ? WHERE id = ?",
        [actorUserId, prev.id]
      );
      await conn.execute(
        `INSERT INTO canvas_events (canvas_id, actor_user_id, event_type, previous_state, next_state, reason)
         VALUES (?, ?, 'deactivated', ?, ?, 'Deactivated due to another canvas activation')`,
        [prev.id, actorUserId, JSON.stringify({ status: 'active' }), JSON.stringify({ status: 'ended' })]
      );
    }

    await conn.execute(
      `UPDATE canvases
       SET status = 'active', activated_at = COALESCE(activated_at, CURRENT_TIMESTAMP), ended_at = NULL, updated_by = ?
       WHERE id = ?`,
      [actorUserId, canvasId]
    );

    await conn.execute(
      `INSERT INTO canvas_events (canvas_id, actor_user_id, event_type, previous_state, next_state)
       VALUES (?, ?, 'activated', ?, ?)`,
      [canvasId, actorUserId, JSON.stringify({ status: target.status }), JSON.stringify({ status: 'active' })]
    );

    await conn.commit();
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }

  await recordAdminAuditLog({
    action: 'spriteboard.canvas.activate',
    actorUserId,
    appId,
    ipAddress,
    resourceId: String(canvasId),
    resourceType: 'canvas',
  });

  await notifySpriteboardWs({
    actorUserId,
    canvasId,
    event: 'canvas_switched',
  });

  return getCanvasDetail(canvasId);
}

async function deactivateCanvas(
  canvasId: number,
  nextStatus: 'archived' | 'draft' | 'ended',
  actorUserId: number,
  ipAddress: string
) {
  const allowedStatuses = new Set(['draft', 'ended', 'archived']);
  if (!allowedStatuses.has(nextStatus)) {
    throw new CanvasServiceError('Invalid target status for deactivation.');
  }

  const { appId, pool } = await getSpriteboardContext();
  const conn = await pool.getConnection();
  let wasActive = false;

  try {
    await conn.beginTransaction();
    const [rows] = await conn.execute<CanvasDbRow[]>(
      'SELECT * FROM canvases WHERE id = ? FOR UPDATE',
      [canvasId]
    );
    const existing = rows[0];
    if (!existing) {
      throw new CanvasServiceError('Canvas not found.', 404, 'CANVAS_NOT_FOUND');
    }

    wasActive = existing.status === 'active';

    await conn.execute(
      `UPDATE canvases
       SET status = ?, ended_at = CASE WHEN ? = 'ended' THEN CURRENT_TIMESTAMP ELSE ended_at END, updated_by = ?
       WHERE id = ?`,
      [nextStatus, nextStatus, actorUserId, canvasId]
    );

    const eventType = nextStatus === 'ended' ? 'ended' : (nextStatus === 'archived' ? 'archived' : 'deactivated');
    await conn.execute(
      `INSERT INTO canvas_events (canvas_id, actor_user_id, event_type, previous_state, next_state)
       VALUES (?, ?, ?, ?, ?)`,
      [canvasId, actorUserId, eventType, JSON.stringify({ status: existing.status }), JSON.stringify({ status: nextStatus })]
    );

    await conn.commit();
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }

  await recordAdminAuditLog({
    action: 'spriteboard.canvas.deactivate',
    actorUserId,
    appId,
    details: { nextStatus },
    ipAddress,
    resourceId: String(canvasId),
    resourceType: 'canvas',
  });

  if (wasActive) {
    await notifySpriteboardWs({
      actorUserId,
      canvasId,
      data: { status: nextStatus },
      event: 'canvas_switched',
    });
  }

  return getCanvasDetail(canvasId);
}

async function toggleReadOnly(
  canvasId: number,
  isReadOnly: boolean,
  reason: string | null,
  actorUserId: number,
  ipAddress: string
) {
  const { appId, pool } = await getSpriteboardContext();
  const conn = await pool.getConnection();
  let isActive = false;

  try {
    await conn.beginTransaction();
    const [rows] = await conn.execute<CanvasDbRow[]>(
      'SELECT * FROM canvases WHERE id = ? FOR UPDATE',
      [canvasId]
    );
    const existing = rows[0];
    if (!existing) {
      throw new CanvasServiceError('Canvas not found.', 404, 'CANVAS_NOT_FOUND');
    }

    isActive = existing.status === 'active';
    await conn.execute(
      'UPDATE canvases SET is_read_only = ?, updated_by = ? WHERE id = ?',
      [isReadOnly ? 1 : 0, actorUserId, canvasId]
    );

    await conn.execute(
      `INSERT INTO canvas_events (canvas_id, actor_user_id, event_type, previous_state, next_state, reason)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [
        canvasId,
        actorUserId,
        isReadOnly ? 'read_only_enabled' : 'read_only_disabled',
        JSON.stringify({ isReadOnly: Boolean(existing.is_read_only) }),
        JSON.stringify({ isReadOnly }),
        reason ? reason.trim().slice(0, 255) : null,
      ]
    );

    await conn.commit();
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }

  await recordAdminAuditLog({
    action: 'spriteboard.canvas.read_only',
    actorUserId,
    appId,
    details: { isReadOnly, reason },
    ipAddress,
    resourceId: String(canvasId),
    resourceType: 'canvas',
  });

  if (isActive) {
    await notifySpriteboardWs({
      actorUserId,
      canvasId,
      data: { isReadOnly },
      event: 'canvas_updated',
    });
  }

  return getCanvasDetail(canvasId);
}

async function updatePalette(
  canvasId: number,
  colors: PaletteColorInput[],
  actorUserId: number,
  ipAddress: string
) {
  if (!Array.isArray(colors) || colors.length === 0 || colors.length > 64) {
    throw new CanvasServiceError('Palette must contain between 1 and 64 colors.');
  }

  const seenHex = new Set<string>();
  const cleanedColors = colors.map((c, idx) => {
    const hexColor = normalizeHex(c.hexColor);
    if (seenHex.has(hexColor)) {
      throw new CanvasServiceError(`Duplicate hex color in palette: ${hexColor}`);
    }
    seenHex.add(hexColor);
    return {
      colorIndex: c.colorIndex !== undefined ? Number(c.colorIndex) : null,
      hexColor,
      isEnabled: c.isEnabled !== undefined ? Boolean(c.isEnabled) : true,
      name: typeof c.name === 'string' && c.name.trim() ? c.name.trim().slice(0, 60) : null,
      sortOrder: idx,
    };
  });

  const { appId, pool } = await getSpriteboardContext();
  const conn = await pool.getConnection();
  let isActive = false;

  try {
    await conn.beginTransaction();
    const [canvasRows] = await conn.execute<CanvasDbRow[]>(
      'SELECT * FROM canvases WHERE id = ? FOR UPDATE',
      [canvasId]
    );
    const canvas = canvasRows[0];
    if (!canvas) {
      throw new CanvasServiceError('Canvas not found.', 404, 'CANVAS_NOT_FOUND');
    }
    isActive = canvas.status === 'active';

    const [existingRows] = await conn.execute<PaletteRow[]>(
      'SELECT * FROM canvas_palette_colors WHERE canvas_id = ? FOR UPDATE',
      [canvasId]
    );

    const existingByIndex = new Map<number, PaletteRow>();
    const usedIndices = new Set<number>();
    for (const r of existingRows) {
      const idx = Number(r.color_index);
      existingByIndex.set(idx, r);
      usedIndices.add(idx);
    }

    const nextFreeIndex = (): number => {
      for (let i = 0; i < 255; i++) {
        if (!usedIndices.has(i)) {
          usedIndices.add(i);
          return i;
        }
      }
      throw new CanvasServiceError('Palette index capacity reached (max 254).');
    };

    const assignedIndices = new Set<number>();
    const finalEntries: Array<{
      colorIndex: number;
      hexColor: string;
      isEnabled: boolean;
      name: string | null;
      sortOrder: number;
    }> = [];

    for (const item of cleanedColors) {
      let resolvedIdx: number;
      if (item.colorIndex !== null && Number.isInteger(item.colorIndex) && item.colorIndex >= 0 && item.colorIndex < 255) {
        if (assignedIndices.has(item.colorIndex)) {
          throw new CanvasServiceError(`Duplicate color index: ${item.colorIndex}`);
        }
        resolvedIdx = item.colorIndex;
        usedIndices.add(resolvedIdx);
      } else {
        resolvedIdx = nextFreeIndex();
      }
      assignedIndices.add(resolvedIdx);
      finalEntries.push({
        colorIndex: resolvedIdx,
        hexColor: item.hexColor,
        isEnabled: item.isEnabled,
        name: item.name,
        sortOrder: item.sortOrder,
      });
    }

    for (const existingRow of existingRows) {
      const idx = Number(existingRow.color_index);
      if (!assignedIndices.has(idx)) {
        await conn.execute(
          'UPDATE canvas_palette_colors SET is_enabled = FALSE WHERE id = ?',
          [existingRow.id]
        );
      }
    }

    for (const entry of finalEntries) {
      await conn.execute(
        `INSERT INTO canvas_palette_colors (canvas_id, color_index, hex_color, name, sort_order, is_enabled)
         VALUES (?, ?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE
           hex_color = VALUES(hex_color),
           name = VALUES(name),
           sort_order = VALUES(sort_order),
           is_enabled = VALUES(is_enabled)`,
        [canvasId, entry.colorIndex, entry.hexColor, entry.name, entry.sortOrder, entry.isEnabled]
      );
    }

    await conn.execute(
      `INSERT INTO canvas_events (canvas_id, actor_user_id, event_type, next_state)
       VALUES (?, ?, 'palette_updated', ?)`,
      [canvasId, actorUserId, JSON.stringify({ colorsCount: finalEntries.length })]
    );

    await conn.commit();
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }

  await recordAdminAuditLog({
    action: 'spriteboard.canvas.palette_update',
    actorUserId,
    appId,
    details: { colorsCount: cleanedColors.length },
    ipAddress,
    resourceId: String(canvasId),
    resourceType: 'canvas',
  });

  if (isActive) {
    await notifySpriteboardWs({
      actorUserId,
      canvasId,
      event: 'canvas_updated',
    });
  }

  return getCanvasDetail(canvasId);
}

async function updateParticipantBlock(
  canvasId: number,
  userId: number,
  isBlocked: boolean,
  reason: string | null,
  blockedUntil: string | null,
  actorUserId: number,
  ipAddress: string
) {
  const { appId, pool } = await getSpriteboardContext();
  const normalizedUntil = normalizeMysqlDateTime(blockedUntil);
  const cleanReason = typeof reason === 'string' && reason.trim() ? reason.trim().slice(0, 255) : null;

  const [canvasRows] = await pool.execute<CanvasDbRow[]>(
    'SELECT id, status, pixel_batch_limit FROM canvases WHERE id = ? LIMIT 1',
    [canvasId]
  );
  const canvas = canvasRows[0];
  if (!canvas) {
    throw new CanvasServiceError('Canvas not found.', 404, 'CANVAS_NOT_FOUND');
  }

  await pool.execute(
    `INSERT INTO canvas_participants (canvas_id, user_id, available_pixels, is_blocked, blocked_reason, blocked_until)
     VALUES (?, ?, ?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE
       is_blocked = VALUES(is_blocked),
       blocked_reason = VALUES(blocked_reason),
       blocked_until = VALUES(blocked_until)`,
    [canvasId, userId, canvas.pixel_batch_limit, isBlocked ? 1 : 0, isBlocked ? cleanReason : null, isBlocked ? normalizedUntil : null]
  );

  await recordAdminAuditLog({
    action: isBlocked ? 'spriteboard.canvas.block_user' : 'spriteboard.canvas.unblock_user',
    actorUserId,
    appId,
    details: { blockedUntil: normalizedUntil, isBlocked, reason: cleanReason },
    ipAddress,
    resourceId: String(canvasId),
    resourceType: 'canvas_participant',
    targetUserId: userId,
  });

  if (canvas.status === 'active') {
    await notifySpriteboardWs({
      actorUserId,
      canvasId,
      data: {
        blockedUntil: isBlocked ? normalizedUntil : null,
        isBlocked,
      },
      event: 'participant_updated',
      userId,
    });
  }

  return getCanvasDetail(canvasId);
}

async function deleteCanvas(canvasId: number, actorUserId: number, ipAddress: string) {
  const { appId, pool } = await getSpriteboardContext();
  const conn = await pool.getConnection();

  try {
    await conn.beginTransaction();
    const [rows] = await conn.execute<CanvasDbRow[]>(
      'SELECT * FROM canvases WHERE id = ? FOR UPDATE',
      [canvasId]
    );
    const existing = rows[0];
    if (!existing) {
      throw new CanvasServiceError('Canvas not found.', 404, 'CANVAS_NOT_FOUND');
    }
    if (existing.status === 'active') {
      throw new CanvasServiceError('Cannot delete an active canvas. Deactivate or end it first.', 400, 'CANVAS_ACTIVE');
    }

    await conn.execute('DELETE FROM canvases WHERE id = ?', [canvasId]);
    await conn.commit();
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }

  await recordAdminAuditLog({
    action: 'spriteboard.canvas.delete',
    actorUserId,
    appId,
    ipAddress,
    resourceId: String(canvasId),
    resourceType: 'canvas',
  });
}

export {
  CanvasServiceError,
  activateCanvas,
  createCanvas,
  deactivateCanvas,
  deleteCanvas,
  getCanvasDetail,
  listCanvases,
  toggleReadOnly,
  updateCanvas,
  updatePalette,
  updateParticipantBlock
};

export type {
  CreateCanvasInput,
  PaletteColorInput,
  UpdateCanvasInput
};
