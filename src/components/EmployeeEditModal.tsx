import React, { useMemo, useState } from 'react';
import { X, Save, AlertCircle } from 'lucide-react';
import {
  AttendancePenalties,
  EmployeeCategory,
  EmployeeRecord,
  Golongan,
  SetdaUnit,
  SkpPredicate,
} from '../types/tpp';
import {
  GOLONGAN_OPTIONS,
  PERBUP_98_DISCIPLINE_RATES,
  SETDA_UNITS,
  SKP_WEIGHT_MAP,
  getAllowedSkTppValues,
} from '../data/regulasiData';
import {
  EMPTY_PENALTIES,
  calculateEmployeeTPP,
  formatRupiahPrefix,
} from '../utils/tppCalculator';

interface EmployeeEditModalProps {
  employee: EmployeeRecord | null; // null = create new
  nextNo: number;
  onSave: (record: EmployeeRecord) => void;
  onClose: () => void;
}

export const EmployeeEditModal: React.FC<EmployeeEditModalProps> = ({
  employee,
  nextNo,
  onSave,
  onClose,
}) => {
  const [form, setForm] = useState<EmployeeRecord>(() => {
    if (employee) {
      return {
        ...employee,
        penalties: { ...employee.penalties },
        plt: employee.plt ? { ...employee.plt } : null,
      };
    }
    return {
      id: `emp-${Date.now()}`,
      no: nextNo,
      nama: '',
      nip: '',
      golongan: 'III/a',
      kategori: 'PNS',
      unit: 'Bagian Umum',
      jabatan: 'Penelaah Teknis Kebijakan',
      kelasJabatan: 7,
      tppDasar: 1750000,
      skp: 'BAIK',
      penalties: { ...EMPTY_PENALTIES },
      plt: null,
      tptgr: 0,
    };
  });

  const [hasPlt, setHasPlt] = useState<boolean>(Boolean(employee?.plt));

  const preview = useMemo(() => calculateEmployeeTPP(form), [form]);

  const skSuggestion = useMemo(
    () => getAllowedSkTppValues(form.kategori, form.kelasJabatan, form.unit, form.jabatan),
    [form.kategori, form.kelasJabatan, form.unit, form.jabatan]
  );

  const handleApplySkDefault = (
    kategori: EmployeeCategory,
    kelasJabatan: number,
    unit: SetdaUnit,
    jabatan: string
  ) => {
    const suggested = getAllowedSkTppValues(kategori, kelasJabatan, unit, jabatan);
    setForm((prev) => ({
      ...prev,
      kategori,
      kelasJabatan,
      unit,
      jabatan,
      tppDasar: suggested.primary,
    }));
  };

  const handlePenaltyChange = (key: keyof AttendancePenalties, val: string) => {
    const parsed = Math.max(0, parseInt(val || '0', 10) || 0);
    setForm((prev) => ({
      ...prev,
      penalties: {
        ...prev.penalties,
        [key]: parsed,
      },
    }));
  };

  const handleTogglePlt = (enabled: boolean) => {
    setHasPlt(enabled);
    if (!enabled) {
      setForm((prev) => ({ ...prev, plt: null }));
    } else {
      setForm((prev) => ({
        ...prev,
        plt: prev.plt || {
          jabatanPlt: 'Plt. Kepala Bagian',
          kelasPlt: 12,
          tppPltDasar: 7000000,
          skpPlt: 'BAIK',
          potPltPersen: 0,
        },
      }));
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.nama.trim()) return;
    onSave(form);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 overflow-y-auto">
      <div className="w-full max-w-4xl rounded-xl border border-slate-200 bg-white shadow-xl overflow-hidden my-8">
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 bg-slate-50">
          <div>
            <h2 className="text-base font-bold text-slate-900">
              {employee ? `Edit Data TPP · ${employee.nama}` : 'Tambah Pegawai ASN Baru'}
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Perhitungan otomatis mengikuti Perbup No. 98 Tahun 2025 &amp; SK Perubahan 2025
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-200/70"
            aria-label="Tutup modal"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="max-h-[80vh] overflow-y-auto p-6 space-y-6">
          {/* Identitas & Jabatan */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Nama Lengkap &amp; Gelar
              </label>
              <input
                type="text"
                required
                value={form.nama}
                onChange={(e) => setForm({ ...form, nama: e.target.value })}
                className="w-full h-9 rounded-lg border border-slate-200 px-3 text-sm focus:border-sky-600 focus:outline-none"
                placeholder="Contoh: H. SAEPUL AKHKAM, S.Ag., M.Hum"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                NIP (18 Digit)
              </label>
              <input
                type="text"
                required
                value={form.nip}
                onChange={(e) => setForm({ ...form, nip: e.target.value })}
                className="w-full h-9 rounded-lg border border-slate-200 px-3 text-sm font-mono focus:border-sky-600 focus:outline-none"
                placeholder="197306162006041008"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Kategori Pegawai
              </label>
              <select
                value={form.kategori}
                onChange={(e) =>
                  handleApplySkDefault(
                    e.target.value as EmployeeCategory,
                    form.kelasJabatan,
                    form.unit,
                    form.jabatan
                  )
                }
                className="w-full h-9 rounded-lg border border-slate-200 px-3 text-sm focus:border-sky-600 focus:outline-none"
              >
                <option value="PNS">PNS</option>
                <option value="CPNS">CPNS (Rp 625.000)</option>
                <option value="PPPK">PPPK</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Golongan / Ruang
              </label>
              <select
                value={form.golongan}
                onChange={(e) => setForm({ ...form, golongan: e.target.value as Golongan })}
                className="w-full h-9 rounded-lg border border-slate-200 px-3 text-sm focus:border-sky-600 focus:outline-none"
              >
                {GOLONGAN_OPTIONS.map((g) => (
                  <option key={g} value={g}>
                    {g}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Kelas Jabatan
              </label>
              <select
                value={form.kelasJabatan}
                onChange={(e) =>
                  handleApplySkDefault(
                    form.kategori,
                    parseInt(e.target.value, 10),
                    form.unit,
                    form.jabatan
                  )
                }
                className="w-full h-9 rounded-lg border border-slate-200 px-3 text-sm font-mono focus:border-sky-600 focus:outline-none"
              >
                {[15, 14, 13, 12, 9, 8, 7, 6, 5, 4, 3, 1].map((k) => (
                  <option key={k} value={k}>
                    Kelas {k}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Bagian / Unit Kerja
              </label>
              <select
                value={form.unit}
                onChange={(e) =>
                  handleApplySkDefault(
                    form.kategori,
                    form.kelasJabatan,
                    e.target.value as SetdaUnit,
                    form.jabatan
                  )
                }
                className="w-full h-9 rounded-lg border border-slate-200 px-3 text-sm focus:border-sky-600 focus:outline-none"
              >
                {SETDA_UNITS.map((u) => (
                  <option key={u} value={u}>
                    {u}
                  </option>
                ))}
              </select>
            </div>

            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Nama Jabatan
              </label>
              <input
                type="text"
                required
                value={form.jabatan}
                onChange={(e) => setForm({ ...form, jabatan: e.target.value })}
                className="w-full h-9 rounded-lg border border-slate-200 px-3 text-sm focus:border-sky-600 focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                TPP ASN Dasar (Rp)
              </label>
              <div className="flex gap-2">
                <input
                  type="number"
                  min={0}
                  step={25000}
                  value={form.tppDasar}
                  onChange={(e) =>
                    setForm({ ...form, tppDasar: Math.max(0, parseInt(e.target.value || '0', 10) || 0) })
                  }
                  className="w-full h-9 rounded-lg border border-slate-200 px-3 text-sm font-mono tabular-nums focus:border-sky-600 focus:outline-none"
                />
                {form.tppDasar !== skSuggestion.primary && (
                  <button
                    type="button"
                    onClick={() => setForm({ ...form, tppDasar: skSuggestion.primary })}
                    className="px-2.5 h-9 rounded-lg bg-amber-50 border border-amber-200 text-xs font-medium text-amber-800 whitespace-nowrap hover:bg-amber-100"
                    title="Sesuaikan dengan SK Perubahan 2025"
                  >
                    Sesuaikan SK
                  </button>
                )}
              </div>
              <p className="text-[11px] text-slate-500 mt-1">{skSuggestion.ruleLabel}</p>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Predikat SKP Bulanan (60%)
              </label>
              <select
                value={form.skp}
                onChange={(e) => setForm({ ...form, skp: e.target.value as SkpPredicate })}
                className="w-full h-9 rounded-lg border border-slate-200 px-3 text-sm focus:border-sky-600 focus:outline-none"
              >
                {(Object.keys(SKP_WEIGHT_MAP) as SkpPredicate[]).map((k) => (
                  <option key={k} value={k}>
                    {SKP_WEIGHT_MAP[k].label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Potongan TPTGR Tambahan (Rp)
              </label>
              <input
                type="number"
                min={0}
                value={form.tptgr}
                onChange={(e) =>
                  setForm({ ...form, tptgr: Math.max(0, parseInt(e.target.value || '0', 10) || 0) })
                }
                className="w-full h-9 rounded-lg border border-slate-200 px-3 text-sm font-mono tabular-nums focus:border-sky-600 focus:outline-none"
              />
            </div>
          </div>

          {/* Komponen Disiplin Kerja (Lampiran IV) */}
          <div className="border-t border-slate-200 pt-5">
            <div className="flex items-center justify-between mb-3">
              <div>
                <h3 className="text-sm font-semibold text-slate-900">
                  Komponen Pemotongan Disiplin &amp; Kepatuhan (Lampiran IV Perbup 98/2025)
                </h3>
                <p className="text-xs text-slate-500">
                  Masukkan jumlah hari/kejadian dalam bulan berjalan
                </p>
              </div>
              <button
                type="button"
                onClick={() => setForm({ ...form, penalties: { ...EMPTY_PENALTIES } })}
                className="text-xs font-medium text-slate-600 hover:text-slate-900 underline"
              >
                Reset Angka ke 0
              </button>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-5 gap-3">
              {PERBUP_98_DISCIPLINE_RATES.map((rate) => {
                const key = rate.key as keyof AttendancePenalties;
                return (
                  <div key={rate.key} className="rounded-lg border border-slate-200 p-2.5 bg-slate-50/50">
                    <label
                      htmlFor={`pen-${rate.key}`}
                      className="block text-xs font-semibold text-slate-800 truncate"
                      title={rate.label}
                    >
                      {rate.code} ({rate.ratePercent}% / {rate.basis})
                    </label>
                    <p className="text-[11px] text-slate-500 truncate mb-1.5" title={rate.label}>
                      {rate.label}
                    </p>
                    <input
                      id={`pen-${rate.key}`}
                      type="number"
                      min={0}
                      value={form.penalties[key]}
                      onChange={(e) => handlePenaltyChange(key, e.target.value)}
                      className="w-full h-8 rounded border border-slate-200 bg-white px-2 text-sm font-mono tabular-nums focus:border-sky-600 focus:outline-none"
                    />
                  </div>
                );
              })}
            </div>
          </div>

          {/* PLT / PLH Pasal 5 */}
          <div className="border-t border-slate-200 pt-5 space-y-3">
            <label className="inline-flex items-center gap-2.5 cursor-pointer">
              <input
                type="checkbox"
                checked={hasPlt}
                onChange={(e) => handleTogglePlt(e.target.checked)}
                className="h-4 w-4 rounded border-slate-300 text-sky-700 focus:ring-sky-600"
              />
              <span className="text-sm font-semibold text-slate-900">
                Menjabat sebagai Plt / Plh (+20% TPP Jabatan Dirangkap sesuai Pasal 5)
              </span>
            </label>

            {hasPlt && form.plt && (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 rounded-lg border border-slate-200 bg-slate-50 p-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Nama Jabatan Plt / Plh
                  </label>
                  <input
                    type="text"
                    value={form.plt.jabatanPlt}
                    onChange={(e) =>
                      setForm({
                        ...form,
                        plt: { ...form.plt!, jabatanPlt: e.target.value },
                      })
                    }
                    className="w-full h-9 rounded-lg border border-slate-200 bg-white px-3 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    TPP Jabatan Dirangkap (Rp)
                  </label>
                  <input
                    type="number"
                    min={0}
                    step={100000}
                    value={form.plt.tppPltDasar}
                    onChange={(e) =>
                      setForm({
                        ...form,
                        plt: {
                          ...form.plt!,
                          tppPltDasar: Math.max(0, parseInt(e.target.value || '0', 10) || 0),
                        },
                      })
                    }
                    className="w-full h-9 rounded-lg border border-slate-200 bg-white px-3 text-sm font-mono tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Potongan PLT (%)
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={100}
                    value={form.plt.potPltPersen}
                    onChange={(e) =>
                      setForm({
                        ...form,
                        plt: {
                          ...form.plt!,
                          potPltPersen: Math.min(100, Math.max(0, parseFloat(e.target.value || '0') || 0)),
                        },
                      })
                    }
                    className="w-full h-9 rounded-lg border border-slate-200 bg-white px-3 text-sm font-mono tabular-nums"
                  />
                </div>
              </div>
            )}
          </div>

          {/* Live Calculation Summary Bar */}
          <div className="rounded-xl border border-slate-200 bg-slate-900 text-white p-4 grid grid-cols-2 sm:grid-cols-5 gap-4">
            <div>
              <p className="text-[11px] text-slate-400">Pot. Disiplin + Prod</p>
              <p className="text-sm font-mono tabular-nums font-semibold text-amber-300 mt-0.5">
                {formatRupiahPrefix(preview.potDisiplin + preview.potProduktivitas)}
              </p>
            </div>
            <div>
              <p className="text-[11px] text-slate-400">Pot. 100% (TK/TMKC)</p>
              <p className="text-sm font-mono tabular-nums font-semibold text-rose-300 mt-0.5">
                {formatRupiahPrefix(preview.pot100)}
              </p>
            </div>
            <div>
              <p className="text-[11px] text-slate-400">Bruto (+PLT)</p>
              <p className="text-sm font-mono tabular-nums font-semibold text-white mt-0.5">
                {formatRupiahPrefix(preview.bruto)}
              </p>
            </div>
            <div>
              <p className="text-[11px] text-slate-400">
                PPh 21 ({preview.pph21Tarif}%) + BPJS 1%
              </p>
              <p className="text-sm font-mono tabular-nums font-semibold text-slate-200 mt-0.5">
                {formatRupiahPrefix(preview.pph21 + preview.bpjs)}
              </p>
            </div>
            <div>
              <p className="text-[11px] text-sky-300">Diterima Netto</p>
              <p className="text-base font-mono tabular-nums font-bold text-white mt-0.5">
                {formatRupiahPrefix(preview.jumlahTerima)}
              </p>
            </div>
          </div>

          {preview.verificationIssues.some((i) => i.severity !== 'info') && (
            <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 flex items-start gap-2.5 text-xs text-amber-900">
              <AlertCircle className="h-4 w-4 text-amber-700 shrink-0 mt-0.5" />
              <div className="space-y-1">
                {preview.verificationIssues
                  .filter((i) => i.severity !== 'info')
                  .map((iss) => (
                    <p key={iss.id}>
                      <span className="font-semibold">{iss.title}:</span> {iss.description}
                    </p>
                  ))}
              </div>
            </div>
          )}

          <div className="flex items-center justify-end gap-3 pt-2 border-t border-slate-200">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-lg border border-slate-200 bg-white text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              Batal
            </button>
            <button
              type="submit"
              className="inline-flex items-center gap-2 px-5 py-2 rounded-lg bg-sky-700 text-sm font-semibold text-white hover:bg-sky-800"
            >
              <Save className="h-4 w-4" />
              <span>Simpan Perubahan</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
