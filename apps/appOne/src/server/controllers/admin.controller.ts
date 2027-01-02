import {
  approveRegistrationRequest,
  AuthServiceError,
  type PublicRegistrationRequest,
  type PublicUser,
  rejectRegistrationRequest,
  type UserRole,
  type UserStatus,
} from '../services/auth.service.js';
import {
  BackupServiceError,
  createDatabaseBackup,
  deleteDatabaseBackup,
  getBackupSettings,
  getDatabaseBackupFile,
  listDatabaseBackups,
  updateBackupSettings,
} from '../services/backup.service.js';
import { getClientIp } from '../utils/ip.util.js';
import { listAuditLogs, recordAuditLog } from '../services/audit.service.js';
import { listAllPermissionsWithRoles, setPermissionsForRole } from '../services/permission.service.js';
import { pool } from '../config/database.config.js';
import type { Request, Response } from 'express';
import type { ResultSetHeader, RowDataPacket } from 'mysql2/promise';

const ALLOWED_ROLES: ReadonlySet<UserRole> = new Set(['superadmin', 'admin', 'moderator']);
const ALLOWED_STATUSES: ReadonlySet<UserStatus> = new Set(['active', 'suspended', 'disabled']);
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function getAuthUser(req: Request): PublicUser | null {
  return ((req as any).authUser as PublicUser | undefined) || null;
}

async function handleListUsers(req: Request, res: Response): Promise<void> {
  const search = typeof req.query.search === 'string' ? req.query.search.trim() : '';
  let rows: Array<RowDataPacket & PublicUser>;
  if (search) {
    const like = `%${search}%`;
    const [found] = await pool.execute<Array<RowDataPacket & PublicUser>>(
      'SELECT id, uuid, username, email, role, status, created_at FROM users WHERE username LIKE ? OR email LIKE ? ORDER BY id ASC',
      [like, like]
    );
    rows = found;
  } else {
    const [found] = await pool.execute<Array<RowDataPacket & PublicUser>>(
      'SELECT id, uuid, username, email, role, status, created_at FROM users ORDER BY id ASC'
    );
    rows = found;
  }
  res.status(200).json({ ok: true, users: rows });
}

async function handleUpdateUser(req: Request, res: Response): Promise<void> {
  const targetUuid = String(req.params.uuid || '').trim();
  if (!UUID_PATTERN.test(targetUuid)) {
    res.status(404).json({ code: 'USER_NOT_FOUND', error: 'User not found.', ok: false });
    return;
  }

  const actor = getAuthUser(req);
  const [rows] = await pool.execute<Array<RowDataPacket & PublicUser>>(
    'SELECT id, uuid, username, email, role, status, created_at FROM users WHERE uuid = ? LIMIT 1',
    [targetUuid]
  );
  if (rows.length === 0) {
    res.status(404).json({ code: 'USER_NOT_FOUND', error: 'User not found.', ok: false });
    return;
  }
  const target = rows[0];

  const nextRole = typeof req.body?.role === 'string' ? (req.body.role.trim().toLowerCase() as UserRole) : target.role;
  const nextStatus = typeof req.body?.status === 'string' ? (req.body.status.trim().toLowerCase() as UserStatus) : target.status;

  if (!ALLOWED_ROLES.has(nextRole)) {
    res.status(400).json({ code: 'INVALID_ROLE', error: 'Invalid role provided.', ok: false });
    return;
  }
  if (!ALLOWED_STATUSES.has(nextStatus)) {
    res.status(400).json({ code: 'INVALID_STATUS', error: 'Invalid status provided.', ok: false });
    return;
  }
  if (actor && actor.id === target.id && (nextRole !== target.role || nextStatus !== 'active')) {
    res.status(400).json({ code: 'SELF_MODIFY_BLOCKED', error: 'You cannot demote or disable your own account.', ok: false });
    return;
  }

  await pool.execute<ResultSetHeader>(
    'UPDATE users SET role = ?, status = ? WHERE id = ?',
    [nextRole, nextStatus, target.id]
  );

  if (nextStatus !== 'active') {
    await pool.execute<ResultSetHeader>('DELETE FROM admin_sessions WHERE user_id = ?', [target.id]);
  }

  void recordAuditLog({
    action: 'user.updated',
    actorId: actor?.id ?? null,
    actorLabel: actor?.username || null,
    actorType: 'admin',
    entityId: target.uuid,
    entityType: 'user',
    ipAddress: getClientIp(req),
    metadata: {
      new_role: nextRole,
      new_status: nextStatus,
      previous_role: target.role,
      previous_status: target.status,
      target_email: target.email,
    },
    source: 'desktop',
  });

  res.status(200).json({
    ok: true,
    user: {
      ...target,
      role: nextRole,
      status: nextStatus,
    },
  });
}

