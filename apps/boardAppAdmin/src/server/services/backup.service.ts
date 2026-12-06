import { centralPool, getAppDatabasePool } from '../config/database.config.js';
import { config } from '../config/env.config.js';
import crypto from 'crypto';
import {
  deletePrivateBackupFromS3,
  getPrivateBackupBufferFromS3,
  uploadPrivateBackupToS3,
} from './s3.service.js';
import { getRedisClient } from '../config/redis.config.js';
import { logger } from '../utils/logger.js';
import mysql, { type RowDataPacket } from 'mysql2/promise';
import { promisify } from 'util';
import zlib from 'zlib';

const gunzipAsync = promisify(zlib.gunzip);

const AUTH_TAG_LENGTH = 16;
const BACKUP_LOCK_KEY = 'admin:backup:run:lock';
const BACKUP_LOCK_TTL_MS = 900000;
const BACKUP_MAGIC = Buffer.from('BSBK01', 'ascii');
const CHUNK_SELECT_ROWS = 500;
const DISALLOWED_SCHEMAS = new Set(['information_schema', 'mysql', 'performance_schema', 'sys']);
const IDENTIFIER_REGEX = /^[a-zA-Z0-9_]+$/;
const INSERT_BATCH_ROWS = 100;
const IV_LENGTH = 12;
const SCHEDULER_CHECK_INTERVAL_MS = 300000;
const SCHEDULER_LOCK_KEY = 'admin:backup:scheduler:lock';
const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type BackupScopeType = 'database' | 'platform' | 'tables';
type BackupTriggerType = 'manual' | 'scheduled';

interface BackupTableTarget {
  dataBytes: number;
  indexBytes: number;
  name: string;
  rows: number;
  totalBytes: number;
}

interface ManagedDatabaseTarget {
  appCode: string;
  appName: string;
  dbName: string;
  isCentral: boolean;
  tableCount: number;
  tables: BackupTableTarget[];
  totalBytes: number;
  totalRows: number;
}

interface BackupRecordItem {
  completed_at: string | null;
  compressed_bytes: number;
  created_at: string;
  created_by_email: string | null;
  created_by_username: string | null;
  databases: string[];
  duration_ms: number;
  encryption_alg: string;
  error_message: string | null;
  expires_at: string | null;
  filename: string;
  notes: string | null;
  row_count: number;
  s3_key: string;
  scope_type: BackupScopeType;
  sha256_plaintext: string | null;
  sha256_stored: string | null;
  status: 'completed' | 'deleted' | 'failed' | 'running';
  storage_bucket: string;
  stored_bytes: number;
  table_count: number;
  tables: string[];
  trigger_type: BackupTriggerType;
  uncompressed_bytes: number;
  uuid: string;
}

interface BackupScheduleItem {
  interval_hours: number;
  is_enabled: boolean;
  last_run_at: string | null;
  max_backups: number;
  next_run_at: string | null;
  retention_days: number;
  run_hour_utc: number;
  scope_type: 'database' | 'platform';
  target_databases: string[];
  updated_at: string;
}

class BackupError extends Error {
  public readonly code: string;
  public readonly statusCode: number;

  public constructor(message: string, code: string, statusCode = 400) {
    super(message);
    this.name = 'BackupError';
    this.code = code;
    this.statusCode = statusCode;
  }
}

let schedulerStarted = false;

function getDerivedEncryptionKey(): Buffer {
  const rawKey = config.backups.encryptionKey.trim();
  if (rawKey.length < 32) {
    throw new BackupError(
      'BACKUP_ENCRYPTION_KEY must be configured with at least 32 characters.',
      'ENCRYPTION_NOT_CONFIGURED',
      500
    );
  }
  return crypto.createHash('sha256').update(rawKey, 'utf8').digest();
}

function buildEncryptionAad(backupUuid: string): Buffer {
  return Buffer.from(`boardstack-backup:${backupUuid}`, 'utf8');
}

