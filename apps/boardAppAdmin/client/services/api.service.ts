import type {
  AuthStateResponse,
  SessionAccount,
  UserPayload,
  UserPreferences,
} from '../types/auth.types.js';
import { i18n } from '../i18n/i18n.service.js';

declare global {
  interface Window {
    __INITIAL_SESSION__?: {
      accounts?: SessionAccount[];
      user?: UserPayload | null;
    } | null;
  }
}

const SESSION_CACHE_KEY = 'boardstack_admin_cached_session';

function getInitialAuth(): {
  accounts: SessionAccount[];
  user: UserPayload | null;
} {
  if (typeof window === 'undefined') {
    return { accounts: [], user: null };
  }

  if (window.__INITIAL_SESSION__ !== undefined) {
    if (window.__INITIAL_SESSION__ && window.__INITIAL_SESSION__.user) {
      const u = window.__INITIAL_SESSION__.user;
      const a = window.__INITIAL_SESSION__.accounts || [];
      try {
        localStorage.setItem(SESSION_CACHE_KEY, JSON.stringify({ accounts: a, user: u }));
      } catch {}
      return { accounts: a, user: u };
    }
    try {
      localStorage.removeItem(SESSION_CACHE_KEY);
    } catch {}
    return { accounts: [], user: null };
  }

  try {
    const raw = localStorage.getItem(SESSION_CACHE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && parsed.user) {
        return {
          accounts: parsed.accounts || [],
          user: parsed.user,
        };
      }
    }
  } catch {}

  return { accounts: [], user: null };
}

const initialAuth = getInitialAuth();
let currentUser: UserPayload | null = initialAuth.user;
let linkedAccounts: SessionAccount[] = initialAuth.accounts;
let currentPreferences: UserPreferences | null = null;

function getCachedPreferences(): UserPreferences | null {
  return currentPreferences;
}

function setCachedPreferences(prefs: UserPreferences | null): void {
  currentPreferences = prefs;
}

type AuthListener = (user: UserPayload | null, accounts: SessionAccount[]) => void;
const authListeners = new Set<AuthListener>();

function onAuthChange(callback: AuthListener): () => void {
  authListeners.add(callback);
  return () => {
    authListeners.delete(callback);
  };
}

function setAuthState(
  user: UserPayload | null,
  accounts: SessionAccount[]
): void {
  currentUser = user;
  linkedAccounts = accounts;

  if (!user) {
    currentPreferences = null;
  }

  if (typeof window !== 'undefined') {
    if (user) {
      document.documentElement.classList.add('has-user-session');
      document.documentElement.classList.remove('no-user-session');
      try {
        localStorage.setItem(
          SESSION_CACHE_KEY,
          JSON.stringify({ accounts, user })
        );
      } catch {}
    } else {
      document.documentElement.classList.remove('has-user-session');
      document.documentElement.classList.add('no-user-session');
      try {
        localStorage.removeItem(SESSION_CACHE_KEY);
      } catch {}
    }
  }

  for (const listener of authListeners) {
    try {
      listener(currentUser, linkedAccounts);
    } catch (e) {
      console.error('[Auth] Error in listener:', e);
    }
  }
}

async function parseApiResponse<T = any>(res: globalThis.Response): Promise<T> {
  const contentType = res.headers.get('content-type') || '';
  if (contentType.includes('application/json')) {
    try {
      const data = await res.json();
      if (!res.ok && typeof data === 'object' && data !== null) {
        if (data.ok === undefined && data.success === undefined) {
          data.ok = false;
        }
      }
      return data;
    } catch {
      return {
        error: i18n.t('common.parse_error'),
        ok: false,
        status: res.status,
        success: false,
      } as T;
    }
  }

  const text = await res.text();
  return {
    error: res.status >= 400 ? (text.slice(0, 150) || i18n.t('common.request_failed', { status: res.status })) : undefined,
    ok: res.ok,
    status: res.status,
    success: res.ok,
  } as T;
}

