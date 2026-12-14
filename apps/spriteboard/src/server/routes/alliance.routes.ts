import { asyncHandler } from '../middlewares/async.middleware.js';
import {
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
} from '../controllers/alliance.controller.js';
import multer from 'multer';
import { requireAuth } from '../middlewares/auth.middleware.js';
import { Router, type NextFunction, type Request, type Response } from 'express';

const router = Router();

const overlayUpload = multer({
  fileFilter: (_req, file, cb) => {
    const allowed = ['image/png', 'image/jpeg', 'image/jpg', 'image/webp', 'image/gif'];
    if (allowed.includes(file.mimetype)) {
      cb(null, true);
    } else {
      cb(new Error('Unsupported image format. Please use PNG, JPEG, WEBP or GIF.'));
    }
  },
  limits: {
    fileSize: 5 * 1024 * 1024,
  },
  storage: multer.memoryStorage(),
});

function handleOverlayUpload(req: Request, res: Response, next: NextFunction): void {
  overlayUpload.single('image')(req, res, (err: any) => {
    if (err) {
      if (err.code === 'LIMIT_FILE_SIZE') {
        res.status(413).json({
          code: 'LIMIT_FILE_SIZE',
          error: 'Image size exceeds the allowed 5MB limit.',
          ok: false,
        });
        return;
      }
      res.status(400).json({
        code: err.code || 'INVALID_FILE_UPLOAD',
        error: err.message || 'Invalid overlay image upload.',
        ok: false,
      });
      return;
    }
    next();
  });
}

router.get('/alliances', asyncHandler(listAlliancesHandler));
router.get('/alliances/hqs', asyncHandler(listCanvasHqsHandler));
router.get('/alliances/me', requireAuth, asyncHandler(getMyAllianceHandler));
router.post(
  '/alliances/overlays/upload',
  requireAuth,
  handleOverlayUpload,
  asyncHandler(uploadOverlayImageHandler)
);
router.delete(
  '/alliances/overlays/image',
  requireAuth,
  asyncHandler(deleteOverlayImageHandler)
);
router.get('/alliances/:uuid', asyncHandler(getAllianceDetailHandler));
router.get('/alliances/:uuid/members', asyncHandler(listAllianceMembersHandler));
router.get('/alliances/:uuid/bans', requireAuth, asyncHandler(listAllianceBansHandler));
router.post('/alliances', requireAuth, asyncHandler(createAllianceHandler));
router.post('/alliances/:uuid/rename', requireAuth, asyncHandler(renameAllianceHandler));
router.post(
  '/alliances/:uuid/avatar',
  requireAuth,
  handleOverlayUpload,
  asyncHandler(uploadAllianceAvatarHandler)
);
router.post(
  '/alliances/:uuid/banner',
  requireAuth,
  handleOverlayUpload,
  asyncHandler(uploadAllianceBannerHandler)
);
router.post('/alliances/:uuid/hq', requireAuth, asyncHandler(setAllianceHqHandler));
router.post('/alliances/:uuid/join', requireAuth, asyncHandler(joinAllianceHandler));
router.post('/alliances/:uuid/leave', requireAuth, asyncHandler(leaveAllianceHandler));
router.post('/alliances/:uuid/kick', requireAuth, asyncHandler(kickMemberHandler));
router.post('/alliances/:uuid/unban', requireAuth, asyncHandler(unbanMemberHandler));
router.post('/alliances/:uuid/role', requireAuth, asyncHandler(updateMemberRoleHandler));
router.post('/alliances/:uuid/transfer', requireAuth, asyncHandler(transferLeadershipHandler));
router.delete('/alliances/:uuid', requireAuth, asyncHandler(disbandAllianceHandler));

export default router;
