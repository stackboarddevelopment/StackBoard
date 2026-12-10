import { clearSessionCookie, getMultiAccountSession } from '../services/auth.service.js';
import { getRedisClient } from '../config/redis.config.js';
import { getUserStatusById } from '../services/user.service.js';
import type { NextFunction, Request, Response } from 'express';
import type { SessionAccount } from '../types/auth.types.js';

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
  let cachedStatus: string | null = null;
  let revokedAt: string | null = null;

  try {
    const redis = getRedisClient();
    const values = await redis.mget(`user:session_revoked:${user.id}`, `user:auth_status:${user.id}`);
    revokedAt = values[0];
    cachedStatus = values[1];
  } catch {
    (req as any)._validatedCurrentUser = null;
    return null;
  }

  if (revokedAt && session?.iat && session.iat < Number(revokedAt)) {
    if (res) {
      clearSessionCookie(res);
    }
    (req as any)._validatedCurrentUser = null;
    return null;
  }

  if (cachedStatus === 'active') {
    (req as any)._validatedCurrentUser = user;
    return user;
  }

  if (cachedStatus && cachedStatus !== 'active') {
    if (res) {
      clearSessionCookie(res);
    }
    (req as any)._validatedCurrentUser = null;
    return null;
  }

  const status = await getUserStatusById(user.id);
  if (status) {
    try {
      const redis = getRedisClient();
      await redis.set(`user:auth_status:${user.id}`, status, 'EX', 60);
    } catch {}
  }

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
  try {
    const redis = getRedisClient();
    await redis.del(`user:auth_status:${userId}`);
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