function encryptBackupPayload(plaintextGzip: Buffer, backupUuid: string): Buffer {
  const key = getDerivedEncryptionKey();
  const iv = crypto.randomBytes(IV_LENGTH);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  cipher.setAAD(buildEncryptionAad(backupUuid));
  const encrypted = Buffer.concat([cipher.update(plaintextGzip), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return Buffer.concat([BACKUP_MAGIC, iv, authTag, encrypted]);
}

function decryptBackupPayload(encryptedEnvelope: Buffer, backupUuid: string): Buffer {
  const minLength = BACKUP_MAGIC.length + IV_LENGTH + AUTH_TAG_LENGTH + 1;
  if (!Buffer.isBuffer(encryptedEnvelope) || encryptedEnvelope.length < minLength) {
    throw new BackupError('Backup integrity or decryption verification failed.', 'DECRYPTION_FAILED', 500);
  }

  const magic = encryptedEnvelope.subarray(0, BACKUP_MAGIC.length);
  if (!magic.equals(BACKUP_MAGIC)) {
    throw new BackupError('Backup integrity or decryption verification failed.', 'DECRYPTION_FAILED', 500);
  }

  const ivStart = BACKUP_MAGIC.length;
  const authTagStart = ivStart + IV_LENGTH;
  const ciphertextStart = authTagStart + AUTH_TAG_LENGTH;

  const key = getDerivedEncryptionKey();
  const iv = encryptedEnvelope.subarray(ivStart, authTagStart);
  const authTag = encryptedEnvelope.subarray(authTagStart, ciphertextStart);
  const ciphertext = encryptedEnvelope.subarray(ciphertextStart);

  try {
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAAD(buildEncryptionAad(backupUuid));
    decipher.setAuthTag(authTag);
    return Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  } catch {
    throw new BackupError('Backup integrity or decryption verification failed.', 'DECRYPTION_FAILED', 500);
  }
}

function assertValidIdentifier(identifier: string, label: string): string {
  const clean = String(identifier || '').trim();
  if (!IDENTIFIER_REGEX.test(clean)) {
    throw new BackupError(`Invalid ${label} identifier.`, 'INVALID_IDENTIFIER', 400);
  }
  return clean;
}

function escapeSqlIdentifier(identifier: string): string {
  const clean = assertValidIdentifier(identifier, 'SQL');
  return `\`${clean}\``;
}

function formatSqlValue(value: unknown): string {
  if (value === null || value === undefined) {
    return 'NULL';
  }
  if (Buffer.isBuffer(value)) {
    return `X'${value.toString('hex')}'`;
  }
  if (typeof value === 'boolean') {
    return value ? '1' : '0';
  }
  if (typeof value === 'number') {
    return Number.isFinite(value) ? String(value) : 'NULL';
  }
  if (typeof value === 'bigint') {
    return value.toString();
  }
  if (value instanceof Date) {
    return mysql.escape(value);
  }
  if (typeof value === 'object') {
    return mysql.escape(JSON.stringify(value));
  }
  return mysql.escape(String(value));
}

function parseJsonStringArray(raw: unknown): string[] {
  if (Array.isArray(raw)) {
    return raw.map((item) => String(item)).filter(Boolean);
  }
  if (typeof raw === 'string' && raw.trim()) {
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        return parsed.map((item) => String(item)).filter(Boolean);
      }
    } catch {}
  }
  return [];
}

async function listManagedDatabasesWithTables(): Promise<ManagedDatabaseTarget[]> {
  const [appRows] = await centralPool.execute<RowDataPacket[]>(
    "SELECT code, name, db_name FROM apps WHERE is_active = TRUE AND db_name IS NOT NULL AND code <> 'board_app_template' ORDER BY id ASC"
  );

  const databaseMap = new Map<string, { appCode: string; appName: string; isCentral: boolean }>();
  const centralName = String(config.db.centralName || '').trim();
  if (IDENTIFIER_REGEX.test(centralName) && !DISALLOWED_SCHEMAS.has(centralName.toLowerCase())) {
    databaseMap.set(centralName, {
      appCode: 'global',
      appName: 'BoardStack Central',
      isCentral: true,
    });
  }

  for (const row of appRows) {
    const dbName = String(row.db_name || '').trim();
    if (!dbName || !IDENTIFIER_REGEX.test(dbName) || DISALLOWED_SCHEMAS.has(dbName.toLowerCase())) {
      continue;
    }
    if (!databaseMap.has(dbName)) {
      databaseMap.set(dbName, {
        appCode: String(row.code || ''),
        appName: String(row.name || dbName),
        isCentral: false,
      });
    }
  }

  const dbNames = Array.from(databaseMap.keys());
  if (dbNames.length === 0) {
    return [];
  }

  const placeholders = dbNames.map(() => '?').join(', ');
  const [tableRows] = await centralPool.query<RowDataPacket[]>(
    `SELECT TABLE_SCHEMA, TABLE_NAME, TABLE_ROWS, DATA_LENGTH, INDEX_LENGTH
     FROM INFORMATION_SCHEMA.TABLES
     WHERE TABLE_TYPE = 'BASE TABLE' AND TABLE_SCHEMA IN (${placeholders})
     ORDER BY TABLE_SCHEMA ASC, TABLE_NAME ASC`,
    dbNames
  );

  const tablesByDb = new Map<string, BackupTableTarget[]>();
  for (const row of tableRows) {
    const schema = String(row.TABLE_SCHEMA || '');
    const tableName = String(row.TABLE_NAME || '');
    if (!IDENTIFIER_REGEX.test(tableName)) {
      continue;
    }
    const dataBytes = Number(row.DATA_LENGTH) || 0;
    const indexBytes = Number(row.INDEX_LENGTH) || 0;
    const list = tablesByDb.get(schema) || [];
    list.push({
      dataBytes,
      indexBytes,
      name: tableName,
      rows: Number(row.TABLE_ROWS) || 0,
      totalBytes: dataBytes + indexBytes,
    });
    tablesByDb.set(schema, list);
  }

  return dbNames.map((dbName) => {
    const meta = databaseMap.get(dbName)!;
    const tables = tablesByDb.get(dbName) || [];
    let totalBytes = 0;
    let totalRows = 0;
    for (const table of tables) {
      totalBytes += table.totalBytes;
      totalRows += table.rows;
    }
    return {
      appCode: meta.appCode,
      appName: meta.appName,
      dbName,
      isCentral: meta.isCentral,
      tableCount: tables.length,
      tables,
      totalBytes,
      totalRows,
    };
  });
}

