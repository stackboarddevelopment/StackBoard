import bcrypt from 'bcryptjs';
import { config } from '../config/env.config.js';
import crypto from 'crypto';
import type { MultiAccountSessionPayload, SessionAccount, UserPayload } from '../types/auth.types.js';
import type { Request, Response } from 'express';

function isProdHttpsCookie(): boolean {
  return config.nodeEnv === 'production' && Boolean(config.appUrl) && config.appUrl.startsWith('https://');
}

function getSessionCookieName(): string {
  const base = config.sessionCookieName || 'boardstack_app_template_session';
  if (isProdHttpsCookie() && !base.startsWith('__Host-')) {
    return `__Host-${base}`;
  }
  return base;
}

const COOKIE_NAME = getSessionCookieName();
const MAX_CONCURRENT_ACCOUNTS = 3;
const SESSION_RENEW_THRESHOLD_MS = 24 * 60 * 60 * 1000;
const SESSION_TTL_MS = 90 * 24 * 60 * 60 * 1000;
const SESSION_TTL_SECONDS = 90 * 24 * 3600;

function getAccountExpiration(account: SessionAccount, sessionExp?: number): number {
  if (typeof account.exp === 'number' && Number.isFinite(account.exp)) {
    return account.exp;
  }
  if (typeof sessionExp === 'number' && Number.isFinite(sessionExp)) {
    return sessionExp;
  }
  return 0;
}

function isAccountExpired(account: SessionAccount, sessionExp?: number, now = Date.now()): boolean {
  const exp = getAccountExpiration(account, sessionExp);
  return exp <= 0 || now > exp;
}

function computeSessionExpiration(accounts: SessionAccount[], fallbackExp: number): number {
  return accounts.reduce((maxExp, acc) => Math.max(maxExp, getAccountExpiration(acc, fallbackExp)), 0) || fallbackExp;
}

function backfillLegacyAccountExpirations(accounts: SessionAccount[], previousSessionExp?: number): void {
  if (typeof previousSessionExp !== 'number' || !Number.isFinite(previousSessionExp)) {
    return;
  }
  for (const acc of accounts) {
    if (typeof acc.exp !== 'number' || !Number.isFinite(acc.exp)) {
      acc.exp = previousSessionExp;
    }
  }
}

async function hashPassword(password: string): Promise<string> {
  const salt = await bcrypt.genSalt(10);
  return bcrypt.hash(password, salt);
}

async function verifyPassword(password: string, hash: string): Promise<boolean> {
  return bcrypt.compare(password, hash);
}

function createMultiAccountToken(session: MultiAccountSessionPayload): string {
  if (!config.sessionSecret) {
    throw new Error('Session secret is not configured.');
  }
  const now = Date.now();
  const sessionWithMeta: MultiAccountSessionPayload = {
    ...session,
    exp: session.exp || now + SESSION_TTL_MS,
    iat: session.iat || now,
  };
  const payloadStr = JSON.stringify(sessionWithMeta);
  const payloadBase64 = Buffer.from(payloadStr, 'utf-8').toString('base64url');
  const signature = crypto.createHmac('sha256', config.sessionSecret).update(payloadBase64).digest('base64url');
  return `${payloadBase64}.${signature}`;
}

