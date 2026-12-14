import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import express, { type Express, type NextFunction, type Request, type Response } from 'express';
import {
  createSihawaOperatorChallenge,
  fetchSihawaDashboard,
  fetchSihawaOperatorDailyPresence,
  fetchSihawaOperatorMonthlyPresence,
  loginSihawaOperator,
  logoutSihawaOperator,
  validateSihawaDashboardParams,
} from './sihawaClient.ts';

const ADMIN_ROLE = 'ADMIN BAGIAN UMUM';

function resolveDataDir(): string {
  if (process.env.VERCEL === '1' || process.env.VERCEL === 'true') {
    return path.join(os.tmpdir(), 'siptpp-setda-data');
  }
  return path.resolve(process.cwd(), '.data');
}

const DATA_DIR = resolveDataDir();
const CREDENTIAL_FILE = path.join(DATA_DIR, 'admin-credential.json');
const ACCOUNTS_FILE = path.join(DATA_DIR, 'admin-accounts.json');
const AUDIT_FILE = path.join(DATA_DIR, 'audit-logs.json');
const SETTINGS_FILE = path.join(DATA_DIR, 'pagu-settings.json');
const DEADLINE_SETTINGS_FILE = path.join(DATA_DIR, 'deadline-settings.json');

const SESSION_KEY_MATERIAL =
  process.env.SESSION_SECRET && process.env.SESSION_SECRET.trim().length >= 16
    ? crypto.createHash('sha256').update(process.env.SESSION_SECRET.trim()).digest()
    : crypto.randomBytes(32);

const TOKEN_TTL_MS = 12 * 60 * 60 * 1000; // 12 jam sesi kerja
const revokedTokenIds = new Set<string>();

interface StoredCredential {
  role: string;
  adminName: string;
  salt: string;
  hash: string;
  algorithm: 'scrypt-v1';
  createdAt: string;
}

interface StoredAdminAccount {
  id: string;
  role: 'ADMIN BAGIAN UMUM';
  adminName: string;
  unit?: string;
  salt: string;
  hash: string;
  algorithm: 'scrypt-v1';
  createdAt: string;
  createdBy?: string;
}

export interface PublicAdminAccount {
  id: string;
  adminName: string;
  role: 'ADMIN BAGIAN UMUM';
  unit?: string;
  createdAt: string;
  createdBy?: string;
  isEnv?: boolean;
}

interface SessionClaims {
  jti: string;
  accountId: string;
  role: string;
  adminName: string;
  iat: number;
  exp: number;
}

export interface ServerAuditLog {
  id: string;
  timestamp: string;
  actorRole: 'ADMIN BAGIAN UMUM';
  actorName: string;
  employeeId?: string;
  employeeName: string;
  nip?: string;
  periodLabel: string;
  action: string;
  fieldSummary: string;
  checksum: string;
}

export interface PaguSettings {
  monthlyPagu: number;
  yearlyPagu: number;
  updatedAt: string;
  updatedBy: string;
}

export interface DeadlineSettings {
  deadlineDay: number;
  cycleMode: 'NEXT_MONTH' | 'CURRENT_MONTH' | 'ROLLING_TODAY';
  warningDays: number;
  cutoffTime: string;
  note: string;
  updatedAt: string;
  updatedBy: string;
}

function ensureDataDir(): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true, mode: 0o700 });
  }
}

function hashWithScrypt(password: string, saltHex?: string): { salt: string; hash: string } {
  const salt = saltHex || crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return { salt, hash: derived };
}

function verifyScrypt(password: string, saltHex: string, expectedHashHex: string): boolean {
  try {
    const derivedBuf = crypto.scryptSync(password, saltHex, 64);
    const expectedBuf = Buffer.from(expectedHashHex, 'hex');
    if (derivedBuf.length !== expectedBuf.length) return false;
    return crypto.timingSafeEqual(derivedBuf, expectedBuf);
  } catch {
    return false;
  }
}

function readStoredCredential(): StoredCredential | null {
  try {
    if (!fs.existsSync(CREDENTIAL_FILE)) return null;
    const raw = fs.readFileSync(CREDENTIAL_FILE, 'utf-8');
    const parsed = JSON.parse(raw) as StoredCredential;
    if (parsed && parsed.salt && parsed.hash) return parsed;
    return null;
  } catch {
    return null;
  }
}

function writeStoredCredential(cred: StoredCredential): void {
  ensureDataDir();
  fs.writeFileSync(CREDENTIAL_FILE, JSON.stringify(cred, null, 2), { mode: 0o600 });
}

