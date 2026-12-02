import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  ResponsiveContainer,
} from 'recharts';
import {
  RefreshCw,
  ExternalLink,
  Search,
  Globe,
  ShieldCheck,
  AlertTriangle,
  CheckCircle2,
  Calculator,
  Lock,
  LogOut,
  Download,
  Users,
  Clock,
  CalendarDays,
} from 'lucide-react';
import { ActiveTab, PeriodReport } from '../types/tpp';
import type {
  SihawaDailySyncResult,
  SihawaDashboardPayload,
  SihawaOperatorChallenge,
  SihawaOperatorSessionInfo,
  SihawaSyncMode,
} from '../types/sihawa';
import {
  fetchSihawaChallengeApi,
  fetchSihawaDailyApi,
  fetchSihawaDashboardApi,
  fetchSihawaMonthlyApi,
  loginSihawaOperatorApi,
  logoutSihawaOperatorApi,
} from '../services/sihawaApi';

const MONTH_NAMES = [
  'Januari',
  'Februari',
  'Maret',
  'April',
  'Mei',
  'Juni',
  'Juli',
  'Agustus',
  'September',
  'Oktober',
  'November',
  'Desember',
] as const;

interface SihawaIntegrationViewProps {
  period: PeriodReport;
  onNavigate: (tab: ActiveTab) => void;
  onBulkImportLogs: (
    parsed: Array<{ nip: string; day: number; inTime: string; outTime: string }>,
    targetPeriod?: { bulan: number; tahun: number },
    alsoSyncPenalties?: boolean,
    tkOverrides?: Array<{ nip: string; tkCount: number }>
  ) => void;
}

const DEFAULT_SIHAWA_URL = 'https://sihawa.lombokbaratkab.go.id/dashboard/?division=1&tpp=1';

