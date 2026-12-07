import { appPool, centralPool } from '../config/database.config.js';
import {
  buildDesignsAnalyticsPdf,
  type DesignsAnalyticsPdfLabels,
  type DesignsAnalyticsPdfRow,
} from '../utils/pdf.util.js';
import type {
  CanvasPixel,
  CanvasPlacementConfirmResult,
  CanvasPlacementEventType,
  CanvasPlacementIntentResult,
  CanvasPlacementPublic,
  CanvasPlacementRect,
  CanvasPlacementVoteResult,
  CanvasPlacementVoteValue,
  CanvasPricingSummary,
  CanvasSummary,
  CanvasTranslationsMap,
  CanvasType,
  DeleteUserCanvasDesignsResult,
  PlaceSessionResult,
  UpdateUserCanvasDesignResult,
  UserCanvasDesignItem,
  UserCanvasDesignsResult,
} from '../types/canvas.types.js';
import { config } from '../config/env.config.js';
import crypto from 'crypto';
import { deleteFromS3, getS3Object, sanitizeAndUploadToS3 } from './s3.service.js';
import { encodeRgbPngAsync, parseHexColorToRgb } from '../utils/png.util.js';
import { getRedisClient, isRedisReady } from '../config/redis.config.js';
import { getUserPreferences } from './user.service.js';
import { getUserSubscriptionInfo } from './subscription.service.js';
import { localizeServerPath } from '../utils/i18n.util.js';
import { logger } from '../utils/logger.js';
import {
  MemoryLruCache,
  onCacheInvalidation,
  publishCacheInvalidation,
  singleflight,
} from '../utils/cache.util.js';
import {
  moderateCanvasPlacement,
  moderateDesignMetadata,
  moderateSecretPixelText,
  recordAbandonedCheckoutStrike,
} from './moderation.service.js';
import { promisify } from 'node:util';
import type { ResultSetHeader, RowDataPacket } from 'mysql2';
import { sanitizeUploadedFile } from '../utils/sanitizer.util.js';
import { sendCanvasPurchaseReceiptEmail } from './mail.service.js';
import Stripe from 'stripe';
import zlib from 'zlib';

const CANVAS_CACHE_TTL_SECONDS = 604800;
const CANVAS_CHUNK_CACHE_PREFIX = 'canvas:chunk:v1:';
const CANVAS_CHUNK_MAGIC = 0x42534332;
const CANVAS_CHUNK_SIZE = 256;
const CANVAS_DATA_CACHE_MAX_BYTES = 10 * 1024 * 1024;
const CANVAS_DATA_CACHE_PREFIX = 'canvas:data:v2:';
const CANVAS_GRID_CACHE_MAX_BYTES = 32 * 1024 * 1024;
const CANVAS_GRID_CACHE_PREFIX = 'canvas:grid:v1:';
const CANVAS_GRID_MAGIC = 0x42534331;
const CANVAS_GRID_STRIP_WIDTH = 200;
const CANVAS_LIST_CACHE_KEY = 'canvas:list:public:v1';
const CANVAS_LOCK_TTL_MS = 12000;
const CANVAS_MAX_PREVIEW_DIM = 600;
const CANVAS_META_CACHE_PREFIX = 'canvas:meta:v1:';
const SECRET_FALLBACK_PIXEL_COLORS = [
  '#111827',
  '#2563EB',
  '#7C3AED',
  '#DB2777',
  '#DC2626',
  '#EA580C',
  '#059669',
  '#0891B2',
  '#4F46E5',
  '#0F766E',
  '#9333EA',
  '#BE185D',
];
const CANVAS_META_PLACEMENTS_CACHE_PREFIX = 'canvas:metapl:v2:';
const CANVAS_META_PLACEMENTS_V1_PREFIX = 'canvas:metapl:v1:';
const CANVAS_PALETTE_CACHE_PREFIX = 'canvas:palette:v1:';
const CANVAS_PREVIEW_CACHE_PREFIX = 'canvas:preview:v1:';
const CANVAS_SECRET_RGB_CACHE_PREFIX = 'canvas:secret-rgb:v1:';
const CANVAS_SECRET_RGB_TTL_SECONDS = 604800;
const CANVAS_UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DEFAULT_CANVAS_LANGUAGE = 'es';
const DEFAULT_PRICE_PER_PIXEL_CENTS = 50;
const EMPTY_CHUNK_ETAG = 'W/"chunk-empty"';
const EMPTY_CHUNK_SENTINEL = Buffer.from([0]);
const HEX_COLOR_REGEX = /^#[0-9a-f]{6}$/i;
const LOGO_PLACEMENT_GRID_SIZE = 10;
const MAX_PLACE_PALETTE_COLORS = 32;
const MAX_PLACEMENT_PIXELS = 100000;
const MAX_SECRET_MESSAGE_LENGTH_FREE = 500;
const MAX_SECRET_MESSAGE_LENGTH_PRO = 2500;
const MAX_SECRET_RGB_MEMORY_ENTRIES = 3;
const MAX_STRIPE_CENTS = 99999900;
const MIN_PLACE_PALETTE_COLORS = 2;
const MIN_STRIPE_CENTS = 50;
const PLACE_FREE_MAX_BATCH = 5;
const PLACE_FREE_RECHARGE_SECONDS = 45;
const PLACE_PALETTE_COLORS = [
  '#6D001A',
  '#BE0039',
  '#FF4500',
  '#FFA800',
  '#FFD635',
  '#FFF8B8',
  '#00A368',
  '#00CC78',
  '#7EED56',
  '#00756F',
  '#009EAA',
  '#00CCC0',
  '#2450A4',
  '#3690EA',
  '#51E9F4',
  '#493AC1',
  '#6A5CFF',
  '#94B3FF',
  '#811E9F',
  '#B44AC0',
  '#E4ABFF',
  '#DE107F',
  '#FF3881',
  '#FF99AA',
  '#6D482F',
  '#9C6926',
  '#FFB470',
  '#000000',
  '#515252',
  '#898D90',
  '#D4D7D9',
  '#FFFFFF',
];
const PLACE_PRO_MAX_BATCH = 15;
const PLACE_PRO_RECHARGE_SECONDS = 15;
const PLACE_TOKEN_TTL_SECONDS = 7200;
const PLACEMENT_EVENT_FLUSH_MS = 5000;
const PLACEMENT_PREVIEW_CACHE_PREFIX = 'placement:preview:v1:';
const RESERVATION_TTL_MINUTES = 10;

const gzipAsync = promisify(zlib.gzip);
const gunzipAsync = promisify(zlib.gunzip);

const canvasListL1 = new MemoryLruCache<CanvasSummary[]>({ defaultTtlMs: 300000, maxBytes: 2 * 1024 * 1024, maxEntries: 4 });
const canvasMetaL1 = new MemoryLruCache<{ canvas: CanvasSummary; id: number }>({ defaultTtlMs: 300000, maxBytes: 2 * 1024 * 1024, maxEntries: 64 });
const canvasMetaPlL1 = new MemoryLruCache<{ baseHash: string; canvas: CanvasSummary; onDemandPlacements: boolean; placements: CanvasPlacementPublic[]; placementsCount: number }>({ defaultTtlMs: 300000, maxBytes: 16 * 1024 * 1024, maxEntries: 64 });
const placementDetailL1 = new MemoryLruCache<CanvasPlacementPublic>({ defaultTtlMs: 60000, maxBytes: 4 * 1024 * 1024, maxEntries: 4096 });
const secretIdRangeL1 = new MemoryLruCache<{ maxId: number; minId: number }>({ defaultTtlMs: 60000, maxBytes: 64 * 1024, maxEntries: 64 });
const canvasPaletteL1 = new MemoryLruCache<string[]>({ defaultTtlMs: 300000, maxBytes: 1 * 1024 * 1024, maxEntries: 128 });
const canvasDataL1 = new MemoryLruCache<CachedCanvasPayload>({ defaultTtlMs: 300000, maxBytes: 24 * 1024 * 1024, maxEntries: 8 });
const canvasGridL1 = new MemoryLruCache<{ canvasType: CanvasType; etag: string; gzipped: Buffer }>({ defaultTtlMs: 30000, maxBytes: 48 * 1024 * 1024, maxEntries: 8 });
const canvasChunkL1 = new MemoryLruCache<{ canvasType: CanvasType; empty: boolean; etag: string; gzipped: Buffer }>({ defaultTtlMs: 30000, maxBytes: 48 * 1024 * 1024, maxEntries: 512 });
const canvasPreviewL1 = new MemoryLruCache<{ canvasType: CanvasType; etag: string; png: Buffer; updatedAt: string }>({ defaultTtlMs: 300000, maxBytes: 24 * 1024 * 1024, maxEntries: 64 });
const placementPreviewL1 = new MemoryLruCache<{ etag: string; png: Buffer; userId: number }>({ defaultTtlMs: 300000, maxBytes: 16 * 1024 * 1024, maxEntries: 256 });
const pendingPreviewWarmups = new Map<string, ReturnType<typeof setTimeout>>();
const MAX_PENDING_PLACEMENT_EVENTS = 10000;
const pendingPlacementEvents = new Map<string, { click: number; hover: number; redirect: number }>();
const secretRgbMemoryCache = new Map<string, Uint8Array>();

onCacheInvalidation((msg) => {
  if (msg.scope === 'all_canvases') {
    canvasListL1.clear();
    canvasMetaL1.clear();
    canvasMetaPlL1.clear();
    canvasPaletteL1.clear();
    canvasDataL1.clear();
    canvasGridL1.clear();
    canvasChunkL1.clear();
    canvasPreviewL1.clear();
    placementDetailL1.clear();
    secretIdRangeL1.clear();
    return;
  }
  if (msg.scope === 'placement_preview') {
    if (Array.isArray(msg.placementUuids)) {
      for (const pUuid of msg.placementUuids) {
        if (pUuid) placementPreviewL1.delete(pUuid);
      }
    }
    return;
  }
  const uuid = msg.canvasUuid;
  if (!uuid) return;
  if (msg.scope === 'canvas_meta') {
    canvasListL1.clear();
    canvasMetaL1.delete(uuid);
    canvasMetaPlL1.delete(uuid);
    canvasPaletteL1.delete(uuid);
    canvasDataL1.delete(uuid);
    placementDetailL1.deleteByPrefix(`${uuid}:`);
    secretIdRangeL1.delete(uuid);
    return;
  }
  if (msg.scope === 'canvas_pixels') {
    if (msg.summaryInvalidated !== false) {
      canvasListL1.clear();
      canvasMetaL1.delete(uuid);
      canvasMetaPlL1.delete(uuid);
      placementDetailL1.deleteByPrefix(`${uuid}:`);
      secretIdRangeL1.delete(uuid);
    }
    canvasDataL1.delete(uuid);
    canvasGridL1.delete(uuid);
    canvasPreviewL1.delete(uuid);
    if (Array.isArray(msg.chunks) && msg.chunks.length > 0) {
      for (const [cx, cy] of msg.chunks) {
        canvasChunkL1.delete(`${uuid}:${cx}:${cy}`);
      }
    } else {
      canvasChunkL1.deleteByPrefix(`${uuid}:`);
    }
    if (Array.isArray(msg.placementUuids)) {
      for (const pUuid of msg.placementUuids) {
        if (pUuid) placementPreviewL1.delete(pUuid);
      }
    }
    return;
  }
  if (msg.scope === 'canvas_full') {
    canvasListL1.clear();
    canvasMetaL1.delete(uuid);
    canvasMetaPlL1.delete(uuid);
    canvasPaletteL1.delete(uuid);
    canvasDataL1.delete(uuid);
    canvasGridL1.delete(uuid);
    canvasPreviewL1.delete(uuid);
    canvasChunkL1.deleteByPrefix(`${uuid}:`);
    placementDetailL1.deleteByPrefix(`${uuid}:`);
    secretIdRangeL1.delete(uuid);
    secretRgbMemoryCache.clear();
    if (Array.isArray(msg.placementUuids)) {
      for (const pUuid of msg.placementUuids) {
        if (pUuid) placementPreviewL1.delete(pUuid);
      }
    }
  }
});

const stripe = new Stripe(config.stripe.secretKey || '', {
  apiVersion: '2025-02-24.acacia' as any,
});

class CanvasPlacementError extends Error {
  public readonly code: string;
  public readonly details?: Record<string, any>;
  public readonly statusCode: number;

  constructor(message: string, code: string, statusCode = 400, details?: Record<string, any>) {
    super(message);
    this.name = 'CanvasPlacementError';
    this.code = code;
    this.statusCode = statusCode;
    this.details = details;
  }
}

function isValidCanvasUuid(uuid: string): boolean {
  return CANVAS_UUID_REGEX.test(uuid);
}

function getCanvasVolumeDiscountPercent(_pixelCount: number): number {
  return 0;
}

function calculateCanvasPlacementPricing(
  pixelCount: number,
  basePricePerPixelCents: number
): CanvasPricingSummary {
  const safePixelCount = Math.max(0, Math.floor(pixelCount));
  const pricePerPixelCents = Math.max(1, Math.floor(basePricePerPixelCents || DEFAULT_PRICE_PER_PIXEL_CENTS));
  const subtotalCents = safePixelCount * pricePerPixelCents;
  const discountPercent = getCanvasVolumeDiscountPercent(safePixelCount);
  const discountedCents = Math.round((subtotalCents * (100 - discountPercent)) / 100);
  const amountCents = safePixelCount > 0 ? Math.max(MIN_STRIPE_CENTS, discountedCents) : 0;
  const discountCents = Math.max(0, subtotalCents - amountCents);
  const effectivePricePerPixelCents = safePixelCount > 0
    ? Number((amountCents / safePixelCount).toFixed(2))
    : pricePerPixelCents;

  return {
    amountCents,
    discountCents,
    discountPercent,
    effectivePricePerPixelCents,
    pixelCount: safePixelCount,
    pricePerPixelCents,
    subtotalCents,
  };
}

function normalizePlacementTitle(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const cleaned = raw.replace(/[\0\r\n\t]+/g, ' ').trim();
  if (!cleaned) return null;
  return cleaned.slice(0, 120);
}

function normalizeSecretAuthorName(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const cleaned = raw.replace(/[\0\r\n\t]+/g, ' ').trim();
  if (!cleaned) return null;
  return cleaned.slice(0, 60);
}

function normalizeSecretCountryCode(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim().toUpperCase();
  if (!trimmed || trimmed === 'GLOBAL' || !/^[A-Z]{2}$/.test(trimmed)) {
    return null;
  }
  return trimmed;
}

function normalizeSecretMessage(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw.replace(/\0/g, '').replace(/\r\n?/g, '\n').replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim();
}

function resolveCanvasType(raw: unknown): CanvasType {
  const norm = String(raw || '').trim().toLowerCase();
  if (norm === 'place') return 'place';
  if (norm === 'secret') return 'secret';
  return 'logo';
}

function resolveCanvasPriceCents(raw: unknown, canvasType: CanvasType): number {
  if (canvasType === 'place') return 0;
  const parsed = Number(raw);
  return Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : DEFAULT_PRICE_PER_PIXEL_CENTS;
}

function normalizePlacementLinkUrl(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;

  const candidate = /^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed) ? trimmed : `https://${trimmed}`;
  let parsed: URL;
  try {
    parsed = new URL(candidate);
  } catch {
    throw new CanvasPlacementError('Invalid website URL. Please provide a valid http or https link.', 'INVALID_LINK_URL', 400);
  }

  const isHttp = parsed.protocol === 'http:' || parsed.protocol === 'https:';
  const hasValidHost = Boolean(parsed.hostname) && (parsed.hostname.includes('.') || parsed.hostname === 'localhost');
  if (!isHttp || !hasValidHost || parsed.href.length > 512) {
    throw new CanvasPlacementError('Invalid website URL. Please provide a valid http or https link.', 'INVALID_LINK_URL', 400);
  }

  return parsed.href;
}

function parseStoredTranslations(
  raw: unknown,
  fallbackName: string,
  fallbackDescription: string | null
): CanvasTranslationsMap {
  let parsed: unknown = raw;
  if (typeof raw === 'string' && raw.trim()) {
    try {
      parsed = JSON.parse(raw);
    } catch {
      parsed = null;
    }
  }

  const map: CanvasTranslationsMap = {
    [DEFAULT_CANVAS_LANGUAGE]: {
      description: fallbackDescription,
      name: fallbackName,
    },
  };

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return map;
  }

  for (const [rawLang, rawEntry] of Object.entries(parsed as Record<string, unknown>)) {
    const lang = rawLang.trim().toLowerCase();
    if (!/^[a-z]{2,5}$/i.test(lang)) {
      continue;
    }
    if (!rawEntry || typeof rawEntry !== 'object') {
      continue;
    }
    const entry = rawEntry as Record<string, unknown>;
    const cleanName = typeof entry.name === 'string' ? entry.name.trim() : '';
    if (!cleanName) {
      continue;
    }
    const cleanDesc = typeof entry.description === 'string' && entry.description.trim()
      ? entry.description.trim()
      : null;
    map[lang] = {
      description: cleanDesc,
      name: cleanName,
    };
  }

  if (!map[DEFAULT_CANVAS_LANGUAGE]?.name) {
    map[DEFAULT_CANVAS_LANGUAGE] = {
      description: fallbackDescription,
      name: fallbackName,
    };
  }

  return map;
}

function localizeCanvasSummary(canvas: CanvasSummary, lang?: string): CanvasSummary {
  const cleanLang = (lang || DEFAULT_CANVAS_LANGUAGE).trim().toLowerCase();
  const translations = canvas.translations;
  if (!translations) {
    return canvas;
  }

  const entry = translations[cleanLang] || translations[DEFAULT_CANVAS_LANGUAGE];
  if (!entry || !entry.name) {
    return canvas;
  }

  return {
    ...canvas,
    description: entry.description ?? null,
    name: entry.name,
  };
}

function getAffectedChunksForRect(
  x: number,
  y: number,
  width: number,
  height: number
): Array<[number, number]> {
  const minCx = Math.max(0, Math.min(7, Math.floor(x / CANVAS_CHUNK_SIZE)));
  const maxCx = Math.max(0, Math.min(7, Math.floor((x + Math.max(1, width) - 1) / CANVAS_CHUNK_SIZE)));
  const minCy = Math.max(0, Math.min(7, Math.floor(y / CANVAS_CHUNK_SIZE)));
  const maxCy = Math.max(0, Math.min(7, Math.floor((y + Math.max(1, height) - 1) / CANVAS_CHUNK_SIZE)));
  const coords: Array<[number, number]> = [];
  for (let cy = minCy; cy <= maxCy; cy += 1) {
    for (let cx = minCx; cx <= maxCx; cx += 1) {
      coords.push([cx, cy]);
    }
  }
  return coords;
}

function scheduleCanvasPreviewWarmup(canvasUuid: string): void {
  if (!canvasUuid) return;
  const existingTimer = pendingPreviewWarmups.get(canvasUuid);
  if (existingTimer) {
    clearTimeout(existingTimer);
  }
  const timer = setTimeout(() => {
    pendingPreviewWarmups.delete(canvasUuid);
    void renderCanvasPreviewPngByUuid(canvasUuid).catch(() => {});
  }, 250);
  timer.unref();
  pendingPreviewWarmups.set(canvasUuid, timer);
}

async function invalidateCanvasCache(...canvasUuids: string[]): Promise<void> {
  canvasListL1.clear();
  secretRgbMemoryCache.clear();
  for (const uuid of canvasUuids) {
    if (uuid) {
      canvasMetaL1.delete(uuid);
      canvasMetaPlL1.delete(uuid);
      canvasDataL1.delete(uuid);
      canvasGridL1.delete(uuid);
      canvasPreviewL1.delete(uuid);
      canvasChunkL1.deleteByPrefix(`${uuid}:`);
      placementDetailL1.deleteByPrefix(`${uuid}:`);
      secretIdRangeL1.delete(uuid);
    }
  }
  if (!isRedisReady()) {
    return;
  }
  try {
    const redis = getRedisClient();
    const keys = [CANVAS_LIST_CACHE_KEY];
    for (const uuid of canvasUuids) {
      if (uuid) {
        keys.push(
          `${CANVAS_META_CACHE_PREFIX}${uuid}`,
          `${CANVAS_META_PLACEMENTS_CACHE_PREFIX}${uuid}`,
          `${CANVAS_META_PLACEMENTS_V1_PREFIX}${uuid}`,
          `${CANVAS_DATA_CACHE_PREFIX}${uuid}`,
          `${CANVAS_GRID_CACHE_PREFIX}${uuid}`,
          `${CANVAS_PREVIEW_CACHE_PREFIX}${uuid}`,
          `${CANVAS_SECRET_RGB_CACHE_PREFIX}${uuid}`
        );
        for (let cy = 0; cy < 8; cy += 1) {
          for (let cx = 0; cx < 8; cx += 1) {
            keys.push(`${CANVAS_CHUNK_CACHE_PREFIX}${uuid}:${cx}:${cy}`);
          }
        }
      }
    }
    await redis.del(...keys);
    for (const uuid of canvasUuids) {
      if (uuid) {
        await publishCacheInvalidation({ canvasUuid: uuid, scope: 'canvas_full' });
      }
    }
    if (canvasUuids.length === 0) {
      await publishCacheInvalidation({ scope: 'all_canvases' });
    }
  } catch {}
}

