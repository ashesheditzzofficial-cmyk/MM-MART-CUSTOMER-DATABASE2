import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import express from 'express';
import type { Request, Response, NextFunction } from 'express';
import type { Customer, CustomerStats } from './src/types.ts';

const PORT = 3000;
const DATA_DIR = path.resolve(process.cwd(), 'data');
fs.mkdirSync(DATA_DIR, { recursive: true });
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
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE INDEX IF NOT EXISTS idx_customers_created ON customers(created_at DESC);
`);

// Migrate legacy customers table if it still enforces NOT NULL on address or age_category
const customerCols = db.prepare('PRAGMA table_info(customers)').all() as Array<{ name: string }>;
if (customerCols.some((col) => col.name === 'age_category' || col.name === 'address')) {
  db.exec(`
    BEGIN TRANSACTION;
    CREATE TABLE customers_migrated (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      customer_code TEXT NOT NULL UNIQUE,
      full_name TEXT NOT NULL DEFAULT '',
      contact_number TEXT NOT NULL,
      normalized_phone TEXT NOT NULL UNIQUE,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    INSERT INTO customers_migrated (id, customer_code, full_name, contact_number, normalized_phone, created_at, updated_at)
    SELECT id, customer_code, COALESCE(full_name, ''), contact_number, normalized_phone, created_at, updated_at
    FROM customers;
    DROP TABLE customers;
    ALTER TABLE customers_migrated RENAME TO customers;
    CREATE INDEX IF NOT EXISTS idx_customers_created ON customers(created_at DESC);
    COMMIT;
  `);
}

const SESSION_SECRET = process.env.SESSION_SECRET && process.env.SESSION_SECRET.length >= 16
  ? process.env.SESSION_SECRET
  : crypto.randomBytes(32).toString('hex');

const SESSION_TTL_MS = 12 * 60 * 60 * 1000; // 12 hours

// Sliding-window rate limit for login/setup attempts per IP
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
  const sig = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(tokenId)
    .digest('hex');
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

function normalizePhone(raw: string): string {
  return raw.replace(/\D/g, '');
}

interface ValidationResult {
  ok: true;
  data: {
    fullName: string;
    contactNumber: string;
    normalizedPhone: string;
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
  const fullName = typeof record.fullName === 'string' ? record.fullName.trim().replace(/\s+/g, ' ') : '';
  const contactNumber = typeof record.contactNumber === 'string' ? record.contactNumber.trim() : '';

  if (fullName.length > 120) {
    return { ok: false, error: 'Customer name cannot exceed 120 characters.' };
  }
  if (contactNumber.length < 7 || contactNumber.length > 25 || !/^[+\d\s()-]+$/.test(contactNumber)) {
    return { ok: false, error: 'Please enter a valid contact number (digits, +, spaces, hyphens, or parentheses).' };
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
    },
  };
}

interface CustomerDbRow {
  id: number;
  customer_code: string;
  full_name: string;
  contact_number: string;
  normalized_phone: string;
  created_at: string;
  updated_at: string;
}

function mapCustomerRow(row: CustomerDbRow): Customer {
  return {
    id: row.id,
    customerCode: row.customer_code,
    fullName: row.full_name,
    contactNumber: row.contact_number,
    normalizedPhone: row.normalized_phone,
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
        COALESCE(SUM(CASE WHEN TRIM(full_name) != '' THEN 1 ELSE 0 END), 0) AS with_name
      FROM customers
    `)
    .get() as { total: number; added_today: number; recent_7_days: number; with_name: number };

  return {
    total: Number(counts.total ?? 0),
    addedToday: Number(counts.added_today ?? 0),
    recent7Days: Number(counts.recent_7_days ?? 0),
    withName: Number(counts.with_name ?? 0),
  };
}

