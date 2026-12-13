import type { Category, Transaction, TransactionType } from '../types/ledger';
import { roundMoney } from './budget';
import type { ResolvedTheme } from './theme';

export const DONUT_SIZE = 240;
export const DONUT_CENTER = DONUT_SIZE / 2; // 120
export const DONUT_OUTER_RADIUS = 105;
export const DONUT_INNER_RADIUS = 66; // 66 / 105 = 62.86%, ring thickness = 39 (40.3px rendered)
export const DONUT_MID_RADIUS = (DONUT_OUTER_RADIUS + DONUT_INNER_RADIUS) / 2; // 85.5
export const DONUT_PARALLEL_GAP_PX = 4;
export const DONUT_CORNER_RADIUS = 7;
export const DONUT_ICON_MIN_RATIO = 0.06;

const RANK_OPACITIES = [0.82, 0.62, 0.45, 0.3, 0.2] as const;
const MAX_PAD_SWEEP_RATIO = 0.42;
const MIN_EFFECTIVE_CORNER_RADIUS = 0.35;

/**
 * HIG-compliant high-contrast monochrome step palettes:
 * - Light L1 on #FFFFFF: all 6 steps >= 3.01:1
 * - Dark D1 on #1C1C1E:  all 6 steps >= 3.17:1
 */
export const DONUT_LIGHT_PALETTE = [
  '#111315',
  '#2E3238',
  '#4B525E',
  '#68707D',
  '#848C98',
  '#8E95A2',
] as const;

export const DONUT_DARK_PALETTE = [
  '#E5E5EA',
  '#B8B8C0',
  '#92929A',
  '#7A7A82',
  '#6C6C74',
  '#686870',
] as const;

export function getDonutSliceColor(
  rankIndex: number,
  theme: ResolvedTheme,
): string {
  const palette = theme === 'dark' ? DONUT_DARK_PALETTE : DONUT_LIGHT_PALETTE;
  const clamped = Math.max(0, Math.min(palette.length - 1, rankIndex));
  return palette[clamped];
}

export interface DonutGeometryOptions {
  cx?: number;
  cy?: number;
  outerRadius?: number;
  innerRadius?: number;
  gapPx?: number;
  cornerRadius?: number;
}

export interface CategoryDistributionItem {
  categoryId: string;
  category?: Category;
  amount: number;
  count: number;
  ratio: number; // 0..1
  rawPercent: number; // 0..100
  percentLabel: string; // e.g. "42.5" or "33.33"
  rank: number; // 0-based
  opacity: number;
  fillColor: string;
  showIcon: boolean;
  isFullCircle: boolean;
  /** Raw sector angular bounds in radians (-PI/2 = 12 o'clock, clockwise) */
  startAngle: number;
  endAngle: number;
  outerStartAngle: number;
  outerEndAngle: number;
  innerStartAngle: number;
  innerEndAngle: number;
  /** Effective rounded-corner radius actually applied after narrow-slice clamping */
  cornerRadius: number;
  path: string;
  iconX: number;
  iconY: number;
}

export interface CategoryDistributionResult {
  type: TransactionType;
  totalAmount: number;
  totalCount: number;
  items: CategoryDistributionItem[];
}

/**
 * Pure white frosted opacity-step palette by descending rank index.
 * Rank 1..5: 0.82, 0.62, 0.45, 0.30, 0.20
 * Rank 6+:   0.12 decaying smoothly down to minimum 0.08
 */
export function getDonutSliceOpacity(rankIndex: number): number {
  if (rankIndex < 0) return RANK_OPACITIES[0];
  if (rankIndex < RANK_OPACITIES.length) {
    return RANK_OPACITIES[rankIndex];
  }
  const decayed = 0.12 - (rankIndex - RANK_OPACITIES.length) * 0.02;
  return Math.max(0.08, Math.round(decayed * 100) / 100);
}

/**
 * Render category icon inside a slice only when share >= 6%.
 */
