import React, { useEffect, useMemo, useState } from 'react';
import {
  Printer,
  Download,
  FileText,
  RefreshCw,
  CheckCircle2,
  AlertTriangle,
  SlidersHorizontal,
  Calculator,
  Globe,
  FileSpreadsheet,
  Edit3,
  Trash2,
  Plus,
} from 'lucide-react';
import {
  ActiveTab,
  AttendancePenalties,
  CalculatedEmployeeTPP,
  EmployeeRecord,
  PeriodReport,
  SignatoryConfig,
} from '../types/tpp';
import type { SihawaDashboardPayload } from '../types/sihawa';
import { SETDA_UNITS } from '../data/regulasiData';
import { formatRupiah } from '../utils/tppCalculator';
import {
  WORKING_HOURS_SE_2026,
  aggregateAttendancePenalties,
  areDailyLogsEqual,
  generateSampleMonthlyLogsFromPenalties,
  getMonthCalendar,
} from '../utils/attendanceCalculator';
import { exportRekapitulasiPDF, exportSptjmPDF } from '../utils/exportReports';
import { fetchSihawaDashboardApi } from '../services/sihawaApi';
import { EmployeeEditModal } from './EmployeeEditModal';

interface PrintableValidationFormViewProps {
  period: PeriodReport;
  calculated: CalculatedEmployeeTPP[];
  onSaveEmployee: (record: EmployeeRecord) => void;
  onDeleteEmployee: (id: string) => void;
  onUpdateSignatories: (sig: SignatoryConfig) => void;
  onUpdateBkpsdmStatus: (status: 'SESUAI' | 'TIDAK_SESUAI' | 'MENUNGGU') => void;
  onSyncFromCalculator: () => void;
  onNavigate: (tab: ActiveTab) => void;
  isLoadingData?: boolean;
}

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

const COL_INDICES = [
  '1', '2', '3', '4', '5', '6', '7', '8', '9', '10',
  '11', '12', '13', '14', '16', '17', '18', '19', '20', '21',
  '22', '23', '24', '25', '26', '27', '28', '29', '30',
  '54', '55', '56', '57', '58', '59', '60', '61', '62', '63',
  '64', '65', '66', '67', '68', '69', '70', '71', '72', '73', '74',
];

