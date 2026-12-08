export type UserRole = 'creator' | 'admin';

export interface User {
  id: string;
  email: string;
  name: string;
  role: UserRole;
  status: 'active' | 'disabled';
  planId: SubscriptionPlanId;
  firebaseUid?: string;
  authProvider?: 'google.com' | 'password';
  emailVerified?: boolean;
  paidSubscription?: PaidSubscriptionInfo;
  passwordHash: string;
  createdAt: string;
}

export interface QuotaSnapshot {
  planId: SubscriptionPlanId;
  planName: string;
  usedToday: number;
  dailyLimit: number | null;
  remainingToday: number | null;
  maxDurationSec: number;
  maxUploadMb: number;
  maxKeyframesPerVideo: number;
  allowDetailedAudio: boolean;
  allowHighResImages: boolean;
  isPaid: boolean;
  resetAtUtc: string;
}

export type SubscriptionPlanId = 'free' | 'pro' | 'team';

export interface PaidSubscriptionInfo {
  planId: 'pro' | 'team';
  provider: 'paystack';
  reference: string;
  amountNgn: number;
  activatedAt: string;
  expiresAt: string;
}

export interface SubscriptionPlan {
  id: SubscriptionPlanId;
  name: string;
  audience: string;
  monthlyPriceUsd: number;
  monthlyPriceNgn: number;
  monthlyCredits: number;
  dailyGenerationLimit: number | null; // null = unlimited daily runs (credit-backed)
  maxUploadMb: number;
  maxDurationSec: number;
  maxKeyframesPerVideo: number;
  allowDetailedAudio: boolean;
  allowHighResImages: boolean;
  highlights: string[];
}

export type CreditLotSource = 'subscription' | 'purchased' | 'admin_grant';

export interface CreditLot {
  id: string;
  source: CreditLotSource;
  initialAmount: number;
  remainingAmount: number;
  expiresAt: string | null;
  createdAt: string;
}

export type CreditTxType =
  | 'grant'
  | 'reserve'
  | 'capture'
  | 'refund'
  | 'expiry'
  | 'admin_adjustment';

export interface CreditTransaction {
  id: string;
  userId: string;
  type: CreditTxType;
  amount: number; // positive for additions/refunds, negative for reservations/captures
  balanceAfter: number;
  reservedAfter: number;
  reason: string;
  operationType: OperationType | 'top_up' | 'plan_grant' | 'admin_manual';
  jobId?: string;
  projectId?: string;
  idempotencyKey: string;
  actorId: string;
  actorRole: UserRole | 'system';
  metadata?: Record<string, string | number | boolean>;
  createdAt: string;
}

export interface CreditAccount {
  userId: string;
  availableBalance: number;
  reservedBalance: number;
  lots: CreditLot[];
  updatedAt: string;
}

export type ProjectStatus =
  | 'draft'
  | 'uploading'
  | 'queued'
  | 'processing'
  | 'needs_review'
  | 'in_progress'
  | 'ready_to_export'
  | 'exporting'
  | 'completed'
  | 'failed';

export type ProvenanceTag = 'observed' | 'inferred' | 'user_defined';

export interface SourceMediaMetadata {
  fileKey: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  durationSec: number;
  width: number;
  height: number;
  fps: number;
  hasAudio: boolean;
  uploadedAt: string;
  isSample?: boolean;
}

export interface Scene {
  id: string;
  sequence: number;
  title: string;
  startSec: number;
  endSec: number;
  summary: string;
}

export interface PromptRevision {
  id: string;
  version: number;
  canonicalPrompt: string;
  modelVariants: {
    veo: string;
    kling: string;
    image: string;
  };
  authorType: 'ai' | 'user' | 'agent';
  authorName: string;
  note?: string;
  createdAt: string;
}

export interface FieldRevision {
  id: string;
  field: string;
  previousValue: string;
  newValue: string;
  authorType: 'ai' | 'user' | 'agent';
  createdAt: string;
}

export interface Shot {
  id: string;
  sequence: number;
  sceneId: string;
  title: string;
  startSec: number;
  endSec: number;
  durationSec: number;
  description: string;
  subjectsAndAction: string;
  framing: string;
  cameraMovement: string;
  cameraProvenance: ProvenanceTag;
  lightingStyle: string;
  dialogueAudio: string;
  productionPrompt: string;
  modelPrompts: {
    veo: string;
    kling: string;
    image: string;
  };
  provenance: ProvenanceTag;
  confidenceNotes: string;
  continuityLinks: {
    characterIds: string[];
    locationIds: string[];
    propNames: string[];
  };
  thumbnailKey?: string;
  storyboardAssetIds: string[];
  approvedAssetId?: string;
  promptHistory: PromptRevision[];
  editHistory: FieldRevision[];
}