function verifyMultiAccountToken(token: string): MultiAccountSessionPayload | null {
  if (!config.sessionSecret) {
    return null;
  }
  try {
    const parts = token.split('.');
    if (parts.length !== 2) return null;

    const [payloadBase64, signature] = parts;
    const expectedSignature = crypto.createHmac('sha256', config.sessionSecret).update(payloadBase64).digest('base64url');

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
  const now = Date.now();
  const targetExp = typeof session.exp === 'number' && Number.isFinite(session.exp)
    ? session.exp
    : now + SESSION_TTL_MS;
  const token = createMultiAccountToken(session);
  res.cookie(COOKIE_NAME, token, {
    httpOnly: true,
    maxAge: Math.max(0, targetExp - now),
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

  const accountEntry: SessionAccount = {
    avatar_url: user.avatar_url ?? null,
    email: user.email,
    exp: now + SESSION_TTL_MS,
    google_connected: Boolean(user.google_connected),
    google_email: user.google_email || null,
    has_password: Boolean(user.has_password),
    iat: now,
    id: user.id,
    last_accessed: now,
    storage_limit_bytes: user.storage_limit_bytes || 5368709120,
    storage_used_bytes: user.storage_used_bytes || 0,
    subscription_tier: user.subscription_tier || 'free',
    two_factor_enabled: Boolean(user.two_factor_enabled),
    username: user.username,
  };

  if (!existingSession) {
    const newSession: MultiAccountSessionPayload = {
      accounts: [accountEntry],
      activeId: user.id,
      exp: now + SESSION_TTL_MS,
      iat: now,
    };
    (req as any)._cachedMultiAccountSession = newSession;
    setMultiAccountCookie(res, newSession);
    return newSession;
  }

  const clonedAccounts = existingSession.accounts.map((a) => ({ ...a }));
  backfillLegacyAccountExpirations(clonedAccounts, existingSession.exp);
  const accounts = clonedAccounts.filter((a) => a.id === user.id || !isAccountExpired(a, existingSession.exp, now));
  const existingIndex = accounts.findIndex((a) => a.id === user.id);

  if (existingIndex >= 0) {
    accounts[existingIndex] = {
      ...accounts[existingIndex],
      ...accountEntry,
      last_accessed: now,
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
    exp: computeSessionExpiration(accounts, now + SESSION_TTL_MS),
    iat: now,
  };

  (req as any)._cachedMultiAccountSession = updatedSession;
  setMultiAccountCookie(res, updatedSession);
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

  const now = Date.now();
  if (isAccountExpired(target, session.exp, now)) {
    return { accounts: session.accounts, activeUser: null, success: false };
  }

  backfillLegacyAccountExpirations(session.accounts, session.exp);
  target.last_accessed = now;
  target.exp = now + SESSION_TTL_MS;
  session.activeId = targetUserId;
  session.exp = computeSessionExpiration(session.accounts, now + SESSION_TTL_MS);
  (req as any)._cachedMultiAccountSession = session;
  setMultiAccountCookie(res, session);

  return { accounts: session.accounts, activeUser: target, success: true };
}

function updateActiveAccountInSession(
  res: Response,
  req: Request,
  updatedData: Partial<UserPayload>,
  options?: { refreshIssuedAt?: boolean }
): void {
  const session = getMultiAccountSession(req);
  if (!session) return;

  const idx = session.accounts.findIndex((a) => a.id === session.activeId);
  if (idx >= 0) {
    const now = Date.now();
    session.accounts[idx] = {
      ...session.accounts[idx],
      ...updatedData,
      last_accessed: now,
    };
    if (options?.refreshIssuedAt) {
      backfillLegacyAccountExpirations(session.accounts, session.exp);
      session.accounts[idx].iat = now;
      session.accounts[idx].exp = now + SESSION_TTL_MS;
      session.iat = now;
      session.exp = computeSessionExpiration(session.accounts, now + SESSION_TTL_MS);
    }
    (req as any)._cachedMultiAccountSession = session;
    setMultiAccountCookie(res, session);
  }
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

  const now = Date.now();
  const idToRemove = userId ?? session.activeId;
  backfillLegacyAccountExpirations(session.accounts, session.exp);
  session.accounts = session.accounts.filter((a) => a.id !== idToRemove && !isAccountExpired(a, session.exp, now));

  if (session.accounts.length === 0) {
    clearSessionCookie(res);
    (req as any)._cachedMultiAccountSession = null;
    return { accounts: [], activeUser: null, remainingCount: 0 };
  }

  if (session.activeId === idToRemove) {
    session.accounts.sort((a, b) => (b.last_accessed || 0) - (a.last_accessed || 0));
    session.activeId = session.accounts[0].id;
  }

  session.exp = computeSessionExpiration(session.accounts, session.exp || now);
  (req as any)._cachedMultiAccountSession = session;
  setMultiAccountCookie(res, session);
  const activeUser = session.accounts.find((a) => a.id === session.activeId) || session.accounts[0];
  return { accounts: session.accounts, activeUser, remainingCount: session.accounts.length };
}

function renewSessionIfNeeded(req: Request, res: Response): boolean {
  if (res.headersSent) return false;
  const session = getMultiAccountSession(req);
  if (!session) return false;

  const idx = session.accounts.findIndex((a) => a.id === session.activeId);
  if (idx < 0) return false;

  const now = Date.now();
  const activeExp = getAccountExpiration(session.accounts[idx], session.exp);
  if (activeExp <= now) return false;

  const remainingMs = activeExp - now;
  if (remainingMs > SESSION_TTL_MS - SESSION_RENEW_THRESHOLD_MS) {
    return false;
  }

  backfillLegacyAccountExpirations(session.accounts, session.exp);
  session.accounts[idx].exp = now + SESSION_TTL_MS;
  session.accounts[idx].last_accessed = now;
  session.exp = computeSessionExpiration(session.accounts, now + SESSION_TTL_MS);
  (req as any)._cachedMultiAccountSession = session;
  setMultiAccountCookie(res, session);
  return true;
}

export {
  COOKIE_NAME,
  MAX_CONCURRENT_ACCOUNTS,
  SESSION_RENEW_THRESHOLD_MS,
  SESSION_TTL_MS,
  SESSION_TTL_SECONDS,
  addAccountToSession,
  clearSessionCookie,
  createMultiAccountToken,
  getMultiAccountSession,
  hashPassword,
  isAccountExpired,
  removeAccountFromSession,
  renewSessionIfNeeded,
  setMultiAccountCookie,
  switchAccountInSession,
  updateActiveAccountInSession,
  verifyMultiAccountToken,
  verifyPassword
};
