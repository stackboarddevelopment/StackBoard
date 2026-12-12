import type {
  AdminAccessSummary,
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
      adminContext?: AdminAccessSummary | null;
      user?: UserPayload | null;
    } | null;
  }
}

const SESSION_CACHE_KEY = 'boardstack_admin_cached_session';

function getInitialAuth(): {
  accounts: SessionAccount[];
  adminContext: AdminAccessSummary | null;
  user: UserPayload | null;
} {
  if (typeof window === 'undefined') {
    return { accounts: [], adminContext: null, user: null };
  }

  if (window.__INITIAL_SESSION__ !== undefined) {
    if (window.__INITIAL_SESSION__ && window.__INITIAL_SESSION__.user) {
      const u = window.__INITIAL_SESSION__.user;
      const a = window.__INITIAL_SESSION__.accounts || [];
      const ctx = window.__INITIAL_SESSION__.adminContext || null;
      try {
        localStorage.setItem(SESSION_CACHE_KEY, JSON.stringify({ accounts: a, adminContext: ctx, user: u }));
      } catch {}
      return { accounts: a, adminContext: ctx, user: u };
    }
    try {
      localStorage.removeItem(SESSION_CACHE_KEY);
    } catch {}
    return { accounts: [], adminContext: null, user: null };
  }

  try {
    const raw = localStorage.getItem(SESSION_CACHE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && parsed.user) {
        return {
          accounts: parsed.accounts || [],
          adminContext: parsed.adminContext || null,
          user: parsed.user,
        };
      }
    }
  } catch {}

  return { accounts: [], adminContext: null, user: null };
}

const initialAuth = getInitialAuth();
let currentUser: UserPayload | null = initialAuth.user;
let linkedAccounts: SessionAccount[] = initialAuth.accounts;
let currentAdminContext: AdminAccessSummary | null = initialAuth.adminContext;
let currentPreferences: UserPreferences | null = null;

function getCachedPreferences(): UserPreferences | null {
  return currentPreferences;
}

function setCachedPreferences(prefs: UserPreferences | null): void {
  currentPreferences = prefs;
}

type AuthListener = (user: UserPayload | null, accounts: SessionAccount[], adminContext: AdminAccessSummary | null) => void;
const authListeners = new Set<AuthListener>();

function onAuthChange(callback: AuthListener): () => void {
  authListeners.add(callback);
  return () => {
    authListeners.delete(callback);
  };
}

function setAuthState(
  user: UserPayload | null,
  accounts: SessionAccount[],
  adminContext?: AdminAccessSummary | null
): void {
  currentUser = user;
  linkedAccounts = accounts;
  if (adminContext !== undefined) {
    currentAdminContext = adminContext;
  } else if (!user) {
    currentAdminContext = null;
  }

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
          JSON.stringify({ accounts, adminContext: currentAdminContext, user })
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
      listener(currentUser, linkedAccounts, currentAdminContext);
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
      if (typeof data === 'object' && data !== null) {
        if (!res.ok && data.ok === undefined && data.success === undefined) {
          data.ok = false;
        } else if (res.ok && data.ok === undefined) {
          data.ok = true;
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

async function putApi<T = any>(url: string, body?: any): Promise<T> {
  const res = await fetch(url, {
    body: body ? JSON.stringify(body) : undefined,
    headers: {
      'Content-Type': 'application/json',
    },
    method: 'PUT',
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
    setAuthState(data.user || null, data.accounts || [], data.adminContext || null);
    return data;
  } catch (error) {
    console.error('[Auth] Failed to fetch current user:', error);
    currentPreferences = null;
    setAuthState(null, [], null);
    return { accounts: [], adminContext: null, user: null };
  }
}

async function switchAccountApi(
  userId: number
): Promise<{
  accounts: SessionAccount[];
  adminContext: AdminAccessSummary | null;
  error?: string;
  success: boolean;
  user: UserPayload | null;
}> {
  try {
    const data = await postApi('/api/auth/switch-account', { userId });
    if (data.ok && data.user) {
      currentPreferences = null;
      setAuthState(data.user, data.accounts || [], data.adminContext || null);
      return {
        accounts: data.accounts,
        adminContext: data.adminContext || null,
        success: true,
        user: data.user,
      };
    }
    return {
      accounts: [],
      adminContext: null,
      error: data.error || i18n.t('auth.switch_account_error'),
      success: false,
      user: null,
    };
  } catch {
    return {
      accounts: [],
      adminContext: null,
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
    setAuthState(data.user || null, data.accounts || [], data.user ? currentAdminContext : null);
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
    setAuthState(null, [], null);
    return { success: true };
  } catch {
    return { success: false };
  }
}

export {
  currentAdminContext,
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
  putApi,
  setAuthState,
  setCachedPreferences,
  switchAccountApi
};

export type {
  AuthListener
};
