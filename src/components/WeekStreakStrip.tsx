import { Check } from 'lucide-react';
import type { WeekStreakDay } from '../core/budget';

interface WeekStreakStripProps {
  days: WeekStreakDay[];
}

export function WeekStreakStrip({ days }: WeekStreakStripProps) {
  const passedCount = days.filter((d) => d.status === 'passed').length;

  return (
    <section className="surface-card px-4 py-4">
      <div className="flex items-center justify-between mb-3 px-1">
        <h2 className="text-[15px] font-bold text-[var(--text-primary)]">本周节奏</h2>
        <span className="text-[12px] text-[var(--text-secondary)] tabular-nums">
          已达标 {passedCount} 天
        </span>
      </div>

      <div className="grid grid-cols-7 gap-1.5">
        {days.map((day) => {
          const isFutureOrOutside =
            day.status === 'future' || day.status === 'outside';

          return (
            <div key={day.date} className="flex flex-col items-center gap-1.5">
              <span
                className={`text-[11px] font-medium ${
                  day.isToday
                    ? 'text-[var(--text-primary)] font-bold'
                    : 'text-[var(--text-secondary)]'
                }`}
              >
                {day.weekdayLabel}
              </span>

              <div
                className={`relative w-9 h-9 rounded-full flex items-center justify-center text-[13px] tabular-nums transition-all ${
                  day.isToday
                    ? 'bg-[var(--accent-bg)] text-[var(--accent-text)] font-bold shadow-sm'
                    : isFutureOrOutside
                      ? 'bg-[var(--bg-subtle)] text-[var(--text-tertiary)]'
                      : 'bg-[var(--bg-subtle)] text-[var(--text-primary)] font-semibold'
                }`}
              >
                <span>{day.dayOfMonth}</span>

                {day.status === 'passed' && (
                  <span
                    aria-label="已达标"
                    className="absolute -bottom-0.5 -right-0.5 w-[15px] h-[15px] rounded-full bg-[var(--accent-bg)] text-[var(--accent-text)] flex items-center justify-center shadow-sm"
                  >
                    <Check className="w-2.5 h-2.5" strokeWidth={3} />
                  </span>
                )}

                {day.status === 'overspent' && (
                  <span
                    aria-label="已超支"
                    className="absolute -bottom-0.5 -right-0.5 w-[13px] h-[13px] rounded-full bg-[var(--text-tertiary)] border-2 border-[var(--bg-surface)] shadow-sm"
                  />
                )}
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
