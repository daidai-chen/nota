import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import { motion, useReducedMotion } from 'motion/react';
import { Check, X } from 'lucide-react';
import {
  buildContinuousCalendarWeeks,
  findWeekIndexForDate,
} from '../core/calendar';

export interface DatePickerSheetProps {
  open: boolean;
  /** Currently confirmed YYYY-MM-DD date */
  value: string;
  /** Today's YYYY-MM-DD date */
  today: string;
  /** Optional custom header title (defaults to '选择日期') */
  title?: string;
  /** 'sheet' positions absolutely inside a full-height parent modal; 'viewport' renders fixed over the viewport */
  placement?: 'sheet' | 'viewport';
  onCancel: () => void;
  onConfirm: (nextDate: string) => void;
}

const WEEKDAYS = ['日', '一', '二', '三', '四', '五', '六'] as const;
const SHEET_TRANSITION_MS = 320;
const ROW_HEIGHT_PX = 54;
const HEADER_SWIPE_CLOSE_PX = 52;

function triggerLightHaptic(): void {
  if (
    typeof navigator !== 'undefined' &&
    typeof navigator.vibrate === 'function'
  ) {
    navigator.vibrate(6);
  }
}

function prefersReducedMotionNow(): boolean {
  if (typeof window === 'undefined' || !window.matchMedia) return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export function DatePickerSheet({
  open,
  value,
  today,
  title = '选择日期',
  placement = 'sheet',
  onCancel,
  onConfirm,
}: DatePickerSheetProps) {
  const prefersReducedMotion = useReducedMotion() ?? false;
  const [rendered, setRendered] = useState(open);
  const [entered, setEntered] = useState(false);
  const [draftDate, setDraftDate] = useState(value);
  const [showBackToToday, setShowBackToToday] = useState(false);

  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const headerDragRef = useRef<{
    pointerId: number | null;
    startY: number;
    active: boolean;
  }>({ pointerId: null, startY: 0, active: false });

  // Anchor grid generation when opened so scrolling stays rock-steady while tapping days
  const [anchorDate, setAnchorDate] = useState(value);

  useEffect(() => {
    if (open) {
      setRendered(true);
      setDraftDate(value);
      setAnchorDate(value);
      setShowBackToToday(false);

      let raf1 = 0;
      let raf2 = 0;
      raf1 = window.requestAnimationFrame(() => {
        raf2 = window.requestAnimationFrame(() => {
          setEntered(true);
        });
      });
      return () => {
        window.cancelAnimationFrame(raf1);
        window.cancelAnimationFrame(raf2);
      };
    }

    setEntered(false);
    const timer = window.setTimeout(() => {
      setRendered(false);
    }, SHEET_TRANSITION_MS + 20);
    return () => window.clearTimeout(timer);
  }, [open, value]);

  const weeks = useMemo(
    () => buildContinuousCalendarWeeks(today, anchorDate, 12, 4),
    [today, anchorDate],
  );

  const todayWeekIndex = useMemo(
    () => findWeekIndexForDate(weeks, today),
    [weeks, today],
  );

  const initialSelectedWeekIndex = useMemo(
    () => findWeekIndexForDate(weeks, anchorDate),
    [weeks, anchorDate],
  );

  const updateBackToTodayVisibility = useCallback(() => {
    const el = scrollContainerRef.current;
    if (!el || todayWeekIndex < 0) {
      setShowBackToToday(false);
      return;
    }
    const todayTop = todayWeekIndex * ROW_HEIGHT_PX;
    const todayBottom = todayTop + ROW_HEIGHT_PX;
    const viewTop = el.scrollTop;
    const viewBottom = viewTop + el.clientHeight;
    const isOffscreen = todayBottom < viewTop + 12 || todayTop > viewBottom - 12;
    setShowBackToToday(isOffscreen);
  }, [todayWeekIndex]);

  // Center the selected date's week immediately before first paint when opened
  useLayoutEffect(() => {
    if (!rendered || !open) return;
    const el = scrollContainerRef.current;
    if (!el || initialSelectedWeekIndex < 0) return;

    const targetRowTop = initialSelectedWeekIndex * ROW_HEIGHT_PX;
    const centeredScrollTop = Math.max(
      0,
      targetRowTop - (el.clientHeight - ROW_HEIGHT_PX) / 2,
    );
    el.scrollTop = centeredScrollTop;
    updateBackToTodayVisibility();
  }, [rendered, open, initialSelectedWeekIndex, updateBackToTodayVisibility]);

  const handleJumpToToday = useCallback(() => {
    triggerLightHaptic();
    setDraftDate(today);
    const el = scrollContainerRef.current;
    if (!el || todayWeekIndex < 0) return;
    const targetRowTop = todayWeekIndex * ROW_HEIGHT_PX;
    const centeredScrollTop = Math.max(
      0,
      targetRowTop - (el.clientHeight - ROW_HEIGHT_PX) / 2,
    );
    el.scrollTo({
      top: centeredScrollTop,
      behavior: prefersReducedMotionNow() ? 'auto' : 'smooth',
    });
  }, [today, todayWeekIndex]);

  // Swipe down on sheet header to dismiss
  const handleHeaderPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    const target = e.target as HTMLElement | null;
    if (target?.closest('button')) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    headerDragRef.current = {
      pointerId: e.pointerId,
      startY: e.clientY,
      active: true,
    };
  };

  const handleHeaderPointerUp = (
    e: ReactPointerEvent<HTMLDivElement>,
    cancelled: boolean,
  ) => {
    const state = headerDragRef.current;
    if (!state.active || state.pointerId !== e.pointerId) return;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    const dy = e.clientY - state.startY;
    state.active = false;
    state.pointerId = null;
    if (!cancelled && dy >= HEADER_SWIPE_CLOSE_PX) {
      onCancel();
    }
  };

  useEffect(() => {
    if (!open || placement !== 'viewport') return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopImmediatePropagation();
        e.stopPropagation();
        onCancel();
      }
    };
    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [open, placement, onCancel]);

  if (!rendered) return null;

  const isViewport = placement === 'viewport';

  return (
    <div
      className={
        isViewport
          ? 'fixed inset-0 z-[70] flex flex-col items-center justify-end'
          : 'absolute inset-0 z-40 flex flex-col justify-end'
      }
      onClick={(e) => {
        e.stopPropagation();
        onCancel();
      }}
    >
      {/* Subtle Dimmed Scrim over Upper Context (¥0 + 3D Wheel remain visible) */}
      <div
        aria-hidden="true"
        className={`nota-backdrop-motion absolute inset-0 bg-black/30 dark:bg-black/55 ${
          entered ? 'opacity-100' : 'opacity-0'
        }`}
      />

      {/* Half-Screen Continuous Calendar Sheet (precisely covers keypad + footer zone) */}
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        onClick={(e) => e.stopPropagation()}
        style={{
          transform: entered
            ? 'translate3d(0, 0, 0)'
            : 'translate3d(0, 100%, 0)',
        }}
        className={`nota-sheet-motion relative w-full ${
          isViewport
            ? 'max-w-[480px] h-[min(430px,62dvh)] min-h-[min(344px,75dvh)] max-h-[82dvh]'
            : 'h-[min(416px,62%)] min-h-[min(344px,75%)] max-h-[82%]'
        } flex flex-col bg-[#FFFFFF] dark:bg-[#1C1C1E] rounded-t-[32px] border-t border-[var(--border-hairline)] shadow-[0_-14px_40px_rgba(17,19,21,0.16)] dark:shadow-[0_-18px_48px_rgba(0,0,0,0.75)] text-[var(--text-primary)] overflow-hidden will-change-transform`}
      >
        {/* Minimalist Top Bar: Cancel (×) · Title · Confirm (✓) */}
        <div
          onPointerDown={handleHeaderPointerDown}
          onPointerUp={(e) => handleHeaderPointerUp(e, false)}
          onPointerCancel={(e) => handleHeaderPointerUp(e, true)}
          style={{ touchAction: 'none' }}
          className="shrink-0 flex items-center justify-between px-4 pt-3.5 pb-2.5 select-none"
        >
          <motion.button
            type="button"
            aria-label="取消选择日期"
            onClick={onCancel}
            whileTap={prefersReducedMotion ? undefined : { scale: 0.92 }}
            transition={{ type: 'spring', stiffness: 520, damping: 28 }}
            className="liquid-glass-circle-btn relative before:content-[''] before:absolute before:-inset-0.5 w-10 h-10 rounded-full text-[var(--text-primary)] flex items-center justify-center shrink-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-black/25 dark:focus-visible:ring-white/35"
          >
            <X className="w-[18px] h-[18px]" strokeWidth={2} aria-hidden="true" />
          </motion.button>

          <h3 className="text-[17px] font-semibold text-[var(--text-primary)] tracking-[-0.01em] leading-none">
            {title}
          </h3>

          <motion.button
            type="button"
            aria-label="确认日期"
            onClick={() => {
              triggerLightHaptic();
              onConfirm(draftDate);
            }}
            whileTap={prefersReducedMotion ? undefined : { scale: 0.92 }}
            transition={{ type: 'spring', stiffness: 520, damping: 28 }}
            className="relative before:content-[''] before:absolute before:-inset-0.5 w-10 h-10 rounded-full bg-[var(--accent-bg)] text-[var(--accent-text)] flex items-center justify-center shadow-[0_4px_12px_rgba(17,19,21,0.16)] dark:shadow-[0_6px_16px_rgba(0,0,0,0.45)] shrink-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-black/25 dark:focus-visible:ring-white/35"
          >
            <Check
              className="w-[18px] h-[18px]"
              strokeWidth={2.4}
              aria-hidden="true"
            />
          </motion.button>
        </div>

        {/* Fixed Weekday Header Row (Sun - Sat) */}
        <div
          aria-hidden="true"
          className="shrink-0 grid grid-cols-7 px-3 pb-1.5 border-b border-[var(--border-hairline)] select-none"
        >
          {WEEKDAYS.map((wd) => (
            <div
              key={wd}
              className="text-center text-[13px] font-medium text-[var(--text-secondary)] leading-5"
            >
              {wd}
            </div>
          ))}
        </div>

        {/* Continuous Vertical Scrollable Calendar Grid */}
        <div className="relative flex-1 min-h-0">
          <div
            ref={scrollContainerRef}
            onScroll={updateBackToTodayVisibility}
            role="grid"
            aria-label="连续月历"
            className="h-full overflow-y-auto overscroll-contain no-scrollbar px-3 pt-1 pb-[calc(env(safe-area-inset-bottom)+14px)]"
          >
            {weeks.map((week) => (
              <div
                key={week.key}
                role="row"
                style={{ height: `${ROW_HEIGHT_PX}px` }}
                className="grid grid-cols-7 items-center"
              >
                {week.days.map((cell) => {
                  const isSelected = cell.date === draftDate;
                  const isToday = cell.date === today;

                  return (
                    <button
                      key={cell.date}
                      type="button"
                      role="gridcell"
                      aria-selected={isSelected}
                      aria-current={isToday ? 'date' : undefined}
                      aria-label={`${cell.year}年${cell.month}月${cell.day}日${isToday ? ' 今天' : ''}`}
                      onClick={() => {
                        triggerLightHaptic();
                        setDraftDate(cell.date);
                      }}
                      className="relative w-full h-full flex flex-col items-center justify-end pb-1 select-none focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-black/20 dark:focus-visible:ring-white/30 rounded-xl active:scale-95 transition-transform"
                    >
                      {/* Subtle Month Tag right above the 1st of each month */}
                      {cell.monthLabel && (
                        <span
                          aria-hidden="true"
                          className="pointer-events-none absolute top-[2px] left-1/2 -translate-x-1/2 text-[11.5px] font-medium leading-none text-[var(--text-secondary)] whitespace-nowrap"
                        >
                          {cell.monthLabel}
                        </span>
                      )}

                      {/* Circular Day Number Badge */}
                      <span
                        className={`font-num w-9 h-9 rounded-full flex items-center justify-center text-[16px] leading-none transition-colors duration-150 ${
                          isSelected
                            ? 'bg-[var(--accent-bg)] text-[var(--accent-text)] font-semibold shadow-sm'
                            : isToday
                              ? 'ring-[1.5px] ring-inset ring-[var(--text-primary)]/40 text-[var(--text-primary)] font-semibold'
                              : 'text-[var(--text-primary)] font-medium'
                        }`}
                      >
                        {cell.day}
                      </span>
                    </button>
                  );
                })}
              </div>
            ))}
          </div>

          {/* Floating Lightweight "Back to Today" Pill (only appears when scrolled away from today) */}
          <div
            className={`nota-reduced-transition pointer-events-none absolute inset-x-0 bottom-[calc(env(safe-area-inset-bottom)+10px)] flex justify-center transition-all duration-200 ease-out ${
              showBackToToday
                ? 'opacity-100 translate-y-0'
                : 'opacity-0 translate-y-2'
            }`}
          >
            <button
              type="button"
              tabIndex={showBackToToday ? 0 : -1}
              aria-hidden={!showBackToToday}
              onClick={handleJumpToToday}
              className={`relative before:content-[''] before:absolute before:-inset-y-1.5 before:-inset-x-1 h-8 px-3.5 rounded-full surface-elevated text-[12px] font-semibold text-[var(--text-primary)] active:scale-95 transition-transform ${
                showBackToToday
                  ? 'pointer-events-auto'
                  : 'pointer-events-none'
              }`}
            >
              回到今天
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
