import crypto from 'crypto';
import fs from 'fs';
import mysql, { type RowDataPacket } from 'mysql2/promise';
import path from 'path';
import readline from 'readline/promises';
import WebSocket from 'ws';

type BotPace = 'chill' | 'normal' | 'lively';
type BotStyle = 'organic' | 'random' | 'hybrid';
type BotTierMode = 'mixed' | 'free' | 'pro';

interface CanvasDbRow extends RowDataPacket {
  canvas_type: string;
  height: number;
  id: number;
  is_active: number;
  is_closed: number;
  is_public: number;
  name: string;
  place_palette_json: string | null;
  placed_pixels_count: number;
  uuid: string;
  width: number;
}

interface CommunityCanvasInfo {
  canvasType: string;
  height: number;
  id: number;
  isActive: boolean;
  isClosed: boolean;
  isPublic: boolean;
  name: string;
  palette: string[];
  placedPixelsCount: number;
  uuid: string;
  width: number;
}

interface CliOptions {
  bots?: number;
  canvas?: string;
  durationMinutes: number;
  help: boolean;
  json: boolean;
  list: boolean;
  maxPixels: number;
  pace: BotPace;
  style: BotStyle;
  tier: BotTierMode;
  wsUrl: string;
}

interface QuotaState {
  available: number;
  max: number;
  nextRechargeMs: number;
  rechargeSeconds: number;
}

interface PixelPoint {
  color: string;
  x: number;
  y: number;
}

interface BotWorkerState {
  connected: boolean;
  cx: number;
  cy: number;
  heartbeatTimer: ReturnType<typeof setInterval> | null;
  index: number;
  isPro: boolean;
  paintTimer: ReturnType<typeof setTimeout> | null;
  pendingBatchCount: number;
  quota: QuotaState;
  reconnectTimer: ReturnType<typeof setTimeout> | null;
  refreshTimer: ReturnType<typeof setTimeout> | null;
  socket: WebSocket | null;
  stepsRemaining: number;
  strokeColor: string;
  strokeSteps: number;
  uid: number;
}

const BOT_UID_BASE = 2_000_000_000;
const DEFAULT_INTERACTIVE_BOTS = 10;
const HEARTBEAT_INTERVAL_MS = 25_000;
const HEX_COLOR_REGEX = /^#[0-9A-F]{6}$/;
const MAX_BOTS = 200;
const PLACE_TOKEN_TTL_SECONDS = 3600;
const STATUS_INTERVAL_MS = 15_000;
const TOKEN_REFRESH_MS = 50 * 60 * 1000;
const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function randomInt(min: number, max: number): number {
  if (max <= min) {
    return min;
  }
  return Math.floor(Math.random() * (max - min + 1)) + min;
}

function randomItem<T>(items: readonly T[]): T {
  return items[Math.floor(Math.random() * items.length)];
}

function loadEnvIfPresent(): void {
  if ((process.env.DB_HOST || '').trim() && (process.env.SESSION_SECRET || '').trim()) {
    return;
  }

  const candidates = [
    path.resolve(process.cwd(), '.env'),
    path.resolve(process.cwd(), '../../.env'),
    path.resolve(process.cwd(), '../../../.env'),
  ];

  for (const envPath of candidates) {
    if (!fs.existsSync(envPath)) {
      continue;
    }
    const content = fs.readFileSync(envPath, 'utf8');
    const lines = content.split(/\r?\n/);
    for (const rawLine of lines) {
      const trimmed = rawLine.trim();
      if (!trimmed || trimmed.startsWith('#')) {
        continue;
      }
      const eqIndex = trimmed.indexOf('=');
      if (eqIndex <= 0) {
        continue;
      }
      const key = trimmed.slice(0, eqIndex).trim();
      if (!key || process.env[key]) {
        continue;
      }
      let value = trimmed.slice(eqIndex + 1).trim();
      if (
        (value.startsWith('"') && value.endsWith('"')) ||
        (value.startsWith("'") && value.endsWith("'"))
      ) {
        value = value.slice(1, -1);
      }
      process.env[key] = value;
    }
    if ((process.env.DB_HOST || '').trim() && (process.env.SESSION_SECRET || '').trim()) {
      break;
    }
  }
}

function normalizePalette(rawColors: unknown): string[] {
  if (!Array.isArray(rawColors)) {
    return [];
  }
  const seen = new Set<string>();
  const result: string[] = [];
  for (const entry of rawColors) {
    if (typeof entry !== 'string') {
      continue;
    }
    const norm = entry.trim().toUpperCase();
    if (HEX_COLOR_REGEX.test(norm) && !seen.has(norm)) {
      seen.add(norm);
      result.push(norm);
    }
  }
  return result;
}

function parsePaletteJson(raw: string | null): string[] {
  if (!raw) {
    return [];
  }
  try {
    return normalizePalette(JSON.parse(raw));
  } catch {
    return [];
  }
}

