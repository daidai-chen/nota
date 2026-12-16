import { describe, expect, it } from 'vitest';
import type { BudgetRule, Transaction } from '../types/ledger';
import {
  backfillTotalBudgetIncomeBaseline,
  validateBackupData,
} from '../services/storage';
import {
  computeFillAllAmount,
  formatIncomeAllocationToast,
  getPendingPeriodIncomes,
  validateIncomeAllocation,
} from './incomeAllocation';

const makeTotalRule = (overrides?: Partial<BudgetRule>): BudgetRule => ({
  id: 'budget_total_1',
  categoryId: null,
  period: 'monthly',
  amount: 2000,
  startDay: 1,
  rollover: false,
  incomeBaselineAt: 1_700_000_000_000,
  createdAt: 1_700_000_000_000,
  ...overrides,
});

const makeTx = (
  overrides: Partial<Transaction> & Pick<Transaction, 'amount' | 'date'>,
): Transaction => ({
  id: `tx_${Math.random().toString(36).slice(2, 8)}`,
  type: 'income',
  categoryId: 'cat_inc_allowance',
  note: '',
  createdAt: 1_700_000_005_000,
  ...overrides,
});

describe('getPendingPeriodIncomes', () => {
  it('returns empty when totalBudgetRule is missing, is a category rule, or lacks incomeBaselineAt (legacy compatibility)', () => {
    const txs: Transaction[] = [
      makeTx({ amount: 500, date: '2026-12-10', createdAt: 2_000_000_000_000 }),
    ];

    expect(
      getPendingPeriodIncomes({
        transactions: txs,
        totalBudgetRule: null,
        periodStart: '2026-12-01',
        periodEnd: '2026-12-31',
      }),
    ).toEqual({ items: [], totalAmount: 0, latestCreatedAt: 0 });

    expect(
      getPendingPeriodIncomes({
        transactions: txs,
        totalBudgetRule: makeTotalRule({ incomeBaselineAt: undefined }),
        periodStart: '2026-12-01',
        periodEnd: '2026-12-31',
      }),
    ).toEqual({ items: [], totalAmount: 0, latestCreatedAt: 0 });

    expect(
      getPendingPeriodIncomes({
        transactions: txs,
        totalBudgetRule: makeTotalRule({ categoryId: 'cat_exp_food' }),
        periodStart: '2026-12-01',
        periodEnd: '2026-12-31',
      }),
    ).toEqual({ items: [], totalAmount: 0, latestCreatedAt: 0 });
  });

  it('filters strictly by period [periodStart, periodEnd] inclusive boundaries and excludes expenses / non-positive amounts', () => {
    const rule = makeTotalRule({ incomeBaselineAt: 1000 });
    const txs: Transaction[] = [
      makeTx({ id: 'before', amount: 100, date: '2026-11-30', createdAt: 2000 }),
      makeTx({ id: 'start', amount: 200, date: '2026-12-01', createdAt: 2001 }),
      makeTx({ id: 'mid', amount: 300, date: '2026-12-15', createdAt: 2002 }),
      makeTx({ id: 'end', amount: 400, date: '2026-12-31', createdAt: 2003 }),
      makeTx({ id: 'after', amount: 500, date: '2027-01-01', createdAt: 2004 }),
      makeTx({
        id: 'expense',
        type: 'expense',
        amount: 600,
        date: '2026-12-15',
        createdAt: 2005,
      }),
      makeTx({ id: 'zero', amount: 0, date: '2026-12-15', createdAt: 2006 }),
      makeTx({ id: 'neg', amount: -50, date: '2026-12-15', createdAt: 2007 }),
    ];

    const res = getPendingPeriodIncomes({
      transactions: txs,
      totalBudgetRule: rule,
      periodStart: '2026-12-01',
      periodEnd: '2026-12-31',
    });

    expect(res.items.map((t) => t.id)).toEqual(['end', 'mid', 'start']);
    expect(res.totalAmount).toBe(900);
    expect(res.latestCreatedAt).toBe(2003);
  });

  it('enforces Strategy 1A baseline timestamp strictly: createdAt < or === incomeBaselineAt does not trigger', () => {
    const baseline = 1_700_000_010_000;
    const rule = makeTotalRule({ incomeBaselineAt: baseline });
    const txs: Transaction[] = [
      makeTx({
        id: 'older',
        amount: 500,
        date: '2026-12-10',
        createdAt: baseline - 1,
      }),
      makeTx({
        id: 'equal',
        amount: 600,
        date: '2026-12-10',
        createdAt: baseline,
      }),
      makeTx({
        id: 'newer',
        amount: 350.5,
        date: '2026-12-10',
        createdAt: baseline + 1,
      }),
    ];

    const res = getPendingPeriodIncomes({
      transactions: txs,
      totalBudgetRule: rule,
      periodStart: '2026-12-01',
      periodEnd: '2026-12-31',
    });

    expect(res.items.map((t) => t.id)).toEqual(['newer']);
    expect(res.totalAmount).toBe(350.5);
    expect(res.latestCreatedAt).toBe(baseline + 1);
  });

  it('aggregates multiple new incomes with exact decimal rounding and updates live when edited or deleted before allocation', () => {
    const rule = makeTotalRule({ incomeBaselineAt: 1000 });
    const tx1 = makeTx({
      id: 'inc_1',
      amount: 100.1,
      date: '2026-12-05',
      createdAt: 2000,
    });
    const tx2 = makeTx({
      id: 'inc_2',
      amount: 200.2,
      date: '2026-12-08',
      createdAt: 3500,
    });
    const tx3 = makeTx({
      id: 'inc_3',
      amount: 50.35,
      date: '2026-12-12',
      createdAt: 2500,
    });

    const initial = getPendingPeriodIncomes({
      transactions: [tx1, tx2, tx3],
      totalBudgetRule: rule,
      periodStart: '2026-12-01',
      periodEnd: '2026-12-31',
    });
    expect(initial.totalAmount).toBe(350.65);
    expect(initial.latestCreatedAt).toBe(3500);
    expect(initial.items).toHaveLength(3);

    // Edit tx2 amount before allocation -> total updates immediately
    const afterEdit = getPendingPeriodIncomes({
      transactions: [tx1, { ...tx2, amount: 150.2 }, tx3],
      totalBudgetRule: rule,
      periodStart: '2026-12-01',
      periodEnd: '2026-12-31',
    });
    expect(afterEdit.totalAmount).toBe(300.65);

    // Delete tx2 before allocation -> total & latestCreatedAt recalculate cleanly
    const afterDelete = getPendingPeriodIncomes({
      transactions: [tx1, tx3],
      totalBudgetRule: rule,
      periodStart: '2026-12-01',
      periodEnd: '2026-12-31',
    });
    expect(afterDelete.totalAmount).toBe(150.45);
    expect(afterDelete.latestCreatedAt).toBe(2500);
    expect(afterDelete.items.map((t) => t.id)).toEqual(['inc_3', 'inc_1']);

    // Delete all pending incomes -> empty
    const afterDeleteAll = getPendingPeriodIncomes({
      transactions: [],
      totalBudgetRule: rule,
      periodStart: '2026-12-01',
      periodEnd: '2026-12-31',
    });
    expect(afterDeleteAll).toEqual({
      items: [],
      totalAmount: 0,
      latestCreatedAt: 0,
    });
  });
});

