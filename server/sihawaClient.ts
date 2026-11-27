import crypto from 'node:crypto';
import https from 'node:https';
import type {
  SihawaChartSlice,
  SihawaDailySyncResult,
  SihawaDashboardPayload,
  SihawaDivisionOption,
  SihawaEarliestEmployee,
  SihawaEndpointDiagnostic,
  SihawaLateUnitItem,
  SihawaOperatorChallenge,
  SihawaOperatorSessionInfo,
  SihawaParsedDailyRow,
  SihawaRoleSummaryRow,
  SihawaSyncMode,
  SihawaUnitAttendanceRow,
  SihawaWeeklyTrendItem,
} from '../src/types/sihawa.ts';

const SIHAWA_HOST = 'sihawa.lombokbaratkab.go.id';
const SIHAWA_ORIGIN = `https://${SIHAWA_HOST}`;
const REQUEST_TIMEOUT_MS = 18_000;
const DASHBOARD_CACHE_TTL_MS = 45_000;
const CHALLENGE_TTL_MS = 5 * 60 * 1000;
const OPERATOR_SESSION_TTL_MS = 60 * 60 * 1000;

// Scoped HTTPS agent strictly for sihawa.lombokbaratkab.go.id:
// - rejectUnauthorized: false (government nginx omits intermediate CA)
// - keepAlive: false & maxCachedSessions: 0 prevent stale pooled sockets / TLS session ticket resets ("socket hang up")
const sihawaHttpsAgent = new https.Agent({
  keepAlive: false,
  maxCachedSessions: 0,
  rejectUnauthorized: false,
});

interface CacheEntry {
  expiresAt: number;
  data: SihawaDashboardPayload;
}

interface OperatorChallengeState {
  id: string;
  cookies: Map<string, string>;
  csrfToken: string;
  captchaKey: string;
  expiresAt: number;
}

interface OperatorSessionState {
  id: string;
  username: string;
  displayName: string;
  cookies: Map<string, string>;
  connectedAt: string;
  expiresAt: number;
}

const dashboardCache = new Map<string, CacheEntry>();
const challengeStore = new Map<string, OperatorChallengeState>();
const inFlightChallengeIds = new Set<string>();
const operatorSessions = new Map<string, OperatorSessionState>();

const DAY_ID_MAP: Record<string, string> = {
  Monday: 'Senin',
  Tuesday: 'Selasa',
  Wednesday: 'Rabu',
  Thursday: 'Kamis',
  Friday: 'Jumat',
  Saturday: 'Sabtu',
  Sunday: 'Minggu',
};

function cleanupExpiredStores(): void {
  const now = Date.now();
  for (const [k, v] of dashboardCache.entries()) {
    if (now > v.expiresAt) dashboardCache.delete(k);
  }
  for (const [k, v] of challengeStore.entries()) {
    if (now > v.expiresAt) challengeStore.delete(k);
  }
  for (const [k, v] of operatorSessions.entries()) {
    if (now > v.expiresAt) operatorSessions.delete(k);
  }
}

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/&#x([0-9a-fA-F]+);/g, (_m, hex) => String.fromCharCode(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_m, dec) => String.fromCharCode(parseInt(dec, 10)));
}

function stripTags(html: string): string {
  return decodeHtmlEntities(html.replace(/<[^>]+>/g, ' '))
    .replace(/\s+/g, ' ')
    .trim();
}

function parseIndonesianNumber(raw: string): number {
  const cleaned = raw.replace(/%/g, '').trim();
  if (!cleaned) return 0;
  if (cleaned.includes(',') && cleaned.includes('.')) {
    return Number(cleaned.replace(/\./g, '').replace(',', '.')) || 0;
  }
  if (cleaned.includes(',')) {
    return Number(cleaned.replace(',', '.')) || 0;
  }
  if (/^\d{1,3}(\.\d{3})+$/.test(cleaned)) {
    return Number(cleaned.replace(/\./g, '')) || 0;
  }
  return Number(cleaned) || 0;
}

function mergeCookies(target: Map<string, string>, setCookieHeaders?: string[]): void {
  if (!setCookieHeaders || !Array.isArray(setCookieHeaders)) return;
  for (const header of setCookieHeaders) {
    const firstPart = header.split(';')[0];
    const eqIdx = firstPart.indexOf('=');
    if (eqIdx > 0) {
      const name = firstPart.slice(0, eqIdx).trim();
      const val = firstPart.slice(eqIdx + 1).trim();
      if (val) {
        target.set(name, val);
      } else {
        target.delete(name);
      }
    }
  }
}

function formatCookieHeader(cookies: Map<string, string>): string {
  return Array.from(cookies.entries())
    .map(([k, v]) => `${k}=${v}`)
    .join('; ');
}

interface HttpRawResponse {
  statusCode: number;
  finalPath: string;
  headers: Record<string, string | string[] | undefined>;
  body: Buffer;
}

function isRetryableNetworkError(err: unknown): boolean {
  if (!(err instanceof Error)) return false;
  const code = (err as NodeJS.ErrnoException).code || '';
  const msg = err.message.toLowerCase();
  if (
    code === 'ECONNRESET' ||
    code === 'EPIPE' ||
    code === 'ETIMEDOUT' ||
    code === 'ECONNABORTED' ||
    code === 'EAI_AGAIN' ||
    code === 'ERR_SSL_SSLV3_ALERT_HANDSHAKE_FAILURE' ||
    code === 'ERR_TLS_CERT_ALTNAME_INVALID'
  ) {
    return true;
  }
  return (
    msg.includes('socket hang up') ||
    msg.includes('econnreset') ||
    msg.includes('epipe') ||
    msg.includes('stream was destroyed') ||
    msg.includes('client network socket disconnected') ||
    msg.includes('sihawa_socket_reset')
  );
}

function formatSihawaNetworkError(err: unknown): Error {
  if (isRetryableNetworkError(err)) {
    return new Error(
      'Koneksi ke portal sihawa.lombokbaratkab.go.id terputus sementara (reset jaringan). Silakan coba klik ulang beberapa detik lagi.'
    );
  }
  if (err instanceof Error) return err;
  return new Error('Gagal terhubung ke portal sihawa.lombokbaratkab.go.id.');
}

function requestSihawaPath(
  pathWithQuery: string,
  options?: {
    method?: 'GET' | 'POST';
    headers?: Record<string, string>;
    body?: string;
    cookies?: Map<string, string>;
    maxRedirects?: number;
  }
): Promise<HttpRawResponse> {
  if (!pathWithQuery.startsWith('/')) {
    return Promise.reject(new Error('Path SIHAWA tidak valid.'));
  }

  const method = options?.method || 'GET';
  const maxRedirects = options?.maxRedirects ?? 3;

  const execOnce = (currentPath: string): Promise<HttpRawResponse> =>
    new Promise((resolve, reject) => {
      let headersReceived = false;
      const reqHeaders: Record<string, string> = {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
        Accept: 'text/html,application/xhtml+xml,application/json,image/*,*/*;q=0.8',
        'Accept-Language': 'id-ID,id;q=0.9,en;q=0.8',
        'Accept-Encoding': 'identity',
        Connection: 'close',
        ...(options?.headers || {}),
      };
      if (options?.cookies && options.cookies.size > 0) {
        reqHeaders.Cookie = formatCookieHeader(options.cookies);
      }
      if (options?.body && method === 'POST') {
        reqHeaders['Content-Length'] = String(Buffer.byteLength(options.body));
      }

      const req = https.request(
        {
          hostname: SIHAWA_HOST,
          port: 443,
          family: 4,
          path: currentPath,
          method,
          agent: sihawaHttpsAgent,
          headers: reqHeaders,
          timeout: REQUEST_TIMEOUT_MS,
        },
        (res) => {
          headersReceived = true;
          const chunks: Buffer[] = [];
          res.on('data', (chunk) =>
            chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk))
          );
          res.on('error', (err) => reject(err));
          res.on('aborted', () => reject(new Error('SIHAWA_SOCKET_RESET')));
          res.on('end', () => {
            const setCookies = res.headers['set-cookie'];
            if (options?.cookies && setCookies) {
              mergeCookies(options.cookies, setCookies);
            }
            resolve({
              statusCode: res.statusCode || 0,
              finalPath: currentPath,
              headers: res.headers as Record<string, string | string[] | undefined>,
              body: Buffer.concat(chunks),
            });
          });
        }
      );

      req.on('timeout', () => {
        req.destroy(new Error('Koneksi ke portal SIHAWA Lombok Barat melebihi batas waktu.'));
      });
      req.on('error', (err) => {
        if (!headersReceived && isRetryableNetworkError(err)) {
          reject(Object.assign(new Error(err.message), { code: (err as NodeJS.ErrnoException).code, retryableBeforeResponse: true }));
          return;
        }
        reject(err);
      });
      if (options?.body && method === 'POST') {
        req.write(options.body);
      }
      req.end();
    });

  const execWithRetry = async (currentPath: string, redirectsLeft: number): Promise<HttpRawResponse> => {
    const maxAttempts = method === 'GET' ? 3 : 2;
    let lastErr: unknown;

    for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
      try {
        const res = await execOnce(currentPath);
        const locHeader = res.headers.location;
        if (
          redirectsLeft > 0 &&
          [301, 302, 303, 307, 308].includes(res.statusCode) &&
          typeof locHeader === 'string' &&
          locHeader.length > 0
        ) {
          let nextPath = '';
          if (locHeader.startsWith('/')) {
            nextPath = locHeader;
          } else {
            try {
              const parsed = new URL(locHeader);
              if (parsed.hostname === SIHAWA_HOST) {
                nextPath = `${parsed.pathname}${parsed.search}`;
              }
            } catch {
              // ignore cross-host redirect
            }
          }
          if (nextPath) {
            return requestSihawaPath(nextPath, {
              method: 'GET',
              cookies: options?.cookies,
              maxRedirects: redirectsLeft - 1,
            });
          }
        }
        return res;
      } catch (err) {
        lastErr = err;
        const retryable = isRetryableNetworkError(err);
        if (!retryable || attempt >= maxAttempts) {
          throw formatSihawaNetworkError(err);
        }
        await new Promise((r) => setTimeout(r, attempt * 280));
      }
    }

    throw formatSihawaNetworkError(lastErr);
  };

  return execWithRetry(pathWithQuery, maxRedirects);
}

