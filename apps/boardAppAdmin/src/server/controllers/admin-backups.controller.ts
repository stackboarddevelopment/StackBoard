import {
  BackupError,
  createBackup,
  deleteBackup,
  getBackupByUuid,
  getBackupSchedule,
  getDecryptedBackupDownload,
  listBackups,
  listManagedDatabasesWithTables,
  updateBackupSchedule,
  verifyBackupIntegrity,
} from '../services/backup.service.js';
import { config } from '../config/env.config.js';
import { getClientIp } from '../utils/ip.util.js';
import { logger } from '../utils/logger.js';
import { recordAdminAuditLog } from '../services/admin-rbac.service.js';
import type { Request, Response } from 'express';
import { sendError, sendSuccess } from '../utils/response.util.js';
import type { ValidatedAdminSession } from '../middlewares/auth.middleware.js';

function getActorUserId(req: Request): number | null {
  const session = (req as any).adminSession as ValidatedAdminSession | undefined;
  return session?.user?.id ?? null;
}

function handleBackupControllerError(res: Response, error: unknown, fallbackMessage: string): void {
  if (error instanceof BackupError) {
    sendError(res, error.message, error.statusCode, { code: error.code });
    return;
  }
  sendError(res, fallbackMessage, 500);
}

async function getBackupTargetsHandler(_req: Request, res: Response): Promise<void> {
  try {
    const targets = await listManagedDatabasesWithTables();
    sendSuccess(res, { targets });
  } catch (error) {
    logger.app.error('[AdminBackups] Error listing backup targets:', error);
    handleBackupControllerError(res, error, 'Error loading backup targets.');
  }
}

async function listBackupsHandler(req: Request, res: Response): Promise<void> {
  try {
    const limit = Number(req.query.limit || 25);
    const offset = Number(req.query.offset || 0);
    const search = typeof req.query.search === 'string' ? req.query.search : '';
    const data = await listBackups(limit, offset, search);
    sendSuccess(res, data);
  } catch (error) {
    logger.app.error('[AdminBackups] Error listing backups:', error);
    handleBackupControllerError(res, error, 'Error loading database backups.');
  }
}

async function createBackupHandler(req: Request, res: Response): Promise<void> {
  try {
    const { databases, notes, scopeType, tables } = req.body || {};
    const validScope = scopeType === 'database' || scopeType === 'tables' ? scopeType : 'platform';
    const actorUserId = getActorUserId(req);

    const backup = await createBackup({
      actorUserId,
      databases: Array.isArray(databases) ? databases.map((d: unknown) => String(d)) : undefined,
      notes: typeof notes === 'string' ? notes : undefined,
      scopeType: validScope,
      tables: Array.isArray(tables) ? tables.map((t: unknown) => String(t)) : undefined,
      triggerType: 'manual',
    });

    await recordAdminAuditLog({
      action: 'backup.create',
      actorUserId,
      appId: null,
      details: {
        databases: backup.databases,
        rowCount: backup.row_count,
        scopeType: backup.scope_type,
        storedBytes: backup.stored_bytes,
        tableCount: backup.table_count,
        tables: backup.tables,
      },
      ipAddress: getClientIp(req),
      resourceId: backup.uuid,
      resourceType: 'database_backup',
    });

    sendSuccess(res, { backup }, 201);
  } catch (error) {
    logger.app.error('[AdminBackups] Error creating backup:', error);
    handleBackupControllerError(res, error, 'Error creating database backup.');
  }
}

async function verifyBackupHandler(req: Request, res: Response): Promise<void> {
  try {
    const backupUuid = String(req.params.uuid || '').trim();
    const result = await verifyBackupIntegrity(backupUuid);

    await recordAdminAuditLog({
      action: 'backup.verify',
      actorUserId: getActorUserId(req),
      appId: null,
      details: {
        sha256Plaintext: result.sha256Plaintext,
        sha256Stored: result.sha256Stored,
        verified: result.verified,
      },
      ipAddress: getClientIp(req),
      resourceId: backupUuid,
      resourceType: 'database_backup',
    });

    sendSuccess(res, result);
  } catch (error) {
    logger.app.error('[AdminBackups] Error verifying backup:', error);
    handleBackupControllerError(res, error, 'Backup verification failed.');
  }
}

