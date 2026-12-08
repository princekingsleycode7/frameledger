import crypto from 'node:crypto';
import JSZip from 'jszip';
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import {
  buildProjectExportPlan,
  computeSheetGrid,
  getTargetVideoModelInfo,
  sanitizeSlug,
  validateExportSafety,
} from '@/lib/export-manifest';
import { stitchImageSheetWithFfmpeg } from '@/lib/server/media';
import {
  assertProjectOwnership,
  getAuthenticatedUser,
  invalidIdResponse,
  isValidEntityId,
  unauthorizedResponse,
  verifyMutationOrigin,
} from '@/lib/server/request-auth';
import {
  mutateDb,
  readDb,
  readStorageFile,
  storageFileExists,
} from '@/lib/server/store';

const ExportSchema = z.object({
  exportMode: z.enum(['lean', 'full']).default('lean'),
  imagesPerSheet: z.number().int().min(1).max(6).default(6),
  targetVideoModel: z
    .enum(['veo', 'kling', 'runway', 'sora', 'luma', 'universal'])
    .default('veo'),
  includeStitchedSheets: z.boolean().default(true),
  includeSourceVideo: z.boolean().default(false),
  includeVersionHistory: z.boolean().default(true),
  approvedAssetsOnly: z.boolean().default(true),
});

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

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    body = {};
  }

  const parsed = ExportSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || 'Invalid export options.' },
      { status: 400 }
    );
  }
  const options = parsed.data;

  const plan = buildProjectExportPlan(project, options);
  const safety = validateExportSafety(plan.textFiles);
  if (!safety.safe) {
    return NextResponse.json(
      { error: safety.reason || 'Export safety validation failed.' },
      { status: 500 }
    );
  }

  const zip = new JSZip();

  // Stitch contact sheets (used in Lean mode as sole contents, and optionally in Full Manifest mode)
  let stitchedCount = 0;
  for (const sheet of plan.stitchedSheets) {
    const tileInputs: { buffer: Buffer; label?: string }[] = [];
    for (const item of sheet.items) {
      if (await storageFileExists(item.fileKey)) {
        const buffer = await readStorageFile(item.fileKey);
        tileInputs.push({ buffer, label: item.label });
      }
    }
    if (tileInputs.length > 0) {
      const grid = computeSheetGrid(tileInputs.length);
      const sheetBuffer = await stitchImageSheetWithFfmpeg(tileInputs, {
        cols: grid.cols,
        rows: grid.rows,
      });
      zip.file(sheet.archivePath, sheetBuffer);
      stitchedCount += 1;
    }
  }

  if (options.exportMode === 'lean' && stitchedCount === 0) {
    return NextResponse.json(
      {
        error:
          'No storyboard keyframes or approved images are available to stitch yet. Analyze a video or generate visual assets first.',
      },
      { status: 400 }
    );
  }

  // Full Manifest files (empty in Lean mode)
  for (const [archivePath, content] of Object.entries(plan.textFiles)) {
    zip.file(archivePath, content);
  }

  for (const target of plan.thumbnailCopyTargets) {
    if (await storageFileExists(target.fileKey)) {
      const buf = await readStorageFile(target.fileKey);
      zip.file(target.archivePath, buf);
    }
  }

  for (const target of plan.assetCopyTargets) {
    if (await storageFileExists(target.fileKey)) {
      const buf = await readStorageFile(target.fileKey);
      zip.file(target.archivePath, buf);
    }
  }

  if (options.exportMode === 'full' && options.includeSourceVideo && project.sourceMedia) {
    if (await storageFileExists(project.sourceMedia.fileKey)) {
      const videoBuf = await readStorageFile(project.sourceMedia.fileKey);
      const sourceArchivePath = `source/${sanitizeSlug(project.sourceMedia.fileName)}.mp4`;
      zip.file(sourceArchivePath, videoBuf);
    }
  }

  const zipBytes = await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });

  // Validate generated ZIP can be parsed back cleanly before presenting
  const verifiedZip = await JSZip.loadAsync(zipBytes);
  const entryCount = Object.keys(verifiedZip.files).length;
  if (entryCount === 0) {
    return NextResponse.json({ error: 'Generated export ZIP was empty.' }, { status: 500 });
  }

  const modelInfo = getTargetVideoModelInfo(options.targetVideoModel);
  const ts = new Date().toISOString();
  await mutateDb((mutDb) => {
    const p = mutDb.projects.find((pr) => pr.id === project.id);
    if (p) {
      p.lastExportAt = ts;
      p.status = 'completed';
      p.updatedAt = ts;
    }
    mutDb.jobs.unshift({
      id: `job_${crypto.randomUUID().slice(0, 8)}`,
      projectId: project.id,
      userId: user.id,
      type: 'zip_export',
      status: 'completed',
      stageLabel:
        options.exportMode === 'lean'
          ? `Lean stitched sheets (${options.imagesPerSheet}/sheet · ${modelInfo.shortTag})`
          : `Full manifest ZIP (${modelInfo.shortTag})`,
      progressPct: 100,
      idempotencyKey: `export_${project.id}_${Date.now()}`,
      estimatedCredits: 0,
      chargedCredits: 0,
      provider: 'frameledger-packager',
      model: options.targetVideoModel,
      resultSummary: `${entryCount} file${entryCount === 1 ? '' : 's'} packaged (${options.exportMode})`,
      createdAt: ts,
      updatedAt: ts,
    });
  });

  const fileName =
    options.exportMode === 'lean'
      ? `${sanitizeSlug(project.name)}_lean_sheets_${options.targetVideoModel}.zip`
      : `${sanitizeSlug(project.name)}_full_manifest_${options.targetVideoModel}.zip`;

  return new NextResponse(new Uint8Array(zipBytes), {
    status: 200,
    headers: {
      'Content-Type': 'application/zip',
      'Content-Disposition': `attachment; filename="${fileName}"`,
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'no-store',
    },
  });
}
