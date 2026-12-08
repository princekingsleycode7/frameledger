import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { runProjectAssistantChat } from '@/lib/server/ai-adapters';
import {
  assertProjectOwnership,
  getAuthenticatedUser,
  invalidIdResponse,
  isValidEntityId,
  unauthorizedResponse,
  verifyMutationOrigin,
} from '@/lib/server/request-auth';
import { readDb } from '@/lib/server/store';

const AssistantSchema = z.object({
  message: z.string().trim().min(2).max(1000),
  selectedShotId: z.string().optional(),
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

  const parsed = AssistantSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: 'Message is required.' }, { status: 400 });
  }

  try {
    const result = await runProjectAssistantChat({
      project,
      userMessage: parsed.data.message,
      selectedShotId: parsed.data.selectedShotId,
    });
    return NextResponse.json(result);
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Assistant unavailable.' },
      { status: 400 }
    );
  }
}
