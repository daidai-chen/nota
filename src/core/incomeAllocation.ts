import type { BudgetRule, Transaction } from '../types/ledger';
import { formatMoney, roundMoney } from './budget';

export interface GetPendingPeriodIncomesParams {
  transactions: Transaction[];
  totalBudgetRule: BudgetRule | null | undefined;
  periodStart: string; // "YYYY-MM-DD"
  periodEnd: string; // "YYYY-MM-DD"
}

export interface PendingPeriodIncomes {
  items: Transaction[];
  totalAmount: number;
  latestCreatedAt: number;
}

export interface IncomeAllocationValidation {
  isValid: boolean;
  totalPending: number;
  budgetAdd: number;
  savingsTotal: number;
  allocatedTotal: number;
  remaining: number;
  isOverAllocated: boolean;
  hasNegative: boolean;
}

/**
 * Collect income transactions in the current total budget period that were created
 * strictly after `totalBudgetRule.incomeBaselineAt` (Strategy 1A).
 *
 * Backward-compatibility:
 * - Legacy total budget rules without `incomeBaselineAt` return empty (never resurface old incomes).
 * - Category budget rules (`categoryId !== null`) never trigger pending income prompts.
 */
export function getPendingPeriodIncomes(
  params: GetPendingPeriodIncomesParams,
): PendingPeriodIncomes {
  const { transactions, totalBudgetRule, periodStart, periodEnd } = params;

  if (
    !totalBudgetRule ||
    totalBudgetRule.categoryId !== null ||
    totalBudgetRule.incomeBaselineAt == null ||
    !Number.isFinite(totalBudgetRule.incomeBaselineAt) ||
    !periodStart ||
    !periodEnd ||
    periodEnd < periodStart
  ) {
    return { items: [], totalAmount: 0, latestCreatedAt: 0 };
  }

  const baselineAt = totalBudgetRule.incomeBaselineAt;
  const matched: Transaction[] = [];
  let sumRaw = 0;
  let latestCreatedAt = 0;

  for (const tx of transactions) {
    if (tx.type !== 'income') continue;
    if (!Number.isFinite(tx.amount) || tx.amount <= 0) continue;
    if (tx.date < periodStart || tx.date > periodEnd) continue;
    if (!Number.isFinite(tx.createdAt) || tx.createdAt <= baselineAt) continue;

    matched.push(tx);
    sumRaw += tx.amount;
    if (tx.createdAt > latestCreatedAt) {
      latestCreatedAt = tx.createdAt;
    }
  }

  matched.sort((a, b) => b.createdAt - a.createdAt);

  return {
    items: matched,
    totalAmount: roundMoney(sumRaw),
    latestCreatedAt,
  };
}

/**
 * Validate user's proposed allocation across total budget addition and savings goals.
 * Valid when every entry is finite and >= 0, and 0 < allocatedTotal <= totalPending.
 */
export function validateIncomeAllocation(
  totalPending: number,
  budgetAdd: number,
  savingsAdds: Record<string, number>,
): IncomeAllocationValidation {
  const safeTotalPending =
    Number.isFinite(totalPending) && totalPending > 0
      ? roundMoney(totalPending)
      : 0;

  let hasNegative = false;

  let safeBudgetAdd = 0;
  if (!Number.isFinite(budgetAdd) || budgetAdd < 0) {
    hasNegative = true;
  } else {
    safeBudgetAdd = roundMoney(budgetAdd);
  }

  let savingsRaw = 0;
  for (const val of Object.values(savingsAdds)) {
    if (!Number.isFinite(val) || val < 0) {
      hasNegative = true;
      continue;
    }
    savingsRaw += roundMoney(val);
  }

  const savingsTotal = roundMoney(savingsRaw);
  const allocatedTotal = roundMoney(safeBudgetAdd + savingsTotal);
  const remaining = roundMoney(safeTotalPending - allocatedTotal);
  const isOverAllocated = !hasNegative && allocatedTotal > safeTotalPending;
  const isValid =
    !hasNegative &&
    safeTotalPending > 0 &&
    allocatedTotal > 0 &&
    allocatedTotal <= safeTotalPending;

  return {
    isValid,
    totalPending: safeTotalPending,
    budgetAdd: safeBudgetAdd,
    savingsTotal,
    allocatedTotal,
    remaining,
    isOverAllocated,
    hasNegative,
  };
}

/**
 * Compute target row amount when user taps the "全部" quick pill:
 * fills all currently unallocated remainder into that row without double-adding if already full,
 * and clamps back to the valid ceiling if that row itself exceeded the pending total.
 */
export function computeFillAllAmount(
  totalPending: number,
  currentRowAmount: number,
  allocatedTotal: number,
): number {
  const safePending =
    Number.isFinite(totalPending) && totalPending > 0
      ? roundMoney(totalPending)
      : 0;
  const safeCurrent =
    Number.isFinite(currentRowAmount) && currentRowAmount > 0
      ? roundMoney(currentRowAmount)
      : 0;
  const safeAllocated =
    Number.isFinite(allocatedTotal) && allocatedTotal > 0
      ? roundMoney(allocatedTotal)
      : 0;

  const otherAllocated = Math.max(0, roundMoney(safeAllocated - safeCurrent));
  return Math.max(0, roundMoney(safePending - otherAllocated));
}

/**
 * Concise 2.5s non-blocking toast summary after confirming an income allocation.
 */
export function formatIncomeAllocationToast(
  budgetAdd: number,
  savingsTotal: number,
): string {
  const safeBudget = roundMoney(Math.max(0, budgetAdd));
  const safeSavings = roundMoney(Math.max(0, savingsTotal));
  if (safeBudget > 0 && safeSavings > 0) {
    return `总预算 +¥${formatMoney(safeBudget)} · 存钱 +¥${formatMoney(safeSavings)}`;
  }
  if (safeBudget > 0) {
    return `总预算已追加 ¥${formatMoney(safeBudget)}`;
  }
  if (safeSavings > 0) {
    return `已存入 ¥${formatMoney(safeSavings)}`;
  }
  return '';
}
