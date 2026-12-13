import {
  getActiveCanvas,
  getPublicSnapshotByUuid,
  getSnapshotPreviewBuffer,
  getSnapshotTimelapseText,
  isValidSnapshotUuid,
  listPublicSnapshots,
} from '../services/canvas.service.js';
import { logger } from '../utils/logger.js';
import type { Request, Response } from 'express';

async function getActiveCanvasHandler(_req: Request, res: Response): Promise<void> {
  try {
    const data = await getActiveCanvas();
    res.status(200).json({
      canvas: data.canvas,
      chunkSize: data.chunkSize,
      ok: true,
      wsUrl: data.wsUrl,
    });
  } catch (error) {
    logger.app.error('[Canvas] Failed to load active canvas:', error);
    res.status(500).json({ error: 'Failed to load active canvas.', ok: false });
  }
}

async function listSnapshotsHandler(_req: Request, res: Response): Promise<void> {
  try {
    const snapshots = await listPublicSnapshots();
    res.status(200).json({ ok: true, snapshots });
  } catch (error) {
    logger.app.error('[Snapshots] Failed to list snapshots:', error);
    res.status(500).json({ error: 'Failed to list snapshots.', ok: false });
  }
}

async function getSnapshotHandler(req: Request, res: Response): Promise<void> {
  const uuid = String(req.params.uuid || '').trim();
  if (!isValidSnapshotUuid(uuid)) {
    res.status(400).json({ error: 'Invalid snapshot identifier.', ok: false });
    return;
  }
  try {
    const snapshot = await getPublicSnapshotByUuid(uuid);
    if (!snapshot) {
      res.status(404).json({ error: 'Snapshot not found.', ok: false });
      return;
    }
    res.status(200).json({ ok: true, snapshot });
  } catch (error) {
    logger.app.error('[Snapshots] Failed to load snapshot detail:', error);
    res.status(500).json({ error: 'Failed to load snapshot.', ok: false });
  }
}

async function getSnapshotPreviewHandler(req: Request, res: Response): Promise<void> {
  const uuid = String(req.params.uuid || '').trim();
  if (!isValidSnapshotUuid(uuid)) {
    res.status(400).json({ error: 'Invalid snapshot identifier.', ok: false });
    return;
  }
  try {
    const result = await getSnapshotPreviewBuffer(uuid);
    if (!result) {
      res.status(404).json({ error: 'Snapshot preview not found.', ok: false });
      return;
    }
    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    res.setHeader('Content-Type', result.contentType);
    res.status(200).send(result.buffer);
  } catch (error) {
    logger.app.error('[Snapshots] Failed to load snapshot preview:', error);
    res.status(500).json({ error: 'Failed to load snapshot preview.', ok: false });
  }
}

async function getSnapshotTimelapseHandler(req: Request, res: Response): Promise<void> {
  const uuid = String(req.params.uuid || '').trim();
  if (!isValidSnapshotUuid(uuid)) {
    res.status(400).json({ error: 'Invalid snapshot identifier.', ok: false });
    return;
  }
  try {
    const result = await getSnapshotTimelapseText(uuid);
    if (!result) {
      res.status(404).json({ error: 'Snapshot timelapse not found.', ok: false });
      return;
    }
    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    res.setHeader('Content-Type', result.contentType);
    res.status(200).send(result.body);
  } catch (error) {
    logger.app.error('[Snapshots] Failed to load snapshot timelapse:', error);
    res.status(500).json({ error: 'Failed to load snapshot timelapse.', ok: false });
  }
}

export {
  getActiveCanvasHandler,
  getSnapshotHandler,
  getSnapshotPreviewHandler,
  getSnapshotTimelapseHandler,
  listSnapshotsHandler
};