describe('validateIncomeAllocation', () => {
  it('rejects zero total allocation, negative entries, non-finite inputs, and over-allocation', () => {
    // Zero allocation
    expect(validateIncomeAllocation(500, 0, { g1: 0 })).toMatchObject({
      isValid: false,
      allocatedTotal: 0,
      remaining: 500,
      isOverAllocated: false,
      hasNegative: false,
    });

    // Negative budget
    expect(validateIncomeAllocation(500, -10, { g1: 100 })).toMatchObject({
      isValid: false,
      hasNegative: true,
    });

    // Negative savings goal
    expect(validateIncomeAllocation(500, 100, { g1: -5 })).toMatchObject({
      isValid: false,
      hasNegative: true,
    });

    // NaN / Infinity
    expect(validateIncomeAllocation(500, Number.NaN, {})).toMatchObject({
      isValid: false,
      hasNegative: true,
    });

    // Over-allocated
    expect(
      validateIncomeAllocation(500, 300, { g1: 150, g2: 50.01 }),
    ).toMatchObject({
      isValid: false,
      allocatedTotal: 500.01,
      remaining: -0.01,
      isOverAllocated: true,
      hasNegative: false,
    });

    // Zero pending total
    expect(validateIncomeAllocation(0, 10, {})).toMatchObject({
      isValid: false,
      isOverAllocated: true,
    });
  });

  it('validates partial and full allocations with IEEE-754 precision safety', () => {
    // Partial allocation
    expect(validateIncomeAllocation(500, 300, { g1: 100 })).toEqual({
      isValid: true,
      totalPending: 500,
      budgetAdd: 300,
      savingsTotal: 100,
      allocatedTotal: 400,
      remaining: 100,
      isOverAllocated: false,
      hasNegative: false,
    });

    // Exact decimal sum (0.1 + 0.2 === 0.30000000000000004 in raw JS)
    expect(validateIncomeAllocation(0.3, 0.1, { g1: 0.2 })).toEqual({
      isValid: true,
      totalPending: 0.3,
      budgetAdd: 0.1,
      savingsTotal: 0.2,
      allocatedTotal: 0.3,
      remaining: 0,
      isOverAllocated: false,
      hasNegative: false,
    });

    // Penny-level exact full allocation across multiple savings goals
    expect(
      validateIncomeAllocation(100.55, 40.15, { g1: 30.2, g2: 30.2 }),
    ).toEqual({
      isValid: true,
      totalPending: 100.55,
      budgetAdd: 40.15,
      savingsTotal: 60.4,
      allocatedTotal: 100.55,
      remaining: 0,
      isOverAllocated: false,
      hasNegative: false,
    });
  });
});

