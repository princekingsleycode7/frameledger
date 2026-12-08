'use client';

import {
  CheckCircle2,
  Clapperboard,
  Download,
  FileArchive,
  FolderTree,
  Grid2x2,
  Image as ImageIcon,
  Layers,
} from 'lucide-react';
import { useState } from 'react';
import { authHeaders } from '@/lib/client-api';
import {
  buildProjectExportPlan,
  computeSheetGrid,
  getTargetVideoModelInfo,
  MAX_IMAGES_PER_SHEET,
  sanitizeSlug,
  TARGET_VIDEO_MODELS,
  type ExportMode,
  type TargetVideoModelId,
} from '@/lib/export-manifest';
import { computeExportReadiness } from '@/lib/storyboard-ops';
import type { Project } from '@/lib/types';

interface ExportPackageTabProps {
  project: Project;
  onExportCompleted: () => Promise<void>;
}

const SHEET_SIZE_OPTIONS = [1, 2, 3, 4, 5, 6] as const;

export function ExportPackageTab({ project, onExportCompleted }: ExportPackageTabProps) {
  const [exportMode, setExportMode] = useState<ExportMode>('lean');
  const [targetVideoModel, setTargetVideoModel] = useState<TargetVideoModelId>('veo');
  const [imagesPerSheet, setImagesPerSheet] = useState<number>(6);
  const [includeStitchedSheets, setIncludeStitchedSheets] = useState<boolean>(true);
  const [includeSourceVideo, setIncludeSourceVideo] = useState(false);
  const [includeVersionHistory, setIncludeVersionHistory] = useState(true);
  const [approvedAssetsOnly, setApprovedAssetsOnly] = useState(true);
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const readiness = computeExportReadiness(project);
  const plan = buildProjectExportPlan(project, {
    exportMode,
    imagesPerSheet,
    targetVideoModel,
    includeStitchedSheets,
    includeSourceVideo,
    includeVersionHistory,
    approvedAssetsOnly,
  });

  const selectedModelInfo = getTargetVideoModelInfo(targetVideoModel);
  const previewGrid = computeSheetGrid(
    Math.min(imagesPerSheet, Math.max(1, plan.manifest.summary.stitchedImageCount || imagesPerSheet))
  );
  const showSheetControls = exportMode === 'lean' || includeStitchedSheets;
  const leanEmpty = exportMode === 'lean' && plan.stitchedSheets.length === 0;

  const handleDownloadZip = async () => {
    setExporting(true);
    setError(null);
    setSuccessMsg(null);
    try {
      const res = await fetch(`/api/projects/${encodeURIComponent(project.id)}/export`, {
        method: 'POST',
        credentials: 'include',
        headers: authHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          exportMode,
          imagesPerSheet,
          targetVideoModel,
          includeStitchedSheets,
          includeSourceVideo,
          includeVersionHistory,
          approvedAssetsOnly,
        }),
      });

      if (!res.ok) {
        const errData = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(errData.error || 'Failed to assemble ZIP package.');
      }

      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download =
        exportMode === 'lean'
          ? `${sanitizeSlug(project.name)}_lean_sheets_${targetVideoModel}.zip`
          : `${sanitizeSlug(project.name)}_full_manifest_${targetVideoModel}.zip`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);

      setSuccessMsg(
        exportMode === 'lean'
          ? `Lean ZIP downloaded (${plan.stitchedSheets.length} stitched sheet${plan.stitchedSheets.length === 1 ? '' : 's'} for ${selectedModelInfo.label}, 0 credits charged).`
          : `Full Manifest ZIP downloaded (${plan.manifest.files.length} files tailored for ${selectedModelInfo.label}, 0 credits charged).`
      );
      await onExportCompleted();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'ZIP export failed.');
    } finally {
      setExporting(false);
    }
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      {/* Left: Export Controls & Readiness */}
      <div className="lg:col-span-5 bg-white border border-[#e5e3dd] rounded-lg p-4 sm:p-5 space-y-5">
        <div className="border-b border-[#e5e3dd] pb-3">
          <h2 className="font-display text-base font-semibold text-[#141413]">
            Export Package Builder
          </h2>
          <p className="text-xs text-[#5c5a54] mt-0.5">
            Choose a lean image-sheet download or the complete production manifest tailored to your video generator.
          </p>
        </div>

        {/* Readiness Summary */}
        <div className="grid grid-cols-2 gap-3 text-xs bg-[#faf9f6] border border-[#e5e3dd] rounded-md p-3.5">
          <div>
            <div className="text-[#5c5a54]">Storyboard Shots</div>
            <div className="font-mono font-semibold text-[#141413] tabular-nums mt-0.5">
              {readiness.shotCount}
            </div>
          </div>
          <div>
            <div className="text-[#5c5a54]">Images to Stitch</div>
            <div className="font-mono font-semibold text-amber-700 tabular-nums mt-0.5">
              {plan.manifest.summary.stitchedImageCount} frame{plan.manifest.summary.stitchedImageCount === 1 ? '' : 's'}
            </div>
          </div>
          <div>
            <div className="text-[#5c5a54]">Approved / Draft Assets</div>
            <div className="font-mono font-semibold text-emerald-700 tabular-nums mt-0.5">
              {readiness.approvedAssetCount} ({readiness.draftAssetCount} drafts)
            </div>
          </div>
          <div>
            <div className="text-[#5c5a54]">Export Cost</div>
            <div className="font-mono font-semibold text-[#141413] tabular-nums mt-0.5">
              0 credits
            </div>
          </div>
        </div>

        {/* Download Type */}
        <div className="space-y-2.5">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-[#141413]">
            <Layers className="w-3.5 h-3.5 text-amber-700" />
            <span>Download Format</span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <button
              type="button"
              data-testid="export-mode-lean"
              onClick={() => setExportMode('lean')}
              className={`min-h-[72px] text-left p-3.5 rounded-md border transition-colors ${
                exportMode === 'lean'
                  ? 'border-amber-700 bg-amber-50/70 ring-1 ring-amber-700'
                  : 'border-[#e5e3dd] bg-white hover:border-[#cbc6bc]'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-[#141413]">Lean (Images Only)</span>
                <ImageIcon className="w-3.5 h-3.5 text-amber-700 shrink-0" />
              </div>
              <p className="text-[11px] text-[#5c5a54] mt-1 leading-snug">
                Only stitched contact sheets (max {MAX_IMAGES_PER_SHEET} images/sheet). Zero JSON or extra files.
              </p>
            </button>

            <button
              type="button"
              data-testid="export-mode-full"
              onClick={() => setExportMode('full')}
              className={`min-h-[72px] text-left p-3.5 rounded-md border transition-colors ${
                exportMode === 'full'
                  ? 'border-amber-700 bg-amber-50/70 ring-1 ring-amber-700'
                  : 'border-[#e5e3dd] bg-white hover:border-[#cbc6bc]'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-[#141413]">Full Manifest</span>
                <FolderTree className="w-3.5 h-3.5 text-[#5c5a54] shrink-0" />
              </div>
              <p className="text-[11px] text-[#5c5a54] mt-1 leading-snug">
                Complete archive with manifest.json, shot breakdowns, prompts, profiles, and sheets.
              </p>
            </button>
          </div>
        </div>

        {/* Target Video Generation Model */}
        <div className="space-y-2.5">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-[#141413]">
            <Clapperboard className="w-3.5 h-3.5 text-amber-700" />
            <span>Target Video Generator</span>
          </div>
          <div className="grid grid-cols-2 gap-2">
            {TARGET_VIDEO_MODELS.map((model) => {
              const active = targetVideoModel === model.id;
              return (
                <button
                  key={model.id}
                  type="button"
                  data-testid={`export-model-${model.id}`}
                  onClick={() => setTargetVideoModel(model.id)}
                  className={`min-h-[44px] sm:min-h-[38px] px-3 py-2 rounded-md border text-left transition-colors ${
                    active
                      ? 'border-[#141413] bg-[#141413] text-white'
                      : 'border-[#e5e3dd] bg-[#faf9f6] text-[#141413] hover:border-[#cbc6bc]'
                  }`}
                >
                  <div className="text-xs font-medium truncate">{model.label}</div>
                </button>
              );
            })}
          </div>
          <p className="text-[11px] text-[#5c5a54] leading-snug">{selectedModelInfo.guidance}</p>
        </div>

        {/* Images Per Sheet (1 - 6) */}
        {showSheetControls && (
          <div className="space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-[#141413]">
                <Grid2x2 className="w-3.5 h-3.5 text-amber-700" />
                <span>Images per Sheet (Max {MAX_IMAGES_PER_SHEET})</span>
              </div>
              <span className="font-mono text-[11px] text-[#5c5a54] tabular-nums">
                {previewGrid.cols}×{previewGrid.rows} grid
              </span>
            </div>
            <div className="grid grid-cols-6 gap-1.5">
              {SHEET_SIZE_OPTIONS.map((count) => {
                const active = imagesPerSheet === count;
                return (
                  <button
                    key={count}
                    type="button"
                    data-testid={`sheet-count-${count}`}
                    onClick={() => setImagesPerSheet(count)}
                    className={`min-h-[44px] sm:min-h-[36px] py-2 rounded-md border font-mono text-xs font-semibold transition-colors tabular-nums ${
                      active
                        ? 'border-amber-700 bg-amber-700 text-white'
                        : 'border-[#e5e3dd] bg-white text-[#141413] hover:border-[#cbc6bc]'
                    }`}
                  >
                    {count}
                  </button>
                );
              })}
            </div>
            <p className="text-[11px] text-[#5c5a54]">
              {plan.manifest.summary.stitchedImageCount > 0
                ? `${plan.manifest.summary.stitchedImageCount} total image${plan.manifest.summary.stitchedImageCount === 1 ? '' : 's'} · ${plan.stitchedSheets.length} stitched sheet${plan.stitchedSheets.length === 1 ? '' : 's'} (${imagesPerSheet} max/sheet).`
                : 'Analyze a video or generate images first to populate stitched sheets.'}
            </p>
          </div>
        )}

        {/* Package Options */}
        <div className="space-y-3 pt-3 border-t border-[#e5e3dd]">
          <div className="text-xs font-semibold text-[#141413]">Package Filters</div>

          <label className="flex items-start gap-2.5 text-xs text-[#5c5a54] cursor-pointer min-h-[36px]">
            <input
              type="checkbox"
              checked={approvedAssetsOnly}
              onChange={(e) => setApprovedAssetsOnly(e.target.checked)}
              className="mt-0.5 rounded border-[#cbc6bc] accent-amber-700"
            />
            <span>
              <strong className="font-medium text-[#141413]">Approved generated assets only</strong>
              <span className="block text-[11px] text-[#5c5a54]">
                Include extracted storyboard keyframes plus approved studio visuals (excludes drafts).
              </span>
            </span>
          </label>

          {exportMode === 'full' && (
            <>
              <label className="flex items-start gap-2.5 text-xs text-[#5c5a54] cursor-pointer min-h-[36px]">
                <input
                  type="checkbox"
                  checked={includeStitchedSheets}
                  onChange={(e) => setIncludeStitchedSheets(e.target.checked)}
                  className="mt-0.5 rounded border-[#cbc6bc] accent-amber-700"
                />
                <span>
                  <strong className="font-medium text-[#141413]">Include stitched contact sheets</strong>
                  <span className="block text-[11px] text-[#5c5a54]">
                    Adds stitched {imagesPerSheet}-per-sheet reference boards inside storyboard/.
                  </span>
                </span>
              </label>

              <label className="flex items-start gap-2.5 text-xs text-[#5c5a54] cursor-pointer min-h-[36px]">
                <input
                  type="checkbox"
                  checked={includeVersionHistory}
                  onChange={(e) => setIncludeVersionHistory(e.target.checked)}
                  className="mt-0.5 rounded border-[#cbc6bc] accent-amber-700"
                />
                <span>
                  <strong className="font-medium text-[#141413]">Include prompt & edit version history</strong>
                  <span className="block text-[11px] text-[#5c5a54]">
                    Adds versions/revision_history.json documenting AI and creator edits.
                  </span>
                </span>
              </label>

              <label className="flex items-start gap-2.5 text-xs text-[#5c5a54] cursor-pointer min-h-[36px]">
                <input
                  type="checkbox"
                  checked={includeSourceVideo}
                  onChange={(e) => setIncludeSourceVideo(e.target.checked)}
                  className="mt-0.5 rounded border-[#cbc6bc] accent-amber-700"
                />
                <span>
                  <strong className="font-medium text-[#141413]">Include original reference video</strong>
                  <span className="block text-[11px] text-[#5c5a54]">
                    {project.sourceMedia
                      ? `Adds source/ (${(project.sourceMedia.sizeBytes / (1024 * 1024)).toFixed(2)} MB).`
                      : 'No source video attached to this project.'}
                  </span>
                </span>
              </label>
            </>
          )}
        </div>

        {leanEmpty && (
          <div className="p-3 text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-md">
            No storyboard keyframes or approved visuals exist yet. Run Video Analysis or generate images before downloading a Lean sheet ZIP.
          </div>
        )}
        {error && (
          <div className="p-3 text-xs text-red-700 bg-red-50 border border-red-200 rounded-md">
            {error}
          </div>
        )}
        {successMsg && (
          <div className="p-3 text-xs text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-md flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{successMsg}</span>
          </div>
        )}

        <button
          type="button"
          data-testid="download-export-zip"
          disabled={exporting || leanEmpty}
          onClick={handleDownloadZip}
          className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-semibold text-white bg-[#141413] hover:bg-neutral-800 disabled:opacity-50 rounded-md"
        >
          <Download className="w-4 h-4" />
          <span>
            {exporting
              ? 'Stitching & Building ZIP...'
              : exportMode === 'lean'
                ? `Download Lean Sheets ZIP (${plan.stitchedSheets.length} sheet${plan.stitchedSheets.length === 1 ? '' : 's'})`
                : `Download Full Manifest ZIP (${plan.manifest.files.length} files)`}
          </span>
        </button>
      </div>

      {/* Right: Folder Tree & Sheet Breakdown Preview */}
      <div className="lg:col-span-7 bg-white border border-[#e5e3dd] rounded-lg p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#e5e3dd] pb-3">
          <div className="flex items-center gap-2">
            <FolderTree className="w-4 h-4 text-amber-700" />
            <h3 className="font-display text-sm font-semibold text-[#141413]">
              {exportMode === 'lean'
                ? `Lean Archive Preview (${plan.manifest.files.length} stitched sheet${plan.manifest.files.length === 1 ? '' : 's'})`
                : `Full Manifest Preview (${plan.manifest.files.length} files)`}
            </h3>
          </div>
          <span className="font-mono text-xs text-[#5c5a54]">
            Model: <strong className="text-[#141413] font-medium">{selectedModelInfo.label}</strong>
          </span>
        </div>

        {exportMode === 'lean' && (
          <div className="rounded-md border border-amber-200 bg-amber-50/60 px-3.5 py-2.5 text-xs text-[#5c5a54]">
            Lean mode packages <strong className="text-[#141413]">only the stitched image sheets</strong> below — no manifest JSON, shot files, or text bloat.
          </div>
        )}

        {showSheetControls && plan.stitchedSheets.length > 0 && (
          <div className="space-y-2.5">
            <div className="text-xs font-medium text-[#5c5a54]">
              Stitched Contact Sheet Layout ({imagesPerSheet} max per sheet)
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {plan.stitchedSheets.map((sheet) => (
                <div
                  key={sheet.archivePath}
                  className="border border-[#e5e3dd] rounded-md p-3 bg-[#faf9f6] space-y-1.5"
                >
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-mono font-semibold text-[#141413] tabular-nums">
                      Sheet {String(sheet.sheetIndex).padStart(2, '0')} ({sheet.cols}×{sheet.rows})
                    </span>
                    <span className="font-mono text-[11px] text-amber-800 tabular-nums">
                      {sheet.imageCount} image{sheet.imageCount === 1 ? '' : 's'}
                    </span>
                  </div>
                  <ul className="space-y-0.5 text-[11px] text-[#5c5a54]">
                    {sheet.items.map((item, idx) => (
                      <li key={item.fileKey} className="truncate font-mono">
                        {idx + 1}. {item.label}
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          </div>
        )}

        <div className="max-h-[420px] overflow-y-auto divide-y divide-[#efede8] border border-[#e5e3dd] rounded-md">
          {plan.manifest.files.length === 0 ? (
            <div className="p-6 text-center text-xs text-[#5c5a54]">
              No files queued in this archive yet.
            </div>
          ) : (
            plan.manifest.files.map((file) => (
              <div key={file.path} className="px-3.5 py-2.5 flex items-center justify-between gap-4 text-xs">
                <div className="flex items-center gap-2 min-w-0">
                  <FileArchive className="w-3.5 h-3.5 text-[#5c5a54] shrink-0" />
                  <span className="font-mono text-[#141413] truncate">{file.path}</span>
                </div>
                <span className="text-[11px] text-[#5c5a54] truncate max-w-[160px] sm:max-w-[240px]">
                  {file.description}
                </span>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
