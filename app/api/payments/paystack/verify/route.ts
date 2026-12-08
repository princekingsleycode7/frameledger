import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { buildUserQuotaSnapshot } from '@/lib/entitlements';
import type { TopUpPackId } from '@/lib/pricing';
import {
  applyVerifiedPaystackPayment,
  isPaystackConfigured,
  isValidPaystackReference,
  verifyPaystackTransaction,
} from '@/lib/server/paystack';
import {
  getAuthenticatedUser,
  unauthorizedResponse,
  verifyMutationOrigin,
} from '@/lib/server/request-auth';
import { getPublicUser, mutateDb, readDb } from '@/lib/server/store';

const VerifySchema = z.object({
  reference: z.string().trim().min(6).max(100),
});

export async function POST(req: NextRequest) {
  if (!verifyMutationOrigin(req)) {
    return NextResponse.json({ error: 'Invalid origin.' }, { status: 403 });
  }
  const user = await getAuthenticatedUser(req);
  if (!user) return unauthorizedResponse();

  if (!isPaystackConfigured()) {
    return NextResponse.json(
      { error: 'Paystack is not configured on this server.' },
      { status: 503 }
    );
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON.' }, { status: 400 });
  }

  const parsed = VerifySchema.safeParse(body);
  if (!parsed.success || !isValidPaystackReference(parsed.data.reference)) {
    return NextResponse.json({ error: 'Invalid Paystack payment reference.' }, { status: 400 });
  }

  const reference = parsed.data.reference;
  const preDb = await readDb();
  const pending = preDb.paymentRecords.find((p) => p.idempotencyKey === reference);
  if (pending && pending.userId !== user.id) {
    return NextResponse.json(
      { error: 'This payment reference belongs to another account.' },
      { status: 403 }
    );
  }

  try {
    const verified = await verifyPaystackTransaction(reference);
    const metaUserId =
      typeof verified.metadata?.userId === 'string' ? verified.metadata.userId : undefined;
    if (metaUserId && metaUserId !== user.id) {
      return NextResponse.json(
        { error: 'Payment metadata does not match the signed-in account.' },
        { status: 403 }
      );
    }
    if (!pending && metaUserId !== user.id) {
      return NextResponse.json(
        { error: 'Unrecognized payment reference for this workspace.' },
        { status: 403 }
      );
    }

    const kind: 'plan_upgrade' | 'top_up' =
      pending?.kind === 'top_up' || verified.metadata?.kind === 'top_up'
        ? 'top_up'
        : 'plan_upgrade';
    const targetPlanId: 'pro' | 'team' | undefined =
      pending?.targetPlanId ??
      (verified.metadata?.targetPlanId === 'team'
        ? 'team'
        : verified.metadata?.targetPlanId === 'pro'
          ? 'pro'
          : undefined);
    const packId = (pending?.packId ?? verified.metadata?.packId) as TopUpPackId | undefined;

    const settled = await mutateDb((db) => {
      const res = applyVerifiedPaystackPayment(db, {
        userId: user.id,
        reference: verified.reference,
        kind,
        targetPlanId,
        packId,
        verifiedStatus: verified.status,
        verifiedAmountKobo: verified.amountKobo,
        verifiedCurrency: verified.currency,
      });
      const updatedUser = db.users.find((u) => u.id === user.id)!;
      const account = db.creditAccounts.find((a) => a.userId === user.id) ?? null;
      return {
        ...res,
        user: getPublicUser(updatedUser),
        account,
        quota: buildUserQuotaSnapshot(updatedUser, db.jobs),
      };
    });

    return NextResponse.json(settled);
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Unable to verify Paystack transaction.' },
      { status: 400 }
    );
  }
}
