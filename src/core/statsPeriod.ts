import type { Transaction, TransactionType } from '../types/ledger';
import {
  addDays,
  addMonths,
  diffDays,
  formatSmartAmount,
  getDaysInMonth,
  getYearMonth,
  isValidDateString,
  parseDateString,
  roundMoney,
} from './budget';

export type StatsDimension =
  | 'cycle'
  | 'day'
  | 'week'
  | 'month'
  | 'year'
  | 'custom';

export const STATS_VIEW_STATE_STORAGE_KEY = 'nota_stats_view_state';
export const WEEKLY_CHART_MIN_DAYS = 15;
export const MONTHLY_CHART_DAY_THRESHOLD = 62;

export type ExpenseChartGranularity = 'day' | 'week' | 'month';

export interface NaturalWeekBucket {
  key: string; // "YYYY-MM-DD..YYYY-MM-DD"
  startDate: string;
  endDate: string;
  label: string; // e.g. "12月7日 - 12月13日" or "3月1日"
  tickLabel: string; // e.g. "1-6", "7-13", "1", "11.28-29", "11.30-12.6"
  amount: number;
  index: number;
}

export interface StatsViewState {
  dimension: StatsDimension;
  selectedCycleId: string | null;
  selectedDate: string;
  selectedWeekStart: string;
  selectedYearMonth: string;
  selectedYear: number;
  customStartDate: string;
  customEndDate: string;
}

const VALID_DIMENSIONS: ReadonlySet<string> = new Set<StatsDimension>([
  'cycle',
  'day',
  'week',
  'month',
  'year',
  'custom',
]);

export const DIMENSION_SHORT_LABELS: Record<StatsDimension, string> = {
  cycle: '周期',
  day: '日',
  week: '周',
  month: '月',
  year: '年',
  custom: '自',
};

export const DIMENSION_MENU_LABELS: Record<StatsDimension, string> = {
  cycle: '每周期',
  day: '每日',
  week: '每周',
  month: '每月',
  year: '每年',
  custom: '自定义',
};

export const DIMENSION_EMPTY_PREFIX: Record<StatsDimension, string> = {
  cycle: '本周期',
  day: '当日',
  week: '本周',
  month: '本月',
  year: '本年',
  custom: '该区间',
};

export const DIMENSION_PREVIOUS_LABEL: Partial<Record<StatsDimension, string>> =
  {
    day: '昨日',
    week: '上周',
    month: '上月',
    year: '去年',
  };

export interface PreviousPeriodRange {
  startDate: string;
  endDate: string;
  label: string;
}

export interface PeriodComparisonResult {
  direction: 'up' | 'down' | 'flat';
  kind: 'amount' | 'flat';
  currentExpense: number;
  previousExpense: number;
  deltaAmount: number;
  text: string;
}

/**
 * Compute the immediately preceding fixed calendar period range for comparison.
 * Returns null for 'custom' and 'cycle' dimensions (no fixed previous period).
 */
export function getPreviousPeriodRange(params: {
  dimension: StatsDimension;
  selectedDate: string;
  selectedWeekStart: string;
  selectedYearMonth: string;
  selectedYear: number;
}): PreviousPeriodRange | null {
  switch (params.dimension) {
    case 'day': {
      const prevDay = addDays(params.selectedDate, -1);
      return { startDate: prevDay, endDate: prevDay, label: '昨日' };
    }
    case 'week': {
      const prevStart = addDays(params.selectedWeekStart, -7);
      const prevEnd = addDays(params.selectedWeekStart, -1);
      return { startDate: prevStart, endDate: prevEnd, label: '上周' };
    }
    case 'month': {
      const prevYM = addMonths(params.selectedYearMonth, -1);
      const endDay = String(getDaysInMonth(prevYM)).padStart(2, '0');
      return {
        startDate: `${prevYM}-01`,
        endDate: `${prevYM}-${endDay}`,
        label: '上月',
      };
    }
    case 'year': {
      const prevYear = params.selectedYear - 1;
      return {
        startDate: `${prevYear}-01-01`,
        endDate: `${prevYear}-12-31`,
        label: '去年',
      };
    }
    case 'cycle':
    case 'custom':
      return null;
  }
}

