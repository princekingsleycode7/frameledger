import type { Project, ProjectAsset, Shot } from './types';

export type ExportMode = 'lean' | 'full';

export type TargetVideoModelId =
  | 'veo'
  | 'kling'
  | 'runway'
  | 'sora'
  | 'luma'
  | 'universal';

export const MAX_IMAGES_PER_SHEET = 6;

export interface TargetVideoModelInfo {
  id: TargetVideoModelId;
  label: string;
  shortTag: string;
  guidance: string;
}

export const TARGET_VIDEO_MODELS: TargetVideoModelInfo[] = [
  {
    id: 'veo',
    label: 'Google Veo',
    shortTag: 'Veo',
    guidance: 'Formats temporal motion cues, lens framing, and natural lighting continuity for Veo.',
  },
  {
    id: 'kling',
    label: 'Kling AI',
    shortTag: 'Kling',
    guidance: 'Uses structured [Shot Prompt] dividers with physics, camera, and palette tags for Kling.',
  },
  {
    id: 'runway',
    label: 'Runway Gen-4',
    shortTag: 'Runway',
    guidance: 'Focuses on keyframe anchor subject motion, camera vector, and atmospheric consistency.',
  },
  {
    id: 'sora',
    label: 'OpenAI Sora',
    shortTag: 'Sora',
    guidance: 'Emphasizes cohesive multi-beat scene flow, lighting physics, and spatial continuity.',
  },
  {
    id: 'luma',
    label: 'Luma Dream Machine',
    shortTag: 'Luma',
    guidance: 'Highlights start-keyframe grounding, smooth camera trajectory, and concise visual action.',
  },
  {
    id: 'universal',
    label: 'Universal / Multi-Model',
    shortTag: 'Universal',
    guidance: 'Keeps neutral multi-platform prompts alongside Veo, Kling, and keyframe variants.',
  },
];

export function getTargetVideoModelInfo(id: TargetVideoModelId): TargetVideoModelInfo {
  return TARGET_VIDEO_MODELS.find((m) => m.id === id) ?? TARGET_VIDEO_MODELS[0];
}

export function clampImagesPerSheet(value: number | undefined): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return MAX_IMAGES_PER_SHEET;
  }
  return Math.max(1, Math.min(MAX_IMAGES_PER_SHEET, Math.round(value)));
}

export function computeSheetGrid(imageCountInSheet: number): { cols: number; rows: number } {
  const safeCount = Math.max(1, Math.min(MAX_IMAGES_PER_SHEET, Math.round(imageCountInSheet)));
  switch (safeCount) {
    case 1:
      return { cols: 1, rows: 1 };
    case 2:
      return { cols: 2, rows: 1 };
    case 3:
      return { cols: 3, rows: 1 };
    case 4:
      return { cols: 2, rows: 2 };
    case 5:
    case 6:
    default:
      return { cols: 3, rows: 2 };
  }
}

export interface ExportImageItem {
  fileKey: string;
  label: string;
  sourceType: 'shot_keyframe' | 'shot_asset' | 'character_asset' | 'location_asset' | 'prop_asset';
}

export interface StitchedSheetPlan {
  archivePath: string;
  sheetIndex: number;
  totalSheets: number;
  cols: number;
  rows: number;
  imageCount: number;
  items: ExportImageItem[];
  description: string;
}

export interface ExportManifest {
  packageVersion: string;
  exportedAt: string;
  exportMode: ExportMode;
  targetVideoModel: TargetVideoModelId;
  imagesPerSheet: number;
  project: {
    id: string;
    name: string;
    clientOrCampaign: string;
    intent: string;
    aspectRatio: string;
    status: string;
  };
  includedOptions: {
    exportMode: ExportMode;
    targetVideoModel: TargetVideoModelId;
    imagesPerSheet: number;
    includeStitchedSheets: boolean;
    includeSourceVideo: boolean;
    includeVersionHistory: boolean;
    approvedAssetsOnly: boolean;
  };
  summary: {
    sceneCount: number;
    shotCount: number;
    characterCount: number;
    locationCount: number;
    propCount: number;
    includedAssetCount: number;
    stitchedSheetCount: number;
    stitchedImageCount: number;
  };
  files: {
    path: string;
    category:
      | 'readme'
      | 'source'
      | 'storyboard'
      | 'sheets'
      | 'shots'
      | 'characters'
      | 'locations'
      | 'props'
      | 'prompts'
      | 'audio'
      | 'manifest'
      | 'versions';
    description: string;
  }[];
}

