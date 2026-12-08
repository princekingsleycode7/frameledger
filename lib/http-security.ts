export const ENTITY_ID_REGEX = /^[a-zA-Z0-9_-]{3,64}$/;
export const MAX_MEDIA_RANGE_CHUNK_BYTES = 8 * 1024 * 1024; // 8 MB max per range slice

export function isValidEntityId(id: string | undefined | null): id is string {
  return typeof id === 'string' && ENTITY_ID_REGEX.test(id);
}

export type HttpByteRangeResult =
  | {
      ok: true;
      start: number;
      end: number;
      chunkSize: number;
    }
  | {
      ok: false;
      error: string;
    };

/**
 * Strictly parses an HTTP `Range: bytes=start-end` header against a known file size.
 * Rejects malformed, inverted, negative, or out-of-bounds ranges and caps slice allocations.
 */
export function parseHttpByteRange(
  rangeHeader: string,
  totalSize: number,
  maxChunkBytes = MAX_MEDIA_RANGE_CHUNK_BYTES
): HttpByteRangeResult {
  if (!Number.isInteger(totalSize) || totalSize <= 0) {
    return { ok: false, error: 'Resource is empty or unreadable.' };
  }

  const trimmed = rangeHeader.trim();
  const match = /^bytes=(\d+)-(\d*)$/.exec(trimmed);
  if (!match) {
    return { ok: false, error: 'Malformed HTTP Range header.' };
  }

  const start = Number(match[1]);
  if (!Number.isSafeInteger(start) || start < 0 || start >= totalSize) {
    return { ok: false, error: 'Requested byte range start is out of bounds.' };
  }

  const maxAllowedEnd = Math.min(totalSize - 1, start + Math.max(1, maxChunkBytes) - 1);
  let end = maxAllowedEnd;

  if (match[2].length > 0) {
    const requestedEnd = Number(match[2]);
    if (!Number.isSafeInteger(requestedEnd) || requestedEnd < start) {
      return { ok: false, error: 'Requested byte range end must be >= start.' };
    }
    end = Math.min(requestedEnd, maxAllowedEnd);
  }

  return {
    ok: true,
    start,
    end,
    chunkSize: end - start + 1,
  };
}

export function isAllowedMutationOrigin(params: {
  origin: string | null;
  host: string | null;
  forwardedHost: string | null;
  authorization: string | null;
  requestedWith: string | null;
  secFetchSite: string | null;
}): boolean {
  const targetHost = (
    params.forwardedHost?.split(',')[0]?.trim() ||
    params.host?.trim() ||
    ''
  ).toLowerCase();

  // Whenever the browser/client supplies an Origin header, enforce strict host parity first.
  if (params.origin && params.origin.trim().length > 0) {
    if (!targetHost) return false;
    try {
      const originHost = new URL(params.origin).host.toLowerCase();
      return originHost === targetHost;
    } catch {
      return false;
    }
  }

  if (params.secFetchSite?.trim().toLowerCase() === 'cross-site') {
    return false;
  }

  if (params.authorization?.startsWith('Bearer ') && params.authorization.slice(7).trim().length > 0) {
    return true;
  }

  return params.requestedWith === 'FrameLedger';
}
