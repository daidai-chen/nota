import type { BudgetCycle, Transaction } from '../types/ledger';

const MS_PER_DAY = 86_400_000;
const WEEKDAY_LABELS = ['一', '二', '三', '四', '五', '六', '日'] as const;

export type CycleStatus = 'upcoming' | 'active' | 'ended';

export type YesterdaySavingStatus =
  | 'saved'
  | 'exact'
  | 'overspent'
  | 'first_day'
  | 'cycle_ended'
  | 'cycle_upcoming';

export interface YesterdaySavingResult {
  status: YesterdaySavingStatus;
  amount: number; // positive when saved, negative when overspent, 0 otherwise
  yesterdayDate: string;
  yesterdayAllowance: number;
  yesterdayExpense: number;
}

export interface DailyBarPoint {
  date: string;
  dayOfMonth: number;
  expense: number;
  allowance: number;
  inCycle: boolean;
  isToday: boolean;
}

export type WeekStreakStatus = 'passed' | 'overspent' | 'future' | 'outside';

export interface WeekStreakDay {
  date: string;
  weekdayLabel: string;
  dayOfMonth: number;
  isToday: boolean;
  inCycle: boolean;
  status: WeekStreakStatus;
  expense: number;
  allowance: number;
}

export interface BudgetSummary {
  cycleStatus: CycleStatus;
  totalDays: number;
  remainingDays: number;
  effectiveTotalBudget: number;
  totalIncome: number;
  totalExpense: number;
  totalRemainingBudget: number;
  todayAllowance: number;
  todayExpense: number;
  todayIncome: number;
  todayRemaining: number;
  yesterdaySaving: YesterdaySavingResult;
}

export interface MonthSummary {
  yearMonth: string; // "YYYY-MM"
  monthExpense: number;
  monthIncome: number;
  monthNet: number;
  monthTxCount: number;
  monthDailyAverage: number;
  todayExpense: number;
  yesterdayExpense: number;
  last7DaysBars: DailyBarPoint[];
}

/**
 * Round monetary amount in yuan to 2 decimal places while eliminating IEEE-754 drift and -0.
 */
export function roundMoney(val: number): number {
  if (!Number.isFinite(val)) return 0;
  const sign = val < 0 ? -1 : 1;
  const rounded = sign * (Math.round((Math.abs(val) + 1e-12) * 100) / 100);
  return rounded === 0 ? 0 : rounded;
}

/**
 * Format a Date object into local "YYYY-MM-DD" string without UTC shift.
 */