export function sanitizeSlug(input: string): string {
  return (
    input
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 48) || 'item'
  );
}

export function selectExportAssets(
  project: Project,
  approvedAssetsOnly: boolean
): ProjectAsset[] {
  return project.assets.filter((asset) => {
    if (asset.approvalState === 'rejected') return false;
    if (approvedAssetsOnly) return asset.approvalState === 'approved';
    return true;
  });
}

export function formatPromptForVideoModel(
  shot: Shot,
  targetVideoModel: TargetVideoModelId,
  aspectRatio = '16:9'
): string {
  const base = shot.productionPrompt.trim();
  const framing = shot.framing.trim();
  const camera = shot.cameraMovement.trim();
  const lighting = shot.lightingStyle.trim();

  switch (targetVideoModel) {
    case 'veo':
      return shot.modelPrompts.veo || `${base}. Framing: ${framing}. Camera: ${camera}. Lighting: ${lighting}. Aspect ${aspectRatio}.`;
    case 'kling':
      return (
        shot.modelPrompts.kling ||
        `[Shot Prompt] ${base} | Composition: ${framing} | Camera: ${camera} | Lighting: ${lighting} | Smooth physical motion`
      );
    case 'runway':
      return `Keyframe-to-video (${aspectRatio}): ${base}. Camera trajectory: ${camera}. Framing: ${framing}. Lighting & mood: ${lighting}. Preserve subject geometry and continuity.`;
    case 'sora':
      return `${base}. Visual framing: ${framing}. Camera motion: ${camera}. Lighting physics: ${lighting}. Maintain coherent spatial geometry and continuous natural motion (${shot.durationSec.toFixed(1)}s, ${aspectRatio}).`;
    case 'luma':
      return `Start from storyboard keyframe (${aspectRatio}): ${base}. Smooth ${camera.toLowerCase()} motion, ${framing}, ${lighting}.`;
    case 'universal':
    default:
      return base;
  }
}

export function collectExportImageItems(
  project: Project,
  approvedAssetsOnly: boolean
): ExportImageItem[] {
  const seenKeys = new Set<string>();
  const items: ExportImageItem[] = [];

  const pushUnique = (item: ExportImageItem) => {
    if (!item.fileKey || seenKeys.has(item.fileKey)) return;
    seenKeys.add(item.fileKey);
    items.push(item);
  };

  const sortedShots = [...project.shots].sort((a, b) => a.sequence - b.sequence);
  for (const shot of sortedShots) {
    if (shot.thumbnailKey) {
      const seq = String(shot.sequence).padStart(2, '0');
      pushUnique({
        fileKey: shot.thumbnailKey,
        label: `#${seq} ${shot.startSec.toFixed(1)}s · ${shot.title}`.slice(0, 36),
        sourceType: 'shot_keyframe',
      });
    }
  }

  const includedAssets = selectExportAssets(project, approvedAssetsOnly);
  for (const asset of includedAssets) {
    const sourceType: ExportImageItem['sourceType'] =
      asset.targetType === 'character'
        ? 'character_asset'
        : asset.targetType === 'location'
          ? 'location_asset'
          : asset.targetType === 'prop'
            ? 'prop_asset'
            : 'shot_asset';

    let entityLabel = `${asset.targetType} v${asset.versionNumber}`;
    if (asset.targetType === 'shot') {
      const shot = project.shots.find((s) => s.id === asset.targetId);
      entityLabel = shot ? `#${String(shot.sequence).padStart(2, '0')} Ref · ${shot.title}` : `Shot Ref`;
    } else if (asset.targetType === 'character') {
      const ch = project.characters.find((c) => c.id === asset.targetId);
      entityLabel = ch ? `Char · ${ch.name}` : `Character Ref`;
    } else if (asset.targetType === 'location') {
      const loc = project.locations.find((l) => l.id === asset.targetId);
      entityLabel = loc ? `Loc · ${loc.name}` : `Location Ref`;
    } else if (asset.targetType === 'prop') {
      const prop = project.props.find((p) => p.id === asset.targetId);
      entityLabel = prop ? `Prop · ${prop.name}` : `Prop Ref`;
    }

    pushUnique({
      fileKey: asset.fileKey,
      label: entityLabel.slice(0, 36),
      sourceType,
    });
  }

  return items;
}