function mapCanvasRow(row: CanvasDbRow): CommunityCanvasInfo {
  return {
    canvasType: String(row.canvas_type || '').trim().toLowerCase(),
    height: Number(row.height) || 0,
    id: Number(row.id) || 0,
    isActive: Number(row.is_active) === 1,
    isClosed: Number(row.is_closed) !== 0,
    isPublic: Number(row.is_public) === 1,
    name: String(row.name || '').trim(),
    palette: parsePaletteJson(row.place_palette_json),
    placedPixelsCount: Number(row.placed_pixels_count) || 0,
    uuid: String(row.uuid || '').trim().toLowerCase(),
    width: Number(row.width) || 0,
  };
}

async function openDbConnection(): Promise<mysql.Connection> {
  const host = (process.env.DB_HOST || '').trim();
  const user = (process.env.DB_USER || '').trim();
  const password = process.env.DB_PASSWORD || undefined;
  const database = (process.env.APP_DB_NAME || process.env.SPRITEBOARD_DB_NAME || '').trim();
  const port = Number(process.env.DB_PORT) || 3306;

  if (!host || !user || !database) {
    throw new Error('Missing DB_HOST, DB_USER, or APP_DB_NAME/SPRITEBOARD_DB_NAME in environment.');
  }

  return mysql.createConnection({
    database,
    host,
    password,
    port,
    user,
  });
}

async function listOpenPlaceCanvases(): Promise<CommunityCanvasInfo[]> {
  const conn = await openDbConnection();
  try {
    const [rows] = await conn.execute<CanvasDbRow[]>(
      "SELECT id, uuid, canvas_type, name, width, height, placed_pixels_count, is_active, is_public, is_closed, CAST(place_palette_json AS CHAR) AS place_palette_json FROM canvases WHERE canvas_type = 'place' AND is_active = 1 AND is_public = 1 AND is_closed = 0 ORDER BY id ASC"
    );
    return rows.map(mapCanvasRow);
  } finally {
    await conn.end();
  }
}

async function fetchCanvasByUuid(uuid: string): Promise<CommunityCanvasInfo | null> {
  const conn = await openDbConnection();
  try {
    const [rows] = await conn.execute<CanvasDbRow[]>(
      'SELECT id, uuid, canvas_type, name, width, height, placed_pixels_count, is_active, is_public, is_closed, CAST(place_palette_json AS CHAR) AS place_palette_json FROM canvases WHERE uuid = ? LIMIT 1',
      [uuid.trim().toLowerCase()]
    );
    if (!rows.length) {
      return null;
    }
    return mapCanvasRow(rows[0]);
  } finally {
    await conn.end();
  }
}

function validateCommunityCanvas(canvas: CommunityCanvasInfo): void {
  if (canvas.canvasType !== 'place') {
    throw new Error(
      `Refused: Bot mode only supports community ("place") canvases. Canvas ${canvas.uuid} has type "${canvas.canvasType}".`
    );
  }
  if (!canvas.isActive || !canvas.isPublic) {
    throw new Error(`Refused: Canvas ${canvas.uuid} is not active and public.`);
  }
  if (canvas.isClosed) {
    throw new Error(`Refused: Canvas ${canvas.uuid} is closed.`);
  }
  if (canvas.width <= 0 || canvas.height <= 0) {
    throw new Error(`Refused: Canvas ${canvas.uuid} has invalid dimensions.`);
  }
  if (canvas.palette.length === 0) {
    throw new Error(`Refused: Canvas ${canvas.uuid} has an empty place palette.`);
  }
}

function resolveWsBaseUrl(overrideUrl: string): string {
  if (overrideUrl.trim()) {
    return overrideUrl.trim().replace(/\/+$/, '');
  }
  const internalUrl = (process.env.PLACE_WS_INTERNAL_URL || '').trim();
  if (internalUrl) {
    return internalUrl.replace(/\/+$/, '');
  }
  const port = (process.env.PLACE_WS_PORT || '3003').trim() || '3003';
  const dbHost = (process.env.DB_HOST || '').trim().toLowerCase();
  if (dbHost === 'mysql') {
    return `ws://board-place-ws:${port}`;
  }
  return `ws://127.0.0.1:${port}`;
}

function signPlaceToken(params: {
  canvasUuid: string;
  isPro: boolean;
  sessionSecret: string;
  uid: number;
}): string {
  const payload = {
    canvas_uuid: params.canvasUuid.toLowerCase(),
    exp: Math.floor(Date.now() / 1000) + PLACE_TOKEN_TTL_SECONDS,
    tier: params.isPro ? 'pro' : 'free',
    uid: params.uid,
  };
  const payloadB64 = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sigB64 = crypto
    .createHmac('sha256', params.sessionSecret)
    .update(payloadB64)
    .digest('base64url');
  return `${payloadB64}.${sigB64}`;
}

function parseBotCount(raw: string): number {
  const parsed = Number(raw);
  if (!Number.isInteger(parsed) || parsed < 1 || parsed > MAX_BOTS) {
    throw new Error(`Invalid --bots value "${raw}". Must be an integer between 1 and ${MAX_BOTS}.`);
  }
  return parsed;
}

