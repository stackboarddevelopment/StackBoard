import { appPool } from '../config/database.config.js';
import { asyncHandler } from '../middlewares/async.middleware.js';
import { deleteFromS3, sanitizeAndUploadToS3 } from '../services/s3.service.js';
import { FileSanitizationError } from '../utils/sanitizer.util.js';
import {
  getToolLimitsForPlan,
  isValidToolKey,
  ToolKey,
  ToolPlanLimits,
  ToolPlanTier,
} from '../config/tool-limits.config.js';
import { getValidatedCurrentUser, requireAuth } from '../middlewares/auth.middleware.js';
import { logger } from '../utils/logger.js';
import multer from 'multer';
import type { NextFunction, Request, Response } from 'express';
import { Router } from 'express';
import type { ResultSetHeader, RowDataPacket } from 'mysql2';

const router = Router();

const MAX_AUDIO_SIZE_BYTES = 2 * 1024 * 1024;
const ALLOWED_AUDIO_MIMES = [
  'audio/mpeg',
  'audio/wav',
  'audio/ogg',
  'audio/mp4',
  'audio/webm',
];

const audioUpload = multer({
  limits: {
    fileSize: MAX_AUDIO_SIZE_BYTES,
    files: 1,
  },
  storage: multer.memoryStorage(),
});

function handleAudioUploadMiddleware(req: Request, res: Response, next: NextFunction): void {
  audioUpload.single('audio')(req, res, (err: unknown) => {
    if (err instanceof multer.MulterError) {
      if (err.code === 'LIMIT_FILE_SIZE') {
        res.status(400).json({ code: 'SOUND_TOO_LARGE', error: 'Audio file exceeds the 2 MB limit.', ok: false });
        return;
      }
      res.status(400).json({ code: 'INVALID_UPLOAD', error: 'Invalid audio file upload.', ok: false });
      return;
    }
    if (err) {
      res.status(400).json({ code: 'INVALID_UPLOAD', error: 'Invalid audio file upload.', ok: false });
      return;
    }
    next();
  });
}

async function resolveUserPlanTier(userId: number): Promise<ToolPlanTier> {
  try {
    const [rows] = await appPool.execute<RowDataPacket[]>(
      'SELECT subscription_tier, subscription_status FROM user_app_profiles WHERE user_id = ? LIMIT 1',
      [userId]
    );
    const profile = rows[0];
    if (profile && profile.subscription_tier === 'pro' && profile.subscription_status === 'active') {
      return 'pro';
    }
  } catch (error) {
    logger.app.warn(`[Tools] Failed to resolve plan tier for user ${userId}:`, error);
  }
  return 'free';
}

function validatePayloadLimits(
  toolKey: ToolKey,
  payload: Record<string, unknown>,
  limits: ToolPlanLimits
): string | null {
  if (toolKey === 'alarm' && Array.isArray(payload.alarms) && payload.alarms.length > limits.alarms) {
    return `Alarm limit reached (${limits.alarms}).`;
  }
  if (toolKey === 'timer' && Array.isArray(payload.timers) && payload.timers.length > limits.timers) {
    return `Timer limit reached (${limits.timers}).`;
  }
  if (toolKey === 'clock' && Array.isArray(payload.worldClocks) && payload.worldClocks.length > limits.clocks) {
    return `World clock limit reached (${limits.clocks}).`;
  }
  return null;
}

function clampPayloadToLimits(
  toolKey: ToolKey,
  payload: Record<string, unknown>,
  limits: ToolPlanLimits
): Record<string, unknown> {
  const copy: Record<string, unknown> = { ...payload };
  if (toolKey === 'alarm' && Array.isArray(copy.alarms)) {
    copy.alarms = copy.alarms.slice(0, limits.alarms);
  }
  if (toolKey === 'timer' && Array.isArray(copy.timers)) {
    copy.timers = copy.timers.slice(0, limits.timers);
  }
  if (toolKey === 'clock' && Array.isArray(copy.worldClocks)) {
    copy.worldClocks = copy.worldClocks.slice(0, limits.clocks);
  }
  return copy;
}

router.use('/tools', requireAuth);

