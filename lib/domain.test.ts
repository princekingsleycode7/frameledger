import test from 'node:test';
import assert from 'node:assert/strict';
import {
  captureReservedCredits,
  createInitialCreditAccount,
  getCreditBreakdown,
  grantCredits,
  refundReservedCredits,
  reserveCredits,
} from './credits-engine';
import { calculateOperationCredits } from './pricing';
import {
  addManualShot,
  mergeWithNextShot,
  moveShot,
  splitShotAtMidpoint,
  updateShotFields,
  validateShotTimestamps,
} from './storyboard-ops';
import { buildProjectExportPlan, validateExportSafety } from './export-manifest';
import type { CreditTransaction, Project, Shot } from './types';

test('credit engine reserves subscription credits first, captures, and prevents duplicate charges', () => {
  let account = createInitialCreditAccount('u1', 30);
  const txs: CreditTransaction[] = [];

  // Top-up purchased credits
  const grantRes = grantCredits(account, txs, {
    amount: 100,
    source: 'purchased',
    reason: 'Top-up 100',
    operationType: 'top_up',
    idempotencyKey: 'topup_1',
    actorId: 'u1',
    actorRole: 'creator',
  });
  account = grantRes.account;
  if (grantRes.transaction) txs.push(grantRes.transaction);

  // Duplicate top-up with same key must be deduplicated
  const dupGrant = grantCredits(account, txs, {
    amount: 100,
    source: 'purchased',
    reason: 'Top-up 100',
    operationType: 'top_up',
    idempotencyKey: 'topup_1',
    actorId: 'u1',
    actorRole: 'creator',
  });
  assert.equal(dupGrant.deduplicated, true);
  assert.equal(dupGrant.account.availableBalance, 130);

  // Reserve 40 credits -> should consume 30 subscription + 10 purchased
  const res1 = reserveCredits(account, txs, {
    amount: 40,
    operationType: 'video_analysis',
    jobId: 'job_1',
    projectId: 'proj_1',
    reason: 'Video breakdown',
    idempotencyKey: 'res_job_1',
    actorId: 'u1',
  });
  account = res1.account;
  if (res1.transaction) txs.push(res1.transaction);

  const breakdown = getCreditBreakdown(account);
  assert.equal(breakdown.availableBalance, 90);
  assert.equal(breakdown.reservedBalance, 40);
  assert.equal(breakdown.subscriptionCredits, 0);
  assert.equal(breakdown.purchasedCredits, 90);

  // Duplicate reservation with same idempotencyKey does not double-charge
  const dupRes = reserveCredits(account, txs, {
    amount: 40,
    operationType: 'video_analysis',
    jobId: 'job_1',
    projectId: 'proj_1',
    reason: 'Video breakdown',
    idempotencyKey: 'res_job_1',
    actorId: 'u1',
  });
  assert.equal(dupRes.deduplicated, true);
  assert.equal(dupRes.account.availableBalance, 90);

  // Capture reservation
  const cap = captureReservedCredits(account, txs, {
    amount: 40,
    operationType: 'video_analysis',
    jobId: 'job_1',
    projectId: 'proj_1',
    reason: 'Analysis completed',
    idempotencyKey: 'cap_job_1',
  });
  account = cap.account;
  assert.equal(account.availableBalance, 90);
  assert.equal(account.reservedBalance, 0);
});

test('credit engine refunds reserved credits on failed job', () => {
  let account = createInitialCreditAccount('u2', 50);
  const txs: CreditTransaction[] = [];

  const res = reserveCredits(account, txs, {
    amount: 15,
    operationType: 'image_generation',
    jobId: 'job_fail',
    projectId: 'proj_1',
    reason: 'Generate shot keyframe',
    idempotencyKey: 'res_fail_1',
    actorId: 'u2',
  });
  account = res.account;
  if (res.transaction) txs.push(res.transaction);
  assert.equal(account.availableBalance, 35);
  assert.equal(account.reservedBalance, 15);

  const refund = refundReservedCredits(account, txs, {
    amount: 15,
    operationType: 'image_generation',
    jobId: 'job_fail',
    projectId: 'proj_1',
    reason: 'Provider error auto-refund',
    idempotencyKey: 'ref_fail_1',
    actorId: 'system',
    actorRole: 'system',
    fromReservation: true,
  });
  assert.equal(refund.account.availableBalance, 50);
  assert.equal(refund.account.reservedBalance, 0);
});

