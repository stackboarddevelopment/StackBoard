import { appTemplatePool, centralPool } from '../config/database.config.js';
import {
  getAdminAccessSummary,
  getAppByCode,
  hasPermissionInScope,
  invalidateAdminUserCaches,
  invalidateAllAdminAccessCaches,
  recordAdminAuditLog,
} from '../services/admin-rbac.service.js';
import { getClientIp } from '../utils/ip.util.js';
import { getRedisClient } from '../config/redis.config.js';
import { getRequestedScope, type ValidatedAdminSession } from '../middlewares/auth.middleware.js';
import { logger } from '../utils/logger.js';
import type { Request, Response } from 'express';
import type { ResultSetHeader, RowDataPacket } from 'mysql2';
import { sendError, sendSuccess } from '../utils/response.util.js';

const HIDDEN_ADMIN_APP_CODES = new Set(['board_app_template']);

function buildLastNDaysLabels(daysCount: number): string[] {
  const labels: string[] = [];
  const now = new Date();
  for (let i = daysCount - 1; i >= 0; i--) {
    const dt = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - i));
    labels.push(dt.toISOString().slice(0, 10));
  }
  return labels;
}

function getAdminSession(req: Request): ValidatedAdminSession {
  return (req as any).adminSession as ValidatedAdminSession;
}

async function getAdminContextHandler(req: Request, res: Response): Promise<void> {
  const session = getAdminSession(req);
  sendSuccess(res, { adminContext: session.adminContext });
}

async function getOverviewHandler(req: Request, res: Response): Promise<void> {
  try {
    const scopeCode = getRequestedScope(req);
    const days = buildLastNDaysLabels(14);

    if (scopeCode === 'global') {
      const [
        [userStatsRows],
        [appStatsRows],
        [roleStatsRows],
        [dailyUserRows],
        [dailyAuditRows],
        [roleDistRows],
        [auditActionRows],
      ] = await Promise.all([
        centralPool.execute<RowDataPacket[]>(
          `SELECT
             COUNT(*) AS total_users,
             SUM(CASE WHEN status = 'active' THEN 1 ELSE 0 END) AS active_users,
             SUM(CASE WHEN status = 'suspended' THEN 1 ELSE 0 END) AS suspended_users,
             SUM(CASE WHEN status = 'disabled' THEN 1 ELSE 0 END) AS disabled_users
           FROM users`
        ),
        centralPool.execute<RowDataPacket[]>(
          `SELECT
             COUNT(*) AS total_apps,
             SUM(CASE WHEN is_active = TRUE AND is_admin_app = FALSE THEN 1 ELSE 0 END) AS public_apps
           FROM apps
           WHERE code <> 'board_app_template'`
        ),
        centralPool.execute<RowDataPacket[]>(
          `SELECT
             (SELECT COUNT(*) FROM roles) AS total_roles,
             (SELECT COUNT(*) FROM user_roles) AS total_assignments,
             (SELECT COUNT(*) FROM admin_audit_logs) AS total_audit_events`
        ),
        centralPool.execute<RowDataPacket[]>(
          `SELECT DATE_FORMAT(created_at, '%Y-%m-%d') AS day, COUNT(*) AS total
           FROM users
           WHERE created_at >= DATE_SUB(CURDATE(), INTERVAL 13 DAY)
           GROUP BY day
           ORDER BY day ASC`
        ),
        centralPool.execute<RowDataPacket[]>(
          `SELECT DATE_FORMAT(created_at, '%Y-%m-%d') AS day, COUNT(*) AS total
           FROM admin_audit_logs
           WHERE created_at >= DATE_SUB(CURDATE(), INTERVAL 13 DAY)
           GROUP BY day
           ORDER BY day ASC`
        ),
        centralPool.execute<RowDataPacket[]>(
          `SELECT r.code, r.name, COUNT(DISTINCT ur.user_id) AS user_count
           FROM user_roles ur
           INNER JOIN roles r ON r.id = ur.role_id
           WHERE ur.expires_at IS NULL OR ur.expires_at > CURRENT_TIMESTAMP
           GROUP BY r.id, r.code, r.name
           ORDER BY user_count DESC, r.id ASC
           LIMIT 8`
        ),
        centralPool.execute<RowDataPacket[]>(
          `SELECT action, COUNT(*) AS total
           FROM admin_audit_logs
           GROUP BY action
           ORDER BY total DESC
           LIMIT 6`
        ),
      ]);

      const u = userStatsRows[0] || {};
      const a = appStatsRows[0] || {};
      const r = roleStatsRows[0] || {};
      const usersByDay = new Map(dailyUserRows.map((row) => [String(row.day), Number(row.total || 0)]));
      const auditByDay = new Map(dailyAuditRows.map((row) => [String(row.day), Number(row.total || 0)]));

      sendSuccess(res, {
        overview: {
          activeUsers: Number(u.active_users || 0),
          charts: {
            activity14d: {
              audit: days.map((d) => auditByDay.get(d) || 0),
              labels: days,
              users: days.map((d) => usersByDay.get(d) || 0),
            },
            auditActions: auditActionRows.map((row) => ({
              action: String(row.action),
              total: Number(row.total || 0),
            })),
            roleDistribution: roleDistRows.map((row) => ({
              code: String(row.code),
              count: Number(row.user_count || 0),
              name: String(row.name),
            })),
            userStatus: {
              active: Number(u.active_users || 0),
              disabled: Number(u.disabled_users || 0),
              suspended: Number(u.suspended_users || 0),
            },
          },
          disabledUsers: Number(u.disabled_users || 0),
          publicApps: Number(a.public_apps || 0),
          scope: 'global',
          suspendedUsers: Number(u.suspended_users || 0),
          totalApps: Number(a.total_apps || 0),
          totalAssignments: Number(r.total_assignments || 0),
          totalAuditEvents: Number(r.total_audit_events || 0),
          totalRoles: Number(r.total_roles || 0),
          totalUsers: Number(u.total_users || 0),
        },
      });
      return;
    }

    if (HIDDEN_ADMIN_APP_CODES.has(scopeCode)) {
      sendError(res, 'Application not found.', 404);
      return;
    }

    const app = await getAppByCode(scopeCode);
    if (!app) {
      sendError(res, 'Application not found.', 404);
      return;
    }

    const [
      [memberStatsRows],
      [roleStatsRows],
      [dailyEnrollRows],
      [dailyAuditRows],
      [roleDistRows],
      [auditActionRows],
    ] = await Promise.all([
      centralPool.execute<RowDataPacket[]>(
        `SELECT
           COUNT(*) AS total_users,
           SUM(CASE WHEN status = 'active' THEN 1 ELSE 0 END) AS active_users,
           SUM(CASE WHEN status = 'suspended' THEN 1 ELSE 0 END) AS suspended_users,
           SUM(CASE WHEN status = 'revoked' THEN 1 ELSE 0 END) AS revoked_users
         FROM user_apps
         WHERE app_id = ?`,
        [app.id]
      ),
      centralPool.execute<RowDataPacket[]>(
        `SELECT
           (SELECT COUNT(*) FROM user_roles WHERE app_id = ? OR app_id IS NULL) AS effective_assignments,
           (SELECT COUNT(*) FROM app_admin_pages WHERE app_id = ? AND is_enabled = TRUE) AS enabled_pages`,
        [app.id, app.id]
      ),
      centralPool.execute<RowDataPacket[]>(
        `SELECT DATE_FORMAT(created_at, '%Y-%m-%d') AS day, COUNT(*) AS total
         FROM user_apps
         WHERE app_id = ? AND created_at >= DATE_SUB(CURDATE(), INTERVAL 13 DAY)
         GROUP BY day
         ORDER BY day ASC`,
        [app.id]
      ),
      centralPool.execute<RowDataPacket[]>(
        `SELECT DATE_FORMAT(created_at, '%Y-%m-%d') AS day, COUNT(*) AS total
         FROM admin_audit_logs
         WHERE app_id = ? AND created_at >= DATE_SUB(CURDATE(), INTERVAL 13 DAY)
         GROUP BY day
         ORDER BY day ASC`,
        [app.id]
      ),
      centralPool.execute<RowDataPacket[]>(
        `SELECT r.code, r.name, COUNT(DISTINCT ur.user_id) AS user_count
         FROM user_roles ur
         INNER JOIN roles r ON r.id = ur.role_id
         WHERE (ur.app_id = ? OR ur.app_id IS NULL)
           AND (ur.expires_at IS NULL OR ur.expires_at > CURRENT_TIMESTAMP)
         GROUP BY r.id, r.code, r.name
         ORDER BY user_count DESC, r.id ASC
         LIMIT 8`,
        [app.id]
      ),
      centralPool.execute<RowDataPacket[]>(
        `SELECT action, COUNT(*) AS total
         FROM admin_audit_logs
         WHERE app_id = ?
         GROUP BY action
         ORDER BY total DESC
         LIMIT 6`,
        [app.id]
      ),
    ]);

    const m = memberStatsRows[0] || {};
    const r = roleStatsRows[0] || {};
    const usersByDay = new Map(dailyEnrollRows.map((row) => [String(row.day), Number(row.total || 0)]));
    const auditByDay = new Map(dailyAuditRows.map((row) => [String(row.day), Number(row.total || 0)]));

    sendSuccess(res, {
      overview: {
        activeUsers: Number(m.active_users || 0),
        appName: app.name,
        billingMetrics: null,
        charts: {
          activity14d: {
            audit: days.map((d) => auditByDay.get(d) || 0),
            labels: days,
            users: days.map((d) => usersByDay.get(d) || 0),
          },
          auditActions: auditActionRows.map((row) => ({
            action: String(row.action),
            total: Number(row.total || 0),
          })),
          roleDistribution: roleDistRows.map((row) => ({
            code: String(row.code),
            count: Number(row.user_count || 0),
            name: String(row.name),
          })),
          userStatus: {
            active: Number(m.active_users || 0),
            disabled: Number(m.revoked_users || 0),
            suspended: Number(m.suspended_users || 0),
          },
        },
        effectiveAssignments: Number(r.effective_assignments || 0),
        enabledPages: Number(r.enabled_pages || 0),
        scope: app.code,
        suspendedUsers: Number(m.suspended_users || 0),
        totalUsers: Number(m.total_users || 0),
      },
    });
  } catch (error) {
    logger.app.error('[AdminOverview] Error loading overview:', error);
    sendError(res, 'Failed to load administrative overview.', 500);
  }
}

