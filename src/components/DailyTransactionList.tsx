import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import type { Category, Transaction } from '../types/ledger';
import {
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
const SWIPE_CAPSULE_ACTION_WIDTH = 136;
const SWIPE_SINGLE_ACTION_WIDTH = 74;
const AXIS_LOCK_THRESHOLD = 8;
const IOS_EDGE_BACK_GUARD_PX = 24;
const VELOCITY_STALE_MS = 120;
const SWIPE_SPRING = 'cubic-bezier(0.22, 1, 0.36, 1)';
const SWIPE_DURATION_MS = 380;
const DISMISS_CLICK_GUARD_MS = 350;

interface DailyTransactionListProps {
  transactions: Transaction[];
  categories: Category[];
  onEditTransaction: (tx: Transaction) => void;
  onDuplicateTransaction?: (tx: Transaction) => void;
  onDeleteTransaction?: (id: string) => void;
  emptyText?: string;
}

function formatDailyGroupHeading(dateStr: string): string {
  const { year, month, day } = parseDateString(dateStr);
  const weekday = new Date(Date.UTC(year, month - 1, day)).getUTCDay();
  return `${month}月${day}日 周${WEEKDAY_NAMES[weekday]}`;
}

function formatTime(timestamp: number): string {
  const dt = new Date(timestamp);
  const hh = String(dt.getHours()).padStart(2, '0');
  const mm = String(dt.getMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
}

interface SwipeableTransactionRowProps {
  tx: Transaction;
  category?: Category;
  canSwipe: boolean;
  isOpen: boolean;
  isConfirmingDelete: boolean;
  onOpen: () => void;
  onClose: () => void;
  onEdit: (tx: Transaction) => void;
  onDuplicate?: (tx: Transaction) => void;
  onRequestDelete: () => void;
  onConfirmDelete?: (id: string) => void;
  shouldConsumeDismissClick: () => boolean;
}

function SwipeableTransactionRow({
  tx,
  category,
  canSwipe,
  isOpen,
  isConfirmingDelete,
  onOpen,
  onClose,
  onEdit,
  onDuplicate,
  onRequestDelete,
  onConfirmDelete,
  shouldConsumeDismissClick,
}: SwipeableTransactionRowProps) {
  const [isDragging, setIsDragging] = useState(false);
  const [dragOffset, setDragOffset] = useState<number | null>(null);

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

  const isIncome = tx.type === 'income';
  const timeText = formatTime(tx.createdAt);
  const noteText = tx.note.trim();
  const metaText = noteText ? `${timeText} · ${noteText}` : timeText;

  const actionCount = (onDuplicate ? 1 : 0) + (onConfirmDelete ? 1 : 0);
  const maxOffset =
    actionCount === 1 ? SWIPE_SINGLE_ACTION_WIDTH : SWIPE_CAPSULE_ACTION_WIDTH;

  // Signed translation offset: <= 0 when swiping left, > 0 when rubber-banding right
  const effectiveSignedOffset =
    isDragging && dragOffset !== null
      ? dragOffset
      : isOpen
        ? -maxOffset
        : 0;
  // Positive left-swipe distance used for synchronized capsule button reveal
  const leftOffset = Math.max(0, -effectiveSignedOffset);
  const progress = Math.min(1, leftOffset / maxOffset);
  const trayShiftX = Math.max(0, maxOffset - leftOffset);
  const trayScale = 0.86 + 0.14 * progress;

  const handlePointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!canSwipe) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;

    const baseOffset = isOpen ? -maxOffset : 0;
    const now = performance.now();
    gestureRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      lastX: e.clientX,
      lastTime: now,
      velocityX: 0,
      hasVelocity: false,
      baseOffset,
      axis: 'undecided',
      currentOffset: baseOffset,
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

      if (Math.abs(dy) >= Math.abs(dx)) {
        g.axis = 'vertical';
        return;
      }

      // Preserve iOS Safari native left-edge back-swipe gesture
      if (g.startX < IOS_EDGE_BACK_GUARD_PX && dx > 0) {
        g.axis = 'vertical';
        return;
      }

      g.axis = 'horizontal';
      g.lastX = e.clientX;
      g.lastTime = performance.now();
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

      const nextOffset = computeDampedSwipeOffset(g.baseOffset, dx, maxOffset);
      g.currentOffset = nextOffset;
      setDragOffset(nextOffset);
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
    const startedOpen = g.baseOffset < 0;
    const isStaleVelocity = performance.now() - g.lastTime > VELOCITY_STALE_MS;
    const releaseVelocityX = isStaleVelocity ? 0 : g.velocityX;

    g.pointerId = null;
    g.axis = 'undecided';

    if (wasHorizontal) {
      suppressClickRef.current = true;
      window.setTimeout(() => {
        suppressClickRef.current = false;
      }, 120);

      setIsDragging(false);
      setDragOffset(null);

      if (cancelled) {
        if (!startedOpen) onClose();
        return;
      }

      const shouldOpen = shouldSnapSwipeOpen(
        finalOffset,
        releaseVelocityX,
        startedOpen,
        maxOffset,
      );

      if (shouldOpen) {
        onOpen();
      } else {
        onClose();
      }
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
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      handleRowClick();
    }
  };

  return (
    <div
      data-swipe-row-id={tx.id}
      className="relative overflow-hidden rounded-full isolate"
    >
      {/* Right-side full-pill action buttons revealed naturally as the capsule slides left */}
      {canSwipe && (
        <div
          aria-hidden={!isOpen}
          className={`absolute inset-y-0 right-0 flex items-center justify-end gap-1.5 pl-2 will-change-transform ${
            isDragging ? 'transition-none' : ''
          }`}
          style={{
            width: maxOffset,
            opacity: progress,
            transformOrigin: 'right center',
            transform: `translate3d(${trayShiftX}px, 0, 0) scale(${trayScale})`,
            pointerEvents: isOpen && !isDragging ? 'auto' : 'none',
            transition: isDragging
              ? 'none'
              : `transform ${SWIPE_DURATION_MS}ms ${SWIPE_SPRING}, opacity ${SWIPE_DURATION_MS}ms ${SWIPE_SPRING}`,
          }}
        >
          {onDuplicate && (
            <button
              type="button"
              tabIndex={isOpen ? 0 : -1}
              aria-label="再记一笔"
              onClick={(e) => {
                e.stopPropagation();
                onDuplicate(tx);
                onClose();
              }}
              className="flex-1 h-[44px] px-3.5 rounded-full bg-white/[0.16] border border-white/[0.24] shadow-[inset_0_1px_0_rgba(255,255,255,0.16)] text-white text-[12px] font-semibold leading-none whitespace-nowrap flex items-center justify-center hover:bg-white/[0.22] active:scale-95 transition-all duration-200 ease-out"
            >
              再记
            </button>
          )}
          {onConfirmDelete && (
            <button
              type="button"
              tabIndex={isOpen ? 0 : -1}
              aria-label={isConfirmingDelete ? '确认删除账单' : '删除账单'}
              onClick={(e) => {
                e.stopPropagation();
                if (isConfirmingDelete) {
                  onConfirmDelete(tx.id);
                  onClose();
                } else {
                  onRequestDelete();
                }
              }}
              className={`flex-1 h-[44px] px-3.5 rounded-full backdrop-blur-xl border text-[12px] leading-none whitespace-nowrap flex items-center justify-center active:scale-95 transition-all duration-200 ease-out ${
                isConfirmingDelete
                  ? 'bg-[#FDA4AF] text-[#121524] border-[#FDA4AF] font-bold shadow-[0_4px_12px_rgba(0,0,0,0.22)]'
                  : 'bg-[#FDA4AF]/[0.18] text-[#FDA4AF] border-[#FDA4AF]/[0.32] shadow-[inset_0_1px_0_rgba(255,255,255,0.12)] font-semibold hover:bg-[#FDA4AF]/[0.24]'
              }`}
            >
              {isConfirmingDelete ? '确认' : '删除'}
            </button>
          )}
        </div>
      )}

      {/* Standalone full-pill luminous transaction capsule nested inside the frosted daily card */}
      <div
        role="button"
        tabIndex={0}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={(e) => finishGesture(e, false)}
        onPointerCancel={(e) => finishGesture(e, true)}
        onClick={handleRowClick}
        onKeyDown={handleRowKeyDown}
        style={{
          touchAction: 'pan-y',
          transform: `translate3d(${effectiveSignedOffset}px, 0, 0)`,
          transition: isDragging
            ? 'none'
            : `transform ${SWIPE_DURATION_MS}ms ${SWIPE_SPRING}, background-color 150ms ease`,
        }}
        className={`relative z-10 w-full text-left rounded-full bg-white/[0.085] border border-white/[0.14] shadow-[inset_0_1px_0_rgba(255,255,255,0.12)] px-4 py-3 flex items-center gap-3 hover:bg-white/[0.11] active:bg-white/[0.13] transition-colors select-none will-change-transform cursor-pointer ${
          isDragging ? 'transition-none' : ''
        }`}
      >
        <CategoryIcon
          name={category?.icon ?? 'Tag'}
          className="w-5 h-5 text-white/90 shrink-0"
          strokeWidth={2}
        />

        <div className="min-w-0 flex-1">
          <div className="text-[14px] font-semibold text-white leading-tight truncate">
            {category?.name ?? '未分类'}
          </div>
          <div className="text-[11px] text-white/55 leading-tight truncate mt-0.5 tabular-nums">
            {metaText}
          </div>
        </div>

        <span
          className={`text-[15px] font-bold tabular-nums shrink-0 ${
            isIncome ? 'text-white/85' : 'text-white'
          }`}
        >
          {isIncome ? '+¥' : '-¥'}
          {formatSmartAmount(tx.amount)}
        </span>
      </div>
    </div>
  );
}

