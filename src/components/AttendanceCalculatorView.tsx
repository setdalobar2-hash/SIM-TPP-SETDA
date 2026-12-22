import React, { useMemo, useRef, useState } from 'react';
import {
  RefreshCw,
  Upload,
  Download,
  FileSpreadsheet,
  CheckCircle2,
  AlertCircle,
  Calendar,
  Search,
  X,
} from 'lucide-react';
import { ActiveTab, DailyAttendanceCell, PeriodReport } from '../types/tpp';
import {
  WORKING_HOURS_SE_2026,
  aggregateAttendancePenalties,
  classifyDayCell,
  generateSampleMonthlyLogsFromPenalties,
  getMonthCalendar,
} from '../utils/attendanceCalculator';
import { calculateEmployeeTPP, formatRupiah } from '../utils/tppCalculator';
import { getCalculatorUnitShort } from '../data/regulasiData';
import {
  ParsedCalculatorImportResult,
  exportCalculatorToExcel,
  parseCalculatorExcelFile,
} from '../utils/calculatorExcel';

interface AttendanceCalculatorViewProps {
  period: PeriodReport;
  periods: PeriodReport[];
  onSwitchOrCreateMonth: (bulan: number, tahun: number) => void;
  onUpdateDayCell: (employeeId: string, day: number, cell: DailyAttendanceCell) => void;
  onSyncAllToValidation: (holidays: number[]) => void;
  onBulkImportLogs: (
    parsed: Array<{ nip: string; day: number; inTime: string; outTime: string }>,
    targetPeriod?: { bulan: number; tahun: number },
    alsoSyncPenalties?: boolean
  ) => void;
  onNavigate?: (tab: ActiveTab) => void;
}

const BULAN_OPTIONS = [
  { value: 1, label: '1 · Januari' },
  { value: 2, label: '2 · Februari' },
  { value: 3, label: '3 · Maret' },
  { value: 4, label: '4 · April' },
  { value: 5, label: '5 · Mei' },
  { value: 6, label: '6 · Juni' },
  { value: 7, label: '7 · Juli' },
  { value: 8, label: '8 · Agustus' },
  { value: 9, label: '9 · September' },
  { value: 10, label: '10 · Oktober' },
  { value: 11, label: '11 · November' },
  { value: 12, label: '12 · Desember' },
];

