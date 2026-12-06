import { appPool } from '../config/database.config.js';
import type { CanvasPixel, CanvasPlacementRect } from '../types/canvas.types.js';
import { config } from '../config/env.config.js';
import crypto from 'crypto';
import { encodeRgbPng, parseHexColorToRgb } from '../utils/png.util.js';
import { getRedisClient, isRedisReady } from '../config/redis.config.js';
import { logger } from '../utils/logger.js';
import type { RowDataPacket } from 'mysql2';

type ModerationScope = 'metadata_edit' | 'placement' | 'secret_pixel';
type ModerationDecision = 'approved' | 'error' | 'rejected';

interface ModerationVerdict {
  cached: boolean;
  category: string;
  confidence: number;
  contentHash: string;
  decision: ModerationDecision;
  reasonCode: string;
}

interface ModerationContext {
  authorName?: string | null;
  canvasId: number | null;
  ipAddress: string;
  linkUrl: string | null;
  scope: ModerationScope;
  title: string | null;
  userId: number;
}

const APPROVED_CACHE_TTL_SECONDS = 7 * 24 * 60 * 60;
const COOLDOWN_FIRST_WAVE_SECONDS = 15 * 60;
const COOLDOWN_REPEAT_WAVE_SECONDS = 60 * 60;
const MAX_MODERATION_IMAGE_DIM = 256;
const REJECTED_CACHE_TTL_SECONDS = 30 * 24 * 60 * 60;
const STRIKE_WINDOW_SECONDS = 30 * 60;

const memoryCounters = new Map<string, { count: number; expiresAt: number }>();

const BLOCKED_URL_PROTOCOL_REGEX = /^(javascript|data|vbscript|file):/i;
const RAW_IPV4_HOST_REGEX = /^\d{1,3}(\.\d{1,3}){3}$/;
const LOCAL_BLOCKED_TERM_REGEX = /\b(porn|porno|xxx|nsfw|onlyfans|hentai|nazi|swastika|esvastica|cocaine|cocaina|meth|heroin|csam|child\s*porn|cp\s*links)\b/i;

class ContentModerationError extends Error {
  public readonly category?: string;
  public readonly code: string;
  public readonly statusCode: number;

  constructor(message: string, code: string, statusCode = 422, category?: string) {
    super(message);
    this.name = 'ContentModerationError';
    this.code = code;
    this.statusCode = statusCode;
    this.category = category;
  }
}

function getUtcDateKey(): string {
  return new Date().toISOString().slice(0, 10);
}

function hashIpAddress(ip: string): string {
  return crypto.createHash('sha256').update(ip.trim() || '127.0.0.1').digest('hex').slice(0, 24);
}

async function incrementCounterWithTtl(key: string, ttlSeconds: number): Promise<number> {
  if (isRedisReady()) {
    try {
      const redis = getRedisClient();
      const count = await redis.incr(key);
      if (count === 1) {
        await redis.expire(key, ttlSeconds);
      }
      return count;
    } catch {}
  }

  const now = Date.now();
  const existing = memoryCounters.get(key);
  if (!existing || existing.expiresAt <= now) {
    memoryCounters.set(key, { count: 1, expiresAt: now + ttlSeconds * 1000 });
    return 1;
  }
  existing.count += 1;
  return existing.count;
}

async function getStringKey(key: string): Promise<string | null> {
  if (isRedisReady()) {
    try {
      const redis = getRedisClient();
      return await redis.get(key);
    } catch {}
  }

  const existing = memoryCounters.get(key);
  if (!existing || existing.expiresAt <= Date.now()) {
    return null;
  }
  return String(existing.count);
}

async function setStringKey(key: string, value: string, ttlSeconds: number): Promise<void> {
  if (isRedisReady()) {
    try {
      const redis = getRedisClient();
      await redis.set(key, value, 'EX', ttlSeconds);
      return;
    } catch {}
  }

  memoryCounters.set(key, {
    count: Number.parseInt(value, 10) || 1,
    expiresAt: Date.now() + ttlSeconds * 1000,
  });
}

