import { UPLOAD_LIMITS } from './pricing';

export interface VideoCandidateInput {
  fileName: string;
  mimeType?: string;
  sizeBytes: number;
  maxUploadMb: number;
}

export interface VideoCandidateResult {
  valid: boolean;
  ext: string;
  resolvedMimeType: string;
  error?: string;
}

const EXT_TO_MIME: Record<string, string> = {
  '.mp4': 'video/mp4',
  '.mov': 'video/quicktime',
  '.webm': 'video/webm',
  '.m4v': 'video/x-m4v',
  '.mkv': 'video/x-matroska',
};

export function getFileExtension(fileName: string): string {
  const idx = fileName.lastIndexOf('.');
  if (idx === -1) return '';
  return fileName.slice(idx).toLowerCase();
}

export function validateVideoFileCandidate(input: VideoCandidateInput): VideoCandidateResult {
  const ext = getFileExtension(input.fileName);
  const rawMime = (input.mimeType ?? '').trim().toLowerCase();

  const validMime = UPLOAD_LIMITS.allowedMimeTypes.includes(
    rawMime as (typeof UPLOAD_LIMITS.allowedMimeTypes)[number]
  );
  const validExt = UPLOAD_LIMITS.allowedExtensions.includes(
    ext as (typeof UPLOAD_LIMITS.allowedExtensions)[number]
  );

  // Many browsers or mobile OSes send '' or 'application/octet-stream' for .mov/.mkv/.mp4 files
  const genericOrEmptyMime = rawMime === '' || rawMime === 'application/octet-stream';
  if (!validMime && !(validExt && (genericOrEmptyMime || rawMime.startsWith('video/')))) {
    return {
      valid: false,
      ext,
      resolvedMimeType: rawMime || 'application/octet-stream',
      error: `Unsupported video format (${ext || rawMime || 'unknown'}). Accepted formats: MP4, MOV, WebM, M4V, MKV.`,
    };
  }

  if (!Number.isFinite(input.sizeBytes) || input.sizeBytes <= 0) {
    return {
      valid: false,
      ext: ext || '.mp4',
      resolvedMimeType: rawMime || EXT_TO_MIME[ext] || 'video/mp4',
      error: 'The selected video file appears to be empty (0 bytes).',
    };
  }

  const maxBytes = Math.min(UPLOAD_LIMITS.maxFileSizeBytes, input.maxUploadMb * 1024 * 1024);
  if (input.sizeBytes > maxBytes) {
    const sizeMb = (input.sizeBytes / (1024 * 1024)).toFixed(1);
    return {
      valid: false,
      ext: ext || '.mp4',
      resolvedMimeType: rawMime || EXT_TO_MIME[ext] || 'video/mp4',
      error: `Video size (${sizeMb} MB) exceeds your current plan limit (${input.maxUploadMb} MB max).`,
    };
  }

  return {
    valid: true,
    ext: ext || '.mp4',
    resolvedMimeType: validMime ? rawMime : EXT_TO_MIME[ext] ?? 'video/mp4',
  };
}

export function sanitizeUploadId(uploadId: string): string | null {
  if (!/^[a-zA-Z0-9_-]{8,64}$/.test(uploadId)) {
    return null;
  }
  return uploadId;
}

export function computeChunkCount(sizeBytes: number, chunkSizeBytes = UPLOAD_LIMITS.chunkSizeBytes): number {
  if (sizeBytes <= 0) return 1;
  return Math.max(1, Math.ceil(sizeBytes / chunkSizeBytes));
}

export function parseDurationToSeconds(raw: string | number | undefined | null): number {
  if (typeof raw === 'number') {
    return Number.isFinite(raw) && raw > 0 ? Math.round(raw * 100) / 100 : 0;
  }
  if (!raw || typeof raw !== 'string') return 0;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.toUpperCase() === 'N/A') return 0;

  const numeric = Number(trimmed);
  if (Number.isFinite(numeric) && numeric > 0) {
    return Math.round(numeric * 100) / 100;
  }

  // Parse HH:MM:SS.xx format from FFmpeg stderr
  const hmsMatch = /^(\d{1,2}):(\d{2}):(\d{2}(?:\.\d+)?)$/.exec(trimmed);
  if (hmsMatch) {
    const hours = Number(hmsMatch[1]);
    const mins = Number(hmsMatch[2]);
    const secs = Number(hmsMatch[3]);
    const total = hours * 3600 + mins * 60 + secs;
    return Number.isFinite(total) && total > 0 ? Math.round(total * 100) / 100 : 0;
  }

  return 0;
}