async function downloadBackupHandler(req: Request, res: Response): Promise<void> {
  try {
    const backupUuid = String(req.params.uuid || '').trim();
    const session = (req as any).adminSession as ValidatedAdminSession | undefined;
    const isSuperAdmin = Boolean(session?.adminContext?.globalRoles?.includes('SUPER_ADMIN'));
    const backupMeta = await getBackupByUuid(backupUuid);
    if (!backupMeta || backupMeta.status !== 'completed') {
      sendError(res, 'Completed backup not found.', 404, { code: 'BACKUP_NOT_FOUND' });
      return;
    }
    const centralDbName = String(config.db.centralName || '').trim().toLowerCase();
    const includesCentralDb = backupMeta.scope_type === 'platform' ||
      backupMeta.databases.some((db) => db.trim().toLowerCase() === centralDbName);
    if (includesCentralDb && !isSuperAdmin) {
      sendError(res, 'Only Super Admin can download backups containing the central identity database.', 403, {
        code: 'SUPER_ADMIN_REQUIRED',
      });
      return;
    }

    const fileData = await getDecryptedBackupDownload(backupUuid);

    await recordAdminAuditLog({
      action: 'backup.download',
      actorUserId: getActorUserId(req),
      appId: null,
      details: {
        filename: fileData.filename,
        sizeBytes: fileData.buffer.length,
      },
      ipAddress: getClientIp(req),
      resourceId: backupUuid,
      resourceType: 'database_backup',
    });

    const safeFilename = fileData.filename.replace(/[^a-zA-Z0-9._-]/g, '_');
    res.setHeader('Cache-Control', 'no-store, private');
    res.setHeader('Content-Type', fileData.contentType);
    res.setHeader('Content-Disposition', `attachment; filename="${safeFilename}"`);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.status(200).send(fileData.buffer);
  } catch (error) {
    logger.app.error('[AdminBackups] Error downloading backup:', error);
    handleBackupControllerError(res, error, 'Error downloading database backup.');
  }
}

async function deleteBackupHandler(req: Request, res: Response): Promise<void> {
  try {
    const backupUuid = String(req.params.uuid || '').trim();
    const deleted = await deleteBackup(backupUuid);

    await recordAdminAuditLog({
      action: 'backup.delete',
      actorUserId: getActorUserId(req),
      appId: null,
      details: {
        filename: deleted.filename,
        scopeType: deleted.scope_type,
      },
      ipAddress: getClientIp(req),
      resourceId: backupUuid,
      resourceType: 'database_backup',
    });

    sendSuccess(res, { deletedUuid: deleted.uuid });
  } catch (error) {
    logger.app.error('[AdminBackups] Error deleting backup:', error);
    handleBackupControllerError(res, error, 'Error deleting database backup.');
  }
}

async function getBackupScheduleHandler(_req: Request, res: Response): Promise<void> {
  try {
    const schedule = await getBackupSchedule();
    sendSuccess(res, { schedule });
  } catch (error) {
    logger.app.error('[AdminBackups] Error fetching backup schedule:', error);
    handleBackupControllerError(res, error, 'Error loading backup schedule.');
  }
}

async function updateBackupScheduleHandler(req: Request, res: Response): Promise<void> {
  try {
    const {
      intervalHours,
      isEnabled,
      maxBackups,
      retentionDays,
      runHourUtc,
      scopeType,
      targetDatabases,
    } = req.body || {};

    const actorUserId = getActorUserId(req);
    const schedule = await updateBackupSchedule({
      actorUserId,
      intervalHours: Number(intervalHours),
      isEnabled: Boolean(isEnabled),
      maxBackups: Number(maxBackups),
      retentionDays: Number(retentionDays),
      runHourUtc: Number(runHourUtc),
      scopeType: scopeType === 'database' ? 'database' : 'platform',
      targetDatabases: Array.isArray(targetDatabases)
        ? targetDatabases.map((d: unknown) => String(d))
        : undefined,
    });

    await recordAdminAuditLog({
      action: 'backup.schedule.update',
      actorUserId,
      appId: null,
      details: {
        intervalHours: schedule.interval_hours,
        isEnabled: schedule.is_enabled,
        maxBackups: schedule.max_backups,
        retentionDays: schedule.retention_days,
        runHourUtc: schedule.run_hour_utc,
        scopeType: schedule.scope_type,
        targetDatabases: schedule.target_databases,
      },
      ipAddress: getClientIp(req),
      resourceId: '1',
      resourceType: 'backup_schedule',
    });

    sendSuccess(res, { schedule });
  } catch (error) {
    logger.app.error('[AdminBackups] Error updating backup schedule:', error);
    handleBackupControllerError(res, error, 'Error updating backup schedule.');
  }
}

export {
  createBackupHandler,
  deleteBackupHandler,
  downloadBackupHandler,
  getBackupScheduleHandler,
  getBackupTargetsHandler,
  listBackupsHandler,
  updateBackupScheduleHandler,
  verifyBackupHandler
};
