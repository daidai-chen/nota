import { describe, expect, it } from 'vitest';
import type { BudgetCycle, BudgetRule, Transaction } from '../types/ledger';
import {
  createImplicitCycleBudgetRule,
  getBudgetPeriodRange,
  getBudgetRuleSnapshot,
  isImplicitCycleBudgetRule,
} from './budgetRules';

const localTs = (year: number, month: number, day: number) =>
  new Date(year, month - 1, day, 10, 0, 0).getTime();

const makeRule = (overrides?: Partial<BudgetRule>): BudgetRule => ({
  id: 'rule_1',
  categoryId: null,
  period: 'monthly',
  amount: 1000,
  startDay: 1,
  rollover: false,
  createdAt: localTs(2026, 12, 1),
  ...overrides,
});

const makeTx = (
  overrides: Partial<Transaction> & Pick<Transaction, 'amount' | 'date'>,
): Transaction => ({
  id: `tx_${Math.random().toString(36).slice(2, 8)}`,
  type: 'expense',
  categoryId: 'cat_exp_food',
  note: '',
  createdAt: localTs(2026, 12, 1),
  ...overrides,
});

const makeCycle = (overrides?: Partial<BudgetCycle>): BudgetCycle => ({
  id: 'cycle_1',
  name: '11.28 - 12.27',
  startDate: '2026-11-28',
  endDate: '2026-12-27',
  initialBudget: 1500,
  createdAt: localTs(2026, 11, 28),
  ...overrides,
});

