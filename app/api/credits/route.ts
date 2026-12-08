import { NextRequest, NextResponse } from 'next/server';
import { getCreditBreakdown } from '@/lib/credits-engine';
import { buildUserQuotaSnapshot } from '@/lib/entitlements';
import { getPlanById, SUBSCRIPTION_PLANS, TOP_UP_PACKS } from '@/lib/pricing';
import { isPaystackConfigured } from '@/lib/server/paystack';
import {
  getAuthenticatedUser,
  unauthorizedResponse,
  verifyMutationOrigin,
} from '@/lib/server/request-auth';
import { readDb } from '@/lib/server/store';

export async function GET(req: NextRequest) {
  const user = await getAuthenticatedUser(req);
  if (!user) return unauthorizedResponse();

  const db = await readDb();
  const account = db.creditAccounts.find((a) => a.userId === user.id);
  const transactions = db.creditTransactions.filter((t) => t.userId === user.id).slice(0, 60);
  const payments = db.paymentRecords.filter((p) => p.userId === user.id).slice(0, 20);
  const currentPlan = getPlanById(user.role === 'admin' ? 'team' : user.planId);

  return NextResponse.json({
    account,
    breakdown: account ? getCreditBreakdown(account) : null,
    transactions,
    payments,
    plans: SUBSCRIPTION_PLANS,
    topUpPacks: TOP_UP_PACKS,
    currentPlan,
    quota: buildUserQuotaSnapshot(user, db.jobs),
    paystackConfigured: isPaystackConfigured(),
  });
}

export async function POST(req: NextRequest) {
  if (!verifyMutationOrigin(req)) {
    return NextResponse.json({ error: 'Invalid origin.' }, { status: 403 });
  }
  const user = await getAuthenticatedUser(req);
  if (!user) return unauthorizedResponse();

  return NextResponse.json(
    {
      error:
        'Plan upgrades and top-up packs require verified Paystack checkout (/api/payments/paystack/initialize).',
      code: 'PAYMENT_REQUIRED',
      upgradeRequired: true,
    },
    { status: 403 }
  );
}