export const AttendanceCalculatorView: React.FC<AttendanceCalculatorViewProps> = ({
  period,
  onSwitchOrCreateMonth,
  onUpdateDayCell,
  onSyncAllToValidation,
  onBulkImportLogs,
  onNavigate,
}) => {
  const [holidays, setHolidays] = useState<number[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [unitShortFilter, setUnitShortFilter] = useState('ALL');
  const [selectedCell, setSelectedCell] = useState<{
    employeeId: string;
    nama: string;
    day: number;
    inTime: string;
    outTime: string;
  } | null>(null);
  const [showImportBox, setShowImportBox] = useState(false);
  const [importTab, setImportTab] = useState<'excel' | 'csv'>('excel');
  const [csvInput, setCsvInput] = useState('');
  const [excelFileName, setExcelFileName] = useState<string>('');
  const [excelPreview, setExcelPreview] = useState<ParsedCalculatorImportResult | null>(null);
  const [excelError, setExcelError] = useState<string | null>(null);
  const [isParsingExcel, setIsParsingExcel] = useState(false);
  const [useDetectedPeriod, setUseDetectedPeriod] = useState(true);
  const [syncNotice, setSyncNotice] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);

  const calendar = useMemo(
    () => getMonthCalendar(period.bulan, period.tahun, holidays),
    [period.bulan, period.tahun, holidays]
  );

  // Lazily construct daily log view if a historical month doesn't have persisted dailyLogs yet
  const resolvedDailyLogs = useMemo(() => {
    const map: Record<string, Record<number, DailyAttendanceCell>> = {};
    for (const emp of period.employees) {
      map[emp.id] =
        period.dailyLogs[emp.id] ||
        generateSampleMonthlyLogsFromPenalties(emp.penalties, calendar);
    }
    return map;
  }, [period.employees, period.dailyLogs, calendar]);

  const unitShortOptions = useMemo(() => {
    const set = new Set<string>();
    for (const emp of period.employees) {
      set.add(getCalculatorUnitShort(emp.unit, emp.jabatan));
    }
    return Array.from(set);
  }, [period.employees]);

  const filteredEmployees = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return period.employees.filter((e) => {
      const unitShort = getCalculatorUnitShort(e.unit, e.jabatan);
      if (unitShortFilter !== 'ALL' && unitShort !== unitShortFilter) return false;
      if (!q) return true;
      return (
        e.nama.toLowerCase().includes(q) ||
        e.nip.includes(q) ||
        e.unit.toLowerCase().includes(q) ||
        unitShort.toLowerCase().includes(q)
      );
    });
  }, [period.employees, searchQuery, unitShortFilter]);

  const toggleHoliday = (day: number) => {
    setHolidays((prev) =>
      prev.includes(day) ? prev.filter((d) => d !== day) : [...prev, day]
    );
  };

  const handleSync = () => {
    onSyncAllToValidation(holidays);
    setSyncNotice(
      `Rekapitulasi harian ${period.employees.length} ASN bulan ${period.label} berhasil disinkronkan ke Form Validasi.`
    );
    setTimeout(() => setSyncNotice(null), 5000);
  };

  const handleParseCsv = () => {
    const lines = csvInput
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    const parsed: Array<{ nip: string; day: number; inTime: string; outTime: string }> = [];
    for (const line of lines) {
      const cols = line.split(/[,\t;]+/).map((c) => c.trim());
      if (cols.length >= 4) {
        const nip = cols[0].replace(/\s+/g, '');
        const day = parseInt(cols[1], 10);
        const inTime = cols[2];
        const outTime = cols[3];
        if (nip && day >= 1 && day <= 31) {
          parsed.push({ nip, day, inTime, outTime });
        }
      }
    }
    if (parsed.length > 0) {
      onBulkImportLogs(parsed);
      setCsvInput('');
      setShowImportBox(false);
      setSyncNotice(`${parsed.length} log presensi harian berhasil diimpor ke kalkulator.`);
      setTimeout(() => setSyncNotice(null), 5000);
    }
  };

  const handleExportCalculatorExcel = () => {
    exportCalculatorToExcel(period, filteredEmployees, resolvedDailyLogs, calendar);
    setSyncNotice(
      `File Excel format KALKULATOR (${filteredEmployees.length} ASN, ${period.label}) berhasil diekspor.`
    );
    setTimeout(() => setSyncNotice(null), 5000);
  };

  const handleExcelFileSelected = async (file: File | null) => {
    if (!file) return;
    setExcelError(null);
    setExcelPreview(null);
    setExcelFileName(file.name);
    setIsParsingExcel(true);
    try {
      const parsed = await parseCalculatorExcelFile(file, period.employees);
      setExcelPreview(parsed);
      setUseDetectedPeriod(Boolean(parsed.detectedBulan && parsed.detectedTahun));
    } catch (err) {
      setExcelError(
        err instanceof Error ? err.message : 'Gagal membaca file Excel kalkulator.'
      );
    } finally {
      setIsParsingExcel(false);
    }
  };

  const handleApplyExcelImport = () => {
    if (!excelPreview || excelPreview.entries.length === 0) return;
    const targetPeriod =
      useDetectedPeriod && excelPreview.detectedBulan && excelPreview.detectedTahun
        ? { bulan: excelPreview.detectedBulan, tahun: excelPreview.detectedTahun }
        : undefined;

    onBulkImportLogs(excelPreview.entries, targetPeriod);
    const targetLabel = targetPeriod
      ? `${BULAN_OPTIONS.find((b) => b.value === targetPeriod.bulan)?.label.split('·')[1]?.trim() || targetPeriod.bulan} ${targetPeriod.tahun}`
      : period.label;

    setSyncNotice(
      `Berhasil mengimpor ${excelPreview.entries.length} sel presensi untuk ${excelPreview.matchedEmployees} ASN (${targetLabel}).`
    );
    setShowImportBox(false);
    setExcelPreview(null);
    setExcelFileName('');
    if (fileInputRef.current) fileInputRef.current.value = '';
    setTimeout(() => setSyncNotice(null), 6000);
  };

  return (
    <div className="space-y-4">
      {/* Header & Controls matching KALKULATOR_OKT-26 */}
      <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
        <div className="flex flex-col xl:flex-row xl:items-center xl:justify-between gap-4">
          <div>
            <h2 className="text-base font-bold text-slate-900 uppercase">
              Kalkulator Presensi &amp; Perhitungan Bulanan ({period.label})
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Mengikuti SE Sekda No. {WORKING_HOURS_SE_2026.seNumber} ({WORKING_HOURS_SE_2026.perbupRef}, berlaku {WORKING_HOURS_SE_2026.effectiveDateLabel}) · Identifikasi otomatis Terlambat, PSW, None, &amp; Ekspor/Impor Excel.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Bulan (1-12) & Tahun Auto-Calendar Switcher matching B2/D2 in PDF */}
            <div className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1">
              <label htmlFor="calc-bulan" className="text-[11px] font-bold text-slate-700">
                BULAN:
              </label>
              <select
                id="calc-bulan"
                value={period.bulan}
                onChange={(e) => onSwitchOrCreateMonth(parseInt(e.target.value, 10), period.tahun)}
                className="h-7 rounded border border-slate-200 bg-white px-2 text-xs font-semibold text-slate-900 focus:border-sky-600 focus:outline-none"
              >
                {BULAN_OPTIONS.map((b) => (
                  <option key={b.value} value={b.value}>
                    {b.label}
                  </option>
                ))}
              </select>
              <label htmlFor="calc-tahun" className="text-[11px] font-bold text-slate-700 ml-1">
                TAHUN:
              </label>
              <select
                id="calc-tahun"
                value={period.tahun}
                onChange={(e) => onSwitchOrCreateMonth(period.bulan, parseInt(e.target.value, 10))}
                className="h-7 rounded border border-slate-200 bg-white px-2 text-xs font-mono font-semibold text-slate-900 focus:border-sky-600 focus:outline-none"
              >
                {[2025, 2026, 2027].map((yr) => (
                  <option key={yr} value={yr}>
                    {yr}
                  </option>
                ))}
              </select>
            </div>

            <button
              type="button"
              onClick={handleExportCalculatorExcel}
              className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg border border-emerald-200 bg-emerald-50 text-xs font-semibold text-emerald-900 hover:bg-emerald-100 transition-colors whitespace-nowrap"
              title="Ekspor Kalkulator Presensi ke Excel format KALKULATOR OKT-26"
            >
              <Download className="h-3.5 w-3.5 text-emerald-700" />
              <span>Ekspor Excel</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setShowImportBox((v) => !v);
                setExcelError(null);
              }}
              className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg border border-slate-200 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap"
              title="Impor file Excel (.xlsx/.xls) format KALKULATOR OKT-26 atau log CSV"
            >
              <Upload className="h-3.5 w-3.5 text-sky-700" />
              <span>Impor Excel</span>
            </button>

            <button
              type="button"
              onClick={handleSync}
              className="inline-flex items-center gap-1.5 h-9 px-4 rounded-lg bg-sky-700 text-xs font-semibold text-white hover:bg-sky-800 whitespace-nowrap"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              <span>Sinkronkan ke Form Validasi</span>
            </button>
          </div>
        </div>

        {/* Ketentuan Jam Kerja Resmi 5 Hari Kerja Setda Lombok Barat */}
        <div className="rounded-lg border border-sky-200 bg-sky-50/60 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-800">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
            <span className="font-bold text-sky-950">
              Jam Kerja 5 Hari (SE {WORKING_HOURS_SE_2026.seNumber}):
            </span>
            <span>
              <strong>{WORKING_HOURS_SE_2026.monThu.label}:</strong> Masuk{' '}
              <span className="font-mono font-semibold">{WORKING_HOURS_SE_2026.monThu.inTime}</span> · Istirahat{' '}
              <span className="font-mono">{WORKING_HOURS_SE_2026.monThu.breakTime}</span> · Pulang{' '}
              <span className="font-mono font-semibold">{WORKING_HOURS_SE_2026.monThu.outTime}</span> WITA
            </span>
            <span className="hidden sm:inline text-sky-300">|</span>
            <span>
              <strong>{WORKING_HOURS_SE_2026.fri.label}:</strong> Masuk{' '}
              <span className="font-mono font-semibold">{WORKING_HOURS_SE_2026.fri.inTime}</span> · Istirahat{' '}
              <span className="font-mono">{WORKING_HOURS_SE_2026.fri.breakTime}</span> · Pulang{' '}
              <span className="font-mono font-semibold">{WORKING_HOURS_SE_2026.fri.outTime}</span> WITA
            </span>
          </div>
          <span className="font-mono text-[11px] font-semibold text-sky-900">
            Total Efektif: {WORKING_HOURS_SE_2026.weeklyHoursLabel}
          </span>
        </div>

        {syncNotice && (
          <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs font-medium text-emerald-900">
            <div className="flex items-center gap-2">
              <CheckCircle2 className="h-4 w-4 text-emerald-700 shrink-0" />
              <span>{syncNotice}</span>
            </div>
            {onNavigate && (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => onNavigate('validasi')}
                  className="px-2.5 py-1 rounded border border-emerald-300 bg-white text-emerald-900 hover:bg-emerald-100 font-semibold"
                >
                  Lihat Form Validasi
                </button>
                <button
                  type="button"
                  onClick={() => onNavigate('validasi-cetak')}
                  className="px-2.5 py-1 rounded bg-emerald-700 text-white hover:bg-emerald-800 font-semibold"
                >
                  Buka Form Validasi Cetak
                </button>
              </div>
            )}
          </div>
        )}

        {showImportBox && (
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-200">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setImportTab('excel')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                    importTab === 'excel'
                      ? 'bg-sky-700 text-white'
                      : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  Unggah File Excel (.xlsx / .xls)
                </button>
                <button
                  type="button"
                  onClick={() => setImportTab('csv')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                    importTab === 'csv'
                      ? 'bg-sky-700 text-white'
                      : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  Tempel Log Teks (CSV)
                </button>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() =>
                    exportCalculatorToExcel(period, period.employees, resolvedDailyLogs, calendar)
                  }
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-sky-700 hover:text-sky-800"
                >
                  <FileSpreadsheet className="h-3.5 w-3.5" />
                  <span>Unduh Template Excel Format KALKULATOR</span>
                </button>
                <button
                  type="button"
                  onClick={() => setShowImportBox(false)}
                  className="p-1 rounded text-slate-400 hover:text-slate-700"
                  aria-label="Tutup panel impor"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            {importTab === 'excel' ? (
              <div className="space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center gap-3">
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept=".xlsx,.xls,.csv"
                    onChange={(e) => handleExcelFileSelected(e.target.files?.[0] || null)}
                    className="block w-full text-xs text-slate-600 file:mr-3 file:py-2 file:px-3.5 file:rounded-lg file:border file:border-slate-200 file:text-xs file:font-semibold file:bg-white file:text-slate-800 hover:file:bg-slate-100 cursor-pointer"
                  />
                </div>
                <p className="text-[11px] text-slate-500 leading-relaxed">
                  Mendukung workbook format <span className="font-semibold text-slate-700">KALKULATOR</span> (kolom <span className="font-mono">No.</span>, <span className="font-mono">Data Pegawai</span> berisi Nama &amp; NIP, tanggal <span className="font-mono">1–31</span> dengan isi <span className="font-mono">07:40-16:20</span> / <span className="font-mono">07:40-None</span> / <span className="font-mono">-</span>) maupun tabel log <span className="font-mono">NIP, Tanggal, Jam Masuk, Jam Pulang</span>.
                </p>

                {isParsingExcel && (
                  <p className="text-xs text-sky-700 font-medium">
                    Membaca dan memvalidasi lembar kerja {excelFileName}...
                  </p>
                )}

                {excelError && (
                  <div className="rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-800 flex items-start gap-2">
                    <AlertCircle className="h-4 w-4 text-rose-700 shrink-0 mt-0.5" />
                    <span>{excelError}</span>
                  </div>
                )}

                {excelPreview && (
                  <div className="rounded-lg border border-slate-200 bg-white p-3.5 space-y-3">
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                      <div>
                        <p className="text-slate-500">Lembar Kerja</p>
                        <p className="font-semibold text-slate-900 truncate">{excelPreview.sheetName}</p>
                      </div>
                      <div>
                        <p className="text-slate-500">Format Terdeteksi</p>
                        <p className="font-mono font-semibold text-sky-800">
                          {excelPreview.format === 'KALKULATOR_MATRIX' ? 'Matriks Kalkulator' : 'Log Tabular'}
                        </p>
                      </div>
                      <div>
                        <p className="text-slate-500">Pegawai Cocok</p>
                        <p className="font-mono tabular-nums font-semibold text-emerald-700">
                          {excelPreview.matchedEmployees} ASN
                        </p>
                      </div>
                      <div>
                        <p className="text-slate-500">Sel Presensi Terbaca</p>
                        <p className="font-mono tabular-nums font-semibold text-slate-900">
                          {excelPreview.entries.length} sel
                        </p>
                      </div>
                    </div>

                    {excelPreview.detectedBulan && excelPreview.detectedTahun && (
                      <label className="flex items-center gap-2 text-xs text-slate-700 pt-1 border-t border-slate-100 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={useDetectedPeriod}
                          onChange={(e) => setUseDetectedPeriod(e.target.checked)}
                          className="rounded border-slate-300 text-sky-700 focus:ring-sky-600"
                        />
                        <span>
                          Terapkan ke periode di dalam file Excel (
                          <span className="font-semibold">
                            Bulan {excelPreview.detectedBulan} / {excelPreview.detectedTahun}
                          </span>
                          ) — jika tidak dicentang akan masuk ke periode aktif ({period.label}).
                        </span>
                      </label>
                    )}

                    {excelPreview.unmatchedRows.length > 0 && (
                      <p className="text-[11px] text-amber-700">
                        {excelPreview.unmatchedRows.length} baris tidak ditemukan di daftar ASN Setda dan dilewati (contoh: {excelPreview.unmatchedRows[0]}).
                      </p>
                    )}

                    <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
                      <button
                        type="button"
                        onClick={() => {
                          setExcelPreview(null);
                          setExcelFileName('');
                          if (fileInputRef.current) fileInputRef.current.value = '';
                        }}
                        className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-medium text-slate-600 hover:bg-slate-50"
                      >
                        Reset
                      </button>
                      <button
                        type="button"
                        disabled={excelPreview.entries.length === 0}
                        onClick={handleApplyExcelImport}
                        className="px-4 py-1.5 rounded-lg bg-sky-700 text-xs font-semibold text-white hover:bg-sky-800 disabled:opacity-50"
                      >
                        Terapkan ke Kalkulator
                      </button>
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <div className="space-y-2.5">
                <p className="text-xs font-semibold text-slate-800">
                  Tempel Log Absensi Harian (Format: NIP, Tanggal(1-31), Jam_Masuk, Jam_Pulang)
                </p>
                <textarea
                  rows={4}
                  value={csvInput}
                  onChange={(e) => setCsvInput(e.target.value)}
                  placeholder={`197306162006041008, 1, 07:40, 16:20\n197306162006041008, 2, 07:42, None`}
                  className="w-full rounded-lg border border-slate-200 bg-white p-2.5 text-xs font-mono focus:border-sky-600 focus:outline-none"
                />
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setShowImportBox(false)}
                    className="px-3 py-1.5 rounded border border-slate-200 bg-white text-xs font-medium text-slate-600"
                  >
                    Tutup
                  </button>
                  <button
                    type="button"
                    onClick={handleParseCsv}
                    className="px-3 py-1.5 rounded bg-sky-700 text-xs font-semibold text-white hover:bg-sky-800"
                  >
                    Terapkan Log CSV
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {/* Filter & Holiday Toggle Strip */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2 border-t border-slate-100">
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="relative w-full sm:w-64">
              <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Cari pegawai di kalkulator..."
                className="w-full h-9 pl-9 pr-3 rounded-lg border border-slate-200 text-xs focus:border-sky-600 focus:outline-none"
              />
            </div>

            <select
              aria-label="Filter Unit Kalkulator"
              value={unitShortFilter}
              onChange={(e) => setUnitShortFilter(e.target.value)}
              className="h-9 rounded-lg border border-slate-200 bg-white px-3 text-xs text-slate-700 focus:border-sky-600 focus:outline-none"
            >
              <option value="ALL">Semua Unit ({period.employees.length})</option>
              {unitShortOptions.map((u) => (
                <option key={u} value={u}>
                  {u}
                </option>
              ))}
            </select>
          </div>

          <div className="flex items-center gap-3 text-xs text-slate-500 flex-wrap">
            <span className="inline-flex items-center gap-1.5">
              <Calendar className="h-3.5 w-3.5 text-slate-400" />
              <span>Klik header tanggal untuk tandai Libur Nasional ({holidays.length} hari)</span>
            </span>
            <span className="text-slate-300">|</span>
            <span>Klik sel jam untuk edit presensi</span>
          </div>
        </div>
      </div>

      {/* Interactive Matrix matching KALKULATOR_OKT-26_01590f01.pdf */}
      <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-[11px]">
            <thead>
              {/* Group Header Row matching PDF */}
              <tr className="bg-slate-950 text-white border-b border-slate-700">
                <th
                  rowSpan={2}
                  className="sticky left-0 z-20 bg-slate-950 py-2 px-2 text-center w-9 border-r border-slate-700"
                >
                  No.
                </th>
                <th
                  rowSpan={2}
                  className="sticky left-9 z-20 bg-slate-950 py-2 px-3 text-left min-w-[215px] border-r border-slate-700"
                >
                  Data Pegawai
                </th>
                {calendar.map((d) => {
                  const bg = d.isWeekend
                    ? 'bg-rose-700 text-white'
                    : d.isHoliday
                    ? 'bg-amber-600 text-white'
                    : 'bg-slate-900 text-slate-100 hover:bg-slate-800';
                  return (
                    <th
                      key={d.day}
                      rowSpan={2}
                      onClick={() => !d.isWeekend && toggleHoliday(d.day)}
                      className={`py-1.5 px-1.5 text-center min-w-[54px] border-r border-slate-700/70 select-none ${
                        !d.isWeekend ? 'cursor-pointer' : ''
                      } ${bg}`}
                      title={
                        d.isWeekend
                          ? 'Akhir Pekan'
                          : d.isHoliday
                          ? 'Libur Nasional (klik untuk batalkan)'
                          : 'Klik untuk tandai Hari Libur Nasional'
                      }
                    >
                      <div className="font-mono font-semibold">{d.day}</div>
                      <div className="text-[9px] font-normal opacity-90">{d.weekdayLabel}</div>
                    </th>
                  );
                })}
                <th
                  rowSpan={2}
                  className="py-2 px-2 text-center bg-rose-950 text-rose-100 border-r border-slate-700"
                >
                  TK
                </th>
                <th
                  rowSpan={2}
                  className="py-2 px-2 text-center bg-slate-800 border-r border-slate-700"
                  title="Ketidakhadiran Apel (Jam Masuk SE: 07:46 WITA, masuk <= 07:46 dihitung Tepat Waktu)"
                >
                  APEL
                </th>
                <th
                  colSpan={6}
                  className="py-1 px-2 text-center bg-slate-900 border-b border-r border-slate-700 text-[10px] font-bold tracking-wide"
                  title="Keterlambatan dihitung setelah pukul 07:46 WITA"
                >
                  TERLAMBAT (MASUK &gt; 07:46)
                </th>
                <th
                  colSpan={4}
                  className="py-1 px-2 text-center bg-slate-900 border-b border-r border-slate-700 text-[10px] font-bold tracking-wide"
                  title="Pulang Sebelum Waktunya: Senin–Kamis < 16.15 WITA, Jumat < 16.45 WITA"
                >
                  <div>PULANG SBLM WAKTUNYA</div>
                  <div className="text-[9px] font-normal text-sky-200">
                    Sen–Kam &lt; 16.15 · Jum &lt; 16.45
                  </div>
                </th>
                <th
                  rowSpan={2}
                  className="py-1.5 px-2 text-center bg-amber-950 text-amber-100 border-r border-slate-700 min-w-[68px]"
                >
                  <div>TP KET</div>
                  <div className="text-[9px] font-normal">(NONE)</div>
                </th>
                <th
                  rowSpan={2}
                  className="py-2 px-2.5 text-center bg-slate-900 border-r border-slate-700"
                >
                  UNIT
                </th>
                <th
                  rowSpan={2}
                  className="py-2 px-2 text-center bg-slate-900 border-r border-slate-700"
                >
                  STATUS
                </th>
                <th
                  rowSpan={2}
                  className="py-2 px-3 text-right bg-slate-900 border-r border-slate-700 min-w-[100px]"
                >
                  Pot. Disiplin (Rp)
                </th>
                <th
                  rowSpan={2}
                  className="py-2 px-3 text-right bg-sky-950 text-sky-100 min-w-[115px]"
                >
                  Est. Netto (Rp)
                </th>
              </tr>
              <tr className="bg-slate-800 text-slate-200 border-b border-slate-700 text-[10px]">
                <th
                  className="py-1 px-1.5 text-center border-r border-slate-700 whitespace-nowrap"
                  title="TL1: Terlambat 07:47–08:00 WITA (tepat waktu ≤ 07:46)"
                >
                  07:47-08:00
                </th>
                <th className="py-1 px-1.5 text-center border-r border-slate-700 whitespace-nowrap">
                  08.01-08.30
                </th>
                <th className="py-1 px-1.5 text-center border-r border-slate-700 whitespace-nowrap">
                  08.31-09.00
                </th>
                <th className="py-1 px-1.5 text-center border-r border-slate-700 whitespace-nowrap">
                  09.01-10.00
                </th>
                <th className="py-1 px-1.5 text-center border-r border-slate-700 whitespace-nowrap">
                  10.01-12.00
                </th>
                <th className="py-1 px-1.5 text-center border-r border-slate-700 whitespace-nowrap">
                  &gt; 12.01
                </th>
                <th
                  className="py-1 px-1.5 text-center border-r border-slate-700 whitespace-nowrap"
                  title="P1 (<= 30 mnt): Sen-Kam 15.45-16.14 · Jum 16.15-16.44"
                >
                  SD 30 MNT
                </th>
                <th
                  className="py-1 px-1.5 text-center border-r border-slate-700 whitespace-nowrap"
                  title="P2 (31-60 mnt): Sen-Kam 15.15-15.44 · Jum 15.45-16.14"
                >
                  31-60 MNT
                </th>
                <th
                  className="py-1 px-1.5 text-center border-r border-slate-700 whitespace-nowrap"
                  title="P3 (61-90 mnt): Sen-Kam 14.45-15.14 · Jum 15.15-15.44"
                >
                  61-90 MNT
                </th>
                <th
                  className="py-1 px-1.5 text-center border-r border-slate-700 whitespace-nowrap"
                  title="P4 (> 90 mnt): Sen-Kam < 14.45 · Jum < 15.15"
                >
                  &gt; 90 MNT
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {filteredEmployees.map((emp, idx) => {
                const daysMap = resolvedDailyLogs[emp.id] || {};
                const agg = aggregateAttendancePenalties(daysMap, calendar, emp.penalties);
                const liveCalc = calculateEmployeeTPP(
                  {
                    ...emp,
                    penalties: agg,
                  },
                  undefined,
                  { periodId: period.id }
                );
                const unitShort = getCalculatorUnitShort(emp.unit, emp.jabatan);

                return (
                  <tr key={emp.id} className="hover:bg-slate-50/70">
                    <td className="sticky left-0 z-10 bg-white py-2 px-2 text-center font-mono tabular-nums text-slate-500 border-r border-slate-200">
                      {idx + 1}
                    </td>
                    <td className="sticky left-9 z-10 bg-white py-2 px-3 border-r border-slate-200">
                      <p className="font-semibold text-slate-900 truncate max-w-[200px]">
                        {emp.nama}
                      </p>
                      <p className="font-mono text-[10px] text-slate-500">
                        NIP: {emp.nip}
                      </p>
                    </td>
                    {calendar.map((d) => {
                      const cell = daysMap[d.day];
                      if (d.isWeekend || d.isHoliday) {
                        return (
                          <td
                            key={d.day}
                            className={`border-r border-slate-200 text-center ${
                              d.isHoliday ? 'bg-amber-50' : 'bg-slate-100'
                            }`}
                          />
                        );
                      }
                      const info = classifyDayCell(cell, d);
                      let cellStyle = 'bg-white text-slate-700 hover:bg-sky-50';
                      if (info.status === 'NONE') cellStyle = 'bg-amber-100 text-amber-950 font-medium';
                      else if (info.status === 'TK') cellStyle = 'bg-rose-50 text-rose-700 font-semibold';
                      else if (info.status === 'IZIN') cellStyle = 'bg-teal-50 text-teal-800 font-semibold';
                      else if (info.status === 'TERLAMBAT') cellStyle = 'bg-orange-50 text-orange-800';
                      else if (info.status === 'PSW') cellStyle = 'bg-sky-50 text-sky-900';

                      const inStr = cell?.inTime || '-';
                      const outStr = cell?.outTime || '-';
                      const isStatusBadgeCell =
                        info.status === 'IZIN' ||
                        ((inStr === '-' || inStr.toUpperCase() === 'TK') && outStr === '-');
                      return (
                        <td
                          key={d.day}
                          onClick={() =>
                            setSelectedCell({
                              employeeId: emp.id,
                              nama: emp.nama,
                              day: d.day,
                              inTime: inStr,
                              outTime: outStr,
                            })
                          }
                          className={`py-1 px-1 text-center font-mono tabular-nums border-r border-slate-200 cursor-pointer leading-tight ${cellStyle}`}
                          title={`${emp.nama} · Tgl ${d.day} (${info.tags.join(', ') || 'Tepat Waktu'})`}
                        >
                          {isStatusBadgeCell ? (
                            <span>{inStr === '-' ? 'TK' : inStr.toUpperCase()}</span>
                          ) : (
                            <>
                              <div>{inStr}-</div>
                              <div>{outStr}</div>
                            </>
                          )}
                        </td>
                      );
                    })}
                    {/* TK */}
                    <td
                      className={`py-2 px-2 text-center font-mono tabular-nums font-semibold border-r border-slate-200 ${
                        agg.tk > 0 ? 'bg-rose-100 text-rose-900' : 'bg-rose-50/40 text-slate-500'
                      }`}
                    >
                      {agg.tk}
                    </td>
                    {/* APEL */}
                    <td
                      className={`py-2 px-2 text-center font-mono tabular-nums border-r border-slate-200 ${
                        agg.apel > 0 ? 'bg-amber-50 text-amber-900 font-semibold' : 'text-slate-600'
                      }`}
                    >
                      {agg.apel}
                    </td>
                    {/* TL1 .. TL6 */}
                    {[agg.tl1, agg.tl2, agg.tl3, agg.tl4, agg.tl5, agg.tl6].map((val, cIdx) => (
                      <td
                        key={`tl-${cIdx}`}
                        className={`py-2 px-2 text-center font-mono tabular-nums border-r border-slate-200 ${
                          val > 0 ? 'bg-rose-50 text-rose-800 font-semibold' : 'text-slate-500'
                        }`}
                      >
                        {val}
                      </td>
                    ))}
                    {/* P1 .. P4 */}
                    {[agg.p1, agg.p2, agg.p3, agg.p4].map((val, cIdx) => (
                      <td
                        key={`p-${cIdx}`}
                        className={`py-2 px-2 text-center font-mono tabular-nums border-r border-slate-200 ${
                          val > 0 ? 'bg-rose-50 text-rose-800 font-semibold' : 'text-slate-500'
                        }`}
                      >
                        {val}
                      </td>
                    ))}
                    {/* NONE */}
                    <td
                      className={`py-2 px-2 text-center font-mono tabular-nums font-semibold border-r border-slate-200 ${
                        agg.none > 0 ? 'bg-rose-100 text-rose-900' : 'bg-amber-50/40 text-slate-500'
                      }`}
                    >
                      {agg.none}
                    </td>
                    {/* UNIT & STATUS */}
                    <td className="py-2 px-2.5 text-center font-semibold text-slate-700 border-r border-slate-200 whitespace-nowrap">
                      {unitShort}
                    </td>
                    <td className="py-2 px-2 text-center font-mono text-slate-600 border-r border-slate-200">
                      {emp.kategori}
                    </td>
                    {/* Live Rp calculation */}
                    <td className="py-2 px-3 text-right font-mono tabular-nums text-amber-800 border-r border-slate-200">
                      {liveCalc.jmlPotTpp > 0 ? formatRupiah(liveCalc.jmlPotTpp) : '-'}
                    </td>
                    <td className="py-2 px-3 text-right font-mono tabular-nums font-semibold text-sky-900 bg-sky-50/40">
                      {formatRupiah(liveCalc.jumlahTerima)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Inline Cell Editor Modal */}
      {selectedCell && (() => {
        const dayInfo = calendar.find((d) => d.day === selectedCell.day) || {
          day: selectedCell.day,
          weekdayIndex: 1,
          weekdayLabel: 'SEN',
          isWeekend: false,
          isHoliday: false,
        };
        const isFriday = dayInfo.weekdayIndex === 5;
        const targetInStr = isFriday
          ? WORKING_HOURS_SE_2026.fri.inTime
          : WORKING_HOURS_SE_2026.monThu.inTime;
        const targetOutStr = isFriday
          ? WORKING_HOURS_SE_2026.fri.outTime
          : WORKING_HOURS_SE_2026.monThu.outTime;
        const previewClassification = classifyDayCell(
          { day: selectedCell.day, inTime: selectedCell.inTime, outTime: selectedCell.outTime },
          dayInfo
        );
        return (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4">
            <div className="w-full max-w-sm rounded-xl border border-slate-200 bg-white p-5 space-y-4 shadow-lg">
              <div>
                <h3 className="text-sm font-bold text-slate-900">
                  Ubah Log Presensi · {dayInfo.weekdayLabel} Tgl {selectedCell.day}
                </h3>
                <p className="text-xs text-slate-500 mt-0.5 truncate">{selectedCell.nama}</p>
                <p className="text-[11px] font-medium text-sky-800 mt-1">
                  Target Hari Ini: Masuk &le; {targetInStr} · Pulang &ge; {targetOutStr} WITA
                </p>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Jam Masuk
                  </label>
                  <input
                    type="text"
                    value={selectedCell.inTime}
                    onChange={(e) => setSelectedCell({ ...selectedCell, inTime: e.target.value })}
                    placeholder="07:40 atau -"
                    className="w-full h-9 rounded-lg border border-slate-200 px-3 text-sm font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Jam Pulang
                  </label>
                  <input
                    type="text"
                    value={selectedCell.outTime}
                    onChange={(e) => setSelectedCell({ ...selectedCell, outTime: e.target.value })}
                    placeholder={`${isFriday ? '16:50' : '16:20'} atau None`}
                    className="w-full h-9 rounded-lg border border-slate-200 px-3 text-sm font-mono"
                  />
                </div>
              </div>
              <div className="rounded-lg bg-slate-50 border border-slate-200 px-3 py-2 flex items-center justify-between text-xs">
                <span className="text-slate-600">Status Terdeteksi:</span>
                <span className="font-mono font-bold text-slate-900">
                  {previewClassification.tags.length > 0
                    ? previewClassification.tags.join(' + ')
                    : 'TEPAT WAKTU'}
                </span>
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() =>
                    setSelectedCell({
                      ...selectedCell,
                      inTime: '07:40',
                      outTime: isFriday ? '16:50' : '16:20',
                    })
                  }
                  className="px-2.5 py-1 rounded border border-slate-200 text-xs text-slate-700 hover:bg-slate-50"
                >
                  Tepat Waktu ({isFriday ? '07:40 / 16:50' : '07:40 / 16:20'})
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedCell({ ...selectedCell, inTime: '07:40', outTime: 'None' })}
                  className="px-2.5 py-1 rounded border border-amber-200 bg-amber-50 text-xs text-amber-900"
                >
                  Tidak Absen Pulang
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedCell({ ...selectedCell, inTime: '-', outTime: '-' })}
                  className="px-2.5 py-1 rounded border border-rose-200 bg-rose-50 text-xs text-rose-800"
                >
                  TK (Absen)
                </button>
              </div>
              <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setSelectedCell(null)}
                  className="px-3 py-1.5 rounded-lg border border-slate-200 text-xs font-medium text-slate-700"
                >
                  Batal
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onUpdateDayCell(selectedCell.employeeId, selectedCell.day, {
                      day: selectedCell.day,
                      inTime: selectedCell.inTime,
                      outTime: selectedCell.outTime,
                    });
                    setSelectedCell(null);
                  }}
                  className="px-4 py-1.5 rounded-lg bg-sky-700 text-xs font-semibold text-white hover:bg-sky-800"
                >
                  Simpan Jam
                </button>
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
};
