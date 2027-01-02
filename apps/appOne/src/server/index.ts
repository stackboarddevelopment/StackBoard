import adminRoutes from './routes/admin.routes.js';
import authRoutes from './routes/auth.routes.js';
import bankAccountRoutes from './routes/bank-account.routes.js';
import {
  checkDatabaseHealth,
  closeDatabasePools,
  testDatabaseConnection,
} from './config/database.config.js';
import {
  checkRedisHealth,
  closeRedisConnection,
  getRedisClient,
  testRedisConnection,
} from './config/redis.config.js';
import {
  clientDistPath,
  publicPath,
  renderSpaHandler,
  setStaticCacheHeaders,
} from './services/ssr.service.js';
import { closeLogger, logger } from './utils/logger.js';
import compression from 'compression';
import { config } from './config/env.config.js';
import cookieParser from 'cookie-parser';
import { createHealthRouter } from './routes/health.routes.js';
import { csrfProtectionMiddleware } from './middlewares/csrf.middleware.js';
import { ensureDefaultPermissionsSeeded } from './services/permission.service.js';
import { errorHandlerMiddleware, httpLoggerMiddleware } from './middlewares/logger.middleware.js';
import express from 'express';
import fs from 'fs';
import http from 'http';
import { initS3Bucket } from './services/s3.service.js';
import orderRoutes from './routes/order.routes.js';
import raffleRoutes from './routes/raffle.routes.js';
import { releaseExpiredReservationsThrottled } from './services/order.service.js';
import { runScheduledBackupIfDue } from './services/backup.service.js';
import { securityHeadersMiddleware } from './middlewares/security-headers.middleware.js';

const app = express();
app.disable('x-powered-by');
const PORT = config.port;
const HOST = config.host;
let isShuttingDown = false;

if (config.trustProxy) {
  app.set('trust proxy', config.trustProxy);
}

app.use(compression({ threshold: 1024 }));
app.use(cookieParser());
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true, limit: '10mb' }));
app.use(securityHeadersMiddleware);
app.use(httpLoggerMiddleware);
app.use(csrfProtectionMiddleware);

app.use('/api', adminRoutes);
app.use('/api', authRoutes);
app.use('/api', bankAccountRoutes);
app.use('/api', orderRoutes);
app.use('/api', raffleRoutes);
app.use(createHealthRouter(() => isShuttingDown));

if (fs.existsSync(clientDistPath)) {
  app.use(express.static(clientDistPath, { index: false, setHeaders: setStaticCacheHeaders }));
}
app.use(express.static(publicPath, { index: false, setHeaders: setStaticCacheHeaders }));

app.get('*', (req, res) => {
  void renderSpaHandler(req, res);
});

app.use(errorHandlerMiddleware);

const server = http.createServer(app);

async function waitForDependencies(): Promise<void> {
  getRedisClient();
  const maxAttempts = 15;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const [dbHealth, redisOk] = await Promise.all([
      checkDatabaseHealth(),
      checkRedisHealth(1500),
    ]);
    if (dbHealth.ok && redisOk) {
      return;
    }
    if (attempt < maxAttempts) {
      await new Promise((resolve) => setTimeout(resolve, 1000));
    }
  }
}

let expirationSweepTimer: ReturnType<typeof setInterval> | null = null;
let backupSchedulerTimer: ReturnType<typeof setInterval> | null = null;

server.listen(PORT, HOST, async () => {
  logger.system.info(`[AppOne] Server listening on http://${HOST}:${PORT}`);
  await waitForDependencies();
  await Promise.allSettled([testDatabaseConnection(), testRedisConnection()]);
  await initS3Bucket();
  try {
    await ensureDefaultPermissionsSeeded();
  } catch (err) {
    logger.system.warn('[AppOne] Failed to seed default RBAC permissions:', err);
  }

  void releaseExpiredReservationsThrottled().catch((err) => {
    logger.system.warn('[AppOne] Initial expired reservation sweep failed:', err);
  });

  expirationSweepTimer = setInterval(() => {
    void releaseExpiredReservationsThrottled().catch((err) => {
      logger.system.warn('[AppOne] Periodic expired reservation sweep failed:', err);
    });
  }, 60_000);
  expirationSweepTimer.unref();

  backupSchedulerTimer = setInterval(() => {
    void runScheduledBackupIfDue().catch((err) => {
      logger.system.warn('[AppOne] Periodic backup check failed:', err);
    });
  }, 60_000);
  backupSchedulerTimer.unref();
});

const gracefulShutdown = async (signal: string, exitCode = 0): Promise<void> => {
  if (isShuttingDown) {
    return;
  }
  isShuttingDown = true;
  if (expirationSweepTimer) {
    clearInterval(expirationSweepTimer);
    expirationSweepTimer = null;
  }
  if (backupSchedulerTimer) {
    clearInterval(backupSchedulerTimer);
    backupSchedulerTimer = null;
  }
  logger.system.info(`[AppOne] Signal ${signal} received. Starting graceful shutdown...`);

  const forceExitTimer = setTimeout(() => {
    logger.system.error('[AppOne] Graceful shutdown timed out. Forcing exit.');
    process.exit(1);
  }, 10000);
  forceExitTimer.unref();

  try {
    await new Promise<void>((resolve) => {
      server.close(() => {
        logger.system.info('[AppOne] HTTP server closed.');
        resolve();
      });
      if (typeof (server as any).closeIdleConnections === 'function') {
        (server as any).closeIdleConnections();
      }
    });
  } catch (err) {
    logger.system.error('[AppOne] Error closing HTTP server:', err);
  }

  await Promise.allSettled([closeDatabasePools(), closeRedisConnection()]);
  clearTimeout(forceExitTimer);
  logger.system.info('[AppOne] Database pools and Redis closed. Exiting.');
  await closeLogger();
  process.exit(exitCode);
};

process.on('SIGTERM', () => {
  void gracefulShutdown('SIGTERM', 0);
});
process.on('SIGINT', () => {
  void gracefulShutdown('SIGINT', 0);
});

process.on('uncaughtException', (err: Error) => {
  logger.error(`[Process] Uncaught Exception: ${err.message}`, {
    name: err.name,
    stack: err.stack,
  });
  void gracefulShutdown('uncaughtException', 1);
});

process.on('unhandledRejection', (reason: any) => {
  logger.error('[Process] Unhandled Rejection:', {
    reason: reason instanceof Error ? { message: reason.message, stack: reason.stack } : reason,
  });
});

export default app;
