import { describe, expect, it } from 'vitest';
import {
  DEFAULT_CATEGORIES,
  type BudgetRule,
  type Transaction,
} from '../types/ledger';
import { getBudgetRuleSnapshot } from './budgetRules';
import {
  getSmartBudgetInsight,
  getSuggestedBudgetAmounts,
  sumWithOutlierCap,
} from './budgetSmart';

function makeTx(
  id: string,
  date: string,
  amount: number,
  categoryId = 'cat_exp_food',
  type: 'expense' | 'income' = 'expense',
): Transaction {
  return {
    id,
    type,
    amount,
    categoryId,
    note: '',
    date,
    createdAt: 1700000000000,
  };
}

function makeRule(overrides: Partial<BudgetRule> = {}): BudgetRule {
  return {
    id: 'rule_total',
    categoryId: null,
    period: 'monthly',
    amount: 3000,
    startDay: 1,
    rollover: false,
    createdAt: 1700000000000,
    ...overrides,
  };
}

describe('budgetSmart: sumWithOutlierCap & getSuggestedBudgetAmounts', () => {
  it('caps single-transaction outlier > median * 3 when sample count >= 4', () => {
    // Sorted: [30, 35, 40, 45, 5999], median = 40, threshold = 120 -> 5999 capped to 40
    expect(sumWithOutlierCap([30, 35, 40, 45, 5999])).toBe(190);
    // Fewer than 4 samples -> no capping
    expect(sumWithOutlierCap([30, 40, 500])).toBe(570);
  });

  it('returns null when there are no matching historical expenses', () => {
    const txs: Transaction[] = [
      makeTx('inc1', '2026-11-05', 5000, 'cat_inc_salary', 'income'),
      makeTx('t1', '2026-11-05', 80, 'cat_exp_transport', 'expense'),
    ];
    expect(
      getSuggestedBudgetAmounts({
        transactions: txs,
        categoryId: 'cat_exp_food',
        period: 'monthly',
        today: '2026-12-10',
      }),
    ).toBeNull();
  });

  it('computes 3-period smoothed average & -10% saving target with outlier protection', () => {
    const txs: Transaction[] = [
      // Month -1 (2026-11): 4 normal meals (100 each) + 1 huge outlier (4000) -> median 100, capped sum = 500
      makeTx('m1_1', '2026-11-02', 100, 'cat_exp_food'),
      makeTx('m1_2', '2026-11-08', 100, 'cat_exp_food'),
      makeTx('m1_3', '2026-11-15', 100, 'cat_exp_food'),
      makeTx('m1_4', '2026-11-20', 100, 'cat_exp_food'),
      makeTx('m1_5', '2026-11-25', 4000, 'cat_exp_food'),
      // Month -2 (2026-10): sum = 600
      makeTx('m2_1', '2026-10-05', 300, 'cat_exp_food'),
      makeTx('m2_2', '2026-10-18', 300, 'cat_exp_food'),
      // Month -3 (2026-09): no data -> should average across 2 periods with data: (500 + 600) / 2 = 550
    ];

    const result = getSuggestedBudgetAmounts({
      transactions: txs,
      categoryId: 'cat_exp_food',
      period: 'monthly',
      today: '2026-12-10',
    });

    expect(result).not.toBeNull();
    expect(result!.periodCount).toBe(2);
    expect(result!.averageAmount).toBe(550);
    // 550 * 0.9 = 495 -> rounded to nearest 10 = 500
    expect(result!.savingAmount).toBe(500);
  });

  it('guarantees savingAmount is strictly less than averageAmount for small values', () => {
    const txs: Transaction[] = [
      makeTx('s1', '2026-11-05', 4, 'cat_exp_snack'),
    ];
    const result = getSuggestedBudgetAmounts({
      transactions: txs,
      categoryId: 'cat_exp_snack',
      period: 'monthly',
      today: '2026-12-10',
    });
    expect(result).not.toBeNull();
    expect(result!.averageAmount).toBe(4);
    expect(result!.savingAmount).toBe(3);
  });

  it('supports custom cycle duration via totalDays', () => {
    const txs: Transaction[] = [
      // Window 1 (14 days before 2026-12-15: 2026-12-01..2026-12-14): 700
      makeTx('c1', '2026-12-05', 700, 'cat_exp_food'),
      // Window 2 (2026-11-17..2026-11-30): 500
      makeTx('c2', '2026-11-20', 500, 'cat_exp_food'),
    ];
    const result = getSuggestedBudgetAmounts({
      transactions: txs,
      categoryId: null,
      period: 'cycle',
      today: '2026-12-15',
      totalDays: 14,
    });
    expect(result).not.toBeNull();
    expect(result!.periodCount).toBe(2);
    expect(result!.averageAmount).toBe(600);
    expect(result!.savingAmount).toBe(540);
  });
});

