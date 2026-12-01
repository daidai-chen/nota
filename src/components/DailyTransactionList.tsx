import { useMemo } from 'react';
import type { Category, Transaction } from '../types/ledger';
import {
  formatSmartAmount,
  parseDateString,
  roundMoney,
} from '../core/budget';
import { CategoryIcon } from '../utils/icons';

const WEEKDAY_NAMES = ['日', '一', '二', '三', '四', '五', '六'] as const;

interface DailyTransactionListProps {
  transactions: Transaction[];
  categories: Category[];
  onEditTransaction: (tx: Transaction) => void;
  emptyText?: string;
}

function formatDailyGroupHeading(dateStr: string): string {
  const { year, month, day } = parseDateString(dateStr);
  const weekday = new Date(Date.UTC(year, month - 1, day)).getUTCDay();
  return `${month}月${day}日 周${WEEKDAY_NAMES[weekday]}`;
}

function formatTime(timestamp: number): string {
  const dt = new Date(timestamp);
  const hh = String(dt.getHours()).padStart(2, '0');
  const mm = String(dt.getMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
}

export function DailyTransactionList({
  transactions,
  categories,
  onEditTransaction,
  emptyText = '暂无账单记录，点击右上角 + 记一笔',
}: DailyTransactionListProps) {
  const categoryMap = useMemo(
    () => new Map(categories.map((c) => [c.id, c])),
    [categories],
  );

  const dailyGroups = useMemo(() => {
    const map = new Map<string, Transaction[]>();
    for (const tx of transactions) {
      const list = map.get(tx.date);
      if (list) {
        list.push(tx);
      } else {
        map.set(tx.date, [tx]);
      }
    }

    return Array.from(map.entries())
      .sort(([dateA], [dateB]) => (dateA < dateB ? 1 : -1))
      .map(([date, list]) => {
        const items = [...list].sort((a, b) => b.createdAt - a.createdAt);
        let expenseRaw = 0;
        let incomeRaw = 0;
        for (const tx of items) {
          if (tx.type === 'expense') {
            expenseRaw += tx.amount;
          } else if (tx.type === 'income') {
            incomeRaw += tx.amount;
          }
        }
        return {
          date,
          label: formatDailyGroupHeading(date),
          items,
          dayExpense: roundMoney(expenseRaw),
          dayIncome: roundMoney(incomeRaw),
        };
      });
  }, [transactions]);

  if (dailyGroups.length === 0) {
    return (
      <section aria-label="每日明细">
        <div className="bg-white/[0.06] backdrop-blur-xl border border-white/[0.09] shadow-[inset_0_1px_0_rgba(255,255,255,0.08)] rounded-[22px] px-4 py-7 text-center">
          <p className="text-[13px] text-white/55">{emptyText}</p>
        </div>
      </section>
    );
  }

  return (
    <section aria-label="每日明细" className="space-y-4">
      {dailyGroups.map((group) => (
        <div key={group.date} className="space-y-1.5">
          {/* Single-day header outside the card */}
          <div className="flex items-center justify-between px-1.5 text-[12px]">
            <span className="font-semibold text-white/60 tabular-nums">
              {group.label}
            </span>
            <div className="flex items-center gap-3 tabular-nums">
              <span className="text-white/60">
                支{' '}
                <span
                  className={
                    group.dayExpense > 0
                      ? 'font-semibold text-white/90'
                      : 'font-medium text-white/50'
                  }
                >
                  {group.dayExpense > 0
                    ? `¥${formatSmartAmount(group.dayExpense)}`
                    : '0'}
                </span>
              </span>
              <span className="text-white/60">
                收{' '}
                <span
                  className={
                    group.dayIncome > 0
                      ? 'font-semibold text-white/90'
                      : 'font-medium text-white/50'
                  }
                >
                  {group.dayIncome > 0
                    ? `¥${formatSmartAmount(group.dayIncome)}`
                    : '0'}
                </span>
              </span>
            </div>
          </div>

          {/* Merged dark smoked glass card for the day's transactions */}
          <div className="bg-white/[0.06] backdrop-blur-xl border border-white/[0.09] shadow-[inset_0_1px_0_rgba(255,255,255,0.08)] rounded-[22px] overflow-hidden divide-y divide-white/[0.08]">
            {group.items.map((tx) => {
              const cat = categoryMap.get(tx.categoryId);
              const isIncome = tx.type === 'income';
              const timeText = formatTime(tx.createdAt);
              const noteText = tx.note.trim();
              const metaText = noteText ? `${timeText} · ${noteText}` : timeText;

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
                      <div className="text-[15px] font-semibold text-white truncate">
                        {cat?.name ?? '未分类'}
                      </div>
                      <div className="text-[12px] text-white/50 truncate mt-0.5 tabular-nums">
                        {metaText}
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
        </div>
      ))}
    </section>
  );
}