export function shouldShowSliceIcon(ratio: number): boolean {
  return ratio >= DONUT_ICON_MIN_RATIO - 1e-9;
}

/**
 * Format percentage as a whole integer ("59", "100"), showing "<1" for tiny non-zero shares.
 */
export function formatDistributionPercent(rawPercent: number): string {
  if (!Number.isFinite(rawPercent) || rawPercent <= 0) return '0';
  if (rawPercent >= 100 - 1e-9) return '100';
  const rounded = Math.round(rawPercent);
  if (rounded < 1) return '<1';
  return String(Math.min(99, rounded));
}

function fmt(val: number): string {
  return Number(val.toFixed(3)).toString();
}

function polarToCartesianRad(
  cx: number,
  cy: number,
  radius: number,
  angleRad: number,
): { x: number; y: number } {
  return {
    x: cx + radius * Math.cos(angleRad),
    y: cy + radius * Math.sin(angleRad),
  };
}

/**
 * Build a complete closed donut ring path (two 180° outer arcs CW + two 180° inner arcs CCW).
 * Prevents SVG arc degeneration when a single category accounts for 100%.
 */
export function buildFullDonutRingPath(
  cx: number,
  cy: number,
  outerRadius: number,
  innerRadius: number,
): string {
  const R = fmt(outerRadius);
  const r = fmt(innerRadius);
  const x = fmt(cx);
  const outerTopY = fmt(cy - outerRadius);
  const outerBotY = fmt(cy + outerRadius);
  const innerTopY = fmt(cy - innerRadius);
  const innerBotY = fmt(cy + innerRadius);

  return [
    `M ${x} ${outerTopY}`,
    `A ${R} ${R} 0 1 1 ${x} ${outerBotY}`,
    `A ${R} ${R} 0 1 1 ${x} ${outerTopY}`,
    'Z',
    `M ${x} ${innerTopY}`,
    `A ${r} ${r} 0 1 0 ${x} ${innerBotY}`,
    `A ${r} ${r} 0 1 0 ${x} ${innerTopY}`,
    'Z',
  ].join(' ');
}

/**
 * Compute outer/inner arc padding angles (in radians) for a strictly straight,
 * equal-width parallel gap between adjacent slices, with narrow-slice anti-inversion guard.
 */
export function computeParallelGapAngles(
  startAngle: number,
  endAngle: number,
  outerRadius: number,
  innerRadius: number,
  gapPx = DONUT_PARALLEL_GAP_PX,
): {
  outerStartAngle: number;
  outerEndAngle: number;
  innerStartAngle: number;
  innerEndAngle: number;
} {
  const sweep = Math.max(0, endAngle - startAngle);
  const maxPad = sweep * MAX_PAD_SWEEP_RATIO;

  const rawOuterPad =
    outerRadius > 0
      ? Math.asin(Math.min(0.9, gapPx / 2 / outerRadius))
      : 0;
  const rawInnerPad =
    innerRadius > 0
      ? Math.asin(Math.min(0.9, gapPx / 2 / innerRadius))
      : 0;

  const outerPad = Math.min(rawOuterPad, maxPad);
  const innerPad = Math.min(rawInnerPad, maxPad);

  return {
    outerStartAngle: startAngle + outerPad,
    outerEndAngle: endAngle - outerPad,
    innerStartAngle: startAngle + innerPad,
    innerEndAngle: endAngle - innerPad,
  };
}

/**
 * Build an SVG path for an annular sector with strictly straight parallel equal-width gaps
 * and smooth C1-tangent rounded corners on all 4 vertices.
 * For ultra-narrow slices, cornerRadius automatically converges down to 0 to prevent self-intersection.
 * Angles are in radians (-PI/2 = 12 o'clock, increasing clockwise).
 */