describe('budgetRules period boundary calculation', () => {
  it('computes daily period boundaries and offsets accurately', () => {
    const rule = makeRule({ period: 'daily' });
    const curr = getBudgetPeriodRange(rule, '2026-12-04', 0);
    expect(curr).toMatchObject({
      startDate: '2026-12-04',
      endDate: '2026-12-04',
      label: '12月4日',
      hasPrevious: true,
      hasNext: false,
    });

    const prev = getBudgetPeriodRange(rule, '2026-01-01', -1);
    expect(prev).toMatchObject({
      startDate: '2025-12-31',
      endDate: '2025-12-31',
      label: '2025年12月31日',
      hasPrevious: true,
      hasNext: true,
    });
  });

  it('computes weekly boundaries for Monday start and custom weekday start across year boundaries', () => {
    // 2026-12-04 is Friday (ISO 5)
    const monRule = makeRule({ period: 'weekly', startDay: 1 });
    const currMon = getBudgetPeriodRange(monRule, '2026-12-04', 0);
    expect(currMon).toMatchObject({
      startDate: '2026-11-30',
      endDate: '2026-12-06',
      label: '11月30日 - 12月6日',
    });

    // Cross-year week: 2026-01-01 is Thursday (ISO 4); Monday-start week is 2025-12-29 .. 2026-01-04
    const crossYear = getBudgetPeriodRange(monRule, '2026-01-01', 0);
    expect(crossYear).toMatchObject({
      startDate: '2025-12-29',
      endDate: '2026-01-04',
      label: '2025年12月29日 - 2026年1月4日',
    });

    // Start on Saturday (6): on Friday 2026-12-04, current week began Saturday 2026-11-28 .. Friday 2026-12-04
    const satRule = makeRule({ period: 'weekly', startDay: 6 });
    const currSat = getBudgetPeriodRange(satRule, '2026-12-04', 0);
    expect(currSat).toMatchObject({
      startDate: '2026-11-28',
      endDate: '2026-12-04',
    });
    const prevSat = getBudgetPeriodRange(satRule, '2026-12-04', -1);
    expect(prevSat).toMatchObject({
      startDate: '2026-11-21',
      endDate: '2026-11-27',
      hasNext: true,
    });
  });

  it('computes monthly boundaries including custom startDay, cross-year, and leap-year Feb', () => {
    const day1Rule = makeRule({ period: 'monthly', startDay: 1 });
    expect(getBudgetPeriodRange(day1Rule, '2026-12-04', 0)).toMatchObject({
      startDate: '2026-12-01',
      endDate: '2026-12-31',
      label: '12月1日 - 12月31日',
    });

    // Leap year February 2028
    expect(getBudgetPeriodRange(day1Rule, '2028-02-15', 0)).toMatchObject({
      startDate: '2028-02-01',
      endDate: '2028-02-29',
      label: '2月1日 - 2月29日',
    });

    // Non-leap February 2026
    expect(getBudgetPeriodRange(day1Rule, '2026-02-15', 0)).toMatchObject({
      startDate: '2026-02-01',
      endDate: '2026-02-28',
    });

    // Custom startDay = 15: on 2026-01-10 (< 15), current period is 2025-12-15 .. 2026-01-14
    const day15Rule = makeRule({ period: 'monthly', startDay: 15 });
    expect(getBudgetPeriodRange(day15Rule, '2026-01-10', 0)).toMatchObject({
      startDate: '2025-12-15',
      endDate: '2026-01-14',
      label: '2025年12月15日 - 2026年1月14日',
    });

    // On 2028-02-20 (>= 15) in leap year: 2028-02-15 .. 2028-03-14 (29 days)
    expect(getBudgetPeriodRange(day15Rule, '2028-02-20', 0)).toMatchObject({
      startDate: '2028-02-15',
      endDate: '2028-03-14',
    });
  });

  it('computes yearly boundaries for calendar year and custom fiscal start month', () => {
    const calYearRule = makeRule({ period: 'yearly', startDay: 1 });
    expect(getBudgetPeriodRange(calYearRule, '2026-12-04', 0)).toMatchObject({
      startDate: '2026-01-01',
      endDate: '2026-12-31',
      label: '2026年',
    });
    expect(getBudgetPeriodRange(calYearRule, '2028-06-15', 0)).toMatchObject({
      startDate: '2028-01-01',
      endDate: '2028-12-31',
      label: '2028年',
    });

    // Custom start month April (4): on 2026-02-10 (< 4), current period is 2025-04-01 .. 2026-03-31
    const fiscalRule = makeRule({ period: 'yearly', startDay: 4 });
    expect(getBudgetPeriodRange(fiscalRule, '2026-02-10', 0)).toMatchObject({
      startDate: '2025-04-01',
      endDate: '2026-03-31',
      label: '2025年4月 - 2026年3月',
    });
  });

  it('locates current and historical custom cycles cleanly', () => {
    const c1 = makeCycle({
      id: 'c1',
      startDate: '2026-10-28',
      endDate: '2026-11-27',
      initialBudget: 1200,
      createdAt: localTs(2026, 10, 28),
    });
    const c2 = makeCycle({
      id: 'c2',
      startDate: '2026-11-28',
      endDate: '2026-12-27',
      initialBudget: 1500,
      createdAt: localTs(2026, 11, 28),
    });
    const cycleRule = makeRule({ period: 'cycle' });

    const curr = getBudgetPeriodRange(cycleRule, '2026-12-04', 0, [c2, c1], 'c2');
    expect(curr).toMatchObject({
      startDate: '2026-11-28',
      endDate: '2026-12-27',
      cycleId: 'c2',
      hasPrevious: true,
      hasNext: false,
    });

    const prev = getBudgetPeriodRange(cycleRule, '2026-12-04', -1, [c2, c1], 'c2');
    expect(prev).toMatchObject({
      startDate: '2026-10-28',
      endDate: '2026-11-27',
      cycleId: 'c1',
      hasPrevious: false,
      hasNext: true,
    });

    // Out-of-range historical cycle returns null
    expect(
      getBudgetPeriodRange(cycleRule, '2026-12-04', -2, [c2, c1], 'c2'),
    ).toBeNull();
  });
});