async function handleListRegistrationRequests(req: Request, res: Response): Promise<void> {
  const status = typeof req.query.status === 'string' ? req.query.status.trim().toLowerCase() : '';
  const hasFilter = status === 'pending' || status === 'approved' || status === 'rejected';
  const [rows] = hasFilter
    ? await pool.execute<Array<RowDataPacket & PublicRegistrationRequest & { review_note: string | null }>>(
        'SELECT id, uuid, username, email, requested_role, status, review_note, created_at FROM registration_requests WHERE status = ? ORDER BY created_at DESC LIMIT 200',
        [status]
      )
    : await pool.execute<Array<RowDataPacket & PublicRegistrationRequest & { review_note: string | null }>>(
        "SELECT id, uuid, username, email, requested_role, status, review_note, created_at FROM registration_requests ORDER BY FIELD(status, 'pending', 'approved', 'rejected'), created_at DESC LIMIT 200"
      );

  res.status(200).json({ ok: true, requests: rows });
}

async function handleApproveRegistrationRequest(req: Request, res: Response): Promise<void> {
  const requestUuid = String(req.params.uuid || '').trim();
  const actor = getAuthUser(req);
  const rawRole = typeof req.body?.role === 'string' ? (req.body.role.trim().toLowerCase() as UserRole) : 'moderator';
  const assignedRole: UserRole = ALLOWED_ROLES.has(rawRole) ? rawRole : 'moderator';

  try {
    const user = await approveRegistrationRequest(requestUuid, actor?.id ?? null, assignedRole);
    void recordAuditLog({
      action: 'registration_request.approved',
      actorId: actor?.id ?? null,
      actorLabel: actor?.username || null,
      actorType: 'admin',
      entityId: requestUuid,
      entityType: 'registration_request',
      ipAddress: getClientIp(req),
      metadata: { assigned_role: assignedRole, created_user_uuid: user.uuid, email: user.email },
      source: 'desktop',
    });
    res.status(200).json({ ok: true, user });
  } catch (err) {
    if (err instanceof AuthServiceError) {
      res.status(err.status).json({ code: err.code, error: err.message, ok: false });
      return;
    }
    res.status(500).json({ code: 'INTERNAL_SERVER_ERROR', error: 'Failed to approve registration request.', ok: false });
  }
}

async function handleRejectRegistrationRequest(req: Request, res: Response): Promise<void> {
  const requestUuid = String(req.params.uuid || '').trim();
  const actor = getAuthUser(req);
  const reviewNote = typeof req.body?.review_note === 'string' ? req.body.review_note : '';

  try {
    await rejectRegistrationRequest(requestUuid, actor?.id ?? null, reviewNote);
    void recordAuditLog({
      action: 'registration_request.rejected',
      actorId: actor?.id ?? null,
      actorLabel: actor?.username || null,
      actorType: 'admin',
      entityId: requestUuid,
      entityType: 'registration_request',
      ipAddress: getClientIp(req),
      metadata: { review_note: reviewNote.trim() || null },
      source: 'desktop',
    });
    res.status(200).json({ ok: true });
  } catch (err) {
    if (err instanceof AuthServiceError) {
      res.status(err.status).json({ code: err.code, error: err.message, ok: false });
      return;
    }
    res.status(500).json({ code: 'INTERNAL_SERVER_ERROR', error: 'Failed to reject registration request.', ok: false });
  }
}

async function handleGetPermissionsMatrix(_req: Request, res: Response): Promise<void> {
  const matrix = await listAllPermissionsWithRoles();
  res.status(200).json({ ok: true, roles: matrix.role_permissions, ...matrix });
}

async function handleUpdateRolePermissions(req: Request, res: Response): Promise<void> {
  const role = String(req.params.role || '').trim().toLowerCase() as UserRole;
  if (!ALLOWED_ROLES.has(role)) {
    res.status(400).json({ code: 'INVALID_ROLE', error: 'Invalid role provided.', ok: false });
    return;
  }
  const actor = getAuthUser(req);
  const updatedCodes = await setPermissionsForRole(role, req.body?.permissions);

  void recordAuditLog({
    action: 'permissions.updated',
    actorId: actor?.id ?? null,
    actorLabel: actor?.username || null,
    actorType: 'admin',
    entityId: role,
    entityType: 'role',
    ipAddress: getClientIp(req),
    metadata: { permissions: updatedCodes },
    source: 'desktop',
  });

  res.status(200).json({ ok: true, permissions: updatedCodes, role });
}