export function isTransientAiError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err ?? '');
  const lower = msg.toLowerCase();
  return (
    lower.includes('503') ||
    lower.includes('unavailable') ||
    lower.includes('high demand') ||
    lower.includes('overloaded') ||
    lower.includes('429') ||
    lower.includes('resource_exhausted') ||
    lower.includes('rate limit') ||
    lower.includes('timeout') ||
    lower.includes('etimedout') ||
    lower.includes('econnreset') ||
    lower.includes('fetch failed')
  );
}

export function formatAiErrorMessage(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err ?? 'Unexpected AI provider error.');
  let code: number | undefined;
  let status: string | undefined;
  let message = raw;

  // Attempt to unwrap SDK JSON strings like '{"error":{"code":503,"message":"...","status":"UNAVAILABLE"}}'
  const jsonStart = raw.indexOf('{');
  if (jsonStart !== -1) {
    try {
      const parsed = JSON.parse(raw.slice(jsonStart)) as {
        error?: { code?: number; message?: string; status?: string };
        code?: number;
        message?: string;
        status?: string;
      };
      const inner = parsed.error ?? parsed;
      code = inner.code;
      status = inner.status;
      if (inner.message) message = inner.message;
    } catch {
      // Fall back to raw message
    }
  }

  const lower = `${status ?? ''} ${message}`.toLowerCase();
  if (code === 503 || lower.includes('unavailable') || lower.includes('high demand')) {
    return 'The AI vision model is temporarily experiencing high demand (503 UNAVAILABLE) across primary and fallback models. Your reserved credits were automatically refunded—please retry in a few seconds.';
  }
  if (code === 429 || lower.includes('resource_exhausted') || lower.includes('quota')) {
    return 'The AI provider rate limit or quota was temporarily reached (429). Your reserved credits were refunded—please wait briefly and retry.';
  }
  if (code === 401 || code === 403 || lower.includes('api_key_invalid') || lower.includes('permission_denied')) {
    return 'Gemini API key authentication failed. Check GEMINI_API_KEY in Settings > Secrets and try again.';
  }
  return message.length > 260 ? `${message.slice(0, 257)}...` : message;
}

export async function executeWithRetryAndFallback<T>(params: {
  models: readonly string[];
  attemptsPerModel?: number;
  baseDelayMs?: number;
  invoke: (model: string, attempt: number) => Promise<T>;
  onStatusUpdate?: (info: { model: string; attempt: number; reason: string }) => Promise<void> | void;
  sleep?: (ms: number) => Promise<void>;
}): Promise<{ result: T; modelUsed: string }> {
  const attemptsPerModel = Math.max(1, params.attemptsPerModel ?? 3);
  const baseDelayMs = params.baseDelayMs ?? 1200;
  const sleepFn = params.sleep ?? ((ms: number) => new Promise<void>((res) => setTimeout(res, ms)));

  let lastError: unknown = null;

  for (let mIdx = 0; mIdx < params.models.length; mIdx++) {
    const model = params.models[mIdx];
    for (let attempt = 1; attempt <= attemptsPerModel; attempt++) {
      try {
        const result = await params.invoke(model, attempt);
        return { result, modelUsed: model };
      } catch (err) {
        lastError = err;
        const transient = isTransientAiError(err);
        if (!transient) {
          throw new Error(formatAiErrorMessage(err));
        }

        const hasMoreAttemptsThisModel = attempt < attemptsPerModel;
        const hasFallbackModel = mIdx < params.models.length - 1;

        if (hasMoreAttemptsThisModel) {
          const jitter = Math.floor(Math.random() * 350);
          const delayMs = baseDelayMs * Math.pow(2, attempt - 1) + jitter;
          if (params.onStatusUpdate) {
            await params.onStatusUpdate({
              model,
              attempt,
              reason: `${model} busy (503/429) — retrying attempt ${attempt + 1}/${attemptsPerModel}`,
            });
          }
          await sleepFn(delayMs);
        } else if (hasFallbackModel) {
          const nextModel = params.models[mIdx + 1];
          if (params.onStatusUpdate) {
            await params.onStatusUpdate({
              model: nextModel,
              attempt: 1,
              reason: `${model} unavailable — switching to fallback model ${nextModel}`,
            });
          }
        }
      }
    }
  }

  throw new Error(formatAiErrorMessage(lastError));
}

