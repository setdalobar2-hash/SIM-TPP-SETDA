import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
} from 'firebase/auth';
import {
  AnimatePresence,
  MotionConfig,
  motion,
  useMotionTemplate,
  useMotionValue,
  useSpring,
} from 'motion/react';
import {
  AlertCircle,
  ArrowRight,
  Building2,
  CalendarClock,
  Check,
  CheckCircle2,
  ExternalLink,
  Eye,
  EyeOff,
  FileSpreadsheet,
  KeyRound,
  Loader2,
  Lock,
  Mail,
  RefreshCw,
  Search,
  ShieldCheck,
  User,
} from 'lucide-react';
import { auth } from '../lib/firebase';
import firebaseConfig from '../../firebase-applet-config.json';
import {
  getServerAuthStatus,
  loginServerAdmin,
  setupServerAdminPasscode,
  type RegisteredAdminAccount,
  type ServerAuthStatus,
  type ServerLoginResponse,
} from '../services/adminAuthApi';

interface AdminLoginViewProps {
  notice?: string | null;
  authError?: string | null;
  pendingVerificationEmail?: string | null;
  onServerLoginSuccess: (session: ServerLoginResponse) => void;
  onResendVerification?: () => Promise<void>;
  onRecheckVerification?: () => Promise<void>;
  onCancelPendingVerification?: () => Promise<void>;
}

type LoginTab = 'admin-local' | 'firebase-email';
type EmailSubMode = 'signin' | 'reset';

interface ShowcaseModule {
  id: string;
  label: string;
  title: string;
  description: string;
  specs: Array<{ label: string; value: string }>;
}

const SHOWCASE_MODULES: ShowcaseModule[] = [
  {
    id: 'validasi',
    label: 'Validasi TPP',
    title: 'Perhitungan & verifikasi sesuai Perbup No. 98 Tahun 2025',
    description:
      'Pemeriksaan otomatis kesesuaian pagu SK Bupati, tarif PPh 21 per golongan, duplikasi NIP, dan pemotongan disiplin maupun produktivitas SKP.',
    specs: [
      { label: 'Dasar Hukum', value: 'Perbup 98/2025' },
      { label: 'Oktober 2026', value: '129 ASN (111+18)' },
      { label: 'November 2026', value: '128 ASN (110+18)' },
    ],
  },
  {
    id: 'presensi',
    label: 'Jam Kerja 5 Hari',
    title: 'Jadwal kerja resmi SE 000.8/12/SETDA/ORG/IX/2026',
    description:
      'Presensi hingga pukul 07:46 WITA dihitung tepat waktu. Keterlambatan TL1 mulai tercatat pukul 07:47 WITA dengan aturan istirahat dan pulang sesuai hari.',
    specs: [
      { label: 'Senin – Kamis', value: '07:46 – 16:15' },
      { label: 'Jumat', value: '07:46 – 16:45' },
      { label: 'Awal TL1', value: 'Mulai 07:47 WITA' },
    ],
  },
  {
    id: 'sihawa',
    label: 'Integrasi SIHAWA',
    title: 'Sinkronisasi presensi harian & rekap ketidakhadiran',
    description:
      'Tarik data absensi dari SIHAWA Lombok Barat ke Kalkulator Absensi dan Form Validasi tanpa input ulang, lengkap dengan jejak audit per perubahan.',
    specs: [
      { label: 'Cakupan Unit', value: 'Seluruh Bagian Setda' },
      { label: 'Data Ditarik', value: 'Harian & Rekap TK' },
      { label: 'Audit Trail', value: 'Tercatat Otomatis' },
    ],
  },
  {
    id: 'laporan',
    label: 'Cetak & Ekspor',
    title: 'Format laporan resmi siap cetak & tanda tangan',
    description:
      'Unduh workbook Excel multi-sheet (Semua ASN, PNS & CPNS, PPPK, Rekap Unit) atau dokumen PDF Legal Landscape lengkap dengan kolom pengesahan.',
    specs: [
      { label: 'Format Cetak', value: 'Legal Landscape' },
      { label: 'Ekspor File', value: 'Excel & PDF Resmi' },
      { label: 'Pengesahan', value: 'Sekda & BKPSDM' },
    ],
  },
];

