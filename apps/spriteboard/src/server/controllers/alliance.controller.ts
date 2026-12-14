import {
  AllianceError,
  type AllianceSort,
  createAlliance,
  disbandAlliance,
  getAllianceDetail,
  getMyAlliance,
  joinAlliance,
  kickMember,
  leaveAlliance,
  listAllianceBans,
  listAllianceMembers,
  listAlliances,
  listCanvasHqs,
  renameAlliance,
  setAllianceHq,
  transferLeadership,
  unbanMember,
  updateAllianceMedia,
  updateMemberRole,
} from '../services/alliance.service.js';
import { deleteFromS3, sanitizeAndUploadToS3 } from '../services/s3.service.js';
import { FileSanitizationError } from '../utils/sanitizer.util.js';
import { getUserSubscriptionInfo } from '../services/subscription.service.js';
import { getValidatedCurrentUser } from '../middlewares/auth.middleware.js';
import { logger } from '../utils/logger.js';
import type { Request, Response } from 'express';
import { updateActiveAccountInSession } from '../services/auth.service.js';

function handleAllianceError(res: Response, error: unknown, context: string): void {
  if (error instanceof AllianceError) {
    res.status(error.statusCode).json({
      code: error.code,
      error: error.message,
      ok: false,
    });
    return;
  }
  logger.app.error(`[Alliances] ${context}:`, error);
  res.status(500).json({
    code: 'INTERNAL_ERROR',
    error: 'Unexpected alliance operation failure.',
    ok: false,
  });
}

async function listAlliancesHandler(req: Request, res: Response): Promise<void> {
  try {
    const user = await getValidatedCurrentUser(req);
    const search = typeof req.query.search === 'string' ? req.query.search : '';
    const sortRaw = typeof req.query.sort === 'string' ? req.query.sort : 'pixels';
    const sort: AllianceSort =
      sortRaw === 'members' || sortRaw === 'newest' ? sortRaw : 'pixels';
    const page = Number(req.query.page || 1);
    const limit = Number(req.query.limit || 20);
    const result = await listAlliances(user ? user.id : null, {
      limit,
      page,
      search,
      sort,
    });
    res.status(200).json({ ...result, ok: true });
  } catch (error) {
    handleAllianceError(res, error, 'Failed to list alliances');
  }
}

async function listCanvasHqsHandler(_req: Request, res: Response): Promise<void> {
  try {
    const result = await listCanvasHqs();
    res.status(200).json({ ...result, ok: true });
  } catch (error) {
    handleAllianceError(res, error, 'Failed to list canvas headquarters');
  }
}

async function getMyAllianceHandler(req: Request, res: Response): Promise<void> {
  try {
    const user = await getValidatedCurrentUser(req, res);
    if (!user) {
      res.status(401).json({ code: 'UNAUTHORIZED', error: 'Authentication required.', ok: false });
      return;
    }
    const result = await getMyAlliance(user.id);
    res.status(200).json({ ...result, ok: true });
  } catch (error) {
    handleAllianceError(res, error, 'Failed to fetch current user alliance');
  }
}

async function getAllianceDetailHandler(req: Request, res: Response): Promise<void> {
  try {
    const user = await getValidatedCurrentUser(req);
    const uuid = String(req.params.uuid || '').trim();
    const alliance = await getAllianceDetail(uuid, user ? user.id : null);
    res.status(200).json({ alliance, ok: true });
  } catch (error) {
    handleAllianceError(res, error, 'Failed to fetch alliance detail');
  }
}

async function listAllianceMembersHandler(req: Request, res: Response): Promise<void> {
  try {
    const uuid = String(req.params.uuid || '').trim();
    const search = typeof req.query.search === 'string' ? req.query.search : '';
    const page = Number(req.query.page || 1);
    const limit = Number(req.query.limit || 20);
    const result = await listAllianceMembers(uuid, { limit, page, search });
    res.status(200).json({ ...result, ok: true });
  } catch (error) {
    handleAllianceError(res, error, 'Failed to list alliance members');
  }
}

async function listAllianceBansHandler(req: Request, res: Response): Promise<void> {
  try {
    const user = await getValidatedCurrentUser(req, res);
    if (!user) {
      res.status(401).json({ code: 'UNAUTHORIZED', error: 'Authentication required.', ok: false });
      return;
    }
    const uuid = String(req.params.uuid || '').trim();
    const bans = await listAllianceBans(uuid, user.id);
    res.status(200).json({ bans, ok: true });
  } catch (error) {
    handleAllianceError(res, error, 'Failed to list alliance bans');
  }
}

