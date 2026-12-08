import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import {
  captureReservedCredits,
  refundReservedCredits,
  reserveCredits,
} from '../credits-engine';
import { checkGenerationEntitlement } from '../entitlements';
import { formatAiErrorMessage } from '../media-validation';
import { getPlanById, type AnalysisProfile, type ImageModelId } from '../pricing';
import { buildModelPromptVariants } from '../storyboard-ops';
import {
  analyzeVideoFramesWithGemini,
  generateImageWithGemini,
  regenerateShotPromptWithGemini,
  tagVideoMomentsWithGemini,
} from './ai-adapters';
import {
  extractAudioTrack,
  inspectVideoMedia,
  pegTaggedKeyframes,
  scanVideoUniqueCandidates,
} from './media';
import { mutateDb, readDb, resolveSafeStoragePath, writeStorageFile } from './store';
import type {
  CharacterProfile,
  Job,
  JobPipelineStep,
  JobPreviewFrame,
  LocationProfile,
  ProjectAsset,
  PropProfile,
  Scene,
  Shot,
} from '../types';

function createInitialPipelineSteps(): JobPipelineStep[] {
  return [
    { id: 'storage', label: 'Private Source Verification', status: 'pending' },
    { id: 'ffprobe', label: 'FFprobe Stream Inspection', status: 'pending' },
    { id: 'scan', label: 'FFmpeg Dense Scan & Deduplication', status: 'pending' },
    { id: 'tag_peg', label: 'AI Shot Tagging & FFmpeg Pegging', status: 'pending' },
    { id: 'ai', label: 'Storyboard & Continuity Synthesis', status: 'pending' },
    { id: 'finalize', label: 'Validation & Credit Settlement', status: 'pending' },
  ];
}

async function updatePipelineJob(
  jobId: string,
  params: {
    stageLabel: string;
    progressPct: number;
    stepId?: JobPipelineStep['id'];
    stepStatus?: JobPipelineStep['status'];
    stepDetail?: string;
    previewFrameKeys?: string[];
    previewFrames?: JobPreviewFrame[];
    model?: string;
  }
) {
  await mutateDb((db) => {
    const job = db.jobs.find((j) => j.id === jobId);
    if (!job || (job.status !== 'queued' && job.status !== 'running')) return;
    job.status = 'running';
    job.stageLabel = params.stageLabel;
    job.progressPct = params.progressPct;
    if (params.model) job.model = params.model;
    if (params.previewFrameKeys) {
      job.previewFrameKeys = params.previewFrameKeys;
    }
    if (params.previewFrames) {
      job.previewFrames = params.previewFrames;
    }
    if (params.stepId && job.pipelineSteps) {
      const targetStep = job.pipelineSteps.find((s) => s.id === params.stepId);
      if (targetStep) {
        if (params.stepStatus) targetStep.status = params.stepStatus;
        if (params.stepDetail !== undefined) targetStep.detail = params.stepDetail;
      }
    }
    job.updatedAt = new Date().toISOString();
  });
}

async function failJobAndRefund(jobId: string, rawErrorMessage: string) {
  const cleanMessage = formatAiErrorMessage(rawErrorMessage);
  await mutateDb((db) => {
    const job = db.jobs.find((j) => j.id === jobId);
    if (!job) return;
    job.status = 'failed';
    job.stageLabel = 'Failed — credits refunded';
    job.errorMessage = cleanMessage;
    if (job.pipelineSteps) {
      for (const step of job.pipelineSteps) {
        if (step.status === 'running') {
          step.status = 'failed';
          step.detail = cleanMessage;
        }
      }
    }
    job.updatedAt = new Date().toISOString();

    const project = db.projects.find((p) => p.id === job.projectId);
    if (project && (project.status === 'queued' || project.status === 'processing')) {
      project.status = 'failed';
      project.updatedAt = new Date().toISOString();
    }

    if (job.estimatedCredits > 0) {
      const accountIdx = db.creditAccounts.findIndex((a) => a.userId === job.userId);
      if (accountIdx !== -1) {
        const res = refundReservedCredits(db.creditAccounts[accountIdx], db.creditTransactions, {
          amount: job.estimatedCredits,
          operationType: job.type,
          jobId: job.id,
          projectId: job.projectId,
          reason: `Auto-refund for failed ${job.type}: ${cleanMessage.slice(0, 80)}`,
          idempotencyKey: `refund_${job.id}`,
          actorId: 'system',
          actorRole: 'system',
          fromReservation: true,
        });
        db.creditAccounts[accountIdx] = res.account;
        if (res.transaction) db.creditTransactions.unshift(res.transaction);
      }
    }

    db.auditEvents.unshift({
      id: `aud_${crypto.randomUUID().slice(0, 8)}`,
      actorId: 'system',
      actorRole: 'system',
      action: 'job_failed_refunded',
      targetType: 'job',
      targetId: job.id,
      metadata: { error: cleanMessage.slice(0, 140), refunded: job.estimatedCredits },
      createdAt: new Date().toISOString(),
    });
  });
}

