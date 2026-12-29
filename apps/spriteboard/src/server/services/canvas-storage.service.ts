import { acquireDistributedLock, releaseDistributedLock } from '@boardstack/shared/server';
import type { ActiveCanvasPayload } from './canvas.service.js';
import { config } from '../config/env.config.js';
import crypto from 'crypto';
import { GetObjectCommand, ListObjectsV2Command, PutObjectCommand } from '@aws-sdk/client-s3';
import { getRedisClient } from '../config/redis.config.js';
import { logger } from '../utils/logger.js';
import { s3Client } from '../config/s3.config.js';

const REDIS_EVENTS_CHANNEL = 'spriteboard:canvas:events';
const DIRTY_CANVASES_SET_KEY = 'spriteboard:jsonl:dirty_canvases';
const FLUSH_INTERVAL_MS = 5000;
const MAX_LINES_PER_SEGMENT = 5000;

interface PixelInput {
  color: string;
  x: number;
  y: number;
}

type PixelTuple = [number, number, string];

class PixelPlacementError extends Error {
  public readonly cooldownRemainingMs?: number;
  public readonly statusCode: number;

  constructor(message: string, statusCode = 400, cooldownRemainingMs?: number) {
    super(message);
    this.name = 'PixelPlacementError';
    this.statusCode = statusCode;
    this.cooldownRemainingMs = cooldownRemainingMs;
  }
}

function pixelsHashKey(canvasUuid: string): string {
  return `spriteboard:canvas:${canvasUuid}:pixels`;
}

function hydratedFlagKey(canvasUuid: string): string {
  return `spriteboard:canvas:${canvasUuid}:hydrated`;
}

function hydrateLockKey(canvasUuid: string): string {
  return `lock:spriteboard:hydrate:${canvasUuid}`;
}

function cooldownKey(canvasUuid: string, userId: number): string {
  return `spriteboard:cooldown:${canvasUuid}:${userId}`;
}

function jsonlBufferKey(canvasUuid: string): string {
  return `spriteboard:canvas:${canvasUuid}:jsonl_buffer`;
}

function jsonlFlushLockKey(canvasUuid: string): string {
  return `lock:spriteboard:flush:${canvasUuid}`;
}

function legacyJsonlKey(canvasUuid: string): string {
  return `canvases/${canvasUuid}/pixels.jsonl`;
}

function segmentPrefix(canvasUuid: string): string {
  return `canvases/${canvasUuid}/segments/`;
}

async function readS3ObjectText(key: string): Promise<string> {
  if (!config.awsS3.bucket) {
    return '';
  }

  try {
    const res = await s3Client.send(
      new GetObjectCommand({
        Bucket: config.awsS3.bucket,
        Key: key,
      })
    );
    if (!res.Body) {
      return '';
    }
    const chunks: Buffer[] = [];
    for await (const chunk of res.Body as AsyncIterable<Uint8Array | string>) {
      chunks.push(typeof chunk === 'string' ? Buffer.from(chunk) : Buffer.from(chunk));
    }
    return Buffer.concat(chunks).toString('utf8');
  } catch (err: any) {
    const code = err?.name || err?.Code || '';
    const status = err?.$metadata?.httpStatusCode;
    if (code === 'NoSuchKey' || status === 404) {
      return '';
    }
    logger.app.error(`[CanvasStorage] Failed reading S3 object ${key}:`, err);
    return '';
  }
}

async function listCanvasSegmentKeys(canvasUuid: string): Promise<string[]> {
  if (!config.awsS3.bucket) {
    return [];
  }

  const keys: string[] = [];
  let continuationToken: string | undefined;

  try {
    do {
      const res = await s3Client.send(
        new ListObjectsV2Command({
          Bucket: config.awsS3.bucket,
          ContinuationToken: continuationToken,
          Prefix: segmentPrefix(canvasUuid),
        })
      );
      if (Array.isArray(res.Contents)) {
        for (const obj of res.Contents) {
          if (obj.Key && obj.Key.endsWith('.jsonl')) {
            keys.push(obj.Key);
          }
        }
      }
      continuationToken = res.IsTruncated ? res.NextContinuationToken : undefined;
    } while (continuationToken);
  } catch (err) {
    logger.app.error(`[CanvasStorage] Failed listing JSONL segments for canvas ${canvasUuid}:`, err);
  }

  keys.sort();
  return keys;
}

function replayJsonlIntoMap(rawJsonl: string, canvas: ActiveCanvasPayload, stateMap: Map<string, string>): void {
  if (!rawJsonl) return;
  const lines = rawJsonl.split('\n');
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    try {
      const parsed = JSON.parse(trimmed) as { color?: string; x?: number; y?: number };
      if (
        typeof parsed.x === 'number' &&
        typeof parsed.y === 'number' &&
        typeof parsed.color === 'string' &&
        Number.isInteger(parsed.x) &&
        Number.isInteger(parsed.y) &&
        parsed.x >= 0 &&
        parsed.x < canvas.width &&
        parsed.y >= 0 &&
        parsed.y < canvas.height
      ) {
        stateMap.set(`${parsed.x},${parsed.y}`, parsed.color.toUpperCase());
      }
    } catch {}
  }
}

