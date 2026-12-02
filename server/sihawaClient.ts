import crypto from 'node:crypto';
import https from 'node:https';
import type {
  SihawaAbsenceStatus,
  SihawaChartSlice,
  SihawaDailySyncResult,
  SihawaDashboardPayload,
  SihawaDivisionOption,
  SihawaDomStructureLog,
  SihawaDomTableInfo,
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
  availablePaths: string[];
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
    timeoutMs?: number;
    maxAttempts?: number;
  }
): Promise<HttpRawResponse> {
  if (!pathWithQuery.startsWith('/')) {
    return Promise.reject(new Error('Path SIHAWA tidak valid.'));
  }

  const method = options?.method || 'GET';
  const maxRedirects = options?.maxRedirects ?? 3;
  const timeoutMs = options?.timeoutMs ?? REQUEST_TIMEOUT_MS;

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
          timeout: timeoutMs,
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
    const maxAttempts = options?.maxAttempts ?? (method === 'GET' ? 3 : 2);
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
              timeoutMs,
              maxAttempts,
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
    domStructure: inspectSihawaDomStructure(html, '#dashboard-content'),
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
  const availablePaths = extractAvailablePresenceLinks(html);

  const sessionId = crypto.randomUUID();
  const connectedAt = new Date().toISOString();
  operatorSessions.set(sessionId, {
    id: sessionId,
    username: params.username.trim(),
    displayName,
    cookies,
    availablePaths,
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
  filterFormSelector?: string;
}

function extractDetectedAjaxCandidates(html: string, basePath: string): DetectedAjaxCandidate[] {
  const candidates = new Map<string, DetectedAjaxCandidate>();
  const baseRoot = `/${basePath.split('/').filter(Boolean).slice(0, 2).join('/')}/`;
  const add = (
    rawUrl: string,
    method: 'GET' | 'POST',
    isHtmx: boolean,
    filterFormSelector?: string
  ) => {
    const resolved = resolveRelativePath(rawUrl, basePath);
    if (!resolved) return;
    const lower = resolved.toLowerCase();
    // Skip global base-template links, Select2 autocompletes, static assets, and edit modals
    if (
      lower.startsWith('/static/') ||
      lower.startsWith('/media/') ||
      lower.startsWith('/captcha/') ||
      lower.startsWith('/login') ||
      lower.startsWith('/dashboard') ||
      lower.includes('/logout') ||
      lower.includes('search-ajax') ||
      lower.includes('edit-modal') ||
      lower.includes('favicon') ||
      /\.(?:js|css|png|jpg|jpeg|svg|woff2?)(?:\?|$)/i.test(lower)
    ) {
      return;
    }
    const isPresenceRelevant =
      lower.includes('presence') ||
      lower.includes('absen') ||
      lower.includes('rekap') ||
      lower.includes('attendance') ||
      lower.includes('monitoring') ||
      lower.includes('reduce') ||
      lower.includes('evidence') ||
      lower.includes('bukti') ||
      lower.includes('izin') ||
      lower.includes('sakit') ||
      lower.includes('cuti') ||
      lower.includes('alpa') ||
      lower.includes('datatable') ||
      lower.includes('tpp') ||
      lower.includes('apel') ||
      lower.includes('/api/') ||
      (baseRoot.length > 2 && lower.startsWith(baseRoot));
    if (!isPresenceRelevant) return;

    const key = `${method}:${resolved}`;
    const existing = candidates.get(key);
    if (!existing) {
      candidates.set(key, { path: resolved, method, isHtmx, filterFormSelector });
    } else if (filterFormSelector && !existing.filterFormSelector) {
      existing.filterFormSelector = filterFormSelector;
    }
  };

  // 1. Inspect <table ... data-ajax-url="..." data-filter-form="..."> (SIHAWA Mazer DataTables pattern)
  const tableTagRe = /<table\b([^>]*)>/gi;
  let tm: RegExpExecArray | null;
  while ((tm = tableTagRe.exec(html)) !== null) {
    const attrs = tm[1] || '';
    const ajaxUrl =
      attrs.match(/\bdata-ajax-url\s*=\s*['"]([^'"]+)['"]/i)?.[1] ||
      attrs.match(/\bdata-ajax\s*=\s*['"]([^'"]+)['"]/i)?.[1] ||
      attrs.match(/\bdata-url\s*=\s*['"]([^'"]+)['"]/i)?.[1] ||
      attrs.match(/\bdata-source\s*=\s*['"]([^'"]+)['"]/i)?.[1];
    if (ajaxUrl) {
      const filterFormSel = attrs.match(/\bdata-filter-form\s*=\s*['"]([^'"]+)['"]/i)?.[1];
      add(ajaxUrl, 'GET', false, filterFormSel);
    }
  }

  let m: RegExpExecArray | null;
  const dataAttrRe = /\bdata-(?:ajax-url|ajax|url|source)\s*=\s*['"]([^'"]+)['"]/gi;
  while ((m = dataAttrRe.exec(html)) !== null) add(m[1], 'GET', false);

  const hxGetRe = /hx-get\s*=\s*['"]([^'"]+)['"]/gi;
  while ((m = hxGetRe.exec(html)) !== null) add(m[1], 'GET', true);

  const hxPostRe = /hx-post\s*=\s*['"]([^'"]+)['"]/gi;
  while ((m = hxPostRe.exec(html)) !== null) add(m[1], 'POST', true);

  const ajaxObjRe = /\bajax\s*:\s*\{[\s\S]{0,400}?\burl\s*:\s*['"`]([^'"`]+)['"`]/gi;
  while ((m = ajaxObjRe.exec(html)) !== null) {
    const surrounding = html.slice(m.index, m.index + 420);
    const isPost = /(?:type|method)\s*:\s*['"`]post['"`]/i.test(surrounding);
    add(m[1], isPost ? 'POST' : 'GET', false);
  }

  const ajaxUrlRe = /(?:ajax|url)\s*:\s*['"`]([^'"`]+)['"`]/gi;
  while ((m = ajaxUrlRe.exec(html)) !== null) {
    const surrounding = html.slice(m.index, m.index + 240);
    const isPost = /(?:type|method)\s*:\s*['"`]post['"`]/i.test(surrounding);
    add(m[1], isPost ? 'POST' : 'GET', false);
  }

  const fetchRe = /fetch\(\s*['"`]([^'"`]+)['"`]/gi;
  while ((m = fetchRe.exec(html)) !== null) add(m[1], 'GET', false);

  const jqGetRe = /\$\.get(?:JSON)?\(\s*['"`]([^'"`]+)['"`]/gi;
  while ((m = jqGetRe.exec(html)) !== null) add(m[1], 'GET', false);

  const jqPostRe = /\$\.post\(\s*['"`]([^'"`]+)['"`]/gi;
  while ((m = jqPostRe.exec(html)) !== null) add(m[1], 'POST', false);

  return Array.from(candidates.values());
}

interface ExtractedFormSpec {
  id?: string;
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
    const id = attrs.match(/\bid\s*=\s*['"]([^'"]+)['"]/i)?.[1];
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
      forms.push({ id, actionPath, method, csrfToken, fields });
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

function extractElementByCssSelector(
  html: string,
  selector: string
): { found: boolean; tagName?: string; innerHtml?: string; outerHtml?: string } {
  const cleanSel = selector.trim();
  if (!cleanSel) return { found: false };

  let openRegex: RegExp | null = null;
  if (cleanSel.startsWith('#')) {
    const idEsc = cleanSel.slice(1).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    openRegex = new RegExp(`<([a-z][a-z0-9]*)\\b[^>]*\\bid\\s*=\\s*['"]${idEsc}['"][^>]*>`, 'i');
  } else if (cleanSel.startsWith('.')) {
    const clsEsc = cleanSel.slice(1).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    openRegex = new RegExp(
      `<([a-z][a-z0-9]*)\\b[^>]*\\bclass\\s*=\\s*['"][^'"]*\\b${clsEsc}\\b[^'"]*['"][^>]*>`,
      'i'
    );
  } else if (/^[a-z][a-z0-9]*$/i.test(cleanSel)) {
    openRegex = new RegExp(`<(${cleanSel})\\b[^>]*>`, 'i');
  }

  if (!openRegex) return { found: false };
  const openMatch = openRegex.exec(html);
  if (!openMatch || openMatch.index === undefined) return { found: false };

  const tagName = openMatch[1].toLowerCase();
  const startIdx = openMatch.index;
  const contentStart = startIdx + openMatch[0].length;
  const tagTokenRegex = new RegExp(`<(\\/)?${tagName}\\b([^>]*)>`, 'gi');
  tagTokenRegex.lastIndex = contentStart;

  let depth = 1;
  let token: RegExpExecArray | null;
  while ((token = tagTokenRegex.exec(html)) !== null) {
    const isClosing = Boolean(token[1]);
    const isSelfClosing = !isClosing && token[2].trim().endsWith('/');
    if (isClosing) {
      depth -= 1;
      if (depth === 0) {
        return {
          found: true,
          tagName,
          innerHtml: html.slice(contentStart, token.index),
          outerHtml: html.slice(startIdx, token.index + token[0].length),
        };
      }
    } else if (!isSelfClosing) {
      depth += 1;
    }
  }

  return {
    found: true,
    tagName,
    innerHtml: html.slice(contentStart),
    outerHtml: html.slice(startIdx),
  };
}

function inspectSihawaDomStructure(
  html: string,
  preferredHxSelect = '#main-content'
): SihawaDomStructureLog {
  const collectAttr = (attrName: string): string[] => {
    const set = new Set<string>();
    const re = new RegExp(`${attrName}\\s*=\\s*['"]([^'"]+)['"]`, 'gi');
    let m: RegExpExecArray | null;
    while ((m = re.exec(html)) !== null) {
      const val = m[1].trim();
      if (val) set.add(val);
    }
    return Array.from(set);
  };

  const hxSelectSelectors = collectAttr('hx-select');
  const hxTargetSelectors = collectAttr('hx-target');
  const hxSwapDirectives = collectAttr('hx-swap');
  const hxIncludeSelectors = collectAttr('hx-include');

  const activeHxSelect = hxSelectSelectors[0] || preferredHxSelect;
  const primaryMatch = extractElementByCssSelector(html, activeHxSelect);
  const fallbackMatch =
    !primaryMatch.found && activeHxSelect !== '#main-content'
      ? extractElementByCssSelector(html, '#main-content')
      : primaryMatch;

  const containerIds = Array.from(
    new Set(
      [...html.matchAll(/<(?:div|main|section|article)\b[^>]*\bid\s*=\s*['"]([^'"]+)['"]/gi)]
        .map((m) => `#${m[1]}`)
        .filter((id) =>
          /(main|content|dashboard|presence|table|app|wrapper|card|rekap|history)/i.test(id)
        )
    )
  ).slice(0, 12);

  const scopeHtml =
    primaryMatch.outerHtml || fallbackMatch.outerHtml || html;

  const tables: SihawaDomTableInfo[] = [...scopeHtml.matchAll(/<table\b([^>]*)>([\s\S]*?)<\/table>/gi)]
    .slice(0, 6)
    .map((m) => {
      const attrs = m[1] || '';
      const inner = m[2] || '';
      const id = attrs.match(/\bid\s*=\s*['"]([^'"]+)['"]/i)?.[1] || '';
      const className = attrs.match(/\bclass\s*=\s*['"]([^'"]+)['"]/i)?.[1] || '';
      const theadMatch = inner.match(/<thead[^>]*>([\s\S]*?)<\/thead>/i);
      const tbodyMatch = inner.match(/<tbody[^>]*>([\s\S]*?)<\/tbody>/i);

      let headers: string[] = [];
      if (theadMatch) {
        headers = [...theadMatch[1].matchAll(/<t[hd][^>]*>([\s\S]*?)<\/t[hd]>/gi)].map((h) =>
          stripTags(h[1])
        );
      } else {
        const firstTr = inner.match(/<tr[^>]*>([\s\S]*?)<\/tr>/i);
        if (firstTr && /<th/i.test(firstTr[1])) {
          headers = [...firstTr[1].matchAll(/<t[hd][^>]*>([\s\S]*?)<\/t[hd]>/gi)].map((h) =>
            stripTags(h[1])
          );
        }
      }

      const bodyHtml = tbodyMatch ? tbodyMatch[1] : inner;
      const bodyTrs = [...bodyHtml.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi)];
      const rawTrCount =
        !tbodyMatch && bodyTrs.length > 0 && /<th/i.test(bodyTrs[0][1]) && !/<td/i.test(bodyTrs[0][1])
          ? Math.max(0, bodyTrs.length - 1)
          : bodyTrs.length;

      let emptyStateText: string | undefined;
      let sampleFirstRowCells: string[] | undefined;
      const sampleTr =
        !tbodyMatch && bodyTrs.length > 1 && /<th/i.test(bodyTrs[0][1]) && !/<td/i.test(bodyTrs[0][1])
          ? bodyTrs[1]
          : bodyTrs[0];
      if (sampleTr) {
        const cells = [...sampleTr[1].matchAll(/<t[hd][^>]*>([\s\S]*?)<\/t[hd]>/gi)].map((c) =>
          stripTags(c[1])
        );
        if (cells.length > 0) {
          sampleFirstRowCells = cells.slice(0, 8);
          const joined = cells.join(' ');
          if (/tidak ada data|no matching records|data kosong|empty|belum ada|not found/i.test(joined)) {
            emptyStateText = joined.slice(0, 140);
          }
        }
      }

      return {
        id: id || '(tanpa-id)',
        className,
        hasThead: Boolean(theadMatch),
        hasTbody: Boolean(tbodyMatch),
        rawTrCount,
        headers: headers.slice(0, 12),
        emptyStateText,
        sampleFirstRowCells,
      };
    });

  return {
    hxSelectSelectors,
    hxTargetSelectors,
    hxSwapDirectives,
    hxIncludeSelectors,
    activeHxSelect,
    hxSelectMatchedInDom: primaryMatch.found,
    hxSelectElementTag: primaryMatch.tagName,
    containerIds,
    tables,
    hasDataTablePlugin: /dataTables?|datatable/i.test(html),
    hasHtmxScript: /htmx\.min|hx-boost|hx-get|hx-post/i.test(html),
  };
}

function classifyZeroRowReason(params: {
  dom: SihawaDomStructureLog;
  parsedRowCount: number;
  formFields: string[];
  detectedAjaxUrls: string[];
  ajaxPreview?: string;
  pagePath: string;
}): string {
  if (params.parsedRowCount > 0) {
    return `Berhasil membaca ${params.parsedRowCount} baris presensi.`;
  }
  if (params.dom.hxSelectSelectors.length > 0 && !params.dom.hxSelectMatchedInDom) {
    return `Selector hx-select "${params.dom.activeHxSelect}" tidak ditemukan di DOM respons HTML (kemungkinan layout SIHAWA berubah).`;
  }
  if (params.dom.tables.length === 0) {
    return 'Tidak ada elemen <table> di dalam kontainer DOM yang terpilih.';
  }
  const emptyMsgTable = params.dom.tables.find((t) => t.emptyStateText);
  if (emptyMsgTable?.emptyStateText) {
    return `Tabel SIHAWA menampilkan pesan kosong: "${emptyMsgTable.emptyStateText}".`;
  }
  const totalRawTr = params.dom.tables.reduce((acc, t) => acc + t.rawTrCount, 0);
  if (totalRawTr === 0) {
    if (params.pagePath.includes('daily-presence')) {
      return '<tbody> tabel Presensi Hari Ini berisi 0 <tr> (tanggal hari ini libur/belum ada scan masuk, dan endpoint Presensi Hari Ini hanya menampilkan hari berjalan).';
    }
    if (params.detectedAjaxUrls.length > 0) {
      return params.ajaxPreview
        ? `<tbody> HTML awal kosong (0 <tr>); respons AJAX lanjutan belum memuat baris data (${params.ajaxPreview.slice(0, 120)}).`
        : '<tbody> HTML awal kosong (0 <tr>); data dimuat via HTMX/DataTables AJAX yang mengembalikan 0 baris untuk filter saat ini.';
    }
    if (params.formFields.length > 0) {
      return `<tbody> HTML berisi 0 <tr> untuk parameter filter (${params.formFields.join(', ')}) yang dikirimkan.`;
    }
    return 'Elemen <table> ditemukan, namun <tbody> berisi 0 baris <tr> dari server SIHAWA.';
  }
  const firstSample = params.dom.tables.find((t) => t.sampleFirstRowCells?.length)?.sampleFirstRowCells;
  return `Ditemukan ${totalRawTr} baris <tr> di <tbody>, tetapi pola kolom/isi belum cocok dengan parser (${firstSample ? firstSample.join(' | ').slice(0, 120) : 'cek struktur sel'}).`;
}

function extractVisibleBodySnippet(html: string): string {
  const withoutScripts = html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<nav[\s\S]*?<\/nav>/gi, ' ')
    .replace(/<aside[\s\S]*?<\/aside>/gi, ' ');
  const hxContainer = extractElementByCssSelector(withoutScripts, '#main-content');
  const mainMatch =
    hxContainer.innerHtml ||
    withoutScripts.match(/<main[^>]*>([\s\S]*?)<\/main>/i)?.[1] ||
    withoutScripts.match(/<div[^>]*class="[^"]*page-content[^"]*"[^>]*>([\s\S]*)/i)?.[1];
  const text = stripTags(mainMatch || withoutScripts);
  return text.slice(0, 320);
}

function extractLabeledInOutTimes(text: string): { inTime: string; outTime: string } {
  const inMatch = text.match(
    /(?:datang|masuk|check[\s_-]*in|clock[\s_-]*in|\(d\)|\bd\b\s*:)\s*[:\-]?\s*([01]?\d|2[0-3])[:.]([0-5]\d)/i
  );
  const outMatch = text.match(
    /(?:pulang|keluar|check[\s_-]*out|clock[\s_-]*out|\(p\)|\bp\b\s*:)\s*[:\-]?\s*([01]?\d|2[0-3])[:.]([0-5]\d)/i
  );
  if (inMatch || outMatch) {
    return {
      inTime: inMatch ? `${inMatch[1].padStart(2, '0')}:${inMatch[2]}` : '',
      outTime: outMatch ? `${outMatch[1].padStart(2, '0')}:${outMatch[2]}` : '',
    };
  }
  const tokens = extractTimeTokens(text);
  return {
    inTime: tokens[0] || '',
    outTime: tokens.length >= 2 ? tokens[1] : '',
  };
}

function detectMatrixDayColumns(headers: string[]): Array<{ colIdx: number; day: number }> {
  const dayCols: Array<{ colIdx: number; day: number }> = [];
  for (let i = 0; i < headers.length; i++) {
    const clean = headers[i].trim().toLowerCase();
    const numOnly = clean.match(/^0?([1-9]|[12]\d|3[01])$/);
    if (numOnly) {
      dayCols.push({ colIdx: i, day: Number(numOnly[1]) });
      continue;
    }
    const dayPrefix = clean.match(/^0?([1-9]|[12]\d|3[01])\s*(?:jan|feb|mar|apr|mei|may|jun|jul|agu|agt|aug|sep|okt|oct|nov|nop|des|dec|\/|\()/i);
    if (dayPrefix) {
      dayCols.push({ colIdx: i, day: Number(dayPrefix[1]) });
    }
  }
  return dayCols.length >= 10 ? dayCols : [];
}

function classifySihawaRowDetails(params: {
  inTime: string;
  outTime: string;
  rawStatusText: string;
  evidenceText?: string;
  keteranganText?: string;
  tkColText?: string;
  isEvidenceEndpoint?: boolean;
}): {
  absenceStatus?: SihawaAbsenceStatus;
  evidenceStatus?: string;
  evidenceNote?: string;
  tkCount?: number;
} {
  const rawStatus = (params.rawStatusText || '').trim();
  const rawEvidence = (params.evidenceText || '').trim();
  const rawKet = (params.keteranganText || '').trim();
  const rawTk = (params.tkColText || '').trim();
  const combined = `${rawStatus} ${rawEvidence} ${rawKet}`.toLowerCase();

  let tkCount: number | undefined;
  if (rawTk) {
    const numMatch = rawTk.match(/\b(\d{1,2})\b/);
    if (numMatch) {
      const n = Number(numMatch[1]);
      if (Number.isFinite(n) && n >= 0 && n <= 31) {
        tkCount = n;
      }
    } else if (/^(ya|true|tk|alpa|alpha|✓|v)$/i.test(rawTk)) {
      tkCount = 1;
    }
  }

  const hasTimes = Boolean(params.inTime || params.outTime);

  // Periksa kategori izin sah lebih dulu agar Cuti/Sakit/Izin/DL/TB tidak pernah terhitung TK
  let absenceStatus: SihawaAbsenceStatus | undefined;
  if (/\b(libur|holiday|akhir pekan|sabtu|minggu)\b/i.test(combined)) {
    absenceStatus = 'LIBUR';
  } else if (/\b(cuti|ct|cb|cs|cap)\b/i.test(combined)) {
    absenceStatus = 'CUTI';
  } else if (/\b(sakit|skt)\b/i.test(combined)) {
    absenceStatus = 'SAKIT';
  } else if (/\b(dinas luar|tugas luar|dl|spd|sppd)\b/i.test(combined)) {
    absenceStatus = 'DL';
  } else if (/\b(tugas belajar|tb)\b/i.test(combined)) {
    absenceStatus = 'TB';
  } else if (/\b(izin|ijin|dispensasi)\b/i.test(combined) && !/\btanpa\s+izin\b/i.test(combined)) {
    absenceStatus = 'IZIN';
  }

  const isExplicitTk =
    /\b(tk|tanpa keterangan|alpa|alpha|tidak hadir|mangkir|belum presensi|tanpa bukti|tidak ada bukti|tanpa izin)\b/i.test(
      combined
    ) ||
    /\b(ditolak|reject(?:ed)?|invalid|tidak disetujui|belum upload|tidak valid)\b/i.test(
      `${rawEvidence} ${rawStatus}`
    ) ||
    (typeof tkCount === 'number' && tkCount > 0 && !hasTimes && !absenceStatus);

  if (!absenceStatus && isExplicitTk) {
    absenceStatus = 'TK';
  } else if (
    !absenceStatus &&
    params.isEvidenceEndpoint &&
    !hasTimes &&
    /^(belum|kosong|none|-|tanpa)$/i.test(rawStatus)
  ) {
    absenceStatus = 'TK';
  } else if (!absenceStatus && hasTimes) {
    if (/\b(terlambat|tl\s*[1-6]|telat)\b/i.test(combined)) {
      absenceStatus = 'TERLAMBAT';
    } else if (/\b(pulang cepat|pulang sebelum|psw|p\s*[1-4])\b/i.test(combined)) {
      absenceStatus = 'PSW';
    } else {
      absenceStatus = 'HADIR';
    }
  } else if (!absenceStatus && /\b(hadir|tepat waktu|wfo|wfa|sesuai)\b/i.test(combined)) {
    absenceStatus = 'HADIR';
  }

  if (absenceStatus === 'TK' && tkCount === undefined && !hasTimes) {
    tkCount = 1;
  }

  const evidenceStatus =
    rawEvidence || (params.isEvidenceEndpoint && rawStatus ? rawStatus : undefined);
  const evidenceNote = rawKet && rawKet !== rawStatus ? rawKet : undefined;

  return {
    ...(absenceStatus ? { absenceStatus } : {}),
    ...(evidenceStatus ? { evidenceStatus: evidenceStatus.slice(0, 80) } : {}),
    ...(evidenceNote ? { evidenceNote: evidenceNote.slice(0, 140) } : {}),
    ...(typeof tkCount === 'number' ? { tkCount } : {}),
  };
}

function buildColumnIndices(headers: string[]) {
  const isDeductionCol = (h: string) =>
    h.includes('pot') || h.includes('base') || h.includes('tpp') || h.includes('total');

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
      !isDeductionCol(h) &&
      (h.includes('datang') ||
        h.includes('masuk') ||
        h.includes('check in') ||
        h.includes('checkin') ||
        h.includes('clock in') ||
        h === 'in' ||
        h.includes('jam in') ||
        h.includes('mulai'))
  );
  const idxOut = headers.findIndex(
    (h) =>
      !isDeductionCol(h) &&
      (h.includes('pulang') ||
        h.includes('keluar') ||
        h.includes('check out') ||
        h.includes('checkout') ||
        h.includes('clock out') ||
        h === 'out' ||
        h.includes('jam out') ||
        h.includes('selesai'))
  );
  const idxWaktu = headers.findIndex(
    (h) =>
      !isDeductionCol(h) &&
      (h.includes('waktu presensi') ||
        h.includes('logs (d/p)') ||
        h === 'logs' ||
        h.includes('waktu') ||
        h.includes('kehadiran'))
  );
  const idxTk = headers.findIndex(
    (h) =>
      h === 'tk' ||
      h.includes('tanpa keterangan') ||
      h === 'alpa' ||
      h.includes('jml tk') ||
      h.includes('jumlah tk') ||
      h.includes('tidak hadir')
  );
  const idxEvidence = headers.findIndex(
    (h) =>
      h.includes('evidence') ||
      h.includes('bukti') ||
      h.includes('dokumen') ||
      h.includes('lampiran') ||
      h.includes('verif') ||
      h.includes('persetujuan') ||
      h.includes('approval')
  );
  const idxKeterangan = headers.findIndex(
    (h) =>
      h.includes('keterangan') ||
      h === 'ket' ||
      h.includes('catatan') ||
      h.includes('alasan') ||
      h.includes('deskripsi') ||
      h.includes('uraian')
  );
  const idxStatus = headers.findIndex(
    (h) =>
      h === 'status' ||
      h.includes('status kepegawaian') ||
      h.includes('status presensi') ||
      h.includes('status') ||
      h.includes('jenis')
  );
  const idxPotDatang = headers.findIndex((h) => h.includes('pot') && h.includes('datang'));
  const idxPotPulang = headers.findIndex((h) => h.includes('pot') && h.includes('pulang'));
  const idxPotTotal = headers.findIndex((h) => h.includes('total') && h.includes('pot'));

  return {
    idxNip,
    idxNama,
    idxUnit,
    idxTanggal,
    idxIn,
    idxOut,
    idxWaktu,
    idxTk,
    idxEvidence,
    idxKeterangan,
    idxStatus,
    idxPotDatang,
    idxPotPulang,
    idxPotTotal,
    matrixDayCols: detectMatrixDayColumns(headers),
  };
}

function buildRowStatusText(
  cells: string[],
  cols: ReturnType<typeof buildColumnIndices>
): string {
  const baseStatus = cols.idxStatus >= 0 ? cells[cols.idxStatus] || '' : '';
  const ketText = cols.idxKeterangan >= 0 ? cells[cols.idxKeterangan] || '' : '';
  const evText = cols.idxEvidence >= 0 ? cells[cols.idxEvidence] || '' : '';
  const tkText = cols.idxTk >= 0 ? cells[cols.idxTk] || '' : '';

  const parts: string[] = [];
  if (baseStatus) parts.push(baseStatus);
  if (tkText && !/^(0|-)$/i.test(tkText)) {
    parts.push(`TK: ${tkText}`);
  }
  if (evText && evText !== baseStatus) {
    parts.push(`Bukti: ${evText}`);
  }
  if (ketText && ketText !== baseStatus && ketText !== evText) {
    parts.push(ketText);
  }
  if (cols.idxPotDatang >= 0 && cells[cols.idxPotDatang]) {
    parts.push(`Pot.Datang: ${cells[cols.idxPotDatang]}`);
  }
  if (cols.idxPotPulang >= 0 && cells[cols.idxPotPulang]) {
    parts.push(`Pot.Pulang: ${cells[cols.idxPotPulang]}`);
  }
  if (cols.idxPotTotal >= 0 && cells[cols.idxPotTotal]) {
    parts.push(`Total: ${cells[cols.idxPotTotal]}`);
  }
  return parts.join(' · ');
}

function parseMatrixCellsForEmployee(params: {
  cells: string[];
  cols: ReturnType<typeof buildColumnIndices>;
  fallbackIsoDate: string;
  sourceCategory: 'PNS' | 'PPPK';
  sessionDisplayName: string;
  isEvidenceEndpoint?: boolean;
  sourceEndpoint?: string;
}): SihawaParsedDailyRow[] {
  const {
    cells,
    cols,
    fallbackIsoDate,
    sourceCategory,
    sessionDisplayName,
    isEvidenceEndpoint,
    sourceEndpoint,
  } = params;
  const [effYearStr, effMonthStr] = fallbackIsoDate.split('-');
  const effYear = Number(effYearStr) || new Date().getFullYear();
  const effMonth = Number(effMonthStr) || new Date().getMonth() + 1;

  const joined = cells.join(' ');
  const nipMatch = joined.match(/\b(\d{18})\b/);
  const nipFromCell =
    cols.idxNip >= 0 && cells[cols.idxNip] ? cells[cols.idxNip].replace(/\D/g, '') : '';
  const rowNip = nipFromCell.length >= 8 ? nipFromCell : nipMatch ? nipMatch[1] : '';
  const namaColIdx = cols.idxNama >= 0 ? cols.idxNama : 1;
  const rawNama =
    cells[namaColIdx] ||
    cells.find((c, idx) => idx > 0 && c.length >= 4 && !/^\d+$/.test(c)) ||
    sessionDisplayName;
  const rowNama = rawNama.replace(/\d{18}/g, '').replace(/NIP\s*[:.]?\s*/gi, '').trim();
  const rowUnit = cols.idxUnit >= 0 ? cells[cols.idxUnit] || '' : '';
  if (!rowNama && !rowNip) return [];

  const summaryTkRaw = cols.idxTk >= 0 ? (cells[cols.idxTk] || '').trim() : '';
  const summaryTkNumMatch = summaryTkRaw.match(/\b(\d{1,2})\b/);
  const summaryTkCount = summaryTkNumMatch ? Number(summaryTkNumMatch[1]) : undefined;

  const rows: SihawaParsedDailyRow[] = [];
  for (const { colIdx, day } of cols.matrixDayCols) {
    const cellText = (cells[colIdx] || '').trim();
    if (!cellText || cellText === '-' || cellText === '--') continue;

    const labeled = extractLabeledInOutTimes(cellText);
    const hasTimes = Boolean(labeled.inTime || labeled.outTime);
    const cleanedStatus = cellText
      .replace(/([01]?\d|2[0-3])[:.]([0-5]\d)(?::[0-5]\d)?/g, ' ')
      .replace(/[|/\\-]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    const isMeaningfulStatus =
      /^(tk|alpa|alpha|izin|ijin|sakit|cuti|dl|dinas|hadir|apel|tl\d?|p\d?|psw|wfo|wfa|ct|cb|cs|cap|tb|i|s|h|a|tanpa bukti|ditolak)$/i.test(
        cleanedStatus
      ) ||
      /\b(tanpa keterangan|tidak hadir|izin|ijin|sakit|dinas luar|cuti|terlambat|apel|tanpa bukti|ditolak|dispensasi|tugas belajar)\b/i.test(
        cleanedStatus
      );

    if (!hasTimes && !isMeaningfulStatus) continue;

    const isoDate = `${effYear}-${String(effMonth).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    const details = classifySihawaRowDetails({
      inTime: labeled.inTime,
      outTime: labeled.outTime,
      rawStatusText: cleanedStatus || (hasTimes ? 'Hadir' : cellText.slice(0, 40)),
      isEvidenceEndpoint,
    });
    rows.push({
      nip: rowNip,
      nama: rowNama || sessionDisplayName,
      unit: rowUnit,
      tanggal: isoDate,
      day,
      inTime: labeled.inTime,
      outTime: labeled.outTime,
      statusText: cleanedStatus || (hasTimes ? 'Hadir' : cellText.slice(0, 40)),
      sourceCategory,
      ...details,
      ...(sourceEndpoint ? { sourceEndpoint } : {}),
    });
  }

  if (typeof summaryTkCount === 'number' && summaryTkCount > 0) {
    if (rows.length > 0) {
      rows[0].tkCount = Math.max(rows[0].tkCount ?? 0, summaryTkCount);
    } else {
      const fallbackDay = Number(fallbackIsoDate.split('-')[2]) || 1;
      rows.push({
        nip: rowNip,
        nama: rowNama || sessionDisplayName,
        unit: rowUnit,
        tanggal: fallbackIsoDate,
        day: fallbackDay,
        inTime: '',
        outTime: '',
        statusText: `TK: ${summaryTkCount} hari`,
        sourceCategory,
        absenceStatus: 'TK',
        tkCount: summaryTkCount,
        ...(sourceEndpoint ? { sourceEndpoint } : {}),
      });
    }
  }
  return rows;
}

function parseTableRowsGeneric(
  html: string,
  options: {
    sourceCategory: 'PNS' | 'PPPK';
    fallbackIsoDate: string;
    sessionUsername: string;
    sessionDisplayName: string;
    allowPersonalHistoryTable: boolean;
    isEvidenceEndpoint?: boolean;
    sourceEndpoint?: string;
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
        h.includes('evidence') ||
        h.includes('bukti') ||
        h.includes('keterangan') ||
        h === 'tk' ||
        h.includes('tanpa keterangan') ||
        h.includes('check') ||
        h.includes('clock') ||
        h.includes('jam') ||
        h.includes('waktu')
    );

    const cols = buildColumnIndices(headers);
    const {
      idxNip,
      idxNama,
      idxUnit,
      idxTanggal,
      idxIn,
      idxOut,
      idxWaktu,
      idxStatus,
      idxTk,
      idxEvidence,
      idxKeterangan,
    } = cols;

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

      if (cols.matrixDayCols.length > 0 && cells.length >= cols.matrixDayCols.length) {
        const matrixRows = parseMatrixCellsForEmployee({
          cells,
          cols,
          fallbackIsoDate: detectedDateLabel,
          sourceCategory: options.sourceCategory,
          sessionDisplayName: options.sessionDisplayName,
          isEvidenceEndpoint: options.isEvidenceEndpoint,
          sourceEndpoint: options.sourceEndpoint,
        });
        if (matrixRows.length > 0) {
          matchedScope = matchedScope || 'DAILY_ALL_UNIT';
          rows.push(...matrixRows);
        }
        continue;
      }

      const nipMatch = joined.match(/\b(\d{18})\b/);
      const nipFromCell =
        idxNip >= 0 && cells[idxNip] ? cells[idxNip].replace(/\D/g, '') : '';
      const rowNip = nipFromCell.length >= 8 ? nipFromCell : nipMatch ? nipMatch[1] : '';
      const rowNama =
        idxNama >= 0 && cells[idxNama]
          ? cells[idxNama].replace(/\d{18}/g, '').replace(/NIP\s*[:.]?\s*/gi, '').trim()
          : '';

      const timeTokens = extractTimeTokens(joined);
      const waktuCellText = idxWaktu >= 0 && cells[idxWaktu] ? cells[idxWaktu] : '';
      const hasExplicitTimes = idxIn >= 0 || idxOut >= 0 || idxWaktu >= 0;
      const labeledTimes = hasExplicitTimes
        ? extractLabeledInOutTimes(waktuCellText || joined)
        : cols.idxPotTotal >= 0
          ? { inTime: '', outTime: '' }
          : extractLabeledInOutTimes(joined);
      const inFromCol = idxIn >= 0 && cells[idxIn] ? extractTimeTokens(cells[idxIn])[0] || '' : '';
      const outFromCol =
        idxOut >= 0 && cells[idxOut]
          ? extractTimeTokens(cells[idxOut])[0] || ''
          : idxIn >= 0 && cells[idxIn]
            ? extractTimeTokens(cells[idxIn])[1] || ''
            : '';

      const inTime = idxIn >= 0 ? inFromCol || labeledTimes.inTime : labeledTimes.inTime;
      const outTime = idxOut >= 0 ? outFromCol : labeledTimes.outTime;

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

      const statusTextCombined = buildRowStatusText(cells, cols);
      const rawStatusOnly = idxStatus >= 0 ? cells[idxStatus] || '' : statusTextCombined;
      const evCell = idxEvidence >= 0 ? cells[idxEvidence] || '' : '';
      const ketCell = idxKeterangan >= 0 ? cells[idxKeterangan] || '' : '';
      const tkCell = idxTk >= 0 ? cells[idxTk] || '' : '';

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
        const details = classifySihawaRowDetails({
          inTime,
          outTime,
          rawStatusText: rawStatusOnly || statusTextCombined,
          evidenceText: evCell,
          keteranganText: ketCell,
          tkColText: tkCell,
          isEvidenceEndpoint: options.isEvidenceEndpoint,
        });
        rows.push({
          nip: rowNip,
          nama: candidateName || options.sessionDisplayName,
          unit: idxUnit >= 0 ? cells[idxUnit] || '' : '',
          tanggal: dateParsed?.isoDate || detectedDateLabel,
          day: dateParsed?.day || fallbackDay,
          inTime,
          outTime,
          statusText: statusTextCombined || rawStatusOnly,
          sourceCategory: options.sourceCategory,
          ...details,
          ...(options.sourceEndpoint ? { sourceEndpoint: options.sourceEndpoint } : {}),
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
        const fallbackPersonalStatus =
          statusTextCombined || (idxStatus >= 0 ? cells[idxStatus] || '' : cells[cells.length - 1] || '');
        const details = classifySihawaRowDetails({
          inTime,
          outTime,
          rawStatusText: fallbackPersonalStatus,
          evidenceText: evCell,
          keteranganText: ketCell,
          tkColText: tkCell,
          isEvidenceEndpoint: options.isEvidenceEndpoint,
        });
        rows.push({
          nip: /^\d{8,18}$/.test(options.sessionUsername) ? options.sessionUsername : '',
          nama: options.sessionDisplayName,
          unit: '',
          tanggal: dateParsed.isoDate,
          day: dateParsed.day,
          inTime,
          outTime,
          statusText: fallbackPersonalStatus,
          sourceCategory: options.sourceCategory,
          ...details,
          ...(options.sourceEndpoint ? { sourceEndpoint: options.sourceEndpoint } : {}),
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
        isEvidenceEndpoint: options.isEvidenceEndpoint,
        sourceEndpoint: options.sourceEndpoint,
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
    tableHeaders?: string[];
    isEvidenceEndpoint?: boolean;
    sourceEndpoint?: string;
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
          : Array.isArray((parsed as { items?: unknown[] })?.items)
            ? (parsed as { items: unknown[] }).items
            : Array.isArray((parsed as { records?: unknown[] })?.records)
              ? (parsed as { records: unknown[] }).records
              : Array.isArray((parsed as { aaData?: unknown[] })?.aaData)
                ? (parsed as { aaData: unknown[] }).aaData
                : [];

  // Also support HTML string wrapped inside a JSON field (e.g. { html: "<table>..." })
  if (list.length === 0 && parsed && typeof parsed === 'object') {
    const htmlCandidate = Object.values(parsed as Record<string, unknown>).find(
      (v) => typeof v === 'string' && (v.includes('<tr') || v.includes('<table'))
    );
    if (typeof htmlCandidate === 'string') {
      const wrapped = htmlCandidate.includes('<table')
        ? htmlCandidate
        : `<table><tbody>${htmlCandidate}</tbody></table>`;
      return parseTableRowsGeneric(wrapped, {
        ...options,
        allowPersonalHistoryTable: true,
      }).rows;
    }
  }

  const fallbackDay = Number(options.fallbackIsoDate.split('-')[2]) || new Date().getDate();
  const cols = options.tableHeaders?.length ? buildColumnIndices(options.tableHeaders) : null;

  for (const item of list) {
    if (typeof item === 'string' && item.includes('<tr')) {
      const trParsed = parseTableRowsGeneric(`<table><tbody>${item}</tbody></table>`, {
        ...options,
        allowPersonalHistoryTable: true,
      });
      rows.push(...trParsed.rows);
    } else if (Array.isArray(item)) {
      const cells = item.map((c) => stripTags(String(c ?? '')));
      if (cols && cols.matrixDayCols.length > 0 && cells.length >= cols.matrixDayCols.length) {
        const matrixRows = parseMatrixCellsForEmployee({
          cells,
          cols,
          fallbackIsoDate: options.fallbackIsoDate,
          sourceCategory: options.sourceCategory,
          sessionDisplayName: options.sessionDisplayName,
          isEvidenceEndpoint: options.isEvidenceEndpoint,
          sourceEndpoint: options.sourceEndpoint,
        });
        rows.push(...matrixRows);
        continue;
      }

      const joined = cells.join(' ');
      const nipMatch = joined.match(/\b(\d{18})\b/);
      const nipFromCol =
        cols && cols.idxNip >= 0 && cells[cols.idxNip]
          ? cells[cols.idxNip].replace(/\D/g, '')
          : '';
      const nip = nipFromCol.length >= 8 ? nipFromCol : nipMatch ? nipMatch[1] : '';

      const namaFromCol =
        cols && cols.idxNama >= 0 && cells[cols.idxNama]
          ? cells[cols.idxNama].replace(/\d{18}/g, '').replace(/NIP\s*[:.]?\s*/gi, '').trim()
          : '';
      const textName =
        namaFromCol ||
        cells.find(
          (c) =>
            c.length >= 4 &&
            !/^\d+$/.test(c) &&
            extractTimeTokens(c).length === 0 &&
            !parseFlexibleDateCell(c, options.fallbackIsoDate)
        );

      const waktuText =
        cols && cols.idxWaktu >= 0 && cells[cols.idxWaktu] ? cells[cols.idxWaktu] : '';
      const labeled =
        cols && cols.idxPotTotal >= 0 && cols.idxWaktu < 0 && cols.idxIn < 0
          ? { inTime: '', outTime: '' }
          : extractLabeledInOutTimes(waktuText || joined);
      const inTime =
        cols && cols.idxIn >= 0 && cells[cols.idxIn]
          ? extractTimeTokens(cells[cols.idxIn])[0] || labeled.inTime
          : labeled.inTime;
      const outTime =
        cols && cols.idxOut >= 0 && cells[cols.idxOut]
          ? extractTimeTokens(cells[cols.idxOut])[0] || labeled.outTime
          : labeled.outTime;

      let dateParsed: { isoDate: string; day: number } | null =
        cols && cols.idxTanggal >= 0 && cells[cols.idxTanggal]
          ? parseFlexibleDateCell(cells[cols.idxTanggal], options.fallbackIsoDate)
          : null;
      if (!dateParsed) {
        for (const c of cells) {
          dateParsed = parseFlexibleDateCell(c, options.fallbackIsoDate);
          if (dateParsed) break;
        }
      }

      const statusText = cols
        ? buildRowStatusText(cells, cols) || cells[cells.length - 1] || ''
        : cells[cells.length - 1] || '';
      const rawStatusOnly =
        cols && cols.idxStatus >= 0 ? cells[cols.idxStatus] || statusText : statusText;
      const evCell = cols && cols.idxEvidence >= 0 ? cells[cols.idxEvidence] || '' : '';
      const ketCell = cols && cols.idxKeterangan >= 0 ? cells[cols.idxKeterangan] || '' : '';
      const tkCell = cols && cols.idxTk >= 0 ? cells[cols.idxTk] || '' : '';

      if (nip || textName || dateParsed) {
        const details = classifySihawaRowDetails({
          inTime,
          outTime,
          rawStatusText: rawStatusOnly,
          evidenceText: evCell,
          keteranganText: ketCell,
          tkColText: tkCell,
          isEvidenceEndpoint: options.isEvidenceEndpoint,
        });
        rows.push({
          nip:
            nip ||
            (/^\d{8,18}$/.test(options.sessionUsername) ? options.sessionUsername : ''),
          nama: (textName || options.sessionDisplayName)
            .replace(/\d{18}/g, '')
            .replace(/NIP\s*[:.]?\s*/gi, '')
            .trim(),
          unit: cols && cols.idxUnit >= 0 ? cells[cols.idxUnit] || '' : '',
          tanggal: dateParsed?.isoDate || options.fallbackIsoDate,
          day: dateParsed?.day || fallbackDay,
          inTime,
          outTime,
          statusText,
          sourceCategory: options.sourceCategory,
          ...details,
          ...(options.sourceEndpoint ? { sourceEndpoint: options.sourceEndpoint } : {}),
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
          if (obj[k] !== undefined && obj[k] !== null && typeof obj[k] !== 'object') {
            return stripTags(String(obj[k]));
          }
          if (
            nestedEmployee &&
            nestedEmployee[k] !== undefined &&
            nestedEmployee[k] !== null &&
            typeof nestedEmployee[k] !== 'object'
          ) {
            return stripTags(String(nestedEmployee[k]));
          }
        }
        return '';
      };

      const allTextValues = Object.values(obj)
        .filter((v) => v !== null && v !== undefined && typeof v !== 'object')
        .map((v) => stripTags(String(v)));
      const allJoined = allTextValues.join(' ');

      const rawNip = strVal(['nip', 'employee_nip', 'nik', 'username']).replace(/\D/g, '');
      const nipFromAny = allJoined.match(/\b(\d{18})\b/)?.[1] || '';
      const nip = rawNip.length >= 8 ? rawNip : nipFromAny;

      const rawNama = strVal([
        'nama',
        'name',
        'employee_name',
        'nama_pegawai',
        'full_name',
        'pegawai',
      ]);
      const nama = rawNama
        .replace(/\d{18}/g, '')
        .replace(/NIP\s*[:.]?\s*/gi, '')
        .trim();

      const unit = strVal(['unit', 'division', 'bagian', 'division_name', 'opd']);
      const rawDate = strVal(['tanggal', 'tgl', 'date', 'presence_date', 'created_at', 'waktu_presensi', 'waktu']);
      let dateParsed = parseFlexibleDateCell(rawDate, options.fallbackIsoDate);
      if (!dateParsed) {
        for (const txt of allTextValues) {
          const cand = parseFlexibleDateCell(txt, options.fallbackIsoDate);
          if (cand) {
            dateParsed = cand;
            break;
          }
        }
      }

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
      const combinedTimeRaw = strVal(['waktu_presensi', 'logs', 'log', 'waktu', 'jam', 'presensi']);
      const combinedTimes = extractLabeledInOutTimes(combinedTimeRaw || allJoined);
      const inTime = extractTimeTokens(inTimeRaw)[0] || combinedTimes.inTime;
      const outTime = extractTimeTokens(outTimeRaw)[0] || combinedTimes.outTime;
      const statusTextBase = strVal(['status', 'status_text', 'status_presensi', 'kehadiran', 'state']);
      const evidenceText = strVal([
        'evidence',
        'evidence_status',
        'bukti',
        'bukti_dukung',
        'status_bukti',
        'verifikasi',
        'approval_status',
        'document_status',
        'file_url',
      ]);
      const keteranganText = strVal([
        'keterangan',
        'ket',
        'catatan',
        'alasan',
        'note',
        'description',
        'reason',
      ]);
      const tkColText = strVal(['tk', 'jumlah_tk', 'tk_count', 'tanpa_keterangan', 'alpa']);

      const statusParts = [statusTextBase];
      if (tkColText && !/^(0|-)$/i.test(tkColText)) statusParts.push(`TK: ${tkColText}`);
      if (evidenceText && evidenceText !== statusTextBase) statusParts.push(`Bukti: ${evidenceText}`);
      if (keteranganText && keteranganText !== statusTextBase) statusParts.push(keteranganText);
      const statusText = statusParts.filter(Boolean).join(' · ');

      if (nip || nama || dateParsed) {
        const details = classifySihawaRowDetails({
          inTime,
          outTime,
          rawStatusText: statusTextBase || keteranganText,
          evidenceText,
          keteranganText,
          tkColText,
          isEvidenceEndpoint: options.isEvidenceEndpoint,
        });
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
          ...details,
          ...(options.sourceEndpoint ? { sourceEndpoint: options.sourceEndpoint } : {}),
        });
      }
    }
  }

  return rows;
}

interface ProbeTarget {
  path: string;
  sourceCategory: 'PNS' | 'PPPK';
  allowPersonalHistoryTable: boolean;
  dateContext: string;
}

interface ProbeOutcome {
  target: ProbeTarget;
  redirectedToLogin: boolean;
  diagnostic: SihawaEndpointDiagnostic;
  rows: SihawaParsedDailyRow[];
  detectedDateLabel?: string;
  matchedScope: 'DAILY_ALL_UNIT' | 'PERSONAL_HISTORY' | null;
  canRetryWithoutDivision: boolean;
}

function getWorkdaysInMonthIso(year: number, month: number, maxIso?: string): string[] {
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const result: string[] = [];
  for (let d = 1; d <= daysInMonth; d++) {
    const dt = new Date(Date.UTC(year, month - 1, d, 12, 0, 0));
    const wd = dt.getUTCDay();
    if (wd === 0 || wd === 6) continue;
    const iso = `${year}-${String(month).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    if (maxIso && iso > maxIso) continue;
    result.push(iso);
  }
  return result;
}

async function ensureSessionAvailablePaths(
  sessionId: string,
  session: OperatorSessionState
): Promise<Set<string>> {
  const availablePathsSet = new Set<string>(session.availablePaths || []);
  if (availablePathsSet.size === 0) {
    try {
      const dashRes = await requestSihawaPath('/dashboard/', {
        cookies: session.cookies,
        maxRedirects: 2,
        timeoutMs: 9_000,
        maxAttempts: 1,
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
      session.availablePaths = Array.from(availablePathsSet);
      const greetMatch = dashHtml.match(/Halo,\s*([^<!]+)[!<]/i);
      if (greetMatch && stripTags(greetMatch[1])) {
        session.displayName = stripTags(greetMatch[1]);
      }
    } catch (err) {
      if (err instanceof Error && err.message.includes('kedaluwarsa')) throw err;
    }
  }
  return availablePathsSet;
}

function createOperatorProber(params: {
  session: OperatorSessionState;
  availablePathsSet: Set<string>;
  effYear: number;
  effMonth: number;
  probeDeadlineMs: number;
}) {
  const { session, availablePathsSet, effYear, effMonth, probeDeadlineMs } = params;
  const visitedPaths = new Set<string>();
  const state = {
    dailyRouteRestricted: false,
    sessionExpiredDetected: false,
    lastUrl: `${SIHAWA_ORIGIN}/presence/daily-presence/PNS/`,
  };

  const probeSingleTarget = async (target: ProbeTarget): Promise<ProbeOutcome | null> => {
    if (visitedPaths.has(target.path) || Date.now() > probeDeadlineMs) return null;
    visitedPaths.add(target.path);
    state.lastUrl = `${SIHAWA_ORIGIN}${target.path}`;

    let res: HttpRawResponse;
    try {
      res = await requestSihawaPath(target.path, {
        cookies: session.cookies,
        maxRedirects: 2,
        timeoutMs: 10_000,
        maxAttempts: 2,
      });
    } catch (err) {
      return {
        target,
        redirectedToLogin: false,
        diagnostic: {
          path: target.path,
          finalPath: target.path,
          statusCode: 0,
          pageTitle: err instanceof Error ? err.message : 'Gagal terhubung',
          tableCount: 0,
          rowCount: 0,
          headersSample: [],
          detectedAjaxUrls: [],
        },
        rows: [],
        matchedScope: null,
        canRetryWithoutDivision: false,
      };
    }

    const html = res.body.toString('utf8');
    const redirectedToLogin =
      res.finalPath.startsWith('/login') ||
      (html.includes('name="captcha_0"') && html.includes('name="password"'));

    if (redirectedToLogin) {
      if (!session.cookies.has('sessionid')) {
        state.sessionExpiredDetected = true;
      }
      if (target.path.includes('/presence/daily-presence/')) {
        state.dailyRouteRestricted = true;
      }
      return {
        target,
        redirectedToLogin: true,
        diagnostic: {
          path: target.path,
          finalPath: res.finalPath,
          statusCode: res.statusCode,
          pageTitle: 'Dialihkan ke Login / Akses Terbatas',
          tableCount: 0,
          rowCount: 0,
          headersSample: [],
          detectedAjaxUrls: [],
        },
        rows: [],
        matchedScope: null,
        canRetryWithoutDivision: false,
      };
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

    const domStructure = inspectSihawaDomStructure(html, '#main-content');
    const isEvidenceEndpoint =
      res.finalPath.includes('evidence') || target.path.includes('evidence');
    const sourceEndpoint = target.path;
    const monthStartIso = `${effYear}-${String(effMonth).padStart(2, '0')}-01`;
    const monthLastDay = new Date(Date.UTC(effYear, effMonth, 0)).getUTCDate();
    const monthEndIso = `${effYear}-${String(effMonth).padStart(2, '0')}-${String(monthLastDay).padStart(2, '0')}`;

    const scopedHtmlForParsing =
      domStructure.hxSelectMatchedInDom && domStructure.activeHxSelect
        ? extractElementByCssSelector(html, domStructure.activeHxSelect).outerHtml || html
        : html;

    let parsed = parseTableRowsGeneric(scopedHtmlForParsing, {
      sourceCategory: target.sourceCategory,
      fallbackIsoDate: target.dateContext,
      sessionUsername: session.username,
      sessionDisplayName: session.displayName,
      allowPersonalHistoryTable: target.allowPersonalHistoryTable,
      isEvidenceEndpoint,
      sourceEndpoint,
    });
    if (parsed.rows.length === 0 && scopedHtmlForParsing !== html) {
      parsed = parseTableRowsGeneric(html, {
        sourceCategory: target.sourceCategory,
        fallbackIsoDate: target.dateContext,
        sessionUsername: session.username,
        sessionDisplayName: session.displayName,
        allowPersonalHistoryTable: target.allowPersonalHistoryTable,
        isEvidenceEndpoint,
        sourceEndpoint,
      });
    }

    const previewParts: string[] = [];

    // If initial HTML has 0 rows and page contains filter forms (without AJAX DataTable), auto-submit once
    if (
      parsed.rows.length === 0 &&
      ajaxCandidates.length === 0 &&
      forms.length > 0 &&
      Date.now() < probeDeadlineMs
    ) {
      for (const form of forms.slice(0, 1)) {
        const params = new URLSearchParams();
        let hasDateOrMonthField = false;
        for (const fld of form.fields) {
          const lname = fld.name.toLowerCase();
          if (lname === 'csrfmiddlewaretoken') {
            params.set(fld.name, fld.value);
          } else if (
            lname === 'start_date' ||
            lname === 'tanggal_awal' ||
            lname === 'dari' ||
            lname === 'date_from'
          ) {
            params.set(fld.name, isEvidenceEndpoint ? monthStartIso : target.dateContext);
            hasDateOrMonthField = true;
          } else if (
            lname === 'end_date' ||
            lname === 'tanggal_akhir' ||
            lname === 'sampai' ||
            lname === 'date_to'
          ) {
            params.set(fld.name, isEvidenceEndpoint ? monthEndIso : target.dateContext);
            hasDateOrMonthField = true;
          } else if (lname === 'date' || lname === 'tanggal' || lname === 'tgl') {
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
        const nextGetPath = `${form.actionPath.split('?')[0]}?${params.toString()}`;
        if (form.method === 'GET' && nextGetPath === target.path) continue;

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
                  timeoutMs: 8_000,
                  maxAttempts: 1,
                })
              : await requestSihawaPath(nextGetPath, {
                  cookies: session.cookies,
                  maxRedirects: 2,
                  timeoutMs: 8_000,
                  maxAttempts: 1,
                });

          const formHtml = formRes.body.toString('utf8');
          const formParsed = parseTableRowsGeneric(formHtml, {
            sourceCategory: target.sourceCategory,
            fallbackIsoDate: target.dateContext,
            sessionUsername: session.username,
            sessionDisplayName: session.displayName,
            allowPersonalHistoryTable: target.allowPersonalHistoryTable,
            isEvidenceEndpoint,
            sourceEndpoint,
          });
          if (formParsed.rows.length > 0) {
            parsed = formParsed;
            break;
          } else {
            previewParts.push(
              `Form ${form.method} ${nextGetPath.slice(0, 70)}: HTTP ${formRes.statusCode}, 0 baris`
            );
          }
        } catch {
          // ignore
        }
      }
    }

    // If still 0 rows and page uses DataTables/AJAX/HTMX (or empty <tbody> with DataTable plugin), probe AJAX endpoints
    const hasEmptyDataTable =
      domStructure.hasDataTablePlugin &&
      domStructure.tables.some((t) => t.rawTrCount === 0);
    const effectiveAjaxCandidates: DetectedAjaxCandidate[] =
      ajaxCandidates.length > 0
        ? ajaxCandidates
        : hasEmptyDataTable
          ? [{ path: res.finalPath, method: 'GET', isHtmx: false }]
          : [];

    if (parsed.rows.length === 0 && effectiveAjaxCandidates.length > 0 && Date.now() < probeDeadlineMs) {
      const pageCsrf =
        forms.find((f) => f.csrfToken)?.csrfToken || session.cookies.get('csrftoken') || '';
      const hasExplicitDateField = formFields.some((f) =>
        ['date', 'tanggal', 'tgl', 'start_date', 'end_date'].includes(f.toLowerCase())
      );
      const isMonthlyRoute =
        res.finalPath.includes('history-') ||
        res.finalPath.includes('monthly-') ||
        res.finalPath.includes('reduce-') ||
        res.finalPath.includes('rekap-') ||
        res.finalPath.includes('monitoring-');

      // Extract full header list from the primary table for DataTables column/matrix alignment
      const tableHeaders =
        domStructure.tables.find((t) => t.headers.length > 0)?.headers.map((h) => h.toLowerCase()) ||
        [];
      const allTableHeaders = (() => {
        const theadMatch = html.match(/<table\b[^>]*data-ajax-url[^>]*>[\s\S]*?<thead[^>]*>([\s\S]*?)<\/thead>/i)
          || html.match(/<thead[^>]*>([\s\S]*?)<\/thead>/i);
        if (!theadMatch) return tableHeaders;
        return [...theadMatch[1].matchAll(/<t[hd][^>]*>([\s\S]*?)<\/t[hd]>/gi)].map((h) =>
          stripTags(h[1]).toLowerCase()
        );
      })();

      for (const candidate of effectiveAjaxCandidates.slice(0, 3)) {
        if (Date.now() > probeDeadlineMs) break;
        const parsedCandUrl = new URL(candidate.path, SIHAWA_ORIGIN);
        const baseParams = new URLSearchParams(parsedCandUrl.search);
        baseParams.set('draw', '1');
        baseParams.set('start', '0');
        baseParams.set('length', '1000');

        // Merge matching filter form fields (exactly mirroring SIHAWA's initializeDataTables filterForm serialization)
        const targetForm =
          (candidate.filterFormSelector
            ? forms.find((f) => f.id && `#${f.id}` === candidate.filterFormSelector)
            : undefined) || forms[0];

        if (targetForm) {
          for (const fld of targetForm.fields) {
            const lname = fld.name.toLowerCase();
            if (lname === 'csrfmiddlewaretoken') continue;
            if (
              lname === 'start_date' ||
              lname === 'tanggal_awal' ||
              lname === 'dari' ||
              lname === 'date_from'
            ) {
              baseParams.set(
                fld.name,
                isEvidenceEndpoint || isMonthlyRoute ? monthStartIso : target.dateContext
              );
            } else if (
              lname === 'end_date' ||
              lname === 'tanggal_akhir' ||
              lname === 'sampai' ||
              lname === 'date_to'
            ) {
              baseParams.set(
                fld.name,
                isEvidenceEndpoint || isMonthlyRoute ? monthEndIso : target.dateContext
              );
            } else if (lname === 'date' || lname === 'tanggal' || lname === 'tgl') {
              baseParams.set(fld.name, target.dateContext);
            } else if (lname === 'month' || lname === 'bulan') {
              baseParams.set(fld.name, String(effMonth));
            } else if (lname === 'year' || lname === 'tahun') {
              baseParams.set(fld.name, String(effYear));
            } else if (lname === 'division') {
              baseParams.set(fld.name, fld.value || '1');
            } else if (fld.value && !baseParams.has(fld.name)) {
              baseParams.set(fld.name, fld.value);
            }
          }
        } else {
          if (!baseParams.has('division')) baseParams.set('division', '1');
          if (!baseParams.has('month')) baseParams.set('month', String(effMonth));
          if (!baseParams.has('year')) baseParams.set('year', String(effYear));
          if ((hasExplicitDateField || !isMonthlyRoute) && !baseParams.has('date')) {
            baseParams.set('date', target.dateContext);
          }
        }

        const sendAjaxPage = async (pageStart: number, drawNum: number): Promise<HttpRawResponse> => {
          const pageParams = new URLSearchParams(baseParams);
          pageParams.set('draw', String(drawNum));
          pageParams.set('start', String(pageStart));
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
          if (candidate.method === 'POST') {
            const postParams = new URLSearchParams(pageParams);
            if (pageCsrf) postParams.set('csrfmiddlewaretoken', pageCsrf);
            headers['Content-Type'] = 'application/x-www-form-urlencoded';
            headers.Origin = SIHAWA_ORIGIN;
            return requestSihawaPath(parsedCandUrl.pathname, {
              method: 'POST',
              cookies: session.cookies,
              body: postParams.toString(),
              headers,
              maxRedirects: 1,
              timeoutMs: 9_000,
              maxAttempts: 1,
            });
          }
          return requestSihawaPath(`${parsedCandUrl.pathname}?${pageParams.toString()}`, {
            method: 'GET',
            cookies: session.cookies,
            headers,
            maxRedirects: 1,
            timeoutMs: 9_000,
            maxAttempts: 1,
          });
        };

        const getPath = `${parsedCandUrl.pathname}?${baseParams.toString()}`;
        try {
          const ajaxRes = await sendAjaxPage(0, 1);
          const ajaxBody = ajaxRes.body.toString('utf8').trim();
          const ajaxCt = String(ajaxRes.headers['content-type'] || '').split(';')[0];
          if (ajaxBody.startsWith('{') || ajaxBody.startsWith('[')) {
            const combinedJsonRows = parseJsonPresencePayload(ajaxBody, {
              sourceCategory: target.sourceCategory,
              fallbackIsoDate: target.dateContext,
              sessionUsername: session.username,
              sessionDisplayName: session.displayName,
              tableHeaders: allTableHeaders,
              isEvidenceEndpoint,
              sourceEndpoint,
            });
            // Handle paginated DataTables server-side responses if total > first page count
            try {
              const metaObj = JSON.parse(ajaxBody) as {
                recordsFiltered?: number;
                recordsTotal?: number;
              };
              const totalCount = Number(metaObj?.recordsFiltered ?? metaObj?.recordsTotal ?? 0);
              let fetchedSoFar = combinedJsonRows.length;
              let drawSeq = 2;
              while (
                fetchedSoFar > 0 &&
                totalCount > fetchedSoFar &&
                drawSeq <= 5 &&
                Date.now() < probeDeadlineMs
              ) {
                const nextRes = await sendAjaxPage(fetchedSoFar, drawSeq);
                const nextBody = nextRes.body.toString('utf8').trim();
                if (!nextBody.startsWith('{') && !nextBody.startsWith('[')) break;
                const nextRows = parseJsonPresencePayload(nextBody, {
                  sourceCategory: target.sourceCategory,
                  fallbackIsoDate: target.dateContext,
                  sessionUsername: session.username,
                  sessionDisplayName: session.displayName,
                  tableHeaders: allTableHeaders,
                  isEvidenceEndpoint,
                  sourceEndpoint,
                });
                if (nextRows.length === 0) break;
                combinedJsonRows.push(...nextRows);
                fetchedSoFar += nextRows.length;
                drawSeq += 1;
              }
            } catch {
              // ignore pagination meta parse error
            }

            if (combinedJsonRows.length > 0) {
              parsed = {
                ...parsed,
                rows: combinedJsonRows,
                matchedScope: combinedJsonRows.length > 1 ? 'DAILY_ALL_UNIT' : 'PERSONAL_HISTORY',
              };
              break;
            }
            previewParts.push(
              `AJAX ${getPath.slice(0, 90)} -> HTTP ${ajaxRes.statusCode} (${ajaxCt}): ${ajaxBody.slice(0, 180)}`
            );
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
              isEvidenceEndpoint,
              sourceEndpoint,
            });
            if (fragParsed.rows.length > 0) {
              parsed = fragParsed;
              break;
            }
            previewParts.push(
              `AJAX ${getPath.slice(0, 90)} -> HTTP ${ajaxRes.statusCode} HTML (${fragParsed.tableCount} tbl): ${extractVisibleBodySnippet(ajaxBody).slice(0, 140)}`
            );
          } else {
            previewParts.push(
              `AJAX ${getPath.slice(0, 90)} -> HTTP ${ajaxRes.statusCode} (${ajaxCt}): ${stripTags(ajaxBody).slice(0, 140)}`
            );
          }
        } catch {
          // continue
        }
      }
    }

    const ajaxPreview =
      parsed.rows.length === 0 && previewParts.length > 0 ? previewParts.join(' | ') : undefined;
    const zeroRowReason = classifyZeroRowReason({
      dom: domStructure,
      parsedRowCount: parsed.rows.length,
      formFields,
      detectedAjaxUrls,
      ajaxPreview,
      pagePath: res.finalPath,
    });

    console.info(
      `[SIHAWA-DOM] path=${res.finalPath} status=${res.statusCode} hxSelect=${domStructure.activeHxSelect} matched=${domStructure.hxSelectMatchedInDom} tables=${domStructure.tables.length} rawTr=${domStructure.tables.reduce((s, t) => s + t.rawTrCount, 0)} ajax=${detectedAjaxUrls.length} parsed=${parsed.rows.length}`
    );

    return {
      target,
      redirectedToLogin: false,
      diagnostic: {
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
        ajaxPreview,
        zeroRowReason: parsed.rows.length === 0 ? zeroRowReason : undefined,
        domStructure,
      },
      rows: parsed.rows,
      detectedDateLabel: parsed.detectedDateLabel,
      matchedScope: parsed.matchedScope,
      canRetryWithoutDivision:
        parsed.rows.length === 0 &&
        res.statusCode >= 200 &&
        res.statusCode < 400 &&
        target.path.includes('division='),
    };
  };

  return { probeSingleTarget, state };
}

function mergeRowMetadata(target: SihawaParsedDailyRow, incoming: SihawaParsedDailyRow): void {
  if (!target.unit && incoming.unit) target.unit = incoming.unit;
  if (!target.tanggal && incoming.tanggal) {
    target.tanggal = incoming.tanggal;
    target.day = incoming.day || target.day;
  }
  if (typeof incoming.tkCount === 'number') {
    target.tkCount = Math.max(target.tkCount ?? 0, incoming.tkCount);
  }
  if (incoming.evidenceStatus) {
    target.evidenceStatus =
      target.evidenceStatus && target.evidenceStatus !== incoming.evidenceStatus
        ? `${target.evidenceStatus} · ${incoming.evidenceStatus}`
        : incoming.evidenceStatus;
  }
  if (incoming.evidenceNote) {
    target.evidenceNote =
      target.evidenceNote && target.evidenceNote !== incoming.evidenceNote
        ? `${target.evidenceNote} · ${incoming.evidenceNote}`
        : incoming.evidenceNote;
  }
  if (incoming.absenceStatus) {
    if (!target.absenceStatus || target.absenceStatus === 'NONE' || target.absenceStatus === 'LIBUR') {
      target.absenceStatus = incoming.absenceStatus;
    } else if (
      incoming.absenceStatus === 'TK' &&
      !['CUTI', 'SAKIT', 'IZIN', 'DL', 'TB'].includes(target.absenceStatus) &&
      !target.inTime &&
      !target.outTime
    ) {
      target.absenceStatus = 'TK';
    } else if (['CUTI', 'SAKIT', 'IZIN', 'DL', 'TB'].includes(incoming.absenceStatus)) {
      // Valid approved leave/evidence supersedes raw TK status
      target.absenceStatus = incoming.absenceStatus;
    }
  }
  if (incoming.statusText && incoming.statusText !== target.statusText) {
    if (!target.statusText) {
      target.statusText = incoming.statusText;
    } else if (!target.statusText.toLowerCase().includes(incoming.statusText.toLowerCase())) {
      target.statusText = `${target.statusText} · ${incoming.statusText}`.slice(0, 260);
    }
  }
  if (incoming.sourceEndpoint && incoming.sourceEndpoint !== target.sourceEndpoint) {
    target.sourceEndpoint = target.sourceEndpoint
      ? `${target.sourceEndpoint}, ${incoming.sourceEndpoint}`
      : incoming.sourceEndpoint;
  }
}

function deduplicateAndEnrichRows(rows: SihawaParsedDailyRow[]): SihawaParsedDailyRow[] {
  const merged: SihawaParsedDailyRow[] = [];
  const exactMap = new Map<string, number>();
  const dayMap = new Map<string, number>();

  for (const row of rows) {
    const clone: SihawaParsedDailyRow = { ...row };
    const dayKey = `${clone.nip}|${clone.nama}|${clone.tanggal}`;
    const exactKey = `${dayKey}|${clone.inTime}|${clone.outTime}`;

    const exactIdx = exactMap.get(exactKey);
    if (exactIdx !== undefined) {
      mergeRowMetadata(merged[exactIdx], clone);
      continue;
    }

    const dayIdx = dayMap.get(dayKey);
    if (dayIdx !== undefined) {
      const existing = merged[dayIdx];
      if (!clone.inTime && !clone.outTime) {
        mergeRowMetadata(existing, clone);
        continue;
      }
      if (!existing.inTime && !existing.outTime) {
        existing.inTime = clone.inTime;
        existing.outTime = clone.outTime;
        mergeRowMetadata(existing, clone);
        exactMap.set(exactKey, dayIdx);
        continue;
      }
    }

    const newIdx = merged.length;
    merged.push(clone);
    exactMap.set(exactKey, newIdx);
    if (!dayMap.has(dayKey)) {
      dayMap.set(dayKey, newIdx);
    }
  }

  return merged;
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

  if (syncMode === 'MONTHLY_FULL') {
    return fetchSihawaOperatorMonthlyPresence(sessionId, category, effMonth, effYear);
  }

  const categoriesToFetch: Array<'PNS' | 'PPPK'> =
    category === 'ALL' ? ['PNS', 'PPPK'] : [category];

  const availablePathsSet = await ensureSessionAvailablePaths(sessionId, session);
  const probeDeadlineMs = Date.now() + 26_000;
  const { probeSingleTarget, state } = createOperatorProber({
    session,
    availablePathsSet,
    effYear,
    effMonth,
    probeDeadlineMs,
  });

  const allRows: SihawaParsedDailyRow[] = [];
  const diagnostics: SihawaEndpointDiagnostic[] = [];
  let detectedDateLabel = effectiveDate;
  const scopeState: { current: 'DAILY_ALL_UNIT' | 'PERSONAL_HISTORY' | 'EMPTY' } = {
    current: 'EMPTY',
  };

  const runBatch = async (batchTargets: ProbeTarget[]): Promise<ProbeOutcome[]> => {
    if (batchTargets.length === 0 || Date.now() > probeDeadlineMs) return [];
    const settled = await Promise.all(batchTargets.map((t) => probeSingleTarget(t)));
    const valid = settled.filter((x): x is ProbeOutcome => x !== null);
    for (const outcome of valid) {
      diagnostics.push(outcome.diagnostic);
      if (outcome.rows.length > 0) {
        if (outcome.detectedDateLabel) {
          detectedDateLabel = outcome.detectedDateLabel;
        }
        if (outcome.matchedScope === 'DAILY_ALL_UNIT') {
          scopeState.current = 'DAILY_ALL_UNIT';
        } else if (
          scopeState.current === 'EMPTY' &&
          outcome.matchedScope === 'PERSONAL_HISTORY'
        ) {
          scopeState.current = 'PERSONAL_HISTORY';
        }
        allRows.push(...outcome.rows);
      }
    }
    return valid;
  };

  const hasMenu = (sub: string) =>
    availablePathsSet.size === 0 || Array.from(availablePathsSet).some((p) => p.includes(sub));

  const hasDailyCategory = (cat: 'PNS' | 'PPPK') =>
    availablePathsSet.size === 0 ||
    Array.from(availablePathsSet).some((p) => p.includes(`daily-presence/${cat}`)) ||
    !Array.from(availablePathsSet).some((p) => p.includes('daily-presence/'));

  // Mode khusus: tarik detail bukti dukung & TK dari /presence/history-evidence-presence/
  if (syncMode === 'HISTORY_EVIDENCE') {
    const evTargets: ProbeTarget[] = [
      {
        path: `/presence/history-evidence-presence/?year=${effYear}&month=${effMonth}&division=1`,
        sourceCategory: categoriesToFetch[0],
        allowPersonalHistoryTable: true,
        dateContext: effectiveDate,
      },
      {
        path: `/presence/history-evidence-presence/?month=${effMonth}&year=${effYear}`,
        sourceCategory: categoriesToFetch[0],
        allowPersonalHistoryTable: true,
        dateContext: effectiveDate,
      },
      {
        path: '/presence/history-evidence-presence/',
        sourceCategory: categoriesToFetch[0],
        allowPersonalHistoryTable: true,
        dateContext: effectiveDate,
      },
    ];
    await runBatch(evTargets);

    if (allRows.length === 0 && Date.now() < probeDeadlineMs) {
      const catTargets: ProbeTarget[] = categoriesToFetch.map((cat) => ({
        path: `/presence/history-evidence-presence/?category=${cat}&year=${effYear}&month=${effMonth}&division=1`,
        sourceCategory: cat,
        allowPersonalHistoryTable: true,
        dateContext: effectiveDate,
      }));
      await runBatch(catTargets);
    }
  }

  // Execute mode-specific parallel batches with fast early exit
  if (
    syncMode === 'DAILY_UNIT' ||
    (syncMode === 'AUTO' && (hasMenu('daily-presence') || hasMenu('monitoring-daily-presence')))
  ) {
    const primaryDailyBatch: ProbeTarget[] = [];
    if (hasMenu('daily-presence')) {
      for (const cat of categoriesToFetch) {
        if (hasDailyCategory(cat)) {
          primaryDailyBatch.push({
            path: `/presence/daily-presence/${cat}/?division=1&date=${effectiveDate}`,
            sourceCategory: cat,
            allowPersonalHistoryTable: false,
            dateContext: effectiveDate,
          });
        }
      }
    }
    if (hasMenu('monitoring-daily-presence')) {
      primaryDailyBatch.push({
        path: `/presence/monitoring-daily-presence/?division=1&date=${effectiveDate}`,
        sourceCategory: categoriesToFetch[0],
        allowPersonalHistoryTable: true,
        dateContext: effectiveDate,
      });
    }

    const primaryOutcomes = await runBatch(primaryDailyBatch);

    if (allRows.length === 0 && !state.dailyRouteRestricted && Date.now() < probeDeadlineMs) {
      const noDivBatch: ProbeTarget[] = [];
      for (const o of primaryOutcomes) {
        if (o.canRetryWithoutDivision) {
          noDivBatch.push({
            ...o.target,
            path: o.target.path.replace('division=1&', ''),
          });
        }
      }
      await runBatch(noDivBatch);
    }
  }

  if (
    syncMode === 'REDUCE_PRESENCE' ||
    (syncMode === 'AUTO' && allRows.length === 0 && hasMenu('reduce-presence') && Date.now() < probeDeadlineMs)
  ) {
    const reduceBatch: ProbeTarget[] = categoriesToFetch.map((cat) => ({
      path: `/presence/reduce-presence/${cat}/?month=${effMonth}&year=${effYear}`,
      sourceCategory: cat,
      allowPersonalHistoryTable: true,
      dateContext: effectiveDate,
    }));
    await runBatch(reduceBatch);
  }

  // Fallback to 1 recent weekday in AUTO only if daily route wasn't restricted and we still have 0 rows
  if (
    syncMode === 'AUTO' &&
    allRows.length === 0 &&
    !state.dailyRouteRestricted &&
    hasMenu('daily-presence') &&
    Date.now() < probeDeadlineMs
  ) {
    const [prevWeekday] = getRecentWeekdaysIso(effectiveDate, 1);
    if (prevWeekday) {
      const prevBatch: ProbeTarget[] = categoriesToFetch
        .filter((cat) => hasDailyCategory(cat))
        .map((cat) => ({
          path: `/presence/daily-presence/${cat}/?division=1&date=${prevWeekday}`,
          sourceCategory: cat,
          allowPersonalHistoryTable: false,
          dateContext: prevWeekday,
        }));
      await runBatch(prevBatch);
    }
  }

  if (
    syncMode === 'HISTORY_CURRENT' ||
    syncMode === 'HISTORY_PREVIOUS' ||
    (syncMode === 'AUTO' && (allRows.length === 0 || hasMenu('history-evidence-presence')) && Date.now() < probeDeadlineMs)
  ) {
    const historyBatch: ProbeTarget[] = [];
    if (syncMode !== 'HISTORY_PREVIOUS' && (syncMode !== 'AUTO' || allRows.length === 0)) {
      historyBatch.push({
        path: `/presence/history-presence/?year=${effYear}&month=${effMonth}&division=1`,
        sourceCategory: categoriesToFetch[0],
        allowPersonalHistoryTable: true,
        dateContext: effectiveDate,
      });
      if (hasMenu('rekap-kehadiran')) {
        historyBatch.push({
          path: `/presence/rekap-kehadiran/?year=${effYear}&month=${effMonth}&division=1`,
          sourceCategory: categoriesToFetch[0],
          allowPersonalHistoryTable: true,
          dateContext: effectiveDate,
        });
      }
      if (hasMenu('monthly-presence-tpp')) {
        historyBatch.push({
          path: `/presence/monthly-presence-tpp/?year=${effYear}&month=${effMonth}&division=1`,
          sourceCategory: categoriesToFetch[0],
          allowPersonalHistoryTable: true,
          dateContext: effectiveDate,
        });
      }
    }
    if (
      syncMode === 'HISTORY_PREVIOUS' ||
      syncMode === 'HISTORY_CURRENT' ||
      syncMode === 'AUTO'
    ) {
      historyBatch.push({
        path: `/presence/history-evidence-presence/?year=${effYear}&month=${effMonth}&division=1`,
        sourceCategory: categoriesToFetch[0],
        allowPersonalHistoryTable: true,
        dateContext: effectiveDate,
      });
    }
    await runBatch(historyBatch);
  }

  if (allRows.length === 0 && state.sessionExpiredDetected) {
    operatorSessions.delete(sessionId);
    throw new Error('Sesi SIHAWA kedaluwarsa di server SIHAWA. Silakan login ulang.');
  }

  // Deduplicate & merge TK / evidence metadata across endpoints for identical (nip, nama, tanggal)
  const deduped = deduplicateAndEnrichRows(allRows);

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
  } else if (scopeState.current === 'PERSONAL_HISTORY') {
    notice = `Berhasil menarik ${deduped.length} catatan riwayat presensi pribadi milik ${session.displayName} dari SIHAWA.`;
  } else {
    notice = `Berhasil menarik ${deduped.length} baris presensi dari SIHAWA (tanggal acuan ${detectedDateLabel}).`;
  }

  return {
    fetchedAt: new Date().toISOString(),
    targetUrl: state.lastUrl,
    category,
    syncScope: scopeState.current,
    syncMode,
    rows: deduped,
    detectedDateLabel,
    availablePaths: Array.from(availablePathsSet),
    diagnostics,
    notice,
  };
}

export async function fetchSihawaOperatorMonthlyPresence(
  sessionId: string,
  category: 'PNS' | 'PPPK' | 'ALL',
  month: number,
  year: number
): Promise<SihawaDailySyncResult> {
  cleanupExpiredStores();
  const session = operatorSessions.get(sessionId);
  if (!session || Date.now() > session.expiresAt) {
    throw new Error('Sesi Operator SIHAWA telah berakhir. Silakan masuk ulang.');
  }

  const safeMonth = Math.min(12, Math.max(1, Math.trunc(month)));
  const safeYear = Math.min(2035, Math.max(2020, Math.trunc(year)));
  const todayIso = getWitaTodayIso();
  const workdays = getWorkdaysInMonthIso(safeYear, safeMonth, todayIso);
  const anchorIso =
    workdays[workdays.length - 1] ||
    `${safeYear}-${String(safeMonth).padStart(2, '0')}-01`;

  if (workdays.length === 0) {
    return {
      fetchedAt: new Date().toISOString(),
      targetUrl: `${SIHAWA_ORIGIN}/presence/monthly-presence-tpp/?year=${safeYear}&month=${safeMonth}&division=1`,
      category,
      syncScope: 'EMPTY',
      syncMode: 'MONTHLY_FULL',
      month: safeMonth,
      year: safeYear,
      workdaysTotal: 0,
      workdaysWithData: 0,
      uniqueEmployees: 0,
      rows: [],
      detectedDateLabel: anchorIso,
      availablePaths: session.availablePaths || [],
      diagnostics: [],
      notice: `Belum ada hari kerja berjalan pada periode ${String(safeMonth).padStart(2, '0')}/${safeYear} (tanggal sistem WITA: ${todayIso}).`,
    };
  }

  const categoriesToFetch: Array<'PNS' | 'PPPK'> =
    category === 'ALL' ? ['PNS', 'PPPK'] : [category];

  const availablePathsSet = await ensureSessionAvailablePaths(sessionId, session);
  const probeDeadlineMs = Date.now() + 52_000;
  const { probeSingleTarget, state } = createOperatorProber({
    session,
    availablePathsSet,
    effYear: safeYear,
    effMonth: safeMonth,
    probeDeadlineMs,
  });

  const allRows: SihawaParsedDailyRow[] = [];
  const diagnostics: SihawaEndpointDiagnostic[] = [];
  const scopeState: { current: 'DAILY_ALL_UNIT' | 'PERSONAL_HISTORY' | 'EMPTY' } = {
    current: 'EMPTY',
  };

  const collectOutcome = (outcome: ProbeOutcome | null) => {
    if (!outcome) return;
    diagnostics.push(outcome.diagnostic);
    if (outcome.rows.length > 0) {
      if (outcome.matchedScope === 'DAILY_ALL_UNIT') {
        scopeState.current = 'DAILY_ALL_UNIT';
      } else if (
        scopeState.current === 'EMPTY' &&
        outcome.matchedScope === 'PERSONAL_HISTORY'
      ) {
        scopeState.current = 'PERSONAL_HISTORY';
      }
      allRows.push(...outcome.rows);
    }
  };

  const hasMenu = (sub: string) =>
    availablePathsSet.size === 0 || Array.from(availablePathsSet).some((p) => p.includes(sub));

  const hasDailyCategory = (cat: 'PNS' | 'PPPK') =>
    availablePathsSet.size === 0 ||
    Array.from(availablePathsSet).some((p) => p.includes(`daily-presence/${cat}`)) ||
    !Array.from(availablePathsSet).some((p) => p.includes('daily-presence/'));

  // Phase 1: Probe dedicated monthly / matrix / rekap / evidence endpoints first
  const monthlyTargets: ProbeTarget[] = [];
  if (hasMenu('monthly-presence-tpp')) {
    monthlyTargets.push({
      path: `/presence/monthly-presence-tpp/?year=${safeYear}&month=${safeMonth}&division=1`,
      sourceCategory: categoriesToFetch[0],
      allowPersonalHistoryTable: true,
      dateContext: anchorIso,
    });
  }
  if (hasMenu('rekap-kehadiran')) {
    monthlyTargets.push({
      path: `/presence/rekap-kehadiran/?year=${safeYear}&month=${safeMonth}&division=1`,
      sourceCategory: categoriesToFetch[0],
      allowPersonalHistoryTable: true,
      dateContext: anchorIso,
    });
  }
  if (hasMenu('history-presence')) {
    monthlyTargets.push({
      path: `/presence/history-presence/?year=${safeYear}&month=${safeMonth}&division=1`,
      sourceCategory: categoriesToFetch[0],
      allowPersonalHistoryTable: true,
      dateContext: anchorIso,
    });
  }
  if (hasMenu('history-evidence-presence')) {
    monthlyTargets.push({
      path: `/presence/history-evidence-presence/?year=${safeYear}&month=${safeMonth}&division=1`,
      sourceCategory: categoriesToFetch[0],
      allowPersonalHistoryTable: true,
      dateContext: anchorIso,
    });
  }
  if (hasMenu('monitoring-daily-presence')) {
    monthlyTargets.push({
      path: `/presence/monitoring-daily-presence/?year=${safeYear}&month=${safeMonth}&division=1`,
      sourceCategory: categoriesToFetch[0],
      allowPersonalHistoryTable: true,
      dateContext: anchorIso,
    });
  }

  const phase1Outcomes = await Promise.all(monthlyTargets.map((t) => probeSingleTarget(t)));
  for (const o of phase1Outcomes) collectOutcome(o);

  const distinctTimedDaysFromPhase1 = new Set(
    allRows.filter((r) => r.inTime || r.outTime).map((r) => r.tanggal)
  );
  const distinctEmpsFromPhase1 = new Set(
    allRows.map((r) => r.nip || r.nama).filter(Boolean)
  );

  // Phase 2: Sweep all working days in the month if Phase 1 did not already yield multi-day clock-in/out logs across multiple employees
  const needWorkdaySweep =
    distinctTimedDaysFromPhase1.size < Math.min(workdays.length, 3) ||
    distinctEmpsFromPhase1.size <= 1;

  if (needWorkdaySweep && Date.now() < probeDeadlineMs) {
    const dailyTasks: ProbeTarget[] = [];
    const descendingDays = [...workdays].reverse();

    for (const dayIso of descendingDays) {
      if (hasMenu('daily-presence')) {
        for (const cat of categoriesToFetch) {
          if (hasDailyCategory(cat)) {
            dailyTasks.push({
              path: `/presence/daily-presence/${cat}/?division=1&date=${dayIso}`,
              sourceCategory: cat,
              allowPersonalHistoryTable: false,
              dateContext: dayIso,
            });
          }
        }
      }
      if (hasMenu('monitoring-daily-presence')) {
        dailyTasks.push({
          path: `/presence/monitoring-daily-presence/?division=1&date=${dayIso}`,
          sourceCategory: categoriesToFetch[0],
          allowPersonalHistoryTable: true,
          dateContext: dayIso,
        });
      }
    }

    const CONCURRENCY = 5;
    let cursor = 0;
    const worker = async () => {
      while (cursor < dailyTasks.length && Date.now() < probeDeadlineMs) {
        const idx = cursor;
        cursor += 1;
        const task = dailyTasks[idx];
        if (!task) break;
        if (state.dailyRouteRestricted && task.path.includes('/presence/daily-presence/')) {
          continue;
        }
        const outcome = await probeSingleTarget(task);
        collectOutcome(outcome);
      }
    };
    await Promise.all(
      Array.from({ length: Math.min(CONCURRENCY, dailyTasks.length) }, () => worker())
    );
  }

  // Fallback Phase 3: If still 0 rows, also pull reduce-presence summary for the month
  if (allRows.length === 0 && hasMenu('reduce-presence') && Date.now() < probeDeadlineMs) {
    const reduceTargets: ProbeTarget[] = categoriesToFetch.map((cat) => ({
      path: `/presence/reduce-presence/${cat}/?month=${safeMonth}&year=${safeYear}`,
      sourceCategory: cat,
      allowPersonalHistoryTable: true,
      dateContext: anchorIso,
    }));
    const reduceOutcomes = await Promise.all(reduceTargets.map((t) => probeSingleTarget(t)));
    for (const o of reduceOutcomes) collectOutcome(o);
  }

  if (allRows.length === 0 && state.sessionExpiredDetected) {
    operatorSessions.delete(sessionId);
    throw new Error('Sesi SIHAWA kedaluwarsa di server SIHAWA. Silakan login ulang.');
  }

  const deduped = deduplicateAndEnrichRows(allRows);

  deduped.sort((a, b) => {
    const nameCmp = a.nama.localeCompare(b.nama, 'id');
    if (nameCmp !== 0) return nameCmp;
    return a.tanggal.localeCompare(b.tanggal);
  });

  const workdaysWithData = new Set(deduped.map((r) => r.tanggal).filter(Boolean)).size;
  const uniqueEmployees = new Set(
    deduped.map((r) => (r.nip || r.nama).trim().toUpperCase()).filter(Boolean)
  ).size;

  let notice: string;
  if (deduped.length === 0) {
    notice = `Belum ada baris presensi yang terbaca dari SIHAWA untuk periode ${String(safeMonth).padStart(2, '0')}/${safeYear} (${workdays.length} hari kerja diperiksa). Periksa rincian respons endpoint di bawah.`;
  } else {
    notice = `Berhasil menarik ${deduped.length} catatan presensi 1 bulan (${uniqueEmployees} pegawai, ${workdaysWithData} dari ${workdays.length} hari kerja) untuk periode ${String(safeMonth).padStart(2, '0')}/${safeYear}.`;
  }

  return {
    fetchedAt: new Date().toISOString(),
    targetUrl: state.lastUrl,
    category,
    syncScope: scopeState.current,
    syncMode: 'MONTHLY_FULL',
    month: safeMonth,
    year: safeYear,
    workdaysTotal: workdays.length,
    workdaysWithData,
    uniqueEmployees,
    rows: deduped,
    detectedDateLabel: `${safeYear}-${String(safeMonth).padStart(2, '0')}`,
    availablePaths: Array.from(availablePathsSet),
    diagnostics: diagnostics.slice(0, 35),
    notice,
  };
}

export function logoutSihawaOperator(sessionId: string): void {
  operatorSessions.delete(sessionId);
}
