import type {
  BudgetCycle,
  BudgetPeriod,
  BudgetRule,
  Category,
  Transaction,
} from '../types/ledger';
import {
  addDays,
  formatMoney,
  isValidDateString,
  parseDateString,
  roundMoney,
} from './budget';
import {
  getBudgetPeriodRange,
  hasValidCustomCycleDates,
  normalizeBudgetStartDay,
  type BudgetRuleSnapshot,
} from './budgetRules';
import { resolveCategoryEmoji } from '../utils/icons';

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
export type BudgetDailyRhythmStatus = 'saved' | 'over' | 'empty' | 'future';

export interface SmartBudgetInsightInput {
  rule: BudgetRule;
  snapshot: BudgetRuleSnapshot;
  today: string;
  categories: Category[];
}

export interface SmartBudgetInsight {
  /** Live even-split daily spendable allowance: remaining > 0 && remainingDays > 0 ? roundMoney(remaining / remainingDays) : 0 */
  dailyRemaining: number;
  yesterdayAllowance: number | null;
  yesterdaySpent: number | null;
  yesterdaySaved: number | null;
  yesterdayStatus: YesterdaySavedStatus | null;
  yesterdayLabel: string | null;
  /** True on Day 2+ of an active multi-day period when yesterday had 0 matching expense records */
  yesterdayHasNoExpense: boolean;
  /** Recent daily average spend over trailing min(7, elapsedDays) days of an active period */
  recentDailyAvg: number | null;
  diagnosisTone: SmartDiagnosisTone;
  diagnosisText: string;
  /** Concise status micro-badge shown below the progress bar / detail gauge */
  diagnosisBadge: string | null;
}

export interface BudgetDailyRhythmInput {
  snapshot: BudgetRuleSnapshot;
  today: string;
  categories: Category[];
}

export interface BudgetDailyRhythmDay {
  date: string;
  dayOfMonth: number;
  isToday: boolean;
  isPast: boolean;
  isFuture: boolean;
  spent: number;
  txCount: number;
  topCategoryEmoji: string | null;
  /** Top 1-2 spending category Emojis for the day (sorted by daily category spend desc) */
  topCategoryEmojis: string[];
  dayAllowance: number;
  status: BudgetDailyRhythmStatus;
}

export interface BudgetDailyRhythmResult {
  /** Full period days chronologically from startDate to endDate */
  days: BudgetDailyRhythmDay[];
  /** Home 7-day strip strictly bounded inside current period (zero cross-period mixing) */
  recent7Days: BudgetDailyRhythmDay[];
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

  // Step 0: Live even-split daily spendable allowance (current remaining ÷ remaining days including today)
  const dailyRemaining =
    snapshot.remaining > 0 && snapshot.remainingDays > 0
      ? roundMoney(snapshot.remaining / snapshot.remainingDays)
      : 0;

  // Step 1: Midnight-frozen daily allowance & yesterday savings (Day 2+ of active multi-day period)
  let yesterdayAllowance: number | null = null;
  let yesterdaySpent: number | null = null;
  let yesterdaySaved: number | null = null;
  let yesterdayStatus: YesterdaySavedStatus | null = null;
  let yesterdayLabel: string | null = null;
  let yesterdayHasNoExpense = false;

