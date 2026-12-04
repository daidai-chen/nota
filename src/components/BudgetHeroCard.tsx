import { useState } from 'react';
import {
  formatSmartAmount,
  type HomeExpenseRange,
  type HomeExpenseSummary,
} from '../core/budget';

interface BudgetHeroCardProps {
  summary: HomeExpenseSummary;
}

const RANGE_OPTIONS: {
  id: HomeExpenseRange;
  shortLabel: string;
}[] = [
  { id: 'day', shortLabel: '日' },
  { id: 'week', shortLabel: '周' },
  { id: 'month', shortLabel: '月' },
];

function StaggeredHeroAmount({ amount }: { amount: number }) {
  const formatted = formatSmartAmount(amount);
  const dotIdx = formatted.indexOf('.');
  const intPart = dotIdx >= 0 ? formatted.slice(0, dotIdx) : formatted;
  const decPart = dotIdx >= 0 ? formatted.slice(dotIdx) : '';

  const intSizeClass =
    intPart.length >= 8
      ? 'text-[34px]'
      : intPart.length >= 7
        ? 'text-[38px]'
        : intPart.length >= 6
          ? 'text-[42px]'
          : 'text-[48px]';

  return (
    <div className="hero-legible flex items-baseline tabular-nums leading-none min-w-0">
      <span className="text-[22px] font-bold leading-none mr-1 text-white/70 shrink-0">
        ¥
      </span>
      <span
        className={`${intSizeClass} font-extrabold leading-none tracking-tight text-white truncate`}
      >
        {intPart}
      </span>
      {decPart && (
        <span className="text-[22px] font-bold leading-none ml-0.5 text-white/70 shrink-0">
          {decPart}
        </span>
      )}
    </div>
  );
}

const HERO_CARD_CLASS =
  'hero-glass rounded-[28px] p-5 backdrop-blur-2xl backdrop-saturate-125 border border-white/30 shadow-[0_20px_50px_rgba(0,0,0,0.28),inset_0_1px_1px_rgba(255,255,255,0.38)]';

export function BudgetHeroCard({ summary }: BudgetHeroCardProps) {
  // Always open on 'day' by default
  const [range, setRange] = useState<HomeExpenseRange>('day');

  const activeIndex = Math.max(
    0,
    RANGE_OPTIONS.findIndex((opt) => opt.id === range),
  );
  const currentTotalExpense = summary[range].totalExpense;

  return (
    <section className={HERO_CARD_CLASS}>
      {/* Top row: Fixed pure text title + compact smoked-glass Day/Week/Month switcher */}
      <div className="flex items-center justify-between gap-2">
        <span className="hero-legible text-[14px] font-bold text-white/90">
          支出
        </span>

        <div
          role="tablist"
          aria-label="支出周期切换"
          className="relative grid grid-cols-3 p-[3px] rounded-full bg-black/[0.22] backdrop-blur-md border border-white/[0.16] shadow-[inset_0_1px_0_rgba(255,255,255,0.10)] shrink-0"
        >
          <span
            aria-hidden="true"
            className="pointer-events-none absolute top-[3px] bottom-[3px] left-[3px] w-[calc((100%-6px)/3)] rounded-full bg-white/[0.26] border border-white/[0.34] shadow-[0_2px_8px_rgba(0,0,0,0.18),inset_0_1px_0_rgba(255,255,255,0.40)] transition-transform duration-200 ease-out"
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
                onClick={() => setRange(opt.id)}
                className={`relative z-10 w-[34px] h-[26px] rounded-full text-[12px] leading-none flex items-center justify-center transition-colors duration-200 focus:outline-none ${
                  isActive
                    ? 'text-white font-bold'
                    : 'text-white/60 hover:text-white/85 font-semibold'
                }`}
              >
                {opt.shortLabel}
              </button>
            );
          })}
        </div>
      </div>

      {/* Bottom row: Pure white staggered tabular-nums spending figure */}
      <div className="mt-4">
        <StaggeredHeroAmount amount={currentTotalExpense} />
      </div>
    </section>
  );
}
