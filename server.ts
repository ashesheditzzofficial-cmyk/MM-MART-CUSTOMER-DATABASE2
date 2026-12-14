import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import express from 'express';
import type { Request, Response, NextFunction } from 'express';
import type {
  ActivityLogEntry,
  CampaignMediaItem,
  CampaignRecipient,
  CampaignRecipientStatus,
  CampaignStatus,
  ConsentStatus,
  Customer,
  CustomerStats,
  MarketingCampaign,
  MarketingDashboardSummary,
  SuppressionEntry,
  WhatsAppMarketingSettings,
  WhatsAppProviderMode,
} from './src/types.ts';

const PORT = 3000;
const DATA_DIR = path.resolve(process.cwd(), 'data');
const MEDIA_DIR = path.resolve(DATA_DIR, 'campaign-media');
fs.mkdirSync(DATA_DIR, { recursive: true });
fs.mkdirSync(MEDIA_DIR, { recursive: true });
const DB_PATH = path.resolve(DATA_DIR, 'mm-mart.db');

const db = new DatabaseSync(DB_PATH);
db.exec('PRAGMA journal_mode = WAL;');
db.exec('PRAGMA foreign_keys = ON;');

db.exec(`
  CREATE TABLE IF NOT EXISTS admin_config (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    name TEXT NOT NULL,
    email TEXT NOT NULL,
    password_hash TEXT NOT NULL,
    password_salt TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS sessions (
    token_hash TEXT PRIMARY KEY,
    admin_name TEXT NOT NULL,
    admin_email TEXT NOT NULL,
    expires_at INTEGER NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS customers (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    customer_code TEXT NOT NULL UNIQUE,
    full_name TEXT NOT NULL DEFAULT '',
    contact_number TEXT NOT NULL,
    normalized_phone TEXT NOT NULL UNIQUE,
    address TEXT NOT NULL DEFAULT '',
    whatsapp_consent TEXT NOT NULL DEFAULT 'no',
    whatsapp_verified TEXT NOT NULL DEFAULT 'no',
    marketing_consent_date TEXT,
    marketing_opt_out_date TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE INDEX IF NOT EXISTS idx_customers_created ON customers(created_at DESC);

  CREATE TABLE IF NOT EXISTS suppression_list (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    customer_id INTEGER,
    customer_name TEXT NOT NULL DEFAULT '',
    contact_number TEXT NOT NULL,
    normalized_phone TEXT NOT NULL UNIQUE,
    reason TEXT NOT NULL DEFAULT 'Customer requested opt-out',
    opted_out_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS marketing_settings (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    personal_whatsapp_number TEXT NOT NULL DEFAULT '',
    country_code TEXT NOT NULL DEFAULT '+91',
    normalized_whatsapp TEXT NOT NULL DEFAULT '',
    provider_mode TEXT NOT NULL DEFAULT 'personal_click_to_chat',
    business_config_json TEXT NOT NULL DEFAULT '{}',
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS marketing_campaigns (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    campaign_code TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    normalized_signature TEXT NOT NULL,
    message_text TEXT NOT NULL,
    offer_details TEXT NOT NULL DEFAULT '',
    website_link TEXT NOT NULL DEFAULT '',
    media_meta_json TEXT NOT NULL DEFAULT '[]',
    sender_whatsapp TEXT NOT NULL DEFAULT '',
    provider_mode TEXT NOT NULL DEFAULT 'personal_click_to_chat',
    selected_count INTEGER NOT NULL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'in_progress',
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS campaign_recipients (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    campaign_id INTEGER NOT NULL REFERENCES marketing_campaigns(id) ON DELETE CASCADE,
    customer_id INTEGER NOT NULL,
    customer_name TEXT NOT NULL DEFAULT '',
    contact_number TEXT NOT NULL,
    normalized_phone TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending',
    delivery_status TEXT NOT NULL DEFAULT 'unavailable_personal_whatsapp',
    notes TEXT NOT NULL DEFAULT '',
    initiated_at TEXT,
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE INDEX IF NOT EXISTS idx_campaign_recipients_campaign ON campaign_recipients(campaign_id);

  CREATE TABLE IF NOT EXISTS activity_logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    actor_email TEXT NOT NULL,
    action TEXT NOT NULL,
    summary TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS campaign_media_files (
    id TEXT PRIMARY KEY,
    original_name TEXT NOT NULL,
    mime_type TEXT NOT NULL,
    size INTEGER NOT NULL,
    kind TEXT NOT NULL,
    stored_filename TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
`);

// Non-destructive column additions for existing customers databases
const existingCols = new Set(
  (db.prepare('PRAGMA table_info(customers)').all() as Array<{ name: string }>).map(
    (col) => col.name
  )
);
if (!existingCols.has('address')) {
  db.exec("ALTER TABLE customers ADD COLUMN address TEXT NOT NULL DEFAULT '';");
}
if (!existingCols.has('whatsapp_consent')) {
  db.exec("ALTER TABLE customers ADD COLUMN whatsapp_consent TEXT NOT NULL DEFAULT 'no';");
}
if (!existingCols.has('whatsapp_verified')) {
  db.exec("ALTER TABLE customers ADD COLUMN whatsapp_verified TEXT NOT NULL DEFAULT 'no';");
}
if (!existingCols.has('marketing_consent_date')) {
  db.exec('ALTER TABLE customers ADD COLUMN marketing_consent_date TEXT;');
}
if (!existingCols.has('marketing_opt_out_date')) {
  db.exec('ALTER TABLE customers ADD COLUMN marketing_opt_out_date TEXT;');
}

// Ensure default marketing_settings row exists
db.prepare(
  "INSERT OR IGNORE INTO marketing_settings (id, personal_whatsapp_number, country_code, normalized_whatsapp, provider_mode) VALUES (1, '', '+91', '', 'business_app_click_to_chat')"
).run();

const SESSION_SECRET =
  process.env.SESSION_SECRET && process.env.SESSION_SECRET.length >= 16
    ? process.env.SESSION_SECRET
    : crypto.randomBytes(32).toString('hex');

const SESSION_TTL_MS = 12 * 60 * 60 * 1000;

const authAttempts = new Map<string, { count: number; resetAt: number }>();
const AUTH_WINDOW_MS = 15 * 60 * 1000;
const AUTH_MAX_ATTEMPTS = 15;

function checkRateLimit(ip: string): boolean {
  const now = Date.now();
  const entry = authAttempts.get(ip);
  if (!entry || now > entry.resetAt) {
    authAttempts.set(ip, { count: 1, resetAt: now + AUTH_WINDOW_MS });
    return true;
  }
  if (entry.count >= AUTH_MAX_ATTEMPTS) {
    return false;
  }
  entry.count += 1;
  return true;
}

function getEnvPasscode(): string {
  return (process.env.ADMIN_PASSCODE ?? '').trim();
}

function hashPassword(password: string, salt: string): string {
  return crypto.scryptSync(password, salt, 64).toString('hex');
}

function verifyPassword(password: string, salt: string, storedHash: string): boolean {
  const derived = crypto.scryptSync(password, salt, 64);
  const storedBuf = Buffer.from(storedHash, 'hex');
  if (derived.length !== storedBuf.length) return false;
  return crypto.timingSafeEqual(derived, storedBuf);
}

function timingSafeCompareStrings(a: string, b: string): boolean {
  const hashA = crypto.createHash('sha256').update(a).digest();
  const hashB = crypto.createHash('sha256').update(b).digest();
  return crypto.timingSafeEqual(hashA, hashB);
}

function signSessionToken(tokenId: string): string {
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(tokenId).digest('hex');
  return `${tokenId}.${sig}`;
}

function verifySessionSignature(rawToken: string): string | null {
  const parts = rawToken.split('.');
  if (parts.length !== 2) return null;
  const [tokenId, sig] = parts;
  if (!tokenId || !sig || !/^[a-f0-9]{48}$/.test(tokenId) || !/^[a-f0-9]{64}$/.test(sig)) {
    return null;
  }
  const expectedSig = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(tokenId)
    .digest('hex');
  const sigBuf = Buffer.from(sig, 'hex');
  const expBuf = Buffer.from(expectedSig, 'hex');
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }
  return tokenId;
}

function hashTokenId(tokenId: string): string {
  return crypto.createHash('sha256').update(tokenId).digest('hex');
}

function createSession(adminName: string, adminEmail: string): string {
  const now = Date.now();
  db.prepare('DELETE FROM sessions WHERE expires_at < ?').run(now);
  const tokenId = crypto.randomBytes(24).toString('hex');
  const tokenHash = hashTokenId(tokenId);
  const expiresAt = now + SESSION_TTL_MS;
  db.prepare(
    'INSERT INTO sessions (token_hash, admin_name, admin_email, expires_at) VALUES (?, ?, ?, ?)'
  ).run(tokenHash, adminName, adminEmail, expiresAt);
  return signSessionToken(tokenId);
}

interface AuthedRequest extends Request {
  admin?: {
    name: string;
    email: string;
    tokenHash: string;
  };
}

function requireAdmin(req: AuthedRequest, res: Response, next: NextFunction): void {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Administrator authentication is required.' });
    return;
  }
  const rawToken = header.slice('Bearer '.length).trim();
  const tokenId = verifySessionSignature(rawToken);
  if (!tokenId) {
    res.status(401).json({ error: 'Invalid or expired session token.' });
    return;
  }
  const tokenHash = hashTokenId(tokenId);
  const row = db
    .prepare('SELECT admin_name, admin_email, expires_at FROM sessions WHERE token_hash = ?')
    .get(tokenHash) as { admin_name: string; admin_email: string; expires_at: number } | undefined;

  if (!row || row.expires_at < Date.now()) {
    if (row) {
      db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(tokenHash);
    }
    res.status(401).json({ error: 'Your session has expired. Please sign in again.' });
    return;
  }

  req.admin = {
    name: row.admin_name,
    email: row.admin_email,
    tokenHash,
  };
  next();
}

