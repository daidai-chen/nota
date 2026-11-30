import { Wallet } from 'lucide-react';
import type { BudgetCycle } from '../types/ledger';
import {
  formatAmount,
  formatSmartAmount,
  type BudgetSummary,
  type DailyBarPoint,
  type MonthSummary,
} from '../core/budget';

type BudgetHeroCardProps =
  | {
      mode?: 'budget';
      cycle: BudgetCycle;
      summary: BudgetSummary;
      recent7Days: DailyBarPoint[];
      onStartNewCycle?: () => void;
    }
  | {
      mode: 'simple';
      monthSummary: MonthSummary;
    };

function SevenDayBars({
  points,
  maxBarValue,
}: {
  points: DailyBarPoint[];
  maxBarValue: number;
}) {
  return (
    <div
      className="flex items-end gap-[6px] h-[54px] pb-0.5 shrink-0"
      aria-label="近 7 日消费趋势"
    >
      {points.map((point, index) => {
        const ratio = point.inCycle ? point.expense / maxBarValue : 0;
        const heightPct =
          point.expense > 0
            ? Math.max(18, Math.min(100, Math.round(ratio * 100)))
            : 12;
        const isDarkBar = point.isToday || index % 2 === 1;
        const barColor = !point.inCycle
          ? 'bg-[#111315]/10'
          : point.expense === 0
            ? 'bg-white/80 border border-[#111315]/10'
            : isDarkBar
              ? 'bg-[#111315]'
              : 'bg-white/90 border border-white';

        return (
          <div
            key={point.date}
            title={`${point.date} 支出 ¥${formatAmount(point.expense)}`}
            className="flex flex-col items-center justify-end h-full"
          >
            <div
              className={`w-[7px] rounded-full transition-all duration-300 ${barColor}`}
              style={{ height: `${heightPct}%` }}
            />
          </div>
        );
      })}
    </div>
  );
}

