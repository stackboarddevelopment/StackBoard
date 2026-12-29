import { config } from '../config/env.config.js';
import crypto from 'crypto';
import { escapeHtml } from '../utils/html.util.js';
import fs from 'fs';
import { getValidatedAdminSession } from '../middlewares/auth.middleware.js';
import { logger } from '../utils/logger.js';
import path from 'path';
import type { Request, Response } from 'express';

interface RouteSeo {
  description: string;
  title: string;
}

const ADMIN_LANG = 'en';
const STYLESHEET_FILES = ['root.css', 'components.css', 'overlays.css'];
const LEGACY_LANG_PREFIXES = new Set([
  'en', 'es', 'de', 'fr', 'it', 'pt', 'ca', 'gl', 'eu', 'nl', 'pl',
  'ru', 'ja', 'zh', 'ko', 'ar', 'hi', 'tr', 'sv', 'da', 'fi', 'cs', 'el', 'id', 'uk',
]);

const ROUTE_SEO: Record<string, RouteSeo> = {
  '/': {
    description: 'Manage SpriteBoard pixel canvases, palettes, batch limits, and cooldowns.',
    title: 'Canvases - BoardAppAdmin',
  },
  '/canvases': {
    description: 'Manage SpriteBoard pixel canvases, palettes, batch limits, and cooldowns.',
    title: 'Canvases - BoardAppAdmin',
  },
  '/forgot-password': {
    description: 'Recover access to your administrative account.',
    title: 'Reset Password - BoardAppAdmin',
  },
  '/login': {
    description: 'Sign in to BoardAppAdmin.',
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

const appRoot = fs.existsSync(path.resolve(process.cwd(), 'apps/boardAppAdmin/public'))
  ? path.resolve(process.cwd(), 'apps/boardAppAdmin')
  : process.cwd();

const clientDistPath = path.resolve(appRoot, 'dist/client');
const publicPath = path.resolve(appRoot, 'public');

let cachedIndexHtml: string | null = null;
let cachedIndexPath: string | null = null;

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

async function renderSpaHandler(req: Request, res: Response): Promise<void> {
  if (req.path.startsWith('/api')) {
    res.status(404).json({ error: 'API endpoint not found.', ok: false });
    return;
  }

  if (/\.[a-zA-Z0-9]{2,5}$/.test(req.path)) {
    res.status(404).send('Not found');
    return;
  }

  const cleanPath = req.path.replace(/\/+$/, '') || '/';
  const segments = cleanPath.replace(/^\/+/, '').split('/');
  const firstSegment = segments[0]?.toLowerCase();

  if (firstSegment && LEGACY_LANG_PREFIXES.has(firstSegment)) {
    const queryString = req.url.includes('?') ? '?' + req.url.split('?')[1] : '';
    const rest = segments.slice(1).join('/');
    const targetPath = rest ? `/${rest}` : '/';
    res.redirect(302, `${targetPath}${queryString}`);
    return;
  }

  const normRoute = cleanPath;
  const isAuth = ['/login', '/forgot-password', '/reset-password'].includes(normRoute);

  const validated = await getValidatedAdminSession(req, res);
  if (!isAuth && !validated) {
    res.redirect(302, '/login');
    return;
  }

  if (normRoute === '/login' && validated && req.query.addAccount !== '1') {
    res.redirect(302, '/');
    return;
  }

  const indexData = getIndexTemplate();
  if (!indexData) {
    res.status(404).send('BoardAppAdmin: index.html not found');
    return;
  }

  try {
    let html = indexData.content;
    const seo = ROUTE_SEO[normRoute] || ROUTE_SEO['/'];
    const appBaseUrl = config.appUrl.replace(/\/+$/, '');
    const canonicalUrl = `${appBaseUrl}${normRoute === '/' ? '' : normRoute}`;

    const user = validated ? validated.user : null;
    const accounts = validated ? validated.accounts : [];

    const htmlClasses: string[] = [];
    if (isAuth) {
      htmlClasses.push('is-auth-view');
    }
    htmlClasses.push(user ? 'has-user-session' : 'no-user-session');

    html = html.replace(/<html[^>]*>/i, `<html lang="${ADMIN_LANG}" class="${htmlClasses.join(' ')}" data-theme="light">`);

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

    const sessionPayload = validated ? { accounts, user } : null;
    const serializedSession = JSON.stringify(sessionPayload)
      .replace(/</g, '\\u003c')
      .replace(/>/g, '\\u003e')
      .replace(/\u2028/g, '\\u2028')
      .replace(/\u2029/g, '\\u2029');
    html = html.replace('</head>', `<script>window.__INITIAL_SESSION__ = ${serializedSession};</script>\n</head>`);

    if (isAuth) {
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
    res.type('html').send(html);
  } catch (err) {
    logger.system.error('Error serving index.html:', err);
    res.sendFile(indexData.path);
  }
}

export {
  clientDistPath,
  publicPath,
  renderSpaHandler,
  setStaticCacheHeaders
};
