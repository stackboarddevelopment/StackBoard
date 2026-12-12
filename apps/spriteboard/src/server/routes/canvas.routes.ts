import { asyncHandler } from '../middlewares/async.middleware.js';
import { canvasReadRateLimiter } from '../middlewares/rate-limit.middleware.js';
import {
  getCanvasByUuidHandler,
  getCanvasSnapshotHandler,
  listCanvasesHandler,
} from '../controllers/canvas.controller.js';
import { Router } from 'express';

const router = Router();

router.get('/canvases', canvasReadRateLimiter, asyncHandler(listCanvasesHandler));
router.get('/canvases/:uuid', canvasReadRateLimiter, asyncHandler(getCanvasByUuidHandler));
router.get('/canvases/:uuid/snapshot', canvasReadRateLimiter, asyncHandler(getCanvasSnapshotHandler));

export default router;