/**
 * Compute a restrained monochrome period-over-period expense comparison hint using exact amount deltas.
 * - Custom / cycle dimensions, null previous, or both periods zero -> null (hidden, no layout space)
 * - Current > Previous -> "较{上期标签} +¥{差额}" (e.g. "较上周 +¥153", "较上月 +¥85.5")
 * - Current < Previous -> "较{上期标签} -¥{差额}" (e.g. "较上周 -¥42")
 * - Current == Previous > 0 -> "与{上期标签}持平"
 */
export function computeExpenseComparison(
  dimension: StatsDimension,
  currentExpense: number,
  previousExpense: number | null,
): PeriodComparisonResult | null {
  const periodLabel = DIMENSION_PREVIOUS_LABEL[dimension];
  if (!periodLabel || previousExpense === null) {
    return null;
  }

  const curr = roundMoney(Math.max(0, currentExpense));
  const prev = roundMoney(Math.max(0, previousExpense));

  if (curr === 0 && prev === 0) {
    return null;
  }

  const deltaAmount = roundMoney(curr - prev);

  if (deltaAmount === 0) {
    return {
      direction: 'flat',
      kind: 'flat',
      currentExpense: curr,
      previousExpense: prev,
      deltaAmount: 0,
      text: `与${periodLabel}持平`,
    };
  }

  if (deltaAmount > 0) {
    return {
      direction: 'up',
      kind: 'amount',
      currentExpense: curr,
      previousExpense: prev,
      deltaAmount,
      text: `较${periodLabel} +¥${formatSmartAmount(deltaAmount)}`,
    };
  }

  return {
    direction: 'down',
    kind: 'amount',
    currentExpense: curr,
    previousExpense: prev,
    deltaAmount,
    text: `较${periodLabel} -¥${formatSmartAmount(Math.abs(deltaAmount))}`,
  };
}

/**
 * Compute daily average expense across distinct days that actually have spending > 0.
 */
export function computeDailyAverageExpense(
  transactions: Transaction[],
): number {
  const expenseByDate = new Map<string, number>();
  let totalRaw = 0;

  for (const tx of transactions) {
    if (tx.type !== 'expense' || tx.amount <= 0) continue;
    expenseByDate.set(
      tx.date,
      roundMoney((expenseByDate.get(tx.date) ?? 0) + tx.amount),
    );
    totalRaw += tx.amount;
  }

  let activeDays = 0;
  for (const dayTotal of expenseByDate.values()) {
    if (dayTotal > 0) activeDays += 1;
  }

  if (activeDays === 0) return 0;
  return roundMoney(roundMoney(totalRaw) / activeDays);
}

export function getAvailableDimensions(hasCycles = false): StatsDimension[] {
  if (hasCycles) {
    return ['day', 'week', 'month', 'year', 'cycle', 'custom'];
  }
  return ['day', 'week', 'month', 'year', 'custom'];
}

export function getDefaultDimension(): StatsDimension {
  return 'month';
}

export function normalizeDimension(
  dimension: StatsDimension,
  hasCycles = false,
): StatsDimension {
  if (!hasCycles && dimension === 'cycle') {
    return 'month';
  }
  return dimension;
}

/**
 * Monday ("YYYY-MM-DD") of the natural week (Mon-Sun) containing dateStr.
 */
export function getWeekStartMonday(dateStr: string): string {
  const { year, month, day } = parseDateString(dateStr);
  const dayOfWeek = new Date(Date.UTC(year, month - 1, day)).getUTCDay(); // 0=Sun..6=Sat
  const offsetFromMonday = (dayOfWeek + 6) % 7;
  return addDays(dateStr, -offsetFromMonday);
}

/**
 * Sunday ("YYYY-MM-DD") of the natural week starting at mondayStr.
 */
export function getWeekEndSunday(mondayStr: string): string {
  return addDays(mondayStr, 6);
}

/**
 * Format daily switcher label: "M月D日" in current year, "YYYY.M.D" when cross-year.
 */
export function formatDaySwitcherLabel(
  dateStr: string,
  todayStr: string,
): string {
  const d = parseDateString(dateStr);
  const t = parseDateString(todayStr);
  if (d.year !== t.year) {
    return `${d.year}.${d.month}.${d.day}`;
  }
  return `${d.month}月${d.day}日`;
}

/**
 * Format natural week switcher label: "M.D - M.D".
 */
