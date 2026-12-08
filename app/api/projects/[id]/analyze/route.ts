import crypto from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { checkGenerationEntitlement } from '@/lib/entitlements';
import { calculateOperationCredits } from '@/lib/pricing';
import { enqueueVideoAnalysisJob } from '@/lib/server/job-runner';
import {
  assertProjectOwnership,
  getAuthenticatedUser,
  invalidIdResponse,
  isValidEntityId,
  unauthorizedResponse,
  verifyMutationOrigin,
} from '@/lib/server/request-auth';
import { readDb } from '@/lib/server/store';

const AnalyzeSchema = z.object({
  analysisProfile: z.enum(['standard', 'detailed_audio']).default('standard'),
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

  if (!project.sourceMedia) {
    return NextResponse.json(
      { error: 'Upload a reference video or load the sample clip before running analysis.' },
      { status: 400 }
    );
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON.' }, { status: 400 });
  }

  const parsed = AnalyzeSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'Explicit charge confirmation is required before running video analysis.' },
      { status: 400 }
    );
  }

  const entitlement = checkGenerationEntitlement({
    user,
    jobs: db.jobs,
    operation: 'video_analysis',
    durationSec: project.sourceMedia.durationSec,
    analysisProfile: parsed.data.analysisProfile,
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
    operation: 'video_analysis',
    durationSec: project.sourceMedia.durationSec,
    analysisProfile: parsed.data.analysisProfile,
  });

  try {
    const job = await enqueueVideoAnalysisJob({
      userId: user.id,
      projectId: project.id,
      estimatedCredits: estimate.credits,
      analysisProfile: parsed.data.analysisProfile,
      idempotencyKey: parsed.data.idempotencyKey || `analyze_${project.id}_${crypto.randomUUID().slice(0, 8)}`,
    });

    return NextResponse.json({ job, estimate }, { status: 202 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Unable to start analysis job.' },
      { status: 400 }
    );
  }
}
