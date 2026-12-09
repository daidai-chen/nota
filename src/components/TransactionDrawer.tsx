import { useEffect, useMemo, useRef } from 'react';
import { X } from 'lucide-react';
import type { Category, Transaction } from '../types/ledger';
import { formatSmartAmount } from '../core/budget';
import {
  formatTransactionDate,
  sortTransactionsDesc,
} from '../core/search';
import { CategoryIcon } from '../utils/icons';
import { BottomSheet } from './BottomSheet';

export interface TransactionDrawerProps {
  open: boolean;
  title: string;
  subtitle: string;
  iconName?: string;
  displayMode: 'category' | 'day' | 'month';
  referenceYear?: number;
  transactions: Transaction[];
  categories: Category[];
  emptyText?: string;
  onClose: () => void;
  onEditTransaction: (tx: Transaction) => void;
}

interface DrawerSnapshot {
  title: string;
  subtitle: string;
  iconName?: string;
  displayMode: 'category' | 'day' | 'month';
  referenceYear?: number;
  transactions: Transaction[];
}

export function TransactionDrawer({
  open,
  title,
  subtitle,
  iconName,
  displayMode,
  referenceYear,
  transactions,
  categories,
  emptyText = '暂无账单明细',
  onClose,
  onEditTransaction,
}: TransactionDrawerProps) {
  const categoryMap = useMemo(
    () => new Map(categories.map((c) => [c.id, c])),
    [categories],
  );

  const sortedTransactions = useMemo(
    () => sortTransactionsDesc(transactions),
    [transactions],
  );

  // Auto-close smoothly if the drawer had items and becomes empty after delete/edit
  const hadItemsRef = useRef(false);
  useEffect(() => {
    if (!open) {
      hadItemsRef.current = false;
      return;
    }
    if (sortedTransactions.length > 0) {
      hadItemsRef.current = true;
    } else if (hadItemsRef.current) {
      hadItemsRef.current = false;
      onClose();
    }
  }, [open, sortedTransactions.length, onClose]);

  // Preserve last visible content during slide-down exit animation
  const snapshotRef = useRef<DrawerSnapshot>({
    title,
    subtitle,
    iconName,
    displayMode,
    transactions: sortedTransactions,
  });

  if (open && (sortedTransactions.length > 0 || !hadItemsRef.current)) {
    snapshotRef.current = {
      title,
      subtitle,
      iconName,
      displayMode,
      transactions: sortedTransactions,
    };
  }

  const activeData = open
    ? sortedTransactions.length > 0 || !hadItemsRef.current
      ? {
          title,
          subtitle,
          iconName,
          displayMode,
          transactions: sortedTransactions,
        }
      : snapshotRef.current
    : snapshotRef.current;

  const header = (
    <div className="flex items-center justify-between gap-3">
      <div className="flex items-center gap-3 min-w-0">
        {activeData.iconName && (
          <CategoryIcon
            name={activeData.iconName}
            className="text-[24px] shrink-0"
          />
        )}
        <div className="min-w-0">
          <h3 className="text-[17px] font-bold text-[var(--text-primary)] tracking-tight truncate leading-snug">
            {activeData.title}
          </h3>
          <p className="text-[13px] font-medium text-[var(--text-secondary)] mt-0.5 tabular-nums truncate">
            {activeData.subtitle}
          </p>
        </div>
      </div>

      <button
        type="button"
        aria-label="关闭明细抽屉"
        onClick={onClose}
        className="relative before:content-[''] before:absolute before:-inset-1 w-9 h-9 rounded-full bg-[var(--bg-subtle)] flex items-center justify-center text-[var(--text-primary)] active:scale-95 transition-transform shrink-0"
      >
        <X className="w-4 h-4" />
      </button>
    </div>
  );

  return (
    <BottomSheet
      open={open}
      ariaLabel={activeData.title || '账单明细'}
      onClose={onClose}
      header={header}
      heightClassName="max-h-[78vh]"
    >
      {activeData.transactions.length === 0 ? (
        <div className="rounded-[24px] bg-[var(--bg-subtle)] px-4 py-8 text-center">
          <p className="text-[14px] text-[var(--text-secondary)]">{emptyText}</p>
        </div>
      ) : (
        <div className="space-y-2">
          {activeData.transactions.map((tx) => {
            const cat = categoryMap.get(tx.categoryId);
            const isIncome = tx.type === 'income';
            const noteText = tx.note.trim();
            const isSingleDay = activeData.displayMode === 'day';
            const dateText = isSingleDay
              ? ''
              : formatTransactionDate(tx.date, referenceYear);
            const metaText = isSingleDay
              ? noteText
              : noteText
                ? `${dateText} · ${noteText}`
                : dateText;

            return (
              <button
                key={tx.id}
                type="button"
                onClick={() => onEditTransaction(tx)}
                className="w-full text-left rounded-full bg-[var(--bg-subtle)] px-4 py-3 flex items-center gap-3 active:scale-[0.99] transition-all"
              >
                <CategoryIcon
                  name={cat?.icon}
                  className="w-7 text-[21px] shrink-0"
                />

                <div className="min-w-0 flex-1">
                  <div className="text-[15px] font-semibold text-[var(--text-primary)] leading-tight truncate">
                    {cat?.name ?? '未分类'}
                  </div>
                  {metaText && (
                    <div
                      className={`text-[13.5px] text-[var(--text-secondary)] leading-tight truncate mt-0.5 ${
                        isSingleDay ? '' : 'tabular-nums'
                      }`}
                    >
                      {metaText}
                    </div>
                  )}
                </div>

                <span
                  className={`font-num text-[16px] tabular-nums shrink-0 ${
                    isIncome
                      ? 'font-medium text-[var(--text-secondary)]'
                      : 'font-semibold text-[var(--text-primary)]'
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
    </BottomSheet>
  );
}
