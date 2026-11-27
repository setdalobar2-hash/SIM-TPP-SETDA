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

// Scoped HTTPS agent strictly for sihawa.lombokbaratkab.go.id (government nginx omits intermediate CA)
const sihawaHttpsAgent = new https.Agent({
  keepAlive: true,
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

  const execRequest = (currentPath: string, redirectsLeft: number): Promise<HttpRawResponse> =>
    new Promise((resolve, reject) => {
      const reqHeaders: Record<string, string> = {
        'User-Agent': 'SIP-TPP-Setda-LombokBarat/1.0',
        Accept: 'text/html,application/xhtml+xml,application/json,image/*,*/*;q=0.8',
        'Accept-Language': 'id-ID,id;q=0.9,en;q=0.8',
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
          path: currentPath,
          method,
          agent: sihawaHttpsAgent,
          headers: reqHeaders,
          timeout: REQUEST_TIMEOUT_MS,
        },
        (res) => {
          const chunks: Buffer[] = [];
          res.on('data', (chunk) => chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)));
          res.on('end', () => {
            const setCookies = res.headers['set-cookie'];
            if (options?.cookies && setCookies) {
              mergeCookies(options.cookies, setCookies);
            }
            const status = res.statusCode || 0;
            const locHeader = res.headers.location;
            if (
              redirectsLeft > 0 &&
              [301, 302, 303, 307, 308].includes(status) &&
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
                requestSihawaPath(nextPath, {
                  method: 'GET',
                  cookies: options?.cookies,
                  maxRedirects: redirectsLeft - 1,
                })
                  .then(resolve)
                  .catch(reject);
                return;
              }
            }
            resolve({
              statusCode: status,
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
      req.on('error', (err) => reject(err));
      if (options?.body && method === 'POST') {
        req.write(options.body);
      }
      req.end();
    });

  return execRequest(pathWithQuery, maxRedirects);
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
  challengeStore.delete(params.challengeId);

  const formBody = new URLSearchParams({
    csrfmiddlewaretoken: challenge.csrfToken,
    username: params.username.trim(),
    password: params.password,
    captcha_0: challenge.captchaKey,
    captcha_1: params.captchaText.trim(),
  }).toString();

  const cookies = new Map(challenge.cookies);
  const res = await requestSihawaPath('/login/', {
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
  januari: 1, jan: 1,
  februari: 2, feb: 2,
  maret: 3, mar: 3,
  april: 4, apr: 4,
  mei: 5, may: 5,
  juni: 6, jun: 6,
  juli: 7, jul: 7,
  agustus: 8, agu: 8, aug: 8,
  september: 9, sep: 9,
  oktober: 10, okt: 10, oct: 10,
  november: 11, nov: 11,
  desember: 12, des: 12, dec: 12,
};

function parseFlexibleDateCell(
  rawText: string,
  fallbackIsoDate: string
): { isoDate: string; day: number } | null {
  const txt = rawText.trim();
  if (!txt) return null;

  const isoMatch = txt.match(/\b(\d{4})-(\d{2})-(\d{2})\b/);
  if (isoMatch) {
    return {
      isoDate: `${isoMatch[1]}-${isoMatch[2]}-${isoMatch[3]}`,
      day: Number(isoMatch[3]),
    };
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
  const dmShort = txt.match(/\b(\d{1,2})\/(\d{1,2})\b/);
  if (dmShort) {
    const d = Number(dmShort[1]);
    const m = Number(dmShort[2]);
    const y = Number(fallbackParts[0]) || new Date().getFullYear();
    if (d >= 1 && d <= 31 && m >= 1 && m <= 12) {
      return {
        isoDate: `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`,
        day: d,
      };
    }
  }

  return null;
}

function extractDetectedAjaxPaths(html: string): string[] {
  const candidates = new Set<string>();
  const patterns = [
    /(?:ajax|url)\s*:\s*['"](\/[^'"]+)['"]/gi,
    /hx-(?:get|post)\s*=\s*['"](\/[^'"]+)['"]/gi,
    /fetch\(\s*['"](\/[^'"]*(?:presence|monitoring|history|daily|reduce|employee)[^'"]*)['"]/gi,
    /\$\.(?:get|post|ajax)\(\s*['"](\/[^'"]*(?:presence|monitoring|history|daily|reduce|employee)[^'"]*)['"]/gi,
  ];
  for (const regex of patterns) {
    let m: RegExpExecArray | null;
    while ((m = regex.exec(html)) !== null) {
      const p = m[1].trim();
      if (
        p.startsWith('/') &&
        !p.startsWith('/static/') &&
        !p.startsWith('/captcha/') &&
        !p.includes('/login')
      ) {
        candidates.add(p);
      }
    }
  }
  return Array.from(candidates);
}

function extractAvailablePresenceLinks(html: string): string[] {
  const links = new Set<string>();
  const matches = [...html.matchAll(/href="(\/(?:presence|employee)[^"]*)"/gi)];
  for (const m of matches) {
    if (m[1]) links.add(m[1]);
  }
  return Array.from(links);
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
    if (tbl.includes('id="table-division-presence"') || (tbl.includes('Peran') && tbl.includes('User aktif'))) {
      continue;
    }

    const theadMatch = tbl.match(/<thead[^>]*>([\s\S]*?)<\/thead>/i);
    let headers: string[] = [];
    if (theadMatch) {
      headers = [...theadMatch[1].matchAll(/<th[^>]*>([\s\S]*?)<\/th>/gi)].map((h) =>
        stripTags(h[1]).toLowerCase()
      );
    } else {
      const firstTr = tbl.match(/<tr[^>]*>([\s\S]*?)<\/tr>/i);
      if (firstTr && /<th/i.test(firstTr[1])) {
        headers = [...firstTr[1].matchAll(/<th[^>]*>([\s\S]*?)<\/th>/gi)].map((h) =>
          stripTags(h[1]).toLowerCase()
        );
      }
    }

    if (headers.length > 0 && headersSample.length === 0) {
      headersSample.push(...headers.slice(0, 8));
    }

    const tbodyMatch = tbl.match(/<tbody[^>]*>([\s\S]*?)<\/tbody>/i);
    const bodyHtml = tbodyMatch ? tbodyMatch[1] : tbl;
    const trs = [...bodyHtml.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi)];
    if (trs.length === 0) continue;

    const hasNameOrNipHeader = headers.some(
      (h) => h.includes('nama') || h.includes('pegawai') || h.includes('nip')
    );
    const hasPersonalPresenceHeader = headers.some(
      (h) =>
        h.includes('tanggal') ||
        h.includes('tgl') ||
        h.includes('hari') ||
        h.includes('datang') ||
        h.includes('masuk') ||
        h.includes('pulang') ||
        h.includes('presensi') ||
        h.includes('check')
    );

    const idxNip = headers.findIndex((h) => h.includes('nip'));
    const idxNama = headers.findIndex((h) => h.includes('nama') || h.includes('pegawai'));
    const idxUnit = headers.findIndex(
      (h) => h.includes('unit') || h.includes('bagian') || h.includes('divisi') || h.includes('opd')
    );
    const idxTanggal = headers.findIndex(
      (h) => h.includes('tanggal') || h.includes('tgl') || h === 'date'
    );
    const idxIn = headers.findIndex(
      (h) =>
        h.includes('datang') ||
        h.includes('masuk') ||
        h.includes('check in') ||
        h === 'in' ||
        h.includes('jam in')
    );
    const idxOut = headers.findIndex(
      (h) =>
        h.includes('pulang') ||
        h.includes('keluar') ||
        h.includes('check out') ||
        h === 'out' ||
        h.includes('jam out')
    );
    const idxStatus = headers.findIndex(
      (h) => h.includes('status') || h.includes('ket') || h.includes('catatan')
    );

    for (const tr of trs) {
      const tds = [...tr[1].matchAll(/<td[^>]*>([\s\S]*?)<\/td>/gi)].map((td) =>
        stripTags(td[1])
      );
      if (tds.length < 2) continue;
      const joined = tds.join(' ');
      if (/tidak ada data|no matching records|data kosong|empty/i.test(joined)) continue;

      const nipMatch = joined.match(/\b(\d{18})\b/);
      const nipFromCell =
        idxNip >= 0 && tds[idxNip] ? tds[idxNip].replace(/\D/g, '') : '';
      const rowNip = nipFromCell.length >= 8 ? nipFromCell : nipMatch ? nipMatch[1] : '';
      const rowNama =
        idxNama >= 0 && tds[idxNama]
          ? tds[idxNama].replace(/\d{18}/g, '').replace(/NIP\s*:?\s*/gi, '').trim()
          : '';

      const timeTokens = joined.match(/\b([01]\d|2[0-3]):[0-5]\d\b/g) || [];
      const inTime =
        idxIn >= 0 && tds[idxIn]
          ? (tds[idxIn].match(/\b([01]\d|2[0-3]):[0-5]\d\b/) || [''])[0]
          : timeTokens[0] || '';
      const outTime =
        idxOut >= 0 && tds[idxOut]
          ? (tds[idxOut].match(/\b([01]\d|2[0-3]):[0-5]\d\b/) || [''])[0]
          : timeTokens[1] || '';

      let dateParsed: { isoDate: string; day: number } | null = null;
      if (idxTanggal >= 0 && tds[idxTanggal]) {
        dateParsed = parseFlexibleDateCell(tds[idxTanggal], detectedDateLabel);
      }
      if (!dateParsed) {
        for (const cell of tds) {
          const cand = parseFlexibleDateCell(cell, detectedDateLabel);
          if (cand) {
            dateParsed = cand;
            break;
          }
        }
      }

      // Case 1: Multi-employee row (has NIP or employee name)
      if (hasNameOrNipHeader || rowNip.length === 18 || rowNama.length >= 3) {
        if (!rowNama && !rowNip) continue;
        matchedScope = matchedScope || 'DAILY_ALL_UNIT';
        rows.push({
          nip: rowNip,
          nama: rowNama || options.sessionDisplayName,
          unit: idxUnit >= 0 ? tds[idxUnit] || '' : '',
          tanggal: dateParsed?.isoDate || detectedDateLabel,
          day: dateParsed?.day || fallbackDay,
          inTime,
          outTime,
          statusText: idxStatus >= 0 ? tds[idxStatus] || '' : '',
          sourceCategory: options.sourceCategory,
        });
        continue;
      }

      // Case 2: Personal history table row (no Nama/NIP column, has date + time/status)
      if (
        options.allowPersonalHistoryTable &&
        (hasPersonalPresenceHeader || (dateParsed !== null && (timeTokens.length > 0 || tds.length >= 3)))
      ) {
        if (!dateParsed) continue;
        // Skip summary 7-day table on dashboard ("Saturday | 21/11 | 96 | 74,4%")
        if (headers.includes('%') || headers.includes('hadir') && headers.length === 4) {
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
          statusText: idxStatus >= 0 ? tds[idxStatus] || '' : tds[tds.length - 1] || '',
          sourceCategory: options.sourceCategory,
        });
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
        : [];

  const fallbackDay = Number(options.fallbackIsoDate.split('-')[2]) || new Date().getDate();

  for (const item of list) {
    if (Array.isArray(item)) {
      const cells = item.map((c) => stripTags(String(c ?? '')));
      const joined = cells.join(' ');
      const nipMatch = joined.match(/\b(\d{18})\b/);
      const timeTokens = joined.match(/\b([01]\d|2[0-3]):[0-5]\d\b/g) || [];
      let dateParsed: { isoDate: string; day: number } | null = null;
      for (const c of cells) {
        dateParsed = parseFlexibleDateCell(c, options.fallbackIsoDate);
        if (dateParsed) break;
      }
      const textName = cells.find(
        (c) =>
          c.length >= 4 &&
          !/^\d+$/.test(c) &&
          !/^\d{2}:\d{2}/.test(c) &&
          !/^\d{2}[/-]\d{2}/.test(c)
      );
      if (nipMatch || textName || dateParsed) {
        rows.push({
          nip: nipMatch ? nipMatch[1] : /^\d{8,18}$/.test(options.sessionUsername) ? options.sessionUsername : '',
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
      const strVal = (keys: string[]) => {
        for (const k of keys) {
          if (obj[k] !== undefined && obj[k] !== null) {
            return stripTags(String(obj[k]));
          }
        }
        return '';
      };
      const nip = strVal(['nip', 'employee_nip', 'nik', 'username']).replace(/\D/g, '');
      const nama = strVal(['nama', 'name', 'employee_name', 'full_name', 'pegawai']);
      const unit = strVal(['unit', 'division', 'bagian', 'division_name']);
      const rawDate = strVal(['tanggal', 'date', 'presence_date', 'created_at']);
      const dateParsed = parseFlexibleDateCell(rawDate, options.fallbackIsoDate);
      const inTimeRaw = strVal(['jam_datang', 'in_time', 'check_in', 'time_in', 'datang', 'masuk']);
      const outTimeRaw = strVal(['jam_pulang', 'out_time', 'check_out', 'time_out', 'pulang', 'keluar']);
      const inTime = (inTimeRaw.match(/\b([01]\d|2[0-3]):[0-5]\d\b/) || [''])[0];
      const outTime = (outTimeRaw.match(/\b([01]\d|2[0-3]):[0-5]\d\b/) || [''])[0];
      const statusText = strVal(['status', 'keterangan', 'state', 'status_text']);

      if (nip || nama || dateParsed) {
        rows.push({
          nip: nip || (/^\d{8,18}$/.test(options.sessionUsername) ? options.sessionUsername : ''),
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

  const today = new Date();
  const effectiveDate =
    dateIso && /^\d{4}-\d{2}-\d{2}$/.test(dateIso) ? dateIso : today.toISOString().slice(0, 10);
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
    if (dashHtml.includes('action="/login/"') && dashHtml.includes('name="captcha_0"')) {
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
  }

  const targets: ProbeTarget[] = [];
  const addDailyTargets = () => {
    for (const cat of categoriesToFetch) {
      const qs = new URLSearchParams({ division: '1', date: effectiveDate });
      targets.push({
        path: `/presence/daily-presence/${cat}/?${qs.toString()}`,
        sourceCategory: cat,
        allowPersonalHistoryTable: false,
      });
      targets.push({
        path: `/presence/daily-presence/${cat}/`,
        sourceCategory: cat,
        allowPersonalHistoryTable: false,
      });
    }
    targets.push({
      path: `/presence/monitoring-daily-presence/?division=1&date=${effectiveDate}`,
      sourceCategory: categoriesToFetch[0],
      allowPersonalHistoryTable: true,
    });
    targets.push({
      path: '/presence/monitoring-daily-presence/',
      sourceCategory: categoriesToFetch[0],
      allowPersonalHistoryTable: true,
    });
  };

  const addHistoryTargets = (which: 'CURRENT' | 'PREVIOUS' | 'BOTH') => {
    if (which === 'CURRENT' || which === 'BOTH') {
      targets.push({
        path: '/presence/history-presence/',
        sourceCategory: categoriesToFetch[0],
        allowPersonalHistoryTable: true,
      });
    }
    if (which === 'PREVIOUS' || which === 'BOTH') {
      targets.push({
        path: '/presence/history-evidence-presence/',
        sourceCategory: categoriesToFetch[0],
        allowPersonalHistoryTable: true,
      });
    }
  };

  if (syncMode === 'DAILY_UNIT') {
    addDailyTargets();
  } else if (syncMode === 'HISTORY_CURRENT') {
    addHistoryTargets('CURRENT');
  } else if (syncMode === 'HISTORY_PREVIOUS') {
    addHistoryTargets('PREVIOUS');
  } else {
    // AUTO: try daily unit endpoints first; if empty, also probe monitoring + personal monthly history
    addDailyTargets();
    addHistoryTargets('BOTH');
  }

  const allRows: SihawaParsedDailyRow[] = [];
  const diagnostics: SihawaEndpointDiagnostic[] = [];
  let detectedDateLabel = effectiveDate;
  let lastUrl = `${SIHAWA_ORIGIN}/presence/daily-presence/PNS/`;
  let finalScope: 'DAILY_ALL_UNIT' | 'PERSONAL_HISTORY' | 'EMPTY' = 'EMPTY';
  const visitedPaths = new Set<string>();

  for (const target of targets) {
    if (visitedPaths.has(target.path)) continue;
    visitedPaths.add(target.path);

    // If AUTO already retrieved bulk daily rows, don't mix personal history rows on top
    if (syncMode === 'AUTO' && finalScope === 'DAILY_ALL_UNIT' && target.path.includes('history-')) {
      continue;
    }

    lastUrl = `${SIHAWA_ORIGIN}${target.path}`;
    const res = await requestSihawaPath(target.path, {
      cookies: session.cookies,
      maxRedirects: 2,
    });

    const html = res.body.toString('utf8');
    if (html.includes('action="/login/"') && html.includes('name="captcha_0"')) {
      operatorSessions.delete(sessionId);
      throw new Error('Sesi SIHAWA kedaluwarsa di server SIHAWA. Silakan login ulang.');
    }

    for (const p of extractAvailablePresenceLinks(html)) {
      availablePathsSet.add(p);
    }

    const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
    const pageTitle = titleMatch ? stripTags(titleMatch[1]) : '';
    const detectedAjaxUrls = extractDetectedAjaxPaths(html);

    let parsed = parseTableRowsGeneric(html, {
      sourceCategory: target.sourceCategory,
      fallbackIsoDate: effectiveDate,
      sessionUsername: session.username,
      sessionDisplayName: session.displayName,
      allowPersonalHistoryTable: target.allowPersonalHistoryTable,
    });

    // If the page uses DataTables AJAX or HTMX and static HTML yielded 0 rows, fetch the AJAX endpoints
    if (parsed.rows.length === 0 && detectedAjaxUrls.length > 0) {
      for (const ajaxUrl of detectedAjaxUrls.slice(0, 3)) {
        const sep = ajaxUrl.includes('?') ? '&' : '?';
        const candidateAjaxPaths = [
          ajaxUrl,
          `${ajaxUrl}${sep}draw=1&start=0&length=500&division=1&date=${effectiveDate}`,
        ];
        for (const aPath of candidateAjaxPaths) {
          try {
            const ajaxRes = await requestSihawaPath(aPath, {
              cookies: session.cookies,
              headers: {
                'X-Requested-With': 'XMLHttpRequest',
                Accept: 'application/json, text/html, */*',
              },
              maxRedirects: 1,
            });
            const ajaxBody = ajaxRes.body.toString('utf8').trim();
            if (ajaxBody.startsWith('{') || ajaxBody.startsWith('[')) {
              const jsonRows = parseJsonPresencePayload(ajaxBody, {
                sourceCategory: target.sourceCategory,
                fallbackIsoDate: effectiveDate,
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
                fallbackIsoDate: effectiveDate,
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

      // If we already got data for single category or history, avoid duplicating identical history table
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
        'Belum ada baris presensi yang terbaca pada tanggal/filter tersebut di SIHAWA. Periksa panel rincian respons di bawah atau coba ganti ke mode Riwayat Bulan Ini / tanggal hari kerja.';
    }
  } else if (finalScope === 'PERSONAL_HISTORY') {
    notice = `Berhasil menarik ${deduped.length} catatan riwayat presensi pribadi milik ${session.displayName} dari SIHAWA.`;
  } else {
    notice = `Berhasil menarik ${deduped.length} baris presensi harian unit dari SIHAWA.`;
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
