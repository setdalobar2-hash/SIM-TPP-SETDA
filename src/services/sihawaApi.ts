import type {
  SihawaDailySyncResult,
  SihawaDashboardPayload,
  SihawaOperatorChallenge,
  SihawaOperatorSessionInfo,
  SihawaSyncMode,
} from '../types/sihawa';

async function parseSafeJsonResponse<T>(res: Response): Promise<T> {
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
      'Layanan proxy /api/sihawa belum aktif pada host ini (server mengembalikan halaman HTML). Pastikan aplikasi dijalankan melalui server Node/Express (port 3000) atau buka langsung portal SIHAWA.'
    );
  }

  let parsed: unknown;
  try {
    parsed = trimmed ? JSON.parse(trimmed) : {};
  } catch {
    throw new Error(
      res.ok
        ? 'Format respons dari layanan SIHAWA tidak berupa JSON yang valid.'
        : `Server mengembalikan respons non-JSON (HTTP ${res.status}).`
    );
  }

  if (!res.ok) {
    const errObj = parsed as { error?: string; message?: string };
    throw new Error(errObj?.error || errObj?.message || `HTTP ${res.status}`);
  }

  return parsed as T;
}

async function fetchWithTimeout(
  input: RequestInfo | URL,
  init: RequestInit,
  timeoutMs = 24_000
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(input, { ...init, signal: controller.signal });
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw new Error(
        'Permintaan ke layanan SIHAWA melebihi batas waktu. Coba pilih Sumber Data spesifik (mis. Riwayat Bulan Ini atau Presensi Harian Unit).'
      );
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

export async function fetchSihawaDashboardApi(
  division: string,
  tpp: '' | '0' | '1',
  forceRefresh = false
): Promise<SihawaDashboardPayload> {
  const qs = new URLSearchParams({ division, tpp });
  if (forceRefresh) qs.set('refresh', '1');
  const res = await fetchWithTimeout(
    `/api/sihawa/dashboard?${qs.toString()}`,
    { headers: { Accept: 'application/json' } },
    20_000
  );
  return parseSafeJsonResponse<SihawaDashboardPayload>(res);
}

export async function fetchSihawaChallengeApi(): Promise<SihawaOperatorChallenge> {
  const res = await fetchWithTimeout(
    '/api/sihawa/operator/challenge',
    { headers: { Accept: 'application/json' } },
    20_000
  );
  return parseSafeJsonResponse<SihawaOperatorChallenge>(res);
}

export async function loginSihawaOperatorApi(payload: {
  challengeId: string;
  username: string;
  password: string;
  captchaText: string;
}): Promise<SihawaOperatorSessionInfo> {
  const res = await fetchWithTimeout(
    '/api/sihawa/operator/login',
    {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
        'X-Requested-With': 'SIP-TPP-Client',
      },
      body: JSON.stringify(payload),
    },
    22_000
  );
  return parseSafeJsonResponse<SihawaOperatorSessionInfo>(res);
}

export async function fetchSihawaDailyApi(payload: {
  sessionId: string;
  category: 'ALL' | 'PNS' | 'PPPK';
  dateIso: string;
  syncMode?: SihawaSyncMode;
}): Promise<SihawaDailySyncResult> {
  const res = await fetchWithTimeout(
    '/api/sihawa/operator/fetch-daily',
    {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
        'X-Requested-With': 'SIP-TPP-Client',
      },
      body: JSON.stringify(payload),
    },
    35_000
  );
  return parseSafeJsonResponse<SihawaDailySyncResult>(res);
}

export async function fetchSihawaMonthlyApi(payload: {
  sessionId: string;
  category: 'ALL' | 'PNS' | 'PPPK';
  month: number;
  year: number;
}): Promise<SihawaDailySyncResult> {
  const res = await fetchWithTimeout(
    '/api/sihawa/operator/fetch-monthly',
    {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
        'X-Requested-With': 'SIP-TPP-Client',
      },
      body: JSON.stringify(payload),
    },
    65_000
  );
  return parseSafeJsonResponse<SihawaDailySyncResult>(res);
}

export async function logoutSihawaOperatorApi(sessionId: string): Promise<void> {
  await fetch('/api/sihawa/operator/logout', {
    method: 'POST',
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/json',
      'X-Requested-With': 'SIP-TPP-Client',
    },
    body: JSON.stringify({ sessionId }),
  }).catch(() => {});
}
