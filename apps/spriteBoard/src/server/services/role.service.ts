import { centralPool } from '../config/database.config.js';
import { config } from '../config/env.config.js';
import { getRedisClient } from '../config/redis.config.js';
import { MemoryLruCache, singleflight } from '../utils/cache.util.js';
import type { ResultSetHeader, RowDataPacket } from 'mysql2';

interface AppRow extends RowDataPacket {
  allow_self_registration: number;
  base_url: string | null;
  code: string;
  db_name: string | null;
  description: string | null;
  icon: string;
  id: number;
  is_active: number;
  is_admin_app: number;
  name: string;
  slug: string;
}

interface PermissionRow extends RowDataPacket {
  category: string;
  code: string;
  created_at: string;
  description: string | null;
  id: number;
  name: string;
  scope_type: string;
}

interface RoleRow extends RowDataPacket {
  can_access_admin: number;
  category: string;
  code: string;
  created_at: string;
  default_scope: string;
  description: string | null;
  id: number;
  is_default: number;
  name: string;
  updated_at: string;
}

interface AppEnrollmentResult {
  allowed: boolean;
  appId: number | null;
  status: string;
}

const CATALOG_L1_TTL_MS = 300000;
const CATALOG_REDIS_TTL_SECONDS = 3600;
const appCache = new MemoryLruCache<AppRow>({ defaultTtlMs: 60000, maxBytes: 256 * 1024, maxEntries: 32 });
const rolesCatalogL1 = new MemoryLruCache<RoleRow[]>({ maxBytes: 512 * 1024, maxEntries: 2 });
const permissionsCatalogL1 = new MemoryLruCache<PermissionRow[]>({ maxBytes: 512 * 1024, maxEntries: 2 });

function getConfiguredAppCode(): string {
  return config.appCode || 'spriteboard';
}

async function getAppByCode(appCode = getConfiguredAppCode()): Promise<AppRow | null> {
  const cleanCode = appCode.trim();
  if (!cleanCode) return null;

  const cached = appCache.get(cleanCode);
  if (cached) {
    return cached;
  }

  const [rows] = await centralPool.execute<AppRow[]>(
    'SELECT * FROM apps WHERE code = ? LIMIT 1',
    [cleanCode]
  );
  if (!rows[0]) {
    return null;
  }
  appCache.set(cleanCode, rows[0], 256);
  return rows[0];
}

async function getCurrentAppId(): Promise<number | null> {
  const app = await getAppByCode(getConfiguredAppCode());
  return app ? app.id : null;
}

