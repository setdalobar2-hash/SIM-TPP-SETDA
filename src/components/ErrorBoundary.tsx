import React from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: unknown): ErrorBoundaryState {
    const rawMsg = error instanceof Error ? error.message : String(error);
    return { hasError: true, message: rawMsg };
  }

  componentDidCatch(error: unknown, info: React.ErrorInfo): void {
    console.error('Application ErrorBoundary caught:', error, info);
  }

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    let displayDetail = this.state.message;
    try {
      const parsed = JSON.parse(this.state.message) as {
        error?: string;
        operationType?: string;
        path?: string;
      };
      if (parsed && parsed.error) {
        displayDetail = `${parsed.error}${parsed.path ? ` (${parsed.operationType}: ${parsed.path})` : ''}`;
      }
    } catch {
      // plain text message
    }

    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 p-6">
        <div className="max-w-lg w-full rounded-xl border border-rose-200 bg-white p-6 space-y-4 shadow-sm">
          <div className="flex items-start gap-3">
            <AlertTriangle className="h-5 w-5 text-rose-700 shrink-0 mt-0.5" />
            <div>
              <h1 className="text-base font-bold text-slate-900">
                Terjadi Gangguan Sinkronisasi Data
              </h1>
              <p className="mt-1 text-xs text-slate-600 leading-relaxed">
                Aplikasi menangkap kesalahan saat memproses permintaan database. Silakan muat ulang halaman atau masuk kembali.
              </p>
            </div>
          </div>

          {displayDetail && (
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs font-mono text-slate-700 break-words">
              {displayDetail}
            </div>
          )}

          <button
            type="button"
            onClick={() => window.location.reload()}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-sky-700 text-xs font-semibold text-white hover:bg-sky-800 transition-colors"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            <span>Muat Ulang Aplikasi</span>
          </button>
        </div>
      </div>
    );
  }
}
