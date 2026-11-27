import React from 'react';
import {
  LayoutDashboard,
  FileSpreadsheet,
  Calculator,
  ShieldCheck,
  BookOpen,
  Download,
  LogOut,
  X,
  Globe,
  Printer,
} from 'lucide-react';
import { ActiveTab } from '../types/tpp';

interface SidebarProps {
  activeTab: ActiveTab;
  onSelectTab: (tab: ActiveTab) => void;
  issueCount: number;
  isOpenMobile: boolean;
  onCloseMobile: () => void;
  adminRole: string;
  adminName: string;
  onLogout: () => void;
}

const NAV_ITEMS: Array<{ id: ActiveTab; label: string; icon: React.ComponentType<{ className?: string }> }> = [
  { id: 'dashboard', label: 'Dasbor Rekap', icon: LayoutDashboard },
  { id: 'validasi', label: 'Form Validasi', icon: FileSpreadsheet },
  { id: 'validasi-cetak', label: 'Form Validasi Cetak', icon: Printer },
  { id: 'kalkulator', label: 'Kalkulator Absensi', icon: Calculator },
  { id: 'sihawa', label: 'Integrasi SIHAWA', icon: Globe },
  { id: 'verifikasi', label: 'Verifikasi Otomatis', icon: ShieldCheck },
  { id: 'regulasi', label: 'Referensi Regulasi', icon: BookOpen },
  { id: 'ekspor', label: 'Ekspor Laporan', icon: Download },
];

export const Sidebar: React.FC<SidebarProps> = ({
  activeTab,
  onSelectTab,
  issueCount,
  isOpenMobile,
  onCloseMobile,
  adminRole,
  adminName,
  onLogout,
}) => {
  const navContent = (
    <div className="flex h-full flex-col bg-slate-950/88 backdrop-blur-md text-slate-200 border-r border-white/10">
      <div className="relative overflow-hidden border-b border-slate-800/80">
        <img
          src="/assets/aistudio/kantor_lobar_82404e58.jpeg"
          alt="Kantor Bupati Kabupaten Lombok Barat"
          referrerPolicy="no-referrer"
          className="absolute inset-0 h-full w-full object-cover object-center opacity-55"
        />
        <div
          className="absolute inset-0 bg-gradient-to-t from-slate-950/95 via-slate-950/70 to-slate-900/55"
          aria-hidden="true"
        />
        <div className="relative z-10 flex items-center justify-between gap-3 px-5 pt-7 pb-5">
          <div className="flex items-center gap-3 min-w-0">
            <div className="h-10 w-10 shrink-0 rounded-lg bg-white/95 p-1 flex items-center justify-center overflow-hidden shadow-sm">
              <img
                src="/assets/aistudio/logo_lobar_5ed90816.jpg"
                alt="Logo Kabupaten Lombok Barat"
                referrerPolicy="no-referrer"
                className="h-full w-full object-contain"
              />
            </div>
            <div className="min-w-0">
              <p className="text-sm font-bold tracking-tight text-white truncate">SIP-TPP SETDA</p>
              <p className="text-xs text-sky-200 truncate">Kab. Lombok Barat</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onCloseMobile}
            className="lg:hidden p-1.5 rounded-md text-slate-300 hover:text-white hover:bg-slate-800/80"
            aria-label="Tutup menu"
          >
            <X className="h-5 w-5" />
          </button>
        </div>
      </div>

      <nav className="flex-1 px-3 py-4 space-y-1 overflow-y-auto" aria-label="Menu Utama">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const isActive = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                onSelectTab(item.id);
                onCloseMobile();
              }}
              className={`w-full flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-lg text-sm font-medium transition-colors whitespace-nowrap ${
                isActive
                  ? 'bg-sky-600 text-white'
                  : 'text-slate-300 hover:bg-slate-900 hover:text-white'
              }`}
            >
              <span className="flex items-center gap-3 min-w-0">
                <Icon className={`h-4 w-4 shrink-0 ${isActive ? 'text-white' : 'text-slate-400'}`} />
                <span className="truncate">{item.label}</span>
              </span>
              {item.id === 'verifikasi' && issueCount > 0 && (
                <span
                  className={`font-mono tabular-nums text-xs font-semibold ${
                    isActive ? 'text-sky-100' : 'text-amber-400'
                  }`}
                >
                  {issueCount}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      <div className="px-4 py-4 border-t border-slate-800/80 text-xs text-slate-400 space-y-3">
        <div className="px-1 space-y-0.5">
          <p className="font-semibold text-sky-300 truncate">{adminRole}</p>
          <p className="text-slate-300 truncate">{adminName}</p>
        </div>

        <button
          type="button"
          onClick={() => {
            onCloseMobile();
            onLogout();
          }}
          className="w-full flex items-center justify-between gap-2.5 px-3.5 py-2.5 rounded-lg text-sm font-medium text-rose-200 bg-rose-950/35 border border-rose-900/50 hover:bg-rose-900/60 hover:text-white transition-colors"
        >
          <span className="flex items-center gap-2.5">
            <LogOut className="h-4 w-4 shrink-0 text-rose-300" />
            <span>Keluar (Logout)</span>
          </span>
        </button>

        <div className="px-1 pt-1 border-t border-slate-800/80 space-y-0.5 text-[11px] text-slate-500">
          <p className="font-medium text-slate-400">Dasar Hukum Aktif</p>
          <p>Perbup No. 98/2025 · SK 348/2025</p>
        </div>
      </div>
    </div>
  );

  return (
    <>
      {/* Desktop Fixed Rail */}
      <aside className="hidden lg:block w-64 shrink-0 h-screen sticky top-0 no-print">
        {navContent}
      </aside>

      {/* Mobile Drawer */}
      {isOpenMobile && (
        <div className="fixed inset-0 z-50 lg:hidden flex no-print">
          <div
            className="fixed inset-0 bg-slate-950/60 backdrop-blur-xs"
            onClick={onCloseMobile}
            aria-hidden="true"
          />
          <div className="relative w-72 max-w-[85vw] h-full z-10">{navContent}</div>
        </div>
      )}
    </>
  );
};
