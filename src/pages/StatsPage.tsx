import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
} from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { BarChart3, CalendarRange, Check, Search, X } from 'lucide-react';
import type {
  BudgetCycle,
  BudgetRule,
  Category,
  Transaction,
  TransactionType,
} from '../types/ledger';
import {
  addDays,
  addMonths,
  diffDays,
  formatCycleRangeName,
  formatMoney,
  formatYearMonthLabel,
  getCycleTotalExpense,
  getCycleTotalIncome,
  getCycleTransactions,
  getDaysInMonth,
  getYearMonth,
  parseDateString,
  roundMoney,
} from '../core/budget';
import {
  DIMENSION_MENU_LABELS,
  computeDailyAverageExpense,
  computeExpenseComparison,
  formatCustomRangeLabel,
  formatDaySwitcherLabel,
  formatWeekSwitcherLabel,
  formatYearSwitcherLabel,
  getAvailableDimensions,
  getPreviousPeriodRange,
  getTransactionsInRange,
  getWeekEndSunday,
  getWeekStartMonday,
  loadStatsViewState,
  normalizeDimension,
  saveStatsViewState,
  summarizeTransactions,
  type StatsDimension,
  type StatsViewState,
} from '../core/statsPeriod';
import { hasValidCustomCycleDates } from '../core/budgetRules';
import { formatDayHeadingWithWeekday } from '../core/search';
import type { ResolvedTheme } from '../core/theme';
import { CategoryDistributionCard } from '../components/CategoryDistributionCard';
import {
  CapsuleTrendChart,
  type CapsuleBucketDetail,
} from '../components/CapsuleTrendChart';
import { DailyExpenseChart } from '../components/DailyExpenseChart';
import {
  EMPTY_STATE_COPY,
  EMPTY_STATE_HEADERLESS_PAGE_SPACING,
  EmptyState,
} from '../components/EmptyState';
import { ExpenseBucketSheet } from '../components/ExpenseBucketSheet';
import { PeriodWheelPill } from '../components/PeriodWheelPill';
import { RollingAmount } from '../components/RollingAmount';
import { TransactionDrawer } from '../components/TransactionDrawer';
import { GlobalSearchDrawer } from '../components/GlobalSearchDrawer';

interface StatsPageProps {
  today: string;
  resolvedTheme?: ResolvedTheme;
  cycles: BudgetCycle[];
  activeCycleId: string | null;
  budgetRules?: BudgetRule[];
  categories: Category[];
  transactions: Transaction[];
  statsViewState?: StatsViewState;
  onChangeStatsViewState?: (
    updater: StatsViewState | ((prev: StatsViewState) => StatsViewState),
  ) => void;
  onEditTransaction: (tx: Transaction) => void;
}

type DrillDownTarget =
  | { type: 'category'; categoryId: string; transactionType: TransactionType }
  | { type: 'day'; date: string }
  | { type: 'month'; yearMonth: string }
  | { type: 'capsuleBucket'; detail: CapsuleBucketDetail }
  | null;

interface CustomRangeModalProps {
  open: boolean;
  today: string;
  initialStartDate: string;
  initialEndDate: string;
  onClose: () => void;
  onConfirm: (startDate: string, endDate: string) => void;
}

