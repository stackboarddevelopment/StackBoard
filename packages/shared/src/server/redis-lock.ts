import crypto from 'crypto';
import type { Redis } from 'ioredis';

const RELEASE_LOCK_LUA = `
if redis.call('get', KEYS[1]) == ARGV[1] then
  return redis.call('del', KEYS[1])
end
return 0
`;

async function acquireDistributedLock(
  redis: Redis,
  lockKey: string,
  ttlSeconds: number
): Promise<string | null> {
  const token = crypto.randomUUID();
  const res = await redis.set(lockKey, token, 'EX', Math.max(1, ttlSeconds), 'NX');
  return res === 'OK' ? token : null;
}

async function releaseDistributedLock(redis: Redis, lockKey: string, token: string): Promise<void> {
  try {
    await redis.eval(RELEASE_LOCK_LUA, 1, lockKey, token);
  } catch {}
}

export {
  acquireDistributedLock,
  releaseDistributedLock
};
