import { config } from '../config/env.config.js';
import { createSharedRateLimiter } from '@boardstack/shared/server';
import { getClientIp } from '../utils/ip.util.js';
import { getRedisClient } from '../config/redis.config.js';
import type { Request } from 'express';

interface RateLimitOptions {
  keyGenerator?: (req: Request) => string;
  keyPrefix: string;
  maxRequests: number;
  message?: string;
  windowSeconds: number;
}

function createRateLimiter(options: RateLimitOptions) {
  return createSharedRateLimiter({
    appCode: config.appCode || 'admin',
    getRedisClient: () => getRedisClient() as any,
    keyGenerator: options.keyGenerator,
    keyPrefix: options.keyPrefix.replace(/^rl:admin:/, '').replace(/^rl:/, ''),
    maxRequests: options.maxRequests,
    message: options.message,
    trustCloudflare: config.trustCloudflare,
    windowSeconds: options.windowSeconds,
  });
}

const getAdminActorOrIpKey = (req: Request): string => {
  const adminReq = req as Request & { adminSession?: { user?: { id?: number } }; user?: { id?: number } };
  const actorId = adminReq.adminSession?.user?.id || adminReq.user?.id;
  return actorId ? `user:${actorId}` : getClientIp(req);
};

const authLoginRateLimiter = createRateLimiter({
  keyPrefix: 'auth:login',
  maxRequests: 5,
  message: 'Too many failed login attempts. For security, please wait 15 minutes before trying again.',
  windowSeconds: 900,
});

const authForgotPasswordRateLimiter = createRateLimiter({
  keyPrefix: 'auth:forgot-pwd',
  maxRequests: 4,
  message: 'Too many password reset requests. Please wait 15 minutes.',
  windowSeconds: 900,
});

const authResetPasswordRateLimiter = createRateLimiter({
  keyPrefix: 'auth:reset-pwd',
  maxRequests: 5,
  message: 'Too many password reset attempts. Please wait 15 minutes.',
  windowSeconds: 900,
});

const generalAuthRateLimiter = createRateLimiter({
  keyPrefix: 'auth:general',
  maxRequests: 60,
  windowSeconds: 60,
});

const adminMutationRateLimiter = createRateLimiter({
  keyGenerator: getAdminActorOrIpKey,
  keyPrefix: 'mutate',
  maxRequests: 60,
  message: 'Too many admin actions. Please slow down briefly.',
  windowSeconds: 60,
});

export {
  adminMutationRateLimiter,
  authForgotPasswordRateLimiter,
  authLoginRateLimiter,
  authResetPasswordRateLimiter,
  createRateLimiter,
  generalAuthRateLimiter
};
