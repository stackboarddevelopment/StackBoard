import type { AuthStateResponse, SessionAccount, UserPayload, UserPreferences } from '../types/auth.types.js';
import { i18n } from '../i18n/i18n.service.js';

declare global {
  interface Window {
    __INITIAL_SESSION__?: {
      accounts?: SessionAccount[];
      preferences?: UserPreferences | null;
      user?: UserPayload | null;
    } | null;
  }
}

function getInitialUser(): {
  accounts: SessionAccount[];
  preferences: UserPreferences | null;
  user: UserPayload | null;
} {
  if (typeof window === 'undefined') {
    return { accounts: [], preferences: null, user: null };
  }

  if (window.__INITIAL_SESSION__ !== undefined) {
    if (window.__INITIAL_SESSION__ && window.__INITIAL_SESSION__.user) {
      const u = window.__INITIAL_SESSION__.user;
      const a = window.__INITIAL_SESSION__.accounts || [];
      const p = window.__INITIAL_SESSION__.preferences || null;
      try {
        localStorage.setItem('spriteboard_cached_session', JSON.stringify({ accounts: a, user: u }));
      } catch {}
      return { accounts: a, preferences: p, user: u };
    }
    try {
      localStorage.removeItem('spriteboard_cached_session');
    } catch {}
    return { accounts: [], preferences: null, user: null };
  }

  try {
    const raw = localStorage.getItem('spriteboard_cached_session');
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && parsed.user) {
        return { accounts: parsed.accounts || [], preferences: null, user: parsed.user };
      }
    }
  } catch {}

  return { accounts: [], preferences: null, user: null };
}

const initialAuth = getInitialUser();
let currentPreferences: UserPreferences | null = initialAuth.preferences;
let currentUser: UserPayload | null = initialAuth.user;
let linkedAccounts: SessionAccount[] = initialAuth.accounts;
const inFlightGetMap = new Map<string, Promise<any>>();
const clientResponseCache = new Map<string, { data: any; expiresAt: number }>();

function invalidateClientApiCache(prefix?: string): void {
  if (!prefix) {
    clientResponseCache.clear();
    return;
  }
  for (const key of clientResponseCache.keys()) {
    if (key.startsWith(prefix)) {
      clientResponseCache.delete(key);
    }
  }
}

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

