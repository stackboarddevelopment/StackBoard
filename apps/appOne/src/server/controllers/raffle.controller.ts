import {
  createRaffle,
  deleteRaffle,
  getPublicRaffleByUuid,
  listActiveRaffles,
  listRaffles,
  RaffleServiceError,
  updateRaffle,
} from '../services/raffle.service.js';
import { FileSanitizationError } from '../utils/sanitizer.util.js';
import { getClientIp } from '../utils/ip.util.js';
import type { PublicUser } from '../services/auth.service.js';
import { recordAuditLog } from '../services/audit.service.js';
import type { Request, Response } from 'express';
import { sanitizeAndUploadToS3 } from '../services/s3.service.js';

const MAX_RAFFLE_PHOTO_BYTES = 5 * 1024 * 1024;
const ALLOWED_RAFFLE_IMAGE_MIMES = ['image/png', 'image/jpeg', 'image/webp'];

function handleRaffleError(res: Response, error: unknown, fallbackMessage: string): void {
  if (error instanceof RaffleServiceError) {
    res.status(error.status).json({
      code: error.code,
      error: error.message,
      ok: false,
    });
    return;
  }
  if (error instanceof FileSanitizationError) {
    res.status(400).json({
      code: 'INVALID_PHOTO_FILE',
      error: error.message,
      ok: false,
    });
    return;
  }
  res.status(500).json({
    code: 'INTERNAL_SERVER_ERROR',
    error: fallbackMessage,
    ok: false,
  });
}

async function handleListPublicRaffles(_req: Request, res: Response): Promise<void> {
  try {
    const raffles = await listActiveRaffles();
    res.status(200).json({ ok: true, raffles });
  } catch (error) {
    handleRaffleError(res, error, 'Failed to load active raffles.');
  }
}

async function handleGetPublicRaffle(req: Request, res: Response): Promise<void> {
  try {
    const uuid = String(req.params.uuid || '').trim();
    const raffle = await getPublicRaffleByUuid(uuid);
    if (!raffle) {
      res.status(404).json({
        code: 'RAFFLE_NOT_FOUND',
        error: 'Raffle not found.',
        ok: false,
      });
      return;
    }
    res.status(200).json({ ok: true, raffle });
  } catch (error) {
    handleRaffleError(res, error, 'Failed to load raffle details.');
  }
}

async function handleListRaffles(req: Request, res: Response): Promise<void> {
  try {
    const search = typeof req.query.search === 'string' ? req.query.search : '';
    const raffles = await listRaffles(search);
    res.status(200).json({ ok: true, raffles });
  } catch (error) {
    handleRaffleError(res, error, 'Failed to load raffles.');
  }
}

async function handleCreateRaffle(req: Request, res: Response): Promise<void> {
  try {
    const authUser = (req as any).authUser as PublicUser | undefined;
    const raffle = await createRaffle(req.body || {}, authUser?.id ?? null);
    await recordAuditLog({
      action: 'raffle.created',
      actorId: authUser?.id ?? null,
      actorLabel: authUser?.email || 'admin',
      actorType: 'admin',
      entityId: raffle.uuid,
      entityType: 'raffle',
      ipAddress: getClientIp(req),
      metadata: { name: raffle.name, status: raffle.status, ticket_count: raffle.ticket_count, ticket_price: raffle.ticket_price },
      source: 'desktop',
    });
    res.status(201).json({ ok: true, raffle });
  } catch (error) {
    handleRaffleError(res, error, 'Failed to create raffle.');
  }
}