export async function enqueueVideoAnalysisJob(params: {
  userId: string;
  projectId: string;
  estimatedCredits: number;
  analysisProfile: AnalysisProfile;
  idempotencyKey: string;
}): Promise<Job> {
  const created = await mutateDb((db) => {
    const existingJob = db.jobs.find(
      (j) => j.userId === params.userId && j.idempotencyKey === params.idempotencyKey
    );
    if (existingJob) return existingJob;

    const project = db.projects.find((p) => p.id === params.projectId && p.ownerId === params.userId);
    if (!project || !project.sourceMedia) {
      throw new Error('Project or uploaded source video not found.');
    }

    const user = db.users.find((u) => u.id === params.userId);
    if (!user) throw new Error('User account not found.');

    const entitlement = checkGenerationEntitlement({
      user,
      jobs: db.jobs,
      operation: 'video_analysis',
      durationSec: project.sourceMedia.durationSec,
      analysisProfile: params.analysisProfile,
    });
    if (!entitlement.allowed) {
      throw new Error(entitlement.reason || 'Plan limit reached.');
    }

    const accountIdx = db.creditAccounts.findIndex((a) => a.userId === params.userId);
    if (accountIdx === -1) throw new Error('Credit account not found.');

    const jobId = `job_${crypto.randomUUID().slice(0, 8)}`;
    const res = reserveCredits(db.creditAccounts[accountIdx], db.creditTransactions, {
      amount: params.estimatedCredits,
      operationType: 'video_analysis',
      jobId,
      projectId: params.projectId,
      reason: `Video breakdown reservation (${project.name})`,
      idempotencyKey: `reserve_${params.idempotencyKey}`,
      actorId: params.userId,
    });
    db.creditAccounts[accountIdx] = res.account;
    if (res.transaction) db.creditTransactions.unshift(res.transaction);

    const ts = new Date().toISOString();
    const job: Job = {
      id: jobId,
      projectId: params.projectId,
      userId: params.userId,
      type: 'video_analysis',
      status: 'queued',
      stageLabel: 'Queued for private stream inspection',
      progressPct: 6,
      idempotencyKey: params.idempotencyKey,
      estimatedCredits: params.estimatedCredits,
      chargedCredits: 0,
      provider: 'google-genai',
      model: 'gemini-4-hydrogen',
      pipelineSteps: createInitialPipelineSteps(),
      previewFrameKeys: [],
      previewFrames: [],
      createdAt: ts,
      updatedAt: ts,
    };

    db.jobs.unshift(job);
    project.status = 'queued';
    project.updatedAt = ts;
    return job;
  });

  if (created.status === 'queued') {
    setImmediate(() => {
      void processVideoAnalysisJob(created.id, params.analysisProfile);
    });
  }

  return created;
}

