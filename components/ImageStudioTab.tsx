'use client';

import {
  CheckCircle2,
  Image as ImageIcon,
  RotateCcw,
  Star,
  Wand2,
  XCircle,
} from 'lucide-react';
import { useState } from 'react';
import { getPrivateFileUrl } from '@/lib/client-api';
import { calculateOperationCredits, getPlanById, type ImageModelId } from '@/lib/pricing';
import type { Project, ProjectAsset, QuotaSnapshot, SubscriptionPlanId } from '@/lib/types';
import { ApprovalIndicator } from './StatusIndicators';

interface ImageStudioTabProps {
  project: Project;
  userPlanId?: SubscriptionPlanId;
  quota?: QuotaSnapshot | null;
  onOpenCredits?: () => void;
  initialTarget?: { targetType: 'shot' | 'character' | 'location' | 'prop'; targetId: string } | null;
  onGenerateImage: (params: {
    targetType: 'shot' | 'character' | 'location' | 'prop';
    targetId: string;
    prompt: string;
    model: ImageModelId;
    aspectRatio: '16:9' | '9:16' | '1:1' | '4:3' | '3:4';
    quality: 'standard' | 'high';
    sourceAssetId?: string;
  }) => Promise<void>;
  onPatchProject: (payload: Record<string, unknown>) => Promise<void>;
}