describe('computeFillAllAmount & formatIncomeAllocationToast', () => {
  it('fills remaining unallocated amount without double-adding when already full', () => {
    // Empty -> fills 500
    expect(computeFillAllAmount(500, 0, 0)).toBe(500);
    // Already full -> stays 500 (no double-add)
    expect(computeFillAllAmount(500, 500, 500)).toBe(500);
    // Partially allocated to self (200) -> fills remaining 300 -> 500
    expect(computeFillAllAmount(500, 200, 200)).toBe(500);
    // Partially allocated elsewhere (200) -> fills remaining 300 into this row
    expect(computeFillAllAmount(500, 0, 200)).toBe(300);
    // Over-allocated on this row (600) -> clamps cleanly to 500
    expect(computeFillAllAmount(500, 600, 600)).toBe(500);
    // Fully allocated elsewhere -> stays 0
    expect(computeFillAllAmount(500, 0, 500)).toBe(0);
  });

  it('formats concise toast copy for budget-only, savings-only, and split allocations', () => {
    expect(formatIncomeAllocationToast(300, 200)).toBe(
      '总预算 +¥300 · 存钱 +¥200',
    );
    expect(formatIncomeAllocationToast(500, 0)).toBe('总预算已追加 ¥500');
    expect(formatIncomeAllocationToast(0, 500)).toBe('已存入 ¥500');
    expect(formatIncomeAllocationToast(1200.5, 0)).toBe('总预算已追加 ¥1,200.50');
  });
});

describe('backup compatibility for BudgetRule.incomeBaselineAt', () => {
  it('imports legacy backups without incomeBaselineAt and preserves incomeBaselineAt when present', () => {
    const legacyBackup = {
      schemaVersion: 1,
      exportedAt: '2026-12-01T00:00:00.000Z',
      activeCycleId: null,
      cycles: [],
      categories: [],
      transactions: [],
      budgets: [
        {
          id: 'b_legacy',
          categoryId: null,
          period: 'monthly',
          amount: 2000,
          startDay: 1,
          rollover: false,
          createdAt: 1_700_000_000_000,
        },
        {
          id: 'b_modern',
          categoryId: null,
          period: 'monthly',
          amount: 2500,
          startDay: 1,
          rollover: false,
          incomeBaselineAt: 1_700_000_123_456,
          createdAt: 1_700_000_000_000,
        },
      ],
    };

    const result = validateBackupData(legacyBackup);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data.budgets?.[0].incomeBaselineAt).toBeUndefined();
    expect(result.data.budgets?.[1].incomeBaselineAt).toBe(1_700_000_123_456);
  });

  it('backfills missing incomeBaselineAt only on legacy total budget rules without mutating category rules or existing baselines', () => {
    const now = 1_700_000_999_000;
    const rules: BudgetRule[] = [
      makeTotalRule({ id: 'legacy_total', incomeBaselineAt: undefined }),
      makeTotalRule({ id: 'modern_total', incomeBaselineAt: 1_700_000_500_000 }),
      makeTotalRule({
        id: 'cat_rule',
        categoryId: 'cat_exp_food',
        incomeBaselineAt: undefined,
      }),
    ];

    const first = backfillTotalBudgetIncomeBaseline(rules, now);
    expect(first.changed).toBe(true);
    expect(first.budgets[0].incomeBaselineAt).toBe(now);
    expect(first.budgets[1].incomeBaselineAt).toBe(1_700_000_500_000);
    expect(first.budgets[2].incomeBaselineAt).toBeUndefined();

    // Idempotent on second run
    const second = backfillTotalBudgetIncomeBaseline(first.budgets, now + 5000);
    expect(second.changed).toBe(false);
    expect(second.budgets).toBe(first.budgets);
  });
});