async function ensureCanvasHydrated(canvas: ActiveCanvasPayload): Promise<void> {
  const redis = getRedisClient();
  const flagKey = hydratedFlagKey(canvas.uuid);
  if (await redis.get(flagKey)) {
    return;
  }

  const lockKey = hydrateLockKey(canvas.uuid);
  let lockToken: string | null = null;

  for (let attempt = 0; attempt < 20; attempt++) {
    lockToken = await acquireDistributedLock(redis as any, lockKey, 20);
    if (lockToken) break;
    await new Promise((resolve) => setTimeout(resolve, 75));
    if (await redis.get(flagKey)) {
      return;
    }
  }

  if (!lockToken) {
    return;
  }

  try {
    if (await redis.get(flagKey)) {
      return;
    }

    const stateMap = new Map<string, string>();
    const legacyRaw = await readS3ObjectText(legacyJsonlKey(canvas.uuid));
    replayJsonlIntoMap(legacyRaw, canvas, stateMap);

    const segmentKeys = await listCanvasSegmentKeys(canvas.uuid);
    for (const segKey of segmentKeys) {
      const segRaw = await readS3ObjectText(segKey);
      replayJsonlIntoMap(segRaw, canvas, stateMap);
    }

    if (stateMap.size > 0) {
      const flatArgs: string[] = [];
      for (const [coord, color] of stateMap.entries()) {
        flatArgs.push(coord, color);
      }
      const chunkSize = 2000;
      for (let i = 0; i < flatArgs.length; i += chunkSize) {
        await redis.hset(pixelsHashKey(canvas.uuid), ...flatArgs.slice(i, i + chunkSize));
      }
    }

    await redis.set(flagKey, '1');
  } finally {
    await releaseDistributedLock(redis as any, lockKey, lockToken);
  }
}

async function flushCanvasJsonlSegment(canvasUuid: string): Promise<void> {
  if (!config.awsS3.bucket) {
    return;
  }

  const redis = getRedisClient();
  const lockKey = jsonlFlushLockKey(canvasUuid);
  const lockToken = await acquireDistributedLock(redis as any, lockKey, 15);
  if (!lockToken) {
    return;
  }

  try {
    const bufKey = jsonlBufferKey(canvasUuid);
    const lines = await redis.lrange(bufKey, 0, MAX_LINES_PER_SEGMENT - 1);
    if (lines.length === 0) {
      await redis.srem(DIRTY_CANVASES_SET_KEY, canvasUuid);
      return;
    }

    const timestamp = String(Date.now()).padStart(15, '0');
    const suffix = crypto.randomBytes(4).toString('hex');
    const key = `${segmentPrefix(canvasUuid)}${timestamp}-${suffix}.jsonl`;
    const body = `${lines.join('\n')}\n`;

    await s3Client.send(
      new PutObjectCommand({
        Body: Buffer.from(body, 'utf8'),
        Bucket: config.awsS3.bucket,
        CacheControl: 'no-store',
        ContentType: 'application/x-ndjson',
        Key: key,
      })
    );

    await redis.ltrim(bufKey, lines.length, -1);
    const remaining = await redis.llen(bufKey);
    if (remaining === 0) {
      await redis.srem(DIRTY_CANVASES_SET_KEY, canvasUuid);
    }
  } catch (err) {
    logger.app.error(`[CanvasStorage] Failed flushing JSONL segment for canvas ${canvasUuid}:`, err);
  } finally {
    await releaseDistributedLock(redis as any, lockKey, lockToken);
  }
}

async function flushAllJsonlSegments(): Promise<void> {
  try {
    const redis = getRedisClient();
    const dirtyUuids = await redis.smembers(DIRTY_CANVASES_SET_KEY);
    if (!dirtyUuids || dirtyUuids.length === 0) {
      return;
    }
    for (const uuid of dirtyUuids) {
      await flushCanvasJsonlSegment(uuid);
    }
  } catch (err) {
    logger.app.error('[CanvasStorage] Error during JSONL flush cycle:', err);
  }
}

let flusherTimer: ReturnType<typeof setInterval> | null = null;

function startJsonlSegmentFlusher(): void {
  if (flusherTimer) return;
  flusherTimer = setInterval(() => {
    void flushAllJsonlSegments();
  }, FLUSH_INTERVAL_MS);
  flusherTimer.unref();
}

function stopJsonlSegmentFlusher(): void {
  if (flusherTimer) {
    clearInterval(flusherTimer);
    flusherTimer = null;
  }
}