async function createAllianceHandler(req: Request, res: Response): Promise<void> {
  try {
    const user = await getValidatedCurrentUser(req, res);
    if (!user) {
      res.status(401).json({ code: 'UNAUTHORIZED', error: 'Authentication required.', ok: false });
      return;
    }
    const name = typeof req.body?.name === 'string' ? req.body.name : '';
    const result = await createAlliance(user.id, name);
    updateActiveAccountInSession(res, req, { coins_balance: result.coinsBalance });
    res.status(201).json({
      alliance: result.alliance,
      coinsBalance: result.coinsBalance,
      coins_balance: result.coinsBalance,
      ok: true,
    });
  } catch (error) {
    handleAllianceError(res, error, 'Failed to create alliance');
  }
}

async function renameAllianceHandler(req: Request, res: Response): Promise<void> {
  try {
    const user = await getValidatedCurrentUser(req, res);
    if (!user) {
      res.status(401).json({ code: 'UNAUTHORIZED', error: 'Authentication required.', ok: false });
      return;
    }
    const uuid = String(req.params.uuid || '').trim();
    const name = typeof req.body?.name === 'string' ? req.body.name : '';
    const result = await renameAlliance(uuid, user.id, name);
    updateActiveAccountInSession(res, req, { coins_balance: result.coinsBalance });
    res.status(200).json({
      alliance: result.alliance,
      coinsBalance: result.coinsBalance,
      coins_balance: result.coinsBalance,
      ok: true,
    });
  } catch (error) {
    handleAllianceError(res, error, 'Failed to rename alliance');
  }
}

async function setAllianceHqHandler(req: Request, res: Response): Promise<void> {
  try {
    const user = await getValidatedCurrentUser(req, res);
    if (!user) {
      res.status(401).json({ code: 'UNAUTHORIZED', error: 'Authentication required.', ok: false });
      return;
    }
    const uuid = String(req.params.uuid || '').trim();
    const alliance = await setAllianceHq(uuid, user.id, req.body?.hqX, req.body?.hqY);
    res.status(200).json({ alliance, ok: true });
  } catch (error) {
    handleAllianceError(res, error, 'Failed to set alliance headquarters');
  }
}

async function joinAllianceHandler(req: Request, res: Response): Promise<void> {
  try {
    const user = await getValidatedCurrentUser(req, res);
    if (!user) {
      res.status(401).json({ code: 'UNAUTHORIZED', error: 'Authentication required.', ok: false });
      return;
    }
    const uuid = String(req.params.uuid || '').trim();
    const alliance = await joinAlliance(uuid, user.id);
    res.status(200).json({ alliance, ok: true });
  } catch (error) {
    handleAllianceError(res, error, 'Failed to join alliance');
  }
}

async function leaveAllianceHandler(req: Request, res: Response): Promise<void> {
  try {
    const user = await getValidatedCurrentUser(req, res);
    if (!user) {
      res.status(401).json({ code: 'UNAUTHORIZED', error: 'Authentication required.', ok: false });
      return;
    }
    const uuid = String(req.params.uuid || '').trim();
    await leaveAlliance(uuid, user.id);
    res.status(200).json({ ok: true });
  } catch (error) {
    handleAllianceError(res, error, 'Failed to leave alliance');
  }
}

async function kickMemberHandler(req: Request, res: Response): Promise<void> {
  try {
    const user = await getValidatedCurrentUser(req, res);
    if (!user) {
      res.status(401).json({ code: 'UNAUTHORIZED', error: 'Authentication required.', ok: false });
      return;
    }
    const uuid = String(req.params.uuid || '').trim();
    const targetUserId = Number(req.body?.userId);
    if (!Number.isInteger(targetUserId) || targetUserId <= 0) {
      res.status(400).json({ code: 'INVALID_USER', error: 'Valid target userId is required.', ok: false });
      return;
    }
    const reason = typeof req.body?.reason === 'string' ? req.body.reason : undefined;
    await kickMember(uuid, user.id, targetUserId, reason);
    res.status(200).json({ ok: true });
  } catch (error) {
    handleAllianceError(res, error, 'Failed to kick member');
  }
}

