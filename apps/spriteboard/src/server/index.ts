import { acquireDistributedLock, releaseDistributedLock } from '@boardstack/shared/server';
import { asyncHandler } from './middlewares/async.middleware.js';
import authRoutes from './routes/auth.routes.js';
import canvasRoutes from './routes/canvas.routes.js';
import {
  checkDatabaseHealth,
  closeDatabasePools,
  pool,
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
import { errorHandlerMiddleware, httpLoggerMiddleware } from './middlewares/logger.middleware.js';
import express from 'express';
import { flushAllJsonlSegments, startJsonlSegmentFlusher, stopJsonlSegmentFlusher } from './services/canvas-storage.service.js';
import fs from 'fs';
import http from 'http';
import { initS3Bucket } from './services/s3.service.js';
import { securityHeadersMiddleware } from './middlewares/security-headers.middleware.js';
import settingsRoutes from './routes/settings.routes.js';
import { stripeWebhookHandler } from './controllers/subscription.controller.js';
import subscriptionRoutes from './routes/subscription.routes.js';

if (!config.sessionSecret || config.sessionSecret.length < 32) {
  logger.system.error('[SpriteBoard] SESSION_SECRET must be configured with at least 32 characters.');
  process.exit(1);
}

const app = express();
app.disable('x-powered-by');
const PORT = config.port;
const HOST = config.host;
let isShuttingDown = false;

if (config.trustProxy) {
  app.set('trust proxy', config.trustProxy);
}

app.use(compression({ threshold: 1024 }));
app.post('/api/subscription/webhook', express.raw({ type: 'application/json', limit: '1mb' }), asyncHandler(stripeWebhookHandler));
app.use(cookieParser());
app.use(express.json({ limit: '2mb' }));
app.use(express.urlencoded({ extended: true, limit: '2mb' }));
app.use(securityHeadersMiddleware);
app.use(httpLoggerMiddleware);
app.use(csrfProtectionMiddleware);

async function runDatabaseHousekeeping(): Promise<void> {
  const redis = getRedisClient();
  let lockToken: string | null = null;
  try {
    lockToken = await acquireDistributedLock(redis as any, 'lock:housekeeping:spriteboard', 3300);
    if (!lockToken) {
      return;
    }
    await pool.execute('DELETE FROM verification_codes WHERE expires_at < CURRENT_TIMESTAMP LIMIT 1000');
    await pool.execute('DELETE FROM password_resets WHERE expires_at < CURRENT_TIMESTAMP OR used = TRUE LIMIT 1000');
  } catch (error) {
    logger.system.error('[Housekeeping] Error cleaning expired tokens:', error);
  } finally {
    if (lockToken) {
      await releaseDistributedLock(redis as any, 'lock:housekeeping:spriteboard', lockToken);
    }
  }
}

const housekeepingInterval = setInterval(() => {
  void runDatabaseHousekeeping();
}, 3600000);
housekeepingInterval.unref();

app.use('/api', authRoutes);
app.use('/api', canvasRoutes);
app.use('/api', settingsRoutes);
app.use('/api', subscriptionRoutes);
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

server.listen(PORT, HOST, async () => {
  logger.system.info(`[SpriteBoard] Server listening on http://${HOST}:${PORT}`);
  await waitForDependencies();
  await Promise.allSettled([testDatabaseConnection(), testRedisConnection()]);
  await initS3Bucket();
  await runDatabaseHousekeeping();
  startJsonlSegmentFlusher();
});

const gracefulShutdown = async (signal: string, exitCode = 0): Promise<void> => {
  if (isShuttingDown) {
    return;
  }
  isShuttingDown = true;
  logger.system.info(`[SpriteBoard] Signal ${signal} received. Starting graceful shutdown...`);
  clearInterval(housekeepingInterval);
  stopJsonlSegmentFlusher();
  await flushAllJsonlSegments();

  const forceExitTimer = setTimeout(() => {
    logger.system.error('[SpriteBoard] Graceful shutdown timed out. Forcing exit.');
    process.exit(1);
  }, 10000);
  forceExitTimer.unref();

  try {
    await new Promise<void>((resolve) => {
      server.close(() => {
        logger.system.info('[SpriteBoard] HTTP server closed.');
        resolve();
      });
      if (typeof (server as any).closeIdleConnections === 'function') {
        (server as any).closeIdleConnections();
      }
    });
  } catch (err) {
    logger.system.error('[SpriteBoard] Error closing HTTP server:', err);
  }

  await Promise.allSettled([closeDatabasePools(), closeRedisConnection()]);
  clearTimeout(forceExitTimer);
  logger.system.info('[SpriteBoard] Database pools and Redis closed. Exiting.');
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
