import { Plus, Sparkles } from 'lucide-react';
import type { BudgetCycle, Category, Transaction } from '../types/ledger';
import {
  formatCycleRangeName,
  formatSmartAmount,
  getBudgetSummary,
  getRecent7DaysSpending,
  getWeekStreak,
} from '../core/budget';
import { BudgetHeroCard } from '../components/BudgetHeroCard';
import { WeekStreakStrip } from '../components/WeekStreakStrip';
import { CategoryIcon } from '../utils/icons';

interface HomePageProps {
  today: string;
  activeCycle: BudgetCycle | null;
  categories: Category[];
  transactions: Transaction[];
  onOpenQuickAdd: () => void;
  onEditTransaction: (tx: Transaction) => void;
  onOpenCreateCycle: () => void;
}

function formatTime(timestamp: number): string {
  const dt = new Date(timestamp);
  const hh = String(dt.getHours()).padStart(2, '0');
  const mm = String(dt.getMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
}

export function HomePage({
  today,
  activeCycle,
  categories,
  transactions,
  onOpenQuickAdd,
  onEditTransaction,
  onOpenCreateCycle,
}: HomePageProps) {
  const categoryMap = new Map(categories.map((c) => [c.id, c]));

  const summary = activeCycle
    ? getBudgetSummary(activeCycle, transactions, today)
    : null;
  const recent7Days = activeCycle
    ? getRecent7DaysSpending(activeCycle, transactions, today)
    : [];
  const weekStreak = activeCycle
    ? getWeekStreak(activeCycle, transactions, today)
    : [];

  const todayTransactions = transactions
    .filter((tx) => tx.date === today)
    .sort((a, b) => b.createdAt - a.createdAt);

  return (
    <main className="min-h-screen max-w-[480px] mx-auto px-4 pt-[calc(env(safe-area-inset-top)+28px)] pb-[calc(env(safe-area-inset-bottom)+100px)] space-y-4">
      {/* Top Header: Title + Cycle date range + Pure circular + button */}
      <header className="flex items-center justify-between px-1">
        <div>
          <h1 className="text-[22px] font-bold tracking-tight text-[#111315] leading-tight">
            日常记账
          </h1>
          <p className="text-[12px] font-medium text-[#5C6B73] mt-0.5 tabular-nums">
            {activeCycle
              ? activeCycle.name ||
                formatCycleRangeName(activeCycle.startDate, activeCycle.endDate)
              : '尚未开启记账周期'}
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

      {/* First-time Onboarding or Core Budget Hero Card */}
      {!activeCycle || !summary ? (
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
          cycle={activeCycle}
          summary={summary}
          recent7Days={recent7Days}
          onStartNewCycle={onOpenCreateCycle}
        />
      )}

      {/* Today's Transactions */}
      <section className="space-y-2.5">
        <div className="flex items-baseline justify-between px-1">
          <h2 className="text-[16px] font-semibold text-[#111315]">今日明细</h2>
          <span className="text-[12px] text-[#5C6B73] tabular-nums">
            共 {todayTransactions.length} 笔
          </span>
        </div>

        {todayTransactions.length === 0 ? (
          <div className="glass-item px-4 py-6 text-center">
            <p className="text-[13px] text-[#5C6B73]">
              今天还没有消费记录，点右上角 + 按钮 3 秒记一笔
            </p>
          </div>
        ) : (
          <div className="space-y-2">
            {todayTransactions.map((tx) => {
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
        )}
      </section>

      {/* Week Streak Strip */}
      {activeCycle && <WeekStreakStrip days={weekStreak} />}
    </main>
  );
}
