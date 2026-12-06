import type { AdminAccessSummary, AdminPageItem, AdminScopeContext } from '../types/auth.types.js';
import { centralPool } from '../config/database.config.js';
import { getRedisClient } from '../config/redis.config.js';
import { logger } from '../utils/logger.js';
import type { RowDataPacket } from 'mysql2';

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

interface UserRoleJoinRow extends RowDataPacket {
  app_id: number | null;
  can_access_admin: number;
  role_code: string;
}

interface RolePermRow extends RowDataPacket {
  permission_code: string;
  role_code: string;
}

interface AdminPageRow extends RowDataPacket {
  app_id: number | null;
  icon: string;
  id: number;
  is_enabled: number;
  label_key: string;
  module_key: string;
  required_permission: string;
  route_path: string;
  sort_order: number;
}

const HIDDEN_ADMIN_APP_CODES = new Set(['board_app_template']);
const HIDDEN_ADMIN_MODULE_KEYS = new Set(['apps']);

async function invalidateAdminUserCaches(userId: number): Promise<void> {
  try {
    const redis = getRedisClient();
    await redis.del(
      `admin:access:${userId}`,
      `user:auth_status:${userId}`,
      `user:cache:${userId}`,
      `user:cache:board_app_template:${userId}`,
      `user:cache:spriteboard:${userId}`,
      `user:cache:board_app_admin:${userId}`,
      `user:sub:spriteboard:${userId}`,
      `user:sub:board_app_template:${userId}`
    );
    await redis.publish(
      'boardstack:cache:inval:v1',
      JSON.stringify({ scope: 'user', userId })
    );
  } catch {}
}

async function invalidateAllAdminAccessCaches(): Promise<void> {
  try {
    const redis = getRedisClient();
    let cursor = '0';
    do {
      const [nextCursor, keys] = await redis.scan(cursor, 'MATCH', 'admin:access:*', 'COUNT', 100);
      cursor = nextCursor;
      if (keys.length > 0) {
        await redis.del(...keys);
      }
    } while (cursor !== '0');
  } catch (err) {
    logger.system.error('[AdminRBAC] Failed to invalidate all admin access caches:', err);
  }
}

