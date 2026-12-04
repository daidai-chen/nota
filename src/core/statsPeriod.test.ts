import { describe, expect, it } from 'vitest';
import type { Transaction } from '../types/ledger';
import {
  STATS_VIEW_STATE_STORAGE_KEY,
  formatCustomRangeLabel,
  formatDaySwitcherLabel,
  formatWeekSwitcherLabel,
  getAvailableDimensions,
  getDefaultDimension,
  getTransactionsInRange,
  getWeekEndSunday,
  getWeekStartMonday,
  listYearMonthsInRange,
  loadStatsViewState,
  normalizeDimension,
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
});