export function BudgetHeroCard(props: BudgetHeroCardProps) {
  if (props.mode === 'simple') {
    const { monthSummary } = props;
    const maxBarValue = Math.max(
      1,
      ...monthSummary.last7DaysBars.map((p) => p.expense),
      monthSummary.monthDailyAverage > 0
        ? monthSummary.monthDailyAverage * 0.8
        : 1,
    );

    return (
      <section className="glass-card p-5">
        {/* Top row: icon + title + monthly tx count pill */}
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <div className="w-7 h-7 rounded-full bg-white/80 flex items-center justify-center text-[#111315]">
              <Wallet className="w-3.5 h-3.5" strokeWidth={2} />
            </div>
            <span className="text-[14px] font-medium text-[#5C6B73]">
              今日支出
            </span>
          </div>

          <span className="bg-[#111315] text-white rounded-full px-3 py-1 text-[12px] font-medium tracking-wide tabular-nums">
            本月 {monthSummary.monthTxCount} 笔
          </span>
        </div>

        {/* Main row: Today's spending figure (always charcoal black) + 7-day mini bar chart */}
        <div className="mt-4 flex items-end justify-between gap-3">
          <div className="min-w-0 flex-1">
            <div className="text-[38px] leading-[1.08] font-bold tracking-tight tabular-nums text-[#111315]">
              ¥{formatSmartAmount(monthSummary.todayExpense)}
            </div>
            <div className="mt-2">
              <p className="text-[13px] font-medium text-[#5C6B73] tabular-nums">
                昨天支出 ¥{formatSmartAmount(monthSummary.yesterdayExpense)}
              </p>
            </div>
          </div>

          <SevenDayBars
            points={monthSummary.last7DaysBars}
            maxBarValue={maxBarValue}
          />
        </div>

        {/* Bottom subtle divider + Month Expense & Month Daily Average */}
        <div className="mt-5 pt-3.5 border-t border-[#111315]/[0.08] grid grid-cols-2 gap-3">
          <div className="flex items-baseline justify-between bg-white/45 rounded-2xl px-3.5 py-2.5">
            <span className="text-[12px] text-[#5C6B73]">本月支出</span>
            <span className="text-[15px] font-semibold tabular-nums text-[#111315]">
              ¥{formatAmount(monthSummary.monthExpense)}
            </span>
          </div>

          <div className="flex items-baseline justify-between bg-white/45 rounded-2xl px-3.5 py-2.5">
            <span className="text-[12px] text-[#5C6B73]">本月日均</span>
            <span className="text-[15px] font-semibold tabular-nums text-[#111315]">
              ¥{formatAmount(monthSummary.monthDailyAverage)}
            </span>
          </div>
        </div>
      </section>
    );
  }

  const { cycle, summary, recent7Days, onStartNewCycle } = props;
  const maxBarValue = Math.max(
    1,
    ...recent7Days.map((p) => p.expense),
    summary.todayAllowance > 0 ? summary.todayAllowance * 0.8 : 1,
  );

  const isNegativeAllowance = summary.todayAllowance < 0;
  const isNegativeTotalRemaining = summary.totalRemainingBudget < 0;
  const isTodayOverspent =
    summary.cycleStatus === 'active' &&
    summary.todayExpense > 0 &&
    summary.todayExpense > summary.todayAllowance;

  const renderYesterdayFeedback = () => {
    const ys = summary.yesterdaySaving;
    switch (ys.status) {
      case 'saved':
        return (
          <p className="text-[13px] font-medium text-[#1E7E4E] tabular-nums flex items-center gap-1">
            <span>▲</span>
            <span>昨天为自己省了 ¥{formatAmount(ys.amount)}</span>
          </p>
        );
      case 'exact':
        return (
          <p className="text-[13px] font-medium text-[#5C6B73]">
            昨天刚好卡点花完预算
          </p>
        );
      case 'overspent':
        return (
          <p className="text-[13px] font-medium text-[#C85A4A] tabular-nums flex items-center gap-1">
            <span>▼</span>
            <span>昨天多花了 ¥{formatAmount(Math.abs(ys.amount))}</span>
          </p>
        );
      case 'first_day':
        return (
          <p className="text-[13px] font-medium text-[#5C6B73]">
            新周期第 1 天 · 开启省钱节奏
          </p>
        );
      case 'cycle_upcoming':
        return (
          <p className="text-[13px] font-medium text-[#5C6B73]">
            将于 {cycle.startDate} 正式开始
          </p>
        );
      case 'cycle_ended':
        return (
          <button
            type="button"
            onClick={onStartNewCycle}
            className="text-[13px] font-medium text-[#111315] underline underline-offset-4 decoration-[#111315]/30 active:opacity-70"
          >
            本周期已结束 · 开启新周期 →
          </button>
        );
    }
  };

  return (
    <section className="glass-card p-5">
      {/* Top row: icon + title + remaining days pill */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <div className="w-7 h-7 rounded-full bg-white/80 flex items-center justify-center text-[#111315]">
            <Wallet className="w-3.5 h-3.5" strokeWidth={2} />
          </div>
          <span className="text-[14px] font-medium text-[#5C6B73]">
            {summary.cycleStatus === 'ended' ? '本周期已结束' : '今日支出'}
          </span>
        </div>

        <span className="bg-[#111315] text-white rounded-full px-3 py-1 text-[12px] font-medium tracking-wide tabular-nums">
          {summary.cycleStatus === 'ended'
            ? '已结束'
            : summary.cycleStatus === 'upcoming'
              ? `共 ${summary.totalDays} 天`
              : `剩 ${summary.remainingDays} 天`}
        </span>
      </div>

      {/* Main row: Today's spending figure + 7-day mini bar chart */}
      <div className="mt-4 flex items-end justify-between gap-3">
        <div className="min-w-0 flex-1">
          <div
            className={`text-[38px] leading-[1.08] font-bold tracking-tight tabular-nums ${
              isTodayOverspent ? 'text-[#C85A4A]' : 'text-[#111315]'
            }`}
          >
            ¥{formatSmartAmount(summary.todayExpense)}
          </div>
          <div className="mt-2">{renderYesterdayFeedback()}</div>
        </div>

        <SevenDayBars points={recent7Days} maxBarValue={maxBarValue} />
      </div>

      {/* Bottom subtle divider + Total Remaining & Daily Allowance */}
      <div className="mt-5 pt-3.5 border-t border-[#111315]/[0.08] grid grid-cols-2 gap-3">
        <div className="flex items-baseline justify-between bg-white/45 rounded-2xl px-3.5 py-2.5">
          <span className="text-[12px] text-[#5C6B73]">总剩余</span>
          <span
            className={`text-[15px] font-semibold tabular-nums ${
              isNegativeTotalRemaining ? 'text-[#C85A4A]' : 'text-[#111315]'
            }`}
          >
            {isNegativeTotalRemaining ? '-¥' : '¥'}
            {formatAmount(Math.abs(summary.totalRemainingBudget))}
          </span>
        </div>

        <div className="flex items-baseline justify-between bg-white/45 rounded-2xl px-3.5 py-2.5">
          <span className="text-[12px] text-[#5C6B73]">日均可花</span>
          <span
            className={`text-[15px] font-semibold tabular-nums ${
              isNegativeAllowance ? 'text-[#C85A4A]' : 'text-[#111315]'
            }`}
          >
            {isNegativeAllowance ? '-¥' : '¥'}
            {formatAmount(Math.abs(summary.todayAllowance))}
          </span>
        </div>
      </div>
    </section>
  );
}
