import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Category, Transaction } from '../types/ledger';
import {
  formatSmartAmount,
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
}

export function HomePage({
  today,
  categories,
  transactions,
  onEditTransaction,
  onDuplicateTransaction,
  onDeleteTransaction,
}: HomePageProps) {
  const [toastText, setToastText] = useState<string | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
    };
  }, []);

  const showToast = useCallback((message: string) => {
    setToastText(message);
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => {
      setToastText(null);
      toastTimerRef.current = null;
    }, 2200);
  }, []);

  const handleDuplicate = useCallback(
    (tx: Transaction) => {
      onDuplicateTransaction(tx);
      const catName =
        categories.find((c) => c.id === tx.categoryId)?.name ?? '未分类';
      const amountLabel =
        tx.type === 'income'
          ? `+¥${formatSmartAmount(tx.amount)}`
          : `¥${formatSmartAmount(tx.amount)}`;
      showToast(`已复制再记 · ${catName} ${amountLabel}`);
    },
    [onDuplicateTransaction, categories, showToast],
  );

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
    <main className="min-h-screen max-w-[480px] mx-auto px-4 pt-[calc(env(safe-area-inset-top)+20px)] pb-[calc(env(safe-area-inset-bottom)+104px)] space-y-4">
      {/* Lightweight Floating Toast Pill for Quick Actions */}
      <div
        aria-live="polite"
        className={`pointer-events-none fixed left-1/2 -translate-x-1/2 top-[calc(env(safe-area-inset-top)+18px)] z-50 transition-all duration-200 ease-out ${
          toastText
            ? 'opacity-100 translate-y-0 scale-100'
            : 'opacity-0 -translate-y-2 scale-95'
        }`}
      >
        {toastText && (
          <div className="px-4 py-1.5 rounded-full bg-[var(--accent-bg)] text-[var(--accent-text)] text-[12px] font-bold shadow-[0_8px_24px_rgba(17,19,21,0.18)] dark:shadow-[0_8px_24px_rgba(0,0,0,0.45)] whitespace-nowrap tabular-nums">
            {toastText}
          </div>
        )}
      </div>

      {/* Symmetric Minimalist Top Bar: Centered Natural Year-Month */}
      <header className="flex items-center justify-center px-1 h-10">
        <span className="block text-[15px] font-extrabold text-[var(--text-primary)] tracking-tight tabular-nums leading-tight truncate max-w-full">
          {formatYearMonthLabel(currentYearMonth)}
        </span>
      </header>

      {/* Frameless Floating Spending Hero with Day / Week / Month Toggle */}
      <BudgetHeroCard summary={homeSummary} />

      {/* Full Natural-Month Daily Grouped Transaction Feed */}
      <div className="pt-2">
        <DailyTransactionList
          transactions={monthTransactions}
          categories={categories}
          onEditTransaction={onEditTransaction}
          onDuplicateTransaction={handleDuplicate}
          onDeleteTransaction={onDeleteTransaction}
          emptyText="本月暂无账单，点击底部 + 记一笔"
        />
      </div>
    </main>
  );
}
