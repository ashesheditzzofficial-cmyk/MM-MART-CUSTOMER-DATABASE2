import { formatPhoneWithCountryCode, isValidHttpUrl, normalizeCountryCode } from '../services/whatsappProvider';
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

const DB_NAME = 'MMMartCustomerDB';
const DB_VERSION = 2;
const STORE_CUSTOMERS = 'customers';
const STORE_ADMIN = 'admin';
const STORE_SUPPRESSION = 'suppression_list';
const STORE_MARKETING_SETTINGS = 'marketing_settings';
const STORE_CAMPAIGNS = 'marketing_campaigns';
const STORE_RECIPIENTS = 'campaign_recipients';
const STORE_ACTIVITY_LOGS = 'activity_logs';
const STORE_MEDIA = 'campaign_media_files';

interface StoredAdminRecord {
  id: 'primary';
  name: string;
  email: string;
  passwordHash: string;
  salt: string;
  createdAt: string;
}

interface StoredCustomerRecord {
  id: number;
  customerCode: string;
  fullName: string;
  contactNumber: string;
  normalizedPhone: string;
  address?: string;
  whatsappConsent?: ConsentStatus;
  whatsappVerified?: ConsentStatus;
  marketingConsentDate?: string | null;
  marketingOptOutDate?: string | null;
  createdAt: string;
  updatedAt: string;
}

interface StoredCampaignRecord {
  id: number;
  campaignCode: string;
  name: string;
  normalizedSignature: string;
  messageText: string;
  offerDetails: string;
  websiteLink: string;
  mediaItems: CampaignMediaItem[];
  senderWhatsApp: string;
  providerMode: WhatsAppProviderMode;
  selectedCount: number;
  status: MarketingCampaign['status'];
  createdAt: string;
  updatedAt: string;
}

interface StoredMediaRecord {
  id: string;
  name: string;
  mimeType: string;
  size: number;
  kind: 'image' | 'video';
  blob: Blob;
}

let activeBrowserSession: { token: string; admin: AdminProfile } | null = null;

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB is not supported in this browser.'));
      return;
    }
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_CUSTOMERS)) {
        const store = db.createObjectStore(STORE_CUSTOMERS, {
          keyPath: 'id',
          autoIncrement: true,
        });
        store.createIndex('normalizedPhone', 'normalizedPhone', { unique: true });
      }
      if (!db.objectStoreNames.contains(STORE_ADMIN)) {
        db.createObjectStore(STORE_ADMIN, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE_SUPPRESSION)) {
        const sup = db.createObjectStore(STORE_SUPPRESSION, {
          keyPath: 'id',
          autoIncrement: true,
        });
        sup.createIndex('normalizedPhone', 'normalizedPhone', { unique: true });
      }
      if (!db.objectStoreNames.contains(STORE_MARKETING_SETTINGS)) {
        db.createObjectStore(STORE_MARKETING_SETTINGS, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE_CAMPAIGNS)) {
        db.createObjectStore(STORE_CAMPAIGNS, { keyPath: 'id', autoIncrement: true });
      }
      if (!db.objectStoreNames.contains(STORE_RECIPIENTS)) {
        const rec = db.createObjectStore(STORE_RECIPIENTS, {
          keyPath: 'id',
          autoIncrement: true,
        });
        rec.createIndex('campaignId', 'campaignId', { unique: false });
      }
      if (!db.objectStoreNames.contains(STORE_ACTIVITY_LOGS)) {
        db.createObjectStore(STORE_ACTIVITY_LOGS, { keyPath: 'id', autoIncrement: true });
      }
      if (!db.objectStoreNames.contains(STORE_MEDIA)) {
        db.createObjectStore(STORE_MEDIA, { keyPath: 'id' });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () =>
      reject(request.error ?? new Error('Failed to open local database.'));
  });
}

function toHex(buffer: ArrayBuffer | Uint8Array): string {
  const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

function randomHex(byteLength: number): string {
  const bytes = new Uint8Array(byteLength);
  crypto.getRandomValues(bytes);
  return toHex(bytes);
}

async function hashPasswordPBKDF2(password: string, saltHex: string): Promise<string> {
  const encoder = new TextEncoder();
  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    encoder.encode(password),
    'PBKDF2',
    false,
    ['deriveBits']
  );
  const derived = await crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt: encoder.encode(saltHex),
      iterations: 100000,
      hash: 'SHA-256',
    },
    keyMaterial,
    256
  );
  return toHex(derived);
}

function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

function normalizePhone(raw: string): string {
  return raw.replace(/\D/g, '');
}

function getAllFromStore<T>(db: IDBDatabase, storeName: string): Promise<T[]> {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readonly');
    const req = tx.objectStore(storeName).getAll();
    req.onsuccess = () => resolve((req.result as T[]) ?? []);
    req.onerror = () => reject(req.error ?? new Error(`Failed to read ${storeName}.`));
  });
}

function computeStats(customers: Customer[], suppressionPhones: Set<string>): CustomerStats {
  const now = new Date();
  const todayStr = now.toISOString().slice(0, 10);
  const sevenDaysAgo = Date.now() - 7 * 24 * 60 * 60 * 1000;
  let addedToday = 0;
  let recent7Days = 0;
  let withName = 0;
  let withConsent = 0;
  let eligibleContacts = 0;

  for (const c of customers) {
    if (c.fullName.trim().length > 0) withName += 1;
    if (c.whatsappConsent === 'yes') {
      withConsent += 1;
      if (!suppressionPhones.has(c.normalizedPhone)) {
        eligibleContacts += 1;
      }
    }

    const createdMs = Date.parse(c.createdAt);
    if (!Number.isNaN(createdMs)) {
      if (new Date(createdMs).toISOString().slice(0, 10) === todayStr) {
        addedToday += 1;
      }
      if (createdMs >= sevenDaysAgo) {
        recent7Days += 1;
      }
    }
  }

  return {
    total: customers.length,
    addedToday,
    recent7Days,
    withName,
    withConsent,
    eligibleContacts,
  };
}