export const PrintableValidationFormView: React.FC<PrintableValidationFormViewProps> = ({
  period,
  calculated,
  onSaveEmployee,
  onDeleteEmployee,
  onUpdateSignatories,
  onUpdateBkpsdmStatus,
  onSyncFromCalculator,
  onNavigate,
  isLoadingData = false,
}) => {
  const [sheetScope, setSheetScope] = useState<'SEPARATE' | 'ALL' | 'PNS' | 'PPPK'>('SEPARATE');
  const [unitFilter, setUnitFilter] = useState<string>('ALL');
  const [showEditMenu, setShowEditMenu] = useState(true);
  const [editingEmp, setEditingEmp] = useState<EmployeeRecord | null | 'NEW'>(null);
  const [quickEditId, setQuickEditId] = useState<string>('');
  const [showSigEditor, setShowSigEditor] = useState(false);
  const [sigDraft, setSigDraft] = useState<SignatoryConfig>(period.signatories);
  const [verificationDateText, setVerificationDateText] = useState<string>('');
  const [syncMessage, setSyncMessage] = useState<string | null>(null);
  const [sihawaData, setSihawaData] = useState<SihawaDashboardPayload | null>(null);
  const [sihawaLoading, setSihawaLoading] = useState(false);
  const [sihawaError, setSihawaError] = useState<string | null>(null);

  useEffect(() => {
    setSigDraft(period.signatories);
  }, [period.signatories]);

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

  // Hitung keselarasan antara Kalkulator Absensi harian dan Form Validasi saat ini
  const driftCount = useMemo(() => {
    const calendar = getMonthCalendar(period.bulan, period.tahun);
    let drifted = 0;
    for (const emp of period.employees) {
      const daysMap = period.dailyLogs[emp.id];
      if (!daysMap) continue;
      const calcPenalties = aggregateAttendancePenalties(daysMap, calendar, emp.penalties);
      const hasDiff = TRACKED_PENALTY_KEYS.some(
        (key) => calcPenalties[key] !== emp.penalties[key]
      );
      if (hasDiff) {
        const baselineSample = generateSampleMonthlyLogsFromPenalties(emp.penalties, calendar);
        if (!areDailyLogsEqual(daysMap, baselineSample)) {
          drifted += 1;
        }
      }
    }
    return drifted;
  }, [period]);

  const unitFilteredRows = useMemo(() => {
    if (unitFilter === 'ALL') return calculated;
    return calculated.filter((e) => e.unit === unitFilter);
  }, [calculated, unitFilter]);

  const sheetsToRender = useMemo(() => {
    const out: Array<{ key: 'ALL' | 'PNS' | 'PPPK'; label: string; rows: CalculatedEmployeeTPP[] }> = [];
    if (sheetScope === 'SEPARATE') {
      const pnsRows = unitFilteredRows.filter((e) => e.kategori !== 'PPPK');
      const pppkRows = unitFilteredRows.filter((e) => e.kategori === 'PPPK');
      if (pnsRows.length > 0 || pppkRows.length === 0) {
        out.push({
          key: 'PNS',
          label: `PNS & CPNS (${pnsRows.length} ASN)`,
          rows: pnsRows,
        });
      }
      if (pppkRows.length > 0) {
        out.push({
          key: 'PPPK',
          label: `PPPK (${pppkRows.length} ASN)`,
          rows: pppkRows,
        });
      }
    } else if (sheetScope === 'ALL') {
      out.push({
        key: 'ALL',
        label:
          period.id === '2026-10'
            ? `PNS, CPNS & PPPK (${unitFilteredRows.length} ASN)`
            : `PNS, CPNS & PPPK - Urutan Pemetaan (${unitFilteredRows.length} ASN)`,
        rows: unitFilteredRows,
      });
    } else if (sheetScope === 'PNS') {
      const pnsRows = unitFilteredRows.filter((e) => e.kategori !== 'PPPK');
      out.push({
        key: 'PNS',
        label: `PNS & CPNS (${pnsRows.length} ASN)`,
        rows: pnsRows,
      });
    } else if (sheetScope === 'PPPK') {
      const pppkRows = unitFilteredRows.filter((e) => e.kategori === 'PPPK');
      out.push({
        key: 'PPPK',
        label: `PPPK (${pppkRows.length} ASN)`,
        rows: pppkRows,
      });
    }
    return out;
  }, [sheetScope, unitFilteredRows]);

  const handleSyncCalculatorClick = () => {
    onSyncFromCalculator();
    setSyncMessage(
      `Data Kalkulator Absensi bulan ${period.label} berhasil disinkronkan ke Form Validasi Siap Cetak.`
    );
    setTimeout(() => setSyncMessage(null), 5000);
  };

  const handleSaveSig = () => {
    onUpdateSignatories(sigDraft);
    setShowSigEditor(false);
    setSyncMessage('Konfigurasi penandatangan dan status verifikasi BKPSDM berhasil disimpan.');
    setTimeout(() => setSyncMessage(null), 4000);
  };

  const handlePrint = () => {
    window.print();
  };

  const handleDownloadPdf = async () => {
    setSyncMessage('Menyusun file PDF Form Validasi Legal Landscape (kolom NIP memanjang)...');
    await exportRekapitulasiPDF(
      period,
      unitFilteredRows,
      sheetScope,
      unitFilter === 'ALL' ? undefined : unitFilter
    );
    setSyncMessage('File PDF Form Validasi ukuran Legal resmi berhasil diunduh.');
    setTimeout(() => setSyncMessage(null), 4000);
  };

  const handleDownloadSptjm = async () => {
    setSyncMessage('Menyusun file PDF SPTJM Lampiran VI...');
    await exportSptjmPDF(period, unitFilteredRows);
    setSyncMessage('File PDF SPTJM berhasil diunduh.');
    setTimeout(() => setSyncMessage(null), 4000);
  };

  const handleQuickEditSelect = (empId: string) => {
    setQuickEditId(empId);
    if (!empId) return;
    const target = calculated.find((e) => e.id === empId);
    if (target) {
      setEditingEmp(target);
    }
  };

  const nz = (v: number) => (v > 0 ? String(v) : '');
  const moneyDash = (v: number) => (v > 0 ? formatRupiah(v) : '-');

  return (
    <div className="space-y-4">
      {/* Control Panel & Integrasi Kalkulator + SIHAWA (tidak ikut tercetak) */}
      <section className="no-print rounded-xl border border-slate-200 bg-white p-4 sm:p-5 space-y-4">
        <div className="flex flex-col xl:flex-row xl:items-center xl:justify-between gap-4">
          <div>
            <h1 className="text-base sm:text-lg font-bold text-slate-900">
              Form Validasi TPP ASN Siap Cetak ({period.label})
            </h1>
            <p className="text-xs text-slate-600 mt-0.5">
              Ukuran kertas resmi <span className="font-semibold">Legal Landscape (355,6 × 215,9 mm)</span> agar kolom NIP memanjang 1 baris utuh, lengkap dengan 50 kolom terindeks 1–74, menu edit ASN langsung, dan pengesahan BKPSDM / Sekda.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handlePrint}
              className="inline-flex items-center gap-2 h-9 px-4 rounded-lg bg-sky-700 text-xs sm:text-sm font-semibold text-white hover:bg-sky-800 transition-colors whitespace-nowrap"
            >
              <Printer className="h-4 w-4" />
              <span>Cetak Langsung (Legal)</span>
            </button>
            <button
              type="button"
              onClick={() => void handleDownloadPdf()}
              className="inline-flex items-center gap-2 h-9 px-3.5 rounded-lg bg-slate-900 text-xs sm:text-sm font-semibold text-white hover:bg-slate-800 transition-colors whitespace-nowrap"
            >
              <Download className="h-4 w-4" />
              <span>Unduh PDF Legal</span>
            </button>
            <button
              type="button"
              onClick={() => void handleDownloadSptjm()}
              className="inline-flex items-center gap-2 h-9 px-3.5 rounded-lg border border-slate-200 bg-white text-xs sm:text-sm font-medium text-slate-700 hover:bg-slate-50 transition-colors whitespace-nowrap"
            >
              <FileText className="h-4 w-4" />
              <span>Unduh SPTJM</span>
            </button>
          </div>
        </div>

        {/* Status Integrasi Kalkulator Absensi & SIHAWA Lombok Barat */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-3 pt-1">
          <div className="rounded-lg border border-slate-200 bg-slate-50/70 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <Calculator className="h-4 w-4 text-sky-700 shrink-0" />
              <div className="text-xs min-w-0">
                <p className="font-semibold text-slate-900">
                  Sumber Kalkulator Absensi Harian
                </p>
                <p className="text-slate-600">
                  {driftCount > 0 ? (
                    <span className="text-amber-700 font-medium">
                      {driftCount} ASN memiliki pembaruan log di Kalkulator yang belum disinkronkan ke Form Validasi.
                    </span>
                  ) : (
                    <span className="text-emerald-700 font-medium">
                      Seluruh {period.employees.length} ASN selaras dengan log Kalkulator Absensi.
                    </span>
                  )}
                </p>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  Jam Kerja SE {WORKING_HOURS_SE_2026.seNumber}: Sen–Kam 07:46–16:15 · Jum 07:45–16:45 WITA
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              {driftCount > 0 && (
                <button
                  type="button"
                  onClick={handleSyncCalculatorClick}
                  className="inline-flex items-center gap-1.5 h-8 px-3 rounded-md bg-amber-600 text-xs font-semibold text-white hover:bg-amber-700"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  <span>Sinkronkan Sekarang</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => onNavigate('kalkulator')}
                className="h-8 px-2.5 rounded-md border border-slate-200 bg-white text-xs font-medium text-slate-700 hover:bg-slate-100"
              >
                Buka Kalkulator
              </button>
            </div>
          </div>

          <div className="rounded-lg border border-slate-200 bg-slate-50/70 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <Globe className="h-4 w-4 text-sky-700 shrink-0" />
              <div className="text-xs min-w-0">
                <p className="font-semibold text-slate-900">
                  Pembanding Live SIHAWA (sihawa.lombokbaratkab.go.id)
                </p>
                {sihawaLoading ? (
                  <p className="text-slate-500">Memeriksa data presensi Setda dari SIHAWA...</p>
                ) : sihawaData ? (
                  <p className="text-slate-600 font-mono tabular-nums">
                    Setda SIHAWA: <strong className="text-slate-900">{sihawaData.summary.totalPegawai}</strong> ASN · Hadir Hari Ini{' '}
                    <strong className="text-emerald-700">
                      {sihawaData.summary.presensiHariIni} ({sihawaData.summary.tingkatKehadiranPct.toFixed(1)}%)
                    </strong>{' '}
                    · Telat <strong className="text-amber-700">{sihawaData.summary.terlambat}</strong>
                  </p>
                ) : (
                  <p className="text-slate-500 truncate">
                    {sihawaError || 'Menunggu koneksi ke portal SIHAWA.'}
                  </p>
                )}
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => void loadSihawa(true)}
                disabled={sihawaLoading}
                className="h-8 px-2.5 rounded-md border border-slate-200 bg-white text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-60"
                title="Segarkan ringkasan SIHAWA"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${sihawaLoading ? 'animate-spin' : ''}`} />
              </button>
              <button
                type="button"
                onClick={() => onNavigate('sihawa')}
                className="h-8 px-2.5 rounded-md border border-slate-200 bg-white text-xs font-medium text-slate-700 hover:bg-slate-100"
              >
                Tarik Data SIHAWA
              </button>
            </div>
          </div>
        </div>

        {/* Print Options & Inline BKPSDM Status Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-3">
          <div className="flex flex-wrap items-center gap-2.5 text-xs">
            <label className="font-semibold text-slate-700">Lembar:</label>
            <select
              aria-label="Pilih Lembar Cetak"
              value={sheetScope}
              onChange={(e) =>
                setSheetScope(e.target.value as 'SEPARATE' | 'ALL' | 'PNS' | 'PPPK')
              }
              className="h-8 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-800"
            >
              <option value="SEPARATE">2 Lembar Resmi (PNS/CPNS + PPPK)</option>
              <option value="PNS">Lembar PNS &amp; CPNS</option>
              <option value="PPPK">Lembar PPPK</option>
              <option value="ALL">Gabungan 1 Tabel (Semua ASN)</option>
            </select>

            <label className="font-semibold text-slate-700 ml-1">Unit:</label>
            <select
              aria-label="Filter Bagian Cetak"
              value={unitFilter}
              onChange={(e) => setUnitFilter(e.target.value)}
              className="h-8 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-800"
            >
              <option value="ALL">Semua Bagian (Resmi Setda)</option>
              {SETDA_UNITS.map((u) => (
                <option key={u} value={u}>
                  {u}
                </option>
              ))}
            </select>

            <label className="font-semibold text-slate-700 ml-1">Status BKPSDM:</label>
            <select
              aria-label="Status Validasi BKPSDM"
              value={period.signatories.statusValidasiBkpsdm}
              onChange={(e) =>
                onUpdateBkpsdmStatus(e.target.value as 'SESUAI' | 'TIDAK_SESUAI' | 'MENUNGGU')
              }
              className="h-8 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-semibold text-slate-800"
            >
              <option value="MENUNGGU">Belum Dicentang (Blanko Kosong)</option>
              <option value="SESUAI">Sesuai (Centang Kotak 1)</option>
              <option value="TIDAK_SESUAI">Tidak Sesuai (Centang Kotak 2)</option>
            </select>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Pilih ASN untuk Diedit"
              value={quickEditId}
              onChange={(e) => handleQuickEditSelect(e.target.value)}
              className="h-8 max-w-[230px] rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-700"
            >
              <option value="">Menu Edit Cepat ASN...</option>
              {unitFilteredRows.map((emp, idx) => (
                <option key={emp.id} value={emp.id}>
                  {idx + 1}. {emp.nama} ({emp.nip})
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={() => setShowEditMenu((v) => !v)}
              className={`inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border text-xs font-semibold transition-colors ${
                showEditMenu
                  ? 'border-sky-700 bg-sky-700 text-white hover:bg-sky-800'
                  : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
              }`}
            >
              <Edit3 className="h-3.5 w-3.5" />
              <span>{showEditMenu ? 'Kolom Edit Aktif' : 'Aktifkan Kolom Edit'}</span>
            </button>
            <button
              type="button"
              onClick={() => setEditingEmp('NEW')}
              className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border border-slate-200 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              <Plus className="h-3.5 w-3.5 text-sky-700" />
              <span>Tambah ASN</span>
            </button>
            <button
              type="button"
              onClick={() => setShowSigEditor((v) => !v)}
              className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border border-slate-200 bg-white text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              <SlidersHorizontal className="h-3.5 w-3.5" />
              <span>{showSigEditor ? 'Tutup Penandatangan' : 'Ubah Penandatangan & Tanggal'}</span>
            </button>
            <button
              type="button"
              onClick={() => onNavigate('validasi')}
              className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border border-slate-200 bg-white text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              <FileSpreadsheet className="h-3.5 w-3.5" />
              <span>Tabel Validasi</span>
            </button>
          </div>
        </div>

        {showSigEditor && (
          <div className="rounded-lg border border-slate-200 bg-slate-50 p-4 space-y-3 text-xs">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Tempat / Kota</label>
                <input
                  type="text"
                  value={sigDraft.kota}
                  onChange={(e) => setSigDraft({ ...sigDraft, kota: e.target.value })}
                  className="w-full h-8 rounded border border-slate-200 bg-white px-2.5"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Tanggal Surat Sekda</label>
                <input
                  type="text"
                  value={sigDraft.tanggalSurat}
                  onChange={(e) => setSigDraft({ ...sigDraft, tanggalSurat: e.target.value })}
                  className="w-full h-8 rounded border border-slate-200 bg-white px-2.5"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Tanggal Verifikasi BKPSDM</label>
                <input
                  type="text"
                  value={verificationDateText}
                  onChange={(e) => setVerificationDateText(e.target.value)}
                  placeholder={`Kosongkan untuk garis _____ ${period.tahun}`}
                  className="w-full h-8 rounded border border-slate-200 bg-white px-2.5"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Nama Verifikator BKPSDM</label>
                <input
                  type="text"
                  value={sigDraft.verifikatorNama}
                  onChange={(e) => setSigDraft({ ...sigDraft, verifikatorNama: e.target.value })}
                  className="w-full h-8 rounded border border-slate-200 bg-white px-2.5"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Nama Sekda</label>
                <input
                  type="text"
                  value={sigDraft.sekdaNama}
                  onChange={(e) => setSigDraft({ ...sigDraft, sekdaNama: e.target.value })}
                  className="w-full h-8 rounded border border-slate-200 bg-white px-2.5"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">NIP Sekda</label>
                <input
                  type="text"
                  value={sigDraft.sekdaNip}
                  onChange={(e) => setSigDraft({ ...sigDraft, sekdaNip: e.target.value })}
                  className="w-full h-8 rounded border border-slate-200 bg-white px-2.5 font-mono"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Nama Kabid BKPSDM</label>
                <input
                  type="text"
                  value={sigDraft.bkpsdmNama}
                  onChange={(e) => setSigDraft({ ...sigDraft, bkpsdmNama: e.target.value })}
                  className="w-full h-8 rounded border border-slate-200 bg-white px-2.5"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">NIP Kabid BKPSDM</label>
                <input
                  type="text"
                  value={sigDraft.bkpsdmNip}
                  onChange={(e) => setSigDraft({ ...sigDraft, bkpsdmNip: e.target.value })}
                  className="w-full h-8 rounded border border-slate-200 bg-white px-2.5 font-mono"
                />
              </div>
            </div>
            <div className="flex justify-end">
              <button
                type="button"
                onClick={handleSaveSig}
                className="h-8 px-4 rounded-md bg-sky-700 text-xs font-semibold text-white hover:bg-sky-800"
              >
                Terapkan pada Cetakan
              </button>
            </div>
          </div>
        )}

        {syncMessage && (
          <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 flex items-center gap-2 text-xs font-medium text-emerald-900">
            <CheckCircle2 className="h-4 w-4 text-emerald-700 shrink-0" />
            <span>{syncMessage}</span>
          </div>
        )}
      </section>

      {/* Official Print Preview Canvas */}
      <div className="space-y-6">
        {sheetsToRender.map((sheet, sheetIdx) => {
          const sum = (fn: (e: CalculatedEmployeeTPP) => number) =>
            sheet.rows.reduce((s, e) => s + fn(e), 0);
          const tppPltTotal = sum((e) => e.plt?.tppPltDasar ?? 0);
          const tptgrTotal = sum((e) => e.tptgr);
          const statusBkpsdm = period.signatories.statusValidasiBkpsdm;

          return (
            <div
              key={sheet.key}
              className={`print-sheet rounded-xl border border-slate-300 bg-white shadow-sm overflow-x-auto ${
                sheetIdx > 0 ? 'print-page-break' : ''
              }`}
            >
              <div className="print-canvas min-w-[2600px] p-4 sm:p-5 text-black font-sans">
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
                  <p className="text-[11px] font-bold tracking-wide">
                    DAFTAR REKAPITULASI PENERIMAAN TPP ASN KABUPATEN LOMBOK BARAT
                  </p>
                </div>

                {/* Sub-header Perangkat Daerah, Bulan & Lembar */}
                <div className="flex items-end justify-between text-[10.5px] print:text-[9.5px] font-bold pb-1.5 leading-snug">
                  <div>
                    <p>
                      PERANGKAT DAERAH : SEKRETARIAT DAERAH
                      {unitFilter !== 'ALL' ? ` (${unitFilter.toUpperCase()})` : ''}
                    </p>
                    <p>BULAN : {period.label.toUpperCase()}</p>
                  </div>
                  <p>LEMBAR : {sheet.label}</p>
                </div>

                {/* Tabel Resmi 50 Kolom (Indeks 1..74 sesuai Form Validasi Setda, ukuran Legal agar NIP memanjang 1 baris) */}
                <table className="print-table w-full border-collapse border border-black text-[10.5px] leading-snug">
                  <thead>
                    {/* Row 1 */}
                    <tr className="font-bold text-center bg-slate-50 print:bg-white">
                      <th
                        rowSpan={3}
                        className="border border-black px-1.5 py-1 w-[40px] min-w-[40px] bg-slate-100 print:bg-white md:sticky md:left-0 md:z-20 print:static"
                      >
                        NO
                      </th>
                      <th
                        rowSpan={3}
                        colSpan={2}
                        className="border border-black px-2 py-1 bg-slate-100 print:bg-white md:sticky md:left-[40px] md:z-20 md:shadow-[2px_0_5px_-2px_rgba(0,0,0,0.16)] print:static print:shadow-none"
                      >
                        NAMA/NIP
                      </th>
                      <th rowSpan={3} className="border border-black px-1.5 py-1 w-11">
                        GOL.
                      </th>
                      <th rowSpan={3} className="border border-black px-2 py-1 min-w-[215px]">
                        JABATAN
                      </th>
                      <th rowSpan={3} className="border border-black px-1.5 py-1 w-9">
                        KLS
                      </th>
                      <th rowSpan={3} className="border border-black px-1 py-1 w-14">
                        TPP ASN
                        <br />
                        (Rp.)
                      </th>
                      <th rowSpan={3} className="border border-black px-1 py-1 w-14">
                        KINERJA
                      </th>
                      <th rowSpan={3} className="border border-black px-1 py-1 w-14">
                        DISIPLIN
                      </th>
                      <th rowSpan={3} className="border border-black px-1 py-1 w-11">
                        SKP
                      </th>
                      <th
                        colSpan={19}
                        className="border border-black px-1 py-0.5 bg-[#00b0f0] text-black"
                      >
                        KINERJA, KEDISIPLINAN DAN KEPATUHAN
                      </th>
                      <th rowSpan={3} className="border border-black px-1 py-1 w-12">
                        POT.
                        <br />
                        DISIPLIN
                      </th>
                      <th rowSpan={3} className="border border-black px-1 py-1 w-11">
                        POT.
                        <br />
                        PROD.
                      </th>
                      <th rowSpan={3} className="border border-black px-1 py-1 w-11 bg-[#f3e8ff]">
                        POT.
                        <br />
                        100%
                      </th>
                      <th rowSpan={3} className="border border-black px-1 py-1 w-12">
                        JML POT.
                        <br />
                        TPP
                      </th>
                      <th rowSpan={3} className="border border-black px-1 py-1 w-12 bg-[#fef9c3]">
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
                      <th rowSpan={3} className="border border-black px-1 py-1 w-14">
                        JUMLAH
                        <br />
                        TERIMA
                      </th>
                      <th rowSpan={3} className="border border-black px-1 py-1 w-6">
                        TTD
                      </th>
                      {showEditMenu && (
                        <th
                          rowSpan={4}
                          className="no-print border border-black px-1.5 py-1 bg-slate-900 text-white w-14"
                        >
                          EDIT
                        </th>
                      )}
                    </tr>

                    {/* Row 2 */}
                    <tr className="font-bold text-center">
                      <th colSpan={4} className="border border-black px-0.5 py-0.5">
                        TMK
                      </th>
                      <th
                        colSpan={6}
                        className="border border-black px-0.5 py-0.5 bg-[#0070c0] text-white"
                        title="Keterlambatan dihitung setelah pukul 07:46 (Sen–Kam) / 07:45 (Jumat) WITA (SE 000.8/12/SETDA/ORG/IX/2026)"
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
                      <th rowSpan={2} className="border border-black px-1 py-1 bg-[#00b0f0] w-14">
                        DEFINITIF
                      </th>
                      <th colSpan={7} className="border border-black px-1 py-0.5 bg-[#00b0f0]">
                        PLT/PLH
                      </th>
                      <th rowSpan={2} className="border border-black px-1 py-1 w-14">
                        BRUTO (Rp)
                      </th>
                      <th rowSpan={2} className="border border-black px-1 py-1 w-12">
                        PPH 21
                      </th>
                      <th rowSpan={2} className="border border-black px-1 py-1 w-7">
                        %
                      </th>
                      <th rowSpan={2} className="border border-black px-1 py-1 w-12">
                        BPJS (Rp)
                      </th>
                      <th rowSpan={2} className="border border-black px-1 py-1 w-8">
                        TPTG
                        <br />
                        R
                      </th>
                      <th rowSpan={2} className="border border-black px-1 py-1 w-12">
                        JML POT.
                      </th>
                    </tr>

                    {/* Row 3 */}
                    <tr className="font-bold text-center text-[9px]">
                      <th className="border border-black px-1 py-1 bg-[#0070c0] text-white w-7">
                        &gt;12
                      </th>
                      <th className="border border-black px-1 py-1 bg-[#0f172a] text-white w-7">
                        TK
                      </th>
                      <th className="border border-black px-1 py-1 bg-[#dc2626] text-white w-8">
                        TMKC
                      </th>
                      <th
                        className="border border-black px-1 py-1 bg-[#0070c0] text-white w-8"
                        title="Tidak Mengikuti Apel Pagi (Jam Masuk SE: Sen–Kam 07:46 / Jum 07:45 WITA)"
                      >
                        APEL
                      </th>
                      <th
                        className="border border-black px-1 py-1 bg-[#0070c0] text-white w-7"
                        title="TL1: Terlambat Sen–Kam 07:47–08:00 · Jum 07:46–08:00 WITA"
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
                        className="border border-black px-1 py-1 bg-[#0070c0] text-white w-6"
                        title="P1 (<= 30 mnt): Sen–Kam 15.45–16.14 · Jum 16.15–16.44"
                      >
                        P1
                      </th>
                      <th
                        className="border border-black px-1 py-1 bg-[#0070c0] text-white w-6"
                        title="P2 (31–60 mnt): Sen–Kam 15.15–15.44 · Jum 15.45–16.14"
                      >
                        P2
                      </th>
                      <th
                        className="border border-black px-1 py-1 bg-[#0070c0] text-white w-6"
                        title="P3 (61–90 mnt): Sen–Kam 14.45–15.14 · Jum 15.15–15.44"
                      >
                        P3
                      </th>
                      <th
                        className="border border-black px-1 py-1 bg-[#0070c0] text-white w-6"
                        title="P4 (> 90 mnt): Sen–Kam < 14.45 · Jum < 15.15"
                      >
                        P4
                      </th>
                      <th
                        className="border border-black px-1 py-1 bg-[#fde047] text-black w-9"
                        title="NONE: Tidak absen pulang tanpa alasan sah"
                      >
                        NONE
                      </th>
                      <th className="border border-black px-1 py-1 bg-[#0070c0] text-white w-7">
                        TU
                      </th>
                      <th className="border border-black px-1 py-1 bg-[#0070c0] text-white w-7">
                        LHK
                      </th>
                      <th className="border border-black px-1 py-1 bg-[#0070c0] text-white w-7">
                        SRT
                      </th>
                      <th className="border border-black px-1 py-1 bg-[#0070c0] text-white w-7">
                        TPT
                      </th>
                      <th className="border border-black px-1 py-1 bg-[#00b0f0] w-11">
                        KIN
                      </th>
                      <th className="border border-black px-1 py-1 bg-[#00b0f0] w-9">
                        POT %
                      </th>
                      <th className="border border-black px-1 py-1 bg-[#00b0f0] min-w-[130px]">
                        JAB PLT
                      </th>
                      <th className="border border-black px-1 py-1 bg-[#00b0f0] min-w-[80px]">
                        TPP PLT
                      </th>
                      <th className="border border-black px-1 py-1 bg-[#00b0f0] min-w-[75px]">
                        20%
                      </th>
                      <th className="border border-black px-1 py-1 bg-[#00b0f0] min-w-[70px]">
                        POT PLT
                      </th>
                      <th className="border border-black px-1 py-1 bg-[#00b0f0] min-w-[80px]">
                        BERSIH
                      </th>
                    </tr>

                    {/* Row 4: Indeks Kolom Resmi 1..74 */}
                    <tr className="text-center font-semibold text-[9px] bg-slate-50 print:bg-white">
                      {COL_INDICES.map((colIdx, colPos) => {
                        const stickyClass =
                          colPos === 0
                            ? 'bg-slate-100 print:bg-white md:sticky md:left-0 md:z-20 print:static'
                            : colPos === 1
                              ? 'bg-slate-100 print:bg-white md:sticky md:left-[40px] md:z-20 print:static'
                              : colPos === 2
                                ? 'bg-slate-100 print:bg-white md:sticky md:left-[260px] md:z-20 md:shadow-[2px_0_5px_-2px_rgba(0,0,0,0.16)] print:static print:shadow-none'
                                : '';
                        return (
                          <th key={colIdx} className={`border border-black px-1 py-0.5 ${stickyClass}`}>
                            {colIdx}
                          </th>
                        );
                      })}
                    </tr>
                  </thead>

                  <tbody>
                    {sheet.rows.length === 0 ? (
                      <tr>
                        <td
                          colSpan={showEditMenu ? 51 : 50}
                          className="border border-black py-8 text-center text-xs"
                        >
                          {isLoadingData
                            ? 'Memuat data Form Validasi Siap Cetak dari database...'
                            : 'Tidak ada data ASN untuk filter ini.'}
                        </td>
                      </tr>
                    ) : (
                      sheet.rows.map((e, i) => (
                        <tr
                          key={e.id}
                          className="group odd:bg-white even:bg-slate-50/75 hover:bg-sky-50/80 print:even:bg-white"
                        >
                          <td className="border border-black px-1.5 py-1 text-center tabular-nums w-[40px] min-w-[40px] bg-white group-even:bg-slate-50 group-hover:bg-sky-50 print:bg-white md:sticky md:left-0 md:z-10 print:static">
                            {i + 1}
                          </td>
                          <td className="border border-black px-2 py-1 w-[220px] min-w-[220px] font-semibold bg-white group-even:bg-slate-50 group-hover:bg-sky-50 print:bg-white md:sticky md:left-[40px] md:z-10 print:static">
                            {e.nama}
                          </td>
                          <td className="border border-black px-2 py-1 text-center font-mono tabular-nums whitespace-nowrap w-[148px] min-w-[148px] bg-white group-even:bg-slate-50 group-hover:bg-sky-50 print:bg-white md:sticky md:left-[260px] md:z-10 md:shadow-[2px_0_5px_-2px_rgba(0,0,0,0.12)] print:static print:shadow-none">
                            {e.nip}
                          </td>
                          <td className="border border-black px-1.5 py-1 text-center whitespace-nowrap">
                            {e.golongan}
                          </td>
                          <td className="border border-black px-2 py-1 min-w-[215px]">{e.jabatan}</td>
                          <td className="border border-black px-1 py-0.5 text-center tabular-nums">
                            {e.kelasJabatan}
                          </td>
                          <td className="border border-black px-1 py-0.5 text-right tabular-nums">
                            {formatRupiah(e.tppDasar)}
                          </td>
                          <td className="border border-black px-1 py-0.5 text-right tabular-nums">
                            {formatRupiah(e.kinerjaMax)}
                          </td>
                          <td className="border border-black px-1 py-0.5 text-right tabular-nums">
                            {formatRupiah(e.disiplinMax)}
                          </td>
                          <td className="border border-black px-1 py-0.5 text-center">{e.skp}</td>

                          {/* Kolom 11..30 */}
                          <td className="border border-black px-0.5 py-0.5 text-center tabular-nums">
                            {nz(e.penalties.tmkLebih12)}
                          </td>
                          <td className="border border-black px-0.5 py-0.5 text-center tabular-nums">
                            {nz(e.penalties.tk)}
                          </td>
                          <td className="border border-black px-0.5 py-0.5 text-center tabular-nums">
                            {nz(e.penalties.tmkc)}
                          </td>
                          <td className="border border-black px-0.5 py-0.5 text-center tabular-nums">
                            {nz(e.penalties.apel)}
                          </td>
                          <td className="border border-black px-0.5 py-0.5 text-center tabular-nums">
                            {nz(e.penalties.tl1)}
                          </td>
                          <td className="border border-black px-0.5 py-0.5 text-center tabular-nums">
                            {nz(e.penalties.tl2)}
                          </td>
                          <td className="border border-black px-0.5 py-0.5 text-center tabular-nums">
                            {nz(e.penalties.tl3)}
                          </td>
                          <td className="border border-black px-0.5 py-0.5 text-center tabular-nums">
                            {nz(e.penalties.tl4)}
                          </td>
                          <td className="border border-black px-0.5 py-0.5 text-center tabular-nums">
                            {nz(e.penalties.tl5)}
                          </td>
                          <td className="border border-black px-0.5 py-0.5 text-center tabular-nums">
                            {nz(e.penalties.tl6)}
                          </td>
                          <td className="border border-black px-0.5 py-0.5 text-center tabular-nums">
                            {nz(e.penalties.p1)}
                          </td>
                          <td className="border border-black px-0.5 py-0.5 text-center tabular-nums">
                            {nz(e.penalties.p2)}
                          </td>
                          <td className="border border-black px-0.5 py-0.5 text-center tabular-nums">
                            {nz(e.penalties.p3)}
                          </td>
                          <td className="border border-black px-0.5 py-0.5 text-center tabular-nums">
                            {nz(e.penalties.p4)}
                          </td>
                          <td className="border border-black px-0.5 py-0.5 text-center tabular-nums">
                            {nz(e.penalties.none)}
                          </td>
                          <td className="border border-black px-0.5 py-0.5 text-center tabular-nums">
                            {nz(e.penalties.tu)}
                          </td>
                          <td className="border border-black px-0.5 py-0.5 text-center tabular-nums">
                            {nz(e.penalties.lhk)}
                          </td>
                          <td className="border border-black px-0.5 py-0.5 text-center tabular-nums">
                            {nz(e.penalties.srt)}
                          </td>
                          <td className="border border-black px-0.5 py-0.5 text-center tabular-nums">
                            {nz(e.penalties.tpt)}
                          </td>

                          {/* Potongan TPP 54..58 */}
                          <td className="border border-black px-1 py-0.5 text-right tabular-nums">
                            {moneyDash(e.potDisiplin)}
                          </td>
                          <td className="border border-black px-1 py-0.5 text-right tabular-nums">
                            {moneyDash(e.potProduktivitas)}
                          </td>
                          <td className="border border-black px-1 py-0.5 text-right tabular-nums">
                            {moneyDash(e.pot100)}
                          </td>
                          <td className="border border-black px-1 py-0.5 text-right tabular-nums">
                            {moneyDash(e.jmlPotTpp)}
                          </td>
                          <td className="border border-black px-1 py-0.5 text-right tabular-nums">
                            {moneyDash(e.totalPot)}
                          </td>

                          {/* Perolehan 59..66 */}
                          <td className="border border-black px-1 py-0.5 text-right tabular-nums">
                            {e.definitif > 0 ? formatRupiah(e.definitif) : '-'}
                          </td>
                          <td className="border border-black px-0.5 py-0.5 text-center">
                            {e.plt ? e.plt.skpPlt : ''}
                          </td>
                          <td className="border border-black px-0.5 py-0.5 text-center tabular-nums">
                            {e.plt ? (e.plt.potPltPersen > 0 ? `${e.plt.potPltPersen}%` : '-') : ''}
                          </td>
                          <td className="border border-black px-1 py-0.5">
                            {e.plt ? e.plt.jabatanPlt : ''}
                          </td>
                          <td className="border border-black px-1 py-0.5 text-right tabular-nums">
                            {e.plt ? formatRupiah(e.plt.tppPltDasar) : ''}
                          </td>
                          <td className="border border-black px-1 py-0.5 text-right tabular-nums">
                            {moneyDash(e.plt20)}
                          </td>
                          <td className="border border-black px-1 py-0.5 text-right tabular-nums">
                            {moneyDash(e.potPlt)}
                          </td>
                          <td className="border border-black px-1 py-0.5 text-right tabular-nums">
                            {moneyDash(e.pltBersih)}
                          </td>

                          {/* Potongan Pajak & Terima 67..74 */}
                          <td className="border border-black px-1 py-0.5 text-right tabular-nums">
                            {e.bruto > 0 ? formatRupiah(e.bruto) : '-'}
                          </td>
                          <td className="border border-black px-1 py-0.5 text-right tabular-nums">
                            {moneyDash(e.pph21)}
                          </td>
                          <td className="border border-black px-0.5 py-0.5 text-center tabular-nums">
                            {e.pph21Tarif}%
                          </td>
                          <td className="border border-black px-1 py-0.5 text-right tabular-nums">
                            {moneyDash(e.bpjs)}
                          </td>
                          <td className="border border-black px-1 py-0.5 text-right tabular-nums">
                            {moneyDash(e.tptgr)}
                          </td>
                          <td className="border border-black px-1 py-0.5 text-right tabular-nums">
                            {moneyDash(e.jmlPotonganPajak)}
                          </td>
                          <td className="border border-black px-1 py-0.5 text-right font-bold tabular-nums">
                            {e.jumlahTerima > 0 ? formatRupiah(e.jumlahTerima) : '-'}
                          </td>
                          <td className="border border-black px-1 py-0.5 text-center tabular-nums">
                            {i + 1}
                          </td>
                          {showEditMenu && (
                            <td className="no-print border border-black px-1 py-0.5 text-center bg-slate-50">
                              <div className="inline-flex items-center gap-0.5">
                                <button
                                  type="button"
                                  onClick={() => setEditingEmp(e)}
                                  className="p-1 rounded text-sky-700 hover:bg-sky-100"
                                  title={`Edit ${e.nama}`}
                                >
                                  <Edit3 className="h-3 w-3" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => onDeleteEmployee(e.id)}
                                  className="p-1 rounded text-slate-400 hover:text-rose-700 hover:bg-rose-100"
                                  title={`Hapus ${e.nama}`}
                                >
                                  <Trash2 className="h-3 w-3" />
                                </button>
                              </div>
                            </td>
                          )}
                        </tr>
                      ))
                    )}
                  </tbody>

                  {sheet.rows.length > 0 && (
                    <tfoot>
                      <tr className="font-bold bg-white">
                        <td colSpan={6} className="border border-black px-2 py-1 text-center">
                          JUMLAH KESELURUHAN
                        </td>
                        <td className="border border-black px-1 py-1 text-right tabular-nums">
                          {formatRupiah(sum((e) => e.tppDasar))}
                        </td>
                        <td className="border border-black px-1 py-1 text-right tabular-nums">
                          {formatRupiah(sum((e) => e.kinerjaMax))}
                        </td>
                        <td className="border border-black px-1 py-1 text-right tabular-nums">
                          {formatRupiah(sum((e) => e.disiplinMax))}
                        </td>
                        <td className="border border-black" />
                        {Array.from({ length: 19 }).map((_, idx) => (
                          <td key={idx} className="border border-black" />
                        ))}
                        <td className="border border-black px-1 py-1 text-right tabular-nums">
                          {moneyDash(sum((e) => e.potDisiplin))}
                        </td>
                        <td className="border border-black px-1 py-1 text-right tabular-nums">
                          {moneyDash(sum((e) => e.potProduktivitas))}
                        </td>
                        <td className="border border-black px-1 py-1 text-right tabular-nums">
                          {moneyDash(sum((e) => e.pot100))}
                        </td>
                        <td className="border border-black px-1 py-1 text-right tabular-nums">
                          {moneyDash(sum((e) => e.jmlPotTpp))}
                        </td>
                        <td className="border border-black px-1 py-1 text-right tabular-nums">
                          {moneyDash(sum((e) => e.totalPot))}
                        </td>
                        <td className="border border-black px-1 py-1 text-right tabular-nums">
                          {formatRupiah(sum((e) => e.definitif))}
                        </td>
                        <td className="border border-black" />
                        <td className="border border-black" />
                        <td className="border border-black" />
                        <td className="border border-black px-1 py-1 text-right tabular-nums">
                          {tppPltTotal > 0 ? formatRupiah(tppPltTotal) : '-'}
                        </td>
                        <td className="border border-black px-1 py-1 text-right tabular-nums">
                          {moneyDash(sum((e) => e.plt20))}
                        </td>
                        <td className="border border-black px-1 py-1 text-right tabular-nums">
                          {moneyDash(sum((e) => e.potPlt))}
                        </td>
                        <td className="border border-black px-1 py-1 text-right tabular-nums">
                          {moneyDash(sum((e) => e.pltBersih))}
                        </td>
                        <td className="border border-black px-1 py-1 text-right tabular-nums">
                          {formatRupiah(sum((e) => e.bruto))}
                        </td>
                        <td className="border border-black px-1 py-1 text-right tabular-nums">
                          {moneyDash(sum((e) => e.pph21))}
                        </td>
                        <td className="border border-black px-0.5 py-1 text-center">-</td>
                        <td className="border border-black px-1 py-1 text-right tabular-nums">
                          {moneyDash(sum((e) => e.bpjs))}
                        </td>
                        <td className="border border-black px-1 py-1 text-right tabular-nums">
                          {tptgrTotal > 0 ? formatRupiah(tptgrTotal) : '-'}
                        </td>
                        <td className="border border-black px-1 py-1 text-right tabular-nums">
                          {moneyDash(sum((e) => e.jmlPotonganPajak))}
                        </td>
                        <td className="border border-black px-1 py-1 text-right tabular-nums">
                          {formatRupiah(sum((e) => e.jumlahTerima))}
                        </td>
                        <td className="border border-black" />
                        {showEditMenu && <td className="no-print border border-black bg-slate-50" />}
                      </tr>
                    </tfoot>
                  )}
                </table>

                {/* Blok Validasi BKPSDM (Kiri) & Pengesahan Sekretaris Daerah (Kanan) */}
                <div className="print-avoid-break mt-4 flex items-start justify-between gap-8 text-[9px]">
                  {/* Kotak Validasi BKPSDM */}
                  <div className="w-[430px] border border-black">
                    <div
                      className={`border-b border-black py-1 px-2 text-center font-bold ${
                        statusBkpsdm === 'SESUAI' ? 'bg-emerald-100' : 'bg-white'
                      }`}
                    >
                      {statusBkpsdm === 'SESUAI' ? '✓ ' : ''}
                      Hasil Rekapitulasi Kehadiran dan Produktifitas Kinerja Sesuai
                    </div>
                    <div
                      className={`border-b border-black py-1 px-2 text-center font-bold ${
                        statusBkpsdm === 'TIDAK_SESUAI' ? 'bg-rose-100' : 'bg-white'
                      }`}
                    >
                      {statusBkpsdm === 'TIDAK_SESUAI' ? '✓ ' : ''}
                      Hasil Rekapitulasi Kehadiran dan Produktifitas Kinerja Tidak Sesuai
                    </div>
                    <div className="border-b border-black py-1 px-2 text-center font-bold">
                      TANGGAL :{' '}
                      {verificationDateText.trim()
                        ? verificationDateText
                        : `_____________________________ ${period.tahun}`}
                    </div>
                    <div className="grid grid-cols-12 px-2 py-1.5 text-center leading-snug">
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

                  {/* Tanda Tangan Sekretaris Daerah */}
                  <div className="w-[270px] text-center leading-snug pt-0.5 mr-6">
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
          );
        })}
      </div>

      {/* Verification Reminder Notice if any issues remain */}
      {calculated.some((e) => !e.isVerified) && (
        <div className="no-print rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs text-amber-900">
          <div className="flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 text-amber-700 shrink-0" />
            <span>
              Masih terdapat temuan verifikasi otomatis pada data bulan ini. Anda dapat meninjaunya sebelum mencetak dokumen final.
            </span>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('verifikasi')}
            className="h-8 px-3 rounded-md bg-amber-700 text-xs font-semibold text-white hover:bg-amber-800"
          >
            Tinjau Verifikasi Otomatis
          </button>
        </div>
      )}

      {editingEmp !== null && (
        <EmployeeEditModal
          employee={editingEmp === 'NEW' ? null : editingEmp}
          nextNo={calculated.length + 1}
          onSave={(rec) => {
            onSaveEmployee(rec);
            setEditingEmp(null);
            setQuickEditId('');
            setSyncMessage(`Perubahan data ${rec.nama} langsung diperbarui pada Form Validasi Siap Cetak.`);
            setTimeout(() => setSyncMessage(null), 4000);
          }}
          onClose={() => {
            setEditingEmp(null);
            setQuickEditId('');
          }}
        />
      )}
    </div>
  );
};
