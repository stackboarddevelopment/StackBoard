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
  cleanupExpiredPendingPlacements,
  flushPendingCanvasPlacementEvents,
  getCanvasMetaAndPlacementsByUuid,
  getUserPlacementVotesMap,
  isValidCanvasUuid,
  listPublicCanvases,
  warmPublicCanvasCaches,
} from './services/canvas.service.js';
import {
  closeCacheInvalidationSubscriber,
  initCacheInvalidationSubscriber,
} from './utils/cache.util.js';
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
import { getUserPreferences } from './services/user.service.js';
import http from 'http';
import { initS3Bucket } from './services/s3.service.js';
import { logger } from './utils/logger.js';
import path from 'path';
import settingsRoutes from './routes/settings.routes.js';
import { stripeWebhookHandler } from './controllers/stripe-webhook.controller.js';
import subscriptionRoutes from './routes/subscription.routes.js';
import supportRoutes from './routes/support.routes.js';

if (!config.sessionSecret || config.sessionSecret.length < 32) {
  logger.system.error('[SpriteBoard] SESSION_SECRET must be configured with at least 32 characters.');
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
const rawWsOrigin = parseOrigin(config.placeWsUrl);
const wsConnectSources = rawWsOrigin
  ? Array.from(new Set([rawWsOrigin, rawWsOrigin.replace(/^http:/, 'ws:').replace(/^https:/, 'wss:')])).join(' ')
  : '';
const isProdHttps =
  config.nodeEnv === 'production' &&
  Boolean(config.appUrl) &&
  !config.appUrl.startsWith('http://localhost') &&
  !config.appUrl.startsWith('http://127.0.0.1');
const contentSecurityPolicy = [
  "default-src 'self'",
  "base-uri 'self'",
  "frame-ancestors 'self'",
  "object-src 'none'",
  "script-src 'self' 'unsafe-inline' https://js.stripe.com https://challenges.cloudflare.com https://static.cloudflareinsights.com https://pagead2.googlesyndication.com https://partner.googleadservices.com https://tpc.googlesyndication.com https://ep2.adtrafficquality.google https://fundingchoicesmessages.google.com https://securepubads.g.doubleclick.net https://www.googletagmanager.com https://www.google-analytics.com",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "font-src 'self' data: https://fonts.gstatic.com",
  `img-src 'self' data: blob: https:${s3Origin ? ` ${s3Origin}` : ''}`,
  `connect-src 'self' https://api.stripe.com https://challenges.cloudflare.com https://cloudflareinsights.com https://pagead2.googlesyndication.com https://googleads.g.doubleclick.net https://ep1.adtrafficquality.google https://ep2.adtrafficquality.google https://csi.gstatic.com https://fundingchoicesmessages.google.com https://securepubads.g.doubleclick.net https://www.googletagmanager.com https://www.google-analytics.com https://*.google-analytics.com https://*.analytics.google.com https://analytics.google.com https://stats.g.doubleclick.net${wsConnectSources ? ` ${wsConnectSources}` : ''}${s3Origin ? ` ${s3Origin}` : ''}`,
  "frame-src 'self' https://js.stripe.com https://hooks.stripe.com https://challenges.cloudflare.com https://googleads.g.doubleclick.net https://tpc.googlesyndication.com https://ep2.adtrafficquality.google https://www.google.com https://fundingchoicesmessages.google.com https://securepubads.g.doubleclick.net https://www.googletagmanager.com",
].join('; ');

if (config.trustProxy) {
  app.set('trust proxy', config.trustProxy);
}

app.use(compression({ threshold: 1024 }));
app.use(httpLoggerMiddleware);
app.post(
  '/api/subscription/webhook',
  express.raw({ limit: '2mb', type: 'application/json' }),
  asyncHandler(stripeWebhookHandler)
);
app.use(cookieParser());
app.use(express.json({ limit: '5mb' }));
app.use(express.urlencoded({ extended: true, limit: '5mb' }));

app.use((_req, res, next) => {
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

app.use(csrfProtectionMiddleware);

async function runDatabaseHousekeeping(): Promise<void> {
  try {
    await pool.execute('DELETE FROM verification_codes WHERE expires_at < CURRENT_TIMESTAMP LIMIT 1000');
    await pool.execute('DELETE FROM password_resets WHERE expires_at < CURRENT_TIMESTAMP OR used = TRUE LIMIT 1000');
  } catch (error) {
    logger.system.error('[Housekeeping] Error cleaning expired tokens:', error);
  }

  try {
    const cleanupResult = await cleanupExpiredPendingPlacements();
    if (cleanupResult.cleanedCount > 0 || cleanupResult.purgedOldRows > 0) {
      logger.system.info(
        `[Housekeeping] Cleaned ${cleanupResult.cleanedCount} expired/abandoned placements and purged ${cleanupResult.purgedOldRows} stale rows.`
      );
    }
  } catch (error) {
    logger.system.error('[Housekeeping] Error cleaning expired canvas placements:', error);
  }
}

const housekeepingInterval = setInterval(() => {
  void runDatabaseHousekeeping();
}, 900000);
housekeepingInterval.unref();

app.use('/api', authRoutes);
app.use('/api', canvasRoutes);
app.use('/api', settingsRoutes);
app.use('/api', subscriptionRoutes);
app.use('/api', supportRoutes);

app.get('/api/health', (_req: Request, res: Response) => {
  if (isShuttingDown) {
    res.status(503).json({
      app: 'SpriteBoard',
      ok: false,
      status: 'shutting_down',
    });
    return;
  }

  res.status(200).json({
    app: 'SpriteBoard',
    ok: true,
    status: 'ok',
  });
});

app.get('/api/ready', async (_req: Request, res: Response) => {
  if (isShuttingDown) {
    res.status(503).json({
      app: 'SpriteBoard',
      ok: false,
      status: 'shutting_down',
    });
    return;
  }

  const [database, redis] = await Promise.all([
    checkDatabaseHealth(),
    checkRedisHealth(),
  ]);
  const ready = database.ok && redis;

  res.status(ready ? 200 : 503).json({
    app: 'SpriteBoard',
    ok: ready,
    status: ready ? 'ready' : 'degraded',
  });
});

app.get('/robots.txt', (req: Request, res: Response) => {
  const baseUrl = (config.appUrl || '').replace(/\/+$/, '') || `${req.protocol}://${req.get('host') || 'localhost'}`;
  const lines = [
    'User-agent: *',
    'Allow: /',
    'Disallow: /api/',
    'Disallow: /*/settings',
    'Disallow: /*/checkout',
    'Disallow: /*/publications',
    'Disallow: /*/designs',
    'Disallow: /*/login',
    'Disallow: /*/register',
    'Disallow: /*/forgot-password',
    'Disallow: /*/reset-password',
    `Sitemap: ${baseUrl}/sitemap.xml`,
  ];
  res.setHeader('Cache-Control', 'public, max-age=3600');
  res.type('text/plain; charset=utf-8').send(`${lines.join('\n')}\n`);
});

app.get('/ads.txt', (_req: Request, res: Response) => {
  const clientId = config.adsense.clientId;
  if (!clientId) {
    res.status(404).type('text/plain; charset=utf-8').send('Not found\n');
    return;
  }
  const pubId = clientId.replace(/^ca-/i, '');
  res.setHeader('Cache-Control', 'public, max-age=3600');
  res.type('text/plain; charset=utf-8').send(`google.com, ${pubId}, DIRECT, f08c47fec0942fa0\n`);
});

app.get('/sitemap.xml', (req: Request, res: Response) => {
  const baseUrl = (config.appUrl || '').replace(/\/+$/, '') || `${req.protocol}://${req.get('host') || 'localhost'}`;
  const staticRoutes = [
    `/${DEFAULT_LANG}`,
    `/${DEFAULT_LANG}/pricing`,
    `/${DEFAULT_LANG}/support`,
    `/${DEFAULT_LANG}/help/faq`,
    `/${DEFAULT_LANG}/help/terms`,
    `/${DEFAULT_LANG}/help/privacy`,
    `/${DEFAULT_LANG}/help/cookies`,
    `/${DEFAULT_LANG}/help/refunds`,
    `/${DEFAULT_LANG}/help/security`,
  ];

  const entries: Array<{ loc: string; priority: string }> = staticRoutes.map((routePath, idx) => ({
    loc: `${baseUrl}${routePath}`,
    priority: idx === 0 ? '1.0' : '0.6',
  }));

  const urlsXml = entries
    .map((entry) => `<url><loc>${escapeHtml(entry.loc)}</loc><priority>${entry.priority}</priority></url>`)
    .join('');

  const xml = `<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${urlsXml}</urlset>`;
  res.setHeader('Cache-Control', 'public, max-age=300');
  res.type('application/xml; charset=utf-8').send(xml);
});

const appRoot = fs.existsSync(path.resolve(process.cwd(), 'apps/spriteBoard/public'))
  ? path.resolve(process.cwd(), 'apps/spriteBoard')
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

const SUPPORTED_LANGS = [
  'es', 'en', 'de', 'fr', 'it', 'pt', 'ca', 'gl', 'eu', 'nl', 'pl',
  'ru', 'ja', 'zh', 'ko', 'ar', 'hi', 'tr', 'sv', 'da', 'fi', 'cs', 'el', 'id', 'uk'
];
const DEFAULT_LANG = 'es';

interface RouteSeo {
  descKey?: string;
  description: string;
  title: string;
  titleKey?: string;
}

const ssrLocaleCache = new Map<string, Record<string, any> | null>();

function getSsrLocale(lang: string): Record<string, any> | null {
  const safeLang = SUPPORTED_LANGS.includes(lang) ? lang : DEFAULT_LANG;
  if (ssrLocaleCache.has(safeLang)) {
    return ssrLocaleCache.get(safeLang) || null;
  }

  const distLocalePath = path.resolve(appRoot, 'dist/locales', `${safeLang}.json`);
  const srcLocalePath = path.resolve(appRoot, 'client/i18n/locales', `${safeLang}.json`);
  const targetPath = fs.existsSync(distLocalePath)
    ? distLocalePath
    : (fs.existsSync(srcLocalePath) ? srcLocalePath : null);

  if (targetPath) {
    try {
      const parsed = JSON.parse(fs.readFileSync(targetPath, 'utf-8')) as Record<string, any>;
      ssrLocaleCache.set(safeLang, parsed);
      return parsed;
    } catch {}
  }

  if (safeLang !== DEFAULT_LANG) {
    const fallback = getSsrLocale(DEFAULT_LANG);
    ssrLocaleCache.set(safeLang, fallback);
    return fallback;
  }

  ssrLocaleCache.set(safeLang, null);
  return null;
}

function tSsr(dict: Record<string, any> | null, key: string): string | null {
  if (!dict || !key) return null;
  const parts = key.split('.');
  let current: any = dict;
  for (const part of parts) {
    if (current && typeof current === 'object' && part in current) {
      current = current[part];
    } else {
      return null;
    }
  }
  return typeof current === 'string' && current.length > 0 ? current : null;
}

function applySsrTranslations(html: string, dict: Record<string, any> | null): string {
  if (!dict) return html;

  let nextHtml = html.replace(
    /(<[a-z0-9-]+[^>]*\bdata-i18n="([^"]+)"[^>]*>)([^<]*)(<\/[a-z0-9-]+>)/gi,
    (full, openTag, key, _inner, closeTag) => {
      const translated = tSsr(dict, key);
      return translated ? `${openTag}${escapeHtml(translated)}${closeTag}` : full;
    }
  );

  nextHtml = nextHtml.replace(
    /<[a-z0-9-]+[^>]*\bdata-i18n-tooltip="([^"]+)"[^>]*>/gi,
    (tag, key) => {
      const translated = tSsr(dict, key);
      if (!translated) return tag;
      const safe = escapeHtml(translated);
      return tag
        .replace(/\bdata-tooltip="[^"]*"/i, `data-tooltip="${safe}"`)
        .replace(/\baria-label="[^"]*"/i, `aria-label="${safe}"`);
    }
  );

  nextHtml = nextHtml.replace(
    /<[a-z0-9-]+[^>]*\bdata-i18n-aria-label="([^"]+)"[^>]*>/gi,
    (tag, key) => {
      const translated = tSsr(dict, key);
      if (!translated) return tag;
      return tag.replace(/\baria-label="[^"]*"/i, `aria-label="${escapeHtml(translated)}"`);
    }
  );

  return nextHtml;
}