async function getUsersHandler(req: Request, res: Response): Promise<void> {
  try {
    const scopeCode = getRequestedScope(req);
    const search = typeof req.query.search === 'string' ? req.query.search.trim().toLowerCase() : '';
    const statusFilter = typeof req.query.status === 'string' ? req.query.status.trim().toLowerCase() : 'all';

    let appId: number | null = null;
    if (scopeCode !== 'global') {
      if (HIDDEN_ADMIN_APP_CODES.has(scopeCode)) {
        sendError(res, 'Application not found.', 404);
        return;
      }
      const app = await getAppByCode(scopeCode);
      if (!app) {
        sendError(res, 'Application not found.', 404);
        return;
      }
      appId = app.id;
    }

    const params: any[] = [];
    let sql = '';

    if (appId === null) {
      sql = `SELECT u.id, u.uuid, u.username, u.email, u.avatar_url, u.status, u.two_factor_enabled,
                    u.last_login_at, u.created_at, NULL AS app_status, NULL AS enrolled_via
             FROM users u
             WHERE 1=1`;
      if (statusFilter !== 'all') {
        sql += ' AND u.status = ?';
        params.push(statusFilter);
      }
    } else {
      sql = `SELECT u.id, u.uuid, u.username, u.email, u.avatar_url, u.status, u.two_factor_enabled,
                    u.last_login_at, u.created_at, ua.status AS app_status, ua.enrolled_via, ua.last_access_at
             FROM users u
             INNER JOIN user_apps ua ON ua.user_id = u.id AND ua.app_id = ?
             WHERE 1=1`;
      params.push(appId);
      if (statusFilter !== 'all') {
        sql += ' AND ua.status = ?';
        params.push(statusFilter);
      }
    }

    if (search) {
      if (appId === null) {
        sql += ' AND (LOWER(u.username) LIKE ? OR LOWER(u.email) LIKE ? OR LOWER(u.status) LIKE ?)';
        params.push(`%${search}%`, `%${search}%`, `%${search}%`);
      } else {
        sql += ' AND (LOWER(u.username) LIKE ? OR LOWER(u.email) LIKE ? OR LOWER(ua.status) LIKE ?)';
        params.push(`%${search}%`, `%${search}%`, `%${search}%`);
      }
    }

    const hasPagination = req.query.limit !== undefined || req.query.offset !== undefined;
    const safeLimit = hasPagination ? Math.min(100, Math.max(1, Math.floor(Number(req.query.limit) || 25))) : 200;
    const safeOffset = hasPagination ? Math.max(0, Math.floor(Number(req.query.offset) || 0)) : 0;
    const queryLimit = hasPagination ? safeLimit + 1 : safeLimit;

    sql += ` ORDER BY u.id ASC LIMIT ${queryLimit} OFFSET ${safeOffset}`;

    const [rawUserRows] = await centralPool.execute<RowDataPacket[]>(sql, params);
    const hasMore = hasPagination && rawUserRows.length > safeLimit;
    const userRows = hasMore ? rawUserRows.slice(0, safeLimit) : rawUserRows;
    const userIds = userRows.map((r) => Number(r.id));

    const rolesByUser = new Map<number, any[]>();
    const appsByUser = new Map<number, any[]>();

    if (userIds.length > 0) {
      const placeholders = userIds.map(() => '?').join(',');
      const [roleRows] = await centralPool.execute<RowDataPacket[]>(
        `SELECT ur.id, ur.user_id, ur.app_id, r.code AS role_code, r.name AS role_name,
                r.category, r.can_access_admin, a.code AS app_code, a.name AS app_name
         FROM user_roles ur
         INNER JOIN roles r ON r.id = ur.role_id
         LEFT JOIN apps a ON a.id = ur.app_id
         WHERE ur.user_id IN (${placeholders})
           AND (a.code IS NULL OR a.code <> 'board_app_template')
           AND (ur.expires_at IS NULL OR ur.expires_at > CURRENT_TIMESTAMP)
         ORDER BY ur.app_id IS NULL DESC, r.id ASC`,
        userIds
      );

      for (const rr of roleRows) {
        if (appId !== null && rr.app_id !== null && Number(rr.app_id) !== appId) {
          continue;
        }
        const uid = Number(rr.user_id);
        const list = rolesByUser.get(uid) || [];
        list.push({
          appCode: rr.app_code || 'global',
          appId: rr.app_id ? Number(rr.app_id) : null,
          appName: rr.app_name || 'Global',
          canAccessAdmin: Boolean(rr.can_access_admin),
          category: rr.category,
          isGlobal: rr.app_id === null,
          roleCode: rr.role_code,
          roleName: rr.role_name,
        });
        rolesByUser.set(uid, list);
      }

      const [appMemberRows] = await centralPool.execute<RowDataPacket[]>(
        `SELECT ua.user_id, ua.status, ua.enrolled_via, a.code AS app_code, a.name AS app_name
         FROM user_apps ua
         INNER JOIN apps a ON a.id = ua.app_id
         WHERE ua.user_id IN (${placeholders})
           AND a.code <> 'board_app_template'
         ORDER BY a.id ASC`,
        userIds
      );

      for (const am of appMemberRows) {
        const uid = Number(am.user_id);
        const list = appsByUser.get(uid) || [];
        list.push({
          appCode: am.app_code,
          appName: am.app_name,
          enrolledVia: am.enrolled_via,
          status: am.status,
        });
        appsByUser.set(uid, list);
      }
    }

    const users = userRows.map((u) => ({
      appStatus: u.app_status || null,
      apps: appsByUser.get(Number(u.id)) || [],
      avatarUrl: u.avatar_url || null,
      createdAt: u.created_at,
      email: u.email,
      enrolledVia: u.enrolled_via || null,
      id: Number(u.id),
      lastLoginAt: u.last_login_at || null,
      roles: rolesByUser.get(Number(u.id)) || [],
      status: u.status,
      twoFactorEnabled: Boolean(u.two_factor_enabled),
      username: u.username,
    }));

    sendSuccess(res, { hasMore, scope: scopeCode, users });
  } catch (error) {
    logger.app.error('[AdminUsers] Error listing users:', error);
    sendError(res, 'Failed to retrieve users.', 500);
  }
}