async function invalidateCanvasPixelsCache(
  canvasUuid: string,
  chunks?: Array<[number, number]>,
  placementUuids?: string[]
): Promise<void> {
  if (!canvasUuid) return;
  canvasListL1.clear();
  canvasMetaL1.delete(canvasUuid);
  canvasMetaPlL1.delete(canvasUuid);
  canvasDataL1.delete(canvasUuid);
  canvasGridL1.delete(canvasUuid);
  canvasPreviewL1.delete(canvasUuid);
  placementDetailL1.deleteByPrefix(`${canvasUuid}:`);
  secretIdRangeL1.delete(canvasUuid);
  if (chunks && chunks.length > 0) {
    for (const [cx, cy] of chunks) {
      canvasChunkL1.delete(`${canvasUuid}:${cx}:${cy}`);
    }
  } else {
    canvasChunkL1.deleteByPrefix(`${canvasUuid}:`);
  }
  if (placementUuids && placementUuids.length > 0) {
    for (const pUuid of placementUuids) {
      if (pUuid) placementPreviewL1.delete(pUuid);
    }
  }

  if (isRedisReady()) {
    try {
      const redis = getRedisClient();
      const keys = [
        CANVAS_LIST_CACHE_KEY,
        `${CANVAS_META_CACHE_PREFIX}${canvasUuid}`,
        `${CANVAS_META_PLACEMENTS_CACHE_PREFIX}${canvasUuid}`,
        `${CANVAS_META_PLACEMENTS_V1_PREFIX}${canvasUuid}`,
        `${CANVAS_DATA_CACHE_PREFIX}${canvasUuid}`,
        `${CANVAS_GRID_CACHE_PREFIX}${canvasUuid}`,
        `${CANVAS_PREVIEW_CACHE_PREFIX}${canvasUuid}`,
      ];
      if (chunks && chunks.length > 0) {
        for (const [cx, cy] of chunks) {
          keys.push(`${CANVAS_CHUNK_CACHE_PREFIX}${canvasUuid}:${cx}:${cy}`);
        }
      } else {
        for (let cy = 0; cy < 8; cy += 1) {
          for (let cx = 0; cx < 8; cx += 1) {
            keys.push(`${CANVAS_CHUNK_CACHE_PREFIX}${canvasUuid}:${cx}:${cy}`);
          }
        }
      }
      if (placementUuids && placementUuids.length > 0) {
        for (const pUuid of placementUuids) {
          if (pUuid) {
            keys.push(`${PLACEMENT_PREVIEW_CACHE_PREFIX}${pUuid}`);
          }
        }
      }
      await redis.del(...keys);
      await publishCacheInvalidation({
        canvasUuid,
        chunks,
        placementUuids,
        scope: 'canvas_pixels',
      });
    } catch {}
  }

  scheduleCanvasPreviewWarmup(canvasUuid);
}

async function invalidateCanvasMetadataCache(...canvasUuids: string[]): Promise<void> {
  for (const uuid of canvasUuids) {
    if (uuid) {
      canvasMetaPlL1.delete(uuid);
      canvasDataL1.delete(uuid);
      placementDetailL1.deleteByPrefix(`${uuid}:`);
      secretIdRangeL1.delete(uuid);
    }
  }
  if (!isRedisReady()) {
    return;
  }
  try {
    const redis = getRedisClient();
    const keys: string[] = [];
    for (const uuid of canvasUuids) {
      if (uuid) {
        keys.push(
          `${CANVAS_META_PLACEMENTS_CACHE_PREFIX}${uuid}`,
          `${CANVAS_META_PLACEMENTS_V1_PREFIX}${uuid}`,
          `${CANVAS_DATA_CACHE_PREFIX}${uuid}`
        );
      }
    }
    if (keys.length > 0) {
      await redis.del(...keys);
      for (const uuid of canvasUuids) {
        if (uuid) {
          await publishCacheInvalidation({ canvasUuid: uuid, scope: 'canvas_meta' });
        }
      }
    }
  } catch {}
}

function parseStoredPlacePalette(raw: unknown): string[] {
  let parsed: unknown = raw;
  if (typeof raw === 'string' && raw.trim()) {
    try {
      parsed = JSON.parse(raw);
    } catch {
      parsed = null;
    }
  }
  if (!Array.isArray(parsed)) {
    return [...PLACE_PALETTE_COLORS];
  }
  const seen = new Set<string>();
  const normalized: string[] = [];
  for (const item of parsed) {
    if (typeof item !== 'string') {
      return [...PLACE_PALETTE_COLORS];
    }
    const clean = item.trim();
    if (!HEX_COLOR_REGEX.test(clean)) {
      return [...PLACE_PALETTE_COLORS];
    }
    const upper = clean.toUpperCase();
    if (!seen.has(upper)) {
      seen.add(upper);
      normalized.push(upper);
    }
  }
  if (normalized.length < MIN_PLACE_PALETTE_COLORS || normalized.length > MAX_PLACE_PALETTE_COLORS) {
    return [...PLACE_PALETTE_COLORS];
  }
  return normalized;
}

async function getPlacePaletteForCanvas(uuid: string): Promise<string[]> {
  const l1Palette = canvasPaletteL1.get(uuid);
  if (l1Palette) {
    return l1Palette;
  }

  return singleflight(`canvas:palette:${uuid}`, async () => {
    const l1Retry = canvasPaletteL1.get(uuid);
    if (l1Retry) {
      return l1Retry;
    }

    const paletteCacheKey = `${CANVAS_PALETTE_CACHE_PREFIX}${uuid}`;
    if (isRedisReady()) {
      try {
        const cachedRaw = await getRedisClient().get(paletteCacheKey);
        if (cachedRaw) {
          const parsed = JSON.parse(cachedRaw) as unknown;
          if (Array.isArray(parsed)) {
            const valid = parsed
              .filter((c): c is string => typeof c === 'string' && HEX_COLOR_REGEX.test(c.trim()))
              .map((c) => c.trim().toUpperCase());
            const unique = Array.from(new Set(valid));
            if (unique.length >= MIN_PLACE_PALETTE_COLORS && unique.length <= MAX_PLACE_PALETTE_COLORS) {
              canvasPaletteL1.set(uuid, unique, Buffer.byteLength(cachedRaw, 'utf8'));
              return unique;
            }
          }
        }
      } catch {}
    }

    const [rows] = await appPool.execute<RowDataPacket[]>(
      'SELECT place_palette_json FROM canvases WHERE uuid = ? AND is_active = TRUE LIMIT 1',
      [uuid]
    );
    const resolvedPalette = parseStoredPlacePalette(rows[0]?.place_palette_json);
    const serialized = JSON.stringify(resolvedPalette);
    canvasPaletteL1.set(uuid, resolvedPalette, Buffer.byteLength(serialized, 'utf8'));

    if (isRedisReady()) {
      try {
        await getRedisClient().set(
          paletteCacheKey,
          serialized,
          'EX',
          CANVAS_CACHE_TTL_SECONDS
        );
      } catch {}
    }

    return resolvedPalette;
  });
}

async function listPublicCanvases(lang?: string): Promise<CanvasSummary[]> {
  const l1List = canvasListL1.get(CANVAS_LIST_CACHE_KEY);
  if (l1List) {
    return l1List.map((item) => localizeCanvasSummary(item, lang));
  }

  const canvases = await singleflight('canvas:list:public', async () => {
    const l1Retry = canvasListL1.get(CANVAS_LIST_CACHE_KEY);
    if (l1Retry) {
      return l1Retry;
    }

    if (isRedisReady()) {
      try {
        const cachedRaw = await getRedisClient().get(CANVAS_LIST_CACHE_KEY);
        if (cachedRaw) {
          const cachedList = JSON.parse(cachedRaw) as CanvasSummary[];
          if (Array.isArray(cachedList)) {
            canvasListL1.set(CANVAS_LIST_CACHE_KEY, cachedList, Buffer.byteLength(cachedRaw, 'utf8'));
            return cachedList;
          }
        }
      } catch {}
    }

    const [rows] = await appPool.execute<RowDataPacket[]>(
      "SELECT uuid, canvas_type, name, description, translations_json, width, height, background_color, price_per_pixel_cents, place_palette_json, secret_rgb_s3_key, is_closed, closed_at, created_at, updated_at FROM canvases WHERE is_public = TRUE AND is_active = TRUE ORDER BY CASE canvas_type WHEN 'place' THEN 0 WHEN 'secret' THEN 1 WHEN 'logo' THEN 2 ELSE 3 END ASC, created_at ASC, id ASC"
    );
    const loaded: CanvasSummary[] = rows.map((row) => {
      const baseName = String(row.name);
      const baseDesc = row.description ? String(row.description) : null;
      const canvasType = resolveCanvasType(row.canvas_type);
      return {
        background_color: '#FFFFFF',
        canvas_type: canvasType,
        closed_at: row.closed_at ? String(row.closed_at) : null,
        created_at: String(row.created_at),
        description: baseDesc,
        has_secret_image: Boolean(row.secret_rgb_s3_key),
        height: Number(row.height),
        is_closed: Boolean(row.is_closed),
        name: baseName,
        place_palette: canvasType === 'place' ? parseStoredPlacePalette(row.place_palette_json) : undefined,
        price_per_pixel_cents: resolveCanvasPriceCents(row.price_per_pixel_cents, canvasType),
        translations: parseStoredTranslations(row.translations_json, baseName, baseDesc),
        updated_at: String(row.updated_at),
        uuid: String(row.uuid),
        width: Number(row.width),
      };
    });

    const serialized = JSON.stringify(loaded);
    canvasListL1.set(CANVAS_LIST_CACHE_KEY, loaded, Buffer.byteLength(serialized, 'utf8'));

    if (isRedisReady()) {
      try {
        await getRedisClient().set(
          CANVAS_LIST_CACHE_KEY,
          serialized,
          'EX',
          CANVAS_CACHE_TTL_SECONDS
        );
      } catch {}
    }

    return loaded;
  });

  return canvases.map((item) => localizeCanvasSummary(item, lang));
}

interface CachedCanvasPayload {
  baseHash: string;
  canvas: CanvasSummary;
  occupiedHiddenCoords: number[];
  placements: CanvasPlacementPublic[];
  pixels: CanvasPixel[];
}

function buildCanvasEtag(baseHash: string, lang?: string): string {
  const cleanLang = (lang || DEFAULT_CANVAS_LANGUAGE).trim().toLowerCase() || DEFAULT_CANVAS_LANGUAGE;
  return `W/"${baseHash}-${cleanLang}"`;
}

async function getCanvasSummaryRecordByUuid(
  uuid: string
): Promise<{ canvas: CanvasSummary; id: number } | null> {
  const l1Meta = canvasMetaL1.get(uuid);
  if (l1Meta) {
    return l1Meta;
  }

  return singleflight(`canvas:meta:${uuid}`, async () => {
    const l1Retry = canvasMetaL1.get(uuid);
    if (l1Retry) {
      return l1Retry;
    }

    const metaCacheKey = `${CANVAS_META_CACHE_PREFIX}${uuid}`;
    if (isRedisReady()) {
      try {
        const cachedMetaRaw = await getRedisClient().get(metaCacheKey);
        if (cachedMetaRaw) {
          const parsedMeta = JSON.parse(cachedMetaRaw) as { canvas: CanvasSummary; id: number };
          if (parsedMeta && Number.isInteger(parsedMeta.id) && parsedMeta.id > 0 && parsedMeta.canvas) {
            canvasMetaL1.set(uuid, parsedMeta, Buffer.byteLength(cachedMetaRaw, 'utf8'));
            return parsedMeta;
          }
        }
      } catch {}
    }

    const [canvasRows] = await appPool.execute<RowDataPacket[]>(
      'SELECT id, uuid, canvas_type, name, description, translations_json, width, height, background_color, price_per_pixel_cents, place_palette_json, secret_rgb_s3_key, is_closed, closed_at, created_at, updated_at FROM canvases WHERE uuid = ? AND is_active = TRUE AND is_public = TRUE LIMIT 1',
      [uuid]
    );

    if (canvasRows.length === 0) {
      return null;
    }

    const row = canvasRows[0];
    const canvasId = Number(row.id);
    const baseName = String(row.name);
    const baseDesc = row.description ? String(row.description) : null;
    const canvasType = resolveCanvasType(row.canvas_type);

    const canvas: CanvasSummary = {
      background_color: '#FFFFFF',
      canvas_type: canvasType,
      closed_at: row.closed_at ? String(row.closed_at) : null,
      created_at: String(row.created_at),
      description: baseDesc,
      has_secret_image: Boolean(row.secret_rgb_s3_key),
      height: Number(row.height),
      is_closed: Boolean(row.is_closed),
      name: baseName,
      place_palette: canvasType === 'place' ? parseStoredPlacePalette(row.place_palette_json) : undefined,
      price_per_pixel_cents: resolveCanvasPriceCents(row.price_per_pixel_cents, canvasType),
      translations: parseStoredTranslations(row.translations_json, baseName, baseDesc),
      updated_at: String(row.updated_at),
      uuid: String(row.uuid),
      width: Number(row.width),
    };

    const record = { canvas, id: canvasId };
    const serialized = JSON.stringify(record);
    canvasMetaL1.set(uuid, record, Buffer.byteLength(serialized, 'utf8'));

    if (isRedisReady()) {
      try {
        await getRedisClient().set(
          metaCacheKey,
          serialized,
          'EX',
          CANVAS_CACHE_TTL_SECONDS
        );
      } catch {}
    }

    return record;
  });
}

async function getCanvasSummaryByUuid(
  uuid: string,
  lang?: string
): Promise<CanvasSummary | null> {
  const record = await getCanvasSummaryRecordByUuid(uuid);
  if (!record) {
    return null;
  }
  return localizeCanvasSummary(record.canvas, lang);
}

async function getCanvasWithPixelsByUuid(
  uuid: string,
  lang?: string
): Promise<{
  canvas: CanvasSummary;
  etag: string;
  occupiedHiddenCoords: number[];
  placements: CanvasPlacementPublic[];
  pixels: CanvasPixel[];
} | null> {
  const l1Data = canvasDataL1.get(uuid);
  if (l1Data) {
    return {
      canvas: localizeCanvasSummary(l1Data.canvas, lang),
      etag: buildCanvasEtag(l1Data.baseHash, lang),
      occupiedHiddenCoords: l1Data.occupiedHiddenCoords,
      placements: l1Data.placements,
      pixels: l1Data.pixels,
    };
  }

  const cachedPayload = await singleflight(`canvas:data:${uuid}`, async (): Promise<CachedCanvasPayload | null> => {
    const l1Retry = canvasDataL1.get(uuid);
    if (l1Retry) {
      return l1Retry;
    }

    const dataCacheKey = `${CANVAS_DATA_CACHE_PREFIX}${uuid}`;
    if (isRedisReady()) {
      try {
        const cachedCompressed = await getRedisClient().getBuffer(dataCacheKey);
        if (cachedCompressed && cachedCompressed.length > 0) {
          const jsonBuf = await gunzipAsync(cachedCompressed);
          const parsed = JSON.parse(jsonBuf.toString('utf8')) as CachedCanvasPayload;
          if (
            parsed &&
            parsed.canvas &&
            typeof parsed.baseHash === 'string' &&
            Array.isArray(parsed.pixels) &&
            Array.isArray(parsed.placements)
          ) {
            const safePayload: CachedCanvasPayload = {
              baseHash: parsed.baseHash,
              canvas: parsed.canvas,
              occupiedHiddenCoords: Array.isArray(parsed.occupiedHiddenCoords)
                ? parsed.occupiedHiddenCoords
                : [],
              placements: parsed.placements,
              pixels: parsed.pixels,
            };
            canvasDataL1.set(uuid, safePayload, jsonBuf.length);
            return safePayload;
          }
        }
      } catch {}
    }

    const record = await getCanvasSummaryRecordByUuid(uuid);
    if (!record) {
      return null;
    }

    const canvasId = record.id;
    const canvas = record.canvas;

    const [[pixelRows], [placementRows]] = await Promise.all([
      appPool.execute<RowDataPacket[]>(
        `SELECT cp.x, cp.y, cp.color, cp.placement_id, COALESCE(pl.is_hidden, FALSE) AS is_hidden
         FROM canvas_pixels cp
         LEFT JOIN canvas_placements pl ON pl.id = cp.placement_id
         WHERE cp.canvas_id = ?
           AND (cp.placement_id IS NULL OR pl.status = 'completed')`,
        [canvasId]
      ),
      appPool.execute<RowDataPacket[]>(
        'SELECT id, uuid, author_name, is_anonymous, country_code, title, link_url, x, y, width, height, likes_count, dislikes_count FROM canvas_placements WHERE canvas_id = ? AND status = ? AND is_hidden = FALSE ORDER BY id ASC',
        [canvasId, 'completed']
      ),
    ]);

    const placements: CanvasPlacementPublic[] = placementRows.map((pl) => {
      const isAnon = Boolean(pl.is_anonymous);
      return {
        author_name: isAnon ? null : (pl.author_name ? String(pl.author_name) : null),
        country_code: pl.country_code ? String(pl.country_code).toUpperCase() : null,
        dislikes_count: Number(pl.dislikes_count) || 0,
        height: Number(pl.height),
        id: Number(pl.id),
        is_anonymous: isAnon,
        likes_count: Number(pl.likes_count) || 0,
        link_url: pl.link_url ? String(pl.link_url) : null,
        title: pl.title ? String(pl.title) : null,
        uuid: String(pl.uuid),
        width: Number(pl.width),
        x: Number(pl.x),
        y: Number(pl.y),
      };
    });

    const pixels: CanvasPixel[] = [];
    const occupiedHiddenCoords: number[] = [];

    for (const p of pixelRows) {
      const pxX = Number(p.x);
      const pxY = Number(p.y);
      if (Boolean(p.is_hidden)) {
        occupiedHiddenCoords.push(pxX, pxY);
      } else {
        pixels.push({
          color: String(p.color),
          placement_id: p.placement_id ? Number(p.placement_id) : null,
          x: pxX,
          y: pxY,
        });
      }
    }

    const votesDigest = placements.reduce(
      (acc, pl) => `${acc}${pl.id}:${pl.likes_count}:${pl.dislikes_count};`,
      ''
    );
    const baseHash = crypto
      .createHash('sha256')
      .update(`${canvas.updated_at}:${pixels.length}:${placements.length}:${occupiedHiddenCoords.length}:${canvas.is_closed}:${votesDigest}`)
      .digest('hex')
      .slice(0, 16);

    const payloadToCache: CachedCanvasPayload = {
      baseHash,
      canvas,
      occupiedHiddenCoords,
      placements,
      pixels,
    };

    const jsonBuffer = Buffer.from(JSON.stringify(payloadToCache), 'utf8');
    canvasDataL1.set(uuid, payloadToCache, jsonBuffer.length);

    if (isRedisReady()) {
      try {
        const compressed = await gzipAsync(jsonBuffer, { level: 6 });
        if (compressed.length <= CANVAS_DATA_CACHE_MAX_BYTES) {
          await getRedisClient().set(dataCacheKey, compressed, 'EX', CANVAS_CACHE_TTL_SECONDS);
        }
      } catch {}
    }

    return payloadToCache;
  });

  if (!cachedPayload) {
    return null;
  }

  return {
    canvas: localizeCanvasSummary(cachedPayload.canvas, lang),
    etag: buildCanvasEtag(cachedPayload.baseHash, lang),
    occupiedHiddenCoords: cachedPayload.occupiedHiddenCoords,
    placements: cachedPayload.placements,
    pixels: cachedPayload.pixels,
  };
}

function mapPlacementRowToPublic(pl: RowDataPacket): CanvasPlacementPublic {
  const isAnon = Boolean(pl.is_anonymous);
  return {
    author_name: isAnon ? null : (pl.author_name ? String(pl.author_name) : null),
    country_code: pl.country_code ? String(pl.country_code).toUpperCase() : null,
    dislikes_count: Number(pl.dislikes_count) || 0,
    height: Number(pl.height),
    id: Number(pl.id),
    is_anonymous: isAnon,
    likes_count: Number(pl.likes_count) || 0,
    link_url: pl.link_url ? String(pl.link_url) : null,
    title: pl.title ? String(pl.title) : null,
    uuid: String(pl.uuid),
    width: Number(pl.width),
    x: Number(pl.x),
    y: Number(pl.y),
  };
}

function cachePlacementDetail(canvasUuid: string, placement: CanvasPlacementPublic): void {
  const byteSize = Buffer.byteLength(JSON.stringify(placement), 'utf8');
  placementDetailL1.set(`${canvasUuid}:id:${placement.id}`, placement, byteSize);
  placementDetailL1.set(`${canvasUuid}:uuid:${placement.uuid.toLowerCase()}`, placement, byteSize);
}

async function attachUserVoteToPlacement(
  placement: CanvasPlacementPublic,
  userId?: number | null
): Promise<CanvasPlacementPublic> {
  if (!userId || !Number.isInteger(userId) || userId <= 0) {
    return { ...placement, user_vote: null };
  }
  const [voteRows] = await appPool.execute<RowDataPacket[]>(
    'SELECT vote FROM canvas_placement_votes WHERE placement_id = ? AND user_id = ? LIMIT 1',
    [placement.id, userId]
  );
  const rawVote = voteRows.length > 0 ? Number(voteRows[0].vote) : 0;
  const userVote: CanvasPlacementVoteValue = rawVote === 1 ? 'like' : (rawVote === -1 ? 'dislike' : null);
  return { ...placement, user_vote: userVote };
}