describe('budgetRules rollover, paceRatio, projection, and overspend metrics', () => {
  it('deducts expenses only (ignoring income) and scopes by categoryId', () => {
    const totalRule = makeRule({
      categoryId: null,
      period: 'monthly',
      amount: 1000,
      startDay: 1,
      rollover: false,
      createdAt: localTs(2026, 12, 1),
    });
    const foodRule = makeRule({
      id: 'rule_food',
      categoryId: 'cat_exp_food',
      period: 'monthly',
      amount: 500,
      startDay: 1,
      rollover: false,
      createdAt: localTs(2026, 12, 1),
    });

    const txs: Transaction[] = [
      makeTx({ date: '2026-12-01', amount: 100, categoryId: 'cat_exp_food' }),
      makeTx({ date: '2026-12-03', amount: 50, categoryId: 'cat_exp_transport' }),
      makeTx({ date: '2026-12-04', amount: 800, type: 'income', categoryId: 'cat_inc_salary' }),
    ];

    const totalSnap = getBudgetRuleSnapshot(totalRule, txs, '2026-12-04', 0);
    expect(totalSnap).not.toBeNull();
    expect(totalSnap!.effectiveBudget).toBe(1000);
    expect(totalSnap!.spent).toBe(150);
    expect(totalSnap!.remaining).toBe(850);
    expect(totalSnap!.isOverBudget).toBe(false);
    expect(totalSnap!.spentRatio).toBeCloseTo(0.15, 6);
    expect(totalSnap!.totalDays).toBe(31);
    expect(totalSnap!.elapsedDays).toBe(4);
    expect(totalSnap!.remainingDays).toBe(28);
    expect(totalSnap!.paceRatio).toBeCloseTo(4 / 31, 6);
    expect(totalSnap!.dailyRemaining).toBe(roundMoney(850 / 28));
    expect(totalSnap!.projectedExpense).toBe(roundMoney((150 / 4) * 31));
    expect(totalSnap!.matchedTransactions).toHaveLength(2);

    const foodSnap = getBudgetRuleSnapshot(foodRule, txs, '2026-12-04', 0);
    expect(foodSnap!.spent).toBe(100);
    expect(foodSnap!.remaining).toBe(400);
    expect(foodSnap!.matchedTransactions).toHaveLength(1);
  });

  it('chains positive savings and negative overspends when rollover is enabled, bounded by createdAt', () => {
    const rule = makeRule({
      categoryId: null,
      period: 'monthly',
      amount: 1000,
      startDay: 1,
      rollover: true,
      createdAt: localTs(2026, 10, 5), // created in Oct 2026
    });

    const txs: Transaction[] = [
      // Sep 2026 (before createdAt) - must NOT create phantom rollover
      makeTx({ date: '2026-09-10', amount: 100 }),
      // Oct 2026: budget 1000, spent 750 => +250 carry into Nov
      makeTx({ date: '2026-10-12', amount: 750 }),
      // Nov 2026: effective 1250, spent 1400 => -150 carry into Dec
      makeTx({ date: '2026-11-20', amount: 1400 }),
      // Income in Nov should NOT reduce deficit
      makeTx({ date: '2026-11-25', amount: 500, type: 'income' }),
      // Dec 2026: effective 850, spent 200 => remaining 650
      makeTx({ date: '2026-12-02', amount: 200 }),
    ];

    // Oct (creation period, offset = -2): no prior rollover
    const oct = getBudgetRuleSnapshot(rule, txs, '2026-12-04', -2)!;
    expect(oct.rolloverAmount).toBe(0);
    expect(oct.effectiveBudget).toBe(1000);
    expect(oct.remaining).toBe(250);
    expect(oct.status).toBe('ended');
    expect(oct.paceRatio).toBe(1);
    expect(oct.remainingDays).toBe(0);
    expect(oct.dailyRemaining).toBe(0);
    expect(oct.projectedExpense).toBe(750);

    // Nov (offset = -1): +250 rollover from Oct, overspent by 150
    const nov = getBudgetRuleSnapshot(rule, txs, '2026-12-04', -1)!;
    expect(nov.rolloverAmount).toBe(250);
    expect(nov.effectiveBudget).toBe(1250);
    expect(nov.spent).toBe(1400);
    expect(nov.remaining).toBe(-150);
    expect(nov.isOverBudget).toBe(true);
    expect(nov.spentRatio).toBe(1);

    // Dec (offset = 0): -150 rollover from Nov
    const dec = getBudgetRuleSnapshot(rule, txs, '2026-12-04', 0)!;
    expect(dec.rolloverAmount).toBe(-150);
    expect(dec.effectiveBudget).toBe(850);
    expect(dec.spent).toBe(200);
    expect(dec.remaining).toBe(650);
    expect(dec.isOverBudget).toBe(false);

    // Sep (before createdAt, offset = -3): rolloverAmount stays 0
    const sep = getBudgetRuleSnapshot(rule, txs, '2026-12-04', -3)!;
    expect(sep.rolloverAmount).toBe(0);
    expect(sep.effectiveBudget).toBe(1000);

    // With rollover disabled, Dec ignores prior months completely
    const noRolloverDec = getBudgetRuleSnapshot(
      { ...rule, rollover: false },
      txs,
      '2026-12-04',
      0,
    )!;
    expect(noRolloverDec.rolloverAmount).toBe(0);
    expect(noRolloverDec.effectiveBudget).toBe(1000);
    expect(noRolloverDec.remaining).toBe(800);
  });

  it('handles overspend and non-positive effectiveBudget boundaries safely', () => {
    const rule = makeRule({
      period: 'weekly',
      startDay: 1,
      amount: 200,
      rollover: true,
      createdAt: localTs(2026, 11, 23), // Mon Nov 23
    });

    const txs: Transaction[] = [
      // Previous week (Nov 23..29): spent 450 on 200 budget => -250 rollover
      makeTx({ date: '2026-11-25', amount: 450 }),
      // Current week (Nov 30..Dec 6): effectiveBudget = 200 - 250 = -50, spent 30 => remaining -80
      makeTx({ date: '2026-12-01', amount: 30 }),
    ];

    const snap = getBudgetRuleSnapshot(rule, txs, '2026-12-04', 0)!;
    expect(snap.rolloverAmount).toBe(-250);
    expect(snap.effectiveBudget).toBe(-50);
    expect(snap.spent).toBe(30);
    expect(snap.remaining).toBe(-80);
    expect(snap.isOverBudget).toBe(true);
    expect(snap.spentRatio).toBe(1);
    expect(snap.dailyRemaining).toBe(0);
  });

  it('supports implicit cycle total budget rule with per-cycle initialBudget across history', () => {
    const c1 = makeCycle({
      id: 'c1',
      startDate: '2026-10-28',
      endDate: '2026-11-27',
      initialBudget: 1200,
      createdAt: localTs(2026, 10, 28),
    });
    const c2 = makeCycle({
      id: 'c2',
      startDate: '2026-11-28',
      endDate: '2026-12-27',
      initialBudget: 1800,
      createdAt: localTs(2026, 11, 28),
    });

    const implicitRule = createImplicitCycleBudgetRule(c2);
    expect(isImplicitCycleBudgetRule(implicitRule)).toBe(true);

    const txs = [
      makeTx({ date: '2026-11-10', amount: 1000 }),
      makeTx({ date: '2026-12-01', amount: 600 }),
    ];

    const currSnap = getBudgetRuleSnapshot(implicitRule, txs, '2026-12-04', 0, {
      cycles: [c1, c2],
      activeCycleId: 'c2',
      useCycleInitialBudget: true,
    })!;
    expect(currSnap.effectiveBudget).toBe(1800);
    expect(currSnap.remaining).toBe(1200);

    const prevSnap = getBudgetRuleSnapshot(implicitRule, txs, '2026-12-04', -1, {
      cycles: [c1, c2],
      activeCycleId: 'c2',
      useCycleInitialBudget: true,
    })!;
    expect(prevSnap.effectiveBudget).toBe(1200);
    expect(prevSnap.remaining).toBe(200);
  });

  it('supports customStartDate/customEndDate directly on BudgetRule with full metrics and precedence over legacy cycles', () => {
    const customRule = makeRule({
      id: 'rule_custom_cycle',
      categoryId: null,
      period: 'cycle',
      amount: 1500,
      customStartDate: '2026-11-28',
      customEndDate: '2026-12-27',
      rollover: false,
      createdAt: localTs(2026, 11, 28),
    });

    const legacyOtherCycle = makeCycle({
      id: 'legacy_c',
      startDate: '2026-10-01',
      endDate: '2026-10-31',
      initialBudget: 900,
    });

    const txs: Transaction[] = [
      makeTx({ date: '2026-11-27', amount: 300, categoryId: 'cat_exp_food' }), // before range
      makeTx({ date: '2026-11-28', amount: 120, categoryId: 'cat_exp_food' }), // day 1
      makeTx({ date: '2026-12-04', amount: 180, categoryId: 'cat_exp_transport' }), // day 7
      makeTx({ date: '2026-12-04', amount: 500, type: 'income', categoryId: 'cat_inc_salary' }), // income ignored
      makeTx({ date: '2026-12-28', amount: 99, categoryId: 'cat_exp_food' }), // after range
    ];

    // Active day 7 of 30 (2026-12-04)
    const snap = getBudgetRuleSnapshot(customRule, txs, '2026-12-04', 0, {
      cycles: [legacyOtherCycle],
      activeCycleId: 'legacy_c',
    })!;
    expect(snap).not.toBeNull();
    expect(snap.startDate).toBe('2026-11-28');
    expect(snap.endDate).toBe('2026-12-27');
    expect(snap.periodLabel).toBe('11月28日 - 12月27日');
    expect(snap.hasPrevious).toBe(false);
    expect(snap.hasNext).toBe(false);
    expect(snap.status).toBe('active');
    expect(snap.totalDays).toBe(30);
    expect(snap.elapsedDays).toBe(7);
    expect(snap.remainingDays).toBe(24);
    expect(snap.paceRatio).toBeCloseTo(7 / 30, 6);
    expect(snap.spent).toBe(300);
    expect(snap.remaining).toBe(1200);
    expect(snap.dailyRemaining).toBe(50);
    expect(snap.projectedExpense).toBe(roundMoney((300 / 7) * 30));
    expect(snap.matchedTransactions).toHaveLength(2);

    // Fixed custom date range has no offset != 0 periods
    expect(getBudgetRuleSnapshot(customRule, txs, '2026-12-04', -1)).toBeNull();

    // Upcoming & Ended boundaries
    const upcoming = getBudgetRuleSnapshot(customRule, txs, '2026-11-20', 0)!;
    expect(upcoming.status).toBe('upcoming');
    expect(upcoming.elapsedDays).toBe(0);
    expect(upcoming.remainingDays).toBe(30);
    expect(upcoming.paceRatio).toBe(0);

    const ended = getBudgetRuleSnapshot(customRule, txs, '2026-12-30', 0)!;
    expect(ended.status).toBe('ended');
    expect(ended.elapsedDays).toBe(30);
    expect(ended.remainingDays).toBe(0);
    expect(ended.paceRatio).toBe(1);
    expect(ended.dailyRemaining).toBe(0);
    expect(ended.projectedExpense).toBe(300);

    // Category-scoped cross-year custom cycle rule
    const crossYearFoodRule = makeRule({
      id: 'rule_cross_year',
      categoryId: 'cat_exp_food',
      period: 'cycle',
      amount: 600,
      customStartDate: '2026-12-20',
      customEndDate: '2027-01-19',
    });
    const crossSnap = getBudgetRuleSnapshot(
      crossYearFoodRule,
      [
        makeTx({ date: '2026-12-25', amount: 150, categoryId: 'cat_exp_food' }),
        makeTx({ date: '2027-01-02', amount: 80, categoryId: 'cat_exp_transport' }),
      ],
      '2026-12-31',
      0,
    )!;
    expect(crossSnap.periodLabel).toBe('2026年12月20日 - 2027年1月19日');
    expect(crossSnap.totalDays).toBe(31);
    expect(crossSnap.spent).toBe(150);
    expect(crossSnap.remaining).toBe(450);
  });
});

function roundMoney(v: number): number {
  return Math.round((v + 1e-12) * 100) / 100;
}