export interface CharacterProfile {
  id: string;
  name: string;
  role: string;
  appearance: string;
  wardrobe: string;
  keyTraits: string[];
  continuityConstraints: string;
  provenance: ProvenanceTag;
  linkedShotIds: string[];
  assetIds: string[];
  approvedAssetId?: string;
}

export interface LocationProfile {
  id: string;
  name: string;
  environmentType: string;
  lightingAndAtmosphere: string;
  architecturalDetails: string;
  continuityConstraints: string;
  provenance: ProvenanceTag;
  linkedShotIds: string[];
  assetIds: string[];
  approvedAssetId?: string;
}

export interface PropProfile {
  id: string;
  name: string;
  description: string;
  provenance: ProvenanceTag;
  linkedShotIds: string[];
  assetIds: string[];
  approvedAssetId?: string;
}

export type ApprovalState = 'draft' | 'approved' | 'rejected';

export interface ProjectAsset {
  id: string;
  projectId: string;
  targetType: 'shot' | 'character' | 'location' | 'prop';
  targetId: string;
  fileKey: string;
  promptUsed: string;
  model: string;
  provider: string;
  aspectRatio: string;
  quality: 'standard' | 'high';
  costCredits: number;
  approvalState: ApprovalState;
  isFavorite: boolean;
  versionNumber: number;
  parentAssetId?: string;
  createdAt: string;
  createdBy: 'ai' | 'user';
}

export interface AudioTranscriptLine {
  id: string;
  timestampSec: number;
  speaker: string;
  text: string;
  provenance: ProvenanceTag;
}

export interface Project {
  id: string;
  ownerId: string;
  name: string;
  clientOrCampaign: string;
  intent: string;
  targetFormat: string;
  aspectRatio: '16:9' | '9:16' | '1:1' | '4:3';
  status: ProjectStatus;
  archived: boolean;
  sourceMedia?: SourceMediaMetadata;
  scenes: Scene[];
  shots: Shot[];
  characters: CharacterProfile[];
  locations: LocationProfile[];
  props: PropProfile[];
  assets: ProjectAsset[];
  audioTranscript: AudioTranscriptLine[];
  lastExportAt?: string;
  lastExportFileKey?: string;
  createdAt: string;
  updatedAt: string;
}

export type OperationType =
  | 'video_analysis'
  | 'prompt_regeneration'
  | 'image_generation'
  | 'image_edit'
  | 'zip_export';

export type JobStatus = 'queued' | 'running' | 'completed' | 'failed';

export interface JobPipelineStep {
  id: 'storage' | 'ffprobe' | 'scan' | 'tag_peg' | 'ai' | 'finalize';
  label: string;
  status: 'pending' | 'running' | 'completed' | 'failed';
  detail?: string;
}

export interface JobPreviewFrame {
  fileKey: string;
  timestampSec: number;
  tag: string;
  trigger?: string;
}

export interface Job {
  id: string;
  projectId: string;
  userId: string;
  type: OperationType;
  status: JobStatus;
  stageLabel: string;
  progressPct: number;
  idempotencyKey: string;
  estimatedCredits: number;
  chargedCredits: number;
  provider: string;
  model: string;
  pipelineSteps?: JobPipelineStep[];
  previewFrameKeys?: string[];
  previewFrames?: JobPreviewFrame[];
  errorMessage?: string;
  resultSummary?: string;
  createdAt: string;
  updatedAt: string;
}

export interface AuditEvent {
  id: string;
  actorId: string;
  actorRole: UserRole | 'system';
  action: string;
  targetType: 'user' | 'project' | 'job' | 'credit_account' | 'asset' | 'support';
  targetId: string;
  metadata?: Record<string, string | number | boolean>;
  createdAt: string;
}

export interface SupportTicket {
  id: string;
  userId: string;
  userEmail: string;
  projectId?: string;
  jobId?: string;
  category: 'failed_job' | 'billing_dispute' | 'analysis_quality' | 'feedback';
  subject: string;
  message: string;
  status: 'open' | 'resolved';
  createdAt: string;
}

export interface DatabaseState {
  users: User[];
  creditAccounts: CreditAccount[];
  creditTransactions: CreditTransaction[];
  projects: Project[];
  jobs: Job[];
  auditEvents: AuditEvent[];
  supportTickets: SupportTicket[];
  paymentRecords: {
    id: string;
    userId: string;
    idempotencyKey: string; // Paystack reference
    provider: 'paystack' | 'stripe_test' | 'paystack_test';
    kind?: 'plan_upgrade' | 'top_up';
    targetPlanId?: 'pro' | 'team';
    packId: string;
    amountUsd: number;
    amountNgn?: number;
    creditsGranted: number;
    status: 'pending' | 'completed' | 'failed';
    authorizationUrl?: string;
    createdAt: string;
    completedAt?: string;
  }[];
}