async function withBackupLock<T>(lockKey: string, ttlMs: number, fn: () => Promise<T>): Promise<T> {
  const redis = getRedisClient();
  const lockToken = crypto.randomUUID();
  const acquired = await redis.set(lockKey, lockToken, 'PX', ttlMs, 'NX');
  if (acquired !== 'OK') {
    throw new BackupError(
      'Another backup operation is currently in progress. Please wait for it to complete.',
      'BACKUP_IN_PROGRESS',
      409
    );
  }

  try {
    return await fn();
  } finally {
    try {
      await redis.eval(
        "if redis.call('get', KEYS[1]) == ARGV[1] then return redis.call('del', KEYS[1]) else return 0 end",
        1,
        lockKey,
        lockToken
      );
    } catch {}
  }
}

async function createGzipSqlDump(
  plan: Array<{ dbName: string; tables: string[] }>,
  includeDatabaseStatements: boolean
): Promise<{
  gzipBuffer: Buffer;
  rowCount: number;
  sha256Plaintext: string;
  tableCount: number;
  uncompressedBytes: number;
}> {
  const gzip = zlib.createGzip({ level: 6 });
  const compressedChunks: Buffer[] = [];
  const plaintextHash = crypto.createHash('sha256');
  let uncompressedBytes = 0;
  let totalRows = 0;
  let totalTables = 0;

  const streamDone = new Promise<void>((resolve, reject) => {
    gzip.on('data', (chunk: Buffer) => {
      compressedChunks.push(chunk);
    });
    gzip.on('end', () => resolve());
    gzip.on('error', (err) => reject(err));
  });

  const writeSql = async (sqlText: string): Promise<void> => {
    const buf = Buffer.from(sqlText, 'utf8');
    uncompressedBytes += buf.length;
    plaintextHash.update(buf);
    if (!gzip.write(buf)) {
      await new Promise<void>((resolve) => {
        gzip.once('drain', resolve);
      });
    }
  };

  try {
    await writeSql(
      "SET NAMES utf8mb4;\nSET FOREIGN_KEY_CHECKS=0;\nSET UNIQUE_CHECKS=0;\nSET SQL_MODE='NO_AUTO_VALUE_ON_ZERO';\n\n"
    );

    for (const target of plan) {
      const dbIdent = escapeSqlIdentifier(target.dbName);
      const pool = target.dbName === config.db.centralName
        ? centralPool
        : getAppDatabasePool(target.dbName);
      const conn = await pool.getConnection();
      let inTransaction = false;

      try {
        await conn.query('SET SESSION TRANSACTION ISOLATION LEVEL REPEATABLE READ');
        await conn.query('START TRANSACTION WITH CONSISTENT SNAPSHOT');
        inTransaction = true;

        if (includeDatabaseStatements) {
          await writeSql(
            `CREATE DATABASE IF NOT EXISTS ${dbIdent} CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;\nUSE ${dbIdent};\n\n`
          );
        }

        for (const tableName of target.tables) {
          const tableIdent = escapeSqlIdentifier(tableName);
          totalTables += 1;

          const [createRows] = await conn.query<RowDataPacket[]>(`SHOW CREATE TABLE ${dbIdent}.${tableIdent}`);
          const createSqlRaw = String(createRows[0]?.['Create Table'] || '');
          if (!createSqlRaw) {
            throw new BackupError(`Could not inspect schema for table ${target.dbName}.${tableName}.`, 'SCHEMA_READ_FAILED', 500);
          }
          const createSql = createSqlRaw.trim().endsWith(';') ? createSqlRaw.trim() : `${createSqlRaw.trim()};`;
          await writeSql(`DROP TABLE IF EXISTS ${tableIdent};\n${createSql}\n\n`);

          const [columnRows] = await conn.query<RowDataPacket[]>(
            `SELECT COLUMN_NAME
             FROM INFORMATION_SCHEMA.COLUMNS
             WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ? AND EXTRA NOT LIKE '%GENERATED%'
             ORDER BY ORDINAL_POSITION ASC`,
            [target.dbName, tableName]
          );

          const columnNames = columnRows.map((c) => assertValidIdentifier(String(c.COLUMN_NAME), 'column'));
          if (columnNames.length === 0) {
            continue;
          }

          const columnListSql = columnNames.map((col) => `\`${col}\``).join(', ');
          const [pkRows] = await conn.query<RowDataPacket[]>(
            `SELECT COLUMN_NAME
             FROM INFORMATION_SCHEMA.KEY_COLUMN_USAGE
             WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ? AND CONSTRAINT_NAME = 'PRIMARY'
             ORDER BY ORDINAL_POSITION ASC`,
            [target.dbName, tableName]
          );
          const pkColumns = pkRows.map((pk) => `\`${assertValidIdentifier(String(pk.COLUMN_NAME), 'column')}\``);
          const orderBySql = pkColumns.length > 0 ? ` ORDER BY ${pkColumns.join(', ')}` : '';

          let offset = 0;
          while (true) {
            const [dataRows] = await conn.query<RowDataPacket[]>(
              `SELECT ${columnListSql} FROM ${dbIdent}.${tableIdent}${orderBySql} LIMIT ${CHUNK_SELECT_ROWS} OFFSET ${offset}`
            );

            if (!dataRows || dataRows.length === 0) {
              break;
            }

            for (let i = 0; i < dataRows.length; i += INSERT_BATCH_ROWS) {
              const batch = dataRows.slice(i, i + INSERT_BATCH_ROWS);
              const valuesList = batch.map((row) => {
                const tuple = columnNames.map((col) => formatSqlValue(row[col])).join(', ');
                return `(${tuple})`;
              });
              await writeSql(`INSERT INTO ${tableIdent} (${columnListSql}) VALUES\n${valuesList.join(',\n')};\n`);
            }

            totalRows += dataRows.length;
            offset += dataRows.length;

            if (dataRows.length < CHUNK_SELECT_ROWS) {
              break;
            }
          }

          await writeSql('\n');
        }

        await conn.commit();
        inTransaction = false;
      } catch (err) {
        if (inTransaction) {
          try {
            await conn.rollback();
          } catch {}
        }
        throw err;
      } finally {
        conn.release();
      }
    }

    await writeSql('SET UNIQUE_CHECKS=1;\nSET FOREIGN_KEY_CHECKS=1;\n');
    gzip.end();
    await streamDone;

    return {
      gzipBuffer: Buffer.concat(compressedChunks),
      rowCount: totalRows,
      sha256Plaintext: plaintextHash.digest('hex'),
      tableCount: totalTables,
      uncompressedBytes,
    };
  } catch (err) {
    gzip.destroy();
    throw err;
  }
}