function logActivity(actorEmail: string, action: string, summary: string): void {
  db.prepare('INSERT INTO activity_logs (actor_email, action, summary) VALUES (?, ?, ?)').run(
    actorEmail,
    action,
    summary.slice(0, 300)
  );
}

function normalizePhone(raw: string): string {
  return raw.replace(/\D/g, '');
}

function normalizeCountryCode(raw: string): string {
  const digits = raw.replace(/\D/g, '');
  if (!digits) return '+91';
  return `+${digits.slice(0, 4)}`;
}

function formatWhatsAppE164(rawPhone: string, countryCode: string): { formatted: string; digits: string } {
  const cleanCountry = normalizeCountryCode(countryCode);
  const countryDigits = cleanCountry.replace(/\D/g, '');
  const trimmed = rawPhone.trim();
  const rawDigits = trimmed.replace(/\D/g, '').replace(/^0+/, '');
  if (!rawDigits) return { formatted: '', digits: '' };
  let digits = rawDigits;
  if (!trimmed.startsWith('+') && rawDigits.length <= 10) {
    digits = `${countryDigits}${rawDigits}`;
  }
  return { formatted: `+${digits}`, digits };
}

function isValidHttpUrl(raw: string): boolean {
  if (!raw.trim()) return true;
  try {
    const parsed = new URL(raw.trim());
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

interface ValidationResult {
  ok: true;
  data: {
    fullName: string;
    contactNumber: string;
    normalizedPhone: string;
    whatsappConsent: ConsentStatus;
  };
}

interface ValidationFailure {
  ok: false;
  error: string;
}

function validateCustomerInput(body: unknown): ValidationResult | ValidationFailure {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return { ok: false, error: 'Invalid request body.' };
  }
  const record = body as Record<string, unknown>;
  const fullName =
    typeof record.fullName === 'string' ? record.fullName.trim().replace(/\s+/g, ' ') : '';
  const contactNumber =
    typeof record.contactNumber === 'string' ? record.contactNumber.trim() : '';
  const whatsappConsent: ConsentStatus = record.whatsappConsent === 'yes' ? 'yes' : 'no';

  if (fullName.length > 120) {
    return { ok: false, error: 'Customer name cannot exceed 120 characters.' };
  }
  if (
    contactNumber.length < 7 ||
    contactNumber.length > 25 ||
    !/^[+\d\s()-]+$/.test(contactNumber)
  ) {
    return {
      ok: false,
      error:
        'Please enter a valid contact number (digits, +, spaces, hyphens, or parentheses).',
    };
  }
  const normalized = normalizePhone(contactNumber);
  if (normalized.length < 7 || normalized.length > 15) {
    return { ok: false, error: 'Contact number must contain between 7 and 15 digits.' };
  }

  return {
    ok: true,
    data: {
      fullName,
      contactNumber,
      normalizedPhone: normalized,
      whatsappConsent,
    },
  };
}

interface CustomerDbRow {
  id: number;
  customer_code: string;
  full_name: string;
  contact_number: string;
  normalized_phone: string;
  whatsapp_consent: string;
  marketing_consent_date: string | null;
  marketing_opt_out_date: string | null;
  created_at: string;
  updated_at: string;
}

const CUSTOMER_SELECT_COLUMNS = `
  id, customer_code, full_name, contact_number, normalized_phone,
  whatsapp_consent, marketing_consent_date, marketing_opt_out_date,
  created_at, updated_at
`;

function mapCustomerRow(row: CustomerDbRow): Customer {
  return {
    id: row.id,
    customerCode: row.customer_code,
    fullName: row.full_name ?? '',
    contactNumber: row.contact_number,
    normalizedPhone: row.normalized_phone,
    whatsappConsent: row.whatsapp_consent === 'yes' ? 'yes' : 'no',
    marketingConsentDate: row.marketing_consent_date ?? null,
    marketingOptOutDate: row.marketing_opt_out_date ?? null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function getCustomerStats(): CustomerStats {
  const counts = db
    .prepare(`
      SELECT
        COUNT(*) AS total,
        COALESCE(SUM(CASE WHEN date(created_at) = date('now') THEN 1 ELSE 0 END), 0) AS added_today,
        COALESCE(SUM(CASE WHEN created_at >= datetime('now', '-7 days') THEN 1 ELSE 0 END), 0) AS recent_7_days,
        COALESCE(SUM(CASE WHEN TRIM(full_name) != '' THEN 1 ELSE 0 END), 0) AS with_name,
        COALESCE(SUM(CASE WHEN whatsapp_consent = 'yes' THEN 1 ELSE 0 END), 0) AS with_consent,
        COALESCE(SUM(CASE WHEN whatsapp_consent = 'yes' AND NOT EXISTS (
          SELECT 1 FROM suppression_list s WHERE s.normalized_phone = customers.normalized_phone
        ) THEN 1 ELSE 0 END), 0) AS eligible_contacts
      FROM customers
    `)
    .get() as {
    total: number;
    added_today: number;
    recent_7_days: number;
    with_name: number;
    with_consent: number;
    eligible_contacts: number;
  };

  return {
    total: Number(counts.total ?? 0),
    addedToday: Number(counts.added_today ?? 0),
    recent7Days: Number(counts.recent_7_days ?? 0),
    withName: Number(counts.with_name ?? 0),
    withConsent: Number(counts.with_consent ?? 0),
    eligibleContacts: Number(counts.eligible_contacts ?? 0),
  };
}

function syncSuppressionForCustomer(params: {
  customerId: number;
  fullName: string;
  contactNumber: string;
  normalizedPhone: string;
  consent: ConsentStatus;
  reason?: string;
}): void {
  if (params.consent === 'yes') {
    db.prepare('DELETE FROM suppression_list WHERE normalized_phone = ?').run(
      params.normalizedPhone
    );
  } else {
    db.prepare(`
      INSERT INTO suppression_list (customer_id, customer_name, contact_number, normalized_phone, reason, opted_out_at)
      VALUES (?, ?, ?, ?, ?, datetime('now'))
      ON CONFLICT(normalized_phone) DO UPDATE SET
        customer_id = excluded.customer_id,
        customer_name = excluded.customer_name,
        contact_number = excluded.contact_number,
        reason = excluded.reason,
        opted_out_at = datetime('now')
    `).run(
      params.customerId,
      params.fullName,
      params.contactNumber,
      params.normalizedPhone,
      params.reason || 'Customer requested marketing opt-out'
    );
  }
}

interface StoredBusinessConfig {
  businessName?: string;
  phoneNumberId?: string;
  wabaId?: string;
  defaultTemplateName?: string;
  defaultTemplateLanguage?: string;
  accessToken?: string;
}

function parseBusinessConfig(rawJson: string | undefined): StoredBusinessConfig {
  if (!rawJson) return {};
  try {
    const parsed = JSON.parse(rawJson);
    return parsed && typeof parsed === 'object' ? (parsed as StoredBusinessConfig) : {};
  } catch {
    return {};
  }
}

function maskTokenPreview(token: string): string {
  const trimmed = token.trim();
  if (!trimmed) return '';
  const suffix = trimmed.length > 4 ? trimmed.slice(-4) : trimmed;
  return `••••${suffix}`;
}

function getEffectiveBusinessCredentials(): {
  phoneNumberId: string;
  wabaId: string;
  accessToken: string;
  usesEnvCredentials: boolean;
  config: StoredBusinessConfig;
} {
  const row = db
    .prepare('SELECT business_config_json FROM marketing_settings WHERE id = 1')
    .get() as { business_config_json: string } | undefined;
  const config = parseBusinessConfig(row?.business_config_json);

  const envToken = (process.env.WHATSAPP_BUSINESS_ACCESS_TOKEN ?? '').trim();
  const envPhoneId = (process.env.WHATSAPP_BUSINESS_PHONE_NUMBER_ID ?? '').trim();
  const envWabaId = (process.env.WHATSAPP_BUSINESS_ACCOUNT_ID ?? '').trim();

  const usesEnvCredentials = Boolean(envToken && envPhoneId);
  return {
    phoneNumberId: envPhoneId || (config.phoneNumberId ?? '').trim(),
    wabaId: envWabaId || (config.wabaId ?? '').trim(),
    accessToken: envToken || (config.accessToken ?? '').trim(),
    usesEnvCredentials,
    config,
  };
}

function getMarketingSettings(): WhatsAppMarketingSettings {
  const row = db
    .prepare(
      'SELECT personal_whatsapp_number, country_code, normalized_whatsapp, provider_mode, business_config_json, updated_at FROM marketing_settings WHERE id = 1'
    )
    .get() as {
    personal_whatsapp_number: string;
    country_code: string;
    normalized_whatsapp: string;
    provider_mode: string;
    business_config_json: string;
    updated_at: string;
  };

  const creds = getEffectiveBusinessCredentials();
  const hasAccessToken = creds.accessToken.length > 0;
  const providerMode: WhatsAppProviderMode =
    row.provider_mode === 'business_cloud_api' || (creds.usesEnvCredentials && row.provider_mode !== 'business_app_click_to_chat')
      ? 'business_cloud_api'
      : 'business_app_click_to_chat';

  return {
    businessWhatsAppNumber: row.personal_whatsapp_number ?? '',
    countryCode: row.country_code || '+91',
    formattedWhatsAppNumber: row.normalized_whatsapp ? `+${row.normalized_whatsapp}` : '',
    providerMode,
    businessName: (creds.config.businessName ?? 'MM Mart').trim() || 'MM Mart',
    phoneNumberId: creds.phoneNumberId,
    wabaId: creds.wabaId,
    defaultTemplateName: (creds.config.defaultTemplateName ?? '').trim(),
    defaultTemplateLanguage: (creds.config.defaultTemplateLanguage ?? 'en_US').trim() || 'en_US',
    hasAccessToken,
    accessTokenPreview: hasAccessToken ? maskTokenPreview(creds.accessToken) : '',
    usesEnvCredentials: creds.usesEnvCredentials,
    updatedAt: row.updated_at,
  };
}

function mapCampaignRow(row: {
  id: number;
  campaign_code: string;
  name: string;
  message_text: string;
  offer_details: string;
  website_link: string;
  media_meta_json: string;
  sender_whatsapp: string;
  provider_mode: string;
  selected_count: number;
  status: string;
  created_at: string;
  updated_at: string;
}): MarketingCampaign {
  let mediaItems: CampaignMediaItem[] = [];
  try {
    const parsed = JSON.parse(row.media_meta_json || '[]');
    if (Array.isArray(parsed)) mediaItems = parsed;
  } catch {
    mediaItems = [];
  }

  const agg = db
    .prepare(`
      SELECT
        COALESCE(SUM(CASE WHEN status IN ('opened', 'handed_off', 'failed') THEN 1 ELSE 0 END), 0) AS initiated_count,
        COALESCE(SUM(CASE WHEN status = 'opened' THEN 1 ELSE 0 END), 0) AS opened_count,
        COALESCE(SUM(CASE WHEN status = 'handed_off' THEN 1 ELSE 0 END), 0) AS handed_off_count,
        COALESCE(SUM(CASE WHEN status = 'failed' THEN 1 ELSE 0 END), 0) AS failed_count,
        COALESCE(SUM(CASE WHEN status = 'pending' THEN 1 ELSE 0 END), 0) AS pending_count,
        COALESCE(SUM(CASE WHEN status = 'not_processed' THEN 1 ELSE 0 END), 0) AS not_processed_count
      FROM campaign_recipients
      WHERE campaign_id = ?
    `)
    .get(row.id) as {
    initiated_count: number;
    opened_count: number;
    handed_off_count: number;
    failed_count: number;
    pending_count: number;
    not_processed_count: number;
  };

  return {
    id: row.id,
    campaignCode: row.campaign_code,
    name: row.name,
    messageText: row.message_text,
    offerDetails: row.offer_details,
    websiteLink: row.website_link,
    mediaItems,
    senderWhatsApp: row.sender_whatsapp,
    providerMode:
      row.provider_mode === 'business_cloud_api'
        ? 'business_cloud_api'
        : 'business_app_click_to_chat',
    selectedCount: Number(row.selected_count ?? 0),
    initiatedCount: Number(agg.initiated_count ?? 0),
    openedCount: Number(agg.opened_count ?? 0),
    handedOffCount: Number(agg.handed_off_count ?? 0),
    failedCount: Number(agg.failed_count ?? 0),
    pendingCount: Number(agg.pending_count ?? 0),
    notProcessedCount: Number(agg.not_processed_count ?? 0),
    status: (['draft', 'in_progress', 'completed', 'cancelled'].includes(row.status)
      ? row.status
      : 'in_progress') as CampaignStatus,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function getMarketingDashboardSummary(): MarketingDashboardSummary {
  const customerStats = getCustomerStats();
  const campAgg = db
    .prepare('SELECT COUNT(*) AS total_campaigns FROM marketing_campaigns')
    .get() as { total_campaigns: number };
  const recAgg = db
    .prepare(`
      SELECT
        COALESCE(SUM(CASE WHEN status IN ('opened', 'handed_off', 'failed') THEN 1 ELSE 0 END), 0) AS messages_initiated,
        COALESCE(SUM(CASE WHEN status = 'handed_off' THEN 1 ELSE 0 END), 0) AS successful_handoffs,
        COALESCE(SUM(CASE WHEN status = 'failed' THEN 1 ELSE 0 END), 0) AS failed_attempts,
        COALESCE(SUM(CASE WHEN status IN ('pending', 'not_processed') THEN 1 ELSE 0 END), 0) AS pending_messages
      FROM campaign_recipients
    `)
    .get() as {
    messages_initiated: number;
    successful_handoffs: number;
    failed_attempts: number;
    pending_messages: number;
  };

  return {
    totalCustomers: customerStats.total,
    consentedCustomers: customerStats.withConsent,
    eligibleContacts: customerStats.eligibleContacts,
    totalCampaigns: Number(campAgg.total_campaigns ?? 0),
    messagesInitiated: Number(recAgg.messages_initiated ?? 0),
    successfulHandoffs: Number(recAgg.successful_handoffs ?? 0),
    failedAttempts: Number(recAgg.failed_attempts ?? 0),
    pendingMessages: Number(recAgg.pending_messages ?? 0),
  };
}

function getCampaignRecipients(campaignId: number): CampaignRecipient[] {
  const rows = db
    .prepare(`
      SELECT id, campaign_id, customer_id, customer_name, contact_number, normalized_phone,
             status, delivery_status, notes, initiated_at, updated_at
      FROM campaign_recipients
      WHERE campaign_id = ?
      ORDER BY id ASC
    `)
    .all(campaignId) as unknown as Array<{
    id: number;
    campaign_id: number;
    customer_id: number;
    customer_name: string;
    contact_number: string;
    normalized_phone: string;
    status: string;
    delivery_status: string;
    notes: string;
    initiated_at: string | null;
    updated_at: string;
  }>;

  return rows.map((r) => ({
    id: r.id,
    campaignId: r.campaign_id,
    customerId: r.customer_id,
    customerName: r.customer_name,
    contactNumber: r.contact_number,
    normalizedPhone: r.normalized_phone,
    status: r.status as CampaignRecipientStatus,
    deliveryStatus: r.delivery_status as CampaignRecipient['deliveryStatus'],
    notes: r.notes,
    initiatedAt: r.initiated_at,
    updatedAt: r.updated_at,
  }));
}

function escapeLikePattern(term: string): string {
  return term.replace(/[\\%_]/g, '\\$&');
}

const ALLOWED_MEDIA_MIMES: Record<string, { ext: string; kind: 'image' | 'video' }> = {
  'image/png': { ext: '.png', kind: 'image' },
  'image/jpeg': { ext: '.jpg', kind: 'image' },
  'image/jpg': { ext: '.jpg', kind: 'image' },
  'image/webp': { ext: '.webp', kind: 'image' },
  'image/gif': { ext: '.gif', kind: 'image' },
  'video/mp4': { ext: '.mp4', kind: 'video' },
  'video/webm': { ext: '.webm', kind: 'video' },
  'video/quicktime': { ext: '.mov', kind: 'video' },
};

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);

  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });

  // Binary upload route for campaign images/videos (must be registered before express.json)
  app.post(
    '/api/marketing/media',
    requireAdmin,
    express.raw({ type: '*/*', limit: '15mb' }),
    (req: AuthedRequest, res) => {
      const rawMime = String(req.headers['x-media-mime'] ?? '')
        .split(';')[0]
        .trim()
        .toLowerCase();
      const mediaSpec = ALLOWED_MEDIA_MIMES[rawMime];
      if (!mediaSpec) {
        res.status(400).json({
          error:
            'Unsupported media type. Allowed formats: PNG, JPG, WEBP, GIF, MP4, WEBM, MOV.',
        });
        return;
      }

      const buf = req.body;
      if (!Buffer.isBuffer(buf) || buf.length === 0) {
        res.status(400).json({ error: 'Uploaded media file is empty.' });
        return;
      }

      const rawName = String(req.headers['x-media-name'] ?? 'campaign-media').trim();
      const safeOriginalName = rawName.replace(/[^\w.\-\s()]/g, '_').slice(0, 100) || 'campaign-media';
      const id = crypto.randomUUID();
      const storedFilename = `${id}${mediaSpec.ext}`;
      const targetPath = path.resolve(MEDIA_DIR, storedFilename);
      if (!targetPath.startsWith(MEDIA_DIR + path.sep)) {
        res.status(400).json({ error: 'Invalid media file path.' });
        return;
      }

      fs.writeFileSync(targetPath, buf);
      db.prepare(
        'INSERT INTO campaign_media_files (id, original_name, mime_type, size, kind, stored_filename) VALUES (?, ?, ?, ?, ?, ?)'
      ).run(id, safeOriginalName, rawMime, buf.length, mediaSpec.kind, storedFilename);

      res.status(201).json({
        media: {
          id,
          name: safeOriginalName,
          mimeType: rawMime,
          size: buf.length,
          kind: mediaSpec.kind,
          url: `/api/marketing/media/${id}`,
        } satisfies CampaignMediaItem,
      });
    }
  );

  app.get('/api/marketing/media/:id', requireAdmin, (req, res) => {
    const mediaId = String(req.params.id ?? '').trim();
    if (!/^[a-f0-9-]{36}$/i.test(mediaId)) {
      res.status(400).json({ error: 'Invalid media ID.' });
      return;
    }
    const row = db
      .prepare('SELECT original_name, mime_type, stored_filename FROM campaign_media_files WHERE id = ?')
      .get(mediaId) as
      | { original_name: string; mime_type: string; stored_filename: string }
      | undefined;

    if (!row) {
      res.status(404).json({ error: 'Media asset not found.' });
      return;
    }

    const filePath = path.resolve(MEDIA_DIR, row.stored_filename);
    if (!filePath.startsWith(MEDIA_DIR + path.sep) || !fs.existsSync(filePath)) {
      res.status(404).json({ error: 'Media asset file missing.' });
      return;
    }

    res.setHeader('Content-Type', row.mime_type);
    res.setHeader('Cache-Control', 'private, max-age=3600');
    res.sendFile(filePath);
  });

  app.use(express.json({ limit: '512kb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  app.get('/api/auth/status', (_req, res) => {
    const envPasscode = getEnvPasscode();
    if (envPasscode.length > 0) {
      res.json({ needsSetup: false, usesEnvPasscode: true });
      return;
    }
    const adminRow = db
      .prepare('SELECT id FROM admin_config WHERE id = 1')
      .get() as { id: number } | undefined;
    res.json({
      needsSetup: !adminRow,
      usesEnvPasscode: false,
    });
  });

  app.post('/api/auth/setup', (req, res) => {
    const ip = req.ip || 'unknown';
    if (!checkRateLimit(ip)) {
      res.status(429).json({ error: 'Too many authentication attempts. Please wait 15 minutes.' });
      return;
    }
    if (getEnvPasscode().length > 0) {
      res.status(403).json({ error: 'Admin passcode is managed via server environment settings.' });
      return;
    }
    const existingAdmin = db.prepare('SELECT id FROM admin_config WHERE id = 1').get();
    if (existingAdmin) {
      res.status(409).json({ error: 'Administrator account has already been configured.' });
      return;
    }

    const body = req.body as Record<string, unknown> | null;
    const name = typeof body?.name === 'string' ? body.name.trim().replace(/\s+/g, ' ') : '';
    const email = typeof body?.email === 'string' ? body.email.trim().toLowerCase() : '';
    const password = typeof body?.password === 'string' ? body.password : '';

    if (name.length < 2 || name.length > 80) {
      res.status(400).json({ error: 'Administrator name must be between 2 and 80 characters.' });
      return;
    }
    if (email.length < 5 || email.length > 120 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      res.status(400).json({ error: 'Please provide a valid administrator email address.' });
      return;
    }
    if (password.length < 8 || password.length > 128) {
      res.status(400).json({ error: 'Password must be between 8 and 128 characters.' });
      return;
    }

    const salt = crypto.randomBytes(16).toString('hex');
    const passwordHash = hashPassword(password, salt);

    try {
      db.prepare(
        'INSERT INTO admin_config (id, name, email, password_hash, password_salt) VALUES (1, ?, ?, ?, ?)'
      ).run(name, email, passwordHash, salt);
    } catch {
      res.status(409).json({ error: 'Administrator account has already been configured.' });
      return;
    }

    const token = createSession(name, email);
    logActivity(email, 'admin_setup', 'Initial administrator account configured.');
    res.status(201).json({
      token,
      admin: { name, email },
    });
  });

  app.post('/api/auth/login', (req, res) => {
    const ip = req.ip || 'unknown';
    if (!checkRateLimit(ip)) {
      res.status(429).json({ error: 'Too many login attempts. Please wait 15 minutes.' });
      return;
    }

    const body = req.body as Record<string, unknown> | null;
    const email = typeof body?.email === 'string' ? body.email.trim().toLowerCase() : '';
    const password = typeof body?.password === 'string' ? body.password : '';

    if (!password || password.length > 128) {
      res.status(400).json({ error: 'Please enter your administrator password.' });
      return;
    }

    const envPasscode = getEnvPasscode();
    if (envPasscode.length > 0) {
      if (!timingSafeCompareStrings(password, envPasscode)) {
        res.status(401).json({ error: 'Invalid administrator credentials.' });
        return;
      }
      const adminName = 'MM Mart Administrator';
      const adminEmail = email || 'admin@mmmart.local';
      const token = createSession(adminName, adminEmail);
      logActivity(adminEmail, 'admin_login', 'Administrator signed in.');
      res.json({
        token,
        admin: { name: adminName, email: adminEmail },
      });
      return;
    }

    const adminRow = db
      .prepare('SELECT name, email, password_hash, password_salt FROM admin_config WHERE id = 1')
      .get() as { name: string; email: string; password_hash: string; password_salt: string } | undefined;

    if (!adminRow) {
      res.status(400).json({ error: 'Administrator setup has not been completed yet.' });
      return;
    }

    if (
      !email ||
      !timingSafeCompareStrings(email, adminRow.email) ||
      !verifyPassword(password, adminRow.password_salt, adminRow.password_hash)
    ) {
      res.status(401).json({ error: 'Invalid email address or password.' });
      return;
    }

    const token = createSession(adminRow.name, adminRow.email);
    logActivity(adminRow.email, 'admin_login', 'Administrator signed in.');
    res.json({
      token,
      admin: { name: adminRow.name, email: adminRow.email },
    });
  });

  app.get('/api/auth/me', requireAdmin, (req: AuthedRequest, res) => {
    res.json({
      admin: {
        name: req.admin!.name,
        email: req.admin!.email,
      },
    });
  });

  app.post('/api/auth/logout', requireAdmin, (req: AuthedRequest, res) => {
    db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(req.admin!.tokenHash);
    res.json({ ok: true });
  });

  // Protected Customer Database Routes
  app.get('/api/customers', requireAdmin, (req, res) => {
    const rawSearch = typeof req.query.search === 'string' ? req.query.search.trim().slice(0, 120) : '';
    const filter = typeof req.query.filter === 'string' ? req.query.filter.trim() : 'all';

    const whereClauses: string[] = [];
    const params: Array<string> = [];

    if (filter === 'consent_yes') {
      whereClauses.push(
        "whatsapp_consent = 'yes' AND NOT EXISTS (SELECT 1 FROM suppression_list s WHERE s.normalized_phone = customers.normalized_phone)"
      );
    } else if (filter === 'consent_no') {
      whereClauses.push(
        "(whatsapp_consent = 'no' OR EXISTS (SELECT 1 FROM suppression_list s WHERE s.normalized_phone = customers.normalized_phone))"
      );
    }

    if (rawSearch.length > 0) {
      const escaped = `%${escapeLikePattern(rawSearch)}%`;
      const digitsOnly = normalizePhone(rawSearch);
      if (digitsOnly.length > 0) {
        const escapedDigits = `%${escapeLikePattern(digitsOnly)}%`;
        whereClauses.push(
          "(LOWER(full_name) LIKE LOWER(?) ESCAPE '\\' OR contact_number LIKE ? ESCAPE '\\' OR normalized_phone LIKE ? ESCAPE '\\' OR LOWER(customer_code) LIKE LOWER(?) ESCAPE '\\')"
        );
        params.push(escaped, escaped, escapedDigits, escaped);
      } else {
        whereClauses.push(
          "(LOWER(full_name) LIKE LOWER(?) ESCAPE '\\' OR LOWER(customer_code) LIKE LOWER(?) ESCAPE '\\')"
        );
        params.push(escaped, escaped);
      }
    }

    const whereSql = whereClauses.length > 0 ? `WHERE ${whereClauses.join(' AND ')}` : '';
    const sql = `
      SELECT ${CUSTOMER_SELECT_COLUMNS}
      FROM customers
      ${whereSql}
      ORDER BY datetime(created_at) DESC, id DESC
    `;

    const rows = db.prepare(sql).all(...params) as unknown as CustomerDbRow[];
    const customers = rows.map(mapCustomerRow);
    const stats = getCustomerStats();

    res.json({ customers, stats });
  });

  app.get('/api/customers/:id', requireAdmin, (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'Invalid customer ID.' });
      return;
    }
    const row = db
      .prepare(`SELECT ${CUSTOMER_SELECT_COLUMNS} FROM customers WHERE id = ?`)
      .get(id) as unknown as CustomerDbRow | undefined;

    if (!row) {
      res.status(404).json({ error: 'Customer record not found.' });
      return;
    }
    res.json({ customer: mapCustomerRow(row) });
  });

  app.post('/api/customers', requireAdmin, (req: AuthedRequest, res) => {
    const validation = validateCustomerInput(req.body);
    if (!validation.ok) {
      res.status(400).json({ error: validation.error });
      return;
    }

    const { fullName, contactNumber, normalizedPhone, whatsappConsent } = validation.data;

    const duplicate = db
      .prepare('SELECT id, full_name FROM customers WHERE normalized_phone = ?')
      .get(normalizedPhone) as { id: number; full_name: string } | undefined;

    if (duplicate) {
      const label = duplicate.full_name ? duplicate.full_name : 'another customer';
      res.status(409).json({
        error: `Duplicate mobile number: ${contactNumber} is already registered to ${label}.`,
      });
      return;
    }

    const suppressed = db
      .prepare('SELECT id FROM suppression_list WHERE normalized_phone = ?')
      .get(normalizedPhone);
    const effectiveConsent: ConsentStatus = suppressed ? 'no' : whatsappConsent;

    const tempCode = `MM-TMP-${crypto.randomBytes(6).toString('hex')}`;
    const consentDate = effectiveConsent === 'yes' ? new Date().toISOString() : null;
    const optOutDate = suppressed ? new Date().toISOString() : null;

    const result = db
      .prepare(`
        INSERT INTO customers (
          customer_code, full_name, contact_number, normalized_phone, address,
          whatsapp_consent, whatsapp_verified, marketing_consent_date, marketing_opt_out_date
        )
        VALUES (?, ?, ?, ?, '', ?, 'no', ?, ?)
      `)
      .run(
        tempCode,
        fullName,
        contactNumber,
        normalizedPhone,
        effectiveConsent,
        consentDate,
        optOutDate
      );

    const insertedId = Number(result.lastInsertRowid);
    const customerCode = `MM-${String(1000 + insertedId)}`;
    db.prepare('UPDATE customers SET customer_code = ? WHERE id = ?').run(customerCode, insertedId);

    const created = db
      .prepare(`SELECT ${CUSTOMER_SELECT_COLUMNS} FROM customers WHERE id = ?`)
      .get(insertedId) as unknown as CustomerDbRow;

    logActivity(
      req.admin!.email,
      'customer_created',
      `Registered customer ${customerCode} (${fullName || contactNumber}).`
    );

    res.status(201).json({
      customer: mapCustomerRow(created),
      stats: getCustomerStats(),
    });
  });

  // Batch create multiple customers in one transaction
  app.post('/api/customers/batch', requireAdmin, (req: AuthedRequest, res) => {
    const body = req.body as { customers?: unknown } | null;
    if (!body || !Array.isArray(body.customers) || body.customers.length === 0) {
      res.status(400).json({ error: 'Please provide at least one customer record to save.' });
      return;
    }
    if (body.customers.length > 100) {
      res.status(400).json({ error: 'You can add up to 100 customers at a time.' });
      return;
    }

    const validatedRows: Array<ValidationResult['data']> = [];
    const seenBatchPhones = new Set<string>();

    for (let i = 0; i < body.customers.length; i += 1) {
      const check = validateCustomerInput(body.customers[i]);
      if (!check.ok) {
        res.status(400).json({ error: `Row ${i + 1}: ${check.error}` });
        return;
      }
      if (seenBatchPhones.has(check.data.normalizedPhone)) {
        res.status(400).json({
          error: `Row ${i + 1}: Duplicate contact number ${check.data.contactNumber} appears more than once in this batch.`,
        });
        return;
      }
      seenBatchPhones.add(check.data.normalizedPhone);
      validatedRows.push(check.data);
    }

    // Check against existing DB records
    const checkDupStmt = db.prepare('SELECT id, full_name FROM customers WHERE normalized_phone = ?');
    for (let i = 0; i < validatedRows.length; i += 1) {
      const row = validatedRows[i];
      const existing = checkDupStmt.get(row.normalizedPhone) as
        | { id: number; full_name: string }
        | undefined;
      if (existing) {
        const label = existing.full_name || 'another customer';
        res.status(409).json({
          error: `Row ${i + 1}: Duplicate mobile number ${row.contactNumber} is already registered to ${label}.`,
        });
        return;
      }
    }

    const checkSuppressedStmt = db.prepare(
      'SELECT id FROM suppression_list WHERE normalized_phone = ?'
    );
    const insertStmt = db.prepare(`
      INSERT INTO customers (
        customer_code, full_name, contact_number, normalized_phone, address,
        whatsapp_consent, whatsapp_verified, marketing_consent_date, marketing_opt_out_date
      )
      VALUES (?, ?, ?, ?, '', ?, 'no', ?, ?)
    `);
    const updateCodeStmt = db.prepare('UPDATE customers SET customer_code = ? WHERE id = ?');
    const selectStmt = db.prepare(`SELECT ${CUSTOMER_SELECT_COLUMNS} FROM customers WHERE id = ?`);

    const createdCustomers: Customer[] = [];
    db.exec('BEGIN IMMEDIATE;');
    try {
      for (const item of validatedRows) {
        const suppressed = checkSuppressedStmt.get(item.normalizedPhone);
        const effectiveConsent: ConsentStatus = suppressed ? 'no' : item.whatsappConsent;
        const consentDate = effectiveConsent === 'yes' ? new Date().toISOString() : null;
        const optOutDate = suppressed ? new Date().toISOString() : null;
        const tempCode = `MM-TMP-${crypto.randomBytes(6).toString('hex')}`;

        const info = insertStmt.run(
          tempCode,
          item.fullName,
          item.contactNumber,
          item.normalizedPhone,
          effectiveConsent,
          consentDate,
          optOutDate
        );
        const insertedId = Number(info.lastInsertRowid);
        const customerCode = `MM-${String(1000 + insertedId)}`;
        updateCodeStmt.run(customerCode, insertedId);
        const createdRow = selectStmt.get(insertedId) as unknown as CustomerDbRow;
        createdCustomers.push(mapCustomerRow(createdRow));
      }
      db.exec('COMMIT;');
    } catch (err) {
      db.exec('ROLLBACK;');
      throw err;
    }

    logActivity(
      req.admin!.email,
      'customer_batch_created',
      `Batch registered ${createdCustomers.length} customer records.`
    );

    res.status(201).json({
      created: createdCustomers.reverse(),
      stats: getCustomerStats(),
    });
  });

  app.put('/api/customers/:id', requireAdmin, (req: AuthedRequest, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'Invalid customer ID.' });
      return;
    }

    const existing = db
      .prepare(`SELECT ${CUSTOMER_SELECT_COLUMNS} FROM customers WHERE id = ?`)
      .get(id) as unknown as CustomerDbRow | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Customer record not found.' });
      return;
    }

    const validation = validateCustomerInput(req.body);
    if (!validation.ok) {
      res.status(400).json({ error: validation.error });
      return;
    }

    const { fullName, contactNumber, normalizedPhone, whatsappConsent } = validation.data;

    const duplicate = db
      .prepare('SELECT id, full_name FROM customers WHERE normalized_phone = ? AND id != ?')
      .get(normalizedPhone, id) as { id: number; full_name: string } | undefined;

    if (duplicate) {
      const label = duplicate.full_name ? duplicate.full_name : 'another customer';
      res.status(409).json({
        error: `Duplicate mobile number: ${contactNumber} is already registered to ${label}.`,
      });
      return;
    }

    let consentDate = existing.marketing_consent_date;
    let optOutDate = existing.marketing_opt_out_date;
    const nowIso = new Date().toISOString();

    if (whatsappConsent === 'yes' && existing.whatsapp_consent !== 'yes') {
      consentDate = nowIso;
    } else if (whatsappConsent === 'no' && existing.whatsapp_consent === 'yes') {
      optOutDate = nowIso;
    }

    db.prepare(`
      UPDATE customers
      SET full_name = ?,
          contact_number = ?,
          normalized_phone = ?,
          whatsapp_consent = ?,
          marketing_consent_date = ?,
          marketing_opt_out_date = ?,
          updated_at = datetime('now')
      WHERE id = ?
    `).run(
      fullName,
      contactNumber,
      normalizedPhone,
      whatsappConsent,
      consentDate,
      optOutDate,
      id
    );

    if (whatsappConsent === 'yes' || existing.whatsapp_consent === 'yes') {
      syncSuppressionForCustomer({
        customerId: id,
        fullName,
        contactNumber,
        normalizedPhone,
        consent: whatsappConsent,
      });
    }

    const updated = db
      .prepare(`SELECT ${CUSTOMER_SELECT_COLUMNS} FROM customers WHERE id = ?`)
      .get(id) as unknown as CustomerDbRow;

    logActivity(
      req.admin!.email,
      'customer_updated',
      `Updated customer ${updated.customer_code} (${fullName || contactNumber}).`
    );

    res.json({
      customer: mapCustomerRow(updated),
      stats: getCustomerStats(),
    });
  });

  // Update WhatsApp Marketing Preferences / Opt-Out
  app.post('/api/customers/:id/preferences', requireAdmin, (req: AuthedRequest, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'Invalid customer ID.' });
      return;
    }

    const existing = db
      .prepare(`SELECT ${CUSTOMER_SELECT_COLUMNS} FROM customers WHERE id = ?`)
      .get(id) as unknown as CustomerDbRow | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Customer record not found.' });
      return;
    }

    const body = req.body as Record<string, unknown> | null;
    const nextConsent: ConsentStatus =
      body?.whatsappConsent === 'yes' || body?.whatsappConsent === 'no'
        ? body.whatsappConsent
        : (existing.whatsapp_consent as ConsentStatus);
    const reason =
      typeof body?.reason === 'string' && body.reason.trim()
        ? body.reason.trim().slice(0, 200)
        : 'Customer requested marketing opt-out';

    const nowIso = new Date().toISOString();
    let consentDate = existing.marketing_consent_date;
    let optOutDate = existing.marketing_opt_out_date;

    if (nextConsent === 'yes') {
      if (existing.whatsapp_consent !== 'yes' || !consentDate) {
        consentDate = nowIso;
      }
    } else if (nextConsent === 'no') {
      optOutDate = nowIso;
    }

    db.prepare(`
      UPDATE customers
      SET whatsapp_consent = ?,
          marketing_consent_date = ?,
          marketing_opt_out_date = ?,
          updated_at = datetime('now')
      WHERE id = ?
    `).run(nextConsent, consentDate, optOutDate, id);

    syncSuppressionForCustomer({
      customerId: id,
      fullName: existing.full_name,
      contactNumber: existing.contact_number,
      normalizedPhone: existing.normalized_phone,
      consent: nextConsent,
      reason,
    });

    const updated = db
      .prepare(`SELECT ${CUSTOMER_SELECT_COLUMNS} FROM customers WHERE id = ?`)
      .get(id) as unknown as CustomerDbRow;

    if (nextConsent === 'no') {
      logActivity(
        req.admin!.email,
        'customer_opted_out',
        `Marked ${existing.full_name || existing.contact_number} as opted out and added to suppression list.`
      );
    } else {
      logActivity(
        req.admin!.email,
        'consent_updated',
        `Updated WhatsApp marketing preferences for ${existing.full_name || existing.contact_number}.`
      );
    }

    res.json({
      customer: mapCustomerRow(updated),
      stats: getCustomerStats(),
    });
  });

  app.delete('/api/customers/:id', requireAdmin, (req: AuthedRequest, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'Invalid customer ID.' });
      return;
    }
    const existing = db
      .prepare('SELECT customer_code, full_name, contact_number FROM customers WHERE id = ?')
      .get(id) as { customer_code: string; full_name: string; contact_number: string } | undefined;

    const info = db.prepare('DELETE FROM customers WHERE id = ?').run(id);
    if (info.changes === 0) {
      res.status(404).json({ error: 'Customer record not found.' });
      return;
    }

    logActivity(
      req.admin!.email,
      'customer_deleted',
      `Deleted customer ${existing?.customer_code ?? id} (${existing?.full_name || existing?.contact_number || ''}).`
    );

    res.json({
      deleted: true,
      id,
      stats: getCustomerStats(),
    });
  });

  // Protected WhatsApp Marketing Routes
  app.get('/api/marketing/dashboard', requireAdmin, (_req, res) => {
    const summary = getMarketingDashboardSummary();
    const settings = getMarketingSettings();
    const campaignRows = db
      .prepare(`
        SELECT id, campaign_code, name, message_text, offer_details, website_link,
               media_meta_json, sender_whatsapp, provider_mode, selected_count, status,
               created_at, updated_at
        FROM marketing_campaigns
        ORDER BY datetime(created_at) DESC, id DESC
      `)
      .all() as unknown as Array<Parameters<typeof mapCampaignRow>[0]>;

    const campaigns = campaignRows.map(mapCampaignRow);

    const suppressionRows = db
      .prepare(`
        SELECT id, customer_id, customer_name, contact_number, normalized_phone, reason, opted_out_at
        FROM suppression_list
        ORDER BY datetime(opted_out_at) DESC, id DESC
      `)
      .all() as unknown as Array<{
      id: number;
      customer_id: number | null;
      customer_name: string;
      contact_number: string;
      normalized_phone: string;
      reason: string;
      opted_out_at: string;
    }>;

    const suppressionList: SuppressionEntry[] = suppressionRows.map((s) => ({
      id: s.id,
      customerId: s.customer_id,
      customerName: s.customer_name,
      contactNumber: s.contact_number,
      normalizedPhone: s.normalized_phone,
      reason: s.reason,
      optedOutAt: s.opted_out_at,
    }));

    const logRows = db
      .prepare(
        'SELECT id, actor_email, action, summary, created_at FROM activity_logs ORDER BY id DESC LIMIT 40'
      )
      .all() as unknown as Array<{
      id: number;
      actor_email: string;
      action: string;
      summary: string;
      created_at: string;
    }>;

    const activityLogs: ActivityLogEntry[] = logRows.map((l) => ({
      id: l.id,
      actorEmail: l.actor_email,
      action: l.action,
      summary: l.summary,
      createdAt: l.created_at,
    }));

    res.json({
      summary,
      settings,
      campaigns,
      suppressionList,
      activityLogs,
    });
  });

  app.put('/api/marketing/settings', requireAdmin, (req: AuthedRequest, res) => {
    const body = req.body as Record<string, unknown> | null;
    const rawNumber =
      typeof body?.businessWhatsAppNumber === 'string'
        ? body.businessWhatsAppNumber.trim()
        : typeof body?.personalWhatsAppNumber === 'string'
          ? body.personalWhatsAppNumber.trim()
          : '';
    const rawCountry = typeof body?.countryCode === 'string' ? body.countryCode.trim() : '+91';
    const countryCode = normalizeCountryCode(rawCountry);
    const providerMode: WhatsAppProviderMode =
      body?.providerMode === 'business_cloud_api'
        ? 'business_cloud_api'
        : 'business_app_click_to_chat';

    const businessName =
      typeof body?.businessName === 'string' && body.businessName.trim()
        ? body.businessName.trim().slice(0, 120)
        : 'MM Mart';
    const phoneNumberId =
      typeof body?.phoneNumberId === 'string' ? body.phoneNumberId.trim() : '';
    const wabaId = typeof body?.wabaId === 'string' ? body.wabaId.trim() : '';
    const defaultTemplateName =
      typeof body?.defaultTemplateName === 'string'
        ? body.defaultTemplateName.trim().slice(0, 120)
        : '';
    const defaultTemplateLanguage =
      typeof body?.defaultTemplateLanguage === 'string' && body.defaultTemplateLanguage.trim()
        ? body.defaultTemplateLanguage.trim().slice(0, 20)
        : 'en_US';
    const newAccessToken =
      typeof body?.accessToken === 'string' ? body.accessToken.trim() : '';
    const clearAccessToken = body?.clearAccessToken === true;

    if (phoneNumberId && !/^\d{5,30}$/.test(phoneNumberId)) {
      res.status(400).json({
        error: 'WhatsApp Business Phone Number ID must contain 5 to 30 digits.',
      });
      return;
    }
    if (wabaId && !/^\d{5,30}$/.test(wabaId)) {
      res.status(400).json({
        error: 'WhatsApp Business Account ID (WABA ID) must contain 5 to 30 digits.',
      });
      return;
    }

    const existingRow = db
      .prepare('SELECT business_config_json FROM marketing_settings WHERE id = 1')
      .get() as { business_config_json: string } | undefined;
    const existingConfig = parseBusinessConfig(existingRow?.business_config_json);

    const envToken = (process.env.WHATSAPP_BUSINESS_ACCESS_TOKEN ?? '').trim();
    const envPhoneId = (process.env.WHATSAPP_BUSINESS_PHONE_NUMBER_ID ?? '').trim();

    const effectiveToken = clearAccessToken
      ? ''
      : newAccessToken || (existingConfig.accessToken ?? '');
    const effectivePhoneId = phoneNumberId || envPhoneId;

    if (providerMode === 'business_cloud_api') {
      if (!effectivePhoneId) {
        res.status(400).json({
          error:
            'Enter your WhatsApp Business Phone Number ID to enable WhatsApp Business Cloud API mode.',
        });
        return;
      }
      if (!effectiveToken && !envToken) {
        res.status(400).json({
          error:
            'Enter your WhatsApp Business Cloud API Access Token (or set WHATSAPP_BUSINESS_ACCESS_TOKEN on the server).',
        });
        return;
      }
    }

    let formattedDigits = '';
    if (rawNumber.length > 0) {
      if (!/^[+\d\s()-]+$/.test(rawNumber)) {
        res.status(400).json({
          error:
            'WhatsApp Business number can only contain digits, +, spaces, hyphens, or parentheses.',
        });
        return;
      }
      const { digits } = formatWhatsAppE164(rawNumber, countryCode);
      if (digits.length < 10 || digits.length > 15) {
        res.status(400).json({
          error: 'Please enter a valid mobile number with country code (10–15 digits total).',
        });
        return;
      }
      formattedDigits = digits;
    }

    const nextConfig: StoredBusinessConfig = {
      businessName,
      phoneNumberId,
      wabaId,
      defaultTemplateName,
      defaultTemplateLanguage,
      accessToken: effectiveToken,
    };

    db.prepare(`
      UPDATE marketing_settings
      SET personal_whatsapp_number = ?,
          country_code = ?,
          normalized_whatsapp = ?,
          provider_mode = ?,
          business_config_json = ?,
          updated_at = datetime('now')
      WHERE id = 1
    `).run(rawNumber, countryCode, formattedDigits, providerMode, JSON.stringify(nextConfig));

    const updated = getMarketingSettings();
    logActivity(
      req.admin!.email,
      'whatsapp_settings_updated',
      `Updated WhatsApp Business configuration (${updated.providerMode === 'business_cloud_api' ? 'Business Cloud API' : 'WhatsApp Business App'}${updated.formattedWhatsAppNumber ? ` · ${updated.formattedWhatsAppNumber}` : ''}).`
    );

    res.json({ settings: updated });
  });

  app.post('/api/marketing/campaigns', requireAdmin, (req: AuthedRequest, res) => {
    const body = req.body as Record<string, unknown> | null;
    const name = typeof body?.name === 'string' ? body.name.trim().replace(/\s+/g, ' ') : '';
    const messageText = typeof body?.messageText === 'string' ? body.messageText.trim() : '';
    const offerDetails = typeof body?.offerDetails === 'string' ? body.offerDetails.trim() : '';
    const websiteLink = typeof body?.websiteLink === 'string' ? body.websiteLink.trim() : '';
    const recipientIdsRaw = Array.isArray(body?.recipientIds) ? body!.recipientIds : [];
    const mediaItemsRaw = Array.isArray(body?.mediaItems) ? body!.mediaItems : [];

    if (name.length < 3 || name.length > 120) {
      res.status(400).json({ error: 'Campaign name must be between 3 and 120 characters.' });
      return;
    }
    if (messageText.length < 3 || messageText.length > 2000) {
      res.status(400).json({ error: 'Promotional message text must be between 3 and 2000 characters.' });
      return;
    }
    if (offerDetails.length > 500) {
      res.status(400).json({ error: 'Offer details cannot exceed 500 characters.' });
      return;
    }
    if (websiteLink && !isValidHttpUrl(websiteLink)) {
      res.status(400).json({ error: 'Website link must start with http:// or https://.' });
      return;
    }

    const recipientIds = Array.from(
      new Set(
        recipientIdsRaw
          .map((id) => Number(id))
          .filter((id) => Number.isInteger(id) && id > 0)
      )
    );
    if (recipientIds.length === 0) {
      res.status(400).json({ error: 'Select at least one eligible customer to create a campaign.' });
      return;
    }

    // Duplicate campaign prevention
    const signature = crypto
      .createHash('sha256')
      .update(
        `${name.toLowerCase()}::${messageText.toLowerCase()}::${offerDetails.toLowerCase()}::${websiteLink.toLowerCase()}`
      )
      .digest('hex');

    const dupCampaign = db
      .prepare(
        'SELECT campaign_code, name FROM marketing_campaigns WHERE LOWER(name) = LOWER(?) OR normalized_signature = ?'
      )
      .get(name, signature) as { campaign_code: string; name: string } | undefined;

    if (dupCampaign) {
      res.status(409).json({
        error: `Duplicate campaign prevented: "${dupCampaign.name}" (${dupCampaign.campaign_code}) already exists with the same campaign name or identical content.`,
      });
      return;
    }

    // Validate every selected customer has explicit WhatsApp consent and is NOT suppressed
    const placeholders = recipientIds.map(() => '?').join(', ');
    const eligibleRows = db
      .prepare(`
        SELECT ${CUSTOMER_SELECT_COLUMNS}
        FROM customers
        WHERE id IN (${placeholders})
          AND whatsapp_consent = 'yes'
          AND NOT EXISTS (
            SELECT 1 FROM suppression_list s WHERE s.normalized_phone = customers.normalized_phone
          )
      `)
      .all(...recipientIds) as unknown as CustomerDbRow[];

    if (eligibleRows.length === 0) {
      res.status(400).json({
        error:
          'None of the selected customers have active WhatsApp marketing consent. Opted-out customers are excluded.',
      });
      return;
    }

    if (eligibleRows.length !== recipientIds.length) {
      res.status(400).json({
        error:
          'One or more selected customers have opted out or lack WhatsApp marketing consent. Refresh selection and try again.',
      });
      return;
    }

    const sanitizedMedia: CampaignMediaItem[] = mediaItemsRaw
      .filter((m): m is Record<string, unknown> => Boolean(m && typeof m === 'object'))
      .slice(0, 10)
      .map((m) => ({
        id: typeof m.id === 'string' ? m.id.slice(0, 64) : crypto.randomUUID(),
        name: typeof m.name === 'string' ? m.name.slice(0, 120) : 'media',
        mimeType: typeof m.mimeType === 'string' ? m.mimeType.slice(0, 64) : 'image/png',
        size: typeof m.size === 'number' && Number.isFinite(m.size) ? m.size : 0,
        kind: m.kind === 'video' ? 'video' : 'image',
        url: typeof m.url === 'string' && m.url.startsWith('/api/marketing/media/') ? m.url : undefined,
      }));

    const settings = getMarketingSettings();
    const tempCode = `CMP-TMP-${crypto.randomBytes(5).toString('hex')}`;

    let campaignId = 0;
    db.exec('BEGIN IMMEDIATE;');
    try {
      const insertCamp = db
        .prepare(`
          INSERT INTO marketing_campaigns (
            campaign_code, name, normalized_signature, message_text, offer_details, website_link,
            media_meta_json, sender_whatsapp, provider_mode, selected_count, status
          )
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'in_progress')
        `)
        .run(
          tempCode,
          name,
          signature,
          messageText,
          offerDetails,
          websiteLink,
          JSON.stringify(sanitizedMedia),
          settings.formattedWhatsAppNumber,
          settings.providerMode,
          eligibleRows.length
        );

      campaignId = Number(insertCamp.lastInsertRowid);
      const campaignCode = `CMP-${String(1000 + campaignId)}`;
      db.prepare('UPDATE marketing_campaigns SET campaign_code = ? WHERE id = ?').run(
        campaignCode,
        campaignId
      );

      const insertRecipient = db.prepare(`
        INSERT INTO campaign_recipients (
          campaign_id, customer_id, customer_name, contact_number, normalized_phone,
          status, delivery_status
        )
        VALUES (?, ?, ?, ?, ?, 'pending', ?)
      `);
      const defaultDeliveryStatus =
        settings.providerMode === 'business_cloud_api' ? 'queued' : 'manual_business_app';

      for (const customer of eligibleRows) {
        insertRecipient.run(
          campaignId,
          customer.id,
          customer.full_name,
          customer.contact_number,
          customer.normalized_phone,
          defaultDeliveryStatus
        );
      }

      db.exec('COMMIT;');
    } catch (err) {
      db.exec('ROLLBACK;');
      throw err;
    }

    const campaignRow = db
      .prepare(`
        SELECT id, campaign_code, name, message_text, offer_details, website_link,
               media_meta_json, sender_whatsapp, provider_mode, selected_count, status,
               created_at, updated_at
        FROM marketing_campaigns
        WHERE id = ?
      `)
      .get(campaignId) as unknown as Parameters<typeof mapCampaignRow>[0];

    const campaign = mapCampaignRow(campaignRow);
    const recipients = getCampaignRecipients(campaignId);

    logActivity(
      req.admin!.email,
      'campaign_created',
      `Created WhatsApp campaign ${campaign.campaignCode} ("${campaign.name}") with ${recipients.length} consented recipients.`
    );

    res.status(201).json({
      campaign,
      recipients,
      summary: getMarketingDashboardSummary(),
    });
  });

  app.get('/api/marketing/campaigns/:id', requireAdmin, (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'Invalid campaign ID.' });
      return;
    }
    const row = db
      .prepare(`
        SELECT id, campaign_code, name, message_text, offer_details, website_link,
               media_meta_json, sender_whatsapp, provider_mode, selected_count, status,
               created_at, updated_at
        FROM marketing_campaigns
        WHERE id = ?
      `)
      .get(id) as unknown as Parameters<typeof mapCampaignRow>[0] | undefined;

    if (!row) {
      res.status(404).json({ error: 'Campaign not found.' });
      return;
    }

    res.json({
      campaign: mapCampaignRow(row),
      recipients: getCampaignRecipients(id),
    });
  });

  app.patch('/api/marketing/campaigns/:id/recipients/:recipientId', requireAdmin, (req: AuthedRequest, res) => {
    const campaignId = Number(req.params.id);
    const recipientId = Number(req.params.recipientId);
    if (!Number.isInteger(campaignId) || campaignId <= 0 || !Number.isInteger(recipientId) || recipientId <= 0) {
      res.status(400).json({ error: 'Invalid campaign or recipient ID.' });
      return;
    }

    const existing = db
      .prepare(
        'SELECT id, customer_name, contact_number, status, initiated_at FROM campaign_recipients WHERE id = ? AND campaign_id = ?'
      )
      .get(recipientId, campaignId) as
      | { id: number; customer_name: string; contact_number: string; status: string; initiated_at: string | null }
      | undefined;

    if (!existing) {
      res.status(404).json({ error: 'Campaign recipient not found.' });
      return;
    }

    const body = req.body as Record<string, unknown> | null;
    const nextStatus = body?.status;
    if (
      nextStatus !== 'pending' &&
      nextStatus !== 'opened' &&
      nextStatus !== 'handed_off' &&
      nextStatus !== 'failed' &&
      nextStatus !== 'not_processed'
    ) {
      res.status(400).json({ error: 'Invalid recipient status.' });
      return;
    }

    const notes = typeof body?.notes === 'string' ? body.notes.trim().slice(0, 250) : '';
    const initiatedAt =
      existing.initiated_at ??
      (nextStatus === 'opened' || nextStatus === 'handed_off' || nextStatus === 'failed'
        ? new Date().toISOString()
        : null);

    // Personal WhatsApp never claims delivery receipts merely from opening or handing off
    db.prepare(`
      UPDATE campaign_recipients
      SET status = ?,
          notes = ?,
          initiated_at = ?,
          updated_at = datetime('now')
      WHERE id = ? AND campaign_id = ?
    `).run(nextStatus, notes, initiatedAt, recipientId, campaignId);

    const remainingPending = db
      .prepare("SELECT COUNT(*) AS cnt FROM campaign_recipients WHERE campaign_id = ? AND status = 'pending'")
      .get(campaignId) as { cnt: number };

    const nextCampaignStatus = Number(remainingPending.cnt) === 0 ? 'completed' : 'in_progress';
    db.prepare(
      "UPDATE marketing_campaigns SET status = ?, updated_at = datetime('now') WHERE id = ?"
    ).run(nextCampaignStatus, campaignId);

    const campaignRow = db
      .prepare(`
        SELECT id, campaign_code, name, message_text, offer_details, website_link,
               media_meta_json, sender_whatsapp, provider_mode, selected_count, status,
               created_at, updated_at
        FROM marketing_campaigns
        WHERE id = ?
      `)
      .get(campaignId) as unknown as Parameters<typeof mapCampaignRow>[0];

    const label = existing.customer_name || existing.contact_number;
    if (nextStatus === 'opened') {
      logActivity(
        req.admin!.email,
        'campaign_recipient_opened',
        `Opened WhatsApp chat for ${label} in campaign ${campaignRow.campaign_code}.`
      );
    } else if (nextStatus === 'handed_off') {
      logActivity(
        req.admin!.email,
        'campaign_recipient_handed_off',
        `Admin confirmed manual send for ${label} in campaign ${campaignRow.campaign_code}.`
      );
    } else if (nextStatus === 'failed') {
      logActivity(
        req.admin!.email,
        'campaign_recipient_failed',
        `Marked sharing attempt failed for ${label} in campaign ${campaignRow.campaign_code}.`
      );
    }

    res.json({
      campaign: mapCampaignRow(campaignRow),
      recipients: getCampaignRecipients(campaignId),
      summary: getMarketingDashboardSummary(),
    });
  });

    // Dispatch via official WhatsApp Business Cloud API
  app.post('/api/marketing/campaigns/:id/dispatch', requireAdmin, async (req: AuthedRequest, res) => {
    const campaignId = Number(req.params.id);
    if (!Number.isInteger(campaignId) || campaignId <= 0) {
      res.status(400).json({ error: 'Invalid campaign ID.' });
      return;
    }

    const row = db
      .prepare(`
        SELECT id, campaign_code, name, message_text, offer_details, website_link,
               media_meta_json, sender_whatsapp, provider_mode, selected_count, status,
               created_at, updated_at
        FROM marketing_campaigns
        WHERE id = ?
      `)
      .get(campaignId) as unknown as Parameters<typeof mapCampaignRow>[0] | undefined;

    if (!row) {
      res.status(404).json({ error: 'Campaign not found.' });
      return;
    }

    const creds = getEffectiveBusinessCredentials();
    const settings = getMarketingSettings();
    if (!creds.phoneNumberId || !/^\d{5,30}$/.test(creds.phoneNumberId) || !creds.accessToken) {
      res.status(400).json({
        error:
          'WhatsApp Business Cloud API credentials (Phone Number ID and Access Token) are required for automated API dispatch. Configure them in WhatsApp Business Settings or use Open WhatsApp Business below.',
      });
      return;
    }

    const pendingRecipients = db
      .prepare(`
        SELECT id, customer_id, customer_name, contact_number, normalized_phone
        FROM campaign_recipients
        WHERE campaign_id = ? AND status IN ('pending', 'failed')
        ORDER BY id ASC
      `)
      .all(campaignId) as unknown as Array<{
      id: number;
      customer_id: number;
      customer_name: string;
      contact_number: string;
      normalized_phone: string;
    }>;

    if (pendingRecipients.length === 0) {
      res.json({
        campaign: mapCampaignRow(row),
        recipients: getCampaignRecipients(campaignId),
        summary: getMarketingDashboardSummary(),
        sentCount: 0,
        failedCount: 0,
      });
      return;
    }

    const checkSuppressed = db.prepare(
      'SELECT id FROM suppression_list WHERE normalized_phone = ?'
    );
    const updateRecipientStmt = db.prepare(`
      UPDATE campaign_recipients
      SET status = ?,
          delivery_status = ?,
          notes = ?,
          initiated_at = COALESCE(initiated_at, ?),
          updated_at = datetime('now')
      WHERE id = ? AND campaign_id = ?
    `);

    const graphEndpoint = `https://graph.facebook.com/v21.0/${encodeURIComponent(
      creds.phoneNumberId
    )}/messages`;

    let sentCount = 0;
    let failedCount = 0;

    for (const rec of pendingRecipients) {
      const nowIso = new Date().toISOString();
      if (checkSuppressed.get(rec.normalized_phone)) {
        updateRecipientStmt.run(
          'not_processed',
          'failed',
          'Excluded: customer opted out prior to dispatch.',
          nowIso,
          rec.id,
          campaignId
        );
        continue;
      }

      const { digits } = formatWhatsAppE164(rec.contact_number, settings.countryCode);
      const textParts: string[] = [];
      if (rec.customer_name.trim()) {
        textParts.push(`Hello ${rec.customer_name.trim()},`);
      }
      textParts.push(row.message_text.trim());
      if (row.offer_details.trim()) {
        textParts.push(`Offer: ${row.offer_details.trim()}`);
      }
      if (row.website_link.trim()) {
        textParts.push(`Link: ${row.website_link.trim()}`);
      }
      textParts.push(`— ${settings.businessName || 'MM Mart'}`);
      const fullBody = textParts.join('\n\n');

      const graphPayload = settings.defaultTemplateName
        ? {
            messaging_product: 'whatsapp',
            to: digits,
            type: 'template',
            template: {
              name: settings.defaultTemplateName,
              language: { code: settings.defaultTemplateLanguage || 'en_US' },
            },
          }
        : {
            messaging_product: 'whatsapp',
            recipient_type: 'individual',
            to: digits,
            type: 'text',
            text: {
              preview_url: Boolean(row.website_link.trim()),
              body: fullBody,
            },
          };

      try {
        const apiRes = await fetch(graphEndpoint, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${creds.accessToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify(graphPayload),
        });
        const json = (await apiRes.json().catch(() => ({}))) as {
          messages?: Array<{ id?: string }>;
          error?: { message?: string };
        };

        if (apiRes.ok && Array.isArray(json.messages) && json.messages[0]?.id) {
          sentCount += 1;
          updateRecipientStmt.run(
            'handed_off',
            'sent',
            `WhatsApp Business API ID: ${String(json.messages[0].id).slice(0, 120)}`,
            nowIso,
            rec.id,
            campaignId
          );
        } else {
          failedCount += 1;
          const errMsg =
            typeof json?.error?.message === 'string'
              ? json.error.message
              : `Meta API returned HTTP ${apiRes.status}`;
          updateRecipientStmt.run(
            'failed',
            'failed',
            errMsg.slice(0, 240),
            nowIso,
            rec.id,
            campaignId
          );
        }
      } catch (err) {
        failedCount += 1;
        updateRecipientStmt.run(
          'failed',
          'failed',
          (err instanceof Error ? err.message : 'Network error calling WhatsApp Business API').slice(
            0,
            240
          ),
          nowIso,
          rec.id,
          campaignId
        );
      }
    }

    const remainingPending = db
      .prepare("SELECT COUNT(*) AS cnt FROM campaign_recipients WHERE campaign_id = ? AND status = 'pending'")
      .get(campaignId) as { cnt: number };

    const nextStatus = Number(remainingPending.cnt) === 0 ? 'completed' : 'in_progress';
    db.prepare(
      "UPDATE marketing_campaigns SET status = ?, provider_mode = 'business_cloud_api', updated_at = datetime('now') WHERE id = ?"
    ).run(nextStatus, campaignId);

    const updatedCampaignRow = db
      .prepare(`
        SELECT id, campaign_code, name, message_text, offer_details, website_link,
               media_meta_json, sender_whatsapp, provider_mode, selected_count, status,
               created_at, updated_at
        FROM marketing_campaigns
        WHERE id = ?
      `)
      .get(campaignId) as unknown as Parameters<typeof mapCampaignRow>[0];

    logActivity(
      req.admin!.email,
      'campaign_business_api_dispatch',
      `Dispatched campaign ${row.campaign_code} via WhatsApp Business Cloud API (${sentCount} sent, ${failedCount} failed).`
    );

    res.json({
      campaign: mapCampaignRow(updatedCampaignRow),
      recipients: getCampaignRecipients(campaignId),
      summary: getMarketingDashboardSummary(),
      sentCount,
      failedCount,
    });
  });

  app.post('/api/marketing/campaigns/:id/complete', requireAdmin, (req: AuthedRequest, res) => {
    const campaignId = Number(req.params.id);
    if (!Number.isInteger(campaignId) || campaignId <= 0) {
      res.status(400).json({ error: 'Invalid campaign ID.' });
      return;
    }

    const existing = db
      .prepare('SELECT id, campaign_code, name FROM marketing_campaigns WHERE id = ?')
      .get(campaignId) as { id: number; campaign_code: string; name: string } | undefined;

    if (!existing) {
      res.status(404).json({ error: 'Campaign not found.' });
      return;
    }

    db.prepare(`
      UPDATE campaign_recipients
      SET status = 'not_processed',
          updated_at = datetime('now')
      WHERE campaign_id = ? AND status = 'pending'
    `).run(campaignId);

    db.prepare(
      "UPDATE marketing_campaigns SET status = 'completed', updated_at = datetime('now') WHERE id = ?"
    ).run(campaignId);

    const campaignRow = db
      .prepare(`
        SELECT id, campaign_code, name, message_text, offer_details, website_link,
               media_meta_json, sender_whatsapp, provider_mode, selected_count, status,
               created_at, updated_at
        FROM marketing_campaigns
        WHERE id = ?
      `)
      .get(campaignId) as unknown as Parameters<typeof mapCampaignRow>[0];

    logActivity(
      req.admin!.email,
      'campaign_completed',
      `Finalized campaign ${existing.campaign_code} ("${existing.name}").`
    );

    res.json({
      campaign: mapCampaignRow(campaignRow),
      recipients: getCampaignRecipients(campaignId),
      summary: getMarketingDashboardSummary(),
    });
  });

  // Unmatched API routes must return JSON 404
  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'API endpoint not found.' });
  });

  const httpServer = http.createServer(app);

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: process.env.DISABLE_HMR === 'true' ? false : { server: httpServer },
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.use((_req, res) => {
      res.sendFile(path.resolve(distDir, 'index.html'));
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`MM Mart Customer Management System running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
