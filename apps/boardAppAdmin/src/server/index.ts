import adminRoutes from './routes/admin.routes.js';
import authRoutes from './routes/auth.routes.js';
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
import compression from 'compression';
import { config } from './config/env.config.js';
import cookieParser from 'cookie-parser';
import crypto from 'crypto';
import { csrfProtectionMiddleware } from './middlewares/csrf.middleware.js';
import { errorHandlerMiddleware, httpLoggerMiddleware } from './middlewares/logger.middleware.js';
import { escapeHtml } from './utils/html.util.js';
import express, { Request, Response } from 'express';
import fs from 'fs';
import { getValidatedAdminSession } from './middlewares/auth.middleware.js';
import http from 'http';
import { initS3Bucket } from './services/s3.service.js';
import { logger } from './utils/logger.js';
import path from 'path';
import { processDueScheduledActions } from './services/spriteboard-canvas.service.js';
import settingsRoutes from './routes/settings.routes.js';

if (!config.sessionSecret || config.sessionSecret.length < 32) {
  logger.system.error('[BoardAppAdmin] SESSION_SECRET must be configured with at least 32 characters.');
  process.exit(1);
}

const app = express();
app.disable('x-powered-by');
const PORT = config.port;
const HOST = config.host;
let isShuttingDown = false;

function parseOrigin(rawUrl: string): string {
  if (!rawUrl) return '';
  try {
    return new URL(rawUrl).origin;
  } catch {
    return '';
  }
}

const s3Origin = parseOrigin(config.awsS3.publicUrl);
const isProdHttps =
  config.nodeEnv === 'production' &&
  Boolean(config.appUrl) &&
  config.appUrl.startsWith('https://');

if (config.trustProxy) {
  app.set('trust proxy', config.trustProxy);
}

app.use(compression({ threshold: 1024 }));
app.use(cookieParser());
app.use(express.json({ limit: '2mb' }));
app.use(express.urlencoded({ extended: true, limit: '2mb' }));

app.use((_req, res, next) => {
  const cspNonce = crypto.randomBytes(16).toString('base64');
  res.locals.cspNonce = cspNonce;
  const contentSecurityPolicy = [
    "default-src 'self'",
    "base-uri 'self'",
    "frame-ancestors 'self'",
    "object-src 'none'",
    `script-src 'self' 'nonce-${cspNonce}' https://challenges.cloudflare.com`,
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "font-src 'self' data: https://fonts.gstatic.com",
    `img-src 'self' data: blob: https:${s3Origin ? ` ${s3Origin}` : ''}`,
    `connect-src 'self' https://challenges.cloudflare.com${s3Origin ? ` ${s3Origin}` : ''}`,
    "frame-src 'self' https://challenges.cloudflare.com",
  ].join('; ');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  res.setHeader('Content-Security-Policy', contentSecurityPolicy);
  if (isProdHttps) {
    res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  }
  next();
});

app.use(httpLoggerMiddleware);
app.use(csrfProtectionMiddleware);

async function runDatabaseHousekeeping(): Promise<void> {
  try {
    await pool.execute('DELETE FROM verification_codes WHERE expires_at < CURRENT_TIMESTAMP');
    await pool.execute('DELETE FROM password_resets WHERE expires_at < CURRENT_TIMESTAMP OR used = TRUE');
  } catch (error) {
    logger.system.error('[Housekeeping] Error cleaning expired tokens:', error);
  }
}

const housekeepingInterval = setInterval(() => {
  void runDatabaseHousekeeping();
}, 3600000);
housekeepingInterval.unref();

let isProcessingScheduledActions = false;

async function runScheduledCanvasActions(): Promise<void> {
  if (isProcessingScheduledActions) {
    return;
  }
  isProcessingScheduledActions = true;
  try {
    await processDueScheduledActions();
  } catch (error) {
    logger.system.error('[Scheduler] Error executing scheduled canvas actions:', error);
  } finally {
    isProcessingScheduledActions = false;
  }
}

const scheduledActionsInterval = setInterval(() => {
  void runScheduledCanvasActions();
}, 15000);
scheduledActionsInterval.unref();

