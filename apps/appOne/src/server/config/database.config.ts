import { config } from './env.config.js';
import { createMonitoredPool, pingPool, silentPingPool } from '@boardstack/shared/server';
import type { Pool } from 'mysql2/promise';

const pool: Pool = createMonitoredPool({
  connectionLimit: config.db.poolLimit,
  database: config.db.name,
  host: config.db.host,
  label: 'AppDB',
  password: config.db.password || '',
  port: config.db.port,
  user: config.db.user,
});

async function testDatabaseConnection(): Promise<boolean> {
  return pingPool(pool, config.db.name, 'AppDB');
}

async function checkDatabaseHealth(): Promise<{ db: boolean; ok: boolean }> {
  const db = await silentPingPool(pool);
  return {
    db,
    ok: db,
  };
}

async function closeDatabasePools(): Promise<void> {
  await pool.end();
}

export {
  checkDatabaseHealth,
  closeDatabasePools,
  pool,
  testDatabaseConnection
};