function getInitials(name: string): string {
  const cleaned = name
    .replace(/[^a-zA-Z0-9\s]/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (cleaned.length === 0) return 'AD';
  if (cleaned.length === 1) return cleaned[0].slice(0, 2).toUpperCase();
  return `${cleaned[0][0]}${cleaned[1][0]}`.toUpperCase();
}

function computePasswordStrength(password: string): {
  level: 0 | 1 | 2 | 3 | 4;
  label: string;
  barClass: string;
} {
  if (!password) return { level: 0, label: '', barClass: 'bg-slate-200' };
  let score = 0;
  if (password.length >= 6) score += 1;
  if (password.length >= 8) score += 1;
  if (/[A-Za-z]/.test(password) && /\d/.test(password)) score += 1;
  if (password.length >= 10 && /[^A-Za-z0-9]/.test(password)) score += 1;

  if (password.length < 6) {
    return { level: 1, label: 'Terlalu pendek (min. 6 karakter)', barClass: 'bg-rose-500' };
  }
  if (score <= 1) return { level: 2, label: 'Cukup', barClass: 'bg-amber-500' };
  if (score === 2) return { level: 3, label: 'Kuat', barClass: 'bg-sky-600' };
  return { level: 4, label: 'Sangat kuat', barClass: 'bg-emerald-600' };
}

function getWitaClockInfo(now: Date): {
  timeText: string;
  dateText: string;
  scheduleLabel: string;
} {
  const timeText = new Intl.DateTimeFormat('id-ID', {
    timeZone: 'Asia/Makassar',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).format(now);

  const dateText = new Intl.DateTimeFormat('id-ID', {
    timeZone: 'Asia/Makassar',
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).format(now);

  const weekdayShort = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Makassar',
    weekday: 'short',
  }).format(now);

  let scheduleLabel = 'Jam kerja 07:46 – 16:15 WITA';
  if (weekdayShort === 'Fri') {
    scheduleLabel = 'Jadwal Jumat 07:46 – 16:45 WITA';
  } else if (weekdayShort === 'Sat' || weekdayShort === 'Sun') {
    scheduleLabel = 'Akhir pekan · Presensi non-aktif';
  }

  return { timeText, dateText, scheduleLabel };
}

export const AdminLoginView: React.FC<AdminLoginViewProps> = ({
  notice,
  authError,
  pendingVerificationEmail,
  onServerLoginSuccess,
  onResendVerification,
  onRecheckVerification,
  onCancelPendingVerification,
}) => {
  const [activeTab, setActiveTab] = useState<LoginTab>(
    pendingVerificationEmail ? 'firebase-email' : 'admin-local'
  );
  const [activeModuleId, setActiveModuleId] = useState<string>(SHOWCASE_MODULES[0].id);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [errorSeq, setErrorSeq] = useState(0);
  const [localNotice, setLocalNotice] = useState<string | null>(null);
  const [bgFailed, setBgFailed] = useState(false);
  const [logoFailed, setLogoFailed] = useState(false);
  const [now, setNow] = useState<Date>(() => new Date());

  // Tab 1: Registered Admin Server Login
  const [serverStatus, setServerStatus] = useState<ServerAuthStatus | null>(null);
  const [checkingServer, setCheckingServer] = useState(true);
  const [serverUnavailable, setServerUnavailable] = useState(false);
  const [selectedAccountId, setSelectedAccountId] = useState<string>('');
  const [accountSearch, setAccountSearch] = useState('');
  const [adminName, setAdminName] = useState('Operator Bagian Umum');
  const [adminPassword, setAdminPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showAdminPassword, setShowAdminPassword] = useState(false);
  const [adminCapsLock, setAdminCapsLock] = useState(false);
  const [isServerSubmitting, setIsServerSubmitting] = useState(false);

  // Tab 2: Firebase Email & Password Login (Registered accounts only)
  const [emailSubMode, setEmailSubMode] = useState<EmailSubMode>('signin');
  const [emailInput, setEmailInput] = useState('setdalobar2@gmail.com');
  const [emailPassword, setEmailPassword] = useState('');
  const [showEmailPassword, setShowEmailPassword] = useState(false);
  const [emailCapsLock, setEmailCapsLock] = useState(false);
  const [isEmailSubmitting, setIsEmailSubmitting] = useState(false);
  const [providerDisabledHelp, setProviderDisabledHelp] = useState(false);
  const [isVerificationActionBusy, setIsVerificationActionBusy] = useState(false);

  // Subtle interactive showcase parallax & ambient spotlight
  const showcaseRef = useRef<HTMLDivElement>(null);
  const mouseX = useMotionValue(0.5);
  const mouseY = useMotionValue(0.45);
  const smoothX = useSpring(mouseX, { stiffness: 120, damping: 24, mass: 0.4 });
  const smoothY = useSpring(mouseY, { stiffness: 120, damping: 24, mass: 0.4 });
  const imgX = useSpring(useMotionValue(0), { stiffness: 110, damping: 22 });
  const imgY = useSpring(useMotionValue(0), { stiffness: 110, damping: 22 });
  const spotlightBg = useMotionTemplate`radial-gradient(560px circle at calc(${smoothX} * 100%) calc(${smoothY} * 100%), rgba(56, 189, 248, 0.16), transparent 62%)`;

  const triggerError = (msg: string) => {
    setErrorMsg(msg);
    setErrorSeq((s) => s + 1);
  };

  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(id);
  }, []);

  const witaClock = useMemo(() => getWitaClockInfo(now), [now]);

  const activeModule = useMemo(
    () => SHOWCASE_MODULES.find((m) => m.id === activeModuleId) || SHOWCASE_MODULES[0],
    [activeModuleId]
  );

  const displayedError = errorMsg || authError || null;
  const displayedNotice = localNotice || notice || null;
  const firebaseProvidersUrl = `https://console.firebase.google.com/project/${firebaseConfig.projectId}/authentication/providers`;

  const registeredAdmins: RegisteredAdminAccount[] = serverStatus?.registeredAdmins ?? [];

  const filteredAdmins = useMemo(() => {
    const q = accountSearch.trim().toLowerCase();
    if (!q) return registeredAdmins;
    return registeredAdmins.filter(
      (a) =>
        a.adminName.toLowerCase().includes(q) ||
        a.role.toLowerCase().includes(q) ||
        (a.unit || '').toLowerCase().includes(q)
    );
  }, [registeredAdmins, accountSearch]);

  const selectedRegisteredAdmin =
    registeredAdmins.find((a) => a.id === selectedAccountId) || registeredAdmins[0] || null;

  const passwordStrength = useMemo(
    () => computePasswordStrength(adminPassword),
    [adminPassword]
  );

  const loadServerAuthStatus = async () => {
    setCheckingServer(true);
    setServerUnavailable(false);
    try {
      const status = await getServerAuthStatus();
      setServerStatus(status);
      const list = Array.isArray(status.registeredAdmins) ? status.registeredAdmins : [];
      if (list.length > 0) {
        setSelectedAccountId((prev) =>
          prev && list.some((a) => a.id === prev) ? prev : list[0].id
        );
        setAdminName(list[0].adminName);
      } else if (status.adminName) {
        setAdminName(status.adminName);
      }
    } catch {
      setServerUnavailable(true);
      setServerStatus(null);
    } finally {
      setCheckingServer(false);
    }
  };

  useEffect(() => {
    void loadServerAuthStatus();
  }, []);

  useEffect(() => {
    if (pendingVerificationEmail) {
      setActiveTab('firebase-email');
    }
  }, [pendingVerificationEmail]);

  const handleShowcaseMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    const rect = showcaseRef.current?.getBoundingClientRect();
    if (!rect || rect.width === 0 || rect.height === 0) return;
    const nx = (e.clientX - rect.left) / rect.width;
    const ny = (e.clientY - rect.top) / rect.height;
    mouseX.set(nx);
    mouseY.set(ny);
    imgX.set((nx - 0.5) * -14);
    imgY.set((ny - 0.5) * -10);
  };

  const handleShowcaseMouseLeave = () => {
    mouseX.set(0.5);
    mouseY.set(0.45);
    imgX.set(0);
    imgY.set(0);
  };

  const handleCapsLockCheck = (
    e: React.KeyboardEvent<HTMLInputElement>,
    setter: React.Dispatch<React.SetStateAction<boolean>>
  ) => {
    if (typeof e.getModifierState === 'function') {
      setter(e.getModifierState('CapsLock'));
    }
  };

  const handleServerAdminSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setLocalNotice(null);
    setProviderDisabledHelp(false);

    if (!adminPassword) {
      triggerError('Kata sandi admin wajib diisi.');
      return;
    }

    const isSetup = Boolean(serverStatus?.needsSetup);
    if (isSetup) {
      const trimmedName = adminName.trim() || 'Operator Bagian Umum';
      if (adminPassword.length < 6) {
        triggerError('Kata sandi admin minimal 6 karakter.');
        return;
      }
      if (adminPassword !== confirmPassword) {
        triggerError('Konfirmasi kata sandi tidak sama.');
        return;
      }

      setIsServerSubmitting(true);
      try {
        const session = await setupServerAdminPasscode(trimmedName, adminPassword);
        setAdminPassword('');
        setConfirmPassword('');
        onServerLoginSuccess(session);
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Gagal masuk ke sistem admin.';
        triggerError(msg);
        if (msg.includes('/api/auth')) {
          setServerUnavailable(true);
        }
      } finally {
        setIsServerSubmitting(false);
      }
      return;
    }

    if (!selectedRegisteredAdmin) {
      triggerError('Pilih akun admin yang terdaftar terlebih dahulu.');
      return;
    }

    setIsServerSubmitting(true);
    try {
      const session = await loginServerAdmin(
        selectedRegisteredAdmin.adminName,
        adminPassword,
        selectedRegisteredAdmin.id
      );
      setAdminPassword('');
      setConfirmPassword('');
      onServerLoginSuccess(session);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal masuk ke sistem admin.';
      triggerError(msg);
      if (msg.includes('/api/auth')) {
        setServerUnavailable(true);
      }
    } finally {
      setIsServerSubmitting(false);
    }
  };

  const handleEmailAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setLocalNotice(null);
    setProviderDisabledHelp(false);

    const cleanEmail = emailInput.trim();
    if (!cleanEmail || !cleanEmail.includes('@')) {
      triggerError('Masukkan alamat email yang valid.');
      return;
    }

    if (emailSubMode === 'reset') {
      setIsEmailSubmitting(true);
      try {
        await sendPasswordResetEmail(auth, cleanEmail);
        setLocalNotice(`Tautan reset kata sandi telah dikirim ke ${cleanEmail}.`);
        setEmailSubMode('signin');
      } catch (err: unknown) {
        const code =
          typeof err === 'object' && err !== null && 'code' in err
            ? String((err as { code?: unknown }).code)
            : '';
        if (code === 'auth/operation-not-allowed') {
          setProviderDisabledHelp(true);
          triggerError('Login Email & Kata Sandi belum diaktifkan di proyek Firebase Authentication.');
        } else if (code === 'auth/user-not-found') {
          triggerError('Email tersebut belum terdaftar.');
        } else {
          triggerError(err instanceof Error ? err.message : 'Gagal mengirim email reset sandi.');
        }
      } finally {
        setIsEmailSubmitting(false);
      }
      return;
    }

    if (emailPassword.length < 6) {
      triggerError('Kata sandi minimal 6 karakter.');
      return;
    }

    setIsEmailSubmitting(true);
    try {
      await signInWithEmailAndPassword(auth, cleanEmail, emailPassword);
      setEmailPassword('');
    } catch (err: unknown) {
      const code =
        typeof err === 'object' && err !== null && 'code' in err
          ? String((err as { code?: unknown }).code)
          : '';
      if (code === 'auth/operation-not-allowed') {
        setProviderDisabledHelp(true);
        triggerError('Provider Email/Password belum diaktifkan di Firebase Console.');
      } else if (
        code === 'auth/invalid-credential' ||
        code === 'auth/wrong-password' ||
        code === 'auth/user-not-found'
      ) {
        triggerError('Email belum terdaftar atau kata sandi tidak sesuai.');
      } else if (code === 'auth/too-many-requests') {
        triggerError('Terlalu banyak percobaan login. Silakan tunggu beberapa saat.');
      } else {
        triggerError(err instanceof Error ? err.message : 'Gagal masuk dengan email & kata sandi.');
      }
    } finally {
      setIsEmailSubmitting(false);
    }
  };

  return (
    <MotionConfig reducedMotion="user">
      <div className="min-h-screen w-full grid grid-cols-1 lg:grid-cols-12 bg-white text-slate-900">
        {/* Left Full-Bleed Architectural Showcase Panel */}
        <section
          ref={showcaseRef}
          onMouseMove={handleShowcaseMouseMove}
          onMouseLeave={handleShowcaseMouseLeave}
          aria-label="Informasi Portal SIP-TPP Sekretariat Daerah Kabupaten Lombok Barat"
          className="relative lg:col-span-7 overflow-hidden bg-slate-950 text-white flex flex-col justify-between px-6 py-7 sm:px-10 sm:py-9 lg:px-12 lg:py-10 min-h-[290px] lg:min-h-screen"
        >
          {/* Parallax Architectural Photo with Guaranteed CSS Fallback */}
          {!bgFailed ? (
            <motion.img
              src="/assets/aistudio/kantor_lobar_82404e58.jpeg"
              alt="Kantor Bupati dan Sekretariat Daerah Kabupaten Lombok Barat"
              referrerPolicy="no-referrer"
              onError={() => setBgFailed(true)}
              style={{ x: imgX, y: imgY, scale: 1.07 }}
              className="absolute inset-0 h-full w-full object-cover object-center opacity-70 will-change-transform select-none pointer-events-none"
            />
          ) : (
            <div
              className="absolute inset-0 bg-gradient-to-br from-slate-950 via-slate-900 to-sky-950"
              aria-hidden="true"
            />
          )}

          {/* Measured Contrast Scrim */}
          <div
            className="absolute inset-0 bg-gradient-to-t from-slate-950/95 via-slate-950/65 to-slate-950/45 pointer-events-none"
            aria-hidden="true"
          />
          <motion.div
            className="hidden lg:block absolute inset-0 pointer-events-none"
            style={{ background: spotlightBg }}
            aria-hidden="true"
          />

          {/* Top Identity Row & Real-Time WITA Clock */}
          <div className="relative z-10 flex flex-wrap items-start justify-between gap-4">
            <div className="flex items-center gap-3.5">
              <div className="h-11 w-11 rounded-xl bg-white p-1.5 flex items-center justify-center shrink-0 shadow-sm">
                {!logoFailed ? (
                  <img
                    src="/assets/aistudio/logo_lobar_5ed90816.jpg"
                    alt="Logo Pemerintah Kabupaten Lombok Barat"
                    referrerPolicy="no-referrer"
                    onError={() => setLogoFailed(true)}
                    className="h-full w-full object-contain"
                  />
                ) : (
                  <Building2 className="h-6 w-6 text-slate-900" />
                )}
              </div>
              <div>
                <p className="text-base font-bold tracking-tight text-white leading-tight whitespace-nowrap">
                  SIP-TPP Setda
                </p>
                <p className="text-xs text-slate-200/90 mt-0.5 whitespace-nowrap">
                  Pemerintah Kabupaten Lombok Barat
                </p>
              </div>
            </div>

            <div className="text-left sm:text-right">
              <p className="font-mono text-lg sm:text-xl font-semibold tracking-tight text-white tabular-nums leading-none">
                {witaClock.timeText}{' '}
                <span className="text-xs font-medium text-sky-300 tracking-wide">WITA</span>
              </p>
              <p className="mt-1 text-xs text-slate-300 capitalize">
                {witaClock.dateText}
              </p>
              <p className="mt-0.5 text-[11px] text-sky-200/90 font-medium inline-flex items-center gap-1.5 sm:justify-end">
                <CalendarClock className="h-3.5 w-3.5 shrink-0" />
                <span>{witaClock.scheduleLabel}</span>
              </p>
            </div>
          </div>

          {/* Middle Hero Statement */}
          <div className="relative z-10 max-w-xl py-8 lg:py-0 lg:my-auto">
            <motion.div
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.45, ease: [0.16, 1, 0.3, 1] }}
              className="space-y-4"
            >
              <p className="text-xs font-medium text-sky-300 tracking-wide">
                Sekretariat Daerah · Portal Administrasi Internal
              </p>
              <h1
                className="text-3xl sm:text-4xl xl:text-[2.75rem] font-bold tracking-tight text-white leading-[1.12]"
                style={{ textWrap: 'balance' }}
              >
                Rekapitulasi &amp; Validasi TPP ASN Terpadu
              </h1>
              <p className="text-sm sm:text-[15px] text-slate-200/95 leading-relaxed max-w-lg">
                Kelola validasi disiplin kerja, produktivitas SKP, kalkulator presensi harian 5 hari kerja, serta laporan resmi Excel dan PDF dalam satu portal terenkripsi.
              </p>
            </motion.div>
          </div>

          {/* Bottom Interactive Module Explorer */}
          <div className="relative z-10 hidden sm:block space-y-4 pt-6 border-t border-white/15">
            <div
              role="tablist"
              aria-label="Ringkasan Fitur SIP-TPP Setda"
              className="flex flex-wrap items-center gap-x-6 gap-y-2"
            >
              {SHOWCASE_MODULES.map((mod) => {
                const isActive = mod.id === activeModuleId;
                return (
                  <button
                    key={mod.id}
                    type="button"
                    role="tab"
                    aria-selected={isActive}
                    onClick={() => setActiveModuleId(mod.id)}
                    className={`relative pb-2 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400 focus-visible:ring-offset-2 focus-visible:ring-offset-slate-950 rounded-sm ${
                      isActive ? 'text-white' : 'text-slate-300/80 hover:text-white'
                    }`}
                  >
                    {mod.label}
                    {isActive && (
                      <motion.span
                        layoutId="showcase-tab-indicator"
                        transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
                        className="absolute inset-x-0 bottom-0 h-0.5 bg-sky-400 rounded-full"
                      />
                    )}
                  </button>
                );
              })}
            </div>

            <AnimatePresence mode="wait">
              <motion.div
                key={activeModule.id}
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -6 }}
                transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
                className="space-y-4"
              >
                <div className="max-w-xl">
                  <p className="text-sm font-semibold text-white">{activeModule.title}</p>
                  <p className="mt-1 text-xs text-slate-200/85 leading-relaxed">
                    {activeModule.description}
                  </p>
                </div>

                <div className="grid grid-cols-3 gap-6 max-w-xl pt-1">
                  {activeModule.specs.map((spec) => (
                    <div key={spec.label} className="min-w-0">
                      <p className="text-[11px] text-slate-300/80 truncate">{spec.label}</p>
                      <p className="mt-0.5 text-xs font-semibold text-white font-mono tabular-nums truncate">
                        {spec.value}
                      </p>
                    </div>
                  ))}
                </div>
              </motion.div>
            </AnimatePresence>
          </div>
        </section>

        {/* Right Clean Interactive Login Canvas */}
        <main className="lg:col-span-5 bg-white flex flex-col justify-between px-6 py-8 sm:px-10 sm:py-10 xl:px-14">
          <div className="w-full max-w-md mx-auto my-auto py-2">
            {/* Heading Block */}
            <div className="mb-7">
              <div className="flex items-center gap-2 text-xs font-medium text-slate-500">
                <ShieldCheck className="h-4 w-4 text-sky-700 shrink-0" />
                <span>Otoritas Admin Bagian Umum</span>
                <span aria-hidden="true">·</span>
                <span>Akses Terbatas</span>
              </div>

              <h2 className="mt-3 text-2xl sm:text-[1.75rem] font-bold tracking-tight text-slate-900 leading-tight">
                {activeTab === 'admin-local' && serverStatus?.needsSetup
                  ? 'Aktivasi Akun Admin Pertama'
                  : 'Masuk ke Sistem'}
              </h2>
              <p className="mt-1.5 text-sm text-slate-500 leading-relaxed">
                {activeTab === 'admin-local'
                  ? 'Pilih akun admin yang terdaftar dan masukkan kata sandi Anda.'
                  : 'Gunakan email dan kata sandi admin yang sudah terdaftar.'}
              </p>
            </div>

            {/* Animated Segmented Auth Method Switch */}
            <div
              role="tablist"
              aria-label="Metode Login Admin"
              className="relative grid grid-cols-2 p-1 rounded-xl bg-slate-100 mb-6"
            >
              {[
                { id: 'admin-local' as const, label: 'Login Admin', Icon: KeyRound },
                { id: 'firebase-email' as const, label: 'Email & Sandi', Icon: Mail },
              ].map(({ id, label, Icon }) => {
                const isSelected = activeTab === id;
                return (
                  <button
                    key={id}
                    type="button"
                    role="tab"
                    aria-selected={isSelected}
                    onClick={() => {
                      setActiveTab(id);
                      setErrorMsg(null);
                      setLocalNotice(null);
                      setProviderDisabledHelp(false);
                    }}
                    className={`relative z-10 h-10 px-3 rounded-lg text-xs font-semibold transition-colors inline-flex items-center justify-center gap-2 whitespace-nowrap cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-600 ${
                      isSelected ? 'text-slate-900' : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {isSelected && (
                      <motion.span
                        layoutId="auth-method-pill"
                        transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
                        className="absolute inset-0 rounded-lg bg-white shadow-xs -z-10"
                      />
                    )}
                    <Icon className="h-3.5 w-3.5 shrink-0" />
                    <span>{label}</span>
                  </button>
                );
              })}
            </div>

            {/* Feedback Notice & Animated Error Alert */}
            <AnimatePresence initial={false} mode="wait">
              {displayedNotice && !displayedError && (
                <motion.div
                  key={`notice-${displayedNotice}`}
                  role="status"
                  initial={{ opacity: 0, y: -6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -6 }}
                  transition={{ duration: 0.18 }}
                  className="mb-5 rounded-xl border border-sky-200 bg-sky-50 px-3.5 py-3 text-xs font-medium text-sky-900 flex items-start gap-2.5"
                >
                  <CheckCircle2 className="h-4 w-4 text-sky-700 shrink-0 mt-0.5" />
                  <span className="leading-relaxed">{displayedNotice}</span>
                </motion.div>
              )}

              {displayedError && (
                <motion.div
                  key={`err-${errorSeq}-${displayedError}`}
                  role="alert"
                  initial={{ opacity: 0, x: 0 }}
                  animate={{ opacity: 1, x: [0, -6, 6, -4, 4, 0] }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: 0.32 }}
                  className="mb-5 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-3 text-xs font-medium text-rose-800 space-y-2.5"
                >
                  <div className="flex items-start gap-2.5">
                    <AlertCircle className="h-4 w-4 text-rose-700 shrink-0 mt-0.5" />
                    <span className="leading-relaxed break-words">{displayedError}</span>
                  </div>

                  {providerDisabledHelp && (
                    <div className="rounded-lg border border-rose-200/80 bg-white p-3 text-slate-700 space-y-2">
                      <p className="font-semibold text-slate-900">
                        Aktifkan provider Email/Password di Firebase Console:
                      </p>
                      <ol className="list-decimal pl-4 space-y-1 text-[11px] leading-relaxed">
                        <li>
                          Buka <strong>Authentication &gt; Sign-in method</strong> pada proyek{' '}
                          <code className="font-mono text-slate-900">{firebaseConfig.projectId}</code>.
                        </li>
                        <li>
                          Pilih <strong>Email/Password</strong>, aktifkan <strong>Enable</strong>, lalu simpan.
                        </li>
                        <li>
                          Atau beralih ke tab <strong>Login Admin</strong> untuk masuk langsung.
                        </li>
                      </ol>
                      <a
                        href={firebaseProvidersUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg bg-sky-700 text-[11px] font-semibold text-white hover:bg-sky-800 transition-colors"
                      >
                        <span>Buka Firebase Sign-in Method</span>
                        <ExternalLink className="h-3 w-3" />
                      </a>
                    </div>
                  )}
                </motion.div>
              )}
            </AnimatePresence>

            {/* Auth Form Switcher */}
            <AnimatePresence mode="wait" initial={false}>
              {activeTab === 'admin-local' ? (
                <motion.div
                  key="tab-admin-local"
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -8 }}
                  transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
                  className="space-y-5"
                >
                  {checkingServer ? (
                    <div className="space-y-3 py-1" aria-busy="true" aria-label="Memuat daftar akun admin">
                      <div className="h-4 w-44 rounded bg-slate-200 animate-pulse" />
                      {[0, 1].map((idx) => (
                        <div
                          key={idx}
                          className="h-14 w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 flex items-center gap-3 animate-pulse"
                        >
                          <div className="h-9 w-9 rounded-full bg-slate-200 shrink-0" />
                          <div className="space-y-1.5 flex-1">
                            <div className="h-3.5 w-36 rounded bg-slate-200" />
                            <div className="h-2.5 w-24 rounded bg-slate-200/80" />
                          </div>
                        </div>
                      ))}
                      <div className="h-11 w-full rounded-xl bg-slate-100 animate-pulse" />
                    </div>
                  ) : serverUnavailable ? (
                    <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 space-y-3 text-xs text-amber-950">
                      <p className="font-semibold text-sm">Layanan Autentikasi Admin Belum Merespons</p>
                      <p className="leading-relaxed text-amber-900">
                        Endpoint <code className="font-mono">/api/auth</code> belum tersedia pada host ini. Anda dapat mencoba menghubungkan ulang atau masuk menggunakan tab <strong>Email &amp; Sandi</strong>.
                      </p>
                      <div className="flex flex-wrap gap-2 pt-1">
                        <button
                          type="button"
                          onClick={() => void loadServerAuthStatus()}
                          className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg border border-amber-300 bg-white text-xs font-semibold text-amber-900 hover:bg-amber-100/60 transition-colors cursor-pointer"
                        >
                          <RefreshCw className="h-3.5 w-3.5" />
                          <span>Coba Lagi</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setActiveTab('firebase-email')}
                          className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg bg-sky-700 text-xs font-semibold text-white hover:bg-sky-800 transition-colors cursor-pointer"
                        >
                          <Mail className="h-3.5 w-3.5" />
                          <span>Email &amp; Sandi</span>
                        </button>
                      </div>
                    </div>
                  ) : (
                    <form onSubmit={handleServerAdminSubmit} className="space-y-4">
                      {serverStatus?.needsSetup ? (
                        <>
                          <div className="rounded-xl border border-sky-200 bg-sky-50/70 px-4 py-3 text-xs text-sky-900 leading-relaxed">
                            Belum ada akun admin terdaftar. Buat akun pertama untuk mulai mengelola sistem — akun tambahan dapat didaftarkan melalui menu <strong>Dasbor</strong>.
                          </div>

                          <div>
                            <label
                              htmlFor="admin-name-input"
                              className="block text-xs font-semibold text-slate-700 mb-1.5"
                            >
                              Nama Admin / Operator
                            </label>
                            <div className="relative">
                              <User className="h-4 w-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                              <input
                                id="admin-name-input"
                                type="text"
                                value={adminName}
                                onChange={(e) => setAdminName(e.target.value)}
                                placeholder="Operator Bagian Umum"
                                maxLength={60}
                                className="w-full h-11 pl-10 pr-3.5 rounded-xl border border-slate-300 bg-white text-sm text-slate-900 transition-colors focus:border-sky-600 focus:ring-3 focus:ring-sky-100 focus:outline-none"
                              />
                            </div>
                          </div>
                        </>
                      ) : (
                        <div className="space-y-2.5">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-semibold text-slate-700">
                              Akun Admin Terdaftar ({registeredAdmins.length})
                            </span>
                            <button
                              type="button"
                              onClick={() => void loadServerAuthStatus()}
                              className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-500 hover:text-sky-700 transition-colors cursor-pointer"
                              title="Muat ulang daftar akun terdaftar"
                            >
                              <RefreshCw className="h-3 w-3" />
                              <span>Muat ulang</span>
                            </button>
                          </div>

                          {registeredAdmins.length > 3 && (
                            <div className="relative">
                              <Search className="h-3.5 w-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                              <input
                                type="search"
                                value={accountSearch}
                                onChange={(e) => setAccountSearch(e.target.value)}
                                placeholder="Cari nama atau bagian..."
                                aria-label="Cari akun admin terdaftar"
                                className="w-full h-9 pl-9 pr-3 rounded-lg border border-slate-200 bg-slate-50 text-xs text-slate-900 placeholder:text-slate-400 focus:bg-white focus:border-sky-600 focus:outline-none"
                              />
                            </div>
                          )}

                          {filteredAdmins.length === 0 ? (
                            <div className="rounded-xl border border-dashed border-slate-300 px-4 py-5 text-center text-xs text-slate-500">
                              Tidak ada akun terdaftar yang cocok dengan &ldquo;{accountSearch}&rdquo;.
                            </div>
                          ) : (
                            <div
                              role="radiogroup"
                              aria-label="Daftar Akun Admin Terdaftar"
                              className="space-y-2 max-h-52 overflow-y-auto pr-0.5"
                            >
                              {filteredAdmins.map((acc) => {
                                const isSelected = selectedRegisteredAdmin?.id === acc.id;
                                return (
                                  <button
                                    key={acc.id}
                                    type="button"
                                    role="radio"
                                    aria-checked={isSelected}
                                    onClick={() => {
                                      setSelectedAccountId(acc.id);
                                      setErrorMsg(null);
                                    }}
                                    className={`group w-full text-left rounded-xl border px-3.5 py-2.5 transition-all flex items-center justify-between gap-3 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-600 ${
                                      isSelected
                                        ? 'border-sky-600 bg-sky-50/75 shadow-xs'
                                        : 'border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50/80'
                                    }`}
                                  >
                                    <div className="flex items-center gap-3 min-w-0">
                                      <div
                                        className={`h-9 w-9 rounded-full flex items-center justify-center shrink-0 text-xs font-bold tracking-tight transition-colors ${
                                          isSelected
                                            ? 'bg-sky-700 text-white'
                                            : 'bg-slate-100 text-slate-600 group-hover:bg-slate-200/80'
                                        }`}
                                      >
                                        {getInitials(acc.adminName)}
                                      </div>
                                      <div className="min-w-0">
                                        <p className="text-sm font-semibold text-slate-900 truncate">
                                          {acc.adminName}
                                        </p>
                                        <p className="text-[11px] text-slate-500 truncate">
                                          {acc.role}
                                          {acc.unit ? ` · ${acc.unit}` : ''}
                                        </p>
                                      </div>
                                    </div>
                                    <span
                                      className={`h-5 w-5 rounded-full flex items-center justify-center shrink-0 transition-colors ${
                                        isSelected
                                          ? 'bg-sky-700 text-white'
                                          : 'border border-slate-300 bg-white'
                                      }`}
                                      aria-hidden="true"
                                    >
                                      {isSelected && <Check className="h-3 w-3 stroke-[3]" />}
                                    </span>
                                  </button>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      )}

                      <div>
                        <div className="flex items-center justify-between gap-2 mb-1.5">
                          <label
                            htmlFor="admin-pass-input"
                            className="block text-xs font-semibold text-slate-700"
                          >
                            {serverStatus?.needsSetup ? 'Buat Kata Sandi Admin' : 'Kata Sandi Admin'}
                          </label>
                          {adminCapsLock && (
                            <span className="text-[11px] font-medium text-amber-700">
                              Caps Lock aktif
                            </span>
                          )}
                        </div>
                        <div className="relative">
                          <Lock className="h-4 w-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                          <input
                            id="admin-pass-input"
                            type={showAdminPassword ? 'text' : 'password'}
                            value={adminPassword}
                            onChange={(e) => setAdminPassword(e.target.value)}
                            onKeyUp={(e) => handleCapsLockCheck(e, setAdminCapsLock)}
                            onKeyDown={(e) => handleCapsLockCheck(e, setAdminCapsLock)}
                            onBlur={() => setAdminCapsLock(false)}
                            placeholder={
                              serverStatus?.needsSetup
                                ? 'Minimal 6 karakter'
                                : selectedRegisteredAdmin
                                  ? `Sandi untuk ${selectedRegisteredAdmin.adminName}`
                                  : 'Masukkan kata sandi admin'
                            }
                            autoComplete={
                              serverStatus?.needsSetup ? 'new-password' : 'current-password'
                            }
                            required
                            className="w-full h-11 pl-10 pr-11 rounded-xl border border-slate-300 bg-white text-sm text-slate-900 transition-colors focus:border-sky-600 focus:ring-3 focus:ring-sky-100 focus:outline-none"
                          />
                          <button
                            type="button"
                            onClick={() => setShowAdminPassword((v) => !v)}
                            className="absolute right-2 top-1/2 -translate-y-1/2 h-8 w-8 rounded-lg flex items-center justify-center text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors cursor-pointer"
                            aria-label={showAdminPassword ? 'Sembunyikan sandi' : 'Lihat sandi'}
                          >
                            {showAdminPassword ? (
                              <EyeOff className="h-4 w-4" />
                            ) : (
                              <Eye className="h-4 w-4" />
                            )}
                          </button>
                        </div>

                        {serverStatus?.needsSetup && adminPassword.length > 0 && (
                          <div className="mt-2 space-y-1">
                            <div className="grid grid-cols-4 gap-1">
                              {[1, 2, 3, 4].map((step) => (
                                <span
                                  key={step}
                                  className={`h-1 rounded-full transition-colors ${
                                    passwordStrength.level >= step
                                      ? passwordStrength.barClass
                                      : 'bg-slate-200'
                                  }`}
                                />
                              ))}
                            </div>
                            <p className="text-[11px] text-slate-500">{passwordStrength.label}</p>
                          </div>
                        )}
                      </div>

                      {serverStatus?.needsSetup && (
                        <div>
                          <div className="flex items-center justify-between gap-2 mb-1.5">
                            <label
                              htmlFor="admin-pass-confirm"
                              className="block text-xs font-semibold text-slate-700"
                            >
                              Konfirmasi Kata Sandi
                            </label>
                            {confirmPassword.length > 0 && (
                              <span
                                className={`text-[11px] font-medium ${
                                  confirmPassword === adminPassword
                                    ? 'text-emerald-700'
                                    : 'text-rose-700'
                                }`}
                              >
                                {confirmPassword === adminPassword ? 'Sandi cocok' : 'Belum sama'}
                              </span>
                            )}
                          </div>
                          <div className="relative">
                            <Lock className="h-4 w-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                            <input
                              id="admin-pass-confirm"
                              type={showAdminPassword ? 'text' : 'password'}
                              value={confirmPassword}
                              onChange={(e) => setConfirmPassword(e.target.value)}
                              placeholder="Ulangi kata sandi admin"
                              autoComplete="new-password"
                              required
                              className="w-full h-11 pl-10 pr-3.5 rounded-xl border border-slate-300 bg-white text-sm text-slate-900 transition-colors focus:border-sky-600 focus:ring-3 focus:ring-sky-100 focus:outline-none"
                            />
                          </div>
                        </div>
                      )}

                      <motion.button
                        whileTap={{ scale: 0.99 }}
                        type="submit"
                        disabled={isServerSubmitting}
                        className="group w-full h-11 rounded-xl bg-sky-700 hover:bg-sky-800 disabled:opacity-60 text-sm font-semibold text-white transition-colors inline-flex items-center justify-center gap-2 shadow-sm cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-600 focus-visible:ring-offset-2"
                      >
                        {isServerSubmitting ? (
                          <>
                            <Loader2 className="h-4 w-4 animate-spin" />
                            <span>Memverifikasi Sesi...</span>
                          </>
                        ) : (
                          <>
                            <span>
                              {serverStatus?.needsSetup
                                ? 'Aktifkan Sandi & Masuk'
                                : 'Masuk sebagai Admin'}
                            </span>
                            <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5" />
                          </>
                        )}
                      </motion.button>
                    </form>
                  )}

                  <p className="pt-2 border-t border-slate-100 text-xs text-slate-500 leading-relaxed">
                    Daftar akun admin dan penambahan operator baru dikelola di dalam menu <strong>Dasbor</strong> setelah Anda masuk. Sesi dilindungi enkripsi Scrypt &amp; AES-256-GCM.
                  </p>
                </motion.div>
              ) : (
                <motion.div
                  key="tab-firebase-email"
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -8 }}
                  transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
                  className="space-y-5"
                >
                  {pendingVerificationEmail ? (
                    <div className="rounded-xl border border-sky-200 bg-sky-50 p-4 space-y-3 text-xs text-sky-950">
                      <p className="font-semibold text-sm">Verifikasi Email Diperlukan</p>
                      <p className="leading-relaxed text-sky-900">
                        Akun <code className="font-mono font-semibold">{pendingVerificationEmail}</code> berhasil login, namun email belum terverifikasi. Silakan buka kotak masuk email Anda dan klik tautan verifikasi.
                      </p>
                      <div className="flex flex-wrap gap-2 pt-1">
                        {onRecheckVerification && (
                          <button
                            type="button"
                            disabled={isVerificationActionBusy}
                            onClick={async () => {
                              setIsVerificationActionBusy(true);
                              try {
                                await onRecheckVerification();
                              } finally {
                                setIsVerificationActionBusy(false);
                              }
                            }}
                            className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg bg-sky-700 text-xs font-semibold text-white hover:bg-sky-800 disabled:opacity-60 cursor-pointer"
                          >
                            <RefreshCw className="h-3.5 w-3.5" />
                            <span>Sudah Verifikasi</span>
                          </button>
                        )}
                        {onResendVerification && (
                          <button
                            type="button"
                            disabled={isVerificationActionBusy}
                            onClick={async () => {
                              setIsVerificationActionBusy(true);
                              try {
                                await onResendVerification();
                                setLocalNotice('Email verifikasi telah dikirim ulang.');
                              } finally {
                                setIsVerificationActionBusy(false);
                              }
                            }}
                            className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg border border-sky-300 bg-white text-xs font-semibold text-sky-900 hover:bg-sky-100/70 disabled:opacity-60 cursor-pointer"
                          >
                            <Mail className="h-3.5 w-3.5" />
                            <span>Kirim Ulang</span>
                          </button>
                        )}
                        {onCancelPendingVerification && (
                          <button
                            type="button"
                            disabled={isVerificationActionBusy}
                            onClick={() => void onCancelPendingVerification()}
                            className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg border border-slate-200 bg-white text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                          >
                            Ganti Akun
                          </button>
                        )}
                      </div>
                    </div>
                  ) : (
                    <>
                      <div className="flex items-center justify-between border-b border-slate-200">
                        <div className="flex items-center gap-5">
                          {[
                            { id: 'signin' as const, label: 'Masuk Akun' },
                            { id: 'reset' as const, label: 'Lupa Sandi' },
                          ].map((item) => {
                            const active = emailSubMode === item.id;
                            return (
                              <button
                                key={item.id}
                                type="button"
                                onClick={() => {
                                  setEmailSubMode(item.id);
                                  setErrorMsg(null);
                                }}
                                className={`relative pb-2.5 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                                  active
                                    ? 'text-sky-800'
                                    : 'text-slate-500 hover:text-slate-900'
                                }`}
                              >
                                {item.label}
                                {active && (
                                  <motion.span
                                    layoutId="email-submode-underline"
                                    transition={{ duration: 0.18 }}
                                    className="absolute inset-x-0 -bottom-px h-0.5 bg-sky-700 rounded-full"
                                  />
                                )}
                              </button>
                            );
                          })}
                        </div>
                        <span className="pb-2.5 text-[11px] text-slate-500">
                          Hanya akun terdaftar
                        </span>
                      </div>

                      <form onSubmit={handleEmailAuthSubmit} className="space-y-4">
                        <div>
                          <label
                            htmlFor="firebase-email-input"
                            className="block text-xs font-semibold text-slate-700 mb-1.5"
                          >
                            Email Admin Terdaftar
                          </label>
                          <div className="relative">
                            <Mail className="h-4 w-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                            <input
                              id="firebase-email-input"
                              type="email"
                              value={emailInput}
                              onChange={(e) => setEmailInput(e.target.value)}
                              placeholder="setdalobar2@gmail.com"
                              autoComplete="email"
                              required
                              className="w-full h-11 pl-10 pr-3.5 rounded-xl border border-slate-300 bg-white text-sm text-slate-900 transition-colors focus:border-sky-600 focus:ring-3 focus:ring-sky-100 focus:outline-none"
                            />
                          </div>
                        </div>

                        {emailSubMode !== 'reset' && (
                          <div>
                            <div className="flex items-center justify-between gap-2 mb-1.5">
                              <label
                                htmlFor="firebase-password-input"
                                className="block text-xs font-semibold text-slate-700"
                              >
                                Kata Sandi
                              </label>
                              {emailCapsLock && (
                                <span className="text-[11px] font-medium text-amber-700">
                                  Caps Lock aktif
                                </span>
                              )}
                            </div>
                            <div className="relative">
                              <Lock className="h-4 w-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                              <input
                                id="firebase-password-input"
                                type={showEmailPassword ? 'text' : 'password'}
                                value={emailPassword}
                                onChange={(e) => setEmailPassword(e.target.value)}
                                onKeyUp={(e) => handleCapsLockCheck(e, setEmailCapsLock)}
                                onKeyDown={(e) => handleCapsLockCheck(e, setEmailCapsLock)}
                                onBlur={() => setEmailCapsLock(false)}
                                placeholder="Minimal 6 karakter"
                                autoComplete="current-password"
                                required
                                className="w-full h-11 pl-10 pr-11 rounded-xl border border-slate-300 bg-white text-sm text-slate-900 transition-colors focus:border-sky-600 focus:ring-3 focus:ring-sky-100 focus:outline-none"
                              />
                              <button
                                type="button"
                                onClick={() => setShowEmailPassword((v) => !v)}
                                className="absolute right-2 top-1/2 -translate-y-1/2 h-8 w-8 rounded-lg flex items-center justify-center text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors cursor-pointer"
                                aria-label={showEmailPassword ? 'Sembunyikan sandi' : 'Lihat sandi'}
                              >
                                {showEmailPassword ? (
                                  <EyeOff className="h-4 w-4" />
                                ) : (
                                  <Eye className="h-4 w-4" />
                                )}
                              </button>
                            </div>
                          </div>
                        )}

                        <motion.button
                          whileTap={{ scale: 0.99 }}
                          type="submit"
                          disabled={isEmailSubmitting}
                          className="group w-full h-11 rounded-xl bg-sky-700 hover:bg-sky-800 disabled:opacity-60 text-sm font-semibold text-white transition-colors inline-flex items-center justify-center gap-2 shadow-sm cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-600 focus-visible:ring-offset-2"
                        >
                          {isEmailSubmitting ? (
                            <>
                              <Loader2 className="h-4 w-4 animate-spin" />
                              <span>Memproses...</span>
                            </>
                          ) : (
                            <>
                              <span>
                                {emailSubMode === 'signin'
                                  ? 'Masuk dengan Email & Sandi'
                                  : 'Kirim Tautan Reset Sandi'}
                              </span>
                              <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5" />
                            </>
                          )}
                        </motion.button>
                      </form>
                    </>
                  )}

                  <p className="pt-2 border-t border-slate-100 text-xs text-slate-500 leading-relaxed">
                    Pendaftaran akun admin baru hanya dapat dilakukan dari dalam <strong>Dasbor</strong> oleh admin yang telah masuk. Akun belum terdaftar tidak dapat membuat akses baru di halaman ini.
                  </p>
                </motion.div>
              )}
            </AnimatePresence>
          </div>

          {/* Quiet Legal Footer */}
          <footer className="w-full max-w-md mx-auto pt-6 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
            <span className="inline-flex items-center gap-1.5">
              <FileSpreadsheet className="h-3.5 w-3.5 text-slate-400 shrink-0" />
              <span>Perbup No. 98/2025</span>
            </span>
            <span aria-hidden="true" className="hidden sm:inline text-slate-300">
              ·
            </span>
            <span className="font-mono tabular-nums">SK 100.3.3.2/348/BPKAD/2025</span>
          </footer>
        </main>
      </div>
    </MotionConfig>
  );
};
