import { asyncHandler } from '../middlewares/async.middleware.js';
import {
  confirmSupportPaymentHandler,
  createSupportIntentHandler,
} from '../controllers/support.controller.js';
import { Router } from 'express';
import { supportDonationRateLimiter } from '../middlewares/rate-limit.middleware.js';

const router = Router();

router.post('/support/create-intent', supportDonationRateLimiter, asyncHandler(createSupportIntentHandler));
router.post('/support/confirm', supportDonationRateLimiter, asyncHandler(confirmSupportPaymentHandler));

export default router;