function extractJsonScript<T>(html: string, id: string, fallback: T): T {
  const regex = new RegExp(`<script[^>]*id="${id}"[^>]*>([\\s\\S]*?)<\\/script>`, 'i');
  const match = html.match(regex);
  if (!match) return fallback;
  try {
    return JSON.parse(match[1].trim()) as T;
  } catch {
    return fallback;
  }
}

function extractKpiValue(html: string, label: string): { value: number; subtitle: string } {
  const escaped = label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const regex = new RegExp(
    `>${escaped}<\\/h6>\\s*<h5[^>]*>([\\s\\S]*?)<\\/h5>\\s*([\\s\\S]{0,280})`,
    'i'
  );
  const match = html.match(regex);
  if (!match) return { value: 0, subtitle: '' };
  const val = parseIndonesianNumber(stripTags(match[1]));
  const tail = match[2];
  const smallMatch = tail.match(/<(?:small|div)[^>]*>([\s\S]*?)<\/(?:small|div)>/i);
  const subtitle = smallMatch ? stripTags(smallMatch[1]) : '';
  return { value: val, subtitle };
}

function parseSihawaDashboardHtml(
  html: string,
  division: string,
  tppFilter: '' | '0' | '1',
  sourceUrl: string
): SihawaDashboardPayload {
  const divisions: SihawaDivisionOption[] = [];
  const divSelectMatch = html.match(/<select[^>]*name="division"[^>]*>([\s\S]*?)<\/select>/i);
  if (divSelectMatch) {
    const optRegex = /<option[^>]*value="([^"]*)"[^>]*>([\s\S]*?)<\/option>/gi;
    let optMatch: RegExpExecArray | null;
    while ((optMatch = optRegex.exec(divSelectMatch[1])) !== null) {
      const id = optMatch[1].trim();
      const name = stripTags(optMatch[2]);
      if (name) {
        divisions.push({ id, name });
      }
    }
  }

  const matchedDiv = divisions.find((d) => d.id === division);
  const divisionName =
    matchedDiv?.name || (division === '1' ? 'SEKRETARIAT DAERAH' : 'Semua instansi');

  const kpiTotal = extractKpiValue(html, 'Total Pegawai');
  const kpiAktif = extractKpiValue(html, 'User Aktif');
  const kpiHadir = extractKpiValue(html, 'Presensi Hari Ini');
  const kpiPct = extractKpiValue(html, 'Tingkat Kehadiran');
  const kpiIzin = extractKpiValue(html, 'Izin/Sakit');
  const kpiTerlambat = extractKpiValue(html, 'Terlambat');

  const weeklyDays = extractJsonScript<string[]>(html, 'weekly_days_json', []);
  const weeklyHadir = extractJsonScript<number[]>(html, 'weekly_hadir_json', []);
  const weeklyIzin = extractJsonScript<number[]>(html, 'weekly_izin_json', []);
  const weeklyTerlambat = extractJsonScript<number[]>(html, 'weekly_terlambat_json', []);

  const weeklyDatesMap = new Map<number, { dateLabel: string; pct: number }>();
  const allTables = [...html.matchAll(/<table[\s\S]*?<\/table>/gi)].map((m) => m[0]);
  const weeklyTable = allTables.find((t) => t.includes('Tanggal') && t.includes('Hadir'));
  if (weeklyTable) {
    const tbodyMatch = weeklyTable.match(/<tbody[^>]*>([\s\S]*?)<\/tbody>/i);
    if (tbodyMatch) {
      const trs = [...tbodyMatch[1].matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi)];
      trs.forEach((tr, idx) => {
        const tds = [...tr[1].matchAll(/<td[^>]*>([\s\S]*?)<\/td>/gi)].map((td) =>
          stripTags(td[1])
        );
        if (tds.length >= 4) {
          weeklyDatesMap.set(idx, {
            dateLabel: tds[1],
            pct: parseIndonesianNumber(tds[3]),
          });
        }
      });
    }
  }

  const weeklyTrend: SihawaWeeklyTrendItem[] = weeklyDays.map((day, idx) => {
    const hadir = Number(weeklyHadir[idx] || 0);
    const tblRow = weeklyDatesMap.get(idx);
    const computedPct =
      kpiTotal.value > 0 ? Number(((hadir / kpiTotal.value) * 100).toFixed(1)) : 0;
    return {
      day,
      dayId: DAY_ID_MAP[day] || day,
      dateLabel: tblRow?.dateLabel || '',
      hadir,
      izin: Number(weeklyIzin[idx] || 0),
      terlambat: Number(weeklyTerlambat[idx] || 0),
      persentase: tblRow ? tblRow.pct : computedPct,
    };
  });

  const zipChart = (labelsId: string, countsId: string): SihawaChartSlice[] => {
    const labels = extractJsonScript<string[]>(html, labelsId, []);
    const counts = extractJsonScript<number[]>(html, countsId, []);
    return labels.map((label, i) => ({
      label: String(label),
      count: Number(counts[i] || 0),
    }));
  };

  const statusComposition = zipChart('status_labels_json', 'status_counts_json');
  const arrivalSummary = zipChart('arrival_labels_json', 'arrival_counts_json');
  const arrivalBuckets = zipChart('arrival_bucket_labels_json', 'arrival_bucket_counts_json');
  const shiftSummary = zipChart('shift_labels_json', 'shift_counts_json');
  const deviceSummary = zipChart('device_labels_json', 'device_counts_json');

  const lateLabels = extractJsonScript<string[]>(html, 'late_div_labels_json', []);
  const lateCounts = extractJsonScript<number[]>(html, 'late_div_counts_json', []);
  const lateByUnit: SihawaLateUnitItem[] = lateLabels.map((unit, i) => ({
    unit: String(unit),
    count: Number(lateCounts[i] || 0),
  }));

  const unitAttendance: SihawaUnitAttendanceRow[] = [];
  const divTableMatch = html.match(/<table[^>]*id="table-division-presence"[\s\S]*?<\/table>/i);
  if (divTableMatch) {
    const tbodyMatch = divTableMatch[0].match(/<tbody[^>]*>([\s\S]*?)<\/tbody>/i);
    if (tbodyMatch) {
      const trs = [...tbodyMatch[1].matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi)];
      for (const tr of trs) {
        const tds = [...tr[1].matchAll(/<td[^>]*>([\s\S]*?)<\/td>/gi)].map((td) =>
          stripTags(td[1])
        );
        if (tds.length >= 5 && tds[0]) {
          unitAttendance.push({
            unit: tds[0],
            total: parseIndonesianNumber(tds[1]),
            hadir: parseIndonesianNumber(tds[2]),
            persentase: parseIndonesianNumber(tds[3]),
            status: tds[4],
          });
        }
      }
    }
  }

  const earliestToday: SihawaEarliestEmployee[] = [];
  const earlyHeadingIdx = html.indexOf('Paling Awal Hari Ini');
  if (earlyHeadingIdx > -1) {
    const ulSlice = html.slice(earlyHeadingIdx, earlyHeadingIdx + 6500);
    const ulMatch = ulSlice.match(/<ul[\s\S]*?<\/ul>/i);
    if (ulMatch) {
      const lis = [...ulMatch[0].matchAll(/<li[\s\S]*?<\/li>/gi)];
      lis.forEach((li, idx) => {
        const namaMatch = li[0].match(/<h6[^>]*>([\s\S]*?)<\/h6>/i);
        const unitMatch = li[0].match(/<small[^>]*>([\s\S]*?)<\/small>/i);
        const timeMatch = li[0].match(/<span[^>]*badge[^>]*>([\s\S]*?)<\/span>/i);
        const nama = namaMatch ? stripTags(namaMatch[1]) : '';
        if (nama) {
          earliestToday.push({
            rank: idx + 1,
            nama,
            unit: unitMatch ? stripTags(unitMatch[1]) : '',
            waktu: timeMatch ? stripTags(timeMatch[1]) : '',
          });
        }
      });
    }
  }

  const roleSummary: SihawaRoleSummaryRow[] = [];
  const roleTable = allTables.find((t) => t.includes('Peran') && t.includes('User aktif'));
  if (roleTable) {
    const tbodyMatch = roleTable.match(/<tbody[^>]*>([\s\S]*?)<\/tbody>/i);
    if (tbodyMatch) {
      const trs = [...tbodyMatch[1].matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi)];
      for (const tr of trs) {
        const tds = [...tr[1].matchAll(/<td[^>]*>([\s\S]*?)<\/td>/gi)].map((td) =>
          stripTags(td[1])
        );
        if (tds.length >= 4) {
          const userAktif = parseIndonesianNumber(tds[1]);
          const hadir = parseIndonesianNumber(tds[2]);
          if (userAktif > 0 || hadir > 0) {
            roleSummary.push({
              role: tds[0],
              userAktif,
              hadir,
              persentase: parseIndonesianNumber(tds[3]),
            });
          }
        }
      }
    }
  }

  return {
    sourceUrl,
    fetchedAt: new Date().toISOString(),
    cached: false,
    division,
    divisionName,
    tppFilter,
    divisions,
    summary: {
      totalPegawai: kpiTotal.value,
      divisionLabel: kpiTotal.subtitle || divisionName,
      userAktif: kpiAktif.value,
      presensiHariIni: kpiHadir.value,
      tingkatKehadiranPct: kpiPct.value,
      tingkatKehadiranDelta: kpiPct.subtitle,
      izinSakit: kpiIzin.value,
      terlambat: kpiTerlambat.value,
      rataTerlambatMenit: kpiTerlambat.subtitle,
    },
    weeklyTrend,
    statusComposition,
    arrivalSummary,
    arrivalBuckets,
    lateByUnit,
    shiftSummary,
    deviceSummary,
    unitAttendance,
    earliestToday,
    roleSummary,
  };
}

