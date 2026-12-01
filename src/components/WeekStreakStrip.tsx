import { Check } from 'lucide-react';
import type { WeekStreakDay } from '../core/budget';

interface WeekStreakStripProps {
  days: WeekStreakDay[];
}

export function WeekStreakStrip({ days }: WeekStreakStripProps) {
  const passedCount = days.filter((d) => d.status === 'passed').length;

  return (
    <section className="glass-card px-4 py-4">
      <div className="flex items-center justify-between mb-3 px-1">
        <h2 className="text-[15px] font-bold text-white">本周节奏</h2>
        <span className="text-[12px] text-white/60 tabular-nums">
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
                  day.isToday ? 'text-white font-bold' : 'text-white/55'
                }`}
              >
                {day.weekdayLabel}
              </span>

              <div
                className={`relative w-9 h-9 rounded-full flex items-center justify-center text-[13px] tabular-nums transition-all ${
                  day.isToday
                    ? 'bg-white text-[var(--theme-ink)] font-bold shadow-sm'
                    : isFutureOrOutside
                      ? 'bg-white/[0.06] border border-white/[0.08] text-white/40'
                      : 'bg-white/[0.12] border border-white/[0.14] text-white font-semibold'
                }`}
              >
                <span>{day.dayOfMonth}</span>

                {day.status === 'passed' && (
                  <span
                    aria-label="已达标"
                    className="absolute -bottom-0.5 -right-0.5 w-[15px] h-[15px] rounded-full bg-[#86EFAC] text-[var(--theme-ink)] flex items-center justify-center shadow-sm"
                  >
                    <Check className="w-2.5 h-2.5" strokeWidth={3} />
                  </span>
                )}

                {day.status === 'overspent' && (
                  <span
                    aria-label="已超支"
                    className="absolute -bottom-0.5 -right-0.5 w-[13px] h-[13px] rounded-full bg-[#FDA4AF] border-2 border-[#121524] shadow-sm"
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
