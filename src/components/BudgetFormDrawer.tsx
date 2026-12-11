import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from 'react';
import { Calendar, ChevronDown, Delete, X } from 'lucide-react';
import type {
  BudgetCycle,
  BudgetPeriod,
  BudgetRule,
  Category,
  Transaction,
} from '../types/ledger';
import {
  diffDays,
  formatSmartAmount,
  getDaysInMonth,
  getYearMonth,
  isValidDateString,
  parseDateString,
  roundMoney,
} from '../core/budget';
import {
  hasValidCustomCycleDates,
  normalizeBudgetStartDay,
} from '../core/budgetRules';
import { getSuggestedBudgetAmounts } from '../core/budgetSmart';
import { CategoryIcon } from '../utils/icons';
import { DatePickerSheet } from './DatePickerSheet';
import { RollingAmount } from './RollingAmount';

export interface BudgetFormPreset {
  categoryId?: string | null;
  period?: BudgetPeriod;
  amount?: number;
  startDay?: number;
  rollover?: boolean;
  customStartDate?: string;
  customEndDate?: string;
  isLegacyEdit?: boolean;
}

export interface BudgetFormDrawerProps {
  open: boolean;
  today: string;
  editingRule?: BudgetRule | null;
  preset?: BudgetFormPreset | null;
  existingRules: BudgetRule[];
  categories: Category[];
  transactions?: Transaction[];
  activeCycle: BudgetCycle | null;
  onClose: () => void;
  onSave: (payload: {
    id?: string;
    categoryId: string | null;
    period: BudgetPeriod;
    amount: number;
    startDay: number;
    rollover: boolean;
    customStartDate?: string;
    customEndDate?: string;
  }) => void;
}

const SHEET_TRANSITION_MS = 380;
const FALLBACK_SHEET_HEIGHT = 600;
const DISMISS_HEIGHT_RATIO = 0.5;
const UPWARD_DAMPING = 0.18;
const BACKSPACE_LONG_PRESS_MS = 420;

const WEEKDAY_NAMES = [
  '周一',
  '周二',
  '周三',
  '周四',
  '周五',
  '周六',
  '周日',
] as const;

const PERIOD_SEGMENTS: { value: BudgetPeriod; label: string }[] = [
  { value: 'cycle', label: '自定义' },
  { value: 'monthly', label: '每月' },
  { value: 'weekly', label: '每周' },
  { value: 'yearly', label: '每年' },
];

function triggerHaptic(durationMs: number): void {
  if (
    typeof navigator !== 'undefined' &&
    typeof navigator.vibrate === 'function'
  ) {
    try {
      navigator.vibrate(durationMs);
    } catch {
      // Ignore environments without Vibration API
    }
  }
}

function formatDateButtonLabel(dateStr: string): string {
  if (!isValidDateString(dateStr)) return '选择日期';
  const { year, month, day } = parseDateString(dateStr);
  return `${year}.${String(month).padStart(2, '0')}.${String(day).padStart(2, '0')}`;
}

function formatStartDaySummary(period: BudgetPeriod, startDay: number): string {
  const n = normalizeBudgetStartDay(period, startDay);
  if (period === 'monthly') return `每月第 ${n} 日起`;
  if (period === 'weekly') return `每${WEEKDAY_NAMES[n - 1] ?? '周一'}起`;
  if (period === 'yearly') return `每年 ${n} 月起`;
  return '';
}

function getDefaultCustomDateRange(
  today: string,
  activeCycle: BudgetCycle | null,
): { startDate: string; endDate: string } {
  if (
    activeCycle &&
    isValidDateString(activeCycle.startDate) &&
    isValidDateString(activeCycle.endDate) &&
    activeCycle.endDate >= activeCycle.startDate
  ) {
    return {
      startDate: activeCycle.startDate,
      endDate: activeCycle.endDate,
    };
  }

  const ym = getYearMonth(today);
  const lastDay = String(getDaysInMonth(ym)).padStart(2, '0');
  return {
    startDate: `${ym}-01`,
    endDate: `${ym}-${lastDay}`,
  };
}

function applyAmountKey(current: string, key: string): string {
  if (key === 'backspace') {
    if (current.length <= 1) return '0';
    const next = current.slice(0, -1);
    return next === '' || next === '-' ? '0' : next;
  }

  if (key === '.') {
    if (current.includes('.')) return current;
    return `${current}.`;
  }

  // Digit 0..9
  if (current === '0') {
    return key;
  }

  const dotIdx = current.indexOf('.');
  if (dotIdx !== -1) {
    // Max 2 decimal digits
    if (current.length - dotIdx - 1 >= 2) return current;
    return `${current}${key}`;
  }

  // Max 8 integer digits (up to 99,999,999)
  if (current.length >= 8) return current;
  return `${current}${key}`;
}

interface FramelessBudgetKeyProps {
  children: ReactNode;
  ariaLabel?: string;
  tabIndex?: number;
  onClick: () => void;
  onLongPress?: () => void;
}

