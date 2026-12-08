'use client';

import { CheckCircle2, Circle, Loader2, XCircle } from 'lucide-react';
import { motion, useReducedMotion } from 'motion/react';
import { useEffect, useState } from 'react';

export interface ValidationTraceStep {
  label: string;
  status: 'pending' | 'running' | 'completed' | 'failed';
  detail?: string;
}

interface MediaValidationDotScreenProps {
  title?: string;
  subtitle?: string;
  progressPct?: number;
  transferLabel?: string;
  steps?: ValidationTraceStep[];
}

const COLS = 18;
const ROWS = 8;
const TOTAL_DOTS = COLS * ROWS;

interface DotGridFrame {
  focusX: number;
  focusY: number;
  sparks: number[];
}

const INITIAL_FRAME: DotGridFrame = {
  focusX: 5,
  focusY: 3,
  sparks: [18, 41, 67, 94, 118],
};

function computeNextFrame(prev: DotGridFrame): DotGridFrame {
  const jump = Math.random() < 0.22;
  const nextX = jump
    ? Math.floor(Math.random() * COLS)
    : Math.max(0, Math.min(COLS - 1, prev.focusX + Math.floor(Math.random() * 5) - 2));
  const nextY = jump
    ? Math.floor(Math.random() * ROWS)
    : Math.max(0, Math.min(ROWS - 1, prev.focusY + Math.floor(Math.random() * 3) - 1));

  const sparks: number[] = [];
  for (let i = 0; i < 8; i++) {
    sparks.push(Math.floor(Math.random() * TOTAL_DOTS));
  }

  return { focusX: nextX, focusY: nextY, sparks };
}

export function MediaValidationDotScreen({
  title = 'Validating Media Stream',
  subtitle = 'Inspecting container format, resolution, frame rate, and audio track with FFprobe...',
  progressPct,
  transferLabel,
  steps,
}: MediaValidationDotScreenProps) {
  const prefersReducedMotion = useReducedMotion();
  const [frame, setFrame] = useState<DotGridFrame>(INITIAL_FRAME);

  useEffect(() => {
    if (prefersReducedMotion) return;
    const timer = setInterval(() => {
      setFrame((prev) => computeNextFrame(prev));
    }, 140);
    return () => clearInterval(timer);
  }, [prefersReducedMotion]);

  return (
    <div
      role="status"
      aria-live="polite"
      data-testid="media-validation-dot-screen"
      className="relative w-full rounded-lg bg-slate-950 border border-slate-800 overflow-hidden flex flex-col justify-between p-5 sm:p-6 select-none space-y-5"
    >
      {/* Animated Dot-Matrix Screen */}
      <div className="flex flex-col items-center justify-center pt-2">
        <div
          aria-hidden="true"
          className="grid w-full max-w-[440px] gap-2 sm:gap-2.5"
          style={{ gridTemplateColumns: `repeat(${COLS}, minmax(0, 1fr))` }}
        >
          {Array.from({ length: TOTAL_DOTS }, (_, idx) => {
            const col = idx % COLS;
            const row = Math.floor(idx / COLS);
            const dist = Math.hypot(col - frame.focusX, row - frame.focusY);
            const isCore = dist <= 1.2;
            const isHalo = dist > 1.2 && dist <= 2.6;
            const isSpark = frame.sparks.includes(idx);

            let opacity = 0.14;
            let scale = 1;
            let colorClass = 'bg-slate-400';

            if (isCore) {
              opacity = 0.98;
              scale = 1.35;
              colorClass = 'bg-amber-400 shadow-[0_0_8px_rgba(251,191,36,0.55)]';
            } else if (isHalo) {
              opacity = 0.52;
              scale = 1.15;
              colorClass = 'bg-amber-300';
            } else if (isSpark) {
              opacity = 0.72;
              scale = 1.2;
              colorClass = 'bg-amber-200';
            }

            return (
              <div key={idx} className="flex items-center justify-center">
                <motion.span
                  animate={prefersReducedMotion ? undefined : { opacity, scale }}
                  transition={{ duration: 0.16, ease: 'easeOut' }}
                  style={prefersReducedMotion ? { opacity: isCore ? 0.85 : 0.2 } : undefined}
                  className={`block w-1.5 h-1.5 sm:w-2 sm:h-2 rounded-full ${colorClass}`}
                />
              </div>
            );
          })}
        </div>

        {/* Clear User Reassurance Copy */}
        <div className="mt-5 text-center space-y-1 max-w-md">
          <div className="font-display text-sm font-semibold text-white tracking-tight">
            {title}
          </div>
          <p className="text-[11px] sm:text-xs text-slate-300 leading-relaxed">{subtitle}</p>
        </div>
      </div>

      {/* Live Chunk Transfer Progress & Validation Steps */}
      {(progressPct !== undefined || (steps && steps.length > 0)) && (
        <div className="bg-slate-900/90 border border-slate-800 rounded-md p-3.5 space-y-3">
          {progressPct !== undefined && (
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-[11px]">
                <span className="text-slate-300 font-medium truncate">
                  {transferLabel || 'Processing stream...'}
                </span>
                <span className="font-mono font-semibold text-amber-300 tabular-nums shrink-0">
                  {Math.round(progressPct)}%
                </span>
              </div>
              <div className="h-1.5 w-full bg-slate-800 rounded-full overflow-hidden">
                <div
                  className="h-full bg-amber-400 transition-all duration-300"
                  style={{ width: `${Math.max(4, Math.min(100, progressPct))}%` }}
                />
              </div>
            </div>
          )}

          {steps && steps.length > 0 && (
            <ul className="space-y-1.5">
              {steps.map((step, i) => (
                <li key={i} className="flex items-start gap-2 text-[11px]">
                  {step.status === 'completed' ? (
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0 mt-0.5" />
                  ) : step.status === 'running' ? (
                    <Loader2 className="w-3.5 h-3.5 text-amber-400 animate-spin shrink-0 mt-0.5" />
                  ) : step.status === 'failed' ? (
                    <XCircle className="w-3.5 h-3.5 text-red-400 shrink-0 mt-0.5" />
                  ) : (
                    <Circle className="w-3.5 h-3.5 text-slate-600 shrink-0 mt-0.5" />
                  )}
                  <div className="min-w-0 flex-1">
                    <span
                      className={
                        step.status === 'completed'
                          ? 'text-slate-200 font-medium'
                          : step.status === 'running'
                            ? 'text-amber-300 font-semibold'
                            : step.status === 'failed'
                              ? 'text-red-300 font-semibold'
                              : 'text-slate-500'
                      }
                    >
                      {step.label}
                    </span>
                    {step.detail && (
                      <span className="text-slate-400 ml-1.5">— {step.detail}</span>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