export function formatLocalDate(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getTodayDateString(): string {
  return formatLocalDate(new Date());
}

export function isValidDateString(dateStr: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return false;
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return (
    dt.getUTCFullYear() === y &&
    dt.getUTCMonth() === m - 1 &&
    dt.getUTCDate() === d
  );
}

export function parseDateString(dateStr: string): {
  year: number;
  month: number;
  day: number;
} {
  const [year, month, day] = dateStr.split('-').map(Number);
  return { year, month, day };
}

/**
 * Signed difference in calendar days (toDate - fromDate) using pure UTC calendar math
 * to avoid DST or local timezone boundary errors.
 */
export function diffDays(fromDate: string, toDate: string): number {
  const from = parseDateString(fromDate);
  const to = parseDateString(toDate);
  const fromUtc = Date.UTC(from.year, from.month - 1, from.day);
  const toUtc = Date.UTC(to.year, to.month - 1, to.day);
  return Math.round((toUtc - fromUtc) / MS_PER_DAY);
}

/**
 * Add signed calendar days to a "YYYY-MM-DD" string.
 */
export function addDays(dateStr: string, days: number): string {
  const { year, month, day } = parseDateString(dateStr);
  const dt = new Date(Date.UTC(year, month - 1, day + days));
  const y = dt.getUTCFullYear();
  const m = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const d = String(dt.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function isDateInCycle(dateStr: string, cycle: BudgetCycle): boolean {
  return dateStr >= cycle.startDate && dateStr <= cycle.endDate;
}

export function formatCycleRangeName(startDate: string, endDate: string): string {
  const s = parseDateString(startDate);
  const e = parseDateString(endDate);
  const sStr = `${String(s.month).padStart(2, '0')}.${String(s.day).padStart(2, '0')}`;
  const eStr = `${String(e.month).padStart(2, '0')}.${String(e.day).padStart(2, '0')}`;
  return `${sStr} - ${eStr}`;
}

export function formatAmount(val: number, maxFractionDigits = 2): string {
  const rounded = roundMoney(val);
  return rounded.toFixed(maxFractionDigits);
}

export function formatSmartAmount(val: number): string {
  const rounded = roundMoney(val);
  if (Number.isInteger(rounded)) {
    return String(rounded);
  }
  // Keep 1 or 2 decimals cleanly without trailing unnecessary zero when displaying compactly
  return rounded.toFixed(2).replace(/0$/, '');
}

/**
 * Return transactions whose date falls within [cycle.startDate, cycle.endDate].
 */
export function getCycleTransactions(
  cycle: BudgetCycle,
  transactions: Transaction[],
): Transaction[] {
  return transactions.filter((tx) => isDateInCycle(tx.date, cycle));
}

/**
 * 1. Effective Total Budget: initialBudget + sum of all income in [startDate, endDate].
 */
export function getEffectiveTotalBudget(
  cycle: BudgetCycle,
  transactions: Transaction[],
): number {
  let incomeSum = 0;
  for (const tx of transactions) {
    if (tx.type === 'income' && isDateInCycle(tx.date, cycle)) {
      incomeSum += tx.amount;
    }
  }
  return roundMoney(cycle.initialBudget + incomeSum);
}

/**
 * Sum of expenses within the cycle.
 */
export function getCycleTotalExpense(
  cycle: BudgetCycle,
  transactions: Transaction[],
): number {
  let expenseSum = 0;
  for (const tx of transactions) {
    if (tx.type === 'expense' && isDateInCycle(tx.date, cycle)) {
      expenseSum += tx.amount;
    }
  }
  return roundMoney(expenseSum);
}

/**
 * Sum of income within the cycle.
 */
export function getCycleTotalIncome(
  cycle: BudgetCycle,
  transactions: Transaction[],
): number {
  let incomeSum = 0;
  for (const tx of transactions) {
    if (tx.type === 'income' && isDateInCycle(tx.date, cycle)) {
      incomeSum += tx.amount;
    }
  }
  return roundMoney(incomeSum);
}

/**
 * 2. Total Remaining Budget: effectiveTotalBudget - sum of all expenses in [startDate, endDate].
 * May be negative if overspent.
 */
export function getTotalRemainingBudget(
  cycle: BudgetCycle,
  transactions: Transaction[],
): number {
  const effectiveTotal = getEffectiveTotalBudget(cycle, transactions);
  const totalExpense = getCycleTotalExpense(cycle, transactions);
  return roundMoney(effectiveTotal - totalExpense);
}

/**
 * 3. Daily allowance baseline for a specific date D within [startDate, endDate]:
 *   remainingDays = diffDays(D, endDate) + 1 (if < 1 or D < startDate, returns 0)
 *   prevExpense   = sum(expense where startDate <= tx.date < D)
 *   incomeUpToD   = sum(income where startDate <= tx.date <= D)
 *   dailyAllowance(D) = (initialBudget + incomeUpToD - prevExpense) / remainingDays
 */
export function getDailyAllowance(
  cycle: BudgetCycle,
  transactions: Transaction[],
  dateD: string,
): number {
  if (dateD < cycle.startDate || dateD > cycle.endDate) {
    return 0;
  }
  const remainingDays = diffDays(dateD, cycle.endDate) + 1;
  if (remainingDays < 1) {
    return 0;
  }

  let prevExpense = 0;
  let incomeUpToD = 0;

  for (const tx of transactions) {
    if (!isDateInCycle(tx.date, cycle)) continue;
    if (tx.type === 'expense' && tx.date < dateD) {
      prevExpense += tx.amount;
    } else if (tx.type === 'income' && tx.date <= dateD) {
      incomeUpToD += tx.amount;
    }
  }

  const availableAtStartOfD = roundMoney(
    cycle.initialBudget + incomeUpToD - prevExpense,
  );
  return roundMoney(availableAtStartOfD / remainingDays);
}

/**
 * Sum of expenses on an exact date within the cycle.
 */
export function getDateExpense(
  cycle: BudgetCycle,
  transactions: Transaction[],
  dateD: string,
): number {
  if (!isDateInCycle(dateD, cycle)) return 0;
  let sum = 0;
  for (const tx of transactions) {
    if (tx.type === 'expense' && tx.date === dateD) {
      sum += tx.amount;
    }
  }
  return roundMoney(sum);
}

/**
 * Sum of income on an exact date within the cycle.
 */
export function getDateIncome(
  cycle: BudgetCycle,
  transactions: Transaction[],
  dateD: string,
): number {
  if (!isDateInCycle(dateD, cycle)) return 0;
  let sum = 0;
  for (const tx of transactions) {
    if (tx.type === 'income' && tx.date === dateD) {
      sum += tx.amount;
    }
  }
  return roundMoney(sum);
}

/**
 * 5. Yesterday saving status & amount.
 */
export function getYesterdaySaving(
  cycle: BudgetCycle,
  transactions: Transaction[],
  today: string,
): YesterdaySavingResult {
  const yesterday = addDays(today, -1);

  if (today > cycle.endDate) {
    return {
      status: 'cycle_ended',
      amount: 0,
      yesterdayDate: yesterday,
      yesterdayAllowance: 0,
      yesterdayExpense: 0,
    };
  }

  if (today < cycle.startDate) {
    return {
      status: 'cycle_upcoming',
      amount: 0,
      yesterdayDate: yesterday,
      yesterdayAllowance: 0,
      yesterdayExpense: 0,
    };
  }

  if (today === cycle.startDate) {
    return {
      status: 'first_day',
      amount: 0,
      yesterdayDate: yesterday,
      yesterdayAllowance: 0,
      yesterdayExpense: 0,
    };
  }

  const yesterdayAllowance = getDailyAllowance(cycle, transactions, yesterday);
  const yesterdayExpense = getDateExpense(cycle, transactions, yesterday);
  const saved = roundMoney(yesterdayAllowance - yesterdayExpense);

  let status: YesterdaySavingStatus = 'exact';
  if (saved > 0) status = 'saved';
  else if (saved < 0) status = 'overspent';

  return {
    status,
    amount: saved,
    yesterdayDate: yesterday,
    yesterdayAllowance,
    yesterdayExpense,
  };
}

/**
 * Complete budget summary for a cycle on a given reference date `today`.
 */
export function getBudgetSummary(
  cycle: BudgetCycle,
  transactions: Transaction[],
  today: string,
): BudgetSummary {
  const totalDays = Math.max(1, diffDays(cycle.startDate, cycle.endDate) + 1);
  const totalIncome = getCycleTotalIncome(cycle, transactions);
  const totalExpense = getCycleTotalExpense(cycle, transactions);
  const effectiveTotalBudget = roundMoney(cycle.initialBudget + totalIncome);
  const totalRemainingBudget = roundMoney(effectiveTotalBudget - totalExpense);

  let cycleStatus: CycleStatus = 'active';
  let remainingDays = 0;
  let todayAllowance = 0;

  if (today < cycle.startDate) {
    cycleStatus = 'upcoming';
    remainingDays = totalDays;
    todayAllowance = roundMoney(effectiveTotalBudget / totalDays);
  } else if (today > cycle.endDate) {
    cycleStatus = 'ended';
    remainingDays = 0;
    todayAllowance = 0;
  } else {
    cycleStatus = 'active';
    remainingDays = diffDays(today, cycle.endDate) + 1;
    todayAllowance = getDailyAllowance(cycle, transactions, today);
  }

  const todayExpense = getDateExpense(cycle, transactions, today);
  const todayIncome = getDateIncome(cycle, transactions, today);
  const todayRemaining =
    cycleStatus === 'active' ? roundMoney(todayAllowance - todayExpense) : 0;

  const yesterdaySaving = getYesterdaySaving(cycle, transactions, today);

  return {
    cycleStatus,
    totalDays,
    remainingDays,
    effectiveTotalBudget,
    totalIncome,
    totalExpense,
    totalRemainingBudget,
    todayAllowance,
    todayExpense,
    todayIncome,
    todayRemaining,
    yesterdaySaving,
  };
}

/**
 * 7-day recent spending data for the mini bar chart inside BudgetHeroCard.
 */
export function getRecent7DaysSpending(
  cycle: BudgetCycle,
  transactions: Transaction[],
  today: string,
): DailyBarPoint[] {
  const anchor = today > cycle.endDate ? cycle.endDate : today;
  const points: DailyBarPoint[] = [];

  for (let offset = -6; offset <= 0; offset++) {
    const date = addDays(anchor, offset);
    const inCycle = isDateInCycle(date, cycle);
    const expense = inCycle ? getDateExpense(cycle, transactions, date) : 0;
    const allowance = inCycle ? getDailyAllowance(cycle, transactions, date) : 0;
    points.push({
      date,
      dayOfMonth: parseDateString(date).day,
      expense,
      allowance,
      inCycle,
      isToday: date === today,
    });
  }

  return points;
}

/**
 * Current week (Monday - Sunday) budget compliance strip.
 */
export function getWeekStreak(
  cycle: BudgetCycle,
  transactions: Transaction[],
  today: string,
): WeekStreakDay[] {
  const { year, month, day } = parseDateString(today);
  const dayOfWeek = new Date(Date.UTC(year, month - 1, day)).getUTCDay(); // 0=Sun..6=Sat
  const offsetFromMonday = (dayOfWeek + 6) % 7;
  const monday = addDays(today, -offsetFromMonday);

  const days: WeekStreakDay[] = [];

  for (let i = 0; i < 7; i++) {
    const date = addDays(monday, i);
    const inCycle = isDateInCycle(date, cycle);
    const isToday = date === today;
    const dayOfMonth = parseDateString(date).day;

    let status: WeekStreakStatus;
    let expense = 0;
    let allowance = 0;

    if (date > today) {
      status = 'future';
    } else if (!inCycle) {
      status = 'outside';
    } else {
      allowance = getDailyAllowance(cycle, transactions, date);
      expense = getDateExpense(cycle, transactions, date);
      status = roundMoney(allowance - expense) >= 0 ? 'passed' : 'overspent';
    }

    days.push({
      date,
      weekdayLabel: WEEKDAY_LABELS[i],
      dayOfMonth,
      isToday,
      inCycle,
      status,
      expense,
      allowance,
    });
  }

  return days;
}

/**
 * Extract local "YYYY-MM" string from a "YYYY-MM-DD" date string.
 */
export function getYearMonth(dateStr: string): string {
  return dateStr.slice(0, 7);
}

/**
 * Total calendar days in a given "YYYY-MM" month (handles leap years accurately).
 */
export function getDaysInMonth(yearMonth: string): number {
  const [year, month] = yearMonth.split('-').map(Number);
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

/**
 * Shift a "YYYY-MM" string by a signed number of months.
 */
export function addMonths(yearMonth: string, delta: number): string {
  const [year, month] = yearMonth.split('-').map(Number);
  const dt = new Date(Date.UTC(year, month - 1 + delta, 1));
  const y = dt.getUTCFullYear();
  const m = String(dt.getUTCMonth() + 1).padStart(2, '0');
  return `${y}-${m}`;
}

/**
 * Format "YYYY-MM" as human-readable Chinese label, e.g. "2026年11月".
 */
export function formatYearMonthLabel(yearMonth: string): string {
  const [year, month] = yearMonth.split('-').map(Number);
  return `${year}年${month}月`;
}

/**
 * Return transactions whose date falls within the given "YYYY-MM" natural month.
 */
export function getMonthTransactions(
  transactions: Transaction[],
  yearMonth: string,
): Transaction[] {
  return transactions.filter((tx) => tx.date.slice(0, 7) === yearMonth);
}

/**
 * Natural-month summary for simple (pure bookkeeping) mode.
 */
export function getMonthSummary(
  transactions: Transaction[],
  yearMonth: string,
  todayStr: string,
): MonthSummary {
  const yesterdayStr = addDays(todayStr, -1);
  let monthExpenseRaw = 0;
  let monthIncomeRaw = 0;
  let monthTxCount = 0;
  const expenseByDate = new Map<string, number>();
  const monthExpenseDates = new Set<string>();

  for (const tx of transactions) {
    if (tx.date.slice(0, 7) === yearMonth) {
      monthTxCount += 1;
      if (tx.type === 'expense') {
        monthExpenseRaw += tx.amount;
        if (tx.amount > 0) {
          monthExpenseDates.add(tx.date);
        }
      } else if (tx.type === 'income') {
        monthIncomeRaw += tx.amount;
      }
    }
    if (tx.type === 'expense') {
      expenseByDate.set(tx.date, (expenseByDate.get(tx.date) ?? 0) + tx.amount);
    }
  }

  const monthExpense = roundMoney(monthExpenseRaw);
  const monthIncome = roundMoney(monthIncomeRaw);
  const monthNet = roundMoney(monthIncome - monthExpense);

  const daysWithExpense = monthExpenseDates.size;
  const monthDailyAverage =
    daysWithExpense > 0 ? roundMoney(monthExpense / daysWithExpense) : 0;

  const todayExpense = roundMoney(expenseByDate.get(todayStr) ?? 0);
  const yesterdayExpense = roundMoney(expenseByDate.get(yesterdayStr) ?? 0);

  const last7DaysBars: DailyBarPoint[] = [];
  for (let offset = -6; offset <= 0; offset++) {
    const date = addDays(todayStr, offset);
    last7DaysBars.push({
      date,
      dayOfMonth: parseDateString(date).day,
      expense: roundMoney(expenseByDate.get(date) ?? 0),
      allowance: 0,
      inCycle: true,
      isToday: date === todayStr,
    });
  }

  return {
    yearMonth,
    monthExpense,
    monthIncome,
    monthNet,
    monthTxCount,
    monthDailyAverage,
    todayExpense,
    yesterdayExpense,
    last7DaysBars,
  };
}