function buildBackupFilename(scopeType: BackupScopeType, databases: string[], tables: string[]): string {
  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  if (scopeType === 'platform') {
    return `boardstack-platform-${stamp}.sql.gz`;
  }
  const dbPart = (databases[0] || 'db').replace(/[^a-zA-Z0-9_]/g, '').slice(0, 40);
  if (scopeType === 'tables') {
    const tablePart = tables.length === 1
      ? tables[0].replace(/[^a-zA-Z0-9_]/g, '').slice(0, 32)
      : `${tables.length}-tables`;
    return `boardstack-${dbPart}-${tablePart}-${stamp}.sql.gz`;
  }
  return `boardstack-${dbPart}-${stamp}.sql.gz`;
}

async function resolveBackupPlan(params: {
  databases?: string[];
  scopeType: BackupScopeType;
  tables?: string[];
}): Promise<{
  databases: string[];
  includeDatabaseStatements: boolean;
  plan: Array<{ dbName: string; tables: string[] }>;
  tables: string[];
}> {
  const managedTargets = await listManagedDatabasesWithTables();
  const byDb = new Map(managedTargets.map((t) => [t.dbName, t]));

  if (params.scopeType === 'platform') {
    const plan = managedTargets
      .filter((t) => t.tables.length > 0)
      .map((t) => ({
        dbName: t.dbName,
        tables: t.tables.map((tbl) => tbl.name),
      }));
    if (plan.length === 0) {
      throw new BackupError('No managed databases with tables found.', 'NO_TARGETS', 400);
    }
    return {
      databases: plan.map((p) => p.dbName),
      includeDatabaseStatements: true,
      plan,
      tables: [],
    };
  }

  const requestedDbs = Array.from(new Set((params.databases || []).map((d) => String(d || '').trim()).filter(Boolean)));
  if (requestedDbs.length === 0) {
    throw new BackupError('At least one database must be selected.', 'MISSING_DATABASES', 400);
  }

  for (const dbName of requestedDbs) {
    if (!IDENTIFIER_REGEX.test(dbName) || !byDb.has(dbName)) {
      throw new BackupError(`Database "${dbName}" is not managed or allowed.`, 'INVALID_DATABASE', 400);
    }
  }

  if (params.scopeType === 'database') {
    const plan = requestedDbs.map((dbName) => {
      const target = byDb.get(dbName)!;
      return {
        dbName,
        tables: target.tables.map((t) => t.name),
      };
    });
    return {
      databases: requestedDbs,
      includeDatabaseStatements: true,
      plan,
      tables: [],
    };
  }

  if (requestedDbs.length !== 1) {
    throw new BackupError('Table-level backups require selecting exactly one database.', 'SINGLE_DATABASE_REQUIRED', 400);
  }

  const singleDb = requestedDbs[0];
  const dbTarget = byDb.get(singleDb)!;
  const validTableSet = new Set(dbTarget.tables.map((t) => t.name));
  const requestedTables = Array.from(new Set((params.tables || []).map((t) => String(t || '').trim()).filter(Boolean)));

  if (requestedTables.length === 0) {
    throw new BackupError('At least one table must be selected for a table backup.', 'MISSING_TABLES', 400);
  }

  for (const tbl of requestedTables) {
    if (!IDENTIFIER_REGEX.test(tbl) || !validTableSet.has(tbl)) {
      throw new BackupError(`Table "${tbl}" does not exist in "${singleDb}".`, 'INVALID_TABLE', 400);
    }
  }

  return {
    databases: [singleDb],
    includeDatabaseStatements: false,
    plan: [{ dbName: singleDb, tables: requestedTables }],
    tables: requestedTables,
  };
}

