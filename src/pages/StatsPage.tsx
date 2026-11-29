import { useEffect, useMemo, useState } from 'react';
import { ChevronDown, X } from 'lucide-react';
import type { BudgetCycle, Category, Transaction } from '../types/ledger';
import {
  formatAmount,
  formatCycleRangeName,
  formatSmartAmount,
  getCycleTotalExpense,
  getCycleTotalIncome,
  getCycleTransactions,
  getTotalRemainingBudget,
  parseDateString,
  roundMoney,
} from '../core/budget';
import { CategoryIcon } from '../utils/icons';

interface StatsPageProps {
  today: string;
  cycles: BudgetCycle[];
  activeCycleId: string | null;
  categories: Category[];
  transactions: Transaction[];
  onEditTransaction: (tx: Transaction) => void;
}

function formatDateHeading(dateStr: string, today: string): string {
  const { month, day } = parseDateString(dateStr);
  const label = `${month}月${day}日`;
  return dateStr === today ? `${label} · 今天` : label;
}

function formatTime(timestamp: number): string {
  const dt = new Date(timestamp);
  const hh = String(dt.getHours()).padStart(2, '0');
  const mm = String(dt.getMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
}

export function StatsPage({
  today,
  cycles,
  activeCycleId,
  categories,
  transactions,
  onEditTransaction,
}: StatsPageProps) {
  const [selectedCycleId, setSelectedCycleId] = useState<string | null>(
    activeCycleId,
  );
  const [filterCategoryId, setFilterCategoryId] = useState<string | null>(null);

  useEffect(() => {
    if (!selectedCycleId || !cycles.some((c) => c.id === selectedCycleId)) {
      setSelectedCycleId(activeCycleId ?? cycles[0]?.id ?? null);
    }
  }, [activeCycleId, cycles, selectedCycleId]);

  const selectedCycle = useMemo(
    () => cycles.find((c) => c.id === selectedCycleId) ?? null,
    [cycles, selectedCycleId],
  );

  const categoryMap = useMemo(
    () => new Map(categories.map((c) => [c.id, c])),
    [categories],
  );

  const cycleTxs = useMemo(() => {
    if (!selectedCycle) return [];
    return getCycleTransactions(selectedCycle, transactions);
  }, [selectedCycle, transactions]);

  const totalIncome = selectedCycle
    ? getCycleTotalIncome(selectedCycle, transactions)
    : 0;
  const totalExpense = selectedCycle
    ? getCycleTotalExpense(selectedCycle, transactions)
    : 0;
  const finalBalance = selectedCycle
    ? getTotalRemainingBudget(selectedCycle, transactions)
    : 0;

  // Expense ranking by category
  const categoryBreakdown = useMemo(() => {
    const map = new Map<string, { amount: number; count: number }>();
    for (const tx of cycleTxs) {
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
          totalExpense > 0 ? Math.round((info.amount / totalExpense) * 1000) / 10 : 0,
      }))
      .sort((a, b) => b.amount - a.amount);
  }, [cycleTxs, categoryMap, totalExpense]);

  // Filtered & date-grouped transactions
  const groupedTransactions = useMemo(() => {
    const filtered = filterCategoryId
      ? cycleTxs.filter((tx) => tx.categoryId === filterCategoryId)
      : cycleTxs;

    const groups = new Map<string, Transaction[]>();
    for (const tx of filtered) {
      const list = groups.get(tx.date) ?? [];
      list.push(tx);
      groups.set(tx.date, list);
    }

    return Array.from(groups.entries())
      .sort(([dateA], [dateB]) => (dateA < dateB ? 1 : -1))
      .map(([date, list]) => {
        const sorted = [...list].sort((a, b) => b.createdAt - a.createdAt);
        const dayExpense = roundMoney(
          sorted
            .filter((t) => t.type === 'expense')
            .reduce((s, t) => s + t.amount, 0),
        );
        const dayIncome = roundMoney(
          sorted
            .filter((t) => t.type === 'income')
            .reduce((s, t) => s + t.amount, 0),
        );
        return { date, list: sorted, dayExpense, dayIncome };
      });
  }, [cycleTxs, filterCategoryId]);

  return (
    <main className="min-h-screen max-w-[480px] mx-auto px-4 pt-[calc(env(safe-area-inset-top)+28px)] pb-[calc(env(safe-area-inset-bottom)+100px)] space-y-4">
      {/* Header + Cycle Switcher */}
      <header className="flex items-center justify-between gap-2 px-1">
        <div>
          <h1 className="text-[22px] font-bold tracking-tight text-[#111315] leading-tight">
            周期统计
          </h1>
          <p className="text-[12px] font-medium text-[#5C6B73] mt-0.5 tabular-nums">
            {selectedCycle
              ? `${selectedCycle.startDate} ~ ${selectedCycle.endDate}`
              : '暂无周期数据'}
          </p>
        </div>

        {cycles.length > 0 && (
          <div className="relative">
            <select
              aria-label="切换周期"
              value={selectedCycleId ?? ''}
              onChange={(e) => {
                setSelectedCycleId(e.target.value);
                setFilterCategoryId(null);
              }}
              className="appearance-none bg-white/75 border border-white/60 rounded-full pl-3.5 pr-8 py-2 text-[12px] font-semibold text-[#111315] shadow-sm focus:outline-none max-w-[165px] truncate"
            >
              {cycles.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name || formatCycleRangeName(c.startDate, c.endDate)}
                  {c.id === activeCycleId ? ' (当前)' : ''}
                </option>
              ))}
            </select>
            <ChevronDown className="w-3.5 h-3.5 text-[#5C6B73] pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2" />
          </div>
        )}
      </header>

      {!selectedCycle ? (
        <section className="glass-card p-6 text-center text-[13px] text-[#5C6B73]">
          创建周期并记账后，这里将展示收支总览与分类占比。
        </section>
      ) : (
        <>
          {/* Overview Summary Card */}
          <section className="glass-card p-5">
            <div className="flex items-center justify-between mb-3.5">
              <h2 className="text-[15px] font-semibold text-[#111315]">
                收支总览
              </h2>
              <span className="text-[12px] text-[#5C6B73] tabular-nums">
                共 {cycleTxs.length} 笔
              </span>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div className="rounded-2xl bg-white/55 px-3.5 py-3">
                <div className="text-[12px] text-[#5C6B73]">初始预算</div>
                <div className="text-[18px] font-bold text-[#111315] mt-1 tabular-nums">
                  ¥{formatAmount(selectedCycle.initialBudget)}
                </div>
              </div>

              <div className="rounded-2xl bg-white/55 px-3.5 py-3">
                <div className="text-[12px] text-[#5C6B73]">累计收入</div>
                <div className="text-[18px] font-bold text-[#1E7E4E] mt-1 tabular-nums">
                  +¥{formatAmount(totalIncome)}
                </div>
              </div>

              <div className="rounded-2xl bg-white/55 px-3.5 py-3">
                <div className="text-[12px] text-[#5C6B73]">累计支出</div>
                <div className="text-[18px] font-bold text-[#111315] mt-1 tabular-nums">
                  ¥{formatAmount(totalExpense)}
                </div>
              </div>

              <div className="rounded-2xl bg-white/55 px-3.5 py-3">
                <div className="text-[12px] text-[#5C6B73]">当前结余</div>
                <div
                  className={`text-[18px] font-bold mt-1 tabular-nums ${
                    finalBalance < 0 ? 'text-[#C85A4A]' : 'text-[#111315]'
                  }`}
                >
                  {finalBalance < 0 ? '-¥' : '¥'}
                  {formatAmount(Math.abs(finalBalance))}
                </div>
              </div>
            </div>
          </section>

          {/* Category Breakdown */}
          <section className="glass-card p-5">
            <div className="flex items-center justify-between mb-3.5">
              <h2 className="text-[15px] font-semibold text-[#111315]">
                支出分类占比
              </h2>
              {filterCategoryId && (
                <button
                  type="button"
                  onClick={() => setFilterCategoryId(null)}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#111315] text-white text-[11px] font-medium"
                >
                  <span>清除筛选</span>
                  <X className="w-3 h-3" />
                </button>
              )}
            </div>

            {categoryBreakdown.length === 0 ? (
              <p className="text-[13px] text-[#5C6B73] text-center py-4">
                本周期暂无支出记录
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
                          ? 'bg-white/90 ring-1 ring-[#111315]/25 shadow-sm'
                          : 'bg-white/45 hover:bg-white/65'
                      }`}
                    >
                      <div className="flex items-center justify-between text-[13px] mb-1.5">
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="w-7 h-7 rounded-xl bg-white flex items-center justify-center text-[#111315] shrink-0">
                            <CategoryIcon
                              name={item.category?.icon ?? 'Tag'}
                              className="w-3.5 h-3.5"
                            />
                          </span>
                          <span className="font-medium text-[#111315] truncate">
                            {item.category?.name ?? '未分类'}
                          </span>
                          <span className="text-[11px] text-[#5C6B73]">
                            {item.count} 笔
                          </span>
                        </div>
                        <div className="tabular-nums shrink-0">
                          <span className="font-semibold text-[#111315]">
                            ¥{formatAmount(item.amount)}
                          </span>
                          <span className="text-[11px] text-[#5C6B73] ml-1.5">
                            {item.percent.toFixed(1)}%
                          </span>
                        </div>
                      </div>

                      <div className="h-1.5 w-full rounded-full bg-white/80 overflow-hidden">
                        <div
                          className="h-full rounded-full bg-[#111315] transition-all duration-300"
                          style={{ width: `${Math.max(4, item.percent)}%` }}
                        />
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </section>

          {/* All Cycle Transactions grouped by date */}
          <section className="space-y-3">
            <div className="flex items-center justify-between px-1">
              <h2 className="text-[16px] font-semibold text-[#111315]">
                {filterCategoryId
                  ? `${categoryMap.get(filterCategoryId)?.name ?? '分类'}明细`
                  : '本周期全部账单'}
              </h2>
              <span className="text-[12px] text-[#5C6B73]">点击记录可编辑</span>
            </div>

            {groupedTransactions.length === 0 ? (
              <div className="glass-item px-4 py-6 text-center text-[13px] text-[#5C6B73]">
                暂无匹配的账单记录
              </div>
            ) : (
              groupedTransactions.map((group) => (
                <div key={group.date} className="space-y-2">
                  <div className="flex items-center justify-between px-1.5 pt-1 text-[12px] text-[#5C6B73]">
                    <span className="font-medium">
                      {formatDateHeading(group.date, today)}
                    </span>
                    <span className="tabular-nums">
                      {group.dayExpense > 0 && `支 ¥${formatAmount(group.dayExpense)}`}
                      {group.dayExpense > 0 && group.dayIncome > 0 && ' · '}
                      {group.dayIncome > 0 && `收 ¥${formatAmount(group.dayIncome)}`}
                    </span>
                  </div>

                  {group.list.map((tx) => {
                    const cat = categoryMap.get(tx.categoryId);
                    const isIncome = tx.type === 'income';
                    return (
                      <button
                        key={tx.id}
                        type="button"
                        onClick={() => onEditTransaction(tx)}
                        className="w-full text-left glass-item px-3.5 py-3 flex items-center justify-between gap-3 active:scale-[0.99] transition-transform"
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <div className="w-10 h-10 rounded-2xl bg-white/85 border border-white flex items-center justify-center text-[#111315] shrink-0">
                            <CategoryIcon
                              name={cat?.icon ?? 'Tag'}
                              className="w-[18px] h-[18px]"
                            />
                          </div>
                          <div className="min-w-0">
                            <div className="text-[15px] font-medium text-[#111315] truncate">
                              {cat?.name ?? '未分类'}
                            </div>
                            <div className="text-[12px] text-[#5C6B73] truncate mt-0.5 tabular-nums">
                              {tx.note
                                ? `${tx.note} · ${formatTime(tx.createdAt)}`
                                : formatTime(tx.createdAt)}
                            </div>
                          </div>
                        </div>

                        <span
                          className={`px-3 py-1 rounded-full bg-white/85 border border-white text-[14px] font-semibold tabular-nums shrink-0 ${
                            isIncome ? 'text-[#1E7E4E]' : 'text-[#111315]'
                          }`}
                        >
                          {isIncome ? '+¥' : '-¥'}
                          {formatSmartAmount(tx.amount)}
                        </span>
                      </button>
                    );
                  })}
                </div>
              ))
            )}
          </section>
        </>
      )}
    </main>
  );
}
