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
import type { Transaction } from '../types/ledger';
import {
  addDays,
  diffDays,
  formatSmartAmount,
  parseDateString,
  roundMoney,
} from '../core/budget';

export interface DailyExpenseChartProps {
  startDate: string;
  endDate: string;
  transactions: Transaction[];
  filterCategoryId?: string | null;
  filterCategoryName?: string | null;
  onClearFilter?: () => void;
  onSelectDayDetail?: (date: string) => void;
}

interface DayPoint {
  date: string;
  label: string;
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

function getXAxisTickIndices(totalDays: number): number[] {
  if (totalDays <= 0) return [];
  if (totalDays <= 4) {
    return Array.from({ length: totalDays }, (_, i) => i);
  }
  const idx1 = Math.round(totalDays / 3);
  const idx2 = Math.round((totalDays * 2) / 3);
  return Array.from(new Set([0, idx1, idx2, totalDays - 1])).sort(
    (a, b) => a - b,
  );
}

function getBarWidthClass(totalDays: number): string {
  if (totalDays <= 7) return 'w-[14px]';
  if (totalDays <= 14) return 'w-[10px]';
  if (totalDays <= 24) return 'w-[7px]';
  if (totalDays <= 35) return 'w-[5px]';
  return 'w-[70%] max-w-[4px] min-w-[2px]';
}

export function DailyExpenseChart({
  startDate,
  endDate,
  transactions,
  filterCategoryId = null,
  filterCategoryName = null,
  onClearFilter,
  onSelectDayDetail,
}: DailyExpenseChartProps) {
  const scopeKey = `${startDate}|${endDate}|${filterCategoryId ?? ''}`;

  const { days, averageExpense, scaleMax, hasExpense, defaultSelectedDate } =
    useMemo(() => {
      if (!startDate || !endDate) {
        return {
          days: [] as DayPoint[],
          averageExpense: 0,
          scaleMax: 0,
          hasExpense: false,
          defaultSelectedDate: null as string | null,
        };
      }

      const totalDays = diffDays(startDate, endDate) + 1;
      if (totalDays <= 0) {
        return {
          days: [] as DayPoint[],
          averageExpense: 0,
          scaleMax: 0,
          hasExpense: false,
          defaultSelectedDate: null as string | null,
        };
      }

      const expenseByDate = new Map<string, number>();
      for (const tx of transactions) {
        if (tx.type !== 'expense') continue;
        if (tx.date < startDate || tx.date > endDate) continue;
        if (filterCategoryId && tx.categoryId !== filterCategoryId) continue;
        expenseByDate.set(
          tx.date,
          roundMoney((expenseByDate.get(tx.date) ?? 0) + tx.amount),
        );
      }

      const list: DayPoint[] = [];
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
        list.push({
          date,
          label: formatMonthDay(date),
          amount,
          index: i,
        });
      }

      const avg =
        daysWithExpense > 0 ? roundMoney(totalExpense / daysWithExpense) : 0;

      return {
        days: list,
        averageExpense: avg,
        scaleMax: Math.max(maxDayExpense, avg),
        hasExpense: daysWithExpense > 0,
        defaultSelectedDate: latestExpenseDate,
      };
    }, [startDate, endDate, transactions, filterCategoryId]);

  const [selection, setSelection] = useState<{
    scopeKey: string;
    date: string;
  } | null>(null);

  const selectedDate =
    selection &&
    selection.scopeKey === scopeKey &&
    days.some((d) => d.date === selection.date)
      ? selection.date
      : defaultSelectedDate;

