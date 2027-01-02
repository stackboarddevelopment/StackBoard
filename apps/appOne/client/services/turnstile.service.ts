import { getApi } from './api.service.js';

interface PublicConfigResponse {
  ok?: boolean;
  turnstile_enabled?: boolean;
  turnstile_site_key?: string;
}

interface TurnstileWidgetHandle {
  destroy: () => void;
  getToken: () => string;
  isEnabled: () => boolean;
  reset: () => void;
}

declare global {
  interface Window {
    turnstile?: {
      remove?: (widgetId: string) => void;
      render: (
        container: HTMLElement,
        options: {
          callback?: (token: string) => void;
          'error-callback'?: () => void;
          'expired-callback'?: () => void;
          sitekey: string;
          theme?: 'auto' | 'dark' | 'light';
        }
      ) => string;
      reset?: (widgetId: string) => void;
    };
  }
}

let cachedConfig: { enabled: boolean; siteKey: string } | null = null;
let configPromise: Promise<{ enabled: boolean; siteKey: string }> | null = null;

async function getTurnstileConfig(): Promise<{ enabled: boolean; siteKey: string }> {
  if (cachedConfig) return cachedConfig;
  if (!configPromise) {
    configPromise = getApi<PublicConfigResponse>('/api/config/public')
      .then((res) => {
        cachedConfig = {
          enabled: Boolean(res.ok && res.turnstile_enabled && res.turnstile_site_key),
          siteKey: res.turnstile_site_key || '',
        };
        return cachedConfig;
      })
      .catch(() => ({ enabled: false, siteKey: '' }));
  }
  return configPromise;
}

async function mountTurnstileWidget(container: HTMLElement | null): Promise<TurnstileWidgetHandle> {
  const noopHandle: TurnstileWidgetHandle = {
    destroy: () => {},
    getToken: () => '',
    isEnabled: () => false,
    reset: () => {},
  };

  if (!container) return noopHandle;
  const cfg = await getTurnstileConfig();
  if (!cfg.enabled || !cfg.siteKey) {
    container.classList.add('is-hidden');
    return noopHandle;
  }

  container.classList.remove('is-hidden');
  let currentToken = '';
  let widgetId: string | null = null;

  const tryRender = (): boolean => {
    if (!window.turnstile || typeof window.turnstile.render !== 'function') {
      return false;
    }
    if (!container.isConnected) return true;
    widgetId = window.turnstile.render(container, {
      callback: (token: string) => {
        currentToken = token || '';
      },
      'error-callback': () => {
        currentToken = '';
      },
      'expired-callback': () => {
        currentToken = '';
      },
      sitekey: cfg.siteKey,
      theme: 'light',
    });
    return true;
  };

  let pollTimer: number | null = null;
  if (!tryRender()) {
    let attempts = 0;
    pollTimer = window.setInterval(() => {
      attempts++;
      if (tryRender() || attempts >= 40) {
        if (pollTimer !== null) {
          window.clearInterval(pollTimer);
          pollTimer = null;
        }
      }
    }, 250);
  }

  return {
    destroy: () => {
      if (pollTimer !== null) {
        window.clearInterval(pollTimer);
        pollTimer = null;
      }
      if (widgetId && window.turnstile?.remove) {
        try {
          window.turnstile.remove(widgetId);
        } catch {}
      }
      widgetId = null;
      currentToken = '';
    },
    getToken: () => currentToken,
    isEnabled: () => true,
    reset: () => {
      currentToken = '';
      if (widgetId && window.turnstile?.reset) {
        try {
          window.turnstile.reset(widgetId);
        } catch {}
      }
    },
  };
}

export {
  getTurnstileConfig,
  mountTurnstileWidget
};

export type {
  TurnstileWidgetHandle
};
