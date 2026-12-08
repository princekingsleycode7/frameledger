import type { OperationType, SubscriptionPlan, SubscriptionPlanId } from './types';

export const UPLOAD_LIMITS = {
  maxFileSizeMb: 500,
  maxFileSizeBytes: 500 * 1024 * 1024,
  maxDurationSec: 1800, // 30 minutes platform ceiling (Team tier)
  chunkSizeBytes: 2 * 1024 * 1024, // 2 MB chunks to stay safely under Cloud Run single-request limits
  allowedMimeTypes: [
    'video/mp4',
    'video/quicktime',
    'video/webm',
    'video/x-m4v',
    'video/x-matroska',
    'video/mpeg',
  ],
  allowedExtensions: ['.mp4', '.mov', '.webm', '.m4v', '.mkv'],
} as const;

/**
 * Simplified 3-tier structure: Free (trial/onboarding), Pro, and Team.
 * Free is strictly gated to max 3 AI generations/day, max 5 minutes (300s) per video,
 * and <= 16 keyframes per video so per-video cost never exceeds 5 minutes of budget.
 */
export const SUBSCRIPTION_PLANS: SubscriptionPlan[] = [
  {
    id: 'free',
    name: 'Free',
    audience: 'For getting started & evaluating',
    monthlyPriceUsd: 0,
    monthlyPriceNgn: 0,
    monthlyCredits: 180,
    dailyGenerationLimit: 3,
    maxUploadMb: 100,
    maxDurationSec: 300, // Strict 5-minute ceiling
    maxKeyframesPerVideo: 16,
    allowDetailedAudio: false,
    allowHighResImages: false,
    highlights: [
      'Up to 3 AI generations per day (180 credits / mo)',
      'Max 5 minutes (300s) per video upload',
      'Standard vision breakdown & editable storyboard',
      'Standard image generation & ZIP export',
    ],
  },
  {
    id: 'pro',
    name: 'Pro',
    audience: 'For filmmakers & regular AI creators',
    monthlyPriceUsd: 19,
    monthlyPriceNgn: 29000,
    monthlyCredits: 2500,
    dailyGenerationLimit: null,
    maxUploadMb: 250,
    maxDurationSec: 900, // 15 minutes
    maxKeyframesPerVideo: 24,
    allowDetailedAudio: true,
    allowHighResImages: true,
    highlights: [
      '2,500 monthly credits · No daily generation cap',
      'Up to 15-minute video uploads (250 MB)',
      'Audio speech/SFX transcription + Detailed Vision',
      'High-res Nano Banana 2.1 renders & Paystack top-ups',
    ],
  },
  {
    id: 'team',
    name: 'Team',
    audience: 'For creative studios & agencies',
    monthlyPriceUsd: 49,
    monthlyPriceNgn: 75000,
    monthlyCredits: 8000,
    dailyGenerationLimit: null,
    maxUploadMb: 500,
    maxDurationSec: 1800, // 30 minutes
    maxKeyframesPerVideo: 32,
    allowDetailedAudio: true,
    allowHighResImages: true,
    highlights: [
      '8,000 monthly credits · Priority studio throughput',
      'Up to 30-minute video uploads (500 MB)',
      'Up to 32 pegged keyframes per breakdown',
      'All Pro models, full version history & Paystack top-ups',
    ],
  },
];

export const TOP_UP_PACKS = [
  { id: 'pack_250', name: '250 Top-up Credits', credits: 250, priceUsd: 5.0, priceNgn: 8000 },
  { id: 'pack_1000', name: '1,000 Top-up Credits', credits: 1000, priceUsd: 16.0, priceNgn: 25500 },
  { id: 'pack_3000', name: '3,000 Top-up Credits', credits: 3000, priceUsd: 42.0, priceNgn: 67000 },
] as const;

export type TopUpPackId = (typeof TOP_UP_PACKS)[number]['id'];
export type AnalysisProfile = 'standard' | 'detailed_audio';
export type ImageModelId = 'gemini-3.1-flash-lite-image' | 'gemini-nano-banana-2.1';

export interface CreditEstimate {
  operation: OperationType;
  credits: number;
  breakdown: string;
}

/**
 * Normalizes any legacy stored plan IDs into the active Free / Pro / Team tiers.
 */
export function normalizePlanId(rawPlanId: string | undefined | null): SubscriptionPlanId {
  if (rawPlanId === 'pro') return 'pro';
  if (rawPlanId === 'team' || rawPlanId === 'studio') return 'team';
  return 'free';
}

export function getPlanById(planId: string | undefined | null): SubscriptionPlan {
  const normalized = normalizePlanId(planId);
  return SUBSCRIPTION_PLANS.find((p) => p.id === normalized) ?? SUBSCRIPTION_PLANS[0];
}

/**
 * Authoritative server-side operation pricing calibrated to actual Gemini API + FFmpeg costs.
 * Standard breakdown: 12 cr/min (5 min = 60 cr).
 * Detailed + Audio: 18 cr/min (5 min = 90 cr).
 * Image generation: 8 cr standard / 12 cr high-res.
 */
export function calculateOperationCredits(params: {
  operation: OperationType;
  durationSec?: number;
  analysisProfile?: AnalysisProfile;
  imageModel?: ImageModelId;
  imageQuality?: 'standard' | 'high';
  outputCount?: number;
}): CreditEstimate {
  switch (params.operation) {
    case 'video_analysis': {
      const minutes = Math.max(1, Math.ceil((params.durationSec ?? 30) / 60));
      const ratePerMin = params.analysisProfile === 'detailed_audio' ? 18 : 12;
      const credits = minutes * ratePerMin;
      return {
        operation: 'video_analysis',
        credits,
        breakdown: `${minutes} min × ${ratePerMin} credits/min (${params.analysisProfile === 'detailed_audio' ? 'Detailed Vision + Audio' : 'Standard Vision & Shots'})`,
      };
    }
    case 'prompt_regeneration': {
      return {
        operation: 'prompt_regeneration',
        credits: 2,
        breakdown: 'Single-shot prompt enhancement & model formatting',
      };
    }
    case 'image_generation': {
      const count = Math.max(1, Math.min(4, params.outputCount ?? 1));
      const perImage =
        params.imageModel === 'gemini-nano-banana-2.1' || params.imageQuality === 'high' ? 12 : 8;
      return {
        operation: 'image_generation',
        credits: count * perImage,
        breakdown: `${count} image × ${perImage} credits (${params.imageModel ?? 'gemini-3.1-flash-lite-image'})`,
      };
    }
    case 'image_edit': {
      const perEdit = params.imageModel === 'gemini-nano-banana-2.1' ? 10 : 6;
      return {
        operation: 'image_edit',
        credits: perEdit,
        breakdown: `Targeted reference image modification (${perEdit} credits)`,
      };
    }
    case 'zip_export': {
      return {
        operation: 'zip_export',
        credits: 0,
        breakdown: 'Free for already-generated project assets',
      };
    }
  }
}