async function updateUserStatusHandler(req: Request, res: Response): Promise<void> {
  const clientIp = getClientIp(req);
  try {
    const session = getAdminSession(req);
    const targetUserId = Number(req.params.id);
    const scopeCode = getRequestedScope(req);
    const { status } = req.body || {};

    if (!targetUserId || isNaN(targetUserId)) {
      sendError(res, 'Invalid user identifier.', 400);
      return;
    }

    if (targetUserId === session.user.id && status !== 'active') {
      sendError(res, 'You cannot suspend or disable your own active administrative account.', 400);
      return;
    }

    const isActorSuperAdmin = session.adminContext.globalRoles.includes('SUPER_ADMIN');
    if (status !== 'active') {
      const [targetSuperRows] = await centralPool.execute<RowDataPacket[]>(
        `SELECT ur.id
         FROM user_roles ur
         INNER JOIN roles r ON r.id = ur.role_id
         WHERE ur.user_id = ? AND r.code = 'SUPER_ADMIN'
           AND (ur.expires_at IS NULL OR ur.expires_at > CURRENT_TIMESTAMP)
         LIMIT 1`,
        [targetUserId]
      );
      if (targetSuperRows.length > 0) {
        if (!isActorSuperAdmin) {
          sendError(res, 'Only Super Admin can suspend or disable a Super Admin account.', 403);
          return;
        }
        if (scopeCode === 'global') {
          const [otherActiveSuperRows] = await centralPool.execute<RowDataPacket[]>(
            `SELECT u.id
             FROM users u
             INNER JOIN user_roles ur ON ur.user_id = u.id
             INNER JOIN roles r ON r.id = ur.role_id
             WHERE r.code = 'SUPER_ADMIN'
               AND u.status = 'active'
               AND u.id <> ?
               AND (ur.expires_at IS NULL OR ur.expires_at > CURRENT_TIMESTAMP)
             LIMIT 1`,
            [targetUserId]
          );
          if (otherActiveSuperRows.length === 0) {
            sendError(res, 'Cannot suspend or disable the last active Super Admin account.', 400);
            return;
          }
        }
      }
    }

    const allowedStatuses = scopeCode === 'global'
      ? ['active', 'suspended', 'disabled']
      : ['active', 'suspended', 'revoked'];

    if (!status || !allowedStatuses.includes(String(status))) {
      sendError(res, 'Invalid status value.', 400);
      return;
    }

    if (scopeCode === 'global') {
      const [result] = await centralPool.execute<ResultSetHeader>(
        'UPDATE users SET status = ? WHERE id = ?',
        [status, targetUserId]
      );
      if (result.affectedRows === 0) {
        sendError(res, 'User not found.', 404);
        return;
      }
      if (status !== 'active') {
        try {
          const redis = getRedisClient();
          await redis.set(`user:session_revoked:${targetUserId}`, Date.now(), 'EX', 7 * 24 * 3600);
        } catch {}
      }
    } else {
      const app = await getAppByCode(scopeCode);
      if (!app) {
        sendError(res, 'Application not found.', 404);
        return;
      }
      const [result] = await centralPool.execute<ResultSetHeader>(
        'UPDATE user_apps SET status = ? WHERE user_id = ? AND app_id = ?',
        [status, targetUserId, app.id]
      );
      if (result.affectedRows === 0) {
        sendError(res, 'User membership for this application not found.', 404);
        return;
      }
      if (status !== 'active') {
        try {
          const redis = getRedisClient();
          await redis.set(`user:session_revoked:${targetUserId}`, Date.now(), 'EX', 7 * 24 * 3600);
        } catch {}
      }
    }

    await invalidateAdminUserCaches(targetUserId);
    await recordAdminAuditLog({
      action: scopeCode === 'global' ? 'user.status.update' : 'user.app_status.update',
      actorUserId: session.user.id,
      details: { scopeCode, status },
      ipAddress: clientIp,
      resourceId: String(targetUserId),
      resourceType: 'user',
      targetUserId,
    });

    sendSuccess(res, { message: 'User status updated successfully.', status });
  } catch (error) {
    logger.app.error('[AdminUsers] Error updating user status:', error);
    sendError(res, 'Failed to update user status.', 500);
  }
}

