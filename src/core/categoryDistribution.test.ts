import { describe, expect, it } from 'vitest';
import { DEFAULT_CATEGORIES, type Transaction } from '../types/ledger';
import {
  DONUT_CENTER,
  DONUT_INNER_RADIUS,
  DONUT_OUTER_RADIUS,
  DONUT_PARALLEL_GAP_PX,
  buildCategoryDistribution,
  formatDistributionPercent,
  getDonutIconColor,
  getDonutSliceOpacity,
  shouldShowSliceIcon,
} from './categoryDistribution';

function makeTx(
  id: string,
  categoryId: string,
  amount: number,
  type: 'expense' | 'income' = 'expense',
): Transaction {
  return {
    id,
    type,
    amount,
    categoryId,
    note: '',
    date: '2026-12-02',
    createdAt: 1_700_000_000_000,
  };
}

describe('categoryDistribution', () => {
  it('computes pure white frosted opacity step palette and floor at 0.08', () => {
    expect(getDonutSliceOpacity(0)).toBe(0.82);
    expect(getDonutSliceOpacity(1)).toBe(0.62);
    expect(getDonutSliceOpacity(2)).toBe(0.45);
    expect(getDonutSliceOpacity(3)).toBe(0.3);
    expect(getDonutSliceOpacity(4)).toBe(0.2);
    expect(getDonutSliceOpacity(5)).toBe(0.12);
    expect(getDonutSliceOpacity(6)).toBe(0.1);
    expect(getDonutSliceOpacity(7)).toBe(0.08);
    expect(getDonutSliceOpacity(12)).toBe(0.08);
  });

  it('auto-inverts icon color at opacity >= 0.55 threshold', () => {
    expect(getDonutIconColor(0.82)).toBe('var(--theme-ink)');
    expect(getDonutIconColor(0.62)).toBe('var(--theme-ink)');
    expect(getDonutIconColor(0.55)).toBe('var(--theme-ink)');
    expect(getDonutIconColor(0.45)).toBe('rgba(255, 255, 255, 0.92)');
    expect(getDonutIconColor(0.12)).toBe('rgba(255, 255, 255, 0.92)');
  });

  it('shows icons only on slices with >= 10% share', () => {
    expect(shouldShowSliceIcon(0.1)).toBe(true);
    expect(shouldShowSliceIcon(0.25)).toBe(true);
    expect(shouldShowSliceIcon(0.0999)).toBe(false);
    expect(shouldShowSliceIcon(0)).toBe(false);
  });

  it('formats percentages cleanly with 1-2 decimal places', () => {
    expect(formatDistributionPercent(100)).toBe('100.0');
    expect(formatDistributionPercent(42.5)).toBe('42.5');
    expect(formatDistributionPercent(33.3333)).toBe('33.33');
    expect(formatDistributionPercent(0.04)).toBe('0.04');
    expect(formatDistributionPercent(0.001)).toBe('0.01');
  });

  it('handles single 100% category with a complete closed ring path (no collapsed arc)', () => {
    const result = buildCategoryDistribution(
      [makeTx('t1', 'cat_exp_food', 158.15, 'expense')],
      DEFAULT_CATEGORIES,
      'expense',
    );

    expect(result.totalAmount).toBe(158.15);
    expect(result.items).toHaveLength(1);
    const [only] = result.items;
    expect(only.isFullCircle).toBe(true);
    expect(only.opacity).toBe(0.82);
    expect(only.iconColor).toBe('var(--theme-ink)');
    expect(only.showIcon).toBe(true);
    expect(only.path.match(/\bA\b/g)?.length).toBe(4);
    expect(only.iconX).toBeCloseTo(DONUT_CENTER, 3);
    expect(only.iconY).toBeCloseTo(
      DONUT_CENTER - (DONUT_OUTER_RADIUS + DONUT_INNER_RADIUS) / 2,
      3,
    );
  });

  it('returns empty distribution when scoped transactions have no matching type', () => {
    const txs = [makeTx('t1', 'cat_exp_food', 50, 'expense')];
    const incomeResult = buildCategoryDistribution(
      txs,
      DEFAULT_CATEGORIES,
      'income',
    );
    expect(incomeResult.totalAmount).toBe(0);
    expect(incomeResult.items).toEqual([]);
  });

  it('draws strictly parallel equal-width straight gaps from inner to outer ring and guards tiny slices', () => {
    const txs = [
      makeTx('e1', 'cat_exp_food', 500, 'expense'),
      makeTx('e2', 'cat_exp_food', 100, 'expense'), // 600 (60%)
      makeTx('e3', 'cat_exp_shopping', 250, 'expense'), // 25%
      makeTx('e4', 'cat_exp_transport', 100, 'expense'), // 10%
      makeTx('e5', 'cat_exp_fun', 48, 'expense'), // 4.8%
      makeTx('e6', 'cat_exp_other', 2, 'expense'), // 0.2% (tiny slice)
      makeTx('i1', 'cat_inc_parttime', 800, 'income'),
    ];

    const expenseRes = buildCategoryDistribution(
      txs,
      DEFAULT_CATEGORIES,
      'expense',
    );

    expect(expenseRes.totalAmount).toBe(1000);
    expect(expenseRes.items.map((i) => i.categoryId)).toEqual([
      'cat_exp_food',
      'cat_exp_shopping',
      'cat_exp_transport',
      'cat_exp_fun',
      'cat_exp_other',
    ]);
    expect(expenseRes.items.map((i) => i.showIcon)).toEqual([
      true,
      true,
      true,
      false,
      false,
    ]);
    expect(expenseRes.items.map((i) => i.iconColor)).toEqual([
      'var(--theme-ink)',
      'var(--theme-ink)',
      'rgba(255, 255, 255, 0.92)',
      'rgba(255, 255, 255, 0.92)',
      'rgba(255, 255, 255, 0.92)',
    ]);

    // Verify no slice ever inverts (even the 0.2% tiny slice)
    for (const item of expenseRes.items) {
      expect(item.outerEndAngle).toBeGreaterThan(item.outerStartAngle);
      expect(item.innerEndAngle).toBeGreaterThan(item.innerStartAngle);
      expect(item.isFullCircle).toBe(false);
    }

    // Verify exact parallel 3px gap at both outer and inner rings between slice 0 and slice 1
    const s0 = expenseRes.items[0];
    const s1 = expenseRes.items[1];
    const outerGapChord =
      2 *
      DONUT_OUTER_RADIUS *
      Math.sin((s1.outerStartAngle - s0.outerEndAngle) / 2);
    const innerGapChord =
      2 *
      DONUT_INNER_RADIUS *
      Math.sin((s1.innerStartAngle - s0.innerEndAngle) / 2);

    expect(outerGapChord).toBeCloseTo(DONUT_PARALLEL_GAP_PX, 3);
    expect(innerGapChord).toBeCloseTo(DONUT_PARALLEL_GAP_PX, 3);
    // Inner angular pad must be strictly larger than outer angular pad to keep edges parallel
    const outerPad0 = s0.endAngle - s0.outerEndAngle;
    const innerPad0 = s0.endAngle - s0.innerEndAngle;
    expect(innerPad0).toBeGreaterThan(outerPad0);

    const incomeRes = buildCategoryDistribution(
      txs,
      DEFAULT_CATEGORIES,
      'income',
    );
    expect(incomeRes.totalAmount).toBe(800);
    expect(incomeRes.items).toHaveLength(1);
    expect(incomeRes.items[0].categoryId).toBe('cat_inc_parttime');
  });
});