router.get('/tools/state', asyncHandler(async (req: Request, res: Response) => {
  const user = await getValidatedCurrentUser(req, res);
  if (!user) {
    res.status(401).json({ error: 'Authentication required.', ok: false });
    return;
  }

  const plan = await resolveUserPlanTier(user.id);
  const limits = getToolLimitsForPlan(plan);

  const [stateRows] = await appPool.execute<RowDataPacket[]>(
    'SELECT tool_key, payload, updated_at FROM user_tool_state WHERE user_id = ?',
    [user.id]
  );

  const states: Record<string, unknown> = {};
  for (const row of stateRows) {
    const key = String(row.tool_key || '');
    if (!isValidToolKey(key)) continue;
    if (typeof row.payload === 'string') {
      try {
        states[key] = JSON.parse(row.payload);
      } catch {
        continue;
      }
    } else if (row.payload && typeof row.payload === 'object') {
      states[key] = row.payload;
    }
  }

  const [soundRows] = await appPool.execute<RowDataPacket[]>(
    'SELECT id, name, url, mime_type, size_bytes, duration_sec, created_at FROM user_custom_sounds WHERE user_id = ? ORDER BY created_at DESC',
    [user.id]
  );

  const sounds = soundRows.map((row) => ({
    createdAt: row.created_at,
    durationSec: Number(row.duration_sec) || 0,
    id: `custom:${row.id}`,
    mimeType: String(row.mime_type || 'audio/mpeg'),
    name: String(row.name || 'Custom sound'),
    numericId: Number(row.id),
    sizeBytes: Number(row.size_bytes) || 0,
    url: String(row.url || ''),
  }));

  res.status(200).json({
    limits,
    ok: true,
    plan,
    sounds,
    states,
  });
}));

router.put('/tools/state/:toolKey', asyncHandler(async (req: Request, res: Response) => {
  const user = await getValidatedCurrentUser(req, res);
  if (!user) {
    res.status(401).json({ error: 'Authentication required.', ok: false });
    return;
  }

  const rawKey = String(req.params.toolKey || '');
  if (!isValidToolKey(rawKey)) {
    res.status(400).json({ error: 'Invalid tool key.', ok: false });
    return;
  }

  const payload = req.body?.payload;
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    res.status(400).json({ error: 'Invalid state payload.', ok: false });
    return;
  }

  const plan = await resolveUserPlanTier(user.id);
  const limits = getToolLimitsForPlan(plan);
  const limitErr = validatePayloadLimits(rawKey, payload as Record<string, unknown>, limits);
  if (limitErr) {
    res.status(403).json({ code: 'PLAN_LIMIT_EXCEEDED', error: limitErr, limits, ok: false, plan });
    return;
  }

  await appPool.execute(
    'INSERT INTO user_tool_state (user_id, tool_key, payload) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE payload = VALUES(payload), updated_at = CURRENT_TIMESTAMP',
    [user.id, rawKey, JSON.stringify(payload)]
  );

  res.status(200).json({ ok: true });
}));

router.post('/tools/state/import', asyncHandler(async (req: Request, res: Response) => {
  const user = await getValidatedCurrentUser(req, res);
  if (!user) {
    res.status(401).json({ error: 'Authentication required.', ok: false });
    return;
  }

  const incoming = req.body?.states;
  if (!incoming || typeof incoming !== 'object' || Array.isArray(incoming)) {
    res.status(400).json({ error: 'Invalid import payload.', ok: false });
    return;
  }

  const plan = await resolveUserPlanTier(user.id);
  const limits = getToolLimitsForPlan(plan);
  const importedKeys: string[] = [];

  for (const [key, value] of Object.entries(incoming as Record<string, unknown>)) {
    if (!isValidToolKey(key) || !value || typeof value !== 'object' || Array.isArray(value)) {
      continue;
    }
    const safePayload = clampPayloadToLimits(key, value as Record<string, unknown>, limits);
    await appPool.execute(
      'INSERT INTO user_tool_state (user_id, tool_key, payload) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE payload = VALUES(payload), updated_at = CURRENT_TIMESTAMP',
      [user.id, key, JSON.stringify(safePayload)]
    );
    importedKeys.push(key);
  }

  res.status(200).json({ importedKeys, ok: true });
}));

