import crypto from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { checkGenerationEntitlement } from '@/lib/entitlements';
import { calculateOperationCredits } from '@/lib/pricing';
import { runSingleShotPromptRegen } from '@/lib/server/job-runner';
import {
  assertProjectOwnership,
  getAuthenticatedUser,
  invalidIdResponse,
  isValidEntityId,
  unauthorizedResponse,
  verifyMutationOrigin,
} from '@/lib/server/request-auth';
import { readDb } from '@/lib/server/store';

const RegenSchema = z.object({
  directionNote: z.string().trim().max(400).optional().default(''),
  idempotencyKey: z.string().min(4).max(120).optional(),
  confirmCharge: z.literal(true),
});

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string; shotId: string }> }
) {
  if (!verifyMutationOrigin(req)) {
    return NextResponse.json({ error: 'Invalid origin.' }, { status: 403 });
  }
  const user = await getAuthenticatedUser(req);
  if (!user) return unauthorizedResponse();

  const { id, shotId } = await context.params;
  if (!isValidEntityId(id) || !isValidEntityId(shotId)) return invalidIdResponse();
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

  const parsed = RegenSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: 'Charge confirmation required.' }, { status: 400 });
  }

  const entitlement = checkGenerationEntitlement({
    user,
    jobs: db.jobs,
    operation: 'prompt_regeneration',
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

  const estimate = calculateOperationCredits({ operation: 'prompt_regeneration' });

  try {
    const result = await runSingleShotPromptRegen({
      userId: user.id,
      projectId: id,
      shotId,
      directionNote: parsed.data.directionNote,
      estimatedCredits: estimate.credits,
      idempotencyKey: parsed.data.idempotencyKey || `regen_${shotId}_${crypto.randomUUID().slice(0, 8)}`,
    });
    return NextResponse.json(result);
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Prompt regeneration failed.' },
      { status: 400 }
    );
  }
}