function validatePayload(payload: CustomerFormPayload): {
  fullName: string;
  contactNumber: string;
  normalizedPhone: string;
  whatsappConsent: ConsentStatus;
} {
  const fullName = payload.fullName.trim().replace(/\s+/g, ' ');
  const contactNumber = payload.contactNumber.trim();
  const whatsappConsent: ConsentStatus = payload.whatsappConsent === 'yes' ? 'yes' : 'no';

  if (fullName.length > 120) {
    throw new Error('Customer name cannot exceed 120 characters.');
  }
  if (contactNumber.length < 7 || contactNumber.length > 25 || !/^[+\d\s()-]+$/.test(contactNumber)) {
    throw new Error('Please enter a valid contact number.');
  }
  const normalized = normalizePhone(contactNumber);
  if (normalized.length < 7 || normalized.length > 15) {
    throw new Error('Contact number must contain between 7 and 15 digits.');
  }

  return {
    fullName,
    contactNumber,
    normalizedPhone: normalized,
    whatsappConsent,
  };
}

async function getAllCustomersFromDb(db: IDBDatabase): Promise<Customer[]> {
  const raw = await getAllFromStore<StoredCustomerRecord>(db, STORE_CUSTOMERS);
  const items: Customer[] = raw.map((r) => ({
    id: r.id,
    customerCode: r.customerCode,
    fullName: r.fullName ?? '',
    contactNumber: r.contactNumber,
    normalizedPhone: r.normalizedPhone,
    whatsappConsent: r.whatsappConsent === 'yes' ? 'yes' : 'no',
    marketingConsentDate: r.marketingConsentDate ?? null,
    marketingOptOutDate: r.marketingOptOutDate ?? null,
    createdAt: r.createdAt,
    updatedAt: r.updatedAt,
  }));
  items.sort((a, b) => b.id - a.id);
  return items;
}

async function getSuppressionListFromDb(db: IDBDatabase): Promise<SuppressionEntry[]> {
  const list = await getAllFromStore<SuppressionEntry>(db, STORE_SUPPRESSION);
  list.sort((a, b) => b.id - a.id);
  return list;
}

async function addLocalLog(
  db: IDBDatabase,
  actorEmail: string,
  action: string,
  summary: string
): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_ACTIVITY_LOGS, 'readwrite');
    tx.objectStore(STORE_ACTIVITY_LOGS).add({
      actorEmail,
      action,
      summary,
      createdAt: new Date().toISOString(),
    });
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('Failed to write activity log.'));
  });
}

function getAdminFromDb(db: IDBDatabase): Promise<StoredAdminRecord | undefined> {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_ADMIN, 'readonly');
    const req = tx.objectStore(STORE_ADMIN).get('primary');
    req.onsuccess = () => resolve(req.result as StoredAdminRecord | undefined);
    req.onerror = () => reject(req.error ?? new Error('Failed to read admin configuration.'));
  });
}

export async function localFetchAuthStatus(): Promise<AuthStatusResponse> {
  const db = await openDatabase();
  const admin = await getAdminFromDb(db);
  return {
    needsSetup: !admin,
    usesEnvPasscode: false,
  };
}

export async function localSetupAdmin(payload: {
  name: string;
  email: string;
  password: string;
}): Promise<AuthSuccessResponse> {
  const db = await openDatabase();
  const existing = await getAdminFromDb(db);
  if (existing) {
    throw new Error('Administrator account has already been configured.');
  }
  const salt = randomHex(16);
  const passwordHash = await hashPasswordPBKDF2(payload.password, salt);
  const record: StoredAdminRecord = {
    id: 'primary',
    name: payload.name.trim(),
    email: payload.email.trim().toLowerCase(),
    passwordHash,
    salt,
    createdAt: new Date().toISOString(),
  };

  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_ADMIN, 'readwrite');
    tx.objectStore(STORE_ADMIN).add(record);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('Failed to save administrator account.'));
  });

  const token = `local_${randomHex(24)}`;
  const admin: AdminProfile = { name: record.name, email: record.email };
  activeBrowserSession = { token, admin };
  await addLocalLog(db, admin.email, 'admin_setup', 'Administrator account configured.');
  return { token, admin };
}

export async function localLoginAdmin(payload: {
  email: string;
  password: string;
}): Promise<AuthSuccessResponse> {
  const db = await openDatabase();
  const existing = await getAdminFromDb(db);
  if (!existing) {
    throw new Error('Administrator setup has not been completed yet.');
  }
  const emailMatch = constantTimeEqual(
    payload.email.trim().toLowerCase(),
    existing.email
  );
  const candidateHash = await hashPasswordPBKDF2(payload.password, existing.salt);
  const passMatch = constantTimeEqual(candidateHash, existing.passwordHash);
  if (!emailMatch || !passMatch) {
    throw new Error('Invalid email address or password.');
  }

  const token = `local_${randomHex(24)}`;
  const admin: AdminProfile = { name: existing.name, email: existing.email };
  activeBrowserSession = { token, admin };
  await addLocalLog(db, admin.email, 'admin_login', 'Administrator signed in.');
  return { token, admin };
}

export function localLogoutAdmin(): void {
  activeBrowserSession = null;
}

function requireLocalSession(token: string): AdminProfile {
  if (!activeBrowserSession || activeBrowserSession.token !== token) {
    throw new Error('Administrator authentication is required.');
  }
  return activeBrowserSession.admin;
}

