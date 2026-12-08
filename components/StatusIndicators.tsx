'use client';

import { AlertTriangle, CheckCircle2, Clock, Eye, Sparkles, UserCheck, XCircle } from 'lucide-react';
import type { ApprovalState, JobStatus, ProjectStatus, ProvenanceTag } from '@/lib/types';
import { formatProjectStatus, formatProvenance } from '@/lib/client-api';

export function ProjectStatusLabel({ status }: { status: ProjectStatus }) {
  const color =
    status === 'completed' || status === 'ready_to_export'
      ? 'text-emerald-700'
      : status === 'failed'
        ? 'text-red-700'
        : status === 'queued' || status === 'processing' || status === 'uploading'
          ? 'text-[#c2410c]'
          : 'text-[#5d534b]';

  return <span className={`text-xs font-medium ${color}`}>{formatProjectStatus(status)}</span>;
}

export function ProvenanceIndicator({ tag }: { tag: ProvenanceTag }) {
  const Icon = tag === 'observed' ? Eye : tag === 'inferred' ? Sparkles : UserCheck;
  const style =
    tag === 'observed'
      ? 'text-emerald-800'
      : tag === 'inferred'
        ? 'text-[#c2410c]'
        : 'text-[#140e0b]';

  return (
    <span className={`inline-flex items-center gap-1 text-[11px] font-medium whitespace-nowrap ${style}`}>
      <Icon className="w-3 h-3 shrink-0" aria-hidden="true" />
      <span>{formatProvenance(tag)}</span>
    </span>
  );
}

export function ApprovalIndicator({ state }: { state: ApprovalState }) {
  const Icon = state === 'approved' ? CheckCircle2 : state === 'rejected' ? XCircle : Clock;
  const style =
    state === 'approved'
      ? 'bg-emerald-950/85 text-emerald-100 border-emerald-700/70'
      : state === 'rejected'
        ? 'bg-red-950/85 text-red-100 border-red-700/70'
        : 'bg-[#140b07]/85 text-[#f4f1ec] border-white/15';

  const label = state === 'approved' ? 'Approved' : state === 'rejected' ? 'Rejected' : 'Draft';

  return (
    <span
      className={`inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-[11px] font-medium whitespace-nowrap backdrop-blur-xs ${style}`}
    >
      <Icon className="w-3 h-3 shrink-0" aria-hidden="true" />
      <span>{label}</span>
    </span>
  );
}

export function JobStatusLabel({ status }: { status: JobStatus }) {
  const Icon = status === 'completed' ? CheckCircle2 : status === 'failed' ? AlertTriangle : Clock;
  const style =
    status === 'completed'
      ? 'text-emerald-700'
      : status === 'failed'
        ? 'text-red-700'
        : 'text-[#c2410c]';
  const text =
    status === 'completed'
      ? 'Completed'
      : status === 'failed'
        ? 'Failed (Refunded)'
        : status === 'running'
          ? 'Processing'
          : 'Queued';

  return (
    <span className={`inline-flex items-center gap-1 text-xs font-medium whitespace-nowrap ${style}`}>
      <Icon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
      <span>{text}</span>
    </span>
  );
}
