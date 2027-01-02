import { config } from '../config/env.config.js';
import crypto from 'crypto';
import { deleteFromS3, getObjectBufferFromS3, uploadToS3 } from './s3.service.js';
import { logger } from '../utils/logger.js';
import { pool } from '../config/database.config.js';
import { recordAuditLog } from './audit.service.js';
import type { ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import { releaseCacheLock, tryAcquireCacheLock } from './cache.service.js';
import zlib from 'zlib';

type BackupStatus = 'completed' | 'failed';
type BackupTriggerType = 'auto' | 'manual';

interface BackupSettingsRow extends RowDataPacket {
  auto_enabled: number | boolean;
  id: number;
  interval_hours: number;
  last_run_at: string | null;
  retention_count: number;
  updated_at: string;
  updated_by: number | null;
}

interface BackupSettingsRecord {
  auto_enabled: boolean;
  interval_hours: number;
  last_run_at: string | null;
  next_run_at: string | null;
  retention_count: number;
  updated_at: string;
}

interface DatabaseBackupRow extends RowDataPacket {
  created_at: string;
  created_by: number | null;
  created_by_email?: string | null;
  duration_ms: number;
  error_message: string | null;
  file_name: string;
  id: number;
  rows_count: number;
  s3_key: string | null;
  size_bytes: number;
  status: BackupStatus;
  tables_count: number;
  trigger_type: BackupTriggerType;
  uuid: string;
}

interface DatabaseBackupRecord {
  created_at: string;
  created_by: number | null;
  created_by_email: string | null;
  duration_ms: number;
  error_message: string | null;
  file_name: string;
  id: number;
  rows_count: number;
  s3_key: string | null;
  size_bytes: number;
  status: BackupStatus;
  tables_count: number;
  trigger_type: BackupTriggerType;
  uuid: string;
}

interface UpdateBackupSettingsInput {
  auto_enabled?: unknown;
  interval_hours?: unknown;
  retention_count?: unknown;
}

class BackupServiceError extends Error {
  public readonly code: string;
  public readonly status: number;

  constructor(message: string, code: string, status = 400) {
    super(message);
    this.name = 'BackupServiceError';
    this.code = code;
    this.status = status;
  }
}

const ALLOWED_INTERVAL_HOURS = new Set([1, 6, 12, 24, 72, 168]);
const BACKUP_CHUNK_SIZE = 500;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function escapeIdentifier(name: string): string {
  return `\`${String(name).replace(/`/g, '``')}\``;
}

function parseMysqlTimestampMs(raw: string | null): number | null {
  if (!raw) return null;
  const trimmed = String(raw).trim();
  if (!trimmed) return null;
  const hasZone = /(?:Z|[+-]\d{2}:?\d{2})$/i.test(trimmed);
  const normalized = trimmed.includes('T') ? trimmed : trimmed.replace(' ', 'T');
  const ms = new Date(hasZone ? normalized : `${normalized}Z`).getTime();
  return Number.isNaN(ms) ? null : ms;
}

function formatBackupFileName(dbName: string, shortId: string): string {
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  const stamp = `${now.getUTCFullYear()}-${pad(now.getUTCMonth() + 1)}-${pad(now.getUTCDate())}_${pad(now.getUTCHours())}-${pad(now.getUTCMinutes())}-${pad(now.getUTCSeconds())}`;
  const safeDb = (dbName || 'database').replace(/[^a-zA-Z0-9_-]/g, '_');
  return `${safeDb}_${stamp}_${shortId}.sql.gz`;
}

function mapSettingsRow(row: BackupSettingsRow): BackupSettingsRecord {
  const autoEnabled = Boolean(row.auto_enabled);
  const intervalHours = Number(row.interval_hours) || 24;
  const lastRunAt = row.last_run_at || null;
  let nextRunAt: string | null = null;
  if (autoEnabled) {
    const lastMs = parseMysqlTimestampMs(lastRunAt);
    const nextMs = lastMs ? lastMs + intervalHours * 3600 * 1000 : Date.now();
    nextRunAt = new Date(nextMs).toISOString();
  }
  return {
    auto_enabled: autoEnabled,
    interval_hours: intervalHours,
    last_run_at: lastRunAt,
    next_run_at: nextRunAt,
    retention_count: Number(row.retention_count) || 14,
    updated_at: row.updated_at,
  };
}

