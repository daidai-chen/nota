import { useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { X } from 'lucide-react';
import type { Transaction, TransactionType } from '../types/ledger';
import {
  addDays,
  diffDays,
  formatMoney,
  parseDateString,
  roundMoney,
} from '../core/budget';
import { formatDayHeadingWithWeekday } from '../core/search';
import {
  buildNaturalWeekBuckets,
  computeProjectedPeriodExpense,
  getWeekStartMonday,
  listYearMonthsInRange,
  resolveExpenseChartGranularity,
  type ExpenseChartGranularity,
} from '../core/statsPeriod';
import { EMPTY_STATE_COPY } from './EmptyState';
import { SquircleSurface } from './SquircleSurface';

const CARD_SQUIRCLE_RADIUS = 36;
const WEEKDAY_SHORT_LABELS = ['一', '二', '三', '四', '五', '六', '日'] as const;
const PLOT_HEIGHT = 132;

export interface CapsuleBucketDetail {
  mode: ExpenseChartGranularity;
  transactionType: TransactionType;
  key: string;
  startDate: string;
  endDate: string;
  label: string;
  amount: number;
  averageExpense: number;
  avgPrefix: '日均' | '周均' | '月均';
}

export interface CapsuleTrendChartProps {
  startDate: string;
  endDate: string;
  today?: string;
  transactions: Transaction[];
  transactionType?: TransactionType;
  granularity?: 'auto' | ExpenseChartGranularity;
  activeBucketKey?: string | null;
  /** Hide the daily average floating pill when the parent page already displays the same daily average */
  hideDailyAverageLabel?: boolean;
  filterCategoryId?: string | null;
  filterCategoryName?: string | null;
  onClearFilter?: () => void;
  onSelectBucketDetail?: (detail: CapsuleBucketDetail) => void;
}

interface ChartBucket {
  key: string; // "YYYY-MM-DD" (day), "YYYY-MM-DD..YYYY-MM-DD" (week), "YYYY-MM" (month)
  startDate: string;
  endDate: string;
  label: string;
  tickLabel: string;
  amount: number;
  index: number;
}

function getMonthBoundsInScope(
  ym: string,
  scopeStart: string,
  scopeEnd: string,
): { startDate: string; endDate: string } {
  const [yearStr, monthStr] = ym.split('-');
  const year = Number(yearStr);
  const month = Number(monthStr);
  const lastDay = new Date(year, month, 0).getDate();
  const monthStart = `${ym}-01`;
  const monthEnd = `${ym}-${String(lastDay).padStart(2, '0')}`;
  return {
    startDate: monthStart < scopeStart ? scopeStart : monthStart,
    endDate: monthEnd > scopeEnd ? scopeEnd : monthEnd,
  };
}

function getSparseTickIndices(totalCount: number): number[] {
  if (totalCount <= 0) return [];
  if (totalCount <= 3) {
    return Array.from({ length: totalCount }, (_, i) => i);
  }
  if (totalCount <= 10) {
    const mid = Math.floor((totalCount - 1) / 2);
    return Array.from(new Set([0, mid, totalCount - 1])).sort((a, b) => a - b);
  }
  const idx1 = Math.round((totalCount - 1) / 3);
  const idx2 = Math.round(((totalCount - 1) * 2) / 3);
  return Array.from(new Set([0, idx1, idx2, totalCount - 1])).sort(
    (a, b) => a - b,
  );
}

interface CapsuleLayoutSpec {
  gapClass: string;
  gapPx: number;
  radiusClass: string;
  radiusPx: number;
  singleBarWidthClass?: string;
}

function getCapsuleLayoutSpec(
  mode: ExpenseChartGranularity,
  totalCount: number,
): CapsuleLayoutSpec {
  if (totalCount <= 1) {
    return {
      gapClass: 'gap-0',
      gapPx: 0,
      radiusClass: 'rounded-[14px]',
      radiusPx: 14,
      singleBarWidthClass: 'w-[48px]',
    };
  }
  if (mode === 'week') {
    return {
      gapClass: 'gap-2.5',
      gapPx: 10,
      radiusClass: 'rounded-[14px]',
      radiusPx: 14,
    };
  }
  if (mode === 'month') {
    if (totalCount <= 12) {
      return {
        gapClass: 'gap-1.5',
        gapPx: 6,
        radiusClass: 'rounded-[10px]',
        radiusPx: 10,
      };
    }
    return {
      gapClass: 'gap-1',
      gapPx: 4,
      radiusClass: 'rounded-[6px]',
      radiusPx: 6,
    };
  }
  // mode === 'day' (2..14 days)
  if (totalCount <= 7) {
    return {
      gapClass: 'gap-2',
      gapPx: 8,
      radiusClass: 'rounded-[14px]',
      radiusPx: 14,
    };
  }
  return {
    gapClass: 'gap-1.5',
    gapPx: 6,
    radiusClass: 'rounded-[10px]',
    radiusPx: 10,
  };
}

export function CapsuleTrendChart({
  startDate,
  endDate,
  today,
  transactions,
  transactionType = 'expense',
  granularity = 'auto',
  activeBucketKey = null,
  hideDailyAverageLabel = false,
  filterCategoryId = null,
  filterCategoryName = null,
  onClearFilter,
  onSelectBucketDetail,
}: CapsuleTrendChartProps) {
  const isIncome = transactionType === 'income';
  const effectiveMode = resolveExpenseChartGranularity(
    startDate,
    endDate,
    granularity,
  );

  const {
    buckets,
    totalPeriodExpense,
    averageExpense,
    scaleMax,
    hasExpense,
    usePerColumnTicks,
  } = useMemo(() => {
    if (!startDate || !endDate || endDate < startDate) {
      return {
        buckets: [] as ChartBucket[],
        totalPeriodExpense: 0,
        averageExpense: 0,
        scaleMax: 0,
        hasExpense: false,
        usePerColumnTicks: false,
      };
    }

    if (effectiveMode === 'month') {
      const yearMonths = listYearMonthsInRange(startDate, endDate);
      if (yearMonths.length === 0) {
        return {
          buckets: [] as ChartBucket[],
          totalPeriodExpense: 0,
          averageExpense: 0,
          scaleMax: 0,
          hasExpense: false,
          usePerColumnTicks: false,
        };
      }

      const multiYear =
        yearMonths[0].slice(0, 4) !==
        yearMonths[yearMonths.length - 1].slice(0, 4);

      const amountByMonth = new Map<string, number>();
      for (const tx of transactions) {
        if (tx.type !== transactionType || tx.amount <= 0) continue;
        if (tx.date < startDate || tx.date > endDate) continue;
        if (filterCategoryId && tx.categoryId !== filterCategoryId) continue;
        const ym = tx.date.slice(0, 7);
        amountByMonth.set(
          ym,
          roundMoney((amountByMonth.get(ym) ?? 0) + tx.amount),
        );
      }

      const list: ChartBucket[] = [];
      let totalExpense = 0;
      let monthsWithExpense = 0;
      let maxMonthExpense = 0;
      const showPerColumn = !multiYear && yearMonths.length <= 12;

      yearMonths.forEach((ym, i) => {
        const [yearStr, monthStr] = ym.split('-');
        const monthNum = Number(monthStr);
        const shortYear = yearStr.slice(-2);
        const amount = roundMoney(amountByMonth.get(ym) ?? 0);
        if (amount > 0) {
          totalExpense = roundMoney(totalExpense + amount);
          monthsWithExpense += 1;
          if (amount > maxMonthExpense) maxMonthExpense = amount;
        }
        const bounds = getMonthBoundsInScope(ym, startDate, endDate);
        list.push({
          key: ym,
          startDate: bounds.startDate,
          endDate: bounds.endDate,
          label: `${yearStr}年${monthNum}月`,
          tickLabel: multiYear
            ? `${shortYear}.${monthNum}`
            : yearMonths.length <= 6
              ? `${monthNum}月`
              : `${monthNum}`,
          amount,
          index: i,
        });
      });

      const avg =
        monthsWithExpense > 0
          ? roundMoney(totalExpense / monthsWithExpense)
          : 0;

      return {
        buckets: list,
        totalPeriodExpense: totalExpense,
        averageExpense: avg,
        scaleMax: Math.max(maxMonthExpense, avg),
        hasExpense: monthsWithExpense > 0,
        usePerColumnTicks: showPerColumn,
      };
    }

    if (effectiveMode === 'week') {
      const weekBuckets = buildNaturalWeekBuckets(
        startDate,
        endDate,
        transactions,
        filterCategoryId,
        transactionType,
      );

      let totalExpense = 0;
      let weeksWithExpense = 0;
      let maxWeekExpense = 0;

      const list: ChartBucket[] = weekBuckets.map((bucket) => {
        if (bucket.amount > 0) {
          totalExpense = roundMoney(totalExpense + bucket.amount);
          weeksWithExpense += 1;
          if (bucket.amount > maxWeekExpense) maxWeekExpense = bucket.amount;
        }
        return {
          ...bucket,
          label:
            bucket.startDate === bucket.endDate
              ? formatDayHeadingWithWeekday(bucket.startDate)
              : bucket.label,
        };
      });

      const avg =
        weeksWithExpense > 0 ? roundMoney(totalExpense / weeksWithExpense) : 0;

      return {
        buckets: list,
        totalPeriodExpense: totalExpense,
        averageExpense: avg,
        scaleMax: Math.max(maxWeekExpense, avg),
        hasExpense: weeksWithExpense > 0,
        usePerColumnTicks: true,
      };
    }

    // Daily mode (single day or <= 14 days)
    const totalDays = diffDays(startDate, endDate) + 1;
    if (totalDays <= 0) {
      return {
        buckets: [] as ChartBucket[],
        totalPeriodExpense: 0,
        averageExpense: 0,
        scaleMax: 0,
        hasExpense: false,
        usePerColumnTicks: false,
      };
    }

    const isNaturalMonSunWeek =
      totalDays === 7 && startDate === getWeekStartMonday(startDate);

    const amountByDate = new Map<string, number>();
    for (const tx of transactions) {
      if (tx.type !== transactionType || tx.amount <= 0) continue;
      if (tx.date < startDate || tx.date > endDate) continue;
      if (filterCategoryId && tx.categoryId !== filterCategoryId) continue;
      amountByDate.set(
        tx.date,
        roundMoney((amountByDate.get(tx.date) ?? 0) + tx.amount),
      );
    }

    const list: ChartBucket[] = [];
    let totalExpense = 0;
    let daysWithExpense = 0;
    let maxDayExpense = 0;

    for (let i = 0; i < totalDays; i++) {
      const date = addDays(startDate, i);
      const amount = roundMoney(amountByDate.get(date) ?? 0);
      if (amount > 0) {
        totalExpense = roundMoney(totalExpense + amount);
        daysWithExpense += 1;
        if (amount > maxDayExpense) maxDayExpense = amount;
      }
      const { month, day } = parseDateString(date);
      const tickLabel = isNaturalMonSunWeek
        ? WEEKDAY_SHORT_LABELS[i]
        : `${month}/${day}`;

      list.push({
        key: date,
        startDate: date,
        endDate: date,
        label: formatDayHeadingWithWeekday(date),
        tickLabel,
        amount,
        index: i,
      });
    }

    const avg =
      daysWithExpense > 0 ? roundMoney(totalExpense / daysWithExpense) : 0;

    return {
      buckets: list,
      totalPeriodExpense: totalExpense,
      averageExpense: avg,
      scaleMax: Math.max(maxDayExpense, avg),
      hasExpense: daysWithExpense > 0,
      usePerColumnTicks: totalDays >= 2 && totalDays <= 7,
    };
  }, [
    startDate,
    endDate,
    transactions,
    transactionType,
    filterCategoryId,
    effectiveMode,
  ]);

  const projectedExpense = useMemo(
    () =>
      isIncome
        ? null
        : computeProjectedPeriodExpense(
            startDate,
            endDate,
            today,
            totalPeriodExpense,
          ),
    [isIncome, startDate, endDate, today, totalPeriodExpense],
  );

  const isSingleBucket = buckets.length === 1;
  const layoutSpec = useMemo(
    () => getCapsuleLayoutSpec(effectiveMode, buckets.length),
    [effectiveMode, buckets.length],
  );
  const sparseTickIndices = useMemo(
    () => getSparseTickIndices(buckets.length),
    [buckets.length],
  );

  const plotAreaRef = useRef<HTMLDivElement | null>(null);
  const [plotWidth, setPlotWidth] = useState(0);

  useLayoutEffect(() => {
    const el = plotAreaRef.current;
    if (!el) return;
    const measure = () => setPlotWidth(el.clientWidth);
    measure();
    if (typeof ResizeObserver !== 'undefined') {
      const observer = new ResizeObserver(measure);
      observer.observe(el);
      return () => observer.disconnect();
    }
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, [hasExpense]);

  const columnWidthPx = useMemo(() => {
    if (isSingleBucket) return 48;
    if (plotWidth <= 0 || buckets.length <= 0) {
      return layoutSpec.radiusPx * 2;
    }
    return Math.max(
      12,
      (plotWidth - layoutSpec.gapPx * (buckets.length - 1)) / buckets.length,
    );
  }, [isSingleBucket, plotWidth, buckets.length, layoutSpec.gapPx, layoutSpec.radiusPx]);

  // Minimum non-zero bar height >= bar width (capped cleanly on wide 4-week bars) so rounded corners never pinch into a lens
  const minBarHeightPx = Math.max(
    layoutSpec.radiusPx * 2,
    Math.min(Math.round(columnWidthPx), 42),
  );

  const getBarHeightPx = (amount: number): number => {
    if (amount <= 0 || scaleMax <= 0) return 0;
    return Math.max(
      minBarHeightPx,
      Math.round((amount / scaleMax) * PLOT_HEIGHT),
    );
  };

  const avgHeightPx =
    hasExpense && scaleMax > 0
      ? Math.max(10, Math.round((averageExpense / scaleMax) * PLOT_HEIGHT))
      : 0;

  const avgPillBottomPx = Math.max(
    11,
    Math.min(PLOT_HEIGHT - 11, avgHeightPx),
  );

  const typeWord = isIncome ? '收入' : '支出';

  const chartTitle =
    effectiveMode === 'month'
      ? `每月${typeWord}`
      : effectiveMode === 'week'
        ? `每周${typeWord}`
        : `每天${typeWord}`;

  const avgPrefix: '日均' | '周均' | '月均' =
    effectiveMode === 'month'
      ? '月均'
      : effectiveMode === 'week'
        ? '周均'
        : '日均';

  const chartAriaLabel =
    effectiveMode === 'month'
      ? `每月${typeWord}柱状图`
      : effectiveMode === 'week'
        ? `每周${typeWord}柱状图`
        : `每天${typeWord}柱状图`;

  const hasActiveBucket = Boolean(
    activeBucketKey && buckets.some((b) => b.key === activeBucketKey),
  );

  const handleBarClick = (bucket: ChartBucket) => {
    onSelectBucketDetail?.({
      mode: effectiveMode,
      transactionType,
      key: bucket.key,
      startDate: bucket.startDate,
      endDate: bucket.endDate,
      label: bucket.label,
      amount: bucket.amount,
      averageExpense,
      avgPrefix,
    });
  };

  return (
    <SquircleSurface radius={CARD_SQUIRCLE_RADIUS} className="px-[18px] py-5">
      {/* Header: HomePage-aligned Semibold Title + Active Filter + In-Progress Projection */}
      <div className="flex items-center justify-between gap-2 mb-4">
        <div className="flex items-center gap-2 min-w-0">
          <h2 className="text-[16.5px] font-semibold text-[var(--text-primary)] tracking-tight shrink-0">
            {chartTitle}
          </h2>
          {filterCategoryName && (
            <button
              type="button"
              onClick={onClearFilter}
              aria-label={`清除${filterCategoryName}筛选`}
              className="relative before:content-[''] before:absolute before:-inset-y-3 before:-inset-x-1.5 inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-[var(--accent-bg)] text-[var(--accent-text)] text-[11px] font-medium shadow-sm active:opacity-80 transition-opacity max-w-[160px]"
            >
              <span className="truncate">{filterCategoryName}</span>
              <X className="w-3 h-3 shrink-0" />
            </button>
          )}
        </div>

        {projectedExpense !== null && (
          <span className="font-num text-[12.5px] font-medium text-[var(--text-secondary)] tabular-nums shrink-0">
            预计 ~¥{formatMoney(projectedExpense)}
          </span>
        )}
      </div>

      {!hasExpense || buckets.length === 0 ? (
        <div className="h-[132px] flex items-center justify-center">
          <p className="text-[15px] font-semibold tracking-[-0.01em] text-[var(--text-secondary)]">
            {isIncome ? EMPTY_STATE_COPY.noIncome : EMPTY_STATE_COPY.noExpense}
          </p>
        </div>
      ) : (
        <div>
          {/* Compact Capsule Plot Area: full-height tracks + direct tap-to-open sheet + straddling average line */}
          <div
            ref={plotAreaRef}
            className="relative w-full select-none"
            style={{ height: `${PLOT_HEIGHT}px` }}
          >
            {/* Horizontal dashed average line + Right-aligned straddling average capsule */}
            {!isSingleBucket && (
              <>
                <div
                  className="absolute inset-x-0 border-t border-dashed border-[var(--chart-guide-line)] pointer-events-none z-10"
                  style={{ bottom: `${avgHeightPx}px` }}
                  aria-hidden="true"
                />
                {!(hideDailyAverageLabel && effectiveMode === 'day') && (
                  <div
                    className="absolute right-0 pointer-events-none z-10 inline-flex items-baseline gap-1 px-2 py-0.5 rounded-full bg-[var(--bg-surface)] border border-[var(--border-hairline)] shadow-[var(--surface-shadow)]"
                    style={{
                      bottom: `${avgPillBottomPx}px`,
                      transform: 'translateY(50%)',
                    }}
                  >
                    <span className="text-[11px] font-medium text-[var(--text-secondary)] leading-none">
                      {avgPrefix}
                    </span>
                    <span className="font-num text-[11.5px] font-semibold text-[var(--text-primary)] tabular-nums leading-none">
                      ¥{formatMoney(averageExpense)}
                    </span>
                  </div>
                )}
              </>
            )}

            {/* Full-Height Capsule Tracks + Solid Monochrome Bars (tap directly to open detail sheet) */}
            <div
              className={`absolute inset-0 flex items-end ${
                isSingleBucket ? 'justify-center' : layoutSpec.gapClass
              }`}
              role="group"
              aria-label={chartAriaLabel}
            >
              {buckets.map((bucket) => {
                const isActive = activeBucketKey === bucket.key;
                const barHeightPx = getBarHeightPx(bucket.amount);

                return (
                  <button
                    key={bucket.key}
                    type="button"
                    aria-label={`查看 ${bucket.label} ${typeWord}明细，${typeWord} ¥${formatMoney(bucket.amount)}`}
                    aria-pressed={isActive}
                    onClick={() => handleBarClick(bucket)}
                    className={`${
                      isSingleBucket
                        ? `${layoutSpec.singleBarWidthClass ?? 'w-[48px]'} shrink-0`
                        : 'flex-1 min-w-0'
                    } h-full flex items-end justify-center cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-black/25 dark:focus-visible:ring-white/35 ${layoutSpec.radiusClass} group transition-transform duration-150 active:scale-[0.97] motion-reduce:transition-none motion-reduce:active:scale-100`}
                  >
                    <span
                      className={`w-full h-full ${layoutSpec.radiusClass} bg-[#EFEFF4] dark:bg-[#2C2C2E] overflow-hidden flex items-end transition-opacity duration-200 motion-reduce:transition-none ${
                        hasActiveBucket && !isActive ? 'opacity-45' : 'opacity-100'
                      }`}
                    >
                      {barHeightPx > 0 && (
                        <span
                          className={`block w-full ${layoutSpec.radiusClass} transition-all duration-200 motion-reduce:transition-none bg-[#111315] dark:bg-white group-active:opacity-80`}
                          style={{ height: `${barHeightPx}px` }}
                        />
                      )}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* X-Axis Ticks (omitted for clean single-day view; centered per-column for week/month/natural-week) */}
          {!isSingleBucket &&
            (usePerColumnTicks ? (
              <div
                className={`mt-2.5 flex items-center ${layoutSpec.gapClass}`}
              >
                {buckets.map((bucket) => {
                  const isActive = activeBucketKey === bucket.key;
                  return (
                    <span
                      key={bucket.key}
                      className={`flex-1 min-w-0 text-center text-[11px] font-normal tabular-nums leading-none whitespace-nowrap tracking-[-0.01em] transition-colors duration-150 motion-reduce:transition-none ${
                        isActive
                          ? 'text-[var(--text-primary)]'
                          : 'text-[var(--text-secondary)]'
                      }`}
                    >
                      {bucket.tickLabel}
                    </span>
                  );
                })}
              </div>
            ) : (
              <div className="relative h-4 mt-2.5">
                {sparseTickIndices.map((idx, pos) => {
                  const bucket = buckets[idx];
                  if (!bucket) return null;

                  const isFirst = pos === 0;
                  const isLast = pos === sparseTickIndices.length - 1;
                  const pct = ((idx + 0.5) / buckets.length) * 100;

                  let positionStyle: CSSProperties;
                  if (isFirst) {
                    positionStyle = { left: 0 };
                  } else if (isLast) {
                    positionStyle = { right: 0 };
                  } else {
                    positionStyle = {
                      left: `${pct}%`,
                      transform: 'translateX(-50%)',
                    };
                  }

                  return (
                    <span
                      key={bucket.key}
                      className="absolute top-0 text-[11px] font-normal text-[var(--text-secondary)] tabular-nums leading-none whitespace-nowrap"
                      style={positionStyle}
                    >
                      {bucket.tickLabel}
                    </span>
                  );
                })}
              </div>
            ))}
        </div>
      )}
    </SquircleSurface>
  );
}