async function runRetentionCleanup(): Promise<number> {
  const schedule = await getBackupSchedule();
  const deletedUuids: string[] = [];

  const [expiredRows] = await centralPool.execute<RowDataPacket[]>(
    `SELECT uuid, s3_key, storage_bucket
     FROM database_backups
     WHERE status = 'completed' AND expires_at IS NOT NULL AND expires_at <= NOW()`
  );

  for (const row of expiredRows) {
    const uuid = String(row.uuid);
    await deletePrivateBackupFromS3(String(row.s3_key), String(row.storage_bucket));
    await centralPool.execute(
      `UPDATE database_backups SET status = 'deleted' WHERE uuid = ?`,
      [uuid]
    );
    deletedUuids.push(uuid);
  }

  const maxBackups = Math.max(1, Number(schedule.max_backups) || 30);
  const [excessRows] = await centralPool.query<RowDataPacket[]>(
    `SELECT uuid, s3_key, storage_bucket
     FROM database_backups
     WHERE status = 'completed'
     ORDER BY created_at DESC, id DESC
     LIMIT 1000 OFFSET ?`,
    [maxBackups]
  );

  for (const row of excessRows) {
    const uuid = String(row.uuid);
    await deletePrivateBackupFromS3(String(row.s3_key), String(row.storage_bucket));
    await centralPool.execute(
      `UPDATE database_backups SET status = 'deleted' WHERE uuid = ?`,
      [uuid]
    );
    deletedUuids.push(uuid);
  }

  if (deletedUuids.length > 0) {
    logger.system.info(`[Backup] Retention cleanup removed ${deletedUuids.length} expired/excess backup(s).`);
  }

  return deletedUuids.length;
}

async function createBackup(params: {
  actorUserId: number | null;
  databases?: string[];
  notes?: string;
  scopeType: BackupScopeType;
  tables?: string[];
  triggerType: BackupTriggerType;
}): Promise<BackupRecordItem> {
  if (!config.awsS3.backupsBucket) {
    throw new BackupError('AWS_S3_BACKUPS_BUCKET is not configured.', 'BACKUPS_BUCKET_NOT_CONFIGURED', 500);
  }
  getDerivedEncryptionKey();

  const resolved = await resolveBackupPlan({
    databases: params.databases,
    scopeType: params.scopeType,
    tables: params.tables,
  });

  const notes = typeof params.notes === 'string' && params.notes.trim()
    ? params.notes.trim().slice(0, 255)
    : null;

  return withBackupLock(BACKUP_LOCK_KEY, BACKUP_LOCK_TTL_MS, async () => {
    const startedAt = Date.now();
    const backupUuid = crypto.randomUUID();
    const filename = buildBackupFilename(params.scopeType, resolved.databases, resolved.tables);
    const datePrefix = new Date().toISOString().slice(0, 10);
    const s3Key = `backups/mysql/${datePrefix}/${backupUuid}-${filename}.enc`;

    await centralPool.execute(
      `INSERT INTO database_backups
       (uuid, scope_type, databases_json, tables_json, trigger_type, status, storage_bucket, s3_key, filename, encryption_alg, notes, created_by_user_id)
       VALUES (?, ?, ?, ?, ?, 'running', ?, ?, ?, 'aes-256-gcm', ?, ?)`,
      [
        backupUuid,
        params.scopeType,
        JSON.stringify(resolved.databases),
        resolved.tables.length > 0 ? JSON.stringify(resolved.tables) : null,
        params.triggerType,
        config.awsS3.backupsBucket,
        s3Key,
        filename,
        notes,
        params.actorUserId,
      ]
    );

    try {
      const dumpResult = await createGzipSqlDump(resolved.plan, resolved.includeDatabaseStatements);
      const encryptedBuffer = encryptBackupPayload(dumpResult.gzipBuffer, backupUuid);
      const sha256Stored = crypto.createHash('sha256').update(encryptedBuffer).digest('hex');

      await uploadPrivateBackupToS3({
        body: encryptedBuffer,
        contentType: 'application/octet-stream',
        key: s3Key,
        metadata: {
          alg: 'aes-256-gcm',
          backup_uuid: backupUuid,
          sha256_plaintext: dumpResult.sha256Plaintext,
        },
      });

      const schedule = await getBackupSchedule();
      const retentionDays = Math.max(1, Number(schedule.retention_days) || 14);
      const durationMs = Math.max(1, Date.now() - startedAt);

      await centralPool.execute(
        `UPDATE database_backups
         SET status = 'completed',
             uncompressed_bytes = ?,
             compressed_bytes = ?,
             stored_bytes = ?,
             sha256_plaintext = ?,
             sha256_stored = ?,
             row_count = ?,
             table_count = ?,
             duration_ms = ?,
             expires_at = DATE_ADD(CURRENT_TIMESTAMP, INTERVAL ? DAY),
             completed_at = CURRENT_TIMESTAMP
         WHERE uuid = ?`,
        [
          dumpResult.uncompressedBytes,
          dumpResult.gzipBuffer.length,
          encryptedBuffer.length,
          dumpResult.sha256Plaintext,
          sha256Stored,
          dumpResult.rowCount,
          dumpResult.tableCount,
          durationMs,
          retentionDays,
          backupUuid,
        ]
      );

      logger.system.info(
        `[Backup] Completed ${params.scopeType} backup ${backupUuid} (${dumpResult.tableCount} tables, ${dumpResult.rowCount} rows, ${encryptedBuffer.length} bytes stored in ${durationMs}ms)`
      );

      const created = await getBackupByUuid(backupUuid);
      if (!created) {
        throw new BackupError('Created backup record could not be loaded.', 'BACKUP_READ_FAILED', 500);
      }

      return created;
    } catch (err: any) {
      const safeError = String(err?.message || 'Backup execution failed.').slice(0, 500);
      await centralPool.execute(
        `UPDATE database_backups
         SET status = 'failed',
             error_message = ?,
             duration_ms = ?,
             completed_at = CURRENT_TIMESTAMP
         WHERE uuid = ?`,
        [safeError, Math.max(1, Date.now() - startedAt), backupUuid]
      ).catch(() => {});
      throw err;
    }
  });
}