export function planStitchedSheets(
  items: ExportImageItem[],
  imagesPerSheet: number,
  targetVideoModel: TargetVideoModelId,
  folder: 'sheets' | 'storyboard' = 'sheets'
): StitchedSheetPlan[] {
  if (items.length === 0) return [];

  const perSheet = clampImagesPerSheet(imagesPerSheet);
  const chunks: ExportImageItem[][] = [];
  for (let i = 0; i < items.length; i += perSheet) {
    chunks.push(items.slice(i, i + perSheet));
  }

  const modelInfo = getTargetVideoModelInfo(targetVideoModel);
  const totalSheets = chunks.length;

  return chunks.map((chunk, idx) => {
    const { cols, rows } = computeSheetGrid(chunk.length);
    const num = String(idx + 1).padStart(2, '0');
    const archivePath = `${folder}/storyboard_sheet_${num}_${targetVideoModel}.jpg`;
    return {
      archivePath,
      sheetIndex: idx + 1,
      totalSheets,
      cols,
      rows,
      imageCount: chunk.length,
      items: chunk,
      description: `Stitched ${cols}×${rows} sheet (${chunk.length} image${chunk.length === 1 ? '' : 's'}) · ${modelInfo.shortTag}`,
    };
  });
}

export interface BuildExportPlanOptions {
  exportMode?: ExportMode;
  imagesPerSheet?: number;
  targetVideoModel?: TargetVideoModelId;
  includeStitchedSheets?: boolean;
  includeSourceVideo: boolean;
  includeVersionHistory: boolean;
  approvedAssetsOnly: boolean;
}

