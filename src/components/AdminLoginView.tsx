import React, { useState } from 'react';
import { signInWithPopup, signOut } from 'firebase/auth';
import {
  ShieldCheck,
  CheckCircle2,
  AlertCircle,
  Lock,
  Loader2,
  Copy,
  Check,
  ExternalLink,
} from 'lucide-react';
import { auth, googleAuthProvider } from '../lib/firebase';
import firebaseConfig from '../../firebase-applet-config.json';

interface AdminLoginViewProps {
  notice?: string | null;
  authError?: string | null;
}

export const AdminLoginView: React.FC<AdminLoginViewProps> = ({ notice, authError }) => {
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [unauthorizedHost, setUnauthorizedHost] = useState<string | null>(null);
  const [copiedHost, setCopiedHost] = useState(false);
  const [isSigningIn, setIsSigningIn] = useState(false);

  const displayedError = errorMsg || authError || null;
  const firebaseAuthSettingsUrl = `https://console.firebase.google.com/project/${firebaseConfig.projectId}/authentication/settings`;

  const handleGoogleSignIn = async () => {
    setErrorMsg(null);
    setUnauthorizedHost(null);
    setIsSigningIn(true);
    try {
      const cred = await signInWithPopup(auth, googleAuthProvider);
      if (!cred.user.emailVerified) {
        await signOut(auth);
        setErrorMsg(
          'Akun Google Anda belum memiliki verifikasi email. Gunakan akun Google terverifikasi.'
        );
      }
    } catch (err: unknown) {
      const code =
        typeof err === 'object' && err !== null && 'code' in err
          ? String((err as { code?: unknown }).code)
          : '';
      const rawMessage = err instanceof Error ? err.message : String(err);
      if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
        setErrorMsg('Jendela login Google ditutup sebelum proses selesai. Silakan coba lagi.');
      } else if (code === 'auth/popup-blocked') {
        setErrorMsg(
          'Pop-up login diblokir oleh browser. Izinkan pop-up untuk situs ini lalu coba kembali.'
        );
      } else if (code === 'auth/unauthorized-domain') {
        const host = window.location.hostname;
        setUnauthorizedHost(host);
        setErrorMsg(
          `Domain aplikasi (${host}) belum terdaftar di Authorized Domains Firebase Auth (${code}).`
        );
      } else if (code === 'auth/operation-not-allowed') {
        setErrorMsg(
          'Provider Google Sign-In belum diaktifkan di proyek Firebase Authentication.'
        );
      } else if (code === 'auth/network-request-failed') {
        setErrorMsg('Koneksi jaringan bermasalah. Periksa internet Anda dan ulangi.');
      } else {
        setErrorMsg(
          `Gagal masuk dengan akun Google${code ? ` (${code})` : ''}: ${rawMessage}`
        );
      }
    } finally {
      setIsSigningIn(false);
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
                Autentikasi Terverifikasi
              </p>
              <h1 className="text-xl sm:text-2xl font-bold text-white leading-snug">
                Rekapitulasi Pengajuan TPP ASN
              </h1>
              <p className="text-xs text-slate-200 leading-relaxed">
                Sistem terpadu validasi disiplin kerja, produktivitas SKP, kalkulator presensi harian, dan pelaporan Excel/PDF Sekretariat Daerah dengan sinkronisasi database cloud.
              </p>
            </div>
          </div>

          <div className="relative z-10 space-y-2.5 pt-4 border-t border-slate-800/80 text-xs text-slate-300">
            <div className="flex items-center gap-2 text-sky-300 font-semibold">
              <ShieldCheck className="h-4 w-4 shrink-0" />
              <span>Firebase Auth &amp; Firestore</span>
            </div>
            <p className="text-slate-300 leading-relaxed">
              Identitas operator diverifikasi melalui Google Sign-In dan seluruh data TPP periode berjalan tersimpan aman per akun di Cloud Firestore.
            </p>
            <p className="text-[11px] font-mono text-slate-400">
              Perbup No. 98/2025 · SK 100.3.3.2/348/BPKAD/2025
            </p>
          </div>
        </div>

        {/* Right Login Column */}
        <div className="lg:col-span-3 p-6 sm:p-8 flex flex-col justify-center">
          <div className="mb-6">
            <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-100">
              <div className="flex items-center gap-2 text-xs font-semibold text-sky-800">
                <Lock className="h-3.5 w-3.5 shrink-0" />
                <span>OTORITAS: SEKRETARIAT DAERAH</span>
              </div>
              <span className="text-[11px] font-mono text-slate-500">Google Sign-In</span>
            </div>

            <h2 className="mt-4 text-xl font-bold text-slate-900">
              Masuk ke Sistem Rekapitulasi TPP
            </h2>
            <p className="mt-1.5 text-xs text-slate-500 leading-relaxed">
              Gunakan akun Google Anda untuk mengakses dasbor rekapitulasi, mengelola Form Validasi, serta menyimpan perubahan data secara real-time di Firestore.
            </p>
          </div>

          {notice && !displayedError && (
            <div
              role="status"
              className="mb-5 rounded-lg border border-sky-200 bg-sky-50 px-3.5 py-2.5 text-xs font-medium text-sky-900 flex items-center gap-2"
            >
              <CheckCircle2 className="h-4 w-4 text-sky-700 shrink-0" />
              <span>{notice}</span>
            </div>
          )}

          {displayedError && (
            <div
              role="alert"
              className="mb-5 rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-800 space-y-2.5"
            >
              <div className="flex items-start gap-2">
                <AlertCircle className="h-4 w-4 text-rose-700 shrink-0 mt-0.5" />
                <span className="break-words">{displayedError}</span>
              </div>

              {unauthorizedHost && (
                <div className="rounded-md border border-rose-200/80 bg-white/90 p-3 text-slate-700 space-y-2">
                  <p className="font-semibold text-slate-900">
                    Langkah Mengizinkan Domain di Firebase Console:
                  </p>
                  <ol className="list-decimal pl-4 space-y-1 text-[11px] leading-relaxed">
                    <li>
                      Buka <strong>Authentication -&gt; Settings -&gt; Authorized domains</strong> pada proyek{' '}
                      <code className="font-mono text-slate-900">{firebaseConfig.projectId}</code>.
                    </li>
                    <li>
                      Klik <strong>Add domain</strong> dan masukkan:{' '}
                      <code className="font-mono font-semibold text-sky-800">{unauthorizedHost}</code>
                    </li>
                    <li>Simpan perubahan, lalu tekan kembali tombol <strong>Masuk dengan Google</strong>.</li>
                  </ol>
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => {
                        void navigator.clipboard?.writeText(unauthorizedHost);
                        setCopiedHost(true);
                        setTimeout(() => setCopiedHost(false), 2500);
                      }}
                      className="inline-flex items-center gap-1.5 h-7 px-2.5 rounded border border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-800 hover:bg-slate-100"
                    >
                      {copiedHost ? (
                        <>
                          <Check className="h-3 w-3 text-emerald-700" />
                          <span>Tersalin</span>
                        </>
                      ) : (
                        <>
                          <Copy className="h-3 w-3" />
                          <span>Salin Domain ({unauthorizedHost})</span>
                        </>
                      )}
                    </button>
                    <a
                      href={firebaseAuthSettingsUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 h-7 px-2.5 rounded bg-sky-700 text-[11px] font-semibold text-white hover:bg-sky-800"
                    >
                      <span>Buka Firebase Authorized Domains</span>
                      <ExternalLink className="h-3 w-3" />
                    </a>
                  </div>
                </div>
              )}
            </div>
          )}

          <div className="space-y-4">
            <button
              type="button"
              onClick={handleGoogleSignIn}
              disabled={isSigningIn}
              className="w-full h-11 rounded-lg border border-slate-300 bg-white px-4 text-sm font-semibold text-slate-800 hover:bg-slate-50 hover:border-slate-400 disabled:opacity-60 transition-colors inline-flex items-center justify-center gap-3 shadow-xs"
            >
              {isSigningIn ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin text-sky-700" />
                  <span>Menghubungkan ke Akun Google...</span>
                </>
              ) : (
                <>
                  <svg className="h-4 w-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                    <path
                      fill="#4285F4"
                      d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
                    />
                    <path
                      fill="#34A853"
                      d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"
                    />
                    <path
                      fill="#FBBC05"
                      d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
                    />
                    <path
                      fill="#EA4335"
                      d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
                    />
                  </svg>
                  <span>Masuk dengan Google</span>
                </>
              )}
            </button>

            <div className="rounded-lg border border-slate-200 bg-slate-50 px-4 py-3 text-xs text-slate-600 space-y-1">
              <p className="font-semibold text-slate-800">Keamanan &amp; Persistensi Data</p>
              <p className="leading-relaxed">
                Akses data dilindungi oleh aturan keamanan Firestore dan terisolasi per akun operator yang telah terverifikasi.
              </p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