async function enrollUserAppHandler(req: Request, res: Response): Promise<void> {
  const clientIp = getClientIp(req);
  try {
    const session = getAdminSession(req);
    const targetUserId = Number(req.params.id);
    const { appCode } = req.body || {};

    if (!targetUserId || isNaN(targetUserId) || !appCode || typeof appCode !== 'string') {
      sendError(res, 'Valid user ID and application code are required.', 400);
      return;
    }

    if (!hasPermissionInScope(session.adminContext, appCode, 'admin:users:manage')) {
      sendError(res, 'Access denied: insufficient permissions for the target application.', 403);
      return;
    }

    const app = await getAppByCode(appCode);
    if (!app || app.is_admin_app || HIDDEN_ADMIN_APP_CODES.has(app.code)) {
      sendError(res, 'Invalid target application.', 400);
      return;
    }

    await centralPool.execute(
      `INSERT INTO user_apps (user_id, app_id, status, enrolled_via, first_access_at)
       VALUES (?, ?, 'active', 'admin_assigned', CURRENT_TIMESTAMP)
       ON DUPLICATE KEY UPDATE status = 'active'`,
      [targetUserId, app.id]
    );

    await centralPool.execute(
      `INSERT IGNORE INTO user_roles (user_id, role_id, app_id, assigned_by)
       SELECT ?, id, ?, ? FROM roles WHERE is_default = TRUE LIMIT 1`,
      [targetUserId, app.id, session.user.id]
    );

    await invalidateAdminUserCaches(targetUserId);
    await recordAdminAuditLog({
      action: 'user.app.enroll',
      actorUserId: session.user.id,
      appId: app.id,
      details: { appCode: app.code },
      ipAddress: clientIp,
      resourceId: String(targetUserId),
      resourceType: 'user_app',
      targetUserId,
    });

    sendSuccess(res, { message: 'User enrolled in application successfully.' });
  } catch (error) {
    logger.app.error('[AdminUsers] Error enrolling user into app:', error);
    sendError(res, 'Failed to enroll user into application.', 500);
  }
}