app.use('/api', authRoutes);
app.use('/api', adminRoutes);
app.use('/api', settingsRoutes);

app.get('/api/health', (_req: Request, res: Response) => {
  if (isShuttingDown) {
    res.status(503).json({
      app: 'BoardAppAdmin',
      ok: false,
      status: 'shutting_down',
      timestamp: new Date().toISOString(),
      uptime: process.uptime(),
    });
    return;
  }

  res.status(200).json({
    app: 'BoardAppAdmin',
    ok: true,
    status: 'ok',
    timestamp: new Date().toISOString(),
    uptime: process.uptime(),
  });
});

app.get('/api/ready', async (_req: Request, res: Response) => {
  if (isShuttingDown) {
    res.status(503).json({
      app: 'BoardAppAdmin',
      ok: false,
      status: 'shutting_down',
      timestamp: new Date().toISOString(),
      uptime: process.uptime(),
    });
    return;
  }

  const [database, redis] = await Promise.all([
    checkDatabaseHealth(),
    checkRedisHealth(),
  ]);
  const ready = database.ok && redis;

  res.status(ready ? 200 : 503).json({
    app: 'BoardAppAdmin',
    checks: {
      database,
      redis,
    },
    ok: ready,
    status: ready ? 'ready' : 'degraded',
    timestamp: new Date().toISOString(),
    uptime: process.uptime(),
  });
});

app.get('/robots.txt', (_req: Request, res: Response) => {
  res.setHeader('Cache-Control', 'public, max-age=3600');
  res.type('text/plain; charset=utf-8').send('User-agent: *\nDisallow: /\n');
});

const appRoot = fs.existsSync(path.resolve(process.cwd(), 'apps/boardAppAdmin/public'))
  ? path.resolve(process.cwd(), 'apps/boardAppAdmin')
  : process.cwd();

const clientDistPath = path.resolve(appRoot, 'dist/client');
const publicPath = path.resolve(appRoot, 'public');
const STYLESHEET_FILES = ['root.css', 'components.css', 'overlays.css'];

function getStylesheetVersionHash(fileName: string): string {
  const distFile = path.join(clientDistPath, 'css', fileName);
  const publicFile = path.join(publicPath, 'css', fileName);
  const targetFile = fs.existsSync(distFile) ? distFile : (fs.existsSync(publicFile) ? publicFile : null);
  if (!targetFile) {
    return '';
  }
  try {
    const buf = fs.readFileSync(targetFile);
    return crypto.createHash('sha256').update(buf).digest('hex').slice(0, 12);
  } catch {
    return '';
  }
}

function injectStylesheetVersions(html: string): string {
  let result = html;
  for (const fileName of STYLESHEET_FILES) {
    const hash = getStylesheetVersionHash(fileName);
    if (!hash) continue;
    result = result.replace(
      new RegExp(`href="/css/${fileName.replace('.', '\\.')}"`, 'g'),
      `href="/css/${fileName}?v=${hash}"`
    );
  }
  return result;
}

function setStaticCacheHeaders(res: Response, filePath: string): void {
  const normalized = filePath.replace(/\\/g, '/');
  if (normalized.includes('/assets/')) {
    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    return;
  }
  const ext = path.extname(normalized).toLowerCase();
  if (
    ext === '.png' ||
    ext === '.jpg' ||
    ext === '.jpeg' ||
    ext === '.webp' ||
    ext === '.svg' ||
    ext === '.ico' ||
    ext === '.woff2'
  ) {
    res.setHeader('Cache-Control', 'public, max-age=604800, stale-while-revalidate=86400');
    return;
  }
  if (ext === '.css' || ext === '.js') {
    const hasVersionQuery = Boolean(res.req && typeof res.req.query?.v === 'string' && res.req.query.v.length > 0);
    if (hasVersionQuery) {
      res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
      return;
    }
    res.setHeader('Cache-Control', 'public, no-cache, must-revalidate');
    return;
  }
  res.setHeader('Cache-Control', 'public, max-age=3600');
}

