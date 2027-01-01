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
    appCode: config.appCode || 'app_one',
    getRedisClient: () => getRedisClient() as any,
    keyGenerator: options.keyGenerator || ((req: Request) => getClientIp(req)),
    keyPrefix: options.keyPrefix.replace(/^rl:/, ''),
    maxRequests: options.maxRequests,
    message: options.message,
    trustCloudflare: config.trustCloudflare,
    windowSeconds: options.windowSeconds,
  });
}

const generalApiRateLimiter = createRateLimiter({
  keyPrefix: 'api:general',
  maxRequests: 60,
  windowSeconds: 60,
});

export {
  createRateLimiter,
  generalApiRateLimiter
};