async function getCanvasMetaAndPlacementsByUuid(
  uuid: string,
  lang?: string
): Promise<{
  canvas: CanvasSummary;
  etag: string;
  onDemandPlacements: boolean;
  placements: CanvasPlacementPublic[];
  placementsCount: number;
} | null> {
  const l1MetaPl = canvasMetaPlL1.get(uuid);
  if (l1MetaPl) {
    return {
      canvas: localizeCanvasSummary(l1MetaPl.canvas, lang),
      etag: buildCanvasEtag(l1MetaPl.baseHash, lang),
      onDemandPlacements: l1MetaPl.onDemandPlacements,
      placements: l1MetaPl.placements,
      placementsCount: l1MetaPl.placementsCount,
    };
  }

  const cachedMetaPl = await singleflight(`canvas:metapl:${uuid}`, async () => {
    const l1Retry = canvasMetaPlL1.get(uuid);
    if (l1Retry) {
      return l1Retry;
    }

    const metaPlCacheKey = `${CANVAS_META_PLACEMENTS_CACHE_PREFIX}${uuid}`;
    if (isRedisReady()) {
      try {
        const cachedRaw = await getRedisClient().get(metaPlCacheKey);
        if (cachedRaw) {
          const parsed = JSON.parse(cachedRaw) as {
            baseHash: string;
            canvas: CanvasSummary;
            onDemandPlacements: boolean;
            placements: CanvasPlacementPublic[];
            placementsCount: number;
          };
          if (
            parsed &&
            parsed.canvas &&
            typeof parsed.baseHash === 'string' &&
            Array.isArray(parsed.placements) &&
            typeof parsed.onDemandPlacements === 'boolean' &&
            typeof parsed.placementsCount === 'number'
          ) {
            canvasMetaPlL1.set(uuid, parsed, Buffer.byteLength(cachedRaw, 'utf8'));
            return parsed;
          }
        }
      } catch {}
    }

    const record = await getCanvasSummaryRecordByUuid(uuid);
    if (!record) {
      return null;
    }

    const canvasId = record.id;
    const canvas = record.canvas;

    let placements: CanvasPlacementPublic[] = [];
    let placementsCount = 0;
    let onDemandPlacements = false;
    let baseHash = '';

    if (canvas.canvas_type === 'secret') {
      onDemandPlacements = true;
      const [countRows] = await appPool.execute<RowDataPacket[]>(
        'SELECT COUNT(*) AS cnt FROM canvas_placements WHERE canvas_id = ? AND status = ? AND is_hidden = FALSE',
        [canvasId, 'completed']
      );
      placementsCount = Number(countRows[0]?.cnt) || 0;
      baseHash = crypto
        .createHash('sha256')
        .update(`${canvas.updated_at}:secret:${placementsCount}:${canvas.is_closed}`)
        .digest('hex')
        .slice(0, 16);
    } else {
      const [placementRows] = await appPool.execute<RowDataPacket[]>(
        'SELECT id, uuid, author_name, is_anonymous, country_code, title, link_url, x, y, width, height, likes_count, dislikes_count FROM canvas_placements WHERE canvas_id = ? AND status = ? AND is_hidden = FALSE ORDER BY id ASC',
        [canvasId, 'completed']
      );
      placements = placementRows.map((pl) => mapPlacementRowToPublic(pl));
      placementsCount = placements.length;
      const votesDigest = placements.reduce(
        (acc, pl) => `${acc}${pl.id}:${pl.likes_count}:${pl.dislikes_count};`,
        ''
      );
      baseHash = crypto
        .createHash('sha256')
        .update(`${canvas.updated_at}:${placements.length}:${canvas.is_closed}:${votesDigest}`)
        .digest('hex')
        .slice(0, 16);
    }

    const payload = { baseHash, canvas, onDemandPlacements, placements, placementsCount };
    const serialized = JSON.stringify(payload);
    canvasMetaPlL1.set(uuid, payload, Buffer.byteLength(serialized, 'utf8'));

    if (isRedisReady()) {
      try {
        await getRedisClient().set(
          metaPlCacheKey,
          serialized,
          'EX',
          CANVAS_CACHE_TTL_SECONDS
        );
      } catch {}
    }

    return payload;
  });

  if (!cachedMetaPl) {
    return null;
  }

  return {
    canvas: localizeCanvasSummary(cachedMetaPl.canvas, lang),
    etag: buildCanvasEtag(cachedMetaPl.baseHash, lang),
    onDemandPlacements: cachedMetaPl.onDemandPlacements,
    placements: cachedMetaPl.placements,
    placementsCount: cachedMetaPl.placementsCount,
  };
}

async function getCanvasPlacementByIdentifier(params: {
  canvasUuid: string;
  identifier: string;
  userId?: number | null;
}): Promise<CanvasPlacementPublic | null> {
  const cleanCanvasUuid = String(params.canvasUuid || '').trim();
  const cleanIdentifier = String(params.identifier || '').trim();
  if (!isValidCanvasUuid(cleanCanvasUuid) || !cleanIdentifier) {
    return null;
  }

  const isNumeric = /^\d+$/.test(cleanIdentifier);
  const numericId = isNumeric ? Number(cleanIdentifier) : 0;
  if (isNumeric && (!Number.isSafeInteger(numericId) || numericId <= 0)) {
    return null;
  }
  if (!isNumeric && !isValidCanvasUuid(cleanIdentifier)) {
    return null;
  }

  const cacheKey = isNumeric
    ? `${cleanCanvasUuid}:id:${numericId}`
    : `${cleanCanvasUuid}:uuid:${cleanIdentifier.toLowerCase()}`;

  let base = placementDetailL1.get(cacheKey);
  if (!base) {
    const record = await getCanvasSummaryRecordByUuid(cleanCanvasUuid);
    if (!record) {
      return null;
    }

    const whereField = isNumeric ? 'id' : 'uuid';
    const whereValue = isNumeric ? numericId : cleanIdentifier;
    const [rows] = await appPool.execute<RowDataPacket[]>(
      `SELECT id, uuid, author_name, is_anonymous, country_code, title, link_url, x, y, width, height, likes_count, dislikes_count
       FROM canvas_placements
       WHERE canvas_id = ? AND ${whereField} = ? AND status = ? AND is_hidden = FALSE
       LIMIT 1`,
      [record.id, whereValue, 'completed']
    );

    if (rows.length === 0) {
      return null;
    }

    base = mapPlacementRowToPublic(rows[0]);
    cachePlacementDetail(cleanCanvasUuid, base);
  }

  return attachUserVoteToPlacement(base, params.userId);
}

async function getRandomCanvasPlacement(params: {
  canvasUuid: string;
  excludeId?: number | null;
  userId?: number | null;
}): Promise<CanvasPlacementPublic | null> {
  const cleanCanvasUuid = String(params.canvasUuid || '').trim();
  if (!isValidCanvasUuid(cleanCanvasUuid)) {
    return null;
  }

  const record = await getCanvasSummaryRecordByUuid(cleanCanvasUuid);
  if (!record) {
    return null;
  }

  let range = secretIdRangeL1.get(cleanCanvasUuid);
  if (!range) {
    const [rangeRows] = await appPool.execute<RowDataPacket[]>(
      'SELECT MIN(id) AS min_id, MAX(id) AS max_id FROM canvas_placements WHERE canvas_id = ? AND status = ? AND is_hidden = FALSE',
      [record.id, 'completed']
    );
    const minId = Number(rangeRows[0]?.min_id) || 0;
    const maxId = Number(rangeRows[0]?.max_id) || 0;
    if (minId <= 0 || maxId <= 0) {
      return null;
    }
    range = { maxId, minId };
    secretIdRangeL1.set(cleanCanvasUuid, range, 32);
  }

  const randId = range.minId + Math.floor(Math.random() * (range.maxId - range.minId + 1));
  const excludeVal = params.excludeId && Number.isInteger(params.excludeId) && params.excludeId > 0
    ? params.excludeId
    : null;

  const queryParamsForward: Array<number | string> = [record.id, 'completed', randId];
  let excludeSql = '';
  if (excludeVal !== null) {
    excludeSql = ' AND id <> ?';
    queryParamsForward.push(excludeVal);
  }

  const [forwardRows] = await appPool.execute<RowDataPacket[]>(
    `SELECT id, uuid, author_name, is_anonymous, country_code, title, link_url, x, y, width, height, likes_count, dislikes_count
     FROM canvas_placements
     WHERE canvas_id = ? AND status = ? AND is_hidden = FALSE AND id >= ?${excludeSql}
     ORDER BY id ASC
     LIMIT 1`,
    queryParamsForward
  );

  let pickedRow: RowDataPacket | undefined = forwardRows[0];

  if (!pickedRow) {
    const queryParamsBackward: Array<number | string> = [record.id, 'completed', randId];
    if (excludeVal !== null) {
      queryParamsBackward.push(excludeVal);
    }
    const [backwardRows] = await appPool.execute<RowDataPacket[]>(
      `SELECT id, uuid, author_name, is_anonymous, country_code, title, link_url, x, y, width, height, likes_count, dislikes_count
       FROM canvas_placements
       WHERE canvas_id = ? AND status = ? AND is_hidden = FALSE AND id < ?${excludeSql}
       ORDER BY id DESC
       LIMIT 1`,
      queryParamsBackward
    );
    pickedRow = backwardRows[0];
  }

  if (!pickedRow && excludeVal !== null) {
    const [fallbackRows] = await appPool.execute<RowDataPacket[]>(
      `SELECT id, uuid, author_name, is_anonymous, country_code, title, link_url, x, y, width, height, likes_count, dislikes_count
       FROM canvas_placements
       WHERE canvas_id = ? AND status = ? AND is_hidden = FALSE
       LIMIT 1`,
      [record.id, 'completed']
    );
    pickedRow = fallbackRows[0];
  }

  if (!pickedRow) {
    return null;
  }

  const base = mapPlacementRowToPublic(pickedRow);
  cachePlacementDetail(cleanCanvasUuid, base);
  return attachUserVoteToPlacement(base, params.userId);
}

async function buildCanvasRawGridBuffer(
  uuid: string
): Promise<{ canvas: CanvasSummary; rawBuffer: Buffer } | null> {
  const record = await getCanvasSummaryRecordByUuid(uuid);
  if (!record) {
    return null;
  }

  const canvasId = record.id;
  const width = Math.max(1, Math.floor(Number(record.canvas.width) || 1));
  const height = Math.max(1, Math.floor(Number(record.canvas.height) || 1));
  const totalPixels = width * height;

  const arrayBuffer = new ArrayBuffer(16 + totalPixels * 8);
  const rawBuffer = Buffer.from(arrayBuffer);
  rawBuffer.writeUInt32LE(CANVAS_GRID_MAGIC, 0);
  rawBuffer.writeUInt32LE(width, 4);
  rawBuffer.writeUInt32LE(height, 8);
  rawBuffer.writeUInt32LE(0, 12);

  const rgbaView = new Uint8Array(arrayBuffer, 16, totalPixels * 4);
  const placementIdView = new Int32Array(arrayBuffer, 16 + totalPixels * 4, totalPixels);

  const strips: Array<{ endX: number; startX: number }> = [];
  for (let startX = 0; startX < width; startX += CANVAS_GRID_STRIP_WIDTH) {
    strips.push({ endX: Math.min(width, startX + CANVAS_GRID_STRIP_WIDTH), startX });
  }

  let stripIndex = 0;
  const concurrency = Math.min(3, strips.length);
  await Promise.all(
    Array.from({ length: concurrency }, async () => {
      while (stripIndex < strips.length) {
        const current = strips[stripIndex];
        stripIndex += 1;
        const [rows] = await appPool.execute<RowDataPacket[]>(
          `SELECT cp.x, cp.y, cp.color, cp.placement_id, COALESCE(pl.is_hidden, FALSE) AS is_hidden
           FROM canvas_pixels cp
           LEFT JOIN canvas_placements pl ON pl.id = cp.placement_id
           WHERE cp.canvas_id = ?
             AND cp.x >= ? AND cp.x < ?
             AND (cp.placement_id IS NULL OR pl.status = 'completed')`,
          [canvasId, current.startX, current.endX]
        );

        for (const row of rows) {
          const px = Number(row.x);
          const py = Number(row.y);
          if (px < 0 || px >= width || py < 0 || py >= height) {
            continue;
          }
          const flatIdx = py * width + px;
          if (Boolean(row.is_hidden)) {
            placementIdView[flatIdx] = -1;
          } else {
            const [r, g, b] = parseHexColorToRgb(String(row.color));
            const rgbaOffset = flatIdx * 4;
            rgbaView[rgbaOffset] = r;
            rgbaView[rgbaOffset + 1] = g;
            rgbaView[rgbaOffset + 2] = b;
            rgbaView[rgbaOffset + 3] = 255;
            if (row.placement_id) {
              placementIdView[flatIdx] = Number(row.placement_id);
            }
          }
        }
      }
    })
  );

  return { canvas: record.canvas, rawBuffer };
}

async function getCanvasBinaryGridByUuid(
  uuid: string
): Promise<{ canvasType: CanvasType; etag: string; gzipped: Buffer } | null> {
  const l1Grid = canvasGridL1.get(uuid);
  if (l1Grid) {
    return l1Grid;
  }

  return singleflight(`canvas:grid:${uuid}`, async () => {
    const l1Retry = canvasGridL1.get(uuid);
    if (l1Retry) {
      return l1Retry;
    }

    const record = await getCanvasSummaryRecordByUuid(uuid);
    if (!record) {
      return null;
    }

    const gridCacheKey = `${CANVAS_GRID_CACHE_PREFIX}${uuid}`;
    if (isRedisReady()) {
      try {
        const cachedGzip = await getRedisClient().getBuffer(gridCacheKey);
        if (cachedGzip && cachedGzip.length > 0) {
          const etag = `W/"grid-${crypto.createHash('sha256').update(cachedGzip).digest('hex').slice(0, 16)}"`;
          const entry = {
            canvasType: record.canvas.canvas_type,
            etag,
            gzipped: cachedGzip,
          };
          canvasGridL1.set(uuid, entry, cachedGzip.length);
          return entry;
        }
      } catch {}
    }

    const built = await buildCanvasRawGridBuffer(uuid);
    if (!built) {
      return null;
    }

    const gzipped = await gzipAsync(built.rawBuffer, { level: 6 });

    if (isRedisReady() && gzipped.length <= CANVAS_GRID_CACHE_MAX_BYTES) {
      try {
        await getRedisClient().set(gridCacheKey, gzipped, 'EX', CANVAS_CACHE_TTL_SECONDS);
      } catch {}
    }

    const etag = `W/"grid-${crypto.createHash('sha256').update(gzipped).digest('hex').slice(0, 16)}"`;
    const entry = {
      canvasType: built.canvas.canvas_type,
      etag,
      gzipped,
    };
    canvasGridL1.set(uuid, entry, gzipped.length);
    return entry;
  });
}

async function getCanvasBinaryChunkByUuid(
  uuid: string,
  cx: number,
  cy: number
): Promise<{ canvasType: CanvasType; empty: boolean; etag: string; gzipped: Buffer } | null> {
  if (!Number.isInteger(cx) || !Number.isInteger(cy) || cx < 0 || cy < 0 || cx >= 8 || cy >= 8) {
    return null;
  }

  const l1Key = `${uuid}:${cx}:${cy}`;
  const l1Chunk = canvasChunkL1.get(l1Key);
  if (l1Chunk) {
    return l1Chunk;
  }

  return singleflight(`canvas:chunk:${l1Key}`, async () => {
    const l1Retry = canvasChunkL1.get(l1Key);
    if (l1Retry) {
      return l1Retry;
    }

    const record = await getCanvasSummaryRecordByUuid(uuid);
    if (!record) {
      return null;
    }

    const canvasId = record.id;
    const canvasType = record.canvas.canvas_type;
    const width = Math.max(1, Math.floor(Number(record.canvas.width) || 1));
    const height = Math.max(1, Math.floor(Number(record.canvas.height) || 1));

    const startX = cx * CANVAS_CHUNK_SIZE;
    const startY = cy * CANVAS_CHUNK_SIZE;
    if (startX >= width || startY >= height) {
      return null;
    }

    const chunkCacheKey = `${CANVAS_CHUNK_CACHE_PREFIX}${uuid}:${cx}:${cy}`;
    if (isRedisReady()) {
      try {
        const cachedGzip = await getRedisClient().getBuffer(chunkCacheKey);
        if (cachedGzip && cachedGzip.length > 0) {
          if (cachedGzip.length === 1 && cachedGzip[0] === 0) {
            const emptyEntry = {
              canvasType,
              empty: true,
              etag: EMPTY_CHUNK_ETAG,
              gzipped: EMPTY_CHUNK_SENTINEL,
            };
            canvasChunkL1.set(l1Key, emptyEntry, 64);
            return emptyEntry;
          }
          const etag = `W/"chunk-${crypto.createHash('sha256').update(cachedGzip).digest('hex').slice(0, 16)}"`;
          const entry = {
            canvasType,
            empty: false,
            etag,
            gzipped: cachedGzip,
          };
          canvasChunkL1.set(l1Key, entry, cachedGzip.length);
          return entry;
        }
      } catch {}
    }

    const chunkW = Math.min(CANVAS_CHUNK_SIZE, width - startX);
    const chunkH = Math.min(CANVAS_CHUNK_SIZE, height - startY);
    const endX = startX + chunkW;
    const endY = startY + chunkH;

    const [rows] = await appPool.execute<RowDataPacket[]>(
      `SELECT cp.x, cp.y, cp.color, cp.placement_id, COALESCE(pl.is_hidden, FALSE) AS is_hidden
       FROM canvas_pixels cp
       LEFT JOIN canvas_placements pl ON pl.id = cp.placement_id
       WHERE cp.canvas_id = ?
         AND cp.x >= ? AND cp.x < ?
         AND cp.y >= ? AND cp.y < ?
         AND (cp.placement_id IS NULL OR pl.status = 'completed')`,
      [canvasId, startX, endX, startY, endY]
    );

    if (rows.length === 0) {
      if (isRedisReady()) {
        try {
          await getRedisClient().set(chunkCacheKey, EMPTY_CHUNK_SENTINEL, 'EX', CANVAS_CACHE_TTL_SECONDS);
        } catch {}
      }
      const emptyEntry = {
        canvasType,
        empty: true,
        etag: EMPTY_CHUNK_ETAG,
        gzipped: EMPTY_CHUNK_SENTINEL,
      };
      canvasChunkL1.set(l1Key, emptyEntry, 64);
      return emptyEntry;
    }

    const chunkTotal = chunkW * chunkH;
    const arrayBuffer = new ArrayBuffer(28 + chunkTotal * 8);
    const rawBuffer = Buffer.from(arrayBuffer);
    rawBuffer.writeUInt32LE(CANVAS_CHUNK_MAGIC, 0);
    rawBuffer.writeUInt32LE(cx, 4);
    rawBuffer.writeUInt32LE(cy, 8);
    rawBuffer.writeUInt32LE(startX, 12);
    rawBuffer.writeUInt32LE(startY, 16);
    rawBuffer.writeUInt32LE(chunkW, 20);
    rawBuffer.writeUInt32LE(chunkH, 24);

    const rgbaView = new Uint8Array(arrayBuffer, 28, chunkTotal * 4);
    const placementIdView = new Int32Array(arrayBuffer, 28 + chunkTotal * 4, chunkTotal);

    for (const row of rows) {
      const px = Number(row.x);
      const py = Number(row.y);
      if (px < startX || px >= endX || py < startY || py >= endY) {
        continue;
      }
      const flatIdx = (py - startY) * chunkW + (px - startX);
      if (Boolean(row.is_hidden)) {
        placementIdView[flatIdx] = -1;
      } else {
        const [r, g, b] = parseHexColorToRgb(String(row.color));
        const rgbaOffset = flatIdx * 4;
        rgbaView[rgbaOffset] = r;
        rgbaView[rgbaOffset + 1] = g;
        rgbaView[rgbaOffset + 2] = b;
        rgbaView[rgbaOffset + 3] = 255;
        if (row.placement_id) {
          placementIdView[flatIdx] = Number(row.placement_id);
        }
      }
    }

    const gzipped = await gzipAsync(rawBuffer, { level: 6 });

    if (isRedisReady()) {
      try {
        await getRedisClient().set(chunkCacheKey, gzipped, 'EX', CANVAS_CACHE_TTL_SECONDS);
      } catch {}
    }

    const etag = `W/"chunk-${crypto.createHash('sha256').update(gzipped).digest('hex').slice(0, 16)}"`;
    const entry = {
      canvasType,
      empty: false,
      etag,
      gzipped,
    };
    canvasChunkL1.set(l1Key, entry, gzipped.length);
    return entry;
  });
}

