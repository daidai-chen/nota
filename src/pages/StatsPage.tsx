import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
} from 'react';
import {
  CalendarRange,
  Check,
  ChevronLeft,
  ChevronRight,
  Search,
  X,
} from 'lucide-react';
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
  formatAmount,
  formatCycleRangeName,
  formatSmartAmount,
  formatYearMonthLabel,
  getCycleTotalExpense,
  getCycleTotalIncome,
  getCycleTransactions,
  getDaysInMonth,
  getTotalRemainingBudget,
  getYearMonth,
  parseDateString,
  roundMoney,
} from '../core/budget';
import {
  DIMENSION_EMPTY_PREFIX,
  DIMENSION_MENU_LABELS,
  formatCustomRangeLabel,
  formatDaySwitcherLabel,
  formatWeekSwitcherLabel,
  formatYearSwitcherLabel,
  getAvailableDimensions,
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
import { DailyExpenseChart } from '../components/DailyExpenseChart';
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
          <h3 className="text-[17px] font-bold text-[var(--text-primary)]">自定义统计区间</h3>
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
                className="px-3 py-1 rounded-full bg-[var(--bg-subtle)] text-[12px] font-semibold text-[var(--text-primary)] active:bg-[var(--accent-bg)] active:text-[var(--accent-text)] transition-colors"
              >
                {preset.label}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-2 gap-3">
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
                className="mt-1 flex items-center w-full min-w-0 max-w-full box-border appearance-none h-11 px-3 rounded-2xl bg-[var(--bg-subtle)] border border-transparent text-[14px] text-[var(--text-primary)] focus:outline-none focus:ring-2 focus:ring-black/15 dark:focus:ring-white/25"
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
                className="mt-1 flex items-center w-full min-w-0 max-w-full box-border appearance-none h-11 px-3 rounded-2xl bg-[var(--bg-subtle)] border border-transparent text-[14px] text-[var(--text-primary)] focus:outline-none focus:ring-2 focus:ring-black/15 dark:focus:ring-white/25"
                required
              />
            </label>
          </div>

          {daysCount > 0 && (
            <div className="rounded-2xl bg-[var(--bg-subtle)] px-3.5 py-2.5 flex items-center justify-between text-[12.5px]">
              <span className="text-[var(--text-secondary)]">已选范围</span>
              <span className="font-semibold text-[var(--text-primary)] tabular-nums">
                共 {daysCount} 天
                {daysCount > 62 ? ' · 柱状图按月聚合' : ''}
              </span>
            </div>
          )}

          {error && (
            <p className="text-[12px] font-medium text-[var(--danger-text)] text-center">
              {error}
            </p>
          )}
        </div>

        <button
          type="submit"
          className="mt-5 w-full h-12 rounded-full bg-[var(--accent-bg)] text-[var(--accent-text)] text-[15px] font-bold active:scale-[0.98] transition-transform"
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

  const [dimensionMenuOpen, setDimensionMenuOpen] = useState(false);
  const [customModalOpen, setCustomModalOpen] = useState(false);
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

  const canGoPrevCycle = currentCycleIndex > 0;
  const canGoNextCycle =
    currentCycleIndex >= 0 && currentCycleIndex < orderedCycles.length - 1;
  const canGoNextDay = selectedDate < today;
  const canGoNextWeek = selectedWeekStart < currentWeekStart;
  const canGoNextMonth = selectedYearMonth < currentYearMonth;
  const canGoNextYear = selectedYear < currentYear;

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

  const effectiveCycleBudget = useMemo(() => {
    if (!selectedCycle) return 0;
    if (selectedCycle.initialBudget > 0) return selectedCycle.initialBudget;
    const matchingTotalRule = budgetRules.find(
      (r) =>
        r.categoryId === null &&
        r.period === 'cycle' &&
        r.customStartDate === selectedCycle.startDate &&
        r.customEndDate === selectedCycle.endDate,
    );
    return matchingTotalRule ? matchingTotalRule.amount : 0;
  }, [selectedCycle, budgetRules]);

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
  const finalBalance = isBudgetCycleView
    ? selectedCycle
      ? effectiveCycleBudget > 0 && selectedCycle.initialBudget <= 0
        ? roundMoney(effectiveCycleBudget + totalIncome - totalExpense)
        : getTotalRemainingBudget(selectedCycle, transactions)
      : 0
    : rangeTotals.netBalance;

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

  const handleSelectCategory = useCallback(
    (categoryId: string, transactionType: TransactionType) => {
      setDrawerTarget({ type: 'category', categoryId, transactionType });
    },
    [],
  );

  const handleSelectDayDetail = useCallback((date: string) => {
    setDrawerTarget({ type: 'day', date });
  }, []);

  const handleSelectMonthDetail = useCallback((yearMonth: string) => {
    setDrawerTarget({ type: 'month', yearMonth });
  }, []);

  // Derive live drill-down drawer content from current scoped transactions
  const drawerView = useMemo(() => {
    if (!drawerTarget) {
      return {
        open: false,
        title: '',
        subtitle: '',
        iconName: undefined as string | undefined,
        displayMode: 'category' as const,
        transactions: [] as Transaction[],
        emptyText: '暂无账单明细',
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
      const typeLabel =
        drawerTarget.transactionType === 'income' ? '收入' : '支出';
      return {
        open: true,
        title: cat?.name ?? '未分类',
        subtitle: `${activeScopeLabel} · 共 ${list.length} 笔 · 合计 ¥${formatSmartAmount(total)}`,
        iconName: cat?.icon ?? '📦',
        displayMode: 'category' as const,
        transactions: list,
        emptyText: `该分类暂无${typeLabel}明细`,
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
        subtitle: `支 ¥${formatSmartAmount(mExp)} · 收 ¥${formatSmartAmount(mInc)} · 共 ${monthList.length} 笔`,
        iconName: undefined,
        displayMode: 'month' as const,
        transactions: monthList,
        emptyText: '当月暂无收支记录',
      };
    }

    const dayList = scopedTxs.filter((tx) => tx.date === drawerTarget.date);
    const { totalExpense: dayExpense, totalIncome: dayIncome } =
      summarizeTransactions(dayList);

    return {
      open: true,
      title: formatDayHeadingWithWeekday(drawerTarget.date),
      subtitle: `支 ¥${formatSmartAmount(dayExpense)} · 收 ¥${formatSmartAmount(dayIncome)} · 共 ${dayList.length} 笔`,
      iconName: undefined,
      displayMode: 'day' as const,
      transactions: dayList,
      emptyText: '当天暂无收支记录',
    };
  }, [drawerTarget, categoryMap, scopedTxs, activeScopeLabel]);

  const showNoCycleEmptyState = isBudgetCycleView && !selectedCycle;

  return (
    <main className="min-h-screen max-w-[480px] mx-auto px-4 pt-[calc(env(safe-area-inset-top)+20px)] pb-[calc(env(safe-area-inset-bottom)+104px)] space-y-4">
      {/* Top Bar: Symmetric Pure-Icon Dimension Switcher + Centered Period Switcher + Search Button */}
      <header className="relative z-30 flex items-center justify-between gap-2 px-1">
        {/* Top-Left Pure-Icon Dimension Switcher */}
        <div className="relative shrink-0">
          <button
            type="button"
            aria-label={`切换统计维度，当前${DIMENSION_MENU_LABELS[effectiveDimension]}`}
            aria-haspopup="menu"
            aria-expanded={dimensionMenuOpen}
            onClick={() => setDimensionMenuOpen((prev) => !prev)}
            className="relative before:content-[''] before:absolute before:-inset-0.5 w-10 h-10 rounded-full bg-[var(--bg-surface)] border border-[var(--border-hairline)] shadow-[var(--surface-shadow)] text-[var(--text-primary)] flex items-center justify-center active:scale-95 transition-transform shrink-0"
          >
            <CalendarRange
              className="w-[18px] h-[18px] text-[var(--text-primary)]"
              strokeWidth={2}
            />
          </button>

          {dimensionMenuOpen && (
            <>
              <div
                className="fixed inset-0 z-30"
                onClick={() => setDimensionMenuOpen(false)}
                aria-hidden="true"
              />
              <div
                role="menu"
                aria-label="统计维度菜单"
                className="absolute left-0 top-12 z-40 min-w-[126px] rounded-[20px] surface-elevated p-1.5 space-y-0.5"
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
                      className={`w-full px-3 py-2 rounded-[14px] text-[13px] flex items-center justify-between gap-2 transition-colors ${
                        isActive
                          ? 'bg-[var(--bg-subtle)] text-[var(--text-primary)] font-semibold'
                          : 'text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]/60 hover:text-[var(--text-primary)] font-medium'
                      }`}
                    >
                      <span>{DIMENSION_MENU_LABELS[dim]}</span>
                      {isActive && (
                        <Check
                          className="w-3.5 h-3.5 text-[var(--text-primary)] shrink-0"
                          strokeWidth={2.5}
                          aria-hidden="true"
                        />
                      )}
                    </button>
                  );
                })}
              </div>
            </>
          )}
        </div>

        {/* Centered Compact Period Switcher */}
        <div className="min-w-0 flex-1 flex justify-center">
          {effectiveDimension === 'cycle' ? (
            orderedCycles.length > 0 && selectedCycle ? (
              <div className="bg-[var(--bg-surface)] border border-[var(--border-hairline)] shadow-[var(--surface-shadow)] rounded-full p-1 inline-flex items-center gap-0.5 max-w-full">
                <button
                  type="button"
                  aria-label="上一个周期"
                  disabled={!canGoPrevCycle}
                  onClick={() => {
                    if (!canGoPrevCycle) return;
                    const prevCycle = orderedCycles[currentCycleIndex - 1];
                    if (prevCycle) {
                      updateViewState((prev) => ({
                        ...prev,
                        selectedCycleId: prevCycle.id,
                      }));
                      setDrawerTarget(null);
                    }
                  }}
                  className={`relative before:content-[''] before:absolute before:-inset-1 w-9 h-9 rounded-full flex items-center justify-center transition-colors shrink-0 ${
                    canGoPrevCycle
                      ? 'text-[var(--text-primary)] active:bg-[var(--bg-subtle)]'
                      : 'text-[var(--text-tertiary)] opacity-45 cursor-not-allowed'
                  }`}
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <span className="px-2 text-[13px] font-bold text-[var(--text-primary)] tabular-nums text-center truncate max-w-[164px]">
                  {selectedCycle.name ||
                    formatCycleRangeName(
                      selectedCycle.startDate,
                      selectedCycle.endDate,
                    )}
                </span>
                <button
                  type="button"
                  aria-label="下一个周期"
                  disabled={!canGoNextCycle}
                  onClick={() => {
                    if (!canGoNextCycle) return;
                    const nextCycle = orderedCycles[currentCycleIndex + 1];
                    if (nextCycle) {
                      updateViewState((prev) => ({
                        ...prev,
                        selectedCycleId: nextCycle.id,
                      }));
                      setDrawerTarget(null);
                    }
                  }}
                  className={`relative before:content-[''] before:absolute before:-inset-1 w-9 h-9 rounded-full flex items-center justify-center transition-colors shrink-0 ${
                    canGoNextCycle
                      ? 'text-[var(--text-primary)] active:bg-[var(--bg-subtle)]'
                      : 'text-[var(--text-tertiary)] opacity-45 cursor-not-allowed'
                  }`}
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            ) : (
              <span className="text-[14px] font-bold text-[var(--text-secondary)] tracking-tight">
                暂无周期
              </span>
            )
          ) : effectiveDimension === 'day' ? (
            <div className="bg-[var(--bg-surface)] border border-[var(--border-hairline)] shadow-[var(--surface-shadow)] rounded-full p-1 inline-flex items-center gap-0.5 max-w-full">
              <button
                type="button"
                aria-label="前一天"
                onClick={() => {
                  updateViewState((prev) => ({
                    ...prev,
                    selectedDate: addDays(prev.selectedDate, -1),
                  }));
                  setDrawerTarget(null);
                }}
                className="relative before:content-[''] before:absolute before:-inset-1 w-9 h-9 rounded-full flex items-center justify-center text-[var(--text-primary)] active:bg-[var(--bg-subtle)] transition-colors shrink-0"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <span className="px-2.5 text-[13px] font-bold text-[var(--text-primary)] tabular-nums min-w-[74px] text-center truncate">
                {formatDaySwitcherLabel(selectedDate, today)}
              </span>
              <button
                type="button"
                aria-label="后一天"
                disabled={!canGoNextDay}
                onClick={() => {
                  if (!canGoNextDay) return;
                  updateViewState((prev) => ({
                    ...prev,
                    selectedDate: addDays(prev.selectedDate, 1),
                  }));
                  setDrawerTarget(null);
                }}
                className={`relative before:content-[''] before:absolute before:-inset-1 w-9 h-9 rounded-full flex items-center justify-center transition-colors shrink-0 ${
                  canGoNextDay
                    ? 'text-[var(--text-primary)] active:bg-[var(--bg-subtle)]'
                    : 'text-[var(--text-tertiary)] opacity-45 cursor-not-allowed'
                }`}
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          ) : effectiveDimension === 'week' ? (
            <div className="bg-[var(--bg-surface)] border border-[var(--border-hairline)] shadow-[var(--surface-shadow)] rounded-full p-1 inline-flex items-center gap-0.5 max-w-full">
              <button
                type="button"
                aria-label="上一周"
                onClick={() => {
                  updateViewState((prev) => ({
                    ...prev,
                    selectedWeekStart: addDays(prev.selectedWeekStart, -7),
                  }));
                  setDrawerTarget(null);
                }}
                className="relative before:content-[''] before:absolute before:-inset-1 w-9 h-9 rounded-full flex items-center justify-center text-[var(--text-primary)] active:bg-[var(--bg-subtle)] transition-colors shrink-0"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <span className="px-2 text-[13px] font-bold text-[var(--text-primary)] tabular-nums min-w-[96px] text-center truncate">
                {formatWeekSwitcherLabel(selectedWeekStart, selectedWeekEnd)}
              </span>
              <button
                type="button"
                aria-label="下一周"
                disabled={!canGoNextWeek}
                onClick={() => {
                  if (!canGoNextWeek) return;
                  updateViewState((prev) => ({
                    ...prev,
                    selectedWeekStart: addDays(prev.selectedWeekStart, 7),
                  }));
                  setDrawerTarget(null);
                }}
                className={`relative before:content-[''] before:absolute before:-inset-1 w-9 h-9 rounded-full flex items-center justify-center transition-colors shrink-0 ${
                  canGoNextWeek
                    ? 'text-[var(--text-primary)] active:bg-[var(--bg-subtle)]'
                    : 'text-[var(--text-tertiary)] opacity-45 cursor-not-allowed'
                }`}
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          ) : effectiveDimension === 'month' ? (
            <div className="bg-[var(--bg-surface)] border border-[var(--border-hairline)] shadow-[var(--surface-shadow)] rounded-full p-1 inline-flex items-center gap-0.5 max-w-full">
              <button
                type="button"
                aria-label="上个月"
                onClick={() => {
                  updateViewState((prev) => ({
                    ...prev,
                    selectedYearMonth: addMonths(prev.selectedYearMonth, -1),
                  }));
                  setDrawerTarget(null);
                }}
                className="relative before:content-[''] before:absolute before:-inset-1 w-9 h-9 rounded-full flex items-center justify-center text-[var(--text-primary)] active:bg-[var(--bg-subtle)] transition-colors shrink-0"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <span className="px-2 text-[13px] font-bold text-[var(--text-primary)] tabular-nums min-w-[78px] text-center truncate">
                {formatYearMonthLabel(selectedYearMonth)}
              </span>
              <button
                type="button"
                aria-label="下个月"
                disabled={!canGoNextMonth}
                onClick={() => {
                  if (!canGoNextMonth) return;
                  updateViewState((prev) => ({
                    ...prev,
                    selectedYearMonth: addMonths(prev.selectedYearMonth, 1),
                  }));
                  setDrawerTarget(null);
                }}
                className={`relative before:content-[''] before:absolute before:-inset-1 w-9 h-9 rounded-full flex items-center justify-center transition-colors shrink-0 ${
                  canGoNextMonth
                    ? 'text-[var(--text-primary)] active:bg-[var(--bg-subtle)]'
                    : 'text-[var(--text-tertiary)] opacity-45 cursor-not-allowed'
                }`}
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          ) : effectiveDimension === 'year' ? (
            <div className="bg-[var(--bg-surface)] border border-[var(--border-hairline)] shadow-[var(--surface-shadow)] rounded-full p-1 inline-flex items-center gap-0.5 max-w-full">
              <button
                type="button"
                aria-label="上一年"
                onClick={() => {
                  updateViewState((prev) => ({
                    ...prev,
                    selectedYear: prev.selectedYear - 1,
                  }));
                  setDrawerTarget(null);
                }}
                className="relative before:content-[''] before:absolute before:-inset-1 w-9 h-9 rounded-full flex items-center justify-center text-[var(--text-primary)] active:bg-[var(--bg-subtle)] transition-colors shrink-0"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <span className="px-3 text-[13px] font-bold text-[var(--text-primary)] tabular-nums min-w-[66px] text-center truncate">
                {formatYearSwitcherLabel(selectedYear)}
              </span>
              <button
                type="button"
                aria-label="下一年"
                disabled={!canGoNextYear}
                onClick={() => {
                  if (!canGoNextYear) return;
                  updateViewState((prev) => ({
                    ...prev,
                    selectedYear: prev.selectedYear + 1,
                  }));
                  setDrawerTarget(null);
                }}
                className={`relative before:content-[''] before:absolute before:-inset-1 w-9 h-9 rounded-full flex items-center justify-center transition-colors shrink-0 ${
                  canGoNextYear
                    ? 'text-[var(--text-primary)] active:bg-[var(--bg-subtle)]'
                    : 'text-[var(--text-tertiary)] opacity-45 cursor-not-allowed'
                }`}
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setCustomModalOpen(true)}
              aria-label="修改自定义日期区间"
              className="bg-[var(--bg-surface)] border border-[var(--border-hairline)] shadow-[var(--surface-shadow)] active:scale-[0.98] rounded-full px-4 h-9 inline-flex items-center justify-center max-w-full transition-all"
            >
              <span className="text-[13px] font-bold text-[var(--text-primary)] tabular-nums truncate max-w-[200px]">
                {formatCustomRangeLabel(customStartDate, customEndDate, today)}
              </span>
            </button>
          )}
        </div>

        {/* Global Search Button */}
        <button
          type="button"
          aria-label="搜索历史账单"
          onClick={() => setSearchOpen(true)}
          className="relative before:content-[''] before:absolute before:-inset-0.5 w-10 h-10 rounded-full bg-[var(--bg-surface)] border border-[var(--border-hairline)] shadow-[var(--surface-shadow)] text-[var(--text-primary)] flex items-center justify-center active:scale-95 transition-transform shrink-0"
        >
          <Search className="w-[18px] h-[18px]" strokeWidth={2} />
        </button>
      </header>

      {showNoCycleEmptyState ? (
        <section className="surface-card p-6 text-center text-[14px] text-[var(--text-secondary)]">
          创建周期并记账后，这里将展示收支总览与分类占比。
        </section>
      ) : (
        <>
          {/* Overview Summary Card — Fixed 2x2 Four-Grid Across All Modes & Dimensions */}
          <section className="surface-card-lg p-5">
            <div className="flex items-center justify-between mb-3.5">
              <h2 className="text-[16px] font-bold text-[var(--text-primary)]">收支总览</h2>
              <span className="text-[13.5px] font-medium text-[var(--text-secondary)] tabular-nums">
                共 {scopedTxs.length} 笔
              </span>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div className="rounded-[14px] bg-[var(--bg-subtle)] px-3.5 py-3">
                <div className="text-[13.5px] font-medium text-[var(--text-secondary)]">
                  初始预算
                </div>
                {isBudgetCycleView && effectiveCycleBudget > 0 ? (
                  <div className="font-num text-[19px] font-medium text-[var(--text-primary)] tracking-[-0.015em] mt-1 tabular-nums">
                    ¥{formatAmount(effectiveCycleBudget)}
                  </div>
                ) : (
                  <div
                    className="font-num text-[19px] font-normal text-[var(--text-tertiary)] mt-1 tabular-nums"
                    aria-label="当前维度不适用预算"
                  >
                    —
                  </div>
                )}
              </div>

              <div className="rounded-[14px] bg-[var(--bg-subtle)] px-3.5 py-3">
                <div className="text-[13.5px] font-medium text-[var(--text-secondary)]">
                  累计收入
                </div>
                <div className="font-num text-[19px] font-medium text-[var(--text-primary)] tracking-[-0.015em] mt-1 tabular-nums">
                  +¥{formatAmount(totalIncome)}
                </div>
              </div>

              <div className="rounded-[14px] bg-[var(--bg-subtle)] px-3.5 py-3">
                <div className="text-[13.5px] font-medium text-[var(--text-secondary)]">
                  累计支出
                </div>
                <div className="font-num text-[19px] font-medium text-[var(--text-primary)] tracking-[-0.015em] mt-1 tabular-nums">
                  ¥{formatAmount(totalExpense)}
                </div>
              </div>

              <div className="rounded-[14px] bg-[var(--bg-subtle)] px-3.5 py-3">
                <div className="text-[13.5px] font-medium text-[var(--text-secondary)]">
                  当前结余
                </div>
                <div className="font-num text-[19px] font-medium text-[var(--text-primary)] tracking-[-0.015em] mt-1 tabular-nums">
                  {finalBalance < 0 ? '-¥' : '¥'}
                  {formatAmount(Math.abs(finalBalance))}
                </div>
              </div>
            </div>
          </section>

          {/* Category Distribution Card — monochrome donut chart + pill list + drill-down */}
          <CategoryDistributionCard
            transactions={scopedTxs}
            categories={categories}
            resolvedTheme={resolvedTheme}
            scopeKey={distributionScopeKey}
            emptyPeriodPrefix={DIMENSION_EMPTY_PREFIX[effectiveDimension]}
            onSelectCategory={handleSelectCategory}
          />

          {/* Expense Bar Chart — daily or monthly aggregation with floating bubble drill-down */}
          <DailyExpenseChart
            startDate={chartStartDate}
            endDate={chartEndDate}
            transactions={scopedTxs}
            granularity={effectiveDimension === 'year' ? 'month' : 'auto'}
            onSelectDayDetail={handleSelectDayDetail}
            onSelectMonthDetail={handleSelectMonthDetail}
          />
        </>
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
        displayMode={drawerView.displayMode}
        referenceYear={currentYear}
        transactions={drawerView.transactions}
        categories={categories}
        emptyText={drawerView.emptyText}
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
