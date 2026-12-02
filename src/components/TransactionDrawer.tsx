import { useEffect, useMemo, useRef } from 'react';
import { X } from 'lucide-react';
import type { Category, Transaction } from '../types/ledger';
import { formatSmartAmount } from '../core/budget';
import {
  formatTransactionDateTime,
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
  transactions: Transaction[];
}

export function TransactionDrawer({
  open,
  title,
  subtitle,
  iconName,
  displayMode,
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
            className="w-6 h-6 text-white shrink-0"
            strokeWidth={2}
          />
        )}
        <div className="min-w-0">
          <h3 className="text-[17px] font-bold text-white tracking-tight truncate leading-snug">
            {activeData.title}
          </h3>
          <p className="text-[12px] font-medium text-white/60 mt-0.5 tabular-nums truncate">
            {activeData.subtitle}
          </p>
        </div>
      </div>

      <button
        type="button"
        aria-label="关闭明细抽屉"
        onClick={onClose}
        className="w-8 h-8 rounded-full bg-white/[0.10] border border-white/[0.12] flex items-center justify-center text-white/80 active:scale-95 transition-transform shrink-0"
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
        <div className="rounded-[24px] bg-white/[0.045] border border-white/[0.09] px-4 py-8 text-center">
          <p className="text-[13px] text-white/55">{emptyText}</p>
        </div>
      ) : (
        <div className="space-y-2">
          {activeData.transactions.map((tx) => {
            const cat = categoryMap.get(tx.categoryId);
            const isIncome = tx.type === 'income';
            const noteText = tx.note.trim();
            const dateTimeText = formatTransactionDateTime(tx);
            const metaText = noteText
              ? `${dateTimeText} · ${noteText}`
              : dateTimeText;

            return (
              <button
                key={tx.id}
                type="button"
                onClick={() => onEditTransaction(tx)}
                className="w-full text-left rounded-full bg-white/[0.085] border border-white/[0.14] shadow-[inset_0_1px_0_rgba(255,255,255,0.12)] px-4 py-3 flex items-center gap-3 hover:bg-white/[0.11] active:bg-white/[0.13] transition-colors"
              >
                <CategoryIcon
                  name={cat?.icon ?? 'Tag'}
                  className="w-5 h-5 text-white/90 shrink-0"
                  strokeWidth={2}
                />

                <div className="min-w-0 flex-1">
                  <div className="text-[14px] font-semibold text-white leading-tight truncate">
                    {cat?.name ?? '未分类'}
                  </div>
                  <div className="text-[11px] text-white/55 leading-tight truncate mt-0.5 tabular-nums">
                    {metaText}
                  </div>
                </div>

                <span
                  className={`text-[15px] font-bold tabular-nums shrink-0 ${
                    isIncome ? 'text-white/85' : 'text-white'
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