async function renderCanvasPreviewPngByUuid(
  uuid: string
): Promise<{ canvasType: CanvasType; etag: string; png: Buffer; updatedAt: string } | null> {
  const l1Preview = canvasPreviewL1.get(uuid);
  if (l1Preview) {
    return l1Preview;
  }

  return singleflight(`canvas:preview:${uuid}`, async () => {
    const l1Retry = canvasPreviewL1.get(uuid);
    if (l1Retry) {
      return l1Retry;
    }

    const record = await getCanvasSummaryRecordByUuid(uuid);
    if (!record) {
      return null;
    }

    const previewCacheKey = `${CANVAS_PREVIEW_CACHE_PREFIX}${uuid}`;
    if (isRedisReady()) {
      try {
        const cachedPng = await getRedisClient().getBuffer(previewCacheKey);
        if (cachedPng && cachedPng.length > 0) {
          const etag = `W/"png-${crypto.createHash('sha256').update(cachedPng).digest('hex').slice(0, 16)}"`;
          const entry = {
            canvasType: record.canvas.canvas_type,
            etag,
            png: cachedPng,
            updatedAt: record.canvas.updated_at,
          };
          canvasPreviewL1.set(uuid, entry, cachedPng.length);
          return entry;
        }
      } catch {}
    }

    let rawBuf: Buffer | null = null;
    const l1Grid = canvasGridL1.get(uuid);
    if (l1Grid) {
      rawBuf = await gunzipAsync(l1Grid.gzipped);
    } else if (isRedisReady()) {
      try {
        const cachedGzip = await getRedisClient().getBuffer(`${CANVAS_GRID_CACHE_PREFIX}${uuid}`);
        if (cachedGzip && cachedGzip.length > 0) {
          const gridEtag = `W/"grid-${crypto.createHash('sha256').update(cachedGzip).digest('hex').slice(0, 16)}"`;
          canvasGridL1.set(
            uuid,
            { canvasType: record.canvas.canvas_type, etag: gridEtag, gzipped: cachedGzip },
            cachedGzip.length
          );
          rawBuf = await gunzipAsync(cachedGzip);
        }
      } catch {}
    }

    if (!rawBuf) {
      const built = await buildCanvasRawGridBuffer(uuid);
      if (!built) {
        return null;
      }
      rawBuf = built.rawBuffer;
      const gridRawCopy = built.rawBuffer;
      void gzipAsync(gridRawCopy, { level: 6 })
        .then(async (gzipped) => {
          const gridEtag = `W/"grid-${crypto.createHash('sha256').update(gzipped).digest('hex').slice(0, 16)}"`;
          canvasGridL1.set(
            uuid,
            { canvasType: record.canvas.canvas_type, etag: gridEtag, gzipped },
            gzipped.length
          );
          if (isRedisReady() && gzipped.length <= CANVAS_GRID_CACHE_MAX_BYTES) {
            await getRedisClient().set(`${CANVAS_GRID_CACHE_PREFIX}${uuid}`, gzipped, 'EX', CANVAS_CACHE_TTL_SECONDS);
          }
        })
        .catch(() => {});
    }

    const width = Math.max(1, rawBuf.readUInt32LE(4));
    const height = Math.max(1, rawBuf.readUInt32LE(8));
    const [bgR, bgG, bgB] = parseHexColorToRgb(record.canvas.background_color);

    const scaleDown = Math.max(width, height) > CANVAS_MAX_PREVIEW_DIM
      ? CANVAS_MAX_PREVIEW_DIM / Math.max(width, height)
      : 1;
    const outWidth = Math.max(1, Math.round(width * scaleDown));
    const outHeight = Math.max(1, Math.round(height * scaleDown));
    const rgbBuffer = new Uint8Array(outWidth * outHeight * 3);

    for (let oy = 0; oy < outHeight; oy += 1) {
      const sy = scaleDown < 1 ? Math.min(height - 1, Math.floor((oy * height) / outHeight)) : oy;
      for (let ox = 0; ox < outWidth; ox += 1) {
        const sx = scaleDown < 1 ? Math.min(width - 1, Math.floor((ox * width) / outWidth)) : ox;
        const rgbaOffset = 16 + (sy * width + sx) * 4;
        const rgbOffset = (oy * outWidth + ox) * 3;
        if (rawBuf[rgbaOffset + 3] === 255) {
          rgbBuffer[rgbOffset] = rawBuf[rgbaOffset];
          rgbBuffer[rgbOffset + 1] = rawBuf[rgbaOffset + 1];
          rgbBuffer[rgbOffset + 2] = rawBuf[rgbaOffset + 2];
        } else {
          rgbBuffer[rgbOffset] = bgR;
          rgbBuffer[rgbOffset + 1] = bgG;
          rgbBuffer[rgbOffset + 2] = bgB;
        }
      }
    }

    const png = await encodeRgbPngAsync(outWidth, outHeight, rgbBuffer);
    if (isRedisReady()) {
      try {
        await getRedisClient().set(previewCacheKey, png, 'EX', CANVAS_CACHE_TTL_SECONDS);
      } catch {}
    }

    const etag = `W/"png-${crypto.createHash('sha256').update(png).digest('hex').slice(0, 16)}"`;
    const entry = {
      canvasType: record.canvas.canvas_type,
      etag,
      png,
      updatedAt: record.canvas.updated_at,
    };
    canvasPreviewL1.set(uuid, entry, png.length);
    return entry;
  });
}

async function warmPublicCanvasCaches(): Promise<void> {
  try {
    const canvases = await listPublicCanvases();
    if (canvases.length === 0) {
      return;
    }
    let idx = 0;
    const concurrency = Math.min(2, canvases.length);
    await Promise.all(
      Array.from({ length: concurrency }, async () => {
        while (idx < canvases.length) {
          const item = canvases[idx];
          idx += 1;
          await Promise.allSettled([
            renderCanvasPreviewPngByUuid(item.uuid),
            getCanvasMetaAndPlacementsByUuid(item.uuid),
          ]);
        }
      })
    );
    logger.system.info(`[CacheWarmup] Warmed ${canvases.length} public canvas caches.`);
  } catch (err) {
    logger.system.warn('[CacheWarmup] Failed warming public canvas caches:', err);
  }
}

function validatePlacementPixels(
  rawPixels: unknown,
  rect: CanvasPlacementRect,
  boardWidth: number,
  boardHeight: number
): CanvasPixel[] {
  if (
    !Number.isInteger(rect.x) ||
    !Number.isInteger(rect.y) ||
    !Number.isInteger(rect.width) ||
    !Number.isInteger(rect.height) ||
    rect.width < LOGO_PLACEMENT_GRID_SIZE ||
    rect.height < LOGO_PLACEMENT_GRID_SIZE ||
    rect.x < 0 ||
    rect.y < 0 ||
    rect.x + rect.width > boardWidth ||
    rect.y + rect.height > boardHeight
  ) {
    throw new CanvasPlacementError('Placement bounds are outside the canvas dimensions.', 'INVALID_BOUNDS', 400);
  }

  if (
    rect.x % LOGO_PLACEMENT_GRID_SIZE !== 0 ||
    rect.y % LOGO_PLACEMENT_GRID_SIZE !== 0 ||
    rect.width % LOGO_PLACEMENT_GRID_SIZE !== 0 ||
    rect.height % LOGO_PLACEMENT_GRID_SIZE !== 0
  ) {
    throw new CanvasPlacementError('Placement position and dimensions must align to the 10x10 pixel grid.', 'INVALID_GRID_ALIGNMENT', 400);
  }

  const expectedPixelCount = rect.width * rect.height;
  if (!Array.isArray(rawPixels) || rawPixels.length === 0) {
    throw new CanvasPlacementError('At least one visible pixel is required.', 'EMPTY_PIXELS', 400);
  }

  if (rawPixels.length > expectedPixelCount || rawPixels.length > MAX_PLACEMENT_PIXELS) {
    throw new CanvasPlacementError('Pixel count exceeds the allowed placement bounds.', 'PIXEL_LIMIT_EXCEEDED', 400);
  }

  if (rawPixels.length !== expectedPixelCount) {
    throw new CanvasPlacementError('Brand placements must cover the full selected rectangle without transparent gaps.', 'INCOMPLETE_RECTANGLE', 400);
  }

  const maxRectX = rect.x + rect.width - 1;
  const maxRectY = rect.y + rect.height - 1;
  const seen = new Set<string>();
  const normalized: CanvasPixel[] = [];

  for (const item of rawPixels) {
    if (!item || typeof item !== 'object') {
      throw new CanvasPlacementError('Invalid pixel entry.', 'INVALID_PIXEL', 400);
    }

    const isTuple = Array.isArray(item);
    const px = isTuple ? Number(item[0]) : Number((item as any).x);
    const py = isTuple ? Number(item[1]) : Number((item as any).y);
    const rawColor = isTuple
      ? (typeof item[2] === 'string' ? item[2].trim() : '')
      : (typeof (item as any).color === 'string' ? (item as any).color.trim() : '');

    if (
      !Number.isInteger(px) ||
      !Number.isInteger(py) ||
      px < rect.x ||
      px > maxRectX ||
      py < rect.y ||
      py > maxRectY
    ) {
      throw new CanvasPlacementError('Pixel coordinates fall outside the selected rectangle.', 'PIXEL_OUT_OF_BOUNDS', 400);
    }

    if (!HEX_COLOR_REGEX.test(rawColor)) {
      throw new CanvasPlacementError('Invalid pixel color format.', 'INVALID_COLOR', 400);
    }

    const key = `${px},${py}`;
    if (seen.has(key)) {
      throw new CanvasPlacementError('Duplicate pixel coordinates detected.', 'DUPLICATE_PIXEL', 400);
    }
    seen.add(key);

    normalized.push({
      color: rawColor.toUpperCase(),
      x: px,
      y: py,
    });
  }

  if (normalized.length !== expectedPixelCount) {
    throw new CanvasPlacementError('Brand placements must cover the full selected rectangle without transparent gaps.', 'INCOMPLETE_RECTANGLE', 400);
  }

  return normalized;
}

async function withMySqlCanvasLock<T>(canvasUuid: string, fn: () => Promise<T>): Promise<T> {
  const lockName = `canvas_lock_${canvasUuid}`;
  const lockConn = await appPool.getConnection();
  let acquired = false;
  try {
    const [rows] = await lockConn.query<RowDataPacket[]>(
      'SELECT GET_LOCK(?, 3) AS acquired',
      [lockName]
    );
    acquired = Number(rows[0]?.acquired) === 1;
    if (!acquired) {
      throw new CanvasPlacementError(
        'Another placement operation is currently processing on this canvas. Please try again in a moment.',
        'CANVAS_BUSY',
        503
      );
    }
    return await fn();
  } catch (err) {
    if (err instanceof CanvasPlacementError) {
      throw err;
    }
    throw new CanvasPlacementError(
      'Unable to acquire canvas lock. Please try again in a moment.',
      'CANVAS_BUSY',
      503
    );
  } finally {
    if (acquired) {
      try {
        await lockConn.query('SELECT RELEASE_LOCK(?)', [lockName]);
      } catch {}
    }
    lockConn.release();
  }
}

async function withCanvasLock<T>(canvasUuid: string, fn: () => Promise<T>): Promise<T> {
  if (!isRedisReady()) {
    return withMySqlCanvasLock(canvasUuid, fn);
  }

  const redis = getRedisClient();
  const lockKey = `canvas:lock:${canvasUuid}`;
  const lockToken = crypto.randomUUID();
  const deadline = Date.now() + 3000;
  let acquired = false;

  while (Date.now() < deadline) {
    try {
      const res = await redis.set(lockKey, lockToken, 'PX', CANVAS_LOCK_TTL_MS, 'NX');
      if (res === 'OK') {
        acquired = true;
        break;
      }
    } catch {
      return withMySqlCanvasLock(canvasUuid, fn);
    }
    await new Promise((resolve) => setTimeout(resolve, 60));
  }

  if (!acquired) {
    throw new CanvasPlacementError(
      'Another placement operation is currently processing on this canvas. Please try again in a moment.',
      'CANVAS_BUSY',
      429
    );
  }

  try {
    return await fn();
  } finally {
    try {
      await redis.eval(
        "if redis.call('get', KEYS[1]) == ARGV[1] then return redis.call('del', KEYS[1]) else return 0 end",
        1,
        lockKey,
        lockToken
      );
    } catch {}
  }
}

async function createCanvasPlacementIntent(params: {
  canvasUuid: string;
  fileBuffer: Buffer;
  ipAddress?: string;
  linkUrl?: unknown;
  originalName: string;
  pixels: unknown;
  rect: CanvasPlacementRect;
  title?: unknown;
  userEmail: string;
  userId: number;
}): Promise<CanvasPlacementIntentResult> {
  const normalizedTitle = normalizePlacementTitle(params.title);
  const normalizedLinkUrl = normalizePlacementLinkUrl(params.linkUrl);

  const [preCanvasRows] = await appPool.execute<RowDataPacket[]>(
    'SELECT id, canvas_type, width, height, price_per_pixel_cents, is_closed FROM canvases WHERE uuid = ? AND is_active = TRUE AND is_public = TRUE LIMIT 1',
    [params.canvasUuid]
  );

  if (preCanvasRows.length === 0) {
    throw new CanvasPlacementError('Canvas not found.', 'CANVAS_NOT_FOUND', 404);
  }

  const preCanvas = preCanvasRows[0];
  if (resolveCanvasType(preCanvas.canvas_type) !== 'logo') {
    throw new CanvasPlacementError(
      'This canvas does not accept logo image purchases.',
      'INVALID_CANVAS_TYPE',
      400
    );
  }
  if (Boolean(preCanvas.is_closed)) {
    throw new CanvasPlacementError(
      'This canvas has been finalized and is no longer accepting new purchases.',
      'CANVAS_CLOSED',
      403
    );
  }
  const preCanvasId = Number(preCanvas.id);
  const preBoardWidth = Number(preCanvas.width);
  const preBoardHeight = Number(preCanvas.height);
  const prePixels = validatePlacementPixels(params.pixels, params.rect, preBoardWidth, preBoardHeight);
  const prePricing = calculateCanvasPlacementPricing(
    prePixels.length,
    Number(preCanvas.price_per_pixel_cents) || DEFAULT_PRICE_PER_PIXEL_CENTS
  );

  if (prePricing.amountCents < MIN_STRIPE_CENTS || prePricing.amountCents > MAX_STRIPE_CENTS) {
    throw new CanvasPlacementError('Calculated payment amount is outside supported limits.', 'INVALID_AMOUNT', 400);
  }

  sanitizeUploadedFile(params.fileBuffer, {
    allowedCategories: ['image'],
    allowedMimeTypes: ['image/png', 'image/svg+xml'],
    maxSizeBytes: 5 * 1024 * 1024,
    originalName: params.originalName,
  });

  const preMaxX = params.rect.x + params.rect.width - 1;
  const preMaxY = params.rect.y + params.rect.height - 1;
  const prePixelKeys = new Set(prePixels.map((px) => `${px.x},${px.y}`));

  const [preOccupiedRows] = await appPool.execute<RowDataPacket[]>(
    'SELECT x, y FROM canvas_pixels WHERE canvas_id = ? AND x BETWEEN ? AND ? AND y BETWEEN ? AND ?',
    [preCanvasId, params.rect.x, preMaxX, params.rect.y, preMaxY]
  );

  for (const row of preOccupiedRows) {
    if (prePixelKeys.has(`${Number(row.x)},${Number(row.y)}`)) {
      throw new CanvasPlacementError('Selected area overlaps already occupied pixels.', 'PIXEL_OVERLAP', 409);
    }
  }

  await moderateCanvasPlacement({
    canvasId: preCanvasId,
    ipAddress: params.ipAddress || '',
    linkUrl: normalizedLinkUrl,
    pixels: prePixels,
    rect: params.rect,
    title: normalizedTitle,
    userId: params.userId,
  });

  return withCanvasLock(params.canvasUuid, async () => {
    const conn = await appPool.getConnection();
    let rollbackHandled = false;
    let uploadedS3Key = '';
    let createdPaymentIntentId = '';
    const supersededItems: Array<{ paymentIntentId: string | null; s3Key: string | null }> = [];

    try {
      await conn.beginTransaction();

      const [canvasRows] = await conn.query<RowDataPacket[]>(
        'SELECT id, uuid, name, width, height, price_per_pixel_cents, is_closed FROM canvases WHERE uuid = ? AND is_active = TRUE AND is_public = TRUE LIMIT 1 FOR UPDATE',
        [params.canvasUuid]
      );

      if (canvasRows.length === 0) {
        await conn.rollback();
        rollbackHandled = true;
        throw new CanvasPlacementError('Canvas not found.', 'CANVAS_NOT_FOUND', 404);
      }

      const [userPendingRows] = await conn.query<RowDataPacket[]>(
        'SELECT COUNT(*) AS cnt FROM canvas_placements WHERE user_id = ? AND status = ? AND (reserved_until IS NULL OR reserved_until > NOW())',
        [params.userId, 'pending']
      );
      if (Number(userPendingRows[0]?.cnt || 0) >= 3) {
        await conn.rollback();
        rollbackHandled = true;
        throw new CanvasPlacementError(
          'Too many pending checkout sessions. Complete or cancel an existing reservation first.',
          'TOO_MANY_PENDING_INTENTS',
          429
        );
      }

      const canvas = canvasRows[0];
      if (Boolean(canvas.is_closed)) {
        await conn.rollback();
        rollbackHandled = true;
        throw new CanvasPlacementError(
          'This canvas has been finalized and is no longer accepting new purchases.',
          'CANVAS_CLOSED',
          403
        );
      }
      const canvasId = Number(canvas.id);
      const boardWidth = Number(canvas.width);
      const boardHeight = Number(canvas.height);

      const normalizedPixels = validatePlacementPixels(params.pixels, params.rect, boardWidth, boardHeight);
      const pixelKeySet = new Set(normalizedPixels.map((px) => `${px.x},${px.y}`));

      await conn.query(
        'UPDATE canvas_placements SET status = ? WHERE canvas_id = ? AND status = ? AND reserved_until IS NOT NULL AND reserved_until <= NOW()',
        ['expired', canvasId, 'pending']
      );

      const maxX = params.rect.x + params.rect.width - 1;
      const maxY = params.rect.y + params.rect.height - 1;

      const [existingRows] = await conn.query<RowDataPacket[]>(
        'SELECT x, y FROM canvas_pixels WHERE canvas_id = ? AND x BETWEEN ? AND ? AND y BETWEEN ? AND ? FOR UPDATE',
        [canvasId, params.rect.x, maxX, params.rect.y, maxY]
      );

      if (existingRows.length > 0) {
        for (const row of existingRows) {
          if (pixelKeySet.has(`${Number(row.x)},${Number(row.y)}`)) {
            await conn.rollback();
            rollbackHandled = true;
            throw new CanvasPlacementError('Selected area overlaps already occupied pixels.', 'PIXEL_OVERLAP', 409);
          }
        }
      }

      const [pendingRows] = await conn.query<RowDataPacket[]>(
        `SELECT id, user_id, pixels_json, stripe_payment_intent_id, s3_key
         FROM canvas_placements
         WHERE canvas_id = ?
           AND status = ?
           AND (reserved_until IS NULL OR reserved_until > NOW())
           AND x <= ?
           AND (x + width - 1) >= ?
           AND y <= ?
           AND (y + height - 1) >= ?
         FOR UPDATE`,
        [canvasId, 'pending', maxX, params.rect.x, maxY, params.rect.y]
      );

      for (const pending of pendingRows) {
        let pendingPixels: CanvasPixel[] = [];
        try {
          const parsed = JSON.parse(String(pending.pixels_json || '[]'));
          if (Array.isArray(parsed)) {
            pendingPixels = parsed;
          }
        } catch {}

        let intersects = false;
        for (const px of pendingPixels) {
          if (pixelKeySet.has(`${Number(px.x)},${Number(px.y)}`)) {
            intersects = true;
            break;
          }
        }

        if (!intersects) {
          continue;
        }

        if (Number(pending.user_id) !== params.userId) {
          await conn.rollback();
          rollbackHandled = true;
          throw new CanvasPlacementError(
            'Selected pixels are currently reserved by another checkout in progress. Please try again in a few minutes or choose another area.',
            'PIXELS_RESERVED',
            409
          );
        }

        await conn.query(
          'UPDATE canvas_placements SET status = ?, reserved_until = NULL WHERE id = ?',
          ['cancelled', Number(pending.id)]
        );
        supersededItems.push({
          paymentIntentId: pending.stripe_payment_intent_id ? String(pending.stripe_payment_intent_id) : null,
          s3Key: pending.s3_key ? String(pending.s3_key) : null,
        });
      }

      const basePricePerPixelCents = Number(canvas.price_per_pixel_cents) || DEFAULT_PRICE_PER_PIXEL_CENTS;
      const pricing = calculateCanvasPlacementPricing(normalizedPixels.length, basePricePerPixelCents);

      if (pricing.amountCents < MIN_STRIPE_CENTS || pricing.amountCents > MAX_STRIPE_CENTS) {
        await conn.rollback();
        rollbackHandled = true;
        throw new CanvasPlacementError('Calculated payment amount is outside supported limits.', 'INVALID_AMOUNT', 400);
      }

      const uploadResult = await sanitizeAndUploadToS3({
        allowedCategories: ['image'],
        allowedMimeTypes: ['image/png', 'image/svg+xml'],
        body: params.fileBuffer,
        folder: `canvases/${String(canvas.uuid)}/logos`,
        maxSizeBytes: 5 * 1024 * 1024,
        originalName: params.originalName,
        prefix: 'logo',
      });
      uploadedS3Key = uploadResult.key;

      const placementUuid = crypto.randomUUID();
      const paymentIntent = await stripe.paymentIntents.create(
        {
          amount: pricing.amountCents,
          automatic_payment_methods: { enabled: true },
          currency: 'usd',
          description: `SpriteBoard Canvas "${String(canvas.name)}" - ${normalizedPixels.length} pixels`,
          metadata: {
            canvasId: String(canvasId),
            canvasUuid: String(canvas.uuid),
            discountPercent: String(pricing.discountPercent),
            pixelCount: String(normalizedPixels.length),
            placementUuid,
            subtotalCents: String(pricing.subtotalCents),
            type: 'canvas_placement',
            userId: String(params.userId),
          },
          receipt_email: params.userEmail || undefined,
        },
        {
          idempotencyKey: `canvas_pi_${placementUuid}`,
        }
      );
      createdPaymentIntentId = paymentIntent.id;

      if (!paymentIntent.client_secret) {
        throw new CanvasPlacementError('Unable to initialize payment intent.', 'STRIPE_INIT_FAILED', 500);
      }

      await conn.query(
        `INSERT INTO canvas_placements
         (uuid, canvas_id, user_id, title, link_url, original_filename, mime_type, s3_key, s3_url, file_size_bytes, x, y, width, height, pixel_count, price_per_pixel_cents, subtotal_cents, discount_percent, amount_cents, currency, status, stripe_payment_intent_id, pixels_json, reserved_until)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'USD', 'pending', ?, ?, DATE_ADD(NOW(), INTERVAL ? MINUTE))`,
        [
          placementUuid,
          canvasId,
          params.userId,
          normalizedTitle,
          normalizedLinkUrl,
          uploadResult.sanitized.originalName,
          uploadResult.sanitized.detectedMimeType,
          uploadResult.key,
          uploadResult.url,
          uploadResult.sanitized.size,
          params.rect.x,
          params.rect.y,
          params.rect.width,
          params.rect.height,
          normalizedPixels.length,
          pricing.pricePerPixelCents,
          pricing.subtotalCents,
          pricing.discountPercent,
          pricing.amountCents,
          paymentIntent.id,
          JSON.stringify(normalizedPixels),
          RESERVATION_TTL_MINUTES,
        ]
      );

      await conn.commit();

      if (supersededItems.length > 0) {
        await Promise.allSettled(
          supersededItems.flatMap((item) => {
            const jobs: Promise<any>[] = [];
            if (item.paymentIntentId) {
              jobs.push(stripe.paymentIntents.cancel(item.paymentIntentId).catch(() => {}));
            }
            if (item.s3Key) {
              jobs.push(deleteFromS3(item.s3Key));
            }
            return jobs;
          })
        );
      }

      return {
        amountCents: pricing.amountCents,
        canvasUuid: String(canvas.uuid),
        clientSecret: paymentIntent.client_secret,
        currency: 'USD',
        discountCents: pricing.discountCents,
        discountPercent: pricing.discountPercent,
        effectivePricePerPixelCents: pricing.effectivePricePerPixelCents,
        paymentIntentId: paymentIntent.id,
        pixelCount: normalizedPixels.length,
        placementUuid,
        pricePerPixelCents: pricing.pricePerPixelCents,
        publishableKey: config.stripe.publishableKey,
        subtotalCents: pricing.subtotalCents,
      };
    } catch (err) {
      if (!rollbackHandled) {
        try {
          await conn.rollback();
        } catch {}
      }
      if (createdPaymentIntentId) {
        await stripe.paymentIntents.cancel(createdPaymentIntentId).catch(() => {});
      }
      if (uploadedS3Key) {
        await deleteFromS3(uploadedS3Key).catch(() => {});
      }
      throw err;
    } finally {
      conn.release();
    }
  });
}