function parsePositiveFloat(raw: string, flagName: string): number {
  const parsed = Number(raw);
  if (!Number.isFinite(parsed) || parsed < 0) {
    throw new Error(`Invalid ${flagName} value "${raw}". Must be 0 or a positive number.`);
  }
  return parsed;
}

function parseNonNegativeInt(raw: string, flagName: string): number {
  const parsed = Number(raw);
  if (!Number.isInteger(parsed) || parsed < 0) {
    throw new Error(`Invalid ${flagName} value "${raw}". Must be 0 or a positive integer.`);
  }
  return parsed;
}

function parseCliArgs(argv: string[]): CliOptions {
  const options: CliOptions = {
    durationMinutes: 0,
    help: false,
    json: false,
    list: false,
    maxPixels: 0,
    pace: 'normal',
    style: 'organic',
    tier: 'mixed',
    wsUrl: '',
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--help' || arg === '-h') {
      options.help = true;
      continue;
    }
    if (arg === '--list') {
      options.list = true;
      continue;
    }
    if (arg === '--json') {
      options.json = true;
      continue;
    }

    const nextValue = argv[i + 1];
    if (arg === '--canvas') {
      if (!nextValue) {
        throw new Error('Missing value for --canvas.');
      }
      options.canvas = nextValue.trim();
      i += 1;
      continue;
    }
    if (arg === '--bots') {
      if (!nextValue) {
        throw new Error('Missing value for --bots.');
      }
      options.bots = parseBotCount(nextValue);
      i += 1;
      continue;
    }
    if (arg === '--style') {
      if (nextValue !== 'organic' && nextValue !== 'random' && nextValue !== 'hybrid') {
        throw new Error(`Invalid --style "${nextValue || ''}". Use organic, random, or hybrid.`);
      }
      options.style = nextValue;
      i += 1;
      continue;
    }
    if (arg === '--pace') {
      if (nextValue !== 'chill' && nextValue !== 'normal' && nextValue !== 'lively') {
        throw new Error(`Invalid --pace "${nextValue || ''}". Use chill, normal, or lively.`);
      }
      options.pace = nextValue;
      i += 1;
      continue;
    }
    if (arg === '--tier') {
      if (nextValue !== 'mixed' && nextValue !== 'free' && nextValue !== 'pro') {
        throw new Error(`Invalid --tier "${nextValue || ''}". Use mixed, free, or pro.`);
      }
      options.tier = nextValue;
      i += 1;
      continue;
    }
    if (arg === '--duration') {
      if (!nextValue) {
        throw new Error('Missing value for --duration.');
      }
      options.durationMinutes = parsePositiveFloat(nextValue, '--duration');
      i += 1;
      continue;
    }
    if (arg === '--max-pixels') {
      if (!nextValue) {
        throw new Error('Missing value for --max-pixels.');
      }
      options.maxPixels = parseNonNegativeInt(nextValue, '--max-pixels');
      i += 1;
      continue;
    }
    if (arg === '--ws-url') {
      if (!nextValue) {
        throw new Error('Missing value for --ws-url.');
      }
      options.wsUrl = nextValue.trim();
      i += 1;
      continue;
    }

    throw new Error(`Unknown CLI argument "${arg}". Run with --help to see usage.`);
  }

  return options;
}

function printUsage(): void {
  console.log('SpriteBoard Community Canvas Bot Mode (place canvases only)');
  console.log('');
  console.log('Usage:');
  console.log('  node dist/server/cli/place-bots.js [options]');
  console.log('');
  console.log('Options:');
  console.log('  --list                       List open community (place) canvases');
  console.log('  --json                       Output --list as JSON');
  console.log('  --canvas <uuid|auto>         Target community canvas UUID (or "auto" if only 1 exists)');
  console.log(`  --bots <1-${MAX_BOTS}>               Number of concurrent bot connections`);
  console.log('  --style <organic|random|hybrid>  Painting behavior (default: organic)');
  console.log('  --pace <chill|normal|lively>     Painting speed (default: normal)');
  console.log('  --tier <mixed|free|pro>          Bot quota tier mix (default: mixed)');
  console.log('  --duration <minutes>         Auto-stop after N minutes (0 = until Ctrl+C)');
  console.log('  --max-pixels <count>         Auto-stop after N accepted pixels (0 = unlimited)');
  console.log('  --ws-url <url>               Override internal WebSocket base URL');
  console.log('  -h, --help                   Show this help message');
}

function printCanvasList(canvases: CommunityCanvasInfo[]): void {
  if (canvases.length === 0) {
    console.log('No open community ("place") canvases found.');
    return;
  }

  console.log(`Open community ("place") canvases (${canvases.length}):`);
  for (let i = 0; i < canvases.length; i += 1) {
    const c = canvases[i];
    const totalPixels = Math.max(1, c.width * c.height);
    const fillPct = ((c.placedPixelsCount / totalPixels) * 100).toFixed(2);
    console.log(
      `  [${i + 1}] ${c.name} | uuid=${c.uuid} | ${c.width}x${c.height} | ${c.placedPixelsCount}/${totalPixels} (${fillPct}%) | ${c.palette.length} colors`
    );
  }
}

