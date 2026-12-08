import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { NextRequest, NextResponse } from 'next/server';
import { sanitizeSlug } from '@/lib/export-manifest';
import {
  computeChunkCount,
  sanitizeUploadId,
  validateVideoFileCandidate,
} from '@/lib/media-validation';
import { getPlanById, UPLOAD_LIMITS } from '@/lib/pricing';
import { inspectVideoMedia, type MediaInspectionResult } from '@/lib/server/media';
import {
  assertProjectOwnership,
  getAuthenticatedUser,
  invalidIdResponse,
  isValidEntityId,
  unauthorizedResponse,
  verifyMutationOrigin,
} from '@/lib/server/request-auth';
import {
  ensureStorageDir,
  mutateDb,
  readDb,
  resolveSafeStoragePath,
  SAMPLE_VIDEO_PATH,
  writeStorageFile,
} from '@/lib/server/store';

const MAX_CHUNK_PAYLOAD_BYTES = 4 * 1024 * 1024; // 4 MB strict ceiling per chunk request

async function saveInspectedVideoToProject(params: {
  projectId: string;
  fileKey: string;
  absPath: string;
  originalName: string;
  mimeType: string;
  sizeBytes: number;
  maxDurationSec: number;
  planName: string;
  isSample: boolean;
}): Promise<{ project: unknown; inspection: MediaInspectionResult }> {
  const inspection = await inspectVideoMedia(params.absPath);
  if (inspection.durationSec > params.maxDurationSec) {
    await fs.unlink(params.absPath).catch(() => undefined);
    const maxMin = Math.round(params.maxDurationSec / 60);
    throw new Error(
      `Video duration (${Math.round(inspection.durationSec)}s) exceeds your ${params.planName} plan limit (${maxMin} min / ${params.maxDurationSec}s). Upgrade to Pro or Team via Paystack to upload longer videos.`
    );
  }

  const updatedProject = await mutateDb((mutDb) => {
    const target = mutDb.projects.find((p) => p.id === params.projectId);
    if (!target) throw new Error('Project not found.');
    const ts = new Date().toISOString();
    target.sourceMedia = {
      fileKey: params.fileKey,
      fileName: params.originalName,
      mimeType: params.mimeType,
      sizeBytes: params.sizeBytes,
      durationSec: inspection.durationSec,
      width: inspection.width,
      height: inspection.height,
      fps: inspection.fps,
      hasAudio: inspection.hasAudio,
      uploadedAt: ts,
      isSample: params.isSample,
    };
    target.status = 'draft';
    target.updatedAt = ts;
    return target;
  });

  return { project: updatedProject, inspection };
}

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  if (!verifyMutationOrigin(req)) {
    return NextResponse.json({ error: 'Invalid origin.' }, { status: 403 });
  }
  const user = await getAuthenticatedUser(req);
  if (!user) return unauthorizedResponse();

  const { id } = await context.params;
  if (!isValidEntityId(id)) return invalidIdResponse();
  const db = await readDb();
  const project = db.projects.find((p) => p.id === id);
  const authError = assertProjectOwnership(project, user);
  if (authError || !project) return authError!;

  const plan = getPlanById(user.role === 'admin' ? 'team' : user.planId);
  const contentType = (req.headers.get('content-type') || '').toLowerCase();
  const maxBytes = Math.min(UPLOAD_LIMITS.maxFileSizeBytes, plan.maxUploadMb * 1024 * 1024);

  try {
    // 1. Binary chunk upload mode (under Cloud Run's ~32 MB HTTP request ceiling)
    if (contentType.includes('application/octet-stream')) {
      const uploadId = sanitizeUploadId(req.headers.get('x-upload-id') || '');
      const chunkIndex = Number(req.headers.get('x-chunk-index'));
      const totalChunks = Number(req.headers.get('x-total-chunks'));

      if (
        !uploadId ||
        !Number.isInteger(chunkIndex) ||
        !Number.isInteger(totalChunks) ||
        chunkIndex < 0 ||
        totalChunks < 1 ||
        totalChunks > 256 ||
        chunkIndex >= totalChunks
      ) {
        return NextResponse.json({ error: 'Invalid upload chunk metadata.' }, { status: 400 });
      }

      const chunkBuf = Buffer.from(await req.arrayBuffer());
      if (chunkBuf.byteLength === 0 || chunkBuf.byteLength > MAX_CHUNK_PAYLOAD_BYTES) {
        return NextResponse.json(
          { error: 'Upload chunk size is invalid or exceeds 4 MB chunk limit.' },
          { status: 400 }
        );
      }

      const tmpRelDir = `projects/${id}/tmp/${uploadId}`;
      const tmpAbsDir = resolveSafeStoragePath(tmpRelDir);
      await fs.access(tmpAbsDir).catch(() => {
        throw new Error('Upload session expired or not initialized. Please retry upload.');
      });

      const chunkKey = `${tmpRelDir}/chunk_${String(chunkIndex).padStart(5, '0')}.part`;
      await writeStorageFile(chunkKey, chunkBuf);

      return NextResponse.json({
        ok: true,
        uploadId,
        chunkIndex,
        receivedBytes: chunkBuf.byteLength,
      });
    }

    // 2. JSON control actions: sample clip, init_chunked, or finalize_chunked
    if (contentType.includes('application/json')) {
      const body = (await req.json()) as {
        useSample?: boolean;
        action?: 'init_chunked' | 'finalize_chunked';
        uploadId?: string;
        fileName?: string;
        mimeType?: string;
        sizeBytes?: number;
        totalChunks?: number;
      };

      if (body.useSample) {
        const buffer = await fs.readFile(SAMPLE_VIDEO_PATH);
        const fileKey = `projects/${id}/source/${Date.now()}_nocturne_espresso_sample.mp4`;
        const absPath = await writeStorageFile(fileKey, buffer);
        const result = await saveInspectedVideoToProject({
          projectId: id,
          fileKey,
          absPath,
          originalName: 'nocturne_espresso_sample.mp4',
          mimeType: 'video/mp4',
          sizeBytes: buffer.byteLength,
          maxDurationSec: plan.maxDurationSec,
          planName: plan.name,
          isSample: true,
        });
        return NextResponse.json(result);
      }

      if (body.action === 'init_chunked') {
        const validation = validateVideoFileCandidate({
          fileName: body.fileName ?? '',
          mimeType: body.mimeType,
          sizeBytes: Number(body.sizeBytes ?? 0),
          maxUploadMb: plan.maxUploadMb,
        });
        if (!validation.valid) {
          return NextResponse.json({ error: validation.error }, { status: 400 });
        }

        const expectedChunks = computeChunkCount(Number(body.sizeBytes));
        const uploadId = `upl_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;
        await ensureStorageDir(`projects/${id}/tmp/${uploadId}`);

        return NextResponse.json({
          uploadId,
          chunkSizeBytes: UPLOAD_LIMITS.chunkSizeBytes,
          totalChunks: expectedChunks,
          resolvedMimeType: validation.resolvedMimeType,
          maxUploadMb: plan.maxUploadMb,
          maxDurationSec: plan.maxDurationSec,
        });
      }

      if (body.action === 'finalize_chunked') {
        const uploadId = sanitizeUploadId(body.uploadId ?? '');
        const totalChunks = Number(body.totalChunks ?? 0);
        const originalName = body.fileName || 'reference_video.mp4';
        if (!uploadId || !Number.isInteger(totalChunks) || totalChunks < 1 || totalChunks > 256) {
          return NextResponse.json({ error: 'Invalid chunked upload finalization request.' }, { status: 400 });
        }

        const tmpRelDir = `projects/${id}/tmp/${uploadId}`;
        const tmpAbsDir = resolveSafeStoragePath(tmpRelDir);

        const ext = path.extname(originalName).toLowerCase() || '.mp4';
        const safeFileName = `${sanitizeSlug(path.basename(originalName, ext))}${ext}`;
        const fileKey = `projects/${id}/source/${Date.now()}_${safeFileName}`;
        const absPath = resolveSafeStoragePath(fileKey);
        await fs.mkdir(path.dirname(absPath), { recursive: true });

        let totalBytes = 0;
        const handle = await fs.open(absPath, 'w');
        try {
          for (let i = 0; i < totalChunks; i++) {
            const chunkPath = resolveSafeStoragePath(
              `${tmpRelDir}/chunk_${String(i).padStart(5, '0')}.part`
            );
            const chunkData = await fs.readFile(chunkPath).catch(() => {
              throw new Error(`Missing upload chunk ${i + 1} of ${totalChunks}. Please retry upload.`);
            });
            totalBytes += chunkData.byteLength;
            if (totalBytes > maxBytes) {
              throw new Error(`Combined upload exceeds your plan limit (${plan.maxUploadMb} MB max).`);
            }
            await handle.write(chunkData);
          }
        } catch (assembleErr) {
          await handle.close().catch(() => undefined);
          await fs.unlink(absPath).catch(() => undefined);
          await fs.rm(tmpAbsDir, { recursive: true, force: true }).catch(() => undefined);
          throw assembleErr;
        }
        await handle.close();
        await fs.rm(tmpAbsDir, { recursive: true, force: true }).catch(() => undefined);

        const validation = validateVideoFileCandidate({
          fileName: originalName,
          mimeType: body.mimeType,
          sizeBytes: totalBytes,
          maxUploadMb: plan.maxUploadMb,
        });
        if (!validation.valid) {
          await fs.unlink(absPath).catch(() => undefined);
          return NextResponse.json({ error: validation.error }, { status: 400 });
        }

        const result = await saveInspectedVideoToProject({
          projectId: id,
          fileKey,
          absPath,
          originalName,
          mimeType: validation.resolvedMimeType,
          sizeBytes: totalBytes,
          maxDurationSec: plan.maxDurationSec,
          planName: plan.name,
          isSample: false,
        });
        return NextResponse.json(result);
      }

      return NextResponse.json({ error: 'Unsupported upload action.' }, { status: 400 });
    }

    // 3. Direct multipart form upload (for smaller files)
    const formData = await req.formData();
    const file = formData.get('video');
    if (!(file instanceof File)) {
      return NextResponse.json({ error: 'No video file provided.' }, { status: 400 });
    }

    const validation = validateVideoFileCandidate({
      fileName: file.name,
      mimeType: file.type,
      sizeBytes: file.size,
      maxUploadMb: plan.maxUploadMb,
    });
    if (!validation.valid) {
      return NextResponse.json({ error: validation.error }, { status: 400 });
    }

    const buffer = Buffer.from(await file.arrayBuffer());
    const ext = validation.ext || '.mp4';
    const safeFileName = `${sanitizeSlug(path.basename(file.name, ext))}${ext}`;
    const fileKey = `projects/${id}/source/${Date.now()}_${safeFileName}`;
    const absPath = await writeStorageFile(fileKey, buffer);

    const result = await saveInspectedVideoToProject({
      projectId: id,
      fileKey,
      absPath,
      originalName: file.name,
      mimeType: validation.resolvedMimeType,
      sizeBytes: buffer.byteLength,
      maxDurationSec: plan.maxDurationSec,
      planName: plan.name,
      isSample: false,
    });
    return NextResponse.json(result);
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Video validation or upload failed.' },
      { status: 400 }
    );
  }
}
