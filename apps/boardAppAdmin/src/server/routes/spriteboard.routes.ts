import {
  activateCanvasHandler,
  createCanvasHandler,
  deleteCanvasHandler,
  listCanvasesHandler,
  updateCanvasHandler,
} from '../controllers/spriteboard-canvases.controller.js';
import { asyncHandler } from '../middlewares/async.middleware.js';
import { createRateLimiter } from '../middlewares/rate-limit.middleware.js';
import { requireAdminAuth } from '../middlewares/auth.middleware.js';
import { Router } from 'express';

const router = Router();

const canvasMutationLimiter = createRateLimiter({
  keyPrefix: 'rl:admin:spriteboard:canvases',
  maxRequests: 60,
  windowSeconds: 60,
});

router.use('/spriteboard', requireAdminAuth);

router.get('/spriteboard/canvases', asyncHandler(listCanvasesHandler));
router.post('/spriteboard/canvases', canvasMutationLimiter, asyncHandler(createCanvasHandler));
router.patch('/spriteboard/canvases/:uuid', canvasMutationLimiter, asyncHandler(updateCanvasHandler));
router.post('/spriteboard/canvases/:uuid/activate', canvasMutationLimiter, asyncHandler(activateCanvasHandler));
router.delete('/spriteboard/canvases/:uuid', canvasMutationLimiter, asyncHandler(deleteCanvasHandler));

export default router;
