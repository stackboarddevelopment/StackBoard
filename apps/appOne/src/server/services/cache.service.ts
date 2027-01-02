import { getRedisClient, isRedisReady } from '../config/redis.config.js';

const CACHE_PREFIX = 'app_one:cache:';
const LOCK_PREFIX = 'app_one:lock:';
const PUBLIC_RAFFLES_LIST_KEY = 'raffles:public:list';
const VERSION_PREFIX = 'app_one:ver:';

async function getCachedJson<T>(key: string): Promise<T | null> {
  if (!isRedisReady()) return null;
  try {
    const raw = await getRedisClient().get(`${CACHE_PREFIX}${key}`);
    if (!raw) return null;
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

async function setCachedJson<T>(key: string, value: T, ttlSeconds: number): Promise<void> {
  if (!isRedisReady() || ttlSeconds <= 0) return;
  try {
    await getRedisClient().set(`${CACHE_PREFIX}${key}`, JSON.stringify(value), 'EX', Math.ceil(ttlSeconds));
  } catch {}
}

async function deleteCacheKeys(...keys: string[]): Promise<void> {
  if (!isRedisReady() || keys.length === 0) return;
  try {
    const fullKeys = keys.map((k) => `${CACHE_PREFIX}${k}`);
    await getRedisClient().del(...fullKeys);
  } catch {}
}

async function getCacheVersion(scopeKey: string): Promise<number> {
  if (!isRedisReady()) return 1;
  try {
    const raw = await getRedisClient().get(`${VERSION_PREFIX}${scopeKey}`);
    const parsed = raw ? Number(raw) : 1;
    return Number.isInteger(parsed) && parsed > 0 ? parsed : 1;
  } catch {
    return 1;
  }
}

async function bumpCacheVersion(scopeKey: string): Promise<number> {
  if (!isRedisReady()) return 1;
  try {
    return await getRedisClient().incr(`${VERSION_PREFIX}${scopeKey}`);
  } catch {
    return 1;
  }
}

async function tryAcquireCacheLock(lockKey: string, ttlSeconds: number): Promise<boolean> {
  if (!isRedisReady()) return true;
  try {
    const res = await getRedisClient().set(`${LOCK_PREFIX}${lockKey}`, '1', 'EX', Math.max(1, Math.ceil(ttlSeconds)), 'NX');
    return res === 'OK';
  } catch {
    return true;
  }
}

async function releaseCacheLock(lockKey: string): Promise<void> {
  if (!isRedisReady()) return;
  try {
    await getRedisClient().del(`${LOCK_PREFIX}${lockKey}`);
  } catch {}
}

async function invalidatePublicRafflesList(): Promise<void> {
  await deleteCacheKeys(PUBLIC_RAFFLES_LIST_KEY);
}

async function invalidateBuyerProfileCache(phoneLast10: string): Promise<void> {
  if (!phoneLast10) return;
  await deleteCacheKeys(`buyer:phone:${phoneLast10}`);
}

async function invalidateRaffleCache(raffleId: number, raffleUuid?: string): Promise<void> {
  const tasks: Array<Promise<unknown>> = [
    bumpCacheVersion(`raffle:${raffleId}`),
    deleteCacheKeys(PUBLIC_RAFFLES_LIST_KEY),
  ];
  if (raffleUuid) {
    tasks.push(
      deleteCacheKeys(
        `raffle:public:${raffleUuid}`,
        `raffle:uuid:${raffleUuid}`
      )
    );
  }
  await Promise.allSettled(tasks);
}

export {
  bumpCacheVersion,
  deleteCacheKeys,
  getCachedJson,
  getCacheVersion,
  invalidateBuyerProfileCache,
  invalidatePublicRafflesList,
  invalidateRaffleCache,
  PUBLIC_RAFFLES_LIST_KEY,
  releaseCacheLock,
  setCachedJson,
  tryAcquireCacheLock
};