export function buildParallelGapDonutSlicePath(
  cx: number,
  cy: number,
  outerRadius: number,
  innerRadius: number,
  startAngle: number,
  endAngle: number,
  gapPx = DONUT_PARALLEL_GAP_PX,
  cornerRadius = DONUT_CORNER_RADIUS,
): {
  path: string;
  outerStartAngle: number;
  outerEndAngle: number;
  innerStartAngle: number;
  innerEndAngle: number;
  cornerRadius: number;
} {
  const sweep = endAngle - startAngle;
  if (sweep >= Math.PI * 2 - 1e-4) {
    return {
      path: buildFullDonutRingPath(cx, cy, outerRadius, innerRadius),
      outerStartAngle: startAngle,
      outerEndAngle: endAngle,
      innerStartAngle: startAngle,
      innerEndAngle: endAngle,
      cornerRadius: 0,
    };
  }

  const { outerStartAngle, outerEndAngle, innerStartAngle, innerEndAngle } =
    computeParallelGapAngles(
      startAngle,
      endAngle,
      outerRadius,
      innerRadius,
      gapPx,
    );

  // Determine the largest C1-tangent corner radius that avoids arc/wall inversion on narrow slices
  const halfGap = gapPx / 2;
  const halfSweep = Math.min(Math.PI / 2, Math.max(0, sweep / 2));
  const sinCap = Math.sin(halfSweep * 0.96);
  const cMaxWall = Math.max(0, (outerRadius - innerRadius) / 2 - 0.05);
  const cMaxOuter = Math.max(0, (sinCap * outerRadius - halfGap) / (1 + sinCap));
  const cMaxInner =
    sinCap < 0.999
      ? Math.max(0, (sinCap * innerRadius - halfGap) / (1 - sinCap))
      : cMaxWall;
  const effCorner = Math.max(
    0,
    Math.min(cornerRadius, cMaxWall, cMaxOuter, cMaxInner),
  );

  const R = fmt(outerRadius);
  const r = fmt(innerRadius);

  if (effCorner >= MIN_EFFECTIVE_CORNER_RADIUS) {
    const dPhiOuter = Math.asin((halfGap + effCorner) / (outerRadius - effCorner));
    const dPhiInner = Math.asin((halfGap + effCorner) / (innerRadius + effCorner));
    const dOuter = (outerRadius - effCorner) * Math.cos(dPhiOuter);
    const dInner = (innerRadius + effCorner) * Math.cos(dPhiInner);

    const phiOuterStart = startAngle + dPhiOuter;
    const phiOuterEnd = endAngle - dPhiOuter;
    const phiInnerStart = startAngle + dPhiInner;
    const phiInnerEnd = endAngle - dPhiInner;

    if (phiOuterEnd > phiOuterStart && phiInnerEnd > phiInnerStart && dOuter >= dInner) {
      const outerArcStart = polarToCartesianRad(cx, cy, outerRadius, phiOuterStart);
      const outerArcEnd = polarToCartesianRad(cx, cy, outerRadius, phiOuterEnd);
      const innerArcEnd = polarToCartesianRad(cx, cy, innerRadius, phiInnerEnd);
      const innerArcStart = polarToCartesianRad(cx, cy, innerRadius, phiInnerStart);

      // Exact wall tangency points on start edge (+halfGap CW from startAngle) & end edge (+halfGap CCW from endAngle)
      const cos0 = Math.cos(startAngle);
      const sin0 = Math.sin(startAngle);
      const cos1 = Math.cos(endAngle);
      const sin1 = Math.sin(endAngle);

      const outerStartWall = {
        x: cx + dOuter * cos0 - halfGap * sin0,
        y: cy + dOuter * sin0 + halfGap * cos0,
      };
      const innerStartWall = {
        x: cx + dInner * cos0 - halfGap * sin0,
        y: cy + dInner * sin0 + halfGap * cos0,
      };
      const outerEndWall = {
        x: cx + dOuter * cos1 + halfGap * sin1,
        y: cy + dOuter * sin1 - halfGap * cos1,
      };
      const innerEndWall = {
        x: cx + dInner * cos1 + halfGap * sin1,
        y: cy + dInner * sin1 - halfGap * cos1,
      };

      const outerLargeArc = phiOuterEnd - phiOuterStart > Math.PI ? 1 : 0;
      const innerLargeArc = phiInnerEnd - phiInnerStart > Math.PI ? 1 : 0;
      const cr = fmt(effCorner);

      const path = [
        `M ${fmt(outerArcStart.x)} ${fmt(outerArcStart.y)}`,
        `A ${R} ${R} 0 ${outerLargeArc} 1 ${fmt(outerArcEnd.x)} ${fmt(outerArcEnd.y)}`,
        `A ${cr} ${cr} 0 0 1 ${fmt(outerEndWall.x)} ${fmt(outerEndWall.y)}`,
        `L ${fmt(innerEndWall.x)} ${fmt(innerEndWall.y)}`,
        `A ${cr} ${cr} 0 0 1 ${fmt(innerArcEnd.x)} ${fmt(innerArcEnd.y)}`,
        `A ${r} ${r} 0 ${innerLargeArc} 0 ${fmt(innerArcStart.x)} ${fmt(innerArcStart.y)}`,
        `A ${cr} ${cr} 0 0 1 ${fmt(innerStartWall.x)} ${fmt(innerStartWall.y)}`,
        `L ${fmt(outerStartWall.x)} ${fmt(outerStartWall.y)}`,
        `A ${cr} ${cr} 0 0 1 ${fmt(outerArcStart.x)} ${fmt(outerArcStart.y)}`,
        'Z',
      ].join(' ');

      return {
        path,
        outerStartAngle,
        outerEndAngle,
        innerStartAngle,
        innerEndAngle,
        cornerRadius: effCorner,
      };
    }
  }

  const outerStart = polarToCartesianRad(cx, cy, outerRadius, outerStartAngle);
  const outerEnd = polarToCartesianRad(cx, cy, outerRadius, outerEndAngle);
  const innerEnd = polarToCartesianRad(cx, cy, innerRadius, innerEndAngle);
  const innerStart = polarToCartesianRad(cx, cy, innerRadius, innerStartAngle);

  const outerLargeArc = outerEndAngle - outerStartAngle > Math.PI ? 1 : 0;
  const innerLargeArc = innerEndAngle - innerStartAngle > Math.PI ? 1 : 0;

  const path = [
    `M ${fmt(outerStart.x)} ${fmt(outerStart.y)}`,
    `A ${R} ${R} 0 ${outerLargeArc} 1 ${fmt(outerEnd.x)} ${fmt(outerEnd.y)}`,
    `L ${fmt(innerEnd.x)} ${fmt(innerEnd.y)}`,
    `A ${r} ${r} 0 ${innerLargeArc} 0 ${fmt(innerStart.x)} ${fmt(innerStart.y)}`,
    'Z',
  ].join(' ');

  return {
    path,
    outerStartAngle,
    outerEndAngle,
    innerStartAngle,
    innerEndAngle,
    cornerRadius: 0,
  };
}

