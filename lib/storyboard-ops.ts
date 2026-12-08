import type { Project, PromptRevision, Shot } from './types';

function shortId(): string {
  return globalThis.crypto.randomUUID().slice(0, 8);
}

function roundTime(n: number): number {
  return Math.round(n * 100) / 100;
}

export function formatTimecode(seconds: number): string {
  const safe = Math.max(0, seconds);
  const mins = Math.floor(safe / 60);
  const secs = Math.floor(safe % 60);
  const ms = Math.round((safe - Math.floor(safe)) * 10);
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${ms}`;
}

export function resequenceShots(shots: Shot[]): Shot[] {
  return shots.map((shot, idx) => ({
    ...shot,
    sequence: idx + 1,
  }));
}

export function updateShotFields(
  shots: Shot[],
  shotId: string,
  patch: Partial<
    Pick<
      Shot,
      | 'title'
      | 'description'
      | 'subjectsAndAction'
      | 'framing'
      | 'cameraMovement'
      | 'lightingStyle'
      | 'dialogueAudio'
      | 'productionPrompt'
      | 'confidenceNotes'
      | 'continuityLinks'
    >
  >,
  authorName = 'Creator'
): Shot[] {
  const ts = new Date().toISOString();
  return shots.map((shot) => {
    if (shot.id !== shotId) return shot;

    const editHistory = [...shot.editHistory];
    const trackField = (field: string, prev: string, next: string | undefined) => {
      if (next !== undefined && next !== prev) {
        editHistory.unshift({
          id: `edit_${shortId()}`,
          field,
          previousValue: prev,
          newValue: next,
          authorType: 'user',
          createdAt: ts,
        });
      }
    };

    trackField('title', shot.title, patch.title);
    trackField('description', shot.description, patch.description);
    trackField('subjectsAndAction', shot.subjectsAndAction, patch.subjectsAndAction);
    trackField('framing', shot.framing, patch.framing);
    trackField('cameraMovement', shot.cameraMovement, patch.cameraMovement);
    trackField('lightingStyle', shot.lightingStyle, patch.lightingStyle);
    trackField('dialogueAudio', shot.dialogueAudio, patch.dialogueAudio);
    trackField('productionPrompt', shot.productionPrompt, patch.productionPrompt);

    let promptHistory = [...shot.promptHistory];
    let modelPrompts = { ...shot.modelPrompts };
    if (patch.productionPrompt !== undefined && patch.productionPrompt !== shot.productionPrompt) {
      const nextVersion = (promptHistory[0]?.version ?? 0) + 1;
      modelPrompts = buildModelPromptVariants(
        patch.productionPrompt,
        shot.framing,
        shot.cameraMovement,
        shot.lightingStyle
      );
      const rev: PromptRevision = {
        id: `prev_${shortId()}`,
        version: nextVersion,
        canonicalPrompt: patch.productionPrompt,
        modelVariants: modelPrompts,
        authorType: 'user',
        authorName,
        note: 'Manual prompt edit',
        createdAt: ts,
      };
      promptHistory = [rev, ...promptHistory];
    }

    return {
      ...shot,
      ...patch,
      provenance: 'user_defined',
      cameraProvenance:
        patch.cameraMovement !== undefined && patch.cameraMovement !== shot.cameraMovement
          ? 'user_defined'
          : shot.cameraProvenance,
      modelPrompts,
      promptHistory,
      editHistory: editHistory.slice(0, 30),
    };
  });
}

export function buildModelPromptVariants(
  canonical: string,
  framing: string,
  cameraMovement: string,
  lighting: string
) {
  return {
    veo: `${canonical}. Framing: ${framing}. Camera motion: ${cameraMovement}. Lighting: ${lighting}. Natural temporal continuity, photorealistic motion.`,
    kling: `[Shot Prompt] ${canonical} | Composition: ${framing} | Camera: ${cameraMovement} | Lighting & Palette: ${lighting} | Smooth physical motion`,
    image: `${canonical}, ${framing}, ${lighting}, still keyframe reference, high detail, balanced composition`,
  };
}

export function splitShotAtMidpoint(shots: Shot[], shotId: string): Shot[] {
  const index = shots.findIndex((s) => s.id === shotId);
  if (index === -1) throw new Error('Shot not found.');

  const target = shots[index];
  const duration = Math.max(0.4, target.endSec - target.startSec);
  const mid = roundTime(target.startSec + duration / 2);

  const firstHalf: Shot = {
    ...target,
    title: `${target.title} (Part A)`,
    endSec: mid,
    durationSec: roundTime(mid - target.startSec),
    provenance: 'user_defined',
  };

  const secondHalf: Shot = {
    ...target,
    id: `shot_${shortId()}`,
    title: `${target.title} (Part B)`,
    startSec: mid,
    durationSec: roundTime(target.endSec - mid),
    provenance: 'user_defined',
    storyboardAssetIds: [],
    approvedAssetId: undefined,
    promptHistory: target.promptHistory.slice(0, 1),
    editHistory: [],
  };

  const next = [...shots.slice(0, index), firstHalf, secondHalf, ...shots.slice(index + 1)];
  return resequenceShots(next);
}

export function mergeWithNextShot(shots: Shot[], shotId: string): Shot[] {
  const index = shots.findIndex((s) => s.id === shotId);
  if (index === -1 || index >= shots.length - 1) {
    throw new Error('Cannot merge: no adjacent following shot.');
  }
  const current = shots[index];
  const nextShot = shots[index + 1];

  const mergedDescription = `${current.description} ${nextShot.description}`.trim();
  const mergedPrompt = `${current.productionPrompt}. Continues into: ${nextShot.productionPrompt}`.trim();

  const merged: Shot = {
    ...current,
    title: `${current.title} + ${nextShot.title}`,
    endSec: Math.max(current.endSec, nextShot.endSec),
    durationSec: roundTime(Math.max(current.endSec, nextShot.endSec) - current.startSec),
    description: mergedDescription,
    subjectsAndAction: `${current.subjectsAndAction}; ${nextShot.subjectsAndAction}`,
    dialogueAudio: [current.dialogueAudio, nextShot.dialogueAudio].filter(Boolean).join(' / '),
    productionPrompt: mergedPrompt,
    modelPrompts: buildModelPromptVariants(
      mergedPrompt,
      current.framing,
      current.cameraMovement,
      current.lightingStyle
    ),
    continuityLinks: {
      characterIds: Array.from(
        new Set([...current.continuityLinks.characterIds, ...nextShot.continuityLinks.characterIds])
      ),
      locationIds: Array.from(
        new Set([...current.continuityLinks.locationIds, ...nextShot.continuityLinks.locationIds])
      ),
      propNames: Array.from(
        new Set([...current.continuityLinks.propNames, ...nextShot.continuityLinks.propNames])
      ),
    },
    provenance: 'user_defined',
  };

  const next = [...shots.slice(0, index), merged, ...shots.slice(index + 2)];
  return resequenceShots(next);
}

export function moveShot(shots: Shot[], shotId: string, direction: 'up' | 'down'): Shot[] {
  const index = shots.findIndex((s) => s.id === shotId);
  if (index === -1) return shots;
  const swapIndex = direction === 'up' ? index - 1 : index + 1;
  if (swapIndex < 0 || swapIndex >= shots.length) return shots;

  const copy = [...shots];
  const temp = copy[index];
  copy[index] = copy[swapIndex];
  copy[swapIndex] = temp;
  return resequenceShots(copy);
}

export function addManualShot(
  shots: Shot[],
  sceneId: string,
  params?: { title?: string; startSec?: number; endSec?: number }
): Shot[] {
  const lastEnd = shots.length > 0 ? shots[shots.length - 1].endSec : 0;
  const startSec = params?.startSec ?? lastEnd;
  const endSec = params?.endSec ?? roundTime(startSec + 3);
  const ts = new Date().toISOString();
  const canonicalPrompt = 'Medium shot, neutral natural lighting, subject framed cleanly';

  const newShot: Shot = {
    id: `shot_${shortId()}`,
    sequence: shots.length + 1,
    sceneId,
    title: params?.title || `Manual Shot ${shots.length + 1}`,
    startSec,
    endSec,
    durationSec: roundTime(Math.max(0.5, endSec - startSec)),
    description: 'User-added storyboard shot.',
    subjectsAndAction: 'Define visible subjects and action.',
    framing: 'Medium shot, eye-level',
    cameraMovement: 'Static',
    cameraProvenance: 'user_defined',
    lightingStyle: 'Natural ambient light',
    dialogueAudio: '',
    productionPrompt: canonicalPrompt,
    modelPrompts: buildModelPromptVariants(
      canonicalPrompt,
      'Medium shot, eye-level',
      'Static',
      'Natural ambient light'
    ),
    provenance: 'user_defined',
    confidenceNotes: 'Manually inserted by creator.',
    continuityLinks: { characterIds: [], locationIds: [], propNames: [] },
    storyboardAssetIds: [],
    promptHistory: [
      {
        id: `prev_${shortId()}`,
        version: 1,
        canonicalPrompt,
        modelVariants: buildModelPromptVariants(
          canonicalPrompt,
          'Medium shot, eye-level',
          'Static',
          'Natural ambient light'
        ),
        authorType: 'user',
        authorName: 'Creator',
        note: 'Initial manual shot',
        createdAt: ts,
      },
    ],
    editHistory: [],
  };

  return resequenceShots([...shots, newShot]);
}

export function deleteShot(shots: Shot[], shotId: string): Shot[] {
  return resequenceShots(shots.filter((s) => s.id !== shotId));
}

export function validateShotTimestamps(shots: Shot[]): { valid: boolean; issues: string[] } {
  const issues: string[] = [];
  for (const shot of shots) {
    if (shot.endSec <= shot.startSec) {
      issues.push(`Shot #${shot.sequence} (${shot.title}) has invalid time range.`);
    }
    if (!shot.description.trim()) {
      issues.push(`Shot #${shot.sequence} (${shot.title}) is missing a description.`);
    }
  }
  return { valid: issues.length === 0, issues };
}

export function computeExportReadiness(project: Project) {
  const approvedAssets = project.assets.filter((a) => a.approvalState === 'approved');
  const draftAssets = project.assets.filter((a) => a.approvalState === 'draft');
  return {
    hasShots: project.shots.length > 0,
    shotCount: project.shots.length,
    approvedAssetCount: approvedAssets.length,
    draftAssetCount: draftAssets.length,
    characterCount: project.characters.length,
    locationCount: project.locations.length,
    ready: project.shots.length > 0,
  };
}
