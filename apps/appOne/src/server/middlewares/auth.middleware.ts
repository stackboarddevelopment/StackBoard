import crypto from 'crypto';
import { getRedisClient, isRedisReady } from '../config/redis.config.js';
import { pool } from '../config/database.config.js';
import type { PublicUser, UserRole } from '../services/auth.service.js';
import type { NextFunction, Request, Response } from 'express';
import type { ResultSetHeader, RowDataPacket } from 'mysql2';
import { roleHasPermission } from '../services/permission.service.js';

interface SessionUserRow extends RowDataPacket {
  created_at: string;
  email: string;
  id: number;
  role: UserRole;
  status: 'active' | 'disabled' | 'suspended';
  username: string;
  uuid: string;
}

const SESSION_CACHE_TTL_SECONDS = 3600;
const SESSION_PREFIX = 'app_one:session:';
const SESSION_TTL_SECONDS = 90 * 24 * 60 * 60;

function hashSessionToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

async function createAuthSession(user: PublicUser): Promise<string> {
  const token = crypto.randomBytes(32).toString('hex');
  const tokenHash = hashSessionToken(token);

  await pool.execute<ResultSetHeader>(
    'INSERT INTO admin_sessions (token_hash, user_id, expires_at) VALUES (?, ?, DATE_ADD(UTC_TIMESTAMP(), INTERVAL ? SECOND))',
    [tokenHash, user.id, SESSION_TTL_SECONDS]
  );

  if (isRedisReady()) {
    try {
      await getRedisClient().set(
        `${SESSION_PREFIX}${tokenHash}`,
        JSON.stringify({ id: user.id, role: user.role, uuid: user.uuid }),
        'EX',
        SESSION_CACHE_TTL_SECONDS
      );
    } catch {}
  }
  return token;
}

async function revokeAuthSession(token: string): Promise<void> {
  if (!token) return;
  const tokenHash = hashSessionToken(token);
  await pool.execute<ResultSetHeader>('DELETE FROM admin_sessions WHERE token_hash = ?', [tokenHash]);
  if (isRedisReady()) {
    try {
      await getRedisClient().del(`${SESSION_PREFIX}${tokenHash}`);
    } catch {}
  }
}

function extractBearerToken(req: Request): string {
  const authHeader = req.headers.authorization;
  if (!authHeader || typeof authHeader !== 'string') {
    return '';
  }
  const match = authHeader.match(/^Bearer\s+([a-f0-9]{64})$/i);
  return match ? match[1] : '';
}

async function requireAuth(req: Request, res: Response, next: NextFunction): Promise<void> {
  const token = extractBearerToken(req);
  if (!token) {
    res.status(401).json({
      code: 'UNAUTHORIZED',
      error: 'Authentication required.',
      ok: false,
    });
    return;
  }

  try {
    const tokenHash = hashSessionToken(token);
    let userId: number | null = null;

    if (isRedisReady()) {
      try {
        const raw = await getRedisClient().get(`${SESSION_PREFIX}${tokenHash}`);
        if (raw) {
          const parsed = JSON.parse(raw) as { id?: number };
          if (parsed && typeof parsed.id === 'number') {
            userId = parsed.id;
          }
        }
      } catch {}
    }

    if (userId === null) {
      const [sessionRows] = await pool.execute<Array<RowDataPacket & { user_id: number }>>(
        'SELECT user_id FROM admin_sessions WHERE token_hash = ? AND expires_at > UTC_TIMESTAMP() LIMIT 1',
        [tokenHash]
      );
      if (sessionRows.length === 0) {
        await pool.execute<ResultSetHeader>('DELETE FROM admin_sessions WHERE token_hash = ?', [tokenHash]);
        res.status(401).json({
          code: 'SESSION_EXPIRED',
          error: 'Session expired. Please sign in again.',
          ok: false,
        });
        return;
      }
      userId = Number(sessionRows[0].user_id);
      await pool.execute<ResultSetHeader>(
        'UPDATE admin_sessions SET expires_at = DATE_ADD(UTC_TIMESTAMP(), INTERVAL ? SECOND) WHERE token_hash = ?',
        [SESSION_TTL_SECONDS, tokenHash]
      );
    }

    const [rows] = await pool.execute<SessionUserRow[]>(
      'SELECT id, uuid, username, email, role, status, created_at FROM users WHERE id = ? LIMIT 1',
      [userId]
    );

    if (rows.length === 0 || rows[0].status !== 'active') {
      await revokeAuthSession(token);
      res.status(401).json({
        code: 'ACCOUNT_INACTIVE',
        error: 'Account is no longer active.',
        ok: false,
      });
      return;
    }

    if (isRedisReady()) {
      try {
        await getRedisClient().set(
          `${SESSION_PREFIX}${tokenHash}`,
          JSON.stringify({ id: rows[0].id, role: rows[0].role, uuid: rows[0].uuid }),
          'EX',
          SESSION_CACHE_TTL_SECONDS
        );
      } catch {}
    }

    (req as any).authUser = {
      created_at: rows[0].created_at,
      email: rows[0].email,
      id: rows[0].id,
      role: rows[0].role,
      status: rows[0].status,
      username: rows[0].username,
      uuid: rows[0].uuid,
    } as PublicUser;
    (req as any).authToken = token;
    next();
  } catch {
    res.status(500).json({
      code: 'INTERNAL_SERVER_ERROR',
      error: 'Failed to validate session.',
      ok: false,
    });
  }
}

function requirePermission(permissionCode: string) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    const authUser = (req as any).authUser as PublicUser | undefined;
    if (!authUser) {
      res.status(401).json({
        code: 'UNAUTHORIZED',
        error: 'Authentication required.',
        ok: false,
      });
      return;
    }

    try {
      const allowed = await roleHasPermission(authUser.role, permissionCode);
      if (!allowed) {
        res.status(403).json({
          code: 'FORBIDDEN',
          error: 'You do not have permission to perform this action.',
          ok: false,
          required_permission: permissionCode,
        });
        return;
      }
      next();
    } catch {
      res.status(500).json({
        code: 'INTERNAL_SERVER_ERROR',
        error: 'Failed to verify permissions.',
        ok: false,
      });
    }
  };
}

export {
  createAuthSession,
  extractBearerToken,
  requireAuth,
  requirePermission,
  revokeAuthSession,
  SESSION_TTL_SECONDS
};