async function enforceUserAndIpRateLimits(userId: number, ipAddress: string): Promise<void> {
  const cooldownActive = await getStringKey(`mod:cooldown:user:${userId}`);
  if (cooldownActive) {
    throw new ContentModerationError(
      'Too many rejected or abandoned verification attempts. Please wait a few minutes before trying again.',
      'MODERATION_COOLDOWN',
      429
    );
  }

  const dateKey = getUtcDateKey();
  const ipHash = hashIpAddress(ipAddress);

  const [userMinCount, userDayCount, ipHourCount] = await Promise.all([
    incrementCounterWithTtl(`mod:rl:user:min:${userId}`, 60),
    incrementCounterWithTtl(`mod:rl:user:day:${userId}:${dateKey}`, 86400),
    incrementCounterWithTtl(`mod:rl:ip:hr:${ipHash}`, 3600),
  ]);

  if (
    userMinCount > config.moderation.userMinuteLimit ||
    userDayCount > config.moderation.userDailyLimit ||
    ipHourCount > config.moderation.ipHourlyLimit
  ) {
    throw new ContentModerationError(
      'Too many verification attempts in a short period. Please try again later.',
      'MODERATION_RATE_LIMITED',
      429
    );
  }
}

async function recordModerationRejectionStrike(userId: number): Promise<void> {
  const strikes = await incrementCounterWithTtl(`mod:strikes:reject:${userId}`, STRIKE_WINDOW_SECONDS);
  if (strikes >= 3) {
    const escalationKey = `mod:strikes:escalate:${userId}`;
    const escalationCount = await incrementCounterWithTtl(escalationKey, 24 * 60 * 60);
    const cooldownSeconds = escalationCount > 1 ? COOLDOWN_REPEAT_WAVE_SECONDS : COOLDOWN_FIRST_WAVE_SECONDS;
    await setStringKey(`mod:cooldown:user:${userId}`, '1', cooldownSeconds);
  }
}

async function recordAbandonedCheckoutStrike(userId: number): Promise<void> {
  const strikes = await incrementCounterWithTtl(`mod:strikes:abandon:${userId}`, STRIKE_WINDOW_SECONDS);
  if (strikes >= 4) {
    await setStringKey(`mod:cooldown:user:${userId}`, '1', COOLDOWN_FIRST_WAVE_SECONDS);
  }
}

function buildModeratedPlacementPng(pixels: CanvasPixel[], rect: CanvasPlacementRect): Buffer {
  const srcW = Math.max(1, Math.floor(rect.width));
  const srcH = Math.max(1, Math.floor(rect.height));
  const maxSrcDim = Math.max(srcW, srcH);

  let outW = srcW;
  let outH = srcH;

  if (maxSrcDim > MAX_MODERATION_IMAGE_DIM) {
    const ratio = MAX_MODERATION_IMAGE_DIM / maxSrcDim;
    outW = Math.max(1, Math.round(srcW * ratio));
    outH = Math.max(1, Math.round(srcH * ratio));
  } else {
    const integerScale = Math.max(1, Math.min(24, Math.floor(MAX_MODERATION_IMAGE_DIM / maxSrcDim)));
    outW = srcW * integerScale;
    outH = srcH * integerScale;
  }

  const srcRgb = new Uint8Array(srcW * srcH * 3);
  srcRgb.fill(255);

  for (const px of pixels) {
    const lx = px.x - rect.x;
    const ly = px.y - rect.y;
    if (lx < 0 || lx >= srcW || ly < 0 || ly >= srcH) {
      continue;
    }
    const [r, g, b] = parseHexColorToRgb(px.color);
    const offset = (ly * srcW + lx) * 3;
    srcRgb[offset] = r;
    srcRgb[offset + 1] = g;
    srcRgb[offset + 2] = b;
  }

  if (outW === srcW && outH === srcH) {
    return encodeRgbPng(srcW, srcH, srcRgb);
  }

  const outRgb = new Uint8Array(outW * outH * 3);
  for (let y = 0; y < outH; y += 1) {
    const sy = Math.min(srcH - 1, Math.floor((y * srcH) / outH));
    for (let x = 0; x < outW; x += 1) {
      const sx = Math.min(srcW - 1, Math.floor((x * srcW) / outW));
      const srcOffset = (sy * srcW + sx) * 3;
      const dstOffset = (y * outW + x) * 3;
      outRgb[dstOffset] = srcRgb[srcOffset];
      outRgb[dstOffset + 1] = srcRgb[srcOffset + 1];
      outRgb[dstOffset + 2] = srcRgb[srcOffset + 2];
    }
  }

  return encodeRgbPng(outW, outH, outRgb);
}

