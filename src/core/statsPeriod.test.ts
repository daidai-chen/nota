import { describe, expect, it } from 'vitest';
import type { Transaction } from '../types/ledger';
import { roundMoney } from './budget';
import {
  STATS_VIEW_STATE_STORAGE_KEY,
  buildNaturalWeekBuckets,
  computeDailyAverageExpense,
  computeExpenseComparison,
  computeProjectedPeriodExpense,
  formatCustomRangeLabel,
  formatDaySwitcherLabel,
  formatWeekSwitcherLabel,
  getAvailableDimensions,
  getDefaultDimension,
  getPreviousPeriodRange,
  getTransactionsInRange,
  getWeekEndSunday,
  getWeekStartMonday,
  listYearMonthsInRange,
  loadStatsViewState,
  normalizeDimension,
  resolveExpenseChartGranularity,
  saveStatsViewState,
  shouldUseMonthlyChart,
  summarizeTransactions,
} from './statsPeriod';

function makeTx(
  id: string,
  date: string,
  amount: number,
  type: 'expense' | 'income' = 'expense',
): Transaction {
  return {
    id,
    type,
    amount,
    categoryId: 'cat_exp_food',
    note: '',
    date,
    createdAt: 1_700_000_000_000,
  };
}

describe('statsPeriod', () => {
  it('defaults to month and shows cycle dimension only when cycles/custom-cycle budgets exist', () => {
    expect(getAvailableDimensions(false)).toEqual([
      'day',
      'week',
      'month',
      'year',
      'custom',
    ]);
    expect(getAvailableDimensions(true)).toEqual([
      'day',
      'week',
      'month',
      'year',
      'cycle',
      'custom',
    ]);
    expect(getDefaultDimension()).toBe('month');
    expect(normalizeDimension('cycle', false)).toBe('month');
    expect(normalizeDimension('week', false)).toBe('week');
    expect(normalizeDimension('cycle', true)).toBe('cycle');
  });

  it('computes natural Monday-Sunday week bounds accurately across month/year edges', () => {
    // 2026-12-02 is Wednesday
    expect(getWeekStartMonday('2026-12-02')).toBe('2026-11-30');
    expect(getWeekEndSunday('2026-11-30')).toBe('2026-12-06');
    // 2026-12-06 is Sunday -> Monday is still 2026-11-30
    expect(getWeekStartMonday('2026-12-06')).toBe('2026-11-30');
    // 2026-01-01 is Thursday -> Monday is 2025-12-29
    expect(getWeekStartMonday('2026-01-01')).toBe('2025-12-29');
    expect(getWeekEndSunday('2025-12-29')).toBe('2026-01-04');
  });

  it('formats day, week, and custom range labels including cross-year cases', () => {
    expect(formatDaySwitcherLabel('2026-12-02', '2026-12-02')).toBe('12月2日');
    expect(formatDaySwitcherLabel('2025-12-31', '2026-12-02')).toBe(
      '2025.12.31',
    );
    expect(formatWeekSwitcherLabel('2026-11-30', '2026-12-06')).toBe(
      '11.30 - 12.6',
    );
    expect(
      formatCustomRangeLabel('2026-11-01', '2026-12-02', '2026-12-02'),
    ).toBe('11.1 - 12.2');
    expect(
      formatCustomRangeLabel('2025-11-15', '2026-01-10', '2026-12-02'),
    ).toBe('2025.11.15 - 2026.1.10');
    expect(
      formatCustomRangeLabel('2025-05-01', '2025-06-01', '2026-12-02'),
    ).toBe('2025.5.1 - 6.1');
  });

  it('filters transactions in range and computes summary totals cleanly', () => {
    const txs = [
      makeTx('1', '2026-11-30', 50, 'expense'),
      makeTx('2', '2026-12-02', 35.5, 'expense'),
      makeTx('3', '2026-12-02', 200, 'income'),
      makeTx('4', '2026-12-07', 99, 'expense'),
    ];

    const scoped = getTransactionsInRange(txs, '2026-11-30', '2026-12-06');
    expect(scoped.map((t) => t.id)).toEqual(['1', '2', '3']);

    const summary = summarizeTransactions(scoped);
    expect(summary).toEqual({
      totalExpense: 85.5,
      totalIncome: 200,
      netBalance: 114.5,
    });
  });

  it('switches to monthly chart aggregation when > 62 days or explicitly monthly', () => {
    // 62 days (inclusive): 2026-10-02 .. 2026-12-02 -> daily
    expect(shouldUseMonthlyChart('2026-10-02', '2026-12-02', 'auto')).toBe(
      false,
    );
    // 63 days (inclusive): 2026-10-01 .. 2026-12-02 -> monthly
    expect(shouldUseMonthlyChart('2026-10-01', '2026-12-02', 'auto')).toBe(
      true,
    );
    // Full year -> monthly
    expect(shouldUseMonthlyChart('2026-01-01', '2026-12-31', 'auto')).toBe(
      true,
    );
    expect(listYearMonthsInRange('2026-01-01', '2026-12-31')).toHaveLength(12);
    expect(listYearMonthsInRange('2025-11-15', '2026-02-03')).toEqual([
      '2025-11',
      '2025-12',
      '2026-01',
      '2026-02',
    ]);
  });

  it('persists and restores stats view state across sessions with cycle fallback when no cycles exist', () => {
    const map = new Map<string, string>();
    const memoryStorage = {
      getItem: (key: string) => map.get(key) ?? null,
      setItem: (key: string, value: string) => {
        map.set(key, value);
      },
    };

    const customState = {
      dimension: 'custom' as const,
      selectedCycleId: 'cyc_1',
      selectedDate: '2026-11-20',
      selectedWeekStart: '2026-11-16',
      selectedYearMonth: '2026-10',
      selectedYear: 2025,
      customStartDate: '2026-09-01',
      customEndDate: '2026-11-30',
    };

    saveStatsViewState(customState, memoryStorage);
    expect(map.has(STATS_VIEW_STATE_STORAGE_KEY)).toBe(true);

    // Restores exact custom state regardless of cycle availability
    expect(
      loadStatsViewState('2026-12-02', 'cyc_2', true, memoryStorage),
    ).toEqual(customState);

    expect(
      loadStatsViewState('2026-12-02', 'cyc_2', false, memoryStorage),
    ).toEqual(customState);

    // If saved state was 'cycle' and no cycles exist, falls back to 'month'
    saveStatsViewState(
      { ...customState, dimension: 'cycle' },
      memoryStorage,
    );
    const restoredNoCycles = loadStatsViewState(
      '2026-12-02',
      'cyc_2',
      false,
      memoryStorage,
    );
    expect(restoredNoCycles.dimension).toBe('month');
    expect(restoredNoCycles.selectedYearMonth).toBe('2026-10');

    // If cycles exist, preserves 'cycle'
    const restoredWithCycles = loadStatsViewState(
      '2026-12-02',
      'cyc_2',
      true,
      memoryStorage,
    );
    expect(restoredWithCycles.dimension).toBe('cycle');
  });

  it('resolves previous period ranges cleanly across day, week, month, year, cycle, and custom dimensions', () => {
    // Day across year boundary
    expect(
      getPreviousPeriodRange({
        dimension: 'day',
        selectedDate: '2026-01-01',
        selectedWeekStart: '2025-12-29',
        selectedYearMonth: '2026-01',
        selectedYear: 2026,
      }),
    ).toEqual({
      startDate: '2025-12-31',
      endDate: '2025-12-31',
      label: '昨日',
    });

    // Week
    expect(
      getPreviousPeriodRange({
        dimension: 'week',
        selectedDate: '2026-12-02',
        selectedWeekStart: '2026-11-30',
        selectedYearMonth: '2026-12',
        selectedYear: 2026,
      }),
    ).toEqual({
      startDate: '2026-11-23',
      endDate: '2026-11-29',
      label: '上周',
    });

    // Month across leap-year February (2024-03 -> 2024-02-29) and January -> December
    expect(
      getPreviousPeriodRange({
        dimension: 'month',
        selectedDate: '2024-03-10',
        selectedWeekStart: '2024-03-04',
        selectedYearMonth: '2024-03',
        selectedYear: 2024,
      }),
    ).toEqual({
      startDate: '2024-02-01',
      endDate: '2024-02-29',
      label: '上月',
    });
    expect(
      getPreviousPeriodRange({
        dimension: 'month',
        selectedDate: '2026-01-15',
        selectedWeekStart: '2026-01-12',
        selectedYearMonth: '2026-01',
        selectedYear: 2026,
      }),
    ).toEqual({
      startDate: '2025-12-01',
      endDate: '2025-12-31',
      label: '上月',
    });

    // Year
    expect(
      getPreviousPeriodRange({
        dimension: 'year',
        selectedDate: '2026-12-02',
        selectedWeekStart: '2026-11-30',
        selectedYearMonth: '2026-12',
        selectedYear: 2026,
      }),
    ).toEqual({
      startDate: '2025-01-01',
      endDate: '2025-12-31',
      label: '去年',
    });

    // Cycle & custom always return null (no fixed previous period)
    expect(
      getPreviousPeriodRange({
        dimension: 'cycle',
        selectedDate: '2026-12-02',
        selectedWeekStart: '2026-11-30',
        selectedYearMonth: '2026-12',
        selectedYear: 2026,
      }),
    ).toBeNull();
    expect(
      getPreviousPeriodRange({
        dimension: 'custom',
        selectedDate: '2026-12-02',
        selectedWeekStart: '2026-11-30',
        selectedYearMonth: '2026-12',
        selectedYear: 2026,
      }),
    ).toBeNull();
  });

  it('computes period-over-period expense comparison using exact amount deltas across zero, flat, increase, decrease, and dimension boundaries', () => {
    // Hidden for custom/cycle dimensions, null previous, or both periods zero
    expect(computeExpenseComparison('custom', 500, 400)).toBeNull();
    expect(computeExpenseComparison('cycle', 500, 400)).toBeNull();
    expect(computeExpenseComparison('cycle', 500, null)).toBeNull();
    expect(computeExpenseComparison('month', 500, null)).toBeNull();
    expect(computeExpenseComparison('month', 0, 0)).toBeNull();

    // Increase -> "较{上期标签} +¥{差额}" (including previous = 0 and fractional deltas)
    expect(computeExpenseComparison('week', 253, 100)).toEqual({
      direction: 'up',
      kind: 'amount',
      currentExpense: 253,
      previousExpense: 100,
      deltaAmount: 153,
      text: '较上周 +¥153',
    });
    expect(computeExpenseComparison('month', 185.5, 100)).toEqual({
      direction: 'up',
      kind: 'amount',
      currentExpense: 185.5,
      previousExpense: 100,
      deltaAmount: 85.5,
      text: '较上月 +¥85.50',
    });
    expect(computeExpenseComparison('month', 128.5, 0)?.text).toBe(
      '较上月 +¥128.50',
    );
    expect(computeExpenseComparison('month', 2500.5, 1000)?.text).toBe(
      '较上月 +¥1,500.50',
    );
    expect(computeExpenseComparison('day', 40, 0)?.text).toBe('较昨日 +¥40');
    expect(computeExpenseComparison('week', 1000.4, 1000)?.text).toBe(
      '较上周 +¥0.40',
    );

    // Decrease -> "较{上期标签} -¥{差额}" (including current = 0, previous > 0)
    expect(computeExpenseComparison('week', 58, 100)).toEqual({
      direction: 'down',
      kind: 'amount',
      currentExpense: 58,
      previousExpense: 100,
      deltaAmount: -42,
      text: '较上周 -¥42',
    });
    expect(computeExpenseComparison('month', 880, 1000)?.text).toBe(
      '较上月 -¥120',
    );
    expect(computeExpenseComparison('day', 12.5, 30)?.text).toBe(
      '较昨日 -¥17.50',
    );
    expect(computeExpenseComparison('year', 0, 500)?.text).toBe('较去年 -¥500');

    // Exact flat (> 0) -> "与{上期标签}持平"
    expect(computeExpenseComparison('month', 1000, 1000)).toEqual({
      direction: 'flat',
      kind: 'flat',
      currentExpense: 1000,
      previousExpense: 1000,
      deltaAmount: 0,
      text: '与上月持平',
    });
    expect(computeExpenseComparison('week', 300, 300)?.text).toBe('与上周持平');
    expect(computeExpenseComparison('day', 50, 50)?.text).toBe('与昨日持平');
    expect(computeExpenseComparison('year', 12000, 12000)?.text).toBe(
      '与去年持平',
    );
  });

  it('computes daily average expense across distinct days with actual spending', () => {
    expect(computeDailyAverageExpense([])).toBe(0);
    expect(
      computeDailyAverageExpense([makeTx('i1', '2026-12-01', 500, 'income')]),
    ).toBe(0);

    // Two expenses on Dec 1 (30 + 20 = 50), one on Dec 3 (100), income ignored -> 150 / 2 = 75
    const txs = [
      makeTx('e1', '2026-12-01', 30, 'expense'),
      makeTx('e2', '2026-12-01', 20, 'expense'),
      makeTx('e3', '2026-12-03', 100, 'expense'),
      makeTx('i1', '2026-12-02', 800, 'income'),
    ];
    expect(computeDailyAverageExpense(txs)).toBe(75);
  });

  it('resolves 4-tier chart granularity (<=14d day, 15..62d week, >62d month) with explicit overrides', () => {
    expect(resolveExpenseChartGranularity('2026-12-01', '2026-12-01')).toBe(
      'day',
    );
    expect(resolveExpenseChartGranularity('2026-12-01', '2026-12-07')).toBe(
      'day',
    );
    expect(resolveExpenseChartGranularity('2026-12-01', '2026-12-14')).toBe(
      'day',
    );
    expect(resolveExpenseChartGranularity('2026-12-01', '2026-12-15')).toBe(
      'week',
    );
    expect(resolveExpenseChartGranularity('2026-12-01', '2026-12-31')).toBe(
      'week',
    );
    expect(resolveExpenseChartGranularity('2026-10-02', '2026-12-02')).toBe(
      'week',
    );
    expect(resolveExpenseChartGranularity('2026-10-01', '2026-12-02')).toBe(
      'month',
    );
    expect(
      resolveExpenseChartGranularity('2026-12-01', '2026-12-31', 'day'),
    ).toBe('day');
    expect(
      resolveExpenseChartGranularity('2026-12-01', '2026-12-07', 'week'),
    ).toBe('week');
    expect(
      resolveExpenseChartGranularity('2026-12-01', '2026-12-31', 'month'),
    ).toBe('month');
  });

  it('buckets natural weeks accurately when the 1st is Monday (4-5 weeks), Sunday (6 weeks, 1-day first week), and leap Feb (29 days)', () => {
    // 2021-02-01 is Monday, non-leap 28 days -> exact 4 weeks
    const feb2021 = buildNaturalWeekBuckets('2021-02-01', '2021-02-28', []);
    expect(feb2021.map((b) => b.tickLabel)).toEqual([
      '1-7',
      '8-14',
      '15-21',
      '22-28',
    ]);

    // 2026-06-01 is Monday, 30 days -> 5 weeks
    const jun2026 = buildNaturalWeekBuckets('2026-06-01', '2026-06-30', []);
    expect(jun2026.map((b) => b.tickLabel)).toEqual([
      '1-7',
      '8-14',
      '15-21',
      '22-28',
      '29-30',
    ]);

    // 2026-03-01 is Sunday, 31 days -> 6 weeks, first week is single day '1'
    const mar2026 = buildNaturalWeekBuckets('2026-03-01', '2026-03-31', []);
    expect(mar2026).toHaveLength(6);
    expect(mar2026.map((b) => b.tickLabel)).toEqual([
      '1',
      '2-8',
      '9-15',
      '16-22',
      '23-29',
      '30-31',
    ]);
    expect(mar2026[0].startDate).toBe('2026-03-01');
    expect(mar2026[0].endDate).toBe('2026-03-01');
    expect(mar2026[0].label).toBe('3月1日');

    // Leap year February 2024 (29 days, starts Thursday) -> 5 weeks ending 26-29
    const feb2024 = buildNaturalWeekBuckets('2024-02-01', '2024-02-29', []);
    expect(feb2024.map((b) => b.tickLabel)).toEqual([
      '1-4',
      '5-11',
      '12-18',
      '19-25',
      '26-29',
    ]);
    expect(feb2024[feb2024.length - 1].endDate).toBe('2024-02-29');
  });

  it('handles cross-month and cross-year natural week bucketing and preserves exact total expense sum', () => {
    // Cross-month custom range: 2025-11-28 (Fri) .. 2025-12-14 (Sun)
    const txs: Transaction[] = [
      makeTx('out_before', '2025-11-27', 999, 'expense'),
      makeTx('w1_a', '2025-11-28', 12.34, 'expense'),
      makeTx('w1_b', '2025-11-29', 27.66, 'expense'), // 40.00
      makeTx('w2_a', '2025-11-30', 50, 'expense'), // Sun -> still in W1 (Nov 24-30)!
      makeTx('w3_a', '2025-12-01', 88.5, 'expense'), // Mon -> W2 (Dec 1-7)
      makeTx('w3_inc', '2025-12-05', 500, 'income'), // ignored
      makeTx('w4_a', '2025-12-14', 19.99, 'expense'), // Sun -> W3 (Dec 8-14)
      makeTx('out_after', '2025-12-15', 888, 'expense'),
    ];

    const buckets = buildNaturalWeekBuckets('2025-11-28', '2025-12-14', txs);
    expect(buckets.map((b) => b.tickLabel)).toEqual([
      '11.28-30',
      '12.1-7',
      '12.8-14',
    ]);
    expect(buckets.map((b) => b.amount)).toEqual([90, 88.5, 19.99]);

    const incomeBuckets = buildNaturalWeekBuckets(
      '2025-11-28',
      '2025-12-14',
      txs,
      null,
      'income',
    );
    expect(incomeBuckets.map((b) => b.amount)).toEqual([0, 500, 0]);

    const scopedTotal = summarizeTransactions(
      getTransactionsInRange(txs, '2025-11-28', '2025-12-14'),
    ).totalExpense;
    const bucketSum = roundMoney(buckets.reduce((sum, b) => sum + b.amount, 0));
    expect(bucketSum).toBe(scopedTotal);

    // Cross-month inside a single week + cross-year range: 2025-12-26 (Fri) .. 2026-01-12 (Mon)
    const crossYear = buildNaturalWeekBuckets(
      '2025-12-26',
      '2026-01-12',
      [
        makeTx('cy1', '2025-12-31', 120.1, 'expense'),
        makeTx('cy2', '2026-01-01', 79.9, 'expense'),
        makeTx('cy3', '2026-01-12', 35, 'expense'),
      ],
    );
    expect(crossYear.map((b) => b.tickLabel)).toEqual([
      '12.26-28',
      '12.29-1.4',
      '1.5-11',
      '1.12',
    ]);
    expect(crossYear[1].label).toBe('2025.12.29 - 2026.1.4');
    expect(crossYear.map((b) => b.amount)).toEqual([0, 200, 0, 35]);
    expect(roundMoney(crossYear.reduce((s, b) => s + b.amount, 0))).toBe(235);
  });

  it('computes projected period expense across day-1, mid-period, last-day, ended, future, and zero-spend boundaries', () => {
    // Day 1 of 31-day month (elapsed = 1): 80 * 31 = 2480
    expect(
      computeProjectedPeriodExpense('2026-12-01', '2026-12-31', '2026-12-01', 80),
    ).toBe(2480);
    // Day 1 of 7-day week (elapsed = 1): 50 * 7 = 350
    expect(
      computeProjectedPeriodExpense('2026-12-07', '2026-12-13', '2026-12-07', 50),
    ).toBe(350);
    // Mid-month (Dec 11, elapsed = 11 of 31 days): 1100 / 11 * 31 = 3100
    expect(
      computeProjectedPeriodExpense('2026-12-01', '2026-12-31', '2026-12-11', 1100),
    ).toBe(3100);
    // Mid-week (Wed = day 3 of 7): 150 / 3 * 7 = 350
    expect(
      computeProjectedPeriodExpense('2026-12-07', '2026-12-13', '2026-12-09', 150),
    ).toBe(350);
    // Completed historical period (today > endDate) -> null
    expect(
      computeProjectedPeriodExpense('2026-11-01', '2026-11-30', '2026-12-11', 1100),
    ).toBeNull();
    // Future period (today < startDate) -> null
    expect(
      computeProjectedPeriodExpense('2027-01-01', '2027-01-31', '2026-12-11', 200),
    ).toBeNull();
    // On last day of range (today === endDate) -> null
    expect(
      computeProjectedPeriodExpense('2026-12-01', '2026-12-31', '2026-12-31', 1100),
    ).toBeNull();
    // Single-day range -> null
    expect(
      computeProjectedPeriodExpense('2026-12-11', '2026-12-11', '2026-12-11', 100),
    ).toBeNull();
    // Zero spend -> null
    expect(
      computeProjectedPeriodExpense('2026-12-01', '2026-12-31', '2026-12-11', 0),
    ).toBeNull();
  });
});
