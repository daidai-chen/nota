import { useMemo } from 'react';
import type { Category, Transaction } from '../types/ledger';
import {
  formatYearMonthLabel,
  getHomeExpenseSummary,
  getMonthTransactions,
  getYearMonth,
} from '../core/budget';
import { BudgetHeroCard } from '../components/BudgetHeroCard';
import { DailyTransactionList } from '../components/DailyTransactionList';

interface HomePageProps {
  today: string;
  categories: Category[];
  transactions: Transaction[];
  onEditTransaction: (tx: Transaction) => void;
  onDuplicateTransaction: (tx: Transaction) => void;
  onDeleteTransaction: (id: string) => void;
  onQuickAdd: () => void;
}

export function HomePage({
  today,
  categories,
  transactions,
  onEditTransaction,
  onDeleteTransaction,
  onQuickAdd,
}: HomePageProps) {
  const currentYearMonth = getYearMonth(today);

  const homeSummary = useMemo(
    () => getHomeExpenseSummary(transactions, today),
    [transactions, today],
  );

  // Full natural-month grouped feed regardless of Hero Card's Day/Week/Month toggle
  const monthTransactions = useMemo(
    () => getMonthTransactions(transactions, currentYearMonth),
    [transactions, currentYearMonth],
  );

  return (
    <main className="min-h-screen max-w-[480px] mx-auto px-4 pt-[calc(env(safe-area-inset-top)+18px)] pb-[calc(env(safe-area-inset-bottom)+104px)] overflow-visible">
      {/* Minimalist Top Bar: Keeps 2026年12月 clear of Dynamic Island blur zone with zero bottom slack */}
      <header className="flex items-center justify-center px-1 pt-3">
        <span className="block text-[16px] font-semibold text-[var(--text-primary)] tracking-tight tabular-nums leading-none truncate max-w-full">
          {formatYearMonthLabel(currentYearMonth)}
        </span>
      </header>

      {/* Frameless Floating Spending Hero strictly 1:1 centered between top date and first daily card */}
      <BudgetHeroCard summary={homeSummary} />

      {/* Full Natural-Month Daily Grouped Transaction Feed (zero stray top margin) */}
      <DailyTransactionList
        today={today}
        transactions={monthTransactions}
        categories={categories}
        onEditTransaction={onEditTransaction}
        onDeleteTransaction={onDeleteTransaction}
        onQuickAdd={onQuickAdd}
        emptyText="本月暂无账单，轻点底部 + 记一笔"
      />
    </main>
  );
}
