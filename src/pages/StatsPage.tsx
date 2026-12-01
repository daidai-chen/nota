import { useCallback, useEffect, useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight, Search } from 'lucide-react';
import type {
  AppMode,
  BudgetCycle,
  Category,
  Transaction,
} from '../types/ledger';
import {
  addMonths,
  formatAmount,
  formatCycleRangeName,
  formatSmartAmount,
  formatYearMonthLabel,
  getCycleTotalExpense,
  getCycleTotalIncome,
  getCycleTransactions,
  getDaysInMonth,
  getMonthSummary,
  getMonthTransactions,
  getTotalRemainingBudget,
  getYearMonth,
  roundMoney,
} from '../core/budget';
import { formatDayHeadingWithWeekday } from '../core/search';
import { DailyExpenseChart } from '../components/DailyExpenseChart';
import { TransactionDrawer } from '../components/TransactionDrawer';
import { GlobalSearchDrawer } from '../components/GlobalSearchDrawer';
import { CategoryIcon } from '../utils/icons';

interface StatsPageProps {
  mode: AppMode | null;
  today: string;
  cycles: BudgetCycle[];
  activeCycleId: string | null;
  categories: Category[];
  transactions: Transaction[];
  onEditTransaction: (tx: Transaction) => void;
}

type DrillDownTarget =
  | { type: 'category'; categoryId: string }
  | { type: 'day'; date: string }
  | null;

