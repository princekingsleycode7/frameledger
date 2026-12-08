import crypto from 'node:crypto';
import { grantCredits } from '../credits-engine';
import { getPlanById, normalizePlanId, TOP_UP_PACKS, type TopUpPackId } from '../pricing';
import type { DatabaseState } from '../types';

export function getPaystackSecretKey(): string | null {
  const raw = process.env.PAYSTACK_SECRET_KEY?.trim();
  if (!raw || raw === 'MY_PAYSTACK_SECRET_KEY') return null;
  return raw;
}

export function isPaystackConfigured(): boolean {
  return Boolean(getPaystackSecretKey());
}

export function isValidPaystackReference(reference: string): boolean {
  return /^[a-zA-Z0-9._-]{6,100}$/.test(reference);
}

export function verifyPaystackWebhookSignature(
  rawBody: string,
  signatureHeader: string | null | undefined,
  secretOverride?: string
): boolean {
  const secret = secretOverride ?? getPaystackSecretKey();
  if (!secret || !signatureHeader) return false;
  const expected = crypto
    .createHmac('sha512', secret)
    .update(rawBody, 'utf8')
    .digest('hex');

  const sigBuf = Buffer.from(signatureHeader.trim().toLowerCase(), 'utf8');
  const expBuf = Buffer.from(expected.toLowerCase(), 'utf8');
  if (sigBuf.length !== expBuf.length) return false;
  return crypto.timingSafeEqual(sigBuf, expBuf);
}

function validatePaystackCheckoutUrl(rawUrl: string): string {
  const parsed = new URL(rawUrl);
  if (parsed.protocol !== 'https:') {
    throw new Error('Paystack checkout URL must use HTTPS.');
  }
  const host = parsed.hostname.toLowerCase();
  if (
    host !== 'checkout.paystack.com' &&
    !host.endsWith('.paystack.com') &&
    !host.endsWith('.paystack.co')
  ) {
    throw new Error('Unexpected Paystack authorization host.');
  }
  return parsed.toString();
}

