import type {
  AdminProfile,
  AgeCategory,
  AuthStatusResponse,
  AuthSuccessResponse,
  Customer,
  CustomerFormPayload,
  CustomerStats,
} from '../types';

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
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

export function setupAdminAccount(payload: {
  name: string;
  email: string;
  password: string;
}): Promise<AuthSuccessResponse> {
  return requestJson<AuthSuccessResponse>('/api/auth/setup', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function loginAdmin(payload: {
  email: string;
  password: string;
}): Promise<AuthSuccessResponse> {
  return requestJson<AuthSuccessResponse>('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function fetchCurrentAdmin(token: string): Promise<{ admin: AdminProfile }> {
  return requestJson<{ admin: AdminProfile }>('/api/auth/me', {}, token);
}

export function logoutAdmin(token: string): Promise<{ ok: boolean }> {
  return requestJson<{ ok: boolean }>('/api/auth/logout', { method: 'POST' }, token);
}

export function fetchCustomers(
  token: string,
  params: { search?: string; ageCategory?: 'all' | AgeCategory } = {}
): Promise<{ customers: Customer[]; stats: CustomerStats }> {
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

export function createCustomer(
  token: string,
  payload: CustomerFormPayload
): Promise<{ customer: Customer; stats: CustomerStats }> {
  return requestJson<{ customer: Customer; stats: CustomerStats }>(
    '/api/customers',
    {
      method: 'POST',
      body: JSON.stringify(payload),
    },
    token
  );
}

export function updateCustomer(
  token: string,
  id: number,
  payload: CustomerFormPayload
): Promise<{ customer: Customer; stats: CustomerStats }> {
  return requestJson<{ customer: Customer; stats: CustomerStats }>(
    `/api/customers/${id}`,
    {
      method: 'PUT',
      body: JSON.stringify(payload),
    },
    token
  );
}

export function deleteCustomer(
  token: string,
  id: number
): Promise<{ deleted: boolean; id: number; stats: CustomerStats }> {
  return requestJson<{ deleted: boolean; id: number; stats: CustomerStats }>(
    `/api/customers/${id}`,
    {
      method: 'DELETE',
    },
    token
  );
}