async function getCanvasPixels(canvas: ActiveCanvasPayload): Promise<PixelTuple[]> {
  await ensureCanvasHydrated(canvas);
  const redis = getRedisClient();
  const map = await redis.hgetall(pixelsHashKey(canvas.uuid));
  const result: PixelTuple[] = [];

  for (const [coord, color] of Object.entries(map)) {
    const sep = coord.indexOf(',');
    if (sep <= 0) continue;
    const x = Number(coord.slice(0, sep));
    const y = Number(coord.slice(sep + 1));
    if (
      Number.isInteger(x) &&
      Number.isInteger(y) &&
      x >= 0 &&
      x < canvas.width &&
      y >= 0 &&
      y < canvas.height
    ) {
      result.push([x, y, color]);
    }
  }

  return result;
}

async function getUserCooldownRemainingMs(canvasUuid: string, userId: number): Promise<number> {
  const redis = getRedisClient();
  const pttl = await redis.pttl(cooldownKey(canvasUuid, userId));
  return pttl > 0 ? pttl : 0;
}

async function placePixelsOnCanvas(
  canvas: ActiveCanvasPayload,
  userId: number,
  rawPixels: unknown
): Promise<{ cooldownRemainingMs: number; placed: PixelTuple[] }> {
  if (!Array.isArray(rawPixels) || rawPixels.length === 0) {
    throw new PixelPlacementError('At least one pixel is required.', 400);
  }

  if (rawPixels.length > canvas.pixel_batch_limit) {
    throw new PixelPlacementError(`Maximum batch size is ${canvas.pixel_batch_limit} pixels.`, 400);
  }

  const allowedColors = new Set(canvas.colors.map((c) => c.toUpperCase()));
  const deduped = new Map<string, PixelInput>();

  for (const item of rawPixels) {
    if (!item || typeof item !== 'object') {
      throw new PixelPlacementError('Invalid pixel entry.', 400);
    }
    const x = Number((item as any).x);
    const y = Number((item as any).y);
    const color = String((item as any).color || '').trim().toUpperCase();

    if (!Number.isInteger(x) || !Number.isInteger(y) || x < 0 || x >= canvas.width || y < 0 || y >= canvas.height) {
      throw new PixelPlacementError('Pixel coordinates are out of bounds.', 400);
    }

    if (!allowedColors.has(color)) {
      throw new PixelPlacementError(`Color ${color} is not allowed on this canvas.`, 400);
    }

    deduped.set(`${x},${y}`, { color, x, y });
  }

  const normalized = Array.from(deduped.values());
  if (normalized.length === 0 || normalized.length > canvas.pixel_batch_limit) {
    throw new PixelPlacementError(`Maximum batch size is ${canvas.pixel_batch_limit} pixels.`, 400);
  }

  const redis = getRedisClient();
  const cdKey = cooldownKey(canvas.uuid, userId);

  if (canvas.cooldown_seconds > 0) {
    const acquired = await redis.set(cdKey, '1', 'EX', canvas.cooldown_seconds, 'NX');
    if (acquired !== 'OK') {
      const remaining = await getUserCooldownRemainingMs(canvas.uuid, userId);
      throw new PixelPlacementError('Cooldown is still active.', 429, remaining);
    }
  }

  await ensureCanvasHydrated(canvas);

  const flatArgs: string[] = [];
  const placed: PixelTuple[] = [];
  const jsonlLines: string[] = [];
  const nowTs = Date.now();

  for (const p of normalized) {
    flatArgs.push(`${p.x},${p.y}`, p.color);
    placed.push([p.x, p.y, p.color]);
    jsonlLines.push(JSON.stringify({
      color: p.color,
      ts: nowTs,
      userId,
      x: p.x,
      y: p.y,
    }));
  }

  const envelope = JSON.stringify({
    canvas_uuid: canvas.uuid,
    payload: {
      canvas_uuid: canvas.uuid,
      pixels: placed,
      ts: nowTs,
      type: 'pixels_placed',
    },
  });

  const pipeline = redis.pipeline();
  pipeline.hset(pixelsHashKey(canvas.uuid), ...flatArgs);
  pipeline.rpush(jsonlBufferKey(canvas.uuid), ...jsonlLines);
  pipeline.sadd(DIRTY_CANVASES_SET_KEY, canvas.uuid);
  pipeline.publish(REDIS_EVENTS_CHANNEL, envelope);
  await pipeline.exec();

  return {
    cooldownRemainingMs: canvas.cooldown_seconds * 1000,
    placed,
  };
}

export {
  flushAllJsonlSegments,
  getCanvasPixels,
  getUserCooldownRemainingMs,
  PixelPlacementError,
  placePixelsOnCanvas,
  startJsonlSegmentFlusher,
  stopJsonlSegmentFlusher
};

export type {
  PixelInput,
  PixelTuple
};