export function validateSihawaDashboardParams(rawDivision: unknown, rawTpp: unknown): {
  division: string;
  tpp: '' | '0' | '1';
} {
  let division = '1';
  if (typeof rawDivision === 'string') {
    const trimmed = rawDivision.trim();
    if (trimmed === '' || /^\d{1,4}$/.test(trimmed)) {
      division = trimmed;
    }
  }

  let tpp: '' | '0' | '1' = '1';
  if (rawTpp === '' || rawTpp === '0' || rawTpp === '1') {
    tpp = rawTpp;
  }

  return { division, tpp };
}

export async function fetchSihawaDashboard(
  division: string,
  tpp: '' | '0' | '1',
  forceRefresh = false
): Promise<SihawaDashboardPayload> {
  cleanupExpiredStores();
  const cacheKey = `${division}|${tpp}`;
  const cached = dashboardCache.get(cacheKey);
  if (!forceRefresh && cached && Date.now() < cached.expiresAt) {
    return { ...cached.data, cached: true };
  }

  const params = new URLSearchParams();
  params.set('division', division);
  params.set('tpp', tpp);
  const pathWithQuery = `/dashboard/?${params.toString()}`;
  const fullUrl = `${SIHAWA_ORIGIN}${pathWithQuery}`;

  const res = await requestSihawaPath(pathWithQuery);
  if (res.statusCode < 200 || res.statusCode >= 300) {
    throw new Error(`Portal SIHAWA merespons status HTTP ${res.statusCode}.`);
  }

  const html = res.body.toString('utf8');
  if (!html.includes('weekly_hadir_json') && !html.includes('Total Pegawai')) {
    throw new Error('Struktur halaman dashboard SIHAWA tidak dikenali.');
  }

  const parsed = parseSihawaDashboardHtml(html, division, tpp, fullUrl);
  dashboardCache.set(cacheKey, {
    expiresAt: Date.now() + DASHBOARD_CACHE_TTL_MS,
    data: parsed,
  });

  return parsed;
}

// =========================================================================
// SIHAWA Operator Captcha + Authenticated Daily & History Presence Bridge
// =========================================================================

export async function createSihawaOperatorChallenge(): Promise<SihawaOperatorChallenge> {
  cleanupExpiredStores();
  const cookies = new Map<string, string>();
  const loginRes = await requestSihawaPath('/login/', { cookies });
  if (loginRes.statusCode < 200 || loginRes.statusCode >= 300) {
    throw new Error(`Gagal membuka halaman login SIHAWA (HTTP ${loginRes.statusCode}).`);
  }

  const html = loginRes.body.toString('utf8');
  const csrfMatch = html.match(/name="csrfmiddlewaretoken"\s+value="([^"]+)"/i);
  const captchaKeyMatch = html.match(/name="captcha_0"\s+value="([^"]+)"/i);
  const captchaImgMatch = html.match(/src="(\/captcha\/image\/[^"]+)"/i);

  if (!csrfMatch || !captchaKeyMatch || !captchaImgMatch) {
    throw new Error('Komponen CSRF atau captcha SIHAWA tidak ditemukan di halaman login.');
  }

  const imgPath = captchaImgMatch[1];
  const imgRes = await requestSihawaPath(imgPath, { cookies });
  if (imgRes.statusCode !== 200 || imgRes.body.length === 0) {
    throw new Error('Gagal mengunduh gambar captcha SIHAWA.');
  }

  const contentType =
    (typeof imgRes.headers['content-type'] === 'string' &&
      imgRes.headers['content-type'].split(';')[0]) ||
    'image/png';
  const base64 = imgRes.body.toString('base64');
  const challengeId = crypto.randomUUID();

  challengeStore.set(challengeId, {
    id: challengeId,
    cookies,
    csrfToken: csrfMatch[1],
    captchaKey: captchaKeyMatch[1],
    expiresAt: Date.now() + CHALLENGE_TTL_MS,
  });

  return {
    challengeId,
    captchaImageDataUrl: `data:${contentType};base64,${base64}`,
    expiresInSeconds: Math.floor(CHALLENGE_TTL_MS / 1000),
  };
}

export async function loginSihawaOperator(params: {
  challengeId: string;
  username: string;
  password: string;
  captchaText: string;
}): Promise<SihawaOperatorSessionInfo> {
  cleanupExpiredStores();
  const challenge = challengeStore.get(params.challengeId);
  if (!challenge || Date.now() > challenge.expiresAt) {
    throw new Error('Sesi captcha SIHAWA sudah kedaluwarsa. Muat ulang captcha.');
  }
  if (inFlightChallengeIds.has(params.challengeId)) {
    throw new Error('Permintaan login sedang diproses. Mohon tunggu sebentar.');
  }
  inFlightChallengeIds.add(params.challengeId);

  let res: HttpRawResponse;
  const cookies = new Map(challenge.cookies);
  try {
    const formBody = new URLSearchParams({
      csrfmiddlewaretoken: challenge.csrfToken,
      username: params.username.trim(),
      password: params.password,
      captcha_0: challenge.captchaKey,
      captcha_1: params.captchaText.trim(),
    }).toString();

    res = await requestSihawaPath('/login/', {
      method: 'POST',
      cookies,
      body: formBody,
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        Referer: `${SIHAWA_ORIGIN}/login/`,
        Origin: SIHAWA_ORIGIN,
      },
      maxRedirects: 2,
    });
    challengeStore.delete(params.challengeId);
  } finally {
    inFlightChallengeIds.delete(params.challengeId);
  }

  const html = res.body.toString('utf8');
  const hasSessionCookie = cookies.has('sessionid');
  const stillOnLoginForm =
    html.includes('name="captcha_0"') && html.includes('action="/login/"');

  if (!hasSessionCookie || stillOnLoginForm) {
    const errAlertMatch = html.match(/<div[^>]*class="[^"]*alert-danger[^"]*"[^>]*>([\s\S]*?)<\/div>/i);
    const errDetail = errAlertMatch ? stripTags(errAlertMatch[1]) : '';
    throw new Error(
      errDetail ||
        'Login ke SIHAWA gagal. Periksa kembali NIP/Username, password, atau kode captcha.'
    );
  }

  let displayName = params.username.trim();
  const greetMatch = html.match(/Halo,\s*([^<!]+)[!<]/i);
  if (greetMatch && stripTags(greetMatch[1])) {
    displayName = stripTags(greetMatch[1]);
  }

  const sessionId = crypto.randomUUID();
  const connectedAt = new Date().toISOString();
  operatorSessions.set(sessionId, {
    id: sessionId,
    username: params.username.trim(),
    displayName,
    cookies,
    connectedAt,
    expiresAt: Date.now() + OPERATOR_SESSION_TTL_MS,
  });

  return {
    sessionId,
    username: params.username.trim(),
    displayName,
    connectedAt,
  };
}

