import type { Request } from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const currentDir = path.dirname(fileURLToPath(import.meta.url));
const appRoot = path.resolve(currentDir, '../../..');

const DEFAULT_SERVER_LANG = 'es';
const FALLBACK_MAIL_LANG = 'en';

const SUPPORTED_LANGUAGES = new Set<string>([
  'ar', 'ca', 'cs', 'da', 'de', 'el', 'en', 'es', 'eu', 'fi', 'fr', 'gl',
  'hi', 'id', 'it', 'ja', 'ko', 'nl', 'pl', 'pt', 'ru', 'sv', 'tr', 'uk', 'zh',
]);

const LOCALE_BCP47_MAP: Record<string, string> = {
  ar: 'ar-SA',
  ca: 'ca-ES',
  cs: 'cs-CZ',
  da: 'da-DK',
  de: 'de-DE',
  el: 'el-GR',
  en: 'en-US',
  es: 'es-ES',
  eu: 'eu-ES',
  fi: 'fi-FI',
  fr: 'fr-FR',
  gl: 'gl-ES',
  hi: 'hi-IN',
  id: 'id-ID',
  it: 'it-IT',
  ja: 'ja-JP',
  ko: 'ko-KR',
  nl: 'nl-NL',
  pl: 'pl-PL',
  pt: 'pt-BR',
  ru: 'ru-RU',
  sv: 'sv-SE',
  tr: 'tr-TR',
  uk: 'uk-UA',
  zh: 'zh-CN',
};

const localeDictCache = new Map<string, Record<string, any> | null>();

function normalizeSupportedLanguage(raw?: string | null, fallback = DEFAULT_SERVER_LANG): string {
  const safeFallback = fallback === ''
    ? ''
    : (SUPPORTED_LANGUAGES.has(fallback) ? fallback : DEFAULT_SERVER_LANG);
  if (typeof raw !== 'string') {
    return safeFallback;
  }
  const clean = raw.trim().toLowerCase();
  if (!clean) {
    return safeFallback;
  }
  if (SUPPORTED_LANGUAGES.has(clean)) {
    return clean;
  }
  const prefix = clean.split(/[-_]/)[0]?.slice(0, 2);
  if (prefix && SUPPORTED_LANGUAGES.has(prefix)) {
    return prefix;
  }
  return safeFallback;
}

function resolveRequestLanguage(req: Request, fallback = DEFAULT_SERVER_LANG): string {
  const rawHeader = req.headers['x-app-language'];
  const headerLang = Array.isArray(rawHeader) ? rawHeader[0] : rawHeader;
  if (typeof headerLang === 'string' && headerLang.trim()) {
    const normalized = normalizeSupportedLanguage(headerLang, '');
    if (normalized) {
      return normalized;
    }
  }

  const cookieLang = typeof req.cookies?.app_language === 'string' ? req.cookies.app_language : '';
  if (cookieLang.trim()) {
    const normalized = normalizeSupportedLanguage(cookieLang, '');
    if (normalized) {
      return normalized;
    }
  }

  const acceptLang = req.headers['accept-language'];
  if (typeof acceptLang === 'string' && acceptLang.trim()) {
    const preferred = acceptLang
      .split(',')
      .map((part) => {
        const [codePart, qPart] = part.trim().split(';q=');
        const parsedQ = qPart ? parseFloat(qPart) : 1.0;
        return {
          code: (codePart || '').trim().split(/[-_]/)[0]?.slice(0, 2).toLowerCase() || '',
          q: Number.isFinite(parsedQ) ? parsedQ : 0,
        };
      })
      .sort((a, b) => b.q - a.q);

    for (const item of preferred) {
      if (item.code && SUPPORTED_LANGUAGES.has(item.code)) {
        return item.code;
      }
    }
  }

  return normalizeSupportedLanguage(fallback, DEFAULT_SERVER_LANG);
}

function localizeServerPath(cleanPath: string, lang: string): string {
  const safeLang = normalizeSupportedLanguage(lang, DEFAULT_SERVER_LANG);
  const norm = (cleanPath || '/').replace(/\/+$/, '') || '/';
  if (norm === '/') {
    return `/${safeLang}`;
  }
  return `/${safeLang}${norm.startsWith('/') ? norm : `/${norm}`}`;
}

function getBcp47Locale(lang: string): string {
  const safeLang = normalizeSupportedLanguage(lang, FALLBACK_MAIL_LANG);
  return LOCALE_BCP47_MAP[safeLang] || 'en-US';
}

function isRtlLanguage(lang: string): boolean {
  return normalizeSupportedLanguage(lang, DEFAULT_SERVER_LANG) === 'ar';
}

function getServerLocaleDict(lang: string): Record<string, any> | null {
  const safeLang = normalizeSupportedLanguage(lang, DEFAULT_SERVER_LANG);
  if (localeDictCache.has(safeLang)) {
    return localeDictCache.get(safeLang) || null;
  }

  const distLocalePath = path.resolve(appRoot, 'dist/locales', `${safeLang}.json`);
  const srcLocalePath = path.resolve(appRoot, 'client/i18n/locales', `${safeLang}.json`);
  const targetPath = fs.existsSync(distLocalePath)
    ? distLocalePath
    : (fs.existsSync(srcLocalePath) ? srcLocalePath : null);

  if (targetPath) {
    try {
      const parsed = JSON.parse(fs.readFileSync(targetPath, 'utf-8')) as Record<string, any>;
      localeDictCache.set(safeLang, parsed);
      return parsed;
    } catch {}
  }

  localeDictCache.set(safeLang, null);
  return null;
}

function getMailTemplate(lang: string, key: string): string {
  const safeLang = normalizeSupportedLanguage(lang, FALLBACK_MAIL_LANG);
  const primaryDict = getServerLocaleDict(safeLang);
  const primaryVal = primaryDict?.mail?.[key];
  if (typeof primaryVal === 'string') {
    return primaryVal;
  }

  const enDict = safeLang !== FALLBACK_MAIL_LANG ? getServerLocaleDict(FALLBACK_MAIL_LANG) : null;
  const enVal = enDict?.mail?.[key];
  if (typeof enVal === 'string') {
    return enVal;
  }

  const defaultDict = safeLang !== DEFAULT_SERVER_LANG ? getServerLocaleDict(DEFAULT_SERVER_LANG) : null;
  const defaultVal = defaultDict?.mail?.[key];
  if (typeof defaultVal === 'string') {
    return defaultVal;
  }

  return key;
}

function interpolateTemplate(template: string, params?: Record<string, string | number>): string {
  if (!params) {
    return template;
  }
  return template.replace(/\{([a-zA-Z0-9_]+)\}/g, (match, token: string) => {
    if (Object.prototype.hasOwnProperty.call(params, token) && params[token] !== undefined && params[token] !== null) {
      return String(params[token]);
    }
    return match;
  });
}

export {
  getBcp47Locale,
  getMailTemplate,
  getServerLocaleDict,
  interpolateTemplate,
  isRtlLanguage,
  localizeServerPath,
  normalizeSupportedLanguage,
  resolveRequestLanguage,
};