const ROUTE_SEO: Record<string, RouteSeo> = {
  '/': {
    descKey: 'seo.home_description',
    description: 'SpriteBoard ofrece una interfaz modular de alta precisión con arquitectura basada en componentes y diseño avanzado.',
    title: 'SpriteBoard - Plataforma Creativa Modular',
    titleKey: 'seo.home_title',
  },
  '/c': {
    descKey: 'seo.canvas_description',
    description: 'Explora e interactúa con el lienzo de píxeles en SpriteBoard.',
    title: 'Lienzo - SpriteBoard',
    titleKey: 'seo.canvas_title',
  },
  '/checkout': {
    descKey: 'checkout.subtitle',
    description: 'Finaliza tu suscripción en SpriteBoard con procesamiento seguro.',
    title: 'Completar Suscripción - SpriteBoard',
    titleKey: 'checkout.title',
  },
  '/designs': {
    descKey: 'seo.publications_description',
    description: 'Administra tus diseños publicados en los lienzos y consulta sus estadísticas de visibilidad y clics.',
    title: 'Mis Diseños - SpriteBoard',
    titleKey: 'seo.publications_title',
  },
  '/forgot-password': {
    descKey: 'seo.forgot_password_description',
    description: 'Restablece el acceso a tu cuenta de SpriteBoard de forma rápida y segura.',
    title: 'Recuperar Contraseña - SpriteBoard',
    titleKey: 'seo.forgot_password_title',
  },
  '/help': {
    descKey: 'seo.terms_description',
    description: 'Consulta los términos de servicio y políticas legales de SpriteBoard.',
    title: 'Ayuda y Términos - SpriteBoard',
    titleKey: 'seo.terms_title',
  },
  '/help/cookies': {
    descKey: 'seo.cookies_description',
    description: 'Información sobre el uso de cookies y tecnologías similares en SpriteBoard.',
    title: 'Política de Cookies - SpriteBoard',
    titleKey: 'seo.cookies_title',
  },
  '/help/faq': {
    descKey: 'seo.faq_description',
    description: 'Respuestas a las preguntas frecuentes sobre lienzos interactivos, compra de píxeles, SpriteBoard Pro, moderación, pagos y seguridad.',
    title: 'Preguntas Frecuentes - SpriteBoard',
    titleKey: 'seo.faq_title',
  },
  '/help/privacy': {
    descKey: 'seo.privacy_description',
    description: 'Conoce cómo recopilamos, usamos y protegemos tu información personal.',
    title: 'Política de Privacidad - SpriteBoard',
    titleKey: 'seo.privacy_title',
  },
  '/help/refunds': {
    descKey: 'seo.refunds_description',
    description: 'Consulta la política de reembolsos, cancelaciones, excepciones legales y disputas de SpriteBoard.',
    title: 'Política de Reembolsos - SpriteBoard',
    titleKey: 'seo.refunds_title',
  },
  '/help/security': {
    descKey: 'seo.security_policy_description',
    description: 'Conoce nuestras medidas y protocolos de seguridad en SpriteBoard.',
    title: 'Política de Seguridad - SpriteBoard',
    titleKey: 'seo.security_policy_title',
  },
  '/help/terms': {
    descKey: 'seo.terms_description',
    description: 'Términos y condiciones legales de uso de SpriteBoard.',
    title: 'Términos y Condiciones - SpriteBoard',
    titleKey: 'seo.terms_title',
  },
  '/login': {
    descKey: 'seo.login_description',
    description: 'Inicia sesión en tu cuenta de SpriteBoard para acceder a tu espacio de trabajo.',
    title: 'Iniciar Sesión - SpriteBoard',
    titleKey: 'seo.login_title',
  },
  '/pricing': {
    descKey: 'seo.pricing_description',
    description: 'Conoce los planes y opciones de suscripción de SpriteBoard para creadores y desarrolladores.',
    title: 'Planes y Precios - SpriteBoard',
    titleKey: 'seo.pricing_title',
  },
  '/publications': {
    descKey: 'seo.publications_description',
    description: 'Administra tus diseños de marca y mensajes secretos publicados en los lienzos y consulta sus estadísticas.',
    title: 'Mis Publicaciones - SpriteBoard',
    titleKey: 'seo.publications_title',
  },
  '/register': {
    descKey: 'seo.register_description',
    description: 'Regístrate gratis en SpriteBoard y disfruta de una experiencia modular avanzada.',
    title: 'Crear una Cuenta - SpriteBoard',
    titleKey: 'seo.register_title',
  },
  '/reset-password': {
    descKey: 'seo.reset_password_description',
    description: 'Crea una nueva contraseña segura para tu cuenta en SpriteBoard.',
    title: 'Restablecer Contraseña - SpriteBoard',
    titleKey: 'seo.reset_password_title',
  },
  '/settings': {
    descKey: 'seo.settings_description',
    description: 'Administra tus preferencias de cuenta, tema visual, accesibilidad y seguridad.',
    title: 'Configuración - SpriteBoard',
    titleKey: 'seo.settings_title',
  },
  '/settings/accessibility': {
    descKey: 'seo.accessibility_description',
    description: 'Personaliza el tema visual, modo alto contraste y movimiento reducido.',
    title: 'Accesibilidad - SpriteBoard',
    titleKey: 'seo.accessibility_title',
  },
  '/settings/account': {
    descKey: 'seo.account_description',
    description: 'Gestiona la información de tu perfil, correo electrónico y preferencias personales.',
    title: 'Tu Cuenta - SpriteBoard',
    titleKey: 'seo.account_title',
  },
  '/settings/billing': {
    descKey: 'seo.billing_description',
    description: 'Administra tus métodos de pago, historial de compras y suscripciones activas.',
    title: 'Facturación - SpriteBoard',
    titleKey: 'seo.billing_title',
  },
  '/settings/guest': {
    descKey: 'seo.settings_description',
    description: 'Ajusta las preferencias locales de tu sesión en SpriteBoard.',
    title: 'Configuración de Invitado - SpriteBoard',
    titleKey: 'seo.settings_title',
  },
  '/settings/purchases': {
    descKey: 'seo.purchases_description',
    description: 'Consulta tus transacciones anteriores y recibos en SpriteBoard.',
    title: 'Historial de Compras - SpriteBoard',
    titleKey: 'seo.purchases_title',
  },
  '/settings/security': {
    descKey: 'seo.security_description',
    description: 'Configura la seguridad de tu cuenta, autenticación de dos pasos y contraseñas.',
    title: 'Seguridad - SpriteBoard',
    titleKey: 'seo.security_title',
  },
  '/support': {
    descKey: 'seo.support_description',
    description: 'Realiza una aportación voluntaria única para apoyar a SpriteBoard y su comunidad.',
    title: 'Apoyar a SpriteBoard - SpriteBoard',
    titleKey: 'seo.support_title',
  },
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

  cachedIndexHtml = injectStylesheetVersions(fs.readFileSync(resolvedPath, 'utf-8'));
  cachedIndexPath = resolvedPath;
  return { content: cachedIndexHtml, path: resolvedPath };
}

