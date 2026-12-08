import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { createInitialCreditAccount } from '../credits-engine';
import { normalizePlanId } from '../pricing';
import { buildModelPromptVariants } from '../storyboard-ops';
import type { DatabaseState, Project, User } from '../types';

const DATA_ROOT = path.resolve(process.cwd(), '.data');
const DB_PATH = path.join(DATA_ROOT, 'db.json');
export const STORAGE_ROOT = path.join(DATA_ROOT, 'storage');
export const SAMPLE_VIDEO_PATH = path.join(DATA_ROOT, 'samples', 'nocturne_espresso_sample.mp4');

const globalForStore = globalThis as unknown as {
  __frameledgerMutex?: Promise<void>;
  __frameledgerDbCache?: DatabaseState;
};

export function resolveSafeStoragePath(relativeKey: string): string {
  const normalized = relativeKey.replace(/^\/+/, '');
  const resolved = path.resolve(STORAGE_ROOT, normalized);
  if (!resolved.startsWith(STORAGE_ROOT + path.sep)) {
    throw new Error('Invalid storage path.');
  }
  return resolved;
}

export async function ensureStorageDir(relativeDir: string): Promise<string> {
  const resolved = resolveSafeStoragePath(relativeDir);
  await fs.mkdir(resolved, { recursive: true });
  return resolved;
}

export async function writeStorageFile(relativeKey: string, data: Buffer | Uint8Array): Promise<string> {
  const fullPath = resolveSafeStoragePath(relativeKey);
  await fs.mkdir(path.dirname(fullPath), { recursive: true });
  await fs.writeFile(fullPath, data);
  return fullPath;
}

export async function readStorageFile(relativeKey: string): Promise<Buffer> {
  const fullPath = resolveSafeStoragePath(relativeKey);
  return fs.readFile(fullPath);
}

export async function storageFileExists(relativeKey: string): Promise<boolean> {
  try {
    const fullPath = resolveSafeStoragePath(relativeKey);
    await fs.access(fullPath);
    return true;
  } catch {
    return false;
  }
}