async function readStreamToBuffer(body: any): Promise<Buffer> {
  if (!body) {
    return Buffer.alloc(0);
  }
  if (Buffer.isBuffer(body)) {
    return body;
  }
  if (typeof body.transformToByteArray === 'function') {
    const arr = await body.transformToByteArray();
    return Buffer.from(arr);
  }
  const chunks: Buffer[] = [];
  for await (const chunk of body) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  return Buffer.concat(chunks);
}

function setSecretRgbMemoryCache(key: string, rgb: Uint8Array): void {
  if (secretRgbMemoryCache.has(key)) {
    secretRgbMemoryCache.delete(key);
  } else if (secretRgbMemoryCache.size >= MAX_SECRET_RGB_MEMORY_ENTRIES) {
    const oldestKey = secretRgbMemoryCache.keys().next().value;
    if (oldestKey) {
      secretRgbMemoryCache.delete(oldestKey);
    }
  }
  secretRgbMemoryCache.set(key, rgb);
}

function getFallbackSecretPixelColorHex(canvasUuid: string, x: number, y: number): string {
  const digest = crypto.createHash('sha256').update(`${canvasUuid}:${x}:${y}`).digest();
  const idx = digest.readUInt32BE(0) % SECRET_FALLBACK_PIXEL_COLORS.length;
  return SECRET_FALLBACK_PIXEL_COLORS[idx] || '#111827';
}

async function getSecretPixelColorHex(params: {
  canvasUuid: string;
  height: number;
  secretRgbS3Key: string;
  width: number;
  x: number;
  y: number;
}): Promise<string> {
  const expectedLength = params.width * params.height * 3;
  let rgbBuffer = secretRgbMemoryCache.get(params.secretRgbS3Key) || null;

  if (!rgbBuffer) {
    const redisKey = `${CANVAS_SECRET_RGB_CACHE_PREFIX}${params.canvasUuid}`;
    let gzipped: Buffer | null = null;

    if (isRedisReady()) {
      try {
        const cached = await getRedisClient().getBuffer(redisKey);
        if (cached && cached.length > 0) {
          gzipped = cached;
        }
      } catch {}
    }

    if (!gzipped) {
      const obj = await getS3Object(params.secretRgbS3Key);
      gzipped = await readStreamToBuffer(obj.Body);
      if (isRedisReady() && gzipped.length > 0 && gzipped.length <= CANVAS_GRID_CACHE_MAX_BYTES) {
        try {
          await getRedisClient().set(redisKey, gzipped, 'EX', CANVAS_SECRET_RGB_TTL_SECONDS);
        } catch {}
      }
    }

    const rawRgb = await gunzipAsync(gzipped);
    if (rawRgb.length < expectedLength) {
      throw new CanvasPlacementError(
        'Secret canvas image data is incomplete.',
        'SECRET_IMAGE_NOT_CONFIGURED',
        503
      );
    }
    rgbBuffer = new Uint8Array(rawRgb.buffer, rawRgb.byteOffset, expectedLength);
    setSecretRgbMemoryCache(params.secretRgbS3Key, rgbBuffer);
  }

  const offset = (params.y * params.width + params.x) * 3;
  if (offset + 2 >= rgbBuffer.length) {
    throw new CanvasPlacementError('Pixel coordinates are out of range.', 'INVALID_BOUNDS', 400);
  }

  const toHex = (val: number) => val.toString(16).padStart(2, '0').toUpperCase();
  return `#${toHex(rgbBuffer[offset])}${toHex(rgbBuffer[offset + 1])}${toHex(rgbBuffer[offset + 2])}`;
}

async function createSecretPixelIntent(params: {
  authorName?: unknown;
  canvasUuid: string;
  countryCode?: unknown;
  ipAddress?: string;
  isAnonymous?: unknown;
  message?: unknown;
  userEmail: string;
  userId: number;
  x: number;
  y: number;
}): Promise<CanvasPlacementIntentResult> {
  if (!isValidCanvasUuid(params.canvasUuid)) {
    throw new CanvasPlacementError('Invalid canvas identifier.', 'INVALID_CANVAS_UUID', 400);
  }

  const normalizedMessage = normalizeSecretMessage(params.message);
  if (!normalizedMessage) {
    throw new CanvasPlacementError('A message is required for secret pixels.', 'MESSAGE_REQUIRED', 400);
  }
  const subInfo = await getUserSubscriptionInfo(params.userId);
  const isPro = Boolean(subInfo.is_active && subInfo.tier === 'pro');
  const maxMessageLength = isPro ? MAX_SECRET_MESSAGE_LENGTH_PRO : MAX_SECRET_MESSAGE_LENGTH_FREE;
  if (normalizedMessage.length > maxMessageLength) {
    throw new CanvasPlacementError(`Message exceeds the maximum ${maxMessageLength} characters.`, 'MESSAGE_TOO_LONG', 400);
  }

  const requestedAnonymous = Boolean(params.isAnonymous);
  const normalizedAuthor = requestedAnonymous ? null : normalizeSecretAuthorName(params.authorName);
  const normalizedCountryCode = normalizeSecretCountryCode(params.countryCode);
  const effectiveAnonymous = requestedAnonymous || normalizedAuthor === null;

  if (!Number.isInteger(params.x) || !Number.isInteger(params.y) || params.x < 0 || params.y < 0) {
    throw new CanvasPlacementError('Valid integer pixel coordinates are required.', 'INVALID_BOUNDS', 400);
  }

  const [preCanvasRows] = await appPool.execute<RowDataPacket[]>(
    'SELECT id, uuid, name, canvas_type, width, height, price_per_pixel_cents, secret_rgb_s3_key, is_closed FROM canvases WHERE uuid = ? AND is_active = TRUE AND is_public = TRUE LIMIT 1',
    [params.canvasUuid]
  );

  if (preCanvasRows.length === 0) {
    throw new CanvasPlacementError('Canvas not found.', 'CANVAS_NOT_FOUND', 404);
  }

  const preCanvas = preCanvasRows[0];
  if (Boolean(preCanvas.is_closed)) {
    throw new CanvasPlacementError(
      'This canvas has been finalized and is no longer accepting new purchases.',
      'CANVAS_CLOSED',
      403
    );
  }

  if (resolveCanvasType(preCanvas.canvas_type) !== 'secret') {
    throw new CanvasPlacementError(
      'Secret pixel unlocks are only available on secret canvases.',
      'INVALID_CANVAS_TYPE',
      400
    );
  }

  const secretRgbS3Key = preCanvas.secret_rgb_s3_key ? String(preCanvas.secret_rgb_s3_key).trim() : '';

  const preCanvasId = Number(preCanvas.id);
  const preWidth = Number(preCanvas.width);
  const preHeight = Number(preCanvas.height);

  if (params.x >= preWidth || params.y >= preHeight) {
    throw new CanvasPlacementError('Pixel coordinates are outside the canvas dimensions.', 'INVALID_BOUNDS', 400);
  }

  const [preOccupiedRows] = await appPool.execute<RowDataPacket[]>(
    'SELECT 1 FROM canvas_pixels WHERE canvas_id = ? AND x = ? AND y = ? LIMIT 1',
    [preCanvasId, params.x, params.y]
  );
  if (preOccupiedRows.length > 0) {
    throw new CanvasPlacementError('This pixel has already been unlocked.', 'PIXEL_ALREADY_OCCUPIED', 409);
  }

  await moderateSecretPixelText({
    authorName: normalizedAuthor,
    canvasId: preCanvasId,
    ipAddress: params.ipAddress || '',
    message: normalizedMessage,
    userId: params.userId,
  });

  const secretHexColor = secretRgbS3Key
    ? await getSecretPixelColorHex({
        canvasUuid: String(preCanvas.uuid),
        height: preHeight,
        secretRgbS3Key,
        width: preWidth,
        x: params.x,
        y: params.y,
      })
    : getFallbackSecretPixelColorHex(String(preCanvas.uuid), params.x, params.y);

  return withCanvasLock(params.canvasUuid, async () => {
    const conn = await appPool.getConnection();
    let rollbackHandled = false;
    let createdPaymentIntentId = '';
    const supersededIntentIds: string[] = [];

    try {
      await conn.beginTransaction();

      const [canvasRows] = await conn.query<RowDataPacket[]>(
        'SELECT id, uuid, name, canvas_type, width, height, price_per_pixel_cents, secret_rgb_s3_key, is_closed FROM canvases WHERE uuid = ? AND is_active = TRUE AND is_public = TRUE LIMIT 1 FOR UPDATE',
        [params.canvasUuid]
      );

      if (canvasRows.length === 0) {
        await conn.rollback();
        rollbackHandled = true;
        throw new CanvasPlacementError('Canvas not found.', 'CANVAS_NOT_FOUND', 404);
      }

      const canvas = canvasRows[0];
      if (Boolean(canvas.is_closed)) {
        await conn.rollback();
        rollbackHandled = true;
        throw new CanvasPlacementError(
          'This canvas has been finalized and is no longer accepting new purchases.',
          'CANVAS_CLOSED',
          403
        );
      }

      if (resolveCanvasType(canvas.canvas_type) !== 'secret') {
        await conn.rollback();
        rollbackHandled = true;
        throw new CanvasPlacementError(
          'Secret pixel unlocks are only available on secret canvases.',
          'INVALID_CANVAS_TYPE',
          400
        );
      }

      const canvasId = Number(canvas.id);
      const boardWidth = Number(canvas.width);
      const boardHeight = Number(canvas.height);
      if (params.x >= boardWidth || params.y >= boardHeight) {
        await conn.rollback();
        rollbackHandled = true;
        throw new CanvasPlacementError('Pixel coordinates are outside the canvas dimensions.', 'INVALID_BOUNDS', 400);
      }

      await conn.query(
        'UPDATE canvas_placements SET status = ? WHERE canvas_id = ? AND status = ? AND reserved_until IS NOT NULL AND reserved_until <= NOW()',
        ['expired', canvasId, 'pending']
      );

      const [existingRows] = await conn.query<RowDataPacket[]>(
        'SELECT 1 FROM canvas_pixels WHERE canvas_id = ? AND x = ? AND y = ? LIMIT 1 FOR UPDATE',
        [canvasId, params.x, params.y]
      );
      if (existingRows.length > 0) {
        await conn.rollback();
        rollbackHandled = true;
        throw new CanvasPlacementError('This pixel has already been unlocked.', 'PIXEL_ALREADY_OCCUPIED', 409);
      }

      const [pendingRows] = await conn.query<RowDataPacket[]>(
        `SELECT id, user_id, stripe_payment_intent_id
         FROM canvas_placements
         WHERE canvas_id = ?
           AND status = ?
           AND (reserved_until IS NULL OR reserved_until > NOW())
           AND x <= ?
           AND (x + width - 1) >= ?
           AND y <= ?
           AND (y + height - 1) >= ?
         FOR UPDATE`,
        [canvasId, 'pending', params.x, params.x, params.y, params.y]
      );

      for (const pending of pendingRows) {
        if (Number(pending.user_id) !== params.userId) {
          await conn.rollback();
          rollbackHandled = true;
          throw new CanvasPlacementError(
            'This pixel is currently reserved by another checkout in progress. Please try again in a few minutes.',
            'PIXELS_RESERVED',
            409
          );
        }
        await conn.query(
          'UPDATE canvas_placements SET status = ?, reserved_until = NULL WHERE id = ?',
          ['cancelled', Number(pending.id)]
        );
        if (pending.stripe_payment_intent_id) {
          supersededIntentIds.push(String(pending.stripe_payment_intent_id));
        }
      }

      const unitPriceCents = Number(canvas.price_per_pixel_cents) || 100;
      const pricing = calculateCanvasPlacementPricing(1, unitPriceCents);

      if (pricing.amountCents < MIN_STRIPE_CENTS || pricing.amountCents > MAX_STRIPE_CENTS) {
        await conn.rollback();
        rollbackHandled = true;
        throw new CanvasPlacementError('Calculated payment amount is outside supported limits.', 'INVALID_AMOUNT', 400);
      }

      const placementUuid = crypto.randomUUID();
      const paymentIntent = await stripe.paymentIntents.create(
        {
          amount: pricing.amountCents,
          automatic_payment_methods: { enabled: true },
          currency: 'usd',
          description: `SpriteBoard Secret Pixel "${String(canvas.name)}" (${params.x}, ${params.y})`,
          metadata: {
            canvasId: String(canvasId),
            canvasUuid: String(canvas.uuid),
            discountPercent: String(pricing.discountPercent),
            pixelCount: '1',
            placementUuid,
            subtotalCents: String(pricing.subtotalCents),
            type: 'canvas_placement',
            userId: String(params.userId),
          },
          receipt_email: params.userEmail || undefined,
        },
        {
          idempotencyKey: `canvas_secret_pi_${placementUuid}`,
        }
      );
      createdPaymentIntentId = paymentIntent.id;

      if (!paymentIntent.client_secret) {
        throw new CanvasPlacementError('Unable to initialize payment intent.', 'STRIPE_INIT_FAILED', 500);
      }

      const secretPixelArray: CanvasPixel[] = [{ color: secretHexColor, x: params.x, y: params.y }];

      await conn.query(
        `INSERT INTO canvas_placements
         (uuid, canvas_id, user_id, author_name, is_anonymous, country_code, title, link_url, original_filename, mime_type, s3_key, s3_url, file_size_bytes, x, y, width, height, pixel_count, price_per_pixel_cents, subtotal_cents, discount_percent, amount_cents, currency, status, stripe_payment_intent_id, pixels_json, reserved_until)
         VALUES (?, ?, ?, ?, ?, ?, ?, NULL, 'secret-pixel', 'text/plain', '', '', 0, ?, ?, 1, 1, 1, ?, ?, ?, ?, 'USD', 'pending', ?, ?, DATE_ADD(NOW(), INTERVAL ? MINUTE))`,
        [
          placementUuid,
          canvasId,
          params.userId,
          normalizedAuthor,
          effectiveAnonymous,
          normalizedCountryCode,
          normalizedMessage,
          params.x,
          params.y,
          pricing.pricePerPixelCents,
          pricing.subtotalCents,
          pricing.discountPercent,
          pricing.amountCents,
          paymentIntent.id,
          JSON.stringify(secretPixelArray),
          RESERVATION_TTL_MINUTES,
        ]
      );

      await conn.commit();

      if (supersededIntentIds.length > 0) {
        await Promise.allSettled(
          supersededIntentIds.map((piId) => stripe.paymentIntents.cancel(piId).catch(() => {}))
        );
      }

      return {
        amountCents: pricing.amountCents,
        canvasUuid: String(canvas.uuid),
        clientSecret: paymentIntent.client_secret,
        currency: 'USD',
        discountCents: pricing.discountCents,
        discountPercent: pricing.discountPercent,
        effectivePricePerPixelCents: pricing.effectivePricePerPixelCents,
        paymentIntentId: paymentIntent.id,
        pixelCount: 1,
        placementUuid,
        pricePerPixelCents: pricing.pricePerPixelCents,
        publishableKey: config.stripe.publishableKey,
        s3Url: '',
        subtotalCents: pricing.subtotalCents,
      };
    } catch (err) {
      if (!rollbackHandled) {
        try {
          await conn.rollback();
        } catch {}
      }
      if (createdPaymentIntentId) {
        await stripe.paymentIntents.cancel(createdPaymentIntentId).catch(() => {});
      }
      throw err;
    } finally {
      conn.release();
    }
  });
}

async function cancelCanvasPlacementIntent(params: {
  canvasUuid: string;
  placementUuid: string;
  userId: number;
}): Promise<{ cancelled: boolean; ok: boolean }> {
  if (!isValidCanvasUuid(params.canvasUuid) || !isValidCanvasUuid(params.placementUuid)) {
    throw new CanvasPlacementError('Invalid placement or canvas identifier.', 'INVALID_UUID', 400);
  }

  const [rows] = await appPool.execute<RowDataPacket[]>(
    `SELECT p.id, p.status, p.s3_key, p.stripe_payment_intent_id
     FROM canvas_placements p
     INNER JOIN canvases c ON c.id = p.canvas_id
     WHERE p.uuid = ? AND c.uuid = ? AND p.user_id = ?
     LIMIT 1`,
    [params.placementUuid, params.canvasUuid, params.userId]
  );

  if (rows.length === 0) {
    return { cancelled: false, ok: true };
  }

  const row = rows[0];
  if (row.status !== 'pending') {
    return { cancelled: false, ok: true };
  }

  await appPool.execute(
    'UPDATE canvas_placements SET status = ?, reserved_until = NULL WHERE id = ? AND status = ?',
    ['cancelled', Number(row.id), 'pending']
  );

  if (row.stripe_payment_intent_id) {
    await stripe.paymentIntents.cancel(String(row.stripe_payment_intent_id)).catch(() => {});
  }
  if (row.s3_key) {
    await deleteFromS3(String(row.s3_key)).catch(() => {});
  }

  await recordAbandonedCheckoutStrike(params.userId);

  return { cancelled: true, ok: true };
}