async function handleListAuditLogs(req: Request, res: Response): Promise<void> {
  const source = typeof req.query.source === 'string' ? req.query.source : '';
  const search = typeof req.query.search === 'string' ? req.query.search : '';
  const page = Number(req.query.page || 1);
  const limit = Number(req.query.limit || 50);
  const result = await listAuditLogs({ limit, page, search, source });
  res.status(200).json({ ok: true, logs: result.logs, pagination: result.pagination });
}

function handleBackupError(res: Response, err: unknown, fallbackMessage: string): void {
  if (err instanceof BackupServiceError) {
    res.status(err.status).json({ code: err.code, error: err.message, ok: false });
    return;
  }
  res.status(500).json({ code: 'INTERNAL_SERVER_ERROR', error: fallbackMessage, ok: false });
}

async function handleListBackups(_req: Request, res: Response): Promise<void> {
  try {
    const [backups, settings] = await Promise.all([
      listDatabaseBackups(100),
      getBackupSettings(),
    ]);
    res.status(200).json({ backups, ok: true, settings });
  } catch (err) {
    handleBackupError(res, err, 'Failed to load database backups.');
  }
}

async function handleCreateBackup(req: Request, res: Response): Promise<void> {
  try {
    const actor = getAuthUser(req);
    const backup = await createDatabaseBackup('manual', actor?.id ?? null);
    const settings = await getBackupSettings();
    await recordAuditLog({
      action: 'backup.manual_created',
      actorId: actor?.id ?? null,
      actorLabel: actor?.email || actor?.username || null,
      actorType: 'admin',
      entityId: backup.uuid,
      entityType: 'database_backup',
      ipAddress: getClientIp(req),
      metadata: {
        duration_ms: backup.duration_ms,
        file_name: backup.file_name,
        rows_count: backup.rows_count,
        size_bytes: backup.size_bytes,
        tables_count: backup.tables_count,
      },
      source: 'desktop',
    });
    res.status(201).json({ backup, ok: true, settings });
  } catch (err) {
    handleBackupError(res, err, 'Failed to create database backup.');
  }
}

async function handleUpdateBackupSettings(req: Request, res: Response): Promise<void> {
  try {
    const actor = getAuthUser(req);
    const settings = await updateBackupSettings(req.body || {}, actor?.id ?? null);
    await recordAuditLog({
      action: 'backup.settings_updated',
      actorId: actor?.id ?? null,
      actorLabel: actor?.email || actor?.username || null,
      actorType: 'admin',
      entityId: '1',
      entityType: 'backup_settings',
      ipAddress: getClientIp(req),
      metadata: {
        auto_enabled: settings.auto_enabled,
        interval_hours: settings.interval_hours,
        retention_count: settings.retention_count,
      },
      source: 'desktop',
    });
    res.status(200).json({ ok: true, settings });
  } catch (err) {
    handleBackupError(res, err, 'Failed to update backup settings.');
  }
}

async function handleDownloadBackup(req: Request, res: Response): Promise<void> {
  try {
    const uuid = String(req.params.uuid || '').trim();
    const actor = getAuthUser(req);
    const { buffer, fileName } = await getDatabaseBackupFile(uuid);
    await recordAuditLog({
      action: 'backup.downloaded',
      actorId: actor?.id ?? null,
      actorLabel: actor?.email || actor?.username || null,
      actorType: 'admin',
      entityId: uuid,
      entityType: 'database_backup',
      ipAddress: getClientIp(req),
      metadata: { file_name: fileName, size_bytes: buffer.length },
      source: 'desktop',
    });
    res.status(200).json({
      content_type: 'application/gzip',
      data_base64: buffer.toString('base64'),
      file_name: fileName,
      ok: true,
    });
  } catch (err) {
    handleBackupError(res, err, 'Failed to download backup file.');
  }
}

async function handleDeleteBackup(req: Request, res: Response): Promise<void> {
  try {
    const uuid = String(req.params.uuid || '').trim();
    const actor = getAuthUser(req);
    await deleteDatabaseBackup(uuid);
    await recordAuditLog({
      action: 'backup.deleted',
      actorId: actor?.id ?? null,
      actorLabel: actor?.email || actor?.username || null,
      actorType: 'admin',
      entityId: uuid,
      entityType: 'database_backup',
      ipAddress: getClientIp(req),
      source: 'desktop',
    });
    res.status(200).json({ ok: true });
  } catch (err) {
    handleBackupError(res, err, 'Failed to delete database backup.');
  }
}

export {
  handleApproveRegistrationRequest,
  handleCreateBackup,
  handleDeleteBackup,
  handleDownloadBackup,
  handleGetPermissionsMatrix,
  handleListAuditLogs,
  handleListBackups,
  handleListRegistrationRequests,
  handleListUsers,
  handleRejectRegistrationRequest,
  handleUpdateBackupSettings,
  handleUpdateRolePermissions,
  handleUpdateUser
};
