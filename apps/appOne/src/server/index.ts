import { acquireDistributedLock, releaseDistributedLock } from '@boardstack/shared/server';
import { asyncHandler } from './middlewares/async.middleware.js';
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
import { getLinkedAccounts, getValidatedCurrentUser } from './middlewares/auth.middleware.js';
import http from 'http';
import { initS3Bucket } from './services/s3.service.js';
import { closeLogger, logger } from './utils/logger.js';
import path from 'path';
import settingsRoutes from './routes/settings.routes.js';
import { stripeWebhookHandler } from './controllers/subscription.controller.js';
import subscriptionRoutes from './routes/subscription.routes.js';
import toolsRoutes from './routes/tools.routes.js';

if (!config.sessionSecret || config.sessionSecret.length < 32) {
  logger.system.error('[BoardStack] SESSION_SECRET must be configured with at least 32 characters.');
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
app.post('/api/subscription/webhook', express.raw({ type: 'application/json', limit: '1mb' }), asyncHandler(stripeWebhookHandler));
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
    `media-src 'self' data: blob:${s3Origin ? ` ${s3Origin}` : ''}`,
    `connect-src 'self' https://api.stripe.com https://challenges.cloudflare.com${s3Origin ? ` ${s3Origin}` : ''}`,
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
  const redis = getRedisClient();
  let lockToken: string | null = null;
  try {
    lockToken = await acquireDistributedLock(redis as any, 'lock:housekeeping:central', 3300);
    if (!lockToken) {
      return;
    }
    await pool.execute('DELETE FROM verification_codes WHERE expires_at < CURRENT_TIMESTAMP LIMIT 1000');
    await pool.execute('DELETE FROM password_resets WHERE expires_at < CURRENT_TIMESTAMP OR used = TRUE LIMIT 1000');
  } catch (error) {
    logger.system.error('[Housekeeping] Error cleaning expired tokens:', error);
  } finally {
    if (lockToken) {
      await releaseDistributedLock(redis as any, 'lock:housekeeping:central', lockToken);
    }
  }
}

const housekeepingInterval = setInterval(() => {
  void runDatabaseHousekeeping();
}, 3600000);
housekeepingInterval.unref();

app.use('/api', authRoutes);
app.use('/api', settingsRoutes);
app.use('/api', subscriptionRoutes);
app.use('/api', toolsRoutes);

app.get('/api/health', (_req: Request, res: Response) => {
  if (isShuttingDown) {
    res.status(503).json({
      app: 'BoardStack',
      ok: false,
      status: 'shutting_down',
      timestamp: new Date().toISOString(),
      uptime: process.uptime(),
    });
    return;
  }

  res.status(200).json({
    app: 'BoardStack',
    ok: true,
    status: 'ok',
    timestamp: new Date().toISOString(),
    uptime: process.uptime(),
  });
});

