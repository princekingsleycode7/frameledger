'use client';

import {
  AlertTriangle,
  CheckCircle2,
  Circle,
  Cpu,
  Film,
  Loader2,
  XCircle,
} from 'lucide-react';
import { getPrivateFileUrl } from '@/lib/client-api';
import type { Job, JobPipelineStep, JobPreviewFrame } from '@/lib/types';
import { JobStatusLabel } from './StatusIndicators';

interface UnderTheHoodPipelineCardProps {
  projectId: string;
  job: Job;
}

function buildFallbackSteps(job: Job): JobPipelineStep[] {
  const pct = job.progressPct;
  const failed = job.status === 'failed';
  return [
    {
      id: 'storage',
      label: 'Private Source Verification',
      status: pct >= 12 ? 'completed' : 'running',
    },
    {
      id: 'ffprobe',
      label: 'FFprobe Stream Inspection',
      status: pct >= 24 ? 'completed' : pct >= 15 ? (failed ? 'failed' : 'running') : 'pending',
    },
    {
      id: 'scan',
      label: 'FFmpeg Dense Scan & Deduplication',
      status: pct >= 42 ? 'completed' : pct >= 28 ? (failed ? 'failed' : 'running') : 'pending',
    },
    {
      id: 'tag_peg',
      label: 'AI Shot Tagging & FFmpeg Pegging',
      status: pct >= 72 ? 'completed' : pct >= 45 ? (failed ? 'failed' : 'running') : 'pending',
    },
    {
      id: 'ai',
      label: 'Storyboard & Continuity Synthesis',
      status: pct >= 92 ? 'completed' : pct >= 76 ? (failed ? 'failed' : 'running') : 'pending',
      detail: job.status === 'running' && pct >= 76 ? job.stageLabel : undefined,
    },
    {
      id: 'finalize',
      label: 'Validation & Credit Settlement',
      status: job.status === 'completed' ? 'completed' : failed && pct >= 94 ? 'failed' : 'pending',
    },
  ];
}

