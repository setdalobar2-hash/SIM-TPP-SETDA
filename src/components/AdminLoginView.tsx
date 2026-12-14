import React, { useEffect, useState } from 'react';
import {
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
} from 'firebase/auth';
import {
  AlertCircle,
  CheckCircle2,
  Eye,
  EyeOff,
  ExternalLink,
  KeyRound,
  Loader2,
  Lock,
  Mail,
  RefreshCw,
  ShieldCheck,
  User,
  UserCheck,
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
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [localNotice, setLocalNotice] = useState<string | null>(null);

  // Tab 1: Registered Admin Server Login (No Authorized Domains)
  const [serverStatus, setServerStatus] = useState<ServerAuthStatus | null>(null);
  const [checkingServer, setCheckingServer] = useState(true);
  const [serverUnavailable, setServerUnavailable] = useState(false);
  const [selectedAccountId, setSelectedAccountId] = useState<string>('');
  const [adminName, setAdminName] = useState('Operator Bagian Umum');
  const [adminPassword, setAdminPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showAdminPassword, setShowAdminPassword] = useState(false);
  const [isServerSubmitting, setIsServerSubmitting] = useState(false);

  // Tab 2: Firebase Email & Password Login (Registered accounts only)
  const [emailSubMode, setEmailSubMode] = useState<EmailSubMode>('signin');
  const [emailInput, setEmailInput] = useState('setdalobar2@gmail.com');
  const [emailPassword, setEmailPassword] = useState('');
  const [showEmailPassword, setShowEmailPassword] = useState(false);
  const [isEmailSubmitting, setIsEmailSubmitting] = useState(false);
  const [providerDisabledHelp, setProviderDisabledHelp] = useState(false);
  const [isVerificationActionBusy, setIsVerificationActionBusy] = useState(false);

  const displayedError = errorMsg || authError || null;
  const displayedNotice = localNotice || notice || null;
  const firebaseProvidersUrl = `https://console.firebase.google.com/project/${firebaseConfig.projectId}/authentication/providers`;

  const registeredAdmins: RegisteredAdminAccount[] = serverStatus?.registeredAdmins ?? [];
  const selectedRegisteredAdmin =
    registeredAdmins.find((a) => a.id === selectedAccountId) || registeredAdmins[0] || null;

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

  const handleServerAdminSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setLocalNotice(null);
    setProviderDisabledHelp(false);

    if (!adminPassword) {
      setErrorMsg('Kata sandi admin wajib diisi.');
      return;
    }

    const isSetup = Boolean(serverStatus?.needsSetup);
    if (isSetup) {
      const trimmedName = adminName.trim() || 'Operator Bagian Umum';
      if (adminPassword.length < 6) {
        setErrorMsg('Kata sandi admin minimal 6 karakter.');
        return;
      }
      if (adminPassword !== confirmPassword) {
        setErrorMsg('Konfirmasi kata sandi tidak sama.');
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
        setErrorMsg(msg);
        if (msg.includes('/api/auth')) {
          setServerUnavailable(true);
        }
      } finally {
        setIsServerSubmitting(false);
      }
      return;
    }

    if (!selectedRegisteredAdmin) {
      setErrorMsg('Pilih akun admin yang terdaftar terlebih dahulu.');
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
      setErrorMsg(msg);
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
      setErrorMsg('Masukkan alamat email yang valid.');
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
          setErrorMsg('Login Email & Kata Sandi belum diaktifkan di proyek Firebase Authentication.');
        } else if (code === 'auth/user-not-found') {
          setErrorMsg('Email tersebut belum terdaftar.');
        } else {
          setErrorMsg(err instanceof Error ? err.message : 'Gagal mengirim email reset sandi.');
        }
      } finally {
        setIsEmailSubmitting(false);
      }
      return;
    }

    if (emailPassword.length < 6) {
      setErrorMsg('Kata sandi minimal 6 karakter.');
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
        setErrorMsg(
          'Provider Email/Password belum diaktifkan di Firebase Console.'
        );
      } else if (
        code === 'auth/invalid-credential' ||
        code === 'auth/wrong-password' ||
        code === 'auth/user-not-found'
      ) {
        setErrorMsg('Email belum terdaftar atau kata sandi tidak sesuai.');
      } else if (code === 'auth/too-many-requests') {
        setErrorMsg('Terlalu banyak percobaan login. Silakan tunggu beberapa saat.');
      } else {
        setErrorMsg(err instanceof Error ? err.message : 'Gagal masuk dengan email & kata sandi.');
      }
    } finally {
      setIsEmailSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen relative flex items-center justify-center bg-slate-950 p-4 sm:p-6 overflow-hidden">
      <img
        src="/assets/aistudio/kantor_lobar_82404e58.jpeg"
        alt="Kantor Bupati Kabupaten Lombok Barat"
        referrerPolicy="no-referrer"
        className="absolute inset-0 h-full w-full object-cover object-center opacity-75"
      />
      <div
        className="absolute inset-0 bg-gradient-to-br from-slate-950/75 via-slate-900/55 to-sky-950/65"
        aria-hidden="true"
      />

      <div className="relative z-10 w-full max-w-4xl grid grid-cols-1 lg:grid-cols-5 rounded-2xl border border-white/20 bg-white/95 backdrop-blur-md shadow-2xl overflow-hidden">
        {/* Left Authority Column */}
        <div className="lg:col-span-2 relative overflow-hidden bg-slate-950 text-slate-100 p-6 sm:p-8 flex flex-col justify-between gap-6 border-b lg:border-b-0 lg:border-r border-slate-800">
          <img
            src="/assets/aistudio/kantor_lobar_82404e58.jpeg"
            alt="Gedung Sekretariat Daerah Kabupaten Lombok Barat"
            referrerPolicy="no-referrer"
            className="absolute inset-0 h-full w-full object-cover object-center opacity-35"
          />
          <div
            className="absolute inset-0 bg-gradient-to-b from-slate-950/75 via-slate-950/88 to-slate-950/95"
            aria-hidden="true"
          />

          <div className="relative z-10 space-y-5">
            <div className="flex items-center gap-3.5">
              <div className="h-12 w-12 rounded-xl bg-white p-1.5 flex items-center justify-center shrink-0 shadow-sm">
                <img
                  src="/assets/aistudio/logo_lobar_5ed90816.jpg"
                  alt="Logo Pemerintah Kabupaten Lombok Barat"
                  referrerPolicy="no-referrer"
                  className="h-full w-full object-contain"
                />
              </div>
              <div>
                <p className="text-sm font-bold tracking-tight text-white">SIP-TPP SETDA</p>
                <p className="text-xs text-sky-200">Kabupaten Lombok Barat</p>
              </div>
            </div>

            <div className="space-y-2 pt-2">
              <p className="text-xs font-semibold uppercase tracking-wider text-sky-400">
                Portal Admin Terpadu
              </p>
              <h1 className="text-xl sm:text-2xl font-bold text-white leading-snug">
                Rekapitulasi Pengajuan TPP ASN
              </h1>
              <p className="text-xs text-slate-200 leading-relaxed">
                Sistem terpadu validasi disiplin kerja, produktivitas SKP, kalkulator presensi harian, integrasi SIHAWA, dan pelaporan Excel/PDF Legal Setda.
              </p>
            </div>
          </div>

          <div className="relative z-10 space-y-2.5 pt-4 border-t border-slate-800/80 text-xs text-slate-300">
            <div className="flex items-center gap-2 text-sky-300 font-semibold">
              <ShieldCheck className="h-4 w-4 shrink-0" />
              <span>Login Langsung Tanpa Authorized Domains</span>
            </div>
            <p className="text-slate-300 leading-relaxed">
              Mendukung login kata sandi Admin Bagian Umum secara langsung maupun akun Email &amp; Sandi tanpa memerlukan popup OAuth atau whitelist domain.
            </p>
            <p className="text-[11px] font-mono text-slate-400">
              Perbup No. 98/2025 · SK 100.3.3.2/348/BPKAD/2025
            </p>
          </div>
        </div>

        {/* Right Login Column */}
        <div className="lg:col-span-3 p-6 sm:p-8 flex flex-col justify-center">
          <div className="mb-5">
            <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-100">
              <div className="flex items-center gap-2 text-xs font-semibold text-sky-800">
                <Lock className="h-3.5 w-3.5 shrink-0" />
                <span>OTORITAS: ADMIN BAGIAN UMUM</span>
              </div>
              <span className="text-[11px] font-mono text-slate-500">Login Standar</span>
            </div>

            <h2 className="mt-4 text-xl font-bold text-slate-900">
              Masuk ke Sistem Rekapitulasi TPP
            </h2>
            <p className="mt-1 text-xs text-slate-500 leading-relaxed">
              Pilih metode login Admin menggunakan kata sandi terenkripsi atau akun email &amp; kata sandi.
            </p>
          </div>

          {/* Mode Tabs */}
          <div
            role="tablist"
            aria-label="Metode Login Admin"
            className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-slate-100 border border-slate-200 mb-5"
          >
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'admin-local'}
              onClick={() => {
                setActiveTab('admin-local');
                setErrorMsg(null);
                setProviderDisabledHelp(false);
              }}
              className={`h-9 px-3 rounded-lg text-xs font-semibold transition-all inline-flex items-center justify-center gap-1.5 ${
                activeTab === 'admin-local'
                  ? 'bg-white text-sky-800 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <KeyRound className="h-3.5 w-3.5 shrink-0" />
              <span>Login Admin</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'firebase-email'}
              onClick={() => {
                setActiveTab('firebase-email');
                setErrorMsg(null);
                setProviderDisabledHelp(false);
              }}
              className={`h-9 px-3 rounded-lg text-xs font-semibold transition-all inline-flex items-center justify-center gap-1.5 ${
                activeTab === 'firebase-email'
                  ? 'bg-white text-sky-800 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Mail className="h-3.5 w-3.5 shrink-0" />
              <span>Email &amp; Sandi</span>
            </button>
          </div>

          {displayedNotice && !displayedError && (
            <div
              role="status"
              className="mb-4 rounded-lg border border-sky-200 bg-sky-50 px-3.5 py-2.5 text-xs font-medium text-sky-900 flex items-center gap-2"
            >
              <CheckCircle2 className="h-4 w-4 text-sky-700 shrink-0" />
              <span>{displayedNotice}</span>
            </div>
          )}

          {displayedError && (
            <div
              role="alert"
              className="mb-4 rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-800 space-y-2"
            >
              <div className="flex items-start gap-2">
                <AlertCircle className="h-4 w-4 text-rose-700 shrink-0 mt-0.5" />
                <span className="break-words">{displayedError}</span>
              </div>

              {providerDisabledHelp && (
                <div className="rounded-md border border-rose-200/80 bg-white/95 p-3 text-slate-700 space-y-1.5">
                  <p className="font-semibold text-slate-900">
                    Cara Mengaktifkan Login Email &amp; Kata Sandi di Firebase Console:
                  </p>
                  <ol className="list-decimal pl-4 space-y-1 text-[11px] leading-relaxed">
                    <li>
                      Buka{' '}
                      <strong>Authentication -&gt; Sign-in method</strong> pada proyek{' '}
                      <code className="font-mono text-slate-900">{firebaseConfig.projectId}</code>.
                    </li>
                    <li>
                      Pilih provider <strong>Email/Password</strong>, aktifkan tombol{' '}
                      <strong>Enable</strong>, lalu klik <strong>Save</strong>.
                    </li>
                    <li>
                      Atau gunakan tab <strong>Login Admin</strong> untuk masuk langsung tanpa konfigurasi Firebase Console.
                    </li>
                  </ol>
                  <div className="pt-1">
                    <a
                      href={firebaseProvidersUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 h-7 px-2.5 rounded bg-sky-700 text-[11px] font-semibold text-white hover:bg-sky-800"
                    >
                      <span>Buka Firebase Sign-in Method</span>
                      <ExternalLink className="h-3 w-3" />
                    </a>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* TAB 1: Standard Admin Password Login */}
          {activeTab === 'admin-local' && (
            <div className="space-y-4">
              {checkingServer ? (
                <div className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-6 flex items-center justify-center gap-2.5 text-xs text-slate-600">
                  <Loader2 className="h-4 w-4 animate-spin text-sky-700" />
                  <span>Memeriksa status layanan autentikasi admin...</span>
                </div>
              ) : serverUnavailable ? (
                <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 space-y-3 text-xs text-amber-900">
                  <p className="font-semibold">
                    Server API Admin (/api/auth) belum merespons JSON pada host ini.
                  </p>
                  <p className="leading-relaxed text-amber-800">
                    Jika aplikasi berjalan di Vercel atau server Node, pastikan fungsi <code className="font-mono">/api/index</code> aktif (dan opsional atur env <code className="font-mono">ADMIN_PASSCODE</code>). Anda dapat mencoba muat ulang atau gunakan tab <strong>Email &amp; Sandi</strong>.
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => void loadServerAuthStatus()}
                      className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border border-amber-300 bg-white text-xs font-semibold text-amber-900 hover:bg-amber-100/60"
                    >
                      <RefreshCw className="h-3.5 w-3.5" />
                      <span>Coba Hubungkan Lagi</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setActiveTab('firebase-email')}
                      className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg bg-sky-700 text-xs font-semibold text-white hover:bg-sky-800"
                    >
                      <Mail className="h-3.5 w-3.5" />
                      <span>Gunakan Email &amp; Sandi</span>
                    </button>
                  </div>
                </div>
              ) : (
                <form onSubmit={handleServerAdminSubmit} className="space-y-3.5">
                  {serverStatus?.needsSetup ? (
                    <>
                      <div className="rounded-lg border border-sky-200 bg-sky-50 px-3.5 py-2.5 text-xs text-sky-900 space-y-1">
                        <p className="font-semibold">Aktivasi Awal Akun Admin Pertama</p>
                        <p className="text-[11px] leading-relaxed text-sky-800">
                          Belum ada akun admin terdaftar. Buat akun admin pertama (sandi minimal 6 karakter); akun admin tambahan selanjutnya dapat didaftarkan melalui menu Dasbor.
                        </p>
                      </div>

                      <div>
                        <label
                          htmlFor="admin-name-input"
                          className="block text-xs font-semibold text-slate-700 mb-1"
                        >
                          Nama Admin / Operator
                        </label>
                        <div className="relative">
                          <User className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                          <input
                            id="admin-name-input"
                            type="text"
                            value={adminName}
                            onChange={(e) => setAdminName(e.target.value)}
                            placeholder="Operator Bagian Umum"
                            maxLength={60}
                            className="w-full h-10 pl-9 pr-3 rounded-lg border border-slate-300 bg-white text-sm text-slate-900 focus:border-sky-600 focus:outline-none"
                          />
                        </div>
                      </div>
                    </>
                  ) : (
                    <div className="space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <label
                          htmlFor="registered-admin-select"
                          className="block text-xs font-semibold text-slate-700"
                        >
                          Pilih Akun Admin Terdaftar ({registeredAdmins.length})
                        </label>
                        <span className="text-[11px] text-slate-500">
                          Kelola daftar akun di Dasbor
                        </span>
                      </div>

                      {registeredAdmins.length <= 4 ? (
                        <div className="space-y-2" role="radiogroup" aria-label="Daftar Akun Admin Terdaftar">
                          {registeredAdmins.map((acc) => {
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
                                className={`w-full text-left rounded-xl border px-3.5 py-2.5 transition-all flex items-center justify-between gap-3 ${
                                  isSelected
                                    ? 'border-sky-600 bg-sky-50/80 ring-1 ring-sky-600/30'
                                    : 'border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50'
                                }`}
                              >
                                <div className="flex items-center gap-2.5 min-w-0">
                                  <div
                                    className={`h-8 w-8 rounded-lg flex items-center justify-center shrink-0 ${
                                      isSelected
                                        ? 'bg-sky-700 text-white'
                                        : 'bg-slate-100 text-slate-500'
                                    }`}
                                  >
                                    <UserCheck className="h-4 w-4" />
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
                                  className={`text-[11px] font-semibold shrink-0 ${
                                    isSelected ? 'text-sky-800' : 'text-slate-400'
                                  }`}
                                >
                                  {isSelected ? 'Dipilih' : 'Pilih'}
                                </span>
                              </button>
                            );
                          })}
                        </div>
                      ) : (
                        <div className="relative">
                          <UserCheck className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                          <select
                            id="registered-admin-select"
                            value={selectedRegisteredAdmin?.id || ''}
                            onChange={(e) => {
                              setSelectedAccountId(e.target.value);
                              setErrorMsg(null);
                            }}
                            className="w-full h-10 pl-9 pr-3 rounded-lg border border-slate-300 bg-white text-sm font-medium text-slate-900 focus:border-sky-600 focus:outline-none"
                          >
                            {registeredAdmins.map((acc) => (
                              <option key={acc.id} value={acc.id}>
                                {acc.adminName} — {acc.unit || acc.role}
                              </option>
                            ))}
                          </select>
                        </div>
                      )}
                    </div>
                  )}

                  <div>
                    <label
                      htmlFor="admin-pass-input"
                      className="block text-xs font-semibold text-slate-700 mb-1"
                    >
                      {serverStatus?.needsSetup ? 'Buat Kata Sandi Admin' : 'Kata Sandi Admin'}
                    </label>
                    <div className="relative">
                      <Lock className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        id="admin-pass-input"
                        type={showAdminPassword ? 'text' : 'password'}
                        value={adminPassword}
                        onChange={(e) => setAdminPassword(e.target.value)}
                        placeholder={
                          serverStatus?.needsSetup
                            ? 'Minimal 6 karakter'
                            : 'Masukkan kata sandi admin'
                        }
                        autoComplete={
                          serverStatus?.needsSetup ? 'new-password' : 'current-password'
                        }
                        required
                        className="w-full h-10 pl-9 pr-10 rounded-lg border border-slate-300 bg-white text-sm text-slate-900 focus:border-sky-600 focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => setShowAdminPassword((v) => !v)}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700"
                        aria-label={showAdminPassword ? 'Sembunyikan sandi' : 'Lihat sandi'}
                      >
                        {showAdminPassword ? (
                          <EyeOff className="h-4 w-4" />
                        ) : (
                          <Eye className="h-4 w-4" />
                        )}
                      </button>
                    </div>
                  </div>

                  {serverStatus?.needsSetup && (
                    <div>
                      <label
                        htmlFor="admin-pass-confirm"
                        className="block text-xs font-semibold text-slate-700 mb-1"
                      >
                        Konfirmasi Kata Sandi Admin
                      </label>
                      <div className="relative">
                        <Lock className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                        <input
                          id="admin-pass-confirm"
                          type={showAdminPassword ? 'text' : 'password'}
                          value={confirmPassword}
                          onChange={(e) => setConfirmPassword(e.target.value)}
                          placeholder="Ulangi kata sandi admin"
                          autoComplete="new-password"
                          required
                          className="w-full h-10 pl-9 pr-3 rounded-lg border border-slate-300 bg-white text-sm text-slate-900 focus:border-sky-600 focus:outline-none"
                        />
                      </div>
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={isServerSubmitting}
                    className="w-full h-11 rounded-lg bg-sky-700 hover:bg-sky-800 disabled:opacity-60 text-sm font-semibold text-white transition-colors inline-flex items-center justify-center gap-2 shadow-xs"
                  >
                    {isServerSubmitting ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" />
                        <span>Memverifikasi Sesi Admin...</span>
                      </>
                    ) : (
                      <span>
                        {serverStatus?.needsSetup
                          ? 'Aktifkan Sandi & Masuk Sistem'
                          : 'Masuk sebagai Admin'}
                      </span>
                    )}
                  </button>
                </form>
              )}

              <div className="rounded-lg border border-slate-200 bg-slate-50 px-4 py-3 text-xs text-slate-600 space-y-1">
                <p className="font-semibold text-slate-800">Keamanan Sesi Terenkripsi</p>
                <p className="leading-relaxed">
                  Kata sandi diverifikasi langsung di server menggunakan Scrypt &amp; token sesi AES-256-GCM tanpa memerlukan Authorized Domains Firebase.
                </p>
              </div>
            </div>
          )}

          {/* TAB 2: Firebase Email & Password Login (Also No Authorized Domains) */}
          {activeTab === 'firebase-email' && (
            <div className="space-y-4">
              {pendingVerificationEmail ? (
                <div className="rounded-xl border border-sky-200 bg-sky-50 p-4 space-y-3 text-xs text-sky-950">
                  <p className="font-semibold text-sm">Verifikasi Email Diperlukan</p>
                  <p className="leading-relaxed text-sky-900">
                    Akun <code className="font-mono font-semibold">{pendingVerificationEmail}</code> sudah berhasil login, namun email belum terverifikasi. Silakan buka kotak masuk email Anda dan klik tautan verifikasi.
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
                        className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg bg-sky-700 text-xs font-semibold text-white hover:bg-sky-800 disabled:opacity-60"
                      >
                        <RefreshCw className="h-3.5 w-3.5" />
                        <span>Sudah Verifikasi, Lanjutkan</span>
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
                        className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border border-sky-300 bg-white text-xs font-semibold text-sky-900 hover:bg-sky-100/70 disabled:opacity-60"
                      >
                        <Mail className="h-3.5 w-3.5" />
                        <span>Kirim Ulang Verifikasi</span>
                      </button>
                    )}
                    {onCancelPendingVerification && (
                      <button
                        type="button"
                        disabled={isVerificationActionBusy}
                        onClick={() => void onCancelPendingVerification()}
                        className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border border-slate-200 bg-white text-xs font-medium text-slate-700 hover:bg-slate-50"
                      >
                        Ganti Akun
                      </button>
                    )}
                  </div>
                </div>
              ) : (
                <>
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setEmailSubMode('signin');
                          setErrorMsg(null);
                        }}
                        className={`px-2.5 py-1 rounded-md font-semibold ${
                          emailSubMode === 'signin'
                            ? 'bg-sky-50 text-sky-800 border border-sky-200'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        Masuk
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setEmailSubMode('reset');
                          setErrorMsg(null);
                        }}
                        className={`px-2.5 py-1 rounded-md font-semibold ${
                          emailSubMode === 'reset'
                            ? 'bg-sky-50 text-sky-800 border border-sky-200'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        Reset Sandi
                      </button>
                    </div>
                    <span className="text-[11px] text-slate-500">
                      Hanya akun terdaftar
                    </span>
                  </div>

                  <form onSubmit={handleEmailAuthSubmit} className="space-y-3.5">
                    <div>
                      <label
                        htmlFor="firebase-email-input"
                        className="block text-xs font-semibold text-slate-700 mb-1"
                      >
                        Email Admin Terdaftar
                      </label>
                      <div className="relative">
                        <Mail className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                        <input
                          id="firebase-email-input"
                          type="email"
                          value={emailInput}
                          onChange={(e) => setEmailInput(e.target.value)}
                          placeholder="setdalobar2@gmail.com"
                          autoComplete="email"
                          required
                          className="w-full h-10 pl-9 pr-3 rounded-lg border border-slate-300 bg-white text-sm text-slate-900 focus:border-sky-600 focus:outline-none"
                        />
                      </div>
                    </div>

                    {emailSubMode !== 'reset' && (
                      <div>
                        <label
                          htmlFor="firebase-password-input"
                          className="block text-xs font-semibold text-slate-700 mb-1"
                        >
                          Kata Sandi
                        </label>
                        <div className="relative">
                          <Lock className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                          <input
                            id="firebase-password-input"
                            type={showEmailPassword ? 'text' : 'password'}
                            value={emailPassword}
                            onChange={(e) => setEmailPassword(e.target.value)}
                            placeholder="Minimal 6 karakter"
                            autoComplete="current-password"
                            required
                            className="w-full h-10 pl-9 pr-10 rounded-lg border border-slate-300 bg-white text-sm text-slate-900 focus:border-sky-600 focus:outline-none"
                          />
                          <button
                            type="button"
                            onClick={() => setShowEmailPassword((v) => !v)}
                            className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700"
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

                    <button
                      type="submit"
                      disabled={isEmailSubmitting}
                      className="w-full h-11 rounded-lg bg-sky-700 hover:bg-sky-800 disabled:opacity-60 text-sm font-semibold text-white transition-colors inline-flex items-center justify-center gap-2 shadow-xs"
                    >
                      {isEmailSubmitting ? (
                        <>
                          <Loader2 className="h-4 w-4 animate-spin" />
                          <span>Memproses...</span>
                        </>
                      ) : (
                        <span>
                          {emailSubMode === 'signin'
                            ? 'Masuk dengan Email & Sandi'
                            : 'Kirim Email Reset Sandi'}
                        </span>
                      )}
                    </button>
                  </form>
                </>
              )}

              <div className="rounded-lg border border-slate-200 bg-slate-50 px-4 py-3 text-xs text-slate-600 space-y-1">
                <p className="font-semibold text-slate-800">Akses Khusus Akun Terdaftar</p>
                <p className="leading-relaxed">
                  Pendaftaran akun admin baru dikelola dari dalam <strong>Dasbor</strong> setelah admin masuk. Akun yang belum terdaftar tidak dapat membuat akses baru dari halaman login ini.
                </p>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
