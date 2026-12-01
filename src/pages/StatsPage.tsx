import { useEffect, useMemo, useState } from 'react';
import { ChevronDown, ChevronLeft, ChevronRight, X } from 'lucide-react';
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
import { DailyExpenseChart } from '../components/DailyExpenseChart';
import { CategoryIcon } from '../utils/icons';

interface StatsPageProps {
  mode: AppMode | null;
  today: string;
  cycles: BudgetCycle[];
  activeCycleId: string | null;
  categories: Category[];
  transactions: Transaction[];
}

export function StatsPage({
  mode,
  today,
  cycles,
  activeCycleId,
  categories,
  transactions,
}: StatsPageProps) {
  const isSimpleMode = mode === 'simple';
  const currentYearMonth = getYearMonth(today);

  const [selectedCycleId, setSelectedCycleId] = useState<string | null>(
    activeCycleId,
  );
  const [selectedYearMonth, setSelectedYearMonth] = useState<string>(
    () => currentYearMonth,
  );
  const [filterCategoryId, setFilterCategoryId] = useState<string | null>(null);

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
  const filterCategoryName = filterCategoryId
    ? (categoryMap.get(filterCategoryId)?.name ?? '未分类')
    : null;

  return (
    <main className="min-h-screen max-w-[480px] mx-auto px-4 pt-[calc(env(safe-area-inset-top)+28px)] pb-[calc(env(safe-area-inset-bottom)+84px)] space-y-4">
      {/* Header + Cycle or Natural Month Switcher */}
      <header className="flex items-center justify-between gap-2 px-1">
        <div>
          <h1 className="text-[24px] font-extrabold tracking-tight text-white leading-tight">
            {isSimpleMode ? '月度统计' : '周期统计'}
          </h1>
          <p className="text-[12.5px] font-semibold text-white/60 mt-0.5 tabular-nums">
            {isSimpleMode
              ? `${selectedYearMonth}-01 ~ ${selectedYearMonth}-${monthEndDay}`
              : selectedCycle
                ? `${selectedCycle.startDate} ~ ${selectedCycle.endDate}`
                : '暂无周期数据'}
          </p>
        </div>

        {isSimpleMode ? (
          <div className="bg-white/[0.10] backdrop-blur-xl border border-white/[0.16] rounded-full p-1 inline-flex items-center gap-0.5 shadow-sm shrink-0">
            <button
              type="button"
              aria-label="上个月"
              onClick={() => {
                setSelectedYearMonth((prev) => addMonths(prev, -1));
                setFilterCategoryId(null);
              }}
              className="w-7 h-7 rounded-full flex items-center justify-center text-white active:bg-white/[0.14] transition-colors"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <span className="px-1.5 text-[12px] font-bold text-white tabular-nums min-w-[74px] text-center">
              {formatYearMonthLabel(selectedYearMonth)}
            </span>
            <button
              type="button"
              aria-label="下个月"
              disabled={!canGoNextMonth}
              onClick={() => {
                if (!canGoNextMonth) return;
                setSelectedYearMonth((prev) => addMonths(prev, 1));
                setFilterCategoryId(null);
              }}
              className={`w-7 h-7 rounded-full flex items-center justify-center transition-colors ${
                canGoNextMonth
                  ? 'text-white active:bg-white/[0.14]'
                  : 'text-white/25 cursor-not-allowed'
              }`}
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        ) : (
          cycles.length > 0 && (
            <div className="relative">
              <select
                aria-label="切换周期"
                value={selectedCycleId ?? ''}
                onChange={(e) => {
                  setSelectedCycleId(e.target.value);
                  setFilterCategoryId(null);
                }}
                className="appearance-none bg-white/[0.10] backdrop-blur-xl border border-white/[0.16] rounded-full pl-3.5 pr-8 py-2 text-[12px] font-bold text-white shadow-sm focus:outline-none max-w-[165px] truncate [color-scheme:dark]"
              >
                {cycles.map((c) => (
                  <option
                    key={c.id}
                    value={c.id}
                    className="bg-[#121524] text-white"
                  >
                    {c.name || formatCycleRangeName(c.startDate, c.endDate)}
                    {c.id === activeCycleId ? ' (当前)' : ''}
                  </option>
                ))}
              </select>
              <ChevronDown className="w-3.5 h-3.5 text-white/65 pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2" />
            </div>
          )
        )}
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

          {/* Category Breakdown */}
          <section className="bg-white/[0.06] backdrop-blur-xl border border-white/[0.09] shadow-[inset_0_1px_0_rgba(255,255,255,0.08)] rounded-[24px] p-5">
            <div className="flex items-center justify-between mb-3.5">
              <h2 className="text-[15px] font-bold text-white">支出分类占比</h2>
              {filterCategoryId && (
                <button
                  type="button"
                  onClick={() => setFilterCategoryId(null)}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-white text-[var(--theme-ink)] text-[11px] font-bold shadow-sm active:scale-95 transition-transform"
                >
                  <span>清除筛选</span>
                  <X className="w-3 h-3" />
                </button>
              )}
            </div>

            {categoryBreakdown.length === 0 ? (
              <p className="text-[13px] text-white/55 text-center py-4">
                {isSimpleMode ? '本月暂无支出记录' : '本周期暂无支出记录'}
              </p>
            ) : (
              <div className="space-y-3">
                {categoryBreakdown.map((item) => {
                  const isSelected = filterCategoryId === item.categoryId;
                  return (
                    <button
                      key={item.categoryId}
                      type="button"
                      onClick={() =>
                        setFilterCategoryId((prev) =>
                          prev === item.categoryId ? null : item.categoryId,
                        )
                      }
                      className={`w-full text-left p-2.5 rounded-2xl transition-all ${
                        isSelected
                          ? 'bg-white/[0.14] ring-1 ring-white/30 shadow-sm'
                          : 'bg-white/[0.05] hover:bg-white/[0.09]'
                      }`}
                    >
                      <div className="flex items-center justify-between text-[13px] mb-1.5">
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
                          <span className="text-[11px] text-white/50">
                            {item.count} 笔
                          </span>
                        </div>
                        <div className="tabular-nums shrink-0">
                          <span className="font-bold text-white">
                            ¥{formatAmount(item.amount)}
                          </span>
                          <span className="text-[11px] text-white/55 ml-1.5">
                            {item.percent.toFixed(1)}%
                          </span>
                        </div>
                      </div>

                      <div className="h-1.5 w-full rounded-full bg-white/10 overflow-hidden">
                        <div
                          className="h-full rounded-full bg-gradient-to-r from-white/75 to-white transition-all duration-300"
                          style={{ width: `${Math.max(4, item.percent)}%` }}
                        />
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </section>

          {/* Daily Expense Bar Chart */}
          <DailyExpenseChart
            startDate={chartStartDate}
            endDate={chartEndDate}
            transactions={scopedTxs}
            filterCategoryId={filterCategoryId}
            filterCategoryName={filterCategoryName}
            onClearFilter={() => setFilterCategoryId(null)}
          />
        </>
      )}
    </main>
  );
}