function computeModerationHash(params: {
  authorName?: string | null;
  linkUrl: string | null;
  pixels?: CanvasPixel[];
  rect?: CanvasPlacementRect;
  scope: ModerationScope;
  title: string | null;
}): string {
  const hasher = crypto.createHash('sha256');
  hasher.update(`scope:${params.scope}\n`);
  hasher.update(`author:${(params.authorName || '').trim()}\n`);
  hasher.update(`title:${(params.title || '').trim()}\n`);
  hasher.update(`link:${(params.linkUrl || '').trim()}\n`);

  if (params.pixels && params.rect) {
    hasher.update(`dim:${params.rect.width}x${params.rect.height}\n`);
    const canonical = params.pixels
      .map((px) => `${px.x - params.rect!.x},${px.y - params.rect!.y}:${px.color.toUpperCase()}`)
      .sort()
      .join(';');
    hasher.update(canonical);
  }

  return hasher.digest('hex');
}

function checkLocalBlocklist(title: string | null, linkUrl: string | null, authorName?: string | null): { category: string; reasonCode: string } | null {
  const titleText = (title || '').trim();
  const linkText = (linkUrl || '').trim();
  const authorText = (authorName || '').trim();

  if (linkText) {
    if (BLOCKED_URL_PROTOCOL_REGEX.test(linkText)) {
      return { category: 'scam_phishing', reasonCode: 'BLOCKED_URL_PROTOCOL' };
    }
    try {
      const parsed = new URL(linkText);
      if (RAW_IPV4_HOST_REGEX.test(parsed.hostname)) {
        return { category: 'scam_phishing', reasonCode: 'RAW_IP_URL_DISALLOWED' };
      }
    } catch {}
  }

  if (LOCAL_BLOCKED_TERM_REGEX.test(titleText) || LOCAL_BLOCKED_TERM_REGEX.test(linkText) || LOCAL_BLOCKED_TERM_REGEX.test(authorText)) {
    return { category: 'illegal', reasonCode: 'LOCAL_TERM_BLOCKLIST' };
  }

  return null;
}