/**
 * Frameless floating numeric key with 72px pure radial-gradient touch halo
 * (0ms instant press light-up, scale(0.94) glyph press, 220ms ease-out diffuse release).
 * 100% aligned with QuickAddModal V5.6.1 tactile feel.
 */
function FramelessBudgetKey({
  children,
  ariaLabel,
  tabIndex,
  onClick,
  onLongPress,
}: FramelessBudgetKeyProps) {
  const [pressed, setPressed] = useState(false);
  const longPressTimerRef = useRef<number | null>(null);
  const suppressClickRef = useRef<boolean>(false);

  const clearLongPressTimer = useCallback(() => {
    if (longPressTimerRef.current !== null) {
      window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
  }, []);

  useEffect(() => clearLongPressTimer, [clearLongPressTimer]);

  const handlePointerDown = (e: ReactPointerEvent<HTMLButtonElement>) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    setPressed(true);
    suppressClickRef.current = false;

    if (onLongPress) {
      clearLongPressTimer();
      longPressTimerRef.current = window.setTimeout(() => {
        longPressTimerRef.current = null;
        suppressClickRef.current = true;
        triggerHaptic(10);
        onLongPress();
      }, BACKSPACE_LONG_PRESS_MS);
    }
  };

  const handlePointerRelease = () => {
    setPressed(false);
    clearLongPressTimer();
  };

  return (
    <button
      type="button"
      tabIndex={tabIndex}
      aria-label={ariaLabel}
      onPointerDown={handlePointerDown}
      onPointerUp={handlePointerRelease}
      onPointerLeave={handlePointerRelease}
      onPointerCancel={handlePointerRelease}
      onContextMenu={(e) => e.preventDefault()}
      onClick={() => {
        if (suppressClickRef.current) {
          suppressClickRef.current = false;
          return;
        }
        onClick();
      }}
      className="nota-budget-key relative w-full flex items-center justify-center select-none bg-transparent border-0 shadow-none focus:outline-none focus-visible:ring-2 focus-visible:ring-black/20 dark:focus-visible:ring-white/30 rounded-2xl"
    >
      {/* Pure 72px Radial-Gradient Touch Halo */}
      <span
        aria-hidden="true"
        data-pressed={pressed ? 'true' : 'false'}
        className="nota-key-halo pointer-events-none absolute w-[72px] h-[72px] rounded-full"
      />

      {/* Floating Glyph */}
      <span
        data-pressed={pressed ? 'true' : 'false'}
        className="nota-key-glyph font-num relative z-10 inline-flex items-center justify-center text-[26px] font-normal tabular-nums text-[var(--text-primary)] leading-none"
      >
        {children}
      </span>
    </button>
  );
}