function mapBackupRow(row: RowDataPacket): BackupRecordItem {
  return {
    completed_at: row.completed_at ? String(row.completed_at) : null,
    compressed_bytes: Number(row.compressed_bytes) || 0,
    created_at: String(row.created_at),
    created_by_email: row.created_by_email ? String(row.created_by_email) : null,
    created_by_username: row.created_by_username ? String(row.created_by_username) : null,
    databases: parseJsonStringArray(row.databases_json),
    duration_ms: Number(row.duration_ms) || 0,
    encryption_alg: String(row.encryption_alg || 'aes-256-gcm'),
    error_message: row.error_message ? String(row.error_message) : null,
    expires_at: row.expires_at ? String(row.expires_at) : null,
    filename: String(row.filename),
    notes: row.notes ? String(row.notes) : null,
    row_count: Number(row.row_count) || 0,
    s3_key: String(row.s3_key),
    scope_type: String(row.scope_type) as BackupScopeType,
    sha256_plaintext: row.sha256_plaintext ? String(row.sha256_plaintext) : null,
    sha256_stored: row.sha256_stored ? String(row.sha256_stored) : null,
    status: String(row.status) as BackupRecordItem['status'],
    storage_bucket: String(row.storage_bucket),
    stored_bytes: Number(row.stored_bytes) || 0,
    table_count: Number(row.table_count) || 0,
    tables: parseJsonStringArray(row.tables_json),
    trigger_type: String(row.trigger_type) as BackupTriggerType,
    uncompressed_bytes: Number(row.uncompressed_bytes) || 0,
    uuid: String(row.uuid),
  };
}

async function getBackupByUuid(backupUuid: string): Promise<BackupRecordItem | null> {
  if (!UUID_REGEX.test(String(backupUuid || '').trim())) {
    throw new BackupError('Invalid backup identifier.', 'INVALID_UUID', 400);
  }

  const [rows] = await centralPool.execute<RowDataPacket[]>(
    `SELECT b.*, u.username AS created_by_username, u.email AS created_by_email
     FROM database_backups b
     LEFT JOIN users u ON u.id = b.created_by_user_id
     WHERE b.uuid = ? AND b.status != 'deleted'
     LIMIT 1`,
    [backupUuid.trim()]
  );

  if (rows.length === 0) {
    return null;
  }

  return mapBackupRow(rows[0]);
}

async function listBackups(limit = 50, offset = 0, search = ''): Promise<{
  backups: BackupRecordItem[];
  hasMore: boolean;
  security: {
    backupsBucketConfigured: boolean;
    encryptionAlgorithm: string;
    encryptionConfigured: boolean;
    storageBucket: string;
  };
}> {
  const safeLimit = Math.max(1, Math.min(100, Math.floor(Number(limit) || 50)));
  const safeOffset = Math.max(0, Math.floor(Number(offset) || 0));
  const cleanSearch = String(search || '').trim();
  const params: any[] = [];
  let whereSql = "WHERE b.status != 'deleted'";

  if (cleanSearch) {
    const likePattern = `%${cleanSearch}%`;
    whereSql += ` AND (b.filename LIKE ? OR b.scope_type LIKE ? OR b.status LIKE ? OR COALESCE(b.notes, '') LIKE ? OR COALESCE(b.databases_json, '') LIKE ? OR COALESCE(u.username, '') LIKE ?)`;
    params.push(likePattern, likePattern, likePattern, likePattern, likePattern, likePattern);
  }

  const [rows] = await centralPool.query<RowDataPacket[]>(
    `SELECT b.*, u.username AS created_by_username, u.email AS created_by_email
     FROM database_backups b
     LEFT JOIN users u ON u.id = b.created_by_user_id
     ${whereSql}
     ORDER BY b.created_at DESC, b.id DESC
     LIMIT ${safeLimit + 1} OFFSET ${safeOffset}`,
    params
  );

  const hasMore = rows.length > safeLimit;
  const slicedRows = hasMore ? rows.slice(0, safeLimit) : rows;

  return {
    backups: slicedRows.map(mapBackupRow),
    hasMore,
    security: {
      backupsBucketConfigured: Boolean(config.awsS3.backupsBucket),
      encryptionAlgorithm: 'AES-256-GCM',
      encryptionConfigured: config.backups.encryptionKey.trim().length >= 32,
      storageBucket: config.awsS3.backupsBucket || '',
    },
  };
}

