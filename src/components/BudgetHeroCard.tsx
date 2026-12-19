import { useState } from 'react';
import {
  formatMoney,
  type HomeExpenseRange,
  type HomeExpenseSummary,
} from '../core/budget';
import { RollingAmount } from './RollingAmount';

interface BudgetHeroCardProps {
  summary: HomeExpenseSummary;
}

const RANGE_OPTIONS: {
  id: HomeExpenseRange;
  shortLabel: string;
  ariaLabel: string;
}[] = [
  { id: 'day', shortLabel: '日', ariaLabel: '今日支出' },
  { id: 'week', shortLabel: '周', ariaLabel: '本周支出' },
  { id: 'month', shortLabel: '月', ariaLabel: '本月支出' },
];

export function BudgetHeroCard({ summary }: BudgetHeroCardProps) {
  // Always open on 'day' by default
  const [range, setRange] = useState<HomeExpenseRange>('day');

  const activeIndex = Math.max(
    0,
    RANGE_OPTIONS.findIndex((opt) => opt.id === range),
  );
  const currentTotalExpense = summary[range].totalExpense;
  const currentRangeLabel = RANGE_OPTIONS[activeIndex]?.ariaLabel ?? '支出';

  return (
    <section
      aria-label="支出概览"
      className="pt-[38px] pb-[42px] flex flex-col items-center justify-center overflow-visible"
    >
      {/* Unified Hero Stack with harmonic spacing (inner 23px < top 38px < bottom ~45px) */}
      <div className="w-full flex flex-col items-center justify-center overflow-visible">
        {/* First row: Naturally centered glazed ceramic bold label + porcelain-craft Day/Week/Month segmented pill */}
        <div className="flex items-center justify-center gap-2.5">
          <span className="nota-ceramic-label inline-block py-[2px] text-[17px] font-bold leading-none tracking-[0.01em] select-none">
            支出
          </span>

          <div
            role="tablist"
            aria-label="支出周期切换"
            className="nota-segmented-track relative grid grid-cols-3 p-[3px] rounded-full shrink-0"
          >
            <span
              aria-hidden="true"
              className="nota-segmented-thumb nota-reduced-transition pointer-events-none absolute top-[3px] bottom-[3px] left-[3px] w-[calc((100%-6px)/3)] rounded-full transition-transform duration-200 ease-out"
              style={{
                transform: `translate3d(${activeIndex * 100}%, 0, 0)`,
              }}
            />
            {RANGE_OPTIONS.map((opt) => {
              const isActive = range === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  aria-label={opt.ariaLabel}
                  onClick={() => setRange(opt.id)}
                  className={`nota-reduced-transition relative z-10 min-w-[44px] px-3 py-1 min-h-[34px] rounded-full text-[0.9375rem] font-bold leading-none flex items-center justify-center transition-colors duration-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-black/25 dark:focus-visible:ring-white/35 before:content-[''] before:absolute before:-inset-y-[5px] before:inset-x-0 ${
                    isActive
                      ? 'text-[var(--text-primary)]'
                      : 'text-[#636366] dark:text-[var(--text-secondary)]'
                  }`}
                >
                  {opt.shortLabel}
                </button>
              );
            })}
          </div>
        </div>

        {/* Second row: Oversized centered spending figure with optical descender trim (-mb-[10px]) for true A === B visual centering */}
        <div className="w-full mt-2.5 -mb-[10px] overflow-visible">
          <RollingAmount
            value={formatMoney(currentTotalExpense)}
            variant="hero"
            layoutGroupId="nota-home-hero-amount"
            ariaLabelPrefix={currentRangeLabel}
          />
        </div>
      </div>
    </section>
  );
}