export function ImageStudioTab({
  project,
  userPlanId = 'free',
  quota,
  onOpenCredits,
  initialTarget,
  onGenerateImage,
  onPatchProject,
}: ImageStudioTabProps) {
  const plan = getPlanById(quota?.planId ?? userPlanId);
  const allowHighRes = quota ? quota.allowHighResImages : plan.allowHighResImages;
  const dailyExhausted =
    quota !== null &&
    quota !== undefined &&
    quota.dailyLimit !== null &&
    (quota.remainingToday ?? 0) <= 0;

  const defaultType = initialTarget?.targetType ?? (project.shots[0] ? 'shot' : 'character');
  const defaultId =
    initialTarget?.targetId ??
    project.shots[0]?.id ??
    project.characters[0]?.id ??
    project.locations[0]?.id ??
    '';

  const [targetType, setTargetType] = useState<'shot' | 'character' | 'location' | 'prop'>(
    defaultType
  );
  const [targetId, setTargetId] = useState<string>(defaultId);
  const [model, setModel] = useState<ImageModelId>('gemini-3.1-flash-lite-image');
  const [aspectRatio, setAspectRatio] = useState<'16:9' | '9:16' | '1:1' | '4:3' | '3:4'>(
    project.aspectRatio
  );
  const [quality, setQuality] = useState<'standard' | 'high'>('standard');
  const [sourceAssetId, setSourceAssetId] = useState<string>('');
  const [customPrompt, setCustomPrompt] = useState<string>('');
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<'all' | 'approved' | 'draft' | 'rejected'>('all');

  const targetsForType =
    targetType === 'shot'
      ? project.shots.map((s) => ({
          id: s.id,
          label: `Shot #${String(s.sequence).padStart(2, '0')} — ${s.title}`,
          suggestedPrompt: s.modelPrompts.image || s.productionPrompt,
        }))
      : targetType === 'character'
        ? project.characters.map((c) => ({
            id: c.id,
            label: `Character — ${c.name}`,
            suggestedPrompt: `Character reference portrait of ${c.name}. ${c.appearance}. Wardrobe: ${c.wardrobe}. ${c.continuityConstraints}`,
          }))
        : targetType === 'location'
          ? project.locations.map((l) => ({
              id: l.id,
              label: `Location — ${l.name}`,
              suggestedPrompt: `Production design location reference of ${l.name}. ${l.environmentType}. ${l.architecturalDetails}. Lighting: ${l.lightingAndAtmosphere}`,
            }))
          : project.props.map((p) => ({
              id: p.id,
              label: `Prop — ${p.name}`,
              suggestedPrompt: `Clean studio prop reference of ${p.name}. ${p.description}`,
            }));

  const activeTarget =
    targetsForType.find((t) => t.id === targetId) ?? targetsForType[0] ?? null;

  const buildContextPrompt = () => {
    if (customPrompt.trim()) return customPrompt.trim();
    if (!activeTarget) return '';
    if (targetType === 'shot') {
      const shot = project.shots.find((s) => s.id === activeTarget.id);
      if (shot) {
        const linkedChars = project.characters
          .filter((c) => shot.continuityLinks.characterIds.includes(c.id))
          .map((c) => `${c.name} (${c.wardrobe})`)
          .join('; ');
        const linkedLocs = project.locations
          .filter((l) => shot.continuityLinks.locationIds.includes(l.id))
          .map((l) => `${l.name} (${l.lightingAndAtmosphere})`)
          .join('; ');
        return [
          activeTarget.suggestedPrompt,
          linkedChars ? `Character continuity: ${linkedChars}.` : '',
          linkedLocs ? `Location continuity: ${linkedLocs}.` : '',
        ]
          .filter(Boolean)
          .join(' ');
      }
    }
    return activeTarget.suggestedPrompt;
  };

  const effectivePrompt = buildContextPrompt();
  const effectiveModel: ImageModelId = allowHighRes ? model : 'gemini-3.1-flash-lite-image';
  const effectiveQuality: 'standard' | 'high' = allowHighRes ? quality : 'standard';

  const estimate = calculateOperationCredits({
    operation: sourceAssetId ? 'image_edit' : 'image_generation',
    imageModel: effectiveModel,
    imageQuality: effectiveQuality,
    outputCount: 1,
  });

  const handleGenerate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeTarget) {
      setError('Create or select a shot, character, or location first.');
      return;
    }
    if (effectivePrompt.length < 5) {
      setError('Enter a descriptive visual prompt.');
      return;
    }
    setGenerating(true);
    setError(null);
    try {
      await onGenerateImage({
        targetType,
        targetId: activeTarget.id,
        prompt: effectivePrompt,
        model: effectiveModel,
        aspectRatio,
        quality: effectiveQuality,
        sourceAssetId: sourceAssetId || undefined,
      });
      setSourceAssetId('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Image generation failed.');
    } finally {
      setGenerating(false);
    }
  };

  const filteredAssets = project.assets.filter((a) => {
    if (statusFilter === 'all') return true;
    return a.approvalState === statusFilter;
  });

  const targetTitle = (asset: ProjectAsset) => {
    if (asset.targetType === 'shot') {
      const s = project.shots.find((sh) => sh.id === asset.targetId);
      return s ? `Shot #${s.sequence}: ${s.title}` : 'Shot';
    }
    if (asset.targetType === 'character') {
      return project.characters.find((c) => c.id === asset.targetId)?.name ?? 'Character';
    }
    if (asset.targetType === 'location') {
      return project.locations.find((l) => l.id === asset.targetId)?.name ?? 'Location';
    }
    return project.props.find((p) => p.id === asset.targetId)?.name ?? 'Prop';
  };

  return (
    <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
      {/* Left: Generation & Modification Controls */}
      <form
        onSubmit={handleGenerate}
        className="xl:col-span-5 bg-white border border-[#e5e3dd] rounded-lg p-4 sm:p-5 space-y-4"
      >
        <div className="border-b border-[#e5e3dd] pb-3 flex items-start justify-between gap-2">
          <div>
            <h2 className="font-display text-base font-semibold text-[#141413]">
              Visual Reference Generator
            </h2>
            <p className="text-xs text-[#5c5a54] mt-0.5">
              Generate or modify individual character, location, or shot references. Outputs enter Draft
              status until explicitly approved.
            </p>
          </div>
          {quota && quota.dailyLimit !== null && (
            <span className="text-[11px] font-mono text-[#5c5a54] whitespace-nowrap tabular-nums">
              {quota.remainingToday ?? 0}/{quota.dailyLimit} today
            </span>
          )}
        </div>

        {error && (
          <div className="p-3 text-xs text-red-700 bg-red-50 border border-red-200 rounded-md space-y-1.5">
            <p>{error}</p>
            {onOpenCredits && (
              <button
                type="button"
                onClick={onOpenCredits}
                className="font-semibold text-amber-800 underline"
              >
                Upgrade plan via Paystack
              </button>
            )}
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label htmlFor="img-target-type" className="block text-xs font-medium text-[#141413] mb-1">
              Asset Category
            </label>
            <select
              id="img-target-type"
              value={targetType}
              onChange={(e) => {
                const nextType = e.target.value as 'shot' | 'character' | 'location' | 'prop';
                setTargetType(nextType);
                setCustomPrompt('');
                setTargetId('');
              }}
              className="w-full min-h-[44px] sm:min-h-[38px] px-3 py-2 text-xs bg-white border border-[#e5e3dd] rounded-md focus:outline-none focus:ring-2 focus:ring-amber-700"
            >
              <option value="shot">Storyboard Shot</option>
              <option value="character">Character Profile</option>
              <option value="location">Location Profile</option>
              <option value="prop">Prop Reference</option>
            </select>
          </div>

          <div>
            <label htmlFor="img-target-item" className="block text-xs font-medium text-[#141413] mb-1">
              Target Item
            </label>
            <select
              id="img-target-item"
              value={activeTarget?.id ?? ''}
              onChange={(e) => {
                setTargetId(e.target.value);
                setCustomPrompt('');
              }}
              className="w-full min-h-[44px] sm:min-h-[38px] px-3 py-2 text-xs bg-white border border-[#e5e3dd] rounded-md focus:outline-none focus:ring-2 focus:ring-amber-700"
            >
              {targetsForType.length === 0 ? (
                <option value="">No items available</option>
              ) : (
                targetsForType.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.label}
                  </option>
                ))
              )}
            </select>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div>
            <label htmlFor="img-model-select" className="block text-xs font-medium text-[#141413] mb-1">
              Model
            </label>
            <select
              id="img-model-select"
              value={effectiveModel}
              onChange={(e) => setModel(e.target.value as ImageModelId)}
              className="w-full min-h-[44px] sm:min-h-[38px] px-2.5 py-2 text-xs bg-white border border-[#e5e3dd] rounded-md focus:outline-none focus:ring-2 focus:ring-amber-700"
            >
              <option value="gemini-3.1-flash-lite-image">Flash Image (8 cr)</option>
              <option value="gemini-nano-banana-2.1" disabled={!allowHighRes}>
                {allowHighRes ? 'Nano Banana 2.1 (12 cr)' : 'Nano Banana 2.1 (Pro/Team)'}
              </option>
            </select>
          </div>

          <div>
            <label htmlFor="img-aspect-select" className="block text-xs font-medium text-[#141413] mb-1">
              Aspect Ratio
            </label>
            <select
              id="img-aspect-select"
              value={aspectRatio}
              onChange={(e) =>
                setAspectRatio(e.target.value as '16:9' | '9:16' | '1:1' | '4:3' | '3:4')
              }
              className="w-full min-h-[44px] sm:min-h-[38px] px-2.5 py-2 text-xs bg-white border border-[#e5e3dd] rounded-md focus:outline-none focus:ring-2 focus:ring-amber-700"
            >
              <option value="16:9">16:9</option>
              <option value="9:16">9:16</option>
              <option value="4:3">4:3</option>
              <option value="1:1">1:1</option>
              <option value="3:4">3:4</option>
            </select>
          </div>

          <div>
            <label htmlFor="img-quality-select" className="block text-xs font-medium text-[#141413] mb-1">
              Quality
            </label>
            <select
              id="img-quality-select"
              value={effectiveQuality}
              onChange={(e) => setQuality(e.target.value as 'standard' | 'high')}
              className="w-full min-h-[44px] sm:min-h-[38px] px-2.5 py-2 text-xs bg-white border border-[#e5e3dd] rounded-md focus:outline-none focus:ring-2 focus:ring-amber-700"
            >
              <option value="standard">Standard</option>
              <option value="high" disabled={!allowHighRes}>
                {allowHighRes ? 'High Detail (12 cr)' : 'High Detail (Pro/Team)'}
              </option>
            </select>
          </div>
        </div>

        {sourceAssetId && (
          <div className="p-2.5 bg-amber-50 border border-amber-200 rounded-md flex items-center justify-between text-xs">
            <span className="text-[#141413]">Modifying existing asset ({sourceAssetId})</span>
            <button
              type="button"
              onClick={() => setSourceAssetId('')}
              className="min-h-[36px] px-2 text-amber-800 font-medium hover:underline"
            >
              Clear
            </button>
          </div>
        )}

        <div>
          <label htmlFor="img-prompt-box" className="block text-xs font-medium text-[#141413] mb-1">
            Generation Prompt (with linked continuity context)
          </label>
          <textarea
            id="img-prompt-box"
            rows={4}
            value={effectivePrompt}
            onChange={(e) => setCustomPrompt(e.target.value)}
            className="w-full px-3 py-2 text-xs border border-[#e5e3dd] rounded-md focus:outline-none focus:ring-2 focus:ring-amber-700"
          />
          <p className="text-[11px] text-[#5c5a54] mt-1">
            Generative image models interpret continuity constraints artistically and may vary across iterations.
          </p>
        </div>

        {/* Transparent Cost Confirmation Box */}
        <div className="p-3 bg-[#faf9f6] border border-[#e5e3dd] rounded-md flex items-center justify-between text-xs">
          <div>
            <div className="font-medium text-[#141413]">Estimated Cost</div>
            <div className="text-[11px] text-[#5c5a54]">{estimate.breakdown}</div>
          </div>
          <div className="font-mono text-sm font-semibold text-[#141413] tabular-nums">
            {estimate.credits} credits
          </div>
        </div>

        {dailyExhausted && (
          <div className="p-3 bg-amber-50 border border-amber-200 rounded-md flex items-center justify-between gap-3 text-xs">
            <span className="text-[#141413]">
              Free daily generation limit reached ({quota?.usedToday}/{quota?.dailyLimit} today).
            </span>
            {onOpenCredits && (
              <button
                type="button"
                onClick={onOpenCredits}
                className="font-semibold text-amber-800 hover:underline whitespace-nowrap shrink-0"
              >
                Upgrade via Paystack
              </button>
            )}
          </div>
        )}

        <button
          type="submit"
          disabled={generating || !activeTarget || dailyExhausted}
          className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-semibold text-white bg-amber-700 hover:bg-amber-800 disabled:opacity-60 rounded-md"
        >
          <Wand2 className="w-4 h-4" />
          <span>
            {dailyExhausted
              ? 'Daily Free Limit Reached (3/3)'
              : generating
                ? 'Generating Visual Reference...'
                : sourceAssetId
                  ? `Confirm & Modify Asset (${estimate.credits} cr)`
                  : `Confirm & Generate (${estimate.credits} cr)`}
          </span>
        </button>
      </form>

      {/* Right: Asset Approval Studio & Version Gallery */}
      <div className="xl:col-span-7 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-base font-semibold text-[#141413]">
              Asset Approval Gallery ({project.assets.length})
            </h2>
            <p className="text-xs text-[#5c5a54]">
              Only explicitly approved assets are included in the production handoff ZIP by default.
            </p>
          </div>

          <div className="inline-flex items-center gap-1 p-1 bg-[#efede8] rounded-lg self-start">
            {(['all', 'approved', 'draft', 'rejected'] as const).map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => setStatusFilter(st)}
                className={`min-h-[38px] sm:min-h-[32px] px-3 py-1 text-xs font-medium rounded-md capitalize whitespace-nowrap ${
                  statusFilter === st ? 'bg-white text-[#141413] shadow-xs' : 'text-[#5c5a54] hover:text-[#141413]'
                }`}
              >
                {st}
              </button>
            ))}
          </div>
        </div>

        {filteredAssets.length === 0 ? (
          <div className="bg-white border border-[#e5e3dd] rounded-lg p-10 text-center space-y-2">
            <ImageIcon className="w-8 h-8 text-[#5c5a54] mx-auto" />
            <p className="text-sm text-[#5c5a54]">
              No assets match this filter yet. Generate a visual reference on the left to review drafts here.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {filteredAssets.map((asset) => (
              <article
                key={asset.id}
                className="bg-white border border-[#e5e3dd] rounded-lg overflow-hidden flex flex-col"
              >
                <div className="aspect-video bg-[#efede8] relative border-b border-[#e5e3dd]">
                  <img
                    src={getPrivateFileUrl(project.id, asset.fileKey)}
                    alt={`${targetTitle(asset)} v${asset.versionNumber}`}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover"
                  />
                  <div className="absolute inset-x-0 bottom-0 h-14 bg-gradient-to-t from-[#141413]/85 via-[#141413]/35 to-transparent pointer-events-none" />
                  <div className="absolute bottom-2 left-2.5 right-2.5 flex items-center justify-between gap-2 text-white">
                    <span className="text-[11px] font-medium bg-[#141413]/70 px-2 py-0.5 rounded">
                      <ApprovalIndicator state={asset.approvalState} />
                    </span>
                    <span className="font-mono text-[11px] tabular-nums">
                      v{asset.versionNumber} · {asset.aspectRatio}
                    </span>
                  </div>
                </div>

                <div className="p-3.5 space-y-2 flex-1 flex flex-col justify-between">
                  <div className="space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="font-display text-xs font-semibold text-[#141413] truncate">
                        {targetTitle(asset)}
                      </h3>
                      <button
                        type="button"
                        aria-label={`Favourite asset ${asset.id}`}
                        onClick={() =>
                          onPatchProject({
                            action: 'set_asset_approval',
                            assetId: asset.id,
                            isFavorite: !asset.isFavorite,
                          })
                        }
                        className={`min-h-[36px] min-w-[36px] inline-flex items-center justify-center rounded ${
                          asset.isFavorite ? 'text-amber-600' : 'text-[#a39f95] hover:text-[#5c5a54]'
                        }`}
                      >
                        <Star className="w-4 h-4 fill-current" />
                      </button>
                    </div>
                    <div className="text-[11px] text-[#5c5a54] font-mono tabular-nums">
                      {asset.model} · {asset.costCredits} cr
                    </div>
                    <p className="text-[11px] text-[#5c5a54] line-clamp-2">{asset.promptUsed}</p>
                  </div>

                  <div className="pt-2 border-t border-[#e5e3dd] flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() =>
                          onPatchProject({
                            action: 'set_asset_approval',
                            assetId: asset.id,
                            approvalState: 'approved',
                          })
                        }
                        className={`min-h-[40px] sm:min-h-[32px] inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-medium ${
                          asset.approvalState === 'approved'
                            ? 'bg-emerald-700 text-white'
                            : 'bg-emerald-50 text-emerald-800 hover:bg-emerald-100 border border-emerald-200'
                        }`}
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        <span>Approve</span>
                      </button>

                      <button
                        type="button"
                        onClick={() =>
                          onPatchProject({
                            action: 'set_asset_approval',
                            assetId: asset.id,
                            approvalState: 'rejected',
                          })
                        }
                        className={`min-h-[40px] sm:min-h-[32px] inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-medium ${
                          asset.approvalState === 'rejected'
                            ? 'bg-red-700 text-white'
                            : 'bg-[#f6f5f2] text-[#5c5a54] border border-[#e5e3dd] hover:bg-red-50 hover:text-red-700'
                        }`}
                      >
                        <XCircle className="w-3.5 h-3.5" />
                        <span>Reject</span>
                      </button>
                    </div>

                    <button
                      type="button"
                      onClick={() => {
                        setTargetType(asset.targetType);
                        setTargetId(asset.targetId);
                        setSourceAssetId(asset.id);
                        setCustomPrompt(asset.promptUsed);
                      }}
                      className="min-h-[40px] sm:min-h-[32px] inline-flex items-center gap-1 px-2 text-xs text-[#141413] hover:text-amber-700 font-medium"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      <span>Modify</span>
                    </button>
                  </div>
                </div>
              </article>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
