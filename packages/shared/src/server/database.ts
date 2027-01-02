import { logger } from './logger.js';
import mysql, { type Pool } from 'mysql2/promise';

interface MonitoredPoolOptions {
  connectionLimit?: number;
  database: string;
  host: string;
  label: string;
  password: string;
  port: number;
  queueLimit?: number;
  slowQueryMs?: number;
  user: string;
}

function parseDbPoolLimit(raw?: string, fallback = 15): number {
  const parsed = Number.parseInt(String(raw || ''), 10);
  if (!Number.isFinite(parsed) || parsed < 2) {
    return fallback;
  }
  return Math.min(100, parsed);
}

function formatSqlPreview(sql: unknown): string {
  if (typeof sql === 'string') {
    return sql.replace(/\s+/g, ' ').trim().slice(0, 220);
  }
  if (sql && typeof sql === 'object' && 'sql' in sql && typeof (sql as { sql: unknown }).sql === 'string') {
    return (sql as { sql: string }).sql.replace(/\s+/g, ' ').trim().slice(0, 220);
  }
  return String(sql).slice(0, 220);
}

function createMonitoredPool(options: MonitoredPoolOptions): Pool {
  const limit = parseDbPoolLimit(
    options.connectionLimit !== undefined ? String(options.connectionLimit) : process.env.DB_POOL_LIMIT,
    15
  );
  const slowThreshold = options.slowQueryMs ?? 250;

  const createdPool = mysql.createPool({
    connectTimeout: 10000,
    connectionLimit: limit,
    database: options.database,
    dateStrings: true,
    enableKeepAlive: true,
    host: options.host,
    idleTimeout: 60000,
    keepAliveInitialDelay: 10000,
    maxIdle: limit,
    password: options.password,
    port: options.port,
    queueLimit: options.queueLimit ?? 500,
    timezone: 'Z',
    user: options.user,
    waitForConnections: true,
  });

  const rawExecute = createdPool.execute.bind(createdPool);
  const rawQuery = createdPool.query.bind(createdPool);

  (createdPool as unknown as Record<string, unknown>).execute = async function (
    sql: unknown,
    values?: unknown
  ): Promise<unknown> {
    const start = Date.now();
    try {
      const result = await rawExecute(sql as never, values as never);
      const duration = Date.now() - start;
      if (duration >= slowThreshold) {
        logger.database.warn(`[${options.label}] [Slow Query] (${duration}ms) ${formatSqlPreview(sql)}`);
      }
      return result;
    } catch (err: unknown) {
      const duration = Date.now() - start;
      const errObj = err as { code?: string; errno?: number; message?: string; sqlState?: string };
      logger.database.error(`[${options.label}] Query Failed (${duration}ms): ${formatSqlPreview(sql)}`, {
        code: errObj?.code,
        errno: errObj?.errno,
        error: errObj?.message,
        sqlState: errObj?.sqlState,
      });
      throw err;
    }
  };

  (createdPool as unknown as Record<string, unknown>).query = async function (
    sql: unknown,
    values?: unknown
  ): Promise<unknown> {
    const start = Date.now();
    try {
      const result = await rawQuery(sql as never, values as never);
      const duration = Date.now() - start;
      if (duration >= slowThreshold) {
        logger.database.warn(`[${options.label}] [Slow Query] (${duration}ms) ${formatSqlPreview(sql)}`);
      }
      return result;
    } catch (err: unknown) {
      const duration = Date.now() - start;
      const errObj = err as { code?: string; errno?: number; message?: string; sqlState?: string };
      logger.database.error(`[${options.label}] Query Failed (${duration}ms): ${formatSqlPreview(sql)}`, {
        code: errObj?.code,
        errno: errObj?.errno,
        error: errObj?.message,
        sqlState: errObj?.sqlState,
      });
      throw err;
    }
  };

  return createdPool;
}

async function pingPool(targetPool: Pool, dbName: string, label: string): Promise<boolean> {
  if (!dbName) return false;
  try {
    const conn = await targetPool.getConnection();
    try {
      await conn.ping();
    } finally {
      conn.release();
    }
    logger.database.info(`[${label}] MySQL connection established successfully with database: ${dbName}`);
    return true;
  } catch (error) {
    logger.database.error(`[${label}] Failed to connect to MySQL database (${dbName}):`, error);
    return false;
  }
}

async function silentPingPool(targetPool: Pool, timeoutMs = 2000): Promise<boolean> {
  let timer: ReturnType<typeof setTimeout> | null = null;
  let timedOut = false;

  const pingTask = (async () => {
    const conn = await targetPool.getConnection();
    try {
      if (timedOut) {
        return false;
      }
      await conn.ping();
      return !timedOut;
    } finally {
      conn.release();
    }
  })().catch(() => false);

  const timeoutTask = new Promise<boolean>((resolve) => {
    timer = setTimeout(() => {
      timedOut = true;
      resolve(false);
    }, timeoutMs);
    timer.unref();
  });

  try {
    return await Promise.race([pingTask, timeoutTask]);
  } finally {
    if (timer) {
      clearTimeout(timer);
    }
  }
}

export {
  createMonitoredPool,
  parseDbPoolLimit,
  pingPool,
  silentPingPool
};

export type {
  MonitoredPoolOptions
};
