import type { AppMode, Transaction } from '../types/ledger';
import {
  addDays,
  addMonths,
  diffDays,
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
export const MONTHLY_CHART_DAY_THRESHOLD = 62;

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

export function getAvailableDimensions(mode: AppMode | null): StatsDimension[] {
  if (mode === 'simple') {
    return ['month', 'day', 'week', 'year', 'custom'];
  }
  return ['cycle', 'day', 'week', 'month', 'year', 'custom'];
}

export function getDefaultDimension(mode: AppMode | null): StatsDimension {
  return mode === 'simple' ? 'month' : 'cycle';
}

export function normalizeDimensionForMode(
  dimension: StatsDimension,
  mode: AppMode | null,
): StatsDimension {
  if (mode === 'simple' && dimension === 'cycle') {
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
 * Decide whether the expense bar chart should aggregate monthly instead of daily.
 */
export function shouldUseMonthlyChart(
  startDate: string,
  endDate: string,
  granularity: 'auto' | 'day' | 'month' = 'auto',
): boolean {
  if (granularity === 'month') return true;
  if (granularity === 'day') return false;
  if (!startDate || !endDate || endDate < startDate) return false;
  return diffDays(startDate, endDate) + 1 > MONTHLY_CHART_DAY_THRESHOLD;
}

export function createDefaultStatsViewState(
  mode: AppMode | null,
  today: string,
  activeCycleId: string | null,
): StatsViewState {
  return {
    dimension: getDefaultDimension(mode),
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
  mode: AppMode | null,
  today: string,
  activeCycleId: string | null,
): StatsViewState {
  const defaults = createDefaultStatsViewState(mode, today, activeCycleId);
  if (!raw || typeof raw !== 'object') return defaults;

  const rawDim =
    typeof raw.dimension === 'string' && VALID_DIMENSIONS.has(raw.dimension)
      ? (raw.dimension as StatsDimension)
      : defaults.dimension;
  const dimension = normalizeDimensionForMode(rawDim, mode);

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
  mode: AppMode | null,
  today: string,
  activeCycleId: string | null,
  storage?: Pick<Storage, 'getItem'> | null,
): StatsViewState {
  const store =
    storage !== undefined
      ? storage
      : typeof window !== 'undefined'
        ? window.sessionStorage
        : null;
  if (!store) {
    return createDefaultStatsViewState(mode, today, activeCycleId);
  }
  try {
    const text = store.getItem(STATS_VIEW_STATE_STORAGE_KEY);
    if (!text) {
      return createDefaultStatsViewState(mode, today, activeCycleId);
    }
    const parsed = JSON.parse(text) as Partial<StatsViewState>;
    return sanitizeStatsViewState(parsed, mode, today, activeCycleId);
  } catch {
    return createDefaultStatsViewState(mode, today, activeCycleId);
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
