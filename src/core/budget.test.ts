import { describe, expect, it } from 'vitest';
import type { BudgetCycle, Transaction } from '../types/ledger';
import {
  addDays,
  addMonths,
  diffDays,
  formatCycleRangeName,
  formatYearMonthLabel,
  getBudgetSummary,
  getDailyAllowance,
  getDaysInMonth,
  getEffectiveTotalBudget,
  getMonthSummary,
  getRecent7DaysSpending,
  getTotalRemainingBudget,
  getWeekStreak,
  getYesterdaySaving,
  roundMoney,
} from './budget';
import { validateBackupData } from '../services/storage';

const createCycle = (overrides?: Partial<BudgetCycle>): BudgetCycle => ({
  id: 'cycle_1',
  name: '11.28 - 12.27',
  startDate: '2026-11-28',
  endDate: '2026-12-27',
  initialBudget: 1500,
  createdAt: 1732752000000,
  ...overrides,
});

const createTx = (
  overrides: Partial<Transaction> & Pick<Transaction, 'amount' | 'date'>,
): Transaction => ({
  id: `tx_${Math.random().toString(36).slice(2, 8)}`,
  type: 'expense',
  categoryId: 'cat_exp_food',
  note: '',
  createdAt: 1732752000000,
  ...overrides,
});

describe('date and money utilities', () => {
  it('handles cross-month, cross-year, and leap-year calendar math accurately', () => {
    expect(diffDays('2026-11-28', '2026-12-27')).toBe(29);
    expect(addDays('2026-11-28', 29)).toBe('2026-12-27');
    expect(diffDays('2026-12-20', '2027-01-19')).toBe(30);
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    // Leap year 2028
    expect(diffDays('2028-02-28', '2028-03-01')).toBe(2);
    expect(addDays('2028-02-28', 1)).toBe('2028-02-29');
    expect(formatCycleRangeName('2026-11-28', '2026-12-27')).toBe(
      '11.28 - 12.27',
    );
  });

  it('rounds floating-point edge cases cleanly without -0', () => {
    expect(roundMoney(0.1 + 0.2)).toBe(0.3);
    expect(roundMoney(100 / 3)).toBe(33.33);
    expect(roundMoney(200 / 3)).toBe(66.67);
    expect(roundMoney(1.005)).toBe(1.01);
    expect(roundMoney(-0.001)).toBe(0);
    expect(Object.is(roundMoney(-0.001), -0)).toBe(false);
    expect(roundMoney(19.99 + 0.01 + 33.33)).toBe(53.33);
  });
});

describe('cross-month custom cycle budget calculations', () => {
  it('computes 30-day cross-month cycle metrics accurately on day 1', () => {
    const cycle = createCycle({
      startDate: '2026-11-28',
      endDate: '2026-12-27',
      initialBudget: 1500,
    });
    const summary = getBudgetSummary(cycle, [], '2026-11-28');

    expect(summary.cycleStatus).toBe('active');
    expect(summary.totalDays).toBe(30);
    expect(summary.remainingDays).toBe(30);
    expect(summary.effectiveTotalBudget).toBe(1500);
    expect(summary.totalRemainingBudget).toBe(1500);
    expect(summary.todayAllowance).toBe(50);
    expect(summary.todayExpense).toBe(0);
    expect(summary.todayRemaining).toBe(50);
    expect(summary.yesterdaySaving.status).toBe('first_day');
  });

  it('keeps today daily allowance stable when spending today, while reducing todayRemaining and totalRemainingBudget', () => {
    const cycle = createCycle(); // 30 days, 1500 => 50/day
    const txs: Transaction[] = [
      createTx({ date: '2026-11-28', amount: 18.5 }),
      createTx({ date: '2026-11-28', amount: 11.5 }),
    ];

    const summary = getBudgetSummary(cycle, txs, '2026-11-28');
    expect(summary.todayAllowance).toBe(50);
    expect(summary.todayExpense).toBe(30);
    expect(summary.todayRemaining).toBe(20);
    expect(summary.totalRemainingBudget).toBe(1470);
  });

  it('ignores transactions outside [startDate, endDate]', () => {
    const cycle = createCycle(); // 2026-11-28 ~ 2026-12-27
    const txs: Transaction[] = [
      createTx({ date: '2026-11-27', amount: 500, type: 'expense' }),
      createTx({ date: '2026-12-28', amount: 300, type: 'income' }),
      createTx({ date: '2026-11-28', amount: 20, type: 'expense' }),
    ];

    expect(getEffectiveTotalBudget(cycle, txs)).toBe(1500);
    expect(getTotalRemainingBudget(cycle, txs)).toBe(1480);
    expect(getDailyAllowance(cycle, txs, '2026-11-29')).toBe(
      roundMoney(1480 / 29),
    );
  });

  it('handles single-day cycle (startDate === endDate)', () => {
    const cycle = createCycle({
      startDate: '2026-12-01',
      endDate: '2026-12-01',
      initialBudget: 80,
    });
    const txs = [createTx({ date: '2026-12-01', amount: 35.5 })];
    const summary = getBudgetSummary(cycle, txs, '2026-12-01');

    expect(summary.totalDays).toBe(1);
    expect(summary.remainingDays).toBe(1);
    expect(summary.todayAllowance).toBe(80);
    expect(summary.todayRemaining).toBe(44.5);
    expect(summary.yesterdaySaving.status).toBe('first_day');
  });
});

