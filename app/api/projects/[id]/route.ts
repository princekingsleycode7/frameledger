import crypto from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import {
  addManualShot,
  deleteShot,
  mergeWithNextShot,
  moveShot,
  splitShotAtMidpoint,
  updateShotFields,
} from '@/lib/storyboard-ops';
import {
  assertProjectOwnership,
  getAuthenticatedUser,
  invalidIdResponse,
  isValidEntityId,
  unauthorizedResponse,
  verifyMutationOrigin,
} from '@/lib/server/request-auth';
import { mutateDb, readDb } from '@/lib/server/store';

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const user = await getAuthenticatedUser(req);
  if (!user) return unauthorizedResponse();

  const { id } = await context.params;
  if (!isValidEntityId(id)) return invalidIdResponse();
  const db = await readDb();
  const project = db.projects.find((p) => p.id === id);
  const authError = assertProjectOwnership(project, user);
  if (authError) return authError;

  const jobs = db.jobs.filter((j) => j.projectId === id).slice(0, 20);
  return NextResponse.json({ project, jobs });
}

const PatchProjectSchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('update_meta'),
    name: z.string().trim().min(2).max(120).optional(),
    clientOrCampaign: z.string().trim().max(120).optional(),
    intent: z.string().trim().max(500).optional(),
    aspectRatio: z.enum(['16:9', '9:16', '1:1', '4:3']).optional(),
    status: z
      .enum(['draft', 'needs_review', 'in_progress', 'ready_to_export', 'completed'])
      .optional(),
  }),
  z.object({
    action: z.literal('update_shot'),
    shotId: z.string().min(1),
    patch: z.object({
      title: z.string().trim().min(1).max(140).optional(),
      description: z.string().trim().max(1000).optional(),
      subjectsAndAction: z.string().trim().max(1000).optional(),
      framing: z.string().trim().max(300).optional(),
      cameraMovement: z.string().trim().max(300).optional(),
      lightingStyle: z.string().trim().max(300).optional(),
      dialogueAudio: z.string().trim().max(600).optional(),
      productionPrompt: z.string().trim().max(1500).optional(),
      confidenceNotes: z.string().trim().max(600).optional(),
      continuityLinks: z
        .object({
          characterIds: z.array(z.string()),
          locationIds: z.array(z.string()),
          propNames: z.array(z.string()),
        })
        .optional(),
    }),
  }),
  z.object({
    action: z.literal('restore_prompt_version'),
    shotId: z.string().min(1),
    revisionId: z.string().min(1),
  }),
  z.object({
    action: z.literal('split_shot'),
    shotId: z.string().min(1),
  }),
  z.object({
    action: z.literal('merge_shot'),
    shotId: z.string().min(1),
  }),
  z.object({
    action: z.literal('move_shot'),
    shotId: z.string().min(1),
    direction: z.enum(['up', 'down']),
  }),
  z.object({
    action: z.literal('add_shot'),
    sceneId: z.string().min(1),
    title: z.string().trim().min(1).max(120).optional(),
  }),
  z.object({
    action: z.literal('delete_shot'),
    shotId: z.string().min(1),
  }),
  z.object({
    action: z.literal('upsert_character'),
    character: z.object({
      id: z.string().optional(),
      name: z.string().trim().min(1).max(100),
      role: z.string().trim().max(100).default('Supporting'),
      appearance: z.string().trim().max(600),
      wardrobe: z.string().trim().max(600),
      keyTraits: z.array(z.string().trim()).default([]),
      continuityConstraints: z.string().trim().max(600).default(''),
      linkedShotIds: z.array(z.string()).default([]),
    }),
  }),
  z.object({
    action: z.literal('upsert_location'),
    location: z.object({
      id: z.string().optional(),
      name: z.string().trim().min(1).max(100),
      environmentType: z.string().trim().max(100),
      lightingAndAtmosphere: z.string().trim().max(600),
      architecturalDetails: z.string().trim().max(600),
      continuityConstraints: z.string().trim().max(600).default(''),
      linkedShotIds: z.array(z.string()).default([]),
    }),
  }),
  z.object({
    action: z.literal('set_asset_approval'),
    assetId: z.string().min(1),
    approvalState: z.enum(['draft', 'approved', 'rejected']).optional(),
    isFavorite: z.boolean().optional(),
  }),
  z.object({
    action: z.literal('archive'),
    archived: z.boolean(),
  }),
]);

