import React, { useEffect, useMemo, useState } from 'react';
import {
  Search,
  Plus,
  Edit3,
  Trash2,
  CheckCircle2,
  AlertTriangle,
  History,
  X,
  RefreshCw,
  Calculator,
  Globe,
  Printer,
  Download,
} from 'lucide-react';
import {
  ActiveTab,
  AttendancePenalties,
  AuditLogEntry,
  CalculatedEmployeeTPP,
  EmployeeRecord,
  JabatanCategory,
  PeriodReport,
} from '../types/tpp';
import type { SihawaDashboardPayload } from '../types/sihawa';
import {
  JABATAN_CATEGORIES,
  SETDA_UNITS,
  classifyJabatanCategory,
} from '../data/regulasiData';
import {
  isMatchesNovember2026Official,
  isMatchesOktober2026Official,
  isMatchesPemetaanOrder,
} from '../data/setdaOktober2026';
import { formatRupiah } from '../utils/tppCalculator';
import {
  WORKING_HOURS_SE_2026,
  aggregateAttendancePenalties,
  areDailyLogsEqual,
  generateSampleMonthlyLogsFromPenalties,
  getMonthCalendar,
} from '../utils/attendanceCalculator';
import { exportRekapitulasiPDF } from '../utils/exportReports';
import { fetchSihawaDashboardApi } from '../services/sihawaApi';
import { EmployeeEditModal } from './EmployeeEditModal';

const TRACKED_PENALTY_KEYS: Array<keyof AttendancePenalties> = [
  'tk',
  'tl1',
  'tl2',
  'tl3',
  'tl4',
  'tl5',
  'tl6',
  'p1',
  'p2',
  'p3',
  'p4',
  'none',
];

const OFFICIAL_COL_INDICES = [
  '1', '2', '3', '4', '5', '6', '7', '8', '9', '10',
  '11', '12', '13', '14', '16', '17', '18', '19', '20', '21',
  '22', '23', '24', '25', '26', '27', '28', '29', '30',
  '54', '55', '56', '57', '58', '59', '60', '61', '62', '63',
  '64', '65', '66', '67', '68', '69', '70', '71', '72', '73', '74',
];

interface ValidationFormViewProps {
  period: PeriodReport;
  calculated: CalculatedEmployeeTPP[];
  auditLogs: AuditLogEntry[];
  onSaveEmployee: (record: EmployeeRecord) => void;
  onDeleteEmployee: (id: string) => void;
  onSyncFromCalculator: () => void;
  onApplyPemetaanRoster?: () => void;
  onRestoreOktoberOfficial?: () => void;
  onRestoreNovemberOfficial?: () => void;
  onUpdateBkpsdmStatus: (status: 'SESUAI' | 'TIDAK_SESUAI' | 'MENUNGGU') => void;
  onNavigate: (tab: ActiveTab) => void;
  isLoadingData?: boolean;
}