describe('income boosts budget without altering yesterday saving', () => {
  it('increases today allowance & total remaining immediately when income is added today, leaving yesterday unchanged', () => {
    const cycle = createCycle({
      startDate: '2026-11-28',
      endDate: '2026-12-27',
      initialBudget: 1500, // 30 days -> day 1 allowance = 50
    });

    const baseTxs: Transaction[] = [
      createTx({ date: '2026-11-28', amount: 20, type: 'expense' }),
    ];

    // Before today's income (on 2026-11-29, remainingDays = 29):
    // yesterdayAllowance = 50, yesterdayExpense = 20 => saved = 30
    // todayAllowance = (1500 - 20) / 29 = 51.03
    const before = getBudgetSummary(cycle, baseTxs, '2026-11-29');
    expect(before.yesterdaySaving.status).toBe('saved');
    expect(before.yesterdaySaving.amount).toBe(30);
    expect(before.todayAllowance).toBe(51.03);
    expect(before.totalRemainingBudget).toBe(1480);

    // Add 290 income on 2026-11-29
    const withIncomeTxs: Transaction[] = [
      ...baseTxs,
      createTx({
        date: '2026-11-29',
        amount: 290,
        type: 'income',
        categoryId: 'cat_inc_parttime',
      }),
    ];

    const after = getBudgetSummary(cycle, withIncomeTxs, '2026-11-29');
    // Yesterday's saving MUST NOT change!
    expect(after.yesterdaySaving.status).toBe('saved');
    expect(after.yesterdaySaving.amount).toBe(30);
    expect(after.yesterdaySaving.yesterdayAllowance).toBe(50);

    // Today's allowance increases by 290 / 29 = +10 -> (1500 + 290 - 20) / 29 = 61.03
    expect(after.effectiveTotalBudget).toBe(1790);
    expect(after.totalRemainingBudget).toBe(1770);
    expect(after.todayAllowance).toBe(61.03);
    expect(after.todayRemaining).toBe(61.03);
  });

  it('includes income received on yesterday in yesterdayAllowance', () => {
    const cycle = createCycle({
      startDate: '2026-11-28',
      endDate: '2026-12-07', // 10 days
      initialBudget: 1000, // 100/day
    });
    const txs: Transaction[] = [
      createTx({ date: '2026-11-28', amount: 200, type: 'income' }), // boosts day 1 allowance to (1000+200)/10 = 120
      createTx({ date: '2026-11-28', amount: 50, type: 'expense' }),
    ];

    const yesterday = getYesterdaySaving(cycle, txs, '2026-11-29');
    expect(yesterday.yesterdayAllowance).toBe(120);
    expect(yesterday.yesterdayExpense).toBe(50);
    expect(yesterday.status).toBe('saved');
    expect(yesterday.amount).toBe(70);
  });
});

