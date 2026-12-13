import {
  activateCanvasHandler,
  cancelScheduledActionHandler,
  createCanvasHandler,
  createManualSnapshotHandler,
  createScheduledActionHandler,
  deactivateCanvasHandler,
  deleteCanvasHandler,
  expandCanvasHandler,
  getCanvasDetailHandler,
  listCanvasesHandler,
  resetCanvasHandler,
  toggleReadOnlyHandler,
  updateCanvasHandler,
  updatePaletteHandler,
  updateParticipantBlockHandler,
} from '../controllers/spriteboard-canvas.controller.js';
import { asyncHandler } from '../middlewares/async.middleware.js';
import { getAdminContextHandler } from '../controllers/admin.controller.js';
import { requireAdminAuth, requireScopedPermission } from '../middlewares/auth.middleware.js';
import { Router } from 'express';

const router = Router();

router.use('/admin', requireAdminAuth);
router.get('/admin/context', asyncHandler(getAdminContextHandler));

router.get(
  '/admin/spriteboard/canvases',
  requireScopedPermission('admin:overview:view', 'spriteboard'),
  asyncHandler(listCanvasesHandler)
);
router.get(
  '/admin/spriteboard/canvases/:id',
  requireScopedPermission('admin:overview:view', 'spriteboard'),
  asyncHandler(getCanvasDetailHandler)
);
router.post(
  '/admin/spriteboard/canvases',
  requireScopedPermission('operations:manage', 'spriteboard'),
  asyncHandler(createCanvasHandler)
);
router.put(
  '/admin/spriteboard/canvases/:id',
  requireScopedPermission('operations:manage', 'spriteboard'),
  asyncHandler(updateCanvasHandler)
);
router.post(
  '/admin/spriteboard/canvases/:id/activate',
  requireScopedPermission('operations:manage', 'spriteboard'),
  asyncHandler(activateCanvasHandler)
);
router.post(
  '/admin/spriteboard/canvases/:id/deactivate',
  requireScopedPermission('operations:manage', 'spriteboard'),
  asyncHandler(deactivateCanvasHandler)
);
router.post(
  '/admin/spriteboard/canvases/:id/read-only',
  requireScopedPermission('operations:manage', 'spriteboard'),
  asyncHandler(toggleReadOnlyHandler)
);
router.post(
  '/admin/spriteboard/canvases/:id/expand',
  requireScopedPermission('operations:manage', 'spriteboard'),
  asyncHandler(expandCanvasHandler)
);
router.post(
  '/admin/spriteboard/canvases/:id/reset',
  requireScopedPermission('operations:manage', 'spriteboard'),
  asyncHandler(resetCanvasHandler)
);
router.put(
  '/admin/spriteboard/canvases/:id/palette',
  requireScopedPermission('operations:manage', 'spriteboard'),
  asyncHandler(updatePaletteHandler)
);
router.post(
  '/admin/spriteboard/canvases/:id/snapshots',
  requireScopedPermission('operations:manage', 'spriteboard'),
  asyncHandler(createManualSnapshotHandler)
);
router.post(
  '/admin/spriteboard/canvases/:id/participants/:userId/block',
  requireScopedPermission('operations:manage', 'spriteboard'),
  asyncHandler(updateParticipantBlockHandler)
);
router.post(
  '/admin/spriteboard/canvases/:id/scheduled-actions',
  requireScopedPermission('operations:manage', 'spriteboard'),
  asyncHandler(createScheduledActionHandler)
);
router.delete(
  '/admin/spriteboard/canvases/:id/scheduled-actions/:actionId',
  requireScopedPermission('operations:manage', 'spriteboard'),
  asyncHandler(cancelScheduledActionHandler)
);
router.delete(
  '/admin/spriteboard/canvases/:id',
  requireScopedPermission('operations:manage', 'spriteboard'),
  asyncHandler(deleteCanvasHandler)
);

export default router;