function mapBackupRow(row: DatabaseBackupRow): DatabaseBackupRecord {
  return {
    created_at: row.created_at,
    created_by: row.created_by ?? null,
    created_by_email: row.created_by_email || null,
    duration_ms: Number(row.duration_ms || 0),
    error_message: row.error_message || null,
    file_name: row.file_name,
    id: Number(row.id),
    rows_count: Number(row.rows_count || 0),
    s3_key: row.s3_key || null,
    size_bytes: Number(row.size_bytes || 0),
    status: row.status,
    tables_count: Number(row.tables_count || 0),
    trigger_type: row.trigger_type,
    uuid: row.uuid,
  };
}

async function getBackupSettings(): Promise<BackupSettingsRecord> {
  await pool.execute<ResultSetHeader>('INSERT IGNORE INTO backup_settings (id) VALUES (1)');
  const [rows] = await pool.execute<BackupSettingsRow[]>(
    'SELECT id, auto_enabled, interval_hours, retention_count, last_run_at, updated_by, updated_at FROM backup_settings WHERE id = 1 LIMIT 1'
  );
  if (rows.length === 0) {
    return {
      auto_enabled: false,
      interval_hours: 24,
      last_run_at: null,
      next_run_at: null,
      retention_count: 14,
      updated_at: new Date().toISOString(),
    };
  }
  return mapSettingsRow(rows[0]);
}

async function updateBackupSettings(
  input: UpdateBackupSettingsInput,
  updatedBy: number | null
): Promise<BackupSettingsRecord> {
  await pool.execute<ResultSetHeader>('INSERT IGNORE INTO backup_settings (id) VALUES (1)');

  const autoEnabled = Boolean(input.auto_enabled);
  const intervalHours = Number(input.interval_hours);
  if (!Number.isInteger(intervalHours) || !ALLOWED_INTERVAL_HOURS.has(intervalHours)) {
    throw new BackupServiceError(
      'Interval must be 1, 6, 12, 24, 72, or 168 hours.',
      'INVALID_BACKUP_INTERVAL',
      400
    );
  }

  const retentionCount = Number(input.retention_count);
  if (!Number.isInteger(retentionCount) || retentionCount < 1 || retentionCount > 100) {
    throw new BackupServiceError(
      'Retention count must be an integer between 1 and 100.',
      'INVALID_BACKUP_RETENTION',
      400
    );
  }

  await pool.execute<ResultSetHeader>(
    'UPDATE backup_settings SET auto_enabled = ?, interval_hours = ?, retention_count = ?, updated_by = ? WHERE id = 1',
    [autoEnabled ? 1 : 0, intervalHours, retentionCount, updatedBy]
  );

  return getBackupSettings();
}

function serializeSqlValue(val: unknown): string {
  if (val === null || val === undefined) {
    return 'NULL';
  }
  if (typeof val === 'object' && !(val instanceof Date) && !Buffer.isBuffer(val)) {
    return pool.escape(JSON.stringify(val));
  }
  return pool.escape(val);
}

async function generateConsistentSqlDump(): Promise<{ rowsCount: number; sql: string; tablesCount: number }> {
  const conn = await pool.getConnection();
  const chunks: string[] = [];
  let tablesCount = 0;
  let rowsCount = 0;

  try {
    await conn.query('SET SESSION TRANSACTION ISOLATION LEVEL REPEATABLE READ');
    await conn.query('START TRANSACTION WITH CONSISTENT SNAPSHOT');

    const [tableRows] = await conn.query<RowDataPacket[]>(
      "SHOW FULL TABLES WHERE Table_type = 'BASE TABLE'"
    );
    const tableNames = tableRows
      .map((row) => {
        const firstKey = Object.keys(row)[0];
        return firstKey ? String(row[firstKey] || '') : '';
      })
      .filter((name) => name.length > 0)
      .sort();

    tablesCount = tableNames.length;
    chunks.push('SET NAMES utf8mb4;');
    chunks.push('SET FOREIGN_KEY_CHECKS = 0;');
    chunks.push('SET SQL_MODE = "NO_AUTO_VALUE_ON_ZERO";');
    chunks.push('');

    for (const tableName of tableNames) {
      const escapedTable = escapeIdentifier(tableName);
      const [createRows] = await conn.query<RowDataPacket[]>(`SHOW CREATE TABLE ${escapedTable}`);
      const createSql = createRows[0]?.['Create Table'] || createRows[0]?.['CREATE TABLE'] || '';
      if (!createSql) continue;

      chunks.push(`DROP TABLE IF EXISTS ${escapedTable};`);
      chunks.push(`${String(createSql)};`);
      chunks.push('');

      let offset = 0;
      while (true) {
        const [dataRows] = await conn.query<RowDataPacket[]>(
          `SELECT * FROM ${escapedTable} LIMIT ${BACKUP_CHUNK_SIZE} OFFSET ${offset}`
        );
        if (dataRows.length === 0) break;

        const columns = Object.keys(dataRows[0]);
        const colList = columns.map(escapeIdentifier).join(', ');
        const valueGroups: string[] = [];

        for (const row of dataRows) {
          const vals = columns.map((col) => serializeSqlValue(row[col]));
          valueGroups.push(`(${vals.join(', ')})`);
        }

        chunks.push(`INSERT INTO ${escapedTable} (${colList}) VALUES\n${valueGroups.join(',\n')};`);
        rowsCount += dataRows.length;
        offset += dataRows.length;
        if (dataRows.length < BACKUP_CHUNK_SIZE) break;
      }
      chunks.push('');
    }

    chunks.push('SET FOREIGN_KEY_CHECKS = 1;');
    chunks.push('');
    await conn.commit();
  } catch (err) {
    try {
      await conn.rollback();
    } catch {}
    throw err;
  } finally {
    conn.release();
  }

  return {
    rowsCount,
    sql: chunks.join('\n'),
    tablesCount,
  };
}

