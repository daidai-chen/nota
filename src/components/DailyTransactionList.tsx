import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import {
  AnimatePresence,
  animate,
  motion,
  useMotionValue,
  useReducedMotion,
  useTransform,
  type AnimationPlaybackControls,
} from 'motion/react';
import { Trash2 } from 'lucide-react';
import type { Category, Transaction } from '../types/ledger';
import {
  addDays,
  formatLocalDate,
  formatSmartAmount,
  parseDateString,
  roundMoney,
} from '../core/budget';
import {
  computeDampedSwipeOffset,
  shouldSnapSwipeOpen,
} from '../core/swipe';
import { CategoryIcon } from '../utils/icons';

const WEEKDAY_NAMES = ['日', '一', '二', '三', '四', '五', '六'] as const;
const SWIPE_DELETE_OFFSET = 64;
const SWIPE_RUBBER_DAMPING = 0.25;
const AXIS_LOCK_THRESHOLD = 6;
const HORIZONTAL_DOMINANCE_RATIO = 1.15;
const IOS_EDGE_BACK_GUARD_PX = 24;
const VELOCITY_STALE_MS = 120;
const MAX_SPRING_VELOCITY_PX_S = 2200;
const DISMISS_CLICK_GUARD_MS = 350;

const SWIPE_SPRING = {
  type: 'spring' as const,
  stiffness: 420,
  damping: 34,
};

const REDUCED_MOTION_SNAP = {
  duration: 0.01,
};

const ROW_EXIT_TRANSITION = {
  duration: 0.22,
  ease: [0.22, 1, 0.36, 1] as const,
};

interface DailyTransactionListProps {
  transactions: Transaction[];
  categories: Category[];
  today?: string;
  onEditTransaction: (tx: Transaction) => void;
  /** Kept optional for backward compatibility with secondary callers; home swipe exposes Delete only */
  onDuplicateTransaction?: (tx: Transaction) => void;
  onDeleteTransaction?: (id: string) => void;
  emptyText?: string;
  nested?: boolean;
}

/**
 * Format a YYYY-MM-DD group date relative to local today:
 * - Today -> "今天"
 * - Yesterday -> "昨日"
 * - Other dates -> "M月D日 周X"
 */
export function formatDailyGroupHeading(
  dateStr: string,
  todayStr?: string,
): string {
  const localToday = todayStr ?? formatLocalDate(new Date());
  if (dateStr === localToday) {
    return '今天';
  }
  const localYesterday = addDays(localToday, -1);
  if (dateStr === localYesterday) {
    return '昨日';
  }
  const { year, month, day } = parseDateString(dateStr);
  const weekday = new Date(Date.UTC(year, month - 1, day)).getUTCDay();
  return `${month}月${day}日 周${WEEKDAY_NAMES[weekday]}`;
}

interface SwipeableTransactionRowProps {
  tx: Transaction;
  category?: Category;
  canSwipe: boolean;
  isOpen: boolean;
  prefersReducedMotion: boolean;
  onSwipeStart: () => void;
  onOpen: () => void;
  onClose: () => void;
  onEdit: (tx: Transaction) => void;
  onDelete?: (id: string) => void;
  shouldConsumeDismissClick: () => boolean;
}

