import type {
  BudgetPeriod,
  BudgetRule,
  Category,
  Transaction,
} from '../types/ledger';
import { addDays, formatMoney, roundMoney } from './budget';
import {
  getBudgetPeriodRange,
  type BudgetRuleSnapshot,
} from './budgetRules';

export interface BudgetSuggestionInput {
  transactions: Transaction[];
  categoryId: string | null;
  period: BudgetPeriod;
  today: string;
  /** Custom cycle duration in days when period === 'cycle' (defaults to 30) */
  totalDays?: number;
  /** Period startDay for weekly (1..7), monthly (1..28), yearly (1..12) */
  startDay?: number;
}

export interface BudgetSuggestionResult {
  /** Smoothed historical average across up to 3 complete prior periods */
  averageAmount: number;
  /** Gentle -10% saving target (strictly < averageAmount whenever averageAmount > 1) */
  savingAmount: number;
  /** Number of historical periods with data used to compute the average */
  periodCount: number;
}

export type SmartDiagnosisTone = 'over' | 'low' | 'fast' | 'steady';
export type YesterdaySavedStatus = 'saved' | 'exact' | 'overspent';

export interface SmartBudgetInsightInput {
  rule: BudgetRule;
  snapshot: BudgetRuleSnapshot;
  today: string;
  categories: Category[];
}

export interface SmartBudgetInsight {
  yesterdayAllowance: number | null;
  yesterdaySpent: number | null;
  yesterdaySaved: number | null;
  yesterdayStatus: YesterdaySavedStatus | null;
  yesterdayLabel: string | null;
  diagnosisTone: SmartDiagnosisTone;
  diagnosisText: string;
  /** Concise status micro-badge shown below the progress bar (null on calm steady pace) */
  diagnosisBadge: string | null;
}

/**
 * Sum positive amounts within a period with anti-outlier protection:
 * When sample count >= 4, compute median and cap any single spike > median * 3
 * down to median so one-off large purchases do not distort daily budget baselines.
 */
export function sumWithOutlierCap(amounts: number[]): number {
  const valid = amounts.filter((n) => Number.isFinite(n) && n > 0);
  if (valid.length === 0) return 0;
  if (valid.length < 4) {
    return roundMoney(valid.reduce((acc, v) => acc + v, 0));
  }

  const sorted = [...valid].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  const median =
    sorted.length % 2 === 1
      ? sorted[mid]
      : (sorted[mid - 1] + sorted[mid]) / 2;

  const threshold = median * 3;
  let cappedSum = 0;
  for (const val of valid) {
    cappedSum += val > threshold ? median : val;
  }
  return roundMoney(cappedSum);
}

/**
 * Round a suggested budget amount cleanly:
 * - >= 100: round to nearest 10
 * - < 100: round to nearest integer (>= 1)
 */
export function roundSuggestedAmount(value: number): number {
  if (!Number.isFinite(value) || value <= 0) return 1;
  if (value >= 100) {
    return Math.round(value / 10) * 10;
  }
  return Math.max(1, Math.round(value));
}

/**
 * Historical spending baseline & outlier-resistant budget suggestions.
 * Looks back at the 3 most recent complete historical periods before `today`.
 */