export function DailyTransactionList({
  transactions,
  categories,
  onEditTransaction,
  onDuplicateTransaction,
  onDeleteTransaction,
  emptyText = '暂无账单记录，点击右上角 + 记一笔',
}: DailyTransactionListProps) {
  const [openTxId, setOpenTxId] = useState<string | null>(null);
  const [confirmDeleteTxId, setConfirmDeleteTxId] = useState<string | null>(
    null,
  );
  const listRef = useRef<HTMLElement | null>(null);
  const dismissedAtRef = useRef<number>(0);

  const canSwipe = Boolean(onDuplicateTransaction || onDeleteTransaction);

  const closeOpenRow = useCallback(() => {
    setOpenTxId(null);
    setConfirmDeleteTxId(null);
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
          label: formatDailyGroupHeading(date),
          items,
          dayExpense: roundMoney(expenseRaw),
          dayIncome: roundMoney(incomeRaw),
        };
      });
  }, [transactions]);

  if (dailyGroups.length === 0) {
    return (
      <section aria-label="每日明细">
        <div className="rounded-[28px] bg-white/[0.045] backdrop-blur-xl border border-white/[0.09] shadow-[inset_0_1px_0_rgba(255,255,255,0.08)] px-4 py-7 text-center">
          <p className="text-[13px] text-white/55">{emptyText}</p>
        </div>
      </section>
    );
  }

  return (
    <section ref={listRef} aria-label="每日明细" className="space-y-4">
      {dailyGroups.map((group) => (
        <div
          key={group.date}
          className="rounded-[28px] bg-white/[0.045] backdrop-blur-xl border border-white/[0.09] shadow-[inset_0_1px_0_rgba(255,255,255,0.08)] p-3"
        >
          {/* Single-day header tucked inside the top of the daily glass card */}
          <div className="px-2 pt-0.5 pb-2.5 flex items-center justify-between gap-2">
            <span className="text-[13px] font-semibold text-white/65 tabular-nums">
              {group.label}
            </span>
            <div className="flex items-center gap-3 text-[12px] tabular-nums">
              <span className="text-white/50">
                支{' '}
                <span
                  className={
                    group.dayExpense > 0
                      ? 'font-semibold text-white/90'
                      : 'font-medium text-white/50'
                  }
                >
                  {group.dayExpense > 0
                    ? `¥${formatSmartAmount(group.dayExpense)}`
                    : '0'}
                </span>
              </span>
              <span className="text-white/50">
                收{' '}
                <span
                  className={
                    group.dayIncome > 0
                      ? 'font-semibold text-white/90'
                      : 'font-medium text-white/50'
                  }
                >
                  {group.dayIncome > 0
                    ? `¥${formatSmartAmount(group.dayIncome)}`
                    : '0'}
                </span>
              </span>
            </div>
          </div>

          {/* Independent full-pill transaction capsules nested inside the card */}
          <div className="space-y-2">
            {group.items.map((tx) => (
              <SwipeableTransactionRow
                key={tx.id}
                tx={tx}
                category={categoryMap.get(tx.categoryId)}
                canSwipe={canSwipe}
                isOpen={openTxId === tx.id}
                isConfirmingDelete={confirmDeleteTxId === tx.id}
                onOpen={() => {
                  setOpenTxId(tx.id);
                  setConfirmDeleteTxId(null);
                }}
                onClose={closeOpenRow}
                onEdit={onEditTransaction}
                onDuplicate={onDuplicateTransaction}
                onRequestDelete={() => setConfirmDeleteTxId(tx.id)}
                onConfirmDelete={onDeleteTransaction}
                shouldConsumeDismissClick={shouldConsumeDismissClick}
              />
            ))}
          </div>
        </div>
      ))}
    </section>
  );
}