function readStoredAccounts(): StoredAdminAccount[] {
  ensureDataDir();
  try {
    if (fs.existsSync(ACCOUNTS_FILE)) {
      const raw = fs.readFileSync(ACCOUNTS_FILE, 'utf-8');
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        return parsed.filter(
          (item): item is StoredAdminAccount =>
            Boolean(item && item.id && item.adminName && item.salt && item.hash)
        );
      }
    }
  } catch {
    // ignore corrupt read
  }

  // Migrate legacy single admin-credential.json if present
  const legacy = readStoredCredential();
  if (legacy) {
    const migrated: StoredAdminAccount[] = [
      {
        id: 'adm-primary',
        role: ADMIN_ROLE,
        adminName: legacy.adminName || 'Operator Bagian Umum',
        unit: 'Bagian Umum Setda',
        salt: legacy.salt,
        hash: legacy.hash,
        algorithm: 'scrypt-v1',
        createdAt: legacy.createdAt || new Date().toISOString(),
        createdBy: 'Sistem',
      },
    ];
    try {
      fs.writeFileSync(ACCOUNTS_FILE, JSON.stringify(migrated, null, 2), { mode: 0o600 });
    } catch {
      // non-fatal on read-only FS
    }
    return migrated;
  }

  return [];
}

function writeStoredAccounts(accounts: StoredAdminAccount[]): void {
  ensureDataDir();
  fs.writeFileSync(ACCOUNTS_FILE, JSON.stringify(accounts, null, 2), { mode: 0o600 });
}

function listPublicAdminAccounts(): PublicAdminAccount[] {
  const envPass = getEnvPasscode();
  const stored = readStoredAccounts();
  const list: PublicAdminAccount[] = [];
  if (envPass.length > 0) {
    list.push({
      id: 'env-admin',
      adminName: 'Operator Bagian Umum',
      role: ADMIN_ROLE,
      unit: 'Bagian Umum Setda',
      createdAt: new Date(0).toISOString(),
      createdBy: 'Environment Server',
      isEnv: true,
    });
  }
  for (const acc of stored) {
    list.push({
      id: acc.id,
      adminName: acc.adminName,
      role: acc.role,
      unit: acc.unit,
      createdAt: acc.createdAt,
      createdBy: acc.createdBy,
    });
  }
  return list;
}

function getEnvPasscode(): string {
  return (process.env.ADMIN_PASSCODE || '').trim();
}

function constantTimeEqualsString(a: string, b: string): boolean {
  const hashA = crypto.createHash('sha256').update(a).digest();
  const hashB = crypto.createHash('sha256').update(b).digest();
  return crypto.timingSafeEqual(hashA, hashB);
}

function issueEncryptedSessionToken(
  adminName: string,
  accountId = 'adm-primary'
): {
  token: string;
  claims: SessionClaims;
} {
  const now = Date.now();
  const claims: SessionClaims = {
    jti: crypto.randomUUID(),
    accountId,
    role: ADMIN_ROLE,
    adminName,
    iat: now,
    exp: now + TOKEN_TTL_MS,
  };
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', SESSION_KEY_MATERIAL, iv);
  const plaintext = Buffer.from(JSON.stringify(claims), 'utf8');
  const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const tag = cipher.getAuthTag();
  const body = `${iv.toString('base64url')}.${tag.toString('base64url')}.${ciphertext.toString('base64url')}`;
  const sig = crypto
    .createHmac('sha256', SESSION_KEY_MATERIAL)
    .update(body)
    .digest('base64url');
  return { token: `${body}.${sig}`, claims };
}

function verifyEncryptedSessionToken(token: string): SessionClaims | null {
  try {
    const parts = token.split('.');
    if (parts.length !== 4) return null;
    const [ivB64, tagB64, ctB64, sigB64] = parts;
    const body = `${ivB64}.${tagB64}.${ctB64}`;
    const expectedSig = crypto
      .createHmac('sha256', SESSION_KEY_MATERIAL)
      .update(body)
      .digest();
    const actualSig = Buffer.from(sigB64, 'base64url');
    if (expectedSig.length !== actualSig.length) return null;
    if (!crypto.timingSafeEqual(expectedSig, actualSig)) return null;

    const iv = Buffer.from(ivB64, 'base64url');
    const tag = Buffer.from(tagB64, 'base64url');
    const ct = Buffer.from(ctB64, 'base64url');
    const decipher = crypto.createDecipheriv('aes-256-gcm', SESSION_KEY_MATERIAL, iv);
    decipher.setAuthTag(tag);
    const decrypted = Buffer.concat([decipher.update(ct), decipher.final()]).toString('utf8');
    const claims = JSON.parse(decrypted) as SessionClaims;

    if (!claims || !claims.jti || claims.role !== ADMIN_ROLE) return null;
    if (revokedTokenIds.has(claims.jti)) return null;
    if (typeof claims.exp !== 'number' || Date.now() > claims.exp) return null;

    return claims;
  } catch {
    return null;
  }
}