export async function PATCH(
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
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON.' }, { status: 400 });
  }

  const parsed = PatchProjectSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? 'Invalid project update.' },
      { status: 400 }
    );
  }

  try {
    const updatedProject = await mutateDb((db) => {
      const project = db.projects.find((p) => p.id === id);
      const authError = assertProjectOwnership(project, user);
      if (authError || !project) {
        throw new Error(project ? 'FORBIDDEN' : 'NOT_FOUND');
      }

      const data = parsed.data;
      const ts = new Date().toISOString();

      switch (data.action) {
        case 'update_meta': {
          if (data.name !== undefined) project.name = data.name;
          if (data.clientOrCampaign !== undefined) project.clientOrCampaign = data.clientOrCampaign;
          if (data.intent !== undefined) project.intent = data.intent;
          if (data.aspectRatio !== undefined) project.aspectRatio = data.aspectRatio;
          if (data.status !== undefined) project.status = data.status;
          break;
        }
        case 'update_shot': {
          project.shots = updateShotFields(project.shots, data.shotId, data.patch, user.name);
          if (project.status === 'needs_review') project.status = 'in_progress';
          break;
        }
        case 'restore_prompt_version': {
          const shot = project.shots.find((s) => s.id === data.shotId);
          if (!shot) throw new Error('Shot not found.');
          const rev = shot.promptHistory.find((r) => r.id === data.revisionId);
          if (!rev) throw new Error('Prompt revision not found.');
          project.shots = updateShotFields(
            project.shots,
            data.shotId,
            { productionPrompt: rev.canonicalPrompt },
            user.name
          );
          break;
        }
        case 'split_shot': {
          project.shots = splitShotAtMidpoint(project.shots, data.shotId);
          break;
        }
        case 'merge_shot': {
          project.shots = mergeWithNextShot(project.shots, data.shotId);
          break;
        }
        case 'move_shot': {
          project.shots = moveShot(project.shots, data.shotId, data.direction);
          break;
        }
        case 'add_shot': {
          if (project.scenes.length === 0) {
            const scId = `sc_${crypto.randomUUID().slice(0, 8)}`;
            project.scenes.push({
              id: scId,
              sequence: 1,
              title: 'Main Sequence',
              startSec: 0,
              endSec: 10,
              summary: 'Creator-defined scene',
            });
            project.shots = addManualShot(project.shots, scId, { title: data.title });
          } else {
            project.shots = addManualShot(project.shots, data.sceneId, { title: data.title });
          }
          break;
        }
        case 'delete_shot': {
          project.shots = deleteShot(project.shots, data.shotId);
          break;
        }
        case 'upsert_character': {
          const ch = data.character;
          if (ch.id) {
            const existing = project.characters.find((c) => c.id === ch.id);
            if (existing) {
              existing.name = ch.name;
              existing.role = ch.role;
              existing.appearance = ch.appearance;
              existing.wardrobe = ch.wardrobe;
              existing.keyTraits = ch.keyTraits;
              existing.continuityConstraints = ch.continuityConstraints;
              existing.linkedShotIds = ch.linkedShotIds;
              existing.provenance = 'user_defined';
            }
          } else {
            project.characters.push({
              id: `char_${crypto.randomUUID().slice(0, 8)}`,
              name: ch.name,
              role: ch.role,
              appearance: ch.appearance,
              wardrobe: ch.wardrobe,
              keyTraits: ch.keyTraits,
              continuityConstraints: ch.continuityConstraints,
              provenance: 'user_defined',
              linkedShotIds: ch.linkedShotIds,
              assetIds: [],
            });
          }
          break;
        }
        case 'upsert_location': {
          const loc = data.location;
          if (loc.id) {
            const existing = project.locations.find((l) => l.id === loc.id);
            if (existing) {
              existing.name = loc.name;
              existing.environmentType = loc.environmentType;
              existing.lightingAndAtmosphere = loc.lightingAndAtmosphere;
              existing.architecturalDetails = loc.architecturalDetails;
              existing.continuityConstraints = loc.continuityConstraints;
              existing.linkedShotIds = loc.linkedShotIds;
              existing.provenance = 'user_defined';
            }
          } else {
            project.locations.push({
              id: `loc_${crypto.randomUUID().slice(0, 8)}`,
              name: loc.name,
              environmentType: loc.environmentType,
              lightingAndAtmosphere: loc.lightingAndAtmosphere,
              architecturalDetails: loc.architecturalDetails,
              continuityConstraints: loc.continuityConstraints,
              provenance: 'user_defined',
              linkedShotIds: loc.linkedShotIds,
              assetIds: [],
            });
          }
          break;
        }
        case 'set_asset_approval': {
          const asset = project.assets.find((a) => a.id === data.assetId);
          if (!asset) throw new Error('Asset not found.');
          if (data.approvalState !== undefined) {
            asset.approvalState = data.approvalState;
            // Sync approvedAssetId pointer on target entity
            if (asset.targetType === 'shot') {
              const s = project.shots.find((sh) => sh.id === asset.targetId);
              if (s) {
                if (data.approvalState === 'approved') s.approvedAssetId = asset.id;
                else if (s.approvedAssetId === asset.id) s.approvedAssetId = undefined;
              }
            } else if (asset.targetType === 'character') {
              const c = project.characters.find((ch) => ch.id === asset.targetId);
              if (c) {
                if (data.approvalState === 'approved') c.approvedAssetId = asset.id;
                else if (c.approvedAssetId === asset.id) c.approvedAssetId = undefined;
              }
            } else if (asset.targetType === 'location') {
              const l = project.locations.find((lo) => lo.id === asset.targetId);
              if (l) {
                if (data.approvalState === 'approved') l.approvedAssetId = asset.id;
                else if (l.approvedAssetId === asset.id) l.approvedAssetId = undefined;
              }
            }
          }
          if (data.isFavorite !== undefined) {
            asset.isFavorite = data.isFavorite;
          }
          break;
        }
        case 'archive': {
          project.archived = data.archived;
          break;
        }
      }

      project.updatedAt = ts;
      return project;
    });

    return NextResponse.json({ project: updatedProject });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Update failed.';
    if (msg === 'FORBIDDEN') return NextResponse.json({ error: 'Access denied.' }, { status: 403 });
    if (msg === 'NOT_FOUND') return NextResponse.json({ error: 'Project not found.' }, { status: 404 });
    return NextResponse.json({ error: msg }, { status: 400 });
  }
}

export async function DELETE(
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
  try {
    await mutateDb((db) => {
      const idx = db.projects.findIndex((p) => p.id === id);
      if (idx === -1) throw new Error('NOT_FOUND');
      const project = db.projects[idx];
      if (project.ownerId !== user.id && user.role !== 'admin') throw new Error('FORBIDDEN');
      db.projects.splice(idx, 1);
      db.auditEvents.unshift({
        id: `aud_${crypto.randomUUID().slice(0, 8)}`,
        actorId: user.id,
        actorRole: user.role,
        action: 'project_deleted',
        targetType: 'project',
        targetId: id,
        createdAt: new Date().toISOString(),
      });
    });
    return NextResponse.json({ ok: true });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Delete failed.';
    if (msg === 'FORBIDDEN') return NextResponse.json({ error: 'Access denied.' }, { status: 403 });
    if (msg === 'NOT_FOUND') return NextResponse.json({ error: 'Project not found.' }, { status: 404 });
    return NextResponse.json({ error: msg }, { status: 400 });
  }
}