describe('yesterday saving, exact spend, overspend, and cycle boundaries', () => {
  const cycle = createCycle({
    startDate: '2026-11-28',
    endDate: '2026-12-07', // 10 days
    initialBudget: 1000, // 100/day
  });

  it('reports saved when yesterday spending is below allowance and recalculates today allowance', () => {
    const txs = [createTx({ date: '2026-11-28', amount: 40 })];
    const summary = getBudgetSummary(cycle, txs, '2026-11-29');

    expect(summary.yesterdaySaving.status).toBe('saved');
    expect(summary.yesterdaySaving.amount).toBe(60);
    // Remaining 960 / 9 days = 106.67
    expect(summary.todayAllowance).toBe(106.67);
  });

  it('reports exact when yesterday spending equals yesterday allowance', () => {
    const txs = [createTx({ date: '2026-11-28', amount: 100 })];
    const res = getYesterdaySaving(cycle, txs, '2026-11-29');

    expect(res.status).toBe('exact');
    expect(res.amount).toBe(0);
    expect(getDailyAllowance(cycle, txs, '2026-11-29')).toBe(100);
  });

  it('reports overspent when yesterday spending exceeds allowance and lowers today allowance', () => {
    const txs = [createTx({ date: '2026-11-28', amount: 145 })];
    const summary = getBudgetSummary(cycle, txs, '2026-11-29');

    expect(summary.yesterdaySaving.status).toBe('overspent');
    expect(summary.yesterdaySaving.amount).toBe(-45);
    // Remaining 855 / 9 days = 95
    expect(summary.todayAllowance).toBe(95);
  });

  it('handles total budget overspend (negative remaining & negative daily allowance)', () => {
    const txs = [createTx({ date: '2026-11-28', amount: 1090 })];
    const summary = getBudgetSummary(cycle, txs, '2026-11-29');

    expect(summary.totalRemainingBudget).toBe(-90);
    expect(summary.todayAllowance).toBe(-10);
    expect(summary.yesterdaySaving.status).toBe('overspent');
    expect(summary.yesterdaySaving.amount).toBe(-990);
  });

  it('handles cycle ended (today > endDate)', () => {
    const txs = [createTx({ date: '2026-12-07', amount: 250 })];
    const summary = getBudgetSummary(cycle, txs, '2026-12-08');

    expect(summary.cycleStatus).toBe('ended');
    expect(summary.remainingDays).toBe(0);
    expect(summary.todayAllowance).toBe(0);
    expect(summary.totalRemainingBudget).toBe(750);
    expect(summary.yesterdaySaving.status).toBe('cycle_ended');
    expect(getDailyAllowance(cycle, txs, '2026-12-08')).toBe(0);
  });

  it('handles cycle upcoming (today < startDate)', () => {
    const summary = getBudgetSummary(cycle, [], '2026-11-25');

    expect(summary.cycleStatus).toBe('upcoming');
    expect(summary.remainingDays).toBe(10);
    expect(summary.todayAllowance).toBe(100);
    expect(summary.yesterdaySaving.status).toBe('cycle_upcoming');
    expect(getDailyAllowance(cycle, [], '2026-11-25')).toBe(0);
  });
});

describe('floating-point precision across multiple fractional transactions', () => {
  it('avoids cumulative rounding errors across 0.1 + 0.2 and repeating decimals', () => {
    const cycle = createCycle({
      startDate: '2026-11-01',
      endDate: '2026-11-03', // 3 days
      initialBudget: 100, // 33.33/day
    });
    const txs: Transaction[] = [
      createTx({ date: '2026-11-01', amount: 0.1 }),
      createTx({ date: '2026-11-01', amount: 0.2 }),
      createTx({ date: '2026-11-01', amount: 19.7 }), // total 20.00
      createTx({ date: '2026-11-02', amount: 33.33 }),
      createTx({ date: '2026-11-02', amount: 0.01, type: 'income' }),
    ];

    const day2 = getBudgetSummary(cycle, txs, '2026-11-02');
    // Day 1 allowance = 33.33, Day 1 expense = 20.00 -> saved = 13.33
    expect(day2.yesterdaySaving.amount).toBe(13.33);
    // Day 2 available = 100 + 0.01 - 20 = 80.01 over 2 days = 40.005 -> 40.01
    expect(day2.todayAllowance).toBe(40.01);
    expect(day2.todayExpense).toBe(33.33);
    expect(day2.todayRemaining).toBe(6.68);
    expect(day2.totalRemainingBudget).toBe(46.68);
  });
});