const MONTH_NAME_MAP: Record<string, number> = {
  januari: 1, january: 1, jan: 1,
  februari: 2, february: 2, feb: 2,
  maret: 3, march: 3, mar: 3,
  april: 4, apr: 4,
  mei: 5, may: 5,
  juni: 6, june: 6, jun: 6,
  juli: 7, july: 7, jul: 7,
  agustus: 8, august: 8, agust: 8, agu: 8, agt: 8, aug: 8,
  september: 9, sept: 9, sep: 9,
  oktober: 10, october: 10, okt: 10, oct: 10,
  november: 11, nopember: 11, nov: 11, nop: 11,
  desember: 12, december: 12, des: 12, dec: 12,
};

function getWitaTodayIso(): string {
  // WITA = UTC+8
  const witaMs = Date.now() + 8 * 60 * 60 * 1000;
  return new Date(witaMs).toISOString().slice(0, 10);
}

function getRecentWeekdaysIso(baseIso: string, count = 3): string[] {
  const result: string[] = [];
  const baseDate = new Date(`${baseIso}T12:00:00Z`);
  if (Number.isNaN(baseDate.getTime())) return result;
  for (let offset = 1; offset <= 7 && result.length < count; offset++) {
    const d = new Date(baseDate.getTime() - offset * 86_400_000);
    const day = d.getUTCDay();
    if (day !== 0 && day !== 6) {
      result.push(d.toISOString().slice(0, 10));
    }
  }
  return result;
}

function normalizeTimeToken(raw: string): string {
  const m = raw.match(/([01]?\d|2[0-3])[:.]([0-5]\d)/);
  if (!m) return '';
  return `${m[1].padStart(2, '0')}:${m[2]}`;
}

function extractTimeTokens(text: string): string[] {
  const colonMatches = text.match(/\b([01]?\d|2[0-3]):([0-5]\d)(?::[0-5]\d)?\b/g) || [];
  if (colonMatches.length > 0) {
    return colonMatches.map(normalizeTimeToken).filter(Boolean);
  }
  const dotMatches = text.match(/\b([01]?\d|2[0-3])\.([0-5]\d)(?!\.\d)\b/g) || [];
  return dotMatches.map(normalizeTimeToken).filter(Boolean);
}

function parseFlexibleDateCell(
  rawText: string,
  fallbackIsoDate: string
): { isoDate: string; day: number } | null {
  const txt = rawText.trim();
  if (!txt) return null;

  const isoMatch = txt.match(/\b(\d{4})[-/](\d{1,2})[-/](\d{1,2})\b/);
  if (isoMatch) {
    const y = Number(isoMatch[1]);
    const m = Number(isoMatch[2]);
    const d = Number(isoMatch[3]);
    if (y >= 2000 && m >= 1 && m <= 12 && d >= 1 && d <= 31) {
      return {
        isoDate: `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`,
        day: d,
      };
    }
  }

  const dmySlash = txt.match(/\b(\d{1,2})[/-](\d{1,2})[/-](\d{2,4})\b/);
  if (dmySlash) {
    const d = Number(dmySlash[1]);
    const m = Number(dmySlash[2]);
    let y = Number(dmySlash[3]);
    if (y < 100) y += 2000;
    if (d >= 1 && d <= 31 && m >= 1 && m <= 12) {
      return {
        isoDate: `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`,
        day: d,
      };
    }
  }

  const dMonthY = txt.match(/\b(\d{1,2})\s+([A-Za-z]+)\s+(\d{4})\b/);
  if (dMonthY) {
    const d = Number(dMonthY[1]);
    const m = MONTH_NAME_MAP[dMonthY[2].toLowerCase()];
    const y = Number(dMonthY[3]);
    if (d >= 1 && d <= 31 && m) {
      return {
        isoDate: `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`,
        day: d,
      };
    }
  }

  const fallbackParts = fallbackIsoDate.split('-');
  const fallbackYear = Number(fallbackParts[0]) || new Date().getFullYear();

  const dMonthNoYear = txt.match(/\b(\d{1,2})\s+([A-Za-z]{3,12})\b/);
  if (dMonthNoYear) {
    const d = Number(dMonthNoYear[1]);
    const m = MONTH_NAME_MAP[dMonthNoYear[2].toLowerCase()];
    if (d >= 1 && d <= 31 && m) {
      return {
        isoDate: `${fallbackYear}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`,
        day: d,
      };
    }
  }

  const dmShort = txt.match(/\b(\d{1,2})\/(\d{1,2})\b/);
  if (dmShort) {
    const d = Number(dmShort[1]);
    const m = Number(dmShort[2]);
    if (d >= 1 && d <= 31 && m >= 1 && m <= 12) {
      return {
        isoDate: `${fallbackYear}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`,
        day: d,
      };
    }
  }

  return null;
}

function resolveRelativePath(rawUrl: string, basePath: string): string | null {
  const trimmed = decodeHtmlEntities(rawUrl.trim());
  if (!trimmed || trimmed.startsWith('#') || trimmed.startsWith('javascript:')) return null;
  if (trimmed.startsWith('http://') || trimmed.startsWith('https://')) {
    try {
      const parsed = new URL(trimmed);
      if (parsed.hostname !== SIHAWA_HOST) return null;
      return `${parsed.pathname}${parsed.search}`;
    } catch {
      return null;
    }
  }
  try {
    const base = new URL(basePath.startsWith('/') ? basePath : `/${basePath}`, SIHAWA_ORIGIN);
    const resolved = new URL(trimmed, base);
    if (resolved.hostname !== SIHAWA_HOST) return null;
    return `${resolved.pathname}${resolved.search}`;
  } catch {
    return null;
  }
}

interface DetectedAjaxCandidate {
  path: string;
  method: 'GET' | 'POST';
  isHtmx: boolean;
}

