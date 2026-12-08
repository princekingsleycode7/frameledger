'use client';

let inMemoryToken: string | null = null;
let inMemoryMediaToken: string | null = null;

export function setAuthToken(token: string | null) {
  inMemoryToken = token;
  if (!token) {
    inMemoryMediaToken = null;
  }
}

export function setMediaToken(token: string | null) {
  inMemoryMediaToken = token;
}

export function getAuthToken(): string | null {
  return inMemoryToken;
}

export function authHeaders(extra?: Record<string, string>): Record<string, string> {
  const headers: Record<string, string> = {
    'X-Requested-With': 'FrameLedger',
    ...(extra ?? {}),
  };
  if (inMemoryToken) {
    headers['Authorization'] = `Bearer ${inMemoryToken}`;
  }
  return headers;
}

export async function apiFetch<T>(url: string, init?: RequestInit): Promise<T> {
  const isFormData = typeof FormData !== 'undefined' && init?.body instanceof FormData;
  const headers = authHeaders(
    isFormData
      ? undefined
      : {
          'Content-Type': 'application/json',
        }
  );

  const res = await fetch(url, {
    ...init,
    credentials: 'include',
    headers: {
      ...headers,
      ...(init?.headers as Record<string, string> | undefined),
    },
  });

  if (!res.ok) {
    let errMsg = `Request failed (${res.status})`;
    try {
      const data = (await res.json()) as { error?: string };
      if (data.error) errMsg = data.error;
    } catch {
      // ignore non-JSON error
    }
    throw new Error(errMsg);
  }

  return (await res.json()) as T;
}

export function getPrivateFileUrl(projectId: string, fileKey: string): string {
  const prefix = `projects/${projectId}/`;
  const trimmed = fileKey.startsWith(prefix) ? fileKey.slice(prefix.length) : fileKey;
  const basePath = `/api/files/${encodeURIComponent(projectId)}/${trimmed
    .split('/')
    .map(encodeURIComponent)
    .join('/')}`;
  if (inMemoryMediaToken) {
    return `${basePath}?mt=${encodeURIComponent(inMemoryMediaToken)}`;
  }
  return basePath;
}

export function formatProjectStatus(status: string): string {
  const map: Record<string, string> = {
    draft: 'Draft',
    uploading: 'Uploading',
    queued: 'Queued',
    processing: 'Processing',
    needs_review: 'Needs Review',
    in_progress: 'In Progress',
    ready_to_export: 'Ready to Export',
    exporting: 'Exporting',
    completed: 'Completed',
    failed: 'Action Required',
  };
  return map[status] ?? status;
}

export function formatProvenance(tag: string): string {
  if (tag === 'observed') return 'Observed';
  if (tag === 'inferred') return 'Inferred';
  return 'User Edit';
}