async function promptInteractiveConfig(openCanvases: CommunityCanvasInfo[], defaults: CliOptions): Promise<{
  bots: number;
  canvas: CommunityCanvasInfo;
  durationMinutes: number;
  pace: BotPace;
  style: BotStyle;
}> {
  if (openCanvases.length === 0) {
    throw new Error('No open community ("place") canvases are available.');
  }

  printCanvasList(openCanvases);
  console.log('');

  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout,
  });

  try {
    let selectedCanvas: CommunityCanvasInfo | undefined;
    while (!selectedCanvas) {
      const defaultPrompt = openCanvases.length === 1 ? ' [1]' : '';
      const rawSelection = (
        await rl.question(`Select community canvas number or UUID${defaultPrompt}: `)
      ).trim();

      if (!rawSelection && openCanvases.length === 1) {
        selectedCanvas = openCanvases[0];
        break;
      }

      if (/^\d+$/.test(rawSelection)) {
        const idx = Number(rawSelection) - 1;
        if (idx >= 0 && idx < openCanvases.length) {
          selectedCanvas = openCanvases[idx];
          break;
        }
      }

      if (UUID_REGEX.test(rawSelection)) {
        const direct = await fetchCanvasByUuid(rawSelection);
        if (!direct) {
          console.log(`Canvas "${rawSelection}" not found.`);
          continue;
        }
        validateCommunityCanvas(direct);
        selectedCanvas = direct;
        break;
      }

      console.log('Invalid selection. Enter a listed number or a valid community canvas UUID.');
    }

    let botsCount = defaults.bots;
    while (botsCount === undefined) {
      const rawBots = (
        await rl.question(`Number of bots (1-${MAX_BOTS}) [${DEFAULT_INTERACTIVE_BOTS}]: `)
      ).trim();
      const candidate = rawBots || String(DEFAULT_INTERACTIVE_BOTS);
      try {
        botsCount = parseBotCount(candidate);
      } catch (err) {
        console.log((err as Error).message);
      }
    }

    let chosenStyle: BotStyle | undefined;
    while (!chosenStyle) {
      const rawStyle = (
        await rl.question('Painting style (1=organic, 2=random, 3=hybrid) [1]: ')
      )
        .trim()
        .toLowerCase();
      if (!rawStyle || rawStyle === '1' || rawStyle === 'organic') {
        chosenStyle = 'organic';
      } else if (rawStyle === '2' || rawStyle === 'random') {
        chosenStyle = 'random';
      } else if (rawStyle === '3' || rawStyle === 'hybrid') {
        chosenStyle = 'hybrid';
      } else {
        console.log('Invalid style choice. Enter 1, 2, or 3.');
      }
    }

    let chosenPace: BotPace | undefined;
    while (!chosenPace) {
      const rawPace = (
        await rl.question('Activity pace (1=chill, 2=normal, 3=lively) [2]: ')
      )
        .trim()
        .toLowerCase();
      if (rawPace === '1' || rawPace === 'chill') {
        chosenPace = 'chill';
      } else if (!rawPace || rawPace === '2' || rawPace === 'normal') {
        chosenPace = 'normal';
      } else if (rawPace === '3' || rawPace === 'lively') {
        chosenPace = 'lively';
      } else {
        console.log('Invalid pace choice. Enter 1, 2, or 3.');
      }
    }

    let chosenDuration: number | undefined;
    while (chosenDuration === undefined) {
      const rawDuration = (
        await rl.question('Duration in minutes (0 = run until Ctrl+C) [0]: ')
      ).trim();
      if (!rawDuration) {
        chosenDuration = defaults.durationMinutes;
        break;
      }
      try {
        chosenDuration = parsePositiveFloat(rawDuration, 'duration');
      } catch (err) {
        console.log((err as Error).message);
      }
    }

    return {
      bots: botsCount,
      canvas: selectedCanvas,
      durationMinutes: chosenDuration,
      pace: chosenPace,
      style: chosenStyle,
    };
  } finally {
    rl.close();
  }
}

function getPaceRange(pace: BotPace): {
  maxBatch: number;
  maxDelayMs: number;
  minBatch: number;
  minDelayMs: number;
} {
  if (pace === 'chill') {
    return { maxBatch: 2, maxDelayMs: 18_000, minBatch: 1, minDelayMs: 8_000 };
  }
  if (pace === 'lively') {
    return { maxBatch: 5, maxDelayMs: 4_500, minBatch: 1, minDelayMs: 1_500 };
  }
  return { maxBatch: 3, maxDelayMs: 9_500, minBatch: 1, minDelayMs: 3_500 };
}

