import { describe, expect, it } from 'vitest';
import {
  DEFAULT_CATEGORIES,
  type BudgetCycle,
  type BudgetRule,
  type Transaction,
} from '../types/ledger';
import {
  createImplicitCycleBudgetRule,
  getBudgetRuleSnapshot,
} from './budgetRules';
import {
  getBudgetDailyRhythm,
  getBudgetFormAllocationHint,
  getCategoryAllocationSummary,
  getSmartBudgetInsight,
  getSuggestedBudgetAmounts,
  isSameBudgetPeriod,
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
    expect(insight.yesterdayHasNoExpense).toBe(false);
    // Elapsed 3 days (< 7): window narrows to Dec 1..Dec 3 -> (100 + 60 + 20) / 3 = 60
    expect(insight.recentDailyAvg).toBe(60);
    expect(insight.diagnosisBadge).toBe('近期节奏 ¥60/天');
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
    expect(diag2.recentDailyAvg).toBe(127.14);
    expect(diag2.diagnosisBadge).toBe('近期节奏 ¥127.14/天');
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
    expect(diag3.recentDailyAvg).toBe(71.43);
    expect(diag3.diagnosisBadge).toBe('近期节奏 ¥71.43/天');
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
    expect(diag4.recentDailyAvg).toBe(28.57);
    expect(diag4.diagnosisBadge).toBe('近期节奏 ¥28.57/天');
    expect(diag4.diagnosisText).not.toContain('%');
  });

  it('computes 7-day rolling recentDailyAvg within period bounds and preserves ended period settlement', () => {
    const today = '2026-12-10'; // active window: [2026-12-04, 2026-12-10] (7 days)
    const totalRule = makeRule({ amount: 3000 });
    const txs: Transaction[] = [
      // Outside trailing 7-day window (must be excluded from recentDailyAvg)
      makeTx('old', '2026-12-03', 700, 'cat_exp_food'),
      // Inside trailing 7-day window: 140 + 70 + 70 = 280 -> 280 / 7 = 40
      makeTx('w1', '2026-12-04', 140, 'cat_exp_food'),
      makeTx('w2', '2026-12-07', 70, 'cat_exp_transport'),
      makeTx('w3', '2026-12-10', 70, 'cat_exp_food'),
      // Future-dated transaction within same month (must be excluded from window ending today)
      makeTx('fut', '2026-12-12', 500, 'cat_exp_food'),
      // Income inside window (must be excluded)
      makeTx('inc', '2026-12-08', 2000, 'cat_inc_salary', 'income'),
    ];

    const totalSnap = getBudgetRuleSnapshot(totalRule, txs, today, 0)!;
    const totalInsight = getSmartBudgetInsight({
      rule: totalRule,
      snapshot: totalSnap,
      today,
      categories: DEFAULT_CATEGORIES,
    });
    expect(totalInsight.recentDailyAvg).toBe(40);
    expect(totalInsight.diagnosisBadge).toBe('近期节奏 ¥40/天');

    // Category budget only sums matching category within the 7-day window: (140 + 70) / 7 = 30
    const foodRule = makeRule({
      id: 'rule_food',
      categoryId: 'cat_exp_food',
      amount: 2000,
    });
    const foodSnap = getBudgetRuleSnapshot(foodRule, txs, today, 0)!;
    const foodInsight = getSmartBudgetInsight({
      rule: foodRule,
      snapshot: foodSnap,
      today,
      categories: DEFAULT_CATEGORIES,
    });
    expect(foodInsight.recentDailyAvg).toBe(30);
    expect(foodInsight.diagnosisBadge).toBe('近期节奏 ¥30/天');

    // Ended historical period (offset = -1 -> November 2026) keeps settlement copy & null badge
    const endedTxs = [makeTx('nov1', '2026-11-15', 1200, 'cat_exp_food')];
    const endedSnap = getBudgetRuleSnapshot(totalRule, endedTxs, today, -1)!;
    const endedInsight = getSmartBudgetInsight({
      rule: totalRule,
      snapshot: endedSnap,
      today,
      categories: DEFAULT_CATEGORIES,
    });
    expect(endedInsight.recentDailyAvg).toBeNull();
    expect(endedInsight.diagnosisBadge).toBeNull();
    expect(endedInsight.diagnosisText).toBe('本周期共花费 ¥1,200 · 结余 ¥1,800');
    expect(endedInsight.yesterdayHasNoExpense).toBe(false);
  });

  it('narrows recentDailyAvg window to elapsedDays when fewer than 7 days have elapsed', () => {
    const rule = makeRule({ amount: 3000 });
    // Day 1: 0 spent -> recentDailyAvg = 0
    const day1Snap = getBudgetRuleSnapshot(rule, [], '2026-12-01', 0)!;
    const day1Insight = getSmartBudgetInsight({
      rule,
      snapshot: day1Snap,
      today: '2026-12-01',
      categories: DEFAULT_CATEGORIES,
    });
    expect(day1Insight.recentDailyAvg).toBe(0);
    expect(day1Insight.diagnosisBadge).toBe('近期节奏 ¥0/天');

    // Day 4: window narrows to 4 days (Dec 1..Dec 4); spent 150 -> 150 / 4 = 37.5
    const txs = [
      makeTx('prev_m', '2026-11-30', 999, 'cat_exp_food'),
      makeTx('d1', '2026-12-01', 100, 'cat_exp_food'),
      makeTx('d4', '2026-12-04', 50, 'cat_exp_food'),
    ];
    const day4Snap = getBudgetRuleSnapshot(rule, txs, '2026-12-04', 0)!;
    const day4Insight = getSmartBudgetInsight({
      rule,
      snapshot: day4Snap,
      today: '2026-12-04',
      categories: DEFAULT_CATEGORIES,
    });
    expect(day4Insight.recentDailyAvg).toBe(37.5);
    expect(day4Insight.diagnosisBadge).toBe('近期节奏 ¥37.50/天');
  });

  it('sets yesterdayHasNoExpense accurately for 0 vs >=1 matching expenses yesterday', () => {
    const totalRule = makeRule({ amount: 3100 });
    const foodRule = makeRule({
      id: 'rule_food',
      categoryId: 'cat_exp_food',
      amount: 1550,
    });

    // Day 1 -> yesterday metric hidden, yesterdayHasNoExpense must be false
    const day1Snap = getBudgetRuleSnapshot(totalRule, [], '2026-12-01', 0)!;
    const day1Insight = getSmartBudgetInsight({
      rule: totalRule,
      snapshot: day1Snap,
      today: '2026-12-01',
      categories: DEFAULT_CATEGORIES,
    });
    expect(day1Insight.yesterdayHasNoExpense).toBe(false);

    // Day 3 (Dec 3), yesterday = Dec 2: no expenses on Dec 2 (only income on Dec 2 + expense on Dec 1)
    const zeroYesterdayTxs = [
      makeTx('d1', '2026-12-01', 100, 'cat_exp_food'),
      makeTx('inc2', '2026-12-02', 500, 'cat_inc_salary', 'income'),
      makeTx('d3', '2026-12-03', 30, 'cat_exp_food'),
    ];
    const zeroSnap = getBudgetRuleSnapshot(
      totalRule,
      zeroYesterdayTxs,
      '2026-12-03',
      0,
    )!;
    const zeroInsight = getSmartBudgetInsight({
      rule: totalRule,
      snapshot: zeroSnap,
      today: '2026-12-03',
      categories: DEFAULT_CATEGORIES,
    });
    expect(zeroInsight.yesterdayAllowance).toBe(100);
    expect(zeroInsight.yesterdaySpent).toBe(0);
    expect(zeroInsight.yesterdaySaved).toBe(100);
    expect(zeroInsight.yesterdayStatus).toBe('saved');
    expect(zeroInsight.yesterdayLabel).toBe('昨日省下 ¥100');
    expect(zeroInsight.yesterdayHasNoExpense).toBe(true);

    // Category scope: transport expense on Dec 2 counts for total budget (>= 1), but 0 for food budget
    const otherCatTxs = [
      makeTx('tr2', '2026-12-02', 25, 'cat_exp_transport'),
    ];
    const totalWithOtherCatSnap = getBudgetRuleSnapshot(
      totalRule,
      otherCatTxs,
      '2026-12-03',
      0,
    )!;
    const totalWithOtherCatInsight = getSmartBudgetInsight({
      rule: totalRule,
      snapshot: totalWithOtherCatSnap,
      today: '2026-12-03',
      categories: DEFAULT_CATEGORIES,
    });
    expect(totalWithOtherCatInsight.yesterdayHasNoExpense).toBe(false);

    const foodWithOtherCatSnap = getBudgetRuleSnapshot(
      foodRule,
      otherCatTxs,
      '2026-12-03',
      0,
    )!;
    const foodWithOtherCatInsight = getSmartBudgetInsight({
      rule: foodRule,
      snapshot: foodWithOtherCatSnap,
      today: '2026-12-03',
      categories: DEFAULT_CATEGORIES,
    });
    expect(foodWithOtherCatInsight.yesterdayHasNoExpense).toBe(true);
    expect(foodWithOtherCatInsight.yesterdaySaved).toBe(51.67);
  });
});