if (fs.existsSync(clientDistPath)) {
  app.use(
    express.static(clientDistPath, {
      etag: true,
      index: false,
      lastModified: true,
      setHeaders: setStaticCacheHeaders,
    })
  );
}
app.use(
  express.static(publicPath, {
    etag: true,
    index: false,
    lastModified: true,
    setHeaders: setStaticCacheHeaders,
  })
);

const ADMIN_LANG = 'en';
const LEGACY_LANG_PREFIXES = new Set([
  'en', 'es', 'de', 'fr', 'it', 'pt', 'ca', 'gl', 'eu', 'nl', 'pl',
  'ru', 'ja', 'zh', 'ko', 'ar', 'hi', 'tr', 'sv', 'da', 'fi', 'cs', 'el', 'id', 'uk'
]);

interface RouteSeo {
  description: string;
  title: string;
}

const ROUTE_SEO: Record<string, RouteSeo> = {
  '/': {
    description: 'Centralized administration console for BoardStack.',
    title: 'BoardAppAdmin - Administration Console',
  },
  '/canvases': {
    description: 'Manage Spriteboard collaborative pixel canvases, palettes, dimensions, and live rules.',
    title: 'Canvases - BoardAppAdmin',
  },
  '/canvases/events': {
    description: 'Review Spriteboard canvas audit events and administrative actions.',
    title: 'Audit Events - BoardAppAdmin',
  },
  '/canvases/schedules': {
    description: 'Schedule future Spriteboard canvas expansions and resets.',
    title: 'Scheduled Actions - BoardAppAdmin',
  },
  '/canvases/snapshots': {
    description: 'Browse and capture AWS S3 snapshots for Spriteboard canvases.',
    title: 'S3 Snapshots - BoardAppAdmin',
  },
  '/forgot-password': {
    description: 'Recover access to your BoardStack administrative account.',
    title: 'Reset Password - BoardAppAdmin',
  },
  '/login': {
    description: 'Sign in with an authorized administrative account in BoardAppAdmin.',
    title: 'Admin Access - BoardAppAdmin',
  },
  '/reset-password': {
    description: 'Set a strong new password for your administrative account.',
    title: 'Reset Password - BoardAppAdmin',
  },
  '/settings': {
    description: 'Manage your administrative account profile details in BoardAppAdmin.',
    title: 'Your Account - BoardAppAdmin',
  },
  '/settings/accessibility': {
    description: 'Customize theme and accessibility preferences in BoardAppAdmin.',
    title: 'Accessibility - BoardAppAdmin',
  },
  '/settings/account': {
    description: 'Manage your administrative account profile details in BoardAppAdmin.',
    title: 'Your Account - BoardAppAdmin',
  },
  '/settings/security': {
    description: 'Manage your password and two-factor authentication (2FA) in BoardAppAdmin.',
    title: 'Security - BoardAppAdmin',
  },
};

const NOT_FOUND_SEO: RouteSeo = {
  description: 'The requested page could not be found in BoardAppAdmin.',
  title: 'Page Not Found - BoardAppAdmin',
};

let cachedIndexHtml: string | null = null;
let cachedIndexPath: string | null = null;

function getIndexTemplate(): { content: string; path: string } | null {
  const prodIndex = path.join(clientDistPath, 'index.html');
  const rootIndex = path.resolve(appRoot, 'index.html');
  const resolvedPath = fs.existsSync(prodIndex) ? prodIndex : (fs.existsSync(rootIndex) ? rootIndex : null);

  if (!resolvedPath) {
    return null;
  }

  if (cachedIndexPath === resolvedPath && cachedIndexHtml !== null) {
    return { content: cachedIndexHtml, path: resolvedPath };
  }

  cachedIndexHtml = injectStylesheetVersions(fs.readFileSync(resolvedPath, 'utf-8'));
  cachedIndexPath = resolvedPath;
  return { content: cachedIndexHtml, path: resolvedPath };
}