export async function localFetchCustomers(
  token: string,
  params: { search?: string; filter?: CustomerFilterMode } = {}
): Promise<{ customers: Customer[]; stats: CustomerStats }> {
  requireLocalSession(token);
  const db = await openDatabase();
  const [all, suppression] = await Promise.all([
    getAllCustomersFromDb(db),
    getSuppressionListFromDb(db),
  ]);
  const supPhones = new Set(suppression.map((s) => s.normalizedPhone));
  const stats = computeStats(all, supPhones);

  const search = (params.search ?? '').trim().toLowerCase();
  const searchDigits = normalizePhone(search);
  const filter = params.filter ?? 'all';

  const filtered = all.filter((c) => {
    if (filter === 'consent_yes' && (c.whatsappConsent !== 'yes' || supPhones.has(c.normalizedPhone))) {
      return false;
    }
    if (filter === 'consent_no' && c.whatsappConsent === 'yes' && !supPhones.has(c.normalizedPhone)) {
      return false;
    }

    if (!search) return true;
    const matchName = c.fullName.toLowerCase().includes(search);
    const matchPhone =
      c.contactNumber.toLowerCase().includes(search) ||
      (searchDigits.length > 0 && c.normalizedPhone.includes(searchDigits));
    const matchCode = c.customerCode.toLowerCase().includes(search);
    return matchName || matchPhone || matchCode;
  });

  return { customers: filtered, stats };
}

export async function localCreateCustomer(
  token: string,
  payload: CustomerFormPayload
): Promise<{ customer: Customer; stats: CustomerStats }> {
  const admin = requireLocalSession(token);
  const clean = validatePayload(payload);
  const db = await openDatabase();
  const [all, suppression] = await Promise.all([
    getAllCustomersFromDb(db),
    getSuppressionListFromDb(db),
  ]);
  const supPhones = new Set(suppression.map((s) => s.normalizedPhone));

  const dup = all.find((c) => c.normalizedPhone === clean.normalizedPhone);
  if (dup) {
    const label = dup.fullName || 'another customer';
    throw new Error(
      `Duplicate mobile number: ${clean.contactNumber} is already registered to ${label}.`
    );
  }

  const isSuppressed = supPhones.has(clean.normalizedPhone);
  const effectiveConsent: ConsentStatus = isSuppressed ? 'no' : clean.whatsappConsent;
  const now = new Date().toISOString();

  const createdId = await new Promise<number>((resolve, reject) => {
    const tx = db.transaction(STORE_CUSTOMERS, 'readwrite');
    const store = tx.objectStore(STORE_CUSTOMERS);
    const req = store.add({
      customerCode: `MM-TMP-${randomHex(4)}`,
      fullName: clean.fullName,
      contactNumber: clean.contactNumber,
      normalizedPhone: clean.normalizedPhone,
      whatsappConsent: effectiveConsent,
      marketingConsentDate: effectiveConsent === 'yes' ? now : null,
      marketingOptOutDate: isSuppressed ? now : null,
      createdAt: now,
      updatedAt: now,
    });
    req.onsuccess = () => resolve(Number(req.result));
    req.onerror = () => reject(req.error ?? new Error('Failed to save customer.'));
  });

  const customer: Customer = {
    id: createdId,
    customerCode: `MM-${1000 + createdId}`,
    fullName: clean.fullName,
    contactNumber: clean.contactNumber,
    normalizedPhone: clean.normalizedPhone,
    whatsappConsent: effectiveConsent,
    marketingConsentDate: effectiveConsent === 'yes' ? now : null,
    marketingOptOutDate: isSuppressed ? now : null,
    createdAt: now,
    updatedAt: now,
  };

  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_CUSTOMERS, 'readwrite');
    tx.objectStore(STORE_CUSTOMERS).put(customer);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('Failed to finalize customer code.'));
  });

  await addLocalLog(
    db,
    admin.email,
    'customer_created',
    `Registered customer ${customer.customerCode} (${customer.fullName || customer.contactNumber}).`
  );

  const updatedAll = await getAllCustomersFromDb(db);
  return { customer, stats: computeStats(updatedAll, supPhones) };
}

