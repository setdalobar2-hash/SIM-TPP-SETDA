import React, { useEffect, useRef, useState } from 'react';
import { Menu, Plus, Download, LogOut, Shield, ChevronDown, CheckCircle2 } from 'lucide-react';
import { ActiveTab, PeriodReport } from '../types/tpp';

interface TopBarProps {
  activeTab: ActiveTab;
  periods: PeriodReport[];
  activePeriodId: string;
  onSelectPeriod: (id: string) => void;
  onCreateNextMonth: () => void;
  onQuickExportExcel: () => void;
  onOpenMobileMenu: () => void;
  adminRole: string;
  adminName: string;
  onLogout: () => void;
}

const TAB_TITLES: Record<ActiveTab, string> = {
  dashboard: 'Dasbor Rekapitulasi Bulanan',
  validasi: 'Form Validasi & Daftar TPP',
  'validasi-cetak': 'Form Validasi TPP Siap Cetak',
  kalkulator: 'Kalkulator Presensi Harian',
  sihawa: 'Integrasi Portal SIHAWA Lombok Barat',
  verifikasi: 'Sistem Verifikasi Otomatis',
  regulasi: 'Referensi Perbup & SK 2025',
  ekspor: 'Ekspor Laporan Excel & PDF',
};

export const TopBar: React.FC<TopBarProps> = ({
  activeTab,
  periods,
  activePeriodId,
  onSelectPeriod,
  onCreateNextMonth,
  onQuickExportExcel,
  onOpenMobileMenu,
  adminRole,
  adminName,
  onLogout,
}) => {
  const activePeriod = periods.find((p) => p.id === activePeriodId) || periods[0];
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);
  const menuContainerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!accountMenuOpen) return;
    const handleOutside = (event: MouseEvent) => {
      if (
        menuContainerRef.current &&
        !menuContainerRef.current.contains(event.target as Node)
      ) {
        setAccountMenuOpen(false);
      }
    };
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setAccountMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleKey);
    };
  }, [accountMenuOpen]);

  return (
    <header className="sticky top-0 z-30 bg-white/82 backdrop-blur-md border-b border-slate-200/80 px-4 sm:px-6 py-3 no-print">
      <div className="flex items-center justify-between gap-3 sm:gap-6">
        {/* Zone 1: Mobile trigger + Breadcrumb */}
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={onOpenMobileMenu}
            className="lg:hidden p-2 -ml-2 rounded-lg text-slate-600 hover:bg-slate-100 hover:text-slate-900"
            aria-label="Buka navigasi"
          >
            <Menu className="h-5 w-5" />
          </button>
          <div className="flex items-center gap-2 text-sm min-w-0">
            <span className="hidden xl:inline text-slate-500 whitespace-nowrap">Sekretariat Daerah</span>
            <span className="hidden xl:inline text-slate-300" aria-hidden="true">/</span>
            <span className="font-semibold text-slate-900 truncate">
              {TAB_TITLES[activeTab]}
            </span>
          </div>
        </div>

        {/* Zone 2: Period Switcher */}
        <div className="flex items-center gap-2 shrink-0">
          <label htmlFor="period-select" className="sr-only">
            Pilih Periode Bulan
          </label>
          <select
            id="period-select"
            value={activePeriod.id}
            onChange={(e) => onSelectPeriod(e.target.value)}
            className="h-9 rounded-lg border border-slate-200 bg-slate-50 px-3 text-sm font-medium text-slate-800 focus:border-sky-600 focus:bg-white focus:outline-none whitespace-nowrap shrink-0"
          >
            {periods.map((p) => (
              <option key={p.id} value={p.id}>
                {p.label}
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={onCreateNextMonth}
            className="hidden md:inline-flex items-center gap-1.5 h-9 px-3 rounded-lg border border-slate-200 bg-white text-xs font-medium text-slate-700 hover:bg-slate-50 hover:text-slate-900 transition-colors whitespace-nowrap shrink-0"
            title="Salin data ke bulan berikutnya"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Bulan Baru</span>
          </button>
        </div>

        {/* Zone 3: Primary CTA + Account & Logout Dropdown Menu */}
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onQuickExportExcel}
            className="inline-flex items-center gap-2 h-9 px-3.5 rounded-lg bg-sky-700 text-xs sm:text-sm font-medium text-white hover:bg-sky-800 transition-colors whitespace-nowrap shrink-0"
          >
            <Download className="h-4 w-4 shrink-0" />
            <span className="hidden sm:inline">Unduh Excel</span>
            <span className="sm:hidden">Excel</span>
          </button>

          <div ref={menuContainerRef} className="relative">
            <button
              type="button"
              onClick={() => setAccountMenuOpen((open) => !open)}
              aria-expanded={accountMenuOpen}
              aria-haspopup="menu"
              className="inline-flex items-center gap-2 h-9 px-2.5 sm:px-3 rounded-lg border border-slate-200 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50 hover:text-slate-900 transition-colors whitespace-nowrap shrink-0"
              title="Menu Akun & Logout"
            >
              <Shield className="h-3.5 w-3.5 text-sky-700 shrink-0" />
              <span className="hidden md:inline max-w-[160px] truncate">{adminRole}</span>
              <ChevronDown
                className={`h-3.5 w-3.5 text-slate-400 transition-transform ${
                  accountMenuOpen ? 'rotate-180' : ''
                }`}
              />
            </button>

            {accountMenuOpen && (
              <div
                role="menu"
                aria-label="Menu Akun Administrator"
                className="absolute right-0 mt-2 w-64 rounded-xl border border-slate-200 bg-white shadow-lg py-1.5 z-50"
              >
                <div className="px-3.5 py-2.5 border-b border-slate-100 space-y-1">
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-sky-800">
                    {adminRole}
                  </p>
                  <p className="text-sm font-semibold text-slate-900 truncate">{adminName}</p>
                  <div className="flex items-center gap-1.5 text-[11px] text-emerald-700 font-medium pt-0.5">
                    <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                    <span>Sesi Terenkripsi Aktif</span>
                  </div>
                </div>

                <div className="p-1.5">
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setAccountMenuOpen(false);
                      onLogout();
                    }}
                    className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-semibold text-rose-700 hover:bg-rose-50 transition-colors"
                  >
                    <LogOut className="h-4 w-4 shrink-0" />
                    <span>Keluar dari Sistem (Logout)</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </header>
  );
};
