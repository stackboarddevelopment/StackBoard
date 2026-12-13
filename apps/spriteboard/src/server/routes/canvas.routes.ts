import { asyncHandler } from '../middlewares/async.middleware.js';
import {
  getActiveCanvasHandler,
  getSnapshotHandler,
  getSnapshotPreviewHandler,
  getSnapshotTimelapseHandler,
  listSnapshotsHandler,
} from '../controllers/canvas.controller.js';
import { Router } from 'express';

const router = Router();

router.get('/canvas/active', asyncHandler(getActiveCanvasHandler));
router.get('/snapshots', asyncHandler(listSnapshotsHandler));
router.get('/snapshots/:uuid', asyncHandler(getSnapshotHandler));
router.get('/snapshots/:uuid/preview', asyncHandler(getSnapshotPreviewHandler));
router.get('/snapshots/:uuid/timelapse', asyncHandler(getSnapshotTimelapseHandler));

export default router;