function serializeForInlineScript(value: unknown): string {
  return JSON.stringify(value)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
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
    const redirectStatus = !req.cookies?.app_language && detectedLang === DEFAULT_LANG ? 301 : 302;
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Vary', 'Accept-Language, Cookie');
    return res.redirect(redirectStatus, `${targetPath}${queryString}`);
  }

  const lang = firstSegment;
  const remainingRoute = '/' + segments.slice(1).join('/');
  const normRoute = remainingRoute.replace(/\/+$/, '') || '/';

  if (normRoute === '/designs') {
    const queryString = req.url.includes('?') ? '?' + req.url.split('?')[1] : '';
    return res.redirect(301, `/${lang}/publications${queryString}`);
  }

  if (normRoute === '/account') {
    const queryString = req.url.includes('?') ? '?' + req.url.split('?')[1] : '';
    return res.redirect(302, `/${lang}/settings/account${queryString}`);
  }

  const indexData = getIndexTemplate();
  if (!indexData) {
    return res.status(404).send('SpriteBoard: index.html not found');
  }

  try {
    let html = indexData.content;
    const isStaticKnownRoute = normRoute !== '/c' && Object.prototype.hasOwnProperty.call(ROUTE_SEO, normRoute);
    const canvasMatch = normRoute.match(/^\/c\/([^/]+)$/);
    const isCanvasRoutePath = Boolean(canvasMatch);
    let isNotFound = !isStaticKnownRoute && !isCanvasRoutePath;

    const seo = ROUTE_SEO[normRoute] || (isCanvasRoutePath ? ROUTE_SEO['/c'] : ROUTE_SEO['/']);
    const appBaseUrl = config.appUrl.replace(/\/+$/, '') || `${req.protocol}://${req.get('host') || 'localhost'}`;
    const localizedUrl = `${appBaseUrl}/${lang}${normRoute === '/' ? '' : normRoute}`;

    const ssrLocale = getSsrLocale(lang);
    const titleSuffix = tSsr(ssrLocale, 'seo.title_suffix') || 'SpriteBoard';
    const localizedRouteTitle = seo.titleKey ? tSsr(ssrLocale, seo.titleKey) : null;
    const localizedRouteDesc = seo.descKey ? tSsr(ssrLocale, seo.descKey) : null;

    const homeTagline = normRoute === '/' ? tSsr(ssrLocale, 'seo.home_tagline') : null;
    let seoTitle = normRoute === '/' && homeTagline
      ? `${titleSuffix} — ${homeTagline}`
      : (localizedRouteTitle ? `${localizedRouteTitle} - ${titleSuffix}` : seo.title);
    let seoDescription = localizedRouteDesc || seo.description;
    let ogImageUrl = `${appBaseUrl}/og-image.png`;

    const user = await getValidatedCurrentUser(req, res);
    const accounts = user ? getLinkedAccounts(req) : [];
    const preferences = user ? await getUserPreferences(user.id).catch(() => null) : null;
    const preloadLinks: string[] = [];
    const inlineScripts: string[] = [];

    if (normRoute === '/') {
      try {
        const allCanvases = await listPublicCanvases(lang);
        const canvases = allCanvases.slice(0, 24);
        const hasMore = allCanvases.length > canvases.length;
        inlineScripts.push(
          `window.__INITIAL_CANVASES__ = ${serializeForInlineScript({ canvases, hasMore, lang })};`
        );
        for (const c of canvases.slice(0, 4)) {
          const previewHref = `/api/canvases/${encodeURIComponent(c.uuid)}/preview?v=${encodeURIComponent(String(c.updated_at || ''))}`;
          preloadLinks.push(`<link rel="preload" as="image" href="${escapeHtml(previewHref)}" fetchpriority="high">`);
        }
      } catch {}
    } else if (isCanvasRoutePath && canvasMatch) {
      if (!isValidCanvasUuid(canvasMatch[1])) {
        isNotFound = true;
      } else {
        try {
          const metaResult = await getCanvasMetaAndPlacementsByUuid(canvasMatch[1], lang);
          if (metaResult) {
            const canvasMeta = metaResult.canvas;
            seoTitle = `${canvasMeta.name} - SpriteBoard`;
            seoDescription = canvasMeta.description || ROUTE_SEO['/c'].description;
            const previewVersion = encodeURIComponent(String(canvasMeta.updated_at || ''));
            const previewPath = `/api/canvases/${encodeURIComponent(canvasMeta.uuid)}/preview${previewVersion ? `?v=${previewVersion}` : ''}`;
            ogImageUrl = `${appBaseUrl}${previewPath}`;
            preloadLinks.push(`<link rel="preload" as="image" href="${escapeHtml(previewPath)}" fetchpriority="high">`);

            let placements = metaResult.placements;
            if (user && placements.length > 0) {
              const votesMap = await getUserPlacementVotesMap(
                user.id,
                placements.map((pl) => pl.id)
              );
              placements = placements.map((pl) => ({
                ...pl,
                user_vote: votesMap.get(pl.id) || null,
              }));
            }

            inlineScripts.push(
              `window.__INITIAL_CANVAS_META__ = ${serializeForInlineScript({
                canvas: canvasMeta,
                lang,
                onDemandPlacements: metaResult.onDemandPlacements,
                placements,
                placementsCount: metaResult.placementsCount,
                uuid: canvasMeta.uuid,
              })};`
            );
          } else {
            isNotFound = true;
          }
        } catch {}
      }
    }

    if (isNotFound) {
      const notFoundTitle = tSsr(ssrLocale, 'seo.not_found_title') || 'Página no encontrada';
      seoTitle = `404 - ${notFoundTitle} - ${titleSuffix}`;
      seoDescription = tSsr(ssrLocale, 'seo.not_found_description')
        || 'La página o el lienzo que buscas no existe o ya no está disponible en SpriteBoard.';
      inlineScripts.push('window.__INITIAL_NOT_FOUND__ = true;');
    }

    const isNoIndex = isNotFound || isCanvasRoutePath || normRoute === '/c';
    if (isNoIndex) {
      html = html.replace(/<meta\s+name="robots"\s+content="[^"]*"/i, '<meta name="robots" content="noindex, nofollow"');
      res.setHeader('X-Robots-Tag', 'noindex, nofollow');
    }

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

    const safeLocalizedUrl = escapeHtml(encodeURI(localizedUrl));
    const safeSeoTitle = escapeHtml(seoTitle);
    const safeSeoDesc = escapeHtml(seoDescription);
    const safeOgImageUrl = escapeHtml(ogImageUrl);
    const routeSuffix = normRoute === '/' ? '' : normRoute;
    const esUrl = escapeHtml(encodeURI(`${appBaseUrl}/es${routeSuffix}`));
    const enUrl = escapeHtml(encodeURI(`${appBaseUrl}/en${routeSuffix}`));

    html = html.replace(/<title>.*?<\/title>/i, `<title>${safeSeoTitle}</title>`);
    html = html.replace(/<meta\s+name="description"\s+content="[^"]*"/i, `<meta name="description" content="${safeSeoDesc}"`);
    html = html.replace(/<link\s+rel="canonical"\s+href="[^"]*"/i, `<link rel="canonical" href="${safeLocalizedUrl}"`);
    html = html.replace(/<link\s+rel="alternate"\s+hreflang="es"\s+href="[^"]*"/i, `<link rel="alternate" hreflang="es" href="${esUrl}"`);
    html = html.replace(/<link\s+rel="alternate"\s+hreflang="en"\s+href="[^"]*"/i, `<link rel="alternate" hreflang="en" href="${enUrl}"`);
    html = html.replace(/<link\s+rel="alternate"\s+hreflang="x-default"\s+href="[^"]*"/i, `<link rel="alternate" hreflang="x-default" href="${esUrl}"`);

    html = html.replace(/<meta\s+property="og:url"\s+content="[^"]*"/i, `<meta property="og:url" content="${safeLocalizedUrl}"`);
    html = html.replace(/<meta\s+property="og:title"\s+content="[^"]*"/i, `<meta property="og:title" content="${safeSeoTitle}"`);
    html = html.replace(/<meta\s+property="og:description"\s+content="[^"]*"/i, `<meta property="og:description" content="${safeSeoDesc}"`);
    html = html.replace(/<meta\s+property="og:image"\s+content="[^"]*"/i, `<meta property="og:image" content="${safeOgImageUrl}"`);
    html = html.replace(/<meta\s+property="og:locale"\s+content="[^"]*"/i, `<meta property="og:locale" content="${lang === 'es' ? 'es_ES' : `${lang}_${lang.toUpperCase()}`}"`);

    html = html.replace(/<meta\s+name="twitter:url"\s+content="[^"]*"/i, `<meta name="twitter:url" content="${safeLocalizedUrl}"`);
    html = html.replace(/<meta\s+name="twitter:title"\s+content="[^"]*"/i, `<meta name="twitter:title" content="${safeSeoTitle}"`);
    html = html.replace(/<meta\s+name="twitter:description"\s+content="[^"]*"/i, `<meta name="twitter:description" content="${safeSeoDesc}"`);
    html = html.replace(/<meta\s+name="twitter:image"\s+content="[^"]*"/i, `<meta name="twitter:image" content="${safeOgImageUrl}"`);

    const sessionPayload = user ? { accounts, preferences, user } : null;
    inlineScripts.unshift(`window.__INITIAL_SESSION__ = ${serializeForInlineScript(sessionPayload)};`);
    const adsEnabled = config.adsense.enabled;
    const adsenseClientId = config.adsense.clientId;
    const isAdFreeProUser = user?.subscription_tier === 'pro';
    const adsenseHeadTags: string[] = [];
    if (adsenseClientId) {
      adsenseHeadTags.push(
        `<meta name="google-adsense-account" content="${escapeHtml(adsenseClientId)}">`
      );
    }
    if (adsEnabled && !isAdFreeProUser) {
      inlineScripts.push(
        `window.__APP_ADSENSE__ = ${serializeForInlineScript({
          canvasDrawerSlot: config.adsense.canvasDrawerSlot,
          clientId: adsenseClientId,
          enabled: true,
          h5GamesEnabled: config.adsense.h5GamesEnabled,
          rewardedAdUnit: config.adsense.rewardedAdUnit,
        })};`
      );
      if (adsenseClientId) {
        adsenseHeadTags.push(
          `<script async src="https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${encodeURIComponent(adsenseClientId)}" crossorigin="anonymous"></script>`
        );
      }
    } else {
      inlineScripts.push(
        `window.__APP_ADSENSE__ = ${serializeForInlineScript({
          canvasDrawerSlot: '',
          clientId: '',
          enabled: adsEnabled,
          h5GamesEnabled: false,
          rewardedAdUnit: '',
        })};`
      );
    }
    const structuredDataTags: string[] = [];
    if (!isNoIndex) {
      const structuredData = {
        '@context': 'https://schema.org',
        '@graph': [
          {
            '@type': 'WebSite',
            alternateName: ['spriteboard.com'],
            description: seoDescription,
            inLanguage: lang,
            name: 'SpriteBoard',
            url: `${appBaseUrl}/`,
          },
          {
            '@type': 'Organization',
            logo: `${appBaseUrl}/favicon-192x192.png`,
            name: 'SpriteBoard',
            url: `${appBaseUrl}/`,
          },
        ],
      };
      structuredDataTags.push(
        `<script type="application/ld+json">${serializeForInlineScript(structuredData)}</script>`
      );
    }
    const headInjection = [
      ...preloadLinks,
      ...adsenseHeadTags,
      ...structuredDataTags,
      `<script>${inlineScripts.join('\n')}</script>`,
      '</head>',
    ].join('\n');
    const googleTagId = config.googleTagId;
    if (googleTagId) {
      const encodedTagId = encodeURIComponent(googleTagId);
      const googleTagSnippet = googleTagId.toUpperCase().startsWith('GTM-')
        ? `<head>\n  <script async src="https://www.googletagmanager.com/gtm.js?id=${encodedTagId}"></script>\n  <script>window.dataLayer = window.dataLayer || []; function gtag(){dataLayer.push(arguments);} gtag('js', new Date());</script>`
        : `<head>\n  <script async src="https://www.googletagmanager.com/gtag/js?id=${encodedTagId}"></script>\n  <script>window.dataLayer = window.dataLayer || []; function gtag(){dataLayer.push(arguments);} gtag('js', new Date()); gtag('config', ${serializeForInlineScript(googleTagId)});</script>`;
      html = html.replace('<head>', googleTagSnippet);
    }
    html = html.replace('</head>', headInjection);

    if (normRoute === '/' && !isNoIndex) {
      const publicNavLinks = [
        { href: `/${lang}/pricing`, label: tSsr(ssrLocale, 'nav.pricing') || ROUTE_SEO['/pricing'].title },
        { href: `/${lang}/support`, label: tSsr(ssrLocale, 'drawer.support_spriteboard') || ROUTE_SEO['/support'].title },
        { href: `/${lang}/help/faq`, label: tSsr(ssrLocale, 'drawer.faq') || ROUTE_SEO['/help/faq'].title },
      ];
      const pageLinksHtml = publicNavLinks
        .map((item) => `<li><a href="${escapeHtml(encodeURI(item.href))}">${escapeHtml(item.label)}</a></li>`)
        .join('');
      const noscriptBlock = `<noscript><main><h1>${escapeHtml(titleSuffix)}</h1><p>${safeSeoDesc}</p><ul>${pageLinksHtml}</ul></main></noscript>`;
      html = html.replace(
        '<div class="component-container" data-ref="view-container"></div>',
        `<div class="component-container" data-ref="view-container">${noscriptBlock}</div>`
      );
    }

    if (isAuth) {
      html = html.replace('class="component-nav"', 'class="component-nav is-hidden"');
      html = html.replace('class="component-wrapper component-wrapper--full"', 'class="component-wrapper component-wrapper--full is-hidden"');
    }

    if (user) {
      html = html.replace('class="component-rail__item" data-ref="rail-item-login"', 'class="component-rail__item is-hidden" data-ref="rail-item-login"');
      html = html.replace('class="component-rail__item is-hidden" data-ref="rail-item-publications"', 'class="component-rail__item" data-ref="rail-item-publications"');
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
      html = html.replace('<span class="component-account-item__name" data-ref="active-account-name"></span>', `<span class="component-account-item__name" data-ref="active-account-name">${safeName}</span>`);
      html = html.replace('<span class="component-account-item__email" data-ref="active-account-email"></span>', `<span class="component-account-item__email" data-ref="active-account-email">${safeEmail}</span>`);
    } else {
      html = html.replace('class="component-rail__item" data-ref="rail-item-settings"', 'class="component-rail__item is-hidden" data-ref="rail-item-settings"');
    }

    html = applySsrTranslations(html, ssrLocale);

    res.setHeader('Cache-Control', 'no-store, private');
    res.status(isNotFound ? 404 : 200).type('html').send(html);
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
  logger.system.info(`[SpriteBoard] Server listening on http://${HOST}:${PORT}`);
  await waitForDependencies();
  await Promise.allSettled([testDatabaseConnection(), testRedisConnection()]);
  void initCacheInvalidationSubscriber();
  await initS3Bucket();
  await runDatabaseHousekeeping();
  void warmPublicCanvasCaches();
});

const gracefulShutdown = async (signal: string, exitCode = 0): Promise<void> => {
  if (isShuttingDown) {
    return;
  }
  isShuttingDown = true;
  logger.system.info(`[SpriteBoard] Signal ${signal} received. Starting graceful shutdown...`);
  clearInterval(housekeepingInterval);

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

  await Promise.allSettled([flushPendingCanvasPlacementEvents(), closeCacheInvalidationSubscriber()]);
  await Promise.allSettled([closeDatabasePools(), closeRedisConnection()]);
  clearTimeout(forceExitTimer);
  logger.system.info('[SpriteBoard] Database pools and Redis closed. Exiting.');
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