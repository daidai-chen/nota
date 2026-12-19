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
import {
  EMPTY_STATE_COPY,
  EMPTY_STATE_HEADERLESS_PAGE_SPACING,
} from '../components/EmptyState';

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

  const hasMonthTransactions = monthTransactions.length > 0;

  return (
    <main className="min-h-screen max-w-[480px] mx-auto px-4 pt-[calc(env(safe-area-inset-top)+20px)] pb-[calc(env(safe-area-inset-bottom)+116px)] overflow-visible">
      {/* Minimalist Top Bar: hidden when month has no records for a pure canvas empty state */}
      {hasMonthTransactions && (
        <header className="flex items-center justify-center px-1 pt-3">
          <span className="block text-[17px] font-bold text-[var(--text-primary)] tracking-normal tabular-nums leading-none truncate max-w-full">
            {formatYearMonthLabel(currentYearMonth)}
          </span>
        </header>
      )}

      {/* Frameless Floating Spending Hero tuned with harmonic spacing between top date and first daily card */}
      {hasMonthTransactions && <BudgetHeroCard summary={homeSummary} />}

      {/* Full Natural-Month Daily Grouped Transaction Feed (zero stray top margin) */}
      <DailyTransactionList
        today={today}
        transactions={monthTransactions}
        categories={categories}
        onEditTransaction={onEditTransaction}
        onDeleteTransaction={onDeleteTransaction}
        emptyText={EMPTY_STATE_COPY.records}
        emptySpacingClassName={EMPTY_STATE_HEADERLESS_PAGE_SPACING}
      />
    </main>
  );
}