async function logModerationDecision(params: {
  category: string;
  confidence: number;
  contentHash: string;
  context: ModerationContext;
  decision: ModerationDecision;
  modelName: string | null;
  reasonCode: string;
}): Promise<void> {
  try {
    await appPool.execute(
      `INSERT INTO moderation_logs
       (user_id, canvas_id, content_hash, scope, decision, category, confidence, reason_code, title_snapshot, link_url_snapshot, ip_address, model_name)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        params.context.userId,
        params.context.canvasId,
        params.contentHash,
        params.context.scope,
        params.decision,
        params.category,
        Number(params.confidence.toFixed(3)),
        params.reasonCode.slice(0, 64),
        params.context.title ? params.context.title.slice(0, 120) : null,
        params.context.linkUrl ? params.context.linkUrl.slice(0, 512) : null,
        params.context.ipAddress ? params.context.ipAddress.slice(0, 64) : null,
        params.modelName ? params.modelName.slice(0, 64) : null,
      ]
    );
  } catch (err) {
    logger.app.error('[Moderation] Failed to write moderation log entry:', err);
  }
}

async function getCachedModerationVerdict(contentHash: string): Promise<ModerationVerdict | null> {
  const redisKey = `mod:cache:${contentHash}`;
  if (isRedisReady()) {
    try {
      const redis = getRedisClient();
      const raw = await redis.get(redisKey);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && (parsed.decision === 'approved' || parsed.decision === 'rejected')) {
          return {
            cached: true,
            category: String(parsed.category || 'none'),
            confidence: Number(parsed.confidence || 0),
            contentHash,
            decision: parsed.decision,
            reasonCode: String(parsed.reasonCode || 'CACHE_HIT'),
          };
        }
      }
    } catch {}
  }

  try {
    const [rows] = await appPool.execute<RowDataPacket[]>(
      `SELECT decision, category, confidence, reason_code
       FROM moderation_logs
       WHERE content_hash = ? AND decision IN ('approved', 'rejected')
       ORDER BY created_at DESC, id DESC
       LIMIT 1`,
      [contentHash]
    );

    if (rows.length > 0) {
      const row = rows[0];
      const decision = String(row.decision) as ModerationDecision;
      const category = String(row.category || 'none');
      const confidence = Number(row.confidence || 0);
      const reasonCode = String(row.reason_code || 'DB_CACHE_HIT');

      if (isRedisReady()) {
        try {
          const ttl = decision === 'rejected' ? REJECTED_CACHE_TTL_SECONDS : APPROVED_CACHE_TTL_SECONDS;
          await getRedisClient().set(
            redisKey,
            JSON.stringify({ category, confidence, decision, reasonCode }),
            'EX',
            ttl
          );
        } catch {}
      }

      return {
        cached: true,
        category,
        confidence,
        contentHash,
        decision,
        reasonCode,
      };
    }
  } catch {}

  return null;
}

async function cacheModerationVerdict(verdict: ModerationVerdict): Promise<void> {
  if (verdict.decision !== 'approved' && verdict.decision !== 'rejected') {
    return;
  }
  if (!isRedisReady()) {
    return;
  }
  try {
    const ttl = verdict.decision === 'rejected' ? REJECTED_CACHE_TTL_SECONDS : APPROVED_CACHE_TTL_SECONDS;
    await getRedisClient().set(
      `mod:cache:${verdict.contentHash}`,
      JSON.stringify({
        category: verdict.category,
        confidence: verdict.confidence,
        decision: verdict.decision,
        reasonCode: verdict.reasonCode,
      }),
      'EX',
      ttl
    );
  } catch {}
}

async function enforceDailyGlobalCircuitBreaker(): Promise<void> {
  const dateKey = getUtcDateKey();
  const count = await incrementCounterWithTtl(`mod:global:day:${dateKey}`, 86400);
  if (count > config.moderation.dailyMaxCalls) {
    logger.app.warn(`[Moderation] Daily global call cap reached (${count}/${config.moderation.dailyMaxCalls}). Failing closed.`);
    throw new ContentModerationError(
      'Content verification service has reached its daily safety limit. Please try again later.',
      'MODERATION_UNAVAILABLE',
      503
    );
  }
}

async function callGeminiModeration(params: {
  contentHash: string;
  context: ModerationContext;
  pngBuffer?: Buffer;
}): Promise<ModerationVerdict> {
  const apiKey = config.moderation.geminiApiKey;
  const model = config.moderation.geminiModel;

  if (!apiKey || !model) {
    logger.app.warn('[Moderation] Gemini API key or model not configured; failing closed.');
    await logModerationDecision({
      category: 'none',
      confidence: 0,
      contentHash: params.contentHash,
      context: params.context,
      decision: 'error',
      modelName: model || null,
      reasonCode: 'NOT_CONFIGURED',
    });
    throw new ContentModerationError(
      'Content verification service is temporarily unavailable. Payment has not been processed.',
      'MODERATION_UNAVAILABLE',
      503
    );
  }

  await enforceDailyGlobalCircuitBreaker();

  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;

  const instructionText = params.context.scope === 'secret_pixel'
    ? [
        'You are a strict trust-and-safety content moderator for SpriteBoard, a public interactive secret pixel canvas where users attach messages and optional author names to pixels.',
        'Evaluate the submitted message and optional author name strictly for offensive or illegal content.',
        'Reject content containing ANY of: explicit sexual content or profanity/NSFW (sexual), hate speech, slurs, discrimination or Nazi/extremist references (hate_symbol), threats or severe violence (violence), illegal drugs, weapons trafficking or CSAM (illegal), insults, bullying, harassment or doxxing (harassment), or phishing/scam/spam links or lures (scam_phishing).',
        'Approve clean personal notes, harmless humor, dedications, signatures, inspirational quotes, and benign public messages.',
        `Metadata JSON: ${JSON.stringify({ authorName: params.context.authorName || '', message: params.context.title || '', scope: params.context.scope })}`,
      ].join('\n')
    : [
        'You are a strict trust-and-safety content moderator for SpriteBoard, a public brand-logo pixel canvas marketplace.',
        'Evaluate the submitted brand/logo image (if attached), title/slogan, and website URL together.',
        'Reject content containing ANY of: explicit sexual content or nudity (sexual), hate symbols, Nazi/extremist iconography or slurs (hate_symbol), severe violence or gore (violence), illegal drugs, weapons trafficking or CSAM (illegal), severe harassment/doxxing (harassment), or obvious phishing/scam/malware lures in embedded text, title, or URL (scam_phishing).',
        'Approve legitimate business logos, creative icons, benign pixel art, empty/clean optional metadata, and standard commercial URLs.',
        `Metadata JSON: ${JSON.stringify({ linkUrl: params.context.linkUrl || '', scope: params.context.scope, title: params.context.title || '' })}`,
      ].join('\n');

  const parts: Array<Record<string, unknown>> = [{ text: instructionText }];
  if (params.pngBuffer && params.pngBuffer.length > 0) {
    parts.push({
      inlineData: {
        data: params.pngBuffer.toString('base64'),
        mimeType: 'image/png',
      },
    });
  }

  const requestBody = {
    contents: [{ parts, role: 'user' }],
    generationConfig: {
      maxOutputTokens: 128,
      responseMimeType: 'application/json',
      responseSchema: {
        properties: {
          category: {
            enum: ['none', 'sexual', 'hate_symbol', 'violence', 'illegal', 'harassment', 'scam_phishing'],
            type: 'STRING',
          },
          confidence: {
            type: 'NUMBER',
          },
          decision: {
            enum: ['approve', 'reject'],
            type: 'STRING',
          },
          reasonCode: {
            type: 'STRING',
          },
        },
        required: ['decision', 'category', 'confidence', 'reasonCode'],
        type: 'OBJECT',
      },
      temperature: 0,
      thinkingConfig: {
        thinkingLevel: 'minimal',
      },
    },
  };

  const controller = new AbortController();
  const timeoutHandle = setTimeout(() => controller.abort(), config.moderation.timeoutMs);

  let response: Response;
  let responseJson: any;

  try {
    response = await fetch(endpoint, {
      body: JSON.stringify(requestBody),
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': apiKey,
      },
      method: 'POST',
      signal: controller.signal,
    });
    clearTimeout(timeoutHandle);
  } catch (err: any) {
    clearTimeout(timeoutHandle);
    const reason = err?.name === 'AbortError' ? 'GEMINI_TIMEOUT' : 'GEMINI_NETWORK_ERROR';
    logger.app.error(`[Moderation] Gemini request failed (${reason}):`, err);
    await logModerationDecision({
      category: 'none',
      confidence: 0,
      contentHash: params.contentHash,
      context: params.context,
      decision: 'error',
      modelName: model,
      reasonCode: reason,
    });
    throw new ContentModerationError(
      'Content verification service is temporarily unavailable. Please try again later.',
      'MODERATION_UNAVAILABLE',
      503
    );
  }

  try {
    responseJson = await response.json();
  } catch {
    responseJson = null;
  }

  if (!response.ok) {
    const apiErrCode = `GEMINI_HTTP_${response.status}`;
    logger.app.error(`[Moderation] Gemini returned HTTP ${response.status}`, {
      apiError: responseJson?.error?.message || 'Unknown Gemini error',
    });
    await logModerationDecision({
      category: 'none',
      confidence: 0,
      contentHash: params.contentHash,
      context: params.context,
      decision: 'error',
      modelName: model,
      reasonCode: apiErrCode,
    });
    throw new ContentModerationError(
      'Content verification service is temporarily unavailable. Please try again later.',
      'MODERATION_UNAVAILABLE',
      503
    );
  }

  const blockReason = responseJson?.promptFeedback?.blockReason;
  const candidate = Array.isArray(responseJson?.candidates) ? responseJson.candidates[0] : null;
  const finishReason = candidate?.finishReason;

  if (blockReason || finishReason === 'SAFETY' || finishReason === 'PROHIBITED_CONTENT') {
    const verdict: ModerationVerdict = {
      cached: false,
      category: 'sexual',
      confidence: 1,
      contentHash: params.contentHash,
      decision: 'rejected',
      reasonCode: String(blockReason || finishReason || 'SAFETY_BLOCKED'),
    };
    await Promise.all([
      cacheModerationVerdict(verdict),
      logModerationDecision({
        category: verdict.category,
        confidence: verdict.confidence,
        contentHash: verdict.contentHash,
        context: params.context,
        decision: verdict.decision,
        modelName: model,
        reasonCode: verdict.reasonCode,
      }),
    ]);
    return verdict;
  }

  const rawText = candidate?.content?.parts?.[0]?.text;
  if (typeof rawText !== 'string' || !rawText.trim()) {
    await logModerationDecision({
      category: 'none',
      confidence: 0,
      contentHash: params.contentHash,
      context: params.context,
      decision: 'error',
      modelName: model,
      reasonCode: 'EMPTY_AI_RESPONSE',
    });
    throw new ContentModerationError(
      'Content verification returned an invalid response. Please try again.',
      'MODERATION_UNAVAILABLE',
      503
    );
  }

  let parsedOutput: any;
  try {
    parsedOutput = JSON.parse(rawText);
  } catch {
    await logModerationDecision({
      category: 'none',
      confidence: 0,
      contentHash: params.contentHash,
      context: params.context,
      decision: 'error',
      modelName: model,
      reasonCode: 'MALFORMED_AI_JSON',
    });
    throw new ContentModerationError(
      'Content verification returned an unreadable response. Please try again.',
      'MODERATION_UNAVAILABLE',
      503
    );
  }

  if (parsedOutput?.decision !== 'approve' && parsedOutput?.decision !== 'reject') {
    await logModerationDecision({
      category: 'none',
      confidence: 0,
      contentHash: params.contentHash,
      context: params.context,
      decision: 'error',
      modelName: model,
      reasonCode: 'INVALID_DECISION_VALUE',
    });
    throw new ContentModerationError(
      'Content verification returned an invalid decision. Please try again.',
      'MODERATION_UNAVAILABLE',
      503
    );
  }

  const decision: ModerationDecision = parsedOutput.decision === 'approve' ? 'approved' : 'rejected';
  const category = String(parsedOutput.category || (decision === 'approved' ? 'none' : 'illegal'));
  const confidence = Math.max(0, Math.min(1, Number(parsedOutput.confidence) || 0));
  const reasonCode = String(parsedOutput.reasonCode || (decision === 'approved' ? 'APPROVED' : 'POLICY_REJECTED')).slice(0, 64);

  const verdict: ModerationVerdict = {
    cached: false,
    category,
    confidence,
    contentHash: params.contentHash,
    decision,
    reasonCode,
  };

  await Promise.all([
    cacheModerationVerdict(verdict),
    logModerationDecision({
      category,
      confidence,
      contentHash: params.contentHash,
      context: params.context,
      decision,
      modelName: model,
      reasonCode,
    }),
  ]);

  return verdict;
}

async function runModerationPipeline(params: {
  contentHash: string;
  context: ModerationContext;
  pngBuffer?: Buffer;
}): Promise<void> {
  await enforceUserAndIpRateLimits(params.context.userId, params.context.ipAddress);

  const localViolation = checkLocalBlocklist(params.context.title, params.context.linkUrl, params.context.authorName);
  if (localViolation) {
    const verdict: ModerationVerdict = {
      cached: false,
      category: localViolation.category,
      confidence: 1,
      contentHash: params.contentHash,
      decision: 'rejected',
      reasonCode: localViolation.reasonCode,
    };
    await Promise.all([
      recordModerationRejectionStrike(params.context.userId),
      cacheModerationVerdict(verdict),
      logModerationDecision({
        category: verdict.category,
        confidence: verdict.confidence,
        contentHash: verdict.contentHash,
        context: params.context,
        decision: 'rejected',
        modelName: 'local-blocklist',
        reasonCode: verdict.reasonCode,
      }),
    ]);
    throw new ContentModerationError(
      'Your design, title, or website URL violates our content policies.',
      'CONTENT_POLICY_VIOLATION',
      422,
      verdict.category
    );
  }

  const cachedVerdict = await getCachedModerationVerdict(params.contentHash);
  if (cachedVerdict) {
    if (cachedVerdict.decision === 'rejected') {
      await Promise.all([
        recordModerationRejectionStrike(params.context.userId),
        logModerationDecision({
          category: cachedVerdict.category,
          confidence: cachedVerdict.confidence,
          contentHash: cachedVerdict.contentHash,
          context: params.context,
          decision: 'rejected',
          modelName: 'cache',
          reasonCode: `CACHE_${cachedVerdict.reasonCode}`.slice(0, 64),
        }),
      ]);
      throw new ContentModerationError(
        'Your design, title, or website URL violates our content policies.',
        'CONTENT_POLICY_VIOLATION',
        422,
        cachedVerdict.category
      );
    }
    return;
  }

  const verdict = await callGeminiModeration({
    contentHash: params.contentHash,
    context: params.context,
    pngBuffer: params.pngBuffer,
  });

  if (verdict.decision === 'rejected') {
    await recordModerationRejectionStrike(params.context.userId);
    throw new ContentModerationError(
      'Your design, title, or website URL violates our content policies.',
      'CONTENT_POLICY_VIOLATION',
      422,
      verdict.category
    );
  }
}

async function moderateCanvasPlacement(params: {
  canvasId: number;
  ipAddress: string;
  linkUrl: string | null;
  pixels: CanvasPixel[];
  rect: CanvasPlacementRect;
  title: string | null;
  userId: number;
}): Promise<void> {
  const pngBuffer = buildModeratedPlacementPng(params.pixels, params.rect);
  const contentHash = computeModerationHash({
    linkUrl: params.linkUrl,
    pixels: params.pixels,
    rect: params.rect,
    scope: 'placement',
    title: params.title,
  });

  await runModerationPipeline({
    contentHash,
    context: {
      canvasId: params.canvasId,
      ipAddress: params.ipAddress,
      linkUrl: params.linkUrl,
      scope: 'placement',
      title: params.title,
      userId: params.userId,
    },
    pngBuffer,
  });
}

async function moderateDesignMetadata(params: {
  canvasId: number;
  ipAddress: string;
  linkUrl: string | null;
  title: string | null;
  userId: number;
}): Promise<void> {
  if (!params.title && !params.linkUrl) {
    return;
  }

  const contentHash = computeModerationHash({
    linkUrl: params.linkUrl,
    scope: 'metadata_edit',
    title: params.title,
  });

  await runModerationPipeline({
    contentHash,
    context: {
      canvasId: params.canvasId,
      ipAddress: params.ipAddress,
      linkUrl: params.linkUrl,
      scope: 'metadata_edit',
      title: params.title,
      userId: params.userId,
    },
  });
}

async function moderateSecretPixelText(params: {
  authorName: string | null;
  canvasId: number;
  ipAddress: string;
  message: string;
  userId: number;
}): Promise<void> {
  const contentHash = computeModerationHash({
    authorName: params.authorName,
    linkUrl: null,
    scope: 'secret_pixel',
    title: params.message,
  });

  await runModerationPipeline({
    contentHash,
    context: {
      authorName: params.authorName,
      canvasId: params.canvasId,
      ipAddress: params.ipAddress,
      linkUrl: null,
      scope: 'secret_pixel',
      title: params.message,
      userId: params.userId,
    },
  });
}

export {
  ContentModerationError,
  moderateCanvasPlacement,
  moderateDesignMetadata,
  moderateSecretPixelText,
  recordAbandonedCheckoutStrike
};

export type {
  ModerationDecision,
  ModerationScope,
  ModerationVerdict
};
