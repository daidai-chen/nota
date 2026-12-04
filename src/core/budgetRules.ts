import type {
  BudgetCycle,
  BudgetPeriod,
  BudgetRule,
  Transaction,
} from '../types/ledger';
import {
  addDays,
  addMonths,
  diffDays,
  formatLocalDate,
  isValidDateString,
  parseDateString,
  roundMoney,
} from './budget';

export interface BudgetPeriodRange {
  startDate: string;
  endDate: string;
  label: string;
  cycleId?: string;
  cycleInitialBudget?: number;
  hasPrevious: boolean;
  hasNext: boolean;
}

export type BudgetPeriodStatus = 'upcoming' | 'active' | 'ended';

export interface BudgetRuleSnapshot {
  startDate: string;
  endDate: string;
  periodLabel: string;
  offset: number;
  status: BudgetPeriodStatus;
  hasPrevious: boolean;
  hasNext: boolean;
  baseBudget: number;
  rolloverAmount: number;
  effectiveBudget: number;
  spent: number;
  remaining: number;
  isOverBudget: boolean;
  spentRatio: number;
  totalDays: number;
  elapsedDays: number;
  remainingDays: number;
  paceRatio: number;
  dailyRemaining: number;
  projectedExpense: number;
  matchedTransactions: Transaction[];
}

export interface BudgetSnapshotOptions {
  cycles?: BudgetCycle[];
  activeCycleId?: string | null;
  /** When true for implicit cycle total budgets, each historical cycle uses its own initialBudget */
  useCycleInitialBudget?: boolean;
}

const MAX_ROLLOVER_PERIODS = 3660;

