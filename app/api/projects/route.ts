import crypto from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { buildUserQuotaSnapshot } from '@/lib/entitlements';
import { getAuthenticatedUser, unauthorizedResponse, verifyMutationOrigin } from '@/lib/server/request-auth';
import { mutateDb, readDb } from '@/lib/server/store';
import type { Project } from '@/lib/types';

export async function GET(req: NextRequest) {
  const user = await getAuthenticatedUser(req);
  if (!user) return unauthorizedResponse();

  const db = await readDb();
  const projects = db.projects.filter((p) => p.ownerId === user.id && !p.archived);
  const archivedProjects = db.projects.filter((p) => p.ownerId === user.id && p.archived);
  const jobs = db.jobs.filter((j) => j.userId === user.id).slice(0, 30);
  const creditAccount = db.creditAccounts.find((a) => a.userId === user.id) ?? null;

  return NextResponse.json({
    projects,
    archivedProjects,
    jobs,
    creditAccount,
    quota: buildUserQuotaSnapshot(user, db.jobs),
  });
}

const CreateProjectSchema = z.object({
  name: z.string().trim().min(2, 'Project name must be at least 2 characters').max(120),
  clientOrCampaign: z.string().trim().max(120).optional().default(''),
  intent: z.string().trim().max(500).optional().default('Reverse engineer reference video into editable shots, prompts, and continuity assets.'),
  targetFormat: z.string().trim().max(80).optional().default('Commercial / Film'),
  aspectRatio: z.enum(['16:9', '9:16', '1:1', '4:3']).optional().default('16:9'),
});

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

  const parsed = CreateProjectSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? 'Invalid project fields.' },
      { status: 400 }
    );
  }

  const ts = new Date().toISOString();
  const project: Project = {
    id: `proj_${crypto.randomUUID().slice(0, 8)}`,
    ownerId: user.id,
    name: parsed.data.name,
    clientOrCampaign: parsed.data.clientOrCampaign,
    intent: parsed.data.intent,
    targetFormat: parsed.data.targetFormat,
    aspectRatio: parsed.data.aspectRatio,
    status: 'draft',
    archived: false,
    scenes: [],
    shots: [],
    characters: [],
    locations: [],
    props: [],
    assets: [],
    audioTranscript: [],
    createdAt: ts,
    updatedAt: ts,
  };

  await mutateDb((db) => {
    db.projects.unshift(project);
    db.auditEvents.unshift({
      id: `aud_${crypto.randomUUID().slice(0, 8)}`,
      actorId: user.id,
      actorRole: user.role,
      action: 'project_created',
      targetType: 'project',
      targetId: project.id,
      metadata: { name: project.name },
      createdAt: ts,
    });
  });

  return NextResponse.json({ project }, { status: 201 });
}