async function assignUserRoleHandler(req: Request, res: Response): Promise<void> {
  const clientIp = getClientIp(req);
  try {
    const session = getAdminSession(req);
    const targetUserId = Number(req.params.id);
    const { roleCode, targetScope } = req.body || {};
    const scopeCode = typeof targetScope === 'string' && targetScope.trim() ? targetScope.trim() : getRequestedScope(req);

    if (!targetUserId || isNaN(targetUserId) || !roleCode || typeof roleCode !== 'string') {
      sendError(res, 'Valid user ID and role code are required.', 400);
      return;
    }

    if (!hasPermissionInScope(session.adminContext, scopeCode, 'admin:roles:assign')) {
      sendError(res, 'Access denied: insufficient role-assignment permission for target scope.', 403);
      return;
    }

    const cleanRoleCode = roleCode.trim().toUpperCase();
    const isSuperAdmin = session.adminContext.globalRoles.includes('SUPER_ADMIN');
    if (cleanRoleCode === 'SUPER_ADMIN' && !isSuperAdmin) {
      sendError(res, 'Only Super Admin can assign the SUPER_ADMIN role.', 403);
      return;
    }

    if (!isSuperAdmin && targetUserId === session.user.id) {
      sendError(res, 'You cannot assign roles to your own account.', 403);
      return;
    }

    const [roleRows] = await centralPool.execute<RowDataPacket[]>(
      'SELECT id, code, default_scope, can_access_admin FROM roles WHERE code = ? LIMIT 1',
      [cleanRoleCode]
    );
    if (!roleRows[0]) {
      sendError(res, 'Role not found.', 404);
      return;
    }
    const role = roleRows[0];

    if (scopeCode === 'global' && role.default_scope === 'app') {
      sendError(res, 'This role cannot be assigned globally; it must be assigned to an application.', 400);
      return;
    }
    if (scopeCode !== 'global' && role.default_scope === 'global') {
      sendError(res, 'This role cannot be assigned to an application; it must be assigned globally.', 400);
      return;
    }

    if (!isSuperAdmin) {
      if (Boolean(role.can_access_admin) && !session.adminContext.globalPermissions.includes('admin:roles:manage')) {
        sendError(res, 'Insufficient permissions to assign administrative roles.', 403);
        return;
      }

      const [rolePermRows] = await centralPool.execute<RowDataPacket[]>(
        `SELECT p.code
         FROM role_permissions rp
         INNER JOIN permissions p ON p.id = rp.permission_id
         WHERE rp.role_id = ?`,
        [role.id]
      );
      const actorPerms = new Set(
        session.adminContext.accessibleScopes.find((s) => s.code === scopeCode)?.permissions || []
      );
      const hasUncoveredPermission = rolePermRows.some((r) => !actorPerms.has(String(r.code)));
      if (hasUncoveredPermission) {
        sendError(res, 'You cannot assign a role that includes permissions you do not hold.', 403);
        return;
      }
    }

    let appId: number | null = null;
    if (scopeCode !== 'global') {
      const app = await getAppByCode(scopeCode);
      if (!app || app.is_admin_app || HIDDEN_ADMIN_APP_CODES.has(app.code)) {
        sendError(res, 'Invalid target application.', 400);
        return;
      }
      appId = app.id;
    }

    const conn = await centralPool.getConnection();
    try {
      await conn.beginTransaction();

      await conn.execute(
        `INSERT INTO user_roles (user_id, role_id, app_id, assigned_by)
         VALUES (?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE assigned_by = VALUES(assigned_by)`,
        [targetUserId, role.id, appId, session.user.id]
      );

      if (appId !== null) {
        await conn.execute(
          `INSERT INTO user_apps (user_id, app_id, status, enrolled_via, first_access_at)
           VALUES (?, ?, 'active', 'admin_assigned', CURRENT_TIMESTAMP)
           ON DUPLICATE KEY UPDATE status = 'active'`,
          [targetUserId, appId]
        );
      }

      if (Boolean(role.can_access_admin)) {
        const adminApp = await getAppByCode('board_app_admin');
        if (adminApp) {
          await conn.execute(
            `INSERT INTO user_apps (user_id, app_id, status, enrolled_via, first_access_at)
             VALUES (?, ?, 'active', 'admin_assigned', CURRENT_TIMESTAMP)
             ON DUPLICATE KEY UPDATE status = 'active'`,
            [targetUserId, adminApp.id]
          );
        }
      }

      await conn.commit();
    } catch (err) {
      await conn.rollback();
      throw err;
    } finally {
      conn.release();
    }

    await invalidateAdminUserCaches(targetUserId);
    await recordAdminAuditLog({
      action: 'user.role.assign',
      actorUserId: session.user.id,
      appId,
      details: { roleCode: cleanRoleCode, scopeCode },
      ipAddress: clientIp,
      resourceId: String(targetUserId),
      resourceType: 'user_role',
      targetUserId,
    });

    sendSuccess(res, { message: 'Role assigned successfully.' });
  } catch (error) {
    logger.app.error('[AdminRoles] Error assigning role:', error);
    sendError(res, 'Failed to assign role.', 500);
  }
}

async function revokeUserRoleHandler(req: Request, res: Response): Promise<void> {
  const clientIp = getClientIp(req);
  try {
    const session = getAdminSession(req);
    const targetUserId = Number(req.params.id);
    const { roleCode, targetScope } = req.body || {};
    const scopeCode = typeof targetScope === 'string' && targetScope.trim() ? targetScope.trim() : getRequestedScope(req);

    if (!targetUserId || isNaN(targetUserId) || !roleCode || typeof roleCode !== 'string') {
      sendError(res, 'Valid user ID and role code are required.', 400);
      return;
    }

    if (!hasPermissionInScope(session.adminContext, scopeCode, 'admin:roles:assign')) {
      sendError(res, 'Access denied: insufficient role-revocation permission for target scope.', 403);
      return;
    }

    const cleanRoleCode = roleCode.trim().toUpperCase();
    const isSuperAdmin = session.adminContext.globalRoles.includes('SUPER_ADMIN');
    if (cleanRoleCode === 'SUPER_ADMIN' && !isSuperAdmin) {
      sendError(res, 'Only Super Admin can revoke the SUPER_ADMIN role.', 403);
      return;
    }

    const [roleRows] = await centralPool.execute<RowDataPacket[]>(
      'SELECT id, can_access_admin FROM roles WHERE code = ? LIMIT 1',
      [cleanRoleCode]
    );
    if (!roleRows[0]) {
      sendError(res, 'Role not found.', 404);
      return;
    }
    const role = roleRows[0];

    if (!isSuperAdmin) {
      const [targetSuperRows] = await centralPool.execute<RowDataPacket[]>(
        `SELECT ur.id
         FROM user_roles ur
         INNER JOIN roles r ON r.id = ur.role_id
         WHERE ur.user_id = ? AND r.code = 'SUPER_ADMIN'
           AND (ur.expires_at IS NULL OR ur.expires_at > CURRENT_TIMESTAMP)
         LIMIT 1`,
        [targetUserId]
      );
      if (targetSuperRows.length > 0) {
        sendError(res, 'Only Super Admin can modify roles of a Super Admin account.', 403);
        return;
      }

      const [rolePermRows] = await centralPool.execute<RowDataPacket[]>(
        `SELECT p.code
         FROM role_permissions rp
         INNER JOIN permissions p ON p.id = rp.permission_id
         WHERE rp.role_id = ?`,
        [role.id]
      );
      const actorPerms = new Set(
        session.adminContext.accessibleScopes.find((s) => s.code === scopeCode)?.permissions || []
      );
      if (rolePermRows.some((r) => !actorPerms.has(String(r.code)))) {
        sendError(res, 'You cannot revoke a role that includes permissions you do not hold.', 403);
        return;
      }
    }

    let appId: number | null = null;
    if (scopeCode !== 'global') {
      const app = await getAppByCode(scopeCode);
      if (!app) {
        sendError(res, 'Target application not found.', 404);
        return;
      }
      appId = app.id;
    }

    if (targetUserId === session.user.id && Boolean(role.can_access_admin)) {
      const [otherAdminRoles] = await centralPool.execute<RowDataPacket[]>(
        `SELECT ur.id
         FROM user_roles ur
         INNER JOIN roles r ON r.id = ur.role_id
         WHERE ur.user_id = ?
           AND r.can_access_admin = TRUE
           AND NOT (ur.role_id = ? AND ((? IS NULL AND ur.app_id IS NULL) OR ur.app_id = ?))`,
        [targetUserId, role.id, appId, appId]
      );
      if (otherAdminRoles.length === 0) {
        sendError(res, 'You cannot revoke your own last administrative role.', 400);
        return;
      }
    }

    await centralPool.execute(
      appId === null
        ? 'DELETE FROM user_roles WHERE user_id = ? AND role_id = ? AND app_id IS NULL'
        : 'DELETE FROM user_roles WHERE user_id = ? AND role_id = ? AND app_id = ?',
      appId === null ? [targetUserId, role.id] : [targetUserId, role.id, appId]
    );

    try {
      const redis = getRedisClient();
      await redis.set(`user:session_revoked:${targetUserId}`, Date.now(), 'EX', 7 * 24 * 3600);
    } catch {}
    await invalidateAdminUserCaches(targetUserId);
    const updatedSummary = await getAdminAccessSummary(targetUserId, true);
    if (!updatedSummary.hasAdminAccess) {
      const adminApp = await getAppByCode('board_app_admin');
      if (adminApp) {
        await centralPool.execute(
          'DELETE FROM user_apps WHERE user_id = ? AND app_id = ?',
          [targetUserId, adminApp.id]
        );
      }
    }

    await recordAdminAuditLog({
      action: 'user.role.revoke',
      actorUserId: session.user.id,
      appId,
      details: { roleCode: cleanRoleCode, scopeCode },
      ipAddress: clientIp,
      resourceId: String(targetUserId),
      resourceType: 'user_role',
      targetUserId,
    });

    sendSuccess(res, { message: 'Role revoked successfully.' });
  } catch (error) {
    logger.app.error('[AdminRoles] Error revoking role:', error);
    sendError(res, 'Failed to revoke role.', 500);
  }
}