test('pricing calculator enforces server-side tariff and free zip export', () => {
  const stdAnalysis = calculateOperationCredits({
    operation: 'video_analysis',
    durationSec: 300, // 5 min
    analysisProfile: 'standard',
  });
  assert.equal(stdAnalysis.credits, 60); // 5 min * 12 cr/min

  const detailedAnalysis = calculateOperationCredits({
    operation: 'video_analysis',
    durationSec: 75,
    analysisProfile: 'detailed_audio',
  });
  assert.equal(detailedAnalysis.credits, 36); // ceil(75/60)=2 min * 18 cr/min

  const stdImg = calculateOperationCredits({
    operation: 'image_generation',
    imageModel: 'gemini-3.1-flash-lite-image',
    imageQuality: 'standard',
  });
  assert.equal(stdImg.credits, 8);

  const highImg = calculateOperationCredits({
    operation: 'image_generation',
    imageModel: 'gemini-nano-banana-2.1',
    imageQuality: 'high',
  });
  assert.equal(highImg.credits, 12);

  const zip = calculateOperationCredits({ operation: 'zip_export' });
  assert.equal(zip.credits, 0);
});

test('storyboard operations edit single shot, preserve history, split, merge, and reorder', () => {
  let shots: Shot[] = addManualShot([], 'scene_1', {
    title: 'Opening Street',
    startSec: 0,
    endSec: 4,
  });
  shots = addManualShot(shots, 'scene_1', {
    title: 'Barista Pour',
    startSec: 4,
    endSec: 8,
  });

  // Update only shot 1 prompt -> preserves version history & leaves shot 2 untouched
  const shot1Id = shots[0].id;
  shots = updateShotFields(shots, shot1Id, {
    productionPrompt: 'Rainy street tracking shot, 35mm lens feel, warm neon spill',
  });
  assert.equal(shots[0].promptHistory.length, 2);
  assert.equal(shots[0].provenance, 'user_defined');
  assert.equal(shots[1].title, 'Barista Pour');

  // Split shot 1 into two
  shots = splitShotAtMidpoint(shots, shot1Id);
  assert.equal(shots.length, 3);
  assert.equal(shots[0].endSec, 2);
  assert.equal(shots[1].startSec, 2);
  assert.equal(shots[2].sequence, 3);

  // Move shot 3 up
  shots = moveShot(shots, shots[2].id, 'up');
  assert.equal(shots[1].title, 'Barista Pour');
  assert.equal(shots[1].sequence, 2);

  // Merge shots 1 and 2
  shots = mergeWithNextShot(shots, shots[0].id);
  assert.equal(shots.length, 2);
  assert.equal(validateShotTimestamps(shots).valid, true);
});

test('export manifest includes only approved assets when requested and passes safety check', () => {
  const project: Project = {
    id: 'proj_demo',
    ownerId: 'u1',
    name: 'Test Film',
    clientOrCampaign: 'Studio Test',
    intent: 'Breakdown',
    targetFormat: 'Commercial',
    aspectRatio: '16:9',
    status: 'ready_to_export',
    archived: false,
    scenes: [{ id: 'sc_1', sequence: 1, title: 'Scene 1', startSec: 0, endSec: 6, summary: 'Opening' }],
    shots: addManualShot([], 'sc_1', { title: 'Exterior', startSec: 0, endSec: 6 }),
    characters: [],
    locations: [],
    props: [],
    assets: [
      {
        id: 'asset_draft',
        projectId: 'proj_demo',
        targetType: 'shot',
        targetId: 's1',
        fileKey: 'a.jpg',
        promptUsed: 'test',
        model: 'gemini-3.1-flash-lite-image',
        provider: 'google-genai',
        aspectRatio: '16:9',
        quality: 'standard',
        costCredits: 5,
        approvalState: 'draft',
        isFavorite: false,
        versionNumber: 1,
        createdAt: new Date().toISOString(),
        createdBy: 'ai',
      },
      {
        id: 'asset_approved',
        projectId: 'proj_demo',
        targetType: 'shot',
        targetId: 's1',
        fileKey: 'b.jpg',
        promptUsed: 'test',
        model: 'gemini-3.1-flash-lite-image',
        provider: 'google-genai',
        aspectRatio: '16:9',
        quality: 'standard',
        costCredits: 5,
        approvalState: 'approved',
        isFavorite: true,
        versionNumber: 2,
        createdAt: new Date().toISOString(),
        createdBy: 'ai',
      },
    ],
    audioTranscript: [],
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };

  const plan = buildProjectExportPlan(project, {
    includeSourceVideo: false,
    includeVersionHistory: true,
    approvedAssetsOnly: true,
  });

  assert.equal(plan.manifest.summary.includedAssetCount, 1);
  assert.equal(plan.assetCopyTargets[0].assetId, 'asset_approved');
  assert.ok(plan.textFiles['README.txt']);
  assert.ok(plan.textFiles['manifest.json']);
  assert.ok(plan.textFiles['versions/revision_history.json']);
  assert.equal(validateExportSafety(plan.textFiles).safe, true);
});

