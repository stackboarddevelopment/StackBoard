import { asyncHandler } from '../middlewares/async.middleware.js';
import {
  createSpriteboardCanvasHandler,
  createSpriteboardCanvasSnapshotHandler,
  deleteSpriteboardCanvasHandler,
  deleteSpriteboardSnapshotHandler,
  getSpriteboardTemplateImageHandler,
  listSpriteboardCanvasesHandler,
  listSpriteboardSnapshotsHandler,
  listSpriteboardTemplatesHandler,
  setSpriteboardCanvasActiveHandler,
  setSpriteboardCanvasCompletedHandler,
  updateSpriteboardCanvasHandler,
} from '../controllers/spriteboard-canvas.controller.js';
import { getAdminContextHandler } from '../controllers/admin.controller.js';
import { requireAdminAuth, requireScopedPermission } from '../middlewares/auth.middleware.js';
import { Router } from 'express';

const router = Router();

router.use('/admin', requireAdminAuth);
router.get('/admin/context', asyncHandler(getAdminContextHandler));
router.get(
  '/admin/spriteboard/templates',
  requireScopedPermission('spriteboard:canvases:view', 'spriteboard'),
  asyncHandler(listSpriteboardTemplatesHandler)
);
router.get(
  '/admin/spriteboard/template-images/:size/:filename',
  requireScopedPermission('spriteboard:canvases:view', 'spriteboard'),
  asyncHandler(getSpriteboardTemplateImageHandler)
);
router.get(
  '/admin/spriteboard/canvases',
  requireScopedPermission('spriteboard:canvases:view', 'spriteboard'),
  asyncHandler(listSpriteboardCanvasesHandler)
);
router.post(
  '/admin/spriteboard/canvases',
  requireScopedPermission('spriteboard:canvases:manage', 'spriteboard'),
  asyncHandler(createSpriteboardCanvasHandler)
);
router.patch(
  '/admin/spriteboard/canvases/:id',
  requireScopedPermission('spriteboard:canvases:manage', 'spriteboard'),
  asyncHandler(updateSpriteboardCanvasHandler)
);
router.post(
  '/admin/spriteboard/canvases/:id/active',
  requireScopedPermission('spriteboard:canvases:manage', 'spriteboard'),
  asyncHandler(setSpriteboardCanvasActiveHandler)
);
router.delete(
  '/admin/spriteboard/canvases/:id',
  requireScopedPermission('spriteboard:canvases:manage', 'spriteboard'),
  asyncHandler(deleteSpriteboardCanvasHandler)
);
router.post(
  '/admin/spriteboard/canvases/:id/snapshot',
  requireScopedPermission('spriteboard:canvases:manage', 'spriteboard'),
  asyncHandler(createSpriteboardCanvasSnapshotHandler)
);
router.post(
  '/admin/spriteboard/canvases/:id/completed',
  requireScopedPermission('spriteboard:canvases:manage', 'spriteboard'),
  asyncHandler(setSpriteboardCanvasCompletedHandler)
);
router.get(
  '/admin/spriteboard/snapshots',
  requireScopedPermission('spriteboard:canvases:view', 'spriteboard'),
  asyncHandler(listSpriteboardSnapshotsHandler)
);
router.delete(
  '/admin/spriteboard/snapshots/:uuid',
  requireScopedPermission('spriteboard:canvases:manage', 'spriteboard'),
  asyncHandler(deleteSpriteboardSnapshotHandler)
);

export default router;
