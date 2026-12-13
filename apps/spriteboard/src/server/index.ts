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
import compression from 'compression';
import { config } from './config/env.config.js';
import cookieParser from 'cookie-parser';
import crypto from 'crypto';
import { csrfProtectionMiddleware } from './middlewares/csrf.middleware.js';
import { errorHandlerMiddleware, httpLoggerMiddleware } from './middlewares/logger.middleware.js';
import { escapeHtml } from './utils/html.util.js';
import express, { Request, Response } from 'express';
import fs from 'fs';
import { getLinkedAccounts, getValidatedCurrentUser } from './middlewares/auth.middleware.js';
import http from 'http';
import { initS3Bucket } from './services/s3.service.js';
import { logger } from './utils/logger.js';
import path from 'path';
import settingsRoutes from './routes/settings.routes.js';
import subscriptionRoutes from './routes/subscription.routes.js';

if (!config.sessionSecret || config.sessionSecret.length < 32) {
  logger.system.error('[Spriteboard] SESSION_SECRET must be configured with at least 32 characters.');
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
const wsOrigin = parseOrigin(config.wsPublicUrl);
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
    `script-src 'self' 'nonce-${cspNonce}' https://js.stripe.com https://challenges.cloudflare.com`,
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "font-src 'self' data: https://fonts.gstatic.com",
    `img-src 'self' data: blob: https:${s3Origin ? ` ${s3Origin}` : ''}`,
    `connect-src 'self' https://api.stripe.com https://challenges.cloudflare.com${s3Origin ? ` ${s3Origin}` : ''}${wsOrigin ? ` ${wsOrigin}` : ''}`,
    "frame-src 'self' https://js.stripe.com https://hooks.stripe.com https://challenges.cloudflare.com",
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
    await pool.execute('DELETE FROM verification_codes WHERE expires_at < CURRENT_TIMESTAMP LIMIT 1000');
    await pool.execute('DELETE FROM password_resets WHERE expires_at < CURRENT_TIMESTAMP OR used = TRUE LIMIT 1000');
  } catch (error) {
    logger.system.error('[Housekeeping] Error cleaning expired tokens:', error);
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

app.get('/api/health', (_req: Request, res: Response) => {
  if (isShuttingDown) {
    res.status(503).json({
      app: 'Spriteboard',
      ok: false,
      status: 'shutting_down',
      timestamp: new Date().toISOString(),
      uptime: process.uptime(),
    });
    return;
  }

  res.status(200).json({
    app: 'Spriteboard',
    ok: true,
    status: 'ok',
    timestamp: new Date().toISOString(),
    uptime: process.uptime(),
  });
});

app.get('/api/ready', async (_req: Request, res: Response) => {
  if (isShuttingDown) {
    res.status(503).json({
      app: 'Spriteboard',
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
    app: 'Spriteboard',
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

const appRoot = fs.existsSync(path.resolve(process.cwd(), 'apps/spriteboard/public'))
  ? path.resolve(process.cwd(), 'apps/spriteboard')
  : process.cwd();

const clientDistPath = path.resolve(appRoot, 'dist/client');
const publicPath = path.resolve(appRoot, 'public');

if (fs.existsSync(clientDistPath)) {
  app.use(express.static(clientDistPath, { index: false }));
}
app.use(express.static(publicPath, { index: false }));

const SUPPORTED_LANGS = [
  'es', 'en', 'de', 'fr', 'it', 'pt', 'ca', 'gl', 'eu', 'nl', 'pl',
  'ru', 'ja', 'zh', 'ko', 'ar', 'hi', 'tr', 'sv', 'da', 'fi', 'cs', 'el', 'id', 'uk'
];
const DEFAULT_LANG = 'es';

interface RouteSeo {
  description: string;
  title: string;
}

const ROUTE_SEO: Record<string, RouteSeo> = {
  '/': {
    description: 'Spriteboard ofrece una interfaz modular de alta precisión con arquitectura basada en componentes y diseño avanzado.',
    title: 'Spriteboard - Plataforma Creativa Modular',
  },
  '/checkout': {
    description: 'Finaliza tu suscripción en Spriteboard con procesamiento seguro.',
    title: 'Completar Suscripción - Spriteboard',
  },
  '/forgot-password': {
    description: 'Restablece el acceso a tu cuenta de Spriteboard de forma rápida y segura.',
    title: 'Recuperar Contraseña - Spriteboard',
  },
  '/help': {
    description: 'Consulta los términos de servicio y políticas legales de Spriteboard.',
    title: 'Ayuda y Términos - Spriteboard',
  },
  '/help/cookies': {
    description: 'Información sobre el uso de cookies y tecnologías similares en Spriteboard.',
    title: 'Política de Cookies - Spriteboard',
  },
  '/help/privacy': {
    description: 'Conoce cómo recopilamos, usamos y protegemos tu información personal.',
    title: 'Política de Privacidad - Spriteboard',
  },
  '/help/security': {
    description: 'Conoce nuestras medidas y protocolos de seguridad en Spriteboard.',
    title: 'Política de Seguridad - Spriteboard',
  },
  '/help/terms': {
    description: 'Términos y condiciones legales de uso de Spriteboard.',
    title: 'Términos y Condiciones - Spriteboard',
  },
  '/login': {
    description: 'Inicia sesión en tu cuenta de Spriteboard para acceder a tu espacio de trabajo.',
    title: 'Iniciar Sesión - Spriteboard',
  },
  '/pricing': {
    description: 'Conoce los planes y opciones de suscripción de Spriteboard para creadores y desarrolladores.',
    title: 'Planes y Precios - Spriteboard',
  },
  '/register': {
    description: 'Regístrate gratis en Spriteboard y disfruta de una experiencia modular avanzada.',
    title: 'Crear una Cuenta - Spriteboard',
  },
  '/reset-password': {
    description: 'Crea una nueva contraseña segura para tu cuenta en Spriteboard.',
    title: 'Restablecer Contraseña - Spriteboard',
  },
  '/settings': {
    description: 'Administra tus preferencias de cuenta, tema visual, accesibilidad y seguridad.',
    title: 'Configuración - Spriteboard',
  },
  '/settings/accessibility': {
    description: 'Personaliza el tema visual, modo alto contraste y movimiento reducido.',
    title: 'Accesibilidad - Spriteboard',
  },
  '/settings/account': {
    description: 'Gestiona la información de tu perfil, correo electrónico y preferencias personales.',
    title: 'Tu Cuenta - Spriteboard',
  },
  '/settings/billing': {
    description: 'Administra tus métodos de pago, historial de compras y suscripciones activas.',
    title: 'Facturación - Spriteboard',
  },
  '/settings/guest': {
    description: 'Ajusta las preferencias locales de tu sesión en Spriteboard.',
    title: 'Configuración de Invitado - Spriteboard',
  },
  '/settings/purchases': {
    description: 'Consulta tus transacciones anteriores y recibos en Spriteboard.',
    title: 'Historial de Compras - Spriteboard',
  },
  '/settings/security': {
    description: 'Configura la seguridad de tu cuenta, autenticación de dos pasos y contraseñas.',
    title: 'Seguridad - Spriteboard',
  },
  '/snapshots': {
    description: 'Explora la galería de snapshots y reproduce los timelapses de cada lienzo en Spriteboard.',
    title: 'Snapshots - Spriteboard',
  },
};

const SNAPSHOT_VIEW_ROUTE_REGEX = /^\/s\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SNAPSHOT_VIEW_SEO: RouteSeo = {
  description: 'Visualiza el lienzo finalizado y reproduce el timelapse completo en Spriteboard.',
  title: 'Snapshot - Spriteboard',
};

const NOT_FOUND_SEO: RouteSeo = {
  description: 'The requested page could not be found on Spriteboard.',
  title: '404 - Page Not Found - Spriteboard',
};

function detectLanguage(req: Request): string {
  const cookieLang = req.cookies?.app_language?.toLowerCase();
  if (cookieLang && SUPPORTED_LANGS.includes(cookieLang)) {
    return cookieLang;
  }

  const acceptLang = req.headers['accept-language'];
  if (acceptLang) {
    const preferred = acceptLang
      .split(',')
      .map((part) => {
        const [code, qVal] = part.trim().split(';q=');
        return {
          code: code.trim().slice(0, 2).toLowerCase(),
          q: qVal ? parseFloat(qVal) : 1.0,
        };
      })
      .sort((a, b) => b.q - a.q);

    for (const { code } of preferred) {
      if (SUPPORTED_LANGS.includes(code)) {
        return code;
      }
    }
  }

  return DEFAULT_LANG;
}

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

  cachedIndexHtml = fs.readFileSync(resolvedPath, 'utf-8');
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

  if (!firstSegment || !SUPPORTED_LANGS.includes(firstSegment)) {
    const detectedLang = detectLanguage(req);
    const targetPath = cleanPath === '/' ? `/${detectedLang}` : `/${detectedLang}${cleanPath}`;
    const queryString = req.url.includes('?') ? '?' + req.url.split('?')[1] : '';
    return res.redirect(302, `${targetPath}${queryString}`);
  }

  const lang = firstSegment;
  const remainingRoute = '/' + segments.slice(1).join('/');
  const normRoute = remainingRoute.replace(/\/+$/, '') || '/';

  const indexData = getIndexTemplate();
  if (!indexData) {
    return res.status(404).send('Spriteboard: index.html not found');
  }

  try {
    let html = indexData.content;
    const isSnapshotViewerRoute = SNAPSHOT_VIEW_ROUTE_REGEX.test(normRoute);
    const isKnownRoute = Object.prototype.hasOwnProperty.call(ROUTE_SEO, normRoute) || isSnapshotViewerRoute;
    const seo = Object.prototype.hasOwnProperty.call(ROUTE_SEO, normRoute)
      ? ROUTE_SEO[normRoute]
      : (isSnapshotViewerRoute ? SNAPSHOT_VIEW_SEO : NOT_FOUND_SEO);
    const appBaseUrl = config.appUrl.replace(/\/+$/, '');
    const localizedUrl = `${appBaseUrl}/${lang}${normRoute === '/' ? '' : normRoute}`;

    const user = await getValidatedCurrentUser(req, res);
    const accounts = user ? getLinkedAccounts(req) : [];
    const isAuth = ['/login', '/register', '/forgot-password', '/reset-password'].includes(normRoute);

    const htmlClasses: string[] = [];
    if (isAuth) {
      htmlClasses.push('is-auth-view');
    }
    if (user) {
      htmlClasses.push('has-user-session');
    } else {
      htmlClasses.push('no-user-session');
    }

    const classAttr = htmlClasses.length > 0 ? ` class="${htmlClasses.join(' ')}"` : '';
    html = html.replace(/<html[^>]*>/i, `<html lang="${lang}"${classAttr} data-theme="light">`);

    const cspNonce = String(res.locals.cspNonce || '');
    html = html.replace(/nonce="__CSP_NONCE__"/g, `nonce="${escapeHtml(cspNonce)}"`);

    const safeCanonicalUrl = escapeHtml(encodeURI(localizedUrl));
    const safeSeoTitle = escapeHtml(seo.title);
    const safeSeoDesc = escapeHtml(seo.description);

    html = html.replace(/<title>.*?<\/title>/i, `<title>${safeSeoTitle}</title>`);
    html = html.replace(/<meta\s+name="description"\s+content="[^"]*"/i, `<meta name="description" content="${safeSeoDesc}"`);
    html = html.replace(/<link\s+rel="canonical"\s+href="[^"]*"/i, `<link rel="canonical" href="${safeCanonicalUrl}"`);

    html = html.replace(/<meta\s+property="og:url"\s+content="[^"]*"/i, `<meta property="og:url" content="${safeCanonicalUrl}"`);
    html = html.replace(/<meta\s+property="og:title"\s+content="[^"]*"/i, `<meta property="og:title" content="${safeSeoTitle}"`);
    html = html.replace(/<meta\s+property="og:description"\s+content="[^"]*"/i, `<meta property="og:description" content="${safeSeoDesc}"`);
    html = html.replace(/<meta\s+property="og:locale"\s+content="[^"]*"/i, `<meta property="og:locale" content="${lang === 'es' ? 'es_ES' : `${lang}_${lang.toUpperCase()}`}"`);

    html = html.replace(/<meta\s+name="twitter:url"\s+content="[^"]*"/i, `<meta name="twitter:url" content="${safeCanonicalUrl}"`);
    html = html.replace(/<meta\s+name="twitter:title"\s+content="[^"]*"/i, `<meta name="twitter:title" content="${safeSeoTitle}"`);
    html = html.replace(/<meta\s+name="twitter:description"\s+content="[^"]*"/i, `<meta name="twitter:description" content="${safeSeoDesc}"`);

    if (!isKnownRoute) {
      html = html.replace(/<meta\s+name="robots"\s+content="[^"]*"/i, `<meta name="robots" content="noindex, nofollow"`);
    }

    const sessionPayload = user ? { accounts, user } : null;
    const serializedSession = JSON.stringify(sessionPayload)
      .replace(/</g, '\\u003c')
      .replace(/>/g, '\\u003e')
      .replace(/\u2028/g, '\\u2028')
      .replace(/\u2029/g, '\\u2029');
    const sessionScript = `<script nonce="${escapeHtml(cspNonce)}">window.__INITIAL_SESSION__ = ${serializedSession};</script>\n</head>`;
    html = html.replace('</head>', sessionScript);

    if (isAuth) {
      html = html.replace('class="component-nav"', 'class="component-nav is-hidden"');
      html = html.replace('class="component-wrapper component-wrapper--full"', 'class="component-wrapper component-wrapper--full is-hidden"');
    }

    if (user) {
      html = html.replace('class="component-rail__item" data-ref="rail-item-login"', 'class="component-rail__item is-hidden" data-ref="rail-item-login"');
      html = html.replace('class="component-rail__user-box is-hidden" data-ref="avatar-container"', 'class="component-rail__user-box" data-ref="avatar-container"');

      const avatarSrc = (user.avatar_url && user.avatar_url.trim() !== '')
        ? escapeHtml(user.avatar_url)
        : `/api/avatar?name=${encodeURIComponent(user.username || user.email || 'User')}&size=80`;

      const placeholderDataUri = "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 1 1'%3E%3C/svg%3E";
      html = html.replace(`data-ref="avatar-img" src="${placeholderDataUri}"`, `data-ref="avatar-img" src="${avatarSrc}"`);
      html = html.replace(`data-ref="active-account-avatar" src="${placeholderDataUri}"`, `data-ref="active-account-avatar" src="${avatarSrc}"`);

      const tier = user.subscription_tier === 'pro' ? 'pro' : 'free';
      html = html.replace('data-ref="btn-avatar"', `data-ref="btn-avatar" data-tier="${tier}"`);
      html = html.replace('data-ref="active-account-avatar-box"', `data-ref="active-account-avatar-box" data-tier="${tier}"`);

      const safeName = escapeHtml(user.username || '');
      const safeEmail = escapeHtml(user.email || '');
      html = html.replace('<span class="account-item__name" data-ref="active-account-name"></span>', `<span class="account-item__name" data-ref="active-account-name">${safeName}</span>`);
      html = html.replace('<span class="account-item__email" data-ref="active-account-email"></span>', `<span class="account-item__email" data-ref="active-account-email">${safeEmail}</span>`);
    } else {
      html = html.replace('class="component-rail__item" data-ref="rail-item-settings"', 'class="component-rail__item is-hidden" data-ref="rail-item-settings"');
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
  logger.system.info(`[Spriteboard] Server listening on http://${HOST}:${PORT}`);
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
  logger.system.info(`[Spriteboard] Signal ${signal} received. Starting graceful shutdown...`);
  clearInterval(housekeepingInterval);

  const forceExitTimer = setTimeout(() => {
    logger.system.error('[Spriteboard] Graceful shutdown timed out. Forcing exit.');
    process.exit(1);
  }, 10000);
  forceExitTimer.unref();

  try {
    await new Promise<void>((resolve) => {
      server.close(() => {
        logger.system.info('[Spriteboard] HTTP server closed.');
        resolve();
      });
      if (typeof (server as any).closeIdleConnections === 'function') {
        (server as any).closeIdleConnections();
      }
    });
  } catch (err) {
    logger.system.error('[Spriteboard] Error closing HTTP server:', err);
  }

  await Promise.allSettled([closeDatabasePools(), closeRedisConnection()]);
  clearTimeout(forceExitTimer);
  logger.system.info('[Spriteboard] Database pools and Redis closed. Exiting.');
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