function SwipeableTransactionRow({
  tx,
  category,
  canSwipe,
  isOpen,
  prefersReducedMotion,
  onSwipeStart,
  onOpen,
  onClose,
  onEdit,
  onDelete,
  shouldConsumeDismissClick,
}: SwipeableTransactionRowProps) {
  const [isDragging, setIsDragging] = useState(false);

  const x = useMotionValue(0);
  const animRef = useRef<AnimationPlaybackControls | null>(null);
  const animTargetRef = useRef<number | null>(0);
  const isDraggingRef = useRef(false);
  const suppressClickRef = useRef(false);

  const gestureRef = useRef<{
    pointerId: number | null;
    startX: number;
    startY: number;
    lastX: number;
    lastTime: number;
    velocityX: number;
    hasVelocity: boolean;
    baseOffset: number;
    axis: 'undecided' | 'horizontal' | 'vertical';
    currentOffset: number;
  }>({
    pointerId: null,
    startX: 0,
    startY: 0,
    lastX: 0,
    lastTime: 0,
    velocityX: 0,
    hasVelocity: false,
    baseOffset: 0,
    axis: 'undecided',
    currentOffset: 0,
  });

  // Synchronized iPhone Clock-style circular delete button reveal tied frame-for-frame to x
  const buttonOpacity = useTransform(x, (v) =>
    Math.min(1, Math.max(0, -v / SWIPE_DELETE_OFFSET)),
  );
  const buttonScale = useTransform(x, (v) => {
    const progress = Math.min(1, Math.max(0, -v / SWIPE_DELETE_OFFSET));
    return 0.35 + 0.65 * progress;
  });
  const buttonShiftX = useTransform(x, (v) => {
    const progress = Math.min(1, Math.max(0, -v / SWIPE_DELETE_OFFSET));
    return (1 - progress) * 18;
  });

  // Animate smoothly when open state changes externally (scroll, outside tap, another row swiped)
  useEffect(() => {
    if (isDraggingRef.current) return;
    const targetX = isOpen ? -SWIPE_DELETE_OFFSET : 0;
    if (animTargetRef.current === targetX) return;

    animTargetRef.current = targetX;
    animRef.current?.stop();
    animRef.current = animate(
      x,
      targetX,
      prefersReducedMotion ? REDUCED_MOTION_SNAP : SWIPE_SPRING,
    );
  }, [isOpen, prefersReducedMotion, x]);

  useEffect(() => {
    return () => {
      animRef.current?.stop();
    };
  }, []);

  const isIncome = tx.type === 'income';
  const noteText = tx.note.trim();

  const handlePointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!canSwipe) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;

    // Immediately cancel any in-flight spring for instant interruptibility
    animRef.current?.stop();
    animRef.current = null;

    const currentX = x.get();
    const now = performance.now();
    gestureRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      lastX: e.clientX,
      lastTime: now,
      velocityX: 0,
      hasVelocity: false,
      baseOffset: currentX,
      axis: 'undecided',
      currentOffset: currentX,
    };
  };

  const handlePointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!canSwipe) return;
    const g = gestureRef.current;
    if (g.pointerId !== e.pointerId || g.axis === 'vertical') return;

    const dx = e.clientX - g.startX;
    const dy = e.clientY - g.startY;

    if (g.axis === 'undecided') {
      if (Math.max(Math.abs(dx), Math.abs(dy)) < AXIS_LOCK_THRESHOLD) {
        return;
      }

      // Only claim horizontal swipe when horizontal motion clearly dominates vertical scroll
      if (Math.abs(dx) <= Math.abs(dy) * HORIZONTAL_DOMINANCE_RATIO) {
        g.axis = 'vertical';
        return;
      }

      // Preserve iOS Safari native left-edge back-swipe gesture
      if (g.startX < IOS_EDGE_BACK_GUARD_PX && dx > 0) {
        g.axis = 'vertical';
        return;
      }

      // Do not hijack rightward drag when row is already resting closed
      if (g.baseOffset >= -1 && dx > 0) {
        g.axis = 'vertical';
        return;
      }

      g.axis = 'horizontal';
      g.lastX = e.clientX;
      g.lastTime = performance.now();
      animTargetRef.current = null;
      isDraggingRef.current = true;
      onSwipeStart();

      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        // Ignore capture failure on synthetic or cancelled pointers
      }
      setIsDragging(true);
    }

    if (g.axis === 'horizontal') {
      const now = performance.now();
      const dt = now - g.lastTime;
      if (dt > 0) {
        const instantVx = (e.clientX - g.lastX) / dt;
        g.velocityX = g.hasVelocity
          ? g.velocityX * 0.35 + instantVx * 0.65
          : instantVx;
        g.hasVelocity = true;
        g.lastX = e.clientX;
        g.lastTime = now;
      }

      const nextOffset = computeDampedSwipeOffset(
        g.baseOffset,
        dx,
        SWIPE_DELETE_OFFSET,
        SWIPE_RUBBER_DAMPING,
      );
      g.currentOffset = nextOffset;
      x.set(nextOffset);
    }
  };

  const finishGesture = (
    e: ReactPointerEvent<HTMLDivElement>,
    cancelled: boolean,
  ) => {
    if (!canSwipe) return;
    const g = gestureRef.current;
    if (g.pointerId !== e.pointerId) return;

    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      try {
        e.currentTarget.releasePointerCapture(e.pointerId);
      } catch {
        // Ignore release errors
      }
    }

    const wasHorizontal = g.axis === 'horizontal';
    const finalOffset = g.currentOffset;
    const startedOpen = g.baseOffset < -SWIPE_DELETE_OFFSET * 0.5;
    const isStaleVelocity = performance.now() - g.lastTime > VELOCITY_STALE_MS;
    const releaseVelocityX = isStaleVelocity ? 0 : g.velocityX;

    g.pointerId = null;
    g.axis = 'undecided';

    if (wasHorizontal) {
      suppressClickRef.current = true;
      window.setTimeout(() => {
        suppressClickRef.current = false;
      }, 120);

      isDraggingRef.current = false;
      setIsDragging(false);

      const shouldOpen = cancelled
        ? startedOpen
        : shouldSnapSwipeOpen(
            finalOffset,
            releaseVelocityX,
            startedOpen,
            SWIPE_DELETE_OFFSET,
          );

      const targetX = shouldOpen ? -SWIPE_DELETE_OFFSET : 0;
      const clampedVelocity = Math.max(
        -MAX_SPRING_VELOCITY_PX_S,
        Math.min(MAX_SPRING_VELOCITY_PX_S, releaseVelocityX * 1000),
      );

      animTargetRef.current = targetX;
      animRef.current?.stop();
      animRef.current = animate(
        x,
        targetX,
        prefersReducedMotion
          ? REDUCED_MOTION_SNAP
          : { ...SWIPE_SPRING, velocity: clampedVelocity },
      );

      if (shouldOpen) {
        onOpen();
      } else {
        onClose();
      }
      return;
    }

    // If a brief touch paused an in-flight spring without dragging, settle cleanly back to state
    const expectedX = isOpen ? -SWIPE_DELETE_OFFSET : 0;
    if (Math.abs(x.get() - expectedX) > 0.5) {
      animTargetRef.current = expectedX;
      animRef.current?.stop();
      animRef.current = animate(
        x,
        expectedX,
        prefersReducedMotion ? REDUCED_MOTION_SNAP : SWIPE_SPRING,
      );
    }
  };

  const handleRowClick = () => {
    if (suppressClickRef.current) return;
    if (isOpen) {
      onClose();
      return;
    }
    if (shouldConsumeDismissClick()) return;
    onEdit(tx);
  };

  const handleRowKeyDown = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'Escape' && isOpen) {
      e.preventDefault();
      onClose();
      return;
    }
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      handleRowClick();
    }
  };

  const handleDeleteClick = () => {
    if (!onDelete) return;
    try {
      navigator.vibrate?.(10);
    } catch {
      // Ignore environments without Vibration API
    }
    onDelete(tx.id);
    onClose();
  };

  return (
    <motion.div
      data-swipe-row-id={tx.id}
      initial={false}
      exit={
        prefersReducedMotion
          ? { opacity: 0, transition: REDUCED_MOTION_SNAP }
          : {
              opacity: 0,
              height: 0,
              marginTop: 0,
              marginBottom: 0,
              overflow: 'hidden',
              transition: ROW_EXIT_TRANSITION,
            }
      }
      className="relative overflow-x-clip isolate"
    >
      {/* iPhone Clock-style Pure Red Circular Delete Button */}
      {canSwipe && onDelete && (
        <div
          aria-hidden={!isOpen}
          className="absolute inset-y-0 right-0 pr-1 flex items-center justify-end"
          style={{
            width: SWIPE_DELETE_OFFSET,
            pointerEvents: isOpen && !isDragging ? 'auto' : 'none',
          }}
        >
          <motion.div
            style={{
              opacity: buttonOpacity,
              scale: prefersReducedMotion ? 1 : buttonScale,
              x: prefersReducedMotion ? 0 : buttonShiftX,
              transformOrigin: 'center center',
            }}
            className="will-change-transform"
          >
            <button
              type="button"
              tabIndex={isOpen ? 0 : -1}
              aria-label="删除账单"
              onClick={(e) => {
                e.stopPropagation();
                handleDeleteClick();
              }}
              className="w-11 h-11 rounded-full bg-[#FF3B30] dark:bg-[#FF453A] text-white flex items-center justify-center shrink-0 shadow-[0_2px_8px_rgba(255,59,48,0.28)] dark:shadow-[0_2px_10px_rgba(255,69,58,0.32)] active:scale-90 active:brightness-90 transition-transform duration-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-[#FF3B30] dark:focus-visible:ring-[#FF453A]"
            >
              <Trash2 className="w-5 h-5" strokeWidth={2} aria-hidden="true" />
            </button>
          </motion.div>
        </div>
      )}

      {/* Frameless Transaction Row seamlessly merged with the card surface (zero grey drag box) */}
      <motion.div
        role="button"
        tabIndex={0}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={(e) => finishGesture(e, false)}
        onPointerCancel={(e) => finishGesture(e, true)}
        onClick={handleRowClick}
        onKeyDown={handleRowKeyDown}
        style={{
          x,
          touchAction: 'pan-y',
        }}
        className={`relative z-10 w-full text-left py-1.5 px-1 flex items-center gap-3 select-none will-change-transform cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-black/20 dark:focus-visible:ring-white/30 focus-visible:rounded-2xl ${
          !isDragging && !isOpen
            ? 'active:opacity-65 transition-opacity duration-150'
            : ''
        }`}
      >
        <div className="w-11 h-11 rounded-full bg-[var(--bg-subtle)] flex items-center justify-center shrink-0">
          <CategoryIcon name={category?.icon} className="text-[22px]" />
        </div>

        <div className="min-w-0 flex-1">
          <div className="text-[16px] font-medium text-[var(--text-primary)] leading-tight truncate">
            {category?.name ?? '未分类'}
          </div>
          {noteText && (
            <div className="text-[13px] font-normal text-[var(--text-secondary)] leading-tight truncate mt-0.5">
              {noteText}
            </div>
          )}
        </div>

        <span
          className={`font-num text-[16.5px] font-medium tabular-nums shrink-0 ${
            isIncome
              ? 'text-[var(--text-secondary)]'
              : 'text-[var(--text-primary)]'
          }`}
        >
          {isIncome ? '+¥' : '-¥'}
          {formatSmartAmount(tx.amount)}
        </span>
      </motion.div>
    </motion.div>
  );
}