async function confirmCanvasPlacementPayment(params: {
  canvasUuid: string;
  paymentIntentId: string;
  placementUuid: string;
  userId: number;
  verifiedIntent?: Stripe.PaymentIntent;
}): Promise<CanvasPlacementConfirmResult> {
  const intent = params.verifiedIntent || await stripe.paymentIntents.retrieve(params.paymentIntentId);

  if (intent.status !== 'succeeded') {
    throw new CanvasPlacementError(
      `Payment has not succeeded yet (status: ${intent.status}).`,
      'PAYMENT_NOT_SUCCEEDED',
      400
    );
  }

  if (String(intent.currency || '').toLowerCase() !== 'usd') {
    throw new CanvasPlacementError('Unsupported payment currency.', 'INVALID_CURRENCY', 400);
  }

  if (
    intent.metadata?.type !== 'canvas_placement' ||
    intent.metadata?.canvasUuid !== params.canvasUuid ||
    intent.metadata?.placementUuid !== params.placementUuid ||
    intent.metadata?.userId !== String(params.userId)
  ) {
    throw new CanvasPlacementError('Payment intent metadata mismatch.', 'PAYMENT_METADATA_MISMATCH', 403);
  }

  return withCanvasLock(params.canvasUuid, async () => {
    const conn = await appPool.getConnection();
    let rollbackHandled = false;

    try {
      await conn.beginTransaction();

      const [canvasLockRows] = await conn.query<RowDataPacket[]>(
        'SELECT id, is_active, is_closed FROM canvases WHERE uuid = ? LIMIT 1 FOR UPDATE',
        [params.canvasUuid]
      );

      if (canvasLockRows.length === 0) {
        await conn.rollback();
        rollbackHandled = true;
        throw new CanvasPlacementError('Canvas not found.', 'CANVAS_NOT_FOUND', 404);
      }

      const lockedCanvas = canvasLockRows[0];

      const [placementRows] = await conn.query<RowDataPacket[]>(
        `SELECT p.id, p.uuid, p.canvas_id, p.user_id, p.author_name, p.is_anonymous, p.country_code, p.title, p.link_url, p.x, p.y, p.width, p.height, p.status, p.s3_key, p.s3_url, p.amount_cents, p.currency, p.stripe_payment_intent_id, p.pixels_json, c.name AS canvas_name, c.canvas_type
         FROM canvas_placements p
         INNER JOIN canvases c ON c.id = p.canvas_id
         WHERE p.uuid = ? AND c.uuid = ?
         LIMIT 1
         FOR UPDATE`,
        [params.placementUuid, params.canvasUuid]
      );

      if (placementRows.length === 0) {
        await conn.rollback();
        rollbackHandled = true;
        throw new CanvasPlacementError('Placement record not found.', 'PLACEMENT_NOT_FOUND', 404);
      }

      const placement = placementRows[0];
      if (Number(placement.user_id) !== params.userId) {
        await conn.rollback();
        rollbackHandled = true;
        throw new CanvasPlacementError('Placement does not belong to the authenticated user.', 'PLACEMENT_FORBIDDEN', 403);
      }

      if (placement.stripe_payment_intent_id !== params.paymentIntentId) {
        await conn.rollback();
        rollbackHandled = true;
        throw new CanvasPlacementError('Payment intent does not match placement.', 'PAYMENT_MISMATCH', 403);
      }

      if (Number(intent.amount || 0) !== Number(placement.amount_cents || 0)) {
        await conn.rollback();
        rollbackHandled = true;
        throw new CanvasPlacementError('Payment amount does not match placement.', 'PAYMENT_AMOUNT_MISMATCH', 403);
      }

      if (placement.status === 'refunded') {
        await conn.rollback();
        rollbackHandled = true;
        throw new CanvasPlacementError(
          'Selected pixels were claimed by another user. Payment has been refunded.',
          'PIXEL_OVERLAP_REFUNDED',
          409
        );
      }

      const placementId = Number(placement.id);
      const parsedPixels = (JSON.parse(String(placement.pixels_json || '[]')) as CanvasPixel[]).map((px) => ({
        ...px,
        placement_id: placementId,
      }));

      const isAnon = Boolean(placement.is_anonymous);
      const publicPlacement: CanvasPlacementPublic = {
        author_name: isAnon ? null : (placement.author_name ? String(placement.author_name) : null),
        country_code: placement.country_code ? String(placement.country_code).toUpperCase() : null,
        dislikes_count: 0,
        height: Number(placement.height),
        id: placementId,
        is_anonymous: isAnon,
        likes_count: 0,
        link_url: placement.link_url ? String(placement.link_url) : null,
        title: placement.title ? String(placement.title) : null,
        uuid: String(placement.uuid),
        width: Number(placement.width),
        x: Number(placement.x),
        y: Number(placement.y),
      };

      const amountDollars = (Number(placement.amount_cents || 0) / 100).toFixed(2);
      const currency = String(placement.currency || 'USD').toUpperCase();
      const billingPeriod = `pixels:${parsedPixels.length}`;

      if (placement.status === 'completed') {
        await conn.query(
          `INSERT IGNORE INTO purchases
           (user_id, plan_id, billing_type, billing_period, amount_total, currency, status, stripe_payment_intent_id)
           VALUES (?, 'canvas_space', 'one_time', ?, ?, ?, 'completed', ?)`,
          [params.userId, billingPeriod, amountDollars, currency, params.paymentIntentId]
        );
        await conn.commit();
        await invalidateCanvasPixelsCache(
          params.canvasUuid,
          getAffectedChunksForRect(publicPlacement.x, publicPlacement.y, publicPlacement.width, publicPlacement.height),
          [String(placement.uuid)]
        );
        return {
          ok: true,
          pixelCount: parsedPixels.length,
          pixels: parsedPixels,
          placement: publicPlacement,
          placementUuid: String(placement.uuid),
          s3Url: String(placement.s3_url),
        };
      }

      const handleAutoRefund = async (
        errorCode: string,
        errorMessage: string,
        idempotencyPrefix: string,
        reason: 'duplicate' | 'requested_by_customer'
      ): Promise<never> => {
        await conn.rollback();
        rollbackHandled = true;

        await appPool.execute(
          'UPDATE canvas_placements SET status = ?, reserved_until = NULL WHERE id = ?',
          ['refunded', placementId]
        );

        try {
          await stripe.refunds.create(
            {
              payment_intent: params.paymentIntentId,
              reason,
            },
            {
              idempotencyKey: `${idempotencyPrefix}_${params.paymentIntentId}`,
            }
          );
        } catch (refundErr) {
          logger.app.error('[Canvas] Automatic refund failed:', refundErr);
        }

        await appPool.execute(
          `INSERT INTO purchases
           (user_id, plan_id, billing_type, billing_period, amount_total, currency, status, stripe_payment_intent_id)
           VALUES (?, 'canvas_space', 'one_time', ?, ?, ?, 'refunded', ?)
           ON DUPLICATE KEY UPDATE status = VALUES(status)`,
          [params.userId, billingPeriod, amountDollars, currency, params.paymentIntentId]
        );

        if (placement.s3_key) {
          await deleteFromS3(String(placement.s3_key)).catch(() => {});
        }

        throw new CanvasPlacementError(errorMessage, errorCode, 409);
      };

      if (!Boolean(lockedCanvas.is_active) || Boolean(lockedCanvas.is_closed)) {
        return await handleAutoRefund(
          'CANVAS_CLOSED_REFUNDED',
          'This canvas was finalized or disabled before payment confirmation. Payment has been refunded.',
          'canvas_closed_refund',
          'requested_by_customer'
        );
      }

      const canvasId = Number(placement.canvas_id);
      const rectX = Number(placement.x);
      const rectY = Number(placement.y);
      const rectW = Number(placement.width);
      const rectH = Number(placement.height);

      const [existingRows] = await conn.query<RowDataPacket[]>(
        'SELECT x, y FROM canvas_pixels WHERE canvas_id = ? AND x BETWEEN ? AND ? AND y BETWEEN ? AND ? FOR UPDATE',
        [canvasId, rectX, rectX + rectW - 1, rectY, rectY + rectH - 1]
      );

      let hasOverlap = false;
      if (existingRows.length > 0) {
        const occupied = new Set<string>();
        for (const row of existingRows) {
          occupied.add(`${Number(row.x)},${Number(row.y)}`);
        }
        for (const pixel of parsedPixels) {
          if (occupied.has(`${pixel.x},${pixel.y}`)) {
            hasOverlap = true;
            break;
          }
        }
      }

      if (hasOverlap) {
        return await handleAutoRefund(
          'PIXEL_OVERLAP_REFUNDED',
          'Selected pixels were claimed by another user. Payment has been refunded.',
          'canvas_overlap_refund',
          'duplicate'
        );
      }

      const chunkSize = 500;
      const ownerId = placement.user_id ? Number(placement.user_id) : null;

      try {
        for (let i = 0; i < parsedPixels.length; i += chunkSize) {
          const chunk = parsedPixels.slice(i, i + chunkSize);
          const placeholders = chunk.map(() => '(?, ?, ?, ?, ?, ?)').join(', ');
          const values: any[] = [];
          for (const px of chunk) {
            values.push(canvasId, px.x, px.y, px.color, ownerId, placementId);
          }
          await conn.query(
            `INSERT INTO canvas_pixels (canvas_id, x, y, color, user_id, placement_id) VALUES ${placeholders}`,
            values
          );
        }
      } catch (insertErr: any) {
        if (insertErr?.code === 'ER_DUP_ENTRY' || insertErr?.errno === 1062) {
          return await handleAutoRefund(
            'PIXEL_OVERLAP_REFUNDED',
            'Selected pixels were claimed by another user. Payment has been refunded.',
            'canvas_overlap_refund',
            'duplicate'
          );
        }
        throw insertErr;
      }

      await conn.query(
        'UPDATE canvas_placements SET status = ?, completed_at = CURRENT_TIMESTAMP, reserved_until = NULL WHERE id = ?',
        ['completed', placementId]
      );

      await conn.query(
        'UPDATE canvases SET placed_pixels_count = placed_pixels_count + ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?',
        [parsedPixels.length, canvasId]
      );

      await conn.query(
        `INSERT INTO purchases
         (user_id, plan_id, billing_type, billing_period, amount_total, currency, status, stripe_payment_intent_id)
         VALUES (?, 'canvas_space', 'one_time', ?, ?, ?, 'completed', ?)
         ON DUPLICATE KEY UPDATE status = VALUES(status)`,
        [params.userId, billingPeriod, amountDollars, currency, params.paymentIntentId]
      );

      await conn.commit();
      await invalidateCanvasPixelsCache(
        params.canvasUuid,
        getAffectedChunksForRect(rectX, rectY, rectW, rectH),
        [String(placement.uuid)]
      );

      try {
        const [userRows] = await centralPool.execute<RowDataPacket[]>(
          'SELECT email, username FROM users WHERE id = ? LIMIT 1',
          [params.userId]
        );
        if (userRows.length > 0 && userRows[0].email) {
          const userPrefs = await getUserPreferences(params.userId).catch(() => null);
          const mailLang = userPrefs?.language || 'es';
          const baseUrl = (config.appUrl || '').replace(/\/+$/, '');
          await sendCanvasPurchaseReceiptEmail({
            amountFormatted: amountDollars,
            canvasName: String(placement.canvas_name || ''),
            canvasType: resolveCanvasType(placement.canvas_type),
            canvasUrl: baseUrl ? `${baseUrl}${localizeServerPath(`/c/${encodeURIComponent(params.canvasUuid)}`, mailLang)}` : '',
            currency,
            designsUrl: baseUrl ? `${baseUrl}${localizeServerPath('/publications', mailLang)}` : '',
            height: publicPlacement.height,
            language: mailLang,
            paymentReference: params.paymentIntentId,
            pixelCount: parsedPixels.length,
            placementTitle: publicPlacement.title,
            toEmail: String(userRows[0].email),
            username: String(userRows[0].username || ''),
            width: publicPlacement.width,
            x: publicPlacement.x,
            y: publicPlacement.y,
          });
        }
      } catch (mailErr) {
        logger.system.warn('[Canvas] Failed to send purchase receipt email:', mailErr);
      }

      return {
        ok: true,
        pixelCount: parsedPixels.length,
        pixels: parsedPixels,
        placement: publicPlacement,
        placementUuid: String(placement.uuid),
        s3Url: String(placement.s3_url),
      };
    } catch (err) {
      if (!rollbackHandled) {
        try {
          await conn.rollback();
        } catch {}
      }
      throw err;
    } finally {
      conn.release();
    }
  });
}

async function findCanvasPlacementIdentifiersByPaymentIntent(
  paymentIntentId: string
): Promise<{ canvasUuid: string; placementUuid: string; userId: number } | null> {
  const [rows] = await appPool.execute<RowDataPacket[]>(
    `SELECT c.uuid AS canvas_uuid, p.uuid AS placement_uuid, p.user_id
     FROM canvas_placements p
     INNER JOIN canvases c ON c.id = p.canvas_id
     WHERE p.stripe_payment_intent_id = ?
     LIMIT 1`,
    [paymentIntentId]
  );

  if (rows.length === 0) {
    return null;
  }

  return {
    canvasUuid: String(rows[0].canvas_uuid),
    placementUuid: String(rows[0].placement_uuid),
    userId: Number(rows[0].user_id),
  };
}

async function handleCanvasPlacementFailedOrCancelledByPaymentIntent(
  paymentIntentId: string,
  nextStatus: 'cancelled' | 'failed'
): Promise<boolean> {
  const [rows] = await appPool.execute<RowDataPacket[]>(
    `SELECT p.id, p.status, p.s3_key, c.uuid AS canvas_uuid
     FROM canvas_placements p
     INNER JOIN canvases c ON c.id = p.canvas_id
     WHERE p.stripe_payment_intent_id = ?
     LIMIT 1`,
    [paymentIntentId]
  );

  if (rows.length === 0) {
    return false;
  }

  const row = rows[0];
  if (row.status !== 'pending') {
    return true;
  }

  await appPool.execute(
    'UPDATE canvas_placements SET status = ?, reserved_until = NULL WHERE id = ? AND status = ?',
    [nextStatus, Number(row.id), 'pending']
  );

  if (row.s3_key) {
    await deleteFromS3(String(row.s3_key)).catch(() => {});
  }

  return true;
}

async function handleCanvasPlacementRefundByPaymentIntent(
  paymentIntentId: string,
  isFullRefund: boolean
): Promise<boolean> {
  const [lookupRows] = await appPool.execute<RowDataPacket[]>(
    `SELECT c.uuid AS canvas_uuid
     FROM canvas_placements p
     INNER JOIN canvases c ON c.id = p.canvas_id
     WHERE p.stripe_payment_intent_id = ?
     LIMIT 1`,
    [paymentIntentId]
  );

  if (lookupRows.length === 0) {
    return false;
  }

  const canvasUuid = String(lookupRows[0].canvas_uuid);

  return withCanvasLock(canvasUuid, async () => {
    const conn = await appPool.getConnection();
    let rollbackHandled = false;
    let s3KeyToDelete = '';
    let affectedChunks: Array<[number, number]> = [];
    let placementUuid = '';

    try {
      await conn.beginTransaction();

      const [placementRows] = await conn.query<RowDataPacket[]>(
        `SELECT p.id, p.uuid, p.canvas_id, p.status, p.s3_key, p.x, p.y, p.width, p.height
         FROM canvas_placements p
         INNER JOIN canvases c ON c.id = p.canvas_id
         WHERE p.stripe_payment_intent_id = ?
         LIMIT 1
         FOR UPDATE`,
        [paymentIntentId]
      );

      if (placementRows.length === 0) {
        await conn.rollback();
        rollbackHandled = true;
        return false;
      }

      const placement = placementRows[0];
      const placementId = Number(placement.id);
      const canvasId = Number(placement.canvas_id);
      placementUuid = String(placement.uuid || '');
      affectedChunks = getAffectedChunksForRect(
        Number(placement.x) || 0,
        Number(placement.y) || 0,
        Number(placement.width) || 1,
        Number(placement.height) || 1
      );

      if (isFullRefund) {
        if (placement.status !== 'refunded') {
          const [delResult] = await conn.query<ResultSetHeader>('DELETE FROM canvas_pixels WHERE placement_id = ?', [placementId]);
          await conn.query(
            'UPDATE canvas_placements SET status = ?, reserved_until = NULL WHERE id = ?',
            ['refunded', placementId]
          );
          await conn.query(
            'UPDATE canvases SET placed_pixels_count = GREATEST(0, CAST(placed_pixels_count AS SIGNED) - ?), updated_at = CURRENT_TIMESTAMP WHERE id = ?',
            [Number(delResult.affectedRows || 0), canvasId]
          );
          s3KeyToDelete = placement.s3_key ? String(placement.s3_key) : '';
        }

        await conn.query(
          'UPDATE purchases SET status = ? WHERE stripe_payment_intent_id = ?',
          ['refunded', paymentIntentId]
        );
      } else {
        await conn.query(
          'UPDATE purchases SET status = ? WHERE stripe_payment_intent_id = ?',
          ['partially_refunded', paymentIntentId]
        );
      }

      await conn.commit();

      if (isFullRefund) {
        await invalidateCanvasPixelsCache(
          canvasUuid,
          affectedChunks,
          placementUuid ? [placementUuid] : undefined
        );
        if (s3KeyToDelete) {
          await deleteFromS3(s3KeyToDelete).catch(() => {});
        }
      }

      return true;
    } catch (err) {
      if (!rollbackHandled) {
        try {
          await conn.rollback();
        } catch {}
      }
      throw err;
    } finally {
      conn.release();
    }
  });
}

async function handleCanvasPlacementDisputeCreatedByPaymentIntent(
  paymentIntentId: string,
  disputeReason?: string
): Promise<boolean> {
  const [lookupRows] = await appPool.execute<RowDataPacket[]>(
    `SELECT c.uuid AS canvas_uuid
     FROM canvas_placements p
     INNER JOIN canvases c ON c.id = p.canvas_id
     WHERE p.stripe_payment_intent_id = ?
     LIMIT 1`,
    [paymentIntentId]
  );

  if (lookupRows.length === 0) {
    return false;
  }

  const canvasUuid = String(lookupRows[0].canvas_uuid);
  const cleanReason = typeof disputeReason === 'string'
    ? disputeReason.replace(/[\0\r\n\t]+/g, ' ').trim().slice(0, 120)
    : '';
  const hiddenReasonText = cleanReason
    ? `Payment dispute opened (${cleanReason})`
    : 'Payment dispute opened';

  return withCanvasLock(canvasUuid, async () => {
    const conn = await appPool.getConnection();
    let rollbackHandled = false;

    try {
      await conn.beginTransaction();

      const [placementRows] = await conn.query<RowDataPacket[]>(
        `SELECT p.id, p.uuid, p.canvas_id, p.status, p.is_hidden, p.x, p.y, p.width, p.height
         FROM canvas_placements p
         INNER JOIN canvases c ON c.id = p.canvas_id
         WHERE p.stripe_payment_intent_id = ?
         LIMIT 1
         FOR UPDATE`,
        [paymentIntentId]
      );

      if (placementRows.length === 0) {
        await conn.rollback();
        rollbackHandled = true;
        return false;
      }

      const placement = placementRows[0];
      const placementId = Number(placement.id);
      const canvasId = Number(placement.canvas_id);
      const placementUuid = String(placement.uuid || '');
      const affectedChunks = getAffectedChunksForRect(
        Number(placement.x) || 0,
        Number(placement.y) || 0,
        Number(placement.width) || 1,
        Number(placement.height) || 1
      );

      if (placement.status === 'completed' && !Boolean(placement.is_hidden)) {
        await conn.query(
          'UPDATE canvas_placements SET is_hidden = TRUE, hidden_at = NOW(), hidden_reason = ?, hidden_by_user_id = NULL WHERE id = ?',
          [hiddenReasonText, placementId]
        );
        await conn.query('UPDATE canvases SET updated_at = CURRENT_TIMESTAMP WHERE id = ?', [canvasId]);
      }

      await conn.query(
        'UPDATE purchases SET status = ? WHERE stripe_payment_intent_id = ?',
        ['disputed', paymentIntentId]
      );

      await conn.commit();
      await invalidateCanvasPixelsCache(
        canvasUuid,
        affectedChunks,
        placementUuid ? [placementUuid] : undefined
      );
      return true;
    } catch (err) {
      if (!rollbackHandled) {
        try {
          await conn.rollback();
        } catch {}
      }
      throw err;
    } finally {
      conn.release();
    }
  });
}

async function handleCanvasPlacementDisputeClosedByPaymentIntent(
  paymentIntentId: string,
  outcome: 'lost' | 'won'
): Promise<boolean> {
  const [lookupRows] = await appPool.execute<RowDataPacket[]>(
    `SELECT c.uuid AS canvas_uuid
     FROM canvas_placements p
     INNER JOIN canvases c ON c.id = p.canvas_id
     WHERE p.stripe_payment_intent_id = ?
     LIMIT 1`,
    [paymentIntentId]
  );

  if (lookupRows.length === 0) {
    return false;
  }

  const canvasUuid = String(lookupRows[0].canvas_uuid);

  return withCanvasLock(canvasUuid, async () => {
    const conn = await appPool.getConnection();
    let rollbackHandled = false;
    let s3KeyToDelete = '';

    try {
      await conn.beginTransaction();

      const [placementRows] = await conn.query<RowDataPacket[]>(
        `SELECT p.id, p.uuid, p.canvas_id, p.status, p.s3_key, p.hidden_by_user_id, p.x, p.y, p.width, p.height
         FROM canvas_placements p
         INNER JOIN canvases c ON c.id = p.canvas_id
         WHERE p.stripe_payment_intent_id = ?
         LIMIT 1
         FOR UPDATE`,
        [paymentIntentId]
      );

      if (placementRows.length === 0) {
        await conn.rollback();
        rollbackHandled = true;
        return false;
      }

      const placement = placementRows[0];
      const placementId = Number(placement.id);
      const canvasId = Number(placement.canvas_id);
      const placementUuid = String(placement.uuid || '');
      const affectedChunks = getAffectedChunksForRect(
        Number(placement.x) || 0,
        Number(placement.y) || 0,
        Number(placement.width) || 1,
        Number(placement.height) || 1
      );

      if (outcome === 'lost') {
        if (placement.status !== 'disputed_lost') {
          const [delResult] = await conn.query<ResultSetHeader>('DELETE FROM canvas_pixels WHERE placement_id = ?', [placementId]);
          await conn.query(
            'UPDATE canvas_placements SET status = ?, is_hidden = TRUE, hidden_at = COALESCE(hidden_at, NOW()), hidden_reason = ?, reserved_until = NULL WHERE id = ?',
            ['disputed_lost', 'Payment dispute lost', placementId]
          );
          await conn.query(
            'UPDATE canvases SET placed_pixels_count = GREATEST(0, CAST(placed_pixels_count AS SIGNED) - ?), updated_at = CURRENT_TIMESTAMP WHERE id = ?',
            [Number(delResult.affectedRows || 0), canvasId]
          );
          s3KeyToDelete = placement.s3_key ? String(placement.s3_key) : '';
        }

        await conn.query(
          'UPDATE purchases SET status = ? WHERE stripe_payment_intent_id = ?',
          ['disputed_lost', paymentIntentId]
        );
      } else {
        if (placement.status === 'completed' && placement.hidden_by_user_id === null) {
          await conn.query(
            'UPDATE canvas_placements SET is_hidden = FALSE, hidden_at = NULL, hidden_reason = NULL WHERE id = ?',
            [placementId]
          );
          await conn.query('UPDATE canvases SET updated_at = CURRENT_TIMESTAMP WHERE id = ?', [canvasId]);
        }

        await conn.query(
          'UPDATE purchases SET status = ? WHERE stripe_payment_intent_id = ? AND status = ?',
          ['completed', paymentIntentId, 'disputed']
        );
      }

      await conn.commit();
      await invalidateCanvasPixelsCache(
        canvasUuid,
        affectedChunks,
        placementUuid ? [placementUuid] : undefined
      );

      if (outcome === 'lost' && s3KeyToDelete) {
        await deleteFromS3(s3KeyToDelete).catch(() => {});
      }

      return true;
    } catch (err) {
      if (!rollbackHandled) {
        try {
          await conn.rollback();
        } catch {}
      }
      throw err;
    } finally {
      conn.release();
    }
  });
}

