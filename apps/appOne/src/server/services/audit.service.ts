import crypto from 'crypto';
import { logger } from '../utils/logger.js';
import { pool } from '../config/database.config.js';
import type { ResultSetHeader, RowDataPacket } from 'mysql2/promise';

type AuditSource = 'desktop' | 'system' | 'web';
type AuditActorType = 'admin' | 'buyer' | 'system';

interface RecordAuditInput {
  action: string;
  actorId?: number | null;
  actorLabel?: string | null;
  actorType: AuditActorType;
  entityId?: string | null;
  entityType: string;
  ipAddress?: string | null;
  metadata?: Record<string, unknown> | null;
  source: AuditSource;
}

interface AuditLogRecord {
  action: string;
  actor_id: number | null;
  actor_label: string | null;
  actor_type: AuditActorType;
  created_at: string;
  entity_id: string | null;
  entity_type: string;
  id: number;
  ip_address: string | null;
  metadata: Record<string, unknown> | null;
  source: AuditSource;
  uuid: string;
}

interface AuditLogPageResult {
  logs: AuditLogRecord[];
  pagination: {
    limit: number;
    page: number;
    total: number;
    total_pages: number;
  };
}

interface AuditLogRow extends RowDataPacket {
  action: string;
  actor_id: number | null;
  actor_label: string | null;
  actor_type: AuditActorType;
  created_at: string;
  entity_id: string | null;
  entity_type: string;
  id: number;
  ip_address: string | null;
  metadata_json: unknown;
  source: AuditSource;
  uuid: string;
}

async function recordAuditLog(input: RecordAuditInput): Promise<void> {
  try {
    const uuid = crypto.randomUUID();
    const metadataStr = input.metadata ? JSON.stringify(input.metadata) : null;
    await pool.execute<ResultSetHeader>(
      `INSERT INTO audit_logs (uuid, source, actor_type, actor_id, actor_label, action, entity_type, entity_id, ip_address, metadata_json)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        uuid,
        input.source,
        input.actorType,
        input.actorId ?? null,
        input.actorLabel ? String(input.actorLabel).slice(0, 120) : null,
        String(input.action).slice(0, 80),
        String(input.entityType).slice(0, 50),
        input.entityId ? String(input.entityId).slice(0, 64) : null,
        input.ipAddress ? String(input.ipAddress).slice(0, 45) : null,
        metadataStr,
      ]
    );
  } catch (err) {
    logger.system.warn('[Audit] Failed to write audit log:', err);
  }
}

function parseMetadata(raw: unknown): Record<string, unknown> | null {
  if (!raw) return null;
  if (typeof raw === 'object') return raw as Record<string, unknown>;
  if (typeof raw === 'string') {
    try {
      return JSON.parse(raw) as Record<string, unknown>;
    } catch {
      return null;
    }
  }
  return null;
}

async function listAuditLogs(params: {
  limit?: number;
  page?: number;
  search?: string;
  source?: string;
}): Promise<AuditLogPageResult> {
  const conditions: string[] = [];
  const sqlParams: Array<number | string> = [];

  const cleanSource = String(params.source || '').trim().toLowerCase();
  if (cleanSource === 'web' || cleanSource === 'desktop' || cleanSource === 'system') {
    conditions.push('source = ?');
    sqlParams.push(cleanSource);
  }

  const trimmedSearch = String(params.search || '').trim();
  if (trimmedSearch) {
    const like = `%${trimmedSearch}%`;
    conditions.push('(action LIKE ? OR entity_type LIKE ? OR entity_id LIKE ? OR actor_label LIKE ? OR ip_address LIKE ?)');
    sqlParams.push(like, like, like, like, like);
  }

  const whereSql = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  const limit = Math.max(10, Math.min(100, Number.isInteger(params.limit) ? Number(params.limit) : 50));

  const [countRows] = await pool.execute<Array<RowDataPacket & { total: number }>>(
    `SELECT COUNT(*) AS total FROM audit_logs ${whereSql}`,
    sqlParams
  );
  const total = Number(countRows[0]?.total || 0);
  const totalPages = Math.max(1, Math.ceil(total / limit));
  const page = Math.max(1, Math.min(totalPages, Number.isInteger(params.page) ? Number(params.page) : 1));
  const offset = (page - 1) * limit;

  if (total === 0) {
    return {
      logs: [],
      pagination: { limit, page, total: 0, total_pages: 1 },
    };
  }

  const [rows] = await pool.execute<AuditLogRow[]>(
    `SELECT id, uuid, source, actor_type, actor_id, actor_label, action, entity_type, entity_id, ip_address, metadata_json, created_at
     FROM audit_logs
     ${whereSql}
     ORDER BY id DESC
     LIMIT ${limit} OFFSET ${offset}`,
    sqlParams
  );

  return {
    logs: rows.map((row) => ({
      action: row.action,
      actor_id: row.actor_id ?? null,
      actor_label: row.actor_label || null,
      actor_type: row.actor_type,
      created_at: row.created_at,
      entity_id: row.entity_id || null,
      entity_type: row.entity_type,
      id: Number(row.id),
      ip_address: row.ip_address || null,
      metadata: parseMetadata(row.metadata_json),
      source: row.source,
      uuid: row.uuid,
    })),
    pagination: { limit, page, total, total_pages: totalPages },
  };
}

export {
  listAuditLogs,
  recordAuditLog
};

export type {
  AuditActorType,
  AuditLogPageResult,
  AuditLogRecord,
  AuditSource,
  RecordAuditInput
};
