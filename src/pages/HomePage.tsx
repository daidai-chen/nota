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
  parseDateString,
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

  const { month: currentMonth } = parseDateString(today);
  const showBudgetHeader = !isSimpleMode && activeCycle !== null;

  return (
    <main className="min-h-screen max-w-[480px] mx-auto px-4 pt-[calc(env(safe-area-inset-top)+20px)] pb-[calc(env(safe-area-inset-bottom)+84px)] space-y-4">
      {/* Minimalist Top Bar: Spacer + Centered Stacked Month/Cycle + Pure White Pearl '+' Button */}
      <header className="flex items-center justify-between gap-2 px-1">
        <div className="w-10 h-10 shrink-0" aria-hidden="true" />

        <div className="min-w-0 flex-1 flex flex-col items-center justify-center text-center">
          {showBudgetHeader ? (
            <>
              <span className="block text-[15px] font-extrabold text-white tracking-tight leading-tight">
                {currentMonth}月
              </span>
              <span className="block text-[11px] font-medium text-white/60 tabular-nums mt-0.5 leading-tight truncate max-w-full">
                {formatCycleRangeName(
                  activeCycle.startDate,
                  activeCycle.endDate,
                )}
              </span>
            </>
          ) : (
            <span className="block text-[15px] font-extrabold text-white tracking-tight tabular-nums leading-tight truncate max-w-full">
              {formatYearMonthLabel(currentYearMonth)}
            </span>
          )}
        </div>

        <button
          type="button"
          aria-label="记一笔"
          onClick={onOpenQuickAdd}
          className="w-10 h-10 rounded-full bg-white shadow-[0_6px_20px_rgba(0,0,0,0.22)] flex items-center justify-center text-[var(--theme-ink)] active:scale-95 transition-transform shrink-0"
        >
          <Plus className="w-5 h-5" strokeWidth={2.5} />
        </button>
      </header>

      {/* First-time Dual-Mode Onboarding / Simple Hero / Budget Hero */}
      {isUnselectedNewUser ? (
        <section className="glass-card-elevated p-5 space-y-4">
          <div className="text-center space-y-1 pt-1">
            <div className="w-11 h-11 mx-auto rounded-full bg-white/[0.14] border border-white/[0.22] flex items-center justify-center text-white shadow-sm mb-2.5">
              <Sparkles className="w-5 h-5" />
            </div>
            <h2 className="text-[17px] font-bold text-white">欢迎使用 Nota</h2>
            <p className="text-[12.5px] text-white/60">
              选择一种开始方式，随时可在设置中自由切换
            </p>
          </div>

          <div className="space-y-2.5">
            <div className="rounded-[20px] bg-white/[0.06] border border-white/[0.10] p-4 flex items-center justify-between gap-3">
              <div className="flex items-start gap-3 min-w-0">
                <div className="w-9 h-9 rounded-xl bg-white/[0.12] border border-white/[0.12] flex items-center justify-center text-white shrink-0 mt-0.5">
                  <PenLine className="w-4 h-4" strokeWidth={2} />
                </div>
                <div className="min-w-0">
                  <div className="text-[15px] font-semibold text-white">
                    纯记账
                  </div>
                  <p className="text-[12px] text-white/55 mt-0.5 leading-relaxed">
                    直接记录每日收支，无需设定预算
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => onSelectMode('simple')}
                className="px-4 h-9 rounded-full bg-white text-[var(--theme-ink)] text-[12px] font-bold shrink-0 shadow-[0_4px_14px_rgba(0,0,0,0.22)] active:scale-95 transition-transform"
              >
                选择
              </button>
            </div>

            <div className="rounded-[20px] bg-white/[0.06] border border-white/[0.10] p-4 flex items-center justify-between gap-3">
              <div className="flex items-start gap-3 min-w-0">
                <div className="w-9 h-9 rounded-xl bg-white/[0.12] border border-white/[0.12] flex items-center justify-center text-white shrink-0 mt-0.5">
                  <Wallet className="w-4 h-4" strokeWidth={2} />
                </div>
                <div className="min-w-0">
                  <div className="text-[15px] font-semibold text-white">
                    预算控制
                  </div>
                  <p className="text-[12px] text-white/55 mt-0.5 leading-relaxed">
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
                className="px-4 h-9 rounded-full bg-white text-[var(--theme-ink)] text-[12px] font-bold shrink-0 shadow-[0_4px_14px_rgba(0,0,0,0.22)] active:scale-95 transition-transform"
              >
                选择
              </button>
            </div>
          </div>
        </section>
      ) : isSimpleMode && monthSummary ? (
        <BudgetHeroCard mode="simple" monthSummary={monthSummary} />
      ) : !activeCycle || !summary ? (
        <section className="glass-card-elevated p-6 text-center space-y-3.5">
          <div className="w-12 h-12 mx-auto rounded-full bg-white/[0.14] border border-white/[0.22] flex items-center justify-center text-white shadow-sm">
            <Sparkles className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-[17px] font-bold text-white">
              设定你的第一个预算周期
            </h2>
            <p className="text-[13px] text-white/60 mt-1 leading-relaxed">
              自由设定任意起止日期与生活费预算，自动计算每日可花与昨日省钱战绩。
            </p>
          </div>
          <button
            type="button"
            onClick={onOpenCreateCycle}
            className="inline-flex items-center justify-center px-6 h-11 rounded-full bg-white text-[var(--theme-ink)] text-[14px] font-bold shadow-[0_6px_20px_rgba(0,0,0,0.25)] active:scale-95 transition-transform"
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
