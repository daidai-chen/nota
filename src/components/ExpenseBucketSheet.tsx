import { useEffect, useMemo, useRef } from 'react';
import { X } from 'lucide-react';
import type { Category, Transaction, TransactionType } from '../types/ledger';
import { formatSmartAmount, roundMoney } from '../core/budget';
import {
  formatDayHeadingWithWeekday,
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

export interface ExpenseBucketSheetProps {
  open: boolean;
  title: string;
  transactionType?: TransactionType;
  totalExpense: number;
  averageExpense: number;
  avgPrefix: '日均' | '周均' | '月均';
  transactions: Transaction[];
  categories: Category[];
  emptyText?: string;
  onClose: () => void;
  onEditTransaction: (tx: Transaction) => void;
}

interface SheetSnapshot {
  title: string;
  transactionType: TransactionType;
  totalExpense: number;
  averageExpense: number;
  avgPrefix: '日均' | '周均' | '月均';
  transactions: Transaction[];
  emptyText: string;
}

function formatAverageRatioText(
  totalAmount: number,
  averageAmount: number,
  avgPrefix: '日均' | '周均' | '月均',
  count: number,
  transactionType: TransactionType,
): string {
  const typeWord = transactionType === 'income' ? '收入' : '支出';
  if (totalAmount <= 0) return `暂无${typeWord}`;
  if (averageAmount > 0) {
    const ratio = totalAmount / averageAmount;
    const formattedRatio = ratio < 0.05 ? '< 0.1' : ratio.toFixed(1);
    return `${avgPrefix}的 ${formattedRatio} 倍`;
  }
  return `共 ${count} 笔${typeWord}`;
}

export function ExpenseBucketSheet({
  open,
  title,
  transactionType = 'expense',
  totalExpense,
  averageExpense,
  avgPrefix,
  transactions,
  categories,
  emptyText = '该时段暂无支出记录',
  onClose,
  onEditTransaction,
}: ExpenseBucketSheetProps) {
  const categoryMap = useMemo(
    () => new Map(categories.map((c) => [c.id, c])),
    [categories],
  );

  const sortedTransactions = useMemo(
    () => sortTransactionsDesc(transactions),
    [transactions],
  );

  // Auto-close smoothly if the user opened a non-empty bucket and deleted its last item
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
  const snapshotRef = useRef<SheetSnapshot>({
    title,
    transactionType,
    totalExpense,
    averageExpense,
    avgPrefix,
    transactions: sortedTransactions,
    emptyText,
  });

  if (open && (sortedTransactions.length > 0 || !hadItemsRef.current)) {
    snapshotRef.current = {
      title,
      transactionType,
      totalExpense,
      averageExpense,
      avgPrefix,
      transactions: sortedTransactions,
      emptyText,
    };
  }

  const activeData =
    open && (sortedTransactions.length > 0 || !hadItemsRef.current)
      ? {
          title,
          transactionType,
          totalExpense,
          averageExpense,
          avgPrefix,
          transactions: sortedTransactions,
          emptyText,
        }
      : snapshotRef.current;

  const dayGroups = useMemo(() => {
    const groups: Array<{
      date: string;
      total: number;
      items: Transaction[];
    }> = [];
    const byDate = new Map<
      string,
      { date: string; total: number; items: Transaction[] }
    >();

    for (const tx of activeData.transactions) {
      let group = byDate.get(tx.date);
      if (!group) {
        group = { date: tx.date, total: 0, items: [] };
        byDate.set(tx.date, group);
        groups.push(group);
      }
      group.total = roundMoney(group.total + tx.amount);
      group.items.push(tx);
    }

    return groups;
  }, [activeData.transactions]);

  const isIncome = activeData.transactionType === 'income';
  const ratioSubtitle = formatAverageRatioText(
    activeData.totalExpense,
    activeData.averageExpense,
    activeData.avgPrefix,
    activeData.transactions.length,
    activeData.transactionType,
  );

  const header = (
    <div>
      {/* iOS 26 Single-View Sheet Toolbar: Leading Circular Close + Centered Title */}
      <div className="grid grid-cols-[40px_1fr_40px] items-center gap-2">
        <button
          type="button"
          aria-label={isIncome ? '关闭收入明细' : '关闭支出明细'}
          onClick={onClose}
          className="liquid-glass-circle-btn relative before:content-[''] before:absolute before:-inset-0.5 w-10 h-10 rounded-full flex items-center justify-center text-[var(--text-primary)] active:scale-95 transition-transform shrink-0"
        >
          <X className="w-[18px] h-[18px]" strokeWidth={2} />
        </button>

        <h3 className="text-[17px] font-semibold text-[var(--text-primary)] tracking-tight text-center truncate">
          {activeData.title}
        </h3>

        <div aria-hidden="true" className="w-10" />
      </div>

      {/* Centered Hero Expense Total + Average Multiple */}
      <div className="pt-6 pb-2 flex flex-col items-center text-center">
        <div className="inline-flex items-baseline justify-center">
          <span className="font-num text-[24px] font-normal text-[var(--text-symbol)] mr-0.5 leading-none">
            ¥
          </span>
          <span className="font-num text-[36px] font-semibold text-[var(--text-primary)] tabular-nums tracking-[-0.025em] leading-none">
            {formatSmartAmount(activeData.totalExpense)}
          </span>
        </div>
        <p className="mt-2 text-[13.5px] font-medium text-[var(--text-secondary)] tabular-nums leading-none">
          {ratioSubtitle}
        </p>
      </div>
    </div>
  );

  return (
    <BottomSheet
      open={open}
      ariaLabel={activeData.title || (isIncome ? '收入明细' : '支出明细')}
      onClose={onClose}
      header={header}
      surfaceVariant="glass"
      showGrabber={false}
      headerPaddingClassName="px-5 pt-5 pb-3"
      heightClassName="max-h-[76vh]"
    >
      {dayGroups.length === 0 ? (
        <div className="mt-2 rounded-[22px] bg-black/[0.04] dark:bg-white/[0.06] px-4 py-8 text-center">
          <p className="text-[14px] font-normal text-[var(--text-secondary)]">
            {activeData.emptyText}
          </p>
        </div>
      ) : (
        <div className="space-y-3 px-1">
          {dayGroups.map((group) => (
            <section key={group.date}>
              {/* Daily Section Header: Date + Weekday on Left, Daily Subtotal on Right */}
              <div className="flex items-center justify-between gap-3 pt-2 pb-2">
                <span className="text-[13.5px] font-medium text-[var(--text-secondary)] leading-none">
                  {formatDayHeadingWithWeekday(group.date)}
                </span>
                <span className="font-num text-[13.5px] font-medium text-[var(--text-secondary)] tabular-nums leading-none">
                  ¥{formatSmartAmount(group.total)}
                </span>
              </div>

              {/* Daily Expense Rows (HomePage-unified frameless rhythm & semibold weights) */}
              <div className="space-y-0.5">
                {group.items.map((tx) => {
                  const cat = categoryMap.get(tx.categoryId);
                  const noteText = tx.note.trim();

                  return (
                    <button
                      key={tx.id}
                      type="button"
                      onClick={() => onEditTransaction(tx)}
                      className="relative w-full text-left py-2 flex items-center gap-3.5 active:opacity-65 transition-opacity duration-150"
                    >
                      <div
                        className="category-badge-squircle w-[44px] h-[44px] rounded-[17px] flex items-center justify-center shrink-0"
                        style={{
                          backgroundColor: getCategoryBadgeBg(
                            cat?.id,
                            cat?.icon,
                          ),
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
                        {noteText && (
                          <div className="text-[13.5px] font-normal text-[var(--text-secondary)] leading-snug truncate mt-0.5">
                            {noteText}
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
            </section>
          ))}
        </div>
      )}
    </BottomSheet>
  );
}