export function normalizeBudgetStartDay(
  period: BudgetPeriod,
  startDay: number,
): number {
  const n = Number.isFinite(startDay) ? Math.floor(startDay) : 1;
  if (period === 'weekly') return Math.max(1, Math.min(7, n));
  if (period === 'monthly') return Math.max(1, Math.min(28, n));
  if (period === 'yearly') return Math.max(1, Math.min(12, n));
  return 1;
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

/**
 * ISO weekday: 1 = Monday ... 7 = Sunday
 */
function getIsoWeekday(dateStr: string): number {
  const { year, month, day } = parseDateString(dateStr);
  const utcDay = new Date(Date.UTC(year, month - 1, day)).getUTCDay();
  return utcDay === 0 ? 7 : utcDay;
}

export function sortCyclesChronologically(
  cycles: BudgetCycle[],
): BudgetCycle[] {
  return [...cycles].sort((a, b) => {
    if (a.startDate !== b.startDate) {
      return a.startDate < b.startDate ? -1 : 1;
    }
    return a.createdAt - b.createdAt;
  });
}

function resolveCurrentCycleIndex(
  orderedCycles: BudgetCycle[],
  referenceToday: string,
  activeCycleId?: string | null,
): number {
  if (orderedCycles.length === 0) return -1;
  if (activeCycleId) {
    const idx = orderedCycles.findIndex((c) => c.id === activeCycleId);
    if (idx !== -1) return idx;
  }
  const containingIdx = orderedCycles.findIndex(
    (c) => referenceToday >= c.startDate && referenceToday <= c.endDate,
  );
  if (containingIdx !== -1) return containingIdx;
  return orderedCycles.length - 1;
}

export function formatBudgetRangeLabel(
  startDate: string,
  endDate: string,
  referenceToday: string,
  period: BudgetPeriod,
  startDay: number,
): string {
  const s = parseDateString(startDate);
  const e = parseDateString(endDate);
  const ref = parseDateString(referenceToday);

  if (period === 'daily') {
    if (s.year !== ref.year) {
      return `${s.year}年${s.month}月${s.day}日`;
    }
    return `${s.month}月${s.day}日`;
  }

  if (period === 'yearly') {
    const normalized = normalizeBudgetStartDay('yearly', startDay);
    if (normalized === 1 && s.year === e.year) {
      return `${s.year}年`;
    }
    return `${s.year}年${s.month}月 - ${e.year}年${e.month}月`;
  }

  if (s.year !== e.year) {
    return `${s.year}年${s.month}月${s.day}日 - ${e.year}年${e.month}月${e.day}日`;
  }
  if (s.year !== ref.year) {
    return `${s.year}年${s.month}月${s.day}日 - ${e.month}月${e.day}日`;
  }
  return `${s.month}月${s.day}日 - ${e.month}月${e.day}日`;
}

export function hasValidCustomCycleDates(
  rule: Pick<BudgetRule, 'period' | 'customStartDate' | 'customEndDate'>,
): boolean {
  return (
    rule.period === 'cycle' &&
    typeof rule.customStartDate === 'string' &&
    typeof rule.customEndDate === 'string' &&
    isValidDateString(rule.customStartDate) &&
    isValidDateString(rule.customEndDate) &&
    rule.customEndDate >= rule.customStartDate
  );
}

/**
 * Compute exact local [startDate, endDate] and display label for a budget rule at `offset`
 * (0 = current period, -1 = previous period, etc.).
 */
export function getBudgetPeriodRange(
  rule: Pick<
    BudgetRule,
    'period' | 'startDay' | 'customStartDate' | 'customEndDate'
  >,
  referenceToday: string,
  offset = 0,
  cycles: BudgetCycle[] = [],
  activeCycleId: string | null = null,
): BudgetPeriodRange | null {
  const safeOffset = Number.isFinite(offset) ? Math.trunc(offset) : 0;

  if (rule.period === 'cycle') {
    if (hasValidCustomCycleDates(rule)) {
      if (safeOffset !== 0) return null;
      const startDate = rule.customStartDate!;
      const endDate = rule.customEndDate!;
      return {
        startDate,
        endDate,
        label: formatBudgetRangeLabel(
          startDate,
          endDate,
          referenceToday,
          'cycle',
          1,
        ),
        hasPrevious: false,
        hasNext: false,
      };
    }

    const ordered = sortCyclesChronologically(cycles);
    const currentIdx = resolveCurrentCycleIndex(
      ordered,
      referenceToday,
      activeCycleId,
    );
    if (currentIdx === -1) return null;
    const targetIdx = currentIdx + safeOffset;
    if (targetIdx < 0 || targetIdx >= ordered.length) return null;
    const targetCycle = ordered[targetIdx];
    return {
      startDate: targetCycle.startDate,
      endDate: targetCycle.endDate,
      label: formatBudgetRangeLabel(
        targetCycle.startDate,
        targetCycle.endDate,
        referenceToday,
        'cycle',
        1,
      ),
      cycleId: targetCycle.id,
      cycleInitialBudget: targetCycle.initialBudget,
      hasPrevious: targetIdx > 0,
      hasNext: safeOffset < 0 && targetIdx < ordered.length - 1,
    };
  }

  if (rule.period === 'daily') {
    const targetDate = addDays(referenceToday, safeOffset);
    return {
      startDate: targetDate,
      endDate: targetDate,
      label: formatBudgetRangeLabel(
        targetDate,
        targetDate,
        referenceToday,
        'daily',
        1,
      ),
      hasPrevious: true,
      hasNext: safeOffset < 0,
    };
  }

  if (rule.period === 'weekly') {
    const startDay = normalizeBudgetStartDay('weekly', rule.startDay);
    const isoDay = getIsoWeekday(referenceToday);
    const daysSinceStart = (isoDay - startDay + 7) % 7;
    const currentStart = addDays(referenceToday, -daysSinceStart);
    const startDate = addDays(currentStart, safeOffset * 7);
    const endDate = addDays(startDate, 6);
    return {
      startDate,
      endDate,
      label: formatBudgetRangeLabel(
        startDate,
        endDate,
        referenceToday,
        'weekly',
        startDay,
      ),
      hasPrevious: true,
      hasNext: safeOffset < 0,
    };
  }

  if (rule.period === 'monthly') {
    const startDay = normalizeBudgetStartDay('monthly', rule.startDay);
    const { year, month, day } = parseDateString(referenceToday);
    const refYM = `${year}-${pad2(month)}`;
    const baseYM = day >= startDay ? refYM : addMonths(refYM, -1);
    const targetYM = addMonths(baseYM, safeOffset);
    const startDate = `${targetYM}-${pad2(startDay)}`;
    const nextStartDate = `${addMonths(targetYM, 1)}-${pad2(startDay)}`;
    const endDate = addDays(nextStartDate, -1);
    return {
      startDate,
      endDate,
      label: formatBudgetRangeLabel(
        startDate,
        endDate,
        referenceToday,
        'monthly',
        startDay,
      ),
      hasPrevious: true,
      hasNext: safeOffset < 0,
    };
  }

  // yearly
  const startMonth = normalizeBudgetStartDay('yearly', rule.startDay);
  const { year, month } = parseDateString(referenceToday);
  const baseStartYear = month >= startMonth ? year : year - 1;
  const startYear = baseStartYear + safeOffset;
  const startDate = `${startYear}-${pad2(startMonth)}-01`;
  const nextStartDate = `${startYear + 1}-${pad2(startMonth)}-01`;
  const endDate = addDays(nextStartDate, -1);

  return {
    startDate,
    endDate,
    label: formatBudgetRangeLabel(
      startDate,
      endDate,
      referenceToday,
      'yearly',
      startMonth,
    ),
    hasPrevious: true,
    hasNext: safeOffset < 0,
  };
}

/**
 * Determine the period offset (relative to `referenceToday`) that contains `createdDate`.
 */
function getCreatedOriginOffset(
  rule: BudgetRule,
  referenceToday: string,
  cycles: BudgetCycle[],
  activeCycleId: string | null,
): number {
  const createdDate = formatLocalDate(new Date(rule.createdAt));

  if (rule.period === 'cycle') {
    if (hasValidCustomCycleDates(rule)) {
      return 0;
    }
    const ordered = sortCyclesChronologically(cycles);
    const currentIdx = resolveCurrentCycleIndex(
      ordered,
      referenceToday,
      activeCycleId,
    );
    if (currentIdx === -1) return 0;

    // Find the earliest cycle whose endDate >= createdDate
    const originIdx = ordered.findIndex((c) => c.endDate >= createdDate);
    if (originIdx === -1) return 1; // created after all existing cycles
    return originIdx - currentIdx;
  }

  if (rule.period === 'daily') {
    return diffDays(referenceToday, createdDate);
  }

  if (rule.period === 'weekly') {
    const startDay = normalizeBudgetStartDay('weekly', rule.startDay);
    const refIso = getIsoWeekday(referenceToday);
    const refStart = addDays(referenceToday, -((refIso - startDay + 7) % 7));
    const createdIso = getIsoWeekday(createdDate);
    const createdStart = addDays(
      createdDate,
      -((createdIso - startDay + 7) % 7),
    );
    return Math.round(diffDays(refStart, createdStart) / 7);
  }

  if (rule.period === 'monthly') {
    const startDay = normalizeBudgetStartDay('monthly', rule.startDay);
    const ref = parseDateString(referenceToday);
    const refBaseYM =
      ref.day >= startDay
        ? `${ref.year}-${pad2(ref.month)}`
        : addMonths(`${ref.year}-${pad2(ref.month)}`, -1);

    const cr = parseDateString(createdDate);
    const crBaseYM =
      cr.day >= startDay
        ? `${cr.year}-${pad2(cr.month)}`
        : addMonths(`${cr.year}-${pad2(cr.month)}`, -1);

    const [ry, rm] = refBaseYM.split('-').map(Number);
    const [cy, cm] = crBaseYM.split('-').map(Number);
    return (cy - ry) * 12 + (cm - rm);
  }

  // yearly
  const startMonth = normalizeBudgetStartDay('yearly', rule.startDay);
  const ref = parseDateString(referenceToday);
  const refStartYear = ref.month >= startMonth ? ref.year : ref.year - 1;
  const cr = parseDateString(createdDate);
  const crStartYear = cr.month >= startMonth ? cr.year : cr.year - 1;
  return crStartYear - refStartYear;
}

function getMatchingExpenses(
  transactions: Transaction[],
  categoryId: string | null,
  startDate: string,
  endDate: string,
): Transaction[] {
  return transactions.filter(
    (tx) =>
      tx.type === 'expense' &&
      tx.date >= startDate &&
      tx.date <= endDate &&
      (categoryId === null || tx.categoryId === categoryId),
  );
}

function sumExpenseAmounts(transactions: Transaction[]): number {
  let sum = 0;
  for (const tx of transactions) {
    sum += tx.amount;
  }
  return roundMoney(sum);
}

/**
 * Compute full snapshot for a budget rule at a given period offset (0 = current, -1 = previous, ...).
 * Strictly deducts only `type === 'expense'` transactions.
 */
export function getBudgetRuleSnapshot(
  rule: BudgetRule,
  transactions: Transaction[],
  referenceToday: string,
  offset = 0,
  options: BudgetSnapshotOptions = {},
): BudgetRuleSnapshot | null {
  const { cycles = [], activeCycleId = null, useCycleInitialBudget = false } =
    options;
  const safeOffset = Number.isFinite(offset) ? Math.trunc(offset) : 0;

  const range = getBudgetPeriodRange(
    rule,
    referenceToday,
    safeOffset,
    cycles,
    activeCycleId,
  );
  if (!range) return null;

  const baseBudget =
    useCycleInitialBudget &&
    rule.period === 'cycle' &&
    typeof range.cycleInitialBudget === 'number'
      ? roundMoney(range.cycleInitialBudget)
      : roundMoney(rule.amount);

  // Compute cumulative rollover from rule creation period up to (safeOffset - 1)
  let rolloverAmount = 0;
  if (rule.rollover) {
    const rawOriginOffset = getCreatedOriginOffset(
      rule,
      referenceToday,
      cycles,
      activeCycleId,
    );
    const originOffset = Math.max(
      rawOriginOffset,
      safeOffset - MAX_ROLLOVER_PERIODS,
    );

    if (safeOffset > originOffset) {
      let carry = 0;
      for (let off = originOffset; off < safeOffset; off++) {
        const prevRange = getBudgetPeriodRange(
          rule,
          referenceToday,
          off,
          cycles,
          activeCycleId,
        );
        if (!prevRange) continue;
        const prevBase =
          useCycleInitialBudget &&
          rule.period === 'cycle' &&
          typeof prevRange.cycleInitialBudget === 'number'
            ? roundMoney(prevRange.cycleInitialBudget)
            : roundMoney(rule.amount);
        const prevSpent = sumExpenseAmounts(
          getMatchingExpenses(
            transactions,
            rule.categoryId,
            prevRange.startDate,
            prevRange.endDate,
          ),
        );
        carry = roundMoney(prevBase + carry - prevSpent);
      }
      rolloverAmount = carry;
    }
  }

  const effectiveBudget = roundMoney(baseBudget + rolloverAmount);
  const matchedTransactions = getMatchingExpenses(
    transactions,
    rule.categoryId,
    range.startDate,
    range.endDate,
  );
  const spent = sumExpenseAmounts(matchedTransactions);
  const remaining = roundMoney(effectiveBudget - spent);
  const isOverBudget = remaining < 0;
  const spentRatio =
    effectiveBudget > 0
      ? Math.min(1, Math.max(0, spent / effectiveBudget))
      : spent > 0
        ? 1
        : 0;

  const totalDays = Math.max(1, diffDays(range.startDate, range.endDate) + 1);

  let status: BudgetPeriodStatus;
  let elapsedDays: number;
  let remainingDays: number;
  let paceRatio: number;

  if (referenceToday < range.startDate) {
    status = 'upcoming';
    elapsedDays = 0;
    remainingDays = totalDays;
    paceRatio = 0;
  } else if (referenceToday > range.endDate) {
    status = 'ended';
    elapsedDays = totalDays;
    remainingDays = 0;
    paceRatio = 1;
  } else {
    status = 'active';
    elapsedDays = Math.min(
      totalDays,
      Math.max(0, diffDays(range.startDate, referenceToday) + 1),
    );
    remainingDays = Math.max(1, diffDays(referenceToday, range.endDate) + 1);
    paceRatio = Math.min(1, Math.max(0, elapsedDays / totalDays));
  }

  const dailyRemaining =
    remainingDays > 0 && remaining > 0
      ? roundMoney(remaining / remainingDays)
      : 0;

  const projectedExpense =
    status === 'ended'
      ? spent
      : elapsedDays > 0
        ? roundMoney((spent / elapsedDays) * totalDays)
        : 0;

  return {
    startDate: range.startDate,
    endDate: range.endDate,
    periodLabel: range.label,
    offset: safeOffset,
    status,
    hasPrevious: range.hasPrevious,
    hasNext: range.hasNext,
    baseBudget,
    rolloverAmount,
    effectiveBudget,
    spent,
    remaining,
    isOverBudget,
    spentRatio,
    totalDays,
    elapsedDays,
    remainingDays,
    paceRatio,
    dailyRemaining,
    projectedExpense,
    matchedTransactions,
  };
}

/**
 * Create a virtual total budget rule mapped from the active custom living cycle
 * (Scheme A: shown when user has no explicit total budget rule in budget mode).
 */
export function createImplicitCycleBudgetRule(cycle: BudgetCycle): BudgetRule {
  return {
    id: `__implicit_cycle_${cycle.id}`,
    categoryId: null,
    period: 'cycle',
    amount: roundMoney(cycle.initialBudget),
    startDay: 1,
    rollover: false,
    createdAt: cycle.createdAt,
  };
}

export function isImplicitCycleBudgetRule(rule: BudgetRule): boolean {
  return rule.id.startsWith('__implicit_cycle_');
}