/**
 * Aggregate scoped transactions by category for a given transaction type ('expense' | 'income'),
 * sort descending by amount, and compute frosted opacity-step donut geometry with parallel gaps.
 */
export function buildCategoryDistribution(
  transactions: Transaction[],
  categories: Category[],
  type: TransactionType,
  options: DonutGeometryOptions = {},
): CategoryDistributionResult {
  const cx = options.cx ?? DONUT_CENTER;
  const cy = options.cy ?? DONUT_CENTER;
  const outerRadius = options.outerRadius ?? DONUT_OUTER_RADIUS;
  const innerRadius = options.innerRadius ?? DONUT_INNER_RADIUS;
  const midRadius = (outerRadius + innerRadius) / 2;
  const gapPx = options.gapPx ?? DONUT_PARALLEL_GAP_PX;
  const cornerRadius = options.cornerRadius ?? DONUT_CORNER_RADIUS;

  const categoryMap = new Map(categories.map((c) => [c.id, c]));
  const grouped = new Map<string, { amount: number; count: number }>();

  let totalRaw = 0;
  let totalCount = 0;
  for (const tx of transactions) {
    if (tx.type !== type || tx.amount <= 0) continue;
    const prev = grouped.get(tx.categoryId) ?? { amount: 0, count: 0 };
    grouped.set(tx.categoryId, {
      amount: roundMoney(prev.amount + tx.amount),
      count: prev.count + 1,
    });
    totalRaw += tx.amount;
    totalCount += 1;
  }

  const totalAmount = roundMoney(totalRaw);
  if (totalAmount <= 0 || grouped.size === 0) {
    return { type, totalAmount: 0, totalCount: 0, items: [] };
  }

  const sorted = Array.from(grouped.entries())
    .map(([categoryId, info]) => ({
      categoryId,
      category: categoryMap.get(categoryId),
      amount: info.amount,
      count: info.count,
    }))
    .sort((a, b) => {
      if (b.amount !== a.amount) return b.amount - a.amount;
      if (b.count !== a.count) return b.count - a.count;
      return a.categoryId.localeCompare(b.categoryId);
    });

  const isSingle = sorted.length === 1;
  const startBase = -Math.PI / 2;
  const fullEnd = startBase + Math.PI * 2;
  let cursorAngle = startBase;

  const items: CategoryDistributionItem[] = sorted.map((entry, index) => {
    const ratio = entry.amount / totalAmount;
    const rawPercent = ratio * 100;
    const opacity = getDonutSliceOpacity(index);
    const fillColor = `rgba(255, 255, 255, ${opacity})`;
    const showIcon = shouldShowSliceIcon(ratio);

    if (isSingle) {
      const iconPos = polarToCartesianRad(cx, cy, midRadius, startBase);
      return {
        ...entry,
        ratio: 1,
        rawPercent: 100,
        percentLabel: formatDistributionPercent(100),
        rank: index,
        opacity,
        fillColor,
        showIcon: true,
        isFullCircle: true,
        startAngle: startBase,
        endAngle: fullEnd,
        outerStartAngle: startBase,
        outerEndAngle: fullEnd,
        innerStartAngle: startBase,
        innerEndAngle: fullEnd,
        cornerRadius: 0,
        path: buildFullDonutRingPath(cx, cy, outerRadius, innerRadius),
        iconX: iconPos.x,
        iconY: iconPos.y,
      };
    }

    const rawSweep = ratio * Math.PI * 2;
    const startAngle = cursorAngle;
    const endAngle =
      index === sorted.length - 1 ? fullEnd : cursorAngle + rawSweep;
    cursorAngle = endAngle;

    const sliceGeom = buildParallelGapDonutSlicePath(
      cx,
      cy,
      outerRadius,
      innerRadius,
      startAngle,
      endAngle,
      gapPx,
      cornerRadius,
    );

    const midAngle = (startAngle + endAngle) / 2;
    const iconPos = polarToCartesianRad(cx, cy, midRadius, midAngle);

    return {
      ...entry,
      ratio,
      rawPercent,
      percentLabel: formatDistributionPercent(rawPercent),
      rank: index,
      opacity,
      fillColor,
      showIcon,
      isFullCircle: false,
      startAngle,
      endAngle,
      outerStartAngle: sliceGeom.outerStartAngle,
      outerEndAngle: sliceGeom.outerEndAngle,
      innerStartAngle: sliceGeom.innerStartAngle,
      innerEndAngle: sliceGeom.innerEndAngle,
      cornerRadius: sliceGeom.cornerRadius,
      path: sliceGeom.path,
      iconX: iconPos.x,
      iconY: iconPos.y,
    };
  });

  return {
    type,
    totalAmount,
    totalCount,
    items,
  };
}