function extractDetectedAjaxCandidates(html: string, basePath: string): DetectedAjaxCandidate[] {
  const candidates = new Map<string, DetectedAjaxCandidate>();
  const add = (rawUrl: string, method: 'GET' | 'POST', isHtmx: boolean) => {
    const resolved = resolveRelativePath(rawUrl, basePath);
    if (!resolved) return;
    if (
      resolved.startsWith('/static/') ||
      resolved.startsWith('/captcha/') ||
      resolved.startsWith('/login') ||
      resolved.includes('/logout')
    ) {
      return;
    }
    const key = `${method}:${resolved}`;
    if (!candidates.has(key)) {
      candidates.set(key, { path: resolved, method, isHtmx });
    }
  };

  let m: RegExpExecArray | null;
  const hxGetRe = /hx-get\s*=\s*['"]([^'"]+)['"]/gi;
  while ((m = hxGetRe.exec(html)) !== null) add(m[1], 'GET', true);

  const hxPostRe = /hx-post\s*=\s*['"]([^'"]+)['"]/gi;
  while ((m = hxPostRe.exec(html)) !== null) add(m[1], 'POST', true);

  const ajaxUrlRe = /(?:ajax|url)\s*:\s*['"]([^'"]+)['"]/gi;
  while ((m = ajaxUrlRe.exec(html)) !== null) {
    const surrounding = html.slice(m.index, m.index + 240);
    const isPost = /(?:type|method)\s*:\s*['"]post['"]/i.test(surrounding);
    add(m[1], isPost ? 'POST' : 'GET', false);
  }

  const fetchRe = /fetch\(\s*['"]([^'"]+)['"]/gi;
  while ((m = fetchRe.exec(html)) !== null) add(m[1], 'GET', false);

  const jqGetRe = /\$\.get(?:JSON)?\(\s*['"]([^'"]+)['"]/gi;
  while ((m = jqGetRe.exec(html)) !== null) add(m[1], 'GET', false);

  const jqPostRe = /\$\.post\(\s*['"]([^'"]+)['"]/gi;
  while ((m = jqPostRe.exec(html)) !== null) add(m[1], 'POST', false);

  return Array.from(candidates.values());
}

interface ExtractedFormSpec {
  actionPath: string;
  method: 'GET' | 'POST';
  csrfToken: string;
  fields: Array<{ name: string; type: string; value: string }>;
}

function extractFilterForms(html: string, basePath: string): ExtractedFormSpec[] {
  const forms: ExtractedFormSpec[] = [];
  const formMatches = [...html.matchAll(/<form\b([^>]*)>([\s\S]*?)<\/form>/gi)];
  for (const fm of formMatches) {
    const attrs = fm[1] || '';
    const inner = fm[2] || '';
    const actionAttr = attrs.match(/action\s*=\s*['"]([^'"]*)['"]/i)?.[1] || basePath;
    if (actionAttr.includes('/login') || actionAttr.includes('/logout')) continue;
    const methodAttr = (attrs.match(/method\s*=\s*['"]([^'"]*)['"]/i)?.[1] || 'GET').toUpperCase();
    const method: 'GET' | 'POST' = methodAttr === 'POST' ? 'POST' : 'GET';
    const actionPath = resolveRelativePath(actionAttr, basePath) || basePath;

    let csrfToken = '';
    const fields: Array<{ name: string; type: string; value: string }> = [];

    const inputs = [...inner.matchAll(/<input\b([^>]*)>/gi)];
    for (const inp of inputs) {
      const a = inp[1] || '';
      const name = a.match(/name\s*=\s*['"]([^'"]+)['"]/i)?.[1] || '';
      if (!name) continue;
      const type = (a.match(/type\s*=\s*['"]([^'"]+)['"]/i)?.[1] || 'text').toLowerCase();
      const val = a.match(/value\s*=\s*['"]([^'"]*)['"]/i)?.[1] || '';
      if (name === 'csrfmiddlewaretoken' && val) {
        csrfToken = val;
      }
      fields.push({ name, type, value: val });
    }

    const selects = [...inner.matchAll(/<select\b([^>]*)>([\s\S]*?)<\/select>/gi)];
    for (const sel of selects) {
      const a = sel[1] || '';
      const name = a.match(/name\s*=\s*['"]([^'"]+)['"]/i)?.[1] || '';
      if (!name) continue;
      const selOpt = sel[2].match(/<option[^>]*selected[^>]*value\s*=\s*['"]([^'"]*)['"]/i)?.[1]
        || sel[2].match(/<option[^>]*value\s*=\s*['"]([^'"]+)['"]/i)?.[1]
        || '';
      fields.push({ name, type: 'select', value: selOpt });
    }

    if (fields.length > 0) {
      forms.push({ actionPath, method, csrfToken, fields });
    }
  }
  return forms;
}

function extractAvailablePresenceLinks(html: string): string[] {
  const links = new Set<string>();
  const matches = [...html.matchAll(/href="(\/(?:presence|employee)[^"]*)"/gi)];
  for (const m of matches) {
    if (m[1]) links.add(m[1]);
  }
  return Array.from(links);
}

function extractVisibleBodySnippet(html: string): string {
  const withoutScripts = html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<nav[\s\S]*?<\/nav>/gi, ' ')
    .replace(/<aside[\s\S]*?<\/aside>/gi, ' ');
  const mainMatch =
    withoutScripts.match(/<main[\s\S]*?<\/main>/i) ||
    withoutScripts.match(/id="main-content"[\s\S]*?<\/div>\s*<\/div>/i) ||
    withoutScripts.match(/<div[^>]*class="[^"]*page-content[^"]*"[\s\S]*/i);
  const text = stripTags(mainMatch ? mainMatch[0] : withoutScripts);
  return text.slice(0, 320);
}

function parseTableRowsGeneric(
  html: string,
  options: {
    sourceCategory: 'PNS' | 'PPPK';
    fallbackIsoDate: string;
    sessionUsername: string;
    sessionDisplayName: string;
    allowPersonalHistoryTable: boolean;
  }
): {
  rows: SihawaParsedDailyRow[];
  detectedDateLabel: string;
  tableCount: number;
  headersSample: string[];
  matchedScope: 'DAILY_ALL_UNIT' | 'PERSONAL_HISTORY' | null;
} {
  const rows: SihawaParsedDailyRow[] = [];
  const dateInputMatch = html.match(/<input[^>]*type="date"[^>]*value="(\d{4}-\d{2}-\d{2})"/i);
  const detectedDateLabel = dateInputMatch ? dateInputMatch[1] : options.fallbackIsoDate;
  const fallbackDay = Number(detectedDateLabel.split('-')[2]) || new Date().getDate();

  const tables = [...html.matchAll(/<table[\s\S]*?<\/table>/gi)].map((m) => m[0]);
  const headersSample: string[] = [];
  let matchedScope: 'DAILY_ALL_UNIT' | 'PERSONAL_HISTORY' | null = null;

  for (const tbl of tables) {
    // Skip known dashboard summary tables that are not employee/personal presence logs
    if (
      tbl.includes('id="table-division-presence"') ||
      (tbl.includes('Peran') && tbl.includes('User aktif'))
    ) {
      continue;
    }

    const theadMatch = tbl.match(/<thead[^>]*>([\s\S]*?)<\/thead>/i);
    let headers: string[] = [];
    if (theadMatch) {
      headers = [...theadMatch[1].matchAll(/<t[hd][^>]*>([\s\S]*?)<\/t[hd]>/gi)].map((h) =>
        stripTags(h[1]).toLowerCase()
      );
    } else {
      const firstTr = tbl.match(/<tr[^>]*>([\s\S]*?)<\/tr>/i);
      if (firstTr && /<th/i.test(firstTr[1])) {
        headers = [...firstTr[1].matchAll(/<t[hd][^>]*>([\s\S]*?)<\/t[hd]>/gi)].map((h) =>
          stripTags(h[1]).toLowerCase()
        );
      }
    }

    if (headers.length > 0 && headersSample.length === 0) {
      headersSample.push(...headers.slice(0, 10));
    }

    const tbodyMatch = tbl.match(/<tbody[^>]*>([\s\S]*?)<\/tbody>/i);
    const bodyHtml = tbodyMatch ? tbodyMatch[1] : tbl;
    const trs = [...bodyHtml.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi)];
    if (trs.length === 0) continue;

    const hasNameOrNipHeader = headers.some(
      (h) =>
        h.includes('nama') ||
        h.includes('pegawai') ||
        h.includes('nip') ||
        h.includes('asn') ||
        h.includes('karyawan')
    );
    const hasPersonalPresenceHeader = headers.some(
      (h) =>
        h.includes('tanggal') ||
        h.includes('tgl') ||
        h.includes('hari') ||
        h.includes('datang') ||
        h.includes('masuk') ||
        h.includes('pulang') ||
        h.includes('keluar') ||
        h.includes('presensi') ||
        h.includes('absen') ||
        h.includes('check') ||
        h.includes('clock') ||
        h.includes('jam') ||
        h.includes('waktu')
    );

    const idxNip = headers.findIndex((h) => h.includes('nip') || h.includes('nik'));
    const idxNama = headers.findIndex(
      (h) => h.includes('nama') || h.includes('pegawai') || h.includes('asn') || h.includes('karyawan')
    );
    const idxUnit = headers.findIndex(
      (h) => h.includes('unit') || h.includes('bagian') || h.includes('divisi') || h.includes('opd')
    );
    const idxTanggal = headers.findIndex(
      (h) => h.includes('tanggal') || h.includes('tgl') || h === 'date' || h === 'hari/tanggal'
    );
    const idxIn = headers.findIndex(
      (h) =>
        h.includes('datang') ||
        h.includes('masuk') ||
        h.includes('check in') ||
        h.includes('checkin') ||
        h.includes('clock in') ||
        h === 'in' ||
        h.includes('jam in') ||
        h.includes('mulai')
    );
    const idxOut = headers.findIndex(
      (h) =>
        h.includes('pulang') ||
        h.includes('keluar') ||
        h.includes('check out') ||
        h.includes('checkout') ||
        h.includes('clock out') ||
        h === 'out' ||
        h.includes('jam out') ||
        h.includes('selesai')
    );
    const idxStatus = headers.findIndex(
      (h) =>
        h.includes('status') ||
        h.includes('ket') ||
        h.includes('catatan') ||
        h.includes('alasan') ||
        h.includes('jenis')
    );

    for (let trIdx = 0; trIdx < trs.length; trIdx++) {
      const trHtml = trs[trIdx][1];
      // If there's no <tbody> and first row was the header row with <th>, skip it
      if (!tbodyMatch && trIdx === 0 && /<th/i.test(trHtml) && !/<td/i.test(trHtml)) {
        continue;
      }

      const cells = [...trHtml.matchAll(/<t[hd][^>]*>([\s\S]*?)<\/t[hd]>/gi)].map((cell) =>
        stripTags(cell[1])
      );
      if (cells.length < 2) continue;
      const joined = cells.join(' ');
      if (/tidak ada data|no matching records|data kosong|empty|belum ada data/i.test(joined)) {
        continue;
      }

      const nipMatch = joined.match(/\b(\d{18})\b/);
      const nipFromCell =
        idxNip >= 0 && cells[idxNip] ? cells[idxNip].replace(/\D/g, '') : '';
      const rowNip = nipFromCell.length >= 8 ? nipFromCell : nipMatch ? nipMatch[1] : '';
      const rowNama =
        idxNama >= 0 && cells[idxNama]
          ? cells[idxNama].replace(/\d{18}/g, '').replace(/NIP\s*:?\s*/gi, '').trim()
          : '';

      const timeTokens = extractTimeTokens(joined);
      const inFromCol = idxIn >= 0 && cells[idxIn] ? extractTimeTokens(cells[idxIn])[0] || '' : '';
      const outFromCol =
        idxOut >= 0 && cells[idxOut]
          ? extractTimeTokens(cells[idxOut])[0] || ''
          : idxIn >= 0 && cells[idxIn]
            ? extractTimeTokens(cells[idxIn])[1] || ''
            : '';

      const inTime = idxIn >= 0 ? inFromCol || timeTokens[0] || '' : timeTokens[0] || '';
      const outTime =
        idxOut >= 0 ? outFromCol : timeTokens.length >= 2 ? timeTokens[1] : '';

      let dateParsed: { isoDate: string; day: number } | null = null;
      if (idxTanggal >= 0 && cells[idxTanggal]) {
        dateParsed = parseFlexibleDateCell(cells[idxTanggal], detectedDateLabel);
      }
      if (!dateParsed) {
        for (const cell of cells) {
          const cand = parseFlexibleDateCell(cell, detectedDateLabel);
          if (cand) {
            dateParsed = cand;
            break;
          }
        }
      }

      // Case 1: Multi-employee row (has NIP or employee name)
      if (hasNameOrNipHeader || rowNip.length === 18 || rowNama.length >= 3) {
        const candidateName =
          rowNama ||
          cells.find(
            (c) =>
              c.length >= 4 &&
              !/^\d+$/.test(c) &&
              !extractTimeTokens(c).length &&
              !parseFlexibleDateCell(c, detectedDateLabel)
          ) ||
          '';
        if (!candidateName && !rowNip) continue;
        matchedScope = matchedScope || 'DAILY_ALL_UNIT';
        rows.push({
          nip: rowNip,
          nama: candidateName || options.sessionDisplayName,
          unit: idxUnit >= 0 ? cells[idxUnit] || '' : '',
          tanggal: dateParsed?.isoDate || detectedDateLabel,
          day: dateParsed?.day || fallbackDay,
          inTime,
          outTime,
          statusText: idxStatus >= 0 ? cells[idxStatus] || '' : '',
          sourceCategory: options.sourceCategory,
        });
        continue;
      }

      // Case 2: Personal history table row (no Nama/NIP column, has date + time/status)
      if (
        options.allowPersonalHistoryTable &&
        (hasPersonalPresenceHeader ||
          (dateParsed !== null && (timeTokens.length > 0 || cells.length >= 3)))
      ) {
        if (!dateParsed) continue;
        // Skip summary 7-day table on dashboard ("Saturday | 21/11 | 96 | 74,4%")
        if (headers.includes('%') || (headers.includes('hadir') && headers.length === 4)) {
          continue;
        }
        matchedScope = 'PERSONAL_HISTORY';
        rows.push({
          nip: /^\d{8,18}$/.test(options.sessionUsername) ? options.sessionUsername : '',
          nama: options.sessionDisplayName,
          unit: '',
          tanggal: dateParsed.isoDate,
          day: dateParsed.day,
          inTime,
          outTime,
          statusText: idxStatus >= 0 ? cells[idxStatus] || '' : cells[cells.length - 1] || '',
          sourceCategory: options.sourceCategory,
        });
      }
    }
  }

  // Fallback Case 3: Scan inline <script type="application/json"> or JSON arrays if tables had 0 rows
  if (rows.length === 0) {
    const jsonScripts = [
      ...html.matchAll(/<script[^>]*type=["']application\/json["'][^>]*>([\s\S]*?)<\/script>/gi),
    ];
    for (const jsMatch of jsonScripts) {
      const jsonRows = parseJsonPresencePayload(jsMatch[1].trim(), {
        sourceCategory: options.sourceCategory,
        fallbackIsoDate: detectedDateLabel,
        sessionUsername: options.sessionUsername,
        sessionDisplayName: options.sessionDisplayName,
      });
      if (jsonRows.length > 0) {
        rows.push(...jsonRows);
        matchedScope = jsonRows.length > 1 ? 'DAILY_ALL_UNIT' : 'PERSONAL_HISTORY';
        break;
      }
    }
  }

  return {
    rows,
    detectedDateLabel,
    tableCount: tables.length,
    headersSample,
    matchedScope,
  };
}

function parseJsonPresencePayload(
  rawJson: string,
  options: {
    sourceCategory: 'PNS' | 'PPPK';
    fallbackIsoDate: string;
    sessionUsername: string;
    sessionDisplayName: string;
  }
): SihawaParsedDailyRow[] {
  const rows: SihawaParsedDailyRow[] = [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    return rows;
  }

  const list: unknown[] = Array.isArray(parsed)
    ? parsed
    : Array.isArray((parsed as { data?: unknown[] })?.data)
      ? (parsed as { data: unknown[] }).data
      : Array.isArray((parsed as { results?: unknown[] })?.results)
        ? (parsed as { results: unknown[] }).results
        : Array.isArray((parsed as { rows?: unknown[] })?.rows)
          ? (parsed as { rows: unknown[] }).rows
          : [];

  const fallbackDay = Number(options.fallbackIsoDate.split('-')[2]) || new Date().getDate();

  for (const item of list) {
    if (Array.isArray(item)) {
      const cells = item.map((c) => stripTags(String(c ?? '')));
      const joined = cells.join(' ');
      const nipMatch = joined.match(/\b(\d{18})\b/);
      const timeTokens = extractTimeTokens(joined);
      let dateParsed: { isoDate: string; day: number } | null = null;
      for (const c of cells) {
        dateParsed = parseFlexibleDateCell(c, options.fallbackIsoDate);
        if (dateParsed) break;
      }
      const textName = cells.find(
        (c) =>
          c.length >= 4 &&
          !/^\d+$/.test(c) &&
          extractTimeTokens(c).length === 0 &&
          !parseFlexibleDateCell(c, options.fallbackIsoDate)
      );
      if (nipMatch || textName || dateParsed) {
        rows.push({
          nip: nipMatch
            ? nipMatch[1]
            : /^\d{8,18}$/.test(options.sessionUsername)
              ? options.sessionUsername
              : '',
          nama: (textName || options.sessionDisplayName).replace(/\d{18}/g, '').trim(),
          unit: '',
          tanggal: dateParsed?.isoDate || options.fallbackIsoDate,
          day: dateParsed?.day || fallbackDay,
          inTime: timeTokens[0] || '',
          outTime: timeTokens[1] || '',
          statusText: cells[cells.length - 1] || '',
          sourceCategory: options.sourceCategory,
        });
      }
    } else if (item && typeof item === 'object') {
      const obj = item as Record<string, unknown>;
      const nestedEmployee =
        obj.employee && typeof obj.employee === 'object'
          ? (obj.employee as Record<string, unknown>)
          : obj.pegawai && typeof obj.pegawai === 'object'
            ? (obj.pegawai as Record<string, unknown>)
            : null;
      const strVal = (keys: string[]) => {
        for (const k of keys) {
          if (obj[k] !== undefined && obj[k] !== null) {
            return stripTags(String(obj[k]));
          }
          if (nestedEmployee && nestedEmployee[k] !== undefined && nestedEmployee[k] !== null) {
            return stripTags(String(nestedEmployee[k]));
          }
        }
        return '';
      };
      const nip = strVal(['nip', 'employee_nip', 'nik', 'username']).replace(/\D/g, '');
      const nama = strVal([
        'nama',
        'name',
        'employee_name',
        'nama_pegawai',
        'full_name',
        'pegawai',
      ]);
      const unit = strVal(['unit', 'division', 'bagian', 'division_name', 'opd']);
      const rawDate = strVal(['tanggal', 'tgl', 'date', 'presence_date', 'created_at']);
      const dateParsed = parseFlexibleDateCell(rawDate, options.fallbackIsoDate);
      const inTimeRaw = strVal([
        'jam_datang',
        'jam_masuk',
        'waktu_datang',
        'waktu_masuk',
        'in_time',
        'check_in',
        'clock_in',
        'time_in',
        'datang',
        'masuk',
      ]);
      const outTimeRaw = strVal([
        'jam_pulang',
        'jam_keluar',
        'waktu_pulang',
        'waktu_keluar',
        'out_time',
        'check_out',
        'clock_out',
        'time_out',
        'pulang',
        'keluar',
      ]);
      const inTime = extractTimeTokens(inTimeRaw)[0] || '';
      const outTime = extractTimeTokens(outTimeRaw)[0] || '';
      const statusText = strVal(['status', 'keterangan', 'state', 'status_text', 'ket']);

      if (nip || nama || dateParsed) {
        rows.push({
          nip:
            nip ||
            (/^\d{8,18}$/.test(options.sessionUsername) ? options.sessionUsername : ''),
          nama: nama || options.sessionDisplayName,
          unit,
          tanggal: dateParsed?.isoDate || options.fallbackIsoDate,
          day: dateParsed?.day || fallbackDay,
          inTime,
          outTime,
          statusText,
          sourceCategory: options.sourceCategory,
        });
      }
    }
  }

  return rows;
}

export async function fetchSihawaOperatorDailyPresence(
  sessionId: string,
  category: 'PNS' | 'PPPK' | 'ALL',
  dateIso?: string,
  syncMode: SihawaSyncMode = 'AUTO'
): Promise<SihawaDailySyncResult> {
  cleanupExpiredStores();
  const session = operatorSessions.get(sessionId);
  if (!session || Date.now() > session.expiresAt) {
    throw new Error('Sesi Operator SIHAWA telah berakhir. Silakan masuk ulang.');
  }

  const effectiveDate =
    dateIso && /^\d{4}-\d{2}-\d{2}$/.test(dateIso) ? dateIso : getWitaTodayIso();
  const [effYearStr, effMonthStr] = effectiveDate.split('-');
  const effYear = Number(effYearStr) || new Date().getFullYear();
  const effMonth = Number(effMonthStr) || new Date().getMonth() + 1;

  const categoriesToFetch: Array<'PNS' | 'PPPK'> =
    category === 'ALL' ? ['PNS', 'PPPK'] : [category];

  // 1. Inspect authenticated /dashboard/ first to see actual available menu links & user greeting
  const availablePathsSet = new Set<string>();
  try {
    const dashRes = await requestSihawaPath('/dashboard/', {
      cookies: session.cookies,
      maxRedirects: 2,
    });
    const dashHtml = dashRes.body.toString('utf8');
    if (
      dashRes.finalPath.startsWith('/login') ||
      (dashHtml.includes('name="captcha_0"') && dashHtml.includes('name="password"'))
    ) {
      operatorSessions.delete(sessionId);
      throw new Error('Sesi SIHAWA kedaluwarsa di server SIHAWA. Silakan login ulang.');
    }
    for (const p of extractAvailablePresenceLinks(dashHtml)) {
      availablePathsSet.add(p);
    }
    const greetMatch = dashHtml.match(/Halo,\s*([^<!]+)[!<]/i);
    if (greetMatch && stripTags(greetMatch[1])) {
      session.displayName = stripTags(greetMatch[1]);
    }
  } catch (err) {
    if (err instanceof Error && err.message.includes('kedaluwarsa')) throw err;
  }

  // 2. Build ordered candidate probe targets according to syncMode
  interface ProbeTarget {
    path: string;
    sourceCategory: 'PNS' | 'PPPK';
    allowPersonalHistoryTable: boolean;
    dateContext: string;
  }

  const targets: ProbeTarget[] = [];
  const addDailyTargetsForDate = (targetDate: string, includeBare = true) => {
    for (const cat of categoriesToFetch) {
      const qsDiv = new URLSearchParams({ division: '1', date: targetDate });
      targets.push({
        path: `/presence/daily-presence/${cat}/?${qsDiv.toString()}`,
        sourceCategory: cat,
        allowPersonalHistoryTable: false,
        dateContext: targetDate,
      });
      targets.push({
        path: `/presence/daily-presence/${cat}/?date=${targetDate}`,
        sourceCategory: cat,
        allowPersonalHistoryTable: false,
        dateContext: targetDate,
      });
      if (includeBare) {
        targets.push({
          path: `/presence/daily-presence/${cat}/`,
          sourceCategory: cat,
          allowPersonalHistoryTable: false,
          dateContext: targetDate,
        });
      }
    }
    targets.push({
      path: `/presence/monitoring-daily-presence/?division=1&date=${targetDate}`,
      sourceCategory: categoriesToFetch[0],
      allowPersonalHistoryTable: true,
      dateContext: targetDate,
    });
    if (includeBare) {
      targets.push({
        path: '/presence/monitoring-daily-presence/',
        sourceCategory: categoriesToFetch[0],
        allowPersonalHistoryTable: true,
        dateContext: targetDate,
      });
    }
  };

  const addReduceTargets = () => {
    for (const cat of categoriesToFetch) {
      targets.push({
        path: `/presence/reduce-presence/${cat}/?month=${effMonth}&year=${effYear}`,
        sourceCategory: cat,
        allowPersonalHistoryTable: true,
        dateContext: effectiveDate,
      });
      targets.push({
        path: `/presence/reduce-presence/${cat}/`,
        sourceCategory: cat,
        allowPersonalHistoryTable: true,
        dateContext: effectiveDate,
      });
    }
  };

  const addHistoryTargets = (which: 'CURRENT' | 'PREVIOUS' | 'BOTH') => {
    if (which === 'CURRENT' || which === 'BOTH') {
      targets.push({
        path: `/presence/history-presence/?month=${effMonth}&year=${effYear}`,
        sourceCategory: categoriesToFetch[0],
        allowPersonalHistoryTable: true,
        dateContext: effectiveDate,
      });
      targets.push({
        path: '/presence/history-presence/',
        sourceCategory: categoriesToFetch[0],
        allowPersonalHistoryTable: true,
        dateContext: effectiveDate,
      });
    }
    if (which === 'PREVIOUS' || which === 'BOTH') {
      targets.push({
        path: '/presence/history-evidence-presence/',
        sourceCategory: categoriesToFetch[0],
        allowPersonalHistoryTable: true,
        dateContext: effectiveDate,
      });
    }
  };

  if (syncMode === 'DAILY_UNIT') {
    addDailyTargetsForDate(effectiveDate, true);
  } else if (syncMode === 'REDUCE_PRESENCE') {
    addReduceTargets();
  } else if (syncMode === 'HISTORY_CURRENT') {
    addHistoryTargets('CURRENT');
  } else if (syncMode === 'HISTORY_PREVIOUS') {
    addHistoryTargets('PREVIOUS');
  } else {
    // AUTO: try effectiveDate daily targets first, then reduce-presence, recent weekdays, and personal history
    addDailyTargetsForDate(effectiveDate, true);
    addReduceTargets();
    for (const wd of getRecentWeekdaysIso(effectiveDate, 2)) {
      addDailyTargetsForDate(wd, false);
    }
    addHistoryTargets('BOTH');
  }

  const allRows: SihawaParsedDailyRow[] = [];
  const diagnostics: SihawaEndpointDiagnostic[] = [];
  let detectedDateLabel = effectiveDate;
  let lastUrl = `${SIHAWA_ORIGIN}/presence/daily-presence/PNS/`;
  let finalScope: 'DAILY_ALL_UNIT' | 'PERSONAL_HISTORY' | 'EMPTY' = 'EMPTY';
  const visitedPaths = new Set<string>();

  const probeDeadlineMs = Date.now() + 22_000;
  let dailyRouteRestricted = false;

  for (const target of targets) {
    if (visitedPaths.has(target.path)) continue;
    visitedPaths.add(target.path);

    // If AUTO already retrieved bulk daily rows for the requested date, skip fallback weekday/history probes
    if (
      syncMode === 'AUTO' &&
      finalScope === 'DAILY_ALL_UNIT' &&
      (target.path.includes('history-') || target.dateContext !== effectiveDate)
    ) {
      continue;
    }

    // Avoid redundant weekday fallback probes if daily-presence already redirected to login or time budget is near limit
    if (
      syncMode === 'AUTO' &&
      target.dateContext !== effectiveDate &&
      (dailyRouteRestricted || Date.now() > probeDeadlineMs)
    ) {
      continue;
    }

    lastUrl = `${SIHAWA_ORIGIN}${target.path}`;
    const res = await requestSihawaPath(target.path, {
      cookies: session.cookies,
      maxRedirects: 2,
    });

    const html = res.body.toString('utf8');
    const redirectedToLogin =
      res.finalPath.startsWith('/login') ||
      (html.includes('name="captcha_0"') && html.includes('name="password"'));

    if (redirectedToLogin) {
      if (target.path.includes('/presence/daily-presence/')) {
        dailyRouteRestricted = true;
      }
      diagnostics.push({
        path: target.path,
        finalPath: res.finalPath,
        statusCode: res.statusCode,
        pageTitle: 'Dialihkan ke Login / Akses Terbatas',
        tableCount: 0,
        rowCount: 0,
        headersSample: [],
        detectedAjaxUrls: [],
      });
      continue;
    }

    for (const p of extractAvailablePresenceLinks(html)) {
      availablePathsSet.add(p);
    }

    const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
    const pageTitle = titleMatch ? stripTags(titleMatch[1]) : '';
    const ajaxCandidates = extractDetectedAjaxCandidates(html, res.finalPath);
    const detectedAjaxUrls = ajaxCandidates.map((c) => `${c.method} ${c.path}`);
    const forms = extractFilterForms(html, res.finalPath);
    const formFields = Array.from(
      new Set(
        forms.flatMap((f) =>
          f.fields.filter((fld) => fld.name !== 'csrfmiddlewaretoken').map((fld) => fld.name)
        )
      )
    );

    let parsed = parseTableRowsGeneric(html, {
      sourceCategory: target.sourceCategory,
      fallbackIsoDate: target.dateContext,
      sessionUsername: session.username,
      sessionDisplayName: session.displayName,
      allowPersonalHistoryTable: target.allowPersonalHistoryTable,
    });

    // 2a. If initial HTML has 0 rows and page contains filter forms, auto-submit with matching date/month/division
    if (parsed.rows.length === 0 && forms.length > 0) {
      for (const form of forms.slice(0, 2)) {
        const params = new URLSearchParams();
        let hasDateOrMonthField = false;
        for (const fld of form.fields) {
          const lname = fld.name.toLowerCase();
          if (lname === 'csrfmiddlewaretoken') {
            params.set(fld.name, fld.value);
          } else if (lname === 'date' || lname === 'tanggal' || lname === 'tgl' || lname === 'start_date' || lname === 'end_date') {
            params.set(fld.name, target.dateContext);
            hasDateOrMonthField = true;
          } else if (lname === 'month' || lname === 'bulan') {
            params.set(fld.name, String(effMonth));
            hasDateOrMonthField = true;
          } else if (lname === 'year' || lname === 'tahun') {
            params.set(fld.name, String(effYear));
            hasDateOrMonthField = true;
          } else if (lname === 'division') {
            params.set(fld.name, fld.value || '1');
          } else if (fld.value) {
            params.set(fld.name, fld.value);
          }
        }
        if (!hasDateOrMonthField) continue;

        try {
          const formRes =
            form.method === 'POST'
              ? await requestSihawaPath(form.actionPath, {
                  method: 'POST',
                  cookies: session.cookies,
                  body: params.toString(),
                  headers: {
                    'Content-Type': 'application/x-www-form-urlencoded',
                    Referer: `${SIHAWA_ORIGIN}${res.finalPath}`,
                    Origin: SIHAWA_ORIGIN,
                    ...(form.csrfToken ? { 'X-CSRFToken': form.csrfToken } : {}),
                  },
                  maxRedirects: 2,
                })
              : await requestSihawaPath(
                  `${form.actionPath.split('?')[0]}?${params.toString()}`,
                  {
                    cookies: session.cookies,
                    maxRedirects: 2,
                  }
                );

          const formHtml = formRes.body.toString('utf8');
          const formParsed = parseTableRowsGeneric(formHtml, {
            sourceCategory: target.sourceCategory,
            fallbackIsoDate: target.dateContext,
            sessionUsername: session.username,
            sessionDisplayName: session.displayName,
            allowPersonalHistoryTable: target.allowPersonalHistoryTable,
          });
          if (formParsed.rows.length > 0) {
            parsed = formParsed;
            break;
          }
        } catch {
          // ignore and try next form / ajax
        }
      }
    }

    // 2b. If still 0 rows and page uses DataTables AJAX or HTMX, probe detected endpoints (GET & POST)
    if (parsed.rows.length === 0 && ajaxCandidates.length > 0) {
      const pageCsrf =
        forms.find((f) => f.csrfToken)?.csrfToken || session.cookies.get('csrftoken') || '';

      for (const candidate of ajaxCandidates.slice(0, 4)) {
        const sep = candidate.path.includes('?') ? '&' : '?';
        const attemptPaths = [
          candidate.path,
          `${candidate.path}${sep}draw=1&start=0&length=500&division=1&date=${target.dateContext}&month=${effMonth}&year=${effYear}`,
        ];

        for (const aPath of attemptPaths) {
          try {
            const headers: Record<string, string> = {
              'X-Requested-With': 'XMLHttpRequest',
              Referer: `${SIHAWA_ORIGIN}${res.finalPath}`,
              Accept: 'application/json, text/html, */*',
            };
            if (candidate.isHtmx) {
              headers['HX-Request'] = 'true';
            }
            if (pageCsrf) {
              headers['X-CSRFToken'] = pageCsrf;
            }

            let ajaxRes: HttpRawResponse;
            if (candidate.method === 'POST') {
              const postBody = new URLSearchParams({
                ...(pageCsrf ? { csrfmiddlewaretoken: pageCsrf } : {}),
                draw: '1',
                start: '0',
                length: '500',
                division: '1',
                date: target.dateContext,
                month: String(effMonth),
                year: String(effYear),
              }).toString();
              headers['Content-Type'] = 'application/x-www-form-urlencoded';
              headers.Origin = SIHAWA_ORIGIN;
              ajaxRes = await requestSihawaPath(candidate.path, {
                method: 'POST',
                cookies: session.cookies,
                body: postBody,
                headers,
                maxRedirects: 1,
              });
            } else {
              ajaxRes = await requestSihawaPath(aPath, {
                method: 'GET',
                cookies: session.cookies,
                headers,
                maxRedirects: 1,
              });
            }

            const ajaxBody = ajaxRes.body.toString('utf8').trim();
            if (ajaxBody.startsWith('{') || ajaxBody.startsWith('[')) {
              const jsonRows = parseJsonPresencePayload(ajaxBody, {
                sourceCategory: target.sourceCategory,
                fallbackIsoDate: target.dateContext,
                sessionUsername: session.username,
                sessionDisplayName: session.displayName,
              });
              if (jsonRows.length > 0) {
                parsed = {
                  ...parsed,
                  rows: jsonRows,
                  matchedScope:
                    jsonRows.length > 1 ? 'DAILY_ALL_UNIT' : 'PERSONAL_HISTORY',
                };
                break;
              }
            } else if (ajaxBody.includes('<tr') || ajaxBody.includes('<table')) {
              const fragHtml = ajaxBody.includes('<table')
                ? ajaxBody
                : `<table><tbody>${ajaxBody}</tbody></table>`;
              const fragParsed = parseTableRowsGeneric(fragHtml, {
                sourceCategory: target.sourceCategory,
                fallbackIsoDate: target.dateContext,
                sessionUsername: session.username,
                sessionDisplayName: session.displayName,
                allowPersonalHistoryTable: target.allowPersonalHistoryTable,
              });
              if (fragParsed.rows.length > 0) {
                parsed = fragParsed;
                break;
              }
            }
          } catch {
            // continue to next candidate
          }
        }
        if (parsed.rows.length > 0) break;
      }
    }

    diagnostics.push({
      path: target.path,
      finalPath: res.finalPath,
      statusCode: res.statusCode,
      pageTitle,
      tableCount: parsed.tableCount,
      rowCount: parsed.rows.length,
      headersSample: parsed.headersSample,
      detectedAjaxUrls,
      formFields: formFields.length > 0 ? formFields : undefined,
      bodySnippet: parsed.rows.length === 0 ? extractVisibleBodySnippet(html) : undefined,
    });

    if (parsed.rows.length > 0) {
      if (parsed.detectedDateLabel) {
        detectedDateLabel = parsed.detectedDateLabel;
      }
      if (parsed.matchedScope === 'DAILY_ALL_UNIT') {
        finalScope = 'DAILY_ALL_UNIT';
      } else if (finalScope === 'EMPTY' && parsed.matchedScope === 'PERSONAL_HISTORY') {
        finalScope = 'PERSONAL_HISTORY';
      }
      allRows.push(...parsed.rows);

      // If we got personal history rows, avoid duplicating identical history table
      if (finalScope === 'PERSONAL_HISTORY' && syncMode !== 'HISTORY_PREVIOUS') {
        break;
      }
    }
  }

  // Deduplicate identical rows (nip + nama + tanggal + inTime + outTime)
  const deduped: SihawaParsedDailyRow[] = [];
  const seenKeys = new Set<string>();
  for (const r of allRows) {
    const key = `${r.nip}|${r.nama}|${r.tanggal}|${r.inTime}|${r.outTime}`;
    if (!seenKeys.has(key)) {
      seenKeys.add(key);
      deduped.push(r);
    }
  }

  let notice: string | undefined;
  if (deduped.length === 0) {
    const hasDailyMenu = Array.from(availablePathsSet).some((p) =>
      p.includes('daily-presence')
    );
    if (!hasDailyMenu) {
      notice =
        'Akun SIHAWA yang terhubung berstatus pegawai standar (bukan Operator OPD). Tidak ditemukan baris tabel presensi pada menu Riwayat Bulan Ini / Bulan Lalu untuk periode tersebut, atau hari yang dipilih merupakan hari libur.';
    } else {
      notice =
        'Belum ada baris presensi yang terbaca pada tanggal/filter tersebut di SIHAWA. Periksa rincian respons di bawah atau coba gunakan tombol cepat Riwayat Bulan Ini / Hari Kerja Sebelumnya / Rekap Potongan.';
    }
  } else if (finalScope === 'PERSONAL_HISTORY') {
    notice = `Berhasil menarik ${deduped.length} catatan riwayat presensi pribadi milik ${session.displayName} dari SIHAWA.`;
  } else {
    notice = `Berhasil menarik ${deduped.length} baris presensi dari SIHAWA (tanggal acuan ${detectedDateLabel}).`;
  }

  return {
    fetchedAt: new Date().toISOString(),
    targetUrl: lastUrl,
    category,
    syncScope: finalScope,
    rows: deduped,
    detectedDateLabel,
    availablePaths: Array.from(availablePathsSet),
    diagnostics,
    notice,
  };
}

export function logoutSihawaOperator(sessionId: string): void {
  operatorSessions.delete(sessionId);
}
