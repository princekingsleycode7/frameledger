import crypto from 'node:crypto';
import type {
  CreditAccount,
  CreditLot,
  CreditLotSource,
  CreditTransaction,
  OperationType,
  UserRole,
} from './types';

export interface CreditEngineResult {
  account: CreditAccount;
  transaction: CreditTransaction | null;
  deduplicated: boolean;
}

function nowIso(): string {
  return new Date().toISOString();
}

export function createInitialCreditAccount(userId: string, initialCredits: number): CreditAccount {
  const ts = nowIso();
  const lot: CreditLot = {
    id: `lot_${globalThis.crypto.randomUUID().slice(0, 8)}`,
    source: 'subscription',
    initialAmount: initialCredits,
    remainingAmount: initialCredits,
    expiresAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString(),
    createdAt: ts,
  };
  return {
    userId,
    availableBalance: initialCredits,
    reservedBalance: 0,
    lots: initialCredits > 0 ? [lot] : [],
    updatedAt: ts,
  };
}

/**
 * Grants credits into a new lot (subscription or purchased) and records an immutable ledger entry.
 * Idempotent by idempotencyKey.
 */
export function grantCredits(
  account: CreditAccount,
  transactions: CreditTransaction[],
  params: {
    amount: number;
    source: CreditLotSource;
    reason: string;
    operationType: 'top_up' | 'plan_grant' | 'admin_manual';
    idempotencyKey: string;
    actorId: string;
    actorRole: UserRole | 'system';
    expiresAt?: string | null;
  }
): CreditEngineResult {
  if (params.amount <= 0) {
    throw new Error('Grant amount must be positive.');
  }
  const existing = transactions.find(
    (t) => t.userId === account.userId && t.idempotencyKey === params.idempotencyKey
  );
  if (existing) {
    return { account, transaction: null, deduplicated: true };
  }

  const ts = nowIso();
  const lot: CreditLot = {
    id: `lot_${globalThis.crypto.randomUUID().slice(0, 8)}`,
    source: params.source,
    initialAmount: params.amount,
    remainingAmount: params.amount,
    expiresAt: params.expiresAt ?? null,
    createdAt: ts,
  };

  const nextAvailable = account.availableBalance + params.amount;
  const nextAccount: CreditAccount = {
    ...account,
    availableBalance: nextAvailable,
    lots: [...account.lots, lot],
    updatedAt: ts,
  };

  const tx: CreditTransaction = {
    id: `tx_${globalThis.crypto.randomUUID().slice(0, 10)}`,
    userId: account.userId,
    type: params.operationType === 'admin_manual' ? 'admin_adjustment' : 'grant',
    amount: params.amount,
    balanceAfter: nextAvailable,
    reservedAfter: account.reservedBalance,
    reason: params.reason,
    operationType: params.operationType,
    idempotencyKey: params.idempotencyKey,
    actorId: params.actorId,
    actorRole: params.actorRole,
    createdAt: ts,
  };

  return { account: nextAccount, transaction: tx, deduplicated: false };
}

/**
 * Reserves credits before starting a paid AI job.
 * Consumes subscription credits before purchased credits.
 * Idempotent by idempotencyKey.
 */
export function reserveCredits(
  account: CreditAccount,
  transactions: CreditTransaction[],
  params: {
    amount: number;
    operationType: OperationType;
    jobId: string;
    projectId: string;
    reason: string;
    idempotencyKey: string;
    actorId: string;
  }
): CreditEngineResult {
  if (params.amount < 0) {
    throw new Error('Reserve amount cannot be negative.');
  }

  const existing = transactions.find(
    (t) => t.userId === account.userId && t.idempotencyKey === params.idempotencyKey
  );
  if (existing) {
    return { account, transaction: null, deduplicated: true };
  }

  if (account.availableBalance < params.amount) {
    throw new Error(
      `Insufficient credits: ${params.amount} required, ${account.availableBalance} available.`
    );
  }

  // Consume subscription lots first, then admin_grant, then purchased lots
  const priority: Record<CreditLotSource, number> = {
    subscription: 0,
    admin_grant: 1,
    purchased: 2,
  };

  let remainingToDeduct = params.amount;
  const sortedLots = [...account.lots].sort((a, b) => priority[a.source] - priority[b.source]);
  const updatedLots = sortedLots.map((lot) => {
    if (remainingToDeduct <= 0 || lot.remainingAmount <= 0) return lot;
    const take = Math.min(lot.remainingAmount, remainingToDeduct);
    remainingToDeduct -= take;
    return {
      ...lot,
      remainingAmount: lot.remainingAmount - take,
    };
  });

  const ts = nowIso();
  const nextAvailable = account.availableBalance - params.amount;
  const nextReserved = account.reservedBalance + params.amount;

  const nextAccount: CreditAccount = {
    ...account,
    availableBalance: nextAvailable,
    reservedBalance: nextReserved,
    lots: updatedLots,
    updatedAt: ts,
  };

  const tx: CreditTransaction = {
    id: `tx_${globalThis.crypto.randomUUID().slice(0, 10)}`,
    userId: account.userId,
    type: 'reserve',
    amount: -params.amount,
    balanceAfter: nextAvailable,
    reservedAfter: nextReserved,
    reason: params.reason,
    operationType: params.operationType,
    jobId: params.jobId,
    projectId: params.projectId,
    idempotencyKey: params.idempotencyKey,
    actorId: params.actorId,
    actorRole: 'creator',
    createdAt: ts,
  };

  return { account: nextAccount, transaction: tx, deduplicated: false };
}

