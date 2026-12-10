import type { AdminAccessSummary, SessionAccount } from '../types/auth.types.js';
import { clearSessionCookie, getMultiAccountSession } from '../services/auth.service.js';
import { findUserById } from '../services/user.service.js';
import { getAdminAccessSummary, hasPermissionInScope } from '../services/admin-rbac.service.js';
import { getRedisClient } from '../config/redis.config.js';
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
  return active || session.accounts[0] || null;
}

function getLinkedAccounts(req: Request): SessionAccount[] {
  const session = getMultiAccountSession(req);
  if (!session || !Array.isArray(session.accounts)) {
    return [];
  }
  return session.accounts;
}

async function getValidatedAdminSession(
  req: Request,
  res?: Response
): Promise<ValidatedAdminSession | null> {
  const sessionUser = getCurrentUser(req);
  if (!sessionUser || typeof sessionUser.id !== 'number') {
    return null;
  }

  const dbUser = await findUserById(sessionUser.id);
  if (!dbUser || dbUser.status !== 'active') {
    if (res) {
      clearSessionCookie(res);
    }
    return null;
  }

  const session = getMultiAccountSession(req);
  if (session) {
    try {
      const redis = getRedisClient();
      const effectiveIat = typeof sessionUser.iat === 'number' ? sessionUser.iat : session.iat;
      if (effectiveIat) {
        const revokedAt = await redis.get(`user:session_revoked:${sessionUser.id}`);
        if (revokedAt && effectiveIat < Number(revokedAt)) {
          if (res) {
            clearSessionCookie(res);
          }
          return null;
        }
      }
      const effectiveSid = sessionUser.sid || session.sid;
      if (effectiveSid) {
        const sidRevoked = await redis.get(`admin:session_revoked:${sessionUser.id}:${effectiveSid}`);
        if (sidRevoked) {
          if (res) {
            clearSessionCookie(res);
          }
          return null;
        }
      }
    } catch {
      return null;
    }
  }

  const adminContext = await getAdminAccessSummary(dbUser.id);
  if (!adminContext.hasAdminAccess) {
    if (res) {
      clearSessionCookie(res);
    }
    return null;
  }

  const primaryRoles = Array.from(
    new Set(adminContext.accessibleScopes.flatMap((s) => s.roles))
  ).sort();
  const primaryPermissions = Array.from(
    new Set(adminContext.accessibleScopes.flatMap((s) => s.permissions))
  ).sort();

  const liveUser: SessionAccount = {
    avatar_url: dbUser.avatar_url ?? null,
    email: dbUser.email,
    google_connected: Boolean(dbUser.google_id),
    google_email: dbUser.google_email || null,
    has_password: Boolean(dbUser.password_hash),
    id: dbUser.id,
    last_accessed: sessionUser.last_accessed || Date.now(),
    permissions: primaryPermissions,
    roles: primaryRoles,
    status: dbUser.status,
    two_factor_enabled: Boolean(dbUser.two_factor_enabled),
    username: dbUser.username,
  };

  return {
    accounts: getLinkedAccounts(req),
    adminContext,
    user: liveUser,
  };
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