describe('budgetSmart: getSmartBudgetInsight (pure actual-spend deduction, yesterday saved & 4-state diagnosis)', () => {
  it('computes midnight-frozen yesterday allowance & savings purely from actual spend', () => {
    const totalRule = makeRule({
      id: 'rule_total',
      categoryId: null,
      period: 'monthly',
      amount: 3100,
    });
    // Dec has 31 days; today = Dec 3 -> elapsedDays = 3, remainingDays = 29
    // Before yesterday (Dec 1): spent 100 -> remaining at midnight before Dec 2 = 3000 across (29 + 1) = 30 days -> allowance = 100
    // Yesterday (Dec 2): spent 60 -> saved = +40
    // Today (Dec 3): spent 20 (must not affect midnight-frozen yesterday allowance)
    const today = '2026-12-03';
    const txs: Transaction[] = [
      makeTx('d1', '2026-12-01', 100, 'cat_exp_food'),
      makeTx('d2', '2026-12-02', 60, 'cat_exp_food'),
      makeTx('d3', '2026-12-03', 20, 'cat_exp_transport'),
    ];

    const snapshot = getBudgetRuleSnapshot(totalRule, txs, today, 0)!;
    const insight = getSmartBudgetInsight({
      rule: totalRule,
      snapshot,
      today,
      categories: DEFAULT_CATEGORIES,
    });

    expect(insight.yesterdayAllowance).toBe(100);
    expect(insight.yesterdaySpent).toBe(60);
    expect(insight.yesterdaySaved).toBe(40);
    expect(insight.yesterdayStatus).toBe('saved');
    expect(insight.yesterdayLabel).toBe('昨日省下 ¥40');
  });

  it('reports yesterday exact & overspent labels accurately, and hides on Day 1', () => {
    const rule = makeRule({ amount: 3100 });
    // Day 1: no yesterday savings
    const snapDay1 = getBudgetRuleSnapshot(rule, [], '2026-12-01', 0)!;
    const insightDay1 = getSmartBudgetInsight({
      rule,
      snapshot: snapDay1,
      today: '2026-12-01',
      categories: DEFAULT_CATEGORIES,
    });
    expect(insightDay1.yesterdayLabel).toBeNull();

    // Day 2 exact: allowance = 3100 / 31 = 100, yesterday spent = 100
    const txsExact = [makeTx('e1', '2026-12-01', 100, 'cat_exp_food')];
    const snapExact = getBudgetRuleSnapshot(rule, txsExact, '2026-12-02', 0)!;
    const insightExact = getSmartBudgetInsight({
      rule,
      snapshot: snapExact,
      today: '2026-12-02',
      categories: DEFAULT_CATEGORIES,
    });
    expect(insightExact.yesterdayStatus).toBe('exact');
    expect(insightExact.yesterdayLabel).toBe('昨日刚好卡点');

    // Day 2 overspent: allowance = 100, yesterday spent = 135 -> overspent ¥35
    const txsOver = [makeTx('o1', '2026-12-01', 135, 'cat_exp_food')];
    const snapOver = getBudgetRuleSnapshot(rule, txsOver, '2026-12-02', 0)!;
    const insightOver = getSmartBudgetInsight({
      rule,
      snapshot: snapOver,
      today: '2026-12-02',
      categories: DEFAULT_CATEGORIES,
    });
    expect(insightOver.yesterdayStatus).toBe('overspent');
    expect(insightOver.yesterdayLabel).toBe('昨日多花 ¥35');
  });

  it('produces all 4 concrete-yuan diagnosis states without any percentage symbols', () => {
    const today = '2026-12-10'; // elapsed = 10, remaining = 22, total = 31, paceRatio = 10/31 ≈ 0.3226

    // State 1 (Total budget overbudget): top category named
    const totalRule = makeRule({ amount: 1000 });
    const overTxs = [
      makeTx('ov1', '2026-12-03', 800, 'cat_exp_shopping'),
      makeTx('ov2', '2026-12-05', 350, 'cat_exp_food'),
    ];
    const snap1 = getBudgetRuleSnapshot(totalRule, overTxs, today, 0)!;
    const diag1 = getSmartBudgetInsight({
      rule: totalRule,
      snapshot: snap1,
      today,
      categories: DEFAULT_CATEGORIES,
    });
    expect(diag1.diagnosisTone).toBe('over');
    expect(diag1.diagnosisText).toBe('已超支 ¥150 · 购物花最多 ¥800');
    expect(diag1.diagnosisBadge).toBe('超支 · 购物花最多');
    expect(diag1.diagnosisText).not.toContain('%');

    // State 1 (Category budget overbudget): daily over
    const catRule = makeRule({
      id: 'cat_food',
      categoryId: 'cat_exp_food',
      amount: 200,
    });
    const catSnap = getBudgetRuleSnapshot(catRule, overTxs, today, 0)!;
    const diag1Cat = getSmartBudgetInsight({
      rule: catRule,
      snapshot: catSnap,
      today,
      categories: DEFAULT_CATEGORIES,
    });
    expect(diag1Cat.diagnosisTone).toBe('over');
    expect(diag1Cat.diagnosisText).toBe('已超支 ¥150 · 日均已超出 ¥15');
    expect(diag1Cat.diagnosisBadge).toBe('日均超 ¥15');
    expect(diag1Cat.diagnosisText).not.toContain('%');

    // State 2 (Nearing limit: remaining <= 15% of effectiveBudget)
    const lowTxs = [makeTx('lw1', '2026-12-04', 890, 'cat_exp_food')];
    const snap2 = getBudgetRuleSnapshot(totalRule, lowTxs, today, 0)!;
    const diag2 = getSmartBudgetInsight({
      rule: totalRule,
      snapshot: snap2,
      today,
      categories: DEFAULT_CATEGORIES,
    });
    expect(diag2.diagnosisTone).toBe('low');
    expect(diag2.diagnosisText).toBe('剩余额度不多 · 接下来 22 天每天控制在 ¥5');
    expect(diag2.diagnosisBadge).toBe('额度偏紧');
    expect(diag2.diagnosisText).not.toContain('%');

    // State 3 (Spending too fast: spentRatio 0.50 > paceRatio 0.3226 + 0.08, projected 1550 > 1000)
    const fastTxs = [makeTx('ft1', '2026-12-04', 500, 'cat_exp_food')];
    const snap3 = getBudgetRuleSnapshot(totalRule, fastTxs, today, 0)!;
    const diag3 = getSmartBudgetInsight({
      rule: totalRule,
      snapshot: snap3,
      today,
      categories: DEFAULT_CATEGORIES,
    });
    expect(diag3.diagnosisTone).toBe('fast');
    expect(diag3.diagnosisText).toContain('花得偏快 · 预计超出 ¥550');
    expect(diag3.diagnosisText).toContain('每日控制在 ¥22.73 可稳住');
    expect(diag3.diagnosisBadge).toBe('偏快 · 预计超 ¥550');
    expect(diag3.diagnosisText).not.toContain('%');

    // State 4 (Steady pace with projected savings)
    const steadyTxs = [makeTx('st1', '2026-12-04', 200, 'cat_exp_food')];
    const snap4 = getBudgetRuleSnapshot(totalRule, steadyTxs, today, 0)!;
    const diag4 = getSmartBudgetInsight({
      rule: totalRule,
      snapshot: snap4,
      today,
      categories: DEFAULT_CATEGORIES,
    });
    expect(diag4.diagnosisTone).toBe('steady');
    expect(diag4.diagnosisText).toBe('节奏偏稳 · 按当前速度预计结余 ¥380');
    expect(diag4.diagnosisBadge).toBeNull();
    expect(diag4.diagnosisText).not.toContain('%');
  });
});
