import { config } from './env.config.js';
import { createMonitoredPool, pingPool, silentPingPool } from '@boardstack/shared/server';
import type { Pool } from 'mysql2/promise';

function createAdminMonitoredPool(database: string, label: string): Pool {
  return createMonitoredPool({
    connectionLimit: config.db.poolLimit,
    database,
    host: config.db.host,
    label,
    password: config.db.password || '',
    port: config.db.port,
    user: config.db.user,
  });
}

const centralPool: Pool = createAdminMonitoredPool(config.db.centralName, 'CentralDB');
const pool: Pool = centralPool;
const appDbPools = new Map<string, Pool>();

function getAppDatabasePool(dbName: string): Pool {
  const cleanName = String(dbName || '').trim();
  if (!/^[a-zA-Z0-9_]+$/.test(cleanName)) {
    throw new Error('Invalid database identifier.');
  }
  const existing = appDbPools.get(cleanName);
  if (existing) {
    return existing;
  }
  const created = createAdminMonitoredPool(cleanName, `AppDB:${cleanName}`);
  appDbPools.set(cleanName, created);
  return created;
}

async function testDatabaseConnection(): Promise<boolean> {
  return pingPool(centralPool, config.db.centralName, 'CentralDB');
}

async function checkDatabaseHealth(): Promise<{ centralDb: boolean; ok: boolean }> {
  const centralDb = await silentPingPool(centralPool);
  return {
    centralDb,
    ok: centralDb,
  };
}

async function closeDatabasePools(): Promise<void> {
  const dynamicPools = Array.from(appDbPools.values());
  appDbPools.clear();
  await Promise.allSettled([
    centralPool.end(),
    ...dynamicPools.map((p) => p.end()),
  ]);
}

export {
  centralPool,
  checkDatabaseHealth,
  closeDatabasePools,
  getAppDatabasePool,
  pool,
  testDatabaseConnection
};
