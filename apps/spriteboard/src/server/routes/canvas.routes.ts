import { asyncHandler } from '../middlewares/async.middleware.js';
import {
  confirmPixelPaymentHandler,
  createPixelPaymentIntentHandler,
  getActiveCanvasHandler,
  getSnapshotDataHandler,
  getSnapshotHandler,
  getSnapshotImageHandler,
  listSnapshotsHandler,
} from '../controllers/canvas.controller.js';
import { Router } from 'express';

const router = Router();

router.get('/canvas/active', asyncHandler(getActiveCanvasHandler));
router.post('/canvas/pixels/payment-intent', asyncHandler(createPixelPaymentIntentHandler));
router.post('/canvas/pixels/confirm', asyncHandler(confirmPixelPaymentHandler));
router.get('/snapshots', asyncHandler(listSnapshotsHandler));
router.get('/snapshots/:uuid', asyncHandler(getSnapshotHandler));
router.get('/snapshots/:uuid/image', asyncHandler(getSnapshotImageHandler));
router.get('/snapshots/:uuid/data', asyncHandler(getSnapshotDataHandler));

export default router;
