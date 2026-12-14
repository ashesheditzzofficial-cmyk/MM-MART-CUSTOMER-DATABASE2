import type {
  AdminProfile,
  AgeCategory,
  AuthStatusResponse,
  AuthSuccessResponse,
  Customer,
  CustomerFormPayload,
  CustomerStats,
} from '../types';
import {
  localCreateCustomer,
  localDeleteCustomer,
  localFetchAuthStatus,
  localFetchCustomers,
  localLoginAdmin,
  localLogoutAdmin,
  localSetupAdmin,
  localUpdateCustomer,
} from './localDb';

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

let backendMode: 'unknown' | 'server' | 'static' = 'unknown';

async function detectBackendMode(): Promise<'server' | 'static'> {
  if (backendMode !== 'unknown') return backendMode;

  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), 3000);
  try {
    const res = await fetch('/api/health', { signal: controller.signal });
    const ct = res.headers.get('content-type') ?? '';
    if (res.ok && ct.includes('application/json')) {
      const json = await res.json().catch(() => null);
      if (json && json.ok === true) {
        backendMode = 'server';
        return 'server';
      }
    }
  } catch {
    // Fall through to static IndexedDB mode when backend API is absent (e.g. GitHub Pages)
  } finally {
    window.clearTimeout(timeout);
  }

  backendMode = 'static';
  return 'static';
}

export function isStaticHostMode(): boolean {
  return backendMode === 'static';
}

async function requestJson<T>(
  url: string,
  options: RequestInit = {},
  token?: string | null
): Promise<T> {
  const headers = new Headers(options.headers);
  if (options.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }

  const res = await fetch(url, {
    ...options,
    headers,
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const message =
      typeof data?.error === 'string' && data.error.length > 0
        ? data.error
        : `Request failed (${res.status})`;
    throw new ApiError(message, res.status);
  }
  return data as T;
}

export async function fetchAuthStatus(): Promise<AuthStatusResponse> {
  const mode = await detectBackendMode();
  if (mode === 'static') {
    return localFetchAuthStatus();
  }
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), 8000);
  try {
    return await requestJson<AuthStatusResponse>('/api/auth/status', {
      signal: controller.signal,
    });
  } finally {
    window.clearTimeout(timeout);
  }
}

export async function setupAdminAccount(payload: {
  name: string;
  email: string;
  password: string;
}): Promise<AuthSuccessResponse> {
  const mode = await detectBackendMode();
  if (mode === 'static') {
    return localSetupAdmin(payload);
  }
  return requestJson<AuthSuccessResponse>('/api/auth/setup', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function loginAdmin(payload: {
  email: string;
  password: string;
}): Promise<AuthSuccessResponse> {
  const mode = await detectBackendMode();
  if (mode === 'static') {
    return localLoginAdmin(payload);
  }
  return requestJson<AuthSuccessResponse>('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function fetchCurrentAdmin(token: string): Promise<{ admin: AdminProfile }> {
  return requestJson<{ admin: AdminProfile }>('/api/auth/me', {}, token);
}

export async function logoutAdmin(token: string): Promise<{ ok: boolean }> {
  if ((await detectBackendMode()) === 'static') {
    localLogoutAdmin();
    return { ok: true };
  }
  return requestJson<{ ok: boolean }>('/api/auth/logout', { method: 'POST' }, token);
}

export async function fetchCustomers(
  token: string,
  params: { search?: string; ageCategory?: 'all' | AgeCategory } = {}
): Promise<{ customers: Customer[]; stats: CustomerStats }> {
  if ((await detectBackendMode()) === 'static') {
    return localFetchCustomers(token, params);
  }
  const query = new URLSearchParams();
  if (params.search && params.search.trim().length > 0) {
    query.set('search', params.search.trim());
  }
  if (params.ageCategory && params.ageCategory !== 'all') {
    query.set('ageCategory', params.ageCategory);
  }
  const qs = query.toString();
  return requestJson<{ customers: Customer[]; stats: CustomerStats }>(
    `/api/customers${qs ? `?${qs}` : ''}`,
    {},
    token
  );
}

export async function createCustomer(
  token: string,
  payload: CustomerFormPayload
): Promise<{ customer: Customer; stats: CustomerStats }> {
  if ((await detectBackendMode()) === 'static') {
    return localCreateCustomer(token, payload);
  }
  return requestJson<{ customer: Customer; stats: CustomerStats }>(
    '/api/customers',
    {
      method: 'POST',
      body: JSON.stringify(payload),
    },
    token
  );
}

export async function updateCustomer(
  token: string,
  id: number,
  payload: CustomerFormPayload
): Promise<{ customer: Customer; stats: CustomerStats }> {
  if ((await detectBackendMode()) === 'static') {
    return localUpdateCustomer(token, id, payload);
  }
  return requestJson<{ customer: Customer; stats: CustomerStats }>(
    `/api/customers/${id}`,
    {
      method: 'PUT',
      body: JSON.stringify(payload),
    },
    token
  );
}

export async function deleteCustomer(
  token: string,
  id: number
): Promise<{ deleted: boolean; id: number; stats: CustomerStats }> {
  if ((await detectBackendMode()) === 'static') {
    return localDeleteCustomer(token, id);
  }
  return requestJson<{ deleted: boolean; id: number; stats: CustomerStats }>(
    `/api/customers/${id}`,
    {
      method: 'DELETE',
    },
    token
  );
}
