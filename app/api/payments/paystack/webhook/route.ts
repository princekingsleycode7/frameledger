import { NextRequest, NextResponse } from 'next/server';
import type { TopUpPackId } from '@/lib/pricing';
import {
  applyVerifiedPaystackPayment,
  isPaystackConfigured,
  isValidPaystackReference,
  verifyPaystackWebhookSignature,
} from '@/lib/server/paystack';
import { mutateDb, readDb } from '@/lib/server/store';

export async function POST(req: NextRequest) {
  if (!isPaystackConfigured()) {
    return NextResponse.json({ error: 'Paystack webhook not configured.' }, { status: 503 });
  }

  const signature = req.headers.get('x-paystack-signature');
  const rawBody = await req.text();
  if (rawBody.length > 512 * 1024) {
    return NextResponse.json({ error: 'Webhook payload too large.' }, { status: 413 });
  }

  if (!verifyPaystackWebhookSignature(rawBody, signature)) {
    return NextResponse.json({ error: 'Invalid Paystack webhook signature.' }, { status: 401 });
  }

  let eventPayload: {
    event?: string;
    data?: {
      reference?: string;
      status?: string;
      amount?: number;
      currency?: string;
      metadata?: Record<string, unknown>;
    };
  };

  try {
    eventPayload = JSON.parse(rawBody);
  } catch {
    return NextResponse.json({ error: 'Invalid webhook JSON.' }, { status: 400 });
  }

  if (eventPayload.event !== 'charge.success' || !eventPayload.data) {
    return NextResponse.json({ received: true, ignored: true });
  }

  const tx = eventPayload.data;
  const reference = String(tx.reference || '');
  if (!isValidPaystackReference(reference)) {
    return NextResponse.json({ error: 'Invalid reference.' }, { status: 400 });
  }

  const snapshot = await readDb();
  const pending = snapshot.paymentRecords.find((p) => p.idempotencyKey === reference);
  const userId =
    pending?.userId ??
    (typeof tx.metadata?.userId === 'string' ? tx.metadata.userId : '');

  if (!userId) {
    return NextResponse.json({ received: true, ignored: true });
  }

  const kind: 'plan_upgrade' | 'top_up' =
    pending?.kind === 'top_up' || tx.metadata?.kind === 'top_up'
      ? 'top_up'
      : 'plan_upgrade';
  const targetPlanId: 'pro' | 'team' | undefined =
    pending?.targetPlanId ??
    (tx.metadata?.targetPlanId === 'team'
      ? 'team'
      : tx.metadata?.targetPlanId === 'pro'
        ? 'pro'
        : undefined);
  const packId = (pending?.packId ?? tx.metadata?.packId) as TopUpPackId | undefined;

  try {
    await mutateDb((db) => {
      applyVerifiedPaystackPayment(db, {
        userId,
        reference,
        kind,
        targetPlanId,
        packId,
        verifiedStatus: String(tx.status || ''),
        verifiedAmountKobo: Number(tx.amount ?? 0),
        verifiedCurrency: String(tx.currency || ''),
      });
    });
    return NextResponse.json({ received: true, verified: true });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Webhook settlement failed.' },
      { status: 400 }
    );
  }
}
