'use client';

import {
  Bot,
  Clapperboard,
  Film,
  Image as ImageIcon,
  Layers,
  Loader2,
  PackageCheck,
  PanelRightClose,
  PanelRightOpen,
  Send,
  Upload,
  Video,
  X,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { apiFetch, authHeaders, getPrivateFileUrl } from '@/lib/client-api';
import { computeChunkCount, validateVideoFileCandidate } from '@/lib/media-validation';
import {
  calculateOperationCredits,
  getPlanById,
  UPLOAD_LIMITS,
  type AnalysisProfile,
  type ImageModelId,
} from '@/lib/pricing';
import type { Job, Project, QuotaSnapshot, Shot, SubscriptionPlanId } from '@/lib/types';
import { ContinuityProfilesTab } from './ContinuityProfilesTab';
import { ExportPackageTab } from './ExportPackageTab';
import { ImageStudioTab } from './ImageStudioTab';
import { MediaValidationDotScreen, type ValidationTraceStep } from './MediaValidationDotScreen';
import { JobStatusLabel, ProjectStatusLabel } from './StatusIndicators';
import { StoryboardTab } from './StoryboardTab';
import { UnderTheHoodPipelineCard } from './UnderTheHoodPipelineCard';

export type WorkspaceTab = 'source' | 'storyboard' | 'continuity' | 'images' | 'export';

interface ProjectWorkspaceViewProps {
  project: Project;
  jobs: Job[];
  userPlanId: SubscriptionPlanId;
  quota?: QuotaSnapshot | null;
  activeTab: WorkspaceTab;
  onChangeTab: (tab: WorkspaceTab) => void;
  onRefreshProject: () => Promise<void>;
  onRefreshCredits: () => Promise<void>;
  onOpenCredits?: () => void;
}

interface AssistantMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  proposedAction?: {
    type: 'update_shot_prompt' | 'none';
    shotId?: string;
    shotTitle?: string;
    proposedPrompt?: string;
    rationale?: string;
  };
}