export function BudgetFormDrawer({
  open,
  today,
  editingRule = null,
  preset = null,
  existingRules,
  categories,
  transactions = [],
  activeCycle,
  onClose,
  onSave,
}: BudgetFormDrawerProps) {
  const [rendered, setRendered] = useState(open);
  const [entered, setEntered] = useState(false);

  const [activeEditId, setActiveEditId] = useState<string | null>(null);
  const [isLegacyEdit, setIsLegacyEdit] = useState(false);
  const [period, setPeriod] = useState<BudgetPeriod>('cycle');
  const [customStartDate, setCustomStartDate] = useState('');
  const [customEndDate, setCustomEndDate] = useState('');
  const [datePickerTarget, setDatePickerTarget] = useState<
    'start' | 'end' | null
  >(null);
  const [categorySelected, setCategorySelected] = useState(true);
  const [categoryId, setCategoryId] = useState<string | null>(null);
  const [amountStr, setAmountStr] = useState('0');
  const [startDay, setStartDay] = useState(1);
  const [startDayExpanded, setStartDayExpanded] = useState(false);
  const [rollover, setRollover] = useState(false);

  // Vertical pull-down drag-to-dismiss state
  const sheetRef = useRef<HTMLDivElement | null>(null);
  const [dragY, setDragY] = useState(0);
  const [isDragging, setIsDragging] = useState(false);
  const dragRef = useRef<{
    pointerId: number | null;
    startY: number;
    sheetHeight: number;
    active: boolean;
  }>({
    pointerId: null,
    startY: 0,
    sheetHeight: FALLBACK_SHEET_HEIGHT,
    active: false,
  });

  const expenseCategories = useMemo(
    () => categories.filter((c) => c.type === 'expense'),
    [categories],
  );

  const occupiedKeys = useMemo(() => {
    const set = new Set<string>();
    for (const r of existingRules) {
      if (activeEditId && r.id === activeEditId) continue;
      set.add(r.categoryId === null ? '__TOTAL__' : r.categoryId);
    }
    return set;
  }, [existingRules, activeEditId]);

  // Lifecycle & state initialization
  useEffect(() => {
    if (open) {
      setRendered(true);
      setDragY(0);
      setIsDragging(false);
      setStartDayExpanded(false);
      setDatePickerTarget(null);

      const fallbackDates = getDefaultCustomDateRange(today, activeCycle);

      if (editingRule) {
        setActiveEditId(editingRule.id);
        setIsLegacyEdit(false);
        setPeriod(editingRule.period);
        setCustomStartDate(
          hasValidCustomCycleDates(editingRule)
            ? editingRule.customStartDate!
            : fallbackDates.startDate,
        );
        setCustomEndDate(
          hasValidCustomCycleDates(editingRule)
            ? editingRule.customEndDate!
            : fallbackDates.endDate,
        );
        setCategorySelected(true);
        setCategoryId(editingRule.categoryId);
        setAmountStr(String(roundMoney(editingRule.amount)));
        setStartDay(
          normalizeBudgetStartDay(editingRule.period, editingRule.startDay),
        );
        setRollover(editingRule.rollover);
      } else {
        setActiveEditId(null);
        setIsLegacyEdit(Boolean(preset?.isLegacyEdit));

        const initialPeriod: BudgetPeriod = preset?.period ?? 'cycle';
        setPeriod(initialPeriod);

        const presetDatesValid =
          typeof preset?.customStartDate === 'string' &&
          typeof preset?.customEndDate === 'string' &&
          isValidDateString(preset.customStartDate) &&
          isValidDateString(preset.customEndDate) &&
          preset.customEndDate >= preset.customStartDate;
        setCustomStartDate(
          presetDatesValid ? preset!.customStartDate! : fallbackDates.startDate,
        );
        setCustomEndDate(
          presetDatesValid ? preset!.customEndDate! : fallbackDates.endDate,
        );

        const createOccupied = new Set<string>();
        for (const r of existingRules) {
          createOccupied.add(r.categoryId === null ? '__TOTAL__' : r.categoryId);
        }

        const pickDefaultTarget = (): {
          selected: boolean;
          targetId: string | null;
        } => {
          if (preset && 'categoryId' in preset) {
            const presetId = preset.categoryId ?? null;
            const presetKey = presetId === null ? '__TOTAL__' : presetId;
            if (!createOccupied.has(presetKey)) {
              return { selected: true, targetId: presetId };
            }
          }
          if (!createOccupied.has('__TOTAL__')) {
            return { selected: true, targetId: null };
          }
          const firstAvailable = expenseCategories.find(
            (cat) => !createOccupied.has(cat.id),
          );
          if (firstAvailable) {
            return { selected: true, targetId: firstAvailable.id };
          }
          return { selected: false, targetId: null };
        };

        const defaultTarget = pickDefaultTarget();
        setCategorySelected(defaultTarget.selected);
        setCategoryId(defaultTarget.targetId);

        setAmountStr(
          preset?.amount && preset.amount > 0
            ? String(roundMoney(preset.amount))
            : '0',
        );
        setStartDay(
          normalizeBudgetStartDay(initialPeriod, preset?.startDay ?? 1),
        );
        setRollover(Boolean(preset?.rollover));
      }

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
    setIsDragging(false);
    setDatePickerTarget(null);
    const timer = window.setTimeout(() => {
      setRendered(false);
      setDragY(0);
    }, SHEET_TRANSITION_MS + 20);
    return () => window.clearTimeout(timer);
  }, [
    open,
    editingRule,
    preset,
    activeCycle,
    today,
    existingRules,
    expenseCategories,
  ]);

  // Escape key closes DatePickerSheet first, then drawer
  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (datePickerTarget !== null) {
        setDatePickerTarget(null);
      } else {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, datePickerTarget, onClose]);

  const handleClearAmount = useCallback(() => {
    setAmountStr('0');
  }, []);

  const handleDragPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    const target = e.target as HTMLElement | null;
    if (target && target.closest('button, input, label, a, textarea, select')) {
      return;
    }
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = {
      pointerId: e.pointerId,
      startY: e.clientY,
      sheetHeight: sheetRef.current?.offsetHeight || FALLBACK_SHEET_HEIGHT,
      active: true,
    };
    setIsDragging(true);
  };

  const handleDragPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const s = dragRef.current;
    if (!s.active || s.pointerId !== e.pointerId) return;
    const dy = e.clientY - s.startY;
    setDragY(dy >= 0 ? dy : dy * UPWARD_DAMPING);
  };

  const finishDrag = (
    e: ReactPointerEvent<HTMLDivElement>,
    cancelled: boolean,
  ) => {
    const s = dragRef.current;
    if (!s.active || s.pointerId !== e.pointerId) return;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    s.active = false;
    s.pointerId = null;
    const sheetHeight =
      sheetRef.current?.offsetHeight || s.sheetHeight || FALLBACK_SHEET_HEIGHT;
    const dragOffset = e.clientY - s.startY;
    setIsDragging(false);
    if (!cancelled && dragOffset > sheetHeight * DISMISS_HEIGHT_RATIO) {
      onClose();
    } else {
      setDragY(0);
    }
  };

  const isDateRangeValid =
    period !== 'cycle' ||
    (isValidDateString(customStartDate) &&
      isValidDateString(customEndDate) &&
      customEndDate >= customStartDate);
  const customDaysCount =
    period === 'cycle' && isDateRangeValid
      ? diffDays(customStartDate, customEndDate) + 1
      : 0;

  // Historical baseline suggestions (outlier-resistant 3-period average & -10% target)
  const suggestedAmounts = useMemo(() => {
    if (!open || !categorySelected) return null;
    return getSuggestedBudgetAmounts({
      transactions,
      categoryId,
      period,
      today,
      totalDays: customDaysCount > 0 ? customDaysCount : 30,
      startDay,
    });
  }, [
    open,
    categorySelected,
    transactions,
    categoryId,
    period,
    today,
    customDaysCount,
    startDay,
  ]);

  if (!rendered) return null;

  const isEditing = activeEditId !== null || isLegacyEdit;
  const parsedAmount = roundMoney(parseFloat(amountStr) || 0);
  const canSubmit = categorySelected && parsedAmount > 0 && isDateRangeValid;

  const activeSegmentIndex = PERIOD_SEGMENTS.findIndex(
    (seg) => seg.value === period,
  );
  const showStartDayRow =
    period === 'monthly' || period === 'weekly' || period === 'yearly';

  const handleSelectPeriod = (nextPeriod: BudgetPeriod) => {
    setPeriod(nextPeriod);
    setStartDay(1);
    setStartDayExpanded(false);
    if (nextPeriod === 'cycle') {
      if (
        !isValidDateString(customStartDate) ||
        !isValidDateString(customEndDate) ||
        customEndDate < customStartDate
      ) {
        const defaults = getDefaultCustomDateRange(today, activeCycle);
        setCustomStartDate(defaults.startDate);
        setCustomEndDate(defaults.endDate);
      }
    }
  };

  const handleSelectCategory = (nextCatId: string | null) => {
    const key = nextCatId === null ? '__TOTAL__' : nextCatId;
    if (occupiedKeys.has(key)) return;
    setCategoryId(nextCatId);
    setCategorySelected(true);
  };

  const handleSubmit = () => {
    if (!canSubmit) return;
    onSave({
      ...(activeEditId ? { id: activeEditId } : {}),
      categoryId,
      period,
      amount: parsedAmount,
      startDay: normalizeBudgetStartDay(period, startDay),
      rollover,
      ...(period === 'cycle' ? { customStartDate, customEndDate } : {}),
    });
    onClose();
  };

  const backdropBaseOpacity = entered ? 1 : 0;
  const dragOpacityFactor =
    dragY > 0 ? Math.max(0, 1 - dragY / dragRef.current.sheetHeight) : 1;
  const backdropOpacity = backdropBaseOpacity * dragOpacityFactor;
  const sheetTransform = entered
    ? `translate3d(0, ${dragY}px, 0)`
    : 'translate3d(0, 100%, 0)';

  const totalOccupied = occupiedKeys.has('__TOTAL__');
  const totalSelected = categorySelected && categoryId === null;
  const datePickerOpen = datePickerTarget !== null;

  return (
    <>
      <div
        className="fixed inset-0 z-[60] flex items-end justify-center"
        onClick={onClose}
      >
        {/* Dimmed Backdrop (aligned with Liquid Glass BottomSheet) */}
        <div
          aria-hidden="true"
          className={`absolute inset-0 bg-black/30 dark:bg-black/45 ${
            isDragging ? '' : 'nota-backdrop-motion'
          }`}
          style={{ opacity: backdropOpacity }}
        />

        {/* iOS 26 Liquid Glass Bottom Sheet */}
        <div
          ref={sheetRef}
          role="dialog"
          aria-modal="true"
          aria-label={isEditing ? '编辑预算' : '新建预算'}
          onClick={(e) => e.stopPropagation()}
          className={`relative w-full max-w-[480px] max-h-[calc(100dvh-env(safe-area-inset-top)-8px)] flex flex-col liquid-glass-sheet rounded-t-[36px] text-[var(--text-primary)] overflow-hidden will-change-transform ${
            isDragging ? '' : 'nota-sheet-motion'
          }`}
          style={{ transform: sheetTransform }}
        >
          {/* Draggable Top Handle + Header */}
          <div
            onPointerDown={handleDragPointerDown}
            onPointerMove={handleDragPointerMove}
            onPointerUp={(e) => finishDrag(e, false)}
            onPointerCancel={(e) => finishDrag(e, true)}
            style={{ touchAction: 'none' }}
            className="shrink-0 cursor-grab active:cursor-grabbing select-none px-4 pt-2.5 pb-1"
          >
            <div className="pb-2 flex justify-center">
              <div
                aria-hidden="true"
                className="w-9 h-1 rounded-full bg-black/15 dark:bg-white/20"
              />
            </div>

            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                aria-label="关闭"
                onClick={onClose}
                className="liquid-glass-circle-btn relative before:content-[''] before:absolute before:-inset-0.5 w-10 h-10 rounded-full flex items-center justify-center text-[var(--text-primary)] active:scale-95 transition-transform shrink-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-black/25 dark:focus-visible:ring-white/35"
              >
                <X className="w-[18px] h-[18px]" strokeWidth={2} />
              </button>

              <h2 className="text-[16px] font-medium text-[var(--text-primary)] tracking-tight">
                {isEditing ? '编辑预算' : '新建预算'}
              </h2>

              <div className="w-10 h-10 shrink-0" aria-hidden="true" />
            </div>
          </div>

          {/* Layer 1: Centered Oversized RollingAmount + Historical Suggestion Pills */}
          <div className="shrink-0 px-5 pt-0.5 pb-2 overflow-visible">
            <RollingAmount
              value={amountStr}
              isZero={amountStr === '0'}
              variant="budgetForm"
              layoutGroupId="nota-budget-form-amount"
              ariaLabelPrefix="预算金额"
            />

            {suggestedAmounts && (
              <div className="mt-1.5 flex items-center justify-center gap-2 flex-wrap">
                <button
                  type="button"
                  onClick={() =>
                    setAmountStr(String(suggestedAmounts.averageAmount))
                  }
                  className={`relative before:content-[''] before:absolute before:-inset-y-1.5 before:inset-x-0 h-8 px-3 rounded-full text-[12px] tabular-nums transition-all active:scale-95 focus:outline-none focus-visible:ring-2 focus-visible:ring-black/20 dark:focus-visible:ring-white/30 ${
                    parsedAmount === suggestedAmounts.averageAmount
                      ? 'bg-black/[0.09] dark:bg-white/[0.17] ring-1 ring-inset ring-black/15 dark:ring-white/25 text-[var(--text-primary)] font-medium'
                      : 'bg-black/[0.045] dark:bg-white/[0.08] text-[var(--text-secondary)] font-normal'
                  }`}
                >
                  近3期均值 ¥{formatSmartAmount(suggestedAmounts.averageAmount)}
                </button>

                <button
                  type="button"
                  onClick={() =>
                    setAmountStr(String(suggestedAmounts.savingAmount))
                  }
                  className={`relative before:content-[''] before:absolute before:-inset-y-1.5 before:inset-x-0 h-8 px-3 rounded-full text-[12px] tabular-nums transition-all active:scale-95 focus:outline-none focus-visible:ring-2 focus-visible:ring-black/20 dark:focus-visible:ring-white/30 ${
                    parsedAmount === suggestedAmounts.savingAmount
                      ? 'bg-black/[0.09] dark:bg-white/[0.17] ring-1 ring-inset ring-black/15 dark:ring-white/25 text-[var(--text-primary)] font-medium'
                      : 'bg-black/[0.045] dark:bg-white/[0.08] text-[var(--text-secondary)] font-normal'
                  }`}
                >
                  微省 10% ¥{formatSmartAmount(suggestedAmounts.savingAmount)}
                </button>
              </div>
            )}
          </div>

          {/* Middle Scrollable Configuration Stack (Layers 2–4: smoothly scrolls on compact viewports <=700px) */}
          <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain no-scrollbar px-4 pb-2.5 space-y-3">
            {/* Layer 2: Budget Target — Horizontal Scrollable Native Emoji Pills */}
            <section aria-label="预算对象" className="space-y-1.5">
              <div className="px-0.5 flex items-center justify-between">
                <span className="text-[13px] font-normal text-[var(--text-secondary)]">
                  预算对象
                </span>
                {!categorySelected && (
                  <span className="text-[12px] font-normal text-[var(--text-tertiary)]">
                    所有对象均已设置预算
                  </span>
                )}
              </div>

              <div className="flex items-center gap-2 overflow-x-auto no-scrollbar py-1">
                {/* First Item: Total Budget (icon-free pure text pill) */}
                <button
                  type="button"
                  disabled={totalOccupied}
                  onClick={() => handleSelectCategory(null)}
                  className={`relative before:content-[''] before:absolute before:-inset-y-1 before:inset-x-0 h-9 px-3.5 rounded-full inline-flex items-center gap-1.5 text-[13.5px] whitespace-nowrap shrink-0 transition-all ${
                    totalSelected
                      ? 'bg-[var(--accent-bg)] text-[var(--accent-text)] font-medium shadow-sm'
                      : totalOccupied
                        ? 'bg-black/[0.03] dark:bg-white/[0.05] text-[var(--text-tertiary)] cursor-not-allowed font-normal'
                        : 'bg-black/[0.05] dark:bg-white/[0.09] text-[var(--text-primary)] font-normal active:scale-95'
                  }`}
                >
                  <span>总预算</span>
                  {totalOccupied && (
                    <span className="text-[11px] px-1.5 py-0.5 rounded-full bg-black/[0.06] dark:bg-white/[0.09] text-[var(--text-tertiary)] leading-none">
                      已设
                    </span>
                  )}
                </button>

                {/* Expense Categories with native Apple Color Emoji */}
                {expenseCategories.map((cat) => {
                  const isOccupied = occupiedKeys.has(cat.id);
                  const isSelected = categorySelected && categoryId === cat.id;
                  return (
                    <button
                      key={cat.id}
                      type="button"
                      disabled={isOccupied}
                      onClick={() => handleSelectCategory(cat.id)}
                      className={`relative before:content-[''] before:absolute before:-inset-y-1 before:inset-x-0 h-9 px-3.5 rounded-full inline-flex items-center gap-1.5 text-[13.5px] whitespace-nowrap shrink-0 transition-all ${
                        isSelected
                          ? 'bg-[var(--accent-bg)] text-[var(--accent-text)] font-medium shadow-sm'
                          : isOccupied
                            ? 'bg-black/[0.03] dark:bg-white/[0.05] text-[var(--text-tertiary)] cursor-not-allowed font-normal'
                            : 'bg-black/[0.05] dark:bg-white/[0.09] text-[var(--text-primary)] font-normal active:scale-95'
                      }`}
                    >
                      <CategoryIcon
                        name={cat.icon}
                        className="text-[17px] shrink-0"
                      />
                      <span>{cat.name}</span>
                      {isOccupied && (
                        <span className="text-[11px] px-1.5 py-0.5 rounded-full bg-black/[0.06] dark:bg-white/[0.09] text-[var(--text-tertiary)] leading-none">
                          已设
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </section>

            {/* Layer 3: Budget Period — 4-Segment Control + Custom DatePickerSheet / Start-Day */}
            <section aria-label="预算周期" className="space-y-2">
              <div className="px-0.5 flex items-center justify-between">
                <span className="text-[13px] font-normal text-[var(--text-secondary)]">
                  预算周期
                </span>
                {period === 'cycle' && customDaysCount > 0 && (
                  <span className="text-[12.5px] font-normal text-[var(--text-secondary)] tabular-nums">
                    共 {customDaysCount} 天
                  </span>
                )}
              </div>

              {/* 4-Column Monochrome Segmented Control */}
              <div
                role="tablist"
                aria-label="选择预算周期"
                className="relative grid grid-cols-4 p-[3px] rounded-full bg-black/[0.055] dark:bg-white/[0.09]"
              >
                {activeSegmentIndex >= 0 && (
                  <span
                    aria-hidden="true"
                    className="nota-reduced-transition pointer-events-none absolute top-[3px] bottom-[3px] left-[3px] w-[calc((100%-6px)/4)] rounded-full bg-[var(--accent-bg)] shadow-sm transition-transform duration-200 ease-out"
                    style={{
                      transform: `translate3d(${activeSegmentIndex * 100}%, 0, 0)`,
                    }}
                  />
                )}

                {PERIOD_SEGMENTS.map((seg) => {
                  const isActive = period === seg.value;
                  return (
                    <button
                      key={seg.value}
                      type="button"
                      role="tab"
                      aria-selected={isActive}
                      onClick={() => handleSelectPeriod(seg.value)}
                      className={`relative before:content-[''] before:absolute before:-inset-y-1 before:inset-x-0 z-10 h-9 rounded-full text-[13px] leading-none flex items-center justify-center transition-colors duration-200 ${
                        isActive
                          ? 'text-[var(--accent-text)] font-medium'
                          : 'text-[var(--text-secondary)] font-normal'
                      }`}
                    >
                      {seg.label}
                    </button>
                  );
                })}
              </div>

              {/* When '自定义' is selected: Dual-Column Tactile Date Capsules launching DatePickerSheet */}
              {period === 'cycle' && (
                <div className="space-y-1.5">
                  <div className="grid grid-cols-2 gap-2.5">
                    <button
                      type="button"
                      aria-label={`选择开始日期，当前为 ${formatDateButtonLabel(customStartDate)}`}
                      onClick={() => setDatePickerTarget('start')}
                      className="min-h-[44px] px-3.5 py-2 rounded-2xl bg-black/[0.05] dark:bg-white/[0.09] text-left flex flex-col justify-center active:scale-[0.98] transition-transform focus:outline-none focus-visible:ring-2 focus-visible:ring-black/20 dark:focus-visible:ring-white/30"
                    >
                      <span className="text-[11.5px] font-normal text-[var(--text-secondary)] leading-none">
                        开始日期
                      </span>
                      <span className="mt-1 inline-flex items-center gap-1.5 text-[14px] font-normal text-[var(--text-primary)] tabular-nums leading-none">
                        <Calendar
                          className="w-3.5 h-3.5 text-[var(--text-secondary)] shrink-0"
                          strokeWidth={1.85}
                          aria-hidden="true"
                        />
                        <span className="truncate">
                          {formatDateButtonLabel(customStartDate)}
                        </span>
                      </span>
                    </button>

                    <button
                      type="button"
                      aria-label={`选择结束日期，当前为 ${formatDateButtonLabel(customEndDate)}`}
                      onClick={() => setDatePickerTarget('end')}
                      className="min-h-[44px] px-3.5 py-2 rounded-2xl bg-black/[0.05] dark:bg-white/[0.09] text-left flex flex-col justify-center active:scale-[0.98] transition-transform focus:outline-none focus-visible:ring-2 focus-visible:ring-black/20 dark:focus-visible:ring-white/30"
                    >
                      <span className="text-[11.5px] font-normal text-[var(--text-secondary)] leading-none">
                        结束日期
                      </span>
                      <span className="mt-1 inline-flex items-center gap-1.5 text-[14px] font-normal text-[var(--text-primary)] tabular-nums leading-none">
                        <Calendar
                          className="w-3.5 h-3.5 text-[var(--text-secondary)] shrink-0"
                          strokeWidth={1.85}
                          aria-hidden="true"
                        />
                        <span className="truncate">
                          {formatDateButtonLabel(customEndDate)}
                        </span>
                      </span>
                    </button>
                  </div>

                  {!isDateRangeValid && (
                    <p className="text-[12px] font-normal text-[var(--budget-over)] text-center">
                      结束日期不能早于开始日期
                    </p>
                  )}
                </div>
              )}

              {/* When '每月' / '每周' / '每年' is selected: Compact Clickable Start-Day Row */}
              {showStartDayRow && (
                <div className="rounded-2xl bg-black/[0.045] dark:bg-white/[0.08] overflow-hidden">
                  <button
                    type="button"
                    aria-expanded={startDayExpanded}
                    onClick={() => setStartDayExpanded((prev) => !prev)}
                    className="w-full min-h-[44px] px-4 py-2.5 flex items-center justify-between gap-2 text-left transition-colors"
                  >
                    <span className="text-[14px] font-normal text-[var(--text-secondary)]">
                      起始日
                    </span>
                    <span className="inline-flex items-center gap-1 text-[13.5px] font-medium text-[var(--text-primary)] tabular-nums">
                      <span>{formatStartDaySummary(period, startDay)}</span>
                      <ChevronDown
                        className={`nota-reduced-transition w-4 h-4 text-[var(--text-secondary)] transition-transform duration-200 ${
                          startDayExpanded ? 'rotate-180' : ''
                        }`}
                        strokeWidth={2}
                      />
                    </span>
                  </button>

                  {startDayExpanded && (
                    <div className="px-3 pb-3 pt-2 border-t border-[var(--border-hairline)]">
                      {period === 'monthly' && (
                        <div className="grid grid-cols-7 gap-1.5">
                          {Array.from({ length: 28 }, (_, i) => i + 1).map(
                            (day) => {
                              const selected = startDay === day;
                              return (
                                <button
                                  key={day}
                                  type="button"
                                  onClick={() => {
                                    setStartDay(day);
                                    setStartDayExpanded(false);
                                  }}
                                  className={`h-9 rounded-xl text-[12.5px] tabular-nums transition-all active:scale-95 ${
                                    selected
                                      ? 'bg-[var(--accent-bg)] text-[var(--accent-text)] font-medium'
                                      : 'bg-[var(--bg-surface)]/80 text-[var(--text-primary)] font-normal'
                                  }`}
                                >
                                  {day}
                                </button>
                              );
                            },
                          )}
                        </div>
                      )}

                      {period === 'weekly' && (
                        <div className="grid grid-cols-4 gap-1.5">
                          {WEEKDAY_NAMES.map((label, idx) => {
                            const value = idx + 1;
                            const selected = startDay === value;
                            return (
                              <button
                                key={label}
                                type="button"
                                onClick={() => {
                                  setStartDay(value);
                                  setStartDayExpanded(false);
                                }}
                                className={`h-9 rounded-xl text-[12.5px] transition-all active:scale-95 ${
                                  selected
                                    ? 'bg-[var(--accent-bg)] text-[var(--accent-text)] font-medium'
                                    : 'bg-[var(--bg-surface)]/80 text-[var(--text-primary)] font-normal'
                                }`}
                              >
                                {label}
                              </button>
                            );
                          })}
                        </div>
                      )}

                      {period === 'yearly' && (
                        <div className="grid grid-cols-4 gap-1.5">
                          {Array.from({ length: 12 }, (_, i) => i + 1).map(
                            (month) => {
                              const selected = startDay === month;
                              return (
                                <button
                                  key={month}
                                  type="button"
                                  onClick={() => {
                                    setStartDay(month);
                                    setStartDayExpanded(false);
                                  }}
                                  className={`h-9 rounded-xl text-[12.5px] tabular-nums transition-all active:scale-95 ${
                                    selected
                                      ? 'bg-[var(--accent-bg)] text-[var(--accent-text)] font-medium'
                                      : 'bg-[var(--bg-surface)]/80 text-[var(--text-primary)] font-normal'
                                  }`}
                                >
                                  {month}月
                                </button>
                              );
                            },
                          )}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}
            </section>

            {/* Layer 4: Automatic Rollover Toggle Row */}
            <div className="rounded-2xl bg-black/[0.045] dark:bg-white/[0.08] px-4 py-2.5 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="text-[13.5px] font-medium text-[var(--text-primary)] leading-tight">
                  上期结余自动结转
                </div>
                <div className="text-[12px] font-normal text-[var(--text-secondary)] leading-tight mt-0.5">
                  省下或超支顺延至下期
                </div>
              </div>

              <button
                type="button"
                role="switch"
                aria-checked={rollover}
                aria-label="上期结余自动结转"
                onClick={() => setRollover((prev) => !prev)}
                className={`nota-reduced-transition relative before:content-[''] before:absolute before:-inset-y-2 before:-inset-x-1 inline-flex h-[28px] w-[48px] shrink-0 items-center rounded-full transition-colors duration-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-black/25 dark:focus-visible:ring-white/35 ${
                  rollover
                    ? 'bg-[var(--accent-bg)]'
                    : 'bg-black/15 dark:bg-white/20'
                }`}
              >
                <span
                  aria-hidden="true"
                  className={`nota-reduced-transition inline-block h-[22px] w-[22px] rounded-full shadow-sm transition-transform duration-200 ${
                    rollover
                      ? 'translate-x-[23px] bg-[var(--accent-text)]'
                      : 'translate-x-[3px] bg-white'
                  }`}
                />
              </button>
            </div>
          </div>

          {/* Bottom Frameless Floating Radial-Halo 3×4 Keypad + Full-Width Primary Submit Capsule */}
          <div className="shrink-0 px-4 pt-1.5 pb-[calc(env(safe-area-inset-bottom)+14px)] border-t border-[var(--border-hairline)]">
            <div className="grid grid-cols-3 gap-x-2 gap-y-0">
              {(['1', '2', '3', '4', '5', '6', '7', '8', '9'] as const).map(
                (digit) => (
                  <FramelessBudgetKey
                    key={digit}
                    tabIndex={datePickerOpen ? -1 : 0}
                    onClick={() =>
                      setAmountStr((prev) => applyAmountKey(prev, digit))
                    }
                  >
                    {digit}
                  </FramelessBudgetKey>
                ),
              )}

              {/* Optically balanced decimal point */}
              <FramelessBudgetKey
                ariaLabel="小数点"
                tabIndex={datePickerOpen ? -1 : 0}
                onClick={() =>
                  setAmountStr((prev) => applyAmountKey(prev, '.'))
                }
              >
                <span className="text-[30px] font-normal -translate-y-[3px] leading-none">
                  .
                </span>
              </FramelessBudgetKey>

              <FramelessBudgetKey
                tabIndex={datePickerOpen ? -1 : 0}
                onClick={() =>
                  setAmountStr((prev) => applyAmountKey(prev, '0'))
                }
              >
                0
              </FramelessBudgetKey>

              {/* Backspace with 420ms long-press quick clear */}
              <FramelessBudgetKey
                ariaLabel="退格（长按清空）"
                tabIndex={datePickerOpen ? -1 : 0}
                onClick={() =>
                  setAmountStr((prev) => applyAmountKey(prev, 'backspace'))
                }
                onLongPress={handleClearAmount}
              >
                <Delete className="w-[24px] h-[24px]" strokeWidth={1.95} />
              </FramelessBudgetKey>
            </div>

            <button
              type="button"
              disabled={!canSubmit}
              onClick={handleSubmit}
              className={`nota-footer-btn mt-2 w-full rounded-full text-[15px] font-medium transition-all ${
                canSubmit
                  ? 'bg-[var(--accent-bg)] text-[var(--accent-text)] active:scale-[0.98]'
                  : 'bg-black/[0.06] dark:bg-white/[0.09] text-[var(--text-tertiary)] cursor-not-allowed'
              }`}
            >
              {isEditing ? '保存修改' : '创建预算'}
            </button>
          </div>
        </div>
      </div>

      {/* Unified Half-Screen Continuous Calendar Date Picker Sheet */}
      <DatePickerSheet
        open={datePickerOpen}
        placement="viewport"
        title={datePickerTarget === 'end' ? '选择结束日期' : '选择开始日期'}
        value={
          datePickerTarget === 'end'
            ? customEndDate || today
            : customStartDate || today
        }
        today={today}
        onCancel={() => setDatePickerTarget(null)}
        onConfirm={(nextDate) => {
          if (datePickerTarget === 'start') {
            setCustomStartDate(nextDate);
            if (customEndDate && nextDate > customEndDate) {
              setCustomEndDate(nextDate);
            }
          } else if (datePickerTarget === 'end') {
            setCustomEndDate(nextDate);
          }
          setDatePickerTarget(null);
        }}
      />
    </>
  );
}