async function ensureUserAppEnrollment(
  userId: number,
  appCode = getConfiguredAppCode(),
  enrolledVia: 'admin_assigned' | 'auto_sso' | 'google_oauth' | 'seed' | 'self_register' = 'auto_sso'
): Promise<AppEnrollmentResult> {
  const app = await getAppByCode(appCode);
  if (!app || !app.is_active) {
    return { allowed: false, appId: null, status: 'app_unavailable' };
  }

  const [rows] = await centralPool.execute<RowDataPacket[]>(
    'SELECT id, status FROM user_apps WHERE user_id = ? AND app_id = ? LIMIT 1',
    [userId, app.id]
  );

  if (rows.length > 0) {
    const currentStatus = String(rows[0].status || 'active');
    if (currentStatus === 'suspended' || currentStatus === 'revoked') {
      return { allowed: false, appId: app.id, status: currentStatus };
    }
    await centralPool.execute(
      `UPDATE user_apps
       SET status = 'active',
           first_access_at = COALESCE(first_access_at, CURRENT_TIMESTAMP),
           last_access_at = CURRENT_TIMESTAMP
       WHERE user_id = ? AND app_id = ?`,
      [userId, app.id]
    );
    return { allowed: true, appId: app.id, status: 'active' };
  }

  if (!app.allow_self_registration) {
    return { allowed: false, appId: app.id, status: 'not_enrolled' };
  }

  const conn = await centralPool.getConnection();
  try {
    await conn.beginTransaction();

    await conn.execute(
      `INSERT IGNORE INTO user_apps (user_id, app_id, status, enrolled_via, first_access_at, last_access_at)
       VALUES (?, ?, 'active', ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)`,
      [userId, app.id, enrolledVia]
    );

    await conn.execute(
      `INSERT IGNORE INTO user_roles (user_id, role_id, app_id)
       SELECT ?, id, ? FROM roles WHERE is_default = TRUE LIMIT 1`,
      [userId, app.id]
    );

    await conn.commit();
    return { allowed: true, appId: app.id, status: 'active' };
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
}

async function getUserRoles(userId: number, appId?: number | null): Promise<string[]> {
  const resolvedAppId = appId !== undefined ? appId : await getCurrentAppId();
  const [rows] = await centralPool.execute<RowDataPacket[]>(
    `SELECT DISTINCT r.code
     FROM roles r
     INNER JOIN user_roles ur ON ur.role_id = r.id
     WHERE ur.user_id = ?
       AND (ur.app_id IS NULL OR (? IS NOT NULL AND ur.app_id = ?))
       AND (ur.expires_at IS NULL OR ur.expires_at > CURRENT_TIMESTAMP)
     ORDER BY r.code ASC`,
    [userId, resolvedAppId, resolvedAppId]
  );
  return rows.map((row) => String(row.code));
}

async function getUserPermissions(userId: number, appId?: number | null): Promise<string[]> {
  const resolvedAppId = appId !== undefined ? appId : await getCurrentAppId();
  const [rows] = await centralPool.execute<RowDataPacket[]>(
    `SELECT DISTINCT p.code
     FROM permissions p
     INNER JOIN role_permissions rp ON rp.permission_id = p.id
     INNER JOIN user_roles ur ON ur.role_id = rp.role_id
     WHERE ur.user_id = ?
       AND (ur.app_id IS NULL OR (? IS NOT NULL AND ur.app_id = ?))
       AND (ur.expires_at IS NULL OR ur.expires_at > CURRENT_TIMESTAMP)
     ORDER BY p.code ASC`,
    [userId, resolvedAppId, resolvedAppId]
  );
  return rows.map((row) => String(row.code));
}

async function assignUserRole(
  userId: number,
  roleCode: string,
  assignedBy: number | null = null,
  appId: number | null = null
): Promise<boolean> {
  const [roles] = await centralPool.execute<RoleRow[]>(
    'SELECT id FROM roles WHERE UPPER(code) = ? LIMIT 1',
    [roleCode.trim().toUpperCase()]
  );
  if (roles.length === 0) {
    return false;
  }
  const roleId = roles[0].id;
  const [result] = await centralPool.execute<ResultSetHeader>(
    `INSERT INTO user_roles (user_id, role_id, app_id, assigned_by)
     VALUES (?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE assigned_by = VALUES(assigned_by)`,
    [userId, roleId, appId, assignedBy]
  );
  return result.affectedRows > 0;
}

async function removeUserRole(
  userId: number,
  roleCode: string,
  appId: number | null = null
): Promise<boolean> {
  const [roles] = await centralPool.execute<RoleRow[]>(
    'SELECT id FROM roles WHERE UPPER(code) = ? LIMIT 1',
    [roleCode.trim().toUpperCase()]
  );
  if (roles.length === 0) {
    return false;
  }
  const roleId = roles[0].id;
  const [result] = await centralPool.execute<ResultSetHeader>(
    appId === null
      ? 'DELETE FROM user_roles WHERE user_id = ? AND role_id = ? AND app_id IS NULL'
      : 'DELETE FROM user_roles WHERE user_id = ? AND role_id = ? AND app_id = ?',
    appId === null ? [userId, roleId] : [userId, roleId, appId]
  );
  return result.affectedRows > 0;
}

async function hasRole(userId: number, roleCode: string, appId?: number | null): Promise<boolean> {
  const roles = await getUserRoles(userId, appId);
  const target = roleCode.trim().toUpperCase();
  return roles.some((r) => {
    const norm = r.toUpperCase();
    return norm === target || (target === 'ADMIN' && (norm === 'SUPER_ADMIN' || norm === 'PLATFORM_ADMIN'));
  });
}

async function hasPermission(userId: number, permissionCode: string, appId?: number | null): Promise<boolean> {
  const permissions = await getUserPermissions(userId, appId);
  return permissions.includes(permissionCode.trim());
}

async function ensureDefaultUserRole(userId: number, appId?: number | null): Promise<void> {
  const resolvedAppId = appId !== undefined ? appId : await getCurrentAppId();
  if (!resolvedAppId) return;
  await centralPool.execute(
    `INSERT IGNORE INTO user_roles (user_id, role_id, app_id)
     SELECT ?, id, ? FROM roles WHERE is_default = TRUE LIMIT 1`,
    [userId, resolvedAppId]
  );
}

async function getAllRoles(): Promise<RoleRow[]> {
  const cacheKey = 'catalog:roles';
  const l1Roles = rolesCatalogL1.get(cacheKey);
  if (l1Roles) {
    return l1Roles;
  }

  return singleflight(cacheKey, async () => {
    const l1Retry = rolesCatalogL1.get(cacheKey);
    if (l1Retry) {
      return l1Retry;
    }

    try {
      const redis = getRedisClient();
      const cached = await redis.get(cacheKey);
      if (cached) {
        const parsed = JSON.parse(cached) as RoleRow[];
        rolesCatalogL1.set(cacheKey, parsed, Buffer.byteLength(cached, 'utf8'), CATALOG_L1_TTL_MS);
        return parsed;
      }
    } catch {}

    const [rows] = await centralPool.execute<RoleRow[]>(
      'SELECT id, code, name, description, category, default_scope, can_access_admin, is_default, created_at, updated_at FROM roles ORDER BY id ASC'
    );
    const serialized = JSON.stringify(rows);
    rolesCatalogL1.set(cacheKey, rows, Buffer.byteLength(serialized, 'utf8'), CATALOG_L1_TTL_MS);
    try {
      const redis = getRedisClient();
      await redis.set(cacheKey, serialized, 'EX', CATALOG_REDIS_TTL_SECONDS);
    } catch {}
    return rows;
  });
}

async function getAllPermissions(): Promise<PermissionRow[]> {
  const cacheKey = 'catalog:permissions';
  const l1Perms = permissionsCatalogL1.get(cacheKey);
  if (l1Perms) {
    return l1Perms;
  }

  return singleflight(cacheKey, async () => {
    const l1Retry = permissionsCatalogL1.get(cacheKey);
    if (l1Retry) {
      return l1Retry;
    }

    try {
      const redis = getRedisClient();
      const cached = await redis.get(cacheKey);
      if (cached) {
        const parsed = JSON.parse(cached) as PermissionRow[];
        permissionsCatalogL1.set(cacheKey, parsed, Buffer.byteLength(cached, 'utf8'), CATALOG_L1_TTL_MS);
        return parsed;
      }
    } catch {}

    const [rows] = await centralPool.execute<PermissionRow[]>(
      'SELECT id, code, name, description, category, scope_type, created_at FROM permissions ORDER BY category ASC, code ASC'
    );
    const serialized = JSON.stringify(rows);
    permissionsCatalogL1.set(cacheKey, rows, Buffer.byteLength(serialized, 'utf8'), CATALOG_L1_TTL_MS);
    try {
      const redis = getRedisClient();
      await redis.set(cacheKey, serialized, 'EX', CATALOG_REDIS_TTL_SECONDS);
    } catch {}
    return rows;
  });
}

export {
  assignUserRole,
  ensureDefaultUserRole,
  ensureUserAppEnrollment,
  getAllPermissions,
  getAllRoles,
  getAppByCode,
  getConfiguredAppCode,
  getCurrentAppId,
  getUserPermissions,
  getUserRoles,
  hasPermission,
  hasRole,
  removeUserRole
};

export type {
  AppEnrollmentResult,
  AppRow,
  PermissionRow,
  RoleRow
};