app.get('/api/ready', async (_req: Request, res: Response) => {
  if (isShuttingDown) {
    res.status(503).json({
      app: 'BoardStack',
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
    app: 'BoardStack',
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

const appRoot = fs.existsSync(path.resolve(process.cwd(), 'apps/appOne/public'))
  ? path.resolve(process.cwd(), 'apps/appOne')
  : process.cwd();

const clientDistPath = path.resolve(appRoot, 'dist/client');
const publicPath = path.resolve(appRoot, 'public');

function setStaticCacheHeaders(res: Response, filePath: string): void {
  const ext = path.extname(filePath).toLowerCase();
  const normalized = filePath.replace(/\\/g, '/');
  if (normalized.includes('/assets/') && /\.(js|css|woff2?|png|svg|webp)$/i.test(ext)) {
    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    return;
  }
  if (/\.(css|js|svg|png|jpg|jpeg|webp|gif|ico|woff|woff2|ttf)$/i.test(ext)) {
    res.setHeader('Cache-Control', 'public, max-age=3600, must-revalidate');
  }
}

app.get('/robots.txt', (_req: Request, res: Response) => {
  res.type('text/plain').send('User-agent: *\nAllow: /\nDisallow: /api/\nDisallow: /settings/\n');
});

interface CachedFontItem {
  category: string;
  family: string;
  variants: string[];
}

let cachedGoogleFonts: CachedFontItem[] | null = null;
let cachedGoogleFontsAt = 0;
const GOOGLE_FONTS_CACHE_TTL_MS = 24 * 60 * 60 * 1000;

app.get('/api/fonts/catalog', async (_req: Request, res: Response) => {
  const now = Date.now();
  if (cachedGoogleFonts && now - cachedGoogleFontsAt < GOOGLE_FONTS_CACHE_TTL_MS) {
    res.setHeader('Cache-Control', 'public, max-age=3600');
    res.json({ fonts: cachedGoogleFonts, ok: true });
    return;
  }

  try {
    const response = await fetch('https://fonts.google.com/metadata/fonts', {
      headers: { Accept: 'application/json' },
    });
    if (!response.ok) {
      res.status(502).json({ fonts: [], ok: false });
      return;
    }
    const rawText = await response.text();
    const cleaned = rawText.replace(/^\)\]\}'\s*/, '');
    const parsed = JSON.parse(cleaned) as {
      familyMetadataList?: Array<{
        category?: string;
        family?: string;
        fonts?: Record<string, unknown>;
      }>;
    };
    const list = Array.isArray(parsed.familyMetadataList) ? parsed.familyMetadataList : [];
    const mapped: CachedFontItem[] = list
      .filter((item) => typeof item.family === 'string' && item.family.length > 0)
      .map((item) => ({
        category: String(item.category || 'Sans Serif'),
        family: String(item.family),
        variants: item.fonts ? Object.keys(item.fonts) : ['400'],
      }));
    cachedGoogleFonts = mapped;
    cachedGoogleFontsAt = now;
    res.setHeader('Cache-Control', 'public, max-age=3600');
    res.json({ fonts: mapped, ok: true });
  } catch {
    res.status(502).json({ fonts: [], ok: false });
  }
});

interface CachedCurrencyData {
  base: string;
  currencies: Record<string, string>;
  date: string;
  rates: Record<string, number>;
}

let cachedCurrencyData: CachedCurrencyData | null = null;
let cachedCurrencyAt = 0;
const CURRENCY_CACHE_TTL_MS = 15 * 60 * 1000;

interface FrankfurterV2Currency {
  iso_code?: string;
  name?: string;
}

interface FrankfurterV2Rate {
  base?: string;
  date?: string;
  quote?: string;
  rate?: number;
}

async function fetchFrankfurterData(baseUrl: string): Promise<CachedCurrencyData> {
  const cleanBase = baseUrl.replace(/\/+$/, '');
  const [v2CurrRes, v2RatesRes] = await Promise.all([
    fetch(`${cleanBase}/v2/currencies`, { headers: { Accept: 'application/json' } }),
    fetch(`${cleanBase}/v2/rates`, { headers: { Accept: 'application/json' } }),
  ]);

  if (v2CurrRes.ok && v2RatesRes.ok) {
    const v2Currencies = (await v2CurrRes.json()) as FrankfurterV2Currency[];
    const v2Rates = (await v2RatesRes.json()) as FrankfurterV2Rate[];

    const currencies: Record<string, string> = {};
    if (Array.isArray(v2Currencies)) {
      for (const item of v2Currencies) {
        if (item.iso_code) {
          currencies[item.iso_code] = item.name || item.iso_code;
        }
      }
    }

    let base = 'EUR';
    let latestDate = '';
    const rates: Record<string, number> = {};
    if (Array.isArray(v2Rates)) {
      for (const item of v2Rates) {
        if (item.base) base = item.base;
        if (item.date && item.date > latestDate) latestDate = item.date;
        if (item.quote && typeof item.rate === 'number' && Number.isFinite(item.rate)) {
          rates[item.quote] = item.rate;
        }
      }
    }
    rates[base] = 1;
    if (!currencies[base]) {
      currencies[base] = base;
    }

    return {
      base,
      currencies,
      date: latestDate,
      rates,
    };
  }

  const [v1CurrRes, v1LatestRes] = await Promise.all([
    fetch(`${cleanBase}/v1/currencies`, { headers: { Accept: 'application/json' } }),
    fetch(`${cleanBase}/v1/latest?base=EUR`, { headers: { Accept: 'application/json' } }),
  ]);

  if (!v1CurrRes.ok || !v1LatestRes.ok) {
    throw new Error(`Frankfurter request failed (v2: ${v2RatesRes.status}, v1: ${v1LatestRes.status})`);
  }

  const currencies = (await v1CurrRes.json()) as Record<string, string>;
  const latest = (await v1LatestRes.json()) as { base?: string; date?: string; rates?: Record<string, number> };
  const base = String(latest.base || 'EUR');
  const rates: Record<string, number> = {
    ...(latest.rates || {}),
    [base]: 1,
  };

  return {
    base,
    currencies: currencies || {},
    date: String(latest.date || ''),
    rates,
  };
}

app.get('/api/currency/rates', async (req: Request, res: Response) => {
  if (!config.frankfurterUrl) {
    res.status(503).json({ error: 'Frankfurter service URL is not configured.', ok: false });
    return;
  }

  const forceRefresh = req.query.refresh === '1';
  const now = Date.now();
  if (!forceRefresh && cachedCurrencyData && now - cachedCurrencyAt < CURRENCY_CACHE_TTL_MS) {
    res.setHeader('Cache-Control', 'public, max-age=300');
    res.json({ ...cachedCurrencyData, ok: true });
    return;
  }

  try {
    const data = await fetchFrankfurterData(config.frankfurterUrl);
    cachedCurrencyData = data;
    cachedCurrencyAt = now;

    res.setHeader('Cache-Control', 'public, max-age=300');
    res.json({ ...cachedCurrencyData, ok: true });
  } catch (error) {
    logger.app.error('[Currency] Failed to fetch rates from Frankfurter:', error);
    if (cachedCurrencyData) {
      res.json({ ...cachedCurrencyData, ok: true, stale: true });
      return;
    }
    res.status(502).json({ error: 'Failed to load exchange rates from Frankfurter.', ok: false });
  }
});

if (fs.existsSync(clientDistPath)) {
  app.use(express.static(clientDistPath, { index: false, setHeaders: setStaticCacheHeaders }));
}
app.use(express.static(publicPath, { index: false, setHeaders: setStaticCacheHeaders }));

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
    description: 'BoardStack delivers a high-precision modular interface with component-based architecture.',
    title: 'BoardStack - Modular Creative Platform',
  },
  '/alarm': {
    description: 'Schedule custom alarms with sound alerts and reminders.',
    title: 'Alarm - BoardStack',
  },
  '/checkout': {
    description: 'Complete your BoardStack subscription with secure payment processing.',
    title: 'Complete Subscription - BoardStack',
  },
  '/clock': {
    description: 'Check your local time and world clocks in real time.',
    title: 'Clock - BoardStack',
  },
  '/coin-flip': {
    description: 'Flip one or multiple minimalist virtual coins with live stats and history.',
    title: 'Coin Flip - BoardStack',
  },
  '/currency-converter': {
    description: 'Convert world currencies with live exchange rates powered by Frankfurter.',
    title: 'Currency Converter - BoardStack',
  },
  '/dice-roller': {
    description: 'Roll D4, D6, D8, D10, D12, and D20 dice with automatic totals and history.',
    title: 'Dice Roller - BoardStack',
  },
  '/forgot-password': {
    description: 'Quickly and securely restore access to your BoardStack account.',
    title: 'Reset Password - BoardStack',
  },
  '/help': {
    description: 'Review BoardStack terms of service and legal policies.',
    title: 'Help and Terms - BoardStack',
  },
  '/help/cookies': {
    description: 'Information about cookies and similar technologies on BoardStack.',
    title: 'Cookie Policy - BoardStack',
  },
  '/help/privacy': {
    description: 'Learn how we collect, use, and protect your personal information.',
    title: 'Privacy Policy - BoardStack',
  },
  '/help/security': {
    description: 'Learn about our security measures and protocols on BoardStack.',
    title: 'Security Policy - BoardStack',
  },
  '/help/terms': {
    description: 'Legal terms and conditions of use for BoardStack.',
    title: 'Terms and Conditions - BoardStack',
  },
  '/login': {
    description: 'Sign in to your BoardStack account to access your workspace.',
    title: 'Sign In - BoardStack',
  },
  '/name-picker': {
    description: 'Pick one or multiple random names from your custom list.',
    title: 'Name Picker - BoardStack',
  },
  '/pricing': {
    description: 'Explore BoardStack plans and subscription options for creators and developers.',
    title: 'Plans and Pricing - BoardStack',
  },
  '/register': {
    description: 'Sign up for free on BoardStack and enjoy an advanced modular workspace.',
    title: 'Create an Account - BoardStack',
  },
  '/reset-password': {
    description: 'Set a strong new password for your BoardStack account.',
    title: 'Reset Password - BoardStack',
  },
  '/rock-paper-scissors': {
    description: 'Play minimalist Rock, Paper, Scissors against CPU or pick random moves.',
    title: 'Rock, Paper, Scissors - BoardStack',
  },
  '/settings': {
    description: 'Manage your account preferences, visual theme, accessibility, and security.',
    title: 'Settings - BoardStack',
  },
  '/stopwatch': {
    description: 'Measure elapsed time with precision and record lap splits.',
    title: 'Stopwatch - BoardStack',
  },
  '/team-generator': {
    description: 'Split participants into balanced random teams instantly.',
    title: 'Team Generator - BoardStack',
  },
  '/timer': {
    description: 'Run countdown and date-time timers with custom sound alerts.',
    title: 'Timer - BoardStack',
  },
  '/unit-converter': {
    description: 'Convert length, weight, temperature, speed, area, and digital storage in real time.',
    title: 'Unit Converter - BoardStack',
  },
  '/settings/accessibility': {
    description: 'Customize visual theme, high-contrast mode, and reduced motion.',
    title: 'Accessibility - BoardStack',
  },
  '/settings/account': {
    description: 'Manage your profile details, email address, and personal preferences.',
    title: 'Your Account - BoardStack',
  },
  '/settings/billing': {
    description: 'Manage your payment methods, purchase history, and active subscriptions.',
    title: 'Billing - BoardStack',
  },
  '/settings/guest': {
    description: 'Adjust local preferences for your guest session on BoardStack.',
    title: 'Guest Settings - BoardStack',
  },
  '/settings/purchases': {
    description: 'View your past transactions and receipts on BoardStack.',
    title: 'Purchase History - BoardStack',
  },
  '/settings/security': {
    description: 'Configure your account security, two-factor authentication, and passwords.',
    title: 'Security - BoardStack',
  },
};

const NOT_FOUND_SEO: RouteSeo = {
  description: 'The requested page could not be found on BoardStack.',
  title: '404 - Page Not Found - BoardStack',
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

function injectStylesheetVersions(html: string): string {
  return html.replace(/href="(\/css\/[^"?]+\.css)"/g, (fullMatch, cssPath: string) => {
    const filePath = path.join(publicPath, cssPath.replace(/^\/+/, ''));
    if (!fs.existsSync(filePath)) {
      return fullMatch;
    }
    try {
      const mtime = Math.floor(fs.statSync(filePath).mtimeMs);
      return `href="${cssPath}?v=${mtime}"`;
    } catch {
      return fullMatch;
    }
  });
}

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
    return res.status(404).send('BoardStack: index.html not found');
  }

  try {
    let html = indexData.content;
    const isKnownRoute = Object.prototype.hasOwnProperty.call(ROUTE_SEO, normRoute);
    const seo = isKnownRoute ? ROUTE_SEO[normRoute] : NOT_FOUND_SEO;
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
  logger.system.info(`[BoardStack] Server listening on http://${HOST}:${PORT}`);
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
  logger.system.info(`[BoardStack] Signal ${signal} received. Starting graceful shutdown...`);
  clearInterval(housekeepingInterval);

  const forceExitTimer = setTimeout(() => {
    logger.system.error('[BoardStack] Graceful shutdown timed out. Forcing exit.');
    process.exit(1);
  }, 10000);
  forceExitTimer.unref();

  try {
    await new Promise<void>((resolve) => {
      server.close(() => {
        logger.system.info('[BoardStack] HTTP server closed.');
        resolve();
      });
      if (typeof (server as any).closeIdleConnections === 'function') {
        (server as any).closeIdleConnections();
      }
    });
  } catch (err) {
    logger.system.error('[BoardStack] Error closing HTTP server:', err);
  }

  await Promise.allSettled([closeDatabasePools(), closeRedisConnection()]);
  clearTimeout(forceExitTimer);
  logger.system.info('[BoardStack] Database pools and Redis closed. Exiting.');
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