describe('budgetSmart: live dailyRemaining even-split & getBudgetDailyRhythm', () => {
  it('computes dailyRemaining via live even-split (remaining / remainingDays) across active, overspend, edit, upcoming, and ended states', () => {
    // Dec has 31 days; today = Dec 2 -> elapsedDays = 2, remainingDays = 30
    const today = '2026-12-02';
    const baseRule = makeRule({ amount: 3100 });

    // 1. Normal active state: spent 100 (Dec 1) + 35 (Dec 2) = 135 -> remaining = 2965
    // dailyRemaining = roundMoney(2965 / 30) = 98.83
    const normalTxs = [
      makeTx('d1', '2026-12-01', 100, 'cat_exp_food'),
      makeTx('d2', '2026-12-02', 35, 'cat_exp_drink'),
    ];
    const normalSnap = getBudgetRuleSnapshot(baseRule, normalTxs, today, 0)!;
    const normalInsight = getSmartBudgetInsight({
      rule: baseRule,
      snapshot: normalSnap,
      today,
      categories: DEFAULT_CATEGORIES,
    });
    expect(normalSnap.remaining).toBe(2965);
    expect(normalSnap.remainingDays).toBe(30);
    expect(normalInsight.dailyRemaining).toBe(98.83);
    expect(normalInsight.dailyRemaining).toBe(normalSnap.dailyRemaining);

    // 2. Single-day heavy spend while total budget still has remaining:
    // spent 100 + 142.5 = 242.5 -> remaining = 2857.5 -> dailyRemaining = roundMoney(2857.5 / 30) = 95.25
    const todayHeavyTxs = [
      makeTx('d1', '2026-12-01', 100, 'cat_exp_food'),
      makeTx('d2', '2026-12-02', 142.5, 'cat_exp_shopping'),
    ];
    const todayHeavySnap = getBudgetRuleSnapshot(
      baseRule,
      todayHeavyTxs,
      today,
      0,
    )!;
    const todayHeavyInsight = getSmartBudgetInsight({
      rule: baseRule,
      snapshot: todayHeavySnap,
      today,
      categories: DEFAULT_CATEGORIES,
    });
    expect(todayHeavySnap.remaining).toBe(2857.5);
    expect(todayHeavyInsight.dailyRemaining).toBe(95.25);

    // 3. Mid-cycle budget edit (3100 -> 4600): remaining = 4357.5 -> 4357.5 / 30 = 145.25
    const editedRule = makeRule({ amount: 4600 });
    const editedSnap = getBudgetRuleSnapshot(
      editedRule,
      todayHeavyTxs,
      today,
      0,
    )!;
    const editedInsight = getSmartBudgetInsight({
      rule: editedRule,
      snapshot: editedSnap,
      today,
      categories: DEFAULT_CATEGORIES,
    });
    expect(editedInsight.dailyRemaining).toBe(145.25);

    // 4. Overall budget overbudget (remaining <= 0): dailyRemaining strictly 0
    const budgetOverTxs = [
      makeTx('d1', '2026-12-01', 2000, 'cat_exp_shopping'),
      makeTx('d2', '2026-12-02', 1250, 'cat_exp_food'),
    ];
    const budgetOverSnap = getBudgetRuleSnapshot(
      baseRule,
      budgetOverTxs,
      today,
      0,
    )!;
    const budgetOverInsight = getSmartBudgetInsight({
      rule: baseRule,
      snapshot: budgetOverSnap,
      today,
      categories: DEFAULT_CATEGORIES,
    });
    expect(budgetOverSnap.remaining).toBe(-150);
    expect(budgetOverInsight.dailyRemaining).toBe(0);

    // 5. Historical ended period (remainingDays = 0): dailyRemaining strictly 0
    const endedSnap = getBudgetRuleSnapshot(baseRule, [], today, -1)!;
    const endedInsight = getSmartBudgetInsight({
      rule: baseRule,
      snapshot: endedSnap,
      today,
      categories: DEFAULT_CATEGORIES,
    });
    expect(endedSnap.status).toBe('ended');
    expect(endedInsight.dailyRemaining).toBe(0);

    // 6. Upcoming custom cycle (remaining = 500, remainingDays = 5): dailyRemaining = 100
    const upcomingRule = makeRule({
      id: 'rule_upcoming',
      period: 'cycle',
      amount: 500,
      customStartDate: '2026-12-10',
      customEndDate: '2026-12-14',
    });
    const upcomingSnap = getBudgetRuleSnapshot(upcomingRule, [], today, 0)!;
    const upcomingInsight = getSmartBudgetInsight({
      rule: upcomingRule,
      snapshot: upcomingSnap,
      today,
      categories: DEFAULT_CATEGORIES,
    });
    expect(upcomingSnap.status).toBe('upcoming');
    expect(upcomingInsight.dailyRemaining).toBe(100);
  });

  it('keeps home 7-day rhythm strip strictly inside current period for elapsedDays < 7, >= 7, and short cycles', () => {
    const monthlyRule = makeRule({ amount: 3100 });
    const txsWithPriorMonth = [
      // Prior month transaction must never appear in Dec rhythm
      makeTx('nov30', '2026-11-30', 999, 'cat_exp_shopping'),
      makeTx('dec01', '2026-12-01', 50, 'cat_exp_food'),
      makeTx('dec03', '2026-12-03', 120, 'cat_exp_drink'),
    ];

    // Elapsed 3 days (< 7): starts strictly on Dec 1..Dec 7; Dec 4..7 are future placeholders
    const earlySnap = getBudgetRuleSnapshot(
      monthlyRule,
      txsWithPriorMonth,
      '2026-12-03',
      0,
    )!;
    const earlyRhythm = getBudgetDailyRhythm({
      snapshot: earlySnap,
      today: '2026-12-03',
      categories: DEFAULT_CATEGORIES,
    });
    expect(earlyRhythm.days).toHaveLength(31);
    expect(earlyRhythm.recent7Days.map((d) => d.date)).toEqual([
      '2026-12-01',
      '2026-12-02',
      '2026-12-03',
      '2026-12-04',
      '2026-12-05',
      '2026-12-06',
      '2026-12-07',
    ]);
    expect(earlyRhythm.recent7Days[0].status).toBe('saved');
    expect(earlyRhythm.recent7Days[1].status).toBe('empty');
    expect(earlyRhythm.recent7Days[2].isToday).toBe(true);
    expect(earlyRhythm.recent7Days[2].status).toBe('over');
    expect(earlyRhythm.recent7Days[3].status).toBe('future');
    expect(earlyRhythm.recent7Days[6].status).toBe('future');

    // Elapsed 10 days (>= 7): trailing 7 days ending today (Dec 4..Dec 10)
    const midSnap = getBudgetRuleSnapshot(
      monthlyRule,
      txsWithPriorMonth,
      '2026-12-10',
      0,
    )!;
    const midRhythm = getBudgetDailyRhythm({
      snapshot: midSnap,
      today: '2026-12-10',
      categories: DEFAULT_CATEGORIES,
    });
    expect(midRhythm.recent7Days.map((d) => d.date)).toEqual([
      '2026-12-04',
      '2026-12-05',
      '2026-12-06',
      '2026-12-07',
      '2026-12-08',
      '2026-12-09',
      '2026-12-10',
    ]);
    expect(midRhythm.recent7Days[6].isToday).toBe(true);

    // Custom 5-day cycle (< 7 total days): shows exact 5 days
    const shortRule = makeRule({
      id: 'rule_short',
      period: 'cycle',
      amount: 500,
      customStartDate: '2026-12-01',
      customEndDate: '2026-12-05',
    });
    const shortSnap = getBudgetRuleSnapshot(shortRule, [], '2026-12-02', 0)!;
    const shortRhythm = getBudgetDailyRhythm({
      snapshot: shortSnap,
      today: '2026-12-02',
      categories: DEFAULT_CATEGORIES,
    });
    expect(shortRhythm.recent7Days).toHaveLength(5);
    expect(shortRhythm.recent7Days[0].date).toBe('2026-12-01');
    expect(shortRhythm.recent7Days[4].date).toBe('2026-12-05');
  });

  it('resolves topCategoryEmoji, topCategoryEmojis (0, 1, 2, 3+ categories capped at 2), and saved/over/empty/future statuses', () => {
    const rule = makeRule({
      period: 'cycle',
      amount: 500,
      customStartDate: '2026-12-01',
      customEndDate: '2026-12-05',
    });
    // 5-day cycle, budget 500; today = Dec 4
    // Day 1 (Dec 1): allowance = 500 / 5 = 100. 2 categories: food 30 + shopping 50 = 80 (<= 100 -> 'saved', top 2 = ['🛍️', '🍴'])
    // Day 2 (Dec 2): allowance = (500 - 80) / 4 = 105. 0 txs -> 'empty', topCategoryEmojis = []
    // Day 3 (Dec 3): allowance = (500 - 80) / 3 = 140. 1 category (2 txs of drink 25 + 15 = 40 <= 140 -> 'saved', top = ['☕'])
    // Day 4 (Dec 4, today): allowance = (500 - 120) / 2 = 190. 3 categories: food (100+80=180), transport (40), shopping (20) -> total 240 > 190 -> 'over', top 2 = ['🍴', '🚄']
    // Day 5 (Dec 5, future): 'future', topCategoryEmojis = []
    const txs = [
      makeTx('d1_a', '2026-12-01', 30, 'cat_exp_food'),
      makeTx('d1_b', '2026-12-01', 50, 'cat_exp_shopping'),
      makeTx('d3_a', '2026-12-03', 25, 'cat_exp_drink'),
      makeTx('d3_b', '2026-12-03', 15, 'cat_exp_drink'),
      makeTx('d4_a', '2026-12-04', 100, 'cat_exp_food'),
      makeTx('d4_b', '2026-12-04', 80, 'cat_exp_food'),
      makeTx('d4_c', '2026-12-04', 40, 'cat_exp_transport'),
      makeTx('d4_d', '2026-12-04', 20, 'cat_exp_shopping'),
    ];
    const snap = getBudgetRuleSnapshot(rule, txs, '2026-12-04', 0)!;
    const rhythm = getBudgetDailyRhythm({
      snapshot: snap,
      today: '2026-12-04',
      categories: DEFAULT_CATEGORIES,
    });

    expect(rhythm.days).toHaveLength(5);

    // Day 1: 2 categories -> ordered by daily spend desc
    expect(rhythm.days[0].dayAllowance).toBe(100);
    expect(rhythm.days[0].spent).toBe(80);
    expect(rhythm.days[0].txCount).toBe(2);
    expect(rhythm.days[0].topCategoryEmoji).toBe('🛍️');
    expect(rhythm.days[0].topCategoryEmojis).toEqual(['🛍️', '🍴']);
    expect(rhythm.days[0].status).toBe('saved');
    expect(rhythm.days[0].isPast).toBe(true);

    // Day 2: 0 categories (empty)
    expect(rhythm.days[1].dayAllowance).toBe(105);
    expect(rhythm.days[1].spent).toBe(0);
    expect(rhythm.days[1].txCount).toBe(0);
    expect(rhythm.days[1].topCategoryEmoji).toBeNull();
    expect(rhythm.days[1].topCategoryEmojis).toEqual([]);
    expect(rhythm.days[1].status).toBe('empty');

    // Day 3: 1 category (multiple transactions of same category -> length 1)
    expect(rhythm.days[2].dayAllowance).toBe(140);
    expect(rhythm.days[2].spent).toBe(40);
    expect(rhythm.days[2].txCount).toBe(2);
    expect(rhythm.days[2].topCategoryEmoji).toBe('☕');
    expect(rhythm.days[2].topCategoryEmojis).toEqual(['☕']);
    expect(rhythm.days[2].status).toBe('saved');

    // Day 4 (today): 3 categories -> strictly capped at top 2 ('🍴' 180, '🚄' 40; '🛍️' 20 dropped)
    expect(rhythm.days[3].dayAllowance).toBe(190);
    expect(rhythm.days[3].spent).toBe(240);
    expect(rhythm.days[3].txCount).toBe(4);
    expect(rhythm.days[3].topCategoryEmoji).toBe('🍴');
    expect(rhythm.days[3].topCategoryEmojis).toEqual(['🍴', '🚄']);
    expect(rhythm.days[3].status).toBe('over');
    expect(rhythm.days[3].isToday).toBe(true);

    // Day 5 (future): 0 categories
    expect(rhythm.days[4].isFuture).toBe(true);
    expect(rhythm.days[4].status).toBe('future');
    expect(rhythm.days[4].topCategoryEmoji).toBeNull();
    expect(rhythm.days[4].topCategoryEmojis).toEqual([]);
  });
});