export function UnderTheHoodPipelineCard({ projectId, job }: UnderTheHoodPipelineCardProps) {
  const steps =
    job.pipelineSteps && job.pipelineSteps.length > 0 ? job.pipelineSteps : buildFallbackSteps(job);

  const previewFrames: JobPreviewFrame[] =
    job.previewFrames && job.previewFrames.length > 0
      ? job.previewFrames
      : (job.previewFrameKeys ?? []).map((key, idx) => ({
          fileKey: key,
          timestampSec: idx,
          tag: `Keyframe #${idx + 1}`,
        }));

  const isRunning = job.status === 'queued' || job.status === 'running';

  return (
    <div
      data-testid="under-the-hood-pipeline"
      className="bg-slate-950 text-slate-100 border border-slate-800 rounded-lg p-4 sm:p-5 space-y-4"
    >
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-3">
        <div className="flex items-center gap-2">
          <Cpu className="w-4 h-4 text-amber-400 shrink-0" />
          <div>
            <h3 className="font-display text-sm font-semibold text-white">
              Under-the-Hood Pipeline Trace
            </h3>
            <p className="text-[11px] text-slate-400">
              Active model: <span className="font-mono text-slate-200">{job.model}</span>
            </p>
          </div>
        </div>
        <div className="flex items-center gap-3">
          <span className="font-mono text-xs font-semibold text-amber-300 tabular-nums">
            {job.progressPct}%
          </span>
          <JobStatusLabel status={job.status} />
        </div>
      </div>

      {/* Progress Bar */}
      <div className="space-y-1.5">
        <div className="text-xs text-slate-200 font-medium flex items-center gap-2">
          {isRunning && <Loader2 className="w-3.5 h-3.5 text-amber-400 animate-spin shrink-0" />}
          <span className="truncate">{job.stageLabel}</span>
        </div>
        <div className="h-1.5 w-full bg-slate-800 rounded-full overflow-hidden">
          <div
            className={`h-full transition-all duration-300 ${
              job.status === 'failed'
                ? 'bg-red-500'
                : job.status === 'completed'
                  ? 'bg-emerald-500'
                  : 'bg-amber-400'
            }`}
            style={{ width: `${Math.max(4, Math.min(100, job.progressPct))}%` }}
          />
        </div>
      </div>

      {/* Live 6-Stage Pipeline Stepper */}
      <ol className="space-y-2">
        {steps.map((step, index) => (
          <li
            key={step.id}
            className="flex items-start gap-2.5 text-xs bg-slate-900/70 border border-slate-800/80 rounded-md px-3 py-2"
          >
            <div className="mt-0.5 shrink-0">
              {step.status === 'completed' ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-400" />
              ) : step.status === 'running' ? (
                <Loader2 className="w-4 h-4 text-amber-400 animate-spin" />
              ) : step.status === 'failed' ? (
                <XCircle className="w-4 h-4 text-red-400" />
              ) : (
                <Circle className="w-4 h-4 text-slate-600" />
              )}
            </div>
            <div className="min-w-0 flex-1 space-y-0.5">
              <div className="flex items-center justify-between gap-2">
                <span
                  className={
                    step.status === 'completed'
                      ? 'font-medium text-slate-100'
                      : step.status === 'running'
                        ? 'font-semibold text-amber-300'
                        : step.status === 'failed'
                          ? 'font-semibold text-red-300'
                          : 'text-slate-500'
                  }
                >
                  {index + 1}. {step.label}
                </span>
                <span className="font-mono text-[10px] uppercase tracking-wider text-slate-500 shrink-0">
                  {step.status}
                </span>
              </div>
              {step.detail && (
                <p className="text-[11px] text-slate-400 break-words leading-relaxed">
                  {step.detail}
                </p>
              )}
            </div>
          </li>
        ))}
      </ol>

      {/* Live AI-Tagged & FFmpeg-Pegged Keyframes */}
      {previewFrames.length > 0 && (
        <div className="space-y-2 pt-2 border-t border-slate-800">
          <div className="flex items-center justify-between text-[11px] text-slate-300">
            <span className="inline-flex items-center gap-1.5 font-medium">
              <Film className="w-3.5 h-3.5 text-amber-400" />
              <span>AI-Tagged &amp; FFmpeg-Pegged Keyframes ({previewFrames.length})</span>
            </span>
            <span className="text-slate-400">Duplicates filtered</span>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
            {previewFrames.map((frame, idx) => (
              <div
                key={frame.fileKey}
                className="rounded overflow-hidden border border-slate-700 bg-slate-900 flex flex-col"
              >
                <div className="relative aspect-video bg-slate-950">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={getPrivateFileUrl(projectId, frame.fileKey)}
                    alt={`${frame.tag} at ${frame.timestampSec.toFixed(1)}s`}
                    className="w-full h-full object-cover"
                  />
                  <span className="absolute bottom-1 right-1 px-1.5 py-0.5 bg-slate-950/85 text-[10px] font-mono text-amber-300 rounded tabular-nums">
                    {frame.timestampSec.toFixed(1)}s
                  </span>
                </div>
                <div className="px-2 py-1 text-[10px] text-slate-200 font-medium truncate">
                  #{idx + 1} · {frame.tag}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Clean Human-Readable Error & Auto-Refund Confirmation */}
      {job.status === 'failed' && job.errorMessage && (
        <div className="p-3 bg-red-950/60 border border-red-800/80 rounded-md space-y-1 text-xs text-red-200">
          <div className="flex items-center gap-1.5 font-semibold text-red-100">
            <AlertTriangle className="w-4 h-4 text-red-400 shrink-0" />
            <span>Analysis did not complete — {job.estimatedCredits} credits refunded</span>
          </div>
          <p className="text-[11px] text-red-200/90 leading-relaxed">{job.errorMessage}</p>
        </div>
      )}
    </div>
  );
}