async function verifyAndDecryptBackup(backupUuid: string): Promise<{
  decryptedGzip: Buffer;
  record: BackupRecordItem;
}> {
  const record = await getBackupByUuid(backupUuid);
  if (!record || record.status !== 'completed') {
    throw new BackupError('Completed backup not found.', 'BACKUP_NOT_FOUND', 404);
  }

  const encryptedBuffer = await getPrivateBackupBufferFromS3(record.s3_key, record.storage_bucket);
  const actualStoredSha256 = crypto.createHash('sha256').update(encryptedBuffer).digest('hex');

  if (record.sha256_stored && actualStoredSha256 !== record.sha256_stored) {
    throw new BackupError('Stored encrypted checksum mismatch.', 'CHECKSUM_MISMATCH', 500);
  }

  const decryptedGzip = decryptBackupPayload(encryptedBuffer, record.uuid);
  const unzippedSql = await gunzipAsync(decryptedGzip);
  const actualPlainSha256 = crypto.createHash('sha256').update(unzippedSql).digest('hex');

  if (record.sha256_plaintext && actualPlainSha256 !== record.sha256_plaintext) {
    throw new BackupError('Decrypted payload checksum mismatch.', 'CHECKSUM_MISMATCH', 500);
  }

  return {
    decryptedGzip,
    record,
  };
}

async function verifyBackupIntegrity(backupUuid: string): Promise<{
  backupUuid: string;
  compressedBytes: number;
  filename: string;
  sha256Plaintext: string | null;
  sha256Stored: string | null;
  storedBytes: number;
  verified: boolean;
}> {
  const { decryptedGzip, record } = await verifyAndDecryptBackup(backupUuid);

  return {
    backupUuid: record.uuid,
    compressedBytes: decryptedGzip.length,
    filename: record.filename,
    sha256Plaintext: record.sha256_plaintext,
    sha256Stored: record.sha256_stored,
    storedBytes: record.stored_bytes,
    verified: true,
  };
}

async function getDecryptedBackupDownload(backupUuid: string): Promise<{
  buffer: Buffer;
  contentType: string;
  filename: string;
}> {
  const { decryptedGzip, record } = await verifyAndDecryptBackup(backupUuid);

  return {
    buffer: decryptedGzip,
    contentType: 'application/gzip',
    filename: record.filename,
  };
}

async function deleteBackup(backupUuid: string): Promise<BackupRecordItem> {
  const record = await getBackupByUuid(backupUuid);
  if (!record) {
    throw new BackupError('Backup not found.', 'BACKUP_NOT_FOUND', 404);
  }

  if (record.status === 'running') {
    throw new BackupError('Cannot delete a backup while it is still running.', 'BACKUP_RUNNING', 409);
  }

  if (record.s3_key && record.storage_bucket) {
    await deletePrivateBackupFromS3(record.s3_key, record.storage_bucket);
  }

  await centralPool.execute(
    `UPDATE database_backups SET status = 'deleted' WHERE uuid = ?`,
    [record.uuid]
  );

  return record;
}

function computeNextRunAt(intervalHours: number, runHourUtc: number): Date {
  const now = new Date();
  if (intervalHours === 24) {
    const candidate = new Date(Date.UTC(
      now.getUTCFullYear(),
      now.getUTCMonth(),
      now.getUTCDate(),
      runHourUtc,
      0,
      0,
      0
    ));
    if (candidate.getTime() <= now.getTime()) {
      candidate.setUTCDate(candidate.getUTCDate() + 1);
    }
    return candidate;
  }
  return new Date(now.getTime() + intervalHours * 3600 * 1000);
}

