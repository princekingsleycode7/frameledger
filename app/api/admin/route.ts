import crypto from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { grantCredits, refundReservedCredits } from '@/lib/credits-engine';
import {
  forbiddenResponse,
  getAuthenticatedUser,
  invalidIdResponse,
  isValidEntityId,
  verifyMutationOrigin,
} from '@/lib/server/request-auth';
import { getPublicUser, mutateDb, readDb } from '@/lib/server/store';

export async function GET(req: NextRequest) {
  const currentUser = await getAuthenticatedUser(req);
  if (!currentUser || currentUser.role !== 'admin') {
    return NextResponse.json(
      { authorized: false, error: 'Admin authorization required.' },
      { status: 403 }
    );
  }

  const db = await readDb();
  const query = (req.nextUrl.searchParams.get('q') || '').trim().toLowerCase();

  const users = db.users
    .filter(
      (u) =>
        !query ||
        u.email.toLowerCase().includes(query) ||
        u.name.toLowerCase().includes(query) ||
        u.id.toLowerCase().includes(query)
    )
    .map((u) => {
      const account = db.creditAccounts.find((a) => a.userId === u.id);
      return {
        ...getPublicUser(u),
        availableCredits: account?.availableBalance ?? 0,
        reservedCredits: account?.reservedBalance ?? 0,
      };
    });

  const projects = db.projects
    .filter(
      (p) =>
        !query ||
        p.name.toLowerCase().includes(query) ||
        p.id.toLowerCase().includes(query)
    )
    .map((p) => ({
      id: p.id,
      name: p.name,
      ownerId: p.ownerId,
      status: p.status,
      shotCount: p.shots.length,
      assetCount: p.assets.length,
      updatedAt: p.updatedAt,
    }));

  const jobs = db.jobs
    .filter(
      (j) =>
        !query ||
        j.id.toLowerCase().includes(query) ||
        j.projectId.toLowerCase().includes(query) ||
        j.type.toLowerCase().includes(query)
    )
    .slice(0, 50);

  return NextResponse.json({
    authorized: true,
    users,
    projects,
    jobs,
    transactions: db.creditTransactions.slice(0, 60),
    auditEvents: db.auditEvents.slice(0, 60),
    supportTickets: db.supportTickets.slice(0, 40),
  });
}

const AdminActionSchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('adjust_credits'),
    targetUserId: z.string().min(1).max(64),
    amount: z.number().int().min(1).max(10000),
    mode: z.enum(['grant', 'refund']),
    reason: z.string().trim().min(3).max(200),
  }),
  z.object({
    action: z.literal('toggle_user_status'),
    targetUserId: z.string().min(1).max(64),
    status: z.enum(['active', 'disabled']),
  }),
  z.object({
    action: z.literal('resolve_ticket'),
    ticketId: z.string().min(1).max(64),
  }),
]);

export async function POST(req: NextRequest) {
  if (!verifyMutationOrigin(req)) {
    return NextResponse.json({ error: 'Invalid origin.' }, { status: 403 });
  }

  const adminUser = await getAuthenticatedUser(req);
  if (!adminUser || adminUser.role !== 'admin') {
    return forbiddenResponse('Admin authorization required.');
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON.' }, { status: 400 });
  }

  const parsed = AdminActionSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? 'Invalid admin request.' },
      { status: 400 }
    );
  }

  const data = parsed.data;

  try {
    if (data.action === 'adjust_credits') {
      if (!isValidEntityId(data.targetUserId)) {
        return invalidIdResponse('Invalid target user identifier.');
      }
      const out = await mutateDb((db) => {
        const accountIdx = db.creditAccounts.findIndex((a) => a.userId === data.targetUserId);
        if (accountIdx === -1) throw new Error('Target user credit account not found.');
        const key = `admin_${Date.now()}_${crypto.randomUUID().slice(0, 6)}`;
        const res =
          data.mode === 'refund'
            ? refundReservedCredits(db.creditAccounts[accountIdx], db.creditTransactions, {
                amount: data.amount,
                operationType: 'admin_manual',
                reason: `Admin refund: ${data.reason}`,
                idempotencyKey: key,
                actorId: adminUser.id,
                actorRole: 'admin',
              })
            : grantCredits(db.creditAccounts[accountIdx], db.creditTransactions, {
                amount: data.amount,
                source: 'admin_grant',
                reason: `Admin grant: ${data.reason}`,
                operationType: 'admin_manual',
                idempotencyKey: key,
                actorId: adminUser.id,
                actorRole: 'admin',
              });

        db.creditAccounts[accountIdx] = res.account;
        if (res.transaction) db.creditTransactions.unshift(res.transaction);

        db.auditEvents.unshift({
          id: `aud_${crypto.randomUUID().slice(0, 8)}`,
          actorId: adminUser.id,
          actorRole: 'admin',
          action: `admin_${data.mode}_credits`,
          targetType: 'credit_account',
          targetId: data.targetUserId,
          metadata: { amount: data.amount, reason: data.reason },
          createdAt: new Date().toISOString(),
        });

        return { account: res.account };
      });
      return NextResponse.json(out);
    }

    if (data.action === 'toggle_user_status') {
      if (!isValidEntityId(data.targetUserId)) {
        return invalidIdResponse('Invalid target user identifier.');
      }
      await mutateDb((db) => {
        const target = db.users.find((u) => u.id === data.targetUserId);
        if (!target) throw new Error('User not found.');
        if (target.id === adminUser.id || target.role === 'admin') {
          throw new Error('Administrator accounts cannot be disabled here.');
        }
        target.status = data.status;
        db.auditEvents.unshift({
          id: `aud_${crypto.randomUUID().slice(0, 8)}`,
          actorId: adminUser.id,
          actorRole: 'admin',
          action: 'admin_user_status_changed',
          targetType: 'user',
          targetId: target.id,
          metadata: { status: data.status },
          createdAt: new Date().toISOString(),
        });
      });
      return NextResponse.json({ ok: true });
    }

    if (data.action === 'resolve_ticket') {
      if (!isValidEntityId(data.ticketId)) {
        return invalidIdResponse('Invalid ticket identifier.');
      }
      await mutateDb((db) => {
        const tkt = db.supportTickets.find((t) => t.id === data.ticketId);
        if (!tkt) throw new Error('Support ticket not found.');
        tkt.status = 'resolved';
      });
      return NextResponse.json({ ok: true });
    }
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Admin operation failed.' },
      { status: 400 }
    );
  }

  return NextResponse.json({ error: 'Unknown action.' }, { status: 400 });
}