async function unbanMemberHandler(req: Request, res: Response): Promise<void> {
  try {
    const user = await getValidatedCurrentUser(req, res);
    if (!user) {
      res.status(401).json({ code: 'UNAUTHORIZED', error: 'Authentication required.', ok: false });
      return;
    }
    const uuid = String(req.params.uuid || '').trim();
    const targetUserId = Number(req.body?.userId);
    if (!Number.isInteger(targetUserId) || targetUserId <= 0) {
      res.status(400).json({ code: 'INVALID_USER', error: 'Valid target userId is required.', ok: false });
      return;
    }
    await unbanMember(uuid, user.id, targetUserId);
    res.status(200).json({ ok: true });
  } catch (error) {
    handleAllianceError(res, error, 'Failed to unban member');
  }
}

async function updateMemberRoleHandler(req: Request, res: Response): Promise<void> {
  try {
    const user = await getValidatedCurrentUser(req, res);
    if (!user) {
      res.status(401).json({ code: 'UNAUTHORIZED', error: 'Authentication required.', ok: false });
      return;
    }
    const uuid = String(req.params.uuid || '').trim();
    const targetUserId = Number(req.body?.userId);
    if (!Number.isInteger(targetUserId) || targetUserId <= 0) {
      res.status(400).json({ code: 'INVALID_USER', error: 'Valid target userId is required.', ok: false });
      return;
    }
    await updateMemberRole(uuid, user.id, targetUserId, req.body?.role);
    res.status(200).json({ ok: true });
  } catch (error) {
    handleAllianceError(res, error, 'Failed to update member role');
  }
}

async function transferLeadershipHandler(req: Request, res: Response): Promise<void> {
  try {
    const user = await getValidatedCurrentUser(req, res);
    if (!user) {
      res.status(401).json({ code: 'UNAUTHORIZED', error: 'Authentication required.', ok: false });
      return;
    }
    const uuid = String(req.params.uuid || '').trim();
    const targetUserId = Number(req.body?.userId);
    if (!Number.isInteger(targetUserId) || targetUserId <= 0) {
      res.status(400).json({ code: 'INVALID_USER', error: 'Valid target userId is required.', ok: false });
      return;
    }
    const alliance = await transferLeadership(uuid, user.id, targetUserId);
    res.status(200).json({ alliance, ok: true });
  } catch (error) {
    handleAllianceError(res, error, 'Failed to transfer leadership');
  }
}

async function disbandAllianceHandler(req: Request, res: Response): Promise<void> {
  try {
    const user = await getValidatedCurrentUser(req, res);
    if (!user) {
      res.status(401).json({ code: 'UNAUTHORIZED', error: 'Authentication required.', ok: false });
      return;
    }
    const uuid = String(req.params.uuid || '').trim();
    await disbandAlliance(uuid, user.id);
    res.status(200).json({ ok: true });
  } catch (error) {
    handleAllianceError(res, error, 'Failed to disband alliance');
  }
}

async function uploadOverlayImageHandler(req: Request, res: Response): Promise<void> {
  try {
    const user = await getValidatedCurrentUser(req, res);
    if (!user) {
      res.status(401).json({ code: 'UNAUTHORIZED', error: 'Authentication required.', ok: false });
      return;
    }

    const subInfo = await getUserSubscriptionInfo(user.id);
    if (!subInfo.is_active) {
      res.status(403).json({
        code: 'PRO_REQUIRED',
        error: 'An active Pro subscription is required to create broadcast rooms.',
        ok: false,
      });
      return;
    }

    const myState = await getMyAlliance(user.id);
    if (!myState.alliance) {
      res.status(403).json({
        code: 'NOT_IN_ALLIANCE',
        error: 'You must belong to an alliance to upload overlay images.',
        ok: false,
      });
      return;
    }

    const file = req.file;
    if (!file || !file.buffer || file.buffer.length === 0) {
      res.status(400).json({
        code: 'NO_FILE',
        error: 'Please attach an image file.',
        ok: false,
      });
      return;
    }

    const uploadResult = await sanitizeAndUploadToS3({
      allowedCategories: ['image'],
      allowedMimeTypes: ['image/png', 'image/jpeg', 'image/webp', 'image/gif'],
      body: file.buffer,
      folder: 'overlays',
      maxSizeBytes: 5 * 1024 * 1024,
      originalName: file.originalname || 'overlay.png',
      prefix: `overlay_${myState.alliance.id}_${user.id}`,
    });

    res.status(201).json({
      imageKey: uploadResult.key,
      imageUrl: uploadResult.url,
      mimeType: uploadResult.sanitized.detectedMimeType,
      ok: true,
      size: uploadResult.sanitized.size,
    });
  } catch (error) {
    if (error instanceof FileSanitizationError) {
      res.status(400).json({
        code: error.code,
        error: error.message,
        ok: false,
      });
      return;
    }
    handleAllianceError(res, error, 'Failed to upload overlay image');
  }
}

