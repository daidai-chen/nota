import { useState } from 'react';
import {
  formatSmartAmount,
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
      className="min-h-[270px] flex flex-col items-center justify-center overflow-visible"
    >
      {/* Unified Hero Stack centered 1:1 between top year-month and first daily card */}
      <div className="w-full flex flex-col items-center justify-center overflow-visible">
        {/* First row: Naturally centered pure-text label + compact Day/Week/Month segmented pill */}
        <div className="flex items-center justify-center gap-3">
          <span className="text-[16px] font-semibold text-[var(--text-secondary)]">
            支出
          </span>

          <div
            role="tablist"
            aria-label="支出周期切换"
            className="relative grid grid-cols-3 p-1 rounded-full bg-[#E5E5EA] dark:bg-[#1C1C1E] border border-black/[0.04] dark:border-white/[0.06] shrink-0"
          >
            <span
              aria-hidden="true"
              className="nota-reduced-transition pointer-events-none absolute top-1 bottom-1 left-1 w-[calc((100%-8px)/3)] rounded-full bg-[#FFFFFF] dark:bg-[#2C2C2E] shadow-[0_2px_8px_rgba(17,19,21,0.10)] dark:shadow-[0_2px_8px_rgba(0,0,0,0.35)] transition-transform duration-200 ease-out"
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
                  className={`nota-reduced-transition relative z-10 min-w-[44px] px-3.5 py-1 min-h-[34px] rounded-full text-[13.5px] leading-none flex items-center justify-center transition-colors duration-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-black/25 dark:focus-visible:ring-white/35 before:content-[''] before:absolute before:-inset-y-[5px] before:inset-x-0 ${
                    isActive
                      ? 'text-[var(--text-primary)] font-bold'
                      : 'text-[var(--text-secondary)] font-semibold'
                  }`}
                >
                  {opt.shortLabel}
                </button>
              );
            })}
          </div>
        </div>

        {/* Second row: Oversized centered spending figure with optical descender trim (-mb-[12px]) for true A === B visual centering */}
        <div className="w-full mt-2.5 -mb-[12px] overflow-visible">
          <RollingAmount
            value={formatSmartAmount(currentTotalExpense)}
            variant="hero"
            layoutGroupId="nota-home-hero-amount"
            ariaLabelPrefix={currentRangeLabel}
          />
        </div>
      </div>
    </section>
  );
}
