import bcrypt from 'bcryptjs';
import { config } from '../config/env.config.js';
import crypto from 'crypto';
import { getClientIp } from '../utils/ip.util.js';
import { getRedisClient } from '../config/redis.config.js';
import type { MultiAccountSessionPayload, SessionAccount, UserPayload } from '../types/auth.types.js';
import type { Request, Response } from 'express';

function isProdHttpsCookie(): boolean {
  return config.nodeEnv === 'production' && Boolean(config.appUrl) && config.appUrl.startsWith('https://');
}

function getSessionCookieName(): string {
  const base = config.sessionCookieName || 'boardstack_admin_session';
  if (isProdHttpsCookie() && !base.startsWith('__Host-')) {
    return `__Host-${base}`;
  }
  return base;
}

const COOKIE_NAME = getSessionCookieName();
const MAX_CONCURRENT_ACCOUNTS = 3;
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const SESSION_TTL_SECONDS = 7 * 24 * 3600;

function getRequiredSessionSecret(): string {
  const secret = config.sessionSecret || '';
  if (secret.length < 32) {
    throw new Error('SESSION_SECRET must be configured with at least 32 characters.');
  }
  return secret;
}

interface ActiveAdminSessionRecord {
  browser: string;
  createdAt: number;
  ip: string;
  lastSeenAt: number;
  os: string;
  sid: string;
  userAgent: string;
}

