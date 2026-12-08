'use client';

import { AlertTriangle, RotateCcw } from 'lucide-react';
import { useEffect } from 'react';
import { captureClientException, initSentryClient } from '@/lib/error-tracking';

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    initSentryClient();
    captureClientException(error, {
      boundary: 'next_global_error',
      digest: error.digest,
    });
  }, [error]);

  return (
    <html lang="en">
      <body className="min-h-screen bg-[#f4f1ec] text-[#140e0b] flex items-center justify-center p-4">
        <div className="max-w-md w-full bg-white border border-[#dfd9cf] rounded-2xl p-6 space-y-4">
          <div className="flex items-center gap-2.5">
            <AlertTriangle className="w-5 h-5 text-[#c2410c]" />
            <h1 className="font-display text-lg font-bold">Application Error</h1>
          </div>
          <p className="text-xs text-[#5d534b] leading-relaxed">
            An unexpected exception occurred while rendering FrameLedger. The error has been reported.
          </p>
          <button
            type="button"
            onClick={() => reset()}
            className="min-h-[44px] inline-flex items-center justify-center gap-2 px-5 py-2.5 text-xs font-semibold text-white bg-[#140b07] hover:bg-[#2b1409] rounded-xl"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Reload FrameLedger</span>
          </button>
        </div>
      </body>
    </html>
  );
}