async function pruneOldBackups(retentionCount: number): Promise<void> {
  const safeKeep = Math.max(1, Math.min(100, Number(retentionCount) || 14));
  const [oldRows] = await pool.execute<Array<RowDataPacket & { id: number; s3_key: string | null }>>(
    `SELECT id, s3_key
     FROM database_backups
     WHERE status = 'completed'
     ORDER BY created_at DESC, id DESC
     LIMIT 500 OFFSET ${safeKeep}`
  );
  if (oldRows.length === 0) return;

  for (const row of oldRows) {
    if (row.s3_key) {
      await deleteFromS3(row.s3_key);
    }
    await pool.execute<ResultSetHeader>('DELETE FROM database_backups WHERE id = ?', [row.id]);
  }
}

async function createDatabaseBackup(
  triggerType: BackupTriggerType,
  createdBy: number | null
): Promise<DatabaseBackupRecord> {
  const acquired = await tryAcquireCacheLock('backup:mysql:running', 300);
  if (!acquired) {
    throw new BackupServiceError('A database backup is already in progress.', 'BACKUP_IN_PROGRESS', 409);
  }

  const startedAt = Date.now();
  const backupUuid = crypto.randomUUID();
  const fileName = formatBackupFileName(config.db.name || 'boardstack_app_one', backupUuid.slice(0, 8));
  const s3Key = `backups/${fileName}`;

  try {
    const { rowsCount, sql, tablesCount } = await generateConsistentSqlDump();
    const gzipBuffer = zlib.gzipSync(Buffer.from(sql, 'utf8'), { level: 9 });

    await uploadToS3({
      body: gzipBuffer,
      cacheControl: 'private, no-store',
      contentType: 'application/gzip',
      key: s3Key,
    });

    const durationMs = Math.max(1, Date.now() - startedAt);
    await pool.execute<ResultSetHeader>(
      `INSERT INTO database_backups
        (uuid, trigger_type, status, s3_key, file_name, size_bytes, tables_count, rows_count, duration_ms, created_by)
       VALUES (?, ?, 'completed', ?, ?, ?, ?, ?, ?, ?)`,
      [backupUuid, triggerType, s3Key, fileName, gzipBuffer.length, tablesCount, rowsCount, durationMs, createdBy]
    );

    await pool.execute<ResultSetHeader>('INSERT IGNORE INTO backup_settings (id) VALUES (1)');
    await pool.execute<ResultSetHeader>('UPDATE backup_settings SET last_run_at = NOW() WHERE id = 1');

    const settings = await getBackupSettings();
    try {
      await pruneOldBackups(settings.retention_count);
    } catch (pruneErr) {
      logger.system.warn('[Backup] Failed to prune old backups:', pruneErr);
    }

    const [createdRows] = await pool.execute<DatabaseBackupRow[]>(
      `SELECT b.*, u.email AS created_by_email
       FROM database_backups b
       LEFT JOIN users u ON u.id = b.created_by
       WHERE b.uuid = ?
       LIMIT 1`,
      [backupUuid]
    );
    if (createdRows.length === 0) {
      throw new BackupServiceError('Failed to load created backup record.', 'BACKUP_FAILED', 500);
    }
    return mapBackupRow(createdRows[0]);
  } catch (err: any) {
    const durationMs = Math.max(1, Date.now() - startedAt);
    const errMsg = String(err?.message || 'Backup failed.').slice(0, 500);
    try {
      await pool.execute<ResultSetHeader>(
        `INSERT INTO database_backups
          (uuid, trigger_type, status, s3_key, file_name, size_bytes, tables_count, rows_count, duration_ms, error_message, created_by)
         VALUES (?, ?, 'failed', NULL, ?, 0, 0, 0, ?, ?, ?)`,
        [backupUuid, triggerType, fileName, durationMs, errMsg, createdBy]
      );
    } catch {}
    if (err instanceof BackupServiceError) {
      throw err;
    }
    throw new BackupServiceError(errMsg, 'BACKUP_FAILED', 500);
  } finally {
    await releaseCacheLock('backup:mysql:running');
  }
}

