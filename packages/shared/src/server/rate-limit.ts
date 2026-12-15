import { getClientIp } from './ip.js';
import { logger } from './logger.js';
import type { NextFunction, Request, Response } from 'express';
import type { Redis } from 'ioredis';

interface SharedRateLimitOptions {
  appCode: string;
  getRedisClient: () => Redis;
  keyGenerator?: (req: Request) => string;
  keyPrefix: string;
  maxRequests: number;
  message?: string;
  trustCloudflare?: boolean;
  windowSeconds: number;
}

interface MemoryEntry {
  count: number;
  expiresAt: number;
}

const MAX_MEMORY_STORE_SIZE = 10000;
const memoryStore = new Map<string, MemoryEntry>();

const ATOMIC_RATE_LIMIT_LUA = `
local current = redis.call('INCR', KEYS[1])
if current == 1 then
  redis.call('PEXPIRE', KEYS[1], ARGV[1])
  return {current, tonumber(ARGV[1])}
end
local pttl = redis.call('PTTL', KEYS[1])
if pttl < 0 then
  redis.call('PEXPIRE', KEYS[1], ARGV[1])
  pttl = tonumber(ARGV[1])
end
return {current, pttl}
`;

setInterval(() => {
  const now = Date.now();
  for (const [key, entry] of memoryStore.entries()) {
    if (entry.expiresAt <= now) {
      memoryStore.delete(key);
    }
  }
}, 300000).unref();

function createSharedRateLimiter(options: SharedRateLimitOptions) {
  const {
    appCode,
    getRedisClient,
    keyGenerator = (req: Request) => getClientIp(req, { trustCloudflare: options.trustCloudflare }),
    keyPrefix,
    maxRequests,
    message,
    windowSeconds,
  } = options;

  const windowMs = Math.max(1000, windowSeconds * 1000);
  const cleanNamespace = (appCode || 'default').replace(/[^a-zA-Z0-9_-]/g, '_');

  return async function rateLimitMiddleware(req: Request, res: Response, next: NextFunction): Promise<void> {
    const identifier = keyGenerator(req);
    const redisKey = `rl:${cleanNamespace}:${keyPrefix}:${identifier}`;
    let count = 0;
    let ttlSeconds = windowSeconds;

    try {
      const redis = getRedisClient();
      const result = (await redis.eval(ATOMIC_RATE_LIMIT_LUA, 1, redisKey, String(windowMs))) as [number, number];
      count = Number(result?.[0]) || 1;
      const pttl = Number(result?.[1]);
      ttlSeconds = Number.isFinite(pttl) && pttl > 0 ? Math.max(1, Math.ceil(pttl / 1000)) : windowSeconds;
    } catch (redisErr: unknown) {
      const errMsg = redisErr instanceof Error ? redisErr.message : String(redisErr);
      logger.system.warn(`Redis rate limit error, using memory fallback for key ${redisKey}: ${errMsg}`);

      const now = Date.now();
      const existing = memoryStore.get(redisKey);

      if (existing && existing.expiresAt > now) {
        existing.count += 1;
        count = existing.count;
        ttlSeconds = Math.max(1, Math.ceil((existing.expiresAt - now) / 1000));
      } else {
        count = 1;
        ttlSeconds = windowSeconds;
        if (memoryStore.size >= MAX_MEMORY_STORE_SIZE) {
          for (const [k, entry] of memoryStore.entries()) {
            if (entry.expiresAt <= now) {
              memoryStore.delete(k);
            }
          }
          if (memoryStore.size >= MAX_MEMORY_STORE_SIZE) {
            const oldestKey = memoryStore.keys().next().value;
            if (oldestKey !== undefined) {
              memoryStore.delete(oldestKey);
            }
          }
        }
        memoryStore.set(redisKey, {
          count: 1,
          expiresAt: now + windowMs,
        });
      }
    }

    const remaining = Math.max(0, maxRequests - count);

    res.setHeader('RateLimit-Limit', maxRequests);
    res.setHeader('RateLimit-Remaining', remaining);
    res.setHeader('RateLimit-Reset', ttlSeconds);

    if (count > maxRequests) {
      res.setHeader('Retry-After', ttlSeconds);

      const minutes = Math.ceil(ttlSeconds / 60);
      const timeDescription = minutes > 1 ? `${minutes} minutes` : `${ttlSeconds} seconds`;
      const finalMessage = message || `Too many requests. Please wait ${timeDescription} before trying again.`;

      logger.auth.warn(
        `[RateLimit] Blocked request from ${identifier} on ${req.method} ${req.originalUrl}. Count: ${count}/${maxRequests}. Window: ${windowSeconds}s.`
      );

      res.status(429).json({
        error: finalMessage,
        ok: false,
        retryAfterSeconds: ttlSeconds,
      });
      return;
    }

    next();
  };
}

export {
  createSharedRateLimiter
};

export type {
  SharedRateLimitOptions
};