export const ValidationFormView: React.FC<ValidationFormViewProps> = ({
  period,
  calculated,
  auditLogs,
  onSaveEmployee,
  onDeleteEmployee,
  onSyncFromCalculator,
  onApplyPemetaanRoster,
  onRestoreOktoberOfficial,
  onRestoreNovemberOfficial,
  onUpdateBkpsdmStatus,
  onNavigate,
  isLoadingData = false,
}) => {
  const [sheetTab, setSheetTab] = useState<'PNS' | 'PPPK' | 'ALL'>('PNS');
  const matchesPemetaan = useMemo(() => isMatchesPemetaanOrder(period.employees), [period.employees]);
  const matchesOktoberOfficial = useMemo(
    () => isMatchesOktober2026Official(period.employees),
    [period.employees]
  );
  const matchesNovemberOfficial = useMemo(
    () => isMatchesNovember2026Official(period.employees),
    [period.employees]
  );
  const [viewMode, setViewMode] = useState<'RINCI' | 'RINGKAS'>('RINCI');
  const [unitFilter, setUnitFilter] = useState<string>('ALL');
  const [jabatanCatFilter, setJabatanCatFilter] = useState<'ALL' | JabatanCategory>('ALL');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'ISSUES' | 'POTONGAN'>('ALL');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [editingEmp, setEditingEmp] = useState<EmployeeRecord | null | 'NEW'>(null);
  const [historyTarget, setHistoryTarget] = useState<CalculatedEmployeeTPP | null>(null);
  const [syncNotice, setSyncNotice] = useState<string | null>(null);
  const [sihawaData, setSihawaData] = useState<SihawaDashboardPayload | null>(null);
  const [sihawaLoading, setSihawaLoading] = useState<boolean>(false);
  const [sihawaError, setSihawaError] = useState<string | null>(null);

  const loadSihawa = async (forceRefresh = false) => {
    setSihawaLoading(true);
    setSihawaError(null);
    try {
      const payload = await fetchSihawaDashboardApi('1', '1', forceRefresh);
      setSihawaData(payload);
    } catch (err) {
      setSihawaError(
        err instanceof Error ? err.message : 'SIHAWA belum terhubung pada sesi ini.'
      );
    } finally {
      setSihawaLoading(false);
    }
  };

  useEffect(() => {
    void loadSihawa(false);
  }, []);

  const calculatorSyncStats = useMemo(() => {
    const calendar = getMonthCalendar(period.bulan, period.tahun);
    const driftedIds = new Set<string>();
    let loggedCount = 0;

    for (const emp of period.employees) {
      const daysMap = period.dailyLogs[emp.id];
      if (!daysMap) continue;
      loggedCount += 1;
      const calcPenalties = aggregateAttendancePenalties(daysMap, calendar, emp.penalties);
      const hasDiff = TRACKED_PENALTY_KEYS.some(
        (key) => calcPenalties[key] !== emp.penalties[key]
      );
      if (hasDiff) {
        const baselineSample = generateSampleMonthlyLogsFromPenalties(emp.penalties, calendar);
        if (!areDailyLogsEqual(daysMap, baselineSample)) {
          driftedIds.add(emp.id);
        }
      }
    }

    return {
      loggedCount,
      driftedIds,
      driftedCount: driftedIds.size,
      syncedCount: Math.max(0, loggedCount - driftedIds.size),
    };
  }, [period]);

  const matchedSihawaUnit = useMemo(() => {
    if (!sihawaData || unitFilter === 'ALL') return null;
    const target = unitFilter.replace(/^Bagian\s+/i, '').toLowerCase();
    return (
      sihawaData.unitAttendance.find((u) => {
        const clean = u.unit.toLowerCase();
        return clean.includes(target) || target.includes(clean.replace(/^bagian\s+/i, ''));
      }) || null
    );
  }, [sihawaData, unitFilter]);

  const handleSyncCalculator = () => {
    onSyncFromCalculator();
    setSyncNotice(
      `Hasil perhitungan harian ${calculatorSyncStats.loggedCount} ASN dari Kalkulator Absensi berhasil disinkronkan ke Form Validasi.`
    );
    setTimeout(() => setSyncNotice(null), 5000);
  };

  const handleDownloadPdf = async () => {
    setSyncNotice('Menyusun file PDF Form Validasi Legal Landscape...');
    await exportRekapitulasiPDF(
      period,
      filtered,
      sheetTab === 'ALL' ? 'SEPARATE' : sheetTab,
      unitFilter === 'ALL' ? undefined : unitFilter
    );
    setSyncNotice('File PDF Form Validasi Setda ukuran Legal resmi berhasil diunduh.');
    setTimeout(() => setSyncNotice(null), 4000);
  };

  const categoryCounts = useMemo(() => {
    const counts: Record<JabatanCategory, number> = { Struktural: 0, JFT: 0, JFU: 0 };
    for (const e of calculated) {
      const cat = classifyJabatanCategory(e.jabatan, e.kelasJabatan);
      counts[cat] += 1;
    }
    return counts;
  }, [calculated]);

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return calculated.filter((e) => {
      if (sheetTab === 'PNS' && e.kategori === 'PPPK') return false;
      if (sheetTab === 'PPPK' && e.kategori !== 'PPPK') return false;
      if (unitFilter !== 'ALL' && e.unit !== unitFilter) return false;
      if (jabatanCatFilter !== 'ALL') {
        const cat = classifyJabatanCategory(e.jabatan, e.kelasJabatan);
        if (cat !== jabatanCatFilter) return false;
      }
      if (statusFilter === 'ISSUES' && e.isVerified) return false;
      if (statusFilter === 'POTONGAN' && e.jmlPotTpp === 0) return false;
      if (q) {
        const hay = `${e.nama} ${e.nip} ${e.jabatan} ${e.golongan}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [calculated, sheetTab, unitFilter, jabatanCatFilter, statusFilter, searchQuery]);

  const totals = useMemo(() => {
    return filtered.reduce(
      (acc, e) => {
        acc.tppDasar += e.tppDasar;
        acc.kinerja += e.kinerjaMax;
        acc.disiplin += e.disiplinMax;
        acc.potDisiplin += e.potDisiplin;
        acc.potProd += e.potProduktivitas;
        acc.pot100 += e.pot100;
        acc.jmlPotTpp += e.jmlPotTpp;
        acc.totalPot += e.totalPot;
        acc.definitif += e.definitif;
        acc.tppPltDasar += e.plt?.tppPltDasar ?? 0;
        acc.plt20 += e.plt20;
        acc.potPlt += e.potPlt;
        acc.pltBersih += e.pltBersih;
        acc.bruto += e.bruto;
        acc.pph21 += e.pph21;
        acc.bpjs += e.bpjs;
        acc.tptgr += e.tptgr;
        acc.jmlPotPajak += e.jmlPotonganPajak;
        acc.netto += e.jumlahTerima;
        return acc;
      },
      {
        tppDasar: 0,
        kinerja: 0,
        disiplin: 0,
        potDisiplin: 0,
        potProd: 0,
        pot100: 0,
        jmlPotTpp: 0,
        totalPot: 0,
        definitif: 0,
        tppPltDasar: 0,
        plt20: 0,
        potPlt: 0,
        pltBersih: 0,
        bruto: 0,
        pph21: 0,
        bpjs: 0,
        tptgr: 0,
        jmlPotPajak: 0,
        netto: 0,
      }
    );
  }, [filtered]);

  const pnsCount = calculated.filter((e) => e.kategori !== 'PPPK').length;
  const pppkCount = calculated.filter((e) => e.kategori === 'PPPK').length;

  const historyLogsForTarget = useMemo(() => {
    if (!historyTarget) return [];
    return auditLogs.filter(
      (l) =>
        l.employeeId === historyTarget.id ||
        (l.nip && l.nip === historyTarget.nip) ||
        l.employeeName.toLowerCase() === historyTarget.nama.toLowerCase()
    );
  }, [historyTarget, auditLogs]);

  const nz = (v: number) => (v > 0 ? String(v) : '');
  const moneyDash = (v: number) => (v > 0 ? formatRupiah(v) : '-');
  const sheetLabelText =
    sheetTab === 'PNS'
      ? `PNS & CPNS (${filtered.length} ASN)`
      : sheetTab === 'PPPK'
        ? `PPPK (${filtered.length} ASN)`
        : `PNS, CPNS & PPPK (${filtered.length} ASN)`;
  const statusBkpsdm = period.signatories.statusValidasiBkpsdm;

  return (
    <div className="space-y-4">
      {/* Panel Integrasi Kalkulator Absensi & SIHAWA Lombok Barat */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="rounded-xl border border-slate-200 bg-white p-4 flex flex-col justify-between gap-3">
          <div className="flex items-start justify-between gap-3">
            <div className="space-y-1">
              <div className="flex items-center gap-2 text-xs font-bold text-slate-900">
                <Calculator className="h-4 w-4 text-sky-700 shrink-0" />
                <span>Integrasi Kalkulator Absensi ({period.label})</span>
              </div>
              <p className="text-xs text-slate-600">
                Log harian tersedia untuk{' '}
                <strong className="font-mono tabular-nums text-slate-900">
                  {calculatorSyncStats.loggedCount}/{period.employees.length}
                </strong>{' '}
                ASN ·{' '}
                {calculatorSyncStats.driftedCount > 0 ? (
                  <span className="font-semibold text-amber-700">
                    {calculatorSyncStats.driftedCount} ASN perlu sinkronisasi potongan
                  </span>
                ) : (
                  <span className="font-semibold text-emerald-700">
                    Seluruh potongan disiplin sudah selaras
                  </span>
                )}
              </p>
              <p className="text-[11px] text-slate-500">
                Jam Kerja SE {WORKING_HOURS_SE_2026.seNumber}:{' '}
                <span className="font-mono font-semibold text-slate-700">Sen–Kam 07:46–16:15</span> ·{' '}
                <span className="font-mono font-semibold text-slate-700">Jum 07:46–16:45 WITA</span>
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleSyncCalculator}
              className={`inline-flex items-center gap-1.5 h-8 px-3 rounded-lg text-xs font-semibold text-white transition-colors ${
                calculatorSyncStats.driftedCount > 0
                  ? 'bg-amber-600 hover:bg-amber-700'
                  : 'bg-sky-700 hover:bg-sky-800'
              }`}
            >
              <RefreshCw className="h-3.5 w-3.5" />
              <span>Sinkronkan Kalkulator -&gt; Form Validasi</span>
            </button>
            <button
              type="button"
              onClick={() => onNavigate('kalkulator')}
              className="h-8 px-3 rounded-lg border border-slate-200 bg-white text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              Buka Kalkulator
            </button>
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4 flex flex-col justify-between gap-3">
          <div className="flex items-start justify-between gap-3">
            <div className="space-y-1 min-w-0">
              <div className="flex items-center gap-2 text-xs font-bold text-slate-900">
                <Globe className="h-4 w-4 text-sky-700 shrink-0" />
                <span>Koneksi Live Portal SIHAWA (sihawa.lombokbaratkab.go.id)</span>
              </div>
              {sihawaLoading ? (
                <p className="text-xs text-slate-500">Memuat ringkasan presensi Setda dari SIHAWA...</p>
              ) : sihawaData ? (
                <p className="text-xs text-slate-600 font-mono tabular-nums">
                  {matchedSihawaUnit ? (
                    <>
                      Unit {matchedSihawaUnit.unit}:{' '}
                      <strong className="text-slate-900">
                        {matchedSihawaUnit.hadir}/{matchedSihawaUnit.total}
                      </strong>{' '}
                      hadir ({matchedSihawaUnit.persentase.toFixed(1)}%) ·{' '}
                      <strong className="text-sky-800">{matchedSihawaUnit.status}</strong>
                    </>
                  ) : (
                    <>
                      Setda TPP SIHAWA:{' '}
                      <strong className="text-slate-900">{sihawaData.summary.totalPegawai}</strong>{' '}
                      ASN · Hadir{' '}
                      <strong className="text-emerald-700">
                        {sihawaData.summary.presensiHariIni} ({sihawaData.summary.tingkatKehadiranPct.toFixed(1)}%)
                      </strong>{' '}
                      · Telat <strong className="text-amber-700">{sihawaData.summary.terlambat}</strong>
                    </>
                  )}
                </p>
              ) : (
                <p className="text-xs text-slate-500 truncate">
                  {sihawaError || 'Belum terhubung ke proxy SIHAWA.'}
                </p>
              )}
            </div>
            <button
              type="button"
              onClick={() => void loadSihawa(true)}
              disabled={sihawaLoading}
              className="p-1.5 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50 disabled:opacity-60 shrink-0"
              title="Segarkan ringkasan SIHAWA"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${sihawaLoading ? 'animate-spin' : ''}`} />
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => onNavigate('sihawa')}
              className="h-8 px-3 rounded-lg border border-slate-200 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              Tarik Presensi SIHAWA
            </button>
            <button
              type="button"
              onClick={() => onNavigate('validasi-cetak')}
              className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg bg-slate-900 text-xs font-semibold text-white hover:bg-slate-800"
            >
              <Printer className="h-3.5 w-3.5" />
              <span>Buka Form Validasi Siap Cetak</span>
            </button>
          </div>
        </div>
      </div>

      {syncNotice && (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2.5 flex items-center gap-2 text-xs font-medium text-emerald-900">
          <CheckCircle2 className="h-4 w-4 text-emerald-700 shrink-0" />
          <span>{syncNotice}</span>
        </div>
      )}

      {/* Toolbar */}
      <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-4">
        <div className="flex flex-col xl:flex-row xl:items-center xl:justify-between gap-3">
          {/* Segmented Tabs matching Form Validasi Sheets + View Mode */}
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex items-center gap-1 p-1 rounded-lg bg-slate-100">
              <button
                type="button"
                onClick={() => setSheetTab('ALL')}
                className={`px-3.5 py-1.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                  sheetTab === 'ALL'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {period.id <= '2026-11' ? 'Semua ASN' : 'Semua ASN · Pemetaan'} ({calculated.length})
              </button>
              <button
                type="button"
                onClick={() => setSheetTab('PNS')}
                className={`px-3.5 py-1.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                  sheetTab === 'PNS'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Lembar PNS &amp; CPNS ({pnsCount})
              </button>
              <button
                type="button"
                onClick={() => setSheetTab('PPPK')}
                className={`px-3.5 py-1.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                  sheetTab === 'PPPK'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Lembar PPPK ({pppkCount})
              </button>
            </div>
            {onRestoreOktoberOfficial && (
              <button
                type="button"
                onClick={() => {
                  onRestoreOktoberOfficial();
                  setSyncNotice(
                    'Form Validasi Oktober 2026 telah diselaraskan dengan dokumen resmi Setda (111 PNS/CPNS + 18 PPPK).'
                  );
                  setTimeout(() => setSyncNotice(null), 5000);
                }}
                className={`inline-flex items-center gap-1.5 h-8 px-3 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                  matchesOktoberOfficial
                    ? 'border border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                    : 'bg-amber-600 text-white hover:bg-amber-700'
                }`}
              >
                <RefreshCw className="h-3.5 w-3.5" />
                <span>
                  {matchesOktoberOfficial
                    ? 'Data Resmi Okt-26 Aktif (129 ASN)'
                    : 'Pulihkan Data Resmi Okt-26'}
                </span>
              </button>
            )}
            {onRestoreNovemberOfficial && (
              <button
                type="button"
                onClick={() => {
                  onRestoreNovemberOfficial();
                  setSyncNotice(
                    'Form Validasi November 2026 telah diselaraskan dengan dokumen resmi Setda (110 PNS + 18 PPPK = 128 ASN penerima TPP).'
                  );
                  setTimeout(() => setSyncNotice(null), 5000);
                }}
                className={`inline-flex items-center gap-1.5 h-8 px-3 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                  matchesNovemberOfficial
                    ? 'border border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                    : 'bg-amber-600 text-white hover:bg-amber-700'
                }`}
              >
                <RefreshCw className="h-3.5 w-3.5" />
                <span>
                  {matchesNovemberOfficial
                    ? 'Data Resmi Nov-26 Aktif (128 ASN)'
                    : 'Pulihkan Data Resmi Nov-26'}
                </span>
              </button>
            )}
            {onApplyPemetaanRoster && (
              <button
                type="button"
                onClick={() => {
                  onApplyPemetaanRoster();
                  setSyncNotice(
                    'Urutan dan daftar pegawai Form Validasi telah diselaraskan dengan Pemetaan Setda November 2026 (kolom Apel Pagi dikosongkan).'
                  );
                  setTimeout(() => setSyncNotice(null), 5000);
                }}
                className={`inline-flex items-center gap-1.5 h-8 px-3 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                  matchesPemetaan
                    ? 'border border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                    : 'bg-amber-600 text-white hover:bg-amber-700'
                }`}
              >
                <RefreshCw className="h-3.5 w-3.5" />
                <span>
                  {matchesPemetaan ? 'Urutan Pemetaan Nov-26 Aktif' : 'Sesuaikan Urutan Pemetaan Nov-26'}
                </span>
              </button>
            )}

            <div className="inline-flex items-center gap-1 p-1 rounded-lg bg-slate-100">
              <button
                type="button"
                onClick={() => setViewMode('RINCI')}
                className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                  viewMode === 'RINCI'
                    ? 'bg-sky-700 text-white shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Format Rinci (50 Kolom)
              </button>
              <button
                type="button"
                onClick={() => setViewMode('RINGKAS')}
                className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                  viewMode === 'RINGKAS'
                    ? 'bg-sky-700 text-white shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Tampilan Ringkas
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <div className="relative flex-1 sm:w-56">
              <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Cari nama, NIP, jabatan..."
                className="w-full h-9 pl-9 pr-3 rounded-lg border border-slate-200 text-xs sm:text-sm focus:border-sky-600 focus:outline-none"
              />
            </div>

            <select
              aria-label="Filter Kategori Jabatan"
              value={jabatanCatFilter}
              onChange={(e) => setJabatanCatFilter(e.target.value as 'ALL' | JabatanCategory)}
              className="h-9 rounded-lg border border-slate-200 bg-white px-3 text-xs sm:text-sm text-slate-700 focus:border-sky-600 focus:outline-none"
            >
              <option value="ALL">Semua Kategori Jabatan</option>
              {JABATAN_CATEGORIES.map((cat) => (
                <option key={cat} value={cat}>
                  {cat} ({categoryCounts[cat]})
                </option>
              ))}
            </select>

            <select
              aria-label="Filter Bagian Unit Kerja"
              value={unitFilter}
              onChange={(e) => setUnitFilter(e.target.value)}
              className="h-9 rounded-lg border border-slate-200 bg-white px-3 text-xs sm:text-sm text-slate-700 focus:border-sky-600 focus:outline-none"
            >
              <option value="ALL">Semua Bagian</option>
              {SETDA_UNITS.map((u) => (
                <option key={u} value={u}>
                  {u}
                </option>
              ))}
            </select>

            <select
              aria-label="Filter Status Verifikasi"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as 'ALL' | 'ISSUES' | 'POTONGAN')}
              className="h-9 rounded-lg border border-slate-200 bg-white px-3 text-xs sm:text-sm text-slate-700 focus:border-sky-600 focus:outline-none"
            >
              <option value="ALL">Semua Status</option>
              <option value="POTONGAN">Ada Potongan Disiplin/SKP</option>
              <option value="ISSUES">Ada Temuan Verifikasi</option>
            </select>

            <button
              type="button"
              onClick={() => void handleDownloadPdf()}
              className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg border border-slate-200 bg-white text-xs sm:text-sm font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
            >
              <Download className="h-4 w-4 text-slate-700" />
              <span>Unduh PDF</span>
            </button>

            <button
              type="button"
              onClick={() => onNavigate('validasi-cetak')}
              className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg border border-slate-200 bg-white text-xs sm:text-sm font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
            >
              <Printer className="h-4 w-4 text-sky-700" />
              <span>Siap Cetak</span>
            </button>

            <button
              type="button"
              onClick={() => setEditingEmp('NEW')}
              className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg bg-sky-700 text-xs sm:text-sm font-medium text-white hover:bg-sky-800 whitespace-nowrap shrink-0"
            >
              <Plus className="h-4 w-4" />
              <span>Tambah ASN</span>
            </button>
          </div>
        </div>

        {/* Quick Kategori Jabatan Filter Tabs + Summary */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-3 text-xs text-slate-500">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-medium text-slate-600">Kelompok Jabatan:</span>
            {(['ALL', ...JABATAN_CATEGORIES] as const).map((cat) => {
              const active = jabatanCatFilter === cat;
              const label =
                cat === 'ALL'
                  ? `Semua (${calculated.length})`
                  : `${cat} (${categoryCounts[cat]})`;
              return (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setJabatanCatFilter(cat)}
                  className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                    active
                      ? 'bg-slate-900 text-white'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200 hover:text-slate-900'
                  }`}
                >
                  {label}
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center gap-4">
            <span>
              Periode: <strong className="text-slate-800">{period.label}</strong> · Menampilkan{' '}
              <strong className="font-mono tabular-nums text-slate-800">{filtered.length}</strong> ASN
            </span>
            <span className="font-mono tabular-nums">
              Total Netto:{' '}
              <strong className="text-sky-800">Rp {formatRupiah(totals.netto)}</strong>
            </span>
          </div>
        </div>
      </div>

      {/* Main Data Presentation */}
      {viewMode === 'RINCI' ? (
        <div className="rounded-xl border border-slate-300 bg-white overflow-hidden shadow-xs">
          <div className="px-4 py-2 bg-sky-50 border-b border-sky-200 flex flex-wrap items-center justify-between gap-2 text-xs text-sky-950">
            <span className="font-medium">
              Format Rinci Resmi (50 Kolom) · Kolom <strong>NO, NAMA &amp; NIP</strong> terkunci di kiri — geser tabel ke kanan untuk melihat potongan disiplin, PLT, pajak, dan jumlah terima.
            </span>
            <button
              type="button"
              onClick={() => setViewMode('RINGKAS')}
              className="font-semibold text-sky-800 underline hover:text-sky-950 shrink-0"
            >
              Ganti ke Tampilan Ringkas
            </button>
          </div>
          <div className="overflow-x-auto">
            <div className="min-w-[2750px] p-4 sm:p-5 text-black font-sans">
            {/* Kop Surat Resmi Setda Lombok Barat */}
            <div className="relative flex items-center justify-center pb-2 border-b-[3px] border-double border-black">
              <img
                src="/assets/aistudio/logo_lobar_5ed90816.jpg"
                alt="Logo Kabupaten Lombok Barat"
                referrerPolicy="no-referrer"
                className="h-14 w-12 object-contain absolute left-2 top-0"
              />
              <div className="text-center leading-tight">
                <p className="text-[12px] font-bold tracking-wide">
                  PEMERINTAH KABUPATEN LOMBOK BARAT
                </p>
                <p className="text-[15px] font-extrabold tracking-wide">
                  SEKRETARIAT DAERAH
                </p>
                <p className="text-[10px]">
                  Jalan Soekarno Hatta Giri Menang Kode Pos : 83363 Telp &amp; Fax : (0370) 6183006
                </p>
              </div>
            </div>

            {/* Judul Dokumen */}
            <div className="text-center py-2">
              <p className="text-[12px] font-bold tracking-wide">
                DAFTAR REKAPITULASI PENERIMAAN TPP ASN KABUPATEN LOMBOK BARAT
              </p>
            </div>

            {/* Sub-header Perangkat Daerah, Bulan & Lembar */}
            <div className="flex items-end justify-between text-[11px] font-bold pb-2 leading-snug">
              <div>
                <p>
                  PERANGKAT DAERAH : SEKRETARIAT DAERAH
                  {unitFilter !== 'ALL' ? ` (${unitFilter.toUpperCase()})` : ''}
                </p>
                <p>BULAN : {period.label.toUpperCase()}</p>
              </div>
              <p>LEMBAR : {sheetLabelText}</p>
            </div>

            {/* Tabel Rinci Resmi 50 Kolom (Indeks 1..74) + Kolom Aksi Interaktif */}
            <table className="w-full border-collapse border border-black text-[11px] leading-snug">
              <thead>
                {/* Row 1 */}
                <tr className="font-bold text-center text-[10px] bg-slate-50">
                  <th
                    rowSpan={3}
                    className="border border-black px-1.5 py-1.5 w-[42px] min-w-[42px] bg-slate-100 md:sticky md:left-0 md:z-20"
                  >
                    NO
                  </th>
                  <th
                    rowSpan={3}
                    colSpan={2}
                    className="border border-black px-2 py-1.5 bg-slate-100 md:sticky md:left-[42px] md:z-20 md:shadow-[2px_0_5px_-2px_rgba(0,0,0,0.16)]"
                  >
                    NAMA / NIP
                  </th>
                  <th rowSpan={3} className="border border-black px-1.5 py-1.5 w-12">
                    GOL.
                  </th>
                  <th rowSpan={3} className="border border-black px-2 py-1.5 min-w-[230px]">
                    JABATAN
                  </th>
                  <th rowSpan={3} className="border border-black px-1.5 py-1.5 w-10">
                    KLS
                  </th>
                  <th rowSpan={3} className="border border-black px-1 py-1 w-16">
                    TPP ASN
                    <br />
                    (Rp.)
                  </th>
                  <th rowSpan={3} className="border border-black px-1 py-1 w-16">
                    KINERJA
                  </th>
                  <th rowSpan={3} className="border border-black px-1 py-1 w-16">
                    DISIPLIN
                  </th>
                  <th rowSpan={3} className="border border-black px-1 py-1 w-12">
                    SKP
                  </th>
                  <th
                    colSpan={19}
                    className="border border-black px-1 py-0.5 bg-[#00b0f0] text-black"
                  >
                    KINERJA, KEDISIPLINAN DAN KEPATUHAN
                  </th>
                  <th rowSpan={3} className="border border-black px-1 py-1 w-14">
                    POT.
                    <br />
                    DISIPLIN
                  </th>
                  <th rowSpan={3} className="border border-black px-1 py-1 w-12">
                    POT.
                    <br />
                    PROD.
                  </th>
                  <th rowSpan={3} className="border border-black px-1 py-1 w-12 bg-[#f3e8ff]">
                    POT.
                    <br />
                    100%
                  </th>
                  <th rowSpan={3} className="border border-black px-1 py-1 w-14">
                    JML POT.
                    <br />
                    TPP
                  </th>
                  <th rowSpan={3} className="border border-black px-1 py-1 w-14 bg-[#fef9c3]">
                    TOTAL
                    <br />
                    POT.
                  </th>
                  <th
                    colSpan={8}
                    className="border border-black px-1 py-0.5 bg-[#00b0f0] text-black"
                  >
                    PEROLEHAN (Rp)
                  </th>
                  <th colSpan={6} className="border border-black px-1 py-0.5">
                    POTONGAN
                  </th>
                  <th rowSpan={3} className="border border-black px-1 py-1 w-16">
                    JUMLAH
                    <br />
                    TERIMA
                  </th>
                  <th rowSpan={3} className="border border-black px-1 py-1 w-7">
                    TTD
                  </th>
                  <th
                    rowSpan={4}
                    className="border border-black px-1.5 py-1 bg-slate-900 text-white w-24"
                  >
                    VERIFIKASI
                    <br />
                    &amp; AKSI
                  </th>
                </tr>

                {/* Row 2 */}
                <tr className="font-bold text-center">
                  <th colSpan={4} className="border border-black px-0.5 py-0.5">
                    TMK
                  </th>
                  <th
                    colSpan={6}
                    className="border border-black px-0.5 py-0.5 bg-[#0070c0] text-white"
                    title="Keterlambatan dihitung setelah pukul 07:46 WITA (SE 000.8/12/SETDA/ORG/IX/2026)"
                  >
                    TERLAMBAT DATANG
                  </th>
                  <th
                    colSpan={5}
                    className="border border-black px-0.5 py-0.5 bg-[#0070c0] text-white"
                    title="Pulang Sebelum Waktunya: Senin–Kamis < 16.15 WITA, Jumat < 16.45 WITA"
                  >
                    PULANG SBLM
                    <br />
                    WAKTUNYA
                  </th>
                  <th
                    colSpan={4}
                    className="border border-black px-0.5 py-0.5 bg-[#0070c0] text-white"
                  >
                    KEPATUHAN
                  </th>
                  <th rowSpan={2} className="border border-black px-1 py-1 bg-[#00b0f0] w-16">
                    DEFINITIF
                  </th>
                  <th colSpan={7} className="border border-black px-1 py-0.5 bg-[#00b0f0]">
                    PLT/PLH
                  </th>
                  <th rowSpan={2} className="border border-black px-1 py-1 w-16">
                    BRUTO (Rp)
                  </th>
                  <th rowSpan={2} className="border border-black px-1 py-1 w-14">
                    PPH 21
                  </th>
                  <th rowSpan={2} className="border border-black px-1 py-1 w-8">
                    %
                  </th>
                  <th rowSpan={2} className="border border-black px-1 py-1 w-14">
                    BPJS (Rp)
                  </th>
                  <th rowSpan={2} className="border border-black px-1 py-1 w-9">
                    TPTG
                    <br />
                    R
                  </th>
                  <th rowSpan={2} className="border border-black px-1 py-1 w-14">
                    JML POT.
                  </th>
                </tr>

                {/* Row 3 */}
                <tr className="font-bold text-center text-[9.5px]">
                  <th className="border border-black px-1 py-1 bg-[#0070c0] text-white w-8">
                    &gt;12
                  </th>
                  <th className="border border-black px-1 py-1 bg-[#0f172a] text-white w-8">
                    TK
                  </th>
                  <th className="border border-black px-1 py-1 bg-[#dc2626] text-white w-8">
                    TMKC
                  </th>
                  <th
                    className="border border-black px-1 py-1 bg-[#0070c0] text-white w-9"
                    title="Tidak Mengikuti Apel Pagi (Jam Masuk SE: 07:46 WITA)"
                  >
                    APEL
                  </th>
                  <th
                    className="border border-black px-1 py-1 bg-[#0070c0] text-white w-7"
                    title="TL1: Terlambat 07:47–08:00 WITA (tepat waktu ≤ 07:46)"
                  >
                    TL1
                  </th>
                  <th
                    className="border border-black px-1 py-1 bg-[#0070c0] text-white w-7"
                    title="TL2: Terlambat 08.01–08.30 WITA"
                  >
                    TL2
                  </th>
                  <th
                    className="border border-black px-1 py-1 bg-[#0070c0] text-white w-7"
                    title="TL3: Terlambat 08.31–09.00 WITA"
                  >
                    TL3
                  </th>
                  <th
                    className="border border-black px-1 py-1 bg-[#0070c0] text-white w-7"
                    title="TL4: Terlambat 09.01–10.00 WITA"
                  >
                    TL4
                  </th>
                  <th
                    className="border border-black px-1 py-1 bg-[#0070c0] text-white w-7"
                    title="TL5: Terlambat 10.01–12.00 WITA"
                  >
                    TL5
                  </th>
                  <th
                    className="border border-black px-1 py-1 bg-[#0070c0] text-white w-7"
                    title="TL6: Terlambat >= 12.01 WITA"
                  >
                    TL6
                  </th>
                  <th
                    className="border border-black px-1 py-1 bg-[#0070c0] text-white w-7"
                    title="P1 (<= 30 mnt): Sen–Kam 15.45–16.14 · Jum 16.15–16.44"
                  >
                    P1
                  </th>
                  <th
                    className="border border-black px-1 py-1 bg-[#0070c0] text-white w-7"
                    title="P2 (31–60 mnt): Sen–Kam 15.15–15.44 · Jum 15.45–16.14"
                  >
                    P2
                  </th>
                  <th
                    className="border border-black px-1 py-1 bg-[#0070c0] text-white w-7"
                    title="P3 (61–90 mnt): Sen–Kam 14.45–15.14 · Jum 15.15–15.44"
                  >
                    P3
                  </th>
                  <th
                    className="border border-black px-1 py-1 bg-[#0070c0] text-white w-7"
                    title="P4 (> 90 mnt): Sen–Kam < 14.45 · Jum < 15.15"
                  >
                    P4
                  </th>
                  <th
                    className="border border-black px-1 py-1 bg-[#fde047] text-black w-10"
                    title="NONE: Tidak absen pulang tanpa alasan sah"
                  >
                    NONE
                  </th>
                  <th className="border border-black px-1 py-1 bg-[#0070c0] text-white w-7">
                    TU
                  </th>
                  <th className="border border-black px-1 py-1 bg-[#0070c0] text-white w-8">
                    LHK
                  </th>
                  <th className="border border-black px-1 py-1 bg-[#0070c0] text-white w-8">
                    SRT
                  </th>
                  <th className="border border-black px-1 py-1 bg-[#0070c0] text-white w-8">
                    TPT
                  </th>
                  <th className="border border-black px-1 py-1 bg-[#00b0f0] w-12">
                    KIN
                  </th>
                  <th className="border border-black px-1 py-1 bg-[#00b0f0] w-10">
                    POT %
                  </th>
                  <th className="border border-black px-1.5 py-1 bg-[#00b0f0] min-w-[140px]">
                    JAB PLT
                  </th>
                  <th className="border border-black px-1.5 py-1 bg-[#00b0f0] min-w-[85px]">
                    TPP PLT
                  </th>
                  <th className="border border-black px-1.5 py-1 bg-[#00b0f0] min-w-[80px]">
                    20%
                  </th>
                  <th className="border border-black px-1.5 py-1 bg-[#00b0f0] min-w-[75px]">
                    POT PLT
                  </th>
                  <th className="border border-black px-1.5 py-1 bg-[#00b0f0] min-w-[85px]">
                    BERSIH
                  </th>
                </tr>

                {/* Row 4: Indeks Kolom Resmi 1..74 */}
                <tr className="text-center font-semibold text-[9.5px] bg-slate-50">
                  {OFFICIAL_COL_INDICES.map((colIdx, colPos) => {
                    const stickyClass =
                      colPos === 0
                        ? 'bg-slate-100 md:sticky md:left-0 md:z-20'
                        : colPos === 1
                          ? 'bg-slate-100 md:sticky md:left-[42px] md:z-20'
                          : colPos === 2
                            ? 'bg-slate-100 md:sticky md:left-[272px] md:z-20 md:shadow-[2px_0_5px_-2px_rgba(0,0,0,0.16)]'
                            : '';
                    return (
                      <th key={colIdx} className={`border border-black px-1 py-1 ${stickyClass}`}>
                        {colIdx}
                      </th>
                    );
                  })}
                </tr>
              </thead>

              <tbody>
                {filtered.length === 0 ? (
                  <tr>
                    <td colSpan={51} className="border border-black py-10 text-center text-xs text-slate-600">
                      {isLoadingData
                        ? 'Memuat data Form Validasi ASN dari database...'
                        : 'Tidak ada data pegawai yang sesuai dengan filter pencarian.'}
                    </td>
                  </tr>
                ) : (
                  filtered.map((emp, i) => {
                    const hasDrift = calculatorSyncStats.driftedIds.has(emp.id);
                    const empLogCount = auditLogs.filter(
                      (l) => l.employeeId === emp.id || (l.nip && l.nip === emp.nip)
                    ).length;

                    return (
                      <tr
                        key={emp.id}
                        className="group odd:bg-white even:bg-slate-50/80 hover:bg-sky-50/90 transition-colors"
                      >
                        <td className="border border-black px-1.5 py-1.5 text-center tabular-nums w-[42px] min-w-[42px] bg-white group-even:bg-slate-50 group-hover:bg-sky-50 md:sticky md:left-0 md:z-10">
                          {i + 1}
                        </td>
                        <td className="border border-black px-2 py-1.5 w-[230px] min-w-[230px] font-semibold bg-white group-even:bg-slate-50 group-hover:bg-sky-50 md:sticky md:left-[42px] md:z-10">
                          <div>{emp.nama}</div>
                          {hasDrift && (
                            <span className="inline-block mt-0.5 text-[9.5px] font-semibold text-amber-700">
                              Kalkulator berubah
                            </span>
                          )}
                        </td>
                        <td className="border border-black px-2 py-1.5 text-center font-mono tabular-nums whitespace-nowrap w-[152px] min-w-[152px] bg-white group-even:bg-slate-50 group-hover:bg-sky-50 md:sticky md:left-[272px] md:z-10 md:shadow-[2px_0_5px_-2px_rgba(0,0,0,0.12)]">
                          {emp.nip}
                        </td>
                        <td className="border border-black px-1.5 py-1.5 text-center whitespace-nowrap">
                          {emp.golongan}
                        </td>
                        <td className="border border-black px-2 py-1.5 min-w-[230px]">{emp.jabatan}</td>
                        <td className="border border-black px-1 py-1 text-center tabular-nums">
                          {emp.kelasJabatan}
                        </td>
                        <td className="border border-black px-1 py-1 text-right tabular-nums">
                          {formatRupiah(emp.tppDasar)}
                        </td>
                        <td className="border border-black px-1 py-1 text-right tabular-nums">
                          {formatRupiah(emp.kinerjaMax)}
                        </td>
                        <td className="border border-black px-1 py-1 text-right tabular-nums">
                          {formatRupiah(emp.disiplinMax)}
                        </td>
                        <td
                          className={`border border-black px-1 py-1 text-center ${
                            emp.potProduktivitas > 0 ? 'text-rose-700 font-semibold' : ''
                          }`}
                        >
                          {emp.skp}
                        </td>

                        {/* Kolom 11..30 */}
                        <td className="border border-black px-0.5 py-1 text-center tabular-nums">
                          {nz(emp.penalties.tmkLebih12)}
                        </td>
                        <td className="border border-black px-0.5 py-1 text-center tabular-nums">
                          {nz(emp.penalties.tk)}
                        </td>
                        <td className="border border-black px-0.5 py-1 text-center tabular-nums">
                          {nz(emp.penalties.tmkc)}
                        </td>
                        <td className="border border-black px-0.5 py-1 text-center tabular-nums">
                          {nz(emp.penalties.apel)}
                        </td>
                        <td className="border border-black px-0.5 py-1 text-center tabular-nums">
                          {nz(emp.penalties.tl1)}
                        </td>
                        <td className="border border-black px-0.5 py-1 text-center tabular-nums">
                          {nz(emp.penalties.tl2)}
                        </td>
                        <td className="border border-black px-0.5 py-1 text-center tabular-nums">
                          {nz(emp.penalties.tl3)}
                        </td>
                        <td className="border border-black px-0.5 py-1 text-center tabular-nums">
                          {nz(emp.penalties.tl4)}
                        </td>
                        <td className="border border-black px-0.5 py-1 text-center tabular-nums">
                          {nz(emp.penalties.tl5)}
                        </td>
                        <td className="border border-black px-0.5 py-1 text-center tabular-nums">
                          {nz(emp.penalties.tl6)}
                        </td>
                        <td className="border border-black px-0.5 py-1 text-center tabular-nums">
                          {nz(emp.penalties.p1)}
                        </td>
                        <td className="border border-black px-0.5 py-1 text-center tabular-nums">
                          {nz(emp.penalties.p2)}
                        </td>
                        <td className="border border-black px-0.5 py-1 text-center tabular-nums">
                          {nz(emp.penalties.p3)}
                        </td>
                        <td className="border border-black px-0.5 py-1 text-center tabular-nums">
                          {nz(emp.penalties.p4)}
                        </td>
                        <td className="border border-black px-0.5 py-1 text-center tabular-nums">
                          {nz(emp.penalties.none)}
                        </td>
                        <td className="border border-black px-0.5 py-1 text-center tabular-nums">
                          {nz(emp.penalties.tu)}
                        </td>
                        <td className="border border-black px-0.5 py-1 text-center tabular-nums">
                          {nz(emp.penalties.lhk)}
                        </td>
                        <td className="border border-black px-0.5 py-1 text-center tabular-nums">
                          {nz(emp.penalties.srt)}
                        </td>
                        <td className="border border-black px-0.5 py-1 text-center tabular-nums">
                          {nz(emp.penalties.tpt)}
                        </td>

                        {/* Potongan TPP 54..58 */}
                        <td className="border border-black px-1 py-1 text-right tabular-nums">
                          {moneyDash(emp.potDisiplin)}
                        </td>
                        <td className="border border-black px-1 py-1 text-right tabular-nums">
                          {moneyDash(emp.potProduktivitas)}
                        </td>
                        <td className="border border-black px-1 py-1 text-right tabular-nums">
                          {moneyDash(emp.pot100)}
                        </td>
                        <td className="border border-black px-1 py-1 text-right tabular-nums">
                          {moneyDash(emp.jmlPotTpp)}
                        </td>
                        <td className="border border-black px-1 py-1 text-right tabular-nums">
                          {moneyDash(emp.totalPot)}
                        </td>

                        {/* Perolehan 59..66 */}
                        <td className="border border-black px-1 py-1 text-right tabular-nums">
                          {emp.definitif > 0 ? formatRupiah(emp.definitif) : '-'}
                        </td>
                        <td className="border border-black px-0.5 py-1 text-center">
                          {emp.plt ? emp.plt.skpPlt : ''}
                        </td>
                        <td className="border border-black px-0.5 py-1 text-center tabular-nums">
                          {emp.plt ? (emp.plt.potPltPersen > 0 ? `${emp.plt.potPltPersen}%` : '-') : ''}
                        </td>
                        <td className="border border-black px-1 py-1">
                          {emp.plt ? emp.plt.jabatanPlt : ''}
                        </td>
                        <td className="border border-black px-1 py-1 text-right tabular-nums">
                          {emp.plt ? formatRupiah(emp.plt.tppPltDasar) : ''}
                        </td>
                        <td className="border border-black px-1 py-1 text-right tabular-nums">
                          {moneyDash(emp.plt20)}
                        </td>
                        <td className="border border-black px-1 py-1 text-right tabular-nums">
                          {moneyDash(emp.potPlt)}
                        </td>
                        <td className="border border-black px-1 py-1 text-right tabular-nums">
                          {moneyDash(emp.pltBersih)}
                        </td>

                        {/* Potongan Pajak & Terima 67..74 */}
                        <td className="border border-black px-1 py-1 text-right tabular-nums">
                          {emp.bruto > 0 ? formatRupiah(emp.bruto) : '-'}
                        </td>
                        <td className="border border-black px-1 py-1 text-right tabular-nums">
                          {moneyDash(emp.pph21)}
                        </td>
                        <td className="border border-black px-0.5 py-1 text-center tabular-nums">
                          {emp.pph21Tarif}%
                        </td>
                        <td className="border border-black px-1 py-1 text-right tabular-nums">
                          {moneyDash(emp.bpjs)}
                        </td>
                        <td className="border border-black px-1 py-1 text-right tabular-nums">
                          {moneyDash(emp.tptgr)}
                        </td>
                        <td className="border border-black px-1 py-1 text-right tabular-nums">
                          {moneyDash(emp.jmlPotonganPajak)}
                        </td>
                        <td className="border border-black px-1 py-1 text-right font-bold tabular-nums">
                          {emp.jumlahTerima > 0 ? formatRupiah(emp.jumlahTerima) : '-'}
                        </td>
                        <td className="border border-black px-1 py-1 text-center tabular-nums">
                          {i + 1}
                        </td>

                        {/* Verifikasi & Aksi */}
                        <td className="border border-black px-1.5 py-1 text-center bg-slate-50/60">
                          <div className="flex flex-col items-center gap-1">
                            {emp.isVerified ? (
                              <span className="inline-flex items-center gap-0.5 text-[8px] font-semibold text-emerald-700">
                                <CheckCircle2 className="h-3 w-3" />
                                <span>Sesuai</span>
                              </span>
                            ) : (
                              <span
                                className="inline-flex items-center gap-0.5 text-[8px] font-semibold text-amber-700"
                                title={emp.verificationIssues.map((iss) => iss.title).join('; ')}
                              >
                                <AlertTriangle className="h-3 w-3" />
                                <span>Cek</span>
                              </span>
                            )}
                            <div className="inline-flex items-center gap-0.5">
                              <button
                                type="button"
                                onClick={() => setHistoryTarget(emp)}
                                className="p-1 rounded text-slate-500 hover:text-sky-700 hover:bg-sky-100"
                                title="Riwayat Perubahan Data (Audit Trail)"
                              >
                                <History className="h-3 w-3" />
                                {empLogCount > 0 && (
                                  <span className="sr-only">{empLogCount} log</span>
                                )}
                              </button>
                              <button
                                type="button"
                                onClick={() => setEditingEmp(emp)}
                                className="p-1 rounded text-slate-600 hover:text-sky-700 hover:bg-sky-100"
                                title="Edit data & potongan"
                              >
                                <Edit3 className="h-3 w-3" />
                              </button>
                              <button
                                type="button"
                                onClick={() => onDeleteEmployee(emp.id)}
                                className="p-1 rounded text-slate-400 hover:text-rose-700 hover:bg-rose-100"
                                title="Hapus baris"
                              >
                                <Trash2 className="h-3 w-3" />
                              </button>
                            </div>
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>

              {filtered.length > 0 && (
                <tfoot>
                  <tr className="font-bold bg-white">
                    <td colSpan={6} className="border border-black px-2 py-1.5 text-center">
                      JUMLAH KESELURUHAN
                    </td>
                    <td className="border border-black px-1 py-1.5 text-right tabular-nums">
                      {formatRupiah(totals.tppDasar)}
                    </td>
                    <td className="border border-black px-1 py-1.5 text-right tabular-nums">
                      {formatRupiah(totals.kinerja)}
                    </td>
                    <td className="border border-black px-1 py-1.5 text-right tabular-nums">
                      {formatRupiah(totals.disiplin)}
                    </td>
                    <td className="border border-black" />
                    {Array.from({ length: 19 }).map((_, idx) => (
                      <td key={idx} className="border border-black" />
                    ))}
                    <td className="border border-black px-1 py-1.5 text-right tabular-nums">
                      {moneyDash(totals.potDisiplin)}
                    </td>
                    <td className="border border-black px-1 py-1.5 text-right tabular-nums">
                      {moneyDash(totals.potProd)}
                    </td>
                    <td className="border border-black px-1 py-1.5 text-right tabular-nums">
                      {moneyDash(totals.pot100)}
                    </td>
                    <td className="border border-black px-1 py-1.5 text-right tabular-nums">
                      {moneyDash(totals.jmlPotTpp)}
                    </td>
                    <td className="border border-black px-1 py-1.5 text-right tabular-nums">
                      {moneyDash(totals.totalPot)}
                    </td>
                    <td className="border border-black px-1 py-1.5 text-right tabular-nums">
                      {formatRupiah(totals.definitif)}
                    </td>
                    <td className="border border-black" />
                    <td className="border border-black" />
                    <td className="border border-black" />
                    <td className="border border-black px-1 py-1.5 text-right tabular-nums">
                      {totals.tppPltDasar > 0 ? formatRupiah(totals.tppPltDasar) : '-'}
                    </td>
                    <td className="border border-black px-1 py-1.5 text-right tabular-nums">
                      {moneyDash(totals.plt20)}
                    </td>
                    <td className="border border-black px-1 py-1.5 text-right tabular-nums">
                      {moneyDash(totals.potPlt)}
                    </td>
                    <td className="border border-black px-1 py-1.5 text-right tabular-nums">
                      {moneyDash(totals.pltBersih)}
                    </td>
                    <td className="border border-black px-1 py-1.5 text-right tabular-nums">
                      {formatRupiah(totals.bruto)}
                    </td>
                    <td className="border border-black px-1 py-1.5 text-right tabular-nums">
                      {moneyDash(totals.pph21)}
                    </td>
                    <td className="border border-black px-0.5 py-1.5 text-center">-</td>
                    <td className="border border-black px-1 py-1.5 text-right tabular-nums">
                      {moneyDash(totals.bpjs)}
                    </td>
                    <td className="border border-black px-1 py-1.5 text-right tabular-nums">
                      {totals.tptgr > 0 ? formatRupiah(totals.tptgr) : '-'}
                    </td>
                    <td className="border border-black px-1 py-1.5 text-right tabular-nums">
                      {moneyDash(totals.jmlPotPajak)}
                    </td>
                    <td className="border border-black px-1 py-1.5 text-right tabular-nums">
                      {formatRupiah(totals.netto)}
                    </td>
                    <td className="border border-black" />
                    <td className="border border-black bg-slate-50/60" />
                  </tr>
                </tfoot>
              )}
            </table>

            {/* Kotak Validasi BKPSDM (Kiri, Interaktif) & Tanda Tangan Sekretaris Daerah (Kanan) */}
            <div className="mt-5 flex items-start justify-between gap-8 text-[10px]">
              <div className="w-[460px] border border-black">
                <button
                  type="button"
                  onClick={() =>
                    onUpdateBkpsdmStatus(statusBkpsdm === 'SESUAI' ? 'MENUNGGU' : 'SESUAI')
                  }
                  className={`w-full border-b border-black py-1.5 px-2 text-center font-bold transition-colors ${
                    statusBkpsdm === 'SESUAI'
                      ? 'bg-emerald-100 text-emerald-950'
                      : 'bg-white hover:bg-slate-50'
                  }`}
                  title="Klik untuk menandai Sesuai"
                >
                  {statusBkpsdm === 'SESUAI' ? '✓ ' : ''}
                  Hasil Rekapitulasi Kehadiran dan Produktifitas Kinerja Sesuai
                </button>
                <button
                  type="button"
                  onClick={() =>
                    onUpdateBkpsdmStatus(
                      statusBkpsdm === 'TIDAK_SESUAI' ? 'MENUNGGU' : 'TIDAK_SESUAI'
                    )
                  }
                  className={`w-full border-b border-black py-1.5 px-2 text-center font-bold transition-colors ${
                    statusBkpsdm === 'TIDAK_SESUAI'
                      ? 'bg-rose-100 text-rose-950'
                      : 'bg-white hover:bg-slate-50'
                  }`}
                  title="Klik untuk menandai Tidak Sesuai"
                >
                  {statusBkpsdm === 'TIDAK_SESUAI' ? '✓ ' : ''}
                  Hasil Rekapitulasi Kehadiran dan Produktifitas Kinerja Tidak Sesuai
                </button>
                <div className="border-b border-black py-1 px-2 text-center font-bold">
                  TANGGAL : _____________________________ {period.tahun}
                </div>
                <div className="grid grid-cols-12 px-2 py-2 text-center leading-snug">
                  <div className="col-span-4 flex flex-col justify-between min-h-[76px]">
                    <div>
                      <p>VERIFIKATOR</p>
                      <p>BKPSDM KAB. LOMBOK BARAT,</p>
                    </div>
                    {period.signatories.verifikatorNama &&
                      period.signatories.verifikatorNama !== 'VERIFIKATOR BKPSDM' &&
                      period.signatories.verifikatorNama !==
                        'Tim Verifikator BKPSDM Kab. Lombok Barat' && (
                        <div className="pt-6">
                          <p className="font-bold">{period.signatories.verifikatorNama}</p>
                          {period.signatories.verifikatorNip && (
                            <p>NIP. {period.signatories.verifikatorNip}</p>
                          )}
                        </div>
                      )}
                  </div>
                  <div className="col-span-8 flex flex-col justify-between min-h-[76px]">
                    <div>
                      <p>MENGETAHUI</p>
                      <p>KEPALA BIDANG PENILAIAN KINERJA APARATUR &amp; PENGHARGAAN</p>
                      <p>BKPSDM KAB. LOMBOK BARAT</p>
                    </div>
                    <div className="pt-6">
                      <p className="font-bold">{period.signatories.bkpsdmNama}</p>
                      <p>NIP. {period.signatories.bkpsdmNip}</p>
                    </div>
                  </div>
                </div>
              </div>

              <div className="w-[280px] text-center leading-snug pt-0.5 mr-8">
                <p>
                  {period.signatories.kota}, {period.signatories.tanggalSurat}
                </p>
                <p className="font-bold">SEKRETARIS DAERAH</p>
                <p className="font-bold">KABUPATEN LOMBOK BARAT,</p>
                <div className="h-14" />
                <p className="font-bold">{period.signatories.sekdaNama}</p>
                <p>NIP. {period.signatories.sekdaNip}</p>
              </div>
            </div>
          </div>
          </div>
        </div>
      ) : (
        <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-900 text-white">
                  <th className="py-2.5 px-3 text-center w-10">No</th>
                  <th className="py-2.5 px-3 min-w-[210px]">Nama / NIP</th>
                  <th className="py-2.5 px-2 text-center">Gol</th>
                  <th className="py-2.5 px-3 min-w-[195px]">Jabatan &amp; Kelompok</th>
                  <th className="py-2.5 px-2 text-center">Kls</th>
                  <th className="py-2.5 px-3 text-right">TPP ASN</th>
                  <th className="py-2.5 px-2 text-center">SKP</th>
                  <th className="py-2.5 px-2 text-center" title="TK / TL / PSW / None">
                    Rekap Disiplin
                  </th>
                  <th className="py-2.5 px-3 text-right">Pot. TPP</th>
                  <th className="py-2.5 px-3 text-right">Definitif</th>
                  <th className="py-2.5 px-3 text-right">PLT 20%</th>
                  <th className="py-2.5 px-3 text-right">Bruto</th>
                  <th className="py-2.5 px-3 text-right">PPh 21</th>
                  <th className="py-2.5 px-3 text-right">BPJS 1%</th>
                  <th className="py-2.5 px-3 text-right">Jumlah Terima</th>
                  <th className="py-2.5 px-3 text-center">Verifikasi</th>
                  <th className="py-2.5 px-3 text-center">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filtered.length === 0 ? (
                  <tr>
                    <td colSpan={17} className="py-12 text-center text-slate-500">
                      {isLoadingData
                        ? 'Memuat data Form Validasi ASN dari database...'
                        : 'Tidak ada data pegawai yang sesuai dengan filter pencarian.'}
                    </td>
                  </tr>
                ) : (
                  filtered.map((emp, idx) => {
                    const tlTotal =
                      emp.penalties.tl1 +
                      emp.penalties.tl2 +
                      emp.penalties.tl3 +
                      emp.penalties.tl4 +
                      emp.penalties.tl5 +
                      emp.penalties.tl6;
                    const pswTotal =
                      emp.penalties.p1 + emp.penalties.p2 + emp.penalties.p3 + emp.penalties.p4;

                    const disciplineParts: string[] = [];
                    if (emp.penalties.tk > 0) disciplineParts.push(`TK:${emp.penalties.tk}`);
                    if (tlTotal > 0) disciplineParts.push(`TL:${tlTotal}`);
                    if (pswTotal > 0) disciplineParts.push(`PSW:${pswTotal}`);
                    if (emp.penalties.none > 0) disciplineParts.push(`None:${emp.penalties.none}`);

                    const jabCategory = classifyJabatanCategory(emp.jabatan, emp.kelasJabatan);
                    const empLogCount = auditLogs.filter(
                      (l) => l.employeeId === emp.id || (l.nip && l.nip === emp.nip)
                    ).length;

                    return (
                      <tr key={emp.id} className="hover:bg-sky-50/40 transition-colors">
                        <td className="py-2.5 px-3 text-center font-mono tabular-nums text-slate-500">
                          {idx + 1}
                        </td>
                        <td className="py-2.5 px-3">
                          <p className="font-semibold text-slate-900 leading-snug">{emp.nama}</p>
                          <p className="font-mono tabular-nums text-[11px] text-slate-500">
                            {emp.nip} · {emp.kategori}
                          </p>
                        </td>
                        <td className="py-2.5 px-2 text-center font-medium text-slate-700">
                          {emp.golongan}
                        </td>
                        <td className="py-2.5 px-3">
                          <p className="text-slate-800 leading-snug">{emp.jabatan}</p>
                          <p className="text-[11px] text-slate-500">
                            <span className="font-semibold text-sky-800">{jabCategory}</span> · {emp.unit}
                          </p>
                          {emp.plt && (
                            <p className="text-[11px] font-medium text-sky-700 mt-0.5">
                              + {emp.plt.jabatanPlt}
                            </p>
                          )}
                        </td>
                        <td className="py-2.5 px-2 text-center font-mono tabular-nums text-slate-700">
                          {emp.kelasJabatan}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-800">
                          {formatRupiah(emp.tppDasar)}
                        </td>
                        <td className="py-2.5 px-2 text-center">
                          <span
                            className={`font-medium ${
                              emp.potProduktivitas > 0 ? 'text-rose-700' : 'text-slate-700'
                            }`}
                          >
                            {emp.skp}
                          </span>
                        </td>
                        <td className="py-2.5 px-2 text-center font-mono tabular-nums text-[11px] text-slate-600">
                          <div>{disciplineParts.length > 0 ? disciplineParts.join(' ') : '-'}</div>
                          {calculatorSyncStats.driftedIds.has(emp.id) && (
                            <div className="text-[10px] font-sans font-semibold text-amber-700 mt-0.5">
                              Kalkulator berubah
                            </div>
                          )}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums text-amber-700">
                          {emp.jmlPotTpp > 0 ? formatRupiah(emp.jmlPotTpp) : '-'}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-800">
                          {formatRupiah(emp.definitif)}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums text-sky-700">
                          {emp.pltBersih > 0 ? formatRupiah(emp.pltBersih) : '-'}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums font-medium text-slate-900">
                          {formatRupiah(emp.bruto)}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-700">
                          {emp.pph21 > 0 ? (
                            <span>
                              {formatRupiah(emp.pph21)}{' '}
                              <span className="text-[10px] text-slate-400">({emp.pph21Tarif}%)</span>
                            </span>
                          ) : (
                            '-'
                          )}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-700">
                          {formatRupiah(emp.bpjs)}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums font-bold text-slate-950">
                          {formatRupiah(emp.jumlahTerima)}
                        </td>
                        <td className="py-2.5 px-3 text-center">
                          {emp.isVerified ? (
                            <span className="inline-flex items-center gap-1 text-emerald-700 font-medium">
                              <CheckCircle2 className="h-3.5 w-3.5" />
                              <span>Sesuai</span>
                            </span>
                          ) : (
                            <span
                              className="inline-flex items-center gap-1 text-amber-700 font-medium"
                              title={emp.verificationIssues.map((i) => i.title).join('; ')}
                            >
                              <AlertTriangle className="h-3.5 w-3.5" />
                              <span>Cek</span>
                            </span>
                          )}
                        </td>
                        <td className="py-2.5 px-3 text-center">
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => setHistoryTarget(emp)}
                              className="relative p-1.5 rounded text-slate-500 hover:text-sky-700 hover:bg-sky-50"
                              title="Riwayat Perubahan Data (Audit Trail)"
                            >
                              <History className="h-3.5 w-3.5" />
                              {empLogCount > 0 && (
                                <span className="sr-only">{empLogCount} log</span>
                              )}
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingEmp(emp)}
                              className="p-1.5 rounded text-slate-500 hover:text-sky-700 hover:bg-sky-50"
                              title="Edit data & potongan"
                            >
                              <Edit3 className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => onDeleteEmployee(emp.id)}
                              className="p-1.5 rounded text-slate-400 hover:text-rose-700 hover:bg-rose-50"
                              title="Hapus baris"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
              {filtered.length > 0 && (
                <tfoot>
                  <tr className="border-t-2 border-slate-300 bg-slate-100 font-bold text-slate-900">
                    <td colSpan={5} className="py-3 px-3 text-right">
                      JUMLAH KESELURUHAN ({filtered.length} ASN)
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums">
                      {formatRupiah(totals.tppDasar)}
                    </td>
                    <td colSpan={2} />
                    <td className="py-3 px-3 text-right font-mono tabular-nums text-amber-800">
                      {formatRupiah(totals.jmlPotTpp)}
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums">
                      {formatRupiah(totals.definitif)}
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums text-sky-800">
                      {formatRupiah(totals.pltBersih)}
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums">
                      {formatRupiah(totals.bruto)}
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums">
                      {formatRupiah(totals.pph21)}
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums">
                      {formatRupiah(totals.bpjs)}
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums text-sky-900">
                      {formatRupiah(totals.netto)}
                    </td>
                    <td colSpan={2} />
                  </tr>
                </tfoot>
              )}
            </table>
          </div>
        </div>
      )}

      {editingEmp !== null && (
        <EmployeeEditModal
          employee={editingEmp === 'NEW' ? null : editingEmp}
          nextNo={calculated.length + 1}
          onSave={(rec) => {
            onSaveEmployee(rec);
            setEditingEmp(null);
          }}
          onClose={() => setEditingEmp(null)}
        />
      )}

      {/* Employee Audit Trail Modal */}
      {historyTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/55 p-4">
          <div className="w-full max-w-2xl rounded-xl border border-slate-200 bg-white shadow-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 bg-slate-50 flex items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-bold text-slate-900">
                  Log Riwayat Perubahan Data (Audit Trail)
                </h3>
                <p className="text-xs text-slate-500 mt-0.5 font-mono">
                  {historyTarget.nama} · NIP {historyTarget.nip}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setHistoryTarget(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-200/70"
                aria-label="Tutup riwayat"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="max-h-[60vh] overflow-y-auto divide-y divide-slate-100">
              {historyLogsForTarget.length === 0 ? (
                <div className="p-8 text-center text-xs text-slate-500">
                  Belum ada catatan perubahan data TPP untuk pegawai ini. Setiap pengeditan oleh ADMIN BAGIAN UMUM akan tercatat otomatis.
                </div>
              ) : (
                historyLogsForTarget.map((log) => (
                  <div key={log.id} className="px-5 py-3.5 space-y-1">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <span className="font-semibold text-slate-900">
                        {log.actorRole} ({log.actorName})
                      </span>
                      <span className="font-mono tabular-nums text-slate-500">
                        {new Date(log.timestamp).toLocaleString('id-ID', {
                          dateStyle: 'medium',
                          timeStyle: 'short',
                        })}
                      </span>
                    </div>
                    <p className="text-xs text-slate-700">{log.fieldSummary}</p>
                    <p className="text-[11px] font-mono text-slate-400">
                      Aksi: {log.action} · Periode: {log.periodLabel}
                      {log.checksum ? ` · Sig: ${log.checksum}` : ''}
                    </p>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
