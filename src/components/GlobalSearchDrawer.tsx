import { useEffect, useMemo, useRef, useState } from 'react';
import { Search, X } from 'lucide-react';
import type { Category, Transaction } from '../types/ledger';
import { formatSmartAmount, parseDateString } from '../core/budget';
import {
  extractQuickSearchTags,
  formatTransactionDateTime,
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
            className="bg-white/25 text-white rounded-[4px] px-0.5 font-semibold"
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
        <div className="flex-1 flex items-center gap-2 h-11 px-3.5 bg-white/[0.10] border border-white/[0.18] rounded-2xl focus-within:border-white/35 focus-within:bg-white/[0.13] transition-colors">
          <Search className="w-4 h-4 text-white/55 shrink-0" />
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
            className="flex-1 min-w-0 bg-transparent text-[14px] text-white placeholder:text-white/40 focus:outline-none"
          />
          {query.length > 0 && (
            <button
              type="button"
              aria-label="清空搜索"
              onClick={() => {
                setQuery('');
                inputRef.current?.focus();
              }}
              className="w-5 h-5 rounded-full bg-white/20 flex items-center justify-center text-white/90 active:scale-90 transition-transform shrink-0"
            >
              <X className="w-3 h-3" strokeWidth={2.5} />
            </button>
          )}
        </div>

        <button
          type="button"
          onClick={onClose}
          className="text-[13px] font-semibold text-white/70 active:text-white px-1 py-2 shrink-0 transition-colors"
        >
          取消
        </button>
      </div>

      {/* Concise Match Summary Strip */}
      {trimmedQuery.length > 0 && searchResult.items.length > 0 && (
        <div className="flex items-center flex-wrap gap-x-2 gap-y-0.5 px-1 text-[12px] text-white/60 tabular-nums">
          <span>共匹配 {searchResult.items.length} 笔</span>
          <span className="text-white/30">·</span>
          <span>
            支出{' '}
            <span className="font-bold text-white">
              ¥{formatSmartAmount(searchResult.totalExpense)}
            </span>
          </span>
          <span className="text-white/30">·</span>
          <span>
            收入{' '}
            <span className="font-bold text-[#86EFAC]">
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
              <div className="text-[12px] font-semibold text-white/50 mb-2.5 px-1">
                快捷查找
              </div>
              <div className="flex flex-wrap gap-2">
                {quickTags.map((tag) => (
                  <button
                    key={tag}
                    type="button"
                    onClick={() => setQuery(tag)}
                    className="px-3.5 py-1.5 rounded-full bg-white/[0.09] hover:bg-white/[0.15] border border-white/[0.14] text-[13px] font-medium text-white/90 active:scale-95 transition-all"
                  >
                    {tag}
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="bg-white/[0.05] border border-white/[0.08] rounded-[22px] px-4 py-6 text-center">
            <p className="text-[12.5px] text-white/50 tabular-nums">
              {transactions.length > 0
                ? `输入备注或分类名，检索全部 ${transactions.length} 笔历史账单`
                : '暂无历史账单记录'}
            </p>
          </div>
        </div>
      ) : searchResult.items.length === 0 ? (
        <div className="mt-2 bg-white/[0.06] border border-white/[0.09] rounded-[22px] px-4 py-10 text-center space-y-2">
          <div className="w-10 h-10 mx-auto rounded-full bg-white/[0.08] border border-white/[0.10] flex items-center justify-center text-white/45">
            <Search className="w-4 h-4" />
          </div>
          <p className="text-[13px] text-white/55">
            未找到与「{trimmedQuery}」相关的账单
          </p>
        </div>
      ) : (
        <div className="bg-white/[0.06] border border-white/[0.09] shadow-[inset_0_1px_0_rgba(255,255,255,0.08)] rounded-[22px] overflow-hidden divide-y divide-white/[0.08]">
          {searchResult.items.map((tx) => {
            const cat = categoryMap.get(tx.categoryId);
            const catName = cat?.name ?? '未分类';
            const isIncome = tx.type === 'income';
            const noteText = tx.note.trim();
            const dateTimeText = formatTransactionDateTime(tx, referenceYear);

            return (
              <button
                key={tx.id}
                type="button"
                onClick={() => onEditTransaction(tx)}
                className="w-full text-left px-3.5 py-3 flex items-center justify-between gap-3 active:bg-white/[0.08] transition-colors"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-10 h-10 rounded-[14px] bg-white/[0.10] border border-white/[0.08] flex items-center justify-center text-white shrink-0">
                    <CategoryIcon
                      name={cat?.icon ?? 'Tag'}
                      className="w-[18px] h-[18px]"
                    />
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span className="text-[15px] font-semibold text-white truncate">
                        <HighlightedText text={catName} query={trimmedQuery} />
                      </span>
                    </div>
                    <div className="text-[12px] text-white/50 truncate mt-0.5 tabular-nums">
                      <span>{dateTimeText}</span>
                      {noteText && (
                        <>
                          <span className="mx-1 text-white/30">·</span>
                          <span className="text-white/65">
                            <HighlightedText
                              text={noteText}
                              query={trimmedQuery}
                            />
                          </span>
                        </>
                      )}
                    </div>
                  </div>
                </div>

                <span
                  className={`text-[15px] font-bold tabular-nums shrink-0 ${
                    isIncome ? 'text-[#86EFAC]' : 'text-white'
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