export async function localCreateCustomersBatch(
  token: string,
  payloads: CustomerFormPayload[]
): Promise<{ created: Customer[]; stats: CustomerStats }> {
  const admin = requireLocalSession(token);
  if (payloads.length === 0) {
    throw new Error('Please provide at least one customer record to save.');
  }
  const db = await openDatabase();
  const [all, suppression] = await Promise.all([
    getAllCustomersFromDb(db),
    getSuppressionListFromDb(db),
  ]);
  const supPhones = new Set(suppression.map((s) => s.normalizedPhone));
  const seenBatch = new Set<string>();

  const cleanRows = payloads.map((p, idx) => {
    let clean: ReturnType<typeof validatePayload>;
    try {
      clean = validatePayload(p);
    } catch (err) {
      throw new Error(`Row ${idx + 1}: ${err instanceof Error ? err.message : 'Invalid row'}`);
    }
    if (seenBatch.has(clean.normalizedPhone)) {
      throw new Error(
        `Row ${idx + 1}: Duplicate contact number ${clean.contactNumber} appears more than once in this batch.`
      );
    }
    seenBatch.add(clean.normalizedPhone);
    const existing = all.find((c) => c.normalizedPhone === clean.normalizedPhone);
    if (existing) {
      throw new Error(
        `Row ${idx + 1}: Duplicate mobile number ${clean.contactNumber} is already registered to ${existing.fullName || 'another customer'}.`
      );
    }
    return clean;
  });

  const created: Customer[] = [];
  for (const item of cleanRows) {
    const now = new Date().toISOString();
    const isSuppressed = supPhones.has(item.normalizedPhone);
    const effectiveConsent: ConsentStatus = isSuppressed ? 'no' : item.whatsappConsent;
    const id = await new Promise<number>((resolve, reject) => {
      const tx = db.transaction(STORE_CUSTOMERS, 'readwrite');
      const req = tx.objectStore(STORE_CUSTOMERS).add({
        customerCode: `MM-TMP-${randomHex(4)}`,
        fullName: item.fullName,
        contactNumber: item.contactNumber,
        normalizedPhone: item.normalizedPhone,
        whatsappConsent: effectiveConsent,
        marketingConsentDate: effectiveConsent === 'yes' ? now : null,
        marketingOptOutDate: isSuppressed ? now : null,
        createdAt: now,
        updatedAt: now,
      });
      req.onsuccess = () => resolve(Number(req.result));
      req.onerror = () => reject(req.error ?? new Error('Failed to save batch customer.'));
    });

    const record: Customer = {
      id,
      customerCode: `MM-${1000 + id}`,
      fullName: item.fullName,
      contactNumber: item.contactNumber,
      normalizedPhone: item.normalizedPhone,
      whatsappConsent: effectiveConsent,
      marketingConsentDate: effectiveConsent === 'yes' ? now : null,
      marketingOptOutDate: isSuppressed ? now : null,
      createdAt: now,
      updatedAt: now,
    };

    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_CUSTOMERS, 'readwrite');
      tx.objectStore(STORE_CUSTOMERS).put(record);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('Failed to update customer code.'));
    });

    created.push(record);
  }

  await addLocalLog(
    db,
    admin.email,
    'customer_batch_created',
    `Batch registered ${created.length} customer records.`
  );

  const updatedAll = await getAllCustomersFromDb(db);
  return { created: created.reverse(), stats: computeStats(updatedAll, supPhones) };
}

async function syncLocalSuppression(
  db: IDBDatabase,
  params: {
    customerId: number;
    fullName: string;
    contactNumber: string;
    normalizedPhone: string;
    consent: ConsentStatus;
    reason?: string;
  }
): Promise<void> {
  const currentList = await getSuppressionListFromDb(db);
  const existing = currentList.find((s) => s.normalizedPhone === params.normalizedPhone);
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_SUPPRESSION, 'readwrite');
    const store = tx.objectStore(STORE_SUPPRESSION);
    if (params.consent === 'yes') {
      if (existing) {
        store.delete(existing.id);
      }
    } else {
      const payload = {
        ...(existing ? { id: existing.id } : {}),
        customerId: params.customerId,
        customerName: params.fullName,
        contactNumber: params.contactNumber,
        normalizedPhone: params.normalizedPhone,
        reason: params.reason || 'Customer requested marketing opt-out',
        optedOutAt: new Date().toISOString(),
      };
      store.put(payload);
    }
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('Failed to sync suppression list.'));
  });
}

export async function localUpdateCustomer(
  token: string,
  id: number,
  payload: CustomerFormPayload
): Promise<{ customer: Customer; stats: CustomerStats }> {
  const admin = requireLocalSession(token);
  const clean = validatePayload(payload);
  const db = await openDatabase();
  const all = await getAllCustomersFromDb(db);

  const existing = all.find((c) => c.id === id);
  if (!existing) {
    throw new Error('Customer record not found.');
  }

  const dup = all.find((c) => c.normalizedPhone === clean.normalizedPhone && c.id !== id);
  if (dup) {
    const label = dup.fullName || 'another customer';
    throw new Error(
      `Duplicate mobile number: ${clean.contactNumber} is already registered to ${label}.`
    );
  }

  const nowIso = new Date().toISOString();
  let consentDate = existing.marketingConsentDate;
  let optOutDate = existing.marketingOptOutDate;
  if (clean.whatsappConsent === 'yes' && existing.whatsappConsent !== 'yes') {
    consentDate = nowIso;
  } else if (clean.whatsappConsent === 'no' && existing.whatsappConsent === 'yes') {
    optOutDate = nowIso;
  }

  const updated: Customer = {
    ...existing,
    fullName: clean.fullName,
    contactNumber: clean.contactNumber,
    normalizedPhone: clean.normalizedPhone,
    whatsappConsent: clean.whatsappConsent,
    marketingConsentDate: consentDate,
    marketingOptOutDate: optOutDate,
    updatedAt: nowIso,
  };

  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_CUSTOMERS, 'readwrite');
    tx.objectStore(STORE_CUSTOMERS).put(updated);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('Failed to update customer.'));
  });

  if (clean.whatsappConsent === 'yes' || existing.whatsappConsent === 'yes') {
    await syncLocalSuppression(db, {
      customerId: id,
      fullName: clean.fullName,
      contactNumber: clean.contactNumber,
      normalizedPhone: clean.normalizedPhone,
      consent: clean.whatsappConsent,
    });
  }

  await addLocalLog(
    db,
    admin.email,
    'customer_updated',
    `Updated customer ${updated.customerCode} (${updated.fullName || updated.contactNumber}).`
  );

  const [updatedAll, suppression] = await Promise.all([
    getAllCustomersFromDb(db),
    getSuppressionListFromDb(db),
  ]);
  return {
    customer: updated,
    stats: computeStats(updatedAll, new Set(suppression.map((s) => s.normalizedPhone))),
  };
}

