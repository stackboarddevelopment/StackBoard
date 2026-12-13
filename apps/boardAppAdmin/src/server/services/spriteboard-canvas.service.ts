import { centralPool, getAppDatabasePool } from '../config/database.config.js';
import { config } from '../config/env.config.js';
import crypto from 'crypto';
import { getAppByCode, recordAdminAuditLog } from './admin-rbac.service.js';
import { logger } from '../utils/logger.js';
import type { Pool, PoolConnection, ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import { uploadToS3 } from './s3.service.js';
import zlib from 'zlib';

interface CanvasDbRow extends RowDataPacket {
  activated_at: string | null;
  background_color: string;
  created_at: string;
  created_by: number | null;
  description: string | null;
  ended_at: string | null;
  ends_at: string | null;
  generation: number;
  height: number;
  id: number;
  initial_height: number;
  initial_width: number;
  is_read_only: number;
  last_expanded_at: string | null;
  last_reset_at: string | null;
  name: string;
  pixel_batch_limit: number;
  pixel_recharge_seconds: number;
  slug: string;
  starts_at: string | null;
  status: 'active' | 'archived' | 'draft' | 'ended' | 'scheduled';
  thumbnail_s3_key: string | null;
  updated_at: string;
  updated_by: number | null;
  uuid: string;
  width: number;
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

interface PixelRow extends RowDataPacket {
  color_index: number;
  updated_by: number | null;
  x: number;
  y: number;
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

interface HistoryRow extends RowDataPacket {
  color_index: number;
  placed_at: string;
  x: number;
  y: number;
}

interface SnapshotRow extends RowDataPacket {
  binary_s3_key: string | null;
  canvas_id: number;
  created_at: string;
  created_by: number | null;
  events_count: number;
  generation: number;
  height: number;
  id: number;
  image_s3_key: string | null;
  jsonl_s3_key: string | null;
  painted_pixels_count: number;
  snapshot_type: string;
  uuid: string;
  width: number;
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

interface ScheduledActionRow extends RowDataPacket {
  action_type: 'expand' | 'reset';
  canvas_id: number;
  created_at: string;
  created_by: number | null;
  error_message: string | null;
  executed_at: string | null;
  id: number;
  reason: string | null;
  scheduled_at: string;
  status: 'cancelled' | 'executed' | 'failed' | 'pending';
  target_height: number | null;
  target_width: number | null;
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
  backgroundColor?: string;
  description?: string | null;
  endsAt?: string | null;
  height: number;
  name: string;
  palette?: PaletteColorInput[];
  pixelBatchLimit?: number;
  pixelRechargeSeconds?: number;
  slug?: string;
  startsAt?: string | null;
  width: number;
}

interface UpdateCanvasInput {
  backgroundColor?: string;
  description?: string | null;
  endsAt?: string | null;
  name?: string;
  pixelBatchLimit?: number;
  pixelRechargeSeconds?: number;
  startsAt?: string | null;
}

interface CreateScheduledActionInput {
  actionType: 'expand' | 'reset';
  reason?: string | null;
  replaceActionId?: number;
  scheduledAt: string;
  targetHeight?: number;
  targetWidth?: number;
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
const MIN_SCHEDULE_SEPARATION_MINUTES = 15;
const MIN_SCHEDULE_SEPARATION_MS = MIN_SCHEDULE_SEPARATION_MINUTES * 60 * 1000;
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

function parseMysqlUtcDateMs(raw: unknown): number | null {
  if (!raw) {
    return null;
  }
  if (raw instanceof Date) {
    return Number.isNaN(raw.getTime()) ? null : raw.getTime();
  }
  const str = String(raw).trim();
  if (!str) {
    return null;
  }
  const iso = str.includes('T')
    ? (str.endsWith('Z') ? str : `${str}Z`)
    : `${str.replace(' ', 'T').slice(0, 19)}Z`;
  const ms = Date.parse(iso);
  return Number.isNaN(ms) ? null : ms;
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
  event: 'canvas_expanded' | 'canvas_reset' | 'canvas_switched' | 'canvas_updated' | 'participant_updated';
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

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) !== 0 ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    }
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = CRC32_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type: string, data: Buffer): Buffer {
  const typeBuf = Buffer.from(type, 'ascii');
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcInput = Buffer.concat([typeBuf, data]);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(crcInput), 0);
  return Buffer.concat([lenBuf, crcInput, crcBuf]);
}

function encodeRgbPng(width: number, height: number, rgb: Uint8Array): Buffer {
  const signature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const stride = 1 + width * 3;
  const raw = Buffer.alloc(stride * height);
  for (let y = 0; y < height; y++) {
    const rawOff = y * stride;
    raw[rawOff] = 0;
    const srcOff = y * width * 3;
    raw.set(rgb.subarray(srcOff, srcOff + width * 3), rawOff + 1);
  }
  const idatData = zlib.deflateSync(raw);

  return Buffer.concat([
    signature,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', idatData),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

function hexToRgbBytes(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  const full = clean.length === 3
    ? `${clean[0]}${clean[0]}${clean[1]}${clean[1]}${clean[2]}${clean[2]}`
    : clean.padEnd(6, '0').slice(0, 6);
  const num = Number.parseInt(full, 16);
  if (Number.isNaN(num)) {
    return [255, 255, 255];
  }
  return [(num >> 16) & 255, (num >> 8) & 255, num & 255];
}

async function uploadSnapshotToS3(
  conn: PoolConnection,
  canvas: CanvasDbRow,
  snapshotType: 'manual' | 'pre_expand' | 'pre_reset',
  actorUserId: number | null
): Promise<string> {
  const [pixels] = await conn.execute<PixelRow[]>(
    'SELECT x, y, color_index, updated_by FROM canvas_pixels WHERE canvas_id = ?',
    [canvas.id]
  );
  const [palette] = await conn.execute<PaletteRow[]>(
    'SELECT color_index, hex_color, name, is_enabled FROM canvas_palette_colors WHERE canvas_id = ? ORDER BY sort_order ASC, color_index ASC',
    [canvas.id]
  );
  const [historyRows] = await conn.execute<HistoryRow[]>(
    `SELECT x, y, color_index, DATE_FORMAT(placed_at, '%Y-%m-%dT%H:%i:%s.%fZ') AS placed_at
     FROM canvas_pixel_history
     WHERE canvas_id = ? AND generation = ?
     ORDER BY placed_at ASC, id ASC`,
    [canvas.id, canvas.generation]
  );

  const colorMap = new Map<number, string>();
  for (const p of palette) {
    colorMap.set(Number(p.color_index), p.hex_color);
  }

  const snapshotUuid = crypto.randomUUID();
  const capturedAt = new Date().toISOString();
  const boardW = Number(canvas.width);
  const boardH = Number(canvas.height);
  const generation = Number(canvas.generation);

  const maxPreviewDim = 512;
  const scale = Math.max(boardW, boardH) > maxPreviewDim
    ? maxPreviewDim / Math.max(boardW, boardH)
    : 1;
  const previewW = Math.max(1, Math.round(boardW * scale));
  const previewH = Math.max(1, Math.round(boardH * scale));
  const previewRgb = new Uint8Array(previewW * previewH * 3);
  previewRgb.fill(255);

  const statePixels: Array<[number, number, string]> = [];
  for (const px of pixels) {
    const pxX = Number(px.x);
    const pxY = Number(px.y);
    const hex = colorMap.get(Number(px.color_index)) || '#FFFFFF';
    statePixels.push([pxX, pxY, hex]);
    if (pxX >= 0 && pxX < boardW && pxY >= 0 && pxY < boardH) {
      const sx = Math.min(previewW - 1, Math.floor((pxX * previewW) / boardW));
      const sy = Math.min(previewH - 1, Math.floor((pxY * previewH) / boardH));
      const [r, g, b] = hexToRgbBytes(hex);
      const off = (sy * previewW + sx) * 3;
      previewRgb[off] = r;
      previewRgb[off + 1] = g;
      previewRgb[off + 2] = b;
    }
  }

  const pngBuffer = encodeRgbPng(previewW, previewH, previewRgb);

  const timelineEvents = historyRows.length > 0
    ? historyRows.map((h) => ({
        c: colorMap.get(Number(h.color_index)) || '#000000',
        i: Number(h.color_index),
        ts: h.placed_at,
        x: Number(h.x),
        y: Number(h.y),
      }))
    : pixels.map((px) => ({
        c: colorMap.get(Number(px.color_index)) || '#000000',
        i: Number(px.color_index),
        ts: capturedAt,
        x: Number(px.x),
        y: Number(px.y),
      }));

  const eventsCount = timelineEvents.length;

  const stateKey = `snapshots/${snapshotUuid}/state.json`;
  const previewKey = `snapshots/${snapshotUuid}/preview.png`;
  const jsonlKey = `snapshots/${snapshotUuid}/timelapse.jsonl`;

  const statePayload = JSON.stringify({
    capturedAt,
    canvasId: Number(canvas.id),
    canvasName: canvas.name,
    eventsCount,
    generation,
    height: boardH,
    paintedPixelsCount: statePixels.length,
    pixels: statePixels,
    snapshotType,
    uuid: snapshotUuid,
    width: boardW,
  });

  const metaLine = JSON.stringify({
    capturedAt,
    canvasId: Number(canvas.id),
    canvasName: canvas.name,
    eventsCount,
    generation,
    height: boardH,
    paintedPixelsCount: statePixels.length,
    snapshotType,
    t: 'meta',
    uuid: snapshotUuid,
    width: boardW,
  });

  const jsonlLines = [
    metaLine,
    ...timelineEvents.map((ev) => JSON.stringify({
      c: ev.c,
      i: ev.i,
      t: 'p',
      ts: ev.ts,
      x: ev.x,
      y: ev.y,
    })),
  ];
  const jsonlPayload = `${jsonlLines.join('\n')}\n`;

  await Promise.all([
    uploadToS3({
      body: pngBuffer,
      cacheControl: 'public, max-age=31536000',
      contentType: 'image/png',
      key: previewKey,
    }),
    uploadToS3({
      body: statePayload,
      cacheControl: 'private, max-age=31536000',
      contentType: 'application/json',
      key: stateKey,
    }),
    uploadToS3({
      body: jsonlPayload,
      cacheControl: 'private, max-age=31536000',
      contentType: 'application/x-ndjson; charset=utf-8',
      key: jsonlKey,
    }),
  ]);

  await conn.execute(
    `INSERT INTO canvas_snapshots (uuid, canvas_id, generation, snapshot_type, width, height, image_s3_key, binary_s3_key, jsonl_s3_key, painted_pixels_count, events_count, created_by)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      snapshotUuid,
      canvas.id,
      canvas.generation,
      snapshotType,
      canvas.width,
      canvas.height,
      previewKey,
      stateKey,
      jsonlKey,
      statePixels.length,
      eventsCount,
      actorUserId,
    ]
  );

  return jsonlKey;
}

function serializeCanvas(
  row: CanvasDbRow,
  paletteRows: PaletteRow[],
  counts?: { paintedPixelsCount: number; participantsCount: number; snapshotsCount: number }
) {
  return {
    activatedAt: row.activated_at,
    backgroundColor: row.background_color,
    createdAt: row.created_at,
    description: row.description,
    endedAt: row.ended_at,
    endsAt: row.ends_at,
    generation: Number(row.generation),
    height: Number(row.height),
    id: Number(row.id),
    initialHeight: Number(row.initial_height),
    initialWidth: Number(row.initial_width),
    isReadOnly: Boolean(row.is_read_only),
    lastExpandedAt: row.last_expanded_at,
    lastResetAt: row.last_reset_at,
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
    snapshotsCount: counts?.snapshotsCount ?? 0,
    startsAt: row.starts_at,
    status: row.status,
    updatedAt: row.updated_at,
    uuid: row.uuid,
    width: Number(row.width),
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
  const [snapCounts] = await pool.execute<CountRow[]>(
    'SELECT canvas_id, COUNT(*) AS cnt FROM canvas_snapshots GROUP BY canvas_id'
  );

  const paletteByCanvas = new Map<number, PaletteRow[]>();
  for (const row of paletteRows) {
    const list = paletteByCanvas.get(row.canvas_id) || [];
    list.push(row);
    paletteByCanvas.set(row.canvas_id, list);
  }

  const pixelMap = new Map(pixelCounts.map((r) => [Number(r.canvas_id), Number(r.cnt)]));
  const partMap = new Map(partCounts.map((r) => [Number(r.canvas_id), Number(r.cnt)]));
  const snapMap = new Map(snapCounts.map((r) => [Number(r.canvas_id), Number(r.cnt)]));

  return canvasRows.map((row) =>
    serializeCanvas(row, paletteByCanvas.get(row.id) || [], {
      paintedPixelsCount: pixelMap.get(row.id) || 0,
      participantsCount: partMap.get(row.id) || 0,
      snapshotsCount: snapMap.get(row.id) || 0,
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
  const [snapCountRows] = await pool.execute<CountRow[]>(
    'SELECT canvas_id, COUNT(*) AS cnt FROM canvas_snapshots WHERE canvas_id = ? GROUP BY canvas_id',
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
  const [snapshots] = await pool.execute<SnapshotRow[]>(
    `SELECT id, uuid, canvas_id, generation, snapshot_type, width, height, image_s3_key, binary_s3_key, jsonl_s3_key, painted_pixels_count, events_count, created_by, created_at
     FROM canvas_snapshots
     WHERE canvas_id = ?
     ORDER BY created_at DESC, id DESC
     LIMIT 20`,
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
  const [scheduledActions] = await pool.execute<ScheduledActionRow[]>(
    `SELECT id, canvas_id, action_type, DATE_FORMAT(scheduled_at, '%Y-%m-%dT%H:%i:%sZ') AS scheduled_at,
            target_width, target_height, reason, status, error_message, created_by,
            DATE_FORMAT(executed_at, '%Y-%m-%dT%H:%i:%sZ') AS executed_at,
            DATE_FORMAT(created_at, '%Y-%m-%dT%H:%i:%sZ') AS created_at
     FROM canvas_scheduled_actions
     WHERE canvas_id = ?
     ORDER BY CASE WHEN status = 'pending' THEN 0 ELSE 1 END, scheduled_at ASC, id DESC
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
      snapshotsCount: Number(snapCountRows[0]?.cnt || 0),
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
    scheduledActions: scheduledActions.map((sa) => ({
      actionType: sa.action_type,
      createdAt: sa.created_at,
      errorMessage: sa.error_message,
      executedAt: sa.executed_at,
      id: Number(sa.id),
      reason: sa.reason,
      scheduledAt: sa.scheduled_at,
      status: sa.status,
      targetHeight: sa.target_height !== null ? Number(sa.target_height) : null,
      targetWidth: sa.target_width !== null ? Number(sa.target_width) : null,
    })),
    snapshots: snapshots.map((s) => ({
      binaryS3Key: s.binary_s3_key,
      createdAt: s.created_at,
      createdBy: s.created_by,
      eventsCount: Number(s.events_count || 0),
      generation: Number(s.generation),
      height: Number(s.height),
      id: Number(s.id),
      imageS3Key: s.image_s3_key,
      jsonlS3Key: s.jsonl_s3_key,
      paintedPixelsCount: Number(s.painted_pixels_count),
      snapshotType: s.snapshot_type,
      uuid: s.uuid,
      width: Number(s.width),
    })),
  };
}

async function createCanvas(input: CreateCanvasInput, actorUserId: number, ipAddress: string) {
  const name = typeof input.name === 'string' ? input.name.trim() : '';
  const rawSlug = typeof input.slug === 'string' ? input.slug.trim().toLowerCase() : '';
  const slug = rawSlug || generateCanvasSlug(name);
  const width = Number(input.width);
  const height = Number(input.height);
  const batchLimit = input.pixelBatchLimit !== undefined ? Number(input.pixelBatchLimit) : 10;
  const rechargeSeconds = input.pixelRechargeSeconds !== undefined ? Number(input.pixelRechargeSeconds) : 10;
  const bgHex = '#FFFFFF';
  const startsAt = normalizeMysqlDateTime(input.startsAt);
  const endsAt = normalizeMysqlDateTime(input.endsAt);

  if (!name || name.length > 120) {
    throw new CanvasServiceError('Canvas name is required (max 120 characters).');
  }
  if (!slug || slug.length > 80 || !SLUG_REGEX.test(slug)) {
    throw new CanvasServiceError('Canvas slug must contain lowercase letters, numbers, and hyphens only.');
  }
  if (!Number.isInteger(width) || width < 16 || width > 4096 || !Number.isInteger(height) || height < 16 || height > 4096) {
    throw new CanvasServiceError('Canvas width and height must be integers between 16 and 4096.');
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
         uuid, slug, name, description, width, height, initial_width, initial_height,
         background_color, pixel_batch_limit, pixel_recharge_seconds, status,
         is_read_only, generation, starts_at, ends_at, activated_at, created_by, updated_by
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, FALSE, 1, ?, ?, ?, ?, ?)`,
      [
        uuid,
        slug,
        name,
        typeof input.description === 'string' && input.description.trim() ? input.description.trim().slice(0, 500) : null,
        width,
        height,
        width,
        height,
        bgHex,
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
      [createdId, actorUserId, JSON.stringify({ height, name, slug, status: initialStatus, width })]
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
    details: { activateNow: Boolean(input.activateNow), height, name, slug, width },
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
    const nextDescription = input.description !== undefined
      ? (typeof input.description === 'string' && input.description.trim() ? input.description.trim().slice(0, 500) : null)
      : existing.description;
    const nextBg = '#FFFFFF';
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

    if (nextEndsAt) {
      const nextEndsMs = parseMysqlUtcDateMs(nextEndsAt);
      const [pendingSchedules] = await conn.execute<ScheduledActionRow[]>(
        `SELECT id, action_type, scheduled_at
         FROM canvas_scheduled_actions
         WHERE canvas_id = ? AND status = 'pending'
         FOR UPDATE`,
        [canvasId]
      );
      for (const sa of pendingSchedules) {
        const schedMs = parseMysqlUtcDateMs(sa.scheduled_at);
        if (nextEndsMs !== null && schedMs !== null && schedMs > nextEndsMs - MIN_SCHEDULE_SEPARATION_MS) {
          throw new CanvasServiceError(
            `End date must be at least ${MIN_SCHEDULE_SEPARATION_MINUTES} minutes after all pending scheduled actions. Cancel or reschedule conflicting actions first.`,
            400,
            'SCHEDULE_CONFLICT'
          );
        }
      }
    }

    await conn.execute(
      `UPDATE canvases
       SET name = ?, description = ?, background_color = ?, pixel_batch_limit = ?,
           pixel_recharge_seconds = ?, starts_at = ?, ends_at = ?, updated_by = ?
       WHERE id = ?`,
      [nextName, nextDescription, nextBg, nextBatch, nextRecharge, nextStartsAt, nextEndsAt, actorUserId, canvasId]
    );

    await conn.execute(
      `INSERT INTO canvas_events (canvas_id, actor_user_id, event_type, previous_state, next_state)
       VALUES (?, ?, 'config_updated', ?, ?)`,
      [
        canvasId,
        actorUserId,
        JSON.stringify({
          backgroundColor: existing.background_color,
          endsAt: existing.ends_at,
          name: existing.name,
          pixelBatchLimit: existing.pixel_batch_limit,
          pixelRechargeSeconds: existing.pixel_recharge_seconds,
          startsAt: existing.starts_at,
        }),
        JSON.stringify({
          backgroundColor: nextBg,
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

async function expandCanvas(
  canvasId: number,
  newWidth: number,
  newHeight: number,
  reason: string | null,
  actorUserId: number,
  ipAddress: string
) {
  const w = Number(newWidth);
  const h = Number(newHeight);
  if (!Number.isInteger(w) || !Number.isInteger(h) || w > 4096 || h > 4096) {
    throw new CanvasServiceError('Expanded dimensions must be integers up to 4096.');
  }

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

    const curW = Number(existing.width);
    const curH = Number(existing.height);
    if (w < curW || h < curH || (w === curW && h === curH)) {
      throw new CanvasServiceError('New dimensions must be greater than or equal to current dimensions, with at least one side expanded.');
    }

    isActive = existing.status === 'active';
    const snapshotKey = await uploadSnapshotToS3(conn, existing, 'pre_expand', actorUserId);

    await conn.execute(
      'UPDATE canvases SET width = ?, height = ?, last_expanded_at = CURRENT_TIMESTAMP, updated_by = ? WHERE id = ?',
      [w, h, actorUserId, canvasId]
    );

    await conn.execute(
      `INSERT INTO canvas_events (canvas_id, actor_user_id, event_type, previous_state, next_state, reason)
       VALUES (?, ?, 'expanded', ?, ?, ?)`,
      [
        canvasId,
        actorUserId,
        JSON.stringify({ height: curH, width: curW }),
        JSON.stringify({ height: h, snapshotKey, width: w }),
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
    action: 'spriteboard.canvas.expand',
    actorUserId,
    appId,
    details: { newHeight: h, newWidth: w, reason },
    ipAddress,
    resourceId: String(canvasId),
    resourceType: 'canvas',
  });

  if (isActive) {
    await notifySpriteboardWs({
      actorUserId,
      canvasId,
      data: { height: h, width: w },
      event: 'canvas_expanded',
    });
  }

  return getCanvasDetail(canvasId);
}

async function resetCanvas(
  canvasId: number,
  reason: string | null,
  actorUserId: number,
  ipAddress: string
) {
  const { appId, pool } = await getSpriteboardContext();
  const conn = await pool.getConnection();
  let isActive = false;
  let nextGeneration = 1;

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
    nextGeneration = Number(existing.generation) + 1;
    const snapshotKey = await uploadSnapshotToS3(conn, existing, 'pre_reset', actorUserId);

    await conn.execute('DELETE FROM canvas_pixels WHERE canvas_id = ?', [canvasId]);
    await conn.execute(
      `UPDATE canvases
       SET generation = ?, last_reset_at = CURRENT_TIMESTAMP, updated_by = ?
       WHERE id = ?`,
      [nextGeneration, actorUserId, canvasId]
    );
    await conn.execute(
      `UPDATE canvas_participants
       SET available_pixels = ?, last_recharge_at = CURRENT_TIMESTAMP(3)
       WHERE canvas_id = ?`,
      [existing.pixel_batch_limit, canvasId]
    );

    await conn.execute(
      `INSERT INTO canvas_events (canvas_id, actor_user_id, event_type, previous_state, next_state, reason)
       VALUES (?, ?, 'reset', ?, ?, ?)`,
      [
        canvasId,
        actorUserId,
        JSON.stringify({ generation: Number(existing.generation) }),
        JSON.stringify({ generation: nextGeneration, snapshotKey }),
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
    action: 'spriteboard.canvas.reset',
    actorUserId,
    appId,
    details: { nextGeneration, reason },
    ipAddress,
    resourceId: String(canvasId),
    resourceType: 'canvas',
  });

  if (isActive) {
    await notifySpriteboardWs({
      actorUserId,
      canvasId,
      data: { generation: nextGeneration },
      event: 'canvas_reset',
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

async function createManualSnapshot(canvasId: number, actorUserId: number, ipAddress: string) {
  const { appId, pool } = await getSpriteboardContext();
  const conn = await pool.getConnection();
  let snapshotKey = '';

  try {
    await conn.beginTransaction();
    const [rows] = await conn.execute<CanvasDbRow[]>(
      'SELECT * FROM canvases WHERE id = ? LIMIT 1',
      [canvasId]
    );
    const existing = rows[0];
    if (!existing) {
      throw new CanvasServiceError('Canvas not found.', 404, 'CANVAS_NOT_FOUND');
    }

    snapshotKey = await uploadSnapshotToS3(conn, existing, 'manual', actorUserId);
    await conn.commit();
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }

  await recordAdminAuditLog({
    action: 'spriteboard.canvas.snapshot',
    actorUserId,
    appId,
    details: { snapshotKey },
    ipAddress,
    resourceId: String(canvasId),
    resourceType: 'canvas',
  });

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

async function createScheduledAction(
  canvasId: number,
  input: CreateScheduledActionInput,
  actorUserId: number,
  ipAddress: string
) {
  const actionType = input.actionType;
  if (actionType !== 'expand' && actionType !== 'reset') {
    throw new CanvasServiceError('Scheduled action type must be expand or reset.');
  }

  const scheduledMysql = normalizeMysqlDateTime(input.scheduledAt);
  if (!scheduledMysql) {
    throw new CanvasServiceError('Scheduled date and time are required.');
  }
  const scheduledMs = parseMysqlUtcDateMs(scheduledMysql);
  if (scheduledMs === null || scheduledMs <= Date.now() + 60000) {
    throw new CanvasServiceError('Scheduled date must be at least 1 minute in the future.');
  }

  const cleanReason = typeof input.reason === 'string' && input.reason.trim() ? input.reason.trim().slice(0, 255) : null;
  const replaceActionId =
    input.replaceActionId !== undefined &&
    input.replaceActionId !== null &&
    Number.isInteger(Number(input.replaceActionId)) &&
    Number(input.replaceActionId) > 0
      ? Number(input.replaceActionId)
      : null;
  let targetWidth: number | null = null;
  let targetHeight: number | null = null;

  if (actionType === 'expand') {
    const w = Number(input.targetWidth);
    const h = Number(input.targetHeight);
    if (!Number.isInteger(w) || !Number.isInteger(h) || w <= 0 || h <= 0 || w > 4096 || h > 4096) {
      throw new CanvasServiceError('Target dimensions must be positive integers up to 4096.');
    }
    targetWidth = w;
    targetHeight = h;
  }

  const { appId, pool } = await getSpriteboardContext();
  const conn = await pool.getConnection();
  let createdActionId = 0;
  let isActive = false;

  try {
    await conn.beginTransaction();

    const [rows] = await conn.execute<CanvasDbRow[]>(
      'SELECT * FROM canvases WHERE id = ? FOR UPDATE',
      [canvasId]
    );
    const canvas = rows[0];
    if (!canvas) {
      throw new CanvasServiceError('Canvas not found.', 404, 'CANVAS_NOT_FOUND');
    }
    if (canvas.status === 'ended' || canvas.status === 'archived') {
      throw new CanvasServiceError('Cannot schedule actions on an ended or archived canvas.');
    }
    isActive = canvas.status === 'active';

    const endsMs = parseMysqlUtcDateMs(canvas.ends_at);
    if (endsMs !== null && scheduledMs > endsMs - MIN_SCHEDULE_SEPARATION_MS) {
      throw new CanvasServiceError(
        `Scheduled time must be at least ${MIN_SCHEDULE_SEPARATION_MINUTES} minutes before the canvas end date.`,
        400,
        'SCHEDULE_CONFLICT'
      );
    }

    const [pendingRows] = await conn.execute<ScheduledActionRow[]>(
      `SELECT * FROM canvas_scheduled_actions
       WHERE canvas_id = ? AND status = 'pending'
       ORDER BY scheduled_at ASC
       FOR UPDATE`,
      [canvasId]
    );

    if (replaceActionId !== null) {
      const targetRow = pendingRows.find(
        (r) => Number(r.id) === replaceActionId && r.action_type === actionType
      );
      if (!targetRow) {
        throw new CanvasServiceError('Pending scheduled action to update not found.', 404, 'SCHEDULE_NOT_FOUND');
      }
    }

    let baseWidth = Number(canvas.width);
    let baseHeight = Number(canvas.height);

    for (const row of pendingRows) {
      if (replaceActionId !== null && Number(row.id) === replaceActionId) {
        continue;
      }
      const otherMs = parseMysqlUtcDateMs(row.scheduled_at);
      if (otherMs === null) {
        continue;
      }
      if (Math.abs(scheduledMs - otherMs) < MIN_SCHEDULE_SEPARATION_MS) {
        throw new CanvasServiceError(
          `Scheduled actions must be at least ${MIN_SCHEDULE_SEPARATION_MINUTES} minutes apart from each other.`,
          400,
          'SCHEDULE_CONFLICT'
        );
      }

      if (actionType === 'expand' && row.action_type === 'expand' && targetWidth !== null && targetHeight !== null) {
        const rowW = Number(row.target_width || 0);
        const rowH = Number(row.target_height || 0);
        if (otherMs < scheduledMs) {
          baseWidth = Math.max(baseWidth, rowW);
          baseHeight = Math.max(baseHeight, rowH);
        } else if (otherMs > scheduledMs) {
          if (rowW < targetWidth || rowH < targetHeight || (rowW === targetWidth && rowH === targetHeight)) {
            throw new CanvasServiceError(
              'A later scheduled expansion exists with equal or smaller dimensions.',
              400,
              'SCHEDULE_CONFLICT'
            );
          }
        }
      }
    }

    if (actionType === 'expand' && targetWidth !== null && targetHeight !== null) {
      if (targetWidth < baseWidth || targetHeight < baseHeight || (targetWidth === baseWidth && targetHeight === baseHeight)) {
        throw new CanvasServiceError(
          `Target dimensions must expand beyond ${baseWidth}×${baseHeight}.`,
          400,
          'INVALID_DIMENSIONS'
        );
      }
    }

    if (replaceActionId !== null) {
      await conn.execute<ResultSetHeader>(
        `UPDATE canvas_scheduled_actions
         SET scheduled_at = ?, target_width = ?, target_height = ?, reason = ?
         WHERE id = ? AND canvas_id = ? AND status = 'pending'`,
        [scheduledMysql, targetWidth, targetHeight, cleanReason, replaceActionId, canvasId]
      );
      createdActionId = replaceActionId;
    } else {
      const [insertRes] = await conn.execute<ResultSetHeader>(
        `INSERT INTO canvas_scheduled_actions (canvas_id, action_type, scheduled_at, target_width, target_height, reason, status, created_by)
         VALUES (?, ?, ?, ?, ?, ?, 'pending', ?)`,
        [canvasId, actionType, scheduledMysql, targetWidth, targetHeight, cleanReason, actorUserId]
      );
      createdActionId = insertRes.insertId;
    }

    await conn.commit();
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }

  await recordAdminAuditLog({
    action: 'spriteboard.canvas.schedule_action',
    actorUserId,
    appId,
    details: { actionType, replaceActionId, scheduledAt: scheduledMysql, targetHeight, targetWidth },
    ipAddress,
    resourceId: String(createdActionId),
    resourceType: 'canvas_scheduled_action',
  });

  if (isActive) {
    await notifySpriteboardWs({
      actorUserId,
      canvasId,
      data: { actionId: createdActionId, actionType, scheduledAt: scheduledMysql },
      event: 'canvas_updated',
    });
  }

  return getCanvasDetail(canvasId);
}

async function cancelScheduledAction(
  canvasId: number,
  actionId: number,
  actorUserId: number,
  ipAddress: string
) {
  const { appId, pool } = await getSpriteboardContext();
  const [canvasRows] = await pool.execute<CanvasDbRow[]>(
    'SELECT id, status FROM canvases WHERE id = ? LIMIT 1',
    [canvasId]
  );

  const [res] = await pool.execute<ResultSetHeader>(
    `UPDATE canvas_scheduled_actions
     SET status = 'cancelled'
     WHERE id = ? AND canvas_id = ? AND status = 'pending'`,
    [actionId, canvasId]
  );

  if (res.affectedRows === 0) {
    throw new CanvasServiceError('Pending scheduled action not found.', 404, 'SCHEDULE_NOT_FOUND');
  }

  await recordAdminAuditLog({
    action: 'spriteboard.canvas.cancel_scheduled_action',
    actorUserId,
    appId,
    details: { canvasId },
    ipAddress,
    resourceId: String(actionId),
    resourceType: 'canvas_scheduled_action',
  });

  if (canvasRows[0]?.status === 'active') {
    await notifySpriteboardWs({
      actorUserId,
      canvasId,
      data: { actionId },
      event: 'canvas_updated',
    });
  }

  return getCanvasDetail(canvasId);
}

async function processDueScheduledActions(): Promise<void> {
  let pool: Pool;
  try {
    const ctx = await getSpriteboardContext();
    pool = ctx.pool;
  } catch {
    return;
  }

  const [dueRows] = await pool.execute<ScheduledActionRow[]>(
    `SELECT * FROM canvas_scheduled_actions
     WHERE status = 'pending' AND scheduled_at <= CURRENT_TIMESTAMP
     ORDER BY scheduled_at ASC, id ASC
     LIMIT 10`
  );

  for (const action of dueRows) {
    const [canvasRows] = await pool.execute<CanvasDbRow[]>(
      'SELECT * FROM canvases WHERE id = ? LIMIT 1',
      [action.canvas_id]
    );
    const canvas = canvasRows[0];
    if (!canvas || canvas.status === 'ended' || canvas.status === 'archived') {
      await pool.execute(
        `UPDATE canvas_scheduled_actions
         SET status = 'cancelled', error_message = 'Canvas is ended or archived'
         WHERE id = ? AND status = 'pending'`,
        [action.id]
      );
      continue;
    }

    const actorId = action.created_by ? Number(action.created_by) : 1;
    try {
      if (action.action_type === 'expand' && action.target_width && action.target_height) {
        await expandCanvas(
          Number(action.canvas_id),
          Number(action.target_width),
          Number(action.target_height),
          action.reason || 'Scheduled expansion',
          actorId,
          'scheduler'
        );
      } else if (action.action_type === 'reset') {
        await resetCanvas(
          Number(action.canvas_id),
          action.reason || 'Scheduled reset',
          actorId,
          'scheduler'
        );
      }

      await pool.execute(
        `UPDATE canvas_scheduled_actions
         SET status = 'executed', executed_at = CURRENT_TIMESTAMP, error_message = NULL
         WHERE id = ? AND status = 'pending'`,
        [action.id]
      );
    } catch (err) {
      const errMsg = err instanceof Error ? err.message.slice(0, 500) : 'Execution failed';
      await pool.execute(
        `UPDATE canvas_scheduled_actions
         SET status = 'failed', error_message = ?
         WHERE id = ? AND status = 'pending'`,
        [errMsg, action.id]
      );
      logger.system.warn(`[Scheduler] Failed scheduled action #${action.id}:`, err);
    }
  }
}

export {
  CanvasServiceError,
  activateCanvas,
  cancelScheduledAction,
  createCanvas,
  createManualSnapshot,
  createScheduledAction,
  deactivateCanvas,
  deleteCanvas,
  expandCanvas,
  getCanvasDetail,
  listCanvases,
  processDueScheduledActions,
  resetCanvas,
  toggleReadOnly,
  updateCanvas,
  updatePalette,
  updateParticipantBlock
};

export type {
  CreateCanvasInput,
  CreateScheduledActionInput,
  PaletteColorInput,
  UpdateCanvasInput
};
