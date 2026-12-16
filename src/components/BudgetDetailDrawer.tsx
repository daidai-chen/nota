import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import {
  CalendarDays,
  CalendarRange,
  ChevronLeft,
  ChevronRight,
  MoreHorizontal,
  Pencil,
  PieChart,
  Trash2,
  X,
} from 'lucide-react';
import type {
  BudgetCycle,
  BudgetRule,
  Category,
  Transaction,
} from '../types/ledger';
import { formatMoney, parseDateString, roundMoney } from '../core/budget';
import {
  getBudgetRuleSnapshot,
  hasValidCustomCycleDates,
  isImplicitCycleBudgetRule,
  sortCyclesChronologically,
} from '../core/budgetRules';
import {
  getBudgetDailyRhythm,
  getSmartBudgetInsight,
  type BudgetDailyRhythmDay,
} from '../core/budgetSmart';
import { buildSquircleMaskDataUri } from '../core/squircle';
import { CategoryIcon, getCategoryBadgeBg } from '../utils/icons';
import { BottomSheet } from './BottomSheet';
import { DailyTransactionList } from './DailyTransactionList';
import { EMPTY_STATE_COPY, EmptyState } from './EmptyState';

export interface BudgetDetailDrawerProps {
  open: boolean;
  rule: BudgetRule | null;
  today: string;
  cycles: BudgetCycle[];
  activeCycleId: string | null;
  categories: Category[];
  transactions: Transaction[];
  initialSelectedDate?: string | null;
  onClose: () => void;
  onEditRule: (rule: BudgetRule) => void;
  onDeleteRule: (ruleId: string) => void;
  onCreateRuleFromCycle: (cycleRule: BudgetRule) => void;
  onManageCycles?: () => void;
  onEditTransaction: (tx: Transaction) => void;
  onDuplicateTransaction: (tx: Transaction) => void;
  onDeleteTransaction: (id: string) => void;
}

const HEADER_BADGE_SIZE = 26;
const HEADER_BADGE_RADIUS = 9;
const HEADER_BADGE_MASK = buildSquircleMaskDataUri(
  HEADER_BADGE_SIZE,
  HEADER_BADGE_SIZE,
  HEADER_BADGE_RADIUS,
);

const MONO_SEGMENT_OPACITIES = [1, 0.62, 0.38, 0.22, 0.12] as const;

function resolveCurrentCycleIdx(
  cycles: BudgetCycle[],
  referenceToday: string,
  activeCycleId: string | null,
): number {
  const ordered = sortCyclesChronologically(cycles);
  if (ordered.length === 0) return -1;
  if (activeCycleId) {
    const idx = ordered.findIndex((c) => c.id === activeCycleId);
    if (idx !== -1) return idx;
  }
  const containingIdx = ordered.findIndex(
    (c) => referenceToday >= c.startDate && referenceToday <= c.endDate,
  );
  if (containingIdx !== -1) return containingIdx;
  return ordered.length - 1;
}

function getMatrixCellAriaLabel(
  day: BudgetDailyRhythmDay,
  isSelected: boolean,
): string {
  const { month, day: dayNum } = parseDateString(day.date);
  const datePart = day.isToday
    ? `今天，${month}月${dayNum}日`
    : `${month}月${dayNum}日`;
  const selectedPart = isSelected ? '，已选中' : '';
  if (day.status === 'future') return `${datePart}，尚未到来`;
  if (day.status === 'empty') return `${datePart}，无支出${selectedPart}`;
  if (day.status === 'over') {
    return `${datePart}，单日超支，共花费 ¥${formatMoney(day.spent)}${selectedPart}`;
  }
  return `${datePart}，守住节奏，共花费 ¥${formatMoney(day.spent)}${selectedPart}`;
}