function CustomRangeModal({
  open,
  today,
  initialStartDate,
  initialEndDate,
  onClose,
  onConfirm,
}: CustomRangeModalProps) {
  const [startDate, setStartDate] = useState(initialStartDate);
  const [endDate, setEndDate] = useState(initialEndDate);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open) return;
    setStartDate(initialStartDate);
    setEndDate(initialEndDate);
    setError('');
  }, [open, initialStartDate, initialEndDate]);

  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const isRangeValid = Boolean(startDate && endDate && endDate >= startDate);
  const daysCount = isRangeValid ? diffDays(startDate, endDate) + 1 : 0;
  const currentYear = parseDateString(today).year;

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!startDate || !endDate) {
      setError('请选择完整的开始与结束日期');
      return;
    }
    if (endDate < startDate) {
      setError('结束日期不能早于开始日期');
      return;
    }
    onConfirm(startDate, endDate);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/45 dark:bg-black/65 backdrop-blur-[2px] p-0 sm:p-4"
      onClick={onClose}
    >
      <form
        onSubmit={handleSubmit}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-[440px] bg-[var(--bg-surface)] rounded-t-[32px] sm:rounded-[32px] border border-[var(--border-hairline)] shadow-[var(--elevated-shadow)] text-[var(--text-primary)] p-5 pb-[calc(env(safe-area-inset-bottom)+20px)] sm:pb-6"
      >
        <div className="flex items-center justify-between mb-4">
          <h3 className="text-[17px] font-medium text-[var(--text-primary)]">自定义统计区间</h3>
          <button
            type="button"
            aria-label="关闭"
            onClick={onClose}
            className="relative before:content-[''] before:absolute before:-inset-1 w-9 h-9 rounded-full bg-[var(--bg-subtle)] flex items-center justify-center text-[var(--text-primary)] active:scale-95 transition-transform"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="space-y-3.5">
          {/* Quick range presets */}
          <div className="flex flex-wrap items-center gap-2">
            {[
              { label: '近 7 天', start: addDays(today, -6), end: today },
              { label: '近 30 天', start: addDays(today, -29), end: today },
              { label: '近 90 天', start: addDays(today, -89), end: today },
              {
                label: '今年以来',
                start: `${currentYear}-01-01`,
                end: today,
              },
            ].map((preset) => (
              <button
                key={preset.label}
                type="button"
                onClick={() => {
                  setStartDate(preset.start);
                  setEndDate(preset.end);
                  setError('');
                }}
                className="relative before:content-[''] before:absolute before:-inset-y-2 before:inset-x-0 px-3 py-1.5 rounded-full bg-[var(--bg-subtle)] text-[12px] font-normal text-[var(--text-primary)] active:bg-[var(--accent-bg)] active:text-[var(--accent-text)] transition-colors"
              >
                {preset.label}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-1 min-[390px]:grid-cols-2 gap-2.5">
            <label className="block min-w-0 w-full overflow-hidden">
              <span className="block text-[13px] font-medium text-[var(--text-secondary)]">
                开始日期
              </span>
              <input
                type="date"
                value={startDate}
                onChange={(e) => {
                  setStartDate(e.target.value);
                  setError('');
                }}
                className="mt-1 flex items-center w-full min-w-0 max-w-full box-border appearance-none h-11 px-2.5 rounded-2xl bg-[var(--bg-subtle)] border border-transparent text-[16px] text-[var(--text-primary)] focus:outline-none focus:ring-2 focus:ring-black/15 dark:focus:ring-white/25"
                required
              />
            </label>

            <label className="block min-w-0 w-full overflow-hidden">
              <span className="block text-[13px] font-medium text-[var(--text-secondary)]">
                结束日期
              </span>
              <input
                type="date"
                value={endDate}
                min={startDate}
                onChange={(e) => {
                  setEndDate(e.target.value);
                  setError('');
                }}
                className="mt-1 flex items-center w-full min-w-0 max-w-full box-border appearance-none h-11 px-2.5 rounded-2xl bg-[var(--bg-subtle)] border border-transparent text-[16px] text-[var(--text-primary)] focus:outline-none focus:ring-2 focus:ring-black/15 dark:focus:ring-white/25"
                required
              />
            </label>
          </div>

          {daysCount > 0 && (
            <div className="rounded-2xl bg-[var(--bg-subtle)] px-3.5 py-2.5 flex items-center justify-between text-[12.5px]">
              <span className="text-[var(--text-secondary)]">已选范围</span>
              <span className="font-normal text-[var(--text-primary)] tabular-nums">
                共 {daysCount} 天
                {daysCount > 62 ? ' · 柱状图按月聚合' : ''}
              </span>
            </div>
          )}

          {error && (
            <p className="text-[12px] font-normal text-[var(--danger-text)] text-center">
              {error}
            </p>
          )}
        </div>

        <button
          type="submit"
          className="mt-5 w-full h-12 rounded-full bg-[var(--accent-bg)] text-[var(--accent-text)] text-[15px] font-medium active:scale-[0.98] transition-transform"
        >
          确认查看
        </button>
      </form>
    </div>
  );
}

export function StatsPage({
  today,
  resolvedTheme = 'light',
  cycles,
  activeCycleId,
  budgetRules = [],
  categories,
  transactions,
  statsViewState: controlledViewState,
  onChangeStatsViewState,
  onEditTransaction,
}: StatsPageProps) {
  const currentYearMonth = getYearMonth(today);
  const currentYear = parseDateString(today).year;
  const currentWeekStart = getWeekStartMonday(today);

  // Merge legacy historical cycles with custom-cycle budget rules for unified history review
  const allCycles = useMemo(() => {
    const list: BudgetCycle[] = [...cycles];
    const seenRanges = new Set(
      cycles.map((c) => `${c.startDate}|${c.endDate}`),
    );
    const customCycleRules = [...budgetRules]
      .filter((r) => hasValidCustomCycleDates(r))
      .sort((a, b) => {
        if (a.categoryId === null && b.categoryId !== null) return -1;
        if (a.categoryId !== null && b.categoryId === null) return 1;
        return b.createdAt - a.createdAt;
      });

    for (const rule of customCycleRules) {
      const startDate = rule.customStartDate!;
      const endDate = rule.customEndDate!;
      const rangeKey = `${startDate}|${endDate}`;
      if (seenRanges.has(rangeKey)) continue;
      seenRanges.add(rangeKey);
      list.push({
        id: `budget_cycle_${rule.id}`,
        name: formatCycleRangeName(startDate, endDate),
        startDate,
        endDate,
        initialBudget: rule.amount,
        createdAt: rule.createdAt,
      });
    }
    return list;
  }, [cycles, budgetRules]);

  const hasCycleHistory = allCycles.length > 0;

  // Fallback local state synchronized with sessionStorage if StatsPage is mounted standalone
  const [localViewState, setLocalViewState] = useState<StatsViewState>(() =>
    loadStatsViewState(today, activeCycleId, hasCycleHistory),
  );

  const viewState = controlledViewState ?? localViewState;

  const updateViewState = useCallback(
    (updater: (prev: StatsViewState) => StatsViewState) => {
      if (onChangeStatsViewState) {
        onChangeStatsViewState(updater);
        return;
      }
      setLocalViewState((prev) => {
        const next = updater(prev);
        saveStatsViewState(next);
        return next;
      });
    },
    [onChangeStatsViewState],
  );

  const prefersReducedMotion = useReducedMotion() ?? false;
  const [dimensionMenuOpen, setDimensionMenuOpen] = useState(false);
  const [customModalOpen, setCustomModalOpen] = useState(false);
  const [activeChartType, setActiveChartType] =
    useState<TransactionType>('expense');
  const [drawerTarget, setDrawerTarget] = useState<DrillDownTarget>(null);
  const [searchOpen, setSearchOpen] = useState(false);

  const {
    dimension,
    selectedCycleId,
    selectedDate,
    selectedWeekStart,
    selectedYearMonth,
    selectedYear,
    customStartDate,
    customEndDate,
  } = viewState;

  const effectiveDimension = normalizeDimension(dimension, hasCycleHistory);
  const availableDimensions = useMemo(
    () => getAvailableDimensions(hasCycleHistory),
    [hasCycleHistory],
  );

  // Fall back from 'cycle' to 'month' if no historical cycles or custom-cycle budgets exist
  useEffect(() => {
    if (!hasCycleHistory && dimension === 'cycle') {
      updateViewState((prev) => ({ ...prev, dimension: 'month' }));
      setDrawerTarget(null);
    }
  }, [hasCycleHistory, dimension, updateViewState]);

  // Close dimension menu on Escape
  useEffect(() => {
    if (!dimensionMenuOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setDimensionMenuOpen(false);
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [dimensionMenuOpen]);

  // Order cycles chronologically (oldest -> newest) so '<' moves back and '>' moves forward
  const orderedCycles = useMemo(() => {
    return [...allCycles].sort((a, b) => {
      if (a.startDate !== b.startDate) {
        return a.startDate < b.startDate ? -1 : 1;
      }
      if (a.endDate !== b.endDate) {
        return a.endDate < b.endDate ? -1 : 1;
      }
      return a.createdAt - b.createdAt;
    });
  }, [allCycles]);

  const prevActiveCycleIdRef = useRef<string | null>(activeCycleId);

  useEffect(() => {
    const activeChanged = prevActiveCycleIdRef.current !== activeCycleId;
    prevActiveCycleIdRef.current = activeCycleId;

    const activeExists = Boolean(
      activeCycleId && allCycles.some((c) => c.id === activeCycleId),
    );
    const fallbackCycleId =
      (activeExists ? activeCycleId : null) ??
      orderedCycles[orderedCycles.length - 1]?.id ??
      null;

    if (activeChanged && activeExists && selectedCycleId !== activeCycleId) {
      updateViewState((prev) => ({
        ...prev,
        selectedCycleId: activeCycleId,
      }));
      return;
    }

    if (
      (!selectedCycleId && fallbackCycleId) ||
      (selectedCycleId && !allCycles.some((c) => c.id === selectedCycleId))
    ) {
      updateViewState((prev) => ({
        ...prev,
        selectedCycleId: fallbackCycleId,
      }));
    }
  }, [activeCycleId, allCycles, orderedCycles, selectedCycleId, updateViewState]);

  // Clamp upper bounds if today changes
  useEffect(() => {
    const clampedDate = selectedDate > today ? today : selectedDate;
    const clampedWeek =
      selectedWeekStart > currentWeekStart
        ? currentWeekStart
        : selectedWeekStart;
    const clampedMonth =
      selectedYearMonth > currentYearMonth
        ? currentYearMonth
        : selectedYearMonth;
    const clampedYear = selectedYear > currentYear ? currentYear : selectedYear;

    if (
      clampedDate !== selectedDate ||
      clampedWeek !== selectedWeekStart ||
      clampedMonth !== selectedYearMonth ||
      clampedYear !== selectedYear
    ) {
      updateViewState((prev) => ({
        ...prev,
        selectedDate: clampedDate,
        selectedWeekStart: clampedWeek,
        selectedYearMonth: clampedMonth,
        selectedYear: clampedYear,
      }));
    }
  }, [
    today,
    currentWeekStart,
    currentYearMonth,
    currentYear,
    selectedDate,
    selectedWeekStart,
    selectedYearMonth,
    selectedYear,
    updateViewState,
  ]);

  const selectedCycle = useMemo(
    () => allCycles.find((c) => c.id === selectedCycleId) ?? null,
    [allCycles, selectedCycleId],
  );

  const currentCycleIndex = useMemo(
    () =>
      selectedCycle
        ? orderedCycles.findIndex((c) => c.id === selectedCycle.id)
        : -1,
    [orderedCycles, selectedCycle],
  );

  const selectedDayOffset = diffDays(today, selectedDate);
  const selectedWeekOffset = Math.round(
    diffDays(currentWeekStart, selectedWeekStart) / 7,
  );
  const selectedMonthOffset = useMemo(() => {
    const [curY, curM] = currentYearMonth.split('-').map(Number);
    const [selY, selM] = selectedYearMonth.split('-').map(Number);
    return (selY - curY) * 12 + (selM - curM);
  }, [currentYearMonth, selectedYearMonth]);

  const selectedWeekEnd = getWeekEndSunday(selectedWeekStart);
  const monthEndDay = String(getDaysInMonth(selectedYearMonth)).padStart(
    2,
    '0',
  );

  // Active range [chartStartDate, chartEndDate] synchronized across all cards
  const { chartStartDate, chartEndDate } = useMemo(() => {
    switch (effectiveDimension) {
      case 'cycle':
        return {
          chartStartDate: selectedCycle?.startDate ?? '',
          chartEndDate: selectedCycle?.endDate ?? '',
        };
      case 'day':
        return {
          chartStartDate: selectedDate,
          chartEndDate: selectedDate,
        };
      case 'week':
        return {
          chartStartDate: selectedWeekStart,
          chartEndDate: selectedWeekEnd,
        };
      case 'month':
        return {
          chartStartDate: `${selectedYearMonth}-01`,
          chartEndDate: `${selectedYearMonth}-${monthEndDay}`,
        };
      case 'year':
        return {
          chartStartDate: `${selectedYear}-01-01`,
          chartEndDate: `${selectedYear}-12-31`,
        };
      case 'custom':
        return {
          chartStartDate: customStartDate,
          chartEndDate: customEndDate,
        };
    }
  }, [
    effectiveDimension,
    selectedCycle,
    selectedDate,
    selectedWeekStart,
    selectedWeekEnd,
    selectedYearMonth,
    monthEndDay,
    selectedYear,
    customStartDate,
    customEndDate,
  ]);

  const categoryMap = useMemo(
    () => new Map(categories.map((c) => [c.id, c])),
    [categories],
  );

  const scopedTxs = useMemo(() => {
    if (effectiveDimension === 'cycle') {
      if (!selectedCycle) return [];
      return getCycleTransactions(selectedCycle, transactions);
    }
    return getTransactionsInRange(transactions, chartStartDate, chartEndDate);
  }, [
    effectiveDimension,
    selectedCycle,
    transactions,
    chartStartDate,
    chartEndDate,
  ]);

  const isBudgetCycleView = effectiveDimension === 'cycle';

  const rangeTotals = useMemo(
    () => summarizeTransactions(scopedTxs),
    [scopedTxs],
  );

  const totalIncome = isBudgetCycleView
    ? selectedCycle
      ? getCycleTotalIncome(selectedCycle, transactions)
      : 0
    : rangeTotals.totalIncome;
  const totalExpense = isBudgetCycleView
    ? selectedCycle
      ? getCycleTotalExpense(selectedCycle, transactions)
      : 0
    : rangeTotals.totalExpense;
  const netBalance = roundMoney(totalIncome - totalExpense);
  const dailyAverageExpense = useMemo(
    () => computeDailyAverageExpense(scopedTxs),
    [scopedTxs],
  );

  const expenseComparison = useMemo(() => {
    const prevRange = getPreviousPeriodRange({
      dimension: effectiveDimension,
      selectedDate,
      selectedWeekStart,
      selectedYearMonth,
      selectedYear,
    });
    if (!prevRange) return null;
    const prevTxs = getTransactionsInRange(
      transactions,
      prevRange.startDate,
      prevRange.endDate,
    );
    const prevExpense = summarizeTransactions(prevTxs).totalExpense;
    return computeExpenseComparison(
      effectiveDimension,
      totalExpense,
      prevExpense,
    );
  }, [
    effectiveDimension,
    selectedDate,
    selectedWeekStart,
    selectedYearMonth,
    selectedYear,
    transactions,
    totalExpense,
  ]);

  const distributionScopeKey = `${effectiveDimension}:${chartStartDate}:${chartEndDate}`;

  const activeScopeLabel = useMemo(() => {
    switch (effectiveDimension) {
      case 'cycle':
        return selectedCycle
          ? selectedCycle.name ||
              formatCycleRangeName(
                selectedCycle.startDate,
                selectedCycle.endDate,
              )
          : '';
      case 'day':
        return formatDaySwitcherLabel(selectedDate, today);
      case 'week':
        return formatWeekSwitcherLabel(selectedWeekStart, selectedWeekEnd);
      case 'month':
        return formatYearMonthLabel(selectedYearMonth);
      case 'year':
        return formatYearSwitcherLabel(selectedYear);
      case 'custom':
        return formatCustomRangeLabel(customStartDate, customEndDate, today);
    }
  }, [
    effectiveDimension,
    selectedCycle,
    selectedDate,
    today,
    selectedWeekStart,
    selectedWeekEnd,
    selectedYearMonth,
    selectedYear,
    customStartDate,
    customEndDate,
  ]);

  const handleSelectDimension = useCallback(
    (next: StatsDimension) => {
      setDimensionMenuOpen(false);
      if (next === 'custom') {
        setCustomModalOpen(true);
        return;
      }
      updateViewState((prev) => ({ ...prev, dimension: next }));
      setDrawerTarget(null);
    },
    [updateViewState],
  );

  const handleConfirmCustomRange = useCallback(
    (startDate: string, endDate: string) => {
      updateViewState((prev) => ({
        ...prev,
        dimension: 'custom',
        customStartDate: startDate,
        customEndDate: endDate,
      }));
      setCustomModalOpen(false);
      setDrawerTarget(null);
    },
    [updateViewState],
  );

  const handleCloseDrawer = useCallback(() => {
    setDrawerTarget(null);
  }, []);

  const handleChangeChartType = useCallback((nextType: TransactionType) => {
    setActiveChartType(nextType);
    setDrawerTarget(null);
  }, []);

  const handleSelectCategory = useCallback(
    (categoryId: string, transactionType: TransactionType) => {
      setDrawerTarget({ type: 'category', categoryId, transactionType });
    },
    [],
  );

  const handleSelectDayDetail = useCallback((date: string) => {
    setDrawerTarget({ type: 'day', date });
  }, []);

  const handleSelectCapsuleBucket = useCallback(
    (detail: CapsuleBucketDetail) => {
      setDrawerTarget({ type: 'capsuleBucket', detail });
    },
    [],
  );

  const handleSelectMonthDetail = useCallback((yearMonth: string) => {
    setDrawerTarget({ type: 'month', yearMonth });
  }, []);

  // Derive live drill-down drawer content from current scoped transactions
  const drawerView = useMemo(() => {
    if (!drawerTarget || drawerTarget.type === 'capsuleBucket') {
      return {
        open: false,
        title: '',
        subtitle: '',
        iconName: undefined as string | undefined,
        categoryId: undefined as string | undefined,
        displayMode: 'category' as const,
        transactions: [] as Transaction[],
        emptyText: EMPTY_STATE_COPY.records,
      };
    }

    if (drawerTarget.type === 'category') {
      const cat = categoryMap.get(drawerTarget.categoryId);
      const list = scopedTxs.filter(
        (tx) =>
          tx.type === drawerTarget.transactionType &&
          tx.categoryId === drawerTarget.categoryId,
      );
      const total = roundMoney(list.reduce((sum, tx) => sum + tx.amount, 0));
      return {
        open: true,
        title: cat?.name ?? '未分类',
        subtitle: `${activeScopeLabel} · 共 ${list.length} 笔 · 合计 ¥${formatMoney(total)}`,
        iconName: cat?.icon ?? '📦',
        categoryId: drawerTarget.categoryId,
        displayMode: 'category' as const,
        transactions: list,
        emptyText: EMPTY_STATE_COPY.records,
      };
    }

    if (drawerTarget.type === 'month') {
      const monthList = scopedTxs.filter(
        (tx) => tx.date.slice(0, 7) === drawerTarget.yearMonth,
      );
      const { totalExpense: mExp, totalIncome: mInc } =
        summarizeTransactions(monthList);
      return {
        open: true,
        title: formatYearMonthLabel(drawerTarget.yearMonth),
        subtitle: `支 ¥${formatMoney(mExp)} · 收 ¥${formatMoney(mInc)} · 共 ${monthList.length} 笔`,
        iconName: undefined,
        categoryId: undefined,
        displayMode: 'month' as const,
        transactions: monthList,
        emptyText: EMPTY_STATE_COPY.records,
      };
    }

    const dayList = scopedTxs.filter((tx) => tx.date === drawerTarget.date);
    const { totalExpense: dayExpense, totalIncome: dayIncome } =
      summarizeTransactions(dayList);

    return {
      open: true,
      title: formatDayHeadingWithWeekday(drawerTarget.date),
      subtitle: `支 ¥${formatMoney(dayExpense)} · 收 ¥${formatMoney(dayIncome)} · 共 ${dayList.length} 笔`,
      iconName: undefined,
      categoryId: undefined,
      displayMode: 'day' as const,
      transactions: dayList,
      emptyText: EMPTY_STATE_COPY.records,
    };
  }, [drawerTarget, categoryMap, scopedTxs, activeScopeLabel]);

  // Derive live frosted bucket sheet content for CapsuleTrendChart taps
  const capsuleSheetView = useMemo(() => {
    if (!drawerTarget || drawerTarget.type !== 'capsuleBucket') {
      return {
        open: false,
        title: '',
        transactionType: 'expense' as TransactionType,
        totalExpense: 0,
        averageExpense: 0,
        avgPrefix: '周均' as const,
        transactions: [] as Transaction[],
        emptyText: EMPTY_STATE_COPY.records,
      };
    }

    const { detail } = drawerTarget;
    const bucketItems = getTransactionsInRange(
      scopedTxs,
      detail.startDate,
      detail.endDate,
    ).filter((tx) => tx.type === detail.transactionType && tx.amount > 0);
    const liveTotal = roundMoney(
      bucketItems.reduce((sum, tx) => sum + tx.amount, 0),
    );

    return {
      open: true,
      title: detail.label,
      transactionType: detail.transactionType,
      totalExpense: liveTotal,
      averageExpense: detail.averageExpense,
      avgPrefix: detail.avgPrefix,
      transactions: bucketItems,
      emptyText: EMPTY_STATE_COPY.records,
    };
  }, [drawerTarget, scopedTxs]);

  const formatCycleIndexLabel = useCallback(
    (idx: number) => {
      const cyc = orderedCycles[idx];
      if (!cyc) return '';
      return cyc.name || formatCycleRangeName(cyc.startDate, cyc.endDate);
    },
    [orderedCycles],
  );

  const handleSelectCycleIndex = useCallback(
    (idx: number) => {
      const cyc = orderedCycles[idx];
      if (!cyc) return;
      updateViewState((prev) => ({ ...prev, selectedCycleId: cyc.id }));
      setDrawerTarget(null);
    },
    [orderedCycles, updateViewState],
  );

  const formatDayOffsetLabel = useCallback(
    (offset: number) => formatDaySwitcherLabel(addDays(today, offset), today),
    [today],
  );

  const handleSelectDayOffset = useCallback(
    (offset: number) => {
      updateViewState((prev) => ({
        ...prev,
        selectedDate: addDays(today, offset),
      }));
      setDrawerTarget(null);
    },
    [today, updateViewState],
  );

  const formatWeekOffsetLabel = useCallback(
    (offset: number) => {
      const start = addDays(currentWeekStart, offset * 7);
      return formatWeekSwitcherLabel(start, getWeekEndSunday(start));
    },
    [currentWeekStart],
  );

  const handleSelectWeekOffset = useCallback(
    (offset: number) => {
      updateViewState((prev) => ({
        ...prev,
        selectedWeekStart: addDays(currentWeekStart, offset * 7),
      }));
      setDrawerTarget(null);
    },
    [currentWeekStart, updateViewState],
  );

  const formatMonthOffsetLabel = useCallback(
    (offset: number) => formatYearMonthLabel(addMonths(currentYearMonth, offset)),
    [currentYearMonth],
  );

  const handleSelectMonthOffset = useCallback(
    (offset: number) => {
      updateViewState((prev) => ({
        ...prev,
        selectedYearMonth: addMonths(currentYearMonth, offset),
      }));
      setDrawerTarget(null);
    },
    [currentYearMonth, updateViewState],
  );

  const handleSelectYearIndex = useCallback(
    (year: number) => {
      updateViewState((prev) => ({ ...prev, selectedYear: year }));
      setDrawerTarget(null);
    },
    [updateViewState],
  );

  const showNoCycleEmptyState = isBudgetCycleView && !selectedCycle;
  const showStatsEmptyState = showNoCycleEmptyState || scopedTxs.length === 0;
  const hideEmptyHeader = transactions.length === 0;

  return (
    <main className="min-h-screen max-w-[480px] mx-auto px-4 pt-[calc(env(safe-area-inset-top)+18px)] pb-[calc(env(safe-area-inset-bottom)+116px)] overflow-visible">
      {/* Top Bar: hidden when the ledger has zero transactions for a pure canvas empty state */}
      {!hideEmptyHeader && (
      <header className="relative z-30 flex items-center justify-between gap-2.5 px-0.5 pt-3">
        {/* Top-Left Tactile Dimension Orb + Apple Non-Linear Spring Menu */}
        <div className="relative shrink-0">
          <motion.button
            type="button"
            aria-label={`切换统计维度，当前${DIMENSION_MENU_LABELS[effectiveDimension]}`}
            aria-haspopup="menu"
            aria-expanded={dimensionMenuOpen}
            data-active={dimensionMenuOpen ? 'true' : 'false'}
            onClick={() => setDimensionMenuOpen((prev) => !prev)}
            whileTap={prefersReducedMotion ? undefined : { scale: 0.92 }}
            transition={{ type: 'spring', stiffness: 520, damping: 28 }}
            className="nota-glass-orb relative w-[46px] h-[46px] rounded-full text-[var(--text-primary)] flex items-center justify-center shrink-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-black/25 dark:focus-visible:ring-white/35"
          >
            <CalendarRange
              className="w-[20px] h-[20px] text-[var(--text-primary)]"
              strokeWidth={1.9}
            />
          </motion.button>

          <AnimatePresence>
            {dimensionMenuOpen && (
              <>
                <motion.div
                  key="dimension-menu-backdrop"
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: 0.16 }}
                  className="fixed inset-0 z-30"
                  onClick={() => setDimensionMenuOpen(false)}
                  aria-hidden="true"
                />
                <motion.div
                  key="dimension-menu-popover"
                  role="menu"
                  aria-label="统计维度菜单"
                  initial={
                    prefersReducedMotion
                      ? { opacity: 0 }
                      : { opacity: 0, scale: 0.68, y: -12, filter: 'blur(6px)' }
                  }
                  animate={
                    prefersReducedMotion
                      ? { opacity: 1 }
                      : { opacity: 1, scale: 1, y: 0, filter: 'blur(0px)' }
                  }
                  exit={
                    prefersReducedMotion
                      ? { opacity: 0, transition: { duration: 0.12 } }
                      : {
                          opacity: 0,
                          scale: 0.78,
                          y: -8,
                          filter: 'blur(4px)',
                          transition: {
                            duration: 0.17,
                            ease: [0.32, 0, 0.67, 0],
                          },
                        }
                  }
                  transition={
                    prefersReducedMotion
                      ? { duration: 0.12 }
                      : {
                          type: 'spring',
                          stiffness: 460,
                          damping: 30,
                          mass: 0.76,
                        }
                  }
                  style={{ transformOrigin: '22px 0px' }}
                  className="liquid-glass-menu absolute left-0 top-[54px] z-40 min-w-[144px] rounded-[22px] p-1.5 space-y-0.5 will-change-transform"
                >
                  {availableDimensions.map((dim) => {
                    const isActive = effectiveDimension === dim;
                    return (
                      <button
                        key={dim}
                        type="button"
                        role="menuitemradio"
                        aria-checked={isActive}
                        onClick={() => handleSelectDimension(dim)}
                        className={`w-full px-3.5 py-2.5 rounded-[15px] text-[14.5px] flex items-center justify-between gap-2.5 transition-all duration-150 active:scale-[0.97] ${
                          isActive
                            ? 'bg-black/[0.07] dark:bg-white/[0.13] text-[var(--text-primary)] font-semibold'
                            : 'text-[var(--text-secondary)] hover:bg-black/[0.04] dark:hover:bg-white/[0.07] hover:text-[var(--text-primary)] font-medium'
                        }`}
                      >
                        <span>{DIMENSION_MENU_LABELS[dim]}</span>
                        {isActive && (
                          <Check
                            className="w-4 h-4 text-[var(--text-primary)] shrink-0"
                            strokeWidth={2.3}
                            aria-hidden="true"
                          />
                        )}
                      </button>
                    );
                  })}
                </motion.div>
              </>
            )}
          </AnimatePresence>
        </div>

        {/* Centered Single-Slot 3D iPhone-Clock Period Wheel Pill */}
        <div className="min-w-0 flex-1 flex justify-center">
          {effectiveDimension === 'cycle' ? (
            orderedCycles.length > 0 && selectedCycle ? (
              <PeriodWheelPill
                scopeKey="cycle"
                valueIndex={Math.max(0, currentCycleIndex)}
                minIndex={0}
                maxIndex={orderedCycles.length - 1}
                formatLabel={formatCycleIndexLabel}
                onChangeIndex={handleSelectCycleIndex}
                ariaLabel="周期切换滚轮，左右滑动或点击箭头切换周期"
                prevAriaLabel="上一个周期"
                nextAriaLabel="下一个周期"
                minWidthClassName="min-w-[124px]"
              />
            ) : (
              <span className="text-[15px] font-medium text-[var(--text-secondary)] tracking-tight">
                暂无周期
              </span>
            )
          ) : effectiveDimension === 'day' ? (
            <PeriodWheelPill
              scopeKey="day"
              valueIndex={selectedDayOffset}
              minIndex={-3650}
              maxIndex={0}
              formatLabel={formatDayOffsetLabel}
              onChangeIndex={handleSelectDayOffset}
              ariaLabel="日期切换滚轮，左右滑动或点击箭头切换日期"
              prevAriaLabel="前一天"
              nextAriaLabel="后一天"
              minWidthClassName="min-w-[100px]"
            />
          ) : effectiveDimension === 'week' ? (
            <PeriodWheelPill
              scopeKey="week"
              valueIndex={selectedWeekOffset}
              minIndex={-520}
              maxIndex={0}
              formatLabel={formatWeekOffsetLabel}
              onChangeIndex={handleSelectWeekOffset}
              ariaLabel="自然周切换滚轮，左右滑动或点击箭头切换周"
              prevAriaLabel="上一周"
              nextAriaLabel="下一周"
              minWidthClassName="min-w-[124px]"
            />
          ) : effectiveDimension === 'month' ? (
            <PeriodWheelPill
              scopeKey="month"
              valueIndex={selectedMonthOffset}
              minIndex={-120}
              maxIndex={0}
              formatLabel={formatMonthOffsetLabel}
              onChangeIndex={handleSelectMonthOffset}
              ariaLabel="月份切换滚轮，左右滑动或点击箭头切换月份"
              prevAriaLabel="上个月"
              nextAriaLabel="下个月"
              minWidthClassName="min-w-[116px]"
            />
          ) : effectiveDimension === 'year' ? (
            <PeriodWheelPill
              scopeKey="year"
              valueIndex={selectedYear}
              minIndex={1970}
              maxIndex={currentYear}
              formatLabel={formatYearSwitcherLabel}
              onChangeIndex={handleSelectYearIndex}
              ariaLabel="年份切换滚轮，左右滑动或点击箭头切换年份"
              prevAriaLabel="上一年"
              nextAriaLabel="下一年"
              minWidthClassName="min-w-[92px]"
            />
          ) : (
            <motion.button
              type="button"
              onClick={() => setCustomModalOpen(true)}
              aria-label="修改自定义日期区间"
              whileTap={prefersReducedMotion ? undefined : { scale: 0.96 }}
              transition={{ type: 'spring', stiffness: 520, damping: 28 }}
              className="nota-glass-pill h-[46px] rounded-full px-5 inline-flex items-center justify-center max-w-full focus:outline-none focus-visible:ring-2 focus-visible:ring-black/25 dark:focus-visible:ring-white/35"
            >
              <span className="text-[15px] font-semibold text-[var(--text-primary)] tracking-tight tabular-nums truncate max-w-[200px]">
                {formatCustomRangeLabel(customStartDate, customEndDate, today)}
              </span>
            </motion.button>
          )}
        </div>

        {/* Top-Right Tactile Global Search Orb */}
        <motion.button
          type="button"
          aria-label="搜索历史账单"
          onClick={() => setSearchOpen(true)}
          whileTap={prefersReducedMotion ? undefined : { scale: 0.92 }}
          transition={{ type: 'spring', stiffness: 520, damping: 28 }}
          className="nota-glass-orb relative w-[46px] h-[46px] rounded-full text-[var(--text-primary)] flex items-center justify-center shrink-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-black/25 dark:focus-visible:ring-white/35"
        >
          <Search className="w-[20px] h-[20px]" strokeWidth={1.9} />
        </motion.button>
      </header>
      )}

      {showStatsEmptyState ? (
        <EmptyState
          icon={BarChart3}
          label={EMPTY_STATE_COPY.stats}
          variant="page"
          spacingClassName={
            hideEmptyHeader ? EMPTY_STATE_HEADERLESS_PAGE_SPACING : undefined
          }
          ariaLabel="统计空状态"
        />
      ) : (
        <div className="space-y-4">
          {/* Warm Solid Focus Overview aligned with HomePage Hero Weight & Breathing */}
          <section
            aria-label="收支总览"
            className="pt-5 pb-3 flex flex-col items-center text-center overflow-visible"
          >
            <span className="text-[14.5px] font-medium text-[var(--text-secondary)] leading-none">
              总支出
            </span>

            <div className="w-full mt-2 overflow-visible">
              <RollingAmount
                value={formatMoney(totalExpense)}
                variant="stats"
                layoutGroupId="nota-stats-overview-amount"
                ariaLabelPrefix={`${activeScopeLabel || '当前周期'}总支出`}
              />
            </div>

            {expenseComparison && (
              <p className="mt-1.5 text-[12.5px] font-medium text-[var(--text-tertiary)] tabular-nums leading-none">
                {expenseComparison.text}
              </p>
            )}

            {/* Compact 3-Column Secondary Metrics Strip: Income · Balance · Active-Day Avg */}
            <div className="mt-5 w-full grid grid-cols-3 divide-x divide-[var(--border-hairline)]">
              <div className="px-2 flex flex-col items-center min-w-0">
                <span className="text-[12.5px] font-medium text-[var(--text-tertiary)] leading-none">
                  收入
                </span>
                <span className="font-num mt-1.5 text-[16px] font-semibold text-[var(--text-primary)] tabular-nums leading-none truncate max-w-full">
                  {totalIncome > 0
                    ? `+¥${formatMoney(totalIncome)}`
                    : '¥0'}
                </span>
              </div>

              <div className="px-2 flex flex-col items-center min-w-0">
                <span className="text-[12.5px] font-medium text-[var(--text-tertiary)] leading-none">
                  结余
                </span>
                <span className="font-num mt-1.5 text-[16px] font-semibold text-[var(--text-primary)] tabular-nums leading-none truncate max-w-full">
                  {netBalance < 0 ? '-¥' : '¥'}
                  {formatMoney(Math.abs(netBalance))}
                </span>
              </div>

              <div className="px-2 flex flex-col items-center min-w-0">
                <span className="text-[12.5px] font-medium text-[var(--text-tertiary)] leading-none">
                  日均
                </span>
                <span className="font-num mt-1.5 text-[16px] font-semibold text-[var(--text-primary)] tabular-nums leading-none truncate max-w-full">
                  ¥{formatMoney(dailyAverageExpense)}
                </span>
              </div>
            </div>
          </section>

          {/* Category Distribution Card — Apple G2 squircle + monochrome slender rounded donut + open list */}
          <CategoryDistributionCard
            transactions={scopedTxs}
            categories={categories}
            resolvedTheme={resolvedTheme}
            activeType={activeChartType}
            onChangeType={handleChangeChartType}
            scopeKey={distributionScopeKey}
            onSelectCategory={handleSelectCategory}
          />

          {/* Capsule Rhythm Chart — 4-tier adaptive zoom (day / natural-week / month) with direct tap-to-sheet */}
          <CapsuleTrendChart
            startDate={chartStartDate}
            endDate={chartEndDate}
            today={today}
            transactions={scopedTxs}
            transactionType={activeChartType}
            granularity={
              effectiveDimension === 'year'
                ? 'month'
                : effectiveDimension === 'month'
                  ? 'week'
                  : effectiveDimension === 'week' ||
                      effectiveDimension === 'day'
                    ? 'day'
                    : 'auto'
            }
            activeBucketKey={
              drawerTarget?.type === 'capsuleBucket'
                ? drawerTarget.detail.key
                : null
            }
            hideDailyAverageLabel={activeChartType === 'expense'}
            onSelectBucketDetail={handleSelectCapsuleBucket}
          />

          {/* Classic Daily Bar Chart — omitted on weekly dimension to avoid duplicating the 7-day capsule chart */}
          {effectiveDimension !== 'week' && (
            <DailyExpenseChart
              startDate={chartStartDate}
              endDate={chartEndDate}
              transactions={scopedTxs}
              transactionType={activeChartType}
              granularity={effectiveDimension === 'year' ? 'month' : 'auto'}
              hideAverageLabel={activeChartType === 'expense'}
              onSelectDayDetail={handleSelectDayDetail}
              onSelectMonthDetail={handleSelectMonthDetail}
            />
          )}
        </div>
      )}

      {/* Custom Date Range Picker Modal */}
      <CustomRangeModal
        open={customModalOpen}
        today={today}
        initialStartDate={customStartDate}
        initialEndDate={customEndDate}
        onClose={() => setCustomModalOpen(false)}
        onConfirm={handleConfirmCustomRange}
      />

      {/* Unified Drill-down Drawer */}
      <TransactionDrawer
        open={drawerView.open}
        title={drawerView.title}
        subtitle={drawerView.subtitle}
        iconName={drawerView.iconName}
        categoryId={drawerView.categoryId}
        displayMode={drawerView.displayMode}
        referenceYear={currentYear}
        transactions={drawerView.transactions}
        categories={categories}
        emptyText={drawerView.emptyText}
        onClose={handleCloseDrawer}
        onEditTransaction={onEditTransaction}
      />

      {/* iOS 26 Frosted Liquid Glass Sheet for CapsuleTrendChart Bar Taps */}
      <ExpenseBucketSheet
        open={capsuleSheetView.open}
        title={capsuleSheetView.title}
        transactionType={capsuleSheetView.transactionType}
        totalExpense={capsuleSheetView.totalExpense}
        averageExpense={capsuleSheetView.averageExpense}
        avgPrefix={capsuleSheetView.avgPrefix}
        transactions={capsuleSheetView.transactions}
        categories={categories}
        emptyText={capsuleSheetView.emptyText}
        onClose={handleCloseDrawer}
        onEditTransaction={onEditTransaction}
      />

      {/* Global Historical Transaction Search Drawer */}
      <GlobalSearchDrawer
        open={searchOpen}
        today={today}
        transactions={transactions}
        categories={categories}
        onClose={() => setSearchOpen(false)}
        onEditTransaction={onEditTransaction}
      />
    </main>
  );
}
