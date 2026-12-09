import { useEffect, useMemo, useRef, useState } from 'react';
import { Search, X } from 'lucide-react';
import type { Category, Transaction } from '../types/ledger';
import { formatSmartAmount, parseDateString } from '../core/budget';
import {
  extractQuickSearchTags,
  formatTransactionDate,
  searchTransactions,
  splitHighlightSegments,
} from '../core/search';
import { CategoryIcon } from '../utils/icons';
import { BottomSheet } from './BottomSheet';

export interface GlobalSearchDrawerProps {
  open: boolean;
  today: string;
  transactions: Transaction[];
  categories: Category[];
  onClose: () => void;
  onEditTransaction: (tx: Transaction) => void;
}

function HighlightedText({ text, query }: { text: string; query: string }) {
  const segments = splitHighlightSegments(text, query);
  return (
    <>
      {segments.map((seg, idx) =>
        seg.highlight ? (
          <mark
            key={idx}
            className="bg-[var(--accent-bg)] text-[var(--accent-text)] rounded-[4px] px-0.5 font-semibold"
          >
            {seg.text}
          </mark>
        ) : (
          <span key={idx}>{seg.text}</span>
        ),
      )}
    </>
  );
}

export function GlobalSearchDrawer({
  open,
  today,
  transactions,
  categories,
  onClose,
  onEditTransaction,
}: GlobalSearchDrawerProps) {
  const [query, setQuery] = useState('');
  const inputRef = useRef<HTMLInputElement | null>(null);

  // Reset query on each fresh open so quick-search chips appear cleanly
  useEffect(() => {
    if (open) {
      setQuery('');
    }
  }, [open]);

  const referenceYear = parseDateString(today).year;
  const trimmedQuery = query.trim();

  const categoryMap = useMemo(
    () => new Map(categories.map((c) => [c.id, c])),
    [categories],
  );

  const quickTags = useMemo(
    () => extractQuickSearchTags(transactions, categories, 6),
    [transactions, categories],
  );

  const searchResult = useMemo(
    () => searchTransactions(transactions, categories, query),
    [transactions, categories, query],
  );

  const header = (
    <div className="space-y-2.5">
      <div className="flex items-center gap-2.5">
        <div className="flex-1 flex items-center gap-2 h-11 px-4 bg-[var(--bg-subtle)] border border-transparent rounded-full focus-within:border-[var(--border-hairline)] transition-colors">
          <Search className="w-4 h-4 text-[var(--text-secondary)] shrink-0" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="搜索备注或分类..."
            enterKeyHint="search"
            autoComplete="off"
            spellCheck={false}
            aria-label="搜索历史账单"
            className="flex-1 min-w-0 bg-transparent text-[16px] text-[var(--text-primary)] placeholder:text-[var(--text-secondary)] focus:outline-none"
          />
          {query.length > 0 && (
            <button
              type="button"
              aria-label="清空搜索"
              onClick={() => {
                setQuery('');
                inputRef.current?.focus();
              }}
              className="relative before:content-[''] before:absolute before:-inset-3 w-5 h-5 rounded-full bg-black/15 dark:bg-white/20 flex items-center justify-center text-[var(--text-primary)] active:scale-90 transition-transform shrink-0"
            >
              <X className="w-3 h-3" strokeWidth={2.5} />
            </button>
          )}
        </div>

        <button
          type="button"
          onClick={onClose}
          className="text-[14px] font-semibold text-[var(--text-secondary)] active:text-[var(--text-primary)] px-1 py-2 shrink-0 transition-colors"
        >
          取消
        </button>
      </div>

      {/* Concise Match Summary Strip */}
      {trimmedQuery.length > 0 && searchResult.items.length > 0 && (
        <div className="flex items-center flex-wrap gap-x-2 gap-y-0.5 px-1 text-[13.5px] text-[var(--text-secondary)] tabular-nums">
          <span>共匹配 {searchResult.items.length} 笔</span>
          <span className="text-[var(--text-tertiary)]">·</span>
          <span>
            支出{' '}
            <span className="font-semibold text-[var(--text-primary)]">
              ¥{formatSmartAmount(searchResult.totalExpense)}
            </span>
          </span>
          <span className="text-[var(--text-tertiary)]">·</span>
          <span>
            收入{' '}
            <span className="font-semibold text-[var(--text-primary)]">
              ¥{formatSmartAmount(searchResult.totalIncome)}
            </span>
          </span>
        </div>
      )}
    </div>
  );

  return (
    <BottomSheet
      open={open}
      ariaLabel="全局搜索历史账单"
      onClose={onClose}
      header={header}
      heightClassName="h-[82vh] max-h-[82vh]"
    >
      {trimmedQuery.length === 0 ? (
        <div className="pt-1 space-y-4">
          {quickTags.length > 0 && (
            <div>
              <div className="text-[13px] font-semibold text-[var(--text-secondary)] mb-2.5 px-1">
                快捷查找
              </div>
              <div className="flex flex-wrap gap-2">
                {quickTags.map((tag) => (
                  <button
                    key={tag}
                    type="button"
                    onClick={() => setQuery(tag)}
                    className="px-3.5 py-1.5 rounded-full bg-[var(--bg-subtle)] text-[14px] font-medium text-[var(--text-primary)] active:scale-95 transition-all"
                  >
                    {tag}
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="rounded-[24px] bg-[var(--bg-subtle)] px-4 py-6 text-center">
            <p className="text-[13.5px] text-[var(--text-secondary)] tabular-nums">
              {transactions.length > 0
                ? `输入备注或分类名，检索全部 ${transactions.length} 笔历史账单`
                : '暂无历史账单记录'}
            </p>
          </div>
        </div>
      ) : searchResult.items.length === 0 ? (
        <div className="mt-2 rounded-[24px] bg-[var(--bg-subtle)] px-4 py-10 text-center space-y-2">
          <div className="w-10 h-10 mx-auto rounded-full bg-[var(--bg-surface)] border border-[var(--border-hairline)] flex items-center justify-center text-[var(--text-secondary)]">
            <Search className="w-4 h-4" />
          </div>
          <p className="text-[14px] text-[var(--text-secondary)]">
            未找到与「{trimmedQuery}」相关的账单
          </p>
        </div>
      ) : (
        <div className="space-y-2">
          {searchResult.items.map((tx) => {
            const cat = categoryMap.get(tx.categoryId);
            const catName = cat?.name ?? '未分类';
            const isIncome = tx.type === 'income';
            const noteText = tx.note.trim();
            const dateText = formatTransactionDate(tx.date, referenceYear);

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
                    <HighlightedText text={catName} query={trimmedQuery} />
                  </div>
                  <div className="text-[13.5px] text-[var(--text-secondary)] leading-tight truncate mt-0.5 tabular-nums">
                    <span>{dateText}</span>
                    {noteText && (
                      <>
                        <span className="mx-1 text-[var(--text-tertiary)]">·</span>
                        <span className="text-[var(--text-secondary)]">
                          <HighlightedText
                            text={noteText}
                            query={trimmedQuery}
                          />
                        </span>
                      </>
                    )}
                  </div>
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
