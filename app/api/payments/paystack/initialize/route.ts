import crypto from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { checkTopUpEntitlement } from '@/lib/entitlements';
import { getPlanById, TOP_UP_PACKS } from '@/lib/pricing';
import { initializePaystackTransaction, isPaystackConfigured } from '@/lib/server/paystack';
import {
  getAuthenticatedUser,
  unauthorizedResponse,
  verifyMutationOrigin,
} from '@/lib/server/request-auth';
import { mutateDb, readDb } from '@/lib/server/store';

const InitializePaystackSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('plan_upgrade'),
    planId: z.enum(['pro', 'team']),
    billingEmail: z.string().trim().email().max(140).optional(),
  }),
  z.object({
    kind: z.literal('top_up'),
    packId: z.enum(['pack_250', 'pack_1000', 'pack_3000']),
    billingEmail: z.string().trim().email().max(140).optional(),
  }),
]);

function resolveSafeCallbackBase(req: NextRequest): string {
  const configured = process.env.APP_URL?.trim();
  if (configured && configured !== 'MY_APP_URL') {
    try {
      const u = new URL(configured);
      if (u.protocol === 'https:' || u.protocol === 'http:') {
        return u.origin;
      }
    } catch {
      // fallback to request origin
    }
  }
  return req.nextUrl.origin;
}

export async function POST(req: NextRequest) {
  if (!verifyMutationOrigin(req)) {
    return NextResponse.json({ error: 'Invalid origin.' }, { status: 403 });
  }
  const user = await getAuthenticatedUser(req);
  if (!user) return unauthorizedResponse();

  if (!isPaystackConfigured()) {
    return NextResponse.json(
      {
        error:
          'Paystack is not configured yet. Add PAYSTACK_SECRET_KEY in Settings > Secrets to enable paid Pro and Team upgrades.',
        code: 'PAYSTACK_UNCONFIGURED',
      },
      { status: 503 }
    );
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON.' }, { status: 400 });
  }

  const parsed = InitializePaystackSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? 'Invalid Paystack checkout request.' },
      { status: 400 }
    );
  }

  const data = parsed.data;
  const db = await readDb();

  const checkoutEmail =
    data.billingEmail?.toLowerCase() ||
    (!user.email.endsWith('@workspace.local') ? user.email : null);

  if (!checkoutEmail) {
    return NextResponse.json(
      { error: 'Please enter a billing email address for your Paystack receipt.' },
      { status: 400 }
    );
  }

  let amountNgn = 0;
  let amountUsd = 0;
  let creditsGranted = 0;
  let packId = '';
  let targetPlanId: 'pro' | 'team' | undefined;

  if (data.kind === 'plan_upgrade') {
    const plan = getPlanById(data.planId);
    amountNgn = plan.monthlyPriceNgn;
    amountUsd = plan.monthlyPriceUsd;
    creditsGranted = plan.monthlyCredits;
    packId = `plan_${data.planId}`;
    targetPlanId = data.planId;
  } else {
    const topUpCheck = checkTopUpEntitlement(user, db.jobs);
    if (!topUpCheck.allowed) {
      return NextResponse.json(
        { error: topUpCheck.reason, code: topUpCheck.code, upgradeRequired: true },
        { status: 403 }
      );
    }
    const pack = TOP_UP_PACKS.find((p) => p.id === data.packId);
    if (!pack) {
      return NextResponse.json({ error: 'Top-up pack not found.' }, { status: 404 });
    }
    amountNgn = pack.priceNgn;
    amountUsd = pack.priceUsd;
    creditsGranted = pack.credits;
    packId = pack.id;
  }

  const reference = `fl_${data.kind === 'plan_upgrade' ? targetPlanId : packId}_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`;
  const callbackBase = resolveSafeCallbackBase(req);
  const callbackUrl = `${callbackBase}/?paystack_ref=${encodeURIComponent(reference)}`;

  try {
    const init = await initializePaystackTransaction({
      email: checkoutEmail,
      amountNgn,
      reference,
      callbackUrl,
      metadata: {
        userId: user.id,
        kind: data.kind,
        targetPlanId: targetPlanId ?? '',
        packId,
      },
    });

    const ts = new Date().toISOString();
    await mutateDb((mutDb) => {
      mutDb.paymentRecords.unshift({
        id: `pay_${crypto.randomUUID().slice(0, 8)}`,
        userId: user.id,
        idempotencyKey: init.reference,
        provider: 'paystack',
        kind: data.kind,
        targetPlanId,
        packId,
        amountUsd,
        amountNgn,
        creditsGranted,
        status: 'pending',
        authorizationUrl: init.authorizationUrl,
        createdAt: ts,
      });
    });

    return NextResponse.json({
      reference: init.reference,
      authorizationUrl: init.authorizationUrl,
      amountNgn,
      email: checkoutEmail,
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Unable to start Paystack checkout.' },
      { status: 400 }
    );
  }
}