function normalizeNameForMatch(val: string): string {
  return val
    .toUpperCase()
    .replace(/[.,]/g, ' ')
    .replace(/\b(S\.?ADM|S\.?SOS|S\.?H|S\.?E|S\.?IP|S\.?KOM|M\.?SI|M\.?M|M\.?H|A\.?MD)\b/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function getWitaTodayIso(): string {
  return new Date(Date.now() + 8 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

function getPreviousWeekdayIso(dateIso: string): string {
  const base = /^\d{4}-\d{2}-\d{2}$/.test(dateIso)
    ? new Date(`${dateIso}T12:00:00Z`)
    : new Date(`${getWitaTodayIso()}T12:00:00Z`);
  for (let i = 0; i < 7; i += 1) {
    base.setUTCDate(base.getUTCDate() - 1);
    const day = base.getUTCDay();
    if (day !== 0 && day !== 6) {
      return base.toISOString().slice(0, 10);
    }
  }
  return base.toISOString().slice(0, 10);
}

function getDefaultWorkdayWitaIso(): string {
  const today = getWitaTodayIso();
  const day = new Date(`${today}T12:00:00Z`).getUTCDay();
  return day === 0 || day === 6 ? getPreviousWeekdayIso(today) : today;
}

export const SihawaIntegrationView: React.FC<SihawaIntegrationViewProps> = ({
  period,
  onNavigate,
  onBulkImportLogs,
}) => {
  const [division, setDivision] = useState<string>('1');
  const [tppFilter, setTppFilter] = useState<'' | '0' | '1'>('1');
  const [data, setData] = useState<SihawaDashboardPayload | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [unitSearch, setUnitSearch] = useState<string>('');

  // Operator SIHAWA Captcha Bridge state (strictly in-memory)
  const [challenge, setChallenge] = useState<SihawaOperatorChallenge | null>(null);
  const [challengeLoading, setChallengeLoading] = useState<boolean>(false);
  const [opUsername, setOpUsername] = useState<string>('');
  const [opPassword, setOpPassword] = useState<string>('');
  const [opCaptcha, setOpCaptcha] = useState<string>('');
  const [opLoggingIn, setOpLoggingIn] = useState<boolean>(false);
  const [opError, setOpError] = useState<string | null>(null);
  const [opSession, setOpSession] = useState<SihawaOperatorSessionInfo | null>(null);

  const [syncCategory, setSyncCategory] = useState<'ALL' | 'PNS' | 'PPPK'>('ALL');
  const [syncScopeTab, setSyncScopeTab] = useState<'MONTHLY' | 'DAILY'>('MONTHLY');
  const [syncMode, setSyncMode] = useState<SihawaSyncMode>('AUTO');
  const [syncDate, setSyncDate] = useState<string>(() => getDefaultWorkdayWitaIso());
  const [syncMonth, setSyncMonth] = useState<number>(() => period.bulan);
  const [syncYear, setSyncYear] = useState<number>(() => period.tahun);
  const [syncSearch, setSyncSearch] = useState<string>('');
  const [onlyTkFilter, setOnlyTkFilter] = useState<boolean>(false);
  const [previewLayout, setPreviewLayout] = useState<'SUMMARY' | 'DAILY_LOG'>('SUMMARY');
  const [syncLoading, setSyncLoading] = useState<boolean>(false);
  const [syncResult, setSyncResult] = useState<SihawaDailySyncResult | null>(null);
  const [syncNotice, setSyncNotice] = useState<string | null>(null);

  useEffect(() => {
    setSyncMonth(period.bulan);
    setSyncYear(period.tahun);
  }, [period.bulan, period.tahun]);

  const fetchDashboard = useCallback(
    async (divParam: string, tppParam: '' | '0' | '1', forceRefresh = false) => {
      setLoading(true);
      setError(null);
      try {
        const payload = await fetchSihawaDashboardApi(divParam, tppParam, forceRefresh);
        setData(payload);
      } catch (err) {
        setError(
          err instanceof Error
            ? err.message
            : 'Tidak dapat terhubung ke portal SIHAWA Lombok Barat.'
        );
      } finally {
        setLoading(false);
      }
    },
    []
  );

  useEffect(() => {
    void fetchDashboard(division, tppFilter, false);
  }, [division, tppFilter, fetchDashboard]);

  const loadOperatorChallenge = async (preserveError = false) => {
    setChallengeLoading(true);
    if (!preserveError) {
      setOpError(null);
    }
    try {
      const challengePayload = await fetchSihawaChallengeApi();
      setChallenge(challengePayload);
      setOpCaptcha('');
    } catch (err) {
      setOpError(
        err instanceof Error ? err.message : 'Gagal memuat captcha dari portal SIHAWA.'
      );
    } finally {
      setChallengeLoading(false);
    }
  };

  const handleOperatorLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!challenge) {
      await loadOperatorChallenge();
      return;
    }
    setOpLoggingIn(true);
    setOpError(null);
    setSyncNotice(null);
    try {
      const sessionInfo = await loginSihawaOperatorApi({
        challengeId: challenge.challengeId,
        username: opUsername,
        password: opPassword,
        captchaText: opCaptcha,
      });
      setOpSession(sessionInfo);
      setOpPassword('');
      setOpCaptcha('');
      setChallenge(null);
    } catch (err) {
      setOpError(err instanceof Error ? err.message : 'Login Operator SIHAWA gagal.');
      void loadOperatorChallenge(true);
    } finally {
      setOpLoggingIn(false);
    }
  };

  const handleFetchDailyPresence = async (
    overrideMode?: SihawaSyncMode,
    overrideDate?: string
  ) => {
    if (!opSession) return;
    const targetMode = overrideMode ?? syncMode;
    const targetDate = overrideDate ?? syncDate;
    if (overrideMode && overrideMode !== syncMode) {
      setSyncMode(overrideMode);
    }
    if (overrideDate && overrideDate !== syncDate) {
      setSyncDate(overrideDate);
    }
    setSyncScopeTab('DAILY');
    setSyncLoading(true);
    setOpError(null);
    setSyncNotice(null);
    try {
      const result = await fetchSihawaDailyApi({
        sessionId: opSession.sessionId,
        category: syncCategory,
        dateIso: targetDate,
        syncMode: targetMode,
      });
      setSyncResult(result);
    } catch (err) {
      setOpError(
        err instanceof Error ? err.message : 'Gagal mengambil data presensi harian SIHAWA.'
      );
    } finally {
      setSyncLoading(false);
    }
  };

  const handleFetchMonthlyPresence = async (
    overrideMonth?: number,
    overrideYear?: number
  ) => {
    if (!opSession) return;
    const targetMonth = overrideMonth ?? syncMonth;
    const targetYear = overrideYear ?? syncYear;
    if (overrideMonth !== undefined) setSyncMonth(overrideMonth);
    if (overrideYear !== undefined) setSyncYear(overrideYear);
    setSyncScopeTab('MONTHLY');
    setSyncLoading(true);
    setOpError(null);
    setSyncNotice(null);
    try {
      const result = await fetchSihawaMonthlyApi({
        sessionId: opSession.sessionId,
        category: syncCategory,
        month: targetMonth,
        year: targetYear,
      });
      setSyncResult(result);
      setPreviewLayout('SUMMARY');
    } catch (err) {
      setOpError(
        err instanceof Error ? err.message : 'Gagal menarik data presensi 1 bulan SIHAWA.'
      );
    } finally {
      setSyncLoading(false);
    }
  };

  const handleOperatorLogout = async () => {
    if (opSession) {
      await logoutSihawaOperatorApi(opSession.sessionId);
    }
    setOpSession(null);
    setSyncResult(null);
    setSyncNotice(null);
  };

  const matchedEmployeeMap = useMemo(() => {
    const byNip = new Map<string, (typeof period.employees)[number]>();
    const byName = new Map<string, (typeof period.employees)[number]>();
    for (const emp of period.employees) {
      byNip.set(emp.nip.replace(/\D/g, ''), emp);
      byName.set(normalizeNameForMatch(emp.nama), emp);
    }
    return { byNip, byName };
  }, [period.employees]);

  const isRowTkIndicator = useCallback((r: SihawaDailySyncResult['rows'][number]): boolean => {
    if (r.absenceStatus && ['CUTI', 'SAKIT', 'IZIN', 'DL', 'TB', 'LIBUR'].includes(r.absenceStatus)) {
      return false;
    }
    if (r.absenceStatus === 'TK') return true;
    if (typeof r.tkCount === 'number' && r.tkCount > 0) return true;
    const text = `${r.statusText || ''} ${r.evidenceStatus || ''}`;
    return /\b(tk|alpa|alpha|tanpa keterangan|tidak hadir|mangkir|belum presensi|tanpa bukti|ditolak)\b/i.test(
      text
    );
  }, []);

  const { matchedDailyLogs, matchedTkOverrides } = useMemo(() => {
    if (!syncResult) {
      return {
        matchedDailyLogs: [] as Array<{
          nip: string;
          nama: string;
          tanggal: string;
          day: number;
          inTime: string;
          outTime: string;
          matchedEmpName: string;
        }>,
        matchedTkOverrides: [] as Array<{
          nip: string;
          tkCount: number;
          tanggal: string;
        }>,
      };
    }

    const output: Array<{
      nip: string;
      nama: string;
      tanggal: string;
      day: number;
      inTime: string;
      outTime: string;
      matchedEmpName: string;
    }> = [];
    const tkOverrideMap = new Map<string, { nip: string; tkCount: number; tanggal: string }>();

    const excusedSet = new Set(['CUTI', 'SAKIT', 'IZIN', 'DL', 'TB']);

    for (const row of syncResult.rows) {
      const cleanNip = row.nip.replace(/\D/g, '');
      const emp =
        (cleanNip ? matchedEmployeeMap.byNip.get(cleanNip) : undefined) ||
        matchedEmployeeMap.byName.get(normalizeNameForMatch(row.nama)) ||
        (opSession
          ? matchedEmployeeMap.byName.get(normalizeNameForMatch(opSession.displayName))
          : undefined);

      if (!emp) continue;
      const empNipClean = emp.nip.replace(/\s+/g, '');
      const tanggalEff = row.tanggal || syncResult.detectedDateLabel || syncDate;

      if (typeof row.tkCount === 'number' && row.tkCount > 0) {
        const key = `${empNipClean}|${tanggalEff.slice(0, 7)}`;
        const prev = tkOverrideMap.get(key);
        if (!prev || row.tkCount > prev.tkCount) {
          tkOverrideMap.set(key, {
            nip: empNipClean,
            tkCount: row.tkCount,
            tanggal: tanggalEff,
          });
        }
      }

      const isExcused = row.absenceStatus ? excusedSet.has(row.absenceStatus) : false;
      const isTk = isRowTkIndicator(row);

      let resolvedIn = row.inTime;
      let resolvedOut = row.outTime;

      if (!resolvedIn && !resolvedOut) {
        if (isExcused && row.day > 0) {
          resolvedIn = row.absenceStatus || 'IZIN';
          resolvedOut = '-';
        } else if (isTk && row.day > 0) {
          resolvedIn = '-';
          resolvedOut = '-';
        }
      }

      if (resolvedIn || resolvedOut) {
        output.push({
          nip: empNipClean,
          nama: row.nama || emp.nama,
          tanggal: tanggalEff,
          day: row.day,
          inTime: resolvedIn,
          outTime: resolvedOut,
          matchedEmpName: emp.nama,
        });
      }
    }

    return {
      matchedDailyLogs: output,
      matchedTkOverrides: Array.from(tkOverrideMap.values()),
    };
  }, [syncResult, matchedEmployeeMap, opSession, syncDate, isRowTkIndicator]);

  const tkRowCount = useMemo(() => {
    if (!syncResult) return 0;
    return syncResult.rows.filter((r) => isRowTkIndicator(r)).length;
  }, [syncResult, isRowTkIndicator]);

  const filteredSyncRows = useMemo(() => {
    if (!syncResult) return [];
    const q = syncSearch.trim().toLowerCase();
    return syncResult.rows.filter((r) => {
      if (onlyTkFilter && !isRowTkIndicator(r)) return false;
      if (!q) return true;
      return (
        r.nama.toLowerCase().includes(q) ||
        r.nip.toLowerCase().includes(q) ||
        r.statusText.toLowerCase().includes(q) ||
        (r.evidenceStatus || '').toLowerCase().includes(q) ||
        (r.evidenceNote || '').toLowerCase().includes(q) ||
        r.tanggal.includes(q)
      );
    });
  }, [syncResult, syncSearch, onlyTkFilter, isRowTkIndicator]);

  const monthlyEmployeeSummaries = useMemo(() => {
    const map = new Map<
      string,
      {
        key: string;
        nip: string;
        nama: string;
        sourceCategory: 'PNS' | 'PPPK';
        daysCount: number;
        inCount: number;
        outCount: number;
        tkDayCount: number;
        explicitMaxTk: number;
        tkCount: number;
        excusedCount: number;
        evidenceNotes: string[];
        latestDate: string;
        latestIn: string;
        latestOut: string;
        latestStatus: string;
        latestAbsenceStatus?: string;
        matchedLocal: boolean;
      }
    >();

    const excusedSet = new Set(['CUTI', 'SAKIT', 'IZIN', 'DL', 'TB']);

    for (const r of filteredSyncRows) {
      const key = `${r.nip || ''}|${r.nama || ''}`;
      const existing = map.get(key);
      const cleanNip = r.nip.replace(/\D/g, '');
      const matchedLocal = Boolean(
        (cleanNip && matchedEmployeeMap.byNip.get(cleanNip)) ||
          matchedEmployeeMap.byName.get(normalizeNameForMatch(r.nama))
      );
      const rowIsTk = isRowTkIndicator(r);
      const rowExplicitTk = typeof r.tkCount === 'number' ? r.tkCount : 0;
      const rowIsExcused = Boolean(r.absenceStatus && excusedSet.has(r.absenceStatus));
      const noteSnippet = [r.evidenceStatus, r.evidenceNote].filter(Boolean).join(' · ');

      if (!existing) {
        const tkDayCount = rowIsTk ? 1 : 0;
        const explicitMaxTk = rowExplicitTk;
        map.set(key, {
          key,
          nip: r.nip,
          nama: r.nama,
          sourceCategory: r.sourceCategory,
          daysCount: 1,
          inCount: r.inTime ? 1 : 0,
          outCount: r.outTime ? 1 : 0,
          tkDayCount,
          explicitMaxTk,
          tkCount: Math.max(tkDayCount, explicitMaxTk),
          excusedCount: rowIsExcused ? 1 : 0,
          evidenceNotes: noteSnippet ? [noteSnippet] : [],
          latestDate: r.tanggal,
          latestIn: r.inTime,
          latestOut: r.outTime,
          latestStatus: r.statusText,
          latestAbsenceStatus: r.absenceStatus,
          matchedLocal,
        });
      } else {
        existing.daysCount += 1;
        if (r.inTime) existing.inCount += 1;
        if (r.outTime) existing.outCount += 1;
        if (rowIsTk) existing.tkDayCount += 1;
        if (rowExplicitTk > existing.explicitMaxTk) existing.explicitMaxTk = rowExplicitTk;
        existing.tkCount = Math.max(existing.tkDayCount, existing.explicitMaxTk);
        if (rowIsExcused) existing.excusedCount += 1;
        if (noteSnippet && !existing.evidenceNotes.includes(noteSnippet) && existing.evidenceNotes.length < 4) {
          existing.evidenceNotes.push(noteSnippet);
        }
        if (r.tanggal >= existing.latestDate) {
          existing.latestDate = r.tanggal;
          existing.latestIn = r.inTime || existing.latestIn;
          existing.latestOut = r.outTime || existing.latestOut;
          existing.latestStatus = r.statusText || existing.latestStatus;
          existing.latestAbsenceStatus = r.absenceStatus || existing.latestAbsenceStatus;
        }
      }
    }

    return Array.from(map.values()).sort((a, b) => a.nama.localeCompare(b.nama, 'id'));
  }, [filteredSyncRows, matchedEmployeeMap, isRowTkIndicator]);

  const handleApplySyncedLogsToCalculator = (alsoSyncToValidation = false) => {
    if (!syncResult || (matchedDailyLogs.length === 0 && matchedTkOverrides.length === 0)) return;
    const groupedByPeriod = new Map<
      string,
      {
        bulan: number;
        tahun: number;
        items: Array<{ nip: string; day: number; inTime: string; outTime: string }>;
        tkOverrides: Array<{ nip: string; tkCount: number }>;
      }
    >();

    for (const item of matchedDailyLogs) {
      const parts = (item.tanggal || syncResult.detectedDateLabel || syncDate).split('-');
      const tahun = Number(parts[0]) || period.tahun;
      const bulan = Number(parts[1]) || period.bulan;
      const key = `${tahun}-${bulan}`;
      const bucket = groupedByPeriod.get(key) || { bulan, tahun, items: [], tkOverrides: [] };
      bucket.items.push({
        nip: item.nip,
        day: item.day,
        inTime: item.inTime,
        outTime: item.outTime,
      });
      groupedByPeriod.set(key, bucket);
    }

    for (const ov of matchedTkOverrides) {
      const parts = (ov.tanggal || syncResult.detectedDateLabel || syncDate).split('-');
      const tahun = Number(parts[0]) || period.tahun;
      const bulan = Number(parts[1]) || period.bulan;
      const key = `${tahun}-${bulan}`;
      const bucket = groupedByPeriod.get(key) || { bulan, tahun, items: [], tkOverrides: [] };
      bucket.tkOverrides.push({ nip: ov.nip, tkCount: ov.tkCount });
      groupedByPeriod.set(key, bucket);
    }

    for (const group of groupedByPeriod.values()) {
      onBulkImportLogs(
        group.items,
        { bulan: group.bulan, tahun: group.tahun },
        alsoSyncToValidation,
        group.tkOverrides
      );
    }

    setSyncNotice(
      alsoSyncToValidation
        ? `${matchedDailyLogs.length} catatan presensi & ${matchedTkOverrides.length} rekap TK SIHAWA berhasil disinkronkan ke Kalkulator Absensi dan Form Validasi TPP (kolom Apel Pagi dikosongkan).`
        : `${matchedDailyLogs.length} catatan presensi SIHAWA berhasil disinkronkan ke Kalkulator Absensi.`
    );
  };

  const filteredUnitRows = useMemo(() => {
    if (!data) return [];
    const q = unitSearch.trim().toLowerCase();
    if (!q) return data.unitAttendance;
    return data.unitAttendance.filter((r) => r.unit.toLowerCase().includes(q));
  }, [data, unitSearch]);

  const setdaPnsLocal = period.employees.filter((e) => e.kategori !== 'PPPK').length;
  const setdaPppkLocal = period.employees.filter((e) => e.kategori === 'PPPK').length;

  const pnsSihawaCount =
    data?.statusComposition.find((s) => s.label.toUpperCase() === 'PNS')?.count ?? 0;
  const pppkSihawaCount =
    data?.statusComposition.find((s) => s.label.toUpperCase() === 'PPPK')?.count ?? 0;

  return (
    <div className="space-y-6">
      {/* Header & Filter Portal SIHAWA */}
      <section className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6 space-y-5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2 text-xs text-slate-500">
              <span>Portal Presensi Resmi Pemkab Lombok Barat</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono">sihawa.lombokbaratkab.go.id</span>
              {data?.fetchedAt && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums">
                    Diperbarui {new Date(data.fetchedAt).toLocaleTimeString('id-ID')}
                  </span>
                </>
              )}
            </div>
            <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900">
              Integrasi Langsung Dashboard SIHAWA
            </h1>
            <p className="text-sm text-slate-600 max-w-2xl">
              Memantau realisasi presensi harian pegawai Sekretariat Daerah dan seluruh OPD secara langsung dari SIHAWA untuk rekonsiliasi data TPP periode {period.label}.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => void fetchDashboard(division, tppFilter, true)}
              disabled={loading}
              className="inline-flex items-center gap-2 h-10 px-4 rounded-lg bg-sky-700 text-xs sm:text-sm font-semibold text-white hover:bg-sky-800 disabled:opacity-60 transition-colors whitespace-nowrap shrink-0"
            >
              <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
              <span>{loading ? 'Menyinkronkan...' : 'Muat Ulang Data SIHAWA'}</span>
            </button>
            <a
              href={data?.sourceUrl || DEFAULT_SIHAWA_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-2 h-10 px-4 rounded-lg border border-slate-200 bg-white text-xs sm:text-sm font-medium text-slate-700 hover:bg-slate-50 hover:text-slate-900 transition-colors whitespace-nowrap shrink-0"
            >
              <ExternalLink className="h-4 w-4 text-sky-700" />
              <span>Buka Portal SIHAWA</span>
            </a>
          </div>
        </div>

        {/* Filter Controls */}
        <div className="pt-4 border-t border-slate-100 flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0 flex-1 max-w-xl">
            <label htmlFor="sihawa-division-select" className="text-xs font-semibold text-slate-700 whitespace-nowrap">
              Instansi / OPD:
            </label>
            <select
              id="sihawa-division-select"
              value={division}
              onChange={(e) => setDivision(e.target.value)}
              className="h-9 w-full rounded-lg border border-slate-200 bg-slate-50 px-3 text-xs sm:text-sm font-medium text-slate-800 focus:border-sky-600 focus:bg-white focus:outline-none"
            >
              {data?.divisions && data.divisions.length > 0 ? (
                data.divisions.map((div) => (
                  <option key={div.id || 'all'} value={div.id}>
                    {div.name}
                  </option>
                ))
              ) : (
                <>
                  <option value="1">SEKRETARIAT DAERAH</option>
                  <option value="">Semua instansi</option>
                </>
              )}
            </select>
          </div>

          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg self-start md:self-auto">
            {(
              [
                { value: '1', label: 'Penerima TPP' },
                { value: '', label: 'Semua Pegawai' },
                { value: '0', label: 'Non TPP' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.value || 'all'}
                type="button"
                onClick={() => setTppFilter(opt.value)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  tppFilter === opt.value
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>
      </section>

      {/* Error State */}
      {error && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-3">
            <AlertTriangle className="h-5 w-5 text-rose-700 shrink-0 mt-0.5" />
            <div className="text-xs sm:text-sm text-rose-900">
              <p className="font-semibold">Koneksi ke SIHAWA Lombok Barat terkendala</p>
              <p className="text-rose-700 mt-0.5">{error}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => void fetchDashboard(division, tppFilter, true)}
            className="px-3.5 py-2 rounded-lg bg-rose-700 text-xs font-semibold text-white hover:bg-rose-800 whitespace-nowrap shrink-0 self-start sm:self-auto"
          >
            Coba Hubungkan Lagi
          </button>
        </div>
      )}

      {/* Loading Skeleton */}
      {loading && !data && (
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-5 gap-4">
          {[1, 2, 3, 4, 5].map((idx) => (
            <div
              key={idx}
              className="rounded-xl border border-slate-200 bg-white p-5 h-28 animate-pulse"
            >
              <div className="h-3 w-24 bg-slate-200 rounded" />
              <div className="h-7 w-16 bg-slate-200 rounded mt-3" />
              <div className="h-3 w-32 bg-slate-100 rounded mt-3" />
            </div>
          ))}
        </div>
      )}

      {data && (
        <>
          {/* KPI Summary Strip + Rekonsiliasi SIP-TPP */}
          <section className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-5 gap-4">
            <div className="rounded-xl border border-slate-200 bg-white p-5">
              <p className="text-xs font-medium text-slate-500">Total Pegawai SIHAWA</p>
              <p className="mt-2 text-2xl font-bold text-slate-900 font-mono tabular-nums">
                {data.summary.totalPegawai.toLocaleString('id-ID')}
              </p>
              <p className="mt-2 text-xs text-slate-500 truncate">
                {data.divisionName}
              </p>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-5">
              <p className="text-xs font-medium text-slate-500">Presensi Hari Ini</p>
              <p className="mt-2 text-2xl font-bold text-emerald-700 font-mono tabular-nums">
                {data.summary.presensiHariIni.toLocaleString('id-ID')}
              </p>
              <p className="mt-2 text-xs text-slate-500 font-mono tabular-nums">
                User aktif: {data.summary.userAktif.toLocaleString('id-ID')}
              </p>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-5">
              <p className="text-xs font-medium text-slate-500">Tingkat Kehadiran</p>
              <p className="mt-2 text-2xl font-bold text-sky-800 font-mono tabular-nums">
                {data.summary.tingkatKehadiranPct.toFixed(1).replace('.', ',')}%
              </p>
              <p className="mt-2 text-xs text-slate-500 truncate">
                {data.summary.tingkatKehadiranDelta || 'Hari kerja berjalan'}
              </p>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-5">
              <p className="text-xs font-medium text-slate-500">Terlambat &amp; Izin/Sakit</p>
              <p className="mt-2 text-2xl font-bold text-amber-700 font-mono tabular-nums">
                {data.summary.terlambat.toLocaleString('id-ID')}{' '}
                <span className="text-sm font-normal text-slate-400">
                  / {data.summary.izinSakit} izin
                </span>
              </p>
              <p className="mt-2 text-xs text-slate-500 truncate">
                {data.summary.rataTerlambatMenit || 'Rekap kedatangan'}
              </p>
            </div>

            <div className="rounded-xl border border-slate-200 bg-slate-50 p-5">
              <p className="text-xs font-medium text-slate-600">Rekonsiliasi Data SIP-TPP</p>
              <p className="mt-2 text-2xl font-bold text-slate-900 font-mono tabular-nums">
                {period.employees.length}{' '}
                <span className="text-xs font-medium text-slate-500">ASN lokal</span>
              </p>
              <p className="mt-2 text-xs text-slate-600 font-mono tabular-nums">
                {division === '1' && tppFilter === '1'
                  ? `PNS ${pnsSihawaCount}/${setdaPnsLocal} · PPPK ${pppkSihawaCount}/${setdaPppkLocal}`
                  : `PNS ${pnsSihawaCount} · PPPK ${pppkSihawaCount}`}
              </p>
            </div>
          </section>

          {/* Charts Row */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <section className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6">
              <div className="mb-4">
                <h2 className="text-base font-bold text-slate-900">
                  Tren Kehadiran 7 Hari (SIHAWA)
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Perbandingan jumlah pegawai hadir dan keterlambatan 7 hari terakhir
                </p>
              </div>
              <div className="h-72 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={data.weeklyTrend} margin={{ top: 8, right: 12, left: -10, bottom: 4 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                    <XAxis
                      dataKey="dayId"
                      tick={{ fontSize: 11, fill: '#475569' }}
                      tickFormatter={(val, idx) => {
                        const dt = data.weeklyTrend[idx]?.dateLabel;
                        return dt ? `${val} (${dt})` : val;
                      }}
                    />
                    <YAxis tick={{ fontSize: 11, fill: '#475569' }} />
                    <Tooltip
                      contentStyle={{
                        fontSize: 12,
                        borderRadius: 8,
                        border: '1px solid #e2e8f0',
                      }}
                    />
                    <Legend wrapperStyle={{ fontSize: 12 }} />
                    <Bar dataKey="hadir" name="Hadir" fill="#0369a1" radius={[4, 4, 0, 0]} />
                    <Bar dataKey="terlambat" name="Terlambat" fill="#d97706" radius={[4, 4, 0, 0]} />
                    <Bar dataKey="izin" name="Izin/Sakit" fill="#64748b" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </section>

            <section className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6">
              <div className="mb-4 flex items-start justify-between gap-3">
                <div>
                  <h2 className="text-base font-bold text-slate-900">
                    Distribusi Jam Kedatangan &amp; Bagian Terlambat
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Rentang jam scan pagi hari ini dan 5 unit dengan keterlambatan terbanyak
                  </p>
                </div>
              </div>

              <div className="h-44 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={data.arrivalBuckets} margin={{ top: 6, right: 12, left: -10, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                    <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#475569' }} />
                    <YAxis tick={{ fontSize: 11, fill: '#475569' }} />
                    <Tooltip
                      contentStyle={{
                        fontSize: 12,
                        borderRadius: 8,
                        border: '1px solid #e2e8f0',
                      }}
                    />
                    <Bar dataKey="count" name="Pegawai" fill="#0f766e" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>

              {data.lateByUnit.length > 0 && (
                <div className="mt-4 pt-4 border-t border-slate-100 space-y-2">
                  <p className="text-xs font-semibold text-slate-700">
                    Keterlambatan Terbanyak per Unit Kerja
                  </p>
                  <div className="space-y-1.5">
                    {data.lateByUnit.map((item) => (
                      <div
                        key={item.unit}
                        className="flex items-center justify-between text-xs gap-3"
                      >
                        <span className="text-slate-700 truncate">{item.unit}</span>
                        <span className="font-mono tabular-nums font-semibold text-amber-700 shrink-0">
                          {item.count} pegawai
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </section>
          </div>

          {/* Unit Attendance Table & Earliest Today */}
          <div className="grid grid-cols-1 xl:grid-cols-3 gap-6 items-start">
            <section className="xl:col-span-2 rounded-xl border border-slate-200 bg-white overflow-hidden">
              <div className="p-5 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <h2 className="text-base font-bold text-slate-900">
                    Kehadiran per Unit Kerja ({data.divisionName})
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Data langsung tabel unit kerja dari portal SIHAWA
                  </p>
                </div>
                <div className="relative w-full sm:w-64">
                  <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={unitSearch}
                    onChange={(e) => setUnitSearch(e.target.value)}
                    placeholder="Cari nama bagian / OPD..."
                    className="w-full h-9 pl-9 pr-3 rounded-lg border border-slate-200 text-xs text-slate-800 focus:border-sky-600 focus:outline-none"
                  />
                </div>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                      <th className="py-3 px-4">Unit Kerja / Bagian</th>
                      <th className="py-3 px-4 text-right">Total</th>
                      <th className="py-3 px-4 text-right">Hadir</th>
                      <th className="py-3 px-4 text-right">Persentase</th>
                      <th className="py-3 px-4">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-xs sm:text-sm">
                    {filteredUnitRows.length === 0 ? (
                      <tr>
                        <td colSpan={5} className="py-8 px-4 text-center text-slate-500">
                          Tidak ada unit kerja yang cocok dengan pencarian Anda.
                        </td>
                      </tr>
                    ) : (
                      filteredUnitRows.map((row) => (
                        <tr key={row.unit} className="hover:bg-slate-50/80">
                          <td className="py-3 px-4 font-medium text-slate-900">{row.unit}</td>
                          <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-700">
                            {row.total.toLocaleString('id-ID')}
                          </td>
                          <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold text-slate-900">
                            {row.hadir.toLocaleString('id-ID')}
                          </td>
                          <td className="py-3 px-4 text-right font-mono tabular-nums text-sky-800 font-semibold">
                            {row.persentase.toFixed(1).replace('.', ',')}%
                          </td>
                          <td className="py-3 px-4 text-xs font-medium text-slate-700">
                            {row.status}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </section>

            {/* Pegawai Paling Awal Hari Ini */}
            <section className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h2 className="text-base font-bold text-slate-900">
                    Paling Awal Hari Ini
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Catatan presensi datang tercepat di SIHAWA
                  </p>
                </div>
                <Clock className="h-4 w-4 text-emerald-700 shrink-0 mt-1" />
              </div>

              {data.earliestToday.length === 0 ? (
                <p className="text-xs text-slate-500 py-4">
                  Belum ada catatan presensi datang untuk hari ini.
                </p>
              ) : (
                <div className="divide-y divide-slate-100">
                  {data.earliestToday.map((item) => {
                    const matchedLocal = matchedEmployeeMap.byName.get(
                      normalizeNameForMatch(item.nama)
                    );
                    return (
                      <div key={`${item.rank}-${item.nama}`} className="py-3 flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <p className="text-xs font-semibold text-slate-900 truncate">
                            {item.rank}. {item.nama}
                          </p>
                          <p className="text-[11px] text-slate-500 truncate mt-0.5">
                            {item.unit}
                          </p>
                          {matchedLocal && (
                            <p className="text-[11px] text-sky-700 font-mono mt-0.5">
                              Terdaftar NIP {matchedLocal.nip}
                            </p>
                          )}
                        </div>
                        <span className="font-mono tabular-nums text-xs font-bold text-emerald-700 shrink-0">
                          {item.waktu}
                        </span>
                      </div>
                    );
                  })}
                </div>
              )}

              <div className="pt-3 border-t border-slate-100 flex items-center justify-between text-xs text-slate-500">
                <span className="flex items-center gap-1.5">
                  <Users className="h-3.5 w-3.5" />
                  <span>Perangkat: {data.deviceSummary.map((d) => `${d.label} (${d.count})`).join(', ') || '-'}</span>
                </span>
              </div>
            </section>
          </div>
        </>
      )}

      {/* Bridge Operator SIHAWA & Sinkronisasi ke Kalkulator Absensi */}
      <section className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-100">
          <div>
            <h2 className="text-base font-bold text-slate-900">
              Jembatan Akun Operator SIHAWA &amp; Sinkronisasi Presensi
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Masuk menggunakan akun SIHAWA Anda untuk menarik tabel presensi harian langsung ke Kalkulator Absensi, atau impor berkas ekspor Excel SIHAWA.
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('kalkulator')}
            className="inline-flex items-center gap-2 h-9 px-3.5 rounded-lg border border-slate-200 bg-slate-50 text-xs font-semibold text-slate-800 hover:bg-slate-100 transition-colors whitespace-nowrap shrink-0 self-start sm:self-auto"
          >
            <Calculator className="h-3.5 w-3.5 text-sky-700" />
            <span>Buka Kalkulator Absensi</span>
          </button>
        </div>

        {opError && (
          <div className="rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-800">
            {opError}
          </div>
        )}

        {syncNotice && (
          <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs text-emerald-800 flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            <span>{syncNotice}</span>
          </div>
        )}

        {!opSession ? (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
            <div className="space-y-3">
              <div className="flex items-start gap-2.5 text-xs text-slate-600 leading-relaxed">
                <Lock className="h-4 w-4 text-sky-700 shrink-0 mt-0.5" />
                <p>
                  Kredensial SIHAWA dikirimkan langsung melalui sesi memori server ke{' '}
                  <span className="font-mono text-slate-800">sihawa.lombokbaratkab.go.id/login/</span>{' '}
                  dan tidak pernah disimpan ke disk atau database.
                </p>
              </div>
              {!challenge ? (
                <button
                  type="button"
                  onClick={() => void loadOperatorChallenge()}
                  disabled={challengeLoading}
                  className="inline-flex items-center gap-2 h-10 px-4 rounded-lg bg-slate-900 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-60 transition-colors"
                >
                  <Globe className="h-4 w-4" />
                  <span>
                    {challengeLoading
                      ? 'Mengambil Captcha SIHAWA...'
                      : 'Siapkan Login Operator SIHAWA'}
                  </span>
                </button>
              ) : (
                <form onSubmit={handleOperatorLogin} className="space-y-3 max-w-md">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        NIP / Username SIHAWA
                      </label>
                      <input
                        type="text"
                        required
                        value={opUsername}
                        onChange={(e) => setOpUsername(e.target.value)}
                        placeholder="Masukkan NIP/username"
                        className="w-full h-9 rounded-lg border border-slate-200 px-3 text-xs text-slate-900 focus:border-sky-600 focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Password SIHAWA
                      </label>
                      <input
                        type="password"
                        required
                        value={opPassword}
                        onChange={(e) => setOpPassword(e.target.value)}
                        placeholder="Password SIHAWA"
                        className="w-full h-9 rounded-lg border border-slate-200 px-3 text-xs text-slate-900 focus:border-sky-600 focus:outline-none"
                      />
                    </div>
                  </div>

                  <div className="flex flex-wrap items-end gap-3">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Kode Captcha SIHAWA
                      </label>
                      <div className="flex items-center gap-2">
                        <img
                          src={challenge.captchaImageDataUrl}
                          alt="Captcha SIHAWA"
                          className="h-10 rounded border border-slate-200 bg-white px-1"
                        />
                        <button
                          type="button"
                          onClick={() => void loadOperatorChallenge()}
                          disabled={challengeLoading}
                          className="h-10 px-2.5 rounded-lg border border-slate-200 text-xs text-slate-600 hover:bg-slate-50"
                          title="Muat ulang captcha"
                        >
                          <RefreshCw className={`h-3.5 w-3.5 ${challengeLoading ? 'animate-spin' : ''}`} />
                        </button>
                      </div>
                    </div>
                    <div className="flex-1 min-w-[140px]">
                      <input
                        type="text"
                        required
                        value={opCaptcha}
                        onChange={(e) => setOpCaptcha(e.target.value)}
                        placeholder="Ketik karakter captcha"
                        className="w-full h-10 rounded-lg border border-slate-200 px-3 text-xs font-mono uppercase tracking-wider text-slate-900 focus:border-sky-600 focus:outline-none"
                      />
                    </div>
                  </div>

                  <button
                    type="submit"
                    disabled={opLoggingIn}
                    className="inline-flex items-center gap-2 h-10 px-4 rounded-lg bg-sky-700 text-xs font-semibold text-white hover:bg-sky-800 disabled:opacity-60 transition-colors"
                  >
                    <ShieldCheck className="h-4 w-4" />
                    <span>{opLoggingIn ? 'Menghubungkan...' : 'Hubungkan Akun SIHAWA'}</span>
                  </button>
                </form>
              )}
            </div>

            <div className="rounded-lg border border-slate-200 bg-slate-50 p-4 space-y-2 text-xs text-slate-600">
              <p className="font-semibold text-slate-900">
                Alternatif Tanpa Login Operator
              </p>
              <p>
                Jika Anda sudah mengunduh file rekap presensi bulanan (`.xlsx` / `.csv`) dari portal SIHAWA, Anda dapat langsung mengimpornya di menu{' '}
                <button
                  type="button"
                  onClick={() => onNavigate('kalkulator')}
                  className="font-semibold text-sky-700 hover:underline"
                >
                  Kalkulator Absensi
                </button>{' '}
                untuk menghitung potongan disiplin TL1–TL6 dan PSW secara otomatis sesuai Perbup No. 98/2025.
              </p>
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-lg border border-emerald-200 bg-emerald-50/70 px-4 py-3">
              <div className="text-xs text-emerald-900">
                <span className="font-semibold">Terhubung sebagai {opSession.displayName}</span>
                <span className="mx-2 text-emerald-400">·</span>
                <span className="font-mono">Akun {opSession.username}</span>
              </div>
              <button
                type="button"
                onClick={() => void handleOperatorLogout()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-emerald-300 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50 self-start sm:self-auto"
              >
                <LogOut className="h-3.5 w-3.5" />
                <span>Putuskan Sesi SIHAWA</span>
              </button>
            </div>

            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg self-start">
                <button
                  type="button"
                  onClick={() => setSyncScopeTab('MONTHLY')}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 ${
                    syncScopeTab === 'MONTHLY'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <CalendarDays className="h-3.5 w-3.5 text-sky-700" />
                  <span>Penarikan 1 Bulan Penuh</span>
                </button>
                <button
                  type="button"
                  onClick={() => setSyncScopeTab('DAILY')}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 ${
                    syncScopeTab === 'DAILY'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <Clock className="h-3.5 w-3.5 text-slate-600" />
                  <span>Penarikan Harian / Endpoint</span>
                </button>
              </div>
              <span className="text-xs text-slate-500">
                Periode aktif kalkulator:{' '}
                <strong className="text-slate-800">{period.label}</strong>
              </span>
            </div>

            {syncScopeTab === 'MONTHLY' ? (
              <div className="rounded-lg border border-slate-200 bg-slate-50/60 p-4 space-y-3">
                <div className="flex flex-wrap items-end gap-3">
                  <div>
                    <label
                      htmlFor="sihawa-month-select"
                      className="block text-xs font-semibold text-slate-700 mb-1"
                    >
                      Bulan Presensi
                    </label>
                    <select
                      id="sihawa-month-select"
                      value={syncMonth}
                      onChange={(e) => setSyncMonth(Number(e.target.value))}
                      className="h-9 rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-800"
                    >
                      {MONTH_NAMES.map((mName, idx) => (
                        <option key={mName} value={idx + 1}>
                          {mName}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label
                      htmlFor="sihawa-year-select"
                      className="block text-xs font-semibold text-slate-700 mb-1"
                    >
                      Tahun
                    </label>
                    <select
                      id="sihawa-year-select"
                      value={syncYear}
                      onChange={(e) => setSyncYear(Number(e.target.value))}
                      className="h-9 rounded-lg border border-slate-200 bg-white px-3 text-xs font-mono font-medium text-slate-800 tabular-nums"
                    >
                      {[period.tahun - 1, period.tahun, period.tahun + 1].map((yr) => (
                        <option key={yr} value={yr}>
                          {yr}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Kategori Pegawai
                    </label>
                    <select
                      value={syncCategory}
                      onChange={(e) => setSyncCategory(e.target.value as 'ALL' | 'PNS' | 'PPPK')}
                      className="h-9 rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-800"
                    >
                      <option value="ALL">PNS &amp; PPPK Setda</option>
                      <option value="PNS">Hanya PNS</option>
                      <option value="PPPK">Hanya PPPK</option>
                    </select>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleFetchMonthlyPresence()}
                    disabled={syncLoading}
                    className="inline-flex items-center gap-2 h-9 px-4 rounded-lg bg-sky-700 text-xs font-semibold text-white hover:bg-sky-800 disabled:opacity-60 whitespace-nowrap shrink-0"
                  >
                    <Download className="h-3.5 w-3.5" />
                    <span>
                      {syncLoading ? 'Menarik Presensi 1 Bulan...' : 'Tarik Presensi 1 Bulan'}
                    </span>
                  </button>

                  {(matchedDailyLogs.length > 0 || matchedTkOverrides.length > 0) && (
                    <>
                      <button
                        type="button"
                        onClick={() => handleApplySyncedLogsToCalculator(false)}
                        className="inline-flex items-center gap-2 h-9 px-3.5 rounded-lg border border-emerald-300 bg-emerald-50 text-xs font-semibold text-emerald-900 hover:bg-emerald-100 whitespace-nowrap shrink-0"
                      >
                        <CheckCircle2 className="h-3.5 w-3.5 text-emerald-700" />
                        <span>
                          Ke Kalkulator ({matchedDailyLogs.length} log
                          {matchedTkOverrides.length > 0 ? `, ${matchedTkOverrides.length} TK` : ''})
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleApplySyncedLogsToCalculator(true)}
                        className="inline-flex items-center gap-2 h-9 px-4 rounded-lg bg-emerald-700 text-xs font-semibold text-white hover:bg-emerald-800 whitespace-nowrap shrink-0"
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        <span>Sinkronkan 1 Bulan ke Kalkulator &amp; Validasi</span>
                      </button>
                    </>
                  )}
                  <button
                    type="button"
                    onClick={() => onNavigate('validasi-cetak')}
                    className="inline-flex items-center gap-2 h-9 px-3.5 rounded-lg border border-slate-200 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
                  >
                    <span>Buka Form Validasi Cetak</span>
                  </button>
                </div>
                <p className="text-[11px] text-slate-600">
                  Menarik otomatis rekap bulanan dan seluruh hari kerja berjalan di bulan{' '}
                  <strong className="text-slate-800">
                    {MONTH_NAMES[syncMonth - 1]} {syncYear}
                  </strong>{' '}
                  dari SIHAWA, lalu mencocokkan NIP/nama pegawai Setda untuk pengisian Kalkulator Absensi 1 bulan penuh.
                </p>
              </div>
            ) : (
              <div className="flex flex-wrap items-end gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Sumber Data SIHAWA
                  </label>
                  <select
                    value={syncMode}
                    onChange={(e) => setSyncMode(e.target.value as SihawaSyncMode)}
                    className="h-9 rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-800"
                  >
                    <option value="AUTO">Otomatis (Unit, Bukti TK &amp; Riwayat)</option>
                    <option value="HISTORY_EVIDENCE">
                      Riwayat Bukti &amp; Detail TK (history-evidence-presence)
                    </option>
                    <option value="DAILY_UNIT">Presensi Harian Unit (Operator)</option>
                    <option value="REDUCE_PRESENCE">Rekap Potongan Presensi (Reduce)</option>
                    <option value="HISTORY_CURRENT">Riwayat Bulan Ini (Pegawai)</option>
                    <option value="HISTORY_PREVIOUS">Riwayat Bulan Lalu (Pegawai)</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Kategori Pegawai
                  </label>
                  <select
                    value={syncCategory}
                    onChange={(e) => setSyncCategory(e.target.value as 'ALL' | 'PNS' | 'PPPK')}
                    className="h-9 rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-800"
                  >
                    <option value="ALL">PNS &amp; PPPK Setda</option>
                    <option value="PNS">Hanya PNS</option>
                    <option value="PPPK">Hanya PPPK</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Tanggal Presensi
                  </label>
                  <input
                    type="date"
                    value={syncDate}
                    onChange={(e) => setSyncDate(e.target.value)}
                    className="h-9 rounded-lg border border-slate-200 px-3 text-xs font-mono text-slate-800"
                  />
                </div>
                <button
                  type="button"
                  onClick={() => void handleFetchDailyPresence()}
                  disabled={syncLoading}
                  className="inline-flex items-center gap-2 h-9 px-4 rounded-lg bg-sky-700 text-xs font-semibold text-white hover:bg-sky-800 disabled:opacity-60 whitespace-nowrap shrink-0"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>{syncLoading ? 'Menarik Data...' : 'Tarik Presensi SIHAWA'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => void handleFetchDailyPresence('HISTORY_EVIDENCE', syncDate)}
                  disabled={syncLoading}
                  className="inline-flex items-center gap-2 h-9 px-3.5 rounded-lg border border-rose-300 bg-rose-50 text-xs font-semibold text-rose-900 hover:bg-rose-100 disabled:opacity-60 whitespace-nowrap shrink-0"
                >
                  <span>Tarik Detail TK &amp; Bukti</span>
                </button>

                {(matchedDailyLogs.length > 0 || matchedTkOverrides.length > 0) && (
                  <>
                    <button
                      type="button"
                      onClick={() => handleApplySyncedLogsToCalculator(false)}
                      className="inline-flex items-center gap-2 h-9 px-3.5 rounded-lg border border-emerald-300 bg-emerald-50 text-xs font-semibold text-emerald-900 hover:bg-emerald-100 whitespace-nowrap shrink-0"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5 text-emerald-700" />
                      <span>
                        Ke Kalkulator ({matchedDailyLogs.length} log
                        {matchedTkOverrides.length > 0 ? `, ${matchedTkOverrides.length} TK` : ''})
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleApplySyncedLogsToCalculator(true)}
                      className="inline-flex items-center gap-2 h-9 px-4 rounded-lg bg-emerald-700 text-xs font-semibold text-white hover:bg-emerald-800 whitespace-nowrap shrink-0"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      <span>Sinkronkan ke Kalkulator &amp; Form Validasi</span>
                    </button>
                  </>
                )}
                <button
                  type="button"
                  onClick={() => onNavigate('validasi-cetak')}
                  className="inline-flex items-center gap-2 h-9 px-3.5 rounded-lg border border-slate-200 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
                >
                  <span>Buka Form Validasi Cetak</span>
                </button>
              </div>
            )}

            {syncResult && (
              <div className="space-y-3">
                {syncResult.notice && (
                  <p
                    className={`text-xs rounded-lg border px-3.5 py-2.5 ${
                      syncResult.rows.length > 0
                        ? 'text-emerald-900 bg-emerald-50 border-emerald-200'
                        : 'text-amber-900 bg-amber-50 border-amber-200'
                    }`}
                  >
                    {syncResult.notice}
                  </p>
                )}

                {syncResult.rows.length === 0 && (
                  <div className="flex flex-wrap items-center gap-2 rounded-lg border border-amber-200 bg-amber-50/50 px-3.5 py-2.5">
                    <span className="text-xs font-semibold text-amber-900 mr-1">
                      Tindakan Cepat:
                    </span>
                    <button
                      type="button"
                      disabled={syncLoading}
                      onClick={() => void handleFetchMonthlyPresence()}
                      className="h-7 px-2.5 rounded border border-sky-300 bg-sky-50 text-[11px] font-semibold text-sky-900 hover:bg-sky-100 disabled:opacity-60"
                    >
                      Tarik 1 Bulan ({MONTH_NAMES[syncMonth - 1]} {syncYear})
                    </button>
                    <button
                      type="button"
                      disabled={syncLoading}
                      onClick={() =>
                        void handleFetchDailyPresence(syncMode, getPreviousWeekdayIso(syncDate))
                      }
                      className="h-7 px-2.5 rounded border border-amber-300 bg-white text-[11px] font-semibold text-amber-900 hover:bg-amber-100 disabled:opacity-60"
                    >
                      Coba Hari Kerja Sebelumnya ({getPreviousWeekdayIso(syncDate)})
                    </button>
                    <button
                      type="button"
                      disabled={syncLoading}
                      onClick={() => void handleFetchDailyPresence('HISTORY_EVIDENCE', syncDate)}
                      className="h-7 px-2.5 rounded border border-rose-300 bg-rose-50 text-[11px] font-semibold text-rose-900 hover:bg-rose-100 disabled:opacity-60"
                    >
                      Coba Riwayat Bukti &amp; TK (Evidence)
                    </button>
                    <button
                      type="button"
                      disabled={syncLoading}
                      onClick={() => void handleFetchDailyPresence('HISTORY_CURRENT', syncDate)}
                      className="h-7 px-2.5 rounded border border-amber-300 bg-white text-[11px] font-semibold text-amber-900 hover:bg-amber-100 disabled:opacity-60"
                    >
                      Coba Riwayat Bulan Ini
                    </button>
                    <button
                      type="button"
                      disabled={syncLoading}
                      onClick={() => void handleFetchDailyPresence('REDUCE_PRESENCE', syncDate)}
                      className="h-7 px-2.5 rounded border border-amber-300 bg-white text-[11px] font-semibold text-amber-900 hover:bg-amber-100 disabled:opacity-60"
                    >
                      Coba Rekap Potongan (Reduce)
                    </button>
                    <button
                      type="button"
                      disabled={syncLoading}
                      onClick={() => void handleFetchDailyPresence('AUTO', syncDate)}
                      className="h-7 px-2.5 rounded border border-slate-300 bg-white text-[11px] font-semibold text-slate-800 hover:bg-slate-100 disabled:opacity-60"
                    >
                      Coba Mode Otomatis
                    </button>
                  </div>
                )}

                {syncResult.rows.length > 0 ? (
                  <>
                    {(syncResult.syncMode === 'MONTHLY_FULL' || monthlyEmployeeSummaries.length > 0) && (
                      <div className="space-y-3">
                        {syncResult.syncMode === 'MONTHLY_FULL' && (
                          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                            <div className="rounded-lg border border-slate-200 bg-white px-3.5 py-2.5">
                              <p className="text-[11px] text-slate-500 font-medium">Pegawai Terbaca</p>
                              <p className="text-lg font-bold text-slate-900 tabular-nums mt-0.5">
                                {syncResult.uniqueEmployees ?? monthlyEmployeeSummaries.length}
                              </p>
                            </div>
                            <div className="rounded-lg border border-slate-200 bg-white px-3.5 py-2.5">
                              <p className="text-[11px] text-slate-500 font-medium">Hari Kerja Terdata</p>
                              <p className="text-lg font-bold text-slate-900 tabular-nums mt-0.5">
                                {syncResult.workdaysWithData ?? 0} / {syncResult.workdaysTotal ?? 0}
                              </p>
                            </div>
                            <div className="rounded-lg border border-slate-200 bg-white px-3.5 py-2.5">
                              <p className="text-[11px] text-slate-500 font-medium">Total Baris Presensi</p>
                              <p className="text-lg font-bold text-slate-900 tabular-nums mt-0.5">
                                {syncResult.rows.length}
                              </p>
                            </div>
                            <div className="rounded-lg border border-slate-200 bg-white px-3.5 py-2.5">
                              <p className="text-[11px] text-slate-500 font-medium">Cocok Data Setda</p>
                              <p className="text-lg font-bold text-emerald-700 tabular-nums mt-0.5">
                                {matchedDailyLogs.length} log
                              </p>
                            </div>
                          </div>
                        )}

                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                          <div className="flex flex-wrap items-center gap-2 flex-1">
                            <div className="relative flex-1 min-w-[200px] max-w-xs">
                              <Search className="h-3.5 w-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                              <input
                                type="text"
                                value={syncSearch}
                                onChange={(e) => setSyncSearch(e.target.value)}
                                placeholder="Cari nama, NIP, TK, atau bukti dukung..."
                                className="w-full h-8 rounded-lg border border-slate-200 pl-8 pr-3 text-xs text-slate-800 focus:border-sky-600 focus:outline-none"
                              />
                            </div>
                            <button
                              type="button"
                              onClick={() => setOnlyTkFilter((prev) => !prev)}
                              className={`h-8 px-2.5 rounded-lg border text-[11px] font-semibold transition-colors whitespace-nowrap shrink-0 ${
                                onlyTkFilter
                                  ? 'border-rose-400 bg-rose-50 text-rose-900'
                                  : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                              }`}
                            >
                              {onlyTkFilter
                                ? `Filter: Khusus TK (${tkRowCount})`
                                : `Khusus Baris TK (${tkRowCount})`}
                            </button>
                          </div>
                          {syncResult.syncMode === 'MONTHLY_FULL' && (
                            <div className="inline-flex items-center gap-1 p-0.5 bg-slate-100 rounded-lg self-start">
                              <button
                                type="button"
                                onClick={() => setPreviewLayout('SUMMARY')}
                                className={`px-2.5 py-1 text-[11px] font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 ${
                                  previewLayout === 'SUMMARY'
                                    ? 'bg-white text-slate-900 shadow-xs'
                                    : 'text-slate-600 hover:text-slate-900'
                                }`}
                              >
                                Ringkasan Per Pegawai ({monthlyEmployeeSummaries.length})
                              </button>
                              <button
                                type="button"
                                onClick={() => setPreviewLayout('DAILY_LOG')}
                                className={`px-2.5 py-1 text-[11px] font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 ${
                                  previewLayout === 'DAILY_LOG'
                                    ? 'bg-white text-slate-900 shadow-xs'
                                    : 'text-slate-600 hover:text-slate-900'
                                }`}
                              >
                                Rincian Log Harian ({filteredSyncRows.length})
                              </button>
                            </div>
                          )}
                        </div>
                      </div>
                    )}

                    {syncResult.syncMode === 'MONTHLY_FULL' && previewLayout === 'SUMMARY' ? (
                      <div className="overflow-x-auto border border-slate-200 rounded-lg">
                        <table className="w-full text-left border-collapse text-xs">
                          <thead>
                            <tr className="bg-slate-50 border-b border-slate-200 text-slate-500 uppercase">
                              <th className="py-2.5 px-3">Nama / NIP</th>
                              <th className="py-2.5 px-3">Kategori</th>
                              <th className="py-2.5 px-3 text-right font-mono">Hari Terdata</th>
                              <th className="py-2.5 px-3 text-right font-mono">Scan Datang</th>
                              <th className="py-2.5 px-3 text-right font-mono">Scan Pulang</th>
                              <th className="py-2.5 px-3 text-right font-mono text-rose-700">TK</th>
                              <th className="py-2.5 px-3 font-mono">Tanggal Terbaru</th>
                              <th className="py-2.5 px-3">Bukti Dukung / Status</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100">
                            {monthlyEmployeeSummaries.slice(0, 140).map((emp) => (
                              <tr key={emp.key}>
                                <td className="py-2 px-3">
                                  <p className="font-semibold text-slate-900">{emp.nama || '-'}</p>
                                  {emp.nip && (
                                    <p className="font-mono text-[11px] text-slate-500">{emp.nip}</p>
                                  )}
                                </td>
                                <td className="py-2 px-3 text-slate-600">{emp.sourceCategory}</td>
                                <td className="py-2 px-3 text-right font-mono tabular-nums font-semibold text-slate-900">
                                  {emp.daysCount}
                                </td>
                                <td className="py-2 px-3 text-right font-mono tabular-nums text-slate-700">
                                  {emp.inCount}
                                </td>
                                <td className="py-2 px-3 text-right font-mono tabular-nums text-slate-700">
                                  {emp.outCount}
                                </td>
                                <td className="py-2 px-3 text-right font-mono tabular-nums">
                                  {emp.tkCount > 0 ? (
                                    <span className="inline-block px-1.5 py-0.5 rounded bg-rose-100 text-rose-800 font-bold">
                                      {emp.tkCount} TK
                                    </span>
                                  ) : (
                                    <span className="text-slate-400">-</span>
                                  )}
                                </td>
                                <td className="py-2 px-3 font-mono tabular-nums text-slate-700">
                                  {emp.latestDate}
                                  {(emp.latestIn || emp.latestOut) && (
                                    <span className="text-slate-500 ml-1.5">
                                      ({emp.latestIn || '-'} / {emp.latestOut || '-'})
                                    </span>
                                  )}
                                </td>
                                <td className="py-2 px-3 text-slate-600">
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    {emp.matchedLocal ? (
                                      <span className="font-medium text-emerald-700">Cocok Setda</span>
                                    ) : (
                                      <span className="text-slate-500">Non-daftar Setda</span>
                                    )}
                                    {emp.excusedCount > 0 && (
                                      <span className="px-1.5 py-0.5 rounded bg-teal-50 border border-teal-200 text-[10px] font-semibold text-teal-800">
                                        {emp.excusedCount} Bukti Sah (0 TK)
                                      </span>
                                    )}
                                    {emp.evidenceNotes.length > 0 && (
                                      <span className="text-[11px] text-slate-600">
                                        {emp.evidenceNotes.join(' · ')}
                                      </span>
                                    )}
                                    {emp.latestStatus && emp.evidenceNotes.length === 0 && (
                                      <span>· {emp.latestStatus}</span>
                                    )}
                                  </div>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    ) : (
                      <div className="overflow-x-auto border border-slate-200 rounded-lg">
                        <table className="w-full text-left border-collapse text-xs">
                          <thead>
                            <tr className="bg-slate-50 border-b border-slate-200 text-slate-500 uppercase">
                              <th className="py-2.5 px-3">Nama / NIP</th>
                              <th className="py-2.5 px-3 font-mono">Tanggal</th>
                              <th className="py-2.5 px-3">Kategori</th>
                              <th className="py-2.5 px-3 font-mono">Datang</th>
                              <th className="py-2.5 px-3 font-mono">Pulang</th>
                              <th className="py-2.5 px-3 text-center font-mono text-rose-700">TK</th>
                              <th className="py-2.5 px-3">Bukti Dukung &amp; Status</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100">
                            {filteredSyncRows.slice(0, 140).map((r, i) => {
                              const rowIsTk = isRowTkIndicator(r);
                              const badgeColor =
                                r.absenceStatus === 'TK' || rowIsTk
                                  ? 'bg-rose-100 text-rose-800 border-rose-200'
                                  : r.absenceStatus &&
                                      ['CUTI', 'SAKIT', 'IZIN', 'DL', 'TB'].includes(r.absenceStatus)
                                    ? 'bg-teal-50 text-teal-800 border-teal-200'
                                    : r.absenceStatus === 'TERLAMBAT' || r.absenceStatus === 'PSW'
                                      ? 'bg-amber-50 text-amber-800 border-amber-200'
                                      : 'bg-emerald-50 text-emerald-800 border-emerald-200';
                              return (
                                <tr
                                  key={`${r.nip}-${r.nama}-${r.tanggal}-${i}`}
                                  className={rowIsTk ? 'bg-rose-50/40' : undefined}
                                >
                                  <td className="py-2 px-3">
                                    <p className="font-semibold text-slate-900">{r.nama || '-'}</p>
                                    {r.nip && (
                                      <p className="font-mono text-[11px] text-slate-500">{r.nip}</p>
                                    )}
                                  </td>
                                  <td className="py-2 px-3 font-mono tabular-nums text-slate-700">
                                    {r.tanggal || '-'}
                                  </td>
                                  <td className="py-2 px-3 text-slate-600">{r.sourceCategory}</td>
                                  <td className="py-2 px-3 font-mono tabular-nums text-slate-900">
                                    {r.inTime || '-'}
                                  </td>
                                  <td className="py-2 px-3 font-mono tabular-nums text-slate-900">
                                    {r.outTime || '-'}
                                  </td>
                                  <td className="py-2 px-3 text-center font-mono tabular-nums">
                                    {rowIsTk || (r.tkCount && r.tkCount > 0) ? (
                                      <span className="inline-block px-1.5 py-0.5 rounded bg-rose-100 text-rose-800 font-bold">
                                        {r.tkCount && r.tkCount > 0 ? `${r.tkCount} TK` : 'TK'}
                                      </span>
                                    ) : (
                                      <span className="text-slate-400">-</span>
                                    )}
                                  </td>
                                  <td className="py-2 px-3 text-slate-600">
                                    <div className="flex flex-wrap items-center gap-1.5">
                                      {r.absenceStatus && r.absenceStatus !== 'NONE' && (
                                        <span
                                          className={`inline-block px-1.5 py-0.5 rounded border text-[10px] font-bold ${badgeColor}`}
                                        >
                                          {r.absenceStatus}
                                        </span>
                                      )}
                                      {r.evidenceStatus && (
                                        <span className="text-[11px] font-medium text-slate-800">
                                          {r.evidenceStatus}
                                        </span>
                                      )}
                                      {r.evidenceNote && (
                                        <span className="text-[11px] text-slate-600">
                                          ({r.evidenceNote})
                                        </span>
                                      )}
                                      <span>{r.statusText || '-'}</span>
                                    </div>
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    )}

                    <details className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs text-slate-700">
                      <summary className="cursor-pointer font-semibold text-slate-800">
                        Rincian Pemeriksaan Endpoint &amp; Struktur DOM SIHAWA ({syncResult.diagnostics.length} endpoint)
                      </summary>
                      <div className="mt-2.5 space-y-2">
                        {syncResult.availablePaths.length > 0 && (
                          <p className="text-slate-600">
                            Menu tersedia untuk akun ini:{' '}
                            <span className="font-mono text-slate-800">
                              {syncResult.availablePaths.join(', ')}
                            </span>
                          </p>
                        )}
                        <div className="overflow-x-auto">
                          <table className="w-full text-left border-collapse text-[11px]">
                            <thead>
                              <tr className="border-b border-slate-200 text-slate-500">
                                <th className="py-1.5 pr-3">Endpoint</th>
                                <th className="py-1.5 pr-3">HTTP</th>
                                <th className="py-1.5 pr-3">Baris</th>
                                <th className="py-1.5 pr-3">Judul Halaman</th>
                                <th className="py-1.5 pr-3">Struktur DOM &amp; Selector hx-select</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-200/70">
                              {syncResult.diagnostics.map((d, idx) => (
                                <tr key={`${d.path}-${idx}`}>
                                  <td className="py-1.5 pr-3 font-mono text-slate-800 align-top">
                                    {d.path}
                                    {d.finalPath !== d.path ? ` -> ${d.finalPath}` : ''}
                                  </td>
                                  <td className="py-1.5 pr-3 font-mono align-top">{d.statusCode}</td>
                                  <td className="py-1.5 pr-3 font-mono font-semibold text-slate-800 align-top">
                                    {d.rowCount}
                                  </td>
                                  <td className="py-1.5 pr-3 text-slate-600 align-top">
                                    {d.pageTitle || '-'}
                                  </td>
                                  <td className="py-1.5 pr-3 font-mono text-slate-600 align-top space-y-1">
                                    <div>
                                      {d.tableCount} tabel
                                      {d.headersSample.length > 0
                                        ? ` (${d.headersSample.join(', ')})`
                                        : ''}
                                      {d.detectedAjaxUrls.length > 0
                                        ? ` · AJAX: ${d.detectedAjaxUrls.join(', ')}`
                                        : ''}
                                      {d.formFields && d.formFields.length > 0
                                        ? ` · Form: ${d.formFields.join(', ')}`
                                        : ''}
                                    </div>
                                    {d.domStructure && (
                                      <div className="text-[10px] text-slate-700">
                                        hx-select:{' '}
                                        <span className="font-semibold">
                                          {d.domStructure.activeHxSelect}
                                        </span>{' '}
                                        (
                                        {d.domStructure.hxSelectMatchedInDom
                                          ? `cocok <${d.domStructure.hxSelectElementTag || 'div'}>`
                                          : 'TIDAK COCOK — layout berubah'}
                                        )
                                        {d.domStructure.tables.length > 0 &&
                                          ` · tbody: ${d.domStructure.tables
                                            .map((t) => `${t.id}[${t.rawTrCount} tr]`)
                                            .join(', ')}`}
                                      </div>
                                    )}
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      </div>
                    </details>
                  </>
                ) : (
                  <div className="rounded-lg border border-slate-200 bg-slate-50 p-4 space-y-3 text-xs text-slate-700">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="font-semibold text-slate-900">
                        Ringkasan Pemeriksaan Endpoint &amp; Deteksi Struktur DOM SIHAWA
                      </p>
                      {data?.domStructure && (
                        <span className="text-[11px] font-mono text-slate-600">
                          Dashboard hx-select: {data.domStructure.activeHxSelect} (
                          {data.domStructure.hxSelectMatchedInDom ? 'Cocok' : 'Tidak Cocok'}) ·{' '}
                          {data.domStructure.tables.length} tabel
                        </span>
                      )}
                    </div>
                    {syncResult.availablePaths.length > 0 && (
                      <p className="text-slate-600">
                        Menu tersedia untuk akun ini:{' '}
                        <span className="font-mono text-slate-800">
                          {syncResult.availablePaths.join(', ')}
                        </span>
                      </p>
                    )}
                    <div className="overflow-x-auto">
                      <table className="w-full text-left border-collapse text-[11px]">
                        <thead>
                          <tr className="border-b border-slate-200 text-slate-500">
                            <th className="py-1.5 pr-3">Endpoint</th>
                            <th className="py-1.5 pr-3">HTTP</th>
                            <th className="py-1.5 pr-3">Baris</th>
                            <th className="py-1.5 pr-3">Judul Halaman</th>
                            <th className="py-1.5 pr-3">Diagnosis 0 Baris, Selector hx-select &amp; Struktur DOM</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-200/70">
                          {syncResult.diagnostics.map((d, idx) => (
                            <tr key={`${d.path}-${idx}`}>
                              <td className="py-1.5 pr-3 font-mono text-slate-800 align-top">
                                {d.path}
                                {d.finalPath !== d.path ? ` -> ${d.finalPath}` : ''}
                              </td>
                              <td className="py-1.5 pr-3 font-mono align-top">{d.statusCode}</td>
                              <td className="py-1.5 pr-3 font-mono align-top">{d.rowCount}</td>
                              <td className="py-1.5 pr-3 text-slate-600 align-top">
                                {d.pageTitle || '-'}
                              </td>
                              <td className="py-1.5 pr-3 text-slate-600 align-top space-y-1.5">
                                {d.zeroRowReason && (
                                  <p className="text-[11px] font-medium text-amber-900 bg-amber-50 border border-amber-200 rounded px-2 py-1">
                                    Penyebab 0 baris: {d.zeroRowReason}
                                  </p>
                                )}
                                <div className="font-mono">
                                  {d.tableCount} tabel
                                  {d.headersSample.length > 0
                                    ? ` (${d.headersSample.join(', ')})`
                                    : ''}
                                  {d.detectedAjaxUrls.length > 0
                                    ? ` · AJAX: ${d.detectedAjaxUrls.join(', ')}`
                                    : ''}
                                  {d.formFields && d.formFields.length > 0
                                    ? ` · Form: ${d.formFields.join(', ')}`
                                    : ''}
                                </div>
                                {d.domStructure && (
                                  <div className="text-[10px] font-mono bg-white border border-slate-200 rounded px-2 py-1.5 space-y-1 text-slate-700">
                                    <div>
                                      hx-select:{' '}
                                      <span className="font-semibold text-slate-900">
                                        {d.domStructure.activeHxSelect}
                                      </span>{' '}
                                      {d.domStructure.hxSelectMatchedInDom ? (
                                        <span className="text-emerald-700 font-semibold">
                                          [Cocok di DOM &lt;{d.domStructure.hxSelectElementTag || 'div'}&gt;]
                                        </span>
                                      ) : (
                                        <span className="text-rose-700 font-semibold">
                                          [Tidak ditemukan — layout berubah]
                                        </span>
                                      )}
                                      {d.domStructure.hxTargetSelectors.length > 0 &&
                                        ` · hx-target: ${d.domStructure.hxTargetSelectors.join(', ')}`}
                                      {d.domStructure.hxSwapDirectives.length > 0 &&
                                        ` · hx-swap: ${d.domStructure.hxSwapDirectives.join(', ')}`}
                                    </div>
                                    {d.domStructure.containerIds.length > 0 && (
                                      <div>
                                        Kontainer DOM: {d.domStructure.containerIds.join(', ')}
                                      </div>
                                    )}
                                    {d.domStructure.tables.map((t, tIdx) => (
                                      <div key={`${t.id}-${tIdx}`}>
                                        Tabel #{tIdx + 1}: id={t.id} · tbody {t.rawTrCount} &lt;tr&gt;
                                        {t.emptyStateText ? ` · pesan: "${t.emptyStateText}"` : ''}
                                        {t.sampleFirstRowCells && t.sampleFirstRowCells.length > 0
                                          ? ` · sel[0]: ${t.sampleFirstRowCells.join(' | ')}`
                                          : ''}
                                      </div>
                                    ))}
                                  </div>
                                )}
                                {d.ajaxPreview && (
                                  <p className="text-[10px] font-mono text-sky-900 bg-sky-50 border border-sky-200 rounded px-2 py-1 break-words">
                                    {d.ajaxPreview}
                                  </p>
                                )}
                                {d.bodySnippet && (
                                  <p className="text-[10px] text-slate-500 bg-white/80 border border-slate-200 rounded px-2 py-1 break-words">
                                    {d.bodySnippet}
                                  </p>
                                )}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </section>
    </div>
  );
};
