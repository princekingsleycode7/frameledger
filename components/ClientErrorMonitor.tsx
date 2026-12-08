'use client';

import { AlertTriangle, RotateCcw } from 'lucide-react';
import React, { useEffect } from 'react';
import {
  captureClientException,
  initSentryClient,
} from '@/lib/error-tracking';

interface ErrorBoundaryState {
  hasError: boolean;
}

class ClientErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError(): ErrorBoundaryState {
    return { hasError: true };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo) {
    captureClientException(error, {
      boundary: 'client_root_boundary',
      componentStack: info.componentStack?.slice(0, 600),
    });
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-[#f4f1ec] flex items-center justify-center p-4">
          <div className="max-w-md w-full bg-white border border-[#dfd9cf] rounded-2xl p-6 space-y-4">
            <div className="flex items-center gap-2.5 text-[#140e0b]">
              <AlertTriangle className="w-5 h-5 text-[#c2410c]" />
              <h1 className="font-display text-lg font-bold">Something went wrong</h1>
            </div>
            <p className="text-xs text-[#5d534b] leading-relaxed">
              An unexpected error interrupted this view. The exception has been logged for review.
            </p>
            <button
              type="button"
              onClick={() => this.setState({ hasError: false })}
              className="min-h-[44px] inline-flex items-center justify-center gap-2 px-5 py-2.5 text-xs font-semibold text-white bg-[#140b07] hover:bg-[#2b1409] rounded-xl"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Try again</span>
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}

export function ClientErrorMonitor({ children }: { children: React.ReactNode }) {
  useEffect(() => {
    initSentryClient();

    const onError = (event: ErrorEvent) => {
      captureClientException(event.error ?? event.message, {
        source: 'window.onerror',
        filename: event.filename,
        lineno: event.lineno,
      });
    };

    const onUnhandledRejection = (event: PromiseRejectionEvent) => {
      captureClientException(event.reason, {
        source: 'window.unhandledrejection',
      });
    };

    window.addEventListener('error', onError);
    window.addEventListener('unhandledrejection', onUnhandledRejection);
    return () => {
      window.removeEventListener('error', onError);
      window.removeEventListener('unhandledrejection', onUnhandledRejection);
    };
  }, []);

  return <ClientErrorBoundary>{children}</ClientErrorBoundary>;
}