export function buildProjectExportPlan(
  project: Project,
  rawOptions: BuildExportPlanOptions
): {
  manifest: ExportManifest;
  textFiles: Record<string, string>;
  assetCopyTargets: { archivePath: string; fileKey: string; assetId: string }[];
  thumbnailCopyTargets: { archivePath: string; fileKey: string; shotId: string }[];
  stitchedSheets: StitchedSheetPlan[];
} {
  const exportMode: ExportMode = rawOptions.exportMode ?? 'full';
  const targetVideoModel: TargetVideoModelId = rawOptions.targetVideoModel ?? 'veo';
  const imagesPerSheet = clampImagesPerSheet(rawOptions.imagesPerSheet);
  const includeStitchedSheets =
    exportMode === 'lean' ? true : (rawOptions.includeStitchedSheets ?? true);

  const options = {
    exportMode,
    targetVideoModel,
    imagesPerSheet,
    includeStitchedSheets,
    includeSourceVideo: exportMode === 'full' ? rawOptions.includeSourceVideo : false,
    includeVersionHistory: exportMode === 'full' ? rawOptions.includeVersionHistory : false,
    approvedAssetsOnly: rawOptions.approvedAssetsOnly,
  };

  const exportedAt = new Date().toISOString();
  const includedAssets = selectExportAssets(project, options.approvedAssetsOnly);
  const imageItems = collectExportImageItems(project, options.approvedAssetsOnly);
  const stitchedSheets = includeStitchedSheets
    ? planStitchedSheets(
        imageItems,
        imagesPerSheet,
        targetVideoModel,
        exportMode === 'lean' ? 'sheets' : 'storyboard'
      )
    : [];

  // LEAN MODE: Only stitched image sheets — zero text, JSON, or manifest files.
  if (exportMode === 'lean') {
    const files: ExportManifest['files'] = stitchedSheets.map((sheet) => ({
      path: sheet.archivePath,
      category: 'sheets',
      description: sheet.description,
    }));

    const manifest: ExportManifest = {
      packageVersion: '1.1',
      exportedAt,
      exportMode: 'lean',
      targetVideoModel,
      imagesPerSheet,
      project: {
        id: project.id,
        name: project.name,
        clientOrCampaign: project.clientOrCampaign,
        intent: project.intent,
        aspectRatio: project.aspectRatio,
        status: project.status,
      },
      includedOptions: options,
      summary: {
        sceneCount: project.scenes.length,
        shotCount: project.shots.length,
        characterCount: project.characters.length,
        locationCount: project.locations.length,
        propCount: project.props.length,
        includedAssetCount: includedAssets.length,
        stitchedSheetCount: stitchedSheets.length,
        stitchedImageCount: imageItems.length,
      },
      files,
    };

    return {
      manifest,
      textFiles: {},
      assetCopyTargets: [],
      thumbnailCopyTargets: [],
      stitchedSheets,
    };
  }

  // FULL MANIFEST MODE
  const modelInfo = getTargetVideoModelInfo(targetVideoModel);
  const files: ExportManifest['files'] = [];
  const textFiles: Record<string, string> = {};
  const assetCopyTargets: { archivePath: string; fileKey: string; assetId: string }[] = [];
  const thumbnailCopyTargets: { archivePath: string; fileKey: string; shotId: string }[] = [];

  // 1. README.txt
  const readmeLines = [
    `AI CREATIVE TOOLKIT — PRODUCTION HANDOFF PACKAGE (FULL MANIFEST)`,
    `================================================================`,
    `Project: ${project.name}`,
    `Project ID: ${project.id}`,
    `Client / Campaign: ${project.clientOrCampaign || 'N/A'}`,
    `Creative Intent: ${project.intent || 'Reference breakdown & storyboard development'}`,
    `Target Aspect Ratio: ${project.aspectRatio}`,
    `Target Video Generator: ${modelInfo.label} (${targetVideoModel})`,
    `Exported At: ${exportedAt}`,
    ``,
    `PACKAGE STRUCTURE`,
    `-----------------`,
    `- README.txt            Project overview & handoff notes`,
    `- manifest.json         Machine-readable structure & asset index`,
    `- storyboard/           Storyboard overview, contact sheets (max ${imagesPerSheet}/sheet) & keyframes`,
    `- shots/                Structured shot-by-shot breakdown`,
    `- characters/           Character continuity profiles & approved references`,
    `- locations/            Location profiles & approved references`,
    `- props/                Key prop descriptions & references`,
    `- prompts/              Model-ready prompt files tailored for ${modelInfo.label}`,
    `- audio/                Dialogue & audio cues transcript`,
    options.includeSourceVideo ? `- source/               Original reference video file` : '',
    options.includeVersionHistory ? `- versions/             Shot & prompt revision history` : '',
    ``,
    `PROVENANCE NOTE`,
    `---------------`,
    `Each shot distinguishes [OBSERVED] visual evidence from [INFERRED] camera/context`,
    `interpretations and [USER_DEFINED] creator edits.`,
  ].filter(Boolean);

  textFiles['README.txt'] = readmeLines.join('\n');
  files.push({ path: 'README.txt', category: 'readme', description: 'Project overview and usage notes' });

  // 2. Storyboard overview Markdown + Stitched Contact Sheets
  const storyboardMd = [
    `# Storyboard: ${project.name}`,
    `Target Video Model: **${modelInfo.label}**`,
    ``,
    ...project.scenes.map((scene) => {
      const sceneShots = project.shots.filter((s) => s.sceneId === scene.id);
      return [
        `## Scene ${scene.sequence}: ${scene.title} (${scene.startSec.toFixed(1)}s - ${scene.endSec.toFixed(1)}s)`,
        scene.summary,
        ``,
        ...sceneShots.map(
          (sh) =>
            `- **Shot ${String(sh.sequence).padStart(2, '0')} (${sh.startSec.toFixed(1)}s-${sh.endSec.toFixed(1)}s)** [${sh.provenance.toUpperCase()}]: ${sh.title} — ${sh.description}`
        ),
        ``,
      ].join('\n');
    }),
  ].join('\n');

  textFiles['storyboard/storyboard_overview.md'] = storyboardMd;
  files.push({
    path: 'storyboard/storyboard_overview.md',
    category: 'storyboard',
    description: 'Scene-grouped storyboard overview in Markdown',
  });

  for (const sheet of stitchedSheets) {
    files.push({
      path: sheet.archivePath,
      category: 'storyboard',
      description: sheet.description,
    });
  }

  // 3. Shots & Prompts & Thumbnails
  for (const shot of project.shots) {
    const seq = String(shot.sequence).padStart(3, '0');
    const slug = sanitizeSlug(shot.title);
    const tailoredPrompt = formatPromptForVideoModel(shot, targetVideoModel, project.aspectRatio);
    const shotPath = `shots/shot_${seq}_${slug}.json`;
    textFiles[shotPath] = JSON.stringify(
      {
        id: shot.id,
        sequence: shot.sequence,
        sceneId: shot.sceneId,
        title: shot.title,
        startSec: shot.startSec,
        endSec: shot.endSec,
        durationSec: shot.durationSec,
        provenance: shot.provenance,
        targetVideoModel,
        targetModelPrompt: tailoredPrompt,
        description: shot.description,
        subjectsAndAction: shot.subjectsAndAction,
        framing: shot.framing,
        cameraMovement: shot.cameraMovement,
        cameraProvenance: shot.cameraProvenance,
        lightingStyle: shot.lightingStyle,
        dialogueAudio: shot.dialogueAudio,
        confidenceNotes: shot.confidenceNotes,
        continuityLinks: shot.continuityLinks,
        productionPrompt: shot.productionPrompt,
        modelPrompts: shot.modelPrompts,
      },
      null,
      2
    );
    files.push({ path: shotPath, category: 'shots', description: `Shot #${shot.sequence} structured breakdown` });

    const promptTxtPath = `prompts/shot_${seq}_${slug}.txt`;
    textFiles[promptTxtPath] = [
      `SHOT ${seq}: ${shot.title} (${shot.startSec.toFixed(1)}s - ${shot.endSec.toFixed(1)}s)`,
      `============================================================`,
      `[SELECTED VIDEO MODEL: ${modelInfo.label.toUpperCase()}]`,
      tailoredPrompt,
      ``,
      `[CANONICAL PROMPT]`,
      shot.productionPrompt,
      ``,
      `[VEO VIDEO PROMPT]`,
      shot.modelPrompts.veo,
      ``,
      `[KLING VIDEO PROMPT]`,
      shot.modelPrompts.kling,
      ``,
      `[KEYFRAME IMAGE PROMPT]`,
      shot.modelPrompts.image,
    ].join('\n');
    files.push({
      path: promptTxtPath,
      category: 'prompts',
      description: `Shot #${shot.sequence} prompt formatted for ${modelInfo.shortTag}`,
    });

    if (shot.thumbnailKey) {
      const thumbPath = `storyboard/shot_${seq}_keyframe.jpg`;
      thumbnailCopyTargets.push({ archivePath: thumbPath, fileKey: shot.thumbnailKey, shotId: shot.id });
      files.push({ path: thumbPath, category: 'storyboard', description: `Shot #${shot.sequence} reference keyframe` });
    }
  }

  // 4. Characters
  textFiles['characters/characters.json'] = JSON.stringify(project.characters, null, 2);
  files.push({ path: 'characters/characters.json', category: 'characters', description: 'Character continuity profiles' });

  // 5. Locations
  textFiles['locations/locations.json'] = JSON.stringify(project.locations, null, 2);
  files.push({ path: 'locations/locations.json', category: 'locations', description: 'Location continuity profiles' });

  // 6. Props
  if (project.props.length > 0) {
    textFiles['props/props.json'] = JSON.stringify(project.props, null, 2);
    files.push({ path: 'props/props.json', category: 'props', description: 'Key prop notes and references' });
  }

  // 7. Audio Transcript
  if (project.audioTranscript.length > 0) {
    textFiles['audio/transcript.json'] = JSON.stringify(project.audioTranscript, null, 2);
    textFiles['audio/transcript.txt'] = project.audioTranscript
      .map((l) => `[${l.timestampSec.toFixed(1)}s] ${l.speaker} (${l.provenance}): ${l.text}`)
      .join('\n');
    files.push({ path: 'audio/transcript.json', category: 'audio', description: 'Structured dialogue and sound transcript' });
    files.push({ path: 'audio/transcript.txt', category: 'audio', description: 'Readable dialogue and sound transcript' });
  }

  // 8. Approved / Selected Visual Assets
  for (const asset of includedAssets) {
    const folder =
      asset.targetType === 'character'
        ? 'characters'
        : asset.targetType === 'location'
          ? 'locations'
          : asset.targetType === 'prop'
            ? 'props'
            : 'storyboard';
    const archivePath = `${folder}/asset_${asset.id}_v${asset.versionNumber}_${asset.approvalState}.jpg`;
    assetCopyTargets.push({ archivePath, fileKey: asset.fileKey, assetId: asset.id });
    files.push({
      path: archivePath,
      category: folder,
      description: `${asset.approvalState.toUpperCase()} visual reference (${asset.model})`,
    });
  }

  // 9. Optional Version History
  if (options.includeVersionHistory) {
    const historyDump = project.shots.map((s) => ({
      shotId: s.id,
      sequence: s.sequence,
      title: s.title,
      promptHistory: s.promptHistory,
      editHistory: s.editHistory,
    }));
    textFiles['versions/revision_history.json'] = JSON.stringify(historyDump, null, 2);
    files.push({
      path: 'versions/revision_history.json',
      category: 'versions',
      description: 'Shot edits and prompt version history',
    });
  }

  // 10. Optional Source Video placeholder entry in manifest (actual binary added by ZIP builder)
  if (options.includeSourceVideo && project.sourceMedia) {
    const sourcePath = `source/${sanitizeSlug(project.sourceMedia.fileName)}.mp4`;
    files.push({ path: sourcePath, category: 'source', description: 'Original uploaded reference video' });
  }

  const manifest: ExportManifest = {
    packageVersion: '1.1',
    exportedAt,
    exportMode: 'full',
    targetVideoModel,
    imagesPerSheet,
    project: {
      id: project.id,
      name: project.name,
      clientOrCampaign: project.clientOrCampaign,
      intent: project.intent,
      aspectRatio: project.aspectRatio,
      status: project.status,
    },
    includedOptions: options,
    summary: {
      sceneCount: project.scenes.length,
      shotCount: project.shots.length,
      characterCount: project.characters.length,
      locationCount: project.locations.length,
      propCount: project.props.length,
      includedAssetCount: includedAssets.length,
      stitchedSheetCount: stitchedSheets.length,
      stitchedImageCount: imageItems.length,
    },
    files,
  };

  textFiles['manifest.json'] = JSON.stringify(manifest, null, 2);
  files.push({ path: 'manifest.json', category: 'manifest', description: 'Machine-readable package manifest' });

  return { manifest, textFiles, assetCopyTargets, thumbnailCopyTargets, stitchedSheets };
}

/**
 * Validates that no internal secrets or private logs appear in export text files.
 */
export function validateExportSafety(textFiles: Record<string, string>): { safe: boolean; reason?: string } {
  const forbiddenPatterns = [/GEMINI_API_KEY/i, /AIza[0-9A-Za-z_-]{20,}/, /passwordHash/i];
  for (const [filePath, content] of Object.entries(textFiles)) {
    for (const pattern of forbiddenPatterns) {
      if (pattern.test(content)) {
        return { safe: false, reason: `Sensitive pattern detected in ${filePath}` };
      }
    }
  }
  return { safe: true };
}
