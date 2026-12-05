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

  const { symbolSizeClass, intSizeClass, decSizeClass } =
    intPart.length >= 10
      ? {
          symbolSizeClass: 'text-[22px]',
          intSizeClass: 'text-[40px]',
          decSizeClass: 'text-[24px]',
        }
      : intPart.length >= 8
        ? {
            symbolSizeClass: 'text-[26px]',
            intSizeClass: 'text-[48px]',
            decSizeClass: 'text-[28px]',
          }
        : intPart.length >= 7
          ? {
              symbolSizeClass: 'text-[30px]',
              intSizeClass: 'text-[56px]',
              decSizeClass: 'text-[32px]',
            }
          : intPart.length >= 6 && decPart
            ? {
                symbolSizeClass: 'text-[32px]',
                intSizeClass: 'text-[60px]',
                decSizeClass: 'text-[34px]',
              }
            : {
                symbolSizeClass: 'text-[36px]',
                intSizeClass: 'text-[68px]',
                decSizeClass: 'text-[38px]',
              };

  return (
    <div className="hero-legible mt-4 flex items-baseline justify-center tabular-nums leading-none min-w-0 max-w-full whitespace-nowrap">
      <span
        className={`${symbolSizeClass} font-bold leading-none mr-1 text-white/65 shrink-0`}
      >
        ¥
      </span>
      <span
        className={`${intSizeClass} leading-none font-extrabold text-white tracking-tight tabular-nums truncate`}
      >
        {intPart}
      </span>
      {decPart && (
        <span
          className={`${decSizeClass} font-bold leading-none text-white/70 tabular-nums shrink-0`}
        >
          {decPart}
        </span>
      )}
    </div>
  );
}

export function BudgetHeroCard({ summary }: BudgetHeroCardProps) {
  // Always open on 'day' by default
  const [range, setRange] = useState<HomeExpenseRange>('day');

  const activeIndex = Math.max(
    0,
    RANGE_OPTIONS.findIndex((opt) => opt.id === range),
  );
  const currentTotalExpense = summary[range].totalExpense;

  return (
    <section aria-label="支出概览" className="pt-8 pb-11">
      {/* First row: Naturally centered pure-text label + compact smoked-glass Day/Week/Month switcher */}
      <div className="flex items-center justify-center gap-3">
        <span className="hero-legible text-[16px] font-semibold text-white/75">
          支出
        </span>

        <div
          role="tablist"
          aria-label="支出周期切换"
          className="relative grid grid-cols-3 p-1 rounded-full bg-black/[0.22] backdrop-blur-md border border-white/[0.16] shadow-[inset_0_1px_0_rgba(255,255,255,0.10)] shrink-0"
        >
          <span
            aria-hidden="true"
            className="pointer-events-none absolute top-1 bottom-1 left-1 w-[calc((100%-8px)/3)] rounded-full bg-white/[0.26] border border-white/[0.34] shadow-[0_2px_8px_rgba(0,0,0,0.18),inset_0_1px_0_rgba(255,255,255,0.40)] transition-transform duration-200 ease-out"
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
                className={`relative z-10 px-3.5 py-1 min-h-[28px] rounded-full text-[13.5px] leading-none flex items-center justify-center transition-colors duration-200 focus:outline-none ${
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

      {/* Second row: Oversized centered pure-white tabular-nums spending figure */}
      <StaggeredHeroAmount amount={currentTotalExpense} />
    </section>
  );
}