app.get('*', async (req: Request, res: Response) => {
  if (req.path.startsWith('/api')) {
    return res.status(404).json({ error: 'API endpoint not found.', ok: false });
  }

  if (/\.[a-zA-Z0-9]{2,5}$/.test(req.path)) {
    return res.status(404).send('Not found');
  }

  const cleanPath = req.path.replace(/\/+$/, '') || '/';
  const segments = cleanPath.replace(/^\/+/, '').split('/');
  const firstSegment = segments[0]?.toLowerCase();

  if (firstSegment && LEGACY_LANG_PREFIXES.has(firstSegment)) {
    const queryString = req.url.includes('?') ? '?' + req.url.split('?')[1] : '';
    const rest = segments.slice(1).join('/');
    const targetPath = rest ? `/${rest}` : '/';
    return res.redirect(302, `${targetPath}${queryString}`);
  }

  const normRoute = cleanPath;
  const isAuth = ['/login', '/forgot-password', '/reset-password'].includes(normRoute);

  const validated = await getValidatedAdminSession(req, res);
  const hasDynamicScopeRoute = Boolean(
    validated?.adminContext?.accessibleScopes?.some((scope) =>
      scope.pages.some((page) => page.route_path === normRoute)
    )
  );
  const isKnownRoute = Object.prototype.hasOwnProperty.call(ROUTE_SEO, normRoute) || hasDynamicScopeRoute;

  if (isKnownRoute && !isAuth && !validated) {
    return res.redirect(302, '/login');
  }

  if (normRoute === '/login' && validated && req.query.addAccount !== '1') {
    return res.redirect(302, '/');
  }

  const indexData = getIndexTemplate();
  if (!indexData) {
    return res.status(404).send('BoardAppAdmin: index.html not found');
  }

  try {
    let html = indexData.content;
    const seo = isKnownRoute ? (ROUTE_SEO[normRoute] || ROUTE_SEO['/']) : NOT_FOUND_SEO;
    const appBaseUrl = config.appUrl.replace(/\/+$/, '');
    const canonicalUrl = `${appBaseUrl}${normRoute === '/' ? '' : normRoute}`;

    const user = validated ? validated.user : null;
    const accounts = validated ? validated.accounts : [];
    const adminContext = validated ? validated.adminContext : null;
    const isStandalone = isAuth || (!isKnownRoute && !validated);

    const htmlClasses: string[] = [];
    if (isStandalone) {
      htmlClasses.push('is-auth-view');
    }
    if (user) {
      htmlClasses.push('has-user-session');
    } else {
      htmlClasses.push('no-user-session');
    }

    const classAttr = htmlClasses.length > 0 ? ` class="${htmlClasses.join(' ')}"` : '';
    html = html.replace(/<html[^>]*>/i, `<html lang="${ADMIN_LANG}"${classAttr} data-theme="light">`);

    const cspNonce = String(res.locals.cspNonce || '');
    html = html.replace(/nonce="__CSP_NONCE__"/g, `nonce="${escapeHtml(cspNonce)}"`);

    const safeCanonicalUrl = escapeHtml(encodeURI(canonicalUrl));
    const safeSeoTitle = escapeHtml(seo.title);
    const safeSeoDesc = escapeHtml(seo.description);

    html = html.replace(/<title>.*?<\/title>/i, `<title>${safeSeoTitle}</title>`);
    html = html.replace(/<meta\s+name="description"\s+content="[^"]*"/i, `<meta name="description" content="${safeSeoDesc}"`);
    html = html.replace(/<link\s+rel="canonical"\s+href="[^"]*"/i, `<link rel="canonical" href="${safeCanonicalUrl}"`);

    html = html.replace(/<meta\s+property="og:url"\s+content="[^"]*"/i, `<meta property="og:url" content="${safeCanonicalUrl}"`);
    html = html.replace(/<meta\s+property="og:title"\s+content="[^"]*"/i, `<meta property="og:title" content="${safeSeoTitle}"`);
    html = html.replace(/<meta\s+property="og:description"\s+content="[^"]*"/i, `<meta property="og:description" content="${safeSeoDesc}"`);
    html = html.replace(/<meta\s+property="og:locale"\s+content="[^"]*"/i, `<meta property="og:locale" content="en_US"`);

    html = html.replace(/<meta\s+name="twitter:url"\s+content="[^"]*"/i, `<meta name="twitter:url" content="${safeCanonicalUrl}"`);
    html = html.replace(/<meta\s+name="twitter:title"\s+content="[^"]*"/i, `<meta name="twitter:title" content="${safeSeoTitle}"`);
    html = html.replace(/<meta\s+name="twitter:description"\s+content="[^"]*"/i, `<meta name="twitter:description" content="${safeSeoDesc}"`);

    const sessionPayload = validated ? { accounts, adminContext, user } : null;
    const serializedSession = JSON.stringify(sessionPayload)
      .replace(/</g, '\\u003c')
      .replace(/>/g, '\\u003e')
      .replace(/\u2028/g, '\\u2028')
      .replace(/\u2029/g, '\\u2029');
    const sessionScript = `<script nonce="${escapeHtml(cspNonce)}">window.__INITIAL_SESSION__ = ${serializedSession};</script>\n</head>`;
    html = html.replace('</head>', sessionScript);

    if (isStandalone) {
      html = html.replace('class="component-nav"', 'class="component-nav is-hidden"');
      html = html.replace('class="component-wrapper component-wrapper--full"', 'class="component-wrapper component-wrapper--full is-hidden"');
    }

    if (user) {
      html = html.replace('class="component-rail__user-box is-hidden" data-ref="avatar-container"', 'class="component-rail__user-box" data-ref="avatar-container"');

      const avatarSrc = (user.avatar_url && user.avatar_url.trim() !== '')
        ? escapeHtml(user.avatar_url)
        : `/api/avatar?name=${encodeURIComponent(user.username || user.email || 'Admin')}&size=80`;

      const placeholderDataUri = "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 1 1'%3E%3C/svg%3E";
      html = html.replace(`data-ref="avatar-img" src="${placeholderDataUri}"`, `data-ref="avatar-img" src="${avatarSrc}"`);
      html = html.replace(`data-ref="active-account-avatar" src="${placeholderDataUri}"`, `data-ref="active-account-avatar" src="${avatarSrc}"`);

      const safeName = escapeHtml(user.username || '');
      const safeEmail = escapeHtml(user.email || '');
      html = html.replace('<span class="component-account-item__name" data-ref="active-account-name"></span>', `<span class="component-account-item__name" data-ref="active-account-name">${safeName}</span>`);
      html = html.replace('<span class="component-account-item__email" data-ref="active-account-email"></span>', `<span class="component-account-item__email" data-ref="active-account-email">${safeEmail}</span>`);
    }

    res.setHeader('Cache-Control', 'no-store, private');
    res.status(isKnownRoute ? 200 : 404).type('html').send(html);
  } catch (err) {
    logger.system.error('Error serving index.html:', err);
    res.sendFile(indexData.path);
  }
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
  logger.system.info(`[BoardAppAdmin] Server listening on http://${HOST}:${PORT}`);
  await waitForDependencies();
  await Promise.allSettled([testDatabaseConnection(), testRedisConnection()]);
  await initS3Bucket();
  await runDatabaseHousekeeping();
});

const gracefulShutdown = async (signal: string, exitCode = 0): Promise<void> => {
  if (isShuttingDown) {
    return;
  }
  isShuttingDown = true;
  logger.system.info(`[BoardAppAdmin] Signal ${signal} received. Starting graceful shutdown...`);
  clearInterval(housekeepingInterval);

  const forceExitTimer = setTimeout(() => {
    logger.system.error('[BoardAppAdmin] Graceful shutdown timed out. Forcing exit.');
    process.exit(1);
  }, 10000);
  forceExitTimer.unref();

  try {
    await new Promise<void>((resolve) => {
      server.close(() => {
        logger.system.info('[BoardAppAdmin] HTTP server closed.');
        resolve();
      });
      if (typeof (server as any).closeIdleConnections === 'function') {
        (server as any).closeIdleConnections();
      }
    });
  } catch (err) {
    logger.system.error('[BoardAppAdmin] Error closing HTTP server:', err);
  }

  await Promise.allSettled([closeDatabasePools(), closeRedisConnection()]);
  clearTimeout(forceExitTimer);
  logger.system.info('[BoardAppAdmin] Database pools and Redis closed. Exiting.');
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
