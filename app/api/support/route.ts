import crypto from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import {
  getAuthenticatedUser,
  unauthorizedResponse,
  verifyMutationOrigin,
} from '@/lib/server/request-auth';
import { mutateDb, readDb } from '@/lib/server/store';

const SupportSchema = z.object({
  category: z.enum(['failed_job', 'billing_dispute', 'analysis_quality', 'feedback']),
  subject: z.string().trim().min(3).max(140),
  message: z.string().trim().min(8).max(2000),
  projectId: z.string().optional(),
  jobId: z.string().optional(),
});

export async function GET(req: NextRequest) {
  const user = await getAuthenticatedUser(req);
  if (!user) return unauthorizedResponse();

  const db = await readDb();
  const tickets = db.supportTickets.filter((t) => t.userId === user.id);
  return NextResponse.json({ tickets });
}

export async function POST(req: NextRequest) {
  if (!verifyMutationOrigin(req)) {
    return NextResponse.json({ error: 'Invalid origin.' }, { status: 403 });
  }
  const user = await getAuthenticatedUser(req);
  if (!user) return unauthorizedResponse();

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON.' }, { status: 400 });
  }

  const parsed = SupportSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? 'Invalid support request.' },
      { status: 400 }
    );
  }

  const ticket = {
    id: `tkt_${crypto.randomUUID().slice(0, 8)}`,
    userId: user.id,
    userEmail: user.email,
    projectId: parsed.data.projectId,
    jobId: parsed.data.jobId,
    category: parsed.data.category,
    subject: parsed.data.subject,
    message: parsed.data.message,
    status: 'open' as const,
    createdAt: new Date().toISOString(),
  };

  await mutateDb((db) => {
    db.supportTickets.unshift(ticket);
  });

  return NextResponse.json({ ticket }, { status: 201 });
}