async function cleanupExpiredPendingPlacements(): Promise<{ cleanedCount: number; purgedOldRows: number }> {
  const [staleRows] = await appPool.execute<RowDataPacket[]>(
    `SELECT p.id, p.status, p.s3_key, p.stripe_payment_intent_id
     FROM canvas_placements p
     WHERE (p.status = 'pending' AND COALESCE(p.reserved_until, p.created_at) < DATE_SUB(NOW(), INTERVAL 30 MINUTE))
        OR (p.status IN ('cancelled', 'failed') AND p.s3_key IS NOT NULL AND p.s3_key != '' AND p.updated_at < DATE_SUB(NOW(), INTERVAL 15 MINUTE))
     ORDER BY p.id ASC
     LIMIT 100`
  );

  let cleanedCount = 0;

  for (const row of staleRows) {
    const placementId = Number(row.id);
    const status = String(row.status);
    const s3Key = row.s3_key ? String(row.s3_key) : '';
    const paymentIntentId = row.stripe_payment_intent_id ? String(row.stripe_payment_intent_id) : '';

    if (status === 'pending') {
      if (paymentIntentId && config.stripe.secretKey) {
        try {
          const intent = await stripe.paymentIntents.retrieve(paymentIntentId);
          if (intent.status === 'succeeded' || intent.status === 'processing') {
            logger.system.warn(`[Housekeeping] Skipping pending placement #${placementId}; PaymentIntent ${paymentIntentId} has status ${intent.status}`);
            continue;
          }
          if (
            intent.status === 'requires_payment_method' ||
            intent.status === 'requires_confirmation' ||
            intent.status === 'requires_action' ||
            intent.status === 'requires_capture'
          ) {
            await stripe.paymentIntents.cancel(paymentIntentId).catch(() => {});
          }
        } catch (stripeErr) {
          logger.system.warn(`[Housekeeping] Failed checking Stripe PaymentIntent ${paymentIntentId}:`, stripeErr);
        }
      }

      const [updateRes] = await appPool.execute<ResultSetHeader>(
        'UPDATE canvas_placements SET status = ?, reserved_until = NULL, s3_key = ?, s3_url = ? WHERE id = ? AND status = ?',
        ['expired', '', '', placementId, 'pending']
      );

      if (Number(updateRes.affectedRows || 0) > 0) {
        cleanedCount += 1;
        if (s3Key) {
          await deleteFromS3(s3Key).catch(() => {});
        }
      }
    } else if (status === 'cancelled' || status === 'failed') {
      const [updateRes] = await appPool.execute<ResultSetHeader>(
        'UPDATE canvas_placements SET s3_key = ?, s3_url = ? WHERE id = ? AND status IN (?, ?)',
        ['', '', placementId, 'cancelled', 'failed']
      );

      if (Number(updateRes.affectedRows || 0) > 0) {
        cleanedCount += 1;
        if (s3Key) {
          await deleteFromS3(s3Key).catch(() => {});
        }
      }
    }
  }

  const [purgeRes] = await appPool.execute<ResultSetHeader>(
    `DELETE FROM canvas_placements
     WHERE status IN ('expired', 'cancelled', 'failed')
       AND (s3_key IS NULL OR s3_key = '')
       AND updated_at < DATE_SUB(NOW(), INTERVAL 7 DAY)
     LIMIT 500`
  );

  return {
    cleanedCount,
    purgedOldRows: Number(purgeRes.affectedRows || 0),
  };
}

async function flushPendingCanvasPlacementEvents(): Promise<void> {
  if (pendingPlacementEvents.size === 0) {
    return;
  }

  const snapshot = Array.from(pendingPlacementEvents.entries());
  pendingPlacementEvents.clear();

  const chunkSize = 100;
  for (let i = 0; i < snapshot.length; i += chunkSize) {
    const batch = snapshot.slice(i, i + chunkSize);
    const hoverCases: string[] = [];
    const hoverParams: Array<number | string> = [];
    const clickCases: string[] = [];
    const clickParams: Array<number | string> = [];
    const redirectCases: string[] = [];
    const redirectParams: Array<number | string> = [];
    const uuids: string[] = [];

    for (const [uuid, counts] of batch) {
      uuids.push(uuid);
      if (counts.hover > 0) {
        hoverCases.push('WHEN ? THEN ?');
        hoverParams.push(uuid, counts.hover);
      }
      if (counts.click > 0) {
        clickCases.push('WHEN ? THEN ?');
        clickParams.push(uuid, counts.click);
      }
      if (counts.redirect > 0) {
        redirectCases.push('WHEN ? THEN ?');
        redirectParams.push(uuid, counts.redirect);
      }
    }

    const setClauses: string[] = [];
    const queryParams: Array<number | string> = [];

    if (hoverCases.length > 0) {
      setClauses.push(`hover_count = hover_count + CASE uuid ${hoverCases.join(' ')} ELSE 0 END`);
      queryParams.push(...hoverParams);
    }
    if (clickCases.length > 0) {
      setClauses.push(`click_count = click_count + CASE uuid ${clickCases.join(' ')} ELSE 0 END`);
      queryParams.push(...clickParams);
    }
    if (redirectCases.length > 0) {
      setClauses.push(`redirect_count = redirect_count + CASE uuid ${redirectCases.join(' ')} ELSE 0 END`);
      queryParams.push(...redirectParams);
    }

    if (setClauses.length === 0 || uuids.length === 0) {
      continue;
    }

    const uuidPlaceholders = uuids.map(() => '?').join(', ');
    queryParams.push(...uuids, 'completed');

    try {
      await appPool.execute(
        `UPDATE canvas_placements SET ${setClauses.join(', ')} WHERE uuid IN (${uuidPlaceholders}) AND status = ? AND is_hidden = FALSE`,
        queryParams
      );
    } catch (err) {
      logger.system.warn('[Canvas] Failed flushing placement event batch:', err);
    }
  }
}

const placementEventsFlushInterval = setInterval(() => {
  void flushPendingCanvasPlacementEvents();
}, PLACEMENT_EVENT_FLUSH_MS);
placementEventsFlushInterval.unref();

async function recordCanvasPlacementEvent(
  placementUuid: string,
  eventType: CanvasPlacementEventType
): Promise<boolean> {
  if (!isValidCanvasUuid(placementUuid)) {
    return false;
  }

  if (eventType !== 'hover' && eventType !== 'click' && eventType !== 'redirect') {
    return false;
  }

  let entry = pendingPlacementEvents.get(placementUuid);
  if (!entry) {
    if (pendingPlacementEvents.size >= MAX_PENDING_PLACEMENT_EVENTS) {
      void flushPendingCanvasPlacementEvents();
      return false;
    }
    entry = { click: 0, hover: 0, redirect: 0 };
    pendingPlacementEvents.set(placementUuid, entry);
  }
  entry[eventType] += 1;
  return true;
}

async function listUserCanvasDesigns(
  userId: number,
  options: { limit?: number; offset?: number; search?: string } = {}
): Promise<UserCanvasDesignsResult> {
  const subInfo = await getUserSubscriptionInfo(userId);
  const isPro = Boolean(subInfo.is_active && subInfo.tier === 'pro');
  const safeLimit = Math.min(100, Math.max(1, Math.floor(Number(options.limit) || 25)));
  const safeOffset = Math.max(0, Math.floor(Number(options.offset) || 0));
  const cleanSearch = String(options.search || '').trim();
  const params: any[] = [userId, 'completed'];
  let whereSql = 'WHERE p.user_id = ? AND p.status = ?';

  if (cleanSearch) {
    const likePattern = `%${cleanSearch}%`;
    whereSql += " AND (c.name LIKE ? OR COALESCE(p.title, '') LIKE ? OR COALESCE(p.link_url, '') LIKE ? OR COALESCE(p.author_name, '') LIKE ? OR p.uuid LIKE ?)";
    params.push(likePattern, likePattern, likePattern, likePattern, likePattern);
  }

  const [rows] = await appPool.execute<RowDataPacket[]>(
    `SELECT
       p.uuid,
       p.author_name,
       p.is_anonymous,
       p.country_code,
       p.title,
       p.link_url,
       p.x,
       p.y,
       p.width,
       p.height,
       p.pixel_count,
       p.discount_percent,
       p.amount_cents,
       p.is_hidden,
       p.hidden_reason,
       p.likes_count,
       p.dislikes_count,
       p.hover_count,
       p.click_count,
       p.redirect_count,
       p.created_at,
       p.completed_at,
       c.uuid AS canvas_uuid,
       c.name AS canvas_name,
       c.canvas_type AS canvas_type
     FROM canvas_placements p
     INNER JOIN canvases c ON c.id = p.canvas_id
     ${whereSql}
     ORDER BY COALESCE(p.completed_at, p.created_at) DESC, p.id DESC
     LIMIT ${safeLimit + 1} OFFSET ${safeOffset}`,
    params
  );

  const hasMore = rows.length > safeLimit;
  const slicedRows = hasMore ? rows.slice(0, safeLimit) : rows;

  const designs: UserCanvasDesignItem[] = slicedRows.map((row) => ({
    amount_cents: Number(row.amount_cents) || 0,
    author_name: row.author_name ? String(row.author_name) : null,
    canvas_name: String(row.canvas_name || ''),
    canvas_type: resolveCanvasType(row.canvas_type),
    canvas_uuid: String(row.canvas_uuid || ''),
    click_count: isPro ? Number(row.click_count) || 0 : null,
    completed_at: row.completed_at ? String(row.completed_at) : null,
    country_code: row.country_code ? String(row.country_code).toUpperCase() : null,
    created_at: String(row.created_at || ''),
    discount_percent: Number(row.discount_percent) || 0,
    dislikes_count: Number(row.dislikes_count) || 0,
    height: Number(row.height) || 1,
    hidden_reason: row.hidden_reason ? String(row.hidden_reason) : null,
    hover_count: isPro ? Number(row.hover_count) || 0 : null,
    is_anonymous: Boolean(row.is_anonymous),
    is_hidden: Boolean(row.is_hidden),
    likes_count: Number(row.likes_count) || 0,
    link_url: row.link_url ? String(row.link_url) : null,
    pixel_count: Number(row.pixel_count) || 0,
    redirect_count: isPro ? Number(row.redirect_count) || 0 : null,
    title: row.title ? String(row.title) : null,
    uuid: String(row.uuid || ''),
    width: Number(row.width) || 1,
    x: Number(row.x) || 0,
    y: Number(row.y) || 0,
  }));

  return { designs, hasMore, isPro };
}

async function renderPlacementPreviewPngByUuid(
  placementUuid: string,
  userId: number
): Promise<{ etag: string; png: Buffer } | null> {
  if (!isValidCanvasUuid(placementUuid)) {
    return null;
  }

  const l1Cached = placementPreviewL1.get(placementUuid);
  if (l1Cached) {
    if (l1Cached.userId !== userId) {
      return null;
    }
    return { etag: l1Cached.etag, png: l1Cached.png };
  }

  const resolved = await singleflight(`placement:preview:${placementUuid}`, async () => {
    const l1Retry = placementPreviewL1.get(placementUuid);
    if (l1Retry) {
      return l1Retry;
    }

    const redisKey = `${PLACEMENT_PREVIEW_CACHE_PREFIX}${placementUuid}`;
    if (isRedisReady()) {
      try {
        const cachedBuf = await getRedisClient().getBuffer(redisKey);
        if (cachedBuf && cachedBuf.length > 4) {
          const ownerId = cachedBuf.readUInt32BE(0);
          const png = Buffer.from(cachedBuf.subarray(4));
          const etag = `W/"pl-${crypto.createHash('sha256').update(png).digest('hex').slice(0, 16)}"`;
          const entry = { etag, png, userId: ownerId };
          placementPreviewL1.set(placementUuid, entry, png.length);
          return entry;
        }
      } catch {}
    }

    const [rows] = await appPool.execute<RowDataPacket[]>(
      `SELECT p.user_id, p.x, p.y, p.width, p.height, p.pixels_json
       FROM canvas_placements p
       WHERE p.uuid = ? AND p.status = ?
       LIMIT 1`,
      [placementUuid, 'completed']
    );

    if (rows.length === 0) {
      return null;
    }

    const row = rows[0];
    const ownerId = Number(row.user_id) || 0;
    const rectX = Number(row.x) || 0;
    const rectY = Number(row.y) || 0;
    const width = Math.max(1, Number(row.width) || 1);
    const height = Math.max(1, Number(row.height) || 1);
    const rgbBuffer = new Uint8Array(width * height * 3);
    rgbBuffer.fill(255);

    let parsedPixels: CanvasPixel[] = [];
    try {
      const raw = JSON.parse(String(row.pixels_json || '[]'));
      if (Array.isArray(raw)) {
        parsedPixels = raw;
      }
    } catch {}

    for (const px of parsedPixels) {
      const lx = Number(px.x) - rectX;
      const ly = Number(px.y) - rectY;
      if (lx < 0 || lx >= width || ly < 0 || ly >= height) {
        continue;
      }
      const [r, g, b] = parseHexColorToRgb(String(px.color || '#000000'));
      const offset = (ly * width + lx) * 3;
      rgbBuffer[offset] = r;
      rgbBuffer[offset + 1] = g;
      rgbBuffer[offset + 2] = b;
    }

    const png = await encodeRgbPngAsync(width, height, rgbBuffer);
    const etag = `W/"pl-${crypto.createHash('sha256').update(png).digest('hex').slice(0, 16)}"`;
    const entry = { etag, png, userId: ownerId };
    placementPreviewL1.set(placementUuid, entry, png.length);

    if (isRedisReady()) {
      try {
        const redisBuf = Buffer.allocUnsafe(4 + png.length);
        redisBuf.writeUInt32BE(ownerId >>> 0, 0);
        png.copy(redisBuf, 4);
        await getRedisClient().set(redisKey, redisBuf, 'EX', CANVAS_CACHE_TTL_SECONDS);
      } catch {}
    }

    return entry;
  });

  if (!resolved || resolved.userId !== userId) {
    return null;
  }

  return { etag: resolved.etag, png: resolved.png };
}

async function deleteUserCanvasDesigns(
  userId: number,
  rawUuids: unknown
): Promise<DeleteUserCanvasDesignsResult> {
  if (!Array.isArray(rawUuids)) {
    throw new CanvasPlacementError('At least one valid design identifier is required.', 'INVALID_DESIGN_UUIDS', 400);
  }

  const uniqueUuids = Array.from(
    new Set(
      rawUuids
        .filter((val): val is string => typeof val === 'string')
        .map((val) => val.trim())
        .filter((val) => isValidCanvasUuid(val))
    )
  ).slice(0, 50);

  if (uniqueUuids.length === 0) {
    throw new CanvasPlacementError('At least one valid design identifier is required.', 'INVALID_DESIGN_UUIDS', 400);
  }

  const conn = await appPool.getConnection();
  let rollbackHandled = false;
  const s3Keys: string[] = [];
  const deletedUuids: string[] = [];
  const affectedByCanvas = new Map<string, { chunkKeys: Set<string>; chunks: Array<[number, number]>; placementUuids: string[] }>();

  try {
    await conn.beginTransaction();

    const uuidPlaceholders = uniqueUuids.map(() => '?').join(', ');
    const [targetRows] = await conn.query<RowDataPacket[]>(
      `SELECT p.id, p.uuid, p.canvas_id, p.x, p.y, p.width, p.height, c.uuid AS canvas_uuid, p.s3_key
       FROM canvas_placements p
       INNER JOIN canvases c ON c.id = p.canvas_id
       WHERE p.user_id = ? AND p.status = ? AND p.uuid IN (${uuidPlaceholders})
       FOR UPDATE`,
      [userId, 'completed', ...uniqueUuids]
    );

    if (targetRows.length === 0) {
      await conn.rollback();
      rollbackHandled = true;
      throw new CanvasPlacementError('No matching designs found.', 'DESIGN_NOT_FOUND', 404);
    }

    const placementIds: number[] = [];
    const canvasIdsSet = new Set<number>();

    for (const row of targetRows) {
      const pUuid = String(row.uuid);
      placementIds.push(Number(row.id));
      deletedUuids.push(pUuid);
      canvasIdsSet.add(Number(row.canvas_id));
      if (row.canvas_uuid) {
        const cUuid = String(row.canvas_uuid);
        let entry = affectedByCanvas.get(cUuid);
        if (!entry) {
          entry = { chunkKeys: new Set<string>(), chunks: [], placementUuids: [] };
          affectedByCanvas.set(cUuid, entry);
        }
        entry.placementUuids.push(pUuid);
        for (const [cx, cy] of getAffectedChunksForRect(
          Number(row.x) || 0,
          Number(row.y) || 0,
          Number(row.width) || 1,
          Number(row.height) || 1
        )) {
          const ck = `${cx}:${cy}`;
          if (!entry.chunkKeys.has(ck)) {
            entry.chunkKeys.add(ck);
            entry.chunks.push([cx, cy]);
          }
        }
      }
      if (row.s3_key) {
        s3Keys.push(String(row.s3_key));
      }
    }

    const idPlaceholders = placementIds.map(() => '?').join(', ');
    const [deletedCountRows] = await conn.query<RowDataPacket[]>(
      `SELECT canvas_id, COUNT(*) AS cnt FROM canvas_pixels WHERE placement_id IN (${idPlaceholders}) GROUP BY canvas_id`,
      placementIds
    );
    const deletedByCanvas = new Map<number, number>();
    for (const row of deletedCountRows) {
      deletedByCanvas.set(Number(row.canvas_id), Number(row.cnt) || 0);
    }

    await conn.query(
      `DELETE FROM canvas_pixels WHERE placement_id IN (${idPlaceholders})`,
      placementIds
    );
    await conn.query(
      `DELETE FROM canvas_placements WHERE id IN (${idPlaceholders})`,
      placementIds
    );

    const canvasIds = Array.from(canvasIdsSet);
    for (const cid of canvasIds) {
      const removedCount = deletedByCanvas.get(cid) || 0;
      await conn.query(
        'UPDATE canvases SET placed_pixels_count = GREATEST(0, CAST(placed_pixels_count AS SIGNED) - ?), updated_at = CURRENT_TIMESTAMP WHERE id = ?',
        [removedCount, cid]
      );
    }

    await conn.commit();
  } catch (err) {
    if (!rollbackHandled) {
      try {
        await conn.rollback();
      } catch {}
    }
    throw err;
  } finally {
    conn.release();
  }

  if (s3Keys.length > 0) {
    await Promise.allSettled(s3Keys.map((key) => deleteFromS3(key)));
  }

  await Promise.allSettled(
    Array.from(affectedByCanvas.entries()).map(([cUuid, info]) =>
      invalidateCanvasPixelsCache(cUuid, info.chunks, info.placementUuids)
    )
  );

  return {
    deletedCount: deletedUuids.length,
    deletedUuids,
    ok: true,
  };
}