async function getBackupSchedule(): Promise<BackupScheduleItem> {
  const [rows] = await centralPool.execute<RowDataPacket[]>(
    'SELECT * FROM backup_schedules WHERE id = 1 LIMIT 1'
  );

  if (rows.length === 0) {
    const nextRun = computeNextRunAt(24, 3);
    await centralPool.execute(
      `INSERT IGNORE INTO backup_schedules (id, is_enabled, interval_hours, run_hour_utc, retention_days, max_backups, scope_type, next_run_at)
       VALUES (1, TRUE, 24, 3, 14, 30, 'platform', ?)`,
      [nextRun]
    );
    return {
      interval_hours: 24,
      is_enabled: true,
      last_run_at: null,
      max_backups: 30,
      next_run_at: nextRun.toISOString(),
      retention_days: 14,
      run_hour_utc: 3,
      scope_type: 'platform',
      target_databases: [],
      updated_at: new Date().toISOString(),
    };
  }

  const row = rows[0];
  return {
    interval_hours: Number(row.interval_hours) || 24,
    is_enabled: Boolean(row.is_enabled),
    last_run_at: row.last_run_at ? String(row.last_run_at) : null,
    max_backups: Number(row.max_backups) || 30,
    next_run_at: row.next_run_at ? String(row.next_run_at) : null,
    retention_days: Number(row.retention_days) || 14,
    run_hour_utc: Number(row.run_hour_utc) || 0,
    scope_type: String(row.scope_type) === 'database' ? 'database' : 'platform',
    target_databases: parseJsonStringArray(row.target_databases_json),
    updated_at: String(row.updated_at),
  };
}

async function updateBackupSchedule(params: {
  actorUserId: number | null;
  intervalHours: number;
  isEnabled: boolean;
  maxBackups: number;
  retentionDays: number;
  runHourUtc: number;
  scopeType: 'database' | 'platform';
  targetDatabases?: string[];
}): Promise<BackupScheduleItem> {
  const intervalHours = Math.max(1, Math.min(168, Math.trunc(Number(params.intervalHours) || 24)));
  const runHourUtc = Math.max(0, Math.min(23, Math.trunc(Number(params.runHourUtc) || 0)));
  const retentionDays = Math.max(1, Math.min(365, Math.trunc(Number(params.retentionDays) || 14)));
  const maxBackups = Math.max(1, Math.min(200, Math.trunc(Number(params.maxBackups) || 30)));
  const scopeType = params.scopeType === 'database' ? 'database' : 'platform';
  let targetDatabases: string[] = [];

  if (scopeType === 'database') {
    const resolved = await resolveBackupPlan({
      databases: params.targetDatabases,
      scopeType: 'database',
    });
    targetDatabases = resolved.databases;
  }

  const nextRunAt = params.isEnabled ? computeNextRunAt(intervalHours, runHourUtc) : null;

  await centralPool.execute(
    `UPDATE backup_schedules
     SET is_enabled = ?,
         interval_hours = ?,
         run_hour_utc = ?,
         retention_days = ?,
         max_backups = ?,
         scope_type = ?,
         target_databases_json = ?,
         next_run_at = ?,
         updated_by_user_id = ?
     WHERE id = 1`,
    [
      params.isEnabled ? 1 : 0,
      intervalHours,
      runHourUtc,
      retentionDays,
      maxBackups,
      scopeType,
      targetDatabases.length > 0 ? JSON.stringify(targetDatabases) : null,
      nextRunAt,
      params.actorUserId,
    ]
  );

  return getBackupSchedule();
}

async function checkAndRunScheduledBackup(): Promise<void> {
  try {
    const schedule = await getBackupSchedule();
    if (!schedule.is_enabled || !schedule.next_run_at) {
      return;
    }

    const nextRunMs = new Date(schedule.next_run_at).getTime();
    if (!Number.isFinite(nextRunMs) || nextRunMs > Date.now()) {
      return;
    }

    await withBackupLock(SCHEDULER_LOCK_KEY, 600000, async () => {
      const fresh = await getBackupSchedule();
      if (!fresh.is_enabled || !fresh.next_run_at) {
        return;
      }
      if (new Date(fresh.next_run_at).getTime() > Date.now()) {
        return;
      }

      await createBackup({
        actorUserId: null,
        databases: fresh.scope_type === 'database' ? fresh.target_databases : undefined,
        notes: 'Scheduled automatic backup',
        scopeType: fresh.scope_type,
        triggerType: 'scheduled',
      });

      await runRetentionCleanup();

      const upcomingRun = computeNextRunAt(fresh.interval_hours, fresh.run_hour_utc);
      await centralPool.execute(
        'UPDATE backup_schedules SET last_run_at = CURRENT_TIMESTAMP, next_run_at = ? WHERE id = 1',
        [upcomingRun]
      );
    });
  } catch (error) {
    logger.system.error('[Backup] Scheduled backup run error:', error);
  }
}

function startBackupScheduler(): void {
  if (schedulerStarted) {
    return;
  }
  schedulerStarted = true;
  setInterval(() => {
    void checkAndRunScheduledBackup();
  }, SCHEDULER_CHECK_INTERVAL_MS).unref();
}

export {
  BackupError,
  createBackup,
  decryptBackupPayload,
  deleteBackup,
  encryptBackupPayload,
  getBackupByUuid,
  getBackupSchedule,
  getDecryptedBackupDownload,
  listBackups,
  listManagedDatabasesWithTables,
  runRetentionCleanup,
  startBackupScheduler,
  updateBackupSchedule,
  verifyBackupIntegrity
};

export type {
  BackupRecordItem,
  BackupScheduleItem,
  BackupScopeType,
  BackupTableTarget,
  BackupTriggerType,
  ManagedDatabaseTarget
};
