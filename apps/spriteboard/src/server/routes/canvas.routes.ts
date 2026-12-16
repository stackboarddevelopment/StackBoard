import { asyncHandler } from '../middlewares/async.middleware.js';
import {
  confirmPixelPaymentHandler,
  createPixelPaymentIntentHandler,
  getActiveCanvasHandler,
} from '../controllers/canvas.controller.js';
import { Router } from 'express';

const router = Router();

router.get('/canvas/active', asyncHandler(getActiveCanvasHandler));
router.post('/canvas/pixels/payment-intent', asyncHandler(createPixelPaymentIntentHandler));
router.post('/canvas/pixels/confirm', asyncHandler(confirmPixelPaymentHandler));

export default router;
