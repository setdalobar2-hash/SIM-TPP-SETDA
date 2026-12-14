import type { AuditLogEntry, DeadlineConfig, PaguAnggaranConfig } from '../types/tpp';

export interface RegisteredAdminAccount {
  id: string;
  adminName: string;
  role: 'ADMIN BAGIAN UMUM';
  unit?: string;
  createdAt: string;
  createdBy?: string;
  isEnv?: boolean;
  isCurrent?: boolean;
}

export interface ServerAuthStatus {
  role: 'ADMIN BAGIAN UMUM';
  hasEnvPasscode: boolean;
  needsSetup: boolean;
  authenticated: boolean;
  adminName: string;
  encryptionScheme: string;
  registeredAdmins: RegisteredAdminAccount[];
}

export interface ServerLoginResponse {
  token: string;
  accountId?: string;
  role: 'ADMIN BAGIAN UMUM';
  adminName: string;
  expiresAt: number;
}

async function parseSafeJson<T>(res: Response): Promise<T> {
  const contentType = (res.headers.get('content-type') || '').toLowerCase();
  const rawText = await res.text();
  const trimmed = rawText.trim();

  if (
    trimmed.startsWith('<!doctype') ||
    trimmed.startsWith('<!DOCTYPE') ||
    trimmed.startsWith('<html') ||
    (!contentType.includes('application/json') && trimmed.startsWith('<'))
  ) {
    throw new Error(
      'Endpoint autentikasi server (/api/auth) belum aktif pada host statis ini. Gunakan tab Login Email & Sandi (Firebase) atau pastikan serverless /api aktif.'
    );
  }

  let parsed: unknown;
  try {
    parsed = trimmed ? JSON.parse(trimmed) : {};
  } catch {
    throw new Error(`Server mengembalikan respons tidak valid (HTTP ${res.status}).`);
  }

  if (!res.ok) {
    const errObj = parsed as { error?: string; message?: string };
    throw new Error(errObj?.error || errObj?.message || `HTTP ${res.status}`);
  }

  return parsed as T;
}

export async function getServerAuthStatus(token?: string | null): Promise<ServerAuthStatus> {
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  const res = await fetch('/api/auth/status', { headers });
  return parseSafeJson<ServerAuthStatus>(res);
}

export async function setupServerAdminPasscode(
  adminName: string,
  password: string
): Promise<ServerLoginResponse> {
  const res = await fetch('/api/auth/setup', {
    method: 'POST',
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ adminName, password }),
  });
  return parseSafeJson<ServerLoginResponse>(res);
}

export async function loginServerAdmin(
  adminName: string,
  password: string,
  accountId?: string
): Promise<ServerLoginResponse> {
  const res = await fetch('/api/auth/login', {
    method: 'POST',
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ accountId, adminName, password }),
  });
  return parseSafeJson<ServerLoginResponse>(res);
}

export async function logoutServerAdmin(token: string): Promise<void> {
  await fetch('/api/auth/logout', {
    method: 'POST',
    headers: {
      Accept: 'application/json',
      Authorization: `Bearer ${token}`,
    },
  }).catch(() => {});
}

export async function fetchServerAdminAccounts(
  token: string
): Promise<RegisteredAdminAccount[]> {
  const res = await fetch('/api/auth/accounts', {
    headers: {
      Accept: 'application/json',
      Authorization: `Bearer ${token}`,
    },
  });
  const data = await parseSafeJson<{ accounts?: RegisteredAdminAccount[] }>(res);
  return Array.isArray(data.accounts) ? data.accounts : [];
}

export async function createServerAdminAccount(
  token: string,
  payload: { adminName: string; unit?: string; password: string }
): Promise<RegisteredAdminAccount> {
  const res = await fetch('/api/auth/accounts', {
    method: 'POST',
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(payload),
  });
  const data = await parseSafeJson<{ account: RegisteredAdminAccount }>(res);
  return data.account;
}

export async function deleteServerAdminAccount(
  token: string,
  accountId: string
): Promise<void> {
  const res = await fetch(`/api/auth/accounts/${encodeURIComponent(accountId)}`, {
    method: 'DELETE',
    headers: {
      Accept: 'application/json',
      Authorization: `Bearer ${token}`,
    },
  });
  await parseSafeJson<{ ok: boolean }>(res);
}

export async function fetchServerAuditLogs(token: string): Promise<AuditLogEntry[]> {
  const res = await fetch('/api/audit-logs', {
    headers: {
      Accept: 'application/json',
      Authorization: `Bearer ${token}`,
    },
  });
  const data = await parseSafeJson<{ logs?: AuditLogEntry[] }>(res);
  return Array.isArray(data.logs) ? data.logs : [];
}

export async function postServerAuditLog(
  token: string,
  payload: Omit<AuditLogEntry, 'id' | 'timestamp'>
): Promise<AuditLogEntry> {
  const res = await fetch('/api/audit-logs', {
    method: 'POST',
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(payload),
  });
  const data = await parseSafeJson<{ entry: AuditLogEntry }>(res);
  return data.entry;
}

export async function fetchServerPaguSettings(token: string): Promise<PaguAnggaranConfig> {
  const res = await fetch('/api/settings/pagu', {
    headers: {
      Accept: 'application/json',
      Authorization: `Bearer ${token}`,
    },
  });
  const data = await parseSafeJson<{ settings: PaguAnggaranConfig }>(res);
  return data.settings;
}

export async function updateServerPaguSettings(
  token: string,
  monthlyPagu: number,
  yearlyPagu: number
): Promise<PaguAnggaranConfig> {
  const res = await fetch('/api/settings/pagu', {
    method: 'PUT',
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ monthlyPagu, yearlyPagu }),
  });
  const data = await parseSafeJson<{ settings: PaguAnggaranConfig }>(res);
  return data.settings;
}

export async function fetchServerDeadlineSettings(token: string): Promise<DeadlineConfig> {
  const res = await fetch('/api/settings/deadline', {
    headers: {
      Accept: 'application/json',
      Authorization: `Bearer ${token}`,
    },
  });
  const data = await parseSafeJson<{ settings: DeadlineConfig }>(res);
  return data.settings;
}

export async function updateServerDeadlineSettings(
  token: string,
  next: {
    deadlineDay: number;
    cycleMode: DeadlineConfig['cycleMode'];
    warningDays: number;
    cutoffTime: string;
    note: string;
  }
): Promise<DeadlineConfig> {
  const res = await fetch('/api/settings/deadline', {
    method: 'PUT',
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(next),
  });
  const data = await parseSafeJson<{ settings: DeadlineConfig }>(res);
  return data.settings;
}