import {
  signMediaToken,
  signSessionToken,
  verifyMediaToken,
  verifySessionToken,
} from './server/auth';

test('media tokens and session tokens are strictly scope-separated', () => {
  const sessionToken = signSessionToken({ id: 'usr_abc', role: 'creator' });
  const mediaToken = signMediaToken('usr_abc');

  assert.equal(verifySessionToken(sessionToken)?.userId, 'usr_abc');
  assert.equal(verifyMediaToken(mediaToken)?.userId, 'usr_abc');

  // Cross-use must fail
  assert.equal(verifySessionToken(mediaToken), null);
  assert.equal(verifyMediaToken(sessionToken), null);
});

import {
  computeChunkCount,
  executeWithRetryAndFallback,
  formatAiErrorMessage,
  parseDurationToSeconds,
  sanitizeUploadId,
  validateVideoFileCandidate,
} from './media-validation';

test('video candidate validator accepts real-world extensions with generic or empty MIME types', () => {
  const mkvGeneric = validateVideoFileCandidate({
    fileName: 'screen_capture.mkv',
    mimeType: 'application/octet-stream',
    sizeBytes: 12 * 1024 * 1024,
    maxUploadMb: 50,
  });
  assert.equal(mkvGeneric.valid, true);
  assert.equal(mkvGeneric.ext, '.mkv');

  const movEmpty = validateVideoFileCandidate({
    fileName: 'iphone_clip.MOV',
    mimeType: '',
    sizeBytes: 18 * 1024 * 1024,
    maxUploadMb: 50,
  });
  assert.equal(movEmpty.valid, true);
  assert.equal(movEmpty.resolvedMimeType, 'video/quicktime');

  const oversized = validateVideoFileCandidate({
    fileName: 'feature.mp4',
    mimeType: 'video/mp4',
    sizeBytes: 75 * 1024 * 1024,
    maxUploadMb: 50,
  });
  assert.equal(oversized.valid, false);
  assert.match(oversized.error ?? '', /exceeds/i);

  const badExt = validateVideoFileCandidate({
    fileName: 'notes.pdf',
    mimeType: 'application/pdf',
    sizeBytes: 1024,
    maxUploadMb: 50,
  });
  assert.equal(badExt.valid, false);
});

test('chunk helpers and FFmpeg duration parser handle edge cases safely', () => {
  assert.equal(computeChunkCount(5 * 1024 * 1024, 2 * 1024 * 1024), 3);
  assert.equal(sanitizeUploadId('upl_abc12345_def678'), 'upl_abc12345_def678');
  assert.equal(sanitizeUploadId('../etc/passwd'), null);
  assert.equal(parseDurationToSeconds('00:01:23.45'), 83.45);
  assert.equal(parseDurationToSeconds('N/A'), 0);
});

