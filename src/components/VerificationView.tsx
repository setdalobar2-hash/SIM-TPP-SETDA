import React, { useMemo, useState } from 'react';
import {
  ShieldCheck,
  AlertTriangle,
  AlertCircle,
  Info,
  Wrench,
  CheckCircle2,
} from 'lucide-react';
import { CalculatedEmployeeTPP, PeriodReport, VerificationIssue } from '../types/tpp';

interface VerificationViewProps {
  period: PeriodReport;
  calculated: CalculatedEmployeeTPP[];
  onAutoFixIssue: (issue: VerificationIssue) => void;
  onAutoFixAll: () => void;
  onUpdateBkpsdmStatus: (status: 'SESUAI' | 'TIDAK_SESUAI' | 'MENUNGGU') => void;
}

export const VerificationView: React.FC<VerificationViewProps> = ({
  period,
  calculated,
  onAutoFixIssue,
  onAutoFixAll,
  onUpdateBkpsdmStatus,
}) => {
  const [severityFilter, setSeverityFilter] = useState<'ALL' | 'error' | 'warning' | 'info'>('ALL');

  const allIssues = useMemo(
    () => calculated.flatMap((e) => e.verificationIssues),
    [calculated]
  );

  const filteredIssues = useMemo(() => {
    if (severityFilter === 'ALL') return allIssues;
    return allIssues.filter((i) => i.severity === severityFilter);
  }, [allIssues, severityFilter]);

  const errorCount = allIssues.filter((i) => i.severity === 'error').length;
  const warningCount = allIssues.filter((i) => i.severity === 'warning').length;
  const infoCount = allIssues.filter((i) => i.severity === 'info').length;
  const autoFixableCount = allIssues.filter((i) => i.autoFixable).length;
  const compliantCount = calculated.filter((e) => e.isVerified).length;

  return (
    <div className="space-y-6">
      {/* Header Summary */}
      <div className="rounded-xl border border-slate-200 bg-white p-6 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2 text-xs font-medium text-sky-800">
            <ShieldCheck className="h-4 w-4" />
            <span>Audit Kepatuhan Otomatis · {period.label}</span>
          </div>
          <h2 className="text-lg font-bold text-slate-900">
            Verifikasi Akurasi Data Sesuai Golongan, Perbup 98/2025 &amp; SK Perubahan 2025
          </h2>
          <p className="text-xs text-slate-500 max-w-2xl">
            Sistem memvalidasi tarif PPh 21 tiap golongan (Gol IV 15%, Gol III 5%, Gol II/I/PPPK 0%), besaran TPP dasar sesuai kelas jabatan &amp; status CPNS/PPPK, aturan Pasal 19/27 (tidak masuk/apel &ge; 10 hari), serta duplikasi NIP definitif.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3 shrink-0">
          {autoFixableCount > 0 && (
            <button
              type="button"
              onClick={onAutoFixAll}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-sky-700 text-xs sm:text-sm font-semibold text-white hover:bg-sky-800 whitespace-nowrap"
            >
              <Wrench className="h-4 w-4" />
              <span>Perbaiki Otomatis ({autoFixableCount} Item)</span>
            </button>
          )}
        </div>
      </div>

      {/* 4 Audit Metrics */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs font-medium text-slate-500">ASN Lolos Verifikasi</p>
          <p className="mt-1.5 text-2xl font-bold font-mono tabular-nums text-emerald-700">
            {compliantCount} / {calculated.length}
          </p>
          <p className="mt-1 text-xs text-slate-500">Sesuai golongan &amp; pagu SK</p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs font-medium text-slate-500">Kesalahan Kritis (Golongan/Pajak)</p>
          <p className="mt-1.5 text-2xl font-bold font-mono tabular-nums text-rose-700">
            {errorCount}
          </p>
          <p className="mt-1 text-xs text-slate-500">Wajib diperbaiki sebelum bayar</p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs font-medium text-slate-500">Peringatan (Selisih SK / NIP Ganda)</p>
          <p className="mt-1.5 text-2xl font-bold font-mono tabular-nums text-amber-700">
            {warningCount}
          </p>
          <p className="mt-1 text-xs text-slate-500">Perlu konfirmasi BKPSDM/Setda</p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs font-medium text-slate-500">Catatan Regulasi (Pasal 19/27/SKP)</p>
          <p className="mt-1.5 text-2xl font-bold font-mono tabular-nums text-sky-800">
            {infoCount}
          </p>
          <p className="mt-1 text-xs text-slate-500">Pemotongan otomatis sesuai aturan</p>
        </div>
      </div>

      {/* Checklist Validasi BKPSDM (Sesuai Form Validasi Bawah) */}
      <div className="rounded-xl border border-slate-200 bg-white p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h3 className="text-sm font-semibold text-slate-900">
            Penetapan Hasil Validasi BKPSDM Kab. Lombok Barat
          </h3>
          <p className="text-xs text-slate-500 mt-0.5">
            Pilihan ini tercetak langsung pada kolom kotak verifikasi PDF Daftar Rekapitulasi TPP ASN.
          </p>
        </div>
        <div className="inline-flex items-center gap-1 p-1 rounded-lg bg-slate-100 shrink-0">
          {(['SESUAI', 'TIDAK_SESUAI', 'MENUNGGU'] as const).map((st) => (
            <button
              key={st}
              type="button"
              onClick={() => onUpdateBkpsdmStatus(st)}
              className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap ${
                period.signatories.statusValidasiBkpsdm === st
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {st === 'SESUAI' ? 'Hasil Sesuai' : st === 'TIDAK_SESUAI' ? 'Tidak Sesuai' : 'Menunggu'}
            </button>
          ))}
        </div>
      </div>

      {/* Findings Table */}
      <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <h3 className="text-sm font-semibold text-slate-900">
            Daftar Temuan Verifikasi ({filteredIssues.length})
          </h3>
          <div className="inline-flex items-center gap-1 p-1 rounded-lg bg-slate-100 self-start">
            {(
              [
                { id: 'ALL', label: `Semua (${allIssues.length})` },
                { id: 'error', label: `Kritis (${errorCount})` },
                { id: 'warning', label: `Peringatan (${warningCount})` },
                { id: 'info', label: `Info (${infoCount})` },
              ] as const
            ).map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setSeverityFilter(t.id)}
                className={`px-3 py-1 rounded-md text-xs font-medium whitespace-nowrap ${
                  severityFilter === t.id
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>
        </div>

        {filteredIssues.length === 0 ? (
          <div className="p-10 text-center space-y-2">
            <CheckCircle2 className="h-8 w-8 text-emerald-600 mx-auto" />
            <p className="text-sm font-semibold text-slate-900">
              Tidak ada temuan pada kategori ini
            </p>
            <p className="text-xs text-slate-500">
              Seluruh data ASN telah terverifikasi sesuai golongan dan peraturan yang berlaku.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {filteredIssues.map((issue) => (
              <div
                key={issue.id}
                className="px-5 py-4 flex flex-col md:flex-row md:items-center justify-between gap-4 hover:bg-slate-50/70"
              >
                <div className="flex items-start gap-3.5 min-w-0">
                  {issue.severity === 'error' ? (
                    <AlertCircle className="h-5 w-5 text-rose-600 shrink-0 mt-0.5" />
                  ) : issue.severity === 'warning' ? (
                    <AlertTriangle className="h-5 w-5 text-amber-600 shrink-0 mt-0.5" />
                  ) : (
                    <Info className="h-5 w-5 text-sky-700 shrink-0 mt-0.5" />
                  )}
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span
                        className={`font-semibold ${
                          issue.severity === 'error'
                            ? 'text-rose-700'
                            : issue.severity === 'warning'
                            ? 'text-amber-800'
                            : 'text-sky-800'
                        }`}
                      >
                        {issue.title}
                      </span>
                      <span aria-hidden="true" className="text-slate-300">·</span>
                      <span className="font-semibold text-slate-900">{issue.employeeName}</span>
                      <span aria-hidden="true" className="text-slate-300">·</span>
                      <span className="font-mono text-slate-500">
                        {issue.nip} (Gol. {issue.golongan})
                      </span>
                    </div>
                    <p className="text-xs text-slate-600 leading-relaxed">{issue.description}</p>
                    {(issue.actualValue || issue.expectedValue) && (
                      <div className="flex flex-wrap items-center gap-4 text-[11px] font-mono tabular-nums pt-0.5">
                        <span className="text-slate-500">
                          Tercatat: <strong className="text-slate-800">{issue.actualValue}</strong>
                        </span>
                        <span className="text-slate-500">
                          Acuan Regulasi:{' '}
                          <strong className="text-emerald-700">{issue.expectedValue}</strong>
                        </span>
                      </div>
                    )}
                  </div>
                </div>

                {issue.autoFixable && (
                  <button
                    type="button"
                    onClick={() => onAutoFixIssue(issue)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-sky-200 bg-sky-50 text-xs font-semibold text-sky-800 hover:bg-sky-100 whitespace-nowrap shrink-0 self-start md:self-center"
                  >
                    <Wrench className="h-3.5 w-3.5" />
                    <span>Perbaiki Otomatis</span>
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
