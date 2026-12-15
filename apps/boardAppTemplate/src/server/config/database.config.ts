import { config } from './env.config.js';
import { createMonitoredPool, pingPool, silentPingPool } from '@boardstack/shared/server';
import type { Pool } from 'mysql2/promise';

const centralPool: Pool = createMonitoredPool({
  connectionLimit: config.db.poolLimit,
  database: config.db.centralName,
  host: config.db.host,
  label: 'CentralDB',
  password: config.db.password || '',
  port: config.db.port,
  user: config.db.user,
});

const appPool: Pool = createMonitoredPool({
  connectionLimit: config.db.poolLimit,
  database: config.db.appName,
  host: config.db.host,
  label: 'AppTemplateDB',
  password: config.db.password || '',
  port: config.db.port,
  user: config.db.user,
});

const pool: Pool = centralPool;

async function testDatabaseConnection(): Promise<boolean> {
  const [centralOk, appOk] = await Promise.all([
    pingPool(centralPool, config.db.centralName, 'CentralDB'),
    pingPool(appPool, config.db.appName, 'AppTemplateDB'),
  ]);
  return centralOk && appOk;
}

async function checkDatabaseHealth(): Promise<{ appDb: boolean; centralDb: boolean; ok: boolean }> {
  const [centralDb, appDb] = await Promise.all([
    silentPingPool(centralPool),
    silentPingPool(appPool),
  ]);
  return {
    appDb,
    centralDb,
    ok: centralDb && appDb,
  };
}

async function closeDatabasePools(): Promise<void> {
  await Promise.allSettled([centralPool.end(), appPool.end()]);
}

export {
  appPool,
  centralPool,
  checkDatabaseHealth,
  closeDatabasePools,
  pool,
  testDatabaseConnection
};