  const selectedDay = useMemo(
    () => (selectedDate ? days.find((d) => d.date === selectedDate) ?? null : null),
    [days, selectedDate],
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

  const selectDayAtClientX = useCallback(
    (clientX: number) => {
      const el = chartAreaRef.current;
      if (!el || days.length === 0) return;
      const rect = el.getBoundingClientRect();
      if (rect.width <= 0) return;
      const ratio = (clientX - rect.left) / rect.width;
      const clampedIdx = Math.max(
        0,
        Math.min(days.length - 1, Math.floor(ratio * days.length)),
      );
      const targetDay = days[clampedIdx];
      if (!targetDay) return;
      setSelection((prev) =>
        prev?.scopeKey === scopeKey && prev.date === targetDay.date
          ? prev
          : { scopeKey, date: targetDay.date },
      );
    },
    [days, scopeKey],
  );

  const handleBarsPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    if (days.length === 0) return;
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
      selectDayAtClientX(e.clientX);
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
        selectDayAtClientX(e.clientX);
      }
      return;
    }

    selectDayAtClientX(e.clientX);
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
      selectDayAtClientX(e.clientX);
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

  const hasDetailAction = Boolean(onSelectDayDetail);

  useLayoutEffect(() => {
    const el = bubbleRef.current;
    if (!el) return;
    setBubbleSize({
      width: el.offsetWidth,
      height: el.offsetHeight,
    });
  }, [selectedDay?.date, selectedDay?.amount, chartWidth, hasExpense, hasDetailAction]);

  const tickIndices = useMemo(
    () => getXAxisTickIndices(days.length),
    [days.length],
  );

  const barWidthClass = getBarWidthClass(days.length);

  const getBarHeightPx = (amount: number): number => {
    if (amount <= 0 || scaleMax <= 0) return 0;
    return Math.max(4, Math.round((amount / scaleMax) * PLOT_HEIGHT));
  };

  const avgHeightPx =
    hasExpense && scaleMax > 0
      ? Math.max(4, Math.round((averageExpense / scaleMax) * PLOT_HEIGHT))
      : 0;

  // Floating tooltip & vertical stem geometry
  const selectedRatio =
    selectedDay && days.length > 0
      ? (selectedDay.index + 0.5) / days.length
      : 0.5;
  const selectedBarHeightPx = selectedDay
    ? getBarHeightPx(selectedDay.amount)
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

  return (
    <section className="bg-white/[0.06] backdrop-blur-xl border border-white/[0.09] shadow-[inset_0_1px_0_rgba(255,255,255,0.08)] rounded-[24px] p-5">
      {/* Header: title + optional active category filter pill */}
      <div className="flex items-center justify-between gap-2 mb-3">
        <div className="flex items-center gap-2 min-w-0">
          <h2 className="text-[15px] font-bold text-white shrink-0">
            支出明细
          </h2>
          {filterCategoryName && (
            <button
              type="button"
              onClick={onClearFilter}
              aria-label={`清除${filterCategoryName}筛选`}
              className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-white text-[var(--theme-ink)] text-[11px] font-bold shadow-sm active:opacity-80 transition-opacity max-w-[160px]"
            >
              <span className="truncate">{filterCategoryName}</span>
              <X className="w-3 h-3 shrink-0" />
            </button>
          )}
        </div>
      </div>

      {!hasExpense || days.length === 0 ? (
        <div className="h-[164px] flex items-center justify-center">
          <p className="text-[13px] text-white/55">暂无支出数据</p>
        </div>
      ) : (
        <div>
          {/* Chart Canvas: reserved top zone for tooltip + scaled bar plot area + dashed baseline */}
          <div
            ref={chartAreaRef}
            className="relative w-full select-none"
            style={{ height: `${CHART_HEIGHT}px` }}
          >
            {/* Horizontal dashed average line */}
            <div
              className="absolute inset-x-0 border-t border-dashed border-white/25 pointer-events-none z-10"
              style={{ bottom: `${avgHeightPx}px` }}
              aria-hidden="true"
            />
            <div
              className="absolute right-0 pointer-events-none z-10 inline-flex items-baseline gap-1 px-1.5 py-0.5 rounded-md bg-black/35 border border-white/[0.12] backdrop-blur-md"
              style={{ bottom: `${avgHeightPx + 3}px` }}
            >
              <span className="text-[10px] font-medium text-white/65 leading-none">
                平均
              </span>
              <span className="text-[11px] font-bold text-white tabular-nums leading-none">
                ¥{formatSmartAmount(averageExpense)}
              </span>
            </div>

            {/* Selected Day Pure White Pearl Tooltip Bubble + White Vertical Connector Stem */}
            {selectedDay && (
              <>
                <div
                  className={`absolute w-px bg-white/75 pointer-events-none z-10 ${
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
                  disabled={!onSelectDayDetail}
                  onClick={(e) => {
                    e.stopPropagation();
                    if (onSelectDayDetail) {
                      onSelectDayDetail(selectedDay.date);
                    }
                  }}
                  aria-label={`查看 ${selectedDay.label} 收支明细`}
                  className={`absolute top-0 z-20 bg-white text-[var(--theme-ink)] rounded-[14px] pl-2.5 ${
                    onSelectDayDetail
                      ? 'pr-1.5 pointer-events-auto cursor-pointer active:scale-95'
                      : 'pr-2.5 pointer-events-none'
                  } py-1.5 shadow-lg whitespace-nowrap inline-flex items-center gap-1 ${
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
                    <div className="text-[10px] font-semibold opacity-65 leading-tight tabular-nums">
                      {selectedDay.label}
                    </div>
                    <div className="text-[13px] font-extrabold tabular-nums leading-tight mt-0.5">
                      ¥{formatSmartAmount(selectedDay.amount)}
                    </div>
                  </div>
                  {onSelectDayDetail && (
                    <ChevronRight
                      className="w-3.5 h-3.5 opacity-45 shrink-0"
                      strokeWidth={2.4}
                      aria-hidden="true"
                    />
                  )}
                </button>
              </>
            )}

            {/* Dashed Baseline */}
            <div
              className="absolute inset-x-0 bottom-0 border-b border-dashed border-white/20 pointer-events-none"
              aria-hidden="true"
            />

            {/* Daily Bars Row (supports tap + horizontal pointer scrub with vertical pan-y preserved) */}
            <div
              onPointerDown={handleBarsPointerDown}
              onPointerMove={handleBarsPointerMove}
              onPointerUp={(e) => finishScrub(e, false)}
              onPointerCancel={(e) => finishScrub(e, true)}
              className="absolute inset-x-0 bottom-0 flex items-end cursor-ew-resize"
              style={{ height: `${PLOT_HEIGHT}px`, touchAction: 'pan-y' }}
              role="listbox"
              aria-label="每日支出柱状图"
            >
              {days.map((day) => {
                const isSelected = selectedDay?.date === day.date;
                const barHeightPx = getBarHeightPx(day.amount);

                return (
                  <button
                    key={day.date}
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    aria-label={`${day.label} 支出 ¥${formatSmartAmount(day.amount)}`}
                    onClick={() =>
                      setSelection({ scopeKey, date: day.date })
                    }
                    className="flex-1 min-w-0 h-full flex items-end justify-center focus:outline-none group touch-pan-y"
                  >
                    {barHeightPx > 0 ? (
                      <span
                        className={`block ${barWidthClass} rounded-t-full ${
                          isScrubbing
                            ? 'transition-none'
                            : 'transition-all duration-200'
                        } ${
                          isSelected
                            ? 'bg-white shadow-[0_0_10px_rgba(255,255,255,0.55)]'
                            : 'bg-white/25 group-hover:bg-white/45'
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

          {/* X-Axis Date Ticks */}
          <div className="relative h-5 mt-2">
            {tickIndices.map((idx, pos) => {
              const day = days[idx];
              if (!day) return null;

              const isSingle = days.length === 1;
              const isSmallRange = days.length <= 4;
              const isFirst = pos === 0;
              const isLast = pos === tickIndices.length - 1;
              const pct = ((idx + 0.5) / days.length) * 100;

              let positionStyle: CSSProperties;
              if (isSingle || isSmallRange) {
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
                  key={day.date}
                  className="absolute top-0 text-[11px] font-medium text-white/55 tabular-nums whitespace-nowrap"
                  style={positionStyle}
                >
                  {day.label}
                </span>
              );
            })}
          </div>
        </div>
      )}
    </section>
  );
}