async function getApi<T = any>(url: string): Promise<T> {
  const res = await fetch(url, {
    headers: {
      'Content-Type': 'application/json',
    },
    method: 'GET',
  });
  return parseApiResponse<T>(res);
}

async function postApi<T = any>(url: string, body?: any): Promise<T> {
  const res = await fetch(url, {
    body: body ? JSON.stringify(body) : undefined,
    headers: {
      'Content-Type': 'application/json',
    },
    method: 'POST',
  });
  return parseApiResponse<T>(res);
}

async function postFormApi<T = any>(url: string, formData: FormData): Promise<T> {
  const res = await fetch(url, {
    body: formData,
    method: 'POST',
  });
  return parseApiResponse<T>(res);
}

async function patchApi<T = any>(url: string, body?: any): Promise<T> {
  const res = await fetch(url, {
    body: body ? JSON.stringify(body) : undefined,
    headers: {
      'Content-Type': 'application/json',
    },
    method: 'PATCH',
  });
  return parseApiResponse<T>(res);
}

async function deleteApi<T = any>(url: string, body?: any): Promise<T> {
  const res = await fetch(url, {
    body: body ? JSON.stringify(body) : undefined,
    headers: {
      'Content-Type': 'application/json',
    },
    method: 'DELETE',
  });
  return parseApiResponse<T>(res);
}

async function fetchCurrentUser(): Promise<AuthStateResponse> {
  try {
    const data = await getApi<AuthStateResponse>('/api/auth/me');
    currentPreferences = data.user && data.preferences ? data.preferences : null;
    setAuthState(data.user || null, data.accounts || []);
    return data;
  } catch (error) {
    console.error('[Auth] Failed to fetch current user:', error);
    currentPreferences = null;
    setAuthState(null, []);
    return { accounts: [], user: null };
  }
}

async function switchAccountApi(
  userId: number
): Promise<{
  accounts: SessionAccount[];
  error?: string;
  success: boolean;
  user: UserPayload | null;
}> {
  try {
    const data = await postApi('/api/auth/switch-account', { userId });
    if (data.ok && data.user) {
      currentPreferences = null;
      setAuthState(data.user, data.accounts || []);
      return {
        accounts: data.accounts,
        success: true,
        user: data.user,
      };
    }
    return {
      accounts: [],
      error: data.error || i18n.t('auth.switch_account_error'),
      success: false,
      user: null,
    };
  } catch {
    return {
      accounts: [],
      error: i18n.t('common.connection_error'),
      success: false,
      user: null,
    };
  }
}

async function logoutApi(
  userId?: number
): Promise<{
  accounts: SessionAccount[];
  remainingCount: number;
  success: boolean;
  switched: boolean;
  user: UserPayload | null;
}> {
  try {
    const data = await postApi('/api/auth/logout', { userId });
    currentPreferences = null;
    setAuthState(data.user || null, data.accounts || []);
    return {
      accounts: data.accounts || [],
      remainingCount: data.remainingCount || 0,
      success: true,
      switched: Boolean(data.switched),
      user: data.user || null,
    };
  } catch {
    return { accounts: [], remainingCount: 0, success: false, switched: false, user: null };
  }
}

async function logoutAllApi(): Promise<{ success: boolean }> {
  try {
    await postApi('/api/auth/logout-all');
    currentPreferences = null;
    setAuthState(null, []);
    return { success: true };
  } catch {
    return { success: false };
  }
}

export {
  currentUser,
  deleteApi,
  fetchCurrentUser,
  getApi,
  getCachedPreferences,
  linkedAccounts,
  logoutAllApi,
  logoutApi,
  onAuthChange,
  patchApi,
  postApi,
  postFormApi,
  setAuthState,
  setCachedPreferences,
  switchAccountApi
};

export type {
  AuthListener
};
