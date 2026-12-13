import {
  useCallback,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import { ChevronRight, X } from 'lucide-react';
import type { Transaction, TransactionType } from '../types/ledger';
import {
  addDays,
  diffDays,
  formatMoney,
  parseDateString,
  roundMoney,
} from '../core/budget';
import {
  listYearMonthsInRange,
  shouldUseMonthlyChart,
} from '../core/statsPeriod';
import { EMPTY_STATE_COPY } from './EmptyState';
import { SquircleSurface } from './SquircleSurface';

const CARD_SQUIRCLE_RADIUS = 36;

export interface DailyExpenseChartProps {
  startDate: string;
  endDate: string;
  transactions: Transaction[];
  transactionType?: TransactionType;
  granularity?: 'auto' | 'day' | 'month';
  /** Hide the average floating pill when the parent page already displays the same daily/monthly average */
  hideAverageLabel?: boolean;
  filterCategoryId?: string | null;
  filterCategoryName?: string | null;
  onClearFilter?: () => void;
  onSelectDayDetail?: (date: string) => void;
  onSelectMonthDetail?: (yearMonth: string) => void;
}

interface ChartBucket {
  key: string; // "YYYY-MM-DD" in day mode, "YYYY-MM" in month mode
  label: string;
  tickLabel: string;
  amount: number;
  index: number;
}

const TOP_RESERVE = 72;
const PLOT_HEIGHT = 120;
const CHART_HEIGHT = TOP_RESERVE + PLOT_HEIGHT;

function formatMonthDay(dateStr: string): string {
  const { month, day } = parseDateString(dateStr);
  return `${month}月${day}日`;
}

function formatCompactMonthDay(dateStr: string): string {
  const { month, day } = parseDateString(dateStr);
  return `${month}/${day}`;
}

function getXAxisTickIndices(totalCount: number, isMonthly: boolean): number[] {
  if (totalCount <= 0) return [];
  if (totalCount <= 4 || (isMonthly && totalCount <= 6)) {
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

function getBarMinHeightPx(totalCount: number): number {
  if (totalCount === 1) return 20;
  if (totalCount <= 7) return 14;
  if (totalCount <= 14) return 12;
  if (totalCount <= 24) return 7;
  if (totalCount <= 35) return 5;
  return 4;
}

function getBarShapeClass(totalCount: number): string {
  if (totalCount === 1) return 'w-[34px] rounded-t-[10px]';
  if (totalCount <= 7) return 'w-[14px] rounded-t-full';
  if (totalCount <= 14) return 'w-[12px] rounded-t-full';
  if (totalCount <= 24) return 'w-[7px] rounded-t-full';
  if (totalCount <= 35) return 'w-[5px] rounded-t-full';
  return 'w-[70%] max-w-[4px] min-w-[2px] rounded-t-full';
}

export function DailyExpenseChart({
  startDate,
  endDate,
  transactions,
  transactionType = 'expense',
  granularity = 'auto',
  hideAverageLabel = false,
  filterCategoryId = null,
  filterCategoryName = null,
  onClearFilter,
  onSelectDayDetail,
  onSelectMonthDetail,
}: DailyExpenseChartProps) {
  const isIncome = transactionType === 'income';
  const typeWord = isIncome ? '收入' : '支出';
  const isMonthly = shouldUseMonthlyChart(startDate, endDate, granularity);
  const scopeKey = `${startDate}|${endDate}|${isMonthly ? 'm' : 'd'}|${transactionType}|${filterCategoryId ?? ''}`;

  const { buckets, averageExpense, scaleMax, hasExpense, defaultSelectedKey } =
    useMemo(() => {
      if (!startDate || !endDate || endDate < startDate) {
        return {
          buckets: [] as ChartBucket[],
          averageExpense: 0,
          scaleMax: 0,
          hasExpense: false,
          defaultSelectedKey: null as string | null,
        };
      }

      if (isMonthly) {
        const yearMonths = listYearMonthsInRange(startDate, endDate);
        if (yearMonths.length === 0) {
          return {
            buckets: [] as ChartBucket[],
            averageExpense: 0,
            scaleMax: 0,
            hasExpense: false,
            defaultSelectedKey: null as string | null,
          };
        }

        const multiYear =
          yearMonths[0].slice(0, 4) !==
          yearMonths[yearMonths.length - 1].slice(0, 4);

        const expenseByMonth = new Map<string, number>();
        for (const tx of transactions) {
          if (tx.type !== transactionType) continue;
          if (tx.date < startDate || tx.date > endDate) continue;
          if (filterCategoryId && tx.categoryId !== filterCategoryId) continue;
          const ym = tx.date.slice(0, 7);
          expenseByMonth.set(
            ym,
            roundMoney((expenseByMonth.get(ym) ?? 0) + tx.amount),
          );
        }

        const list: ChartBucket[] = [];
        let totalExpense = 0;
        let monthsWithExpense = 0;
        let maxMonthExpense = 0;
        let latestExpenseMonth: string | null = null;

        yearMonths.forEach((ym, i) => {
          const [yearStr, monthStr] = ym.split('-');
          const monthNum = Number(monthStr);
          const shortYear = yearStr.slice(-2);
          const amount = roundMoney(expenseByMonth.get(ym) ?? 0);
          if (amount > 0) {
            totalExpense = roundMoney(totalExpense + amount);
            monthsWithExpense += 1;
            if (amount > maxMonthExpense) maxMonthExpense = amount;
            latestExpenseMonth = ym;
          }
          list.push({
            key: ym,
            label: multiYear ? `${shortYear}年${monthNum}月` : `${monthNum}月`,
            tickLabel: multiYear ? `${shortYear}.${monthNum}` : `${monthNum}月`,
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
          averageExpense: avg,
          scaleMax: Math.max(maxMonthExpense, avg),
          hasExpense: monthsWithExpense > 0,
          defaultSelectedKey: latestExpenseMonth,
        };
      }

      const totalDays = diffDays(startDate, endDate) + 1;
      if (totalDays <= 0) {
        return {
          buckets: [] as ChartBucket[],
          averageExpense: 0,
          scaleMax: 0,
          hasExpense: false,
          defaultSelectedKey: null as string | null,
        };
      }

      const expenseByDate = new Map<string, number>();
      for (const tx of transactions) {
        if (tx.type !== transactionType) continue;
        if (tx.date < startDate || tx.date > endDate) continue;
        if (filterCategoryId && tx.categoryId !== filterCategoryId) continue;
        expenseByDate.set(
          tx.date,
          roundMoney((expenseByDate.get(tx.date) ?? 0) + tx.amount),
        );
      }

      const list: ChartBucket[] = [];
      let totalExpense = 0;
      let daysWithExpense = 0;
      let maxDayExpense = 0;
      let latestExpenseDate: string | null = null;

      for (let i = 0; i < totalDays; i++) {
        const date = addDays(startDate, i);
        const amount = roundMoney(expenseByDate.get(date) ?? 0);
        if (amount > 0) {
          totalExpense = roundMoney(totalExpense + amount);
          daysWithExpense += 1;
          if (amount > maxDayExpense) maxDayExpense = amount;
          latestExpenseDate = date;
        }
        const label = formatMonthDay(date);
        list.push({
          key: date,
          label,
          tickLabel: formatCompactMonthDay(date),
          amount,
          index: i,
        });
      }

      const avg =
        daysWithExpense > 0 ? roundMoney(totalExpense / daysWithExpense) : 0;

      return {
        buckets: list,
        averageExpense: avg,
        scaleMax: Math.max(maxDayExpense, avg),
        hasExpense: daysWithExpense > 0,
        defaultSelectedKey: latestExpenseDate,
      };
    }, [
      startDate,
      endDate,
      transactions,
      transactionType,
      filterCategoryId,
      isMonthly,
    ]);

  const [selection, setSelection] = useState<{
    scopeKey: string;
    key: string;
  } | null>(null);

  const selectedKey =
    selection &&
    selection.scopeKey === scopeKey &&
    buckets.some((b) => b.key === selection.key)
      ? selection.key
      : defaultSelectedKey;

  const selectedBucket = useMemo(
    () =>
      selectedKey ? (buckets.find((b) => b.key === selectedKey) ?? null) : null,
    [buckets, selectedKey],
  );

  const chartAreaRef = useRef<HTMLDivElement | null>(null);
  const bubbleRef = useRef<HTMLButtonElement | null>(null);
  const [chartWidth, setChartWidth] = useState(0);
  const [bubbleSize, setBubbleSize] = useState({ width: 0, height: 44 });
  const [isScrubbing, setIsScrubbing] = useState(false);

  const scrubRef = useRef<{
    pointerId: number | null;
    startX: number;
    startY: number;
    active: boolean;
    verticalLocked: boolean;
  }>({
    pointerId: null,
    startX: 0,
    startY: 0,
    active: false,
    verticalLocked: false,
  });

  const selectBucketAtClientX = useCallback(
    (clientX: number) => {
      const el = chartAreaRef.current;
      if (!el || buckets.length === 0) return;
      const rect = el.getBoundingClientRect();
      if (rect.width <= 0) return;
      const ratio = (clientX - rect.left) / rect.width;
      const clampedIdx = Math.max(
        0,
        Math.min(buckets.length - 1, Math.floor(ratio * buckets.length)),
      );
      const target = buckets[clampedIdx];
      if (!target) return;
      setSelection((prev) =>
        prev?.scopeKey === scopeKey && prev.key === target.key
          ? prev
          : { scopeKey, key: target.key },
      );
    },
    [buckets, scopeKey],
  );

  const handleBarsPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    if (buckets.length <= 1) return;
    scrubRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      active: false,
      verticalLocked: false,
    };
    if (e.pointerType === 'mouse') {
      scrubRef.current.active = true;
      setIsScrubbing(true);
      e.currentTarget.setPointerCapture(e.pointerId);
      selectBucketAtClientX(e.clientX);
    }
  };

  const handleBarsPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const s = scrubRef.current;
    if (s.pointerId !== e.pointerId || s.verticalLocked) return;

    if (!s.active) {
      const dx = Math.abs(e.clientX - s.startX);
      const dy = Math.abs(e.clientY - s.startY);
      if (dy > 10 && dy > dx * 1.2) {
        s.verticalLocked = true;
        return;
      }
      if (dx >= 5 && dx >= dy) {
        s.active = true;
        setIsScrubbing(true);
        e.currentTarget.setPointerCapture(e.pointerId);
        selectBucketAtClientX(e.clientX);
      }
      return;
    }

    selectBucketAtClientX(e.clientX);
  };

  const finishScrub = (
    e: ReactPointerEvent<HTMLDivElement>,
    isCancel: boolean,
  ) => {
    const s = scrubRef.current;
    if (s.pointerId !== e.pointerId) return;

    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }

    if (!isCancel && !s.active && !s.verticalLocked) {
      selectBucketAtClientX(e.clientX);
    }

    s.pointerId = null;
    s.active = false;
    s.verticalLocked = false;
    setIsScrubbing(false);
  };

  useLayoutEffect(() => {
    const el = chartAreaRef.current;
    if (!el) return;

    const measure = () => {
      setChartWidth(el.clientWidth);
    };
    measure();

    if (typeof ResizeObserver !== 'undefined') {
      const observer = new ResizeObserver(measure);
      observer.observe(el);
      return () => observer.disconnect();
    }
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, [hasExpense]);

  const canOpenDetail = isMonthly
    ? Boolean(onSelectMonthDetail)
    : Boolean(onSelectDayDetail);

  useLayoutEffect(() => {
    const el = bubbleRef.current;
    if (!el) return;
    setBubbleSize({
      width: el.offsetWidth,
      height: el.offsetHeight,
    });
  }, [
    selectedBucket?.key,
    selectedBucket?.amount,
    chartWidth,
    hasExpense,
    canOpenDetail,
  ]);

  const isSingleBucket = buckets.length === 1;
  const tickIndices = useMemo(
    () => getXAxisTickIndices(buckets.length, isMonthly),
    [buckets.length, isMonthly],
  );

  const barShapeClass = getBarShapeClass(buckets.length);
  const barMinHeightPx = getBarMinHeightPx(buckets.length);

  const getBarHeightPx = (amount: number): number => {
    if (amount <= 0 || scaleMax <= 0) return 0;
    return Math.max(
      barMinHeightPx,
      Math.round((amount / scaleMax) * PLOT_HEIGHT),
    );
  };

  const avgHeightPx =
    hasExpense && scaleMax > 0
      ? Math.max(4, Math.round((averageExpense / scaleMax) * PLOT_HEIGHT))
      : 0;

  // Floating tooltip & vertical stem geometry
  const selectedRatio =
    selectedBucket && buckets.length > 0
      ? (selectedBucket.index + 0.5) / buckets.length
      : 0.5;
  const selectedBarHeightPx = selectedBucket
    ? getBarHeightPx(selectedBucket.amount)
    : 0;

  const hasMeasuredLayout = chartWidth > 0 && bubbleSize.width > 0;
  const barCenterX = selectedRatio * chartWidth;
  const clampedBubbleLeft = hasMeasuredLayout
    ? Math.max(
        0,
        Math.min(
          Math.max(0, chartWidth - bubbleSize.width),
          barCenterX - bubbleSize.width / 2,
        ),
      )
    : 0;

  const bubbleBottomFromBaseline = Math.max(
    PLOT_HEIGHT + 8,
    CHART_HEIGHT - bubbleSize.height,
  );
  // Tuck stem slightly behind bubble rounded corners so it connects seamlessly even at extreme edges
  const stemHeightPx = Math.max(
    0,
    bubbleBottomFromBaseline + 8 - selectedBarHeightPx,
  );

  const handleOpenBucketDetail = () => {
    if (!selectedBucket) return;
    if (isMonthly) {
      onSelectMonthDetail?.(selectedBucket.key);
    } else {
      onSelectDayDetail?.(selectedBucket.key);
    }
  };

  return (
    <SquircleSurface radius={CARD_SQUIRCLE_RADIUS} className="px-[18px] py-5">
      {/* Header: Regular/Medium title + optional active category filter pill */}
      <div className="flex items-center justify-between gap-2 mb-3">
        <div className="flex items-center gap-2 min-w-0">
          <h2 className="text-[16.5px] font-semibold text-[var(--text-primary)] tracking-tight shrink-0">
            {isIncome ? '收入明细' : '支出明细'}
          </h2>
          {isMonthly && (
            <span className="text-[12px] font-normal text-[var(--text-secondary)]">
              按月统计
            </span>
          )}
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
      </div>

      {!hasExpense || buckets.length === 0 ? (
        <div className="h-[164px] flex items-center justify-center">
          <p className="text-[15px] font-semibold tracking-[-0.01em] text-[var(--text-secondary)]">
            {isIncome ? EMPTY_STATE_COPY.noIncome : EMPTY_STATE_COPY.noExpense}
          </p>
        </div>
      ) : (
        <div>
          {/* Chart Canvas: reserved top zone for tooltip + scaled thin bar plot area + dashed baseline */}
          <div
            ref={chartAreaRef}
            className="relative w-full select-none"
            style={{ height: `${CHART_HEIGHT}px` }}
          >
            {/* Horizontal dashed average line (omitted for clean single-day view) */}
            {!isSingleBucket && (
              <>
                <div
                  className="absolute inset-x-0 border-t border-dashed border-[var(--chart-guide-line)] pointer-events-none z-10"
                  style={{ bottom: `${avgHeightPx}px` }}
                  aria-hidden="true"
                />
                {!hideAverageLabel && (
                  <div
                    className="absolute right-0 pointer-events-none z-10 inline-flex items-baseline gap-1 px-1.5 py-0.5 rounded-md bg-[var(--bg-subtle)] border border-[var(--border-hairline)]"
                    style={{ bottom: `${avgHeightPx + 3}px` }}
                  >
                    <span className="text-[11.5px] font-medium text-[var(--text-secondary)] leading-none">
                      {isMonthly ? '月均' : '日均'}
                    </span>
                    <span className="font-num text-[11.5px] font-semibold text-[var(--text-primary)] tabular-nums leading-none">
                      ¥{formatMoney(averageExpense)}
                    </span>
                  </div>
                )}
              </>
            )}

            {/* Selected Bucket Monochrome Tooltip Bubble + Vertical Connector Stem */}
            {selectedBucket && (
              <>
                <div
                  className={`absolute w-px bg-black/40 dark:bg-white/65 pointer-events-none z-10 motion-reduce:transition-none ${
                    isScrubbing ? 'transition-none' : 'transition-all duration-150'
                  }`}
                  style={{
                    left: hasMeasuredLayout
                      ? `${barCenterX}px`
                      : `${selectedRatio * 100}%`,
                    bottom: `${selectedBarHeightPx}px`,
                    height: `${stemHeightPx}px`,
                    transform: 'translateX(-50%)',
                  }}
                  aria-hidden="true"
                />
                <button
                  ref={bubbleRef}
                  type="button"
                  disabled={!canOpenDetail}
                  onClick={(e) => {
                    e.stopPropagation();
                    handleOpenBucketDetail();
                  }}
                  aria-label={`查看 ${selectedBucket.label} 收支明细`}
                  className={`absolute top-0 z-20 bg-[var(--accent-bg)] text-[var(--accent-text)] rounded-[14px] pl-2.5 ${
                    canOpenDetail
                      ? 'pr-1.5 pointer-events-auto cursor-pointer active:scale-95'
                      : 'pr-2.5 pointer-events-none'
                  } py-1.5 shadow-md whitespace-nowrap inline-flex items-center gap-1 motion-reduce:transition-none ${
                    isScrubbing
                      ? 'transition-none'
                      : 'transition-[left,transform] duration-150'
                  }`}
                  style={
                    hasMeasuredLayout
                      ? { left: `${clampedBubbleLeft}px` }
                      : {
                          left: `${selectedRatio * 100}%`,
                          transform: 'translateX(-50%)',
                        }
                  }
                >
                  <div className="text-center">
                    <div className="text-[11px] font-normal opacity-75 leading-tight tabular-nums">
                      {selectedBucket.label}
                    </div>
                    <div className="font-num text-[13px] font-semibold tabular-nums leading-tight mt-0.5">
                      ¥{formatMoney(selectedBucket.amount)}
                    </div>
                  </div>
                  {canOpenDetail && (
                    <ChevronRight
                      className="w-3.5 h-3.5 opacity-55 shrink-0"
                      strokeWidth={2}
                      aria-hidden="true"
                    />
                  )}
                </button>
              </>
            )}

            {/* Dashed Baseline */}
            <div
              className="absolute inset-x-0 bottom-0 border-b border-dashed border-[var(--chart-guide-line)] pointer-events-none"
              aria-hidden="true"
            />

            {/* Bars Row (supports tap + horizontal pointer scrub with vertical pan-y preserved) */}
            <div
              onPointerDown={handleBarsPointerDown}
              onPointerMove={handleBarsPointerMove}
              onPointerUp={(e) => finishScrub(e, false)}
              onPointerCancel={(e) => finishScrub(e, true)}
              className={`absolute inset-x-0 bottom-0 flex items-end ${
                isSingleBucket ? 'cursor-default' : 'cursor-ew-resize'
              }`}
              style={{ height: `${PLOT_HEIGHT}px`, touchAction: 'pan-y' }}
              role="listbox"
              aria-label={
                isMonthly ? `每月${typeWord}柱状图` : `每日${typeWord}柱状图`
              }
            >
              {buckets.map((bucket) => {
                const isSelected = selectedBucket?.key === bucket.key;
                const barHeightPx = getBarHeightPx(bucket.amount);

                return (
                  <button
                    key={bucket.key}
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    aria-label={`${bucket.label} ${typeWord} ¥${formatMoney(bucket.amount)}`}
                    onClick={() =>
                      setSelection({ scopeKey, key: bucket.key })
                    }
                    className="flex-1 min-w-0 h-full flex items-end justify-center focus:outline-none group touch-pan-y"
                  >
                    {barHeightPx > 0 ? (
                      <span
                        className={`block ${barShapeClass} motion-reduce:transition-none ${
                          isScrubbing
                            ? 'transition-none'
                            : 'transition-all duration-200'
                        } ${
                          isSelected
                            ? 'bg-[#111315] dark:bg-white'
                            : 'bg-[#8E95A2] group-hover:bg-[#59606B] group-active:bg-[#59606B] dark:bg-[#71717A] dark:group-hover:bg-[#A1A1AA] dark:group-active:bg-[#A1A1AA]'
                        }`}
                        style={{ height: `${barHeightPx}px` }}
                      />
                    ) : (
                      <span className="block w-full h-0" aria-hidden="true" />
                    )}
                  </button>
                );
              })}
            </div>
          </div>

          {/* X-Axis Ticks (>= 11px, regular weight tabular-nums) */}
          <div className="relative h-5 mt-2">
            {tickIndices.map((idx, pos) => {
              const bucket = buckets[idx];
              if (!bucket) return null;

              const isSmallRange =
                buckets.length <= 4 || (isMonthly && buckets.length <= 6);
              const isFirst = pos === 0;
              const isLast = pos === tickIndices.length - 1;
              const pct = ((idx + 0.5) / buckets.length) * 100;

              let positionStyle: CSSProperties;
              if (isSingleBucket || isSmallRange) {
                positionStyle = {
                  left: `${pct}%`,
                  transform: 'translateX(-50%)',
                };
              } else if (isFirst) {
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
                  className="absolute top-0 text-[11.5px] font-normal text-[var(--text-secondary)] tabular-nums whitespace-nowrap"
                  style={positionStyle}
                >
                  {bucket.tickLabel}
                </span>
              );
            })}
          </div>
        </div>
      )}
    </SquircleSurface>
  );
}
