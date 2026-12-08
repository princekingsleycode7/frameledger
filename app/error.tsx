'use client';

import { AlertTriangle, RotateCcw } from 'lucide-react';
import { useEffect } from 'react';
import { captureClientException } from '@/lib/error-tracking';

export default function AppRouteError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    captureClientException(error, {
      boundary: 'next_app_error',
      digest: error.digest,
    });
  }, [error]);

  return (
    <div className="min-h-screen bg-[#f4f1ec] flex items-center justify-center p-4">
      <div className="max-w-md w-full bg-white border border-[#dfd9cf] rounded-2xl p-6 space-y-4">
        <div className="flex items-center gap-2.5 text-[#140e0b]">
          <AlertTriangle className="w-5 h-5 text-[#c2410c]" />
          <h1 className="font-display text-lg font-bold">Unable to load view</h1>
        </div>
        <p className="text-xs text-[#5d534b] leading-relaxed">
          FrameLedger encountered an unexpected client error. Retry below to restore your workspace.
        </p>
        <button
          type="button"
          onClick={() => reset()}
          className="min-h-[44px] inline-flex items-center justify-center gap-2 px-5 py-2.5 text-xs font-semibold text-white bg-[#c2410c] hover:bg-[#9a3412] rounded-xl"
        >
          <RotateCcw className="w-3.5 h-3.5" />
          <span>Retry</span>
        </button>
      </div>
    </div>
  );
}