async function deleteOverlayImageHandler(req: Request, res: Response): Promise<void> {
  try {
    const user = await getValidatedCurrentUser(req, res);
    if (!user) {
      res.status(401).json({ code: 'UNAUTHORIZED', error: 'Authentication required.', ok: false });
      return;
    }

    const subInfo = await getUserSubscriptionInfo(user.id);
    if (!subInfo.is_active) {
      res.status(403).json({
        code: 'PRO_REQUIRED',
        error: 'An active Pro subscription is required to create broadcast rooms.',
        ok: false,
      });
      return;
    }

    const myState = await getMyAlliance(user.id);
    if (!myState.alliance) {
      res.status(403).json({
        code: 'NOT_IN_ALLIANCE',
        error: 'You must belong to an alliance to manage overlay images.',
        ok: false,
      });
      return;
    }

    const rawKey = typeof req.body?.imageKey === 'string'
      ? req.body.imageKey
      : typeof req.query?.imageKey === 'string'
        ? req.query.imageKey
        : '';
    const trimmedKey = rawKey.trim().replace(/^\/+/, '');
    const expectedPrefix = `overlays/overlay_${myState.alliance.id}_${user.id}_`;
    if (!trimmedKey || trimmedKey.includes('..') || !trimmedKey.startsWith(expectedPrefix)) {
      res.status(403).json({
        code: 'FORBIDDEN',
        error: 'You do not have permission to delete this overlay image.',
        ok: false,
      });
      return;
    }

    await deleteFromS3(trimmedKey);
    res.status(200).json({ ok: true });
  } catch (error) {
    handleAllianceError(res, error, 'Failed to delete overlay image');
  }
}

async function handleAllianceMediaUpload(
  req: Request,
  res: Response,
  kind: 'avatar' | 'banner',
  context: string
): Promise<void> {
  try {
    const user = await getValidatedCurrentUser(req, res);
    if (!user) {
      res.status(401).json({ code: 'UNAUTHORIZED', error: 'Authentication required.', ok: false });
      return;
    }

    const file = req.file;
    if (!file || !file.buffer || file.buffer.length === 0) {
      res.status(400).json({
        code: 'NO_FILE',
        error: 'Please attach an image file.',
        ok: false,
      });
      return;
    }

    const alliance = await updateAllianceMedia(
      String(req.params.uuid || ''),
      user.id,
      kind,
      file.buffer,
      file.originalname || `${kind}.png`
    );

    res.status(200).json({ alliance, ok: true });
  } catch (error) {
    if (error instanceof FileSanitizationError) {
      res.status(400).json({
        code: error.code,
        error: error.message,
        ok: false,
      });
      return;
    }
    handleAllianceError(res, error, context);
  }
}

async function uploadAllianceAvatarHandler(req: Request, res: Response): Promise<void> {
  await handleAllianceMediaUpload(req, res, 'avatar', 'Failed to upload alliance avatar');
}

async function uploadAllianceBannerHandler(req: Request, res: Response): Promise<void> {
  await handleAllianceMediaUpload(req, res, 'banner', 'Failed to upload alliance banner');
}

export {
  createAllianceHandler,
  deleteOverlayImageHandler,
  disbandAllianceHandler,
  getAllianceDetailHandler,
  getMyAllianceHandler,
  joinAllianceHandler,
  kickMemberHandler,
  leaveAllianceHandler,
  listAllianceBansHandler,
  listAllianceMembersHandler,
  listAlliancesHandler,
  listCanvasHqsHandler,
  renameAllianceHandler,
  setAllianceHqHandler,
  transferLeadershipHandler,
  unbanMemberHandler,
  uploadAllianceAvatarHandler,
  uploadAllianceBannerHandler,
  updateMemberRoleHandler,
  uploadOverlayImageHandler,
};