async function updateUserCanvasDesignMetadata(params: {
  authorName?: unknown;
  countryCode?: unknown;
  ipAddress?: string;
  isAnonymous?: unknown;
  linkUrl?: unknown;
  placementUuid: string;
  title?: unknown;
  userId: number;
}): Promise<UpdateUserCanvasDesignResult> {
  if (!isValidCanvasUuid(params.placementUuid)) {
    throw new CanvasPlacementError('Invalid design identifier.', 'INVALID_DESIGN_UUID', 400);
  }

  const subInfo = await getUserSubscriptionInfo(params.userId);
  const isPro = Boolean(subInfo.is_active && subInfo.tier === 'pro');
  if (!isPro) {
    throw new CanvasPlacementError('An active SpriteBoard Pro subscription is required to edit design details.', 'PRO_REQUIRED', 403);
  }

  const [rows] = await appPool.execute<RowDataPacket[]>(
    `SELECT p.id, p.uuid, p.canvas_id, p.author_name, p.is_anonymous, p.country_code, p.is_hidden, c.uuid AS canvas_uuid, c.canvas_type
     FROM canvas_placements p
     INNER JOIN canvases c ON c.id = p.canvas_id
     WHERE p.uuid = ? AND p.user_id = ? AND p.status = ?
     LIMIT 1`,
    [params.placementUuid, params.userId, 'completed']
  );

  if (rows.length === 0) {
    throw new CanvasPlacementError('Design not found.', 'DESIGN_NOT_FOUND', 404);
  }

  if (Boolean(rows[0].is_hidden)) {
    throw new CanvasPlacementError('Hidden designs cannot be edited while moderated.', 'DESIGN_HIDDEN', 403);
  }

  const isSecretPlacement = resolveCanvasType(rows[0].canvas_type) === 'secret';
  let normalizedTitle: string | null = null;
  let normalizedLinkUrl: string | null = null;
  let updatedAuthorName: string | null | undefined = undefined;
  let updatedIsAnonymous: boolean | undefined = undefined;
  let updatedCountryCode: string | null | undefined = undefined;

  if (isSecretPlacement) {
    const cleanSecretMessage = normalizeSecretMessage(params.title);
    if (!cleanSecretMessage) {
      throw new CanvasPlacementError('A message is required for secret pixels.', 'MESSAGE_REQUIRED', 400);
    }
    if (cleanSecretMessage.length > MAX_SECRET_MESSAGE_LENGTH_PRO) {
      throw new CanvasPlacementError(
        `Message exceeds the maximum ${MAX_SECRET_MESSAGE_LENGTH_PRO} characters.`,
        'MESSAGE_TOO_LONG',
        400
      );
    }
    const requestedAnonymous = params.isAnonymous !== undefined
      ? Boolean(params.isAnonymous)
      : Boolean(rows[0].is_anonymous);
    const normalizedAuthor = requestedAnonymous
      ? null
      : normalizeSecretAuthorName(params.authorName !== undefined ? params.authorName : rows[0].author_name);
    const effectiveAnonymous = requestedAnonymous || normalizedAuthor === null;
    const normalizedCountry = params.countryCode !== undefined
      ? normalizeSecretCountryCode(params.countryCode)
      : (rows[0].country_code ? String(rows[0].country_code).toUpperCase() : null);

    normalizedTitle = cleanSecretMessage;
    normalizedLinkUrl = null;
    updatedAuthorName = normalizedAuthor;
    updatedIsAnonymous = effectiveAnonymous;
    updatedCountryCode = normalizedCountry;

    await moderateSecretPixelText({
      authorName: normalizedAuthor,
      canvasId: Number(rows[0].canvas_id),
      ipAddress: params.ipAddress || '',
      message: cleanSecretMessage,
      userId: params.userId,
    });

    await appPool.execute(
      'UPDATE canvas_placements SET title = ?, link_url = NULL, author_name = ?, is_anonymous = ?, country_code = ? WHERE id = ?',
      [normalizedTitle, normalizedAuthor, effectiveAnonymous ? 1 : 0, normalizedCountry, Number(rows[0].id)]
    );
  } else {
    normalizedTitle = normalizePlacementTitle(params.title);
    normalizedLinkUrl = normalizePlacementLinkUrl(params.linkUrl);
    await moderateDesignMetadata({
      canvasId: Number(rows[0].canvas_id),
      ipAddress: params.ipAddress || '',
      linkUrl: normalizedLinkUrl,
      title: normalizedTitle,
      userId: params.userId,
    });

    await appPool.execute(
      'UPDATE canvas_placements SET title = ?, link_url = ? WHERE id = ?',
      [normalizedTitle, normalizedLinkUrl, Number(rows[0].id)]
    );
  }

  if (rows[0].canvas_uuid) {
    await invalidateCanvasMetadataCache(String(rows[0].canvas_uuid));
  }

  return {
    design: {
      ...(isSecretPlacement
        ? {
            author_name: updatedAuthorName ?? null,
            country_code: updatedCountryCode ?? null,
            is_anonymous: Boolean(updatedIsAnonymous),
          }
        : {}),
      link_url: normalizedLinkUrl,
      title: normalizedTitle,
      uuid: String(rows[0].uuid),
    },
    ok: true,
  };
}

async function generateUserDesignsAnalyticsPdf(params: {
  labels?: Partial<DesignsAnalyticsPdfLabels>;
  placementUuids: unknown;
  userId: number;
}): Promise<Buffer> {
  const subInfo = await getUserSubscriptionInfo(params.userId);
  const isPro = Boolean(subInfo.is_active && subInfo.tier === 'pro');
  if (!isPro) {
    throw new CanvasPlacementError(
      'An active SpriteBoard Pro subscription is required to export analytics PDF reports.',
      'PRO_REQUIRED',
      403
    );
  }

  if (!Array.isArray(params.placementUuids)) {
    throw new CanvasPlacementError('At least one valid design identifier is required.', 'INVALID_DESIGN_UUIDS', 400);
  }

  const uniqueUuids = Array.from(
    new Set(
      params.placementUuids
        .filter((val): val is string => typeof val === 'string')
        .map((val) => val.trim())
        .filter((val) => isValidCanvasUuid(val))
    )
  ).slice(0, 50);

  if (uniqueUuids.length === 0) {
    throw new CanvasPlacementError('At least one valid design identifier is required.', 'INVALID_DESIGN_UUIDS', 400);
  }

  const placeholders = uniqueUuids.map(() => '?').join(', ');
  const [rows] = await appPool.execute<RowDataPacket[]>(
    `SELECT
       p.title,
       p.link_url,
       p.x,
       p.y,
       p.width,
       p.height,
       p.hover_count,
       p.click_count,
       p.redirect_count,
       c.name AS canvas_name,
       c.canvas_type AS canvas_type
     FROM canvas_placements p
     INNER JOIN canvases c ON c.id = p.canvas_id
     WHERE p.user_id = ? AND p.status = ? AND p.uuid IN (${placeholders})
     ORDER BY COALESCE(p.completed_at, p.created_at) DESC, p.id DESC`,
    [params.userId, 'completed', ...uniqueUuids]
  );

  if (rows.length === 0) {
    throw new CanvasPlacementError('No matching designs found.', 'DESIGN_NOT_FOUND', 404);
  }

  const [userRows] = await centralPool.execute<RowDataPacket[]>(
    'SELECT username, email FROM users WHERE id = ? LIMIT 1',
    [params.userId]
  );
  const userInfo = userRows[0] || {};

  const pdfRows: DesignsAnalyticsPdfRow[] = rows.map((row) => {
    const isSecret = resolveCanvasType(row.canvas_type) === 'secret';
    return {
      canvasName: String(row.canvas_name || ''),
      clicks: Number(row.click_count) || 0,
      dimensionsLabel: isSecret
        ? `(${Number(row.x) || 0}, ${Number(row.y) || 0})`
        : `${Number(row.width) || 1}x${Number(row.height) || 1} px`,
      impressions: Number(row.hover_count) || 0,
      linkUrl: isSecret ? null : (row.link_url ? String(row.link_url) : null),
      title: row.title ? String(row.title) : '',
      visits: isSecret ? 0 : (Number(row.redirect_count) || 0),
    };
  });

  return buildDesignsAnalyticsPdf({
    customerEmail: String(userInfo.email || ''),
    customerName: String(userInfo.username || 'SpriteBoard User'),
    generatedAtIso: new Date().toISOString(),
    labels: params.labels,
    rows: pdfRows,
  });
}

async function getUserPlacementVotesMap(
  userId: number,
  placementIds: number[]
): Promise<Map<number, CanvasPlacementVoteValue>> {
  const map = new Map<number, CanvasPlacementVoteValue>();
  if (!Number.isInteger(userId) || userId <= 0 || placementIds.length === 0) {
    return map;
  }

  const validIds = Array.from(new Set(placementIds.filter((id) => Number.isInteger(id) && id > 0)));
  if (validIds.length === 0) {
    return map;
  }

  const placeholders = validIds.map(() => '?').join(', ');
  const [rows] = await appPool.query<RowDataPacket[]>(
    `SELECT placement_id, vote FROM canvas_placement_votes WHERE user_id = ? AND placement_id IN (${placeholders})`,
    [userId, ...validIds]
  );

  for (const row of rows) {
    const pid = Number(row.placement_id);
    const val = Number(row.vote);
    if (val === 1) {
      map.set(pid, 'like');
    } else if (val === -1) {
      map.set(pid, 'dislike');
    }
  }

  return map;
}

async function voteCanvasPlacement(params: {
  placementUuid: string;
  userId: number;
  vote: 'dislike' | 'like';
}): Promise<CanvasPlacementVoteResult> {
  if (!isValidCanvasUuid(params.placementUuid)) {
    throw new CanvasPlacementError('Invalid placement identifier.', 'INVALID_PLACEMENT_UUID', 400);
  }
  if (params.vote !== 'like' && params.vote !== 'dislike') {
    throw new CanvasPlacementError('Invalid vote value.', 'INVALID_VOTE', 400);
  }

  const conn = await appPool.getConnection();
  let rollbackHandled = false;
  let canvasUuid = '';
  let likesCount = 0;
  let dislikesCount = 0;
  let nextUserVote: CanvasPlacementVoteValue = null;

  try {
    await conn.beginTransaction();

    const [placementRows] = await conn.query<RowDataPacket[]>(
      `SELECT p.id, c.uuid AS canvas_uuid
       FROM canvas_placements p
       INNER JOIN canvases c ON c.id = p.canvas_id
       WHERE p.uuid = ? AND p.status = 'completed' AND p.is_hidden = FALSE
       LIMIT 1
       FOR UPDATE`,
      [params.placementUuid]
    );

    if (placementRows.length === 0) {
      await conn.rollback();
      rollbackHandled = true;
      throw new CanvasPlacementError('Design not found.', 'PLACEMENT_NOT_FOUND', 404);
    }

    const placementId = Number(placementRows[0].id);
    canvasUuid = String(placementRows[0].canvas_uuid || '');

    const [existingVoteRows] = await conn.query<RowDataPacket[]>(
      'SELECT id, vote FROM canvas_placement_votes WHERE placement_id = ? AND user_id = ? LIMIT 1 FOR UPDATE',
      [placementId, params.userId]
    );

    const targetVoteNum = params.vote === 'like' ? 1 : -1;

    if (existingVoteRows.length > 0) {
      const existingVoteId = Number(existingVoteRows[0].id);
      const existingVoteNum = Number(existingVoteRows[0].vote);

      if (existingVoteNum === targetVoteNum) {
        await conn.query('DELETE FROM canvas_placement_votes WHERE id = ?', [existingVoteId]);
        nextUserVote = null;
      } else {
        await conn.query('UPDATE canvas_placement_votes SET vote = ? WHERE id = ?', [targetVoteNum, existingVoteId]);
        nextUserVote = params.vote;
      }
    } else {
      await conn.query(
        'INSERT INTO canvas_placement_votes (placement_id, user_id, vote) VALUES (?, ?, ?)',
        [placementId, params.userId, targetVoteNum]
      );
      nextUserVote = params.vote;
    }

    const [countRows] = await conn.query<RowDataPacket[]>(
      `SELECT
         COALESCE(SUM(CASE WHEN vote = 1 THEN 1 ELSE 0 END), 0) AS likes_count,
         COALESCE(SUM(CASE WHEN vote = -1 THEN 1 ELSE 0 END), 0) AS dislikes_count
       FROM canvas_placement_votes
       WHERE placement_id = ?`,
      [placementId]
    );

    likesCount = Number(countRows[0]?.likes_count) || 0;
    dislikesCount = Number(countRows[0]?.dislikes_count) || 0;

    await conn.query(
      'UPDATE canvas_placements SET likes_count = ?, dislikes_count = ? WHERE id = ?',
      [likesCount, dislikesCount, placementId]
    );

    await conn.commit();
  } catch (err) {
    if (!rollbackHandled) {
      try {
        await conn.rollback();
      } catch {}
    }
    throw err;
  } finally {
    conn.release();
  }

  if (canvasUuid) {
    await invalidateCanvasMetadataCache(canvasUuid);
  }

  return {
    dislikesCount,
    likesCount,
    ok: true,
    placementUuid: params.placementUuid,
    userVote: nextUserVote,
  };
}

async function createPlaceSessionForCanvas(params: {
  canvasUuid: string;
  iat?: number | null;
  sid?: string | null;
  userId?: number | null;
}): Promise<PlaceSessionResult> {
  if (!isValidCanvasUuid(params.canvasUuid)) {
    throw new CanvasPlacementError('Invalid canvas identifier.', 'INVALID_CANVAS_UUID', 400);
  }

  const record = await getCanvasSummaryRecordByUuid(params.canvasUuid);
  if (!record) {
    throw new CanvasPlacementError('Canvas not found.', 'CANVAS_NOT_FOUND', 404);
  }

  if (record.canvas.canvas_type !== 'place') {
    throw new CanvasPlacementError('This canvas is not a collaborative place canvas.', 'INVALID_CANVAS_TYPE', 400);
  }

  const palette = await getPlacePaletteForCanvas(record.canvas.uuid);

  let authenticated = false;
  let isPro = false;
  let token: string | null = null;

  if (params.userId && Number.isInteger(params.userId) && params.userId > 0) {
    const subInfo = await getUserSubscriptionInfo(params.userId);
    isPro = Boolean(subInfo.is_active && subInfo.tier === 'pro');
    authenticated = true;

    const secret = config.sessionSecret || '';
    if (secret) {
      const payload: Record<string, any> = {
        canvas_uuid: record.canvas.uuid.toLowerCase(),
        exp: Math.floor(Date.now() / 1000) + PLACE_TOKEN_TTL_SECONDS,
        tier: isPro ? 'pro' : 'free',
        uid: params.userId,
      };
      if (typeof params.iat === 'number') {
        payload.iat = params.iat;
      }
      if (typeof params.sid === 'string' && params.sid.trim()) {
        payload.sid = params.sid.trim();
      }
      const payloadB64 = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
      const sigB64 = crypto.createHmac('sha256', secret).update(payloadB64).digest('base64url');
      token = `${payloadB64}.${sigB64}`;
    }
  }

  return {
    authenticated,
    isPro,
    maxBatch: isPro ? PLACE_PRO_MAX_BATCH : PLACE_FREE_MAX_BATCH,
    palette,
    rechargeSeconds: isPro ? PLACE_PRO_RECHARGE_SECONDS : PLACE_FREE_RECHARGE_SECONDS,
    token,
    wsUrl: config.placeWsUrl || '',
  };
}

async function refillPlaceQuotaForCanvas(params: {
  canvasUuid: string;
  userId: number;
}): Promise<{
  quota: {
    available: number;
    max: number;
    nextRechargeMs: number;
    rechargeSeconds: number;
  };
}> {
  if (!isValidCanvasUuid(params.canvasUuid)) {
    throw new CanvasPlacementError('Invalid canvas identifier.', 'INVALID_CANVAS_UUID', 400);
  }

  const record = await getCanvasSummaryRecordByUuid(params.canvasUuid);
  if (!record) {
    throw new CanvasPlacementError('Canvas not found.', 'CANVAS_NOT_FOUND', 404);
  }

  if (record.canvas.canvas_type !== 'place') {
    throw new CanvasPlacementError('This canvas is not a collaborative place canvas.', 'INVALID_CANVAS_TYPE', 400);
  }

  if (record.canvas.is_closed) {
    throw new CanvasPlacementError('This canvas is closed.', 'CANVAS_CLOSED', 409);
  }

  const subInfo = await getUserSubscriptionInfo(params.userId);
  const isPro = Boolean(subInfo.is_active && subInfo.tier === 'pro');
  const maxCharges = isPro ? PLACE_PRO_MAX_BATCH : PLACE_FREE_MAX_BATCH;
  const rechargeSeconds = isPro ? PLACE_PRO_RECHARGE_SECONDS : PLACE_FREE_RECHARGE_SECONDS;
  const cleanUuid = record.canvas.uuid.toLowerCase();

  if (isRedisReady()) {
    const redis = getRedisClient();
    const cooldownKey = `place:refill_cd:v1:${cleanUuid}:${params.userId}`;
    const dailyKey = `place:refill_daily:v1:${cleanUuid}:${params.userId}`;
    const bucketKey = `place:bucket:v1:${cleanUuid}:${params.userId}`;

    const cdTtl = await redis.ttl(cooldownKey);
    if (cdTtl > 0) {
      throw new CanvasPlacementError('Refill cooldown active.', 'REFILL_COOLDOWN', 429, {
        retryAfterSeconds: cdTtl,
      });
    }

    const dailyRaw = await redis.get(dailyKey);
    if ((Number(dailyRaw) || 0) >= 15) {
      throw new CanvasPlacementError('Daily refill limit reached.', 'REFILL_DAILY_LIMIT', 429);
    }

    await redis.del(bucketKey);
    await redis.set(cooldownKey, '1', 'EX', 120);
    const nextCount = await redis.incr(dailyKey);
    if (nextCount === 1) {
      await redis.expire(dailyKey, 86400);
    }
  }

  return {
    quota: {
      available: maxCharges,
      max: maxCharges,
      nextRechargeMs: 0,
      rechargeSeconds,
    },
  };
}

const ALLOWED_REPORT_REASONS = new Set([
  'copyright_or_trademark',
  'hate_or_harassment',
  'illegal_content',
  'malicious_link',
  'nsfw_or_explicit',
  'other',
  'spam',
]);

async function reportCanvasPlacement(params: {
  details?: unknown;
  ipAddress?: string;
  placementUuid: string;
  reason: unknown;
  userId: number | null;
}): Promise<{ reportUuid: string }> {
  const cleanUuid = String(params.placementUuid || '').trim();
  if (!isValidCanvasUuid(cleanUuid)) {
    throw new CanvasPlacementError('Invalid placement identifier.', 'INVALID_PLACEMENT_UUID', 400);
  }

  const cleanReason = typeof params.reason === 'string' ? params.reason.trim().toLowerCase() : '';
  if (!ALLOWED_REPORT_REASONS.has(cleanReason)) {
    throw new CanvasPlacementError('Invalid report reason selected.', 'INVALID_REPORT_REASON', 400);
  }

  const rawDetails = typeof params.details === 'string'
    ? params.details.replace(/[\0\r\t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim()
    : '';
  const cleanDetails = rawDetails ? rawDetails.slice(0, 500) : null;

  const [placementRows] = await appPool.query<RowDataPacket[]>(
    'SELECT id, canvas_id, user_id, status FROM canvas_placements WHERE uuid = ? LIMIT 1',
    [cleanUuid]
  );

  if (placementRows.length === 0 || String(placementRows[0].status || '') !== 'completed') {
    throw new CanvasPlacementError('Placement not found.', 'PLACEMENT_NOT_FOUND', 404);
  }

  const placement = placementRows[0];
  const placementId = Number(placement.id);
  const canvasId = Number(placement.canvas_id);
  const ownerId = placement.user_id ? Number(placement.user_id) : null;

  if (params.userId && ownerId && params.userId === ownerId) {
    throw new CanvasPlacementError('You cannot report your own publication.', 'CANNOT_REPORT_OWN', 400);
  }

  const ipHash = crypto
    .createHash('sha256')
    .update(String(params.ipAddress || 'unknown').trim() || 'unknown')
    .digest('hex');

  if (params.userId) {
    const [existingRows] = await appPool.query<RowDataPacket[]>(
      "SELECT id FROM placement_reports WHERE placement_id = ? AND reporter_user_id = ? AND status = 'pending' LIMIT 1",
      [placementId, params.userId]
    );
    if (existingRows.length > 0) {
      throw new CanvasPlacementError(
        'You have already reported this content and it is pending review.',
        'ALREADY_REPORTED',
        409
      );
    }
  } else {
    const [existingRows] = await appPool.query<RowDataPacket[]>(
      "SELECT id FROM placement_reports WHERE placement_id = ? AND reporter_ip_hash = ? AND status = 'pending' LIMIT 1",
      [placementId, ipHash]
    );
    if (existingRows.length > 0) {
      throw new CanvasPlacementError(
        'You have already reported this content and it is pending review.',
        'ALREADY_REPORTED',
        409
      );
    }
  }

  const reportUuid = crypto.randomUUID();
  await appPool.query(
    `INSERT INTO placement_reports
     (uuid, placement_id, canvas_id, reporter_user_id, reporter_ip_hash, reason, details, status)
     VALUES (?, ?, ?, ?, ?, ?, ?, 'pending')`,
    [reportUuid, placementId, canvasId, params.userId ?? null, ipHash, cleanReason, cleanDetails]
  );

  return { reportUuid };
}

export {
  CanvasPlacementError,
  calculateCanvasPlacementPricing,
  cancelCanvasPlacementIntent,
  cleanupExpiredPendingPlacements,
  confirmCanvasPlacementPayment,
  createCanvasPlacementIntent,
  createPlaceSessionForCanvas,
  createSecretPixelIntent,
  deleteUserCanvasDesigns,
  findCanvasPlacementIdentifiersByPaymentIntent,
  flushPendingCanvasPlacementEvents,
  generateUserDesignsAnalyticsPdf,
  getCanvasBinaryChunkByUuid,
  getCanvasBinaryGridByUuid,
  getCanvasMetaAndPlacementsByUuid,
  getCanvasPlacementByIdentifier,
  getCanvasSummaryByUuid,
  getCanvasVolumeDiscountPercent,
  getCanvasWithPixelsByUuid,
  getRandomCanvasPlacement,
  getUserPlacementVotesMap,
  handleCanvasPlacementDisputeClosedByPaymentIntent,
  handleCanvasPlacementDisputeCreatedByPaymentIntent,
  handleCanvasPlacementFailedOrCancelledByPaymentIntent,
  handleCanvasPlacementRefundByPaymentIntent,
  isValidCanvasUuid,
  listPublicCanvases,
  listUserCanvasDesigns,
  recordCanvasPlacementEvent,
  refillPlaceQuotaForCanvas,
  renderCanvasPreviewPngByUuid,
  renderPlacementPreviewPngByUuid,
  reportCanvasPlacement,
  updateUserCanvasDesignMetadata,
  validatePlacementPixels,
  voteCanvasPlacement,
  warmPublicCanvasCaches
};
