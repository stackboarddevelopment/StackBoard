import en from './locales/en.json';

type TranslationKey = string;
type TranslationSchema = typeof en;

const ADMIN_UI_LANG = 'en';

const LOCALES: Record<string, TranslationSchema> = {
  en,
};

const SUPPORTED_LANG_CODES = [ADMIN_UI_LANG];
const KNOWN_URL_LANG_CODES = new Set([
  'es', 'en', 'de', 'fr', 'it', 'pt', 'ca', 'gl', 'eu', 'nl', 'pl',
  'ru', 'ja', 'zh', 'ko', 'ar', 'hi', 'tr', 'sv', 'da', 'fi', 'cs', 'el', 'id', 'uk',
]);

class I18nService {
  private currentLang: string = ADMIN_UI_LANG;
  private listeners: Array<(lang: string) => void> = [];
  private initialized = false;

  public init(): void {
    if (this.initialized) return;
    this.initialized = true;
    this.currentLang = ADMIN_UI_LANG;

    if (typeof document !== 'undefined') {
      document.documentElement.lang = this.currentLang;
    }
  }

  public getLanguage(): string {
    return this.currentLang;
  }

  public getSupportedLanguages(): string[] {
    return SUPPORTED_LANG_CODES;
  }

  public setLanguage(_lang: string, syncUrl = true): void {
    this.currentLang = ADMIN_UI_LANG;

    if (typeof document !== 'undefined') {
      document.documentElement.lang = ADMIN_UI_LANG;
    }

    if (syncUrl && typeof window !== 'undefined') {
      const currentPath = window.location.pathname;
      const { cleanPath } = this.stripLanguage(currentPath);
      const newPath = this.localizePath(cleanPath, ADMIN_UI_LANG);
      const fullTarget = window.location.search ? `${newPath}${window.location.search}` : newPath;
      if (fullTarget !== currentPath + window.location.search) {
        window.history.pushState({}, '', fullTarget);
      }
    }
  }

  public onLanguageChange(callback: (lang: string) => void): () => void {
    this.listeners.push(callback);
    return () => {
      this.listeners = this.listeners.filter((l) => l !== callback);
    };
  }

  public t(key: string, params?: Record<string, string | number>): string {
    if (!key || typeof key !== 'string') return '';
    const dict = LOCALES[ADMIN_UI_LANG];
    if (!dict) {
      return key;
    }

    const parts = key.split('.');
    let val: any = dict;
    for (const part of parts) {
      if (val && typeof val === 'object' && part in val) {
        val = val[part];
      } else {
        val = undefined;
        break;
      }
    }

    if (typeof val !== 'string') {
      return key;
    }

    if (params) {
      let result = val;
      for (const [paramKey, paramVal] of Object.entries(params)) {
        result = result.replace(new RegExp(`\\{${paramKey}\\}`, 'g'), String(paramVal));
      }
      return result;
    }

    return val;
  }

  public getLangFromPath(pathname: string): string | null {
    const clean = (pathname || '/').replace(/^\/+/, '');
    const segments = clean.split('/');
    if (segments.length > 0 && segments[0]) {
      const candidate = segments[0].toLowerCase();
      if (KNOWN_URL_LANG_CODES.has(candidate)) {
        return candidate;
      }
    }
    return null;
  }

  public stripLanguage(path: string): { lang: string; cleanPath: string } {
    const raw = path || '/';
    const hasLeadingSlash = raw.startsWith('/');
    const clean = raw.replace(/^\/+/, '');
    const segments = clean.split('/');

    if (segments.length > 0 && segments[0]) {
      const candidate = segments[0].toLowerCase();
      if (KNOWN_URL_LANG_CODES.has(candidate)) {
        const remaining = segments.slice(1).join('/');
        return {
          lang: ADMIN_UI_LANG,
          cleanPath: remaining ? (hasLeadingSlash ? `/${remaining}` : remaining) : '/',
        };
      }
    }

    return {
      lang: ADMIN_UI_LANG,
      cleanPath: raw || '/',
    };
  }

  public localizePath(cleanPath: string, _lang = ADMIN_UI_LANG): string {
    const norm = (cleanPath || '/').replace(/\/+$/, '') || '/';
    return norm.startsWith('/') ? norm : `/${norm}`;
  }

  public translateDocument(root: HTMLElement = document.body): void {
    if (!root) return;

    root.querySelectorAll<HTMLElement>('[data-i18n]').forEach((el) => {
      const key = el.getAttribute('data-i18n');
      if (key) {
        el.textContent = this.t(key);
      }
    });

    root.querySelectorAll<HTMLInputElement>('[data-i18n-placeholder]').forEach((el) => {
      const key = el.getAttribute('data-i18n-placeholder');
      if (key) {
        el.placeholder = this.t(key);
      }
    });

    root.querySelectorAll<HTMLElement>('[data-i18n-title]').forEach((el) => {
      const key = el.getAttribute('data-i18n-title');
      if (key) {
        el.title = this.t(key);
      }
    });

    root.querySelectorAll<HTMLElement>('[data-i18n-tooltip]').forEach((el) => {
      const key = el.getAttribute('data-i18n-tooltip');
      if (key) {
        const text = this.t(key);
        el.setAttribute('data-tooltip', text);
        el.setAttribute('aria-label', text);
      }
    });

    root.querySelectorAll<HTMLElement>('[data-i18n-aria-label]').forEach((el) => {
      const key = el.getAttribute('data-i18n-aria-label');
      if (key) {
        el.setAttribute('aria-label', this.t(key));
      }
    });
  }
}

const i18n = new I18nService();
const t = (key: string, params?: Record<string, string | number>) => i18n.t(key, params);

export {
  I18nService,
  i18n,
  t
};

export type {
  TranslationKey,
  TranslationSchema
};
