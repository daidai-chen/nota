import { useEffect, useMemo, useRef } from 'react';
import { X } from 'lucide-react';
import type { Category, Transaction } from '../types/ledger';
import { formatSmartAmount } from '../core/budget';
import {
  formatTransactionDate,
  sortTransactionsDesc,
} from '../core/search';
import { buildSquircleMaskDataUri } from '../core/squircle';
import { CategoryIcon, getCategoryBadgeBg } from '../utils/icons';
import { BottomSheet } from './BottomSheet';

const BADGE_SIZE = 44;
const BADGE_RADIUS = 17;
const BADGE_SQUIRCLE_MASK = buildSquircleMaskDataUri(
  BADGE_SIZE,
  BADGE_SIZE,
  BADGE_RADIUS,
);

export interface TransactionDrawerProps {
  open: boolean;
  title: string;
  subtitle: string;
  iconName?: string;
  categoryId?: string;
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
  categoryId?: string;
  displayMode: 'category' | 'day' | 'month';
  referenceYear?: number;
  transactions: Transaction[];
}

export function TransactionDrawer({
  open,
  title,
  subtitle,
  iconName,
  categoryId,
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
    categoryId,
    displayMode,
    transactions: sortedTransactions,
  });

  if (open && (sortedTransactions.length > 0 || !hadItemsRef.current)) {
    snapshotRef.current = {
      title,
      subtitle,
      iconName,
      categoryId,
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
          categoryId,
          displayMode,
          transactions: sortedTransactions,
        }
      : snapshotRef.current
    : snapshotRef.current;

  const header = (
    <div className="flex items-center justify-between gap-3">
      <div className="flex items-center gap-3 min-w-0">
        {activeData.iconName && (
          <div
            className="category-badge-squircle w-[44px] h-[44px] rounded-[17px] flex items-center justify-center shrink-0"
            style={{
              backgroundColor: getCategoryBadgeBg(
                activeData.categoryId,
                activeData.iconName,
              ),
              WebkitMaskImage: BADGE_SQUIRCLE_MASK,
              maskImage: BADGE_SQUIRCLE_MASK,
              WebkitMaskSize: '100% 100%',
              maskSize: '100% 100%',
              WebkitMaskRepeat: 'no-repeat',
              maskRepeat: 'no-repeat',
            }}
          >
            <CategoryIcon
              name={activeData.iconName}
              className="text-[22px] shrink-0"
            />
          </div>
        )}
        <div className="min-w-0">
          <h3 className="text-[17px] font-semibold text-[var(--text-primary)] tracking-tight truncate leading-snug">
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
        <X className="w-4 h-4" strokeWidth={1.85} />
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
          <p className="text-[14px] font-normal text-[var(--text-secondary)]">
            {emptyText}
          </p>
        </div>
      ) : (
        <div className="space-y-0.5">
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
                className="relative w-full text-left py-2 px-1 flex items-center gap-3.5 active:opacity-65 transition-opacity duration-150"
              >
                <div
                  className="category-badge-squircle w-[44px] h-[44px] rounded-[17px] flex items-center justify-center shrink-0"
                  style={{
                    backgroundColor: getCategoryBadgeBg(cat?.id, cat?.icon),
                    WebkitMaskImage: BADGE_SQUIRCLE_MASK,
                    maskImage: BADGE_SQUIRCLE_MASK,
                    WebkitMaskSize: '100% 100%',
                    maskSize: '100% 100%',
                    WebkitMaskRepeat: 'no-repeat',
                    maskRepeat: 'no-repeat',
                  }}
                >
                  <CategoryIcon name={cat?.icon} className="text-[22px]" />
                </div>

                <div className="min-w-0 flex-1">
                  <div className="text-[16px] font-semibold text-[var(--text-primary)] leading-snug truncate">
                    {cat?.name ?? '未分类'}
                  </div>
                  {metaText && (
                    <div
                      className={`text-[13.5px] font-normal text-[var(--text-secondary)] leading-snug truncate mt-0.5 ${
                        isSingleDay ? '' : 'tabular-nums'
                      }`}
                    >
                      {metaText}
                    </div>
                  )}
                </div>

                <span
                  className={`font-num text-[16.5px] tracking-[-0.01em] tabular-nums shrink-0 ${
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
