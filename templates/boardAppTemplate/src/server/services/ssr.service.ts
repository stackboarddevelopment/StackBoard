import { config } from '../config/env.config.js';
import { escapeHtml } from '../utils/html.util.js';
import fs from 'fs';
import { getLinkedAccounts, getValidatedCurrentUser } from '../middlewares/auth.middleware.js';
import { logger } from '../utils/logger.js';
import path from 'path';
import type { Request, Response } from 'express';

interface RouteSeo {
  description: string;
  title: string;
}

const SUPPORTED_LANGS = [
  'es', 'en', 'de', 'fr', 'it', 'pt', 'ca', 'gl', 'eu', 'nl', 'pl',
  'ru', 'ja', 'zh', 'ko', 'ar', 'hi', 'tr', 'sv', 'da', 'fi', 'cs', 'el', 'id', 'uk',
];
const DEFAULT_LANG = 'es';

const ROUTE_SEO: Record<string, RouteSeo> = {
  '/': {
    description: 'BoardStack delivers a high-precision modular interface with component-based architecture.',
    title: 'BoardStack - Modular Creative Platform',
  },
  '/checkout': {
    description: 'Complete your BoardStack subscription with secure payment processing.',
    title: 'Complete Subscription - BoardStack',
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
  '/settings': {
    description: 'Manage your account preferences, visual theme, accessibility, and security.',
    title: 'Settings - BoardStack',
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

const appRoot = fs.existsSync(path.resolve(process.cwd(), 'templates/boardAppTemplate/public'))
  ? path.resolve(process.cwd(), 'templates/boardAppTemplate')
  : process.cwd();

const clientDistPath = path.resolve(appRoot, 'dist/client');
const publicPath = path.resolve(appRoot, 'public');

let cachedIndexHtml: string | null = null;
let cachedIndexPath: string | null = null;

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

  if (!firstSegment || !SUPPORTED_LANGS.includes(firstSegment)) {
    const detectedLang = detectLanguage(req);
    const targetPath = cleanPath === '/' ? `/${detectedLang}` : `/${detectedLang}${cleanPath}`;
    const queryString = req.url.includes('?') ? '?' + req.url.split('?')[1] : '';
    res.redirect(302, `${targetPath}${queryString}`);
    return;
  }

  const lang = firstSegment;
  const remainingRoute = '/' + segments.slice(1).join('/');
  const normRoute = remainingRoute.replace(/\/+$/, '') || '/';

  const indexData = getIndexTemplate();
  if (!indexData) {
    res.status(404).send('BoardStack: index.html not found');
    return;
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
    htmlClasses.push(user ? 'has-user-session' : 'no-user-session');

    html = html.replace(/<html[^>]*>/i, `<html lang="${lang}" class="${htmlClasses.join(' ')}" data-theme="light">`);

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
    html = html.replace('</head>', `<script nonce="${escapeHtml(cspNonce)}">window.__INITIAL_SESSION__ = ${serializedSession};</script>\n</head>`);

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
}

export {
  clientDistPath,
  publicPath,
  renderSpaHandler,
  setStaticCacheHeaders
};