export function getSuggestedBudgetAmounts(
  input: BudgetSuggestionInput,
): BudgetSuggestionResult | null {
  const {
    transactions,
    categoryId,
    period,
    today,
    totalDays = 30,
    startDay = 1,
  } = input;

  const matchingExpenses = transactions.filter(
    (tx) =>
      tx.type === 'expense' &&
      tx.amount > 0 &&
      (categoryId === null || tx.categoryId === categoryId),
  );
  if (matchingExpenses.length === 0) return null;

  const windows: Array<{ startDate: string; endDate: string }> = [];
  if (period === 'cycle') {
    const days = Math.max(1, Math.round(totalDays || 30));
    for (let k = 1; k <= 3; k++) {
      const endDate = addDays(today, -1 - (k - 1) * days);
      const startDate = addDays(endDate, -(days - 1));
      windows.push({ startDate, endDate });
    }
  } else {
    const syntheticRule: Pick<
      BudgetRule,
      'period' | 'startDay' | 'customStartDate' | 'customEndDate'
    > = {
      period,
      startDay,
    };
    for (let offset = -1; offset >= -3; offset--) {
      const range = getBudgetPeriodRange(syntheticRule, today, offset);
      if (range) {
        windows.push({
          startDate: range.startDate,
          endDate: range.endDate,
        });
      }
    }
  }

  const periodTotals: number[] = [];
  for (const win of windows) {
    const amounts = matchingExpenses
      .filter((tx) => tx.date >= win.startDate && tx.date <= win.endDate)
      .map((tx) => tx.amount);
    if (amounts.length > 0) {
      periodTotals.push(sumWithOutlierCap(amounts));
    }
  }

  // Fallback when user has recorded matching expenses in DB (e.g., current period only)
  // but none fell inside the 3 prior complete windows.
  if (periodTotals.length === 0) {
    const fallbackSum = sumWithOutlierCap(
      matchingExpenses.map((tx) => tx.amount),
    );
    if (fallbackSum <= 0) return null;
    periodTotals.push(fallbackSum);
  }

  const rawAverage = roundMoney(
    periodTotals.reduce((acc, v) => acc + v, 0) / periodTotals.length,
  );
  if (rawAverage <= 0) return null;

  const averageAmount = roundSuggestedAmount(rawAverage);
  const rawSaving = roundSuggestedAmount(averageAmount * 0.9);
  const savingAmount =
    rawSaving >= averageAmount
      ? Math.max(1, averageAmount - 1)
      : rawSaving;

  return {
    averageAmount,
    savingAmount,
    periodCount: periodTotals.length,
  };
}

/**
 * Pure actual-spend budget insight:
 * - Midnight-frozen daily allowance & yesterday savings (Day 2+ of active multi-day period)
 * - 4-state concrete-yuan diagnosis sentence (strictly zero percentages)
 */
