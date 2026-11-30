import { useMemo } from 'react';
import { PenLine, Plus, Sparkles, Wallet } from 'lucide-react';
import type {
  AppMode,
  BudgetCycle,
  Category,
  Transaction,
} from '../types/ledger';
import {
  formatCycleRangeName,
  formatYearMonthLabel,
  getBudgetSummary,
  getCycleTransactions,
  getMonthSummary,
  getMonthTransactions,
  getRecent7DaysSpending,
  getYearMonth,
} from '../core/budget';
import { BudgetHeroCard } from '../components/BudgetHeroCard';
import { DailyTransactionList } from '../components/DailyTransactionList';

interface HomePageProps {
  mode: AppMode | null;
  today: string;
  activeCycle: BudgetCycle | null;
  categories: Category[];
  transactions: Transaction[];
  onSelectMode: (mode: AppMode) => void;
  onOpenQuickAdd: () => void;
  onEditTransaction: (tx: Transaction) => void;
  onOpenCreateCycle: () => void;
}

export function HomePage({
  mode,
  today,
  activeCycle,
  categories,
  transactions,
  onSelectMode,
  onOpenQuickAdd,
  onEditTransaction,
  onOpenCreateCycle,
}: HomePageProps) {
  const currentYearMonth = getYearMonth(today);

  const isSimpleMode = mode === 'simple';
  const isUnselectedNewUser = mode === null && !activeCycle;

  const summary =
    !isSimpleMode && activeCycle
      ? getBudgetSummary(activeCycle, transactions, today)
      : null;
  const recent7Days =
    !isSimpleMode && activeCycle
      ? getRecent7DaysSpending(activeCycle, transactions, today)
      : [];
  const monthSummary = isSimpleMode
    ? getMonthSummary(transactions, currentYearMonth, today)
    : null;

  const scopedTransactions = useMemo(() => {
    if (isSimpleMode) {
      return getMonthTransactions(transactions, currentYearMonth);
    }
    if (activeCycle) {
      return getCycleTransactions(activeCycle, transactions);
    }
    return isUnselectedNewUser
      ? getMonthTransactions(transactions, currentYearMonth)
      : [];
  }, [
    isSimpleMode,
    activeCycle,
    isUnselectedNewUser,
    transactions,
    currentYearMonth,
  ]);

  const emptyListText = isSimpleMode
    ? '本月暂无账单，点击右上角 + 记一笔'
    : activeCycle
      ? '当前周期暂无账单，点击右上角 + 记一笔'
      : '暂无账单记录，点击右上角 + 记一笔';

  const headerSubtitle = isSimpleMode
    ? formatYearMonthLabel(currentYearMonth)
    : isUnselectedNewUser
      ? '选择你的记账方式'
      : activeCycle
        ? activeCycle.name ||
          formatCycleRangeName(activeCycle.startDate, activeCycle.endDate)
        : '尚未开启记账周期';

  return (
    <main className="min-h-screen max-w-[480px] mx-auto px-4 pt-[calc(env(safe-area-inset-top)+28px)] pb-[calc(env(safe-area-inset-bottom)+84px)] space-y-4">
      {/* Top Header: Title + Subtitle + Pure circular + button */}
      <header className="flex items-center justify-between px-1">
        <div>
          <h1 className="text-[22px] font-bold tracking-tight text-[#111315] leading-tight">
            日常记账
          </h1>
          <p className="text-[12px] font-medium text-[#5C6B73] mt-0.5 tabular-nums">
            {headerSubtitle}
          </p>
        </div>

        <button
          type="button"
          aria-label="记一笔"
          onClick={onOpenQuickAdd}
          className="w-10 h-10 rounded-full bg-white/75 border border-white/60 flex items-center justify-center shadow-sm text-[#111315] active:scale-95 transition-transform"
        >
          <Plus className="w-5 h-5" strokeWidth={2.2} />
        </button>
      </header>

      {/* First-time Dual-Mode Onboarding / Simple Hero / Budget Hero */}
      {isUnselectedNewUser ? (
        <section className="glass-card p-5 space-y-4">
          <div className="text-center space-y-1 pt-1">
            <div className="w-11 h-11 mx-auto rounded-full bg-white/85 flex items-center justify-center text-[#111315] shadow-sm mb-2.5">
              <Sparkles className="w-5 h-5" />
            </div>
            <h2 className="text-[17px] font-semibold text-[#111315]">
              欢迎使用 Nota
            </h2>
            <p className="text-[12px] text-[#5C6B73]">
              选择一种开始方式，随时可在设置中自由切换
            </p>
          </div>

          <div className="space-y-2.5">
            <div className="rounded-[22px] bg-white/60 border border-white/70 p-4 flex items-center justify-between gap-3">
              <div className="flex items-start gap-3 min-w-0">
                <div className="w-9 h-9 rounded-2xl bg-white/90 border border-white flex items-center justify-center text-[#111315] shrink-0 mt-0.5">
                  <PenLine className="w-4 h-4" strokeWidth={2} />
                </div>
                <div className="min-w-0">
                  <div className="text-[15px] font-semibold text-[#111315]">
                    纯记账
                  </div>
                  <p className="text-[12px] text-[#5C6B73] mt-0.5 leading-relaxed">
                    直接记录每日收支，无需设定预算
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => onSelectMode('simple')}
                className="px-4 h-9 rounded-full bg-[#111315] text-white text-[12px] font-semibold shrink-0 shadow-sm active:scale-95 transition-transform"
              >
                选择
              </button>
            </div>

            <div className="rounded-[22px] bg-white/60 border border-white/70 p-4 flex items-center justify-between gap-3">
              <div className="flex items-start gap-3 min-w-0">
                <div className="w-9 h-9 rounded-2xl bg-white/90 border border-white flex items-center justify-center text-[#111315] shrink-0 mt-0.5">
                  <Wallet className="w-4 h-4" strokeWidth={2} />
                </div>
                <div className="min-w-0">
                  <div className="text-[15px] font-semibold text-[#111315]">
                    预算控制
                  </div>
                  <p className="text-[12px] text-[#5C6B73] mt-0.5 leading-relaxed">
                    自定生活费周期，追踪日均可花与昨日省钱
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => {
                  onSelectMode('budget');
                  onOpenCreateCycle();
                }}
                className="px-4 h-9 rounded-full bg-[#111315] text-white text-[12px] font-semibold shrink-0 shadow-sm active:scale-95 transition-transform"
              >
                选择
              </button>
            </div>
          </div>
        </section>
      ) : isSimpleMode && monthSummary ? (
        <BudgetHeroCard mode="simple" monthSummary={monthSummary} />
      ) : !activeCycle || !summary ? (
        <section className="glass-card p-6 text-center space-y-3.5">
          <div className="w-12 h-12 mx-auto rounded-full bg-white/85 flex items-center justify-center text-[#111315] shadow-sm">
            <Sparkles className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-[17px] font-semibold text-[#111315]">
              设定你的第一个预算周期
            </h2>
            <p className="text-[13px] text-[#5C6B73] mt-1 leading-relaxed">
              自由设定任意起止日期与生活费预算，自动计算每日可花与昨日省钱战绩。
            </p>
          </div>
          <button
            type="button"
            onClick={onOpenCreateCycle}
            className="inline-flex items-center justify-center px-6 h-11 rounded-full bg-[#111315] text-white text-[14px] font-semibold shadow-sm active:scale-95 transition-transform"
          >
            立即开启周期
          </button>
        </section>
      ) : (
        <BudgetHeroCard
          mode="budget"
          cycle={activeCycle}
          summary={summary}
          recent7Days={recent7Days}
          onStartNewCycle={onOpenCreateCycle}
        />
      )}

      {/* Daily Grouped Transaction Feed */}
      <DailyTransactionList
        transactions={scopedTransactions}
        categories={categories}
        onEditTransaction={onEditTransaction}
        emptyText={emptyListText}
      />
    </main>
  );
}
