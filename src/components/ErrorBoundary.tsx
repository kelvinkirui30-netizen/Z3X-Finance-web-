import React from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';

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

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      message: error.message || 'An unexpected application error occurred.',
    };
  }

  override render() {
    if (this.state.hasError) {
      let parsedJson: Record<string, unknown> | null = null;
      try {
        parsedJson = JSON.parse(this.state.message) as Record<string, unknown>;
      } catch {
        parsedJson = null;
      }

      return (
        <div className="min-h-screen bg-[#0B0F17] text-slate-100 flex items-center justify-center p-6">
          <div className="max-w-xl w-full bg-[#111827] border border-red-900/60 rounded-xl p-6 space-y-4">
            <div className="flex items-center gap-3 text-red-400">
              <AlertTriangle className="w-5 h-5 shrink-0" />
              <h2 className="text-lg font-semibold text-slate-100">
                Application Error
              </h2>
            </div>
            <p className="text-sm text-slate-300 leading-relaxed">
              {parsedJson
                ? `Firestore operation (${String(parsedJson.operationType || 'unknown')}) on ${String(parsedJson.path || 'unknown path')} was rejected: ${String(parsedJson.error || '')}`
                : this.state.message}
            </p>
            {parsedJson && (
              <pre className="text-xs font-mono bg-[#0B0F17] border border-slate-800 rounded-lg p-3 overflow-x-auto text-slate-400">
                {JSON.stringify(parsedJson, null, 2)}
              </pre>
            )}
            <button
              type="button"
              onClick={() => {
                this.setState({ hasError: false, message: '' });
                window.location.reload();
              }}
              className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white transition-colors min-h-[42px]"
            >
              <RotateCcw className="w-4 h-4" />
              Reload Portal
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