async function getAdminAccessSummary(userId: number, bypassCache = false): Promise<AdminAccessSummary> {
  const cacheKey = `admin:access:${userId}`;
  if (!bypassCache) {
    try {
      const redis = getRedisClient();
      const raw = await redis.get(cacheKey);
      if (raw) {
        return JSON.parse(raw) as AdminAccessSummary;
      }
    } catch {}
  }

  const [roleRows] = await centralPool.execute<UserRoleJoinRow[]>(
    `SELECT ur.app_id, r.code AS role_code, r.can_access_admin
     FROM user_roles ur
     INNER JOIN roles r ON r.id = ur.role_id
     WHERE ur.user_id = ?
       AND (ur.expires_at IS NULL OR ur.expires_at > CURRENT_TIMESTAMP)`,
    [userId]
  );

  const [appRows] = await centralPool.execute<AppRow[]>(
    'SELECT * FROM apps WHERE is_active = TRUE ORDER BY id ASC'
  );

  const [pageRows] = await centralPool.execute<AdminPageRow[]>(
    'SELECT * FROM app_admin_pages WHERE is_enabled = TRUE ORDER BY sort_order ASC, id ASC'
  );

  const [rolePermRows] = await centralPool.execute<RolePermRow[]>(
    `SELECT r.code AS role_code, p.code AS permission_code
     FROM role_permissions rp
     INNER JOIN roles r ON r.id = rp.role_id
     INNER JOIN permissions p ON p.id = rp.permission_id`
  );

  const permsByRole = new Map<string, string[]>();
  for (const row of rolePermRows) {
    const list = permsByRole.get(row.role_code) || [];
    list.push(row.permission_code);
    permsByRole.set(row.role_code, list);
  }

  const globalAdminRoles = roleRows.filter((r) => r.app_id === null && Boolean(r.can_access_admin));
  const globalRoleCodes = Array.from(new Set(globalAdminRoles.map((r) => r.role_code))).sort();
  const globalPermSet = new Set<string>();
  for (const rc of globalRoleCodes) {
    for (const perm of permsByRole.get(rc) || []) {
      globalPermSet.add(perm);
    }
  }
  const globalPermissions = Array.from(globalPermSet).sort();

  const hasGlobalAccess = globalRoleCodes.length > 0 && globalPermSet.has('admin:access');
  const accessibleScopes: AdminScopeContext[] = [];

  if (hasGlobalAccess) {
    const globalPages: AdminPageItem[] = pageRows
      .filter((p) => p.app_id === null && !HIDDEN_ADMIN_MODULE_KEYS.has(p.module_key) && globalPermSet.has(p.required_permission))
      .map((p) => ({
        icon: p.icon,
        id: p.id,
        is_enabled: Boolean(p.is_enabled),
        label_key: p.label_key,
        module_key: p.module_key,
        required_permission: p.required_permission,
        route_path: p.route_path,
        sort_order: p.sort_order,
      }));

    accessibleScopes.push({
      appId: null,
      code: 'global',
      description: 'Central identity, roles, applications and global security controls.',
      icon: 'shield',
      isGlobal: true,
      name: 'Platform (Global)',
      pages: globalPages,
      permissions: globalPermissions,
      roles: globalRoleCodes,
      slug: 'global',
    });
  }

  for (const app of appRows) {
    if (Boolean(app.is_admin_app) || HIDDEN_ADMIN_APP_CODES.has(app.code)) {
      continue;
    }

    const effectiveAdminRoles = roleRows.filter(
      (r) => Boolean(r.can_access_admin) && (r.app_id === null || r.app_id === app.id)
    );
    const appRoleCodes = Array.from(new Set(effectiveAdminRoles.map((r) => r.role_code))).sort();
    const appPermSet = new Set<string>();
    for (const rc of appRoleCodes) {
      for (const perm of permsByRole.get(rc) || []) {
        appPermSet.add(perm);
      }
    }

    if (appRoleCodes.length === 0 || !appPermSet.has('admin:access')) {
      continue;
    }

    const appPages: AdminPageItem[] = pageRows
      .filter((p) => p.app_id === app.id && !HIDDEN_ADMIN_MODULE_KEYS.has(p.module_key) && appPermSet.has(p.required_permission))
      .map((p) => ({
        icon: p.icon,
        id: p.id,
        is_enabled: Boolean(p.is_enabled),
        label_key: p.label_key,
        module_key: p.module_key,
        required_permission: p.required_permission,
        route_path: p.route_path,
        sort_order: p.sort_order,
      }));

    accessibleScopes.push({
      appId: app.id,
      code: app.code,
      description: app.description,
      icon: app.icon || 'apps',
      isGlobal: false,
      name: app.name,
      pages: appPages,
      permissions: Array.from(appPermSet).sort(),
      roles: appRoleCodes,
      slug: app.slug,
    });
  }

  const summary: AdminAccessSummary = {
    accessibleScopes,
    globalPermissions,
    globalRoles: globalRoleCodes,
    hasAdminAccess: accessibleScopes.length > 0,
    hasGlobalAccess,
  };

  try {
    const redis = getRedisClient();
    await redis.set(cacheKey, JSON.stringify(summary), 'EX', 60);
  } catch {}

  return summary;
}

function getScopePermissions(summary: AdminAccessSummary, scopeCode: string): AdminScopeContext | null {
  const cleanCode = (scopeCode || 'global').trim();
  const matched = summary.accessibleScopes.find((s) => s.code === cleanCode);
  return matched || null;
}

function hasPermissionInScope(
  summary: AdminAccessSummary,
  scopeCode: string,
  permissionCode: string
): boolean {
  const scope = getScopePermissions(summary, scopeCode);
  if (!scope) return false;
  return scope.permissions.includes(permissionCode.trim());
}

async function getAppByCode(code: string): Promise<AppRow | null> {
  const [rows] = await centralPool.execute<AppRow[]>(
    'SELECT * FROM apps WHERE code = ? LIMIT 1',
    [code.trim()]
  );
  return rows[0] || null;
}

async function recordAdminAuditLog(params: {
  action: string;
  actorUserId: number | null;
  appId?: number | null;
  details?: Record<string, any> | null;
  ipAddress?: string | null;
  resourceId?: string | null;
  resourceType: string;
  targetUserId?: number | null;
}): Promise<void> {
  try {
    await centralPool.execute(
      `INSERT INTO admin_audit_logs (actor_user_id, target_user_id, app_id, action, resource_type, resource_id, details, ip_address)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        params.actorUserId,
        params.targetUserId ?? null,
        params.appId ?? null,
        params.action,
        params.resourceType,
        params.resourceId ?? null,
        params.details ? JSON.stringify(params.details) : null,
        params.ipAddress ?? null,
      ]
    );
  } catch (err) {
    logger.system.error('[AdminRBAC] Failed to record admin audit log:', err);
  }
}

export {
  getAdminAccessSummary,
  getAppByCode,
  getScopePermissions,
  hasPermissionInScope,
  invalidateAdminUserCaches,
  invalidateAllAdminAccessCaches,
  recordAdminAuditLog
};

export type {
  AdminPageRow,
  AppRow
};
