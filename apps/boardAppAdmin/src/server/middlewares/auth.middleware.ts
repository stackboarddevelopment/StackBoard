import { clearSessionCookie, getMultiAccountSession } from '../services/auth.service.js';
import { findUserById } from '../services/user.service.js';
import { getRedisClient } from '../config/redis.config.js';
import type { NextFunction, Request, Response } from 'express';
import type { SessionAccount } from '../types/auth.types.js';

interface ValidatedAdminSession {
  accounts: SessionAccount[];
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

  const liveUser: SessionAccount = {
    avatar_url: dbUser.avatar_url ?? null,
    email: dbUser.email,
    google_connected: Boolean(dbUser.google_id),
    google_email: dbUser.google_email || null,
    has_password: Boolean(dbUser.password_hash),
    id: dbUser.id,
    last_accessed: sessionUser.last_accessed || Date.now(),
    status: dbUser.status,
    two_factor_enabled: Boolean(dbUser.two_factor_enabled),
    username: dbUser.username,
  };

  return {
    accounts: getLinkedAccounts(req),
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

export {
  getCurrentUser,
  getLinkedAccounts,
  getValidatedAdminSession,
  requireAdminAuth
};

export type {
  ValidatedAdminSession
};