export async function localUpdateCustomerPreferences(
  token: string,
  id: number,
  payload: { whatsappConsent?: ConsentStatus; reason?: string }
): Promise<{ customer: Customer; stats: CustomerStats }> {
  const admin = requireLocalSession(token);
  const db = await openDatabase();
  const all = await getAllCustomersFromDb(db);
  const existing = all.find((c) => c.id === id);
  if (!existing) throw new Error('Customer record not found.');

  const nextConsent = payload.whatsappConsent ?? existing.whatsappConsent;
  const nowIso = new Date().toISOString();

  const updated: Customer = {
    ...existing,
    whatsappConsent: nextConsent,
    marketingConsentDate:
      nextConsent === 'yes'
        ? existing.whatsappConsent !== 'yes' || !existing.marketingConsentDate
          ? nowIso
          : existing.marketingConsentDate
        : existing.marketingConsentDate,
    marketingOptOutDate: nextConsent === 'no' ? nowIso : existing.marketingOptOutDate,
    updatedAt: nowIso,
  };

  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_CUSTOMERS, 'readwrite');
    tx.objectStore(STORE_CUSTOMERS).put(updated);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('Failed to update customer preferences.'));
  });

  await syncLocalSuppression(db, {
    customerId: id,
    fullName: updated.fullName,
    contactNumber: updated.contactNumber,
    normalizedPhone: updated.normalizedPhone,
    consent: nextConsent,
    reason: payload.reason,
  });

  await addLocalLog(
    db,
    admin.email,
    nextConsent === 'no' ? 'customer_opted_out' : 'consent_updated',
    nextConsent === 'no'
      ? `Marked ${updated.fullName || updated.contactNumber} as opted out and added to suppression list.`
      : `Updated WhatsApp marketing preferences for ${updated.fullName || updated.contactNumber}.`
  );

  const [updatedAll, suppression] = await Promise.all([
    getAllCustomersFromDb(db),
    getSuppressionListFromDb(db),
  ]);
  return {
    customer: updated,
    stats: computeStats(updatedAll, new Set(suppression.map((s) => s.normalizedPhone))),
  };
}

export async function localDeleteCustomer(
  token: string,
  id: number
): Promise<{ deleted: boolean; id: number; stats: CustomerStats }> {
  const admin = requireLocalSession(token);
  const db = await openDatabase();

  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_CUSTOMERS, 'readwrite');
    tx.objectStore(STORE_CUSTOMERS).delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('Failed to delete customer.'));
  });

  await addLocalLog(db, admin.email, 'customer_deleted', `Deleted customer #${id}.`);
  const [updatedAll, suppression] = await Promise.all([
    getAllCustomersFromDb(db),
    getSuppressionListFromDb(db),
  ]);
  return {
    deleted: true,
    id,
    stats: computeStats(updatedAll, new Set(suppression.map((s) => s.normalizedPhone))),
  };
}

async function getLocalSettings(db: IDBDatabase): Promise<WhatsAppMarketingSettings> {
  const row = await new Promise<Record<string, unknown> | undefined>((resolve, reject) => {
    const tx = db.transaction(STORE_MARKETING_SETTINGS, 'readonly');
    const req = tx.objectStore(STORE_MARKETING_SETTINGS).get('primary');
    req.onsuccess = () => resolve(req.result as Record<string, unknown> | undefined);
    req.onerror = () => reject(req.error ?? new Error('Failed to load WhatsApp settings.'));
  });
  return {
    businessWhatsAppNumber:
      typeof row?.businessWhatsAppNumber === 'string'
        ? row.businessWhatsAppNumber
        : typeof row?.personalWhatsAppNumber === 'string'
          ? row.personalWhatsAppNumber
          : '',
    countryCode: typeof row?.countryCode === 'string' && row.countryCode ? row.countryCode : '+91',
    formattedWhatsAppNumber:
      typeof row?.formattedWhatsAppNumber === 'string' ? row.formattedWhatsAppNumber : '',
    providerMode:
      row?.providerMode === 'business_cloud_api'
        ? 'business_cloud_api'
        : 'business_app_click_to_chat',
    businessName: typeof row?.businessName === 'string' && row.businessName ? row.businessName : 'MM Mart',
    phoneNumberId: typeof row?.phoneNumberId === 'string' ? row.phoneNumberId : '',
    wabaId: typeof row?.wabaId === 'string' ? row.wabaId : '',
    defaultTemplateName: typeof row?.defaultTemplateName === 'string' ? row.defaultTemplateName : '',
    defaultTemplateLanguage:
      typeof row?.defaultTemplateLanguage === 'string' && row.defaultTemplateLanguage
        ? row.defaultTemplateLanguage
        : 'en_US',
    hasAccessToken: false,
    accessTokenPreview: '',
    usesEnvCredentials: false,
    updatedAt: typeof row?.updatedAt === 'string' ? row.updatedAt : new Date().toISOString(),
  };
}