async function getRolesHandler(req: Request, res: Response): Promise<void> {
  try {
    const scopeCode = getRequestedScope(req);
    let appId: number | null = null;
    if (scopeCode !== 'global') {
      const app = await getAppByCode(scopeCode);
      if (!app) {
        sendError(res, 'Application not found.', 404);
        return;
      }
      appId = app.id;
    }

    const [roleRows] = await centralPool.execute<RowDataPacket[]>(
      `SELECT id, code, name, description, category, default_scope, can_access_admin, is_default, is_system
       FROM roles
       ORDER BY id ASC`
    );

    const [permRows] = await centralPool.execute<RowDataPacket[]>(
      'SELECT id, code, name, description, category, scope_type FROM permissions ORDER BY category ASC, code ASC'
    );

    const [rpRows] = await centralPool.execute<RowDataPacket[]>(
      `SELECT rp.role_id, p.code AS permission_code
       FROM role_permissions rp
       INNER JOIN permissions p ON p.id = rp.permission_id
       ORDER BY p.code ASC`
    );

    const [countRows] = await centralPool.execute<RowDataPacket[]>(
      appId === null
        ? 'SELECT role_id, COUNT(DISTINCT user_id) AS user_count FROM user_roles GROUP BY role_id'
        : 'SELECT role_id, COUNT(DISTINCT user_id) AS user_count FROM user_roles WHERE app_id IS NULL OR app_id = ? GROUP BY role_id',
      appId === null ? [] : [appId]
    );

    const permsByRole = new Map<number, string[]>();
    for (const row of rpRows) {
      const rid = Number(row.role_id);
      const list = permsByRole.get(rid) || [];
      list.push(String(row.permission_code));
      permsByRole.set(rid, list);
    }

    const countsByRole = new Map<number, number>();
    for (const row of countRows) {
      countsByRole.set(Number(row.role_id), Number(row.user_count || 0));
    }

    const roles = roleRows.map((r) => ({
      canAccessAdmin: Boolean(r.can_access_admin),
      category: r.category,
      code: r.code,
      defaultScope: r.default_scope,
      description: r.description,
      id: Number(r.id),
      isDefault: Boolean(r.is_default),
      name: r.name,
      permissions: permsByRole.get(Number(r.id)) || [],
      userCount: countsByRole.get(Number(r.id)) || 0,
    }));

    sendSuccess(res, { permissions: permRows, roles, scope: scopeCode });
  } catch (error) {
    logger.app.error('[AdminRoles] Error loading roles catalog:', error);
    sendError(res, 'Failed to retrieve roles catalog.', 500);
  }
}

async function getAppsHandler(_req: Request, res: Response): Promise<void> {
  try {
    const [appRows] = await centralPool.execute<RowDataPacket[]>(
      `SELECT a.*,
              (SELECT COUNT(*) FROM user_apps ua WHERE ua.app_id = a.id) AS enrolled_users
       FROM apps a
       WHERE a.code <> 'board_app_template'
       ORDER BY a.id ASC`
    );

    const [pageRows] = await centralPool.execute<RowDataPacket[]>(
      `SELECT p.id, p.app_id, p.module_key, p.label_key, p.icon, p.route_path, p.required_permission,
              p.sort_order, p.is_enabled, a.code AS app_code, a.name AS app_name
       FROM app_admin_pages p
       LEFT JOIN apps a ON a.id = p.app_id
       WHERE p.module_key <> 'apps'
         AND (a.code IS NULL OR a.code <> 'board_app_template')
       ORDER BY p.app_id IS NULL DESC, p.app_id ASC, p.sort_order ASC`
    );

    sendSuccess(res, {
      apps: appRows.map((a) => ({
        allowSelfRegistration: Boolean(a.allow_self_registration),
        baseUrl: a.base_url,
        code: a.code,
        dbName: a.db_name,
        description: a.description,
        enrolledUsers: Number(a.enrolled_users || 0),
        icon: a.icon,
        id: Number(a.id),
        isActive: Boolean(a.is_active),
        isAdminApp: Boolean(a.is_admin_app),
        name: a.name,
        slug: a.slug,
      })),
      pages: pageRows.map((p) => ({
        appCode: p.app_code || 'global',
        appId: p.app_id ? Number(p.app_id) : null,
        appName: p.app_name || 'Platform (Global)',
        icon: p.icon,
        id: Number(p.id),
        isEnabled: Boolean(p.is_enabled),
        labelKey: p.label_key,
        moduleKey: p.module_key,
        requiredPermission: p.required_permission,
        routePath: p.route_path,
        sortOrder: Number(p.sort_order),
      })),
    });
  } catch (error) {
    logger.app.error('[AdminApps] Error loading applications:', error);
    sendError(res, 'Failed to retrieve applications and pages.', 500);
  }
}

