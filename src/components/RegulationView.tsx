import React, { useState } from 'react';
import {
  PERBUP_98_DISCIPLINE_RATES,
  SKP_WEIGHT_MAP,
  SK_BESARAN_TPP_SETDA,
} from '../data/regulasiData';
import { formatRupiahPrefix } from '../utils/tppCalculator';
import { WORKING_HOURS_SE_2026 } from '../utils/attendanceCalculator';
import { SkpPredicate } from '../types/tpp';

export const RegulationView: React.FC = () => {
  const [tab, setTab] = useState<'SK' | 'DISIPLIN' | 'PASAL'>('SK');

  return (
    <div className="space-y-6">
      <div className="rounded-xl border border-slate-200 bg-white p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-base font-bold text-slate-900">
            Referensi Regulasi Resmi TPP Kabupaten Lombok Barat
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Perbup No. 98 Tahun 2025, SK No. 100.3.3.2/348/BPKAD/2025, Perbup No. 81 Tahun 2026 &amp; SE Sekda {WORKING_HOURS_SE_2026.seNumber}
          </p>
        </div>

        <div className="inline-flex items-center gap-1 p-1 rounded-lg bg-slate-100 self-start">
          <button
            type="button"
            onClick={() => setTab('SK')}
            className={`px-3.5 py-1.5 rounded-md text-xs font-semibold whitespace-nowrap ${
              tab === 'SK' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
            }`}
          >
            Besaran TPP (SK Perubahan)
          </button>
          <button
            type="button"
            onClick={() => setTab('DISIPLIN')}
            className={`px-3.5 py-1.5 rounded-md text-xs font-semibold whitespace-nowrap ${
              tab === 'DISIPLIN' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
            }`}
          >
            Matriks Potongan (Lampiran IV &amp; V)
          </button>
          <button
            type="button"
            onClick={() => setTab('PASAL')}
            className={`px-3.5 py-1.5 rounded-md text-xs font-semibold whitespace-nowrap ${
              tab === 'PASAL' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
            }`}
          >
            Ketentuan Utama Perbup 98/2025
          </button>
        </div>
      </div>

      {tab === 'SK' && (
        <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200">
            <h3 className="text-sm font-semibold text-slate-900">
              Besaran TPP ASN Sekretariat Daerah, CPNS &amp; PPPK (SK No. 100.3.3.2/348/BPKAD/2025)
            </h3>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs sm:text-sm">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                  <th className="py-2.5 px-4">Kelompok Jabatan</th>
                  <th className="py-2.5 px-3 text-center">Kelas</th>
                  <th className="py-2.5 px-4">Nama Jabatan / Klasifikasi</th>
                  <th className="py-2.5 px-4 text-right">Besaran TPP Dasar</th>
                  <th className="py-2.5 px-4">Dasar Ketentuan</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {SK_BESARAN_TPP_SETDA.map((r) => (
                  <tr key={r.id} className="hover:bg-slate-50/70">
                    <td className="py-2.5 px-4 text-slate-600">{r.kelompok}</td>
                    <td className="py-2.5 px-3 text-center font-mono tabular-nums font-semibold text-slate-800">
                      {r.kelasJabatan > 0 ? r.kelasJabatan : 'Semua'}
                    </td>
                    <td className="py-2.5 px-4 font-medium text-slate-900">{r.jabatanPattern}</td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums font-bold text-sky-800">
                      {formatRupiahPrefix(r.besaranTpp)}
                    </td>
                    <td className="py-2.5 px-4 text-xs text-slate-500">{r.keterangan}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'DISIPLIN' && (
        <div className="space-y-6">
          <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200">
              <h3 className="text-sm font-semibold text-slate-900">
                Komponen Pengurangan TPP Berdasarkan Disiplin Kerja (Lampiran IV Perbup 98/2025)
              </h3>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs sm:text-sm">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                    <th className="py-2.5 px-4">Kode</th>
                    <th className="py-2.5 px-4">Komponen Penilaian</th>
                    <th className="py-2.5 px-4 text-right">Tarif Potongan</th>
                    <th className="py-2.5 px-4">Basis Pengali</th>
                    <th className="py-2.5 px-4">Bukti Dukung &amp; Referensi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {PERBUP_98_DISCIPLINE_RATES.map((d) => (
                    <tr key={d.key} className="hover:bg-slate-50/70">
                      <td className="py-2.5 px-4 font-mono font-bold text-slate-900">{d.code}</td>
                      <td className="py-2.5 px-4 text-slate-800">{d.label}</td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums font-semibold text-amber-700">
                        {d.ratePercent}% / {d.per}
                      </td>
                      <td className="py-2.5 px-4 font-mono text-slate-700">
                        {d.basis} Nilai TPP
                      </td>
                      <td className="py-2.5 px-4 text-xs text-slate-500">
                        {d.buktiDukung} · {d.pasalRef}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200">
              <h3 className="text-sm font-semibold text-slate-900">
                Bobot Produktivitas Kerja Berdasarkan Predikat SKP Bulanan (Pasal 20 &amp; Lampiran V)
              </h3>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs sm:text-sm">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                    <th className="py-2.5 px-4">Predikat SKP</th>
                    <th className="py-2.5 px-4 text-right">Bobot Diterima</th>
                    <th className="py-2.5 px-4 text-right">Potongan Komponen Kinerja (60%)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {(Object.keys(SKP_WEIGHT_MAP) as SkpPredicate[]).map((k) => {
                    const row = SKP_WEIGHT_MAP[k];
                    return (
                      <tr key={k}>
                        <td className="py-2.5 px-4 font-semibold text-slate-900">{k}</td>
                        <td className="py-2.5 px-4 text-right font-mono tabular-nums text-emerald-700">
                          {row.bobot}%
                        </td>
                        <td className="py-2.5 px-4 text-right font-mono tabular-nums text-rose-700">
                          {row.potonganPersen}%
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {tab === 'PASAL' && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-2">
            <h3 className="text-sm font-bold text-slate-900">Pasal 16 — Komposisi 60% : 40%</h3>
            <p className="text-xs text-slate-600 leading-relaxed">
              Pembayaran TPP ASN dihitung berdasarkan kinerja individu yang terdiri atas 60% penilaian produktivitas kerja (SKP bulanan e-Kinerja) dan 40% penilaian disiplin kerja (rekapitulasi presensi elektronik).
            </p>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-2">
            <h3 className="text-sm font-bold text-slate-900">Pasal 5 — Tambahan Jabatan Plt / Plh</h3>
            <p className="text-xs text-slate-600 leading-relaxed">
              PNS yang ditunjuk sebagai Pelaksana Tugas (Plt) atau Pelaksana Harian (Plh) paling singkat 1 bulan kalender diberikan tambahan TPP sebesar 20% dari besaran TPP jabatan yang dirangkapnya.
            </p>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-2">
            <h3 className="text-sm font-bold text-slate-900">Pasal 19 &amp; Pasal 27 — Pemotongan 100%</h3>
            <p className="text-xs text-slate-600 leading-relaxed">
              Pegawai ASN yang tidak melaksanakan apel pagi tanpa alasan sah dengan akumulasi selama 10 Hari Kerja dalam 1 bulan atau tidak masuk kerja tanpa alasan sah terus menerus 10 Hari Kerja, maka TPP ASN tidak dibayarkan (dipotong 100%) pada bulan berkenaan.
            </p>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-2">
            <h3 className="text-sm font-bold text-slate-900">Pasal 22 &amp; Pasal 26 — Verifikasi, Pajak &amp; JKN</h3>
            <p className="text-xs text-slate-600 leading-relaxed">
              Bukti dukung presensi dan capaian kinerja diunggah paling lambat tanggal 6 bulan berikutnya. Pengajuan verifikasi disampaikan kepada Sekda dan BKPSDM paling cepat tanggal 7 dengan melampirkan SPTJM. Pembayaran dikenakan PPh 21 sesuai golongan (IV: 15%, III: 5%, II/I/PPPK: 0%) serta iuran BPJS Kesehatan (JKN) sebesar 1%.
            </p>
          </div>
          <div className="md:col-span-2 rounded-xl border border-sky-200 bg-sky-50/40 p-5 space-y-3">
            <div>
              <h3 className="text-sm font-bold text-slate-900">
                SE Sekda No. {WORKING_HOURS_SE_2026.seNumber} — Jam Kerja ASN 5 Hari Kerja ({WORKING_HOURS_SE_2026.perbupRef})
              </h3>
              <p className="text-xs text-slate-600 mt-0.5">
                Berlaku mulai tanggal {WORKING_HOURS_SE_2026.effectiveDateLabel} dengan total jam kerja efektif {WORKING_HOURS_SE_2026.weeklyHoursLabel} (tidak termasuk waktu istirahat).
              </p>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs bg-white rounded-lg overflow-hidden border border-slate-200">
                <thead>
                  <tr className="bg-slate-100 border-b border-slate-200 font-semibold text-slate-700">
                    <th className="py-2 px-3">Hari Kerja</th>
                    <th className="py-2 px-3">Jam Masuk</th>
                    <th className="py-2 px-3">Istirahat</th>
                    <th className="py-2 px-3">Jam Pulang</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  <tr>
                    <td className="py-2 px-3 font-medium text-slate-900">{WORKING_HOURS_SE_2026.monThu.label}</td>
                    <td className="py-2 px-3 font-mono">{WORKING_HOURS_SE_2026.monThu.inTime} WITA</td>
                    <td className="py-2 px-3 font-mono">{WORKING_HOURS_SE_2026.monThu.breakTime} WITA</td>
                    <td className="py-2 px-3 font-mono font-semibold text-sky-800">{WORKING_HOURS_SE_2026.monThu.outTime} WITA</td>
                  </tr>
                  <tr>
                    <td className="py-2 px-3 font-medium text-slate-900">{WORKING_HOURS_SE_2026.fri.label}</td>
                    <td className="py-2 px-3 font-mono">{WORKING_HOURS_SE_2026.fri.inTime} WITA</td>
                    <td className="py-2 px-3 font-mono">{WORKING_HOURS_SE_2026.fri.breakTime} WITA</td>
                    <td className="py-2 px-3 font-mono font-semibold text-sky-800">{WORKING_HOURS_SE_2026.fri.outTime} WITA</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
