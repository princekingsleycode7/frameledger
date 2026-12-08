import crypto from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { checkGenerationEntitlement } from '@/lib/entitlements';
import { calculateOperationCredits } from '@/lib/pricing';
import { runImageGenerationJob } from '@/lib/server/job-runner';
import {
  assertProjectOwnership,
  getAuthenticatedUser,
  invalidIdResponse,
  isValidEntityId,
  unauthorizedResponse,
  verifyMutationOrigin,
} from '@/lib/server/request-auth';
import { readDb } from '@/lib/server/store';

const ImageGenSchema = z.object({
  targetType: z.enum(['shot', 'character', 'location', 'prop']),
  targetId: z.string().min(1),
  prompt: z.string().trim().min(5, 'Prompt must be at least 5 characters.').max(1500),
  model: z
    .enum(['gemini-3.1-flash-lite-image', 'gemini-nano-banana-2.1'])
    .default('gemini-3.1-flash-lite-image'),
  aspectRatio: z.enum(['16:9', '9:16', '1:1', '4:3', '3:4']).default('16:9'),
  quality: z.enum(['standard', 'high']).default('standard'),
  sourceAssetId: z.string().optional(),
  idempotencyKey: z.string().min(4).max(120).optional(),
  confirmCharge: z.literal(true),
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
    return NextResponse.json({ error: 'Invalid JSON.' }, { status: 400 });
  }

  const parsed = ImageGenSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? 'Invalid image generation request.' },
      { status: 400 }
    );
  }

  const d = parsed.data;
  const op = d.sourceAssetId ? 'image_edit' : 'image_generation';
  const entitlement = checkGenerationEntitlement({
    user,
    jobs: db.jobs,
    operation: op,
    imageModel: d.model,
    imageQuality: d.quality,
  });
  if (!entitlement.allowed) {
    return NextResponse.json(
      {
        error: entitlement.reason,
        code: entitlement.code,
        upgradeRequired: true,
        quota: entitlement.quota,
      },
      { status: 403 }
    );
  }

  const estimate = calculateOperationCredits({
    operation: op,
    imageModel: d.model,
    imageQuality: d.quality,
    outputCount: 1,
  });

  try {
    const result = await runImageGenerationJob({
      userId: user.id,
      projectId: project.id,
      targetType: d.targetType,
      targetId: d.targetId,
      prompt: d.prompt,
      model: d.model,
      aspectRatio: d.aspectRatio,
      quality: d.quality,
      estimatedCredits: estimate.credits,
      sourceAssetId: d.sourceAssetId,
      idempotencyKey: d.idempotencyKey || `img_${d.targetId}_${crypto.randomUUID().slice(0, 8)}`,
    });

    return NextResponse.json(result);
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Image generation failed.' },
      { status: 400 }
    );
  }
}
