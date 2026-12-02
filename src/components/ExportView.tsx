import React, { useState } from 'react';
import { FileSpreadsheet, FileText, Download, CheckCircle2 } from 'lucide-react';
import { CalculatedEmployeeTPP, PeriodReport, SignatoryConfig } from '../types/tpp';
import { formatRupiahPrefix } from '../utils/tppCalculator';
import {
  exportRekapitulasiPDF,
  exportSptjmPDF,
  exportToExcel,
} from '../utils/exportReports';

interface ExportViewProps {
  period: PeriodReport;
  calculated: CalculatedEmployeeTPP[];
  onUpdateSignatories: (sig: SignatoryConfig) => void;
}

export const ExportView: React.FC<ExportViewProps> = ({
  period,
  calculated,
  onUpdateSignatories,
}) => {
  const [sig, setSig] = useState<SignatoryConfig>(period.signatories);
  const [pdfScope, setPdfScope] = useState<'SEPARATE' | 'ALL' | 'PNS' | 'PPPK'>('SEPARATE');
  const [busyMessage, setBusyMessage] = useState<string | null>(null);

  const pnsList = calculated.filter((e) => e.kategori !== 'PPPK');
  const pppkList = calculated.filter((e) => e.kategori === 'PPPK');
  const totalBruto = calculated.reduce((s, e) => s + e.bruto, 0);
  const totalNetto = calculated.reduce((s, e) => s + e.jumlahTerima, 0);

  const handleSaveSig = () => {
    onUpdateSignatories(sig);
    setBusyMessage('Pengaturan penandatangan dan tanggal surat berhasil disimpan.');
    setTimeout(() => setBusyMessage(null), 4000);
  };

  const handleExcel = () => {
    onUpdateSignatories(sig);
    exportToExcel({ ...period, signatories: sig }, calculated);
    setBusyMessage('File Excel (.xlsx) berhasil diunduh dengan 4 lembar kerja.');
    setTimeout(() => setBusyMessage(null), 4000);
  };

  const handlePdfRekap = async () => {
    onUpdateSignatories(sig);
    setBusyMessage('Menyusun dokumen PDF Rekapitulasi F4 Landscape...');
    await exportRekapitulasiPDF({ ...period, signatories: sig }, calculated, pdfScope);
    setBusyMessage('File PDF Rekapitulasi Form Validasi berhasil diunduh.');
    setTimeout(() => setBusyMessage(null), 4000);
  };

  const handlePdfSptjm = async () => {
    onUpdateSignatories(sig);
    setBusyMessage('Menyusun dokumen PDF SPTJM Lampiran VI...');
    await exportSptjmPDF({ ...period, signatories: sig }, calculated);
    setBusyMessage('File PDF SPTJM Lampiran VI berhasil diunduh.');
    setTimeout(() => setBusyMessage(null), 4000);
  };

  return (
    <div className="space-y-6">
      {busyMessage && (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 flex items-center gap-2.5 text-xs font-medium text-emerald-900">
          <CheckCircle2 className="h-4 w-4 text-emerald-700 shrink-0" />
          <span>{busyMessage}</span>
        </div>
      )}

      {/* Export Action Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        <div className="rounded-xl border border-slate-200 bg-white p-5 flex flex-col justify-between gap-4">
          <div className="space-y-2">
            <div className="h-10 w-10 rounded-lg bg-emerald-50 border border-emerald-200 flex items-center justify-center text-emerald-700">
              <FileSpreadsheet className="h-5 w-5" />
            </div>
            <h3 className="text-base font-bold text-slate-900">Ekspor Format Excel (.xlsx)</h3>
            <p className="text-xs text-slate-600 leading-relaxed">
              Menghasilkan workbook 4 sheet: Lembar PNS &amp; CPNS ({pnsList.length} ASN), Lembar PPPK ({pppkList.length} ASN), Ringkasan per Bagian, dan Log Hasil Verifikasi Otomatis.
            </p>
          </div>
          <button
            type="button"
            onClick={handleExcel}
            className="w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-lg bg-emerald-700 text-xs sm:text-sm font-semibold text-white hover:bg-emerald-800 transition-colors"
          >
            <Download className="h-4 w-4" />
            <span>Unduh Laporan Excel</span>
          </button>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5 flex flex-col justify-between gap-4">
          <div className="space-y-2">
            <div className="h-10 w-10 rounded-lg bg-sky-50 border border-sky-200 flex items-center justify-center text-sky-700">
              <FileText className="h-5 w-5" />
            </div>
            <h3 className="text-base font-bold text-slate-900">PDF Daftar Rekapitulasi (Legal)</h3>
            <p className="text-xs text-slate-600 leading-relaxed">
              Format cetak resmi Legal Landscape (355,6 × 215,9 mm) agar kolom NIP memanjang 1 baris, lengkap dengan Kop Setda Lombok Barat, kolom validasi BKPSDM, dan tanda tangan Sekretaris Daerah.
            </p>
            <div className="pt-1">
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                Cakupan Lembar PDF
              </label>
              <select
                value={pdfScope}
                onChange={(e) => setPdfScope(e.target.value as any)}
                className="w-full h-8 rounded-lg border border-slate-200 bg-slate-50 px-2.5 text-xs"
              >
                <option value="SEPARATE">2 Lembar Resmi (PNS/CPNS + PPPK)</option>
                <option value="PNS">Hanya Lembar PNS &amp; CPNS</option>
                <option value="PPPK">Hanya Lembar PPPK</option>
                <option value="ALL">Gabungan 1 Tabel (Semua ASN)</option>
              </select>
            </div>
          </div>
          <button
            type="button"
            onClick={handlePdfRekap}
            className="w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-lg bg-sky-700 text-xs sm:text-sm font-semibold text-white hover:bg-sky-800 transition-colors"
          >
            <Download className="h-4 w-4" />
            <span>Unduh PDF Rekapitulasi</span>
          </button>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5 flex flex-col justify-between gap-4">
          <div className="space-y-2">
            <div className="h-10 w-10 rounded-lg bg-slate-100 border border-slate-200 flex items-center justify-center text-slate-700">
              <FileText className="h-5 w-5" />
            </div>
            <h3 className="text-base font-bold text-slate-900">PDF SPTJM (Lampiran VI)</h3>
            <p className="text-xs text-slate-600 leading-relaxed">
              Surat Pernyataan Tanggung Jawab Mutlak sesuai Lampiran VI Perbup No. 98 Tahun 2025 dengan total Bruto/Netto terhitung otomatis dan kolom Materai Rp 10.000.
            </p>
          </div>
          <button
            type="button"
            onClick={handlePdfSptjm}
            className="w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-lg bg-slate-900 text-xs sm:text-sm font-semibold text-white hover:bg-slate-800 transition-colors"
          >
            <Download className="h-4 w-4" />
            <span>Unduh PDF SPTJM</span>
          </button>
        </div>
      </div>

      {/* Signatory Configuration + Live Kop Preview */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
        <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
          <div className="flex items-center justify-between border-b border-slate-100 pb-3">
            <div>
              <h3 className="text-sm font-bold text-slate-900">
                Konfigurasi Penandatangan &amp; Tanggal Pengesahan
              </h3>
              <p className="text-xs text-slate-500">
                Diterapkan langsung pada cetakan PDF Rekapitulasi dan SPTJM
              </p>
            </div>
            <button
              type="button"
              onClick={handleSaveSig}
              className="px-3.5 py-1.5 rounded-lg border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              Simpan Konfigurasi
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Tempat</label>
              <input
                type="text"
                value={sig.kota}
                onChange={(e) => setSig({ ...sig, kota: e.target.value })}
                className="w-full h-9 rounded-lg border border-slate-200 px-3"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Tanggal / Bulan Surat</label>
              <input
                type="text"
                value={sig.tanggalSurat}
                onChange={(e) => setSig({ ...sig, tanggalSurat: e.target.value })}
                className="w-full h-9 rounded-lg border border-slate-200 px-3"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Nama Sekretaris Daerah</label>
              <input
                type="text"
                value={sig.sekdaNama}
                onChange={(e) => setSig({ ...sig, sekdaNama: e.target.value })}
                className="w-full h-9 rounded-lg border border-slate-200 px-3"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">NIP Sekretaris Daerah</label>
              <input
                type="text"
                value={sig.sekdaNip}
                onChange={(e) => setSig({ ...sig, sekdaNip: e.target.value })}
                className="w-full h-9 rounded-lg border border-slate-200 px-3 font-mono"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">
                Kabid Penilaian Kinerja BKPSDM
              </label>
              <input
                type="text"
                value={sig.bkpsdmNama}
                onChange={(e) => setSig({ ...sig, bkpsdmNama: e.target.value })}
                className="w-full h-9 rounded-lg border border-slate-200 px-3"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">NIP Kabid BKPSDM</label>
              <input
                type="text"
                value={sig.bkpsdmNip}
                onChange={(e) => setSig({ ...sig, bkpsdmNip: e.target.value })}
                className="w-full h-9 rounded-lg border border-slate-200 px-3 font-mono"
              />
            </div>
          </div>
        </div>

        {/* Live Official Kop Preview */}
        <div className="rounded-xl border border-slate-200 bg-white p-6 space-y-4">
          <div className="flex items-center gap-4 pb-3 border-b-2 border-slate-900">
            <img
              src="/assets/aistudio/logo_lobar_5ed90816.jpg"
              alt="Logo Kabupaten Lombok Barat"
              referrerPolicy="no-referrer"
              className="h-14 w-12 object-contain shrink-0"
            />
            <div className="flex-1 text-center">
              <p className="text-xs font-bold tracking-wide text-slate-900">
                PEMERINTAH KABUPATEN LOMBOK BARAT
              </p>
              <p className="text-base font-bold text-slate-900">SEKRETARIAT DAERAH</p>
              <p className="text-[11px] text-slate-600">
                Jalan Soekarno Hatta Giri Menang Kode Pos : 83363 Telp &amp; Fax : (0370) 6183006
              </p>
            </div>
          </div>

          <div className="text-center space-y-1">
            <p className="text-xs font-bold text-slate-900">
              PRATINJAU RINGKASAN DOKUMEN PENGESAHAN · {period.label.toUpperCase()}
            </p>
            <p className="text-xs text-slate-500">
              Total {calculated.length} ASN · Bruto{' '}
              <span className="font-mono font-semibold text-slate-800">
                {formatRupiahPrefix(totalBruto)}
              </span>{' '}
              · Netto{' '}
              <span className="font-mono font-semibold text-sky-800">
                {formatRupiahPrefix(totalNetto)}
              </span>
            </p>
          </div>

          <div className="grid grid-cols-2 gap-4 pt-3 text-xs border-t border-slate-100">
            <div className="rounded-lg border border-slate-200 p-3 space-y-1.5">
              <p className="font-semibold text-slate-800">Validasi BKPSDM</p>
              <p className="text-[11px] text-slate-600">
                Status:{' '}
                <strong className="text-slate-900">
                  {sig.statusValidasiBkpsdm === 'SESUAI'
                    ? 'Sesuai'
                    : sig.statusValidasiBkpsdm === 'TIDAK_SESUAI'
                    ? 'Tidak Sesuai'
                    : 'Menunggu'}
                </strong>
              </p>
              <p className="text-[11px] font-semibold text-slate-900 pt-2">{sig.bkpsdmNama}</p>
              <p className="text-[10px] font-mono text-slate-500">NIP. {sig.bkpsdmNip}</p>
            </div>

            <div className="rounded-lg border border-slate-200 p-3 space-y-1.5 text-center">
              <p className="text-[11px] text-slate-600">
                {sig.kota}, {sig.tanggalSurat}
              </p>
              <p className="font-semibold text-slate-800">SEKRETARIS DAERAH</p>
              <p className="text-[11px] font-semibold text-slate-900 pt-2">{sig.sekdaNama}</p>
              <p className="text-[10px] font-mono text-slate-500">NIP. {sig.sekdaNip}</p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