function computeAuditChecksum(entry: Omit<ServerAuditLog, 'checksum'>): string {
  const payload = `${entry.id}|${entry.timestamp}|${entry.actorRole}|${entry.actorName}|${entry.employeeName}|${entry.periodLabel}|${entry.action}|${entry.fieldSummary}`;
  return crypto
    .createHmac('sha256', SESSION_KEY_MATERIAL)
    .update(payload)
    .digest('hex')
    .slice(0, 16);
}

function readAuditLogs(): ServerAuditLog[] {
  ensureDataDir();
  try {
    if (fs.existsSync(AUDIT_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(AUDIT_FILE, 'utf-8'));
      if (Array.isArray(parsed)) return parsed;
    }
  } catch {
    // ignore corrupt read
  }
  const initialBase: Array<Omit<ServerAuditLog, 'checksum'>> = [
    {
      id: 'aud-seed-1',
      timestamp: '2026-10-08T08:30:00.000Z',
      actorRole: ADMIN_ROLE,
      actorName: 'Admin Bagian Umum',
      employeeId: 'okt-pns-13',
      employeeName: 'IVAN RENALDI SUDARSO, S.Tr.IP',
      nip: '200007162022081002',
      periodLabel: 'Oktober 2026',
      action: 'SYNC_ABSENSI',
      fieldSummary: 'Sinkronisasi presensi harian (TL1: 7, TL2: 5, TL3: 3, P1: 1)',
    },
    {
      id: 'aud-seed-2',
      timestamp: '2026-10-08T09:15:00.000Z',
      actorRole: ADMIN_ROLE,
      actorName: 'Admin Bagian Umum',
      employeeId: 'okt-pns-30',
      employeeName: 'SUHARTA WIJAYA, S.H',
      nip: '197008142009011006',
      periodLabel: 'Oktober 2026',
      action: 'UPDATE',
      fieldSummary: 'Pembaruan rekap disiplin Pasal 19 (TK: 4, TL2: 4, TL3: 7)',
    },
    {
      id: 'aud-seed-3',
      timestamp: '2026-10-08T10:05:00.000Z',
      actorRole: ADMIN_ROLE,
      actorName: 'Admin Bagian Umum',
      employeeId: 'okt-pns-49',
      employeeName: 'ZUL FIKRI, S.Adm',
      nip: '198108172010011033',
      periodLabel: 'Oktober 2026',
      action: 'UPDATE',
      fieldSummary: 'Verifikasi penyesuaian beban SKP & TPTGR',
    },
  ];
  const seeded = initialBase.map((e) => ({ ...e, checksum: computeAuditChecksum(e) }));
  try {
    fs.writeFileSync(AUDIT_FILE, JSON.stringify(seeded, null, 2), { mode: 0o600 });
  } catch {
    // non-fatal on read-only FS
  }
  return seeded;
}

function writeAuditLogs(logs: ServerAuditLog[]): void {
  ensureDataDir();
  fs.writeFileSync(AUDIT_FILE, JSON.stringify(logs.slice(0, 500), null, 2), { mode: 0o600 });
}

function readPaguSettings(): PaguSettings {
  ensureDataDir();
  try {
    if (fs.existsSync(SETTINGS_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(SETTINGS_FILE, 'utf-8')) as PaguSettings;
      if (parsed && typeof parsed.monthlyPagu === 'number') return parsed;
    }
  } catch {
    // fallback default
  }
  const def: PaguSettings = {
    monthlyPagu: 360000000,
    yearlyPagu: 4320000000,
    updatedAt: new Date().toISOString(),
    updatedBy: ADMIN_ROLE,
  };
  try {
    fs.writeFileSync(SETTINGS_FILE, JSON.stringify(def, null, 2), { mode: 0o600 });
  } catch {
    // non-fatal on read-only FS
  }
  return def;
}

function writePaguSettings(settings: PaguSettings): void {
  ensureDataDir();
  fs.writeFileSync(SETTINGS_FILE, JSON.stringify(settings, null, 2), { mode: 0o600 });
}

function readDeadlineSettings(): DeadlineSettings {
  ensureDataDir();
  try {
    if (fs.existsSync(DEADLINE_SETTINGS_FILE)) {
      const parsed = JSON.parse(
        fs.readFileSync(DEADLINE_SETTINGS_FILE, 'utf-8')
      ) as DeadlineSettings;
      if (parsed && typeof parsed.deadlineDay === 'number') return parsed;
    }
  } catch {
    // fallback default
  }
  const def: DeadlineSettings = {
    deadlineDay: 30,
    cycleMode: 'NEXT_MONTH',
    warningDays: 5,
    cutoffTime: '16:00',
    note: 'Batas akhir unggah Form Validasi & SPTJM ke BKPSDM/BPKAD',
    updatedAt: new Date().toISOString(),
    updatedBy: ADMIN_ROLE,
  };
  try {
    fs.writeFileSync(DEADLINE_SETTINGS_FILE, JSON.stringify(def, null, 2), { mode: 0o600 });
  } catch {
    // non-fatal on read-only FS
  }
  return def;
}