export async function initializePaystackTransaction(params: {
  email: string;
  amountNgn: number;
  reference: string;
  callbackUrl: string;
  metadata: Record<string, string | number>;
}): Promise<{ authorizationUrl: string; accessCode: string; reference: string }> {
  const secret = getPaystackSecretKey();
  if (!secret) {
    throw new Error(
      'Paystack is not configured on this server. Add PAYSTACK_SECRET_KEY in Settings > Secrets to accept payments.'
    );
  }

  const res = await fetch('https://api.paystack.co/transaction/initialize', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${secret}`,
      'Content-Type': 'application/json',
    },
    signal: AbortSignal.timeout(15000),
    body: JSON.stringify({
      email: params.email,
      amount: Math.round(params.amountNgn * 100), // Paystack expects kobo
      currency: 'NGN',
      reference: params.reference,
      callback_url: params.callbackUrl,
      metadata: params.metadata,
    }),
  });

  const payload = (await res.json().catch(() => ({}))) as {
    status?: boolean;
    message?: string;
    data?: { authorization_url?: string; access_code?: string; reference?: string };
  };

  if (!res.ok || !payload.status || !payload.data?.authorization_url) {
    throw new Error(payload.message || `Paystack initialization failed (HTTP ${res.status}).`);
  }

  return {
    authorizationUrl: validatePaystackCheckoutUrl(payload.data.authorization_url),
    accessCode: payload.data.access_code ?? '',
    reference: payload.data.reference || params.reference,
  };
}

export interface VerifiedPaystackTx {
  reference: string;
  status: string;
  amountKobo: number;
  currency: string;
  customerEmail?: string;
  metadata?: Record<string, unknown>;
}

export async function verifyPaystackTransaction(reference: string): Promise<VerifiedPaystackTx> {
  if (!isValidPaystackReference(reference)) {
    throw new Error('Invalid Paystack transaction reference format.');
  }
  const secret = getPaystackSecretKey();
  if (!secret) {
    throw new Error(
      'Paystack is not configured on this server. Add PAYSTACK_SECRET_KEY in Settings > Secrets.'
    );
  }

  const res = await fetch(
    `https://api.paystack.co/transaction/verify/${encodeURIComponent(reference)}`,
    {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${secret}`,
      },
      signal: AbortSignal.timeout(15000),
    }
  );

  const payload = (await res.json().catch(() => ({}))) as {
    status?: boolean;
    message?: string;
    data?: {
      reference?: string;
      status?: string;
      amount?: number;
      currency?: string;
      customer?: { email?: string };
      metadata?: Record<string, unknown>;
    };
  };

  if (!res.ok || !payload.status || !payload.data) {
    throw new Error(payload.message || `Paystack verification failed (HTTP ${res.status}).`);
  }

  return {
    reference: payload.data.reference || reference,
    status: String(payload.data.status || '').toLowerCase(),
    amountKobo: Number(payload.data.amount ?? 0),
    currency: String(payload.data.currency || '').toUpperCase(),
    customerEmail: payload.data.customer?.email,
    metadata: payload.data.metadata,
  };
}

export function applyVerifiedPaystackPayment(
  db: DatabaseState,
  params: {
    userId: string;
    reference: string;
    kind: 'plan_upgrade' | 'top_up';
    targetPlanId?: 'pro' | 'team';
    packId?: TopUpPackId;
    verifiedStatus: string;
    verifiedAmountKobo: number;
    verifiedCurrency: string;
    now?: Date;
  }
): {
  deduplicated: boolean;
  planId: 'free' | 'pro' | 'team';
  creditsGranted: number;
  amountNgn: number;
} {
  if (params.verifiedStatus.toLowerCase() !== 'success') {
    throw new Error(`Payment has not succeeded yet (status: ${params.verifiedStatus}).`);
  }
  if (params.verifiedCurrency.toUpperCase() !== 'NGN') {
    throw new Error(`Unexpected payment currency (${params.verifiedCurrency}); expected NGN.`);
  }

  const user = db.users.find((u) => u.id === params.userId);
  if (!user) throw new Error('User account not found.');

  const accountIdx = db.creditAccounts.findIndex((a) => a.userId === params.userId);
  if (accountIdx === -1) throw new Error('Credit account not found.');

  const existingRecord = db.paymentRecords.find(
    (p) => p.idempotencyKey === params.reference
  );
  if (existingRecord && existingRecord.userId !== params.userId) {
    throw new Error('Payment reference does not belong to this account.');
  }
  if (existingRecord && existingRecord.status === 'completed') {
    return {
      deduplicated: true,
      planId: normalizePlanId(user.planId),
      creditsGranted: existingRecord.creditsGranted,
      amountNgn: existingRecord.amountNgn ?? 0,
    };
  }

  const now = params.now ?? new Date();
  const ts = now.toISOString();

  if (params.kind === 'plan_upgrade') {
    if (params.targetPlanId !== 'pro' && params.targetPlanId !== 'team') {
      throw new Error('Missing or invalid target subscription plan.');
    }
    const targetPlanId = params.targetPlanId;
    const plan = getPlanById(targetPlanId);
    const expectedKobo = plan.monthlyPriceNgn * 100;
    if (params.verifiedAmountKobo < expectedKobo) {
      throw new Error(
        `Verified Paystack amount (₦${(params.verifiedAmountKobo / 100).toLocaleString()}) is less than ${plan.name} plan price (₦${plan.monthlyPriceNgn.toLocaleString()}).`
      );
    }

    const expiresAt = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000).toISOString();
    user.planId = targetPlanId;
    user.paidSubscription = {
      planId: targetPlanId,
      provider: 'paystack',
      reference: params.reference,
      amountNgn: plan.monthlyPriceNgn,
      activatedAt: ts,
      expiresAt,
    };

    const grantRes = grantCredits(db.creditAccounts[accountIdx], db.creditTransactions, {
      amount: plan.monthlyCredits,
      source: 'subscription',
      reason: `Paystack ${plan.name} upgrade (${plan.monthlyCredits} monthly credits · ref ${params.reference})`,
      operationType: 'plan_grant',
      idempotencyKey: `paystack_plan_${params.reference}`,
      actorId: user.id,
      actorRole: user.role,
      expiresAt,
    });
    db.creditAccounts[accountIdx] = grantRes.account;
    if (grantRes.transaction) db.creditTransactions.unshift(grantRes.transaction);

    if (existingRecord) {
      existingRecord.status = 'completed';
      existingRecord.creditsGranted = plan.monthlyCredits;
      existingRecord.amountNgn = plan.monthlyPriceNgn;
      existingRecord.amountUsd = plan.monthlyPriceUsd;
      existingRecord.completedAt = ts;
    } else {
      db.paymentRecords.unshift({
        id: `pay_${crypto.randomUUID().slice(0, 8)}`,
        userId: user.id,
        idempotencyKey: params.reference,
        provider: 'paystack',
        kind: 'plan_upgrade',
        targetPlanId,
        packId: `plan_${targetPlanId}`,
        amountUsd: plan.monthlyPriceUsd,
        amountNgn: plan.monthlyPriceNgn,
        creditsGranted: plan.monthlyCredits,
        status: 'completed',
        createdAt: ts,
        completedAt: ts,
      });
    }

    db.auditEvents.unshift({
      id: `aud_${crypto.randomUUID().slice(0, 8)}`,
      actorId: user.id,
      actorRole: user.role,
      action: 'paystack_plan_upgraded',
      targetType: 'user',
      targetId: user.id,
      metadata: {
        planId: targetPlanId,
        reference: params.reference,
        amountNgn: plan.monthlyPriceNgn,
        creditsGranted: plan.monthlyCredits,
      },
      createdAt: ts,
    });

    return {
      deduplicated: grantRes.deduplicated,
      planId: targetPlanId,
      creditsGranted: plan.monthlyCredits,
      amountNgn: plan.monthlyPriceNgn,
    };
  }

  // top_up
  const currentPlan = normalizePlanId(user.planId);
  if (currentPlan === 'free' && user.role !== 'admin') {
    throw new Error('Upgrade to Pro or Team via Paystack before applying credit top-ups.');
  }
  const pack = TOP_UP_PACKS.find((p) => p.id === params.packId);
  if (!pack) {
    throw new Error('Invalid top-up pack.');
  }
  const expectedKobo = pack.priceNgn * 100;
  if (params.verifiedAmountKobo < expectedKobo) {
    throw new Error(
      `Verified Paystack amount (₦${(params.verifiedAmountKobo / 100).toLocaleString()}) is less than pack price (₦${pack.priceNgn.toLocaleString()}).`
    );
  }

  const grantRes = grantCredits(db.creditAccounts[accountIdx], db.creditTransactions, {
    amount: pack.credits,
    source: 'purchased',
    reason: `Paystack top-up (${pack.name} · ref ${params.reference})`,
    operationType: 'top_up',
    idempotencyKey: `paystack_topup_${params.reference}`,
    actorId: user.id,
    actorRole: user.role,
  });
  db.creditAccounts[accountIdx] = grantRes.account;
  if (grantRes.transaction) db.creditTransactions.unshift(grantRes.transaction);

  if (existingRecord) {
    existingRecord.status = 'completed';
    existingRecord.creditsGranted = pack.credits;
    existingRecord.amountNgn = pack.priceNgn;
    existingRecord.amountUsd = pack.priceUsd;
    existingRecord.completedAt = ts;
  } else {
    db.paymentRecords.unshift({
      id: `pay_${crypto.randomUUID().slice(0, 8)}`,
      userId: user.id,
      idempotencyKey: params.reference,
      provider: 'paystack',
      kind: 'top_up',
      packId: pack.id,
      amountUsd: pack.priceUsd,
      amountNgn: pack.priceNgn,
      creditsGranted: pack.credits,
      status: 'completed',
      createdAt: ts,
      completedAt: ts,
    });
  }

  db.auditEvents.unshift({
    id: `aud_${crypto.randomUUID().slice(0, 8)}`,
    actorId: user.id,
    actorRole: user.role,
    action: 'paystack_topup_verified',
    targetType: 'credit_account',
    targetId: user.id,
    metadata: {
      packId: pack.id,
      reference: params.reference,
      amountNgn: pack.priceNgn,
      creditsGranted: pack.credits,
    },
    createdAt: ts,
  });

  return {
    deduplicated: grantRes.deduplicated,
    planId: currentPlan,
    creditsGranted: pack.credits,
    amountNgn: pack.priceNgn,
  };
}