async function processVideoAnalysisJob(jobId: string, analysisProfile: AnalysisProfile) {
  try {
    const db = await readDb();
    const job = db.jobs.find((j) => j.id === jobId);
    if (!job) return;
    const project = db.projects.find((p) => p.id === job.projectId);
    if (!project || !project.sourceMedia) {
      throw new Error('Source video missing.');
    }

    const videoAbsPath = resolveSafeStoragePath(project.sourceMedia.fileKey);
    await fs.access(videoAbsPath);

    await updatePipelineJob(jobId, {
      stageLabel: 'Verified source video in private storage',
      progressPct: 12,
      stepId: 'storage',
      stepStatus: 'completed',
      stepDetail: `${project.sourceMedia.fileName} (${(project.sourceMedia.sizeBytes / (1024 * 1024)).toFixed(2)} MB)`,
    });

    await updatePipelineJob(jobId, {
      stageLabel: 'Inspecting video container, codec, and FPS with FFprobe',
      progressPct: 18,
      stepId: 'ffprobe',
      stepStatus: 'running',
      stepDetail: 'Probing video/audio stream tracks',
    });

    const inspection = await inspectVideoMedia(videoAbsPath);

    await updatePipelineJob(jobId, {
      stageLabel: `Inspected ${inspection.width}×${inspection.height} @ ${inspection.fps} fps (${inspection.codecName})`,
      progressPct: 24,
      stepId: 'ffprobe',
      stepStatus: 'completed',
      stepDetail: `${inspection.width}×${inspection.height} · ${inspection.fps} fps · ${inspection.durationSec.toFixed(1)}s · ${inspection.codecName}${inspection.hasAudio ? ' + audio' : ''}`,
    });

    // Step 3: FFmpeg dense visual-diff scan across the ENTIRE video (removes static duplicates, catches rapid cuts)
    await updatePipelineJob(jobId, {
      stageLabel: 'Scanning full video at dense FPS to detect cuts & filter duplicates',
      progressPct: 30,
      stepId: 'scan',
      stepStatus: 'running',
      stepDetail: 'Analyzing frame-by-frame visual changes across full duration...',
    });

    const scanResult = await scanVideoUniqueCandidates(
      project.id,
      videoAbsPath,
      inspection.durationSec
    );

    await updatePipelineJob(jobId, {
      stageLabel: `FFmpeg scanned ${scanResult.totalScannedFrames} frames → ${scanResult.candidates.length} unique visual beats`,
      progressPct: 42,
      stepId: 'scan',
      stepStatus: 'completed',
      stepDetail: `Scanned ${scanResult.totalScannedFrames} frames @ ${scanResult.sampleFps} fps → kept ${scanResult.candidates.length} unique candidates (${scanResult.duplicatesFiltered} static/duplicate frames skipped)`,
    });

    // Step 4: Intelligent AI shot tagging + FFmpeg high-resolution pegging
    await updatePipelineJob(jobId, {
      stageLabel: `Tagging ${scanResult.candidates.length} unique candidates with gemini-4-hydrogen`,
      progressPct: 48,
      stepId: 'tag_peg',
      stepStatus: 'running',
      stepDetail: 'AI reviewing unique candidates to tag real shots & drop any remaining redundancy...',
      model: 'gemini-4-hydrogen',
    });

    const userRecord = db.users.find((u) => u.id === job.userId);
    const plan = getPlanById(userRecord?.role === 'admin' ? 'team' : userRecord?.planId);

    const tagged = await tagVideoMomentsWithGemini({
      projectIntent: project.intent,
      durationSec: inspection.durationSec,
      candidates: scanResult.candidates,
      maxMoments: plan.maxKeyframesPerVideo,
      onStatusUpdate: async ({ model, reason }) => {
        await updatePipelineJob(jobId, {
          stageLabel: reason,
          progressPct: 50,
          stepId: 'tag_peg',
          stepStatus: 'running',
          stepDetail: reason,
          model,
        });
      },
    });

    await updatePipelineJob(jobId, {
      stageLabel: `AI tagged ${tagged.moments.length} distinct shots — FFmpeg pegging full-res keyframes`,
      progressPct: 56,
      stepId: 'tag_peg',
      stepStatus: 'running',
      stepDetail: `Pegging ${tagged.moments.length} high-res frames at ${tagged.moments.map((m) => `${m.timestampSec.toFixed(1)}s`).join(', ')}`,
      model: tagged.modelUsed,
    });

    const livePeggedFrames: JobPreviewFrame[] = [];
    const frames = await pegTaggedKeyframes(
      project.id,
      videoAbsPath,
      tagged.moments,
      async (frame, totalPlanned) => {
        livePeggedFrames.push({
          fileKey: frame.fileKey,
          timestampSec: frame.timestampSec,
          tag: frame.tag,
          trigger: frame.trigger,
        });
        const pct = Math.min(70, 56 + Math.round((livePeggedFrames.length / totalPlanned) * 14));
        await updatePipelineJob(jobId, {
          stageLabel: `FFmpeg pegged frame ${livePeggedFrames.length}/${totalPlanned}: "${frame.tag}" (${frame.timestampSec.toFixed(1)}s)`,
          progressPct: pct,
          stepId: 'tag_peg',
          stepStatus: 'running',
          stepDetail: `Pegging ${livePeggedFrames.length}/${totalPlanned} full-res keyframes`,
          previewFrameKeys: livePeggedFrames.map((f) => f.fileKey),
          previewFrames: [...livePeggedFrames],
        });
      }
    );

    const finalPreviewFrames: JobPreviewFrame[] = frames.map((f) => ({
      fileKey: f.fileKey,
      timestampSec: f.timestampSec,
      tag: f.tag,
      trigger: f.trigger,
    }));

    await updatePipelineJob(jobId, {
      stageLabel: `Pegged ${frames.length} tagged keyframes (${frames.map((f) => f.tag).slice(0, 3).join(', ')}${frames.length > 3 ? '...' : ''})`,
      progressPct: 72,
      stepId: 'tag_peg',
      stepStatus: 'completed',
      stepDetail: `${tagged.moments.length} AI-tagged moments pegged by FFmpeg at 1024px resolution (zero duplicates)`,
      previewFrameKeys: finalPreviewFrames.map((f) => f.fileKey),
      previewFrames: finalPreviewFrames,
    });

    // Optional audio extraction for detailed profile
    let audioPath: string | null = null;
    if (analysisProfile === 'detailed_audio' && inspection.hasAudio) {
      await updatePipelineJob(jobId, {
        stageLabel: 'Extracting MP3 audio stream for speech/SFX transcription',
        progressPct: 76,
        stepId: 'ai',
        stepStatus: 'running',
        stepDetail: 'Preparing audio track for Gemini transcription...',
      });
      audioPath = await extractAudioTrack(project.id, videoAbsPath);
    }

    // Step 5: Storyboard & continuity synthesis from tagged pegged frames
    await updatePipelineJob(jobId, {
      stageLabel: `Building storyboard & prompts from ${frames.length} tagged keyframes`,
      progressPct: 80,
      stepId: 'ai',
      stepStatus: 'running',
      stepDetail: `Synthesizing scenes, shots, continuity & prompts via ${tagged.modelUsed}`,
      model: tagged.modelUsed,
    });

    const aiResult = await analyzeVideoFramesWithGemini({
      projectIntent: project.intent,
      targetFormat: project.targetFormat,
      durationSec: inspection.durationSec,
      frames,
      audioFilePath: audioPath,
      includeAudioTranscription: analysisProfile === 'detailed_audio',
      onStatusUpdate: async ({ model, reason }) => {
        await updatePipelineJob(jobId, {
          stageLabel: reason,
          progressPct: 84,
          stepId: 'ai',
          stepStatus: 'running',
          stepDetail: reason,
          model,
        });
      },
    });

    await updatePipelineJob(jobId, {
      stageLabel: `Received ${aiResult.scenes.length} scenes & ${aiResult.shots.length} shots from ${aiResult.modelUsed}`,
      progressPct: 92,
      stepId: 'ai',
      stepStatus: 'completed',
      stepDetail: `${aiResult.scenes.length} scenes · ${aiResult.shots.length} shots · ${aiResult.characters.length} characters synthesized via ${aiResult.modelUsed}`,
      model: aiResult.modelUsed,
    });

    await updatePipelineJob(jobId, {
      stageLabel: 'Validating timestamps, continuity links, and capturing credits',
      progressPct: 96,
      stepId: 'finalize',
      stepStatus: 'running',
      stepDetail: 'Linking characters, locations, props, and prompt revisions',
    });

    await mutateDb((mutDb) => {
      const targetProject = mutDb.projects.find((p) => p.id === project.id);
      const targetJob = mutDb.jobs.find((j) => j.id === jobId);
      if (!targetProject || !targetJob) return;

      const ts = new Date().toISOString();
      if (targetProject.sourceMedia) {
        targetProject.sourceMedia.durationSec = inspection.durationSec;
        targetProject.sourceMedia.width = inspection.width;
        targetProject.sourceMedia.height = inspection.height;
        targetProject.sourceMedia.fps = inspection.fps;
        targetProject.sourceMedia.hasAudio = inspection.hasAudio;
      }

      const scenes: Scene[] = (aiResult.scenes.length > 0
        ? aiResult.scenes
        : [{ title: 'Scene 1', startSec: 0, endSec: inspection.durationSec, summary: 'Main sequence' }]
      ).map((sc, idx) => ({
        id: `sc_${crypto.randomUUID().slice(0, 8)}`,
        sequence: idx + 1,
        title: sc.title,
        startSec: Math.max(0, Math.min(inspection.durationSec, sc.startSec)),
        endSec: Math.max(0.5, Math.min(inspection.durationSec, sc.endSec)),
        summary: sc.summary,
      }));

      const characters: CharacterProfile[] = aiResult.characters.map((c) => ({
        id: `char_${crypto.randomUUID().slice(0, 8)}`,
        name: c.name,
        role: c.role,
        appearance: c.appearance,
        wardrobe: c.wardrobe,
        keyTraits: c.keyTraits,
        continuityConstraints: c.continuityConstraints,
        provenance: c.provenance === 'inferred' ? 'inferred' : 'observed',
        linkedShotIds: [],
        assetIds: [],
      }));

      const locations: LocationProfile[] = aiResult.locations.map((l) => ({
        id: `loc_${crypto.randomUUID().slice(0, 8)}`,
        name: l.name,
        environmentType: l.environmentType,
        lightingAndAtmosphere: l.lightingAndAtmosphere,
        architecturalDetails: l.architecturalDetails,
        continuityConstraints: l.continuityConstraints,
        provenance: l.provenance === 'inferred' ? 'inferred' : 'observed',
        linkedShotIds: [],
        assetIds: [],
      }));

      const propsList: PropProfile[] = aiResult.props.map((pr) => ({
        id: `prop_${crypto.randomUUID().slice(0, 8)}`,
        name: pr.name,
        description: pr.description,
        provenance: 'observed',
        linkedShotIds: [],
        assetIds: [],
      }));

      const shots: Shot[] = aiResult.shots.map((sh, idx) => {
        const shotId = `shot_${crypto.randomUUID().slice(0, 8)}`;
        const scene = scenes[Math.max(0, Math.min(scenes.length - 1, sh.sceneIndex))] ?? scenes[0];
        const frame = frames[Math.max(0, Math.min(frames.length - 1, sh.frameIndex))] ?? frames[idx % frames.length];
        const startSec = Math.max(0, Math.min(inspection.durationSec - 0.2, sh.startSec));
        const endSec = Math.max(startSec + 0.2, Math.min(inspection.durationSec, sh.endSec));

        const matchedCharIds = characters
          .filter((c) => sh.characterNames.some((n) => c.name.toLowerCase().includes(n.toLowerCase())))
          .map((c) => {
            c.linkedShotIds.push(shotId);
            return c.id;
          });

        const matchedLocIds = locations
          .filter(
            (l) =>
              l.name.toLowerCase().includes((sh.locationName || '').toLowerCase()) ||
              sh.locationName.toLowerCase().includes(l.name.toLowerCase())
          )
          .map((l) => {
            l.linkedShotIds.push(shotId);
            return l.id;
          });

        const variants = buildModelPromptVariants(
          sh.productionPrompt,
          sh.framing,
          sh.cameraMovement,
          sh.lightingStyle
        );

        return {
          id: shotId,
          sequence: idx + 1,
          sceneId: scene.id,
          title: sh.title,
          startSec: Math.round(startSec * 100) / 100,
          endSec: Math.round(endSec * 100) / 100,
          durationSec: Math.round((endSec - startSec) * 100) / 100,
          description: sh.description,
          subjectsAndAction: sh.subjectsAndAction,
          framing: sh.framing,
          cameraMovement: sh.cameraMovement,
          cameraProvenance: sh.cameraProvenance === 'inferred' ? 'inferred' : 'observed',
          lightingStyle: sh.lightingStyle,
          dialogueAudio: sh.dialogueAudio,
          productionPrompt: sh.productionPrompt,
          modelPrompts: variants,
          provenance: 'observed',
          confidenceNotes: sh.confidenceNotes,
          continuityLinks: {
            characterIds: matchedCharIds,
            locationIds: matchedLocIds,
            propNames: sh.propNames,
          },
          thumbnailKey: frame?.fileKey,
          storyboardAssetIds: [],
          promptHistory: [
            {
              id: `prev_${crypto.randomUUID().slice(0, 8)}`,
              version: 1,
              canonicalPrompt: sh.productionPrompt,
              modelVariants: variants,
              authorType: 'ai',
              authorName: `Video Analyst (${aiResult.modelUsed})`,
              note: 'Initial analysis extraction',
              createdAt: ts,
            },
          ],
          editHistory: [],
        };
      });

      targetProject.scenes = scenes;
      targetProject.shots = shots;
      targetProject.characters = characters;
      targetProject.locations = locations;
      targetProject.props = propsList;
      targetProject.audioTranscript = aiResult.audioTranscript.map((a, idx) => ({
        id: `aud_${idx + 1}`,
        timestampSec: a.timestampSec,
        speaker: a.speaker,
        text: a.text,
        provenance: a.provenance === 'inferred' ? 'inferred' : 'observed',
      }));
      targetProject.status = 'needs_review';
      targetProject.updatedAt = ts;

      const accountIdx = mutDb.creditAccounts.findIndex((a) => a.userId === targetJob.userId);
      if (accountIdx !== -1) {
        const cap = captureReservedCredits(
          mutDb.creditAccounts[accountIdx],
          mutDb.creditTransactions,
          {
            amount: targetJob.estimatedCredits,
            operationType: 'video_analysis',
            jobId: targetJob.id,
            projectId: targetProject.id,
            reason: `Completed video analysis (${shots.length} shots extracted)`,
            idempotencyKey: `capture_${targetJob.id}`,
          }
        );
        mutDb.creditAccounts[accountIdx] = cap.account;
        if (cap.transaction) mutDb.creditTransactions.unshift(cap.transaction);
      }

      if (targetJob.pipelineSteps) {
        const finalizeStep = targetJob.pipelineSteps.find((s) => s.id === 'finalize');
        if (finalizeStep) {
          finalizeStep.status = 'completed';
          finalizeStep.detail = `${scenes.length} scenes · ${shots.length} shots · ${targetJob.estimatedCredits} credits captured`;
        }
      }

      targetJob.status = 'completed';
      targetJob.model = aiResult.modelUsed;
      targetJob.stageLabel = `Extracted ${scenes.length} scenes and ${shots.length} shots`;
      targetJob.progressPct = 100;
      targetJob.chargedCredits = targetJob.estimatedCredits;
      targetJob.resultSummary = `${scenes.length} scenes · ${shots.length} shots · ${characters.length} characters · ${locations.length} locations`;
      targetJob.updatedAt = ts;
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unexpected video analysis error.';
    await failJobAndRefund(jobId, message);
  }
}

export async function runImageGenerationJob(params: {
  userId: string;
  projectId: string;
  targetType: 'shot' | 'character' | 'location' | 'prop';
  targetId: string;
  prompt: string;
  model: ImageModelId;
  aspectRatio: '16:9' | '9:16' | '1:1' | '4:3' | '3:4';
  quality: 'standard' | 'high';
  estimatedCredits: number;
  sourceAssetId?: string;
  idempotencyKey: string;
}): Promise<{ job: Job; asset?: ProjectAsset }> {
  const isEdit = Boolean(params.sourceAssetId);
  const opType = isEdit ? 'image_edit' : 'image_generation';

  const setup = await mutateDb((db) => {
    const existing = db.jobs.find(
      (j) => j.userId === params.userId && j.idempotencyKey === params.idempotencyKey
    );
    if (existing) return { job: existing, alreadyDone: true };

    const project = db.projects.find((p) => p.id === params.projectId && p.ownerId === params.userId);
    if (!project) throw new Error('Project not found.');

    const user = db.users.find((u) => u.id === params.userId);
    if (!user) throw new Error('User account not found.');

    const entitlement = checkGenerationEntitlement({
      user,
      jobs: db.jobs,
      operation: opType,
      imageModel: params.model,
      imageQuality: params.quality,
    });
    if (!entitlement.allowed) {
      throw new Error(entitlement.reason || 'Plan limit reached.');
    }

    const accountIdx = db.creditAccounts.findIndex((a) => a.userId === params.userId);
    if (accountIdx === -1) throw new Error('Credit account not found.');

    const jobId = `job_${crypto.randomUUID().slice(0, 8)}`;
    const res = reserveCredits(db.creditAccounts[accountIdx], db.creditTransactions, {
      amount: params.estimatedCredits,
      operationType: opType,
      jobId,
      projectId: params.projectId,
      reason: `${isEdit ? 'Image modification' : 'Image generation'} (${params.targetType})`,
      idempotencyKey: `reserve_${params.idempotencyKey}`,
      actorId: params.userId,
    });
    db.creditAccounts[accountIdx] = res.account;
    if (res.transaction) db.creditTransactions.unshift(res.transaction);

    const ts = new Date().toISOString();
    const job: Job = {
      id: jobId,
      projectId: params.projectId,
      userId: params.userId,
      type: opType,
      status: 'running',
      stageLabel: isEdit ? 'Modifying reference asset' : 'Generating reference image',
      progressPct: 40,
      idempotencyKey: params.idempotencyKey,
      estimatedCredits: params.estimatedCredits,
      chargedCredits: 0,
      provider: 'google-genai',
      model: params.model,
      createdAt: ts,
      updatedAt: ts,
    };
    db.jobs.unshift(job);

    let sourceFileKey: string | undefined;
    if (params.sourceAssetId) {
      const srcAsset = project.assets.find((a) => a.id === params.sourceAssetId);
      sourceFileKey = srcAsset?.fileKey;
    }

    return { job, alreadyDone: false, sourceFileKey };
  });

  if (setup.alreadyDone) {
    return { job: setup.job };
  }

  try {
    let sourceBytes: Buffer | undefined;
    if (setup.sourceFileKey) {
      sourceBytes = await fs.readFile(resolveSafeStoragePath(setup.sourceFileKey));
    }

    const result = await generateImageWithGemini({
      prompt: params.prompt,
      model: params.model,
      aspectRatio: params.aspectRatio,
      sourceImageBytes: sourceBytes,
      sourceMimeType: 'image/jpeg',
    });

    const assetId = `asset_${crypto.randomUUID().slice(0, 8)}`;
    const ext = result.mimeType.includes('png') ? 'png' : 'jpg';
    const fileKey = `projects/${params.projectId}/assets/${assetId}.${ext}`;
    await writeStorageFile(fileKey, result.imageBuffer);

    const finalResult = await mutateDb((db) => {
      const project = db.projects.find((p) => p.id === params.projectId);
      const job = db.jobs.find((j) => j.id === setup.job.id);
      if (!project || !job) throw new Error('Project disappeared during save.');

      const existingVersions = project.assets.filter(
        (a) => a.targetType === params.targetType && a.targetId === params.targetId
      );
      const versionNumber = existingVersions.length + 1;
      const ts = new Date().toISOString();

      const asset: ProjectAsset = {
        id: assetId,
        projectId: params.projectId,
        targetType: params.targetType,
        targetId: params.targetId,
        fileKey,
        promptUsed: params.prompt,
        model: params.model,
        provider: 'google-genai',
        aspectRatio: params.aspectRatio,
        quality: params.quality,
        costCredits: params.estimatedCredits,
        approvalState: 'draft',
        isFavorite: false,
        versionNumber,
        parentAssetId: params.sourceAssetId,
        createdAt: ts,
        createdBy: 'ai',
      };

      project.assets.unshift(asset);

      if (params.targetType === 'shot') {
        const shot = project.shots.find((s) => s.id === params.targetId);
        if (shot) shot.storyboardAssetIds.unshift(assetId);
      } else if (params.targetType === 'character') {
        const char = project.characters.find((c) => c.id === params.targetId);
        if (char) char.assetIds.unshift(assetId);
      } else if (params.targetType === 'location') {
        const loc = project.locations.find((l) => l.id === params.targetId);
        if (loc) loc.assetIds.unshift(assetId);
      } else if (params.targetType === 'prop') {
        const prop = project.props.find((p) => p.id === params.targetId);
        if (prop) prop.assetIds.unshift(assetId);
      }

      if (project.status === 'needs_review') {
        project.status = 'in_progress';
      }
      project.updatedAt = ts;

      const accountIdx = db.creditAccounts.findIndex((a) => a.userId === params.userId);
      if (accountIdx !== -1) {
        const cap = captureReservedCredits(db.creditAccounts[accountIdx], db.creditTransactions, {
          amount: params.estimatedCredits,
          operationType: opType,
          jobId: job.id,
          projectId: params.projectId,
          reason: `Generated v${versionNumber} ${params.targetType} reference`,
          idempotencyKey: `capture_${job.id}`,
        });
        db.creditAccounts[accountIdx] = cap.account;
        if (cap.transaction) db.creditTransactions.unshift(cap.transaction);
      }

      job.status = 'completed';
      job.stageLabel = `Generated draft v${versionNumber} (awaiting approval)`;
      job.progressPct = 100;
      job.chargedCredits = params.estimatedCredits;
      job.resultSummary = `Asset ${assetId} ready for review`;
      job.updatedAt = ts;

      return { job, asset };
    });

    return finalResult;
  } catch (err) {
    const clean = formatAiErrorMessage(err);
    await failJobAndRefund(setup.job.id, clean);
    throw new Error(clean);
  }
}

export async function runSingleShotPromptRegen(params: {
  userId: string;
  projectId: string;
  shotId: string;
  directionNote: string;
  estimatedCredits: number;
  idempotencyKey: string;
}): Promise<{ shot: Shot; job: Job }> {
  const setup = await mutateDb((db) => {
    const project = db.projects.find((p) => p.id === params.projectId && p.ownerId === params.userId);
    if (!project) throw new Error('Project not found.');
    const shot = project.shots.find((s) => s.id === params.shotId);
    if (!shot) throw new Error('Shot not found.');

    const user = db.users.find((u) => u.id === params.userId);
    if (!user) throw new Error('User account not found.');

    const entitlement = checkGenerationEntitlement({
      user,
      jobs: db.jobs,
      operation: 'prompt_regeneration',
    });
    if (!entitlement.allowed) {
      throw new Error(entitlement.reason || 'Daily generation limit reached.');
    }

    const accountIdx = db.creditAccounts.findIndex((a) => a.userId === params.userId);
    if (accountIdx === -1) throw new Error('Credit account not found.');

    const jobId = `job_${crypto.randomUUID().slice(0, 8)}`;
    const res = reserveCredits(db.creditAccounts[accountIdx], db.creditTransactions, {
      amount: params.estimatedCredits,
      operationType: 'prompt_regeneration',
      jobId,
      projectId: params.projectId,
      reason: `Single-shot prompt refinement (Shot #${shot.sequence})`,
      idempotencyKey: `reserve_${params.idempotencyKey}`,
      actorId: params.userId,
    });
    db.creditAccounts[accountIdx] = res.account;
    if (res.transaction) db.creditTransactions.unshift(res.transaction);

    const ts = new Date().toISOString();
    const job: Job = {
      id: jobId,
      projectId: params.projectId,
      userId: params.userId,
      type: 'prompt_regeneration',
      status: 'running',
      stageLabel: `Refining prompt for Shot #${shot.sequence}`,
      progressPct: 50,
      idempotencyKey: params.idempotencyKey,
      estimatedCredits: params.estimatedCredits,
      chargedCredits: 0,
      provider: 'google-genai',
      model: 'gemini-4-hydrogen',
      createdAt: ts,
      updatedAt: ts,
    };
    db.jobs.unshift(job);

    const linkedChars = project.characters.filter((c) => shot.continuityLinks.characterIds.includes(c.id));
    const linkedLocs = project.locations.filter((l) => shot.continuityLinks.locationIds.includes(l.id));

    return { job, shot, linkedChars, linkedLocs };
  });

  try {
    const aiOut = await regenerateShotPromptWithGemini({
      shot: setup.shot,
      characters: setup.linkedChars,
      locations: setup.linkedLocs,
      directionNote: params.directionNote,
    });

    return await mutateDb((db) => {
      const project = db.projects.find((p) => p.id === params.projectId);
      const job = db.jobs.find((j) => j.id === setup.job.id);
      if (!project || !job) throw new Error('Project not found.');

      const targetShot = project.shots.find((s) => s.id === params.shotId);
      if (!targetShot) throw new Error('Shot not found.');

      const ts = new Date().toISOString();
      const nextVersion = (targetShot.promptHistory[0]?.version ?? 0) + 1;
      const modelVariants = { veo: aiOut.veo, kling: aiOut.kling, image: aiOut.image };

      targetShot.productionPrompt = aiOut.canonicalPrompt;
      targetShot.modelPrompts = modelVariants;
      targetShot.promptHistory.unshift({
        id: `prev_${crypto.randomUUID().slice(0, 8)}`,
        version: nextVersion,
        canonicalPrompt: aiOut.canonicalPrompt,
        modelVariants,
        authorType: 'ai',
        authorName: `Storyboard Editor (${aiOut.modelUsed})`,
        note: params.directionNote || 'Targeted single-shot prompt regeneration',
        createdAt: ts,
      });
      project.updatedAt = ts;

      const accountIdx = db.creditAccounts.findIndex((a) => a.userId === params.userId);
      if (accountIdx !== -1) {
        const cap = captureReservedCredits(db.creditAccounts[accountIdx], db.creditTransactions, {
          amount: params.estimatedCredits,
          operationType: 'prompt_regeneration',
          jobId: job.id,
          projectId: params.projectId,
          reason: `Updated Shot #${targetShot.sequence} prompt (v${nextVersion})`,
          idempotencyKey: `capture_${job.id}`,
        });
        db.creditAccounts[accountIdx] = cap.account;
        if (cap.transaction) db.creditTransactions.unshift(cap.transaction);
      }

      job.status = 'completed';
      job.model = aiOut.modelUsed;
      job.stageLabel = `Updated Shot #${targetShot.sequence} prompt to v${nextVersion}`;
      job.progressPct = 100;
      job.chargedCredits = params.estimatedCredits;
      job.updatedAt = ts;

      return { shot: targetShot, job };
    });
  } catch (err) {
    const clean = formatAiErrorMessage(err);
    await failJobAndRefund(setup.job.id, clean);
    throw new Error(clean);
  }
}
