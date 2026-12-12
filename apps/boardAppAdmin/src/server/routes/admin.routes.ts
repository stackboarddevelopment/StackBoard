import { asyncHandler } from '../middlewares/async.middleware.js';
import {
  createSpriteboardCanvasHandler,
  deleteSpriteboardCanvasHandler,
  deleteSpriteboardCanvasThumbnailHandler,
  getSpriteboardCanvasHandler,
  listSpriteboardCanvasesHandler,
  updateSpriteboardCanvasHandler,
  uploadSpriteboardCanvasThumbnailHandler,
} from '../controllers/spriteboard-canvas.controller.js';
import { getAdminContextHandler } from '../controllers/admin.controller.js';
import multer from 'multer';
import { requireAdminAuth, requireScopedPermission } from '../middlewares/auth.middleware.js';
import { Router, type NextFunction, type Request, type Response } from 'express';

const router = Router();

const thumbnailUpload = multer({
  fileFilter: (_req, file, cb) => {
    const allowed = ['image/png', 'image/jpeg', 'image/jpg', 'image/webp'];
    if (allowed.includes(file.mimetype)) {
      cb(null, true);
    } else {
      cb(new Error('Unsupported image format. Please use PNG, JPEG or WEBP.'));
    }
  },
  limits: {
    fileSize: 5 * 1024 * 1024,
  },
  storage: multer.memoryStorage(),
});

function handleThumbnailUpload(req: Request, res: Response, next: NextFunction): void {
  thumbnailUpload.single('thumbnail')(req, res, (err: any) => {
    if (err) {
      if (err.code === 'LIMIT_FILE_SIZE') {
        res.status(413).json({
          code: 'LIMIT_FILE_SIZE',
          error: 'Image size must not exceed 5 MB.',
        });
        return;
      }
      res.status(400).json({
        error: err.message || 'Invalid thumbnail upload.',
      });
      return;
    }
    next();
  });
}

const requireSpriteboardView = requireScopedPermission('admin:overview:view', 'spriteboard');
const requireSpriteboardManage = requireScopedPermission('operations:manage', 'spriteboard');

router.use('/admin', requireAdminAuth);
router.get('/admin/context', asyncHandler(getAdminContextHandler));

router.get('/admin/spriteboard/canvases', requireSpriteboardView, asyncHandler(listSpriteboardCanvasesHandler));
router.post('/admin/spriteboard/canvases', requireSpriteboardManage, asyncHandler(createSpriteboardCanvasHandler));
router.get('/admin/spriteboard/canvases/:uuid', requireSpriteboardView, asyncHandler(getSpriteboardCanvasHandler));
router.put('/admin/spriteboard/canvases/:uuid', requireSpriteboardManage, asyncHandler(updateSpriteboardCanvasHandler));
router.delete('/admin/spriteboard/canvases/:uuid', requireSpriteboardManage, asyncHandler(deleteSpriteboardCanvasHandler));
router.post(
  '/admin/spriteboard/canvases/:uuid/thumbnail',
  requireSpriteboardManage,
  handleThumbnailUpload,
  asyncHandler(uploadSpriteboardCanvasThumbnailHandler)
);
router.delete(
  '/admin/spriteboard/canvases/:uuid/thumbnail',
  requireSpriteboardManage,
  asyncHandler(deleteSpriteboardCanvasThumbnailHandler)
);

export default router;
