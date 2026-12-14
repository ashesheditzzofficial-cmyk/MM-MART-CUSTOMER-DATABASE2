import type {
  AdminProfile,
  AgeCategory,
  AuthStatusResponse,
  AuthSuccessResponse,
  Customer,
  CustomerFormPayload,
  CustomerStats,
} from '../types';

const DB_NAME = 'MMMartCustomerDB';
const DB_VERSION = 1;
const STORE_CUSTOMERS = 'customers';
const STORE_ADMIN = 'admin';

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
  address: string;
  ageCategory: AgeCategory;
  createdAt: string;
  updatedAt: string;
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

function computeStats(customers: Customer[]): CustomerStats {
  const sevenDaysAgo = Date.now() - 7 * 24 * 60 * 60 * 1000;
  let above18 = 0;
  let below18 = 0;
  let recent7Days = 0;

  for (const c of customers) {
    if (c.ageCategory === 'above_18') above18 += 1;
    else below18 += 1;
    const createdMs = Date.parse(c.createdAt);
    if (!Number.isNaN(createdMs) && createdMs >= sevenDaysAgo) {
      recent7Days += 1;
    }
  }

  return {
    total: customers.length,
    above18,
    below18,
    recent7Days,
  };
}

function validatePayload(payload: CustomerFormPayload): {
  fullName: string;
  contactNumber: string;
  normalizedPhone: string;
  address: string;
  ageCategory: AgeCategory;
} {
  const fullName = payload.fullName.trim().replace(/\s+/g, ' ');
  const contactNumber = payload.contactNumber.trim();
  const address = payload.address.trim().replace(/\s+/g, ' ');
  const ageCategory = payload.ageCategory;

  if (fullName.length < 2 || fullName.length > 120) {
    throw new Error('Customer full name must be between 2 and 120 characters.');
  }
  if (contactNumber.length < 7 || contactNumber.length > 25 || !/^[+\d\s()-]+$/.test(contactNumber)) {
    throw new Error('Please enter a valid contact number.');
  }
  const normalized = normalizePhone(contactNumber);
  if (normalized.length < 7 || normalized.length > 15) {
    throw new Error('Contact number must contain between 7 and 15 digits.');
  }
  if (address.length < 5 || address.length > 400) {
    throw new Error('Complete address must be between 5 and 400 characters.');
  }
  if (ageCategory !== 'above_18' && ageCategory !== 'below_18') {
    throw new Error('Age category must be either Above 18 Years or Below 18 Years.');
  }

  return {
    fullName,
    contactNumber,
    normalizedPhone: normalized,
    address,
    ageCategory,
  };
}

function getAllCustomersFromDb(db: IDBDatabase): Promise<Customer[]> {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_CUSTOMERS, 'readonly');
    const store = tx.objectStore(STORE_CUSTOMERS);
    const req = store.getAll();
    req.onsuccess = () => {
      const items = (req.result as StoredCustomerRecord[]).slice();
      items.sort((a, b) => b.id - a.id);
      resolve(items);
    };
    req.onerror = () => reject(req.error ?? new Error('Failed to read customers.'));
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
  return { token, admin };
}

export function localLogoutAdmin(): void {
  activeBrowserSession = null;
}

function requireLocalSession(token: string): void {
  if (!activeBrowserSession || activeBrowserSession.token !== token) {
    throw new Error('Administrator authentication is required.');
  }
}

export async function localFetchCustomers(
  token: string,
  params: { search?: string; ageCategory?: 'all' | AgeCategory } = {}
): Promise<{ customers: Customer[]; stats: CustomerStats }> {
  requireLocalSession(token);
  const db = await openDatabase();
  const all = await getAllCustomersFromDb(db);
  const stats = computeStats(all);

  const search = (params.search ?? '').trim().toLowerCase();
  const searchDigits = normalizePhone(search);
  const age = params.ageCategory ?? 'all';

  const filtered = all.filter((c) => {
    if (age !== 'all' && c.ageCategory !== age) return false;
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
  requireLocalSession(token);
  const clean = validatePayload(payload);
  const db = await openDatabase();
  const all = await getAllCustomersFromDb(db);

  const dup = all.find((c) => c.normalizedPhone === clean.normalizedPhone);
  if (dup) {
    throw new Error(
      `Duplicate mobile number: ${clean.contactNumber} is already registered to ${dup.fullName}.`
    );
  }

  const now = new Date().toISOString();
  const createdId = await new Promise<number>((resolve, reject) => {
    const tx = db.transaction(STORE_CUSTOMERS, 'readwrite');
    const store = tx.objectStore(STORE_CUSTOMERS);
    const req = store.add({
      customerCode: `MM-TMP-${randomHex(4)}`,
      fullName: clean.fullName,
      contactNumber: clean.contactNumber,
      normalizedPhone: clean.normalizedPhone,
      address: clean.address,
      ageCategory: clean.ageCategory,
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
    address: clean.address,
    ageCategory: clean.ageCategory,
    createdAt: now,
    updatedAt: now,
  };

  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_CUSTOMERS, 'readwrite');
    tx.objectStore(STORE_CUSTOMERS).put(customer);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('Failed to finalize customer code.'));
  });

  const updatedAll = await getAllCustomersFromDb(db);
  return { customer, stats: computeStats(updatedAll) };
}

export async function localUpdateCustomer(
  token: string,
  id: number,
  payload: CustomerFormPayload
): Promise<{ customer: Customer; stats: CustomerStats }> {
  requireLocalSession(token);
  const clean = validatePayload(payload);
  const db = await openDatabase();
  const all = await getAllCustomersFromDb(db);

  const existing = all.find((c) => c.id === id);
  if (!existing) {
    throw new Error('Customer record not found.');
  }

  const dup = all.find(
    (c) => c.normalizedPhone === clean.normalizedPhone && c.id !== id
  );
  if (dup) {
    throw new Error(
      `Duplicate mobile number: ${clean.contactNumber} is already registered to ${dup.fullName}.`
    );
  }

  const updated: Customer = {
    ...existing,
    fullName: clean.fullName,
    contactNumber: clean.contactNumber,
    normalizedPhone: clean.normalizedPhone,
    address: clean.address,
    ageCategory: clean.ageCategory,
    updatedAt: new Date().toISOString(),
  };

  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_CUSTOMERS, 'readwrite');
    tx.objectStore(STORE_CUSTOMERS).put(updated);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('Failed to update customer.'));
  });

  const updatedAll = await getAllCustomersFromDb(db);
  return { customer: updated, stats: computeStats(updatedAll) };
}

export async function localDeleteCustomer(
  token: string,
  id: number
): Promise<{ deleted: boolean; id: number; stats: CustomerStats }> {
  requireLocalSession(token);
  const db = await openDatabase();

  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_CUSTOMERS, 'readwrite');
    tx.objectStore(STORE_CUSTOMERS).delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('Failed to delete customer.'));
  });

  const updatedAll = await getAllCustomersFromDb(db);
  return { deleted: true, id, stats: computeStats(updatedAll) };
}