function writeDeadlineSettings(settings: DeadlineSettings): void {
  ensureDataDir();
  fs.writeFileSync(DEADLINE_SETTINGS_FILE, JSON.stringify(settings, null, 2), { mode: 0o600 });
}

interface AuthenticatedRequest extends Request {
  adminSession?: SessionClaims;
}

function extractBearerToken(req: Request): string | null {
  const authHeader = req.headers.authorization;
  if (!authHeader || typeof authHeader !== 'string') return null;
  if (!authHeader.startsWith('Bearer ')) return null;
  return authHeader.slice(7).trim();
}

function requireAdminAuth(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  const token = extractBearerToken(req);
  if (!token) {
    res.status(401).json({ error: 'Autentikasi ADMIN BAGIAN UMUM diperlukan.' });
    return;
  }
  const claims = verifyEncryptedSessionToken(token);
  if (!claims) {
    res.status(401).json({ error: 'Sesi terenkripsi tidak valid atau telah berakhir.' });
    return;
  }
  req.adminSession = claims;
  next();
}

export function mountApiRoutes(app: Express): void {
  app.use(express.json({ limit: '1mb' }));

  const loginAttempts = new Map<string, { count: number; resetAt: number }>();
  const RATE_WINDOW_MS = 5 * 60 * 1000;
  const MAX_FAILED_ATTEMPTS = 15;

  function getClientKey(req: Request): string {
    const fwd = req.headers['x-forwarded-for'];
    if (typeof fwd === 'string' && fwd.trim()) {
      return fwd.split(',')[0].trim();
    }
    return req.ip || 'local';
  }

  function checkRateLimit(clientKey: string): boolean {
    const now = Date.now();
    const rec = loginAttempts.get(clientKey);
    if (!rec || now > rec.resetAt) return true;
    return rec.count < MAX_FAILED_ATTEMPTS;
  }

  function recordFailedAttempt(clientKey: string): void {
    const now = Date.now();
    const rec = loginAttempts.get(clientKey);
    if (!rec || now > rec.resetAt) {
      loginAttempts.set(clientKey, { count: 1, resetAt: now + RATE_WINDOW_MS });
    } else {
      rec.count += 1;
    }
  }

  // Auth status endpoint (public metadata only, never exposes credentials)
  app.get('/api/auth/status', (req: Request, res: Response) => {
    const envPass = getEnvPasscode();
    const registeredAdmins = listPublicAdminAccounts();
    const token = extractBearerToken(req);
    const session = token ? verifyEncryptedSessionToken(token) : null;

    res.json({
      role: ADMIN_ROLE,
      hasEnvPasscode: envPass.length > 0,
      needsSetup: registeredAdmins.length === 0,
      authenticated: session !== null,
      adminName: session?.adminName || registeredAdmins[0]?.adminName || 'Operator Bagian Umum',
      encryptionScheme: 'AES-256-GCM + Scrypt + HMAC-SHA256',
      registeredAdmins,
    });
  });

  // First-run setup endpoint (only active when no env passcode and no accounts registered yet)
  app.post('/api/auth/setup', (req: Request, res: Response) => {
    if (getEnvPasscode().length > 0) {
      res.status(409).json({
        error: 'Sandi admin telah dikonfigurasi melalui environment server.',
      });
      return;
    }
    const existingAccounts = readStoredAccounts();
    if (existingAccounts.length > 0) {
      res.status(409).json({
        error: 'Akun ADMIN BAGIAN UMUM sudah terdaftar. Silakan masuk menggunakan akun yang terdaftar.',
      });
      return;
    }

    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    const adminNameRaw =
      typeof req.body?.adminName === 'string' ? req.body.adminName.trim() : '';
    const adminName = adminNameRaw.length > 0 ? adminNameRaw.slice(0, 60) : 'Operator Bagian Umum';

    if (password.length < 6 || password.length > 128) {
      res.status(400).json({
        error: 'Sandi minimal 6 karakter dan maksimal 128 karakter.',
      });
      return;
    }

    const { salt, hash } = hashWithScrypt(password);
    const nowIso = new Date().toISOString();
    const firstAccount: StoredAdminAccount = {
      id: 'adm-primary',
      role: ADMIN_ROLE,
      adminName,
      unit: 'Bagian Umum Setda',
      salt,
      hash,
      algorithm: 'scrypt-v1',
      createdAt: nowIso,
      createdBy: 'Aktivasi Awal',
    };
    writeStoredAccounts([firstAccount]);
    writeStoredCredential({
      role: ADMIN_ROLE,
      adminName,
      salt,
      hash,
      algorithm: 'scrypt-v1',
      createdAt: nowIso,
    });

    const { token, claims } = issueEncryptedSessionToken(adminName, firstAccount.id);
    res.status(201).json({
      token,
      accountId: claims.accountId,
      role: claims.role,
      adminName: claims.adminName,
      expiresAt: claims.exp,
    });
  });

  // Encrypted Admin Login (restricted strictly to registered accounts)
  app.post('/api/auth/login', (req: Request, res: Response) => {
    const clientKey = getClientKey(req);
    if (!checkRateLimit(clientKey)) {
      res.status(429).json({
        error: 'Terlalu banyak percobaan sandi yang salah. Silakan tunggu beberapa menit.',
      });
      return;
    }

    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    const accountIdInput =
      typeof req.body?.accountId === 'string' ? req.body.accountId.trim() : '';
    const adminNameInput =
      typeof req.body?.adminName === 'string' ? req.body.adminName.trim() : '';

    if (!password) {
      res.status(400).json({ error: 'Sandi wajib diisi.' });
      return;
    }

    const envPass = getEnvPasscode();
    const storedAccounts = readStoredAccounts();

    if (envPass.length === 0 && storedAccounts.length === 0) {
      res.status(409).json({
        error: 'Belum ada akun ADMIN BAGIAN UMUM yang terdaftar. Silakan lakukan aktivasi awal.',
      });
      return;
    }

    // Match env-admin explicitly if selected (or if no stored accounts exist)
    const wantsEnvAdmin =
      envPass.length > 0 &&
      (accountIdInput === 'env-admin' ||
        (!accountIdInput &&
          (adminNameInput.toLowerCase() === 'operator bagian umum' ||
            storedAccounts.length === 0)));

    if (wantsEnvAdmin) {
      if (!constantTimeEqualsString(password, envPass)) {
        recordFailedAttempt(clientKey);
        res.status(401).json({ error: 'Sandi akun admin tidak sesuai.' });
        return;
      }
      loginAttempts.delete(clientKey);
      const { token, claims } = issueEncryptedSessionToken('Operator Bagian Umum', 'env-admin');
      res.json({
        token,
        accountId: claims.accountId,
        role: claims.role,
        adminName: claims.adminName,
        expiresAt: claims.exp,
      });
      return;
    }

    const targetAccount = accountIdInput
      ? storedAccounts.find((a) => a.id === accountIdInput)
      : storedAccounts.find(
          (a) => a.adminName.toLowerCase() === adminNameInput.toLowerCase()
        );

    if (!targetAccount) {
      recordFailedAttempt(clientKey);
      res.status(401).json({
        error: 'Akun admin tidak terdaftar. Pilih akun yang terdaftar di sistem.',
      });
      return;
    }

    const valid = verifyScrypt(password, targetAccount.salt, targetAccount.hash);
    if (!valid) {
      recordFailedAttempt(clientKey);
      res.status(401).json({ error: 'Sandi ADMIN BAGIAN UMUM tidak sesuai.' });
      return;
    }

    loginAttempts.delete(clientKey);
    const { token, claims } = issueEncryptedSessionToken(
      targetAccount.adminName,
      targetAccount.id
    );
    res.json({
      token,
      accountId: claims.accountId,
      role: claims.role,
      adminName: claims.adminName,
      expiresAt: claims.exp,
    });
  });

  app.post('/api/auth/logout', (req: Request, res: Response) => {
    const token = extractBearerToken(req);
    if (token) {
      const claims = verifyEncryptedSessionToken(token);
      if (claims?.jti) {
        revokedTokenIds.add(claims.jti);
      }
    }
    res.json({ ok: true });
  });

  // Protected Admin Account Registry (managed from inside the Dashboard)
  app.get('/api/auth/accounts', requireAdminAuth, (req: AuthenticatedRequest, res: Response) => {
    const list = listPublicAdminAccounts().map((acc) => ({
      ...acc,
      isCurrent: acc.id === req.adminSession?.accountId,
    }));
    res.json({ accounts: list });
  });

  app.post('/api/auth/accounts', requireAdminAuth, (req: AuthenticatedRequest, res: Response) => {
    const adminNameRaw =
      typeof req.body?.adminName === 'string' ? req.body.adminName.trim() : '';
    const unitRaw = typeof req.body?.unit === 'string' ? req.body.unit.trim() : '';
    const password = typeof req.body?.password === 'string' ? req.body.password : '';

    if (adminNameRaw.length < 2 || adminNameRaw.length > 60) {
      res.status(400).json({ error: 'Nama akun admin harus 2 sampai 60 karakter.' });
      return;
    }
    if (password.length < 6 || password.length > 128) {
      res.status(400).json({ error: 'Kata sandi akun minimal 6 karakter.' });
      return;
    }

    const existing = listPublicAdminAccounts();
    if (existing.some((a) => a.adminName.toLowerCase() === adminNameRaw.toLowerCase())) {
      res.status(409).json({ error: 'Nama akun admin tersebut sudah terdaftar.' });
      return;
    }

    const stored = readStoredAccounts();
    const { salt, hash } = hashWithScrypt(password);
    const created: StoredAdminAccount = {
      id: `adm-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
      role: ADMIN_ROLE,
      adminName: adminNameRaw,
      unit: unitRaw ? unitRaw.slice(0, 80) : 'Bagian Umum Setda',
      salt,
      hash,
      algorithm: 'scrypt-v1',
      createdAt: new Date().toISOString(),
      createdBy: req.adminSession?.adminName || 'Admin Bagian Umum',
    };

    writeStoredAccounts([...stored, created]);

    const publicAccount: PublicAdminAccount = {
      id: created.id,
      adminName: created.adminName,
      role: created.role,
      unit: created.unit,
      createdAt: created.createdAt,
      createdBy: created.createdBy,
    };
    res.status(201).json({ account: publicAccount });
  });

  app.delete('/api/auth/accounts/:id', requireAdminAuth, (req: AuthenticatedRequest, res: Response) => {
    const targetId = String(req.params.id || '').trim();
    if (!targetId) {
      res.status(400).json({ error: 'ID akun admin tidak valid.' });
      return;
    }
    if (targetId === 'env-admin') {
      res.status(400).json({ error: 'Akun environment server tidak dapat dihapus dari aplikasi.' });
      return;
    }
    if (req.adminSession?.accountId === targetId) {
      res.status(400).json({ error: 'Akun yang sedang aktif digunakan tidak dapat dihapus.' });
      return;
    }

    const stored = readStoredAccounts();
    const exists = stored.some((a) => a.id === targetId);
    if (!exists) {
      res.status(404).json({ error: 'Akun admin tidak ditemukan.' });
      return;
    }

    if (getEnvPasscode().length === 0 && stored.length <= 1) {
      res.status(400).json({ error: 'Minimal satu akun admin harus tetap terdaftar.' });
      return;
    }

    writeStoredAccounts(stored.filter((a) => a.id !== targetId));
    res.json({ ok: true });
  });

  // Protected Audit Trail endpoints
  app.get('/api/audit-logs', requireAdminAuth, (_req: AuthenticatedRequest, res: Response) => {
    const logs = readAuditLogs();
    res.json({ logs });
  });

  app.post('/api/audit-logs', requireAdminAuth, (req: AuthenticatedRequest, res: Response) => {
    const body = req.body || {};
    const action = typeof body.action === 'string' ? body.action.trim().slice(0, 40) : '';
    const employeeName =
      typeof body.employeeName === 'string' ? body.employeeName.trim().slice(0, 120) : '';
    const periodLabel =
      typeof body.periodLabel === 'string' ? body.periodLabel.trim().slice(0, 60) : '';
    const fieldSummary =
      typeof body.fieldSummary === 'string' ? body.fieldSummary.trim().slice(0, 300) : '';

    if (!action || !employeeName || !periodLabel || !fieldSummary) {
      res.status(400).json({ error: 'Data log audit tidak lengkap.' });
      return;
    }

    const baseEntry: Omit<ServerAuditLog, 'checksum'> = {
      id: `aud-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
      timestamp: new Date().toISOString(),
      actorRole: ADMIN_ROLE,
      actorName: req.adminSession?.adminName || 'Admin Bagian Umum',
      employeeId: typeof body.employeeId === 'string' ? body.employeeId.slice(0, 80) : undefined,
      employeeName,
      nip: typeof body.nip === 'string' ? body.nip.slice(0, 30) : undefined,
      periodLabel,
      action,
      fieldSummary,
    };

    const entry: ServerAuditLog = {
      ...baseEntry,
      checksum: computeAuditChecksum(baseEntry),
    };

    const current = readAuditLogs();
    const updated = [entry, ...current].slice(0, 500);
    writeAuditLogs(updated);
    res.status(201).json({ entry });
  });

  // Protected Pagu Anggaran settings endpoints
  app.get('/api/settings/pagu', requireAdminAuth, (_req: AuthenticatedRequest, res: Response) => {
    res.json({ settings: readPaguSettings() });
  });

  app.put('/api/settings/pagu', requireAdminAuth, (req: AuthenticatedRequest, res: Response) => {
    const monthlyRaw = Number(req.body?.monthlyPagu);
    const yearlyRaw = Number(req.body?.yearlyPagu);
    if (!Number.isFinite(monthlyRaw) || monthlyRaw < 0 || !Number.isFinite(yearlyRaw) || yearlyRaw < 0) {
      res.status(400).json({ error: 'Nominal pagu anggaran tidak valid.' });
      return;
    }
    const nextSettings: PaguSettings = {
      monthlyPagu: Math.round(monthlyRaw),
      yearlyPagu: Math.round(yearlyRaw),
      updatedAt: new Date().toISOString(),
      updatedBy: `${ADMIN_ROLE} (${req.adminSession?.adminName || 'Operator'})`,
    };
    writePaguSettings(nextSettings);
    res.json({ settings: nextSettings });
  });

  // Protected Deadline Pengajuan settings endpoints
  app.get('/api/settings/deadline', requireAdminAuth, (_req: AuthenticatedRequest, res: Response) => {
    res.json({ settings: readDeadlineSettings() });
  });

  app.put('/api/settings/deadline', requireAdminAuth, (req: AuthenticatedRequest, res: Response) => {
    const dayRaw = Number(req.body?.deadlineDay);
    const warningRaw = Number(req.body?.warningDays);
    const cycleModeRaw = req.body?.cycleMode;
    const cutoffRaw = typeof req.body?.cutoffTime === 'string' ? req.body.cutoffTime.trim() : '';
    const noteRaw = typeof req.body?.note === 'string' ? req.body.note.trim() : '';

    if (!Number.isInteger(dayRaw) || dayRaw < 1 || dayRaw > 31) {
      res.status(400).json({ error: 'Tanggal batas pengajuan harus antara 1 sampai 31.' });
      return;
    }
    if (!Number.isInteger(warningRaw) || warningRaw < 0 || warningRaw > 30) {
      res.status(400).json({ error: 'Ambang hari peringatan harus antara 0 sampai 30.' });
      return;
    }
    if (
      cycleModeRaw !== 'NEXT_MONTH' &&
      cycleModeRaw !== 'CURRENT_MONTH' &&
      cycleModeRaw !== 'ROLLING_TODAY'
    ) {
      res.status(400).json({ error: 'Mode siklus batas pengajuan tidak valid.' });
      return;
    }
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(cutoffRaw)) {
      res.status(400).json({ error: 'Format jam batas harus HH:MM (contoh 16:00).' });
      return;
    }

    const nextSettings: DeadlineSettings = {
      deadlineDay: dayRaw,
      cycleMode: cycleModeRaw,
      warningDays: warningRaw,
      cutoffTime: cutoffRaw,
      note: noteRaw.slice(0, 200) || 'Batas akhir pengajuan TPP bulanan',
      updatedAt: new Date().toISOString(),
      updatedBy: `${ADMIN_ROLE} (${req.adminSession?.adminName || 'Operator'})`,
    };
    writeDeadlineSettings(nextSettings);
    res.json({ settings: nextSettings });
  });

  // =========================================================================
  // Integrasi Portal SIHAWA Kabupaten Lombok Barat (https://sihawa.lombokbaratkab.go.id)
  // =========================================================================
  function requireClientAjaxHeader(req: Request, res: Response, next: NextFunction): void {
    const requestedWith = req.headers['x-requested-with'];
    if (requestedWith !== 'SIP-TPP-Client') {
      res.status(403).json({ error: 'Permintaan integrasi SIHAWA tidak valid.' });
      return;
    }
    next();
  }

  app.get('/api/sihawa/dashboard', async (req: Request, res: Response) => {
    try {
      const { division, tpp } = validateSihawaDashboardParams(
        req.query.division,
        req.query.tpp
      );
      const forceRefresh = req.query.refresh === '1';
      const payload = await fetchSihawaDashboard(division, tpp, forceRefresh);
      res.json(payload);
    } catch (err) {
      const message =
        err instanceof Error
          ? err.message
          : 'Gagal mengambil data langsung dari portal SIHAWA Lombok Barat.';
      res.status(502).json({ error: message });
    }
  });

  app.get('/api/sihawa/operator/challenge', async (_req: Request, res: Response) => {
    try {
      const challenge = await createSihawaOperatorChallenge();
      res.json(challenge);
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Gagal memuat captcha login SIHAWA.';
      res.status(502).json({ error: message });
    }
  });

  app.post(
    '/api/sihawa/operator/login',
    requireClientAjaxHeader,
    async (req: Request, res: Response) => {
      const clientKey = `sihawa:${getClientKey(req)}`;
      if (!checkRateLimit(clientKey)) {
        res.status(429).json({
          error: 'Terlalu banyak percobaan login SIHAWA. Silakan tunggu beberapa menit.',
        });
        return;
      }

      const challengeId =
        typeof req.body?.challengeId === 'string' ? req.body.challengeId.trim() : '';
      const username = typeof req.body?.username === 'string' ? req.body.username.trim() : '';
      const password = typeof req.body?.password === 'string' ? req.body.password : '';
      const captchaText =
        typeof req.body?.captchaText === 'string' ? req.body.captchaText.trim() : '';

      if (!challengeId || !username || !password || !captchaText) {
        res.status(400).json({
          error: 'NIP/Username, password, dan kode captcha SIHAWA wajib diisi.',
        });
        return;
      }
      if (username.length > 80 || password.length > 128 || captchaText.length > 20) {
        res.status(400).json({ error: 'Panjang input login SIHAWA melebihi batas.' });
        return;
      }

      try {
        const session = await loginSihawaOperator({
          challengeId,
          username,
          password,
          captchaText,
        });
        loginAttempts.delete(clientKey);
        res.json(session);
      } catch (err) {
        recordFailedAttempt(clientKey);
        const message =
          err instanceof Error ? err.message : 'Gagal menghubungkan akun SIHAWA.';
        res.status(401).json({ error: message });
      }
    }
  );

  app.post(
    '/api/sihawa/operator/fetch-daily',
    requireClientAjaxHeader,
    async (req: Request, res: Response) => {
      const sessionId =
        typeof req.body?.sessionId === 'string' ? req.body.sessionId.trim() : '';
      const rawCat = req.body?.category;
      const category: 'PNS' | 'PPPK' | 'ALL' =
        rawCat === 'PNS' || rawCat === 'PPPK' || rawCat === 'ALL' ? rawCat : 'ALL';
      const rawMode = req.body?.syncMode;
      const syncMode =
        rawMode === 'DAILY_UNIT' ||
        rawMode === 'REDUCE_PRESENCE' ||
        rawMode === 'HISTORY_CURRENT' ||
        rawMode === 'HISTORY_PREVIOUS' ||
        rawMode === 'HISTORY_EVIDENCE' ||
        rawMode === 'MONTHLY_FULL' ||
        rawMode === 'AUTO'
          ? rawMode
          : 'AUTO';
      const dateIso =
        typeof req.body?.dateIso === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(req.body.dateIso)
          ? req.body.dateIso
          : undefined;

      if (!sessionId) {
        res.status(400).json({ error: 'ID sesi Operator SIHAWA wajib disertakan.' });
        return;
      }

      try {
        const result = await fetchSihawaOperatorDailyPresence(
          sessionId,
          category,
          dateIso,
          syncMode
        );
        res.json(result);
      } catch (err) {
        const message =
          err instanceof Error ? err.message : 'Gagal mengambil daftar presensi harian SIHAWA.';
        res.status(502).json({ error: message });
      }
    }
  );

  app.post(
    '/api/sihawa/operator/fetch-monthly',
    requireClientAjaxHeader,
    async (req: Request, res: Response) => {
      const sessionId =
        typeof req.body?.sessionId === 'string' ? req.body.sessionId.trim() : '';
      const rawCat = req.body?.category;
      const category: 'PNS' | 'PPPK' | 'ALL' =
        rawCat === 'PNS' || rawCat === 'PPPK' || rawCat === 'ALL' ? rawCat : 'ALL';
      const month = Number(req.body?.month);
      const year = Number(req.body?.year);

      if (!sessionId) {
        res.status(400).json({ error: 'ID sesi Operator SIHAWA wajib disertakan.' });
        return;
      }
      if (!Number.isInteger(month) || month < 1 || month > 12) {
        res.status(400).json({ error: 'Parameter bulan harus berupa angka 1 sampai 12.' });
        return;
      }
      if (!Number.isInteger(year) || year < 2020 || year > 2035) {
        res.status(400).json({ error: 'Parameter tahun tidak valid (2020–2035).' });
        return;
      }

      try {
        const result = await fetchSihawaOperatorMonthlyPresence(
          sessionId,
          category,
          month,
          year
        );
        res.json(result);
      } catch (err) {
        const message =
          err instanceof Error ? err.message : 'Gagal menarik presensi 1 bulan dari SIHAWA.';
        res.status(502).json({ error: message });
      }
    }
  );

  app.post(
    '/api/sihawa/operator/logout',
    requireClientAjaxHeader,
    (req: Request, res: Response) => {
      const sessionId =
        typeof req.body?.sessionId === 'string' ? req.body.sessionId.trim() : '';
      if (sessionId) {
        logoutSihawaOperator(sessionId);
      }
      res.json({ ok: true });
    }
  );

  // Ensure unmatched /api/* endpoints always return JSON rather than HTML SPA fallback
  app.use('/api', (_req: Request, res: Response) => {
    res.status(404).json({ error: 'Endpoint API tidak ditemukan pada server aplikasi.' });
  });
}

export function createApiApp(): Express {
  const app = express();
  mountApiRoutes(app);
  return app;
}
