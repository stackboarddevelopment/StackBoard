import { clearSessionCookie, getMultiAccountSession } from '../services/auth.service.js';
import { getRedisClient } from '../config/redis.config.js';
import { getUserStatusById } from '../services/user.service.js';
import { MemoryLruCache, onCacheInvalidation, publishCacheInvalidation, singleflight } from '../utils/cache.util.js';
import type { NextFunction, Request, Response } from 'express';
import type { SessionAccount } from '../types/auth.types.js';

const AUTH_STATUS_L1_TTL_MS = 15000;
const AUTH_STATUS_REDIS_TTL_SECONDS = 600;
const authStatusL1 = new MemoryLruCache<{ revokedAt: number; sidRevoked: boolean; status: string }>({
  maxBytes: 512 * 1024,
  maxEntries: 2048,
});

onCacheInvalidation((msg) => {
  if (msg.scope === 'user' && typeof msg.userId === 'number') {
    authStatusL1.deleteByPrefix(`${msg.userId}:`);
  }
});

function getCurrentUser(req: Request): SessionAccount | null {
  const session = getMultiAccountSession(req);
  if (!session || !Array.isArray(session.accounts) || session.accounts.length === 0) {
    return null;
  }
  const active = session.accounts.find((a) => a.id === session.activeId);
  return active || session.accounts[0] || null;
}

function getLinkedAccounts(req: Request): SessionAccount[] {
  const session = getMultiAccountSession(req);
  if (!session || !Array.isArray(session.accounts)) {
    return [];
  }
  return session.accounts;
}

async function getValidatedCurrentUser(req: Request, res?: Response): Promise<SessionAccount | null> {
  if ((req as any)._validatedCurrentUser !== undefined) {
    return (req as any)._validatedCurrentUser;
  }

  const user = getCurrentUser(req);
  if (!user || typeof user.id !== 'number') {
    (req as any)._validatedCurrentUser = null;
    return null;
  }

  const session = getMultiAccountSession(req);
  const accountIat = typeof user.iat === 'number' ? user.iat : session?.iat;
  const accountSid = typeof user.sid === 'string' ? user.sid : '';
  const l1Key = `${user.id}:${accountSid}`;
  const l1Cached = authStatusL1.get(l1Key);

  if (l1Cached) {
    if (l1Cached.sidRevoked || (l1Cached.revokedAt > 0 && accountIat && accountIat < l1Cached.revokedAt)) {
      if (res) {
        clearSessionCookie(res);
      }
      (req as any)._validatedCurrentUser = null;
      return null;
    }
    if (l1Cached.status === 'active') {
      (req as any)._validatedCurrentUser = user;
      return user;
    }
    if (res) {
      clearSessionCookie(res);
    }
    (req as any)._validatedCurrentUser = null;
    return null;
  }

  let cachedStatus: string | null = null;
  let revokedAt: string | null = null;
  let sidRevoked = false;

  try {
    const redis = getRedisClient();
    const keys = [`user:session_revoked:${user.id}`, `user:auth_status:${user.id}`];
    if (accountSid) {
      keys.push(`session:revoked:${user.id}:${accountSid}`);
    }
    const values = await redis.mget(...keys);
    revokedAt = values[0];
    cachedStatus = values[1];
    sidRevoked = Boolean(accountSid && values[2]);
  } catch {}

  const revokedTs = revokedAt ? Number(revokedAt) : 0;

  if (sidRevoked || (revokedTs > 0 && accountIat && accountIat < revokedTs)) {
    authStatusL1.set(l1Key, { revokedAt: revokedTs, sidRevoked, status: cachedStatus || 'active' }, 64, AUTH_STATUS_L1_TTL_MS);
    if (res) {
      clearSessionCookie(res);
    }
    (req as any)._validatedCurrentUser = null;
    return null;
  }

  if (cachedStatus === 'active') {
    authStatusL1.set(l1Key, { revokedAt: revokedTs, sidRevoked: false, status: 'active' }, 64, AUTH_STATUS_L1_TTL_MS);
    (req as any)._validatedCurrentUser = user;
    return user;
  }

  if (cachedStatus && cachedStatus !== 'active') {
    authStatusL1.set(l1Key, { revokedAt: revokedTs, sidRevoked: false, status: cachedStatus }, 64, AUTH_STATUS_L1_TTL_MS);
    if (res) {
      clearSessionCookie(res);
    }
    (req as any)._validatedCurrentUser = null;
    return null;
  }

  const status = await singleflight(`user:status:${user.id}`, () => getUserStatusById(user.id));

  if (!status) {
    if (res) {
      clearSessionCookie(res);
    }
    (req as any)._validatedCurrentUser = null;
    return null;
  }

  authStatusL1.set(l1Key, { revokedAt: revokedTs, sidRevoked: false, status }, 64, AUTH_STATUS_L1_TTL_MS);

  try {
    const redis = getRedisClient();
    await redis.set(`user:auth_status:${user.id}`, status, 'EX', AUTH_STATUS_REDIS_TTL_SECONDS);
  } catch {}

  if (status !== 'active') {
    if (res) {
      clearSessionCookie(res);
    }
    (req as any)._validatedCurrentUser = null;
    return null;
  }

  (req as any)._validatedCurrentUser = user;
  return user;
}

async function resetAuthStatusCache(userId: number): Promise<void> {
  authStatusL1.deleteByPrefix(`${userId}:`);
  try {
    const redis = getRedisClient();
    await redis.del(`user:auth_status:${userId}`);
    await publishCacheInvalidation({ scope: 'user', userId });
  } catch {}
}

async function requireAuth(req: Request, res: Response, next: NextFunction): Promise<void> {
  const user = await getValidatedCurrentUser(req, res);
  if (!user) {
    res.status(401).json({ error: 'Authentication required.', ok: false });
    return;
  }
  next();
}

function requirePermission(permissionName: string) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    const user = await getValidatedCurrentUser(req, res);
    if (!user) {
      res.status(401).json({ error: 'Authentication required.', ok: false });
      return;
    }
    const permissions = Array.isArray(user.permissions) ? user.permissions : [];
    if (!permissions.includes(permissionName)) {
      res.status(403).json({ error: 'Access denied: insufficient permissions.', ok: false });
      return;
    }
    next();
  };
}

function requireRole(roleName: string) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    const user = await getValidatedCurrentUser(req, res);
    if (!user) {
      res.status(401).json({ error: 'Authentication required.', ok: false });
      return;
    }
    const roles = Array.isArray(user.roles) ? user.roles : [];
    const normalizedTarget = roleName.trim().toUpperCase();
    const hasMatch = roles.some((r) => {
      const norm = String(r).trim().toUpperCase();
      return norm === normalizedTarget || (normalizedTarget === 'ADMIN' && (norm === 'SUPER_ADMIN' || norm === 'PLATFORM_ADMIN'));
    });
    if (!hasMatch) {
      res.status(403).json({ error: 'Access denied: insufficient role privileges.', ok: false });
      return;
    }
    next();
  };
}

export {
  getCurrentUser,
  getLinkedAccounts,
  getValidatedCurrentUser,
  requireAuth,
  requirePermission,
  requireRole,
  resetAuthStatusCache
};