  if (
    snapshot.status === 'active' &&
    snapshot.totalDays > 1 &&
    snapshot.elapsedDays >= 2
  ) {
    const yesterday = addDays(today, -1);
    let spentBeforeYesterday = 0;
    let actualYesterdaySpent = 0;
    let yesterdayExpenseCount = 0;

    for (const tx of snapshot.matchedTransactions) {
      if (tx.date < yesterday) {
        spentBeforeYesterday += tx.amount;
      } else if (tx.date === yesterday) {
        actualYesterdaySpent += tx.amount;
        yesterdayExpenseCount += 1;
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
    yesterdayHasNoExpense = yesterdayExpenseCount === 0;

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

  // Step 1.5: Recent 7-day rolling daily average within current active period (clamped to elapsedDays)
  let recentDailyAvg: number | null = null;
  if (snapshot.status === 'active') {
    const windowDays = Math.min(7, Math.max(0, snapshot.elapsedDays));
    if (windowDays > 0) {
      const sixDaysAgo = addDays(today, -6);
      const windowStartDate =
        sixDaysAgo > snapshot.startDate ? sixDaysAgo : snapshot.startDate;
      let recentSpent = 0;
      for (const tx of snapshot.matchedTransactions) {
        if (tx.date >= windowStartDate && tx.date <= today) {
          recentSpent += tx.amount;
        }
      }
      recentSpent = roundMoney(recentSpent);
      recentDailyAvg = roundMoney(recentSpent / windowDays);
    } else {
      recentDailyAvg = 0;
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
  } else {
    if (snapshot.remaining <= snapshot.effectiveBudget * 0.15) {
      // State 2 · Nearing Limit
      diagnosisTone = 'low';
      diagnosisText = `剩余额度不多 · 接下来 ${snapshot.remainingDays} 天每天控制在 ¥${formatMoney(Math.max(0, snapshot.dailyRemaining))}`;
    } else {
      const projectedOver = roundMoney(
        snapshot.projectedExpense - snapshot.effectiveBudget,
      );
      if (snapshot.spentRatio > snapshot.paceRatio + 0.08 && projectedOver > 0) {
        // State 3 · Spending Too Fast
        diagnosisTone = 'fast';
        diagnosisText = `花得偏快 · 预计超出 ¥${formatMoney(projectedOver)}，每日控制在 ¥${formatMoney(snapshot.dailyRemaining)} 可稳住`;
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
      }
    }

    diagnosisBadge =
      snapshot.status === 'active'
        ? `近期节奏 ¥${formatMoney(recentDailyAvg ?? 0)}/天`
        : null;
  }

  return {
    dailyRemaining,
    yesterdayAllowance,
    yesterdaySpent,
    yesterdaySaved,
    yesterdayStatus,
    yesterdayLabel,
    yesterdayHasNoExpense,
    recentDailyAvg,
    diagnosisTone,
    diagnosisText,
    diagnosisBadge,
  };
}

/**
 * Compute per-day rhythm records across an entire budget period plus a strictly
 * in-period 7-day home strip window (never mixing transactions from prior periods).
 */
export function getBudgetDailyRhythm(
  input: BudgetDailyRhythmInput,
): BudgetDailyRhythmResult {
  const { snapshot, today, categories } = input;
  const categoryMap = new Map(categories.map((c) => [c.id, c]));

  const dailyBuckets = new Map<
    string,
    {
      spent: number;
      txCount: number;
      spendByCat: Map<string, number>;
    }
  >();

  for (const tx of snapshot.matchedTransactions) {
    let bucket = dailyBuckets.get(tx.date);
    if (!bucket) {
      bucket = { spent: 0, txCount: 0, spendByCat: new Map() };
      dailyBuckets.set(tx.date, bucket);
    }
    bucket.spent = roundMoney(bucket.spent + tx.amount);
    bucket.txCount += 1;
    bucket.spendByCat.set(
      tx.categoryId,
      roundMoney((bucket.spendByCat.get(tx.categoryId) ?? 0) + tx.amount),
    );
  }

  const days: BudgetDailyRhythmDay[] = [];
  let runningSpentBeforeDay = 0;

  for (let i = 0; i < snapshot.totalDays; i++) {
    const date = addDays(snapshot.startDate, i);
    const { day: dayOfMonth } = parseDateString(date);
    const isToday = date === today;
    const isPast = date < today;
    const isFuture = date > today;
    const remainingDaysFromThatDay = Math.max(1, snapshot.totalDays - i);

    const dayAllowance = roundMoney(
      (snapshot.effectiveBudget - runningSpentBeforeDay) /
        remainingDaysFromThatDay,
    );

    const bucket = dailyBuckets.get(date);
    const spent = bucket ? bucket.spent : 0;
    const txCount = bucket ? bucket.txCount : 0;

    const topCategoryEmojis: string[] = [];
    if (bucket && txCount > 0) {
      const sortedCats = Array.from(bucket.spendByCat.entries()).sort(
        (a, b) => b[1] - a[1],
      );
      for (const [catId] of sortedCats) {
        const emoji = resolveCategoryEmoji(categoryMap.get(catId)?.icon);
        if (!topCategoryEmojis.includes(emoji)) {
          topCategoryEmojis.push(emoji);
          if (topCategoryEmojis.length >= 2) break;
        }
      }
    }
    const topCategoryEmoji = topCategoryEmojis[0] ?? null;

    let status: BudgetDailyRhythmStatus;
    if (isFuture) {
      status = 'future';
    } else if (txCount === 0) {
      status = 'empty';
    } else if (spent <= dayAllowance) {
      status = 'saved';
    } else {
      status = 'over';
    }

    days.push({
      date,
      dayOfMonth,
      isToday,
      isPast,
      isFuture,
      spent,
      txCount,
      topCategoryEmoji,
      topCategoryEmojis,
      dayAllowance,
      status,
    });

    runningSpentBeforeDay = roundMoney(runningSpentBeforeDay + spent);
  }

  const recent7Days =
    snapshot.elapsedDays < 7
      ? days.slice(0, Math.min(7, days.length))
      : days.slice(
          Math.max(0, snapshot.elapsedDays - 7),
          Math.min(days.length, snapshot.elapsedDays),
        );

  return {
    days,
    recent7Days,
  };
}

export interface BudgetPeriodSpec {
  period: BudgetPeriod;
  startDay?: number;
  customStartDate?: string;
  customEndDate?: string;
}

export interface BudgetAllocationPreview {
  period: BudgetPeriod;
  startDay: number;
  customStartDate?: string;
  customEndDate?: string;
  amount: number;
}

export interface CategoryAllocationSummaryInput {
  totalRule: BudgetPeriodSpec;
  totalSnapshot: Pick<
    BudgetRuleSnapshot,
    'effectiveBudget' | 'startDate' | 'endDate'
  >;
  categoryRules: BudgetRule[];
  editingRuleId?: string | null;
  preview?: BudgetAllocationPreview | null;
  activeCycle?: Pick<BudgetCycle, 'startDate' | 'endDate'> | null;
}

export interface CategoryAllocationSummary {
  totalBudget: number;
  samePeriodCount: number;
  allocatedTotal: number;
  unallocatedRemaining: number;
}

export type BudgetFormAllocationHintTone = 'neutral' | 'warning' | 'danger';

export interface BudgetFormAllocationHint {
  text: string;
  tone: BudgetFormAllocationHintTone;
}

export interface BudgetFormAllocationHintInput {
  categoryId: string | null;
  totalRule: BudgetRule | null;
  totalSnapshot: BudgetRuleSnapshot | null;
  categoryRules: BudgetRule[];
  editingRuleId?: string | null;
  preview: BudgetAllocationPreview;
  transactions: Transaction[];
  today: string;
  cycles?: BudgetCycle[];
  activeCycle?: BudgetCycle | null;
}

function resolveCycleDates(
  spec: BudgetPeriodSpec,
  activeCycle?: Pick<BudgetCycle, 'startDate' | 'endDate'> | null,
): { startDate: string; endDate: string } | null {
  if (spec.period !== 'cycle') return null;

  const hasExplicitCustomField =
    typeof spec.customStartDate === 'string' ||
    typeof spec.customEndDate === 'string';

  if (hasExplicitCustomField) {
    if (hasValidCustomCycleDates(spec)) {
      return {
        startDate: spec.customStartDate!,
        endDate: spec.customEndDate!,
      };
    }
    return null;
  }

  if (
    activeCycle &&
    isValidDateString(activeCycle.startDate) &&
    isValidDateString(activeCycle.endDate) &&
    activeCycle.endDate >= activeCycle.startDate
  ) {
    return {
      startDate: activeCycle.startDate,
      endDate: activeCycle.endDate,
    };
  }

  return null;
}

function resolveEffectiveTotalSpec(
  totalRule: BudgetPeriodSpec,
  totalSnapshot: Pick<BudgetRuleSnapshot, 'startDate' | 'endDate'>,
): BudgetPeriodSpec {
  if (
    totalRule.period === 'cycle' &&
    !hasValidCustomCycleDates(totalRule) &&
    isValidDateString(totalSnapshot.startDate) &&
    isValidDateString(totalSnapshot.endDate) &&
    totalSnapshot.endDate >= totalSnapshot.startDate
  ) {
    return {
      period: 'cycle',
      startDay: totalRule.startDay ?? 1,
      customStartDate: totalSnapshot.startDate,
      customEndDate: totalSnapshot.endDate,
    };
  }
  return totalRule;
}

/**
 * Determine whether two budget period specs (e.g. a category budget rule and the total budget)
 * belong to the exact same budget period:
 * - Both `cycle`: exact same resolved startDate and endDate
 * - Both `daily` / `weekly` / `monthly` / `yearly`: same period type and normalized startDay
 */
export function isSameBudgetPeriod(
  a: BudgetPeriodSpec,
  b: BudgetPeriodSpec,
  activeCycle?: Pick<BudgetCycle, 'startDate' | 'endDate'> | null,
): boolean {
  if (a.period !== b.period) return false;

  if (a.period === 'cycle') {
    const rangeA = resolveCycleDates(a, activeCycle);
    const rangeB = resolveCycleDates(b, activeCycle);
    if (!rangeA || !rangeB) return false;
    return (
      rangeA.startDate === rangeB.startDate && rangeA.endDate === rangeB.endDate
    );
  }

  if (a.period === 'daily') return true;

  return (
    normalizeBudgetStartDay(a.period, a.startDay ?? 1) ===
    normalizeBudgetStartDay(b.period, b.startDay ?? 1)
  );
}

/**
 * Aggregate category budget allocations that share the exact same period as the total budget.
 * When `editingRuleId` and `preview` are supplied, the edited rule's existing amount is replaced
 * by the live preview input to avoid double-counting.
 */
export function getCategoryAllocationSummary(
  input: CategoryAllocationSummaryInput,
): CategoryAllocationSummary {
  const {
    totalRule,
    totalSnapshot,
    categoryRules,
    editingRuleId = null,
    preview = null,
    activeCycle = null,
  } = input;

  const totalBudget = roundMoney(totalSnapshot.effectiveBudget);
  const effectiveTotalSpec = resolveEffectiveTotalSpec(
    totalRule,
    totalSnapshot,
  );

  let samePeriodCount = 0;
  let allocatedTotal = 0;

  for (const rule of categoryRules) {
    if (rule.categoryId === null) continue;
    if (editingRuleId && rule.id === editingRuleId) continue;
    if (!isSameBudgetPeriod(rule, effectiveTotalSpec, activeCycle)) continue;

    samePeriodCount += 1;
    allocatedTotal = roundMoney(
      allocatedTotal + Math.max(0, roundMoney(rule.amount)),
    );
  }

  if (preview && isSameBudgetPeriod(preview, effectiveTotalSpec, activeCycle)) {
    const previewAmount = Math.max(0, roundMoney(preview.amount));
    if (previewAmount > 0) {
      samePeriodCount += 1;
      allocatedTotal = roundMoney(allocatedTotal + previewAmount);
    }
  }

  const unallocatedRemaining = roundMoney(totalBudget - allocatedTotal);

  return {
    totalBudget,
    samePeriodCount,
    allocatedTotal,
    unallocatedRemaining,
  };
}

/**
 * Compute live, non-blocking allocation & remaining-headroom hint for the budget form drawer.
 * Active only when creating/editing a specific category budget (`categoryId !== null`)
 * while a total budget (explicit or implicit active cycle) exists.
 */
export function getBudgetFormAllocationHint(
  input: BudgetFormAllocationHintInput,
): BudgetFormAllocationHint | null {
  const {
    categoryId,
    totalRule,
    totalSnapshot,
    categoryRules,
    editingRuleId = null,
    preview,
    transactions,
    today,
    cycles = [],
    activeCycle = null,
  } = input;

  if (categoryId === null || !totalRule || !totalSnapshot) {
    return null;
  }

  // Bail gracefully when custom cycle dates are explicitly provided but invalid
  if (
    preview.period === 'cycle' &&
    (typeof preview.customStartDate === 'string' ||
      typeof preview.customEndDate === 'string') &&
    !hasValidCustomCycleDates(preview)
  ) {
    return null;
  }

  const inputAmount = Math.max(0, roundMoney(preview.amount));
  const totalBudget = roundMoney(totalSnapshot.effectiveBudget);
  const totalRemaining = roundMoney(totalSnapshot.remaining);
  const effectiveTotalSpec = resolveEffectiveTotalSpec(
    totalRule,
    totalSnapshot,
  );
  const samePeriod = isSameBudgetPeriod(
    preview,
    effectiveTotalSpec,
    activeCycle,
  );

  const summary = getCategoryAllocationSummary({
    totalRule: effectiveTotalSpec,
    totalSnapshot,
    categoryRules,
    editingRuleId,
    preview,
    activeCycle,
  });

  // Compute current actual spend of this category within the selected period
  const effectiveCycles =
    cycles.length > 0 ? cycles : activeCycle ? [activeCycle] : [];
  const selectedRange = getBudgetPeriodRange(
    {
      period: preview.period,
      startDay: preview.startDay,
      customStartDate: preview.customStartDate,
      customEndDate: preview.customEndDate,
    },
    today,
    0,
    effectiveCycles,
    activeCycle?.id ?? null,
  );

  let currentCategorySpent = 0;
  if (selectedRange) {
    for (const tx of transactions) {
      if (
        tx.type === 'expense' &&
        tx.categoryId === categoryId &&
        tx.date >= selectedRange.startDate &&
        tx.date <= selectedRange.endDate
      ) {
        currentCategorySpent += tx.amount;
      }
    }
    currentCategorySpent = roundMoney(currentCategorySpent);
  }

  const projectedCatRemaining = roundMoney(inputAmount - currentCategorySpent);

  if (samePeriod) {
    // Scene A: same period as total budget
    if (
      (inputAmount > 0 &&
        (summary.allocatedTotal > totalBudget || inputAmount > totalBudget)) ||
      summary.unallocatedRemaining < 0
    ) {
      const overAmount = roundMoney(
        Math.max(summary.allocatedTotal - totalBudget, inputAmount - totalBudget),
      );
      return {
        text: `已超出总预算 ¥${formatMoney(overAmount)}`,
        tone: 'danger',
      };
    }

    // Scene B overlay: total budget already overdrawn or projected category remaining exceeds total remaining
    if (inputAmount > 0 && totalRemaining <= 0) {
      return {
        text: '当前总预算已超支',
        tone: 'danger',
      };
    }

    if (inputAmount > 0 && projectedCatRemaining > totalRemaining) {
      return {
        text: `超出总预算当前剩余 ¥${formatMoney(totalRemaining)}`,
        tone: 'warning',
      };
    }

    return {
      text: `总预算还可分配 ¥${formatMoney(summary.unallocatedRemaining)}`,
      tone: 'neutral',
    };
  }

  // Scene B (cross-period)
  if (inputAmount <= 0) {
    return null;
  }

  if (totalRemaining <= 0) {
    return {
      text: '当前总预算已超支',
      tone: 'danger',
    };
  }

  if (projectedCatRemaining > totalRemaining) {
    return {
      text: `超出总预算当前剩余 ¥${formatMoney(totalRemaining)}`,
      tone: 'warning',
    };
  }

  return null;
}