export function BudgetDetailDrawer({
  open,
  rule,
  today,
  cycles,
  activeCycleId,
  categories,
  transactions,
  initialSelectedDate = null,
  onClose,
  onEditRule,
  onDeleteRule,
  onCreateRuleFromCycle,
  onManageCycles,
  onEditTransaction,
  onDuplicateTransaction,
  onDeleteTransaction,
}: BudgetDetailDrawerProps) {
  const prefersReducedMotion = useReducedMotion() ?? false;
  const [offset, setOffset] = useState(0);
  const [selectedDate, setSelectedDate] = useState<string | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const lastRuleRef = useRef<BudgetRule | null>(rule);

  if (rule) {
    lastRuleRef.current = rule;
  }
  const activeRule = rule ?? lastRuleRef.current;

  // Reset offset, menu, and apply optional initial selected date whenever drawer opens or switches rule
  useEffect(() => {
    if (open) {
      setOffset(0);
      setSelectedDate(initialSelectedDate ?? null);
      setMenuOpen(false);
      setConfirmDelete(false);
    }
  }, [open, rule?.id, initialSelectedDate]);

  // Close overflow menu when tapping anywhere outside
  useEffect(() => {
    if (!menuOpen) return;
    const handleOutside = (e: PointerEvent) => {
      const target = e.target as HTMLElement | null;
      if (target?.closest('[data-budget-detail-menu]')) return;
      setMenuOpen(false);
      setConfirmDelete(false);
    };
    document.addEventListener('pointerdown', handleOutside, true);
    return () =>
      document.removeEventListener('pointerdown', handleOutside, true);
  }, [menuOpen]);

  const isImplicitCycle = activeRule
    ? isImplicitCycleBudgetRule(activeRule)
    : false;

  const isOneTimeCustomRange = activeRule
    ? hasValidCustomCycleDates(activeRule)
    : false;

  // Compute safe period offset bounds (always locked at max = 0 so user never enters future periods)
  const minOffset = useMemo(() => {
    if (!activeRule || isOneTimeCustomRange) return 0;
    if (activeRule.period === 'cycle') {
      const currentIdx = resolveCurrentCycleIdx(cycles, today, activeCycleId);
      return currentIdx > 0 ? -currentIdx : 0;
    }
    if (activeRule.period === 'daily') return -3650;
    if (activeRule.period === 'weekly') return -520;
    if (activeRule.period === 'monthly') return -120;
    return -30; // yearly
  }, [activeRule, isOneTimeCustomRange, cycles, today, activeCycleId]);

  const clampedOffset = Math.max(minOffset, Math.min(0, offset));

  const snapshot = useMemo(() => {
    if (!activeRule) return null;
    return getBudgetRuleSnapshot(
      activeRule,
      transactions,
      today,
      clampedOffset,
      {
        cycles,
        activeCycleId,
        useCycleInitialBudget: isImplicitCycle,
      },
    );
  }, [
    activeRule,
    transactions,
    today,
    clampedOffset,
    cycles,
    activeCycleId,
    isImplicitCycle,
  ]);

  // Clear selectedDate if it falls outside the currently viewed period
  useEffect(() => {
    if (!selectedDate || !snapshot) return;
    if (selectedDate < snapshot.startDate || selectedDate > snapshot.endDate) {
      setSelectedDate(null);
    }
  }, [selectedDate, snapshot]);

  const categoryMap = useMemo(
    () => new Map(categories.map((c) => [c.id, c])),
    [categories],
  );

  const category = useMemo(() => {
    if (!activeRule || activeRule.categoryId === null) return null;
    return categoryMap.get(activeRule.categoryId) ?? null;
  }, [activeRule, categoryMap]);

  const insight = useMemo(() => {
    if (!activeRule || !snapshot) return null;
    return getSmartBudgetInsight({
      rule: activeRule,
      snapshot,
      today,
      categories,
    });
  }, [activeRule, snapshot, today, categories]);

  const rhythm = useMemo(() => {
    if (!snapshot) return null;
    return getBudgetDailyRhythm({
      snapshot,
      today,
      categories,
    });
  }, [snapshot, today, categories]);

  const crossesMonthBoundary = useMemo(() => {
    if (!snapshot) return false;
    const s = parseDateString(snapshot.startDate);
    const e = parseDateString(snapshot.endDate);
    return s.year !== e.year || s.month !== e.month;
  }, [snapshot]);

  // Restrained monochrome category share strip for total budget only
  const categoryBreakdown = useMemo(() => {
    if (!activeRule || activeRule.categoryId !== null || !snapshot) return [];
    if (snapshot.spent <= 0) return [];

    const totals = new Map<string, number>();
    for (const tx of snapshot.matchedTransactions) {
      totals.set(
        tx.categoryId,
        roundMoney((totals.get(tx.categoryId) ?? 0) + tx.amount),
      );
    }

    const sorted = Array.from(totals.entries())
      .map(([catId, amount]) => ({
        catId,
        name: categoryMap.get(catId)?.name ?? '未分类',
        amount,
        share: amount / snapshot.spent,
      }))
      .sort((a, b) => b.amount - a.amount);

    if (sorted.length <= 4) return sorted;

    const top = sorted.slice(0, 4);
    const restAmount = roundMoney(
      sorted.slice(4).reduce((acc, item) => acc + item.amount, 0),
    );
    if (restAmount > 0) {
      top.push({
        catId: '__other__',
        name: '其他',
        amount: restAmount,
        share: restAmount / snapshot.spent,
      });
    }
    return top;
  }, [activeRule, snapshot, categoryMap]);

  const visibleTransactions = useMemo(() => {
    if (!snapshot) return [];
    if (!selectedDate) return snapshot.matchedTransactions;
    return snapshot.matchedTransactions.filter(
      (tx) => tx.date === selectedDate,
    );
  }, [snapshot, selectedDate]);

  const selectedDayMeta = useMemo(() => {
    if (!selectedDate) return null;
    const { month, day } = parseDateString(selectedDate);
    const total = roundMoney(
      visibleTransactions.reduce((acc, tx) => acc + tx.amount, 0),
    );
    return {
      label: `${month}月${day}日`,
      total,
    };
  }, [selectedDate, visibleTransactions]);

  const canGoPrev = !isOneTimeCustomRange && clampedOffset > minOffset;
  const canGoNext = !isOneTimeCustomRange && clampedOffset < 0;

  const handleStepPeriod = useCallback(
    (delta: -1 | 1) => {
      setSelectedDate(null);
      setOffset((prev) => Math.max(minOffset, Math.min(0, prev + delta)));
    },
    [minOffset],
  );

  const handleToggleDay = useCallback((date: string) => {
    setSelectedDate((prev) => (prev === date ? null : date));
  }, []);

  const title =
    !activeRule || activeRule.categoryId === null
      ? '总预算'
      : category?.name ?? '未分类';

  const showRollover = Boolean(
    activeRule && snapshot && activeRule.rollover && snapshot.rolloverAmount !== 0,
  );
  const rolloverPrefix =
    snapshot && snapshot.rolloverAmount > 0 ? '+¥' : '-¥';

  const header = (
    <div className="space-y-3">
      <div className="relative flex items-center justify-between gap-2">
        {/* Left Close Button: 36px visual circle + invisible 44x44px hit target */}
        <button
          type="button"
          aria-label="关闭"
          onClick={onClose}
          className="liquid-glass-circle-btn relative before:content-[''] before:absolute before:-inset-1 w-9 h-9 rounded-full flex items-center justify-center text-[var(--text-primary)] active:scale-95 transition-transform shrink-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-black/25 dark:focus-visible:ring-white/35"
        >
          <X className="w-[17px] h-[17px]" strokeWidth={2} />
        </button>

        {/* Center Title: pure text for total budget; concentric Emoji badge for category budget */}
        <div className="min-w-0 flex-1 flex items-center justify-center gap-2 px-1">
          {activeRule && activeRule.categoryId !== null && (
            <div
              className="category-badge-squircle w-[26px] h-[26px] rounded-[9px] flex items-center justify-center shrink-0"
              style={{
                backgroundColor: getCategoryBadgeBg(
                  category?.id,
                  category?.icon,
                ),
                WebkitMaskImage: HEADER_BADGE_MASK,
                maskImage: HEADER_BADGE_MASK,
                WebkitMaskSize: '100% 100%',
                maskSize: '100% 100%',
                WebkitMaskRepeat: 'no-repeat',
                maskRepeat: 'no-repeat',
              }}
            >
              <CategoryIcon name={category?.icon} className="text-[14px]" />
            </div>
          )}
          <h2 className="text-[16px] font-semibold text-[var(--text-primary)] tracking-tight truncate">
            {title}
          </h2>
        </div>

        {/* Right Overflow Menu Button: 36px visual circle + invisible 44x44px hit target */}
        <div className="relative shrink-0" data-budget-detail-menu>
          <button
            type="button"
            aria-label="更多操作"
            aria-haspopup="menu"
            aria-expanded={menuOpen}
            onClick={() => {
              setMenuOpen((prev) => !prev);
              setConfirmDelete(false);
            }}
            className="liquid-glass-circle-btn relative before:content-[''] before:absolute before:-inset-1 w-9 h-9 rounded-full flex items-center justify-center text-[var(--text-primary)] active:scale-95 transition-transform focus:outline-none focus-visible:ring-2 focus-visible:ring-black/25 dark:focus-visible:ring-white/35"
          >
            <MoreHorizontal className="w-[17px] h-[17px]" strokeWidth={2} />
          </button>

          <AnimatePresence>
            {menuOpen && activeRule && (
              <motion.div
                role="menu"
                aria-label="预算操作菜单"
                initial={
                  prefersReducedMotion
                    ? { opacity: 0 }
                    : { opacity: 0, scale: 0.78, y: -8, filter: 'blur(5px)' }
                }
                animate={
                  prefersReducedMotion
                    ? { opacity: 1 }
                    : { opacity: 1, scale: 1, y: 0, filter: 'blur(0px)' }
                }
                exit={
                  prefersReducedMotion
                    ? { opacity: 0, transition: { duration: 0.1 } }
                    : {
                        opacity: 0,
                        scale: 0.85,
                        y: -6,
                        filter: 'blur(4px)',
                        transition: { duration: 0.14 },
                      }
                }
                transition={
                  prefersReducedMotion
                    ? { duration: 0.1 }
                    : { type: 'spring', stiffness: 460, damping: 30, mass: 0.76 }
                }
                style={{ transformOrigin: 'top right' }}
                className="liquid-glass-menu absolute right-0 top-[44px] z-40 w-[188px] rounded-[22px] p-1.5 space-y-0.5 will-change-transform"
              >
                {isImplicitCycle ? (
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setMenuOpen(false);
                      onCreateRuleFromCycle(activeRule);
                    }}
                    className="w-full px-3.5 py-2.5 rounded-[15px] flex items-center gap-2.5 text-[14px] font-normal text-[var(--text-primary)] hover:bg-black/[0.04] dark:hover:bg-white/[0.08] active:scale-[0.98] transition-all"
                  >
                    <Pencil
                      className="w-4 h-4 text-[var(--text-secondary)] shrink-0"
                      strokeWidth={1.9}
                    />
                    <span>编辑预算</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setMenuOpen(false);
                      setConfirmDelete(false);
                      onEditRule(activeRule);
                    }}
                    className="w-full px-3.5 py-2.5 rounded-[15px] flex items-center gap-2.5 text-[14px] font-normal text-[var(--text-primary)] hover:bg-black/[0.04] dark:hover:bg-white/[0.08] active:scale-[0.98] transition-all"
                  >
                    <Pencil
                      className="w-4 h-4 text-[var(--text-secondary)] shrink-0"
                      strokeWidth={1.9}
                    />
                    <span>编辑预算</span>
                  </button>
                )}

                {onManageCycles && (
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setMenuOpen(false);
                      setConfirmDelete(false);
                      onManageCycles();
                    }}
                    className="w-full px-3.5 py-2.5 rounded-[15px] flex items-center gap-2.5 text-[14px] font-normal text-[var(--text-primary)] hover:bg-black/[0.04] dark:hover:bg-white/[0.08] active:scale-[0.98] transition-all"
                  >
                    <CalendarRange
                      className="w-4 h-4 text-[var(--text-secondary)] shrink-0"
                      strokeWidth={1.9}
                    />
                    <span>管理生活费周期</span>
                  </button>
                )}

                {!isImplicitCycle && (
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      if (confirmDelete) {
                        setMenuOpen(false);
                        setConfirmDelete(false);
                        onDeleteRule(activeRule.id);
                      } else {
                        setConfirmDelete(true);
                      }
                    }}
                    className={`w-full px-3.5 py-2.5 rounded-[15px] flex items-center gap-2.5 text-[14px] active:scale-[0.98] transition-all ${
                      confirmDelete
                        ? 'bg-[var(--danger-bg)] text-white font-medium shadow-sm'
                        : 'text-[var(--danger-text)] font-normal hover:bg-[var(--danger-soft)]'
                    }`}
                  >
                    <Trash2 className="w-4 h-4 shrink-0" strokeWidth={1.9} />
                    <span>{confirmDelete ? '确认删除' : '删除预算'}</span>
                  </button>
                )}
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </div>

      {/* Compact Centered Period Switcher (tap-only, high-contrast CalendarDays icon + date) */}
      {activeRule && snapshot && (
        <div className="flex items-center justify-center gap-2">
          {!isOneTimeCustomRange && (
            <button
              type="button"
              aria-label="上一周期"
              disabled={!canGoPrev}
              onClick={() => handleStepPeriod(-1)}
              className="relative before:content-[''] before:absolute before:-inset-2 w-7 h-7 rounded-full inline-flex items-center justify-center text-[var(--text-primary)] opacity-75 disabled:opacity-25 active:scale-90 transition-all focus:outline-none focus-visible:ring-2 focus-visible:ring-black/20 dark:focus-visible:ring-white/30"
            >
              <ChevronLeft className="w-[17px] h-[17px]" strokeWidth={2.1} />
            </button>
          )}

          <div className="inline-flex items-center justify-center gap-1.5 px-1 min-w-0 max-w-[260px]">
            <CalendarDays
              className="w-[17px] h-[17px] text-[var(--text-primary)] shrink-0"
              strokeWidth={2}
              aria-hidden="true"
            />
            <span className="text-[14.5px] font-semibold tracking-[-0.01em] text-[var(--text-primary)] font-num tabular-nums leading-none truncate">
              {snapshot.periodLabel}
            </span>
          </div>

          {!isOneTimeCustomRange && (
            <button
              type="button"
              aria-label="下一周期"
              disabled={!canGoNext}
              onClick={() => handleStepPeriod(1)}
              className="relative before:content-[''] before:absolute before:-inset-2 w-7 h-7 rounded-full inline-flex items-center justify-center text-[var(--text-primary)] opacity-75 disabled:opacity-25 active:scale-90 transition-all focus:outline-none focus-visible:ring-2 focus-visible:ring-black/20 dark:focus-visible:ring-white/30"
            >
              <ChevronRight className="w-[17px] h-[17px]" strokeWidth={2.1} />
            </button>
          )}
        </div>
      )}
    </div>
  );

  return (
    <BottomSheet
      open={open}
      ariaLabel={`${title}详情`}
      onClose={onClose}
      header={header}
      surfaceVariant="glass"
      showGrabber={true}
      headerPaddingClassName="px-4 pt-2.5 pb-3"
      heightClassName="h-[88vh] max-h-[88vh]"
    >
      {activeRule && snapshot && insight && rhythm ? (
        <div className="space-y-4 pb-[calc(env(safe-area-inset-bottom)+24px)]">
          {/* Frameless 7-Column Calendar Matrix + Bottom Summary & Monochrome Category Strip */}
          <section className="pt-3.5 space-y-4">
            {/* Full-Cycle 7-Column Integrated Rounded Vertical Calendar Cards */}
            <div
              className={
                rhythm.days.length > 62
                  ? 'max-h-[372px] overflow-y-auto no-scrollbar p-0.5'
                  : 'py-0.5'
              }
            >
              <div
                role="group"
                aria-label="全周期每日消费节奏"
                className="grid grid-cols-7 gap-1.5"
              >
                {rhythm.days.map((day, idx) => {
                  const isSelected = selectedDate === day.date;
                  const { month, day: dayNum } = parseDateString(day.date);
                  const dateCaption = day.isToday
                    ? '今'
                    : crossesMonthBoundary && (dayNum === 1 || idx === 0)
                      ? `${month}/${dayNum}`
                      : String(dayNum);

                  if (day.isFuture) {
                    return (
                      <div
                        key={day.date}
                        aria-label={getMatrixCellAriaLabel(day, false)}
                        className="nota-cal-cell-future h-[60px] w-full rounded-[12px] px-[5px] pt-[5px] pb-[5px] flex flex-col justify-start items-start select-none"
                      >
                        <span
                          className={`font-num text-[11px] leading-none tabular-nums font-normal text-[var(--text-tertiary)] ${
                            dateCaption.length >= 4 ? 'tracking-[-0.04em]' : ''
                          }`}
                        >
                          {dateCaption}
                        </span>
                      </div>
                    );
                  }

                  return (
                    <button
                      key={day.date}
                      type="button"
                      aria-pressed={isSelected}
                      aria-label={getMatrixCellAriaLabel(day, isSelected)}
                      onClick={() => handleToggleDay(day.date)}
                      className={`nota-reduced-transition h-[60px] w-full rounded-[12px] px-[5px] pt-[5px] pb-[5px] flex flex-col justify-between select-none active:scale-[0.96] transition-[transform,background-color] duration-150 focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--text-primary)] focus-visible:ring-offset-1 ${
                        isSelected
                          ? 'nota-cal-cell-selected'
                          : 'nota-cal-cell'
                      }`}
                    >
                      {/* Top Row: Left-aligned Date + Top-right 4px Crimson Dot on Overspend */}
                      <div className="w-full flex items-center justify-between gap-0.5 shrink-0">
                        <span
                          className={`font-num text-[11px] leading-none tabular-nums ${
                            dateCaption.length >= 4 ? 'tracking-[-0.04em]' : ''
                          } ${
                            isSelected
                              ? 'font-semibold text-[var(--accent-text)]'
                              : day.isToday
                                ? 'font-semibold text-[var(--text-primary)]'
                                : 'font-medium text-[var(--text-secondary)]'
                          }`}
                        >
                          {dateCaption}
                        </span>
                        {day.status === 'over' && (
                          <span
                            aria-hidden="true"
                            className={`w-[4px] h-[4px] rounded-full shrink-0 ${
                              isSelected
                                ? 'bg-[#ff6b70] dark:bg-[#dc2626]'
                                : 'bg-[var(--danger-text)]'
                            }`}
                          />
                        )}
                      </div>

                      {/* Center: Single Full-Color Top Category Emoji (Blank when 0 spend) */}
                      <div className="flex-1 w-full flex items-center justify-center min-h-0">
                        {day.topCategoryEmoji && (
                          <CategoryIcon
                            name={day.topCategoryEmoji}
                            className="text-[26px]"
                          />
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Bottom Summary Row below Calendar (wraps gracefully so primary amount never truncates) */}
            <div className="px-0.5 pt-0.5 space-y-1">
              <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 text-[13.5px] font-num tabular-nums">
                {snapshot.status === 'ended' ? (
                  <>
                    <span className="shrink-0 text-[var(--text-secondary)] font-medium">
                      本周期共花费{' '}
                      <span className="font-semibold text-[var(--text-primary)]">
                        ¥{formatMoney(snapshot.spent)}
                      </span>
                    </span>
                    <span
                      className={`font-semibold ${
                        snapshot.remaining < 0
                          ? 'text-[var(--danger-text)]'
                          : 'text-[var(--text-primary)]'
                      }`}
                    >
                      {snapshot.remaining >= 0
                        ? `结余 ¥${formatMoney(snapshot.remaining)}`
                        : `超支 ¥${formatMoney(Math.abs(snapshot.remaining))}`}
                    </span>
                  </>
                ) : snapshot.status === 'upcoming' ? (
                  <>
                    <span className="shrink-0 font-medium text-[var(--text-secondary)]">
                      周期尚未开始
                    </span>
                    <span className="text-[12.5px] text-[var(--text-tertiary)]">
                      共 ¥{formatMoney(snapshot.effectiveBudget)} ·{' '}
                      {snapshot.totalDays} 天
                    </span>
                  </>
                ) : (
                  <>
                    <span className="shrink-0 font-medium">
                      {snapshot.isOverBudget ? (
                        <>
                          <span className="font-semibold text-[var(--danger-text)]">
                            已超支 ¥{formatMoney(Math.abs(snapshot.remaining))}
                          </span>
                          <span className="text-[var(--text-tertiary)]">
                            {' '}
                            · 共 ¥{formatMoney(snapshot.effectiveBudget)}
                          </span>
                        </>
                      ) : (
                        <>
                          <span className="text-[var(--text-secondary)]">
                            剩余{' '}
                          </span>
                          <span className="font-semibold text-[var(--text-primary)]">
                            ¥{formatMoney(snapshot.remaining)}
                          </span>
                          <span className="text-[var(--text-tertiary)]">
                            {' '}
                            · 共 ¥{formatMoney(snapshot.effectiveBudget)}
                          </span>
                        </>
                      )}
                    </span>
                    <span className="text-[12.5px] font-medium">
                      {snapshot.isOverBudget ? (
                        <span className="text-[var(--text-tertiary)]">
                          每日可花 ¥0
                        </span>
                      ) : (
                        <span className="text-[var(--text-secondary)]">
                          每日可花{' '}
                          <span className="font-semibold text-[var(--text-primary)]">
                            ¥{formatMoney(insight.dailyRemaining)}
                          </span>
                        </span>
                      )}
                    </span>
                  </>
                )}
              </div>

              {showRollover && (
                <div className="text-[11px] font-normal text-[var(--text-tertiary)] font-num tabular-nums leading-none">
                  含上期结转 {rolloverPrefix}
                  {formatMoney(Math.abs(snapshot.rolloverAmount))}
                </div>
              )}
            </div>

            {/* Frameless Restrained 6px Monochrome Category Distribution Strip (Total Budget only) */}
            {categoryBreakdown.length > 0 && (
              <div className="px-0.5 space-y-1.5">
                <div
                  className="h-[6px] w-full rounded-full overflow-hidden flex gap-[2px] bg-[var(--glass-track-bg)]"
                  role="img"
                  aria-label="主要支出分类占比"
                >
                  {categoryBreakdown.map((seg, idx) => (
                    <span
                      key={seg.catId}
                      className="h-full bg-[var(--accent-bg)] first:rounded-l-full last:rounded-r-full"
                      style={{
                        width: `${Math.max(2, seg.share * 100)}%`,
                        opacity:
                          MONO_SEGMENT_OPACITIES[
                            Math.min(idx, MONO_SEGMENT_OPACITIES.length - 1)
                          ],
                      }}
                    />
                  ))}
                </div>
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] font-medium text-[var(--text-tertiary)] font-num tabular-nums">
                  {categoryBreakdown.slice(0, 3).map((seg, idx) => (
                    <span
                      key={seg.catId}
                      className="inline-flex items-center gap-1"
                    >
                      <span
                        aria-hidden="true"
                        className="w-[5px] h-[5px] rounded-full bg-[var(--accent-bg)] shrink-0"
                        style={{
                          opacity:
                            MONO_SEGMENT_OPACITIES[
                              Math.min(idx, MONO_SEGMENT_OPACITIES.length - 1)
                            ],
                        }}
                      />
                      <span>
                        {seg.name} ¥{formatMoney(seg.amount)}
                      </span>
                    </span>
                  ))}
                </div>
              </div>
            )}
          </section>

          {/* Screen-reader live announcement when filtering a specific day */}
          {selectedDayMeta && (
            <span className="sr-only" aria-live="polite">
              已筛选 {selectedDayMeta.label}，共花费 ¥
              {formatMoney(selectedDayMeta.total)}，按消费金额从高到低排序
            </span>
          )}

          {/* Daily Grouped Expense List (sorted by amount desc when a day is selected) */}
          <DailyTransactionList
            today={today}
            transactions={visibleTransactions}
            categories={categories}
            sortMode={selectedDate ? 'amountDesc' : 'latest'}
            onEditTransaction={onEditTransaction}
            onDuplicateTransaction={onDuplicateTransaction}
            onDeleteTransaction={onDeleteTransaction}
            emptyText={
              selectedDayMeta
                ? `${selectedDayMeta.label}无支出`
                : EMPTY_STATE_COPY.records
            }
            emptySpacingClassName="py-7"
            nested
          />
        </div>
      ) : (
        <EmptyState
          icon={PieChart}
          label={EMPTY_STATE_COPY.budget}
          variant="drawer"
          spacingClassName="py-14"
        />
      )}
    </BottomSheet>
  );
}