describe('budgetSmart: budget global linkage (isSameBudgetPeriod, getCategoryAllocationSummary, getBudgetFormAllocationHint)', () => {
  const sampleCycle: BudgetCycle = {
    id: 'cycle_nov_dec',
    name: '11.28 - 12.28',
    startDate: '2026-11-28',
    endDate: '2026-12-28',
    initialBudget: 2000,
    createdAt: 1700000000000,
  };

  it('isSameBudgetPeriod matches custom cycle dates, implicit cycle fallback, and recurring startDay accurately', () => {
    // Custom cycles: exact start & end dates
    expect(
      isSameBudgetPeriod(
        {
          period: 'cycle',
          customStartDate: '2026-11-28',
          customEndDate: '2026-12-28',
        },
        {
          period: 'cycle',
          customStartDate: '2026-11-28',
          customEndDate: '2026-12-28',
        },
      ),
    ).toBe(true);

    expect(
      isSameBudgetPeriod(
        {
          period: 'cycle',
          customStartDate: '2026-11-28',
          customEndDate: '2026-12-27',
        },
        {
          period: 'cycle',
          customStartDate: '2026-11-28',
          customEndDate: '2026-12-28',
        },
      ),
    ).toBe(false);

    // Implicit living cycle total rule matched against explicit custom cycle category rule
    const implicitTotal = createImplicitCycleBudgetRule(sampleCycle);
    expect(
      isSameBudgetPeriod(
        {
          period: 'cycle',
          customStartDate: '2026-11-28',
          customEndDate: '2026-12-28',
        },
        implicitTotal,
        sampleCycle,
      ),
    ).toBe(true);
    expect(
      isSameBudgetPeriod(
        {
          period: 'cycle',
          customStartDate: '2026-12-01',
          customEndDate: '2026-12-31',
        },
        implicitTotal,
        sampleCycle,
      ),
    ).toBe(false);

    // Weekly / Monthly / Yearly startDay comparisons
    expect(
      isSameBudgetPeriod(
        { period: 'weekly', startDay: 1 },
        { period: 'weekly', startDay: 1 },
      ),
    ).toBe(true);
    expect(
      isSameBudgetPeriod(
        { period: 'weekly', startDay: 1 },
        { period: 'weekly', startDay: 5 },
      ),
    ).toBe(false);
    expect(
      isSameBudgetPeriod(
        { period: 'monthly', startDay: 15 },
        { period: 'monthly', startDay: 15 },
      ),
    ).toBe(true);
    expect(
      isSameBudgetPeriod(
        { period: 'monthly', startDay: 1 },
        { period: 'monthly', startDay: 15 },
      ),
    ).toBe(false);
    expect(
      isSameBudgetPeriod(
        { period: 'yearly', startDay: 4 },
        { period: 'yearly', startDay: 4 },
      ),
    ).toBe(true);
    expect(
      isSameBudgetPeriod({ period: 'daily' }, { period: 'daily' }),
    ).toBe(true);

    // Cross-period types always return false
    expect(
      isSameBudgetPeriod(
        { period: 'weekly', startDay: 1 },
        { period: 'monthly', startDay: 1 },
      ),
    ).toBe(false);
    expect(
      isSameBudgetPeriod(
        {
          period: 'cycle',
          customStartDate: '2026-12-01',
          customEndDate: '2026-12-31',
        },
        { period: 'monthly', startDay: 1 },
      ),
    ).toBe(false);

    // Invalid custom cycle range returns false even if activeCycle exists
    expect(
      isSameBudgetPeriod(
        {
          period: 'cycle',
          customStartDate: '2026-12-28',
          customEndDate: '2026-11-28',
        },
        implicitTotal,
        sampleCycle,
      ),
    ).toBe(false);
  });

  it('getCategoryAllocationSummary accumulates in create mode, replaces without double-counting in edit mode, and excludes cross-period rules', () => {
    const today = '2026-12-10';
    const totalRule = makeRule({
      id: 'rule_total',
      categoryId: null,
      period: 'monthly',
      startDay: 1,
      amount: 3000,
    });
    const totalSnapshot = getBudgetRuleSnapshot(totalRule, [], today, 0)!;

    const foodRule = makeRule({
      id: 'rule_food',
      categoryId: 'cat_exp_food',
      period: 'monthly',
      startDay: 1,
      amount: 800,
    });
    const drinkRule = makeRule({
      id: 'rule_drink',
      categoryId: 'cat_exp_drink',
      period: 'monthly',
      startDay: 1,
      amount: 300,
    });
    const weeklySnackRule = makeRule({
      id: 'rule_snack',
      categoryId: 'cat_exp_snack',
      period: 'weekly',
      startDay: 1,
      amount: 200,
    });
    const diffStartMonthlyRule = makeRule({
      id: 'rule_transport',
      categoryId: 'cat_exp_transport',
      period: 'monthly',
      startDay: 15,
      amount: 400,
    });
    const categoryRules = [
      foodRule,
      drinkRule,
      weeklySnackRule,
      diffStartMonthlyRule,
    ];

    // Baseline summary (no preview): only food (800) + drink (300) = 1100
    const baseSummary = getCategoryAllocationSummary({
      totalRule,
      totalSnapshot,
      categoryRules,
    });
    expect(baseSummary.samePeriodCount).toBe(2);
    expect(baseSummary.allocatedTotal).toBe(1100);
    expect(baseSummary.unallocatedRemaining).toBe(1900);

    // Create mode preview (same period, +500): 1100 + 500 = 1600
    const createSummary = getCategoryAllocationSummary({
      totalRule,
      totalSnapshot,
      categoryRules,
      preview: {
        period: 'monthly',
        startDay: 1,
        amount: 500,
      },
    });
    expect(createSummary.samePeriodCount).toBe(3);
    expect(createSummary.allocatedTotal).toBe(1600);
    expect(createSummary.unallocatedRemaining).toBe(1400);

    // Edit mode preview: editing foodRule (800 -> 1200) must replace 800, NOT double count
    const editSummary = getCategoryAllocationSummary({
      totalRule,
      totalSnapshot,
      categoryRules,
      editingRuleId: foodRule.id,
      preview: {
        period: 'monthly',
        startDay: 1,
        amount: 1200,
      },
    });
    expect(editSummary.samePeriodCount).toBe(2);
    expect(editSummary.allocatedTotal).toBe(1500);
    expect(editSummary.unallocatedRemaining).toBe(1500);

    // Edit mode switching period to cross-period: foodRule removed from same-period pool -> only drink (300)
    const editCrossSummary = getCategoryAllocationSummary({
      totalRule,
      totalSnapshot,
      categoryRules,
      editingRuleId: foodRule.id,
      preview: {
        period: 'weekly',
        startDay: 1,
        amount: 500,
      },
    });
    expect(editCrossSummary.samePeriodCount).toBe(1);
    expect(editCrossSummary.allocatedTotal).toBe(300);
    expect(editCrossSummary.unallocatedRemaining).toBe(2700);

    // Implicit living cycle total rule with matching custom cycle category rules
    const implicitTotal = createImplicitCycleBudgetRule(sampleCycle);
    const implicitSnap = getBudgetRuleSnapshot(implicitTotal, [], today, 0, {
      cycles: [sampleCycle],
      activeCycleId: sampleCycle.id,
      useCycleInitialBudget: true,
    })!;
    const cycleCatRule = makeRule({
      id: 'rule_cycle_food',
      categoryId: 'cat_exp_food',
      period: 'cycle',
      amount: 879,
      customStartDate: '2026-11-28',
      customEndDate: '2026-12-28',
    });
    const cycleSummary = getCategoryAllocationSummary({
      totalRule: implicitTotal,
      totalSnapshot: implicitSnap,
      categoryRules: [cycleCatRule],
      activeCycle: sampleCycle,
    });
    expect(cycleSummary.samePeriodCount).toBe(1);
    expect(cycleSummary.allocatedTotal).toBe(879);
    expect(cycleSummary.unallocatedRemaining).toBe(1121);
  });

  it('getBudgetFormAllocationHint handles headroom, typo over-budget warning, mid-cycle non-false-alarm, and total remaining limit', () => {
    const today = '2026-12-15';
    const totalRule = makeRule({
      id: 'rule_total',
      categoryId: null,
      period: 'monthly',
      startDay: 1,
      amount: 2000,
    });

    // Returns null for total budget form or when no total budget exists
    const emptyTotalSnap = getBudgetRuleSnapshot(totalRule, [], today, 0)!;
    expect(
      getBudgetFormAllocationHint({
        categoryId: null,
        totalRule,
        totalSnapshot: emptyTotalSnap,
        categoryRules: [],
        preview: { period: 'monthly', startDay: 1, amount: 2000 },
        transactions: [],
        today,
      }),
    ).toBeNull();
    expect(
      getBudgetFormAllocationHint({
        categoryId: 'cat_exp_food',
        totalRule: null,
        totalSnapshot: null,
        categoryRules: [],
        preview: { period: 'monthly', startDay: 1, amount: 500 },
        transactions: [],
        today,
      }),
    ).toBeNull();

    // 1. Normal headroom hint (same period): Total 2000, existing Food 679, input 200 -> 1121 left
    const existingFood = makeRule({
      id: 'rule_food',
      categoryId: 'cat_exp_food',
      period: 'monthly',
      startDay: 1,
      amount: 679,
    });
    const normalHint = getBudgetFormAllocationHint({
      categoryId: 'cat_exp_drink',
      totalRule,
      totalSnapshot: emptyTotalSnap,
      categoryRules: [existingFood],
      preview: { period: 'monthly', startDay: 1, amount: 200 },
      transactions: [],
      today,
    });
    expect(normalHint).toEqual({
      text: '总预算还可分配 ¥1,121',
      tone: 'neutral',
    });

    // 2. Single-entry typo (typing 2000 instead of 200 when existing is 679 -> allocated 2679 > 2000)
    const typoHint = getBudgetFormAllocationHint({
      categoryId: 'cat_exp_drink',
      totalRule,
      totalSnapshot: emptyTotalSnap,
      categoryRules: [existingFood],
      preview: { period: 'monthly', startDay: 1, amount: 2000 },
      transactions: [],
      today,
    });
    expect(typoHint).toEqual({
      text: '已超出总预算 ¥679',
      tone: 'danger',
    });

    // Single-entry typo with zero existing category rules (total 1500, typing 2000 -> over 500)
    const smallerTotalRule = makeRule({ amount: 1500 });
    const smallerTotalSnap = getBudgetRuleSnapshot(
      smallerTotalRule,
      [],
      today,
      0,
    )!;
    expect(
      getBudgetFormAllocationHint({
        categoryId: 'cat_exp_drink',
        totalRule: smallerTotalRule,
        totalSnapshot: smallerTotalSnap,
        categoryRules: [],
        preview: { period: 'monthly', startDay: 1, amount: 2000 },
        transactions: [],
        today,
      }),
    ).toEqual({
      text: '已超出总预算 ¥500',
      tone: 'danger',
    });

    // 3. Mid-cycle creation MUST NOT false-alarm when category already spent part of total!
    // Total = 2000. Already spent 1100 on Food + 380.03 on Shopping = 1480.03 -> totalRemaining = 519.97.
    // Creating Food budget = 1400: projectedCatRemaining = 1400 - 1100 = 300 <= 519.97 -> neutral headroom!
    const midCycleTxs: Transaction[] = [
      makeTx('t1', '2026-12-03', 1100, 'cat_exp_food'),
      makeTx('t2', '2026-12-08', 380.03, 'cat_exp_shopping'),
    ];
    const midTotalSnap = getBudgetRuleSnapshot(
      totalRule,
      midCycleTxs,
      today,
      0,
    )!;
    expect(midTotalSnap.remaining).toBe(519.97);

    const midCycleNoFalseAlarm = getBudgetFormAllocationHint({
      categoryId: 'cat_exp_food',
      totalRule,
      totalSnapshot: midTotalSnap,
      categoryRules: [],
      preview: { period: 'monthly', startDay: 1, amount: 1400 },
      transactions: midCycleTxs,
      today,
    });
    expect(midCycleNoFalseAlarm).toEqual({
      text: '总预算还可分配 ¥600',
      tone: 'neutral',
    });

    // 4. Projected category remaining exceeds total remaining (same period, within total budget allocation):
    // Drink has spent 0; setting Drink = 600 -> allocated 600 <= 2000, but projected 600 > totalRemaining 519.97!
    const exceedRemainingSamePeriod = getBudgetFormAllocationHint({
      categoryId: 'cat_exp_drink',
      totalRule,
      totalSnapshot: midTotalSnap,
      categoryRules: [],
      preview: { period: 'monthly', startDay: 1, amount: 600 },
      transactions: midCycleTxs,
      today,
    });
    expect(exceedRemainingSamePeriod).toEqual({
      text: '超出总预算当前剩余 ¥519.97',
      tone: 'warning',
    });

    // Cross-period (weekly Drink = 600 > totalRemaining 519.97 -> warning; weekly Drink = 200 <= 519.97 -> null)
    expect(
      getBudgetFormAllocationHint({
        categoryId: 'cat_exp_drink',
        totalRule,
        totalSnapshot: midTotalSnap,
        categoryRules: [],
        preview: { period: 'weekly', startDay: 1, amount: 600 },
        transactions: midCycleTxs,
        today,
      }),
    ).toEqual({
      text: '超出总预算当前剩余 ¥519.97',
      tone: 'warning',
    });
    expect(
      getBudgetFormAllocationHint({
        categoryId: 'cat_exp_drink',
        totalRule,
        totalSnapshot: midTotalSnap,
        categoryRules: [],
        preview: { period: 'weekly', startDay: 1, amount: 200 },
        transactions: midCycleTxs,
        today,
      }),
    ).toBeNull();

    // 5. Total budget already overdrawn (totalRemaining <= 0)
    const overdrawnTxs = [makeTx('ov1', '2026-12-05', 2200, 'cat_exp_shopping')];
    const overdrawnTotalSnap = getBudgetRuleSnapshot(
      totalRule,
      overdrawnTxs,
      today,
      0,
    )!;
    expect(overdrawnTotalSnap.remaining).toBe(-200);
    expect(
      getBudgetFormAllocationHint({
        categoryId: 'cat_exp_drink',
        totalRule,
        totalSnapshot: overdrawnTotalSnap,
        categoryRules: [],
        preview: { period: 'monthly', startDay: 1, amount: 300 },
        transactions: overdrawnTxs,
        today,
      }),
    ).toEqual({
      text: '当前总预算已超支',
      tone: 'danger',
    });
    expect(
      getBudgetFormAllocationHint({
        categoryId: 'cat_exp_drink',
        totalRule,
        totalSnapshot: overdrawnTotalSnap,
        categoryRules: [],
        preview: { period: 'weekly', startDay: 1, amount: 100 },
        transactions: overdrawnTxs,
        today,
      }),
    ).toEqual({
      text: '当前总预算已超支',
      tone: 'danger',
    });
  });
});