function resolveBotTier(index: number, mode: BotTierMode): boolean {
  if (mode === 'pro') {
    return true;
  }
  if (mode === 'free') {
    return false;
  }
  return index % 4 === 1;
}

function generatePixelsForBot(params: {
  bot: BotWorkerState;
  count: number;
  height: number;
  palette: string[];
  style: BotStyle;
  width: number;
}): PixelPoint[] {
  const useOrganic =
    params.style === 'organic' || (params.style === 'hybrid' && Math.random() < 0.7);
  const pixels: PixelPoint[] = [];
  const seen = new Set<string>();

  if (!useOrganic) {
    let attempts = 0;
    while (pixels.length < params.count && attempts < params.count * 6) {
      attempts += 1;
      const x = randomInt(0, params.width - 1);
      const y = randomInt(0, params.height - 1);
      const key = `${x},${y}`;
      if (seen.has(key)) {
        continue;
      }
      seen.add(key);
      pixels.push({
        color: randomItem(params.palette),
        x,
        y,
      });
    }
    return pixels;
  }

  for (let i = 0; i < params.count; i += 1) {
    if (params.bot.strokeSteps <= 0) {
      params.bot.cx = randomInt(0, params.width - 1);
      params.bot.cy = randomInt(0, params.height - 1);
      params.bot.strokeSteps = randomInt(15, 45);
    }
    if (params.bot.stepsRemaining <= 0) {
      params.bot.strokeColor = randomItem(params.palette);
      params.bot.stepsRemaining = randomInt(6, 20);
    }

    let placed = false;
    for (let attempt = 0; attempt < 8; attempt += 1) {
      const dx = randomInt(-1, 1);
      const dy = randomInt(-1, 1);
      if (dx === 0 && dy === 0 && attempt < 6) {
        continue;
      }
      const nx = Math.max(0, Math.min(params.width - 1, params.bot.cx + dx));
      const ny = Math.max(0, Math.min(params.height - 1, params.bot.cy + dy));
      const key = `${nx},${ny}`;
      if (seen.has(key)) {
        continue;
      }
      seen.add(key);
      params.bot.cx = nx;
      params.bot.cy = ny;
      params.bot.stepsRemaining -= 1;
      params.bot.strokeSteps -= 1;
      pixels.push({
        color: params.bot.strokeColor,
        x: nx,
        y: ny,
      });
      placed = true;
      break;
    }

    if (!placed) {
      const rx = randomInt(0, params.width - 1);
      const ry = randomInt(0, params.height - 1);
      const key = `${rx},${ry}`;
      if (!seen.has(key)) {
        seen.add(key);
        params.bot.cx = rx;
        params.bot.cy = ry;
        pixels.push({
          color: params.bot.strokeColor,
          x: rx,
          y: ry,
        });
      }
    }
  }

  return pixels;
}

async function resolveTargetCanvas(
  canvasArg: string,
  openCanvases: CommunityCanvasInfo[]
): Promise<CommunityCanvasInfo> {
  if (canvasArg.toLowerCase() === 'auto') {
    if (openCanvases.length === 0) {
      throw new Error('No open community ("place") canvases are available.');
    }
    if (openCanvases.length > 1) {
      throw new Error(
        `Multiple open community canvases exist (${openCanvases.length}). Specify one explicitly with --canvas <uuid>.`
      );
    }
    return openCanvases[0];
  }

  if (!UUID_REGEX.test(canvasArg)) {
    throw new Error(`Invalid --canvas UUID "${canvasArg}".`);
  }

  const canvas = await fetchCanvasByUuid(canvasArg);
  if (!canvas) {
    throw new Error(`Canvas "${canvasArg}" was not found.`);
  }
  validateCommunityCanvas(canvas);
  return canvas;
}

