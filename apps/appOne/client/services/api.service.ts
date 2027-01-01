import { i18n } from '../i18n/i18n.service.js';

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
        error: i18n.t('common.error'),
        ok: false,
        status: res.status,
        success: false,
      } as T;
    }
  }

  const text = await res.text();
  return {
    error: res.status >= 400 ? (text.slice(0, 150) || i18n.t('common.error')) : undefined,
    ok: res.ok,
    status: res.status,
    success: res.ok,
  } as T;
}

async function getApi<T = any>(url: string): Promise<T> {
  const res = await fetch(url, {
    headers: {
      'Content-Type': 'application/json',
      'X-App-Language': i18n.getLanguage(),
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
      'X-App-Language': i18n.getLanguage(),
    },
    method: 'POST',
  });
  return parseApiResponse<T>(res);
}

async function patchApi<T = any>(url: string, body?: any): Promise<T> {
  const res = await fetch(url, {
    body: body ? JSON.stringify(body) : undefined,
    headers: {
      'Content-Type': 'application/json',
      'X-App-Language': i18n.getLanguage(),
    },
    method: 'PATCH',
  });
  return parseApiResponse<T>(res);
}

async function postFormApi<T = any>(url: string, formData: FormData): Promise<T> {
  const res = await fetch(url, {
    body: formData,
    headers: {
      'X-App-Language': i18n.getLanguage(),
    },
    method: 'POST',
  });
  return parseApiResponse<T>(res);
}

async function deleteApi<T = any>(url: string, body?: any): Promise<T> {
  const res = await fetch(url, {
    body: body ? JSON.stringify(body) : undefined,
    headers: {
      'Content-Type': 'application/json',
      'X-App-Language': i18n.getLanguage(),
    },
    method: 'DELETE',
  });
  return parseApiResponse<T>(res);
}

export {
  deleteApi,
  getApi,
  patchApi,
  postApi,
  postFormApi
};