function hydrateCampaign(
  row: StoredCampaignRecord,
  allRecipients: CampaignRecipient[]
): MarketingCampaign {
  const recs = allRecipients.filter((r) => r.campaignId === row.id);
  const initiatedCount = recs.filter((r) =>
    ['opened', 'handed_off', 'failed'].includes(r.status)
  ).length;
  const openedCount = recs.filter((r) => r.status === 'opened').length;
  const handedOffCount = recs.filter((r) => r.status === 'handed_off').length;
  const failedCount = recs.filter((r) => r.status === 'failed').length;
  const pendingCount = recs.filter((r) => r.status === 'pending').length;
  const notProcessedCount = recs.filter((r) => r.status === 'not_processed').length;

  return {
    id: row.id,
    campaignCode: row.campaignCode,
    name: row.name,
    messageText: row.messageText,
    offerDetails: row.offerDetails,
    websiteLink: row.websiteLink,
    mediaItems: row.mediaItems ?? [],
    senderWhatsApp: row.senderWhatsApp,
    providerMode:
      row.providerMode === 'business_cloud_api'
        ? 'business_cloud_api'
        : 'business_app_click_to_chat',
    selectedCount: row.selectedCount,
    initiatedCount,
    openedCount,
    handedOffCount,
    failedCount,
    pendingCount,
    notProcessedCount,
    status: row.status,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function buildLocalSummary(
  customers: Customer[],
  suppression: SuppressionEntry[],
  campaigns: StoredCampaignRecord[],
  recipients: CampaignRecipient[]
): MarketingDashboardSummary {
  const supSet = new Set(suppression.map((s) => s.normalizedPhone));
  const stats = computeStats(customers, supSet);
  return {
    totalCustomers: stats.total,
    consentedCustomers: stats.withConsent,
    eligibleContacts: stats.eligibleContacts,
    totalCampaigns: campaigns.length,
    messagesInitiated: recipients.filter((r) =>
      ['opened', 'handed_off', 'failed'].includes(r.status)
    ).length,
    successfulHandoffs: recipients.filter((r) => r.status === 'handed_off').length,
    failedAttempts: recipients.filter((r) => r.status === 'failed').length,
    pendingMessages: recipients.filter((r) =>
      ['pending', 'not_processed'].includes(r.status)
    ).length,
  };
}

export async function localFetchMarketingDashboard(token: string): Promise<{
  summary: MarketingDashboardSummary;
  settings: WhatsAppMarketingSettings;
  campaigns: MarketingCampaign[];
  suppressionList: SuppressionEntry[];
  activityLogs: ActivityLogEntry[];
}> {
  requireLocalSession(token);
  const db = await openDatabase();
  const [customers, suppressionList, settings, rawCampaigns, recipients, logs] =
    await Promise.all([
      getAllCustomersFromDb(db),
      getSuppressionListFromDb(db),
      getLocalSettings(db),
      getAllFromStore<StoredCampaignRecord>(db, STORE_CAMPAIGNS),
      getAllFromStore<CampaignRecipient>(db, STORE_RECIPIENTS),
      getAllFromStore<ActivityLogEntry>(db, STORE_ACTIVITY_LOGS),
    ]);

  rawCampaigns.sort((a, b) => b.id - a.id);
  logs.sort((a, b) => b.id - a.id);

  return {
    summary: buildLocalSummary(customers, suppressionList, rawCampaigns, recipients),
    settings,
    campaigns: rawCampaigns.map((c) => hydrateCampaign(c, recipients)),
    suppressionList,
    activityLogs: logs.slice(0, 40),
  };
}

export async function localSaveMarketingSettings(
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
  }
): Promise<{ settings: WhatsAppMarketingSettings }> {
  const admin = requireLocalSession(token);
  const db = await openDatabase();
  const countryCode = normalizeCountryCode(payload.countryCode || '+91');
  const rawNumber = payload.businessWhatsAppNumber.trim();
  let formattedWhatsAppNumber = '';

  if (rawNumber) {
    if (!/^[+\d\s()-]+$/.test(rawNumber)) {
      throw new Error(
        'WhatsApp Business number can only contain digits, +, spaces, hyphens, or parentheses.'
      );
    }
    const formatted = formatPhoneWithCountryCode(rawNumber, countryCode);
    if (formatted.waDigits.length < 10 || formatted.waDigits.length > 15) {
      throw new Error('Please enter a valid mobile number with country code (10–15 digits total).');
    }
    formattedWhatsAppNumber = formatted.e164;
  }

  const record: WhatsAppMarketingSettings & { id: string } = {
    id: 'primary',
    businessWhatsAppNumber: rawNumber,
    countryCode,
    formattedWhatsAppNumber,
    providerMode: payload.providerMode === 'business_cloud_api' ? 'business_cloud_api' : 'business_app_click_to_chat',
    businessName: (payload.businessName ?? 'MM Mart').trim() || 'MM Mart',
    phoneNumberId: (payload.phoneNumberId ?? '').trim(),
    wabaId: (payload.wabaId ?? '').trim(),
    defaultTemplateName: (payload.defaultTemplateName ?? '').trim(),
    defaultTemplateLanguage: (payload.defaultTemplateLanguage ?? 'en_US').trim() || 'en_US',
    hasAccessToken: false,
    accessTokenPreview: '',
    usesEnvCredentials: false,
    updatedAt: new Date().toISOString(),
  };

  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_MARKETING_SETTINGS, 'readwrite');
    tx.objectStore(STORE_MARKETING_SETTINGS).put(record);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('Failed to save WhatsApp settings.'));
  });

  await addLocalLog(
    db,
    admin.email,
    'whatsapp_settings_updated',
    formattedWhatsAppNumber
      ? `Configured WhatsApp Business number (${formattedWhatsAppNumber}).`
      : 'Updated WhatsApp Business configuration.'
  );

  return { settings: record };
}

export async function localUploadCampaignMedia(
  token: string,
  file: File
): Promise<{ media: CampaignMediaItem }> {
  requireLocalSession(token);
  const kind: 'image' | 'video' = file.type.startsWith('video/') ? 'video' : 'image';
  const id = crypto.randomUUID ? crypto.randomUUID() : randomHex(16);
  const db = await openDatabase();
  const record: StoredMediaRecord = {
    id,
    name: file.name,
    mimeType: file.type,
    size: file.size,
    kind,
    blob: file,
  };
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_MEDIA, 'readwrite');
    tx.objectStore(STORE_MEDIA).put(record);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('Failed to save campaign media.'));
  });

  return {
    media: {
      id,
      name: file.name,
      mimeType: file.type,
      size: file.size,
      kind,
      url: `local-media://${id}`,
    },
  };
}