export function DailyTransactionList({
  transactions,
  categories,
  today,
  onEditTransaction,
  onDeleteTransaction,
  emptyText = '暂无账单记录，点击右上角 + 记一笔',
  nested = false,
}: DailyTransactionListProps) {
  const prefersReducedMotion = useReducedMotion() ?? false;
  const [openTxId, setOpenTxId] = useState<string | null>(null);
  const listRef = useRef<HTMLElement | null>(null);
  const dismissedAtRef = useRef<number>(0);

  const canSwipe = Boolean(onDeleteTransaction);
  const resolvedToday = today ?? formatLocalDate(new Date());

  const closeOpenRow = useCallback(() => {
    setOpenTxId(null);
  }, []);

  // Reset swipe state if the currently open transaction disappears
  useEffect(() => {
    if (openTxId && !transactions.some((t) => t.id === openTxId)) {
      closeOpenRow();
    }
  }, [transactions, openTxId, closeOpenRow]);

  // Auto-collapse open row on page scroll or tapping outside the open row
  useEffect(() => {
    if (!openTxId) return;

    const handleScroll = () => {
      closeOpenRow();
    };

    const handleDocPointerDown = (e: PointerEvent) => {
      const target = e.target as HTMLElement | null;
      const rowEl = target?.closest('[data-swipe-row-id]');
      if (rowEl?.getAttribute('data-swipe-row-id') === openTxId) {
        return;
      }

      if (listRef.current && target && listRef.current.contains(target)) {
        dismissedAtRef.current = Date.now();
      }
      closeOpenRow();
    };

    window.addEventListener('scroll', handleScroll, { passive: true });
    document.addEventListener('pointerdown', handleDocPointerDown, true);
    return () => {
      window.removeEventListener('scroll', handleScroll);
      document.removeEventListener('pointerdown', handleDocPointerDown, true);
    };
  }, [openTxId, closeOpenRow]);

  const shouldConsumeDismissClick = useCallback(() => {
    return Date.now() - dismissedAtRef.current < DISMISS_CLICK_GUARD_MS;
  }, []);

  const categoryMap = useMemo(
    () => new Map(categories.map((c) => [c.id, c])),
    [categories],
  );

  const dailyGroups = useMemo(() => {
    const map = new Map<string, Transaction[]>();
    for (const tx of transactions) {
      const list = map.get(tx.date);
      if (list) {
        list.push(tx);
      } else {
        map.set(tx.date, [tx]);
      }
    }

    return Array.from(map.entries())
      .sort(([dateA], [dateB]) => (dateA < dateB ? 1 : -1))
      .map(([date, list]) => {
        const items = [...list].sort((a, b) => b.createdAt - a.createdAt);
        let expenseRaw = 0;
        let incomeRaw = 0;
        for (const tx of items) {
          if (tx.type === 'expense') {
            expenseRaw += tx.amount;
          } else if (tx.type === 'income') {
            incomeRaw += tx.amount;
          }
        }
        return {
          date,
          label: formatDailyGroupHeading(date, resolvedToday),
          items,
          dayExpense: roundMoney(expenseRaw),
          dayIncome: roundMoney(incomeRaw),
        };
      });
  }, [transactions, resolvedToday]);

  const cardSurfaceClass = nested
    ? 'surface-card-lg !border-[var(--border-hairline)]'
    : 'surface-card-lg';

  if (dailyGroups.length === 0) {
    return (
      <section aria-label="每日明细">
        <div className={`${cardSurfaceClass} px-4 py-7 text-center`}>
          <p className="text-[13px] text-[var(--text-secondary)]">
            {emptyText}
          </p>
        </div>
      </section>
    );
  }

  return (
    <section ref={listRef} aria-label="每日明细" className="space-y-3">
      {dailyGroups.map((group) => (
        <div key={group.date} className={`${cardSurfaceClass} px-4 py-3.5`}>
          {/* Single-day header tucked inside the top of the daily surface card */}
          <div className="px-1 pb-2 flex items-center justify-between gap-2">
            <span className="text-[14px] font-medium text-[var(--text-primary)] tabular-nums">
              {group.label}
            </span>
            <div className="flex items-center gap-3 text-[13px] font-normal tabular-nums">
              <span className="text-[var(--text-secondary)]">
                支{' '}
                <span
                  className={
                    group.dayExpense > 0
                      ? 'font-medium text-[var(--text-primary)]'
                      : 'font-normal text-[var(--text-tertiary)]'
                  }
                >
                  {group.dayExpense > 0
                    ? `¥${formatSmartAmount(group.dayExpense)}`
                    : '0'}
                </span>
              </span>
              <span className="text-[var(--text-secondary)]">
                收{' '}
                <span
                  className={
                    group.dayIncome > 0
                      ? 'font-medium text-[var(--text-primary)]'
                      : 'font-normal text-[var(--text-tertiary)]'
                  }
                >
                  {group.dayIncome > 0
                    ? `¥${formatSmartAmount(group.dayIncome)}`
                    : '0'}
                </span>
              </span>
            </div>
          </div>

          {/* Open frameless transaction rows separated naturally by vertical rhythm */}
          <div className="space-y-0.5">
            <AnimatePresence initial={false}>
              {group.items.map((tx) => (
                <SwipeableTransactionRow
                  key={tx.id}
                  tx={tx}
                  category={categoryMap.get(tx.categoryId)}
                  canSwipe={canSwipe}
                  isOpen={openTxId === tx.id}
                  prefersReducedMotion={prefersReducedMotion}
                  onSwipeStart={() => {
                    if (openTxId && openTxId !== tx.id) {
                      setOpenTxId(null);
                    }
                  }}
                  onOpen={() => setOpenTxId(tx.id)}
                  onClose={closeOpenRow}
                  onEdit={onEditTransaction}
                  onDelete={onDeleteTransaction}
                  shouldConsumeDismissClick={shouldConsumeDismissClick}
                />
              ))}
            </AnimatePresence>
          </div>
        </div>
      ))}
    </section>
  );
}
