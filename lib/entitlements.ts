import { getPlanById, normalizePlanId, type AnalysisProfile, type ImageModelId } from './pricing';
import type { Job, OperationType, QuotaSnapshot, User } from './types';

export const AI_GENERATION_JOB_TYPES: readonly OperationType[] = [
  'video_analysis',
  'prompt_regeneration',
  'image_generation',
  'image_edit',
] as const;

export function getUtcDayKey(dateInput: Date | string = new Date()): string {
  const d = typeof dateInput === 'string' ? new Date(dateInput) : dateInput;
  if (Number.isNaN(d.getTime())) {
    return new Date().toISOString().slice(0, 10);
  }
  return d.toISOString().slice(0, 10);
}

export function getNextUtcMidnightIso(now: Date = new Date()): string {
  const next = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1, 0, 0, 0, 0)
  );
  return next.toISOString();
}

export function countUserGenerationsOnDay(
  jobs: readonly Job[],
  userId: string,
  utcDayKey: string = getUtcDayKey()
): number {
  let count = 0;
  for (const job of jobs) {
    if (job.userId !== userId) continue;
    if (job.status === 'failed') continue;
    if (!AI_GENERATION_JOB_TYPES.includes(job.type)) continue;
    if (job.createdAt.slice(0, 10) === utcDayKey) {
      count += 1;
    }
  }
  return count;
}

export function buildUserQuotaSnapshot(
  user: Pick<User, 'id' | 'role' | 'planId'>,
  jobs: readonly Job[],
  now: Date = new Date()
): QuotaSnapshot {
  const effectivePlanId =
    user.role === 'admin' ? 'team' : normalizePlanId(user.planId);
  const plan = getPlanById(effectivePlanId);
  const utcDay = getUtcDayKey(now);
  const usedToday = countUserGenerationsOnDay(jobs, user.id, utcDay);
  const remainingToday =
    plan.dailyGenerationLimit === null
      ? null
      : Math.max(0, plan.dailyGenerationLimit - usedToday);

  return {
    planId: plan.id,
    planName: plan.name,
    usedToday,
    dailyLimit: plan.dailyGenerationLimit,
    remainingToday,
    maxDurationSec: plan.maxDurationSec,
    maxUploadMb: plan.maxUploadMb,
    maxKeyframesPerVideo: plan.maxKeyframesPerVideo,
    allowDetailedAudio: plan.allowDetailedAudio,
    allowHighResImages: plan.allowHighResImages,
    isPaid: plan.id !== 'free',
    resetAtUtc: getNextUtcMidnightIso(now),
  };
}

export type EntitlementFailureCode =
  | 'DAILY_LIMIT_REACHED'
  | 'DURATION_LIMIT_EXCEEDED'
  | 'FEATURE_LOCKED'
  | 'PAID_PLAN_REQUIRED';

export interface EntitlementCheckResult {
  allowed: boolean;
  code?: EntitlementFailureCode;
  upgradeRequired?: boolean;
  reason?: string;
  quota: QuotaSnapshot;
}

export function checkGenerationEntitlement(params: {
  user: Pick<User, 'id' | 'role' | 'planId'>;
  jobs: readonly Job[];
  operation: Exclude<OperationType, 'zip_export'>;
  durationSec?: number;
  analysisProfile?: AnalysisProfile;
  imageModel?: ImageModelId;
  imageQuality?: 'standard' | 'high';
  now?: Date;
}): EntitlementCheckResult {
  const quota = buildUserQuotaSnapshot(params.user, params.jobs, params.now);

  if (quota.dailyLimit !== null && quota.usedToday >= quota.dailyLimit) {
    return {
      allowed: false,
      code: 'DAILY_LIMIT_REACHED',
      upgradeRequired: true,
      reason: `Daily Free tier limit reached (${quota.usedToday}/${quota.dailyLimit} generations used today). Upgrade to Pro or Team via Paystack to unlock unlimited daily generations.`,
      quota,
    };
  }

  if (params.operation === 'video_analysis') {
    const duration = params.durationSec ?? 0;
    if (duration > quota.maxDurationSec) {
      const maxMin = Math.round(quota.maxDurationSec / 60);
      return {
        allowed: false,
        code: 'DURATION_LIMIT_EXCEEDED',
        upgradeRequired: true,
        reason: `Video duration (${Math.round(duration)}s) exceeds your ${quota.planName} limit (${maxMin} min / ${quota.maxDurationSec}s). Upgrade to Pro (15 min) or Team (30 min) via Paystack.`,
        quota,
      };
    }

    if (params.analysisProfile === 'detailed_audio' && !quota.allowDetailedAudio) {
      return {
        allowed: false,
        code: 'FEATURE_LOCKED',
        upgradeRequired: true,
        reason:
          'Detailed Vision + Audio Transcription is locked on the Free tier to cap per-video generation cost. Upgrade to Pro or Team via Paystack.',
        quota,
      };
    }
  }

  if (params.operation === 'image_generation' || params.operation === 'image_edit') {
    if (
      !quota.allowHighResImages &&
      (params.imageModel === 'gemini-nano-banana-2.1' || params.imageQuality === 'high')
    ) {
      return {
        allowed: false,
        code: 'FEATURE_LOCKED',
        upgradeRequired: true,
        reason:
          'High-resolution Nano Banana 2.1 rendering is available on paid Pro and Team plans. Upgrade via Paystack or switch to Standard quality.',
        quota,
      };
    }
  }

  return { allowed: true, quota };
}

export function checkTopUpEntitlement(
  user: Pick<User, 'id' | 'role' | 'planId'>,
  jobs: readonly Job[]
): EntitlementCheckResult {
  const quota = buildUserQuotaSnapshot(user, jobs);
  if (!quota.isPaid) {
    return {
      allowed: false,
      code: 'PAID_PLAN_REQUIRED',
      upgradeRequired: true,
      reason:
        'Credit top-up packs are available after upgrading to a paid Pro or Team plan via Paystack.',
      quota,
    };
  }
  return { allowed: true, quota };
}
