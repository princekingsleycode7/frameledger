'use client';

import {
  ArrowDown,
  ArrowUp,
  Check,
  Copy,
  History,
  Image as ImageIcon,
  Layers,
  Merge,
  Plus,
  RefreshCw,
  Scissors,
  Trash2,
} from 'lucide-react';
import { useState } from 'react';
import { getPrivateFileUrl } from '@/lib/client-api';
import { formatTimecode } from '@/lib/storyboard-ops';
import type { Project, Shot } from '@/lib/types';
import { ProvenanceIndicator } from './StatusIndicators';

interface StoryboardTabProps {
  project: Project;
  selectedShotId: string | null;
  onSelectShot: (shotId: string) => void;
  onPatchProject: (payload: Record<string, unknown>) => Promise<void>;
  onRegenerateShotPrompt: (shotId: string, directionNote: string) => Promise<void>;
  onGenerateShotImage: (shot: Shot) => void;
  onJumpVideoTo?: (seconds: number) => void;
}

export function StoryboardTab({
  project,
  selectedShotId,
  onSelectShot,
  onPatchProject,
  onRegenerateShotPrompt,
  onGenerateShotImage,
  onJumpVideoTo,
}: StoryboardTabProps) {
  const [viewMode, setViewMode] = useState<'grid' | 'sequence'>('grid');
  const [promptTab, setPromptTab] = useState<'canonical' | 'veo' | 'kling' | 'image'>('canonical');
  const [saving, setSaving] = useState(false);
  const [regenLoading, setRegenLoading] = useState(false);
  const [showRegenConfirm, setShowRegenConfirm] = useState(false);
  const [directionNote, setDirectionNote] = useState('');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [showHistory, setShowHistory] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const activeShot =
    project.shots.find((s) => s.id === selectedShotId) ?? project.shots[0] ?? null;

  const [draftShot, setDraftShot] = useState<{
    shotId: string;
    title: string;
    description: string;
    subjectsAndAction: string;
    framing: string;
    cameraMovement: string;
    lightingStyle: string;
    dialogueAudio: string;
    productionPrompt: string;
    confidenceNotes: string;
  } | null>(null);

  const formValues =
    draftShot && activeShot && draftShot.shotId === activeShot.id
      ? draftShot
      : activeShot
        ? {
            shotId: activeShot.id,
            title: activeShot.title,
            description: activeShot.description,
            subjectsAndAction: activeShot.subjectsAndAction,
            framing: activeShot.framing,
            cameraMovement: activeShot.cameraMovement,
            lightingStyle: activeShot.lightingStyle,
            dialogueAudio: activeShot.dialogueAudio,
            productionPrompt: activeShot.productionPrompt,
            confidenceNotes: activeShot.confidenceNotes,
          }
        : null;

  const selectShotAndScrollMobile = (shotId: string) => {
    onSelectShot(shotId);
    setDraftShot(null);
    if (typeof window !== 'undefined' && window.innerWidth < 1280) {
      setTimeout(() => {
        document.getElementById('shot-inspector-panel')?.scrollIntoView({
          behavior: 'smooth',
          block: 'start',
        });
      }, 60);
    }
  };

  const updateDraftField = (field: string, value: string) => {
    if (!formValues) return;
    setDraftShot({
      ...formValues,
      [field]: value,
    });
  };

  const handleSaveShot = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeShot || !formValues) return;
    setSaving(true);
    setActionError(null);
    try {
      await onPatchProject({
        action: 'update_shot',
        shotId: activeShot.id,
        patch: {
          title: formValues.title,
          description: formValues.description,
          subjectsAndAction: formValues.subjectsAndAction,
          framing: formValues.framing,
          cameraMovement: formValues.cameraMovement,
          lightingStyle: formValues.lightingStyle,
          dialogueAudio: formValues.dialogueAudio,
          productionPrompt: formValues.productionPrompt,
          confidenceNotes: formValues.confidenceNotes,
        },
      });
      setDraftShot(null);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to save shot.');
    } finally {
      setSaving(false);
    }
  };

  const handleToggleCharacterLink = async (charId: string) => {
    if (!activeShot) return;
    const current = activeShot.continuityLinks.characterIds;
    const next = current.includes(charId)
      ? current.filter((id) => id !== charId)
      : [...current, charId];
    await onPatchProject({
      action: 'update_shot',
      shotId: activeShot.id,
      patch: {
        continuityLinks: {
          ...activeShot.continuityLinks,
          characterIds: next,
        },
      },
    });
  };

  const handleToggleLocationLink = async (locId: string) => {
    if (!activeShot) return;
    const current = activeShot.continuityLinks.locationIds;
    const next = current.includes(locId)
      ? current.filter((id) => id !== locId)
      : [...current, locId];
    await onPatchProject({
      action: 'update_shot',
      shotId: activeShot.id,
      patch: {
        continuityLinks: {
          ...activeShot.continuityLinks,
          locationIds: next,
        },
      },
    });
  };

  const handleCopyPrompt = async (text: string, id: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      setTimeout(() => setCopiedId(null), 1800);
    } catch {
      // clipboard fallback ignored
    }
  };

  const handleRegenConfirm = async () => {
    if (!activeShot) return;
    setRegenLoading(true);
    setActionError(null);
    try {
      await onRegenerateShotPrompt(activeShot.id, directionNote);
      setShowRegenConfirm(false);
      setDirectionNote('');
      setDraftShot(null);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Regeneration failed.');
    } finally {
      setRegenLoading(false);
    }
  };

  if (project.shots.length === 0) {
    return (
      <div className="bg-white border border-[#e5e3dd] rounded-lg p-10 text-center space-y-4">
        <Layers className="w-8 h-8 text-[#5c5a54] mx-auto" />
        <div className="space-y-1">
          <h3 className="font-display text-base font-semibold text-[#141413]">
            No storyboard shots extracted yet
          </h3>
          <p className="text-sm text-[#5c5a54] max-w-md mx-auto">
            Upload a reference video in the Source Video tab and run AI breakdown, or insert manual shots to plan from scratch.
          </p>
        </div>
        <button
          type="button"
          onClick={() =>
            onPatchProject({
              action: 'add_shot',
              sceneId: project.scenes[0]?.id ?? 'sc_new',
              title: 'Opening Shot',
            })
          }
          className="min-h-[44px] inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#141413] hover:bg-neutral-800 rounded-md"
        >
          <Plus className="w-3.5 h-3.5" />
          <span>Add Manual Shot</span>
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Toolbar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="inline-flex items-center gap-1 p-1 bg-[#efede8] rounded-lg self-start">
          <button
            type="button"
            onClick={() => setViewMode('grid')}
            className={`min-h-[40px] sm:min-h-[34px] px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
              viewMode === 'grid' ? 'bg-white text-[#141413] shadow-xs' : 'text-[#5c5a54] hover:text-[#141413]'
            }`}
          >
            Storyboard Overview
          </button>
          <button
            type="button"
            onClick={() => setViewMode('sequence')}
            className={`min-h-[40px] sm:min-h-[34px] px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
              viewMode === 'sequence' ? 'bg-white text-[#141413] shadow-xs' : 'text-[#5c5a54] hover:text-[#141413]'
            }`}
          >
            Sequence Table
          </button>
        </div>

        <div className="flex items-center justify-between sm:justify-end gap-3">
          <span className="text-xs text-[#5c5a54] font-mono tabular-nums">
            {project.scenes.length} scenes · {project.shots.length} shots
          </span>
          <button
            type="button"
            onClick={() =>
              onPatchProject({
                action: 'add_shot',
                sceneId: project.scenes[project.scenes.length - 1]?.id ?? 'sc_1',
                title: `Shot ${project.shots.length + 1}`,
              })
            }
            className="min-h-[44px] sm:min-h-[34px] inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium text-[#141413] bg-white border border-[#e5e3dd] hover:border-[#cbc6bc] rounded-md whitespace-nowrap shrink-0"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Add Shot</span>
          </button>
        </div>
      </div>

      {/* Main Split: Shot Sequence + Detailed Shot Inspector */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* Left: Scene-Grouped Cards or Sequence List/Table */}
        <div className="xl:col-span-7 space-y-6">
          {viewMode === 'grid' ? (
            (project.scenes.length > 0
              ? project.scenes
              : [{ id: 'default', sequence: 1, title: 'Sequence', startSec: 0, endSec: 30, summary: '' }]
            ).map((scene) => {
              const sceneShots = project.shots.filter(
                (s) => s.sceneId === scene.id || project.scenes.length === 0
              );
              if (sceneShots.length === 0) return null;

              return (
                <section key={scene.id} className="space-y-3">
                  <div className="flex items-baseline justify-between border-b border-[#e5e3dd] pb-2 gap-3">
                    <h3 className="font-display text-sm font-semibold text-[#141413]">
                      Scene {scene.sequence}: {scene.title}
                    </h3>
                    <span className="font-mono text-xs text-[#5c5a54] tabular-nums shrink-0">
                      {formatTimecode(scene.startSec)} – {formatTimecode(scene.endSec)}
                    </span>
                  </div>
                  {scene.summary && <p className="text-xs text-[#5c5a54]">{scene.summary}</p>}

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    {sceneShots.map((shot) => {
                      const isSelected = activeShot?.id === shot.id;
                      const approvedImg = project.assets.find((a) => a.id === shot.approvedAssetId);
                      const displayKey = approvedImg?.fileKey ?? shot.thumbnailKey;

                      return (
                        <div
                          key={shot.id}
                          className={`bg-white border rounded-2xl overflow-hidden transition-colors ${
                            isSelected
                              ? 'border-[#c2410c] ring-1 ring-[#c2410c]'
                              : 'border-[#dfd9cf] hover:border-[#b8afa2]'
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() => selectShotAndScrollMobile(shot.id)}
                            className="w-full text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-700"
                          >
                            <div className="aspect-video bg-[#efede8] relative overflow-hidden border-b border-[#e5e3dd]">
                              {displayKey ? (
                                <img
                                  src={getPrivateFileUrl(project.id, displayKey)}
                                  alt={`Shot ${shot.sequence}: ${shot.title}`}
                                  referrerPolicy="no-referrer"
                                  className="w-full h-full object-cover"
                                />
                              ) : (
                                <div className="w-full h-full flex items-center justify-center text-xs text-[#5c5a54]">
                                  No frame image
                                </div>
                              )}
                              <div className="absolute inset-x-0 bottom-0 h-14 bg-gradient-to-t from-[#141413]/85 via-[#141413]/35 to-transparent pointer-events-none" />
                              <div className="absolute bottom-2 left-2.5 text-white font-mono text-[11px] font-medium tabular-nums">
                                #{String(shot.sequence).padStart(2, '0')} · {formatTimecode(shot.startSec)}–
                                {formatTimecode(shot.endSec)}
                              </div>
                            </div>

                            <div className="p-3.5 space-y-1.5">
                              <div className="flex items-start justify-between gap-2">
                                <h4 className="font-display text-sm font-semibold text-[#141413] line-clamp-1">
                                  {shot.title}
                                </h4>
                                <ProvenanceIndicator tag={shot.provenance} />
                              </div>
                              <p className="text-xs text-[#5c5a54] line-clamp-2 leading-relaxed">{shot.description}</p>
                              <div className="text-[11px] text-[#5c5a54] flex items-center gap-2 pt-1">
                                <span className="truncate">{shot.framing}</span>
                                {approvedImg && (
                                  <>
                                    <span aria-hidden="true">·</span>
                                    <span className="text-emerald-700 font-medium shrink-0">
                                      Approved Visual
                                    </span>
                                  </>
                                )}
                              </div>
                            </div>
                          </button>
                        </div>
                      );
                    })}
                  </div>
                </section>
              );
            })
          ) : (
            <div className="bg-white border border-[#e5e3dd] rounded-lg overflow-hidden">
              {/* Mobile Sequence Cards (< md) */}
              <div className="md:hidden divide-y divide-[#efede8]">
                {project.shots.map((shot, idx) => (
                  <div
                    key={shot.id}
                    className={`p-3.5 flex items-center justify-between gap-3 ${
                      activeShot?.id === shot.id ? 'bg-amber-50/50' : ''
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => selectShotAndScrollMobile(shot.id)}
                      className="flex-1 min-w-0 text-left space-y-1 py-1"
                    >
                      <div className="flex items-center gap-2 text-xs font-mono tabular-nums text-[#5c5a54]">
                        <span className="font-semibold text-[#141413]">
                          #{String(shot.sequence).padStart(2, '0')}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>
                          {formatTimecode(shot.startSec)}–{formatTimecode(shot.endSec)}
                        </span>
                        <span aria-hidden="true">·</span>
                        <ProvenanceIndicator tag={shot.provenance} />
                      </div>
                      <div className="text-xs font-semibold text-[#141413] truncate">{shot.title}</div>
                      <div className="text-[11px] text-[#5c5a54] truncate">{shot.framing}</div>
                    </button>

                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        aria-label={`Move Shot ${shot.sequence} up`}
                        disabled={idx === 0}
                        onClick={() =>
                          onPatchProject({ action: 'move_shot', shotId: shot.id, direction: 'up' })
                        }
                        className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center text-[#5c5a54] hover:text-[#141413] disabled:opacity-30 border border-[#e5e3dd] rounded-md"
                      >
                        <ArrowUp className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        aria-label={`Move Shot ${shot.sequence} down`}
                        disabled={idx === project.shots.length - 1}
                        onClick={() =>
                          onPatchProject({ action: 'move_shot', shotId: shot.id, direction: 'down' })
                        }
                        className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center text-[#5c5a54] hover:text-[#141413] disabled:opacity-30 border border-[#e5e3dd] rounded-md"
                      >
                        <ArrowDown className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>

              {/* Desktop Sequence Table (md+) */}
              <div className="hidden md:block overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-[#faf9f6] border-b border-[#e5e3dd] text-[#5c5a54]">
                    <tr>
                      <th className="py-2.5 px-3 font-medium">#</th>
                      <th className="py-2.5 px-3 font-medium">Time</th>
                      <th className="py-2.5 px-3 font-medium">Shot & Framing</th>
                      <th className="py-2.5 px-3 font-medium">Source</th>
                      <th className="py-2.5 px-3 font-medium text-right">Order</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#efede8]">
                    {project.shots.map((shot, idx) => (
                      <tr
                        key={shot.id}
                        className={activeShot?.id === shot.id ? 'bg-amber-50/50' : 'hover:bg-[#faf9f6]'}
                      >
                        <td className="py-2.5 px-3 font-mono tabular-nums text-[#5c5a54]">
                          {String(shot.sequence).padStart(2, '0')}
                        </td>
                        <td className="py-2.5 px-3 font-mono tabular-nums text-[#5c5a54] whitespace-nowrap">
                          {formatTimecode(shot.startSec)}–{formatTimecode(shot.endSec)}
                        </td>
                        <td className="py-2.5 px-3">
                          <button
                            type="button"
                            onClick={() => selectShotAndScrollMobile(shot.id)}
                            className="font-medium text-[#141413] hover:text-amber-700 text-left"
                          >
                            {shot.title}
                          </button>
                          <div className="text-[11px] text-[#5c5a54] line-clamp-1">{shot.framing}</div>
                        </td>
                        <td className="py-2.5 px-3">
                          <ProvenanceIndicator tag={shot.provenance} />
                        </td>
                        <td className="py-2.5 px-3 text-right whitespace-nowrap">
                          <button
                            type="button"
                            aria-label={`Move Shot ${shot.sequence} up`}
                            disabled={idx === 0}
                            onClick={() =>
                              onPatchProject({ action: 'move_shot', shotId: shot.id, direction: 'up' })
                            }
                            className="p-1.5 text-[#5c5a54] hover:text-[#141413] disabled:opacity-30"
                          >
                            <ArrowUp className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            aria-label={`Move Shot ${shot.sequence} down`}
                            disabled={idx === project.shots.length - 1}
                            onClick={() =>
                              onPatchProject({ action: 'move_shot', shotId: shot.id, direction: 'down' })
                            }
                            className="p-1.5 text-[#5c5a54] hover:text-[#141413] disabled:opacity-30"
                          >
                            <ArrowDown className="w-3.5 h-3.5" />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>

        {/* Right: Detailed Shot Inspector & Editor */}
        {activeShot && formValues && (
          <div
            id="shot-inspector-panel"
            className="xl:col-span-5 bg-white border border-[#e5e3dd] rounded-lg p-4 sm:p-5 space-y-5 xl:sticky xl:top-20 scroll-mt-16"
          >
            <div className="flex items-start justify-between gap-3 border-b border-[#e5e3dd] pb-4">
              <div>
                <div className="flex items-center gap-2 text-xs text-[#5c5a54] font-mono tabular-nums">
                  <span>Shot #{String(activeShot.sequence).padStart(2, '0')}</span>
                  <span>·</span>
                  <span>
                    {formatTimecode(activeShot.startSec)} – {formatTimecode(activeShot.endSec)} (
                    {activeShot.durationSec.toFixed(1)}s)
                  </span>
                </div>
                <h3 className="font-display text-base font-semibold text-[#141413] mt-1">
                  {activeShot.title}
                </h3>
              </div>
              <div className="flex items-center gap-1.5">
                <ProvenanceIndicator tag={activeShot.provenance} />
              </div>
            </div>

            {actionError && (
              <div className="p-3 text-xs text-red-700 bg-red-50 border border-red-200 rounded-md">
                {actionError}
              </div>
            )}

            {/* Shot Visual Preview + Quick Actions */}
            <div className="space-y-3">
              <div className="aspect-video bg-[#efede8] rounded-md border border-[#e5e3dd] overflow-hidden relative">
                {activeShot.approvedAssetId || activeShot.thumbnailKey ? (
                  <img
                    src={getPrivateFileUrl(
                      project.id,
                      project.assets.find((a) => a.id === activeShot.approvedAssetId)?.fileKey ??
                        activeShot.thumbnailKey!
                    )}
                    alt={activeShot.title}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <div className="w-full h-full flex items-center justify-center text-xs text-[#5c5a54]">
                    No keyframe preview
                  </div>
                )}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => onGenerateShotImage(activeShot)}
                    className="min-h-[44px] sm:min-h-[34px] inline-flex items-center gap-1.5 px-3 py-1.5 font-medium text-amber-800 bg-amber-50 hover:bg-amber-100 border border-amber-200 rounded-md whitespace-nowrap"
                  >
                    <ImageIcon className="w-3.5 h-3.5" />
                    <span>Generate Image</span>
                  </button>
                  {onJumpVideoTo && project.sourceMedia && (
                    <button
                      type="button"
                      onClick={() => onJumpVideoTo(activeShot.startSec)}
                      className="min-h-[44px] sm:min-h-[34px] px-3 py-1.5 font-medium text-[#141413] bg-[#f6f5f2] border border-[#e5e3dd] hover:border-[#cbc6bc] rounded-md whitespace-nowrap"
                    >
                      Play at {formatTimecode(activeShot.startSec)}
                    </button>
                  )}
                </div>

                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    title="Split shot at midpoint"
                    aria-label="Split shot at midpoint"
                    onClick={() => onPatchProject({ action: 'split_shot', shotId: activeShot.id })}
                    className="min-h-[44px] min-w-[44px] sm:min-h-[34px] sm:min-w-[34px] inline-flex items-center justify-center text-[#5c5a54] hover:text-[#141413] border border-[#e5e3dd] rounded-md"
                  >
                    <Scissors className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    title="Merge with next shot"
                    aria-label="Merge with next shot"
                    disabled={
                      project.shots.findIndex((s) => s.id === activeShot.id) >=
                      project.shots.length - 1
                    }
                    onClick={() => onPatchProject({ action: 'merge_shot', shotId: activeShot.id })}
                    className="min-h-[44px] min-w-[44px] sm:min-h-[34px] sm:min-w-[34px] inline-flex items-center justify-center text-[#5c5a54] hover:text-[#141413] border border-[#e5e3dd] rounded-md disabled:opacity-30"
                  >
                    <Merge className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    title="Delete shot"
                    aria-label="Delete shot"
                    onClick={() => onPatchProject({ action: 'delete_shot', shotId: activeShot.id })}
                    className="min-h-[44px] min-w-[44px] sm:min-h-[34px] sm:min-w-[34px] inline-flex items-center justify-center text-[#5c5a54] hover:text-red-700 border border-[#e5e3dd] rounded-md"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            </div>

            {/* Editable Shot Record Form */}
            <form onSubmit={handleSaveShot} className="space-y-3.5">
              <div>
                <label htmlFor="shot-title-input" className="block text-xs font-medium text-[#141413] mb-1">
                  Shot Title
                </label>
                <input
                  id="shot-title-input"
                  type="text"
                  value={formValues.title}
                  onChange={(e) => updateDraftField('title', e.target.value)}
                  className="w-full min-h-[44px] sm:min-h-[36px] px-3 py-1.5 text-xs border border-[#e5e3dd] rounded-md focus:outline-none focus:ring-2 focus:ring-amber-700"
                />
              </div>

              <div>
                <label htmlFor="shot-desc-input" className="block text-xs font-medium text-[#141413] mb-1">
                  Shot Description (Observed Action & Scene)
                </label>
                <textarea
                  id="shot-desc-input"
                  rows={2}
                  value={formValues.description}
                  onChange={(e) => updateDraftField('description', e.target.value)}
                  className="w-full px-3 py-2 text-xs border border-[#e5e3dd] rounded-md focus:outline-none focus:ring-2 focus:ring-amber-700"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="shot-framing-input" className="block text-xs font-medium text-[#141413] mb-1">
                    Framing / Composition
                  </label>
                  <input
                    id="shot-framing-input"
                    type="text"
                    value={formValues.framing}
                    onChange={(e) => updateDraftField('framing', e.target.value)}
                    className="w-full min-h-[44px] sm:min-h-[36px] px-3 py-1.5 text-xs border border-[#e5e3dd] rounded-md focus:outline-none focus:ring-2 focus:ring-amber-700"
                  />
                </div>
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label htmlFor="shot-camera-input" className="text-xs font-medium text-[#141413]">
                      Camera Behaviour
                    </label>
                    <ProvenanceIndicator tag={activeShot.cameraProvenance} />
                  </div>
                  <input
                    id="shot-camera-input"
                    type="text"
                    value={formValues.cameraMovement}
                    onChange={(e) => updateDraftField('cameraMovement', e.target.value)}
                    className="w-full min-h-[44px] sm:min-h-[36px] px-3 py-1.5 text-xs border border-[#e5e3dd] rounded-md focus:outline-none focus:ring-2 focus:ring-amber-700"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="shot-lighting-input" className="block text-xs font-medium text-[#141413] mb-1">
                    Lighting & Visual Style
                  </label>
                  <input
                    id="shot-lighting-input"
                    type="text"
                    value={formValues.lightingStyle}
                    onChange={(e) => updateDraftField('lightingStyle', e.target.value)}
                    className="w-full min-h-[44px] sm:min-h-[36px] px-3 py-1.5 text-xs border border-[#e5e3dd] rounded-md focus:outline-none focus:ring-2 focus:ring-amber-700"
                  />
                </div>
                <div>
                  <label htmlFor="shot-audio-input" className="block text-xs font-medium text-[#141413] mb-1">
                    Dialogue / Audio Cue
                  </label>
                  <input
                    id="shot-audio-input"
                    type="text"
                    value={formValues.dialogueAudio}
                    onChange={(e) => updateDraftField('dialogueAudio', e.target.value)}
                    className="w-full min-h-[44px] sm:min-h-[36px] px-3 py-1.5 text-xs border border-[#e5e3dd] rounded-md focus:outline-none focus:ring-2 focus:ring-amber-700"
                  />
                </div>
              </div>

              {/* Continuity Links */}
              {(project.characters.length > 0 || project.locations.length > 0) && (
                <div className="p-3 bg-[#faf9f6] border border-[#e5e3dd] rounded-md space-y-2">
                  <div className="text-xs font-medium text-[#141413]">Continuity Links</div>
                  <div className="flex flex-wrap gap-2">
                    {project.characters.map((ch) => {
                      const linked = activeShot.continuityLinks.characterIds.includes(ch.id);
                      return (
                        <button
                          key={ch.id}
                          type="button"
                          onClick={() => handleToggleCharacterLink(ch.id)}
                          className={`min-h-[38px] sm:min-h-[30px] px-2.5 py-1 text-[11px] rounded-md border transition-colors ${
                            linked
                              ? 'bg-[#141413] text-white border-[#141413]'
                              : 'bg-white text-[#5c5a54] border-[#e5e3dd] hover:border-[#cbc6bc]'
                          }`}
                        >
                          Character: {ch.name}
                        </button>
                      );
                    })}
                    {project.locations.map((loc) => {
                      const linked = activeShot.continuityLinks.locationIds.includes(loc.id);
                      return (
                        <button
                          key={loc.id}
                          type="button"
                          onClick={() => handleToggleLocationLink(loc.id)}
                          className={`min-h-[38px] sm:min-h-[30px] px-2.5 py-1 text-[11px] rounded-md border transition-colors ${
                            linked
                              ? 'bg-[#141413] text-white border-[#141413]'
                              : 'bg-white text-[#5c5a54] border-[#e5e3dd] hover:border-[#cbc6bc]'
                          }`}
                        >
                          Location: {loc.name}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Uncertainty / Confidence Notes */}
              <div>
                <label htmlFor="shot-confidence-input" className="block text-xs font-medium text-[#141413] mb-1">
                  Uncertainty & Assumption Notes (Observed vs. Inferred)
                </label>
                <input
                  id="shot-confidence-input"
                  type="text"
                  value={formValues.confidenceNotes}
                  onChange={(e) => updateDraftField('confidenceNotes', e.target.value)}
                  className="w-full min-h-[44px] sm:min-h-[36px] px-3 py-1.5 text-xs border border-amber-200 bg-amber-50/40 rounded-md focus:outline-none focus:ring-2 focus:ring-amber-700"
                />
              </div>

              {/* Production Prompt + Model Variants */}
              <div className="space-y-2.5 pt-2 border-t border-[#e5e3dd]">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-[#141413]">Production Prompt</span>
                  <div className="flex items-center gap-1 p-0.5 bg-[#efede8] rounded-md">
                    {(['canonical', 'veo', 'kling', 'image'] as const).map((tab) => (
                      <button
                        key={tab}
                        type="button"
                        onClick={() => setPromptTab(tab)}
                        className={`min-h-[34px] sm:min-h-[28px] px-2.5 py-1 text-[11px] rounded font-medium transition-colors whitespace-nowrap ${
                          promptTab === tab
                            ? 'bg-white text-[#141413] shadow-xs'
                            : 'text-[#5c5a54] hover:text-[#141413]'
                        }`}
                      >
                        {tab === 'canonical'
                          ? 'Canonical'
                          : tab === 'veo'
                            ? 'Veo'
                            : tab === 'kling'
                              ? 'Kling'
                              : 'Image'}
                      </button>
                    ))}
                  </div>
                </div>

                {promptTab === 'canonical' ? (
                  <textarea
                    aria-label="Canonical production prompt"
                    rows={3}
                    value={formValues.productionPrompt}
                    onChange={(e) => updateDraftField('productionPrompt', e.target.value)}
                    className="w-full px-3 py-2 text-xs border border-[#e5e3dd] rounded-md focus:outline-none focus:ring-2 focus:ring-amber-700"
                  />
                ) : (
                  <div className="p-3 text-xs bg-[#faf9f6] border border-[#e5e3dd] rounded-md text-[#5c5a54] leading-relaxed">
                    {activeShot.modelPrompts[promptTab]}
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-3">
                    <button
                      type="button"
                      onClick={() =>
                        handleCopyPrompt(
                          promptTab === 'canonical'
                            ? formValues.productionPrompt
                            : activeShot.modelPrompts[promptTab],
                          activeShot.id
                        )
                      }
                      className="min-h-[38px] sm:min-h-[30px] inline-flex items-center gap-1 text-xs text-[#5c5a54] hover:text-[#141413]"
                    >
                      {copiedId === activeShot.id ? (
                        <Check className="w-3.5 h-3.5 text-emerald-700" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                      <span>{copiedId === activeShot.id ? 'Copied' : 'Copy prompt'}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setShowHistory((v) => !v)}
                      className="min-h-[38px] sm:min-h-[30px] inline-flex items-center gap-1 text-xs text-[#5c5a54] hover:text-[#141413]"
                    >
                      <History className="w-3.5 h-3.5" />
                      <span>Versions ({activeShot.promptHistory.length})</span>
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={() => setShowRegenConfirm((v) => !v)}
                    className="min-h-[38px] sm:min-h-[30px] inline-flex items-center gap-1 text-xs font-medium text-amber-800 hover:text-amber-900"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    <span>Regenerate Shot (2 cr)</span>
                  </button>
                </div>

                {showRegenConfirm && (
                  <div className="p-3 bg-amber-50/80 border border-amber-200 rounded-md space-y-2.5">
                    <div className="text-xs font-medium text-[#141413]">
                      Targeted Single-Shot Regeneration · Estimated cost: 2 credits
                    </div>
                    <p className="text-[11px] text-[#5c5a54]">
                      Only Shot #{activeShot.sequence} will be updated. Previous prompt versions stay recoverable.
                    </p>
                    <input
                      type="text"
                      value={directionNote}
                      onChange={(e) => setDirectionNote(e.target.value)}
                      placeholder="Optional note (e.g., emphasize wet street reflections and slow push)"
                      className="w-full min-h-[40px] sm:min-h-[34px] px-2.5 py-1.5 text-xs bg-white border border-amber-300 rounded"
                    />
                    <div className="flex items-center justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setShowRegenConfirm(false)}
                        className="min-h-[40px] sm:min-h-[32px] px-3 py-1 text-xs text-[#5c5a54]"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        disabled={regenLoading}
                        onClick={handleRegenConfirm}
                        className="min-h-[40px] sm:min-h-[32px] px-3 py-1 text-xs font-semibold text-white bg-amber-700 hover:bg-amber-800 rounded disabled:opacity-60"
                      >
                        {regenLoading ? 'Refining...' : 'Confirm & Spend 2 Credits'}
                      </button>
                    </div>
                  </div>
                )}

                {showHistory && (
                  <div className="p-3 bg-[#faf9f6] border border-[#e5e3dd] rounded-md space-y-2 max-h-48 overflow-y-auto">
                    <div className="text-xs font-semibold text-[#141413]">Prompt Revision History</div>
                    {activeShot.promptHistory.map((rev) => (
                      <div key={rev.id} className="text-[11px] border-t border-[#e5e3dd] pt-2 space-y-1">
                        <div className="flex items-center justify-between text-[#5c5a54]">
                          <span>
                            v{rev.version} · {rev.authorName}
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              onPatchProject({
                                action: 'restore_prompt_version',
                                shotId: activeShot.id,
                                revisionId: rev.id,
                              })
                            }
                            className="text-amber-700 hover:underline font-medium"
                          >
                            Restore
                          </button>
                        </div>
                        <p className="text-[#141413]">{rev.canonicalPrompt}</p>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="pt-3 flex items-center justify-between gap-3 border-t border-[#e5e3dd]">
                <span className="text-[11px] text-[#5c5a54]">
                  {draftShot ? 'Unsaved edits on this shot' : 'All changes saved'}
                </span>
                <button
                  type="submit"
                  disabled={saving}
                  className="min-h-[44px] sm:min-h-[38px] px-4 py-2 text-xs font-semibold text-white bg-[#141413] hover:bg-neutral-800 rounded-md disabled:opacity-60 whitespace-nowrap"
                >
                  {saving ? 'Saving...' : 'Save Shot Changes'}
                </button>
              </div>
            </form>
          </div>
        )}
      </div>
    </div>
  );
}
