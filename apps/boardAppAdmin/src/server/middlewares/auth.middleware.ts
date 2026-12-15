import type { AdminAccessSummary, SessionAccount } from '../types/auth.types.js';
import {
  clearSessionCookie,
  getMultiAccountSession,
  isAccountExpired,
  renewSessionIfNeeded,
} from '../services/auth.service.js';
import { findUserById } from '../services/user.service.js';
import { getAdminAccessSummary, hasPermissionInScope } from '../services/admin-rbac.service.js';
import { getRedisClient } from '../config/redis.config.js';
import { logger } from '../utils/logger.js';
import type { NextFunction, Request, Response } from 'express';

interface ValidatedAdminSession {
  accounts: SessionAccount[];
  adminContext: AdminAccessSummary;
  user: SessionAccount;
}

function getCurrentUser(req: Request): SessionAccount | null {
  const session = getMultiAccountSession(req);
  if (!session || !Array.isArray(session.accounts) || session.accounts.length === 0) {
    return null;
  }
  const active = session.accounts.find((a) => a.id === session.activeId);
  const candidate = active || session.accounts[0] || null;
  if (!candidate || isAccountExpired(candidate, session.exp)) {
    return null;
  }
  return candidate;
}

function getLinkedAccounts(req: Request): SessionAccount[] {
  const session = getMultiAccountSession(req);
  if (!session || !Array.isArray(session.accounts)) {
    return [];
  }
  return session.accounts.filter((a) => !isAccountExpired(a, session.exp));
}

interface CachedAdminUserRecord {
  avatar_url: string | null;
  email: string;
  google_connected: boolean;
  google_email: string | null;
  has_password: boolean;
  id: number;
  status: string;
  two_factor_enabled: boolean;
  username: string;
}

async function getValidatedAdminSession(
  req: Request,
  res?: Response
): Promise<ValidatedAdminSession | null> {
  if ((req as any)._validatedAdminSession !== undefined) {
    return (req as any)._validatedAdminSession;
  }

  const sessionUser = getCurrentUser(req);
  if (!sessionUser || typeof sessionUser.id !== 'number') {
    (req as any)._validatedAdminSession = null;
    return null;
  }

  const session = getMultiAccountSession(req);
  const effectiveIat = typeof sessionUser.iat === 'number' ? sessionUser.iat : session?.iat;
  const effectiveSid = sessionUser.sid || session?.sid;

  let cachedAuthStatus: string | null = null;
  let cachedUserJson: string | null = null;
  let redisError = false;

  try {
    const redis = getRedisClient();
    const keys = [
      `user:session_revoked:${sessionUser.id}`,
      `user:auth_status:${sessionUser.id}`,
      `user:cache:board_app_admin:${sessionUser.id}`,
    ];
    if (effectiveSid) {
      keys.push(`admin:session_revoked:${sessionUser.id}:${effectiveSid}`);
    }
    const values = await redis.mget(...keys);
    const revokedAt = values[0];
    cachedAuthStatus = values[1];
    cachedUserJson = values[2];
    const sidRevoked = effectiveSid ? values[3] : null;

    if ((revokedAt && effectiveIat && effectiveIat < Number(revokedAt)) || sidRevoked) {
      if (res) {
        clearSessionCookie(res);
      }
      (req as any)._validatedAdminSession = null;
      return null;
    }
  } catch (err) {
    redisError = true;
    logger.auth.warn(`[AdminAuth] Redis auth check failed for user ${sessionUser.id}, falling back to database`, err);
  }

  if (cachedAuthStatus && cachedAuthStatus !== 'active') {
    if (res) {
      clearSessionCookie(res);
    }
    (req as any)._validatedAdminSession = null;
    return null;
  }

  let profileRecord: CachedAdminUserRecord | null = null;
  if (!redisError && cachedAuthStatus === 'active' && cachedUserJson) {
    try {
      const parsed = JSON.parse(cachedUserJson) as Partial<CachedAdminUserRecord>;
      if (parsed && parsed.id === sessionUser.id && parsed.status === 'active') {
        profileRecord = {
          avatar_url: parsed.avatar_url ?? null,
          email: String(parsed.email || ''),
          google_connected: Boolean(parsed.google_connected),
          google_email: parsed.google_email || null,
          has_password: Boolean(parsed.has_password),
          id: Number(parsed.id),
          status: String(parsed.status),
          two_factor_enabled: Boolean(parsed.two_factor_enabled),
          username: String(parsed.username || ''),
        };
      }
    } catch {}
  }

  if (!profileRecord) {
    const dbUser = await findUserById(sessionUser.id);
    if (!dbUser || dbUser.status !== 'active') {
      if (dbUser?.status) {
        try {
          await getRedisClient().set(`user:auth_status:${sessionUser.id}`, dbUser.status, 'EX', 60);
        } catch {}
      }
      if (res) {
        clearSessionCookie(res);
      }
      (req as any)._validatedAdminSession = null;
      return null;
    }

    profileRecord = {
      avatar_url: dbUser.avatar_url ?? null,
      email: dbUser.email,
      google_connected: Boolean(dbUser.google_id),
      google_email: dbUser.google_email || null,
      has_password: Boolean(dbUser.password_hash),
      id: dbUser.id,
      status: dbUser.status,
      two_factor_enabled: Boolean(dbUser.two_factor_enabled),
      username: dbUser.username,
    };

    try {
      const redis = getRedisClient();
      const pipeline = redis.pipeline();
      pipeline.set(`user:auth_status:${dbUser.id}`, dbUser.status, 'EX', 60);
      pipeline.set(`user:cache:board_app_admin:${dbUser.id}`, JSON.stringify(profileRecord), 'EX', 60);
      await pipeline.exec();
    } catch {}
  }

  const adminContext = await getAdminAccessSummary(profileRecord.id);
  if (!adminContext.hasAdminAccess) {
    if (res) {
      clearSessionCookie(res);
    }
    (req as any)._validatedAdminSession = null;
    return null;
  }

  if (res) {
    renewSessionIfNeeded(req, res);
  }

  const primaryRoles = Array.from(
    new Set(adminContext.accessibleScopes.flatMap((s) => s.roles))
  ).sort();
  const primaryPermissions = Array.from(
    new Set(adminContext.accessibleScopes.flatMap((s) => s.permissions))
  ).sort();

  const liveUser: SessionAccount = {
    avatar_url: profileRecord.avatar_url,
    email: profileRecord.email,
    google_connected: profileRecord.google_connected,
    google_email: profileRecord.google_email,
    has_password: profileRecord.has_password,
    id: profileRecord.id,
    last_accessed: sessionUser.last_accessed || Date.now(),
    permissions: primaryPermissions,
    roles: primaryRoles,
    status: profileRecord.status,
    two_factor_enabled: profileRecord.two_factor_enabled,
    username: profileRecord.username,
  };

  const validated: ValidatedAdminSession = {
    accounts: getLinkedAccounts(req),
    adminContext,
    user: liveUser,
  };
  (req as any)._validatedAdminSession = validated;
  return validated;
}

