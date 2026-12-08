'use client';

import {
  CheckCircle2,
  Coins,
  CreditCard,
  ExternalLink,
  Lock,
  RefreshCw,
  ShieldAlert,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { apiFetch } from '@/lib/client-api';
import { SUBSCRIPTION_PLANS, TOP_UP_PACKS } from '@/lib/pricing';
import type {
  CreditAccount,
  CreditTransaction,
  QuotaSnapshot,
  SubscriptionPlan,
} from '@/lib/types';

interface CreditsResponse {
  account: CreditAccount | null;
  breakdown: {
    availableBalance: number;
    reservedBalance: number;
    subscriptionCredits: number;
    purchasedCredits: number;
    adjustmentCredits: number;
  } | null;
  transactions: CreditTransaction[];
  plans: SubscriptionPlan[];
  topUpPacks: readonly {
    id: 'pack_250' | 'pack_1000' | 'pack_3000';
    name: string;
    credits: number;
    priceUsd: number;
    priceNgn: number;
  }[];
  currentPlan: SubscriptionPlan;
  quota?: QuotaSnapshot;
  paystackConfigured?: boolean;
}

interface PendingPaystackCheckout {
  reference: string;
  authorizationUrl: string;
  amountNgn: number;
  email: string;
  label: string;
}

interface CreditsBillingViewProps {
  isAuthenticated?: boolean;
  onCreditsChanged: () => Promise<void>;
  onOpenAuth?: (mode?: 'signin' | 'signup') => void;
  userEmail?: string;
  initialBanner?: { type: 'success' | 'error'; text: string } | null;
  onDismissBanner?: () => void;
}

export function CreditsBillingView({
  isAuthenticated = true,
  onCreditsChanged,
  onOpenAuth,
  userEmail = '',
  initialBanner = null,
  onDismissBanner,
}: CreditsBillingViewProps) {
  const [data, setData] = useState<CreditsResponse | null>(null);
  const [billingEmail, setBillingEmail] = useState<string>(
    userEmail && !userEmail.endsWith('@workspace.local') ? userEmail : ''
  );
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(
    initialBanner?.type === 'success' ? initialBanner.text : null
  );
  const [error, setError] = useState<string | null>(
    initialBanner?.type === 'error' ? initialBanner.text : null
  );
  const [pendingCheckout, setPendingCheckout] = useState<PendingPaystackCheckout | null>(null);
  const [manualRef, setManualRef] = useState('');
  const [showManualVerify, setShowManualVerify] = useState(false);

  const loadCredits = useCallback(async () => {
    if (!isAuthenticated) return;
    const res = await apiFetch<CreditsResponse>('/api/credits');
    setData(res);
  }, [isAuthenticated]);

  useEffect(() => {
    if (!isAuthenticated) return;
    let active = true;
    (async () => {
      try {
        const res = await apiFetch<CreditsResponse>('/api/credits');
        if (active) setData(res);
      } catch (err) {
        if (active) {
          setError(err instanceof Error ? err.message : 'Unable to load billing details.');
        }
      }
    })();
    return () => {
      active = false;
    };
  }, [isAuthenticated]);

  const handleStartPaystackUpgrade = async (planId: 'pro' | 'team') => {
    setBusyKey(planId);
    setNotice(null);
    setError(null);
    onDismissBanner?.();
    try {
      const res = await apiFetch<{
        reference: string;
        authorizationUrl: string;
        amountNgn: number;
        email: string;
      }>('/api/payments/paystack/initialize', {
        method: 'POST',
        body: JSON.stringify({
          kind: 'plan_upgrade',
          planId,
          billingEmail: billingEmail.trim() || undefined,
        }),
      });
      setPendingCheckout({
        ...res,
        label: `${planId === 'team' ? 'Team' : 'Pro'} Monthly Plan`,
      });
      setNotice(
        `Paystack checkout initialized (₦${res.amountNgn.toLocaleString()}). Continue to Paystack below, then verify your payment.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to initialize Paystack checkout.');
    } finally {
      setBusyKey(null);
    }
  };

  const handleStartPaystackTopUp = async (packId: 'pack_250' | 'pack_1000' | 'pack_3000') => {
    setBusyKey(packId);
    setNotice(null);
    setError(null);
    onDismissBanner?.();
    try {
      const res = await apiFetch<{
        reference: string;
        authorizationUrl: string;
        amountNgn: number;
        email: string;
      }>('/api/payments/paystack/initialize', {
        method: 'POST',
        body: JSON.stringify({
          kind: 'top_up',
          packId,
          billingEmail: billingEmail.trim() || undefined,
        }),
      });
      const pack = data?.topUpPacks.find((p) => p.id === packId);
      setPendingCheckout({
        ...res,
        label: pack ? pack.name : 'Credit Top-up Pack',
      });
      setNotice(
        `Paystack top-up initialized (₦${res.amountNgn.toLocaleString()}). Complete payment in Paystack and verify below.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to initialize Paystack top-up.');
    } finally {
      setBusyKey(null);
    }
  };

  const handleVerifyReference = async (referenceToVerify: string) => {
    const ref = referenceToVerify.trim();
    if (!ref) {
      setError('Enter a valid Paystack reference.');
      return;
    }
    setBusyKey('verify');
    setNotice(null);
    setError(null);
    try {
      const res = await apiFetch<{
        deduplicated: boolean;
        planId: string;
        creditsGranted: number;
        amountNgn: number;
      }>('/api/payments/paystack/verify', {
        method: 'POST',
        body: JSON.stringify({ reference: ref }),
      });
      setPendingCheckout(null);
      setManualRef('');
      setShowManualVerify(false);
      setNotice(
        `Verified! Plan is ${res.planId.toUpperCase()} (+${res.creditsGranted.toLocaleString()} credits · ₦${res.amountNgn.toLocaleString()}).`
      );
      await loadCredits();
      await onCreditsChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Verification failed.');
    } finally {
      setBusyKey(null);
    }
  };

  const quota = data?.quota;
  const currentPlanId = isAuthenticated ? (data?.currentPlan.id ?? 'free') : null;
  const paystackReady = Boolean(data?.paystackConfigured);
  const plansToRender = isAuthenticated ? (data?.plans ?? []) : SUBSCRIPTION_PLANS;
  const topUpPacksToRender = isAuthenticated ? (data?.topUpPacks ?? []) : TOP_UP_PACKS;

  return (
    <div className="space-y-6">
      <div className="rounded-2xl bg-gradient-to-br from-[#ea580c] via-[#9a3412] to-[#140b07] text-white p-5 sm:p-7 space-y-2 border border-[#3a1d10]">
        <p className="text-xs font-medium text-[#fed7aa]">
          {isAuthenticated ? 'Plans, Quotas & Paystack Checkout' : 'Plans & Production Quotas'}
        </p>
        <h1 className="font-display text-xl sm:text-3xl font-bold tracking-tight text-balance">
          Scale your video breakdowns
        </h1>
        <p className="text-xs sm:text-sm text-[#fff1e6]/85 max-w-2xl leading-relaxed">
          Start free with 3 AI breakdowns per day (5 min max), or upgrade via Paystack to Pro or Team for unlimited daily runs and longer footage.
        </p>
      </div>

      {notice && (
        <div className="p-3.5 text-xs text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-xl flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{notice}</span>
        </div>
      )}
      {error && (
        <div className="p-3.5 text-xs text-red-700 bg-red-50 border border-red-200 rounded-xl">
          {error}
        </div>
      )}

      {/* Wallet & Daily Quota KPI Strip (Authenticated Users Only) */}
      {isAuthenticated && (
        <section className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-3.5">
          <div className="bg-white border border-[#dfd9cf] rounded-2xl p-3.5 sm:p-4">
            <div className="text-xs text-[#5d534b]">Available Balance</div>
            <div className="mt-1 font-mono text-xl sm:text-2xl font-bold text-[#140e0b] tabular-nums">
              {data ? `${data.breakdown?.availableBalance ?? 0} cr` : '—'}
            </div>
            <div className="text-[11px] text-[#5d534b] mt-1">
              {data ? `${data.currentPlan.name} tier` : 'Loading tier...'}
            </div>
          </div>

          <div className="bg-white border border-[#dfd9cf] rounded-2xl p-3.5 sm:p-4">
            <div className="text-xs text-[#5d534b]">Daily Generations</div>
            <div className="mt-1 font-mono text-xl sm:text-2xl font-bold text-[#140e0b] tabular-nums">
              {!data || !quota
                ? '—'
                : quota.dailyLimit !== null
                  ? `${quota.usedToday} / ${quota.dailyLimit}`
                  : 'Unlimited'}
            </div>
            <div className="text-[11px] text-[#5d534b] mt-1">
              {!data || !quota
                ? 'Checking quota...'
                : quota.dailyLimit !== null
                  ? `${quota.remainingToday ?? 0} remaining today (UTC)`
                  : `Up to ${Math.round(data.currentPlan.maxDurationSec / 60)} min videos`}
            </div>
          </div>

          <div className="bg-white border border-[#dfd9cf] rounded-2xl p-3.5 sm:p-4">
            <div className="text-xs text-[#5d534b]">Subscription Credits</div>
            <div className="mt-1 font-mono text-xl sm:text-2xl font-bold text-[#140e0b] tabular-nums">
              {data ? `${data.breakdown?.subscriptionCredits ?? 0} cr` : '—'}
            </div>
            <div className="text-[11px] text-[#5d534b] mt-1">Consumed before top-ups</div>
          </div>

          <div className="bg-white border border-[#dfd9cf] rounded-2xl p-3.5 sm:p-4">
            <div className="text-xs text-[#5d534b]">Purchased Top-ups</div>
            <div className="mt-1 font-mono text-xl sm:text-2xl font-bold text-[#c2410c] tabular-nums">
              {data ? `${data.breakdown?.purchasedCredits ?? 0} cr` : '—'}
            </div>
            <div className="text-[11px] text-[#5d534b] mt-1">
              {(data?.breakdown?.reservedBalance ?? 0) > 0
                ? `${data?.breakdown?.reservedBalance} cr reserved in jobs`
                : 'Persists across cycles'}
            </div>
          </div>
        </section>
      )}

      {/* Active Paystack Checkout Panel */}
      {pendingCheckout && (
        <section className="bg-amber-50/70 border border-amber-300 rounded-lg p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-amber-200 pb-3">
            <div>
              <h2 className="font-display text-base font-bold text-[#141413]">
                Paystack Checkout Ready · {pendingCheckout.label}
              </h2>
              <p className="text-xs text-[#5c5a54]">
                Reference <span className="font-mono text-[#141413]">{pendingCheckout.reference}</span> · Receipt to {pendingCheckout.email}
              </p>
            </div>
            <div className="font-mono text-lg font-bold text-[#141413] tabular-nums">
              ₦{pendingCheckout.amountNgn.toLocaleString()}
            </div>
          </div>

          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
            <a
              href={pendingCheckout.authorizationUrl}
              target="_top"
              rel="noopener noreferrer"
              className="min-h-[44px] inline-flex items-center justify-center gap-2 px-5 py-2.5 text-xs font-semibold text-white bg-[#141413] hover:bg-neutral-800 rounded-md whitespace-nowrap"
            >
              <span>Continue to Paystack Checkout</span>
              <ExternalLink className="w-3.5 h-3.5" />
            </a>

            <button
              type="button"
              disabled={busyKey === 'verify'}
              onClick={() => handleVerifyReference(pendingCheckout.reference)}
              className="min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-semibold text-amber-900 bg-white border border-amber-300 hover:bg-amber-100 rounded-md disabled:opacity-60 whitespace-nowrap"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>{busyKey === 'verify' ? 'Verifying...' : 'Verify Completed Payment'}</span>
            </button>
          </div>
        </section>
      )}

      {/* 3-Tier Subscription Plans (Free, Pro, Team) */}
      <section className="space-y-4">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
          <div>
            <h2 className="font-display text-lg font-semibold text-[#141413]">
              Subscription Tiers
            </h2>
            <p className="text-xs text-[#5c5a54]">
              {isAuthenticated
                ? 'Only verified Paystack subscribers unlock Pro and Team limits.'
                : 'Sign up free or log in to start creating videos and unlock Paystack upgrades.'}
            </p>
          </div>

          {isAuthenticated ? (
            <div className="flex flex-col sm:flex-row sm:items-center gap-2">
              <label htmlFor="paystack-billing-email" className="text-xs font-medium text-[#141413] whitespace-nowrap">
                Paystack receipt email:
              </label>
              <input
                id="paystack-billing-email"
                type="email"
                value={billingEmail}
                onChange={(e) => setBillingEmail(e.target.value)}
                placeholder="you@studio.com"
                className="min-h-[42px] sm:min-h-[36px] px-3 py-1.5 text-xs bg-white border border-[#e5e3dd] rounded-md w-full sm:w-60 focus:outline-none focus:ring-2 focus:ring-amber-700"
              />
            </div>
          ) : (
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => onOpenAuth?.('signin')}
                className="min-h-[40px] px-4 py-2 text-xs font-semibold text-[#140e0b] border border-[#dfd9cf] bg-white hover:bg-[#faf8f5] rounded-xl whitespace-nowrap"
              >
                Log in
              </button>
              <button
                type="button"
                onClick={() => onOpenAuth?.('signup')}
                className="min-h-[40px] px-4 py-2 text-xs font-semibold text-white bg-[#c2410c] hover:bg-[#9a3412] rounded-xl whitespace-nowrap"
              >
                Sign up
              </button>
            </div>
          )}
        </div>

        {isAuthenticated && data && !paystackReady && (
          <div className="p-3.5 bg-[#faf9f6] border border-[#e5e3dd] rounded-md flex items-start gap-2.5 text-xs text-[#5c5a54]">
            <ShieldAlert className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
            <div>
              <span className="font-semibold text-[#141413]">Paystack checkout setup required: </span>
              Add <code className="font-mono text-[#141413]">PAYSTACK_SECRET_KEY</code> in Settings &rarr; Secrets to enable live or test Paystack payments. Paid upgrades remain locked until verified.
            </div>
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {isAuthenticated && !data &&
            [0, 1, 2].map((skeletonIdx) => (
              <div
                key={skeletonIdx}
                className="rounded-2xl p-5 border border-[#dfd9cf] bg-white space-y-4 animate-pulse"
              >
                <div className="h-3.5 w-24 bg-[#ebe6de] rounded" />
                <div className="h-7 w-32 bg-[#ebe6de] rounded" />
                <div className="h-14 w-full bg-[#f4f1ec] rounded-xl" />
                <div className="h-10 w-full bg-[#ebe6de] rounded-xl" />
              </div>
            ))}
          {plansToRender.map((plan) => {
            const isCurrent = isAuthenticated && currentPlanId === plan.id;
            const isFreePlan = plan.id === 'free';
            const isProHighlight = plan.id === 'pro';
            const isLowerThanCurrent =
              isAuthenticated &&
              ((currentPlanId === 'team' && plan.id !== 'team') ||
                (currentPlanId === 'pro' && plan.id === 'free'));

            return (
              <div
                key={plan.id}
                className={`rounded-2xl p-5 flex flex-col justify-between gap-5 border ${
                  isProHighlight
                    ? 'bg-[#140b07] text-white border-[#ea580c]/70'
                    : isCurrent
                      ? 'bg-white text-[#140e0b] border-[#c2410c] ring-1 ring-[#c2410c]'
                      : 'bg-white text-[#140e0b] border-[#dfd9cf]'
                }`}
              >
                <div className="space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className={`text-xs ${isProHighlight ? 'text-[#fed7aa]' : 'text-[#5d534b]'}`}>
                      {plan.audience}
                    </span>
                    {isCurrent && (
                      <span
                        className={`text-[11px] font-semibold uppercase tracking-wide ${
                          isProHighlight ? 'text-[#fb923c]' : 'text-[#c2410c]'
                        }`}
                      >
                        Active
                      </span>
                    )}
                  </div>

                  <div>
                    <h3 className="font-display text-lg font-bold">{plan.name}</h3>
                    <div className="mt-1 flex items-baseline gap-2">
                      <span className="font-mono text-2xl font-bold tabular-nums">
                        {isFreePlan ? '₦0' : `₦${plan.monthlyPriceNgn.toLocaleString()}`}
                      </span>
                      <span
                        className={`text-xs font-mono tabular-nums ${
                          isProHighlight ? 'text-white/70' : 'text-[#5d534b]'
                        }`}
                      >
                        / mo {!isFreePlan && `(≈ $${plan.monthlyPriceUsd})`}
                      </span>
                    </div>
                  </div>

                  <div
                    className={`p-3 rounded-xl border text-xs space-y-1 font-mono tabular-nums ${
                      isProHighlight
                        ? 'bg-white/5 border-white/15'
                        : 'bg-[#faf8f5] border-[#dfd9cf]'
                    }`}
                  >
                    <div className={`font-semibold ${isProHighlight ? 'text-[#fb923c]' : 'text-[#c2410c]'}`}>
                      {plan.monthlyCredits.toLocaleString()} credits / mo
                    </div>
                    <div className={`text-[11px] ${isProHighlight ? 'text-white/75' : 'text-[#5d534b]'}`}>
                      {plan.dailyGenerationLimit !== null
                        ? `${plan.dailyGenerationLimit} AI generations / day · ${Math.round(plan.maxDurationSec / 60)} min max`
                        : `Unlimited daily runs · ${Math.round(plan.maxDurationSec / 60)} min max`}
                    </div>
                  </div>

                  <ul className={`space-y-1.5 text-xs ${isProHighlight ? 'text-white/80' : 'text-[#5d534b]'}`}>
                    {plan.highlights.map((h) => (
                      <li key={h}>· {h}</li>
                    ))}
                  </ul>
                </div>

                {!isAuthenticated ? (
                  <button
                    type="button"
                    onClick={() => onOpenAuth?.('signup')}
                    className={`w-full min-h-[44px] inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-xl transition-colors ${
                      isProHighlight
                        ? 'bg-[#ea580c] text-white hover:bg-[#c2410c]'
                        : 'bg-[#140b07] text-white hover:bg-[#2b1409]'
                    }`}
                  >
                    <span>{isFreePlan ? 'Start Free Account' : `Sign up for ${plan.name}`}</span>
                  </button>
                ) : isFreePlan ? (
                  <button
                    type="button"
                    disabled
                    className="w-full min-h-[44px] px-3 py-2 text-xs font-semibold rounded-xl bg-[#ebe6de] text-[#5d534b] cursor-default"
                  >
                    {isCurrent ? 'Current Free Tier' : 'Included Base Tier'}
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={isCurrent || isLowerThanCurrent || busyKey !== null || !paystackReady}
                    onClick={() => handleStartPaystackUpgrade(plan.id as 'pro' | 'team')}
                    className={`w-full min-h-[44px] inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-xl transition-colors ${
                      isCurrent
                        ? isProHighlight
                          ? 'bg-white/15 text-white/80 cursor-default'
                          : 'bg-[#ebe6de] text-[#5d534b] cursor-default'
                        : 'bg-[#ea580c] text-white hover:bg-[#c2410c] disabled:opacity-50'
                    }`}
                  >
                    <CreditCard className="w-3.5 h-3.5" />
                    <span>
                      {isCurrent
                        ? `Current ${plan.name} Plan`
                        : busyKey === plan.id
                          ? 'Connecting to Paystack...'
                          : `Upgrade to ${plan.name} (₦${plan.monthlyPriceNgn.toLocaleString()})`}
                    </span>
                  </button>
                )}
              </div>
            );
          })}
        </div>

        {isAuthenticated && (
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#5c5a54]">
            <span>Already paid in Paystack and need to sync your receipt?</span>
            <button
              type="button"
              onClick={() => setShowManualVerify((v) => !v)}
              className="font-medium text-[#141413] hover:text-amber-800 underline"
            >
              {showManualVerify ? 'Hide reference check' : 'Verify Paystack reference'}
            </button>
          </div>
        )}

        {showManualVerify && (
          <div className="p-4 bg-white border border-[#e5e3dd] rounded-lg flex flex-col sm:flex-row gap-2.5">
            <input
              type="text"
              value={manualRef}
              onChange={(e) => setManualRef(e.target.value)}
              placeholder="fl_pro_xxxxxxxxxxxx"
              className="flex-1 min-h-[42px] sm:min-h-[36px] px-3 py-1.5 text-xs font-mono border border-[#e5e3dd] rounded-md focus:outline-none focus:ring-2 focus:ring-amber-700"
            />
            <button
              type="button"
              disabled={busyKey === 'verify' || !paystackReady}
              onClick={() => handleVerifyReference(manualRef)}
              className="min-h-[42px] sm:min-h-[36px] px-4 py-1.5 text-xs font-semibold text-white bg-[#141413] hover:bg-neutral-800 disabled:opacity-50 rounded-md whitespace-nowrap"
            >
              Verify Payment
            </button>
          </div>
        )}
      </section>

      {/* Credit Top-up Packs (Paystack NGN · Paid Tiers Only) */}
      <section className="bg-white border border-[#e5e3dd] rounded-lg p-4 sm:p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-[#e5e3dd] pb-3">
          <div>
            <h2 className="font-display text-base font-semibold text-[#141413]">
              Paystack Credit Top-up Packs
            </h2>
            <p className="text-xs text-[#5c5a54]">
              Extra non-expiring credits settled in NGN via Paystack for active Pro and Team subscribers.
            </p>
          </div>
          {isAuthenticated && !quota?.isPaid && (
            <span className="inline-flex items-center gap-1 text-xs font-medium text-amber-800">
              <Lock className="w-3.5 h-3.5" />
              <span>Upgrade to Pro or Team first</span>
            </span>
          )}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {topUpPacksToRender.map((pack) => (
            <div
              key={pack.id}
              className="border border-[#e5e3dd] bg-[#faf9f6] rounded-lg p-4 flex flex-col justify-between gap-4"
            >
              <div>
                <div className="flex items-center justify-between">
                  <h3 className="font-display text-sm font-semibold text-[#141413]">{pack.name}</h3>
                  <Coins className="w-4 h-4 text-amber-700" />
                </div>
                <div className="mt-2 font-mono text-xl font-bold text-[#141413] tabular-nums">
                  ₦{pack.priceNgn.toLocaleString()}
                  <span className="text-xs font-normal text-[#5c5a54] ml-1.5">
                    (≈ ${pack.priceUsd.toFixed(0)})
                  </span>
                </div>
                <div className="text-xs text-[#5c5a54] mt-1 font-mono tabular-nums">
                  +{pack.credits.toLocaleString()} credits · Never expires
                </div>
              </div>

              {!isAuthenticated ? (
                <button
                  type="button"
                  onClick={() => onOpenAuth?.('signup')}
                  className="w-full min-h-[44px] sm:min-h-[38px] inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-[#140b07] hover:bg-[#2b1409] rounded-md"
                >
                  <span>Sign up to Purchase</span>
                </button>
              ) : (
                <button
                  type="button"
                  disabled={busyKey !== null || !quota?.isPaid || !paystackReady}
                  onClick={() => handleStartPaystackTopUp(pack.id)}
                  className="w-full min-h-[44px] sm:min-h-[38px] inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-[#141413] hover:bg-neutral-800 disabled:opacity-50 rounded-md"
                >
                  <CreditCard className="w-3.5 h-3.5" />
                  <span>
                    {!quota?.isPaid
                      ? 'Requires Pro / Team'
                      : busyKey === pack.id
                        ? 'Connecting...'
                        : 'Pay via Paystack'}
                  </span>
                </button>
              )}
            </div>
          ))}
        </div>
      </section>

      {/* Immutable Credit Ledger (Authenticated Users Only) */}
      {isAuthenticated && (
        <section className="space-y-3">
          <h2 className="font-display text-lg font-semibold text-[#141413]">
            Immutable Credit Ledger
          </h2>
          <div className="bg-white border border-[#e5e3dd] rounded-lg overflow-hidden">
            <div className="md:hidden divide-y divide-[#efede8]">
              {(data?.transactions ?? []).map((tx) => (
                <div key={tx.id} className="p-4 space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-[#141413] capitalize">
                      {tx.type.replace(/_/g, ' ')}
                    </span>
                    <span
                      className={`font-mono text-xs font-semibold tabular-nums ${
                        tx.amount > 0
                          ? 'text-emerald-700'
                          : tx.amount < 0
                            ? 'text-amber-800'
                            : 'text-[#5c5a54]'
                      }`}
                    >
                      {tx.amount > 0 ? `+${tx.amount}` : tx.amount} cr
                    </span>
                  </div>
                  <p className="text-xs text-[#5c5a54] line-clamp-2">{tx.reason}</p>
                  <div className="flex items-center justify-between text-[11px] font-mono text-[#5c5a54] pt-1 tabular-nums">
                    <span>{new Date(tx.createdAt).toLocaleString()}</span>
                    <span>Balance: {tx.balanceAfter} cr</span>
                  </div>
                </div>
              ))}
            </div>

            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-[#faf9f6] border-b border-[#e5e3dd] text-[#5c5a54]">
                  <tr>
                    <th className="py-2.5 px-4 font-medium">Timestamp</th>
                    <th className="py-2.5 px-4 font-medium">Event</th>
                    <th className="py-2.5 px-4 font-medium">Reason</th>
                    <th className="py-2.5 px-4 font-medium text-right">Delta</th>
                    <th className="py-2.5 px-4 font-medium text-right">Available After</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#efede8]">
                  {(data?.transactions ?? []).map((tx) => (
                    <tr key={tx.id} className="hover:bg-[#faf9f6]">
                      <td className="py-2.5 px-4 font-mono text-[#5c5a54] whitespace-nowrap tabular-nums">
                        {new Date(tx.createdAt).toLocaleString()}
                      </td>
                      <td className="py-2.5 px-4 font-medium text-[#141413] whitespace-nowrap capitalize">
                        {tx.type.replace(/_/g, ' ')}
                      </td>
                      <td className="py-2.5 px-4 text-[#5c5a54] max-w-md truncate">{tx.reason}</td>
                      <td
                        className={`py-2.5 px-4 font-mono text-right tabular-nums font-semibold ${
                          tx.amount > 0
                            ? 'text-emerald-700'
                            : tx.amount < 0
                              ? 'text-amber-700'
                              : 'text-[#5c5a54]'
                        }`}
                      >
                        {tx.amount > 0 ? `+${tx.amount}` : tx.amount}
                      </td>
                      <td className="py-2.5 px-4 font-mono text-right tabular-nums text-[#141413]">
                        {tx.balanceAfter}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </section>
      )}
    </div>
  );
}