export async function seedSampleProjectForUser(userId: string): Promise<Project> {
  const projectId = `proj_${crypto.randomUUID().slice(0, 8)}`;
  const ts = new Date().toISOString();

  // Copy demo images and sample video into user's private project storage so access checks apply cleanly
  const demoPairs: { srcPublic: string; destKey: string }[] = [
    {
      srcPublic: path.resolve(process.cwd(), 'public', 'demo', 'shot_cafe_exterior_1796549997179.jpg'),
      destKey: `projects/${projectId}/frames/shot_001.jpg`,
    },
    {
      srcPublic: path.resolve(process.cwd(), 'public', 'demo', 'loc_artisan_roastery_1796549998351.jpg'),
      destKey: `projects/${projectId}/frames/shot_002.jpg`,
    },
    {
      srcPublic: path.resolve(process.cwd(), 'public', 'demo', 'char_lead_barista_1796549997123.jpg'),
      destKey: `projects/${projectId}/frames/shot_003.jpg`,
    },
    {
      srcPublic: path.resolve(process.cwd(), 'public', 'demo', 'shot_barista_pour_1796549997515.jpg'),
      destKey: `projects/${projectId}/frames/shot_004.jpg`,
    },
    {
      srcPublic: path.resolve(process.cwd(), 'public', 'demo', 'char_lead_barista_1796549997123.jpg'),
      destKey: `projects/${projectId}/assets/asset_char_1.jpg`,
    },
    {
      srcPublic: path.resolve(process.cwd(), 'public', 'demo', 'loc_artisan_roastery_1796549998351.jpg'),
      destKey: `projects/${projectId}/assets/asset_loc_1.jpg`,
    },
    {
      srcPublic: path.resolve(process.cwd(), 'public', 'demo', 'shot_barista_pour_1796549997515.jpg'),
      destKey: `projects/${projectId}/assets/asset_shot_4.jpg`,
    },
  ];

  for (const pair of demoPairs) {
    try {
      const buf = await fs.readFile(pair.srcPublic);
      await writeStorageFile(pair.destKey, buf);
    } catch {
      // Ignore if demo asset not present in unusual test environment
    }
  }

  const sourceVideoKey = `projects/${projectId}/source/nocturne_espresso_sample.mp4`;
  let sampleVideoSize = 795000;
  try {
    const vidBuf = await fs.readFile(SAMPLE_VIDEO_PATH);
    sampleVideoSize = vidBuf.byteLength;
    await writeStorageFile(sourceVideoKey, vidBuf);
  } catch {
    // Ignore if sample video not generated
  }

  const charId = `char_${crypto.randomUUID().slice(0, 8)}`;
  const locId = `loc_${crypto.randomUUID().slice(0, 8)}`;
  const scene1Id = `sc_${crypto.randomUUID().slice(0, 8)}`;
  const scene2Id = `sc_${crypto.randomUUID().slice(0, 8)}`;

  const s1Id = `shot_${crypto.randomUUID().slice(0, 8)}`;
  const s2Id = `shot_${crypto.randomUUID().slice(0, 8)}`;
  const s3Id = `shot_${crypto.randomUUID().slice(0, 8)}`;
  const s4Id = `shot_${crypto.randomUUID().slice(0, 8)}`;

  const p1 =
    'Wide exterior shot from across a rain-slicked dusk street looking into a warm amber-lit espresso bar window, dark wet pavement reflections, subtle natural handheld breathing';
  const p2 =
    'Wide interior establishing shot of a minimalist concrete and warm oak coffee bar with brushed brass espresso machine and floor-to-ceiling twilight windows';
  const p3 =
    'Medium close-up portrait of a focused female barista in her late 20s wearing a charcoal canvas apron over an off-white linen shirt, soft natural side window light';
  const p4 =
    'Tight close-up of hands pouring steamed milk from a steel pitcher into a matte dark stoneware cup on slate counter, warm tungsten rim light, gentle steam rising';

  const assetCharId = `asset_${crypto.randomUUID().slice(0, 8)}`;
  const assetLocId = `asset_${crypto.randomUUID().slice(0, 8)}`;
  const assetShot4Id = `asset_${crypto.randomUUID().slice(0, 8)}`;

  return {
    id: projectId,
    ownerId: userId,
    name: 'Nocturne Espresso — 12s Commercial Breakdown',
    clientOrCampaign: 'Nocturne Roasters (Sample Reference)',
    intent: 'Reverse engineer lighting, camera framing, and continuity references for a 16:9 brand film.',
    targetFormat: 'Commercial Spot (16:9)',
    aspectRatio: '16:9',
    status: 'needs_review',
    archived: false,
    sourceMedia: {
      fileKey: sourceVideoKey,
      fileName: 'nocturne_espresso_sample.mp4',
      mimeType: 'video/mp4',
      sizeBytes: sampleVideoSize,
      durationSec: 12,
      width: 1280,
      height: 720,
      fps: 24,
      hasAudio: true,
      uploadedAt: ts,
      isSample: true,
    },
    scenes: [
      {
        id: scene1Id,
        sequence: 1,
        title: 'Street Arrival & Space Establishment',
        startSec: 0,
        endSec: 6,
        summary: 'Transitions from rainy twilight street exterior into the warm concrete-and-oak espresso bar.',
      },
      {
        id: scene2Id,
        sequence: 2,
        title: 'Craftsperson & Pour Detail',
        startSec: 6,
        endSec: 12,
        summary: 'Introduces the lead barista before cutting to an intimate close-up of latte art service.',
      },
    ],
    shots: [
      {
        id: s1Id,
        sequence: 1,
        sceneId: scene1Id,
        title: 'Rainy Storefront Exterior',
        startSec: 0,
        endSec: 3,
        durationSec: 3,
        description:
          'Rain-slicked city street at dusk looking toward a warmly lit corner coffee shop window with silhouettes seated inside.',
        subjectsAndAction: 'Pedestrians with umbrellas on wet asphalt; warm interior window glow with two patrons and barista visible.',
        framing: 'Wide exterior establishing shot, slight diagonal angle across street',
        cameraMovement: 'Static tripod or subtle handheld settle (Inferred from still frame)',
        cameraProvenance: 'inferred',
        lightingStyle: 'Cool twilight blue ambient street light contrasting with 2700K warm tungsten interior spill',
        dialogueAudio: 'Soft ambient rain and muted street hum',
        productionPrompt: p1,
        modelPrompts: buildModelPromptVariants(p1, 'Wide exterior establishing', 'Static / subtle settle', 'Cool dusk vs warm tungsten'),
        provenance: 'observed',
        confidenceNotes: 'Exterior street layout is visible; exact focal length and off-camera sidewalk traffic are inferred.',
        continuityLinks: { characterIds: [charId], locationIds: [locId], propNames: ['Storefront illuminated sign'] },
        thumbnailKey: `projects/${projectId}/frames/shot_001.jpg`,
        storyboardAssetIds: [],
        promptHistory: [
          {
            id: `prev_${crypto.randomUUID().slice(0, 8)}`,
            version: 1,
            canonicalPrompt: p1,
            modelVariants: buildModelPromptVariants(p1, 'Wide exterior establishing', 'Static / subtle settle', 'Cool dusk vs warm tungsten'),
            authorType: 'ai',
            authorName: 'Video Analyst (gemini-4-hydrogen)',
            note: 'Initial extraction from reference clip',
            createdAt: ts,
          },
        ],
        editHistory: [],
      },
      {
        id: s2Id,
        sequence: 2,
        sceneId: scene1Id,
        title: 'Roastery Interior Wide',
        startSec: 3,
        endSec: 6,
        durationSec: 3,
        description:
          'Inside the minimalist concrete and warm oak espresso bar as baristas work behind a brushed brass espresso machine.',
        subjectsAndAction: 'Baristas preparing drinks at counter; seated guests beside tall glass twilight windows.',
        framing: 'Wide interior three-quarter shot showing full bar geometry',
        cameraMovement: 'Slow push-in implied by spatial depth (Inferred)',
        cameraProvenance: 'inferred',
        lightingStyle: 'Warm pendant bulbs balanced with cool blue twilight through tall glass windows',
        dialogueAudio: 'Espresso steam hiss and quiet room tone',
        productionPrompt: p2,
        modelPrompts: buildModelPromptVariants(p2, 'Wide interior three-quarter', 'Slow push-in (inferred)', 'Warm pendants + blue twilight'),
        provenance: 'observed',
        confidenceNotes: 'Counter materials and brass machine are observed; rear prep kitchen behind oak wall is unseen.',
        continuityLinks: { characterIds: [charId], locationIds: [locId], propNames: ['Brass espresso machine'] },
        thumbnailKey: `projects/${projectId}/frames/shot_002.jpg`,
        storyboardAssetIds: [assetLocId],
        approvedAssetId: assetLocId,
        promptHistory: [
          {
            id: `prev_${crypto.randomUUID().slice(0, 8)}`,
            version: 1,
            canonicalPrompt: p2,
            modelVariants: buildModelPromptVariants(p2, 'Wide interior three-quarter', 'Slow push-in (inferred)', 'Warm pendants + blue twilight'),
            authorType: 'ai',
            authorName: 'Video Analyst (gemini-4-hydrogen)',
            note: 'Initial extraction from reference clip',
            createdAt: ts,
          },
        ],
        editHistory: [],
      },
      {
        id: s3Id,
        sequence: 3,
        sceneId: scene2Id,
        title: 'Lead Barista Portrait',
        startSec: 6,
        endSec: 9,
        durationSec: 3,
        description:
          'Quiet character beat of the lead barista seated in soft window light wearing a charcoal canvas apron with pocket notebook.',
        subjectsAndAction: 'Lead barista looking calmly toward camera with hands folded.',
        framing: 'Medium portrait, eye-level, centered composition',
        cameraMovement: 'Locked-off static camera',
        cameraProvenance: 'observed',
        lightingStyle: 'Soft diffused north window key light, gentle natural falloff',
        dialogueAudio: 'Quiet breath / room tone',
        productionPrompt: p3,
        modelPrompts: buildModelPromptVariants(p3, 'Medium eye-level portrait', 'Locked-off static', 'Soft diffused window light'),
        provenance: 'observed',
        confidenceNotes: 'Front wardrobe and facial features observed; back of apron and lower staging area inferred.',
        continuityLinks: { characterIds: [charId], locationIds: [locId], propNames: ['Charcoal canvas apron', 'Pocket notebook'] },
        thumbnailKey: `projects/${projectId}/frames/shot_003.jpg`,
        storyboardAssetIds: [assetCharId],
        approvedAssetId: assetCharId,
        promptHistory: [
          {
            id: `prev_${crypto.randomUUID().slice(0, 8)}`,
            version: 1,
            canonicalPrompt: p3,
            modelVariants: buildModelPromptVariants(p3, 'Medium eye-level portrait', 'Locked-off static', 'Soft diffused window light'),
            authorType: 'ai',
            authorName: 'Video Analyst (gemini-4-hydrogen)',
            note: 'Initial extraction from reference clip',
            createdAt: ts,
          },
        ],
        editHistory: [],
      },
      {
        id: s4Id,
        sequence: 4,
        sceneId: scene2Id,
        title: 'Stoneware Latte Pour Close-Up',
        startSec: 9,
        endSec: 12,
        durationSec: 3,
        description:
          'Tactile close-up of steamed milk poured from a brushed steel pitcher into a matte dark stoneware cup on dark slate.',
        subjectsAndAction: 'Hands steady the stoneware cup while pouring a microfoam rosetta pattern.',
        framing: 'Tight close-up, high 35-degree tabletop angle',
        cameraMovement: 'Micro handheld float tracking pitcher tilt',
        cameraProvenance: 'inferred',
        lightingStyle: 'Warm tungsten rim light catching steam and ceramic texture against dark slate',
        dialogueAudio: 'Soft liquid pour',
        productionPrompt: p4,
        modelPrompts: buildModelPromptVariants(p4, 'Tight tabletop close-up', 'Micro handheld float', 'Warm tungsten rim light'),
        provenance: 'observed',
        confidenceNotes: 'Cup texture and pour action observed; bartender upper expression out of frame.',
        continuityLinks: { characterIds: [charId], locationIds: [locId], propNames: ['Steel milk pitcher', 'Matte stoneware cup'] },
        thumbnailKey: `projects/${projectId}/frames/shot_004.jpg`,
        storyboardAssetIds: [assetShot4Id],
        approvedAssetId: assetShot4Id,
        promptHistory: [
          {
            id: `prev_${crypto.randomUUID().slice(0, 8)}`,
            version: 1,
            canonicalPrompt: p4,
            modelVariants: buildModelPromptVariants(p4, 'Tight tabletop close-up', 'Micro handheld float', 'Warm tungsten rim light'),
            authorType: 'ai',
            authorName: 'Video Analyst (gemini-4-hydrogen)',
            note: 'Initial extraction from reference clip',
            createdAt: ts,
          },
        ],
        editHistory: [],
      },
    ],
    characters: [
      {
        id: charId,
        name: 'Elena — Lead Barista',
        role: 'Principal Subject',
        appearance: 'Woman in her late 20s, dark hair loosely tied back, understated natural skin and subtle gold hoop earrings.',
        wardrobe: 'Charcoal washed-canvas apron with chest pocket notebook and brass pen over crisp off-white linen button-down shirt.',
        keyTraits: ['Focused calm demeanor', 'Charcoal canvas apron', 'Off-white linen shirt', 'Pocket notebook'],
        continuityConstraints: 'Keep charcoal apron pocket contents and rolled linen sleeves consistent across interior and pour shots.',
        provenance: 'observed',
        linkedShotIds: [s1Id, s2Id, s3Id, s4Id],
        assetIds: [assetCharId],
        approvedAssetId: assetCharId,
      },
    ],
    locations: [
      {
        id: locId,
        name: 'Nocturne Concrete & Oak Roastery',
        environmentType: 'Interior / Twilight Urban Storefront',
        lightingAndAtmosphere: 'Warm 2700K brass pendant bulbs balanced against deep blue dusk street light through tall glass frontage.',
        architecturalDetails: 'Poured concrete walls, warm white oak bar top and shelving, brushed brass multi-group espresso machine.',
        continuityConstraints: 'Maintain concrete backdrop texture, brass espresso machine placement left-center, and warm-cool color contrast.',
        provenance: 'observed',
        linkedShotIds: [s1Id, s2Id, s3Id, s4Id],
        assetIds: [assetLocId],
        approvedAssetId: assetLocId,
      },
    ],
    props: [
      {
        id: `prop_${crypto.randomUUID().slice(0, 8)}`,
        name: 'Matte Black Stoneware Cup',
        description: 'Hand-thrown dark ceramic espresso cup resting on dark slate slab.',
        provenance: 'observed',
        linkedShotIds: [s4Id],
        assetIds: [],
      },
    ],
    assets: [
      {
        id: assetCharId,
        projectId,
        targetType: 'character',
        targetId: charId,
        fileKey: `projects/${projectId}/assets/asset_char_1.jpg`,
        promptUsed: 'Character continuity portrait for Elena — Lead Barista in charcoal canvas apron and linen shirt',
        model: 'gemini-3.1-flash-lite-image',
        provider: 'google-genai',
        aspectRatio: '1:1',
        quality: 'standard',
        costCredits: 5,
        approvalState: 'approved',
        isFavorite: true,
        versionNumber: 1,
        createdAt: ts,
        createdBy: 'ai',
      },
      {
        id: assetLocId,
        projectId,
        targetType: 'location',
        targetId: locId,
        fileKey: `projects/${projectId}/assets/asset_loc_1.jpg`,
        promptUsed: 'Location design reference for Nocturne Concrete & Oak Roastery at twilight',
        model: 'gemini-3.1-flash-lite-image',
        provider: 'google-genai',
        aspectRatio: '16:9',
        quality: 'standard',
        costCredits: 5,
        approvalState: 'approved',
        isFavorite: true,
        versionNumber: 1,
        createdAt: ts,
        createdBy: 'ai',
      },
      {
        id: assetShot4Id,
        projectId,
        targetType: 'shot',
        targetId: s4Id,
        fileKey: `projects/${projectId}/assets/asset_shot_4.jpg`,
        promptUsed: p4,
        model: 'gemini-3.1-flash-lite-image',
        provider: 'google-genai',
        aspectRatio: '16:9',
        quality: 'standard',
        costCredits: 5,
        approvalState: 'approved',
        isFavorite: false,
        versionNumber: 1,
        createdAt: ts,
        createdBy: 'ai',
      },
    ],
    audioTranscript: [
      {
        id: `aud_1`,
        timestampSec: 0.5,
        speaker: 'Ambient',
        text: 'Light evening rainfall on pavement and distant city traffic.',
        provenance: 'inferred',
      },
      {
        id: `aud_2`,
        timestampSec: 9.2,
        speaker: 'SFX',
        text: 'Soft steamed milk pour into stoneware cup.',
        provenance: 'observed',
      },
    ],
    createdAt: ts,
    updatedAt: ts,
  };
}