router.post('/tools/sounds', handleAudioUploadMiddleware, asyncHandler(async (req: Request, res: Response) => {
  const user = await getValidatedCurrentUser(req, res);
  if (!user) {
    res.status(401).json({ error: 'Authentication required.', ok: false });
    return;
  }

  const file = req.file;
  if (!file || !file.buffer) {
    res.status(400).json({ code: 'MISSING_FILE', error: 'No audio file provided.', ok: false });
    return;
  }

  const plan = await resolveUserPlanTier(user.id);
  const limits = getToolLimitsForPlan(plan);

  const [countRows] = await appPool.execute<RowDataPacket[]>(
    'SELECT COUNT(*) AS total FROM user_custom_sounds WHERE user_id = ?',
    [user.id]
  );
  const currentCount = Number(countRows[0]?.total || 0);
  if (currentCount >= limits.customSounds) {
    res.status(403).json({
      code: 'SOUND_LIMIT_EXCEEDED',
      error: `Custom sound limit reached (${limits.customSounds}).`,
      limits,
      ok: false,
      plan,
    });
    return;
  }

  const rawDuration = Number(req.body?.durationSec);
  const durationSec = Number.isFinite(rawDuration) && rawDuration > 0 ? Math.round(rawDuration * 100) / 100 : 0;
  if (durationSec > limits.customSoundMaxDurationSec) {
    res.status(400).json({
      code: 'SOUND_TOO_LONG',
      error: `Audio duration exceeds the ${limits.customSoundMaxDurationSec}s limit.`,
      ok: false,
    });
    return;
  }

  const rawName = String(req.body?.name || file.originalname || 'Custom sound')
    .replace(/\.[^.]+$/, '')
    .replace(/[\r\n\t<>]/g, ' ')
    .trim()
    .slice(0, 60) || 'Custom sound';

  try {
    const uploaded = await sanitizeAndUploadToS3({
      allowedCategories: ['audio'],
      allowedMimeTypes: ALLOWED_AUDIO_MIMES,
      body: file.buffer,
      folder: `sounds/${user.id}`,
      maxSizeBytes: limits.customSoundMaxSizeBytes,
      originalName: file.originalname || 'sound.mp3',
      prefix: 'sound',
    });

    const [insertResult] = await appPool.execute<ResultSetHeader>(
      'INSERT INTO user_custom_sounds (user_id, name, s3_key, url, mime_type, size_bytes, duration_sec) VALUES (?, ?, ?, ?, ?, ?, ?)',
      [
        user.id,
        rawName,
        uploaded.key,
        uploaded.url,
        uploaded.sanitized.detectedMimeType,
        uploaded.sanitized.size,
        durationSec,
      ]
    );

    const numericId = Number(insertResult.insertId);

    res.status(201).json({
      ok: true,
      sound: {
        durationSec,
        id: `custom:${numericId}`,
        mimeType: uploaded.sanitized.detectedMimeType,
        name: rawName,
        numericId,
        sizeBytes: uploaded.sanitized.size,
        url: uploaded.url,
      },
    });
  } catch (err) {
    if (err instanceof FileSanitizationError) {
      res.status(400).json({ code: err.code, error: err.message, ok: false });
      return;
    }
    logger.app.error(`[Tools] Failed to upload custom sound for user ${user.id}:`, err);
    res.status(500).json({ error: 'Failed to upload custom sound.', ok: false });
  }
}));

router.delete('/tools/sounds/:soundId', asyncHandler(async (req: Request, res: Response) => {
  const user = await getValidatedCurrentUser(req, res);
  if (!user) {
    res.status(401).json({ error: 'Authentication required.', ok: false });
    return;
  }

  const rawId = String(req.params.soundId || '').replace(/^custom:/, '');
  const numericId = Number(rawId);
  if (!Number.isInteger(numericId) || numericId <= 0) {
    res.status(400).json({ error: 'Invalid sound identifier.', ok: false });
    return;
  }

  const [rows] = await appPool.execute<RowDataPacket[]>(
    'SELECT id, s3_key FROM user_custom_sounds WHERE id = ? AND user_id = ? LIMIT 1',
    [numericId, user.id]
  );

  const row = rows[0];
  if (!row) {
    res.status(404).json({ error: 'Custom sound not found.', ok: false });
    return;
  }

  await deleteFromS3(String(row.s3_key || ''));
  await appPool.execute('DELETE FROM user_custom_sounds WHERE id = ? AND user_id = ?', [numericId, user.id]);

  res.status(200).json({ ok: true });
}));

export default router;
