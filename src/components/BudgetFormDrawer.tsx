import { useCallback, useEffect, useMemo, useState } from 'react';
import { Calendar, Check, ChevronRight } from 'lucide-react';
import type {
  BudgetCycle,
  BudgetPeriod,
  BudgetRule,
  Category,
  Transaction,
} from '../types/ledger';
import {
  diffDays,
  formatMoney,
  getDaysInMonth,
  getYearMonth,
  isValidDateString,
  parseDateString,
  roundMoney,
} from '../core/budget';
import {
  createImplicitCycleBudgetRule,
  getBudgetRuleSnapshot,
  hasValidCustomCycleDates,
  isImplicitCycleBudgetRule,
  normalizeBudgetStartDay,
} from '../core/budgetRules';
import {
  getBudgetFormAllocationHint,
  getSuggestedBudgetAmounts,
} from '../core/budgetSmart';
import { CategoryIcon } from '../utils/icons';
import { DatePickerSheet } from './DatePickerSheet';
import { RollingAmount } from './RollingAmount';
import {
  applyDecimalAmountKey,
  formatDateDot,
  formatShortDateDot,
  GlassFormSheet,
  InsetDivider,
  InsetGroupedCard,
  ModalSheetHeader,
  OnDemandKeypadDock,
} from './PlanningFormPrimitives';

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
  cycles?: BudgetCycle[];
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

const WEEKDAY_NAMES = [
  '周一',
  '周二',
  '周三',
  '周四',
  '周五',
  '周六',
  '周日',
] as const;

const PERIOD_OPTIONS: readonly { value: BudgetPeriod; label: string }[] = [
  { value: 'monthly', label: '每月' },
  { value: 'weekly', label: '每周' },
  { value: 'yearly', label: '每年' },
  { value: 'cycle', label: '自定义' },
];

function formatStartDaySummary(period: BudgetPeriod, startDay: number): string {
  const n = normalizeBudgetStartDay(period, startDay);
  if (period === 'monthly') return `每月 ${n} 日起`;
  if (period === 'weekly') return `每${WEEKDAY_NAMES[n - 1] ?? '周一'}起`;
  if (period === 'yearly') return `每年 ${n} 月起`;
  return '';
}