async function runBotSwarm(params: {
  botCount: number;
  canvas: CommunityCanvasInfo;
  durationMinutes: number;
  maxPixels: number;
  pace: BotPace;
  sessionSecret: string;
  style: BotStyle;
  tierMode: BotTierMode;
  wsBaseUrl: string;
}): Promise<void> {
  let livePalette = [...params.canvas.palette];
  const paceRange = getPaceRange(params.pace);
  const startedAt = Date.now();
  let totalPixelsAccepted = 0;
  let totalErrors = 0;
  let shuttingDown = false;
  let statusInterval: ReturnType<typeof setInterval> | null = null;
  let durationTimer: ReturnType<typeof setTimeout> | null = null;
  const startupTimers: Array<ReturnType<typeof setTimeout>> = [];
  const bots: BotWorkerState[] = [];

  for (let i = 1; i <= params.botCount; i += 1) {
    const isPro = resolveBotTier(i, params.tierMode);
    bots.push({
      connected: false,
      cx: randomInt(0, params.canvas.width - 1),
      cy: randomInt(0, params.canvas.height - 1),
      heartbeatTimer: null,
      index: i,
      isPro,
      paintTimer: null,
      pendingBatchCount: 0,
      quota: {
        available: isPro ? 15 : 5,
        max: isPro ? 15 : 5,
        nextRechargeMs: 0,
        rechargeSeconds: isPro ? 15 : 45,
      },
      reconnectTimer: null,
      refreshTimer: null,
      socket: null,
      stepsRemaining: randomInt(6, 20),
      strokeColor: randomItem(livePalette),
      strokeSteps: randomInt(15, 45),
      uid: BOT_UID_BASE + i,
    });
  }

  let resolveRunPromise: (() => void) | null = null;
  const runFinished = new Promise<void>((resolve) => {
    resolveRunPromise = resolve;
  });

  function clearBotTimers(bot: BotWorkerState): void {
    if (bot.heartbeatTimer) {
      clearInterval(bot.heartbeatTimer);
      bot.heartbeatTimer = null;
    }
    if (bot.paintTimer) {
      clearTimeout(bot.paintTimer);
      bot.paintTimer = null;
    }
    if (bot.reconnectTimer) {
      clearTimeout(bot.reconnectTimer);
      bot.reconnectTimer = null;
    }
    if (bot.refreshTimer) {
      clearTimeout(bot.refreshTimer);
      bot.refreshTimer = null;
    }
  }

  function totalInFlightPixels(): number {
    let sum = 0;
    for (const bot of bots) {
      sum += bot.pendingBatchCount;
    }
    return sum;
  }

  function connectedCount(): number {
    let count = 0;
    for (const bot of bots) {
      if (bot.connected) {
        count += 1;
      }
    }
    return count;
  }

  async function shutdown(reason: string): Promise<void> {
    if (shuttingDown) {
      return;
    }
    shuttingDown = true;

    for (const t of startupTimers) {
      clearTimeout(t);
    }
    startupTimers.length = 0;

    if (statusInterval) {
      clearInterval(statusInterval);
      statusInterval = null;
    }
    if (durationTimer) {
      clearTimeout(durationTimer);
      durationTimer = null;
    }

    const closePromises: Promise<void>[] = [];
    for (const bot of bots) {
      clearBotTimers(bot);
      bot.connected = false;
      bot.pendingBatchCount = 0;
      const ws = bot.socket;
      bot.socket = null;
      if (ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)) {
        closePromises.push(
          new Promise<void>((resolve) => {
            const timeout = setTimeout(() => {
              try {
                ws.terminate();
              } catch {
              }
              resolve();
            }, 1500);
            ws.once('close', () => {
              clearTimeout(timeout);
              resolve();
            });
            try {
              ws.close(1000, 'Bot mode shutdown');
            } catch {
              clearTimeout(timeout);
              resolve();
            }
          })
        );
      }
    }

    await Promise.race([
      Promise.allSettled(closePromises),
      new Promise<void>((resolve) => setTimeout(resolve, 2000)),
    ]);

    const elapsedSec = Math.max(0, Math.round((Date.now() - startedAt) / 1000));
    console.log(
      `[place-bots] stopped (${reason}) | elapsed=${elapsedSec}s | accepted=${totalPixelsAccepted} | errors=${totalErrors}`
    );

    if (resolveRunPromise) {
      resolveRunPromise();
      resolveRunPromise = null;
    }
  }

  function scheduleNextPaint(bot: BotWorkerState, delayMs: number): void {
    if (shuttingDown) {
      return;
    }
    if (bot.paintTimer) {
      clearTimeout(bot.paintTimer);
    }
    bot.paintTimer = setTimeout(() => {
      bot.paintTimer = null;
      executeBotPaint(bot);
    }, delayMs);
  }

  function executeBotPaint(bot: BotWorkerState): void {
    if (shuttingDown) {
      return;
    }
    const ws = bot.socket;
    if (!ws || ws.readyState !== WebSocket.OPEN) {
      return;
    }
    if (bot.pendingBatchCount > 0) {
      scheduleNextPaint(bot, 1000);
      return;
    }

    if (params.maxPixels > 0) {
      const remainingBudget = params.maxPixels - totalPixelsAccepted - totalInFlightPixels();
      if (remainingBudget <= 0) {
        return;
      }
    }

    if (bot.quota.available <= 0) {
      const waitMs = Math.max(1500, bot.quota.nextRechargeMs + randomInt(400, 2000));
      scheduleNextPaint(bot, waitMs);
      return;
    }

    const tierMax = bot.isPro ? 15 : 5;
    let targetBatch = randomInt(paceRange.minBatch, paceRange.maxBatch);
    targetBatch = Math.min(targetBatch, bot.quota.available, tierMax);

    if (params.maxPixels > 0) {
      const remainingBudget = params.maxPixels - totalPixelsAccepted - totalInFlightPixels();
      targetBatch = Math.min(targetBatch, remainingBudget);
    }

    if (targetBatch <= 0) {
      scheduleNextPaint(bot, 1000);
      return;
    }

    const pixels = generatePixelsForBot({
      bot,
      count: targetBatch,
      height: params.canvas.height,
      palette: livePalette,
      style: params.style,
      width: params.canvas.width,
    });

    if (pixels.length === 0) {
      scheduleNextPaint(bot, randomInt(paceRange.minDelayMs, paceRange.maxDelayMs));
      return;
    }

    bot.pendingBatchCount = pixels.length;
    try {
      ws.send(
        JSON.stringify({
          pixels,
          type: 'place_batch',
        })
      );
    } catch {
      bot.pendingBatchCount = 0;
    }

    const nextDelay = randomInt(paceRange.minDelayMs, paceRange.maxDelayMs);
    scheduleNextPaint(bot, nextDelay);
  }

  function connectBot(bot: BotWorkerState): void {
    if (shuttingDown) {
      return;
    }
    clearBotTimers(bot);

    if (bot.socket) {
      try {
        bot.socket.removeAllListeners();
        bot.socket.terminate();
      } catch {
      }
      bot.socket = null;
    }

    const token = signPlaceToken({
      canvasUuid: params.canvas.uuid,
      isPro: bot.isPro,
      sessionSecret: params.sessionSecret,
      uid: bot.uid,
    });

    const targetUrl = `${params.wsBaseUrl}/ws/${params.canvas.uuid}?token=${encodeURIComponent(token)}`;
    const ws = new WebSocket(targetUrl);
    bot.socket = ws;
    bot.connected = false;
    bot.pendingBatchCount = 0;

    ws.on('open', () => {
      if (shuttingDown || bot.socket !== ws) {
        try {
          ws.close();
        } catch {
        }
        return;
      }
      bot.connected = true;

      bot.heartbeatTimer = setInterval(() => {
        if (!shuttingDown && ws.readyState === WebSocket.OPEN) {
          try {
            ws.send('{"type":"ping"}');
          } catch {
          }
        }
      }, HEARTBEAT_INTERVAL_MS);

      bot.refreshTimer = setTimeout(() => {
        if (!shuttingDown && bot.socket === ws) {
          connectBot(bot);
        }
      }, TOKEN_REFRESH_MS);
    });

    ws.on('message', (rawData) => {
      if (shuttingDown || bot.socket !== ws) {
        return;
      }
      let msg: Record<string, any>;
      try {
        msg = JSON.parse(String(rawData));
      } catch {
        return;
      }

      if (msg.type === 'init') {
        if (msg.isClosed) {
          void shutdown('canvas closed');
          return;
        }
        if (Array.isArray(msg.palette)) {
          const refreshedPalette = normalizePalette(msg.palette);
          if (refreshedPalette.length > 0) {
            livePalette = refreshedPalette;
          }
        }
        if (msg.quota && typeof msg.quota === 'object') {
          bot.quota = {
            available: Number(msg.quota.available) || 0,
            max: Number(msg.quota.max) || (bot.isPro ? 15 : 5),
            nextRechargeMs: Number(msg.quota.nextRechargeMs) || 0,
            rechargeSeconds: Number(msg.quota.rechargeSeconds) || (bot.isPro ? 15 : 45),
          };
        }
        if (!bot.paintTimer) {
          scheduleNextPaint(bot, randomInt(250, 1200));
        }
        return;
      }

      if (msg.type === 'quota' && msg.quota && typeof msg.quota === 'object') {
        bot.quota = {
          available: Number(msg.quota.available) || 0,
          max: Number(msg.quota.max) || (bot.isPro ? 15 : 5),
          nextRechargeMs: Number(msg.quota.nextRechargeMs) || 0,
          rechargeSeconds: Number(msg.quota.rechargeSeconds) || (bot.isPro ? 15 : 45),
        };
        return;
      }

      if (msg.type === 'place_ack') {
        bot.pendingBatchCount = 0;
        const accepted = Number(msg.count) || 0;
        totalPixelsAccepted += accepted;
        if (params.maxPixels > 0 && totalPixelsAccepted >= params.maxPixels) {
          void shutdown(`max pixels reached (${totalPixelsAccepted}/${params.maxPixels})`);
        }
        return;
      }

      if (msg.type === 'error') {
        bot.pendingBatchCount = 0;
        const code = String(msg.code || 'UNKNOWN');
        if (code === 'CANVAS_CLOSED' || code === 'CANVAS_UNAVAILABLE') {
          void shutdown(`canvas unavailable (${code})`);
          return;
        }
        if (code === 'SESSION_EXPIRED' || code === 'SESSION_REVOKED') {
          connectBot(bot);
          return;
        }
        if (code === 'INSUFFICIENT_CHARGES') {
          const waitMs = Math.max(1500, bot.quota.nextRechargeMs + randomInt(400, 2000));
          scheduleNextPaint(bot, waitMs);
          return;
        }
        totalErrors += 1;
        console.warn(`[place-bots] bot-${bot.index} error (${code}): ${String(msg.message || '')}`);
      }
    });

    ws.on('error', (err) => {
      if (shuttingDown || bot.socket !== ws) {
        return;
      }
      totalErrors += 1;
      console.warn(`[place-bots] bot-${bot.index} socket error: ${err.message}`);
    });

    ws.on('close', () => {
      if (bot.socket !== ws) {
        return;
      }
      clearBotTimers(bot);
      bot.connected = false;
      bot.pendingBatchCount = 0;
      bot.socket = null;
      if (!shuttingDown) {
        const retryMs = randomInt(1000, 5000);
        bot.reconnectTimer = setTimeout(() => {
          bot.reconnectTimer = null;
          connectBot(bot);
        }, retryMs);
      }
    });
  }

  const onSigInt = (): void => {
    void shutdown('SIGINT');
  };
  const onSigTerm = (): void => {
    void shutdown('SIGTERM');
  };
  process.on('SIGINT', onSigInt);
  process.on('SIGTERM', onSigTerm);

  console.log(
    `[place-bots] starting ${params.botCount} bots on "${params.canvas.name}" (${params.canvas.uuid}) | ${params.canvas.width}x${params.canvas.height} | palette=${livePalette.length} colors | style=${params.style} | pace=${params.pace} | tier=${params.tierMode} | ws=${params.wsBaseUrl}`
  );

  const stepDelayMs = Math.min(Math.max(150, Math.floor(15_000 / Math.max(1, params.botCount))), 450);
  for (let idx = 0; idx < bots.length; idx += 1) {
    const bot = bots[idx];
    const delay = idx === 0 ? 0 : idx * stepDelayMs + randomInt(0, 120);
    const timer = setTimeout(() => {
      connectBot(bot);
    }, delay);
    startupTimers.push(timer);
  }

  statusInterval = setInterval(() => {
    if (shuttingDown) {
      return;
    }
    const elapsedSec = Math.max(0, Math.round((Date.now() - startedAt) / 1000));
    console.log(
      `[place-bots] elapsed=${elapsedSec}s connected=${connectedCount()}/${params.botCount} accepted=${totalPixelsAccepted} errors=${totalErrors}`
    );
  }, STATUS_INTERVAL_MS);

  if (params.durationMinutes > 0) {
    durationTimer = setTimeout(() => {
      void shutdown(`duration elapsed (${params.durationMinutes}m)`);
    }, Math.round(params.durationMinutes * 60_000));
  }

  try {
    await runFinished;
  } finally {
    process.off('SIGINT', onSigInt);
    process.off('SIGTERM', onSigTerm);
  }
}

