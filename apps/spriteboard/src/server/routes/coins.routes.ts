import { asyncHandler } from '../middlewares/async.middleware.js';
import {
  confirmCoinPaymentHandler,
  createCoinIntentHandler,
  getCoinPackagesHandler,
  getCoinShopHandler,
  getCoinsBalanceHandler,
  purchaseContentPackHandler,
  purchaseGadgetPackHandler,
  purchaseHqShieldHandler,
  purchasePixelLimitHandler,
} from '../controllers/coins.controller.js';
import { requireAuth } from '../middlewares/auth.middleware.js';
import { Router } from 'express';
import { subscriptionRateLimiter, subscriptionReadRateLimiter } from '../middlewares/rate-limit.middleware.js';

const router = Router();

router.get('/coins/packages', asyncHandler(getCoinPackagesHandler));
router.get('/coins/shop', subscriptionReadRateLimiter, asyncHandler(getCoinShopHandler));
router.post('/coins/shop/pixel-limit', requireAuth, subscriptionRateLimiter, asyncHandler(purchasePixelLimitHandler));
router.post('/coins/shop/content', requireAuth, subscriptionRateLimiter, asyncHandler(purchaseContentPackHandler));
router.post('/coins/shop/gadget', requireAuth, subscriptionRateLimiter, asyncHandler(purchaseGadgetPackHandler));
router.post('/coins/shop/hq-shield', requireAuth, subscriptionRateLimiter, asyncHandler(purchaseHqShieldHandler));
router.get('/coins/balance', requireAuth, subscriptionReadRateLimiter, asyncHandler(getCoinsBalanceHandler));
router.post('/coins/create-intent', requireAuth, subscriptionRateLimiter, asyncHandler(createCoinIntentHandler));
router.post('/coins/confirm', requireAuth, subscriptionRateLimiter, asyncHandler(confirmCoinPaymentHandler));

export default router;
