import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import { ChevronDown, Delete, X } from 'lucide-react';
import type {
  BudgetCycle,
  BudgetPeriod,
  BudgetRule,
  Category,
} from '../types/ledger';
import {
  diffDays,
  getDaysInMonth,
  getYearMonth,
  isValidDateString,
  roundMoney,
} from '../core/budget';
import {
  hasValidCustomCycleDates,
  normalizeBudgetStartDay,
} from '../core/budgetRules';
import { CategoryIcon } from '../utils/icons';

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

const SHEET_SPRING = 'cubic-bezier(0.22, 1, 0.36, 1)';
const SHEET_TRANSITION_MS = 380;
const FALLBACK_SHEET_HEIGHT = 600;
const DISMISS_HEIGHT_RATIO = 0.5;
const UPWARD_DAMPING = 0.18;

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

export function BudgetFormDrawer({
  open,
  today,
  editingRule = null,
  preset = null,
  existingRules,
  categories,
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

        // Compute occupied keys for creation mode (no activeEditId)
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

  if (!rendered) return null;

  const isEditing = activeEditId !== null || isLegacyEdit;
  const parsedAmount = roundMoney(parseFloat(amountStr) || 0);
  const isDateRangeValid =
    period !== 'cycle' ||
    (isValidDateString(customStartDate) &&
      isValidDateString(customEndDate) &&
      customEndDate >= customStartDate);
  const customDaysCount =
    period === 'cycle' && isDateRangeValid
      ? diffDays(customStartDate, customEndDate) + 1
      : 0;
  const canSubmit = categorySelected && parsedAmount > 0 && isDateRangeValid;

  const activeSegmentIndex = PERIOD_SEGMENTS.findIndex(
    (seg) => seg.value === period,
  );
  const showStartDayRow =
    period === 'monthly' || period === 'weekly' || period === 'yearly';

  const amountDigitSizeClass =
    amountStr.length >= 10
      ? 'text-[34px]'
      : amountStr.length >= 8
        ? 'text-[40px]'
        : 'text-[46px]';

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
      ...(period === 'cycle'
        ? { customStartDate, customEndDate }
        : {}),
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

  const digitKeyClass =
    'h-[44px] rounded-[14px] bg-[var(--bg-subtle)] text-[19px] font-semibold text-[var(--text-primary)] tabular-nums active:scale-[0.96] active:opacity-75 transition-all flex items-center justify-center';

  const totalOccupied = occupiedKeys.has('__TOTAL__');
  const totalSelected = categorySelected && categoryId === null;

  return (
    <div
      className="fixed inset-0 z-[60] flex items-end justify-center"
      onClick={onClose}
    >
      {/* Dimmed Backdrop */}
      <div
        aria-hidden="true"
        className="absolute inset-0 bg-black/45 dark:bg-black/65 backdrop-blur-[2px]"
        style={{
          opacity: backdropOpacity,
          transition: isDragging
            ? 'none'
            : `opacity ${SHEET_TRANSITION_MS}ms ${SHEET_SPRING}`,
        }}
      />

      {/* Solid Surface Bottom Sheet */}
      <div
        ref={sheetRef}
        role="dialog"
        aria-modal="true"
        aria-label={isEditing ? '编辑预算' : '新建预算'}
        onClick={(e) => e.stopPropagation()}
        className="relative w-full max-w-[480px] max-h-[92vh] flex flex-col bg-[var(--bg-surface)] rounded-t-[36px] border-t border-[var(--border-hairline)] shadow-[0_-12px_36px_rgba(17,19,21,0.12)] dark:shadow-[0_-20px_50px_rgba(0,0,0,0.65)] text-[var(--text-primary)] will-change-transform"
        style={{
          transform: sheetTransform,
          transition: isDragging
            ? 'none'
            : `transform ${SHEET_TRANSITION_MS}ms ${SHEET_SPRING}`,
        }}
      >
        {/* Draggable Top Handle + Header */}
        <div
          onPointerDown={handleDragPointerDown}
          onPointerMove={handleDragPointerMove}
          onPointerUp={(e) => finishDrag(e, false)}
          onPointerCancel={(e) => finishDrag(e, true)}
          style={{ touchAction: 'none' }}
          className="shrink-0 cursor-grab active:cursor-grabbing select-none px-4 pt-2.5 pb-1.5"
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
              className="relative before:content-[''] before:absolute before:-inset-1 w-9 h-9 rounded-full bg-[var(--bg-subtle)] flex items-center justify-center text-[var(--text-primary)] active:scale-95 transition-transform shrink-0"
            >
              <X className="w-4 h-4" strokeWidth={2.2} />
            </button>

            <h2 className="text-[15px] font-extrabold text-[var(--text-primary)] tracking-tight">
              {isEditing ? '编辑预算' : '新建预算'}
            </h2>

            <div className="w-9 h-9 shrink-0" aria-hidden="true" />
          </div>
        </div>

        {/* Layer 1: Centered Oversized Amount Header (ready for direct keypad input on open) */}
        <div className="shrink-0 px-5 pt-1 pb-2.5 flex items-baseline justify-center gap-1.5 tabular-nums leading-none">
          <span className="text-[26px] font-bold text-[var(--text-secondary)] leading-none shrink-0">
            ¥
          </span>
          <span
            className={`${amountDigitSizeClass} font-extrabold text-[var(--text-primary)] leading-none tracking-tight tabular-nums truncate max-w-full`}
          >
            {amountStr}
          </span>
        </div>

        {/* Middle Scrollable Configuration Stack (Layers 2–4) */}
        <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain no-scrollbar px-4 pb-3 space-y-3.5">
          {/* Layer 2: Budget Target — Single-Row Horizontal Scrollable Icon Pills */}
          <section aria-label="预算对象" className="space-y-2">
            <div className="px-0.5 flex items-center justify-between">
              <span className="text-[13px] font-medium text-[var(--text-secondary)]">
                预算对象
              </span>
              {!categorySelected && (
                <span className="text-[12px] font-medium text-[var(--text-tertiary)]">
                  所有对象均已设置预算
                </span>
              )}
            </div>

            <div className="flex items-center gap-2 overflow-x-auto no-scrollbar py-0.5">
              {/* First Item: Total Budget (pure text pill without icon) */}
              <button
                type="button"
                disabled={totalOccupied}
                onClick={() => handleSelectCategory(null)}
                className={`h-9 px-3.5 rounded-full border inline-flex items-center gap-1.5 text-[13px] whitespace-nowrap shrink-0 transition-all ${
                  totalSelected
                    ? 'bg-[var(--accent-bg)] text-[var(--accent-text)] border-transparent font-bold shadow-sm'
                    : totalOccupied
                      ? 'bg-[var(--bg-subtle)]/50 border-transparent text-[var(--text-tertiary)] cursor-not-allowed font-medium'
                      : 'bg-[var(--bg-subtle)] border-transparent text-[var(--text-primary)] font-medium active:scale-95'
                }`}
              >
                <span>总预算</span>
                {totalOccupied && (
                  <span className="text-[12px] px-1.5 py-0.5 rounded-full bg-black/[0.06] dark:bg-white/[0.08] text-[var(--text-tertiary)] leading-none">
                    已设
                  </span>
                )}
              </button>

              {/* Expense Categories */}
              {expenseCategories.map((cat) => {
                const isOccupied = occupiedKeys.has(cat.id);
                const isSelected = categorySelected && categoryId === cat.id;
                return (
                  <button
                    key={cat.id}
                    type="button"
                    disabled={isOccupied}
                    onClick={() => handleSelectCategory(cat.id)}
                    className={`h-9 px-3.5 rounded-full border inline-flex items-center gap-1.5 text-[13px] whitespace-nowrap shrink-0 transition-all ${
                      isSelected
                        ? 'bg-[var(--accent-bg)] text-[var(--accent-text)] border-transparent font-bold shadow-sm'
                        : isOccupied
                          ? 'bg-[var(--bg-subtle)]/50 border-transparent text-[var(--text-tertiary)] cursor-not-allowed font-medium'
                          : 'bg-[var(--bg-subtle)] border-transparent text-[var(--text-primary)] font-medium active:scale-95'
                    }`}
                  >
                    <CategoryIcon
                      name={cat.icon}
                      className="text-[18px] shrink-0"
                    />
                    <span>{cat.name}</span>
                    {isOccupied && (
                      <span className="text-[12px] px-1.5 py-0.5 rounded-full bg-black/[0.06] dark:bg-white/[0.08] text-[var(--text-tertiary)] leading-none">
                        已设
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </section>

          {/* Layer 3: Budget Period — 4-Segment Control + On-Demand Inline Controls */}
          <section aria-label="预算周期" className="space-y-2.5">
            <div className="px-0.5 flex items-center justify-between">
              <span className="text-[13px] font-medium text-[var(--text-secondary)]">
                预算周期
              </span>
              {period === 'cycle' && customDaysCount > 0 && (
                <span className="text-[12.5px] font-semibold text-[var(--text-secondary)] tabular-nums">
                  共 {customDaysCount} 天
                </span>
              )}
            </div>

            {/* 4-Column Monochrome Segmented Switcher */}
            <div
              role="tablist"
              aria-label="选择预算周期"
              className="relative grid grid-cols-4 p-[3px] rounded-full bg-[var(--bg-subtle)]"
            >
              {activeSegmentIndex >= 0 && (
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute top-[3px] bottom-[3px] left-[3px] w-[calc((100%-6px)/4)] rounded-full bg-[var(--accent-bg)] shadow-sm transition-transform duration-200 ease-out"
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
                    className={`relative z-10 h-9 rounded-full text-[12.5px] leading-none flex items-center justify-center transition-colors duration-200 ${
                      isActive
                        ? 'text-[var(--accent-text)] font-bold'
                        : 'text-[var(--text-secondary)] font-semibold'
                    }`}
                  >
                    {seg.label}
                  </button>
                );
              })}
            </div>

            {/* When '自定义' is selected: Dual-Column Native Date Inputs */}
            {period === 'cycle' && (
              <div className="space-y-2">
                <div className="grid grid-cols-2 gap-2.5">
                  <label className="block min-w-0 w-full overflow-hidden">
                    <span className="block text-[12.5px] font-medium text-[var(--text-secondary)] px-0.5">
                      开始日期
                    </span>
                    <input
                      type="date"
                      value={customStartDate}
                      onChange={(e) => {
                        const nextStart = e.target.value;
                        setCustomStartDate(nextStart);
                        if (
                          nextStart &&
                          customEndDate &&
                          nextStart > customEndDate
                        ) {
                          setCustomEndDate(nextStart);
                        }
                      }}
                      className="mt-1 flex items-center w-full min-w-0 max-w-full box-border appearance-none h-10 px-3 rounded-2xl bg-[var(--bg-subtle)] border border-transparent text-[13.5px] text-[var(--text-primary)] focus:outline-none focus:ring-2 focus:ring-black/15 dark:focus:ring-white/25"
                      required
                    />
                  </label>

                  <label className="block min-w-0 w-full overflow-hidden">
                    <span className="block text-[12.5px] font-medium text-[var(--text-secondary)] px-0.5">
                      结束日期
                    </span>
                    <input
                      type="date"
                      value={customEndDate}
                      min={customStartDate || undefined}
                      onChange={(e) => setCustomEndDate(e.target.value)}
                      className="mt-1 flex items-center w-full min-w-0 max-w-full box-border appearance-none h-10 px-3 rounded-2xl bg-[var(--bg-subtle)] border border-transparent text-[13.5px] text-[var(--text-primary)] focus:outline-none focus:ring-2 focus:ring-black/15 dark:focus:ring-white/25"
                      required
                    />
                  </label>
                </div>

                {!isDateRangeValid && (
                  <p className="text-[11.5px] font-medium text-[var(--danger-text)] text-center">
                    结束日期不能早于开始日期
                  </p>
                )}
              </div>
            )}

            {/* When '每月' / '每周' / '每年' is selected: Compact Clickable Start-Day Row */}
            {showStartDayRow && (
              <div className="rounded-2xl bg-[var(--bg-subtle)] overflow-hidden">
                <button
                  type="button"
                  aria-expanded={startDayExpanded}
                  onClick={() => setStartDayExpanded((prev) => !prev)}
                  className="w-full px-4 py-2.5 flex items-center justify-between gap-2 text-left transition-colors"
                >
                  <span className="text-[14px] font-medium text-[var(--text-secondary)]">
                    起始日
                  </span>
                  <span className="inline-flex items-center gap-1 text-[13px] font-semibold text-[var(--text-primary)] tabular-nums">
                    <span>{formatStartDaySummary(period, startDay)}</span>
                    <ChevronDown
                      className={`w-4 h-4 text-[var(--text-secondary)] transition-transform duration-200 ${
                        startDayExpanded ? 'rotate-180' : ''
                      }`}
                      strokeWidth={2.2}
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
                                className={`h-9 rounded-xl text-[12px] tabular-nums transition-all active:scale-95 ${
                                  selected
                                    ? 'bg-[var(--accent-bg)] text-[var(--accent-text)] font-bold'
                                    : 'bg-[var(--bg-surface)] text-[var(--text-primary)] font-medium'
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
                              className={`h-9 rounded-xl text-[12px] transition-all active:scale-95 ${
                                selected
                                  ? 'bg-[var(--accent-bg)] text-[var(--accent-text)] font-bold'
                                  : 'bg-[var(--bg-surface)] text-[var(--text-primary)] font-medium'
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
                                className={`h-9 rounded-xl text-[12px] tabular-nums transition-all active:scale-95 ${
                                  selected
                                    ? 'bg-[var(--accent-bg)] text-[var(--accent-text)] font-bold'
                                    : 'bg-[var(--bg-surface)] text-[var(--text-primary)] font-medium'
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
          <div className="rounded-2xl bg-[var(--bg-subtle)] px-4 py-3 flex items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="text-[13.5px] font-semibold text-[var(--text-primary)] leading-tight">
                上期结余自动结转
              </div>
              <div className="text-[12px] text-[var(--text-secondary)] leading-tight mt-0.5">
                省下或超支顺延至下期
              </div>
            </div>

            <button
              type="button"
              role="switch"
              aria-checked={rollover}
              aria-label="上期结余自动结转"
              onClick={() => setRollover((prev) => !prev)}
              className={`relative inline-flex h-[28px] w-[48px] shrink-0 items-center rounded-full transition-colors duration-200 focus:outline-none ${
                rollover
                  ? 'bg-[var(--accent-bg)]'
                  : 'bg-black/15 dark:bg-white/20'
              }`}
            >
              <span
                aria-hidden="true"
                className={`inline-block h-[22px] w-[22px] rounded-full shadow-sm transition-transform duration-200 ${
                  rollover
                    ? 'translate-x-[23px] bg-[var(--accent-text)]'
                    : 'translate-x-[3px] bg-white'
                }`}
              />
            </button>
          </div>
        </div>

        {/* Bottom Docked 3×4 Numeric Keypad + Full-Width Primary Submit Button */}
        <div className="shrink-0 px-4 pt-2 pb-[calc(env(safe-area-inset-bottom)+14px)] border-t border-[var(--border-hairline)] bg-[var(--bg-surface)]">
          <div className="grid grid-cols-3 gap-1.5">
            {['1', '2', '3', '4', '5', '6', '7', '8', '9', '.', '0'].map(
              (key) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setAmountStr((prev) => applyAmountKey(prev, key))}
                  className={digitKeyClass}
                >
                  {key}
                </button>
              ),
            )}
            <button
              type="button"
              aria-label="删除一位数字"
              onClick={() =>
                setAmountStr((prev) => applyAmountKey(prev, 'backspace'))
              }
              className={digitKeyClass}
            >
              <Delete className="w-5 h-5 text-[var(--text-primary)]" strokeWidth={2} />
            </button>
          </div>

          <button
            type="button"
            disabled={!canSubmit}
            onClick={handleSubmit}
            className={`mt-2.5 w-full h-11 rounded-full text-[15px] font-bold transition-all ${
              canSubmit
                ? 'bg-[var(--accent-bg)] text-[var(--accent-text)] active:scale-[0.98]'
                : 'bg-[var(--bg-subtle)] text-[var(--text-tertiary)] cursor-not-allowed'
            }`}
          >
            {isEditing ? '保存修改' : '创建预算'}
          </button>
        </div>
      </div>
    </div>
  );
}