async function toggleAppPageHandler(req: Request, res: Response): Promise<void> {
  const clientIp = getClientIp(req);
  try {
    const session = getAdminSession(req);
    const pageId = Number(req.params.pageId);
    const { isEnabled } = req.body || {};

    if (!pageId || isNaN(pageId) || typeof isEnabled !== 'boolean') {
      sendError(res, 'Valid page ID and boolean isEnabled value are required.', 400);
      return;
    }

    const [existingRows] = await centralPool.execute<RowDataPacket[]>(
      'SELECT * FROM app_admin_pages WHERE id = ? LIMIT 1',
      [pageId]
    );
    if (!existingRows[0]) {
      sendError(res, 'Application page not found.', 404);
      return;
    }

    await centralPool.execute(
      'UPDATE app_admin_pages SET is_enabled = ? WHERE id = ?',
      [isEnabled ? 1 : 0, pageId]
    );

    await invalidateAllAdminAccessCaches();
    await recordAdminAuditLog({
      action: 'app.page.toggle',
      actorUserId: session.user.id,
      appId: existingRows[0].app_id ? Number(existingRows[0].app_id) : null,
      details: { isEnabled, moduleKey: existingRows[0].module_key },
      ipAddress: clientIp,
      resourceId: String(pageId),
      resourceType: 'app_admin_page',
    });

    const refreshedContext = await getAdminAccessSummary(session.user.id, true);

    sendSuccess(res, {
      adminContext: refreshedContext,
      isEnabled,
      message: 'Application page visibility updated.',
      pageId,
    });
  } catch (error) {
    logger.app.error('[AdminApps] Error toggling app page:', error);
    sendError(res, 'Failed to update application page visibility.', 500);
  }
}

async function getBillingHandler(req: Request, res: Response): Promise<void> {
  try {
    const scopeCode = getRequestedScope(req);
    if (scopeCode !== 'board_app_template') {
      sendError(res, 'Billing module is not configured for the selected application.', 400);
      return;
    }

    const subsHasPagination = req.query.subsLimit !== undefined || req.query.subsOffset !== undefined;
    const subsLimit = subsHasPagination ? Math.min(100, Math.max(1, Math.floor(Number(req.query.subsLimit) || 25))) : 100;
    const subsOffset = subsHasPagination ? Math.max(0, Math.floor(Number(req.query.subsOffset) || 0)) : 0;

    const purchHasPagination = req.query.purchasesLimit !== undefined || req.query.purchasesOffset !== undefined;
    const purchLimit = purchHasPagination ? Math.min(100, Math.max(1, Math.floor(Number(req.query.purchasesLimit) || 25))) : 100;
    const purchOffset = purchHasPagination ? Math.max(0, Math.floor(Number(req.query.purchasesOffset) || 0)) : 0;

    const [profileRows] = await appTemplatePool.execute<RowDataPacket[]>(
      `SELECT
         COUNT(*) AS total_profiles,
         SUM(CASE WHEN subscription_tier = 'pro' AND subscription_status = 'active' THEN 1 ELSE 0 END) AS pro_users
       FROM user_app_profiles`
    );

    const [rawSubRows] = await appTemplatePool.execute<RowDataPacket[]>(
      `SELECT id, user_id, plan_id, billing_type, billing_period, amount, currency, status,
              cancel_at_period_end, current_period_start, current_period_end, created_at
       FROM subscriptions
       ORDER BY id DESC
       LIMIT ${subsHasPagination ? subsLimit + 1 : subsLimit} OFFSET ${subsOffset}`
    );

    const [rawPurchRows] = await appTemplatePool.execute<RowDataPacket[]>(
      `SELECT id, user_id, plan_id, billing_type, billing_period, amount_total, currency, status,
              stripe_payment_intent_id, created_at
       FROM purchases
       ORDER BY id DESC
       LIMIT ${purchHasPagination ? purchLimit + 1 : purchLimit} OFFSET ${purchOffset}`
    );

    const hasMoreSubscriptions = subsHasPagination && rawSubRows.length > subsLimit;
    const subRows = hasMoreSubscriptions ? rawSubRows.slice(0, subsLimit) : rawSubRows;

    const hasMorePurchases = purchHasPagination && rawPurchRows.length > purchLimit;
    const purchRows = hasMorePurchases ? rawPurchRows.slice(0, purchLimit) : rawPurchRows;

    const userIdSet = new Set<number>();
    subRows.forEach((s) => userIdSet.add(Number(s.user_id)));
    purchRows.forEach((p) => userIdSet.add(Number(p.user_id)));

    const userMap = new Map<number, { email: string; username: string }>();
    if (userIdSet.size > 0) {
      const ids = Array.from(userIdSet);
      const placeholders = ids.map(() => '?').join(',');
      const [users] = await centralPool.execute<RowDataPacket[]>(
        `SELECT id, username, email FROM users WHERE id IN (${placeholders})`,
        ids
      );
      for (const u of users) {
        userMap.set(Number(u.id), { email: u.email, username: u.username });
      }
    }

    const [subCountRows] = await appTemplatePool.execute<RowDataPacket[]>(
      `SELECT COUNT(*) AS active_count
       FROM subscriptions
       WHERE status = 'active'`
    );
    const activeSubscriptions = Number(subCountRows[0]?.active_count || 0);

    const [revenueRows] = await appTemplatePool.execute<RowDataPacket[]>(
      `SELECT
         COUNT(*) AS total_purchases,
         COALESCE(SUM(CASE WHEN status = 'completed' THEN amount_total ELSE 0 END), 0) AS total_revenue
       FROM purchases`
    );
    const totalPurchases = Number(revenueRows[0]?.total_purchases || 0);
    const totalRevenue = Number(revenueRows[0]?.total_revenue || 0);

    sendSuccess(res, {
      hasMorePurchases,
      hasMoreSubscriptions,
      purchases: purchRows.map((p) => ({
        amountTotal: Number(p.amount_total || 0),
        billingPeriod: p.billing_period,
        billingType: p.billing_type,
        createdAt: p.created_at,
        currency: p.currency,
        id: Number(p.id),
        planId: p.plan_id,
        reference: p.stripe_payment_intent_id || `#${p.id}`,
        status: p.status,
        user: userMap.get(Number(p.user_id)) || { email: '', username: `User #${p.user_id}` },
        userId: Number(p.user_id),
      })),
      subscriptions: subRows.map((s) => ({
        amount: Number(s.amount || 0),
        billingPeriod: s.billing_period,
        billingType: s.billing_type,
        cancelAtPeriodEnd: Boolean(s.cancel_at_period_end),
        createdAt: s.created_at,
        currency: s.currency,
        currentPeriodEnd: s.current_period_end,
        id: Number(s.id),
        planId: s.plan_id,
        status: s.status,
        user: userMap.get(Number(s.user_id)) || { email: '', username: `User #${s.user_id}` },
        userId: Number(s.user_id),
      })),
      summary: {
        activeSubscriptions,
        proUsers: Number(profileRows[0]?.pro_users || 0),
        totalPurchases,
        totalRevenue,
      },
    });
  } catch (error) {
    logger.app.error('[AdminBilling] Error loading billing data:', error);
    sendError(res, 'Failed to load billing overview.', 500);
  }
}