export function getSmartBudgetInsight(
  input: SmartBudgetInsightInput,
): SmartBudgetInsight {
  const { rule, snapshot, today, categories } = input;

  // Step 1: Midnight-frozen daily allowance & yesterday savings (Day 2+ of active multi-day period)
  let yesterdayAllowance: number | null = null;
  let yesterdaySpent: number | null = null;
  let yesterdaySaved: number | null = null;
  let yesterdayStatus: YesterdaySavedStatus | null = null;
  let yesterdayLabel: string | null = null;

  if (
    snapshot.status === 'active' &&
    snapshot.totalDays > 1 &&
    snapshot.elapsedDays >= 2
  ) {
    const yesterday = addDays(today, -1);
    let spentBeforeYesterday = 0;
    let actualYesterdaySpent = 0;

    for (const tx of snapshot.matchedTransactions) {
      if (tx.date < yesterday) {
        spentBeforeYesterday += tx.amount;
      } else if (tx.date === yesterday) {
        actualYesterdaySpent += tx.amount;
      }
    }

    spentBeforeYesterday = roundMoney(spentBeforeYesterday);
    actualYesterdaySpent = roundMoney(actualYesterdaySpent);

    yesterdayAllowance = roundMoney(
      (snapshot.effectiveBudget - spentBeforeYesterday) /
        (snapshot.remainingDays + 1),
    );
    yesterdaySpent = actualYesterdaySpent;
    yesterdaySaved = roundMoney(yesterdayAllowance - actualYesterdaySpent);

    if (yesterdaySaved > 0) {
      yesterdayStatus = 'saved';
      yesterdayLabel = `昨日省下 ¥${formatMoney(yesterdaySaved)}`;
    } else if (yesterdaySaved === 0) {
      yesterdayStatus = 'exact';
      yesterdayLabel = '昨日刚好卡点';
    } else {
      yesterdayStatus = 'overspent';
      yesterdayLabel = `昨日多花 ¥${formatMoney(Math.abs(yesterdaySaved))}`;
    }
  }

  // Step 2: 4-state concrete-yuan diagnosis sentence + concise micro-badge (strictly zero percentages)
  const categoryMap = new Map(categories.map((c) => [c.id, c]));
  let diagnosisTone: SmartDiagnosisTone;
  let diagnosisText: string;
  let diagnosisBadge: string | null = null;

  if (snapshot.remaining < 0) {
    // State 1 · Overbudget
    diagnosisTone = 'over';
    const overStr = formatMoney(Math.abs(snapshot.remaining));
    if (rule.categoryId === null) {
      const spendByCat = new Map<string, number>();
      for (const tx of snapshot.matchedTransactions) {
        spendByCat.set(
          tx.categoryId,
          roundMoney((spendByCat.get(tx.categoryId) ?? 0) + tx.amount),
        );
      }
      let topCatId: string | null = null;
      let topCatSpent = 0;
      for (const [catId, amount] of spendByCat.entries()) {
        if (amount > topCatSpent) {
          topCatSpent = amount;
          topCatId = catId;
        }
      }
      if (topCatId && topCatSpent > 0) {
        const topName = categoryMap.get(topCatId)?.name ?? '未分类';
        diagnosisText = `已超支 ¥${overStr} · ${topName}花最多 ¥${formatMoney(topCatSpent)}`;
        diagnosisBadge = `超支 · ${topName}花最多`;
      } else {
        diagnosisText = `已超支 ¥${overStr}`;
        diagnosisBadge = '已超支';
      }
    } else {
      const dailyOver = roundMoney(
        Math.abs(snapshot.remaining) / Math.max(1, snapshot.elapsedDays),
      );
      diagnosisText = `已超支 ¥${overStr} · 日均已超出 ¥${formatMoney(dailyOver)}`;
      diagnosisBadge = `日均超 ¥${formatMoney(dailyOver)}`;
    }
  } else if (snapshot.status === 'ended') {
    diagnosisTone = 'steady';
    diagnosisText = `本周期共花费 ¥${formatMoney(snapshot.spent)} · 结余 ¥${formatMoney(snapshot.remaining)}`;
    diagnosisBadge = null;
  } else if (snapshot.remaining <= snapshot.effectiveBudget * 0.15) {
    // State 2 · Nearing Limit
    diagnosisTone = 'low';
    diagnosisText = `剩余额度不多 · 接下来 ${snapshot.remainingDays} 天每天控制在 ¥${formatMoney(Math.max(0, snapshot.dailyRemaining))}`;
    diagnosisBadge = '额度偏紧';
  } else {
    const projectedOver = roundMoney(
      snapshot.projectedExpense - snapshot.effectiveBudget,
    );
    if (snapshot.spentRatio > snapshot.paceRatio + 0.08 && projectedOver > 0) {
      // State 3 · Spending Too Fast
      diagnosisTone = 'fast';
      diagnosisText = `花得偏快 · 预计超出 ¥${formatMoney(projectedOver)}，每日控制在 ¥${formatMoney(snapshot.dailyRemaining)} 可稳住`;
      const compactOver =
        projectedOver >= 10 ? Math.round(projectedOver) : projectedOver;
      diagnosisBadge = `偏快 · 预计超 ¥${formatMoney(compactOver)}`;
    } else {
      // State 4 · Steady Pace
      diagnosisTone = 'steady';
      const projectedSave = Math.max(
        0,
        roundMoney(snapshot.effectiveBudget - snapshot.projectedExpense),
      );
      if (projectedSave > 0) {
        diagnosisText = `节奏偏稳 · 按当前速度预计结余 ¥${formatMoney(projectedSave)}`;
      } else {
        diagnosisText = `节奏偏稳 · 接下来 ${snapshot.remainingDays} 天每天可花 ¥${formatMoney(snapshot.dailyRemaining)}`;
      }
      diagnosisBadge = null;
    }
  }

  return {
    yesterdayAllowance,
    yesterdaySpent,
    yesterdaySaved,
    yesterdayStatus,
    yesterdayLabel,
    diagnosisTone,
    diagnosisText,
    diagnosisBadge,
  };
}