export function formatWeekSwitcherLabel(
  mondayStr: string,
  sundayStr: string,
): string {
  const s = parseDateString(mondayStr);
  const e = parseDateString(sundayStr);
  return `${s.month}.${s.day} - ${e.month}.${e.day}`;
}

/**
 * Format yearly switcher label: "YYYY年".
 */
export function formatYearSwitcherLabel(year: number): string {
  return `${year}年`;
}

/**
 * Format custom date range label: "M.D - M.D", including year when cross-year or non-current year.
 */
export function formatCustomRangeLabel(
  startDate: string,
  endDate: string,
  todayStr: string,
): string {
  if (startDate === endDate) {
    return formatDaySwitcherLabel(startDate, todayStr);
  }
  const s = parseDateString(startDate);
  const e = parseDateString(endDate);
  const t = parseDateString(todayStr);
  if (s.year !== e.year) {
    return `${s.year}.${s.month}.${s.day} - ${e.year}.${e.month}.${e.day}`;
  }
  if (s.year !== t.year) {
    return `${s.year}.${s.month}.${s.day} - ${e.month}.${e.day}`;
  }
  return `${s.month}.${s.day} - ${e.month}.${e.day}`;
}

/**
 * Return transactions whose date falls within [startDate, endDate] inclusive.
 */
export function getTransactionsInRange(
  transactions: Transaction[],
  startDate: string,
  endDate: string,
): Transaction[] {
  if (!startDate || !endDate || endDate < startDate) return [];
  return transactions.filter(
    (tx) => tx.date >= startDate && tx.date <= endDate,
  );
}

/**
 * Summarize expense, income, and net balance for a list of scoped transactions.
 */
export function summarizeTransactions(transactions: Transaction[]): {
  totalExpense: number;
  totalIncome: number;
  netBalance: number;
} {
  let expenseRaw = 0;
  let incomeRaw = 0;
  for (const tx of transactions) {
    if (tx.type === 'expense') expenseRaw += tx.amount;
    else if (tx.type === 'income') incomeRaw += tx.amount;
  }
  const totalExpense = roundMoney(expenseRaw);
  const totalIncome = roundMoney(incomeRaw);
  return {
    totalExpense,
    totalIncome,
    netBalance: roundMoney(totalIncome - totalExpense),
  };
}

/**
 * Enumerate every "YYYY-MM" string covered by [startDate, endDate] inclusive.
 */
export function listYearMonthsInRange(
  startDate: string,
  endDate: string,
): string[] {
  if (!startDate || !endDate || endDate < startDate) return [];
  const startYM = getYearMonth(startDate);
  const endYM = getYearMonth(endDate);
  const months: string[] = [];
  let cursor = startYM;
  let guard = 0;
  while (cursor <= endYM && guard < 240) {
    months.push(cursor);
    cursor = addMonths(cursor, 1);
    guard += 1;
  }
  return months;
}

/**
 * Resolve the effective chart aggregation granularity:
 * - explicit 'day' | 'week' | 'month' overrides auto
 * - 'auto': 1..14 days -> 'day', 15..62 days -> 'week', >62 days -> 'month'
 */
export function resolveExpenseChartGranularity(
  startDate: string,
  endDate: string,
  granularity: 'auto' | ExpenseChartGranularity = 'auto',
): ExpenseChartGranularity {
  if (granularity !== 'auto') return granularity;
  if (!startDate || !endDate || endDate < startDate) return 'day';
  const totalDays = diffDays(startDate, endDate) + 1;
  if (totalDays > MONTHLY_CHART_DAY_THRESHOLD) return 'month';
  if (totalDays >= WEEKLY_CHART_MIN_DAYS) return 'week';
  return 'day';
}

/**
 * Decide whether the expense bar chart should aggregate monthly instead of daily/weekly.
 */
export function shouldUseMonthlyChart(
  startDate: string,
  endDate: string,
  granularity: 'auto' | ExpenseChartGranularity = 'auto',
): boolean {
  return resolveExpenseChartGranularity(startDate, endDate, granularity) === 'month';
}

/**
 * Partition [startDate, endDate] strictly by natural weeks (Monday..Sunday),
 * clamping the first and last week to the exact range bounds, and sum matching expenses per week.
 * Guarantees sum(buckets.amount) === total scoped expense.
 */
