import React from 'react';
import { AlertCircle, RefreshCw } from 'lucide-react';

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<{ children: React.ReactNode }, State> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): State {
    let display = error.message || 'An unexpected error occurred.';
    try {
      const parsed = JSON.parse(display) as { error?: string };
      if (parsed && typeof parsed.error === 'string') {
        display = parsed.error;
      }
    } catch {
      // keep raw message
    }
    if (/missing or insufficient permissions|permission[-_\s]?denied/i.test(display)) {
      display = 'Permission needed — please refresh your sign-in session and try again.';
    }
    if (display.length > 220) {
      display = `${display.slice(0, 217)}...`;
    }
    return { hasError: true, message: display };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen flex items-center justify-center p-6 bg-[#f8fafd] dark:bg-[#111318] text-[#1f1f1f] dark:text-[#e3e3e3]">
          <div className="w-full max-w-md rounded-3xl bg-white dark:bg-[#1c1f26] border border-slate-200 dark:border-slate-800 p-8 text-center overflow-hidden">
            <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-2xl bg-red-50 dark:bg-red-950/40 text-red-600 dark:text-red-400">
              <AlertCircle className="h-6 w-6" />
            </div>
            <h1 className="text-xl font-semibold">Something interrupted this view</h1>
            <p className="mt-2 text-sm text-slate-600 dark:text-slate-400 break-words overflow-hidden">{this.state.message}</p>
            <button
              onClick={() => window.location.reload()}
              className="mt-6 inline-flex items-center gap-2 rounded-full bg-[var(--accent)] px-6 py-2.5 text-sm font-medium text-[var(--accent-fg)] hover:bg-[var(--accent-hover)] transition-colors"
            >
              <RefreshCw className="h-4 w-4" />
              Reload App
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