test('Gemini error formatter unwraps raw 503 JSON and retry/fallback switches models cleanly', async () => {
  const formatted = formatAiErrorMessage(
    new Error(
      '{"error":{"code":503,"message":"This model is currently experiencing high demand. Spikes in demand are usually temporary. Please try again later.","status":"UNAVAILABLE"}}'
    )
  );
  assert.doesNotMatch(formatted, /"error":\{"code":503/);
  assert.match(formatted, /503 UNAVAILABLE/i);
  assert.match(formatted, /refunded/i);

  const statusLog: string[] = [];
  let calls = 0;
  const out = await executeWithRetryAndFallback({
    models: ['gemini-4-hydrogen', 'gemini-3.1-flash-lite'],
    attemptsPerModel: 2,
    baseDelayMs: 1,
    sleep: async () => undefined,
    onStatusUpdate: (info) => {
      statusLog.push(info.reason);
    },
    invoke: async (model) => {
      calls += 1;
      if (model === 'gemini-4-hydrogen') {
        throw new Error('{"error":{"code":503,"status":"UNAVAILABLE"}}');
      }
      return { ok: true };
    },
  });

  assert.equal(calls, 3);
  assert.equal(out.modelUsed, 'gemini-3.1-flash-lite');
  assert.equal(out.result.ok, true);
  assert.equal(statusLog.length, 2);
});

import {
  SCAN_FRAME_BYTES,
  selectUniqueVisualCandidates,
} from './keyframe-selector';

function makeSolidFrame(luma: number, stripeLuma?: number): Uint8Array {
  const buf = new Uint8Array(SCAN_FRAME_BYTES);
  buf.fill(luma);
  if (stripeLuma !== undefined) {
    for (let i = 0; i < Math.floor(SCAN_FRAME_BYTES / 2); i++) {
      buf[i] = stripeLuma;
    }
  }
  return buf;
}

test('dense keyframe selector rejects static duplicate frames and catches rapid cuts', () => {
  // 28 frames at 4 fps (7 seconds):
  // 0..7 (0s-2s): Scene A (dark frame luma=30)
  // 8..9 (2s-2.5s): Rapid 0.5s Cut B (bright half-split luma=220/40)
  // 10..23 (2.5s-6s): Long static Scene C (luma=130 identical frames — must NOT repeat!)
  // 24..27 (6s-7s): Scene D (luma=240)
  const frames: Uint8Array[] = [];
  for (let i = 0; i < 8; i++) frames.push(makeSolidFrame(30));
  for (let i = 0; i < 2; i++) frames.push(makeSolidFrame(220, 40));
  for (let i = 0; i < 14; i++) frames.push(makeSolidFrame(130));
  for (let i = 0; i < 4; i++) frames.push(makeSolidFrame(240));

  const rawBuffer = Buffer.concat(frames);
  const res = selectUniqueVisualCandidates({
    rawBuffer,
    sampleFps: 4,
    durationSec: 7,
  });

  assert.equal(res.totalScannedFrames, 28);
  // Expect exactly 4 unique moments: Opening Scene A, Rapid Cut B, Scene C (deduped!), Scene D
  assert.equal(res.candidates.length, 4);
  assert.equal(res.candidates[0].trigger, 'opening');
  assert.equal(res.candidates[1].trigger, 'hard_cut'); // Caught rapid 0.5s cut!
  assert.equal(res.candidates[2].trigger, 'hard_cut');
  assert.equal(res.candidates[3].trigger, 'hard_cut');
  assert.ok(res.duplicatesFiltered >= 24);
});

import {
  clampImagesPerSheet,
  computeSheetGrid,
  formatPromptForVideoModel,
} from './export-manifest';

test('lean export mode outputs only stitched image sheets capped at 6 images per sheet', () => {
  const baseShots = Array.from({ length: 7 }, (_, idx) => ({
    ...addManualShot([], 'sc_1', {
      title: `Beat ${idx + 1}`,
      startSec: idx * 2,
      endSec: (idx + 1) * 2,
    })[0],
    id: `shot_${idx + 1}`,
    sequence: idx + 1,
    thumbnailKey: `projects/p1/frames/pegged_${idx + 1}.jpg`,
  }));

  const project: Project = {
    id: 'proj_sheets',
    ownerId: 'u1',
    name: 'Commercial Cut',
    clientOrCampaign: 'Brand X',
    intent: 'Storyboard',
    targetFormat: 'Commercial',
    aspectRatio: '16:9',
    status: 'needs_review',
    archived: false,
    scenes: [{ id: 'sc_1', sequence: 1, title: 'Scene 1', startSec: 0, endSec: 14, summary: 'Main' }],
    shots: baseShots,
    characters: [],
    locations: [],
    props: [],
    assets: [
      {
        id: 'asset_char_1',
        projectId: 'proj_sheets',
        targetType: 'character',
        targetId: 'c1',
        fileKey: 'projects/p1/assets/char_1.jpg',
        promptUsed: 'portrait',
        model: 'gemini-3.1-flash-lite-image',
        provider: 'google-genai',
        aspectRatio: '1:1',
        quality: 'standard',
        costCredits: 5,
        approvalState: 'approved',
        isFavorite: false,
        versionNumber: 1,
        createdAt: new Date().toISOString(),
        createdBy: 'ai',
      },
    ],
    audioTranscript: [],
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };

  assert.equal(clampImagesPerSheet(0), 1);
  assert.equal(clampImagesPerSheet(99), 6);
  assert.deepEqual(computeSheetGrid(4), { cols: 2, rows: 2 });
  assert.deepEqual(computeSheetGrid(6), { cols: 3, rows: 2 });

  // 8 images (7 shot keyframes + 1 approved character asset) with imagesPerSheet=99 -> clamped to 6 => 2 sheets (6 + 2)
  const leanClamped = buildProjectExportPlan(project, {
    exportMode: 'lean',
    imagesPerSheet: 99,
    targetVideoModel: 'kling',
    includeSourceVideo: true,
    includeVersionHistory: true,
    approvedAssetsOnly: true,
  });

  assert.equal(Object.keys(leanClamped.textFiles).length, 0);
  assert.equal(leanClamped.assetCopyTargets.length, 0);
  assert.equal(leanClamped.thumbnailCopyTargets.length, 0);
  assert.equal(leanClamped.stitchedSheets.length, 2);
  assert.equal(leanClamped.stitchedSheets[0].imageCount, 6);
  assert.equal(leanClamped.stitchedSheets[1].imageCount, 2);
  assert.equal(leanClamped.stitchedSheets[0].archivePath, 'sheets/storyboard_sheet_01_kling.jpg');
  assert.equal(leanClamped.manifest.files.length, 2);

  // 8 images with imagesPerSheet=4 => 2 equal 2x2 sheets (4 + 4)
  const leanFour = buildProjectExportPlan(project, {
    exportMode: 'lean',
    imagesPerSheet: 4,
    targetVideoModel: 'runway',
    includeSourceVideo: false,
    includeVersionHistory: false,
    approvedAssetsOnly: true,
  });
  assert.equal(leanFour.stitchedSheets.length, 2);
  assert.equal(leanFour.stitchedSheets[0].cols, 2);
  assert.equal(leanFour.stitchedSheets[0].rows, 2);
  assert.equal(leanFour.stitchedSheets[1].imageCount, 4);
  assert.equal(leanFour.stitchedSheets[0].archivePath, 'sheets/storyboard_sheet_01_runway.jpg');

  // Full manifest with targetVideoModel='sora' includes tailored prompt and manifest
  const fullSora = buildProjectExportPlan(project, {
    exportMode: 'full',
    imagesPerSheet: 6,
    targetVideoModel: 'sora',
    includeStitchedSheets: true,
    includeSourceVideo: false,
    includeVersionHistory: true,
    approvedAssetsOnly: true,
  });
  assert.equal(fullSora.manifest.targetVideoModel, 'sora');
  assert.ok(fullSora.textFiles['manifest.json']);
  assert.match(fullSora.textFiles['prompts/shot_001_beat_1.txt'], /OPENAI SORA/);
  assert.match(formatPromptForVideoModel(baseShots[0], 'runway', '16:9'), /Keyframe-to-video/);
});

import crypto from 'node:crypto';
import { getPlanById, normalizePlanId, SUBSCRIPTION_PLANS } from './pricing';
import { checkGenerationEntitlement, checkTopUpEntitlement } from './entitlements';
import { applyVerifiedPaystackPayment, verifyPaystackWebhookSignature } from './server/paystack';
import type { DatabaseState, Job } from './types';

function makeJob(overrides: Partial<Job>): Job {
  return {
    id: `job_${Math.random().toString(36).slice(2, 8)}`,
    projectId: 'proj_1',
    userId: 'u_free',
    type: 'video_analysis',
    status: 'completed',
    stageLabel: 'Done',
    progressPct: 100,
    idempotencyKey: `idem_${Math.random()}`,
    estimatedCredits: 12,
    chargedCredits: 12,
    provider: 'google-genai',
    model: 'gemini-3.1-flash-lite',
    createdAt: '2026-12-07T10:00:00.000Z',
    updatedAt: '2026-12-07T10:00:00.000Z',
    ...overrides,
  };
}

test('pricing tiers expose only Free, Pro, and Team and normalize legacy plan IDs', () => {
  assert.deepEqual(
    SUBSCRIPTION_PLANS.map((p) => p.id),
    ['free', 'pro', 'team']
  );
  assert.equal(normalizePlanId('starter'), 'free');
  assert.equal(normalizePlanId('creator'), 'free');
  assert.equal(normalizePlanId('studio'), 'team');
  assert.equal(getPlanById('free').maxDurationSec, 300);
  assert.equal(getPlanById('free').dailyGenerationLimit, 3);
  assert.equal(getPlanById('pro').dailyGenerationLimit, null);
  assert.equal(getPlanById('team').maxDurationSec, 1800);
});

test('entitlements gate Free tier to 3 non-failed generations/day, 5-min duration, and standard models', () => {
  const freeUser = { id: 'u_free', role: 'creator' as const, planId: 'free' as const };
  const today = new Date('2026-12-07T15:00:00.000Z');

  // 2 completed + 1 failed + 1 zip_export = 2 counted generations today -> 3rd allowed
  const jobsUnderCap: Job[] = [
    makeJob({ type: 'video_analysis', status: 'completed', createdAt: '2026-12-07T08:00:00.000Z' }),
    makeJob({ type: 'image_generation', status: 'completed', createdAt: '2026-12-07T09:00:00.000Z' }),
    makeJob({ type: 'image_generation', status: 'failed', createdAt: '2026-12-07T09:30:00.000Z' }),
    makeJob({ type: 'zip_export', status: 'completed', createdAt: '2026-12-07T09:45:00.000Z' }),
    makeJob({ type: 'video_analysis', status: 'completed', createdAt: '2026-12-06T23:59:00.000Z' }), // yesterday
  ];

  const allowed300 = checkGenerationEntitlement({
    user: freeUser,
    jobs: jobsUnderCap,
    operation: 'video_analysis',
    durationSec: 300,
    analysisProfile: 'standard',
    now: today,
  });
  assert.equal(allowed300.allowed, true);
  assert.equal(allowed300.quota.remainingToday, 1);

  // Over 5 minutes (301s) blocked on Free
  const overDuration = checkGenerationEntitlement({
    user: freeUser,
    jobs: jobsUnderCap,
    operation: 'video_analysis',
    durationSec: 301,
    analysisProfile: 'standard',
    now: today,
  });
  assert.equal(overDuration.allowed, false);
  assert.equal(overDuration.code, 'DURATION_LIMIT_EXCEEDED');

  // Detailed audio & Nano Banana 2.1 locked on Free
  const lockedAudio = checkGenerationEntitlement({
    user: freeUser,
    jobs: jobsUnderCap,
    operation: 'video_analysis',
    durationSec: 60,
    analysisProfile: 'detailed_audio',
    now: today,
  });
  assert.equal(lockedAudio.allowed, false);
  assert.equal(lockedAudio.code, 'FEATURE_LOCKED');

  const lockedImg = checkGenerationEntitlement({
    user: freeUser,
    jobs: jobsUnderCap,
    operation: 'image_generation',
    imageModel: 'gemini-nano-banana-2.1',
    imageQuality: 'high',
    now: today,
  });
  assert.equal(lockedImg.allowed, false);
  assert.equal(lockedImg.code, 'FEATURE_LOCKED');

  // 3rd generation brings count to 3 -> 4th generation blocked
  const jobsAtCap = [
    ...jobsUnderCap,
    makeJob({ type: 'prompt_regeneration', status: 'completed', createdAt: '2026-12-07T11:00:00.000Z' }),
  ];
  const fourthRun = checkGenerationEntitlement({
    user: freeUser,
    jobs: jobsAtCap,
    operation: 'image_generation',
    imageModel: 'gemini-3.1-flash-lite-image',
    imageQuality: 'standard',
    now: today,
  });
  assert.equal(fourthRun.allowed, false);
  assert.equal(fourthRun.code, 'DAILY_LIMIT_REACHED');
  assert.equal(fourthRun.quota.remainingToday, 0);

  // Next UTC day resets Free daily allowance
  const nextDayRun = checkGenerationEntitlement({
    user: freeUser,
    jobs: jobsAtCap,
    operation: 'image_generation',
    imageModel: 'gemini-3.1-flash-lite-image',
    imageQuality: 'standard',
    now: new Date('2026-12-08T00:01:00.000Z'),
  });
  assert.equal(nextDayRun.allowed, true);
  assert.equal(nextDayRun.quota.remainingToday, 3);

  // Free cannot buy top-ups; Pro can run unlimited/day, 900s, detailed audio, high-res & top-ups
  assert.equal(checkTopUpEntitlement(freeUser, jobsAtCap).allowed, false);
  const proUser = { id: 'u_free', role: 'creator' as const, planId: 'pro' as const };
  assert.equal(checkTopUpEntitlement(proUser, jobsAtCap).allowed, true);
  assert.equal(
    checkGenerationEntitlement({
      user: proUser,
      jobs: jobsAtCap,
      operation: 'video_analysis',
      durationSec: 900,
      analysisProfile: 'detailed_audio',
      now: today,
    }).allowed,
    true
  );
  assert.equal(
    checkGenerationEntitlement({
      user: proUser,
      jobs: jobsAtCap,
      operation: 'video_analysis',
      durationSec: 901,
      analysisProfile: 'detailed_audio',
      now: today,
    }).code,
    'DURATION_LIMIT_EXCEEDED'
  );
});

test('Paystack webhook HMAC verification and verified upgrade/top-up settlement work idempotently', () => {
  const secret = 'sk_test_example_secret_12345';
  const body = JSON.stringify({ event: 'charge.success', data: { reference: 'fl_pro_abc123' } });
  const validSig = crypto.createHmac('sha512', secret).update(body, 'utf8').digest('hex');

  assert.equal(verifyPaystackWebhookSignature(body, validSig, secret), true);
  assert.equal(verifyPaystackWebhookSignature(`${body} `, validSig, secret), false);
  assert.equal(verifyPaystackWebhookSignature(body, 'deadbeef', secret), false);

  const db: DatabaseState = {
    users: [
      {
        id: 'u_pay',
        email: 'filmmaker@example.com',
        name: 'Creator',
        role: 'creator',
        status: 'active',
        planId: 'free',
        passwordHash: 'hash',
        createdAt: '2026-12-07T00:00:00.000Z',
      },
    ],
    creditAccounts: [createInitialCreditAccount('u_pay', 180)],
    creditTransactions: [],
    projects: [],
    jobs: [],
    auditEvents: [],
    supportTickets: [],
    paymentRecords: [
      {
        id: 'pay_1',
        userId: 'u_pay',
        idempotencyKey: 'fl_pro_ref001',
        provider: 'paystack',
        kind: 'plan_upgrade',
        targetPlanId: 'pro',
        packId: 'plan_pro',
        amountUsd: 19,
        amountNgn: 29000,
        creditsGranted: 2500,
        status: 'pending',
        createdAt: '2026-12-07T01:00:00.000Z',
      },
    ],
  };

  // Top-up must fail before Pro/Team upgrade
  assert.throws(
    () =>
      applyVerifiedPaystackPayment(db, {
        userId: 'u_pay',
        reference: 'fl_pack250_early',
        kind: 'top_up',
        packId: 'pack_250',
        verifiedStatus: 'success',
        verifiedAmountKobo: 8000 * 100,
        verifiedCurrency: 'NGN',
      }),
    /Upgrade to Pro or Team/i
  );

  // Underpaid Pro transaction must fail
  assert.throws(
    () =>
      applyVerifiedPaystackPayment(db, {
        userId: 'u_pay',
        reference: 'fl_pro_ref001',
        kind: 'plan_upgrade',
        targetPlanId: 'pro',
        verifiedStatus: 'success',
        verifiedAmountKobo: 1000 * 100,
        verifiedCurrency: 'NGN',
      }),
    /less than/i
  );

  // Valid Pro upgrade succeeds and grants 2500 monthly credits
  const upgradeRes = applyVerifiedPaystackPayment(db, {
    userId: 'u_pay',
    reference: 'fl_pro_ref001',
    kind: 'plan_upgrade',
    targetPlanId: 'pro',
    verifiedStatus: 'success',
    verifiedAmountKobo: 29000 * 100,
    verifiedCurrency: 'NGN',
  });
  assert.equal(upgradeRes.deduplicated, false);
  assert.equal(upgradeRes.planId, 'pro');
  assert.equal(db.users[0].planId, 'pro');
  assert.equal(db.creditAccounts[0].availableBalance, 2680);

  // Duplicate webhook/verify call with same reference is idempotent
  const dupUpgrade = applyVerifiedPaystackPayment(db, {
    userId: 'u_pay',
    reference: 'fl_pro_ref001',
    kind: 'plan_upgrade',
    targetPlanId: 'pro',
    verifiedStatus: 'success',
    verifiedAmountKobo: 29000 * 100,
    verifiedCurrency: 'NGN',
  });
  assert.equal(dupUpgrade.deduplicated, true);
  assert.equal(db.creditAccounts[0].availableBalance, 2680);

  // Now top-up pack succeeds for paid Pro user
  const topUpRes = applyVerifiedPaystackPayment(db, {
    userId: 'u_pay',
    reference: 'fl_pack250_valid',
    kind: 'top_up',
    packId: 'pack_250',
    verifiedStatus: 'success',
    verifiedAmountKobo: 8000 * 100,
    verifiedCurrency: 'NGN',
  });
  assert.equal(topUpRes.deduplicated, false);
  assert.equal(topUpRes.creditsGranted, 250);
  assert.equal(db.creditAccounts[0].availableBalance, 2930);
});

import {
  formatAuthProviderLabel,
  formatFirebaseAuthClientError,
  isAllowedAuthProvider,
  normalizeAuthDisplayName,
} from './auth-providers';

test('auth provider allowlist permits strictly Google and Email/Password only', () => {
  assert.equal(isAllowedAuthProvider('google.com'), true);
  assert.equal(isAllowedAuthProvider('password'), true);
  assert.equal(isAllowedAuthProvider('anonymous'), false);
  assert.equal(isAllowedAuthProvider('phone'), false);
  assert.equal(isAllowedAuthProvider('apple.com'), false);
  assert.equal(isAllowedAuthProvider('github.com'), false);
  assert.equal(isAllowedAuthProvider(undefined), false);

  assert.equal(formatAuthProviderLabel('google.com'), 'Google');
  assert.equal(formatAuthProviderLabel('password'), 'Email & Password');
  assert.equal(normalizeAuthDisplayName('  Kemi  ', 'kemi@studio.com'), 'Kemi');
  assert.equal(normalizeAuthDisplayName('', 'director@frame.io'), 'director');
  assert.match(
    formatFirebaseAuthClientError('auth/operation-not-allowed'),
    /Email\/Password/i
  );
});

import {
  isAllowedMutationOrigin,
  isValidEntityId,
  parseHttpByteRange,
} from './http-security';

test('HTTP byte range parser rejects invalid/inverted/OOB ranges and caps allocation ceiling', () => {
  const valid = parseHttpByteRange('bytes=0-1023', 5000);
  assert.equal(valid.ok, true);
  if (valid.ok) {
    assert.equal(valid.start, 0);
    assert.equal(valid.end, 1023);
    assert.equal(valid.chunkSize, 1024);
  }

  // Large open-ended request is clamped to maxChunkBytes (e.g. 2048 for test)
  const clamped = parseHttpByteRange('bytes=100-', 100000, 2048);
  assert.equal(clamped.ok, true);
  if (clamped.ok) {
    assert.equal(clamped.start, 100);
    assert.equal(clamped.end, 2147);
    assert.equal(clamped.chunkSize, 2048);
  }

  // Malformed, suffix, inverted, and out-of-bounds ranges must fail closed
  assert.equal(parseHttpByteRange('bytes=-500', 5000).ok, false);
  assert.equal(parseHttpByteRange('bytes=abc-def', 5000).ok, false);
  assert.equal(parseHttpByteRange('bytes=500-100', 5000).ok, false);
  assert.equal(parseHttpByteRange('bytes=5000-5005', 5000).ok, false);
  assert.equal(parseHttpByteRange('bytes=0-1,2-3', 5000).ok, false);
});

test('origin verification blocks cross-origin requests even when X-Requested-With or Bearer is present', () => {
  // Cross-origin request spoofing custom header must be blocked
  assert.equal(
    isAllowedMutationOrigin({
      origin: 'https://evil.example',
      host: 'localhost:3000',
      forwardedHost: null,
      authorization: null,
      requestedWith: 'FrameLedger',
      secFetchSite: 'cross-site',
    }),
    false
  );

  // Matching forwarded host succeeds
  assert.equal(
    isAllowedMutationOrigin({
      origin: 'https://app.frameledger.example',
      host: 'localhost:3000',
      forwardedHost: 'app.frameledger.example, proxy.internal',
      authorization: null,
      requestedWith: 'FrameLedger',
      secFetchSite: 'same-origin',
    }),
    true
  );

  // Missing Origin + Sec-Fetch-Site: cross-site fails
  assert.equal(
    isAllowedMutationOrigin({
      origin: null,
      host: 'localhost:3000',
      forwardedHost: null,
      authorization: null,
      requestedWith: 'FrameLedger',
      secFetchSite: 'cross-site',
    }),
    false
  );
});

test('entity ID validator blocks path traversal and Paystack upgrade fails closed on missing targetPlanId', () => {
  assert.equal(isValidEntityId('proj_abc123'), true);
  assert.equal(isValidEntityId('../etc/passwd'), false);
  assert.equal(isValidEntityId('proj/123'), false);
  assert.equal(isValidEntityId(''), false);

  const db: DatabaseState = {
    users: [
      {
        id: 'u_failclosed',
        email: 'creator@example.com',
        name: 'Creator',
        role: 'creator',
        status: 'active',
        planId: 'free',
        passwordHash: '',
        createdAt: '2026-12-07T00:00:00.000Z',
      },
    ],
    creditAccounts: [createInitialCreditAccount('u_failclosed', 100)],
    creditTransactions: [],
    projects: [],
    jobs: [],
    auditEvents: [],
    supportTickets: [],
    paymentRecords: [],
  };

  assert.throws(
    () =>
      applyVerifiedPaystackPayment(db, {
        userId: 'u_failclosed',
        reference: 'fl_missing_plan_ref',
        kind: 'plan_upgrade',
        verifiedStatus: 'success',
        verifiedAmountKobo: 29000 * 100,
        verifiedCurrency: 'NGN',
      }),
    /Missing or invalid target subscription plan/i
  );
});