export function buildNaturalWeekBuckets(
  startDate: string,
  endDate: string,
  transactions: Transaction[],
  filterCategoryId?: string | null,
  transactionType: TransactionType = 'expense',
): NaturalWeekBucket[] {
  if (!startDate || !endDate || endDate < startDate) return [];

  const amountByDate = new Map<string, number>();
  for (const tx of transactions) {
    if (tx.type !== transactionType || tx.amount <= 0) continue;
    if (tx.date < startDate || tx.date > endDate) continue;
    if (filterCategoryId && tx.categoryId !== filterCategoryId) continue;
    amountByDate.set(
      tx.date,
      roundMoney((amountByDate.get(tx.date) ?? 0) + tx.amount),
    );
  }

  const sameYearMonth = startDate.slice(0, 7) === endDate.slice(0, 7);
  const buckets: NaturalWeekBucket[] = [];
  let cursor = startDate;
  let index = 0;

  while (cursor <= endDate && index < 64) {
    const monday = getWeekStartMonday(cursor);
    const sunday = getWeekEndSunday(monday);
    const bucketStart = cursor;
    const bucketEnd = sunday < endDate ? sunday : endDate;

    let weekRaw = 0;
    let dayCursor = bucketStart;
    while (dayCursor <= bucketEnd) {
      weekRaw += amountByDate.get(dayCursor) ?? 0;
      dayCursor = addDays(dayCursor, 1);
    }

    const s = parseDateString(bucketStart);
    const e = parseDateString(bucketEnd);
    const isSingleDay = bucketStart === bucketEnd;

    let tickLabel: string;
    let label: string;

    if (sameYearMonth) {
      tickLabel = isSingleDay ? `${s.day}` : `${s.day}-${e.day}`;
      label = isSingleDay
        ? `${s.month}月${s.day}日`
        : `${s.month}月${s.day}日 - ${e.month}月${e.day}日`;
    } else if (isSingleDay) {
      tickLabel = `${s.month}.${s.day}`;
      label = `${s.month}月${s.day}日`;
    } else if (s.year === e.year && s.month === e.month) {
      tickLabel = `${s.month}.${s.day}-${e.day}`;
      label = `${s.month}月${s.day}日 - ${e.month}月${e.day}日`;
    } else if (s.year === e.year) {
      tickLabel = `${s.month}.${s.day}-${e.month}.${e.day}`;
      label = `${s.month}月${s.day}日 - ${e.month}月${e.day}日`;
    } else {
      tickLabel = `${s.month}.${s.day}-${e.month}.${e.day}`;
      label = `${s.year}.${s.month}.${s.day} - ${e.year}.${e.month}.${e.day}`;
    }

    buckets.push({
      key: `${bucketStart}..${bucketEnd}`,
      startDate: bucketStart,
      endDate: bucketEnd,
      label,
      tickLabel,
      amount: roundMoney(weekRaw),
      index,
    });

    cursor = addDays(bucketEnd, 1);
    index += 1;
  }

  return buckets;
}

/**
 * Compute linear projected full-period expense when [startDate, endDate] is currently in progress
 * (startDate <= today < endDate) and already has expense > 0.
 * Returns null for single-day, completed, future, or zero-spend ranges.
 */
export function computeProjectedPeriodExpense(
  startDate: string,
  endDate: string,
  today: string | undefined,
  totalExpense: number,
): number | null {
  if (!startDate || !endDate || !today || endDate <= startDate) return null;
  if (today < startDate || today >= endDate) return null;
  const safeExpense = roundMoney(Math.max(0, totalExpense));
  if (safeExpense <= 0) return null;

  const totalDays = diffDays(startDate, endDate) + 1;
  const elapsedDays = diffDays(startDate, today) + 1;
  if (elapsedDays <= 0 || elapsedDays >= totalDays) return null;

  const rawProjected = (safeExpense / elapsedDays) * totalDays;
  return rawProjected >= 10 ? Math.round(rawProjected) : roundMoney(rawProjected);
}

export function createDefaultStatsViewState(
  today: string,
  activeCycleId: string | null,
): StatsViewState {
  return {
    dimension: getDefaultDimension(),
    selectedCycleId: activeCycleId,
    selectedDate: today,
    selectedWeekStart: getWeekStartMonday(today),
    selectedYearMonth: getYearMonth(today),
    selectedYear: parseDateString(today).year,
    customStartDate: addDays(today, -29),
    customEndDate: today,
  };
}

