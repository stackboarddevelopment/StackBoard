import { asyncHandler } from '../middlewares/async.middleware.js';
import { createRateLimiter } from '../middlewares/rate-limit.middleware.js';
import { handleLogin, handleLogout, handleMe, handleRegister } from '../controllers/auth.controller.js';
import { requireAuth } from '../middlewares/auth.middleware.js';
import { Router } from 'express';

const router = Router();

const authLoginRateLimiter = createRateLimiter({
  keyPrefix: 'auth:login',
  maxRequests: 15,
  message: 'Too many login attempts. Please wait a few minutes before trying again.',
  windowSeconds: 900,
});

const authRegisterRateLimiter = createRateLimiter({
  keyPrefix: 'auth:register',
  maxRequests: 10,
  message: 'Too many registration attempts. Please wait a few minutes before trying again.',
  windowSeconds: 900,
});

router.post('/auth/register', authRegisterRateLimiter, asyncHandler(handleRegister));
router.post('/auth/login', authLoginRateLimiter, asyncHandler(handleLogin));
router.post('/auth/logout', asyncHandler(handleLogout));
router.get('/auth/me', requireAuth, asyncHandler(handleMe));

export default router;
