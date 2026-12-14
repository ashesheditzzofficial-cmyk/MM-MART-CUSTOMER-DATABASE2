import type {
  ActivityLogEntry,
  AdminProfile,
  AuthStatusResponse,
  AuthSuccessResponse,
  CampaignMediaItem,
  CampaignRecipient,
  CampaignRecipientStatus,
  ConsentStatus,
  Customer,
  CustomerFilterMode,
  CustomerFormPayload,
  CustomerStats,
  MarketingCampaign,
  MarketingDashboardSummary,
  SuppressionEntry,
  WhatsAppMarketingSettings,
  WhatsAppProviderMode,
} from '../types';
import {
  localCompleteCampaign,
  localCreateCustomer,
  localCreateCustomersBatch,
  localCreateMarketingCampaign,
  localDeleteCustomer,
  localFetchAuthStatus,
  localFetchCampaignDetail,
  localFetchCampaignMediaBlob,
  localFetchCustomers,
  localFetchMarketingDashboard,
  localLoginAdmin,
  localLogoutAdmin,
  localSaveMarketingSettings,
  localSetupAdmin,
  localUpdateCampaignRecipient,
  localUpdateCustomer,
  localUpdateCustomerPreferences,
  localUploadCampaignMedia,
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
  params: { search?: string; filter?: CustomerFilterMode } = {}
): Promise<{ customers: Customer[]; stats: CustomerStats }> {
  if ((await detectBackendMode()) === 'static') {
    return localFetchCustomers(token, params);
  }
  const query = new URLSearchParams();
  if (params.search && params.search.trim().length > 0) {
    query.set('search', params.search.trim());
  }
  if (params.filter && params.filter !== 'all') {
    query.set('filter', params.filter);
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

export async function createCustomersBatch(
  token: string,
  customers: CustomerFormPayload[]
): Promise<{ created: Customer[]; stats: CustomerStats }> {
  if ((await detectBackendMode()) === 'static') {
    return localCreateCustomersBatch(token, customers);
  }
  return requestJson<{ created: Customer[]; stats: CustomerStats }>(
    '/api/customers/batch',
    {
      method: 'POST',
      body: JSON.stringify({ customers }),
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

export async function updateCustomerPreferences(
  token: string,
  id: number,
  payload: {
    whatsappConsent?: ConsentStatus;
    reason?: string;
  }
): Promise<{ customer: Customer; stats: CustomerStats }> {
  if ((await detectBackendMode()) === 'static') {
    return localUpdateCustomerPreferences(token, id, payload);
  }
  return requestJson<{ customer: Customer; stats: CustomerStats }>(
    `/api/customers/${id}/preferences`,
    {
      method: 'POST',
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

// WhatsApp Business Marketing APIs
export async function fetchMarketingDashboard(token: string): Promise<{
  summary: MarketingDashboardSummary;
  settings: WhatsAppMarketingSettings;
  campaigns: MarketingCampaign[];
  suppressionList: SuppressionEntry[];
  activityLogs: ActivityLogEntry[];
}> {
  if ((await detectBackendMode()) === 'static') {
    return localFetchMarketingDashboard(token);
  }
  return requestJson('/api/marketing/dashboard', {}, token);
}

export async function saveMarketingSettings(
  token: string,
  payload: {
    businessWhatsAppNumber: string;
    countryCode: string;
    providerMode: WhatsAppProviderMode;
    businessName?: string;
    phoneNumberId?: string;
    wabaId?: string;
    defaultTemplateName?: string;
    defaultTemplateLanguage?: string;
    accessToken?: string;
    clearAccessToken?: boolean;
  }
): Promise<{ settings: WhatsAppMarketingSettings }> {
  if ((await detectBackendMode()) === 'static') {
    return localSaveMarketingSettings(token, payload);
  }
  return requestJson(
    '/api/marketing/settings',
    {
      method: 'PUT',
      body: JSON.stringify(payload),
    },
    token
  );
}

export async function uploadCampaignMedia(
  token: string,
  file: File
): Promise<{ media: CampaignMediaItem }> {
  if ((await detectBackendMode()) === 'static') {
    return localUploadCampaignMedia(token, file);
  }
  const res = await fetch('/api/marketing/media', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'X-Media-Mime': file.type,
      'X-Media-Name': file.name,
      'Content-Type': 'application/octet-stream',
    },
    body: file,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new ApiError(
      typeof data?.error === 'string' ? data.error : 'Unable to upload media file.',
      res.status
    );
  }
  return data as { media: CampaignMediaItem };
}

export async function fetchAuthenticatedMediaFile(
  token: string,
  mediaItem: CampaignMediaItem
): Promise<File | null> {
  if (mediaItem.url?.startsWith('local-media://')) {
    const blob = await localFetchCampaignMediaBlob(token, mediaItem.id);
    if (!blob) return null;
    return new File([blob], mediaItem.name, { type: mediaItem.mimeType });
  }
  if (!mediaItem.url) return null;
  const res = await fetch(mediaItem.url, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) return null;
  const blob = await res.blob();
  return new File([blob], mediaItem.name, { type: mediaItem.mimeType || blob.type });
}

export async function createMarketingCampaign(
  token: string,
  payload: {
    name: string;
    messageText: string;
    offerDetails: string;
    websiteLink: string;
    mediaItems: CampaignMediaItem[];
    recipientIds: number[];
  }
): Promise<{
  campaign: MarketingCampaign;
  recipients: CampaignRecipient[];
  summary: MarketingDashboardSummary;
}> {
  if ((await detectBackendMode()) === 'static') {
    return localCreateMarketingCampaign(token, payload);
  }
  return requestJson(
    '/api/marketing/campaigns',
    {
      method: 'POST',
      body: JSON.stringify(payload),
    },
    token
  );
}

export async function fetchCampaignDetail(
  token: string,
  campaignId: number
): Promise<{ campaign: MarketingCampaign; recipients: CampaignRecipient[] }> {
  if ((await detectBackendMode()) === 'static') {
    return localFetchCampaignDetail(token, campaignId);
  }
  return requestJson(`/api/marketing/campaigns/${campaignId}`, {}, token);
}

export async function updateCampaignRecipientStatus(
  token: string,
  campaignId: number,
  recipientId: number,
  payload: { status: CampaignRecipientStatus; notes?: string }
): Promise<{
  campaign: MarketingCampaign;
  recipients: CampaignRecipient[];
  summary: MarketingDashboardSummary;
}> {
  if ((await detectBackendMode()) === 'static') {
    return localUpdateCampaignRecipient(token, campaignId, recipientId, payload);
  }
  return requestJson(
    `/api/marketing/campaigns/${campaignId}/recipients/${recipientId}`,
    {
      method: 'PATCH',
      body: JSON.stringify(payload),
    },
    token
  );
}

export async function dispatchCampaignViaBusinessApi(
  token: string,
  campaignId: number
): Promise<{
  campaign: MarketingCampaign;
  recipients: CampaignRecipient[];
  summary: MarketingDashboardSummary;
  sentCount: number;
  failedCount: number;
}> {
  if ((await detectBackendMode()) === 'static') {
    throw new ApiError(
      'Automated WhatsApp Business Cloud API dispatch requires the Node.js backend server so access tokens stay off the browser. Use Open WhatsApp Business below in static mode.',
      400
    );
  }
  return requestJson(
    `/api/marketing/campaigns/${campaignId}/dispatch`,
    {
      method: 'POST',
    },
    token
  );
}

export async function completeCampaign(
  token: string,
  campaignId: number
): Promise<{
  campaign: MarketingCampaign;
  recipients: CampaignRecipient[];
  summary: MarketingDashboardSummary;
}> {
  if ((await detectBackendMode()) === 'static') {
    return localCompleteCampaign(token, campaignId);
  }
  return requestJson(
    `/api/marketing/campaigns/${campaignId}/complete`,
    {
      method: 'POST',
    },
    token
  );
}
