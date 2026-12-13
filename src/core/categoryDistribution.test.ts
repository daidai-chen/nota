import { describe, expect, it } from 'vitest';
import { DEFAULT_CATEGORIES, type Transaction } from '../types/ledger';
import {
  DONUT_CENTER,
  DONUT_CORNER_RADIUS,
  DONUT_DARK_PALETTE,
  DONUT_INNER_RADIUS,
  DONUT_LIGHT_PALETTE,
  DONUT_OUTER_RADIUS,
  DONUT_PARALLEL_GAP_PX,
  buildCategoryDistribution,
  formatDistributionPercent,
  getDonutSliceColor,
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

  it('returns HIG-compliant high-contrast monochrome step palettes for light and dark themes', () => {
    const contrastRatio = (fgHex: string, bgHex: string): number => {
      const toLum = (hex: string) => {
        const clean = hex.replace('#', '');
        const rgb = [0, 2, 4].map((offset) => {
          const c = parseInt(clean.slice(offset, offset + 2), 16) / 255;
          return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
        });
        return 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2];
      };
      const l1 = toLum(fgHex);
      const l2 = toLum(bgHex);
      return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
    };

    expect(DONUT_LIGHT_PALETTE).toEqual([
      '#111315',
      '#2E3238',
      '#4B525E',
      '#68707D',
      '#848C98',
      '#8E95A2',
    ]);
    expect(DONUT_DARK_PALETTE).toEqual([
      '#E5E5EA',
      '#B8B8C0',
      '#92929A',
      '#7A7A82',
      '#6C6C74',
      '#686870',
    ]);

    // Every monochrome slice color must meet >= 3:1 WCAG non-text contrast on its surface card
    for (const color of DONUT_LIGHT_PALETTE) {
      expect(contrastRatio(color, '#FFFFFF')).toBeGreaterThanOrEqual(3);
    }
    for (const color of DONUT_DARK_PALETTE) {
      expect(contrastRatio(color, '#1C1C1E')).toBeGreaterThanOrEqual(3);
    }

    expect(getDonutSliceColor(0, 'light')).toBe('#111315');
    expect(getDonutSliceColor(3, 'light')).toBe('#68707D');
    expect(getDonutSliceColor(9, 'light')).toBe('#8E95A2');

    expect(getDonutSliceColor(0, 'dark')).toBe('#E5E5EA');
    expect(getDonutSliceColor(3, 'dark')).toBe('#7A7A82');
    expect(getDonutSliceColor(9, 'dark')).toBe('#686870');
  });

  it('uses balanced ring geometry (inner/outer ratio ~60%-66%) with rounded-corner arcs that safely clamp on narrow slices', () => {
    const ratio = DONUT_INNER_RADIUS / DONUT_OUTER_RADIUS;
    expect(ratio).toBeGreaterThanOrEqual(0.6);
    expect(ratio).toBeLessThanOrEqual(0.66);

    const txs = [
      makeTx('e1', 'cat_exp_food', 600, 'expense'), // 60% -> full rounded corners
      makeTx('e2', 'cat_exp_shopping', 370, 'expense'), // 37% -> full rounded corners
      makeTx('e3', 'cat_exp_transport', 28, 'expense'), // 2.8% -> clamped smaller rounded corners
      makeTx('e4', 'cat_exp_other', 2, 'expense'), // 0.2% -> converges cleanly to 0 without NaN
    ];

    const res = buildCategoryDistribution(txs, DEFAULT_CATEGORIES, 'expense');
    const [wide, medium, narrow, sliver] = res.items;

    // Wide & medium slices get full cornerRadius and 6 SVG arc commands (outer + inner + 4 rounded corners)
    expect(wide.cornerRadius).toBeCloseTo(DONUT_CORNER_RADIUS, 3);
    expect(wide.path.match(/\bA\b/g)?.length).toBe(6);
    expect(medium.cornerRadius).toBeCloseTo(DONUT_CORNER_RADIUS, 3);
    expect(medium.path.match(/\bA\b/g)?.length).toBe(6);

    // Narrow 2.8% slice scales corner radius down cleanly without self-intersection
    expect(narrow.cornerRadius).toBeGreaterThan(0);
    expect(narrow.cornerRadius).toBeLessThan(DONUT_CORNER_RADIUS);
    expect(narrow.path.match(/\bA\b/g)?.length).toBe(6);

    // Ultra-narrow 0.2% sliver falls back cleanly to cornerRadius 0 with 2 arcs and zero NaN
    expect(sliver.cornerRadius).toBe(0);
    expect(sliver.path.match(/\bA\b/g)?.length).toBe(2);
    for (const item of res.items) {
      expect(item.path).not.toContain('NaN');
    }
  });

  it('shows icons only on slices with >= 6% share', () => {
    expect(shouldShowSliceIcon(0.06)).toBe(true);
    expect(shouldShowSliceIcon(0.08)).toBe(true);
    expect(shouldShowSliceIcon(0.25)).toBe(true);
    expect(shouldShowSliceIcon(0.0599)).toBe(false);
    expect(shouldShowSliceIcon(0)).toBe(false);
  });

  it('formats percentages as rounded integers with <1 for tiny non-zero shares', () => {
    expect(formatDistributionPercent(100)).toBe('100');
    expect(formatDistributionPercent(59.41)).toBe('59');
    expect(formatDistributionPercent(42.5)).toBe('43');
    expect(formatDistributionPercent(33.3333)).toBe('33');
    expect(formatDistributionPercent(0.4)).toBe('<1');
    expect(formatDistributionPercent(0.001)).toBe('<1');
    expect(formatDistributionPercent(0)).toBe('0');
  });

  it('handles single 100% category with a complete closed ring path (no collapsed arc)', () => {
    const result = buildCategoryDistribution(
      [makeTx('t1', 'cat_exp_food', 158.15, 'expense')],
      DEFAULT_CATEGORIES,
      'expense',
    );

    expect(result.totalAmount).toBe(158.15);
    expect(result.totalCount).toBe(1);
    expect(result.items).toHaveLength(1);
    const [only] = result.items;
    expect(only.isFullCircle).toBe(true);
    expect(only.opacity).toBe(0.82);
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
    expect(expenseRes.totalCount).toBe(6);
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