export async function localFetchCampaignMediaBlob(
  token: string,
  mediaId: string
): Promise<Blob | null> {
  requireLocalSession(token);
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_MEDIA, 'readonly');
    const req = tx.objectStore(STORE_MEDIA).get(mediaId);
    req.onsuccess = () => {
      const rec = req.result as StoredMediaRecord | undefined;
      resolve(rec?.blob ?? null);
    };
    req.onerror = () => reject(req.error ?? new Error('Failed to read media blob.'));
  });
}

export async function localCreateMarketingCampaign(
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
  const admin = requireLocalSession(token);
  const name = payload.name.trim().replace(/\s+/g, ' ');
  const messageText = payload.messageText.trim();
  const offerDetails = payload.offerDetails.trim();
  const websiteLink = payload.websiteLink.trim();
  if (name.length < 3 || name.length > 120) {
    throw new Error('Campaign name must be between 3 and 120 characters.');
  }
  if (messageText.length < 3 || messageText.length > 2000) {
    throw new Error('Promotional message text must be between 3 and 2000 characters.');
  }
  if (websiteLink && !isValidHttpUrl(websiteLink)) {
    throw new Error('Website link must start with http:// or https://.');
  }

  const db = await openDatabase();
  const [customers, suppression, rawCampaigns, settings] = await Promise.all([
    getAllCustomersFromDb(db),
    getSuppressionListFromDb(db),
    getAllFromStore<StoredCampaignRecord>(db, STORE_CAMPAIGNS),
    getLocalSettings(db),
  ]);

  const signature = `${name.toLowerCase()}::${messageText.toLowerCase()}::${offerDetails.toLowerCase()}::${websiteLink.toLowerCase()}`;
  const dup = rawCampaigns.find(
    (c) => c.name.toLowerCase() === name.toLowerCase() || c.normalizedSignature === signature
  );
  if (dup) {
    throw new Error(
      `Duplicate campaign prevented: "${dup.name}" (${dup.campaignCode}) already exists.`
    );
  }

  const supPhones = new Set(suppression.map((s) => s.normalizedPhone));
  const idSet = new Set(payload.recipientIds);
  const selected = customers.filter(
    (c) => idSet.has(c.id) && c.whatsappConsent === 'yes' && !supPhones.has(c.normalizedPhone)
  );
  if (selected.length === 0 || selected.length !== idSet.size) {
    throw new Error('Only customers with active WhatsApp consent can be included.');
  }

  const now = new Date().toISOString();
  const campId = await new Promise<number>((resolve, reject) => {
    const tx = db.transaction(STORE_CAMPAIGNS, 'readwrite');
    const req = tx.objectStore(STORE_CAMPAIGNS).add({
      campaignCode: `CMP-TMP-${randomHex(4)}`,
      name,
      normalizedSignature: signature,
      messageText,
      offerDetails,
      websiteLink,
      mediaItems: payload.mediaItems,
      senderWhatsApp: settings.formattedWhatsAppNumber,
      providerMode: settings.providerMode,
      selectedCount: selected.length,
      status: 'in_progress',
      createdAt: now,
      updatedAt: now,
    });
    req.onsuccess = () => resolve(Number(req.result));
    req.onerror = () => reject(req.error ?? new Error('Failed to create campaign.'));
  });

  const campRecord: StoredCampaignRecord = {
    id: campId,
    campaignCode: `CMP-${1000 + campId}`,
    name,
    normalizedSignature: signature,
    messageText,
    offerDetails,
    websiteLink,
    mediaItems: payload.mediaItems,
    senderWhatsApp: settings.formattedWhatsAppNumber,
    providerMode: settings.providerMode,
    selectedCount: selected.length,
    status: 'in_progress',
    createdAt: now,
    updatedAt: now,
  };

  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_CAMPAIGNS, 'readwrite');
    tx.objectStore(STORE_CAMPAIGNS).put(campRecord);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('Failed to finalize campaign code.'));
  });

  const recipients: CampaignRecipient[] = [];
  for (const cust of selected) {
    const recId = await new Promise<number>((resolve, reject) => {
      const tx = db.transaction(STORE_RECIPIENTS, 'readwrite');
      const req = tx.objectStore(STORE_RECIPIENTS).add({
        campaignId: campId,
        customerId: cust.id,
        customerName: cust.fullName,
        contactNumber: cust.contactNumber,
        normalizedPhone: cust.normalizedPhone,
        status: 'pending',
        deliveryStatus: 'manual_business_app',
        notes: '',
        initiatedAt: null,
        updatedAt: now,
      });
      req.onsuccess = () => resolve(Number(req.result));
      req.onerror = () => reject(req.error ?? new Error('Failed to create campaign recipient.'));
    });
    recipients.push({
      id: recId,
      campaignId: campId,
      customerId: cust.id,
      customerName: cust.fullName,
      contactNumber: cust.contactNumber,
      normalizedPhone: cust.normalizedPhone,
      status: 'pending',
      deliveryStatus: 'manual_business_app',
      notes: '',
      initiatedAt: null,
      updatedAt: now,
    });
  }

  await addLocalLog(
    db,
    admin.email,
    'campaign_created',
    `Created WhatsApp campaign ${campRecord.campaignCode} ("${campRecord.name}") with ${recipients.length} consented recipients.`
  );

  const [allCamps, allRecs] = await Promise.all([
    getAllFromStore<StoredCampaignRecord>(db, STORE_CAMPAIGNS),
    getAllFromStore<CampaignRecipient>(db, STORE_RECIPIENTS),
  ]);

  return {
    campaign: hydrateCampaign(campRecord, allRecs),
    recipients,
    summary: buildLocalSummary(customers, suppression, allCamps, allRecs),
  };
}

