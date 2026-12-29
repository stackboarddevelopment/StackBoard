import { config } from './env.config.js';
import { logger } from '../utils/logger.js';
import mysql, { type Pool } from 'mysql2/promise';

function formatSqlPreview(sql: any): string {
  if (typeof sql === 'string') {
    return sql.replace(/\s+/g, ' ').trim();
  }
  if (sql && typeof sql.sql === 'string') {
    return sql.sql.replace(/\s+/g, ' ').trim();
  }
  return String(sql);
}

function createMonitoredPool(database: string, label: string): Pool {
  const createdPool = mysql.createPool({
    connectTimeout: 10000,
    connectionLimit: 20,
    database,
    dateStrings: true,
    enableKeepAlive: true,
    host: config.db.host,
    idleTimeout: 60000,
    keepAliveInitialDelay: 10000,
    maxIdle: 20,
    password: config.db.password,
    port: config.db.port,
    queueLimit: 100,
    user: config.db.user,
    waitForConnections: true,
  });

  const rawExecute = createdPool.execute.bind(createdPool);
  const rawQuery = createdPool.query.bind(createdPool);

  (createdPool as any).execute = async function (sql: any, values?: any): Promise<any> {
    const start = Date.now();
    const sqlPreview = formatSqlPreview(sql);
    try {
      const result = await rawExecute(sql, values);
      const duration = Date.now() - start;
      if (duration > 300) {
        logger.database.warn(`[${label}] [Slow Query] (${duration}ms) ${sqlPreview}`);
      } else {
        logger.database.debug(`[${label}] Query Executed (${duration}ms) ${sqlPreview}`);
      }
      return result;
    } catch (err: any) {
      const duration = Date.now() - start;
      logger.database.error(`[${label}] Query Failed (${duration}ms): ${sqlPreview}`, {
        code: err.code,
        errno: err.errno,
        error: err.message,
        sqlState: err.sqlState,
      });
      throw err;
    }
  };

  (createdPool as any).query = async function (sql: any, values?: any): Promise<any> {
    const start = Date.now();
    const sqlPreview = formatSqlPreview(sql);
    try {
      const result = await rawQuery(sql, values);
      const duration = Date.now() - start;
      if (duration > 300) {
        logger.database.warn(`[${label}] [Slow Query] (${duration}ms) ${sqlPreview}`);
      } else {
        logger.database.debug(`[${label}] Query Executed (${duration}ms) ${sqlPreview}`);
      }
      return result;
    } catch (err: any) {
      const duration = Date.now() - start;
      logger.database.error(`[${label}] Query Failed (${duration}ms): ${sqlPreview}`, {
        code: err.code,
        errno: err.errno,
        error: err.message,
        sqlState: err.sqlState,
      });
      throw err;
    }
  };

  return createdPool;
}

const centralPool = createMonitoredPool(config.db.name, 'AdminDB');
const pool = centralPool;
const spriteboardPool = config.db.spriteboardName
  ? createMonitoredPool(config.db.spriteboardName, 'SpriteBoardDB')
  : null;

function getSpriteBoardPool(): Pool {
  if (!spriteboardPool) {
    throw new Error('SpriteBoard database is not configured.');
  }
  return spriteboardPool;
}

async function pingPool(targetPool: Pool, dbName: string, label: string): Promise<boolean> {
  if (!dbName) return false;
  try {
    const conn = await targetPool.getConnection();
    await conn.ping();
    conn.release();
    logger.database.info(`[${label}] MySQL connection established successfully with database: ${dbName}`);
    return true;
  } catch (error) {
    logger.database.error(`[${label}] Failed to connect to MySQL database (${dbName}):`, error);
    return false;
  }
}

async function testDatabaseConnection(): Promise<boolean> {
  return pingPool(centralPool, config.db.name, 'AdminDB');
}

async function silentPingPool(targetPool: Pool, timeoutMs = 2000): Promise<boolean> {
  let timer: ReturnType<typeof setTimeout> | null = null;
  try {
    const pingTask = (async () => {
      const conn = await targetPool.getConnection();
      try {
        await conn.ping();
        return true;
      } finally {
        conn.release();
      }
    })();

    const timeoutTask = new Promise<boolean>((resolve) => {
      timer = setTimeout(() => resolve(false), timeoutMs);
      timer.unref();
    });

    return await Promise.race([pingTask, timeoutTask]);
  } catch {
    return false;
  } finally {
    if (timer) {
      clearTimeout(timer);
    }
  }
}

async function checkDatabaseHealth(): Promise<{ adminDb: boolean; ok: boolean }> {
  const adminDb = await silentPingPool(centralPool);
  return {
    adminDb,
    ok: adminDb,
  };
}

async function closeDatabasePools(): Promise<void> {
  const closers: Promise<unknown>[] = [centralPool.end()];
  if (spriteboardPool) {
    closers.push(spriteboardPool.end());
  }
  await Promise.allSettled(closers);
}

export {
  centralPool,
  checkDatabaseHealth,
  closeDatabasePools,
  getSpriteBoardPool,
  pool,
  testDatabaseConnection
};
