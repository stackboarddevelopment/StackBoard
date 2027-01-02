import { config } from '../config/env.config.js';
import { escapeHtml } from '../utils/html.util.js';
import fs from 'fs';
import { getPublicRaffleByUuid } from './raffle.service.js';
import { logger } from '../utils/logger.js';
import path from 'path';
import type { Request, Response } from 'express';

interface RouteSeo {
  description: string;
  image?: string;
  title: string;
}

const SUPPORTED_LANGS = ['es'];
const DEFAULT_LANG = 'es';

const LOCALIZED_SEO: Record<'es', Record<string, RouteSeo>> = {
  es: {
    '/': {
      description: 'Explora los sorteos activos, elige tus boletos y participa con resultados oficiales verificables.',
      title: 'Sorteos Capital',
    },
    '/verificar': {
      description: 'Consulta el estado de tus boletos, sube tu comprobante de pago y descarga tus boletos en PDF.',
      title: 'Verificador de boletos - Sorteos Capital',
    },
    help: {
      description: 'Consulta nuestros Términos y Condiciones, Política de Privacidad, Política de Cookies, Reglas de Participación y Seguridad de Pagos.',
      title: 'Centro de Ayuda y Legal - Sorteos Capital',
    },
    not_found: {
      description: 'La página que buscas no existe o fue movida.',
      title: '404 - Página no encontrada - Sorteos Capital',
    },
    payment: {
      description: 'Consulta las cuentas activas y sube tu comprobante de pago.',
      title: 'Subir comprobante de pago - Sorteos Capital',
    },
    raffle_detail: {
      description: 'Consulta detalles, fotos y boletos disponibles del sorteo activo.',
      title: 'Detalle del sorteo - Sorteos Capital',
    },
  },
};

const HELP_ROUTE_PATTERN = /^\/(?:ayuda|help)(?:\/(?:terminos|terms|privacidad|privacy|cookies|reglas|rules|reembolsos|seguridad|security))?$/i;
const PAYMENT_ROUTE_PATTERN = /^\/pago\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const UUID_ROUTE_PATTERN = /^\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i;

const appRoot = fs.existsSync(path.resolve(process.cwd(), 'apps/appOne/public'))
  ? path.resolve(process.cwd(), 'apps/appOne')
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
    res.status(404).send('AppOne: index.html not found');
    return;
  }

  try {
    let html = indexData.content;
    const seoPack = LOCALIZED_SEO.es;
    const uuidMatch = normRoute.match(UUID_ROUTE_PATTERN);
    const isUuidDetailRoute = Boolean(uuidMatch);
    const isPaymentRoute = PAYMENT_ROUTE_PATTERN.test(normRoute);
    const isHelpRoute = HELP_ROUTE_PATTERN.test(normRoute);
    const isKnownRoute =
      normRoute === '/' ||
      normRoute === '/verificar' ||
      isHelpRoute ||
      isUuidDetailRoute ||
      isPaymentRoute;

    let seo: RouteSeo =
      normRoute === '/' || normRoute === '/verificar'
        ? seoPack[normRoute]
        : (isHelpRoute
            ? seoPack.help
            : (isPaymentRoute ? seoPack.payment : (isUuidDetailRoute ? seoPack.raffle_detail : seoPack.not_found)));

    if (uuidMatch && uuidMatch[1]) {
      try {
        const raffle = await getPublicRaffleByUuid(uuidMatch[1]);
        if (raffle) {
          const cleanDesc = (raffle.description || seoPack.raffle_detail.description)
            .replace(/\s+/g, ' ')
            .trim()
            .slice(0, 200);
          seo = {
            description: cleanDesc || seoPack.raffle_detail.description,
            image: raffle.main_photo_url || undefined,
            title: `${raffle.name} - Sorteos Capital`,
          };
        }
      } catch {}
    }

    const appBaseUrl = config.appUrl.replace(/\/+$/, '');
    const localizedUrl = `${appBaseUrl}/${lang}${normRoute === '/' ? '' : normRoute}`;
    const ogImageUrl = seo.image || `${appBaseUrl}/logo.svg`;

    html = html.replace(/<html[^>]*>/i, `<html lang="${lang}" data-theme="light">`);

    const cspNonce = String(res.locals.cspNonce || '');
    html = html.replace(/nonce="__CSP_NONCE__"/g, `nonce="${escapeHtml(cspNonce)}"`);

    if (config.turnstile.enabled && !html.includes('challenges.cloudflare.com/turnstile')) {
      html = html.replace(
        '</head>',
        '  <script src="https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit" async defer></script>\n</head>'
      );
    }

    const safeCanonicalUrl = escapeHtml(encodeURI(localizedUrl));
    const safeSeoTitle = escapeHtml(seo.title);
    const safeSeoDesc = escapeHtml(seo.description);
    const safeOgImage = escapeHtml(ogImageUrl);

    html = html.replace(/<title>.*?<\/title>/i, `<title>${safeSeoTitle}</title>`);
    html = html.replace(/<meta\s+name="description"\s+content="[^"]*"/i, `<meta name="description" content="${safeSeoDesc}"`);
    html = html.replace(/<link\s+rel="canonical"\s+href="[^"]*"/i, `<link rel="canonical" href="${safeCanonicalUrl}"`);

    html = html.replace(/<meta\s+property="og:url"\s+content="[^"]*"/i, `<meta property="og:url" content="${safeCanonicalUrl}"`);
    html = html.replace(/<meta\s+property="og:title"\s+content="[^"]*"/i, `<meta property="og:title" content="${safeSeoTitle}"`);
    html = html.replace(/<meta\s+property="og:description"\s+content="[^"]*"/i, `<meta property="og:description" content="${safeSeoDesc}"`);
    html = html.replace(/<meta\s+property="og:site_name"\s+content="[^"]*"/i, '<meta property="og:site_name" content="BoardStack"');
    html = html.replace(/<meta\s+property="og:locale"\s+content="[^"]*"/i, `<meta property="og:locale" content="${lang === 'es' ? 'es_ES' : `${lang}_${lang.toUpperCase()}`}"`);
    html = html.replace(/<meta\s+property="og:image"\s+content="[^"]*"/i, `<meta property="og:image" content="${safeOgImage}"`);

    html = html.replace(/<meta\s+name="twitter:url"\s+content="[^"]*"/i, `<meta name="twitter:url" content="${safeCanonicalUrl}"`);
    html = html.replace(/<meta\s+name="twitter:title"\s+content="[^"]*"/i, `<meta name="twitter:title" content="${safeSeoTitle}"`);
    html = html.replace(/<meta\s+name="twitter:description"\s+content="[^"]*"/i, `<meta name="twitter:description" content="${safeSeoDesc}"`);
    html = html.replace(/<meta\s+name="twitter:image"\s+content="[^"]*"/i, `<meta name="twitter:image" content="${safeOgImage}"`);

    if (!isKnownRoute) {
      html = html.replace(/<meta\s+name="robots"\s+content="[^"]*"/i, `<meta name="robots" content="noindex, nofollow"`);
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