function formatCompactPeriodRange(startDate: string, endDate: string): string {
  if (!isValidDateString(startDate) || !isValidDateString(endDate)) return '';
  const s = parseDateString(startDate);
  const e = parseDateString(endDate);
  if (s.year !== e.year) {
    return `${formatShortDateDot(startDate)}–${formatShortDateDot(endDate)}`;
  }
  return `${s.month}.${s.day}–${e.month}.${e.day}`;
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

interface AlignedPeriodDefaults {
  period: BudgetPeriod;
  startDay: number;
  customStartDate?: string;
  customEndDate?: string;
}

function getAlignedTotalPeriodDefaults(
  explicitTotalRule: BudgetRule | null,
  activeCycle: BudgetCycle | null,
  today: string,
): AlignedPeriodDefaults | null {
  if (explicitTotalRule) {
    if (explicitTotalRule.period === 'cycle') {
      const dates = hasValidCustomCycleDates(explicitTotalRule)
        ? {
            startDate: explicitTotalRule.customStartDate!,
            endDate: explicitTotalRule.customEndDate!,
          }
        : getDefaultCustomDateRange(today, activeCycle);
      return {
        period: 'cycle',
        startDay: 1,
        customStartDate: dates.startDate,
        customEndDate: dates.endDate,
      };
    }
    return {
      period: explicitTotalRule.period,
      startDay: normalizeBudgetStartDay(
        explicitTotalRule.period,
        explicitTotalRule.startDay,
      ),
    };
  }

  if (
    activeCycle &&
    isValidDateString(activeCycle.startDate) &&
    isValidDateString(activeCycle.endDate) &&
    activeCycle.endDate >= activeCycle.startDate
  ) {
    return {
      period: 'cycle',
      startDay: 1,
      customStartDate: activeCycle.startDate,
      customEndDate: activeCycle.endDate,
    };
  }

  return null;
}

export function BudgetFormDrawer({
  open,
  today,
  editingRule = null,
  preset = null,
  existingRules,
  categories,
  transactions = [],
  cycles = [],
  activeCycle,
  onClose,
  onSave,
}: BudgetFormDrawerProps) {
  const [activeEditId, setActiveEditId] = useState<string | null>(null);
  const [isLegacyEdit, setIsLegacyEdit] = useState(false);
  const [period, setPeriod] = useState<BudgetPeriod>('monthly');
  const [customStartDate, setCustomStartDate] = useState('');
  const [customEndDate, setCustomEndDate] = useState('');
  const [datePickerTarget, setDatePickerTarget] = useState<
    'start' | 'end' | null
  >(null);
  const [categorySelected, setCategorySelected] = useState(true);
  const [categoryId, setCategoryId] = useState<string | null>(null);
  const [amountStr, setAmountStr] = useState('0');
  const [startDay, setStartDay] = useState(1);
  const [rollover, setRollover] = useState(false);
  const [hasUserEditedPeriod, setHasUserEditedPeriod] = useState(false);

  // On-demand panels & keypad (all collapsed by default on open)
  const [keypadOpen, setKeypadOpen] = useState(false);
  const [activePanel, setActivePanel] = useState<'target' | 'period' | null>(
    null,
  );
  const [startDayExpanded, setStartDayExpanded] = useState(false);

  const expenseCategories = useMemo(
    () => categories.filter((c) => c.type === 'expense'),
    [categories],
  );

  const explicitTotalRule = useMemo(
    () => existingRules.find((r) => r.categoryId === null) ?? null,
    [existingRules],
  );

  const totalRule = useMemo(() => {
    if (explicitTotalRule) return explicitTotalRule;
    if (activeCycle && activeCycle.initialBudget > 0) {
      return createImplicitCycleBudgetRule(activeCycle);
    }
    return null;
  }, [explicitTotalRule, activeCycle]);

  const effectiveCycles = useMemo(
    () => (cycles.length > 0 ? cycles : activeCycle ? [activeCycle] : []),
    [cycles, activeCycle],
  );

  const categoryRules = useMemo(
    () => existingRules.filter((r) => r.categoryId !== null),
    [existingRules],
  );

  const occupiedKeys = useMemo(() => {
    const set = new Set<string>();
    for (const r of existingRules) {
      if (activeEditId && r.id === activeEditId) continue;
      set.add(r.categoryId === null ? '__TOTAL__' : r.categoryId);
    }
    return set;
  }, [existingRules, activeEditId]);

  // Initialize state cleanly whenever sheet opens
  useEffect(() => {
    if (!open) {
      setDatePickerTarget(null);
      setKeypadOpen(false);
      setActivePanel(null);
      setStartDayExpanded(false);
      setHasUserEditedPeriod(false);
      return;
    }

    setDatePickerTarget(null);
    setKeypadOpen(false);
    setActivePanel(null);
    setStartDayExpanded(false);
    setHasUserEditedPeriod(false);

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

      const alignedDefaults = getAlignedTotalPeriodDefaults(
        explicitTotalRule,
        activeCycle,
        today,
      );
      const shouldAlignToTotal =
        !preset?.period &&
        defaultTarget.selected &&
        defaultTarget.targetId !== null &&
        alignedDefaults !== null;

      // Align new category budgets with total budget period by default; otherwise default to 'monthly'
      const initialPeriod: BudgetPeriod = shouldAlignToTotal
        ? alignedDefaults.period
        : (preset?.period ?? 'monthly');
      setPeriod(initialPeriod);

      const presetDatesValid =
        typeof preset?.customStartDate === 'string' &&
        typeof preset?.customEndDate === 'string' &&
        isValidDateString(preset.customStartDate) &&
        isValidDateString(preset.customEndDate) &&
        preset.customEndDate >= preset.customStartDate;
      setCustomStartDate(
        presetDatesValid
          ? preset!.customStartDate!
          : shouldAlignToTotal && alignedDefaults.customStartDate
            ? alignedDefaults.customStartDate
            : fallbackDates.startDate,
      );
      setCustomEndDate(
        presetDatesValid
          ? preset!.customEndDate!
          : shouldAlignToTotal && alignedDefaults.customEndDate
            ? alignedDefaults.customEndDate
            : fallbackDates.endDate,
      );

      setAmountStr(
        preset?.amount && preset.amount > 0
          ? String(roundMoney(preset.amount))
          : '0',
      );
      setStartDay(
        shouldAlignToTotal
          ? alignedDefaults.startDay
          : normalizeBudgetStartDay(initialPeriod, preset?.startDay ?? 1),
      );
      setRollover(Boolean(preset?.rollover));
    }
  }, [
    open,
    editingRule,
    preset,
    activeCycle,
    today,
    existingRules,
    expenseCategories,
    explicitTotalRule,
  ]);

  // Escape closes DatePickerSheet -> keypad -> inline panel -> modal sheet
  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (datePickerTarget !== null) {
        setDatePickerTarget(null);
      } else if (keypadOpen) {
        setKeypadOpen(false);
      } else if (activePanel !== null) {
        setActivePanel(null);
        setStartDayExpanded(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, datePickerTarget, keypadOpen, activePanel]);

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

  // Order target options: unoccupied targets first (Total if free, then available categories), occupied items muted at bottom
  const orderedTargetOptions = useMemo(() => {
    const all: Array<{
      key: string;
      id: string | null;
      name: string;
      icon?: string;
      occupied: boolean;
    }> = [
      {
        key: '__TOTAL__',
        id: null,
        name: '总预算',
        occupied: occupiedKeys.has('__TOTAL__'),
      },
      ...expenseCategories.map((cat) => ({
        key: cat.id,
        id: cat.id,
        name: cat.name,
        icon: cat.icon,
        occupied: occupiedKeys.has(cat.id),
      })),
    ];

    const available = all.filter((item) => !item.occupied);
    const occupied = all.filter((item) => item.occupied);
    return [...available, ...occupied];
  }, [expenseCategories, occupiedKeys]);

  const handleClearAmount = useCallback(() => {
    setAmountStr('0');
  }, []);

  const isEditing = activeEditId !== null || isLegacyEdit;
  const parsedAmount = roundMoney(parseFloat(amountStr) || 0);
  const canSubmit = categorySelected && parsedAmount > 0 && isDateRangeValid;
  const datePickerOpen = datePickerTarget !== null;

  const totalSnapshot = useMemo(() => {
    if (!open || !totalRule) return null;
    return getBudgetRuleSnapshot(totalRule, transactions, today, 0, {
      cycles: effectiveCycles,
      activeCycleId: activeCycle?.id ?? null,
      useCycleInitialBudget: isImplicitCycleBudgetRule(totalRule),
    });
  }, [open, totalRule, transactions, today, effectiveCycles, activeCycle]);

  const allocationHint = useMemo(() => {
    if (!open || !categorySelected || categoryId === null) return null;
    return getBudgetFormAllocationHint({
      categoryId,
      totalRule,
      totalSnapshot,
      categoryRules,
      editingRuleId: activeEditId,
      preview: {
        period,
        startDay: normalizeBudgetStartDay(period, startDay),
        ...(period === 'cycle' ? { customStartDate, customEndDate } : {}),
        amount: parsedAmount,
      },
      transactions,
      today,
      cycles: effectiveCycles,
      activeCycle,
    });
  }, [
    open,
    categorySelected,
    categoryId,
    totalRule,
    totalSnapshot,
    categoryRules,
    activeEditId,
    period,
    startDay,
    customStartDate,
    customEndDate,
    parsedAmount,
    transactions,
    today,
    effectiveCycles,
    activeCycle,
  ]);

  const selectedCategoryObj = useMemo(
    () =>
      categoryId !== null
        ? (expenseCategories.find((c) => c.id === categoryId) ?? null)
        : null,
    [expenseCategories, categoryId],
  );

  const periodRowSummary = useMemo(() => {
    const baseLabel =
      PERIOD_OPTIONS.find((opt) => opt.value === period)?.label ?? '每月';
    if (period === 'cycle') {
      const range = formatCompactPeriodRange(customStartDate, customEndDate);
      return range ? `自定义 · ${range}` : '自定义';
    }
    if (startDay > 1) {
      return `${baseLabel} · ${formatStartDaySummary(period, startDay).replace(/^每[月周年]\s*/, '')}`;
    }
    return baseLabel;
  }, [period, customStartDate, customEndDate, startDay]);

  const handleOpenKeypad = () => {
    setActivePanel(null);
    setStartDayExpanded(false);
    setKeypadOpen(true);
  };

  const handleTogglePanel = (panel: 'target' | 'period') => {
    setKeypadOpen(false);
    setStartDayExpanded(false);
    setActivePanel((prev) => (prev === panel ? null : panel));
  };

  const handleSelectPeriod = (nextPeriod: BudgetPeriod) => {
    setHasUserEditedPeriod(true);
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
      setActivePanel(null);
    } else {
      setActivePanel(null);
    }
  };

  const handleSelectCategory = (nextCatId: string | null) => {
    const key = nextCatId === null ? '__TOTAL__' : nextCatId;
    if (occupiedKeys.has(key)) return;
    setCategoryId(nextCatId);
    setCategorySelected(true);
    if (!isEditing && nextCatId !== null && !hasUserEditedPeriod) {
      const alignedDefaults = getAlignedTotalPeriodDefaults(
        explicitTotalRule,
        activeCycle,
        today,
      );
      if (alignedDefaults) {
        setPeriod(alignedDefaults.period);
        setStartDay(alignedDefaults.startDay);
        if (
          alignedDefaults.period === 'cycle' &&
          alignedDefaults.customStartDate &&
          alignedDefaults.customEndDate
        ) {
          setCustomStartDate(alignedDefaults.customStartDate);
          setCustomEndDate(alignedDefaults.customEndDate);
        }
      }
    }
    setActivePanel(null);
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

  const heroDisplayValue = keypadOpen
    ? amountStr
    : formatMoney(parsedAmount);

  return (
    <>
      <GlassFormSheet
        open={open}
        ariaLabel={isEditing ? '编辑预算' : '新预算'}
        onClose={onClose}
        surfaceVariant="grouped"
        disableEscape={datePickerOpen || keypadOpen || activePanel !== null}
        onBodyBlankClick={() => {
          if (keypadOpen) setKeypadOpen(false);
        }}
        header={
          <ModalSheetHeader
            title={isEditing ? '编辑预算' : '新预算'}
            canSubmit={canSubmit}
            onClose={onClose}
            onSubmit={handleSubmit}
            confirmAriaLabel={isEditing ? '保存预算修改' : '保存新预算'}
          />
        }
        bottomOverlay={
          <OnDemandKeypadDock
            open={keypadOpen}
            label="预算金额"
            disabledTabIndex={datePickerOpen}
            onKey={(key) =>
              setAmountStr((prev) => applyDecimalAmountKey(prev, key))
            }
            onClear={handleClearAmount}
            onDone={() => setKeypadOpen(false)}
          />
        }
      >
        <div className="space-y-4 pt-2">
          {/* Top Centered Amount Hero (tap to slide up frameless 72px halo keypad) */}
          <section
            aria-label="预算金额"
            className="flex flex-col items-center pt-2 pb-1 overflow-visible"
          >
            <button
              type="button"
              data-keep-keypad="true"
              aria-label={`预算金额 ¥${formatMoney(parsedAmount)}，点击输入金额`}
              onClick={handleOpenKeypad}
              className={`w-full py-2.5 px-3 rounded-[24px] overflow-visible transition-colors duration-150 focus:outline-none focus-visible:ring-2 focus-visible:ring-black/20 dark:focus-visible:ring-white/30 ${
                keypadOpen
                  ? 'bg-black/[0.035] dark:bg-white/[0.06]'
                  : 'active:bg-black/[0.03] dark:active:bg-white/[0.05]'
              }`}
            >
              <RollingAmount
                value={heroDisplayValue}
                isZero={parsedAmount === 0 && !amountStr.includes('.')}
                variant="budgetForm"
                layoutGroupId="nota-budget-form-amount"
                ariaLabelPrefix="预算金额"
              />
            </button>

            {/* Up to 2 ultra-light historical reference chips */}
            {suggestedAmounts && (
              <div className="mt-2 flex items-center justify-center gap-2 flex-wrap">
                <button
                  type="button"
                  onClick={() => {
                    setAmountStr(String(suggestedAmounts.averageAmount));
                    setKeypadOpen(false);
                  }}
                  className={`relative before:content-[''] before:absolute before:-inset-y-1.5 before:inset-x-0 h-8 px-3 rounded-full text-[12.5px] font-num tabular-nums transition-all active:scale-95 focus:outline-none focus-visible:ring-2 focus-visible:ring-black/20 dark:focus-visible:ring-white/30 ${
                    parsedAmount === suggestedAmounts.averageAmount
                      ? 'bg-[var(--accent-bg)] text-[var(--accent-text)] font-medium'
                      : 'bg-white dark:bg-[#1C1C1E] text-[var(--text-secondary)] ring-1 ring-inset ring-black/[0.05] dark:ring-white/[0.07]'
                  }`}
                >
                  均值 ¥{formatMoney(suggestedAmounts.averageAmount)}
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setAmountStr(String(suggestedAmounts.savingAmount));
                    setKeypadOpen(false);
                  }}
                  className={`relative before:content-[''] before:absolute before:-inset-y-1.5 before:inset-x-0 h-8 px-3 rounded-full text-[12.5px] font-num tabular-nums transition-all active:scale-95 focus:outline-none focus-visible:ring-2 focus-visible:ring-black/20 dark:focus-visible:ring-white/30 ${
                    parsedAmount === suggestedAmounts.savingAmount
                      ? 'bg-[var(--accent-bg)] text-[var(--accent-text)] font-medium'
                      : 'bg-white dark:bg-[#1C1C1E] text-[var(--text-secondary)] ring-1 ring-inset ring-black/[0.05] dark:ring-white/[0.07]'
                  }`}
                >
                  省10% ¥{formatMoney(suggestedAmounts.savingAmount)}
                </button>
              </div>
            )}

            {/* Live non-blocking allocation hint (category budgets when total budget exists) */}
            {allocationHint && (
              <p
                role="status"
                aria-live="polite"
                className={`mt-2 px-3 text-center text-[12px] font-num tabular-nums leading-snug ${
                  allocationHint.tone === 'neutral'
                    ? 'font-normal text-[var(--text-tertiary)]'
                    : 'font-medium text-[var(--danger-text)]'
                }`}
              >
                {allocationHint.text}
              </p>
            )}
          </section>

          {/* Pure White Inset Grouped Card: 3 concise rows (对象 / 周期 / 结余结转) */}
          <InsetGroupedCard>
            {/* Row 1: 对象 */}
            <div>
              <button
                type="button"
                aria-expanded={activePanel === 'target'}
                onClick={() => handleTogglePanel('target')}
                className="w-full min-h-[52px] px-4 py-3 flex items-center justify-between gap-3 text-left active:bg-black/[0.035] dark:active:bg-white/[0.05] transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-black/20 dark:focus-visible:ring-white/30"
              >
                <span className="text-[15.5px] font-normal text-[var(--text-primary)] shrink-0">
                  对象
                </span>
                <span className="inline-flex items-center gap-1.5 min-w-0">
                  {categorySelected ? (
                    categoryId === null ? (
                      <span className="text-[15px] font-medium text-[var(--text-secondary)] truncate">
                        总预算
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1.5 text-[15px] font-medium text-[var(--text-secondary)] min-w-0">
                        <CategoryIcon
                          name={selectedCategoryObj?.icon}
                          className="text-[17px] shrink-0"
                        />
                        <span className="truncate">
                          {selectedCategoryObj?.name ?? '未分类'}
                        </span>
                      </span>
                    )
                  ) : (
                    <span className="text-[15px] font-normal text-[var(--text-tertiary)] truncate">
                      均已设置
                    </span>
                  )}
                  <ChevronRight
                    className={`nota-reduced-transition w-4 h-4 text-[var(--text-tertiary)] shrink-0 transition-transform duration-200 ${
                      activePanel === 'target' ? 'rotate-90' : ''
                    }`}
                    strokeWidth={2}
                    aria-hidden="true"
                  />
                </span>
              </button>

              {activePanel === 'target' && (
                <div className="px-3 pb-3 pt-1.5 bg-black/[0.02] dark:bg-white/[0.025] border-t border-black/[0.05] dark:border-white/[0.06]">
                  <div className="max-h-[220px] overflow-y-auto no-scrollbar space-y-0.5">
                    {orderedTargetOptions.map((item) => {
                      const isSelected =
                        categorySelected && categoryId === item.id;
                      return (
                        <button
                          key={item.key}
                          type="button"
                          disabled={item.occupied}
                          onClick={() => handleSelectCategory(item.id)}
                          className={`w-full min-h-[44px] px-3 py-2 rounded-[14px] flex items-center justify-between gap-2.5 text-left transition-colors ${
                            isSelected
                              ? 'bg-black/[0.06] dark:bg-white/[0.11] text-[var(--text-primary)] font-semibold'
                              : item.occupied
                                ? 'text-[var(--text-tertiary)] opacity-55 cursor-not-allowed'
                                : 'text-[var(--text-primary)] hover:bg-black/[0.035] dark:hover:bg-white/[0.06] active:bg-black/[0.05]'
                          }`}
                        >
                          <span className="inline-flex items-center gap-2 text-[15px] min-w-0">
                            {item.icon && (
                              <CategoryIcon
                                name={item.icon}
                                className="text-[18px] shrink-0"
                              />
                            )}
                            <span className="truncate">{item.name}</span>
                          </span>
                          {isSelected ? (
                            <Check
                              className="w-4 h-4 text-[var(--text-primary)] shrink-0"
                              strokeWidth={2.3}
                              aria-hidden="true"
                            />
                          ) : item.occupied ? (
                            <span className="text-[11.5px] text-[var(--text-tertiary)] shrink-0">
                              已设
                            </span>
                          ) : null}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>

            <InsetDivider />

            {/* Row 2: 周期 (defaults to 每月; custom range & start-day disclosed strictly on demand) */}
            <div>
              <button
                type="button"
                aria-expanded={activePanel === 'period'}
                onClick={() => handleTogglePanel('period')}
                className="w-full min-h-[52px] px-4 py-3 flex items-center justify-between gap-3 text-left active:bg-black/[0.035] dark:active:bg-white/[0.05] transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-black/20 dark:focus-visible:ring-white/30"
              >
                <span className="text-[15.5px] font-normal text-[var(--text-primary)] shrink-0">
                  周期
                </span>
                <span className="inline-flex items-center gap-1.5 min-w-0">
                  <span className="text-[15px] font-medium text-[var(--text-secondary)] tabular-nums truncate">
                    {periodRowSummary}
                  </span>
                  <ChevronRight
                    className={`nota-reduced-transition w-4 h-4 text-[var(--text-tertiary)] shrink-0 transition-transform duration-200 ${
                      activePanel === 'period' ? 'rotate-90' : ''
                    }`}
                    strokeWidth={2}
                    aria-hidden="true"
                  />
                </span>
              </button>

              {activePanel === 'period' && (
                <div className="px-3 pb-3 pt-1.5 bg-black/[0.02] dark:bg-white/[0.025] border-t border-black/[0.05] dark:border-white/[0.06] space-y-2">
                  <div className="space-y-0.5">
                    {PERIOD_OPTIONS.map((opt) => {
                      const isSelected = period === opt.value;
                      return (
                        <button
                          key={opt.value}
                          type="button"
                          onClick={() => handleSelectPeriod(opt.value)}
                          className={`w-full min-h-[44px] px-3 py-2 rounded-[14px] flex items-center justify-between gap-2 text-left text-[15px] transition-colors ${
                            isSelected
                              ? 'bg-black/[0.06] dark:bg-white/[0.11] text-[var(--text-primary)] font-semibold'
                              : 'text-[var(--text-primary)] hover:bg-black/[0.035] dark:hover:bg-white/[0.06]'
                          }`}
                        >
                          <span>{opt.label}</span>
                          {isSelected && (
                            <Check
                              className="w-4 h-4 text-[var(--text-primary)] shrink-0"
                              strokeWidth={2.3}
                              aria-hidden="true"
                            />
                          )}
                        </button>
                      );
                    })}
                  </div>

                  {/* Lightweight optional start-day disclosure inside expanded period menu */}
                  {period !== 'cycle' && (
                    <div className="pt-1 border-t border-black/[0.05] dark:border-white/[0.06]">
                      <button
                        type="button"
                        aria-expanded={startDayExpanded}
                        onClick={() => setStartDayExpanded((prev) => !prev)}
                        className="w-full min-h-[40px] px-3 py-1.5 rounded-[12px] flex items-center justify-between text-[13.5px] text-[var(--text-secondary)] active:bg-black/[0.04] dark:active:bg-white/[0.06]"
                      >
                        <span>起始日</span>
                        <span className="inline-flex items-center gap-1 font-medium text-[var(--text-primary)] tabular-nums">
                          <span>{formatStartDaySummary(period, startDay)}</span>
                          <ChevronRight
                            className={`nota-reduced-transition w-3.5 h-3.5 text-[var(--text-tertiary)] transition-transform duration-200 ${
                              startDayExpanded ? 'rotate-90' : ''
                            }`}
                            strokeWidth={2}
                          />
                        </span>
                      </button>

                      {startDayExpanded && (
                        <div className="pt-2 px-1">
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
                                        setHasUserEditedPeriod(true);
                                        setStartDay(day);
                                        setStartDayExpanded(false);
                                        setActivePanel(null);
                                      }}
                                      className={`h-9 rounded-xl text-[12.5px] tabular-nums transition-all active:scale-95 ${
                                        selected
                                          ? 'bg-[var(--accent-bg)] text-[var(--accent-text)] font-semibold'
                                          : 'bg-white dark:bg-[#2C2C2E] text-[var(--text-primary)] font-normal'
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
                                const val = idx + 1;
                                const selected = startDay === val;
                                return (
                                  <button
                                    key={label}
                                    type="button"
                                    onClick={() => {
                                      setHasUserEditedPeriod(true);
                                      setStartDay(val);
                                      setStartDayExpanded(false);
                                      setActivePanel(null);
                                    }}
                                    className={`h-9 rounded-xl text-[12.5px] transition-all active:scale-95 ${
                                      selected
                                        ? 'bg-[var(--accent-bg)] text-[var(--accent-text)] font-semibold'
                                        : 'bg-white dark:bg-[#2C2C2E] text-[var(--text-primary)] font-normal'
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
                                        setHasUserEditedPeriod(true);
                                        setStartDay(month);
                                        setStartDayExpanded(false);
                                        setActivePanel(null);
                                      }}
                                      className={`h-9 rounded-xl text-[12.5px] tabular-nums transition-all active:scale-95 ${
                                        selected
                                          ? 'bg-[var(--accent-bg)] text-[var(--accent-text)] font-semibold'
                                          : 'bg-white dark:bg-[#2C2C2E] text-[var(--text-primary)] font-normal'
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
                </div>
              )}

              {/* Custom Date Range rows: disclosed ONLY when '自定义' (cycle) is selected */}
              {period === 'cycle' && (
                <div className="px-4 pb-3 pt-1 space-y-2">
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      aria-label={`选择开始日期，当前为 ${formatDateDot(customStartDate)}`}
                      onClick={() => {
                        setKeypadOpen(false);
                        setDatePickerTarget('start');
                      }}
                      className="min-h-[44px] px-3 py-2 rounded-[14px] bg-[#F2F2F7] dark:bg-[#2C2C2E] text-left flex flex-col justify-center active:scale-[0.98] transition-transform"
                    >
                      <span className="text-[11px] font-medium text-[var(--text-tertiary)] leading-none">
                        开始日期
                      </span>
                      <span className="mt-1 inline-flex items-center gap-1.5 text-[13.5px] font-medium text-[var(--text-primary)] tabular-nums leading-none">
                        <Calendar
                          className="w-3.5 h-3.5 text-[var(--text-secondary)] shrink-0"
                          strokeWidth={1.85}
                          aria-hidden="true"
                        />
                        <span className="truncate">
                          {formatDateDot(customStartDate)}
                        </span>
                      </span>
                    </button>

                    <button
                      type="button"
                      aria-label={`选择结束日期，当前为 ${formatDateDot(customEndDate)}`}
                      onClick={() => {
                        setKeypadOpen(false);
                        setDatePickerTarget('end');
                      }}
                      className="min-h-[44px] px-3 py-2 rounded-[14px] bg-[#F2F2F7] dark:bg-[#2C2C2E] text-left flex flex-col justify-center active:scale-[0.98] transition-transform"
                    >
                      <span className="text-[11px] font-medium text-[var(--text-tertiary)] leading-none">
                        结束日期
                      </span>
                      <span className="mt-1 inline-flex items-center gap-1.5 text-[13.5px] font-medium text-[var(--text-primary)] tabular-nums leading-none">
                        <Calendar
                          className="w-3.5 h-3.5 text-[var(--text-secondary)] shrink-0"
                          strokeWidth={1.85}
                          aria-hidden="true"
                        />
                        <span className="truncate">
                          {formatDateDot(customEndDate)}
                        </span>
                      </span>
                    </button>
                  </div>

                  {!isDateRangeValid ? (
                    <p className="text-[12px] font-medium text-[var(--budget-over)] text-center">
                      结束日期不能早于开始日期
                    </p>
                  ) : customDaysCount > 0 ? (
                    <p className="text-[12px] text-[var(--text-tertiary)] text-right tabular-nums">
                      共 {customDaysCount} 天
                    </p>
                  ) : null}
                </div>
              )}
            </div>

            <InsetDivider />

            {/* Row 3: 结余结转 (clean single-line toggle, zero explanatory subtitle) */}
            <div className="min-h-[52px] px-4 py-2.5 flex items-center justify-between gap-3">
              <span className="text-[15.5px] font-normal text-[var(--text-primary)]">
                结余结转
              </span>

              <button
                type="button"
                role="switch"
                aria-checked={rollover}
                aria-label="结余结转"
                onClick={() => {
                  setKeypadOpen(false);
                  setRollover((prev) => !prev);
                }}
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
          </InsetGroupedCard>
        </div>
      </GlassFormSheet>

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
          setHasUserEditedPeriod(true);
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