async function main(): Promise<void> {
  loadEnvIfPresent();

  const options = parseCliArgs(process.argv.slice(2));
  if (options.help) {
    printUsage();
    return;
  }

  const openCanvases = await listOpenPlaceCanvases();

  if (options.list) {
    if (options.json) {
      console.log(JSON.stringify(openCanvases, null, 2));
    } else {
      printCanvasList(openCanvases);
    }
    return;
  }

  const sessionSecret = (process.env.SESSION_SECRET || '').trim();
  if (!sessionSecret) {
    throw new Error('Missing SESSION_SECRET in environment.');
  }

  const wsBaseUrl = resolveWsBaseUrl(options.wsUrl);
  const hasFullNonInteractive = options.canvas !== undefined && options.bots !== undefined;

  if (hasFullNonInteractive) {
    const targetCanvas = await resolveTargetCanvas(options.canvas!, openCanvases);
    await runBotSwarm({
      botCount: options.bots!,
      canvas: targetCanvas,
      durationMinutes: options.durationMinutes,
      maxPixels: options.maxPixels,
      pace: options.pace,
      sessionSecret,
      style: options.style,
      tierMode: options.tier,
      wsBaseUrl,
    });
    return;
  }

  if (!process.stdin.isTTY) {
    throw new Error(
      'Non-interactive terminal detected. Provide --canvas <uuid|auto> and --bots <count>, or run with --list / --help.'
    );
  }

  if (options.canvas !== undefined && options.bots === undefined) {
    const preselectedCanvas = await resolveTargetCanvas(options.canvas, openCanvases);
    const interactive = await promptInteractiveConfig([preselectedCanvas], options);
    await runBotSwarm({
      botCount: interactive.bots,
      canvas: interactive.canvas,
      durationMinutes: interactive.durationMinutes,
      maxPixels: options.maxPixels,
      pace: interactive.pace,
      sessionSecret,
      style: interactive.style,
      tierMode: options.tier,
      wsBaseUrl,
    });
    return;
  }

  const interactive = await promptInteractiveConfig(openCanvases, options);
  await runBotSwarm({
    botCount: interactive.bots,
    canvas: interactive.canvas,
    durationMinutes: interactive.durationMinutes,
    maxPixels: options.maxPixels,
    pace: interactive.pace,
    sessionSecret,
    style: interactive.style,
    tierMode: options.tier,
    wsBaseUrl,
  });
}

main().catch((err) => {
  console.error(`[place-bots] ${(err as Error).message}`);
  process.exit(1);
});

export {
  fetchCanvasByUuid,
  generatePixelsForBot,
  listOpenPlaceCanvases,
  parseCliArgs,
  signPlaceToken,
  validateCommunityCanvas
};
