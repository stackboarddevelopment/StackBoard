import { asyncHandler } from '../middlewares/async.middleware.js';
import { createRateLimiter } from '../middlewares/rate-limit.middleware.js';
import {
  getActiveCanvasHandler,
  getActiveCanvasStateHandler,
  placeActiveCanvasPixelsHandler,
} from '../controllers/canvas.controller.js';
import { requireAuth } from '../middlewares/auth.middleware.js';
import { Router } from 'express';

const router = Router();

const pixelPlaceLimiter = createRateLimiter({
  keyPrefix: 'rl:spriteboard:pixels:place',
  maxRequests: 30,
  windowSeconds: 60,
});

router.get('/canvases/active', asyncHandler(getActiveCanvasHandler));
router.get('/canvases/active/state', asyncHandler(getActiveCanvasStateHandler));
router.post('/canvases/active/pixels', requireAuth, pixelPlaceLimiter, asyncHandler(placeActiveCanvasPixelsHandler));

export default router;