async function getAuditLogsHandler(req: Request, res: Response): Promise<void> {
  try {
    const scopeCode = getRequestedScope(req);
    const search = typeof req.query.search === 'string' ? req.query.search.trim().toLowerCase() : '';
    let appId: number | null = null;
    if (scopeCode !== 'global') {
      if (HIDDEN_ADMIN_APP_CODES.has(scopeCode)) {
        sendError(res, 'Application not found.', 404);
        return;
      }
      const app = await getAppByCode(scopeCode);
      if (!app) {
        sendError(res, 'Application not found.', 404);
        return;
      }
      appId = app.id;
    }

    const params: any[] = [];
    const conditions: string[] = [];
    let sql = `SELECT l.id, l.action, l.resource_type, l.resource_id, l.details, l.ip_address, l.created_at,
                      actor.username AS actor_username, actor.email AS actor_email,
                      target.username AS target_username, target.email AS target_email,
                      a.code AS app_code, a.name AS app_name
               FROM admin_audit_logs l
               LEFT JOIN users actor ON actor.id = l.actor_user_id
               LEFT JOIN users target ON target.id = l.target_user_id
               LEFT JOIN apps a ON a.id = l.app_id`;

    if (appId !== null) {
      conditions.push('l.app_id = ?');
      params.push(appId);
    }

    if (search) {
      conditions.push(
        `(LOWER(l.action) LIKE ? OR LOWER(l.resource_type) LIKE ? OR LOWER(COALESCE(actor.username, '')) LIKE ? OR LOWER(COALESCE(actor.email, '')) LIKE ? OR LOWER(COALESCE(target.username, '')) LIKE ? OR LOWER(COALESCE(l.ip_address, '')) LIKE ? OR LOWER(COALESCE(CAST(l.details AS CHAR), '')) LIKE ?)`
      );
      const pattern = `%${search}%`;
      params.push(pattern, pattern, pattern, pattern, pattern, pattern, pattern);
    }

    if (conditions.length > 0) {
      sql += ` WHERE ${conditions.join(' AND ')}`;
    }

    const hasPagination = req.query.limit !== undefined || req.query.offset !== undefined;
    const safeLimit = hasPagination ? Math.min(100, Math.max(1, Math.floor(Number(req.query.limit) || 25))) : 100;
    const safeOffset = hasPagination ? Math.max(0, Math.floor(Number(req.query.offset) || 0)) : 0;
    const queryLimit = hasPagination ? safeLimit + 1 : safeLimit;

    sql += ` ORDER BY l.id DESC LIMIT ${queryLimit} OFFSET ${safeOffset}`;

    const [rawRows] = await centralPool.execute<RowDataPacket[]>(sql, params);
    const hasMore = hasPagination && rawRows.length > safeLimit;
    const rows = hasMore ? rawRows.slice(0, safeLimit) : rawRows;

    const logs = rows.map((row) => {
      let parsedDetails = row.details;
      if (typeof row.details === 'string') {
        try {
          parsedDetails = JSON.parse(row.details);
        } catch {
          parsedDetails = { raw: row.details };
        }
      }
      return {
        action: row.action,
        actorEmail: row.actor_email || null,
        actorUsername: row.actor_username || null,
        appCode: row.app_code || 'global',
        appName: row.app_name || 'Global',
        createdAt: row.created_at,
        details: parsedDetails,
        id: Number(row.id),
        ipAddress: row.ip_address || null,
        resourceId: row.resource_id || null,
        resourceType: row.resource_type,
        targetEmail: row.target_email || null,
        targetUsername: row.target_username || null,
      };
    });

    sendSuccess(res, { hasMore, logs, scope: scopeCode });
  } catch (error) {
    logger.app.error('[AdminAudit] Error loading audit logs:', error);
    sendError(res, 'Failed to retrieve audit logs.', 500);
  }
}

export {
  assignUserRoleHandler,
  enrollUserAppHandler,
  getAdminContextHandler,
  getAppsHandler,
  getAuditLogsHandler,
  getBillingHandler,
  getOverviewHandler,
  getRolesHandler,
  getUsersHandler,
  revokeUserRoleHandler,
  toggleAppPageHandler,
  updateUserStatusHandler
};