describe('week streak and 7-day bar chart', () => {
  it('computes Monday-to-Sunday streak statuses accurately', () => {
    // 2026-11-29 is Sunday. Mon=11-23, Tue=11-24, Wed=11-25, Thu=11-26, Fri=11-27, Sat=11-28, Sun=11-29
    const cycle = createCycle({
      startDate: '2026-11-26', // Thursday
      endDate: '2026-12-05', // 10 days, 1000 => 100/day
      initialBudget: 1000,
    });
    const txs: Transaction[] = [
      createTx({ date: '2026-11-26', amount: 60 }), // Thu: allowance 100, spent 60 => passed
      createTx({ date: '2026-11-27', amount: 150 }), // Fri: allowance (940/9=104.44), spent 150 => overspent
      createTx({ date: '2026-11-28', amount: 80 }), // Sat: allowance (790/8=98.75), spent 80 => passed
    ];

    // Check on Saturday 2026-11-28 (so Sunday 11-29 is future)
    const streak = getWeekStreak(cycle, txs, '2026-11-28');
    expect(streak).toHaveLength(7);
    expect(streak.map((d) => d.weekdayLabel)).toEqual([
      '一',
      '二',
      '三',
      '四',
      '五',
      '六',
      '日',
    ]);
    expect(streak[0].status).toBe('outside'); // Mon 11-23
    expect(streak[2].status).toBe('outside'); // Wed 11-25
    expect(streak[3].status).toBe('passed'); // Thu 11-26
    expect(streak[4].status).toBe('overspent'); // Fri 11-27
    expect(streak[5].status).toBe('passed'); // Sat 11-28 (today)
    expect(streak[5].isToday).toBe(true);
    expect(streak[6].status).toBe('future'); // Sun 11-29
  });

  it('returns 7 recent days spending ending today', () => {
    const cycle = createCycle({
      startDate: '2026-11-25',
      endDate: '2026-12-24',
      initialBudget: 1500,
    });
    const txs = [
      createTx({ date: '2026-11-27', amount: 25 }),
      createTx({ date: '2026-11-29', amount: 42.5 }),
    ];

    const bars = getRecent7DaysSpending(cycle, txs, '2026-11-29');
    expect(bars).toHaveLength(7);
    expect(bars[0].date).toBe('2026-11-23');
    expect(bars[0].inCycle).toBe(false);
    expect(bars[4].date).toBe('2026-11-27');
    expect(bars[4].expense).toBe(25);
    expect(bars[6].date).toBe('2026-11-29');
    expect(bars[6].expense).toBe(42.5);
    expect(bars[6].isToday).toBe(true);
  });
});