function setAuthState(user: UserPayload | null, accounts: SessionAccount[]): void {
  currentUser = user;
  linkedAccounts = accounts;
  if (typeof window !== 'undefined') {
    if (user) {
      document.documentElement.classList.add('has-user-session');
      document.documentElement.classList.remove('no-user-session');
      try {
        localStorage.setItem('spriteboard_cached_session', JSON.stringify({ accounts, user }));
      } catch {}
    } else {
      document.documentElement.classList.remove('has-user-session');
      document.documentElement.classList.add('no-user-session');
      try {
        localStorage.removeItem('spriteboard_cached_session');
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

async function postApi<T = any>(url: string, body?: any): Promise<T> {
  invalidateClientApiCache();
  const res = await fetch(url, {
    body: body ? JSON.stringify(body) : undefined,
    headers: {
      'Content-Type': 'application/json',
      'X-App-Language': i18n.getLanguage(),
    },
    method: 'POST',
  });
  return parseApiResponse<T>(res);
}

async function getApi<T = any>(url: string): Promise<T> {
  const existing = inFlightGetMap.get(url);
  if (existing) {
    return existing as Promise<T>;
  }

  const request = (async () => {
    const res = await fetch(url, {
      headers: {
        'Content-Type': 'application/json',
      },
      method: 'GET',
    });
    return parseApiResponse<T>(res);
  })();

  inFlightGetMap.set(url, request);
  try {
    return await request;
  } finally {
    inFlightGetMap.delete(url);
  }
}

async function getCachedApi<T = any>(url: string, ttlMs = 30000): Promise<T> {
  const now = Date.now();
  const cached = clientResponseCache.get(url);
  if (cached && cached.expiresAt > now) {
    return cached.data as T;
  }

  const data = await getApi<T>(url);
  if (data && typeof data === 'object' && (data as any).ok !== false) {
    clientResponseCache.set(url, {
      data,
      expiresAt: Date.now() + Math.max(1000, ttlMs),
    });
  }
  return data;
}

async function postFormApi<T = any>(url: string, formData: FormData): Promise<T> {
  invalidateClientApiCache();
  const res = await fetch(url, {
    body: formData,
    method: 'POST',
  });
  return parseApiResponse<T>(res);
}

async function deleteApi<T = any>(url: string, body?: any): Promise<T> {
  invalidateClientApiCache();
  const res = await fetch(url, {
    body: body ? JSON.stringify(body) : undefined,
    headers: {
      'Content-Type': 'application/json',
    },
    method: 'DELETE',
  });
  return parseApiResponse<T>(res);
}

async function patchApi<T = any>(url: string, body?: any): Promise<T> {
  invalidateClientApiCache();
  const res = await fetch(url, {
    body: body !== undefined ? JSON.stringify(body) : undefined,
    headers: {
      'Content-Type': 'application/json',
    },
    method: 'PATCH',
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

async function switchAccountApi(userId: number): Promise<{ accounts: SessionAccount[]; error?: string; success: boolean; user: UserPayload | null }> {
  try {
    const data = await postApi('/api/auth/switch-account', { userId });
    if (data.ok && data.user) {
      currentPreferences = null;
      setAuthState(data.user, data.accounts || []);
      return { accounts: data.accounts, success: true, user: data.user };
    }
    return { accounts: [], error: data.error || i18n.t('auth.switch_account_error'), success: false, user: null };
  } catch (error) {
    return { accounts: [], error: i18n.t('common.connection_error'), success: false, user: null };
  }
}

async function logoutApi(userId?: number): Promise<{ accounts: SessionAccount[]; remainingCount: number; success: boolean; switched: boolean; user: UserPayload | null }> {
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
  } catch (error) {
    return { accounts: [], remainingCount: 0, success: false, switched: false, user: null };
  }
}

async function logoutAllApi(): Promise<{ success: boolean }> {
  try {
    await postApi('/api/auth/logout-all');
    currentPreferences = null;
    setAuthState(null, []);
    return { success: true };
  } catch (error) {
    return { success: false };
  }
}

async function createSubscriptionIntentApi(
  billingType: 'one_time' | 'recurring',
  billingPeriod: '1_month' | '6_months' | '12_months' | 'monthly' | 'yearly',
  planId: 'pro' = 'pro'
): Promise<{ amount?: number; clientSecret?: string; error?: string; ok?: boolean; paymentIntentId?: string; publishableKey?: string; success: boolean }> {
  try {
    const data = await postApi('/api/subscription/create-intent', {
      billingPeriod,
      billingType,
      planId,
    });
    return {
      ...data,
      success: Boolean(data.success ?? data.ok),
    };
  } catch (err: any) {
    return { error: err.message || i18n.t('checkout.gateway_error'), success: false };
  }
}

async function confirmSubscriptionPaymentApi(
  paymentIntentId: string
): Promise<{ error?: string; ok?: boolean; periodEnd?: string; status?: string; success: boolean; tier?: string }> {
  try {
    const data = await postApi('/api/subscription/confirm', {
      paymentIntentId,
    });
    return {
      ...data,
      success: Boolean(data.success ?? data.ok),
    };
  } catch (err: any) {
    return { error: err.message || i18n.t('checkout.confirm_error'), success: false };
  }
}

async function confirmSupportDonationApi(
  paymentIntentId: string
): Promise<{ amountCents?: number; currency?: string; error?: string; ok?: boolean; paymentIntentId?: string; status?: 'completed' | 'processing'; success: boolean }> {
  try {
    const data = await postApi('/api/support/confirm', {
      paymentIntentId,
    });
    return {
      ...data,
      success: Boolean(data.success ?? data.ok),
    };
  } catch (err: any) {
    return { error: err.message || i18n.t('support.confirm_error'), success: false };
  }
}

async function createSupportDonationIntentApi(
  amountCents: number
): Promise<{ amountCents?: number; clientSecret?: string; currency?: string; error?: string; ok?: boolean; paymentIntentId?: string; publishableKey?: string; success: boolean }> {
  try {
    const data = await postApi('/api/support/create-intent', {
      amountCents,
    });
    return {
      ...data,
      success: Boolean(data.success ?? data.ok),
    };
  } catch (err: any) {
    return { error: err.message || i18n.t('support.init_error'), success: false };
  }
}

async function getSubscriptionStatusApi(): Promise<{ billing_period?: string; billing_type?: string; is_active: boolean; period_end?: string | null; status: string; tier: string }> {
  try {
    const data = await getApi('/api/subscription/status');
    return data.subscription || { is_active: false, status: 'inactive', tier: 'free' };
  } catch {
    return { is_active: false, status: 'inactive', tier: 'free' };
  }
}

export {
  confirmSubscriptionPaymentApi,
  confirmSupportDonationApi,
  createSubscriptionIntentApi,
  createSupportDonationIntentApi,
  currentUser,
  deleteApi,
  fetchCurrentUser,
  getApi,
  getCachedApi,
  getCachedPreferences,
  getSubscriptionStatusApi,
  invalidateClientApiCache,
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