export function StatsPage({
  mode,
  today,
  cycles,
  activeCycleId,
  categories,
  transactions,
  onEditTransaction,
}: StatsPageProps) {
  const isSimpleMode = mode === 'simple';
  const currentYearMonth = getYearMonth(today);

  const [selectedCycleId, setSelectedCycleId] = useState<string | null>(
    activeCycleId,
  );
  const [selectedYearMonth, setSelectedYearMonth] = useState<string>(
    () => currentYearMonth,
  );
  const [drawerTarget, setDrawerTarget] = useState<DrillDownTarget>(null);
  const [searchOpen, setSearchOpen] = useState(false);

  // Order cycles chronologically (oldest -> newest) so '<' moves back and '>' moves forward
  const orderedCycles = useMemo(() => {
    return [...cycles].sort((a, b) => {
      if (a.startDate !== b.startDate) {
        return a.startDate < b.startDate ? -1 : 1;
      }
      if (a.endDate !== b.endDate) {
        return a.endDate < b.endDate ? -1 : 1;
      }
      return a.createdAt - b.createdAt;
    });
  }, [cycles]);

  useEffect(() => {
    if (!selectedCycleId || !cycles.some((c) => c.id === selectedCycleId)) {
      setSelectedCycleId(activeCycleId ?? cycles[0]?.id ?? null);
    }
  }, [activeCycleId, cycles, selectedCycleId]);

  useEffect(() => {
    if (selectedYearMonth > currentYearMonth) {
      setSelectedYearMonth(currentYearMonth);
    }
  }, [currentYearMonth, selectedYearMonth]);

  const selectedCycle = useMemo(
    () => cycles.find((c) => c.id === selectedCycleId) ?? null,
    [cycles, selectedCycleId],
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

  const categoryMap = useMemo(
    () => new Map(categories.map((c) => [c.id, c])),
    [categories],
  );

  const scopedTxs = useMemo(() => {
    if (isSimpleMode) {
      return getMonthTransactions(transactions, selectedYearMonth);
    }
    if (!selectedCycle) return [];
    return getCycleTransactions(selectedCycle, transactions);
  }, [isSimpleMode, selectedCycle, selectedYearMonth, transactions]);

  const monthSummary = useMemo(
    () =>
      isSimpleMode
        ? getMonthSummary(transactions, selectedYearMonth, today)
        : null,
    [isSimpleMode, transactions, selectedYearMonth, today],
  );

  const totalIncome = isSimpleMode
    ? (monthSummary?.monthIncome ?? 0)
    : selectedCycle
      ? getCycleTotalIncome(selectedCycle, transactions)
      : 0;
  const totalExpense = isSimpleMode
    ? (monthSummary?.monthExpense ?? 0)
    : selectedCycle
      ? getCycleTotalExpense(selectedCycle, transactions)
      : 0;
  const finalBalance = isSimpleMode
    ? (monthSummary?.monthNet ?? 0)
    : selectedCycle
      ? getTotalRemainingBudget(selectedCycle, transactions)
      : 0;

  // Expense ranking by category
  const categoryBreakdown = useMemo(() => {
    const map = new Map<string, { amount: number; count: number }>();
    for (const tx of scopedTxs) {
      if (tx.type !== 'expense') continue;
      const cur = map.get(tx.categoryId) ?? { amount: 0, count: 0 };
      map.set(tx.categoryId, {
        amount: roundMoney(cur.amount + tx.amount),
        count: cur.count + 1,
      });
    }
    return Array.from(map.entries())
      .map(([catId, info]) => ({
        categoryId: catId,
        category: categoryMap.get(catId),
        amount: info.amount,
        count: info.count,
        percent:
          totalExpense > 0
            ? Math.round((info.amount / totalExpense) * 1000) / 10
            : 0,
      }))
      .sort((a, b) => b.amount - a.amount);
  }, [scopedTxs, categoryMap, totalExpense]);

  const canGoNextMonth = selectedYearMonth < currentYearMonth;
  const monthEndDay = String(getDaysInMonth(selectedYearMonth)).padStart(2, '0');
  const chartStartDate = isSimpleMode
    ? `${selectedYearMonth}-01`
    : (selectedCycle?.startDate ?? '');
  const chartEndDate = isSimpleMode
    ? `${selectedYearMonth}-${monthEndDay}`
    : (selectedCycle?.endDate ?? '');

  const activeScopeLabel = isSimpleMode
    ? formatYearMonthLabel(selectedYearMonth)
    : selectedCycle
      ? selectedCycle.name ||
        formatCycleRangeName(selectedCycle.startDate, selectedCycle.endDate)
      : '';

  const handleCloseDrawer = useCallback(() => {
    setDrawerTarget(null);
  }, []);

  const handleSelectDayDetail = useCallback((date: string) => {
    setDrawerTarget({ type: 'day', date });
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
        (tx) => tx.type === 'expense' && tx.categoryId === drawerTarget.categoryId,
      );
      const total = roundMoney(list.reduce((sum, tx) => sum + tx.amount, 0));
      return {
        open: true,
        title: cat?.name ?? '未分类',
        subtitle: `${activeScopeLabel} · 共 ${list.length} 笔 · 合计 ¥${formatSmartAmount(total)}`,
        iconName: cat?.icon ?? 'Tag',
        displayMode: 'category' as const,
        transactions: list,
        emptyText: '该分类暂无支出明细',
      };
    }

    const dayList = scopedTxs.filter((tx) => tx.date === drawerTarget.date);
    let dayExpenseRaw = 0;
    let dayIncomeRaw = 0;
    for (const tx of dayList) {
      if (tx.type === 'expense') dayExpenseRaw += tx.amount;
      else dayIncomeRaw += tx.amount;
    }
    const dayExpense = roundMoney(dayExpenseRaw);
    const dayIncome = roundMoney(dayIncomeRaw);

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

  return (
    <main className="min-h-screen max-w-[480px] mx-auto px-4 pt-[calc(env(safe-area-inset-top)+28px)] pb-[calc(env(safe-area-inset-bottom)+84px)] space-y-4">
      {/* Minimalist Top Bar: Spacer + Centered Period/Month Switcher + Search Button */}
      <header className="flex items-center justify-between gap-2 px-1">
        <div className="w-10 h-10 shrink-0" aria-hidden="true" />

        {/* Centered Compact Period / Month Switcher */}
        <div className="min-w-0 flex-1 flex justify-center">
          {isSimpleMode ? (
            <div className="bg-white/[0.10] backdrop-blur-xl border border-white/[0.16] rounded-full p-1 inline-flex items-center gap-0.5 shadow-sm max-w-full">
              <button
                type="button"
                aria-label="上个月"
                onClick={() => {
                  setSelectedYearMonth((prev) => addMonths(prev, -1));
                  setDrawerTarget(null);
                }}
                className="w-7 h-7 rounded-full flex items-center justify-center text-white active:bg-white/[0.14] transition-colors shrink-0"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <span className="px-2 text-[13px] font-bold text-white tabular-nums min-w-[78px] text-center truncate">
                {formatYearMonthLabel(selectedYearMonth)}
              </span>
              <button
                type="button"
                aria-label="下个月"
                disabled={!canGoNextMonth}
                onClick={() => {
                  if (!canGoNextMonth) return;
                  setSelectedYearMonth((prev) => addMonths(prev, 1));
                  setDrawerTarget(null);
                }}
                className={`w-7 h-7 rounded-full flex items-center justify-center transition-colors shrink-0 ${
                  canGoNextMonth
                    ? 'text-white active:bg-white/[0.14]'
                    : 'text-white/25 cursor-not-allowed'
                }`}
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          ) : orderedCycles.length > 0 && selectedCycle ? (
            <div className="bg-white/[0.10] backdrop-blur-xl border border-white/[0.16] rounded-full p-1 inline-flex items-center gap-0.5 shadow-sm max-w-full">
              <button
                type="button"
                aria-label="上一个周期"
                disabled={!canGoPrevCycle}
                onClick={() => {
                  if (!canGoPrevCycle) return;
                  const prevCycle = orderedCycles[currentCycleIndex - 1];
                  if (prevCycle) {
                    setSelectedCycleId(prevCycle.id);
                    setDrawerTarget(null);
                  }
                }}
                className={`w-7 h-7 rounded-full flex items-center justify-center transition-colors shrink-0 ${
                  canGoPrevCycle
                    ? 'text-white active:bg-white/[0.14]'
                    : 'text-white/25 cursor-not-allowed'
                }`}
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <span className="px-2 text-[13px] font-bold text-white tabular-nums text-center truncate max-w-[164px]">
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
                    setSelectedCycleId(nextCycle.id);
                    setDrawerTarget(null);
                  }
                }}
                className={`w-7 h-7 rounded-full flex items-center justify-center transition-colors shrink-0 ${
                  canGoNextCycle
                    ? 'text-white active:bg-white/[0.14]'
                    : 'text-white/25 cursor-not-allowed'
                }`}
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          ) : (
            <span className="text-[14px] font-bold text-white/75 tracking-tight">
              暂无周期
            </span>
          )}
        </div>

        {/* Smoked Glass Global Search Button */}
        <button
          type="button"
          aria-label="搜索历史账单"
          onClick={() => setSearchOpen(true)}
          className="w-10 h-10 rounded-full bg-white/[0.14] backdrop-blur-xl border border-white/[0.22] text-white flex items-center justify-center active:scale-95 transition-transform shrink-0 shadow-[0_6px_20px_rgba(0,0,0,0.18)]"
        >
          <Search className="w-[18px] h-[18px]" strokeWidth={2.2} />
        </button>
      </header>

      {!isSimpleMode && !selectedCycle ? (
        <section className="glass-card p-6 text-center text-[13px] text-white/55">
          创建周期并记账后，这里将展示收支总览与分类占比。
        </section>
      ) : (
        <>
          {/* Overview Summary Card (Elevated Smoked Glass) */}
          <section className="glass-card-elevated p-5">
            <div className="flex items-center justify-between mb-3.5">
              <h2 className="text-[15px] font-bold text-white">收支总览</h2>
              <span className="text-[12px] font-medium text-white/60 tabular-nums">
                共 {scopedTxs.length} 笔
              </span>
            </div>

            {isSimpleMode ? (
              <div className="grid grid-cols-3 gap-2">
                <div className="rounded-2xl bg-black/[0.16] border border-white/[0.10] px-3 py-3">
                  <div className="text-[12px] font-medium text-white/60">
                    本月支出
                  </div>
                  <div className="text-[16px] font-bold text-white mt-1 tabular-nums leading-tight">
                    ¥{formatAmount(totalExpense)}
                  </div>
                </div>

                <div className="rounded-2xl bg-black/[0.16] border border-white/[0.10] px-3 py-3">
                  <div className="text-[12px] font-medium text-white/60">
                    本月收入
                  </div>
                  <div className="text-[16px] font-bold text-[#86EFAC] mt-1 tabular-nums leading-tight">
                    +¥{formatAmount(totalIncome)}
                  </div>
                </div>

                <div className="rounded-2xl bg-black/[0.16] border border-white/[0.10] px-3 py-3">
                  <div className="text-[12px] font-medium text-white/60">
                    本月结余
                  </div>
                  <div
                    className={`text-[16px] font-bold mt-1 tabular-nums leading-tight ${
                      finalBalance < 0 ? 'text-[#FDA4AF]' : 'text-white'
                    }`}
                  >
                    {finalBalance < 0 ? '-¥' : '¥'}
                    {formatAmount(Math.abs(finalBalance))}
                  </div>
                </div>
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-2.5">
                <div className="rounded-2xl bg-black/[0.16] border border-white/[0.10] px-3.5 py-3">
                  <div className="text-[12px] font-medium text-white/60">
                    初始预算
                  </div>
                  <div className="text-[18px] font-bold text-white mt-1 tabular-nums">
                    ¥{formatAmount(selectedCycle?.initialBudget ?? 0)}
                  </div>
                </div>

                <div className="rounded-2xl bg-black/[0.16] border border-white/[0.10] px-3.5 py-3">
                  <div className="text-[12px] font-medium text-white/60">
                    累计收入
                  </div>
                  <div className="text-[18px] font-bold text-[#86EFAC] mt-1 tabular-nums">
                    +¥{formatAmount(totalIncome)}
                  </div>
                </div>

                <div className="rounded-2xl bg-black/[0.16] border border-white/[0.10] px-3.5 py-3">
                  <div className="text-[12px] font-medium text-white/60">
                    累计支出
                  </div>
                  <div className="text-[18px] font-bold text-white mt-1 tabular-nums">
                    ¥{formatAmount(totalExpense)}
                  </div>
                </div>

                <div className="rounded-2xl bg-black/[0.16] border border-white/[0.10] px-3.5 py-3">
                  <div className="text-[12px] font-medium text-white/60">
                    当前结余
                  </div>
                  <div
                    className={`text-[18px] font-bold mt-1 tabular-nums ${
                      finalBalance < 0 ? 'text-[#FDA4AF]' : 'text-white'
                    }`}
                  >
                    {finalBalance < 0 ? '-¥' : '¥'}
                    {formatAmount(Math.abs(finalBalance))}
                  </div>
                </div>
              </div>
            )}
          </section>

          {/* Category Breakdown — tap row to drill down into bottom TransactionDrawer */}
          <section className="bg-white/[0.06] backdrop-blur-xl border border-white/[0.09] shadow-[inset_0_1px_0_rgba(255,255,255,0.08)] rounded-[24px] p-5">
            <div className="flex items-center justify-between mb-3.5">
              <h2 className="text-[15px] font-bold text-white">支出分类占比</h2>
            </div>

            {categoryBreakdown.length === 0 ? (
              <p className="text-[13px] text-white/55 text-center py-4">
                {isSimpleMode ? '本月暂无支出记录' : '本周期暂无支出记录'}
              </p>
            ) : (
              <div className="space-y-3">
                {categoryBreakdown.map((item) => (
                  <button
                    key={item.categoryId}
                    type="button"
                    onClick={() =>
                      setDrawerTarget({
                        type: 'category',
                        categoryId: item.categoryId,
                      })
                    }
                    className="w-full text-left p-2.5 rounded-2xl bg-white/[0.05] hover:bg-white/[0.09] active:bg-white/[0.12] active:scale-[0.99] transition-all"
                  >
                    <div className="flex items-center justify-between gap-2 text-[13px] mb-1.5">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="w-7 h-7 rounded-xl bg-white/[0.10] border border-white/[0.08] flex items-center justify-center text-white shrink-0">
                          <CategoryIcon
                            name={item.category?.icon ?? 'Tag'}
                            className="w-3.5 h-3.5"
                          />
                        </span>
                        <span className="font-semibold text-white truncate">
                          {item.category?.name ?? '未分类'}
                        </span>
                        <span className="text-[11px] text-white/50 shrink-0 tabular-nums">
                          {item.count} 笔
                        </span>
                      </div>
                      <div className="flex items-center gap-1 tabular-nums shrink-0">
                        <span className="font-bold text-white">
                          ¥{formatAmount(item.amount)}
                        </span>
                        <span className="text-[11px] text-white/55 ml-0.5">
                          {item.percent.toFixed(1)}%
                        </span>
                        <ChevronRight
                          className="w-4 h-4 text-white/40 shrink-0"
                          aria-hidden="true"
                        />
                      </div>
                    </div>

                    <div className="h-1.5 w-full rounded-full bg-white/10 overflow-hidden">
                      <div
                        className="h-full rounded-full bg-gradient-to-r from-white/75 to-white transition-all duration-300"
                        style={{ width: `${Math.max(4, item.percent)}%` }}
                      />
                    </div>
                  </button>
                ))}
              </div>
            )}
          </section>

          {/* Daily Expense Bar Chart — tap selected day's floating bubble for single-day drill-down */}
          <DailyExpenseChart
            startDate={chartStartDate}
            endDate={chartEndDate}
            transactions={scopedTxs}
            onSelectDayDetail={handleSelectDayDetail}
          />
        </>
      )}

      {/* Unified Dark Smoked Glass Drill-down Drawer */}
      <TransactionDrawer
        open={drawerView.open}
        title={drawerView.title}
        subtitle={drawerView.subtitle}
        iconName={drawerView.iconName}
        displayMode={drawerView.displayMode}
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