function isValidYearMonth(ym: unknown): ym is string {
  if (typeof ym !== 'string' || !/^\d{4}-\d{2}$/.test(ym)) return false;
  const month = Number(ym.slice(5, 7));
  return month >= 1 && month <= 12;
}

export function sanitizeStatsViewState(
  raw: Partial<StatsViewState> | null | undefined,
  today: string,
  activeCycleId: string | null,
  hasCycles = false,
): StatsViewState {
  const defaults = createDefaultStatsViewState(today, activeCycleId);
  if (!raw || typeof raw !== 'object') return defaults;

  const rawDim =
    typeof raw.dimension === 'string' && VALID_DIMENSIONS.has(raw.dimension)
      ? (raw.dimension as StatsDimension)
      : defaults.dimension;
  const dimension = normalizeDimension(rawDim, hasCycles);

  const selectedCycleId =
    typeof raw.selectedCycleId === 'string' || raw.selectedCycleId === null
      ? raw.selectedCycleId
      : defaults.selectedCycleId;

  const selectedDate =
    typeof raw.selectedDate === 'string' && isValidDateString(raw.selectedDate)
      ? raw.selectedDate > today
        ? today
        : raw.selectedDate
      : defaults.selectedDate;

  const currentWeekStart = defaults.selectedWeekStart;
  const rawWeekStart =
    typeof raw.selectedWeekStart === 'string' &&
    isValidDateString(raw.selectedWeekStart)
      ? getWeekStartMonday(raw.selectedWeekStart)
      : currentWeekStart;
  const selectedWeekStart =
    rawWeekStart > currentWeekStart ? currentWeekStart : rawWeekStart;

  const currentYM = defaults.selectedYearMonth;
  const selectedYearMonth = isValidYearMonth(raw.selectedYearMonth)
    ? raw.selectedYearMonth > currentYM
      ? currentYM
      : raw.selectedYearMonth
    : currentYM;

  const currentYear = defaults.selectedYear;
  const selectedYear =
    typeof raw.selectedYear === 'number' &&
    Number.isInteger(raw.selectedYear) &&
    raw.selectedYear >= 1970 &&
    raw.selectedYear <= currentYear
      ? raw.selectedYear
      : currentYear;

  const hasValidCustom =
    typeof raw.customStartDate === 'string' &&
    typeof raw.customEndDate === 'string' &&
    isValidDateString(raw.customStartDate) &&
    isValidDateString(raw.customEndDate) &&
    raw.customEndDate >= raw.customStartDate;

  return {
    dimension,
    selectedCycleId,
    selectedDate,
    selectedWeekStart,
    selectedYearMonth,
    selectedYear,
    customStartDate: hasValidCustom
      ? (raw.customStartDate as string)
      : defaults.customStartDate,
    customEndDate: hasValidCustom
      ? (raw.customEndDate as string)
      : defaults.customEndDate,
  };
}

export function loadStatsViewState(
  today: string,
  activeCycleId: string | null,
  hasCycles = false,
  storage?: Pick<Storage, 'getItem'> | null,
): StatsViewState {
  const store =
    storage !== undefined
      ? storage
      : typeof window !== 'undefined'
        ? window.sessionStorage
        : null;
  if (!store) {
    return createDefaultStatsViewState(today, activeCycleId);
  }
  try {
    const text = store.getItem(STATS_VIEW_STATE_STORAGE_KEY);
    if (!text) {
      return createDefaultStatsViewState(today, activeCycleId);
    }
    const parsed = JSON.parse(text) as Partial<StatsViewState>;
    return sanitizeStatsViewState(parsed, today, activeCycleId, hasCycles);
  } catch {
    return createDefaultStatsViewState(today, activeCycleId);
  }
}

export function saveStatsViewState(
  state: StatsViewState,
  storage?: Pick<Storage, 'setItem'> | null,
): void {
  const store =
    storage !== undefined
      ? storage
      : typeof window !== 'undefined'
        ? window.sessionStorage
        : null;
  if (!store) return;
  try {
    store.setItem(STATS_VIEW_STATE_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore storage quota or private-mode access errors
  }
}