async function listDatabaseBackups(rawLimit = 50): Promise<DatabaseBackupRecord[]> {
  const limit = Math.min(Math.max(1, Number(rawLimit) || 50), 200);
  const [rows] = await pool.execute<DatabaseBackupRow[]>(
    `SELECT b.*, u.email AS created_by_email
     FROM database_backups b
     LEFT JOIN users u ON u.id = b.created_by
     ORDER BY b.created_at DESC, b.id DESC
     LIMIT ${limit}`
  );
  return rows.map(mapBackupRow);
}

async function getDatabaseBackupFile(uuid: string): Promise<{ buffer: Buffer; fileName: string }> {
  if (!UUID_PATTERN.test(uuid)) {
    throw new BackupServiceError('Backup not found.', 'BACKUP_NOT_FOUND', 404);
  }
  const [rows] = await pool.execute<DatabaseBackupRow[]>(
    'SELECT * FROM database_backups WHERE uuid = ? LIMIT 1',
    [uuid]
  );
  if (rows.length === 0 || rows[0].status !== 'completed' || !rows[0].s3_key) {
    throw new BackupServiceError('Backup file not found.', 'BACKUP_NOT_FOUND', 404);
  }
  const asset = await getObjectBufferFromS3(rows[0].s3_key);
  if (!asset) {
    throw new BackupServiceError('Backup object not found in AWS S3.', 'BACKUP_NOT_FOUND', 404);
  }
  return {
    buffer: asset.buffer,
    fileName: rows[0].file_name,
  };
}

async function deleteDatabaseBackup(uuid: string): Promise<void> {
  if (!UUID_PATTERN.test(uuid)) {
    throw new BackupServiceError('Backup not found.', 'BACKUP_NOT_FOUND', 404);
  }
  const [rows] = await pool.execute<DatabaseBackupRow[]>(
    'SELECT * FROM database_backups WHERE uuid = ? LIMIT 1',
    [uuid]
  );
  if (rows.length === 0) {
    throw new BackupServiceError('Backup not found.', 'BACKUP_NOT_FOUND', 404);
  }
  if (rows[0].s3_key) {
    await deleteFromS3(rows[0].s3_key);
  }
  await pool.execute<ResultSetHeader>('DELETE FROM database_backups WHERE uuid = ?', [uuid]);
}

async function runScheduledBackupIfDue(): Promise<void> {
  const settings = await getBackupSettings();
  if (!settings.auto_enabled) {
    return;
  }
  const lastMs = parseMysqlTimestampMs(settings.last_run_at);
  const intervalMs = settings.interval_hours * 3600 * 1000;
  if (lastMs !== null && Date.now() - lastMs < intervalMs) {
    return;
  }

  try {
    const backup = await createDatabaseBackup('auto', null);
    await recordAuditLog({
      action: 'backup.auto_created',
      actorLabel: 'system',
      actorType: 'system',
      entityId: backup.uuid,
      entityType: 'database_backup',
      metadata: {
        duration_ms: backup.duration_ms,
        file_name: backup.file_name,
        rows_count: backup.rows_count,
        size_bytes: backup.size_bytes,
        tables_count: backup.tables_count,
      },
      source: 'system',
    });
    logger.system.info(`[Backup] Automatic backup completed: ${backup.file_name} (${backup.size_bytes} bytes)`);
  } catch (err: any) {
    if (err?.code === 'BACKUP_IN_PROGRESS') {
      return;
    }
    logger.system.warn('[Backup] Automatic scheduled backup failed:', err);
  }
}

export {
  BackupServiceError,
  createDatabaseBackup,
  deleteDatabaseBackup,
  getBackupSettings,
  getDatabaseBackupFile,
  listDatabaseBackups,
  runScheduledBackupIfDue,
  updateBackupSettings
};

export type {
  BackupSettingsRecord,
  BackupStatus,
  BackupTriggerType,
  DatabaseBackupRecord,
  UpdateBackupSettingsInput
};