async function requireAdminAuth(req: Request, res: Response, next: NextFunction): Promise<void> {
  const validated = await getValidatedAdminSession(req, res);
  if (!validated) {
    res.status(401).json({ error: 'Administrative authentication required.', ok: false });
    return;
  }
  (req as any).adminSession = validated;
  next();
}

function getRequestedScope(req: Request): string {
  const fromQuery = typeof req.query.app === 'string' ? req.query.app : (typeof req.query.scope === 'string' ? req.query.scope : '');
  const fromBody = typeof req.body?.appCode === 'string'
    ? req.body.appCode
    : (typeof req.body?.targetScope === 'string'
      ? req.body.targetScope
      : (typeof req.body?.scope === 'string' ? req.body.scope : ''));
  const fromParams = typeof req.params?.appCode === 'string' ? req.params.appCode : '';
  return (fromQuery || fromBody || fromParams || 'global').trim();
}

function requireScopedPermission(permissionCode: string, fixedScope?: string) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    const validated = (req as any).adminSession as ValidatedAdminSession | undefined
      || await getValidatedAdminSession(req, res);

    if (!validated) {
      res.status(401).json({ error: 'Administrative authentication required.', ok: false });
      return;
    }

    (req as any).adminSession = validated;
    const scopeCode = fixedScope || getRequestedScope(req);

    if (!hasPermissionInScope(validated.adminContext, scopeCode, permissionCode)) {
      res.status(403).json({
        error: 'Access denied: insufficient permissions for the selected application scope.',
        ok: false,
      });
      return;
    }

    next();
  };
}

export {
  getCurrentUser,
  getLinkedAccounts,
  getRequestedScope,
  getValidatedAdminSession,
  requireAdminAuth,
  requireScopedPermission
};

export type {
  ValidatedAdminSession
};