async function handleUpdateRaffle(req: Request, res: Response): Promise<void> {
  try {
    const authUser = (req as any).authUser as PublicUser | undefined;
    const uuid = String(req.params.uuid || '').trim();
    const raffle = await updateRaffle(uuid, req.body || {});
    await recordAuditLog({
      action: 'raffle.updated',
      actorId: authUser?.id ?? null,
      actorLabel: authUser?.email || 'admin',
      actorType: 'admin',
      entityId: raffle.uuid,
      entityType: 'raffle',
      ipAddress: getClientIp(req),
      metadata: { name: raffle.name, status: raffle.status, ticket_count: raffle.ticket_count, ticket_price: raffle.ticket_price },
      source: 'desktop',
    });
    res.status(200).json({ ok: true, raffle });
  } catch (error) {
    handleRaffleError(res, error, 'Failed to update raffle.');
  }
}

async function handleDeleteRaffle(req: Request, res: Response): Promise<void> {
  try {
    const authUser = (req as any).authUser as PublicUser | undefined;
    const uuid = String(req.params.uuid || '').trim();
    await deleteRaffle(uuid);
    await recordAuditLog({
      action: 'raffle.deleted',
      actorId: authUser?.id ?? null,
      actorLabel: authUser?.email || 'admin',
      actorType: 'admin',
      entityId: uuid,
      entityType: 'raffle',
      ipAddress: getClientIp(req),
      source: 'desktop',
    });
    res.status(200).json({ ok: true });
  } catch (error) {
    handleRaffleError(res, error, 'Failed to delete raffle.');
  }
}

async function handleUploadRafflePhoto(req: Request, res: Response): Promise<void> {
  try {
    let buffer: Buffer | null = null;
    let originalName = 'raffle-photo.jpg';

    if (req.file && req.file.buffer) {
      buffer = req.file.buffer;
      originalName = req.file.originalname || originalName;
    } else if (req.body && typeof req.body.dataBase64 === 'string') {
      const raw = req.body.dataBase64.trim();
      const base64Payload = raw.includes(',') ? raw.slice(raw.indexOf(',') + 1) : raw;
      if (!base64Payload) {
        res.status(400).json({
          code: 'INVALID_PHOTO_FILE',
          error: 'Image data is empty.',
          ok: false,
        });
        return;
      }
      buffer = Buffer.from(base64Payload, 'base64');
      if (typeof req.body.filename === 'string' && req.body.filename.trim()) {
        originalName = req.body.filename.trim();
      }
    }

    if (!buffer || buffer.length === 0) {
      res.status(400).json({
        code: 'INVALID_PHOTO_FILE',
        error: 'A valid image file is required.',
        ok: false,
      });
      return;
    }

    if (buffer.length > MAX_RAFFLE_PHOTO_BYTES) {
      res.status(400).json({
        code: 'PHOTO_TOO_LARGE',
        error: 'Image exceeds the 5 MB limit.',
        ok: false,
      });
      return;
    }

    const uploaded = await sanitizeAndUploadToS3({
      allowedCategories: ['image'],
      allowedMimeTypes: ALLOWED_RAFFLE_IMAGE_MIMES,
      body: buffer,
      folder: 'raffles',
      maxSizeBytes: MAX_RAFFLE_PHOTO_BYTES,
      originalName,
      prefix: 'raffle',
    });

    const authUser = (req as any).authUser as PublicUser | undefined;
    await recordAuditLog({
      action: 'raffle.photo_uploaded',
      actorId: authUser?.id ?? null,
      actorLabel: authUser?.email || 'admin',
      actorType: 'admin',
      entityId: uploaded.key,
      entityType: 'raffle_photo',
      ipAddress: getClientIp(req),
      metadata: { key: uploaded.key, size_bytes: buffer.length },
      source: 'desktop',
    });

    res.status(201).json({
      key: uploaded.key,
      ok: true,
      url: uploaded.url,
    });
  } catch (error) {
    handleRaffleError(res, error, 'Failed to upload raffle photo.');
  }
}

export {
  handleCreateRaffle,
  handleDeleteRaffle,
  handleGetPublicRaffle,
  handleListPublicRaffles,
  handleListRaffles,
  handleUpdateRaffle,
  handleUploadRafflePhoto
};