export function ProjectWorkspaceView({
  project,
  jobs,
  userPlanId,
  quota,
  activeTab,
  onChangeTab,
  onRefreshProject,
  onRefreshCredits,
  onOpenCredits,
}: ProjectWorkspaceViewProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [selectedShotId, setSelectedShotId] = useState<string | null>(
    project.shots[0]?.id ?? null
  );
  const [imageTarget, setImageTarget] = useState<{
    targetType: 'shot' | 'character' | 'location' | 'prop';
    targetId: string;
  } | null>(null);

  const [uploading, setUploading] = useState(false);
  const [uploadStageNote, setUploadStageNote] = useState<string>(
    'Transferring video privately and inspecting stream metadata with FFprobe...'
  );
  const [uploadProgressPct, setUploadProgressPct] = useState<number>(0);
  const [uploadTransferLabel, setUploadTransferLabel] = useState<string>('');
  const [uploadSteps, setUploadSteps] = useState<ValidationTraceStep[]>([]);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [analysisProfile, setAnalysisProfile] = useState<AnalysisProfile>('standard');
  const [startingAnalysis, setStartingAnalysis] = useState(false);
  const [analysisError, setAnalysisError] = useState<string | null>(null);

  // Assistant sidebar / mobile bottom sheet state
  const [assistantOpen, setAssistantOpen] = useState(false);
  const [assistantInput, setAssistantInput] = useState('');
  const [assistantLoading, setAssistantLoading] = useState(false);
  const [messages, setMessages] = useState<AssistantMessage[]>([
    {
      id: 'welcome',
      role: 'assistant',
      text: 'Project Guide ready. Ask about shot pacing, continuity gaps, or prompt improvements for any selected shot.',
    },
  ]);

  const plan = getPlanById(quota?.planId ?? userPlanId);
  const allowDetailedAudio = quota ? quota.allowDetailedAudio : plan.allowDetailedAudio;
  const effectiveProfile: AnalysisProfile = allowDetailedAudio ? analysisProfile : 'standard';
  const dailyExhausted =
    quota !== null &&
    quota !== undefined &&
    quota.dailyLimit !== null &&
    (quota.remainingToday ?? 0) <= 0;
  const durationExceeded =
    Boolean(project.sourceMedia) && (project.sourceMedia?.durationSec ?? 0) > plan.maxDurationSec;

  const activeAnalysisJob = jobs.find(
    (j) =>
      j.projectId === project.id &&
      j.type === 'video_analysis' &&
      (j.status === 'queued' || j.status === 'running')
  );

  const latestAnalysisJob = jobs.find(
    (j) => j.projectId === project.id && j.type === 'video_analysis'
  );

  useEffect(() => {
    if (!activeAnalysisJob) return;
    const timer = setInterval(() => {
      void onRefreshProject();
      void onRefreshCredits();
    }, 1800);
    return () => clearInterval(timer);
  }, [activeAnalysisJob, onRefreshProject, onRefreshCredits]);

  const handlePatchProject = async (payload: Record<string, unknown>) => {
    await apiFetch(`/api/projects/${encodeURIComponent(project.id)}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
    await onRefreshProject();
  };

  const readResponseError = async (res: Response, fallback: string): Promise<string> => {
    const contentType = res.headers.get('content-type') || '';
    if (contentType.includes('application/json')) {
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (data.error) return data.error;
    } else {
      const rawText = await res.text().catch(() => '');
      if (res.status === 413) {
        return 'Server rejected request payload size (413). Retrying with chunked transfer should prevent this.';
      }
      if (rawText && rawText.length < 180 && !rawText.trim().startsWith('<')) {
        return rawText.trim();
      }
    }
    return `${fallback} (HTTP ${res.status})`;
  };

  const handleFileUpload = async (file: File) => {
    setUploadError(null);

    const preflight = validateVideoFileCandidate({
      fileName: file.name,
      mimeType: file.type,
      sizeBytes: file.size,
      maxUploadMb: plan.maxUploadMb,
    });
    if (!preflight.valid) {
      setUploadError(preflight.error || 'Unsupported or oversized video file.');
      return;
    }

    const totalMb = (file.size / (1024 * 1024)).toFixed(2);
    const totalChunks = computeChunkCount(file.size, UPLOAD_LIMITS.chunkSizeBytes);

    setUploading(true);
    setUploadProgressPct(6);
    setUploadTransferLabel(`Initializing private upload (${totalMb} MB)...`);
    setUploadStageNote(
      `Transferring "${file.name}" in ${totalChunks} resilient 2 MB chunks before FFprobe inspection...`
    );
    setUploadSteps([
      {
        label: '1. Container & Plan Limit Check',
        status: 'completed',
        detail: `${preflight.ext.toUpperCase()} · ${totalMb} MB (within ${plan.maxUploadMb} MB limit)`,
      },
      {
        label: '2. Chunked Private Storage Transfer',
        status: 'running',
        detail: `Preparing ${totalChunks} chunk${totalChunks > 1 ? 's' : ''}...`,
      },
      {
        label: '3. FFprobe Codec & Duration Inspection',
        status: 'pending',
      },
    ]);

    try {
      const initData = await apiFetch<{
        uploadId: string;
        chunkSizeBytes: number;
        totalChunks: number;
        resolvedMimeType: string;
      }>(`/api/projects/${encodeURIComponent(project.id)}/upload`, {
        method: 'POST',
        body: JSON.stringify({
          action: 'init_chunked',
          fileName: file.name,
          mimeType: file.type || preflight.resolvedMimeType,
          sizeBytes: file.size,
          totalChunks,
        }),
      });

      const chunkSize = initData.chunkSizeBytes || UPLOAD_LIMITS.chunkSizeBytes;
      for (let i = 0; i < initData.totalChunks; i++) {
        const start = i * chunkSize;
        const end = Math.min(file.size, start + chunkSize);
        const slice = file.slice(start, end);
        const transferredMb = (end / (1024 * 1024)).toFixed(2);

        const pct = Math.round(10 + ((i + 0.5) / initData.totalChunks) * 74);
        setUploadProgressPct(pct);
        setUploadTransferLabel(
          `Chunk ${i + 1} of ${initData.totalChunks} · ${transferredMb} / ${totalMb} MB`
        );
        setUploadSteps([
          {
            label: '1. Container & Plan Limit Check',
            status: 'completed',
            detail: `${preflight.ext.toUpperCase()} · ${totalMb} MB`,
          },
          {
            label: '2. Chunked Private Storage Transfer',
            status: 'running',
            detail: `Uploading chunk ${i + 1}/${initData.totalChunks} (${transferredMb} / ${totalMb} MB)`,
          },
          {
            label: '3. FFprobe Codec & Duration Inspection',
            status: 'pending',
          },
        ]);

        const chunkRes = await fetch(`/api/projects/${encodeURIComponent(project.id)}/upload`, {
          method: 'POST',
          credentials: 'include',
          headers: authHeaders({
            'Content-Type': 'application/octet-stream',
            'x-upload-id': initData.uploadId,
            'x-chunk-index': String(i),
            'x-total-chunks': String(initData.totalChunks),
          }),
          body: slice,
        });

        if (!chunkRes.ok) {
          throw new Error(
            await readResponseError(chunkRes, `Chunk ${i + 1} upload failed`)
          );
        }
      }

      setUploadProgressPct(90);
      setUploadTransferLabel(`Assembling ${totalMb} MB file & running FFprobe...`);
      setUploadStageNote(
        `All ${initData.totalChunks} chunks received. Inspecting resolution, FPS, duration, and audio track with FFprobe...`
      );
      setUploadSteps([
        {
          label: '1. Container & Plan Limit Check',
          status: 'completed',
          detail: `${preflight.ext.toUpperCase()} · ${totalMb} MB`,
        },
        {
          label: '2. Chunked Private Storage Transfer',
          status: 'completed',
          detail: `${initData.totalChunks}/${initData.totalChunks} chunks verified`,
        },
        {
          label: '3. FFprobe Codec & Duration Inspection',
          status: 'running',
          detail: 'Reading video container headers & audio stream...',
        },
      ]);

      const finalizeRes = await fetch(`/api/projects/${encodeURIComponent(project.id)}/upload`, {
        method: 'POST',
        credentials: 'include',
        headers: authHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          action: 'finalize_chunked',
          uploadId: initData.uploadId,
          fileName: file.name,
          mimeType: initData.resolvedMimeType,
          totalChunks: initData.totalChunks,
        }),
      });

      if (!finalizeRes.ok) {
        throw new Error(await readResponseError(finalizeRes, 'Video inspection failed'));
      }

      setUploadProgressPct(100);
      await onRefreshProject();
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'Video upload failed.');
    } finally {
      setUploading(false);
    }
  };

  const handleUseSampleClip = async () => {
    setUploading(true);
    setUploadProgressPct(45);
    setUploadTransferLabel('Loading built-in 12s sample clip...');
    setUploadStageNote(
      'Attaching 12s Nocturne Espresso reference clip and running FFprobe stream inspection...'
    );
    setUploadSteps([
      { label: '1. Reference Clip Selection', status: 'completed', detail: 'nocturne_espresso_sample.mp4' },
      { label: '2. Private Storage Copy', status: 'running', detail: 'Copying into project vault' },
      { label: '3. FFprobe Stream Inspection', status: 'pending' },
    ]);
    setUploadError(null);
    try {
      await apiFetch(`/api/projects/${encodeURIComponent(project.id)}/upload`, {
        method: 'POST',
        body: JSON.stringify({ useSample: true }),
      });
      setUploadProgressPct(100);
      await onRefreshProject();
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'Unable to attach sample clip.');
    } finally {
      setUploading(false);
    }
  };

  const analysisEstimate = project.sourceMedia
    ? calculateOperationCredits({
        operation: 'video_analysis',
        durationSec: project.sourceMedia.durationSec,
        analysisProfile: effectiveProfile,
      })
    : null;

  const handleStartAnalysis = async () => {
    if (!project.sourceMedia) return;
    setStartingAnalysis(true);
    setAnalysisError(null);
    try {
      await apiFetch(`/api/projects/${encodeURIComponent(project.id)}/analyze`, {
        method: 'POST',
        body: JSON.stringify({
          analysisProfile: effectiveProfile,
          confirmCharge: true,
          idempotencyKey: `ui_analyze_${project.id}_${Date.now()}`,
        }),
      });
      await onRefreshProject();
      await onRefreshCredits();
    } catch (err) {
      setAnalysisError(err instanceof Error ? err.message : 'Unable to start video analysis.');
    } finally {
      setStartingAnalysis(false);
    }
  };

  const handleRegenerateShotPrompt = async (shotId: string, directionNote: string) => {
    await apiFetch(
      `/api/projects/${encodeURIComponent(project.id)}/shots/${encodeURIComponent(shotId)}/regenerate`,
      {
        method: 'POST',
        body: JSON.stringify({
          directionNote,
          confirmCharge: true,
          idempotencyKey: `ui_regen_${shotId}_${Date.now()}`,
        }),
      }
    );
    await onRefreshProject();
    await onRefreshCredits();
  };

  const handleGenerateImage = async (params: {
    targetType: 'shot' | 'character' | 'location' | 'prop';
    targetId: string;
    prompt: string;
    model: ImageModelId;
    aspectRatio: '16:9' | '9:16' | '1:1' | '4:3' | '3:4';
    quality: 'standard' | 'high';
    sourceAssetId?: string;
  }) => {
    await apiFetch(`/api/projects/${encodeURIComponent(project.id)}/images`, {
      method: 'POST',
      body: JSON.stringify({
        ...params,
        confirmCharge: true,
        idempotencyKey: `ui_img_${params.targetId}_${Date.now()}`,
      }),
    });
    await onRefreshProject();
    await onRefreshCredits();
  };

  const handleAskAssistant = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!assistantInput.trim()) return;
    const promptText = assistantInput.trim();
    setAssistantInput('');
    setMessages((prev) => [
      ...prev,
      { id: `u_${Date.now()}`, role: 'user', text: promptText },
    ]);
    setAssistantLoading(true);
    try {
      const res = await apiFetch<{
        reply: string;
        proposedAction?: AssistantMessage['proposedAction'];
      }>(`/api/projects/${encodeURIComponent(project.id)}/assistant`, {
        method: 'POST',
        body: JSON.stringify({
          message: promptText,
          selectedShotId: selectedShotId ?? undefined,
        }),
      });
      setMessages((prev) => [
        ...prev,
        {
          id: `a_${Date.now()}`,
          role: 'assistant',
          text: res.reply,
          proposedAction: res.proposedAction,
        },
      ]);
    } catch (err) {
      setMessages((prev) => [
        ...prev,
        {
          id: `e_${Date.now()}`,
          role: 'assistant',
          text: err instanceof Error ? err.message : 'Assistant request failed.',
        },
      ]);
    } finally {
      setAssistantLoading(false);
    }
  };

  const jumpVideoTo = (seconds: number) => {
    onChangeTab('source');
    setTimeout(() => {
      if (videoRef.current) {
        videoRef.current.currentTime = seconds;
        void videoRef.current.play().catch(() => undefined);
      }
    }, 100);
  };

  const tabs: {
    id: WorkspaceTab;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    count?: number;
  }[] = [
    { id: 'source', label: 'Source Video', icon: Video },
    { id: 'storyboard', label: 'Storyboard', icon: Clapperboard, count: project.shots.length },
    {
      id: 'continuity',
      label: 'Continuity',
      icon: Layers,
      count: project.characters.length + project.locations.length,
    },
    { id: 'images', label: 'Image Studio', icon: ImageIcon, count: project.assets.length },
    { id: 'export', label: 'Export Package', icon: PackageCheck },
  ];

  const assistantPanelBody = (
    <>
      <div className="px-4 py-3 border-b border-[#e5e3dd] flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Bot className="w-4 h-4 text-amber-700" />
          <span className="font-display text-sm font-semibold text-[#141413]">
            Project Guide
          </span>
        </div>
        <div className="flex items-center gap-2">
          <span className="text-[11px] text-[#5c5a54] hidden sm:inline">Proposes edits for approval</span>
          <button
            type="button"
            aria-label="Close project guide"
            onClick={() => setAssistantOpen(false)}
            className="lg:hidden min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-md text-[#5c5a54] hover:text-[#141413]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      <div className="flex-1 p-4 overflow-y-auto space-y-3 text-xs">
        {messages.map((msg) => (
          <div
            key={msg.id}
            className={`p-3 rounded-md space-y-2 ${
              msg.role === 'user'
                ? 'bg-[#141413] text-white ml-6'
                : 'bg-[#faf9f6] border border-[#e5e3dd] text-[#141413] mr-4'
            }`}
          >
            <p className="leading-relaxed whitespace-pre-wrap">{msg.text}</p>
            {msg.proposedAction?.type === 'update_shot_prompt' &&
              msg.proposedAction.shotId &&
              msg.proposedAction.proposedPrompt && (
                <div className="p-2.5 bg-white border border-amber-200 rounded space-y-2 text-[#141413]">
                  <div className="font-semibold text-[11px] text-amber-800">
                    Proposed prompt update ({msg.proposedAction.shotTitle || 'Shot'})
                  </div>
                  <p className="text-[11px] text-[#5c5a54]">
                    {msg.proposedAction.proposedPrompt}
                  </p>
                  <button
                    type="button"
                    onClick={() =>
                      handlePatchProject({
                        action: 'update_shot',
                        shotId: msg.proposedAction!.shotId,
                        patch: { productionPrompt: msg.proposedAction!.proposedPrompt },
                      })
                    }
                    className="min-h-[40px] sm:min-h-[32px] px-3 py-1.5 text-[11px] font-semibold text-white bg-amber-700 hover:bg-amber-800 rounded"
                  >
                    Apply Proposal to Shot
                  </button>
                </div>
              )}
          </div>
        ))}
      </div>

      <form onSubmit={handleAskAssistant} className="p-3 border-t border-[#e5e3dd] flex gap-2 pb-safe">
        <input
          type="text"
          aria-label="Ask project guide"
          value={assistantInput}
          onChange={(e) => setAssistantInput(e.target.value)}
          placeholder="Ask about continuity or shot prompt..."
          className="flex-1 min-h-[44px] sm:min-h-[36px] px-3 py-1.5 text-xs border border-[#e5e3dd] rounded-md focus:outline-none focus:ring-2 focus:ring-amber-700"
        />
        <button
          type="submit"
          disabled={assistantLoading}
          aria-label="Send message to project guide"
          className="min-h-[44px] min-w-[44px] sm:min-h-[36px] sm:min-w-[36px] inline-flex items-center justify-center px-3 bg-[#141413] text-white rounded-md hover:bg-neutral-800 disabled:opacity-50"
        >
          <Send className="w-3.5 h-3.5" />
        </button>
      </form>
    </>
  );

  return (
    <div className="space-y-5">
      {/* Project Header */}
      <div className="bg-white border border-[#dfd9cf] rounded-2xl p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1 min-w-0">
          <div className="flex flex-wrap items-center gap-2 text-xs text-[#5d534b]">
            <ProjectStatusLabel status={project.status} />
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums">{project.aspectRatio}</span>
            <span aria-hidden="true">·</span>
            <span>{project.targetFormat}</span>
            {project.clientOrCampaign && (
              <>
                <span aria-hidden="true">·</span>
                <span>{project.clientOrCampaign}</span>
              </>
            )}
          </div>
          <h1 className="font-display text-lg sm:text-2xl font-bold text-[#140e0b] truncate">
            {project.name}
          </h1>
          <p className="text-xs text-[#5d534b] line-clamp-1">{project.intent}</p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={() => setAssistantOpen((v) => !v)}
            className="min-h-[44px] sm:min-h-[38px] inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-[#140e0b] bg-[#f4f1ec] border border-[#dfd9cf] hover:border-[#b8afa2] rounded-xl whitespace-nowrap shrink-0"
          >
            {assistantOpen ? (
              <PanelRightClose className="w-4 h-4" />
            ) : (
              <PanelRightOpen className="w-4 h-4" />
            )}
            <span>Project Guide</span>
          </button>

          <button
            type="button"
            onClick={() => onChangeTab('export')}
            className="min-h-[44px] sm:min-h-[38px] inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#140b07] hover:bg-[#2b1409] rounded-xl whitespace-nowrap shrink-0"
          >
            <PackageCheck className="w-4 h-4 text-[#fb923c]" />
            <span>Export ZIP</span>
          </button>
        </div>
      </div>

      {/* Workspace Sub-Navigation Tabs */}
      <div className="border-b border-[#dfd9cf] overflow-x-auto no-scrollbar">
        <nav aria-label="Project stages" className="flex items-center gap-1 min-w-max">
          {tabs.map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => onChangeTab(tab.id)}
                className={`min-h-[44px] inline-flex items-center gap-2 px-3.5 sm:px-4 py-2.5 text-xs font-medium border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                  active
                    ? 'border-[#c2410c] text-[#140e0b] font-semibold'
                    : 'border-transparent text-[#5d534b] hover:text-[#140e0b]'
                }`}
              >
                <Icon className={`w-3.5 h-3.5 ${active ? 'text-[#c2410c]' : ''}`} />
                <span>{tab.label}</span>
                {tab.count !== undefined && (
                  <span className="font-mono text-[11px] text-[#5d534b] tabular-nums">
                    ({tab.count})
                  </span>
                )}
              </button>
            );
          })}
        </nav>
      </div>

      {/* Active Job Progress Banner */}
      {activeAnalysisJob && (
        <div className="bg-amber-50/80 border border-amber-200 rounded-lg p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <Loader2 className="w-5 h-5 text-amber-700 animate-spin shrink-0" />
            <div>
              <div className="text-xs font-semibold text-[#141413]">
                Video Analysis Running · {activeAnalysisJob.stageLabel}
              </div>
              <div className="text-[11px] text-[#5c5a54]">
                Processing asynchronously on the server — you can switch tabs or leave and return without losing progress.
              </div>
            </div>
          </div>
          <div className="font-mono text-xs font-semibold text-amber-800 tabular-nums shrink-0">
            {activeAnalysisJob.progressPct}%
          </div>
        </div>
      )}

      {/* Main Content + Optional Contextual Assistant */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className={assistantOpen ? 'lg:col-span-8' : 'lg:col-span-12'}>
          {activeTab === 'source' && (
            <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
              {/* Video Player & Upload Zone */}
              <div className="xl:col-span-7 bg-white border border-[#e5e3dd] rounded-lg p-4 sm:p-5 space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1 border-b border-[#e5e3dd] pb-3">
                  <h2 className="font-display text-base font-semibold text-[#141413]">
                    Reference Video Source
                  </h2>
                  <span className="text-[11px] text-[#5c5a54] font-mono tabular-nums">
                    {plan.name} Tier · Max {plan.maxUploadMb} MB · {Math.round(plan.maxDurationSec / 60)} min ({plan.maxDurationSec}s)
                  </span>
                </div>

                {uploading ? (
                  <MediaValidationDotScreen
                    title="Validating & Inspecting Media"
                    subtitle={uploadStageNote}
                    progressPct={uploadProgressPct}
                    transferLabel={uploadTransferLabel}
                    steps={uploadSteps}
                  />
                ) : project.sourceMedia ? (
                  <div className="space-y-4">
                    <div className="aspect-video bg-[#141413] rounded-md overflow-hidden border border-[#e5e3dd]">
                      <video
                        ref={videoRef}
                        controls
                        preload="metadata"
                        src={getPrivateFileUrl(project.id, project.sourceMedia.fileKey)}
                        className="w-full h-full object-contain"
                      />
                    </div>

                    {/* FFprobe Media Inspection Strip */}
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 bg-[#faf9f6] border border-[#e5e3dd] rounded-md p-3 text-xs">
                      <div>
                        <div className="text-[#5c5a54]">Duration</div>
                        <div className="font-mono font-semibold text-[#141413] tabular-nums">
                          {project.sourceMedia.durationSec.toFixed(1)}s
                        </div>
                      </div>
                      <div>
                        <div className="text-[#5c5a54]">Resolution</div>
                        <div className="font-mono font-semibold text-[#141413] tabular-nums">
                          {project.sourceMedia.width}×{project.sourceMedia.height}
                        </div>
                      </div>
                      <div>
                        <div className="text-[#5c5a54]">Frame Rate</div>
                        <div className="font-mono font-semibold text-[#141413] tabular-nums">
                          {project.sourceMedia.fps} fps
                        </div>
                      </div>
                      <div>
                        <div className="text-[#5c5a54]">Audio Stream</div>
                        <div className="font-semibold text-[#141413]">
                          {project.sourceMedia.hasAudio ? 'Detected' : 'Silent'}
                        </div>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                      <span className="text-xs text-[#5c5a54] truncate max-w-sm">
                        {project.sourceMedia.fileName} ·{' '}
                        <span className="font-mono tabular-nums">
                          {(project.sourceMedia.sizeBytes / (1024 * 1024)).toFixed(2)} MB
                        </span>
                      </span>
                      <button
                        type="button"
                        onClick={() => fileInputRef.current?.click()}
                        disabled={uploading}
                        className="min-h-[44px] sm:min-h-[34px] text-xs font-medium text-[#141413] hover:text-amber-700 underline whitespace-nowrap"
                      >
                        Replace video file
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="border-2 border-dashed border-[#d8d4cb] rounded-lg p-6 sm:p-8 text-center space-y-4 bg-[#faf9f6]">
                    <Film className="w-9 h-9 text-[#5c5a54] mx-auto" />
                    <div className="space-y-1">
                      <h3 className="font-display text-sm font-semibold text-[#141413]">
                        Upload a reference video to begin breakdown
                      </h3>
                      <p className="text-xs text-[#5c5a54] max-w-md mx-auto leading-relaxed">
                        Original video is transferred in resilient 2 MB chunks and stored privately for your account. Accepted formats: MP4, MOV, WebM, M4V, MKV up to{' '}
                        {plan.maxUploadMb} MB.
                      </p>
                    </div>
                    <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-center gap-3">
                      <button
                        type="button"
                        disabled={uploading}
                        onClick={() => fileInputRef.current?.click()}
                        className="min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-[#141413] hover:bg-neutral-800 rounded-md disabled:opacity-60 whitespace-nowrap"
                      >
                        <Upload className="w-4 h-4" />
                        <span>{uploading ? 'Validating Media...' : 'Choose Video File'}</span>
                      </button>

                      <button
                        type="button"
                        disabled={uploading}
                        onClick={handleUseSampleClip}
                        className="min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-medium text-[#141413] bg-white border border-[#e5e3dd] hover:border-[#cbc6bc] rounded-md disabled:opacity-60 whitespace-nowrap"
                      >
                        <Clapperboard className="w-4 h-4 text-amber-700" />
                        <span>Load Sample 12s Reference Clip</span>
                      </button>
                    </div>
                  </div>
                )}

                <input
                  ref={fileInputRef}
                  type="file"
                  accept="video/mp4,video/quicktime,video/webm,video/x-m4v,video/x-matroska,.mp4,.mov,.webm,.m4v,.mkv"
                  aria-label="Upload reference video file"
                  className="hidden"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) void handleFileUpload(file);
                    e.target.value = '';
                  }}
                />

                {uploadError && (
                  <div className="p-3 text-xs text-red-700 bg-red-50 border border-red-200 rounded-md space-y-1.5">
                    <p>{uploadError}</p>
                    {onOpenCredits && (
                      <button
                        type="button"
                        onClick={onOpenCredits}
                        className="font-semibold text-amber-800 underline"
                      >
                        Upgrade via Paystack for longer uploads
                      </button>
                    )}
                  </div>
                )}
              </div>

              {/* Right: Human-in-the-Loop Analysis Launch & Status */}
              <div className="xl:col-span-5 bg-white border border-[#e5e3dd] rounded-lg p-4 sm:p-5 space-y-5">
                <div className="border-b border-[#e5e3dd] pb-3 flex items-start justify-between gap-2">
                  <div>
                    <h2 className="font-display text-base font-semibold text-[#141413]">
                      Video Reverse-Engineering Pipeline
                    </h2>
                    <p className="text-xs text-[#5c5a54] mt-0.5">
                      Extracts scenes, timestamped shots, framing, continuity profiles, and editable prompts.
                    </p>
                  </div>
                  {quota && quota.dailyLimit !== null && (
                    <span className="text-[11px] font-mono text-[#5c5a54] whitespace-nowrap tabular-nums">
                      {quota.remainingToday ?? 0}/{quota.dailyLimit} today
                    </span>
                  )}
                </div>

                {latestAnalysisJob && (
                  <UnderTheHoodPipelineCard projectId={project.id} job={latestAnalysisJob} />
                )}

                {/* Analysis Profile Selector */}
                <div className="space-y-2.5">
                  <div className="text-xs font-semibold text-[#141413]">Analysis Profile</div>
                  <label className="flex items-start gap-3 p-3.5 border border-[#e5e3dd] rounded-md cursor-pointer hover:bg-[#faf9f6] min-h-[52px]">
                    <input
                      type="radio"
                      name="analysisProfile"
                      checked={effectiveProfile === 'standard'}
                      onChange={() => setAnalysisProfile('standard')}
                      className="mt-1 accent-amber-700"
                    />
                    <div className="text-xs space-y-0.5">
                      <div className="font-medium text-[#141413]">Standard Vision & Shot Breakdown</div>
                      <div className="text-[11px] text-[#5c5a54]">
                        12 credits / min · Up to {plan.maxKeyframesPerVideo} keyframes, scene boundaries, shot descriptions, character & location profiles, prompts.
                      </div>
                    </div>
                  </label>

                  <label
                    className={`flex items-start gap-3 p-3.5 border rounded-md min-h-[52px] ${
                      allowDetailedAudio
                        ? 'border-[#e5e3dd] cursor-pointer hover:bg-[#faf9f6]'
                        : 'border-[#e5e3dd] bg-[#faf9f6] opacity-80 cursor-not-allowed'
                    }`}
                  >
                    <input
                      type="radio"
                      name="analysisProfile"
                      disabled={!allowDetailedAudio}
                      checked={effectiveProfile === 'detailed_audio'}
                      onChange={() => allowDetailedAudio && setAnalysisProfile('detailed_audio')}
                      className="mt-1 accent-amber-700"
                    />
                    <div className="text-xs space-y-1 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-medium text-[#141413]">
                          Detailed Vision + Audio Transcription
                        </span>
                        {!allowDetailedAudio && (
                          <span className="text-[10px] font-semibold text-amber-800 uppercase tracking-wide">
                            Pro / Team
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] text-[#5c5a54]">
                        18 credits / min · Includes speech/SFX transcription alongside full visual breakdown.
                      </div>
                      {!allowDetailedAudio && onOpenCredits && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.preventDefault();
                            onOpenCredits();
                          }}
                          className="text-[11px] font-semibold text-amber-800 hover:underline"
                        >
                          Unlock with Pro or Team via Paystack
                        </button>
                      )}
                    </div>
                  </label>
                </div>

                {/* Honest Reconstruction Disclosure */}
                <div className="p-3 bg-[#faf9f6] border border-[#e5e3dd] rounded-md text-[11px] text-[#5c5a54] space-y-1">
                  <div className="font-semibold text-[#141413]">Accuracy & Uncertainty Guarantee</div>
                  <p>
                    Video analysis interprets visible evidence. Hidden backs of subjects, off-camera geometry, and exact lens focal lengths cannot be guaranteed and are marked as <strong className="text-[#141413]">Inferred</strong> for your review.
                  </p>
                </div>

                {/* Cost Estimate & Confirm Button */}
                {analysisEstimate && (
                  <div className="p-3.5 bg-amber-50/70 border border-amber-200 rounded-md flex items-center justify-between text-xs">
                    <div>
                      <div className="font-semibold text-[#141413]">Estimated Cost</div>
                      <div className="text-[11px] text-[#5c5a54]">{analysisEstimate.breakdown}</div>
                    </div>
                    <div className="font-mono text-sm font-bold text-[#141413] tabular-nums">
                      {analysisEstimate.credits} cr
                    </div>
                  </div>
                )}

                {(dailyExhausted || durationExceeded) && (
                  <div className="p-3 bg-amber-50 border border-amber-200 rounded-md text-xs space-y-1.5">
                    <p className="text-[#141413] font-medium">
                      {dailyExhausted
                        ? `Daily Free tier limit reached (${quota?.usedToday}/${quota?.dailyLimit} generations today).`
                        : `Video duration exceeds your ${plan.name} limit (${Math.round(plan.maxDurationSec / 60)} min / ${plan.maxDurationSec}s).`}
                    </p>
                    {onOpenCredits && (
                      <button
                        type="button"
                        onClick={onOpenCredits}
                        className="font-semibold text-amber-800 underline"
                      >
                        Upgrade to Pro or Team via Paystack
                      </button>
                    )}
                  </div>
                )}

                {analysisError && (
                  <div className="p-3 text-xs text-red-700 bg-red-50 border border-red-200 rounded-md space-y-1.5">
                    <p>{analysisError}</p>
                    {onOpenCredits && (
                      <button
                        type="button"
                        onClick={onOpenCredits}
                        className="font-semibold text-amber-800 underline"
                      >
                        View plans & Paystack upgrade
                      </button>
                    )}
                  </div>
                )}

                {!latestAnalysisJob && (
                  <div className="pt-3 border-t border-[#e5e3dd] text-xs text-[#5c5a54]">
                    Pipeline ready — FFmpeg dense scan, AI shot tagging, and keyframe pegging trace will appear here once started.
                  </div>
                )}

                <button
                  type="button"
                  disabled={
                    !project.sourceMedia ||
                    Boolean(activeAnalysisJob) ||
                    startingAnalysis ||
                    dailyExhausted ||
                    durationExceeded
                  }
                  onClick={handleStartAnalysis}
                  className="w-full min-h-[46px] px-4 py-2.5 text-xs font-semibold text-white bg-[#c2410c] hover:bg-[#9a3412] disabled:opacity-50 rounded-xl"
                >
                  {activeAnalysisJob
                    ? `Analysis in Progress (${activeAnalysisJob.progressPct}%)`
                    : dailyExhausted
                      ? 'Daily Free Limit Reached (3/3)'
                      : durationExceeded
                        ? `Exceeds ${Math.round(plan.maxDurationSec / 60)}-Min ${plan.name} Limit`
                        : startingAnalysis
                          ? 'Starting Analysis Job...'
                          : analysisEstimate
                            ? `Confirm & Run Video Breakdown (${analysisEstimate.credits} cr)`
                            : 'Upload Video to Analyze'}
                </button>

                {latestAnalysisJob && (
                  <div className="pt-2 border-t border-[#e5e3dd] flex items-center justify-between text-xs">
                    <span className="text-[#5c5a54]">Latest job status</span>
                    <JobStatusLabel status={latestAnalysisJob.status} />
                  </div>
                )}

                {project.shots.length > 0 && (
                  <button
                    type="button"
                    onClick={() => onChangeTab('storyboard')}
                    className="w-full min-h-[44px] sm:min-h-[38px] px-4 py-2 text-xs font-medium text-[#141413] bg-[#f6f5f2] border border-[#e5e3dd] hover:border-[#cbc6bc] rounded-md"
                  >
                    Review {project.shots.length} Extracted Shots in Storyboard
                  </button>
                )}
              </div>
            </div>
          )}

          {activeTab === 'storyboard' && (
            <StoryboardTab
              project={project}
              selectedShotId={selectedShotId}
              onSelectShot={setSelectedShotId}
              onPatchProject={handlePatchProject}
              onRegenerateShotPrompt={handleRegenerateShotPrompt}
              onGenerateShotImage={(shot: Shot) => {
                setImageTarget({ targetType: 'shot', targetId: shot.id });
                onChangeTab('images');
              }}
              onJumpVideoTo={jumpVideoTo}
            />
          )}

          {activeTab === 'continuity' && (
            <ContinuityProfilesTab
              project={project}
              onPatchProject={handlePatchProject}
              onGenerateEntityImage={(targetType, targetId) => {
                setImageTarget({ targetType, targetId });
                onChangeTab('images');
              }}
            />
          )}

          {activeTab === 'images' && (
            <ImageStudioTab
              project={project}
              userPlanId={userPlanId}
              quota={quota}
              onOpenCredits={onOpenCredits}
              initialTarget={imageTarget}
              onGenerateImage={handleGenerateImage}
              onPatchProject={handlePatchProject}
            />
          )}

          {activeTab === 'export' && (
            <ExportPackageTab
              project={project}
              onExportCompleted={onRefreshProject}
            />
          )}
        </div>

        {/* Collapsible Contextual Project Guide Assistant (Bottom sheet on mobile < lg, sticky aside on lg+) */}
        {assistantOpen && (
          <>
            <div
              className="fixed inset-0 z-50 lg:hidden flex items-end bg-[#141413]/45 backdrop-blur-xs"
              role="dialog"
              aria-modal="true"
              aria-label="Project Guide"
            >
              <div className="w-full bg-white border-t border-[#e5e3dd] rounded-t-2xl flex flex-col h-[78vh] overflow-hidden">
                <div className="w-10 h-1 bg-[#d8d4cb] rounded-full mx-auto mt-2.5 shrink-0" aria-hidden="true" />
                {assistantPanelBody}
              </div>
            </div>

            <aside className="hidden lg:flex lg:col-span-4 bg-white border border-[#e5e3dd] rounded-lg flex-col h-[560px] lg:sticky lg:top-20">
              {assistantPanelBody}
            </aside>
          </>
        )}
      </div>
    </div>
  );
}