function escapeLikePattern(term: string): string {
  return term.replace(/[\\%_]/g, '\\$&');
}

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);

  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });

  app.use(express.json({ limit: '100kb' }));

  // Health check (never returns customer records)
  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  // Auth status check (no PII disclosed)
  app.get('/api/auth/status', (_req, res) => {
    const envPasscode = getEnvPasscode();
    if (envPasscode.length > 0) {
      res.json({ needsSetup: false, usesEnvPasscode: true });
      return;
    }
    const adminRow = db.prepare('SELECT id FROM admin_config WHERE id = 1').get() as { id: number } | undefined;
    res.json({
      needsSetup: !adminRow,
      usesEnvPasscode: false,
    });
  });

  // One-time first-run admin claim route (locked once claimed or when ADMIN_PASSCODE is configured)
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
    res.status(201).json({
      token,
      admin: { name, email },
    });
  });

  // Admin Login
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

    if (!email || !timingSafeCompareStrings(email, adminRow.email) || !verifyPassword(password, adminRow.password_salt, adminRow.password_hash)) {
      res.status(401).json({ error: 'Invalid email address or password.' });
      return;
    }

    const token = createSession(adminRow.name, adminRow.email);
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

    const whereClauses: string[] = [];
    const params: Array<string> = [];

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
      SELECT id, customer_code, full_name, contact_number, normalized_phone, created_at, updated_at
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
      .prepare(
        'SELECT id, customer_code, full_name, contact_number, normalized_phone, created_at, updated_at FROM customers WHERE id = ?'
      )
      .get(id) as unknown as CustomerDbRow | undefined;

    if (!row) {
      res.status(404).json({ error: 'Customer record not found.' });
      return;
    }
    res.json({ customer: mapCustomerRow(row) });
  });

  app.post('/api/customers', requireAdmin, (req, res) => {
    const validation = validateCustomerInput(req.body);
    if (!validation.ok) {
      res.status(400).json({ error: validation.error });
      return;
    }

    const { fullName, contactNumber, normalizedPhone } = validation.data;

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

    const tempCode = `MM-TMP-${crypto.randomBytes(6).toString('hex')}`;
    const result = db
      .prepare(`
        INSERT INTO customers (customer_code, full_name, contact_number, normalized_phone)
        VALUES (?, ?, ?, ?)
      `)
      .run(tempCode, fullName, contactNumber, normalizedPhone);

    const insertedId = Number(result.lastInsertRowid);
    const customerCode = `MM-${String(1000 + insertedId)}`;
    db.prepare('UPDATE customers SET customer_code = ? WHERE id = ?').run(customerCode, insertedId);

    const created = db
      .prepare(
        'SELECT id, customer_code, full_name, contact_number, normalized_phone, created_at, updated_at FROM customers WHERE id = ?'
      )
      .get(insertedId) as unknown as CustomerDbRow;

    res.status(201).json({
      customer: mapCustomerRow(created),
      stats: getCustomerStats(),
    });
  });

  app.put('/api/customers/:id', requireAdmin, (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'Invalid customer ID.' });
      return;
    }

    const existing = db.prepare('SELECT id FROM customers WHERE id = ?').get(id);
    if (!existing) {
      res.status(404).json({ error: 'Customer record not found.' });
      return;
    }

    const validation = validateCustomerInput(req.body);
    if (!validation.ok) {
      res.status(400).json({ error: validation.error });
      return;
    }

    const { fullName, contactNumber, normalizedPhone } = validation.data;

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

    db.prepare(`
      UPDATE customers
      SET full_name = ?,
          contact_number = ?,
          normalized_phone = ?,
          updated_at = datetime('now')
      WHERE id = ?
    `).run(fullName, contactNumber, normalizedPhone, id);

    const updated = db
      .prepare(
        'SELECT id, customer_code, full_name, contact_number, normalized_phone, created_at, updated_at FROM customers WHERE id = ?'
      )
      .get(id) as unknown as CustomerDbRow;

    res.json({
      customer: mapCustomerRow(updated),
      stats: getCustomerStats(),
    });
  });

  app.delete('/api/customers/:id', requireAdmin, (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'Invalid customer ID.' });
      return;
    }
    const info = db.prepare('DELETE FROM customers WHERE id = ?').run(id);
    if (info.changes === 0) {
      res.status(404).json({ error: 'Customer record not found.' });
      return;
    }
    res.json({
      deleted: true,
      id,
      stats: getCustomerStats(),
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