async function initEmptyDb(): Promise<DatabaseState> {
  await fs.mkdir(DATA_ROOT, { recursive: true });
  await fs.mkdir(STORAGE_ROOT, { recursive: true });
  return {
    users: [],
    creditAccounts: [],
    creditTransactions: [],
    projects: [],
    jobs: [],
    auditEvents: [],
    supportTickets: [],
    paymentRecords: [],
  };
}

export async function readDb(): Promise<DatabaseState> {
  if (globalForStore.__frameledgerDbCache) {
    return globalForStore.__frameledgerDbCache;
  }
  try {
    const raw = await fs.readFile(DB_PATH, 'utf8');
    const parsed = JSON.parse(raw) as DatabaseState;
    globalForStore.__frameledgerDbCache = parsed;
    return parsed;
  } catch {
    const empty = await initEmptyDb();
    globalForStore.__frameledgerDbCache = empty;
    await persistDb(empty);
    return empty;
  }
}

async function persistDb(db: DatabaseState): Promise<void> {
  await fs.mkdir(DATA_ROOT, { recursive: true });
  const tmpPath = `${DB_PATH}.${process.pid}.${Date.now()}.tmp`;
  await fs.writeFile(tmpPath, JSON.stringify(db, null, 2), 'utf8');
  await fs.rename(tmpPath, DB_PATH);
  globalForStore.__frameledgerDbCache = db;
}

/**
 * Runs an atomic read-modify-write transaction serialized by an in-process mutex.
 */
export async function mutateDb<T>(fn: (db: DatabaseState) => Promise<T> | T): Promise<T> {
  const prev = globalForStore.__frameledgerMutex ?? Promise.resolve();
  let release!: () => void;
  const next = new Promise<void>((res) => {
    release = res;
  });
  globalForStore.__frameledgerMutex = prev.then(() => next);

  await prev;
  try {
    const db = await readDb();
    const result = await fn(db);
    await persistDb(db);
    return result;
  } finally {
    release();
  }
}

export function getPublicUser(user: User) {
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    role: user.role,
    status: user.status,
    planId: user.role === 'admin' ? ('team' as const) : normalizePlanId(user.planId),
    authProvider: user.authProvider,
    emailVerified: user.emailVerified ?? true,
    paidSubscription: user.paidSubscription,
    createdAt: user.createdAt,
  };
}

export function createSeedAccountIfNeeded(db: DatabaseState, user: User, credits: number) {
  const existing = db.creditAccounts.find((a) => a.userId === user.id);
  if (!existing) {
    db.creditAccounts.push(createInitialCreditAccount(user.id, credits));
  }
}