describe('natural month summary for simple mode (getMonthSummary)', () => {
  it('computes current month daily average by distinct expense days (multi-day spending)', () => {
    const txs: Transaction[] = [
      createTx({ date: '2026-11-01', amount: 100, type: 'expense' }),
      createTx({ date: '2026-11-05', amount: 50.1, type: 'expense' }),
      createTx({ date: '2026-11-09', amount: 49.9, type: 'expense' }),
      createTx({ date: '2026-11-10', amount: 100, type: 'expense' }),
      createTx({ date: '2026-11-10', amount: 500, type: 'income' }),
      // Transaction from another month should not affect 2026-11 totals
      createTx({ date: '2026-10-31', amount: 999, type: 'expense' }),
    ];

    const summary = getMonthSummary(txs, '2026-11', '2026-11-10');
    expect(summary.yearMonth).toBe('2026-11');
    expect(summary.monthExpense).toBe(300);
    expect(summary.monthIncome).toBe(500);
    expect(summary.monthNet).toBe(200);
    expect(summary.monthTxCount).toBe(5);
    // 4 distinct expense days (11-01, 11-05, 11-09, 11-10) -> 300 / 4 = 75
    expect(summary.monthDailyAverage).toBe(75);
    expect(summary.todayExpense).toBe(100);
    expect(summary.yesterdayExpense).toBe(49.9);
    expect(summary.last7DaysBars).toHaveLength(7);
    expect(summary.last7DaysBars[0].date).toBe('2026-11-04');
    expect(summary.last7DaysBars[1].expense).toBe(50.1); // 11-05
    expect(summary.last7DaysBars[5].expense).toBe(49.9); // 11-09
    expect(summary.last7DaysBars[6].date).toBe('2026-11-10');
    expect(summary.last7DaysBars[6].expense).toBe(100);
    expect(summary.last7DaysBars[6].isToday).toBe(true);
    expect(summary.last7DaysBars.every((b) => b.inCycle)).toBe(true);
  });

  it('computes single-day spending and deduplicates multiple expenses on the same day', () => {
    // Single-day spending with multiple transactions on the same day
    const sameDayTxs: Transaction[] = [
      createTx({ date: '2026-11-08', amount: 18.5, type: 'expense' }),
      createTx({ date: '2026-11-08', amount: 31.5, type: 'expense' }),
      createTx({ date: '2026-11-08', amount: 25, type: 'expense' }),
      // Income on another day must NOT count as an expense day
      createTx({ date: '2026-11-02', amount: 800, type: 'income' }),
    ];
    const singleDay = getMonthSummary(sameDayTxs, '2026-11', '2026-11-20');
    expect(singleDay.monthExpense).toBe(75);
    expect(singleDay.monthIncome).toBe(800);
    expect(singleDay.monthTxCount).toBe(4);
    // Only 1 distinct expense day (11-08) -> 75 / 1 = 75
    expect(singleDay.monthDailyAverage).toBe(75);

    // Multi-day with duplicate dates (3 distinct days across 5 expense entries)
    const multiDupTxs: Transaction[] = [
      createTx({ date: '2026-11-01', amount: 20, type: 'expense' }),
      createTx({ date: '2026-11-01', amount: 30, type: 'expense' }),
      createTx({ date: '2026-11-05', amount: 25, type: 'expense' }),
      createTx({ date: '2026-11-05', amount: 15, type: 'expense' }),
      createTx({ date: '2026-11-12', amount: 10, type: 'expense' }),
    ];
    const multiDup = getMonthSummary(multiDupTxs, '2026-11', '2026-11-30');
    expect(multiDup.monthExpense).toBe(100);
    // 3 distinct expense days -> 100 / 3 = 33.33
    expect(multiDup.monthDailyAverage).toBe(33.33);
  });

  it('computes historical month daily average using distinct expense days (consistent with DailyExpenseChart)', () => {
    // Leap year February 2028 (29 calendar days, 2 distinct expense days)
    const leapTxs: Transaction[] = [
      createTx({ date: '2028-02-01', amount: 145, type: 'expense' }),
      createTx({ date: '2028-02-29', amount: 145, type: 'expense' }),
      createTx({ date: '2028-02-15', amount: 100, type: 'income' }),
    ];
    const leapFeb = getMonthSummary(leapTxs, '2028-02', '2028-03-10');
    expect(getDaysInMonth('2028-02')).toBe(29);
    expect(leapFeb.monthExpense).toBe(290);
    expect(leapFeb.monthIncome).toBe(100);
    expect(leapFeb.monthNet).toBe(-190);
    expect(leapFeb.monthTxCount).toBe(3);
    // 2 distinct expense days -> 290 / 2 = 145
    expect(leapFeb.monthDailyAverage).toBe(145);

    // Historical month with single-day expense
    const nonLeapTxs: Transaction[] = [
      createTx({ date: '2026-02-14', amount: 280, type: 'expense' }),
    ];
    const nonLeapFeb = getMonthSummary(nonLeapTxs, '2026-02', '2026-11-30');
    expect(getDaysInMonth('2026-02')).toBe(28);
    // 1 distinct expense day -> 280 / 1 = 280
    expect(nonLeapFeb.monthDailyAverage).toBe(280);

    // Historical month with 3 expense days (including same-day duplicates)
    const octTxs: Transaction[] = [
      createTx({ date: '2026-10-03', amount: 60, type: 'expense' }),
      createTx({ date: '2026-10-03', amount: 40, type: 'expense' }),
      createTx({ date: '2026-10-12', amount: 120, type: 'expense' }),
      createTx({ date: '2026-10-25', amount: 90, type: 'expense' }),
    ];
    const oct = getMonthSummary(octTxs, '2026-10', '2026-11-30');
    expect(getDaysInMonth('2026-10')).toBe(31);
    // 3 distinct expense days -> 310 / 3 = 103.33
    expect(oct.monthDailyAverage).toBe(103.33);
  });

  it('handles cross-month boundary on day 1 for yesterdayExpense, last7DaysBars, and deduplicated day-1 expenses', () => {
    const txs: Transaction[] = [
      createTx({ date: '2026-11-26', amount: 15, type: 'expense' }),
      createTx({ date: '2026-11-30', amount: 42.5, type: 'expense' }),
      createTx({ date: '2026-12-01', amount: 18.2, type: 'expense' }),
      createTx({ date: '2026-12-01', amount: 0.1, type: 'expense' }),
    ];

    const summary = getMonthSummary(txs, '2026-12', '2026-12-01');
    expect(summary.monthExpense).toBe(18.3);
    expect(summary.monthTxCount).toBe(2);
    // 2 expenses on the same day -> 1 distinct expense day -> 18.3 / 1 = 18.3
    expect(summary.monthDailyAverage).toBe(18.3);
    expect(summary.todayExpense).toBe(18.3);
    // Yesterday is 2026-11-30 across month boundary
    expect(summary.yesterdayExpense).toBe(42.5);
    // 7-day bars span 2026-11-25 .. 2026-12-01 without cycle/month cutoff
    expect(summary.last7DaysBars.map((b) => b.date)).toEqual([
      '2026-11-25',
      '2026-11-26',
      '2026-11-27',
      '2026-11-28',
      '2026-11-29',
      '2026-11-30',
      '2026-12-01',
    ]);
    expect(summary.last7DaysBars[1].expense).toBe(15);
    expect(summary.last7DaysBars[5].expense).toBe(42.5);
    expect(summary.last7DaysBars[6].expense).toBe(18.3);
  });

  it('returns 0 monthDailyAverage when month has no expenses (empty or income-only)', () => {
    const emptySummary = getMonthSummary([], '2026-11', '2026-11-15');
    expect(emptySummary.monthExpense).toBe(0);
    expect(emptySummary.monthIncome).toBe(0);
    expect(emptySummary.monthNet).toBe(0);
    expect(emptySummary.monthTxCount).toBe(0);
    expect(emptySummary.monthDailyAverage).toBe(0);
    expect(emptySummary.todayExpense).toBe(0);
    expect(emptySummary.yesterdayExpense).toBe(0);
    expect(emptySummary.last7DaysBars).toHaveLength(7);
    expect(emptySummary.last7DaysBars.every((b) => b.expense === 0)).toBe(true);

    // Month with only income and zero expenses
    const incomeOnlyTxs: Transaction[] = [
      createTx({ date: '2026-11-05', amount: 1200, type: 'income' }),
      createTx({ date: '2026-11-10', amount: 300, type: 'income' }),
    ];
    const incomeOnlySummary = getMonthSummary(
      incomeOnlyTxs,
      '2026-11',
      '2026-11-15',
    );
    expect(incomeOnlySummary.monthExpense).toBe(0);
    expect(incomeOnlySummary.monthIncome).toBe(1500);
    expect(incomeOnlySummary.monthNet).toBe(1500);
    expect(incomeOnlySummary.monthTxCount).toBe(2);
    expect(incomeOnlySummary.monthDailyAverage).toBe(0);
  });

  it('shifts months across year boundaries and formats labels accurately', () => {
    expect(addMonths('2026-01', -1)).toBe('2025-12');
    expect(addMonths('2026-12', 1)).toBe('2027-01');
    expect(formatYearMonthLabel('2026-11')).toBe('2026年11月');
    expect(formatYearMonthLabel('2026-03')).toBe('2026年3月');
  });
});

describe('V1 backup compatibility with optional mode field', () => {
  it('accepts legacy V1 backup without mode field and preserves valid mode when present', () => {
    const legacyV1 = {
      schemaVersion: 1,
      exportedAt: '2026-11-01T00:00:00.000Z',
      activeCycleId: 'cycle_1',
      cycles: [createCycle()],
      categories: [],
      transactions: [createTx({ date: '2026-11-28', amount: 25 })],
    };

    const legacyResult = validateBackupData(legacyV1);
    expect(legacyResult.ok).toBe(true);
    if (legacyResult.ok) {
      expect(legacyResult.data.mode).toBeUndefined();
      expect(legacyResult.data.cycles).toHaveLength(1);
    }

    const simpleBackup = { ...legacyV1, mode: 'simple' as const };
    const simpleResult = validateBackupData(simpleBackup);
    expect(simpleResult.ok).toBe(true);
    if (simpleResult.ok) {
      expect(simpleResult.data.mode).toBe('simple');
    }

    const invalidModeResult = validateBackupData({ ...legacyV1, mode: 'unknown' });
    expect(invalidModeResult.ok).toBe(false);
  });
});