/**
 * Captures reserved credits once an operation completes successfully.
 */
export function captureReservedCredits(
  account: CreditAccount,
  transactions: CreditTransaction[],
  params: {
    amount: number;
    operationType: OperationType;
    jobId: string;
    projectId: string;
    reason: string;
    idempotencyKey: string;
  }
): CreditEngineResult {
  const existing = transactions.find(
    (t) => t.userId === account.userId && t.idempotencyKey === params.idempotencyKey
  );
  if (existing) {
    return { account, transaction: null, deduplicated: true };
  }

  const releaseAmount = Math.min(account.reservedBalance, params.amount);
  const ts = nowIso();
  const nextReserved = account.reservedBalance - releaseAmount;

  const nextAccount: CreditAccount = {
    ...account,
    reservedBalance: nextReserved,
    updatedAt: ts,
  };

  const tx: CreditTransaction = {
    id: `tx_${globalThis.crypto.randomUUID().slice(0, 10)}`,
    userId: account.userId,
    type: 'capture',
    amount: 0, // already deducted from availableBalance during reservation
    balanceAfter: account.availableBalance,
    reservedAfter: nextReserved,
    reason: params.reason,
    operationType: params.operationType,
    jobId: params.jobId,
    projectId: params.projectId,
    idempotencyKey: params.idempotencyKey,
    actorId: 'system',
    actorRole: 'system',
    metadata: { capturedCredits: releaseAmount },
    createdAt: ts,
  };

  return { account: nextAccount, transaction: tx, deduplicated: false };
}

/**
 * Refunds reserved credits if a job fails or is safely cancelled.
 * Idempotent by idempotencyKey.
 */
export function refundReservedCredits(
  account: CreditAccount,
  transactions: CreditTransaction[],
  params: {
    amount: number;
    operationType: OperationType | 'admin_manual';
    jobId?: string;
    projectId?: string;
    reason: string;
    idempotencyKey: string;
    actorId: string;
    actorRole: UserRole | 'system';
    fromReservation?: boolean;
  }
): CreditEngineResult {
  const existing = transactions.find(
    (t) => t.userId === account.userId && t.idempotencyKey === params.idempotencyKey
  );
  if (existing) {
    return { account, transaction: null, deduplicated: true };
  }

  const refundAmount = Math.max(0, params.amount);
  const ts = nowIso();
  const reservedReduction = params.fromReservation
    ? Math.min(account.reservedBalance, refundAmount)
    : 0;

  const nextAvailable = account.availableBalance + refundAmount;
  const nextReserved = account.reservedBalance - reservedReduction;

  const refundLot: CreditLot = {
    id: `lot_${crypto.randomUUID().slice(0, 8)}`,
    source: 'admin_grant',
    initialAmount: refundAmount,
    remainingAmount: refundAmount,
    expiresAt: null,
    createdAt: ts,
  };

  const nextAccount: CreditAccount = {
    ...account,
    availableBalance: nextAvailable,
    reservedBalance: nextReserved,
    lots: refundAmount > 0 ? [...account.lots, refundLot] : account.lots,
    updatedAt: ts,
  };

  const tx: CreditTransaction = {
    id: `tx_${crypto.randomUUID().slice(0, 10)}`,
    userId: account.userId,
    type: 'refund',
    amount: refundAmount,
    balanceAfter: nextAvailable,
    reservedAfter: nextReserved,
    reason: params.reason,
    operationType: params.operationType,
    jobId: params.jobId,
    projectId: params.projectId,
    idempotencyKey: params.idempotencyKey,
    actorId: params.actorId,
    actorRole: params.actorRole,
    createdAt: ts,
  };

  return { account: nextAccount, transaction: tx, deduplicated: false };
}

export function getCreditBreakdown(account: CreditAccount) {
  let subscriptionCredits = 0;
  let purchasedCredits = 0;
  let adjustmentCredits = 0;

  for (const lot of account.lots) {
    if (lot.remainingAmount <= 0) continue;
    if (lot.source === 'subscription') subscriptionCredits += lot.remainingAmount;
    else if (lot.source === 'purchased') purchasedCredits += lot.remainingAmount;
    else adjustmentCredits += lot.remainingAmount;
  }

  return {
    availableBalance: account.availableBalance,
    reservedBalance: account.reservedBalance,
    subscriptionCredits,
    purchasedCredits,
    adjustmentCredits,
  };
}