export async function localFetchCampaignDetail(
  token: string,
  campaignId: number
): Promise<{ campaign: MarketingCampaign; recipients: CampaignRecipient[] }> {
  requireLocalSession(token);
  const db = await openDatabase();
  const [allCamps, allRecs] = await Promise.all([
    getAllFromStore<StoredCampaignRecord>(db, STORE_CAMPAIGNS),
    getAllFromStore<CampaignRecipient>(db, STORE_RECIPIENTS),
  ]);
  const camp = allCamps.find((c) => c.id === campaignId);
  if (!camp) throw new Error('Campaign not found.');
  const recs = allRecs.filter((r) => r.campaignId === campaignId).sort((a, b) => a.id - b.id);
  return { campaign: hydrateCampaign(camp, allRecs), recipients: recs };
}

export async function localUpdateCampaignRecipient(
  token: string,
  campaignId: number,
  recipientId: number,
  payload: { status: CampaignRecipientStatus; notes?: string }
): Promise<{
  campaign: MarketingCampaign;
  recipients: CampaignRecipient[];
  summary: MarketingDashboardSummary;
}> {
  const admin = requireLocalSession(token);
  const db = await openDatabase();
  const allRecs = await getAllFromStore<CampaignRecipient>(db, STORE_RECIPIENTS);
  const rec = allRecs.find((r) => r.id === recipientId && r.campaignId === campaignId);
  if (!rec) throw new Error('Campaign recipient not found.');

  const nowIso = new Date().toISOString();
  const updatedRec: CampaignRecipient = {
    ...rec,
    status: payload.status,
    notes: payload.notes ?? rec.notes,
    initiatedAt:
      rec.initiatedAt ??
      (['opened', 'handed_off', 'failed'].includes(payload.status) ? nowIso : null),
    updatedAt: nowIso,
  };

  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_RECIPIENTS, 'readwrite');
    tx.objectStore(STORE_RECIPIENTS).put(updatedRec);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('Failed to update recipient status.'));
  });

  const [customers, suppression, allCamps, nextAllRecs] = await Promise.all([
    getAllCustomersFromDb(db),
    getSuppressionListFromDb(db),
    getAllFromStore<StoredCampaignRecord>(db, STORE_CAMPAIGNS),
    getAllFromStore<CampaignRecipient>(db, STORE_RECIPIENTS),
  ]);

  const camp = allCamps.find((c) => c.id === campaignId)!;
  const campRecs = nextAllRecs
    .filter((r) => r.campaignId === campaignId)
    .sort((a, b) => a.id - b.id);
  const anyPending = campRecs.some((r) => r.status === 'pending');
  const updatedCamp: StoredCampaignRecord = {
    ...camp,
    status: anyPending ? 'in_progress' : 'completed',
    updatedAt: nowIso,
  };

  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_CAMPAIGNS, 'readwrite');
    tx.objectStore(STORE_CAMPAIGNS).put(updatedCamp);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('Failed to update campaign status.'));
  });

  const label = rec.customerName || rec.contactNumber;
  await addLocalLog(
    db,
    admin.email,
    `campaign_recipient_${payload.status}`,
    `Updated ${label} to ${payload.status} in ${camp.campaignCode}.`
  );

  return {
    campaign: hydrateCampaign(updatedCamp, nextAllRecs),
    recipients: campRecs,
    summary: buildLocalSummary(customers, suppression, allCamps, nextAllRecs),
  };
}

export async function localCompleteCampaign(
  token: string,
  campaignId: number
): Promise<{
  campaign: MarketingCampaign;
  recipients: CampaignRecipient[];
  summary: MarketingDashboardSummary;
}> {
  const admin = requireLocalSession(token);
  const db = await openDatabase();
  const [customers, suppression, allCamps, allRecs] = await Promise.all([
    getAllCustomersFromDb(db),
    getSuppressionListFromDb(db),
    getAllFromStore<StoredCampaignRecord>(db, STORE_CAMPAIGNS),
    getAllFromStore<CampaignRecipient>(db, STORE_RECIPIENTS),
  ]);

  const camp = allCamps.find((c) => c.id === campaignId);
  if (!camp) throw new Error('Campaign not found.');

  const nowIso = new Date().toISOString();
  const pendingRecs = allRecs.filter(
    (r) => r.campaignId === campaignId && r.status === 'pending'
  );

  for (const r of pendingRecs) {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_RECIPIENTS, 'readwrite');
      tx.objectStore(STORE_RECIPIENTS).put({
        ...r,
        status: 'not_processed',
        updatedAt: nowIso,
      });
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('Failed to finalize recipient.'));
    });
  }

  const updatedCamp: StoredCampaignRecord = {
    ...camp,
    status: 'completed',
    updatedAt: nowIso,
  };
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_CAMPAIGNS, 'readwrite');
    tx.objectStore(STORE_CAMPAIGNS).put(updatedCamp);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('Failed to finalize campaign.'));
  });

  await addLocalLog(
    db,
    admin.email,
    'campaign_completed',
    `Finalized campaign ${camp.campaignCode} ("${camp.name}").`
  );

  const [nextCamps, nextRecs] = await Promise.all([
    getAllFromStore<StoredCampaignRecord>(db, STORE_CAMPAIGNS),
    getAllFromStore<CampaignRecipient>(db, STORE_RECIPIENTS),
  ]);

  return {
    campaign: hydrateCampaign(updatedCamp, nextRecs),
    recipients: nextRecs.filter((r) => r.campaignId === campaignId).sort((a, b) => a.id - b.id),
    summary: buildLocalSummary(customers, suppression, nextCamps, nextRecs),
  };
}