function parseUserAgentSummary(ua: string): { browser: string; os: string } {
  const cleanUa = String(ua || '').trim();
  let browser = 'Browser';
  if (/Edg\//i.test(cleanUa)) browser = 'Microsoft Edge';
  else if (/OPR\//i.test(cleanUa) || /Opera/i.test(cleanUa)) browser = 'Opera';
  else if (/Chrome\//i.test(cleanUa) && !/Chromium/i.test(cleanUa)) browser = 'Chrome';
  else if (/Firefox\//i.test(cleanUa)) browser = 'Firefox';
  else if (/Safari\//i.test(cleanUa) && !/Chrome\//i.test(cleanUa)) browser = 'Safari';
  else if (/curl\//i.test(cleanUa)) browser = 'curl';

  let os = 'Unknown OS';
  if (/Windows NT/i.test(cleanUa)) os = 'Windows';
  else if (/Android/i.test(cleanUa)) os = 'Android';
  else if (/iPhone|iPad|iPod/i.test(cleanUa)) os = 'iOS';
  else if (/Mac OS X|Macintosh/i.test(cleanUa)) os = 'macOS';
  else if (/Linux/i.test(cleanUa)) os = 'Linux';

  return { browser, os };
}

async function registerOrTouchAdminSession(
  userId: number,
  sid: string,
  meta: { ip: string; userAgent: string }
): Promise<void> {
  if (!sid) return;
  try {
    const redis = getRedisClient();
    const key = `admin:sessions:${userId}`;
    const existingRaw = await redis.hget(key, sid);
    const now = Date.now();
    let createdAt = now;
    if (existingRaw) {
      try {
        const parsed = JSON.parse(existingRaw) as Partial<ActiveAdminSessionRecord>;
        if (typeof parsed.createdAt === 'number' && parsed.createdAt > 0) {
          createdAt = parsed.createdAt;
        }
      } catch {}
    }
    const summary = parseUserAgentSummary(meta.userAgent);
    const record: ActiveAdminSessionRecord = {
      browser: summary.browser,
      createdAt,
      ip: meta.ip || '',
      lastSeenAt: now,
      os: summary.os,
      sid,
      userAgent: meta.userAgent || '',
    };
    await redis.hset(key, sid, JSON.stringify(record));
    await redis.expire(key, SESSION_TTL_SECONDS);
  } catch {}
}

async function listActiveAdminSessions(
  userId: number,
  currentSid?: string
): Promise<Array<ActiveAdminSessionRecord & { isCurrent: boolean }>> {
  try {
    const redis = getRedisClient();
    const key = `admin:sessions:${userId}`;
    const [rawMap, globalRevokedAt] = await Promise.all([
      redis.hgetall(key),
      redis.get(`user:session_revoked:${userId}`),
    ]);
    const revokedBefore = globalRevokedAt ? Number(globalRevokedAt) : 0;
    const now = Date.now();
    const sids = Object.keys(rawMap || {});
    if (sids.length === 0) return [];

    const revokedFlags = await Promise.all(
      sids.map((sid) => redis.get(`admin:session_revoked:${userId}:${sid}`))
    );

    const results: Array<ActiveAdminSessionRecord & { isCurrent: boolean }> = [];
    const staleSids: string[] = [];

    for (let i = 0; i < sids.length; i++) {
      const sid = sids[i];
      if (revokedFlags[i]) {
        staleSids.push(sid);
        continue;
      }
      try {
        const parsed = JSON.parse(rawMap[sid]) as ActiveAdminSessionRecord;
        const isExpired = !parsed.lastSeenAt || now - parsed.lastSeenAt > SESSION_TTL_MS;
        const isBeforeGlobalRevoke = revokedBefore > 0 && parsed.createdAt < revokedBefore && sid !== currentSid;
        if (isExpired || isBeforeGlobalRevoke) {
          staleSids.push(sid);
          continue;
        }
        results.push({
          ...parsed,
          isCurrent: Boolean(currentSid && sid === currentSid),
        });
      } catch {
        staleSids.push(sid);
      }
    }

    if (staleSids.length > 0) {
      await redis.hdel(key, ...staleSids);
    }

    results.sort((a, b) => {
      if (a.isCurrent !== b.isCurrent) return a.isCurrent ? -1 : 1;
      return b.lastSeenAt - a.lastSeenAt;
    });

    return results;
  } catch {
    return [];
  }
}

async function revokeSpecificAdminSession(userId: number, targetSid: string): Promise<boolean> {
  if (!targetSid) return false;
  try {
    const redis = getRedisClient();
    const removed = await redis.hdel(`admin:sessions:${userId}`, targetSid);
    await redis.set(`admin:session_revoked:${userId}:${targetSid}`, '1', 'EX', SESSION_TTL_SECONDS);
    return removed > 0;
  } catch {
    return false;
  }
}

async function revokeOtherAdminSessions(userId: number, currentSid?: string): Promise<number> {
  try {
    const redis = getRedisClient();
    const now = Date.now();
    await redis.set(`user:session_revoked:${userId}`, now, 'EX', SESSION_TTL_SECONDS);
    const key = `admin:sessions:${userId}`;
    const sids = await redis.hkeys(key);
    const others = sids.filter((sid) => sid !== currentSid);
    if (others.length > 0) {
      await redis.hdel(key, ...others);
    }
    return others.length;
  } catch {
    return 0;
  }
}

async function removeAdminSessionRecord(userId: number, sid?: string): Promise<void> {
  if (!sid) return;
  try {
    const redis = getRedisClient();
    await redis.hdel(`admin:sessions:${userId}`, sid);
  } catch {}
}

async function hashPassword(password: string): Promise<string> {
  const salt = await bcrypt.genSalt(10);
  return bcrypt.hash(password, salt);
}

async function verifyPassword(password: string, hash: string): Promise<boolean> {
  return bcrypt.compare(password, hash);
}

function createMultiAccountToken(session: MultiAccountSessionPayload): string {
  const now = Date.now();
  const sessionWithMeta: MultiAccountSessionPayload = {
    ...session,
    exp: session.exp || now + SESSION_TTL_MS,
    iat: session.iat || now,
  };
  const payloadStr = JSON.stringify(sessionWithMeta);
  const payloadBase64 = Buffer.from(payloadStr, 'utf-8').toString('base64url');
  const signature = crypto.createHmac('sha256', getRequiredSessionSecret()).update(payloadBase64).digest('base64url');
  return `${payloadBase64}.${signature}`;
}

function verifyMultiAccountToken(token: string): MultiAccountSessionPayload | null {
  try {
    const parts = token.split('.');
    if (parts.length !== 2) return null;

    const [payloadBase64, signature] = parts;
    const expectedSignature = crypto.createHmac('sha256', getRequiredSessionSecret()).update(payloadBase64).digest('base64url');

    if (
      signature.length !== expectedSignature.length ||
      !crypto.timingSafeEqual(Buffer.from(signature), Buffer.from(expectedSignature))
    ) {
      return null;
    }

    const payloadStr = Buffer.from(payloadBase64, 'base64url').toString('utf-8');
    const parsed = JSON.parse(payloadStr);

    if (parsed && typeof parsed === 'object') {
      if (typeof parsed.exp !== 'number' || !Number.isFinite(parsed.exp) || Date.now() > parsed.exp) {
        return null;
      }

      if (Array.isArray(parsed.accounts) && typeof parsed.activeId === 'number') {
        return parsed as MultiAccountSessionPayload;
      }
    }
    return null;
  } catch {
    return null;
  }
}

function getMultiAccountSession(req: Request): MultiAccountSessionPayload | null {
  if ((req as any)._cachedMultiAccountSession) {
    return (req as any)._cachedMultiAccountSession;
  }

  const token = req.cookies?.[COOKIE_NAME];
  if (!token) return null;

  const session = verifyMultiAccountToken(token);
  if (session) {
    (req as any)._cachedMultiAccountSession = session;
  }
  return session;
}

function setMultiAccountCookie(res: Response, session: MultiAccountSessionPayload): void {
  if (res.headersSent) return;
  const token = createMultiAccountToken(session);
  res.cookie(COOKIE_NAME, token, {
    httpOnly: true,
    maxAge: SESSION_TTL_MS,
    path: '/',
    sameSite: 'lax',
    secure: isProdHttpsCookie(),
  });
}

function clearSessionCookie(res: Response): void {
  if (res.headersSent) return;
  res.clearCookie(COOKIE_NAME, {
    httpOnly: true,
    path: '/',
    sameSite: 'lax',
    secure: isProdHttpsCookie(),
  });
}

async function addAccountToSession(
  res: Response,
  req: Request,
  user: UserPayload
): Promise<MultiAccountSessionPayload> {
  const existingSession = getMultiAccountSession(req);
  const now = Date.now();

  const accountSid = crypto.randomUUID();
  const accountEntry: SessionAccount = {
    avatar_url: user.avatar_url ?? null,
    email: user.email,
    google_connected: Boolean(user.google_connected),
    google_email: user.google_email || null,
    has_password: Boolean(user.has_password),
    iat: now,
    id: user.id,
    last_accessed: now,
    permissions: Array.isArray(user.permissions) ? user.permissions : [],
    roles: Array.isArray(user.roles) ? user.roles : [],
    sid: accountSid,
    status: user.status || 'active',
    two_factor_enabled: Boolean(user.two_factor_enabled),
    username: user.username,
  };

  const clientIp = getClientIp(req);
  const userAgent = String(req.headers['user-agent'] || '');

  if (!existingSession) {
    const newSession: MultiAccountSessionPayload = {
      accounts: [accountEntry],
      activeId: user.id,
      exp: now + SESSION_TTL_MS,
      iat: now,
      sid: accountSid,
    };
    (req as any)._cachedMultiAccountSession = newSession;
    setMultiAccountCookie(res, newSession);
    void registerOrTouchAdminSession(user.id, accountSid, { ip: clientIp, userAgent });
    return newSession;
  }

  const accounts = [...existingSession.accounts];
  const existingIndex = accounts.findIndex((a) => a.id === user.id);

  if (existingIndex >= 0) {
    accounts[existingIndex] = {
      ...accounts[existingIndex],
      ...accountEntry,
      iat: now,
      last_accessed: now,
      sid: accountSid,
    };
  } else {
    if (accounts.length >= MAX_CONCURRENT_ACCOUNTS) {
      accounts.sort((a, b) => (a.last_accessed || 0) - (b.last_accessed || 0));
      accounts.shift();
    }
    accounts.push(accountEntry);
  }

  const updatedSession: MultiAccountSessionPayload = {
    ...existingSession,
    accounts,
    activeId: user.id,
    exp: now + SESSION_TTL_MS,
    sid: accountSid,
  };

  (req as any)._cachedMultiAccountSession = updatedSession;
  setMultiAccountCookie(res, updatedSession);
  void registerOrTouchAdminSession(user.id, accountSid, { ip: clientIp, userAgent });
  return updatedSession;
}

async function switchAccountInSession(
  res: Response,
  req: Request,
  targetUserId: number
): Promise<{ accounts: SessionAccount[]; activeUser: SessionAccount | null; success: boolean }> {
  const session = getMultiAccountSession(req);
  if (!session) {
    return { accounts: [], activeUser: null, success: false };
  }

  const target = session.accounts.find((a) => a.id === targetUserId);
  if (!target) {
    return { accounts: session.accounts, activeUser: null, success: false };
  }

  target.last_accessed = Date.now();
  session.activeId = targetUserId;
  const activeSid = target.sid || session.sid || crypto.randomUUID();
  target.sid = activeSid;
  session.sid = activeSid;
  (req as any)._cachedMultiAccountSession = session;
  setMultiAccountCookie(res, session);
  void registerOrTouchAdminSession(targetUserId, activeSid, {
    ip: getClientIp(req),
    userAgent: String(req.headers['user-agent'] || ''),
  });

  return { accounts: session.accounts, activeUser: target, success: true };
}

function updateActiveAccountInSession(
  res: Response,
  req: Request,
  updatedData: Partial<UserPayload>,
  options?: { refreshIssuedAt?: boolean }
): string | undefined {
  const session = getMultiAccountSession(req);
  if (!session) return undefined;

  const idx = session.accounts.findIndex((a) => a.id === session.activeId);
  if (idx >= 0) {
    const now = Date.now();
    session.accounts[idx] = {
      ...session.accounts[idx],
      ...updatedData,
      last_accessed: now,
    };
    const nextSid = session.accounts[idx].sid || session.sid || crypto.randomUUID();
    session.accounts[idx].sid = nextSid;
    session.sid = nextSid;
    if (options?.refreshIssuedAt) {
      const refreshedSid = crypto.randomUUID();
      session.accounts[idx].iat = now + 1;
      session.accounts[idx].sid = refreshedSid;
      session.sid = refreshedSid;
      session.exp = now + SESSION_TTL_MS;
    }
    (req as any)._cachedMultiAccountSession = session;
    setMultiAccountCookie(res, session);
    return session.accounts[idx].sid;
  }
  return session.sid;
}

async function removeAccountFromSession(
  res: Response,
  req: Request,
  userId?: number
): Promise<{ accounts: SessionAccount[]; activeUser: SessionAccount | null; remainingCount: number }> {
  const session = getMultiAccountSession(req);
  if (!session) {
    clearSessionCookie(res);
    return { accounts: [], activeUser: null, remainingCount: 0 };
  }

  const idToRemove = userId ?? session.activeId;
  session.accounts = session.accounts.filter((a) => a.id !== idToRemove);

  if (session.accounts.length === 0) {
    clearSessionCookie(res);
    (req as any)._cachedMultiAccountSession = null;
    return { accounts: [], activeUser: null, remainingCount: 0 };
  }

  if (session.activeId === idToRemove) {
    session.accounts.sort((a, b) => (b.last_accessed || 0) - (a.last_accessed || 0));
    session.activeId = session.accounts[0].id;
  }

  (req as any)._cachedMultiAccountSession = session;
  setMultiAccountCookie(res, session);
  const activeUser = session.accounts.find((a) => a.id === session.activeId) || session.accounts[0];
  return { accounts: session.accounts, activeUser, remainingCount: session.accounts.length };
}

export {
  COOKIE_NAME,
  MAX_CONCURRENT_ACCOUNTS,
  SESSION_TTL_SECONDS,
  addAccountToSession,
  clearSessionCookie,
  createMultiAccountToken,
  getMultiAccountSession,
  hashPassword,
  listActiveAdminSessions,
  registerOrTouchAdminSession,
  removeAccountFromSession,
  removeAdminSessionRecord,
  revokeOtherAdminSessions,
  revokeSpecificAdminSession,
  setMultiAccountCookie,
  switchAccountInSession,
  updateActiveAccountInSession,
  verifyMultiAccountToken,
  verifyPassword
};

export type {
  ActiveAdminSessionRecord
};
