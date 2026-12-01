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

function StaggeredHeroAmount({
  amount,
  overspent = false,
}: {
  amount: number;
  overspent?: boolean;
}) {
  const formatted = formatSmartAmount(amount);
  const dotIdx = formatted.indexOf('.');
  const intPart = dotIdx >= 0 ? formatted.slice(0, dotIdx) : formatted;
  const decPart = dotIdx >= 0 ? formatted.slice(dotIdx) : '';

  const intSizeClass =
    intPart.length >= 7
      ? 'text-[36px]'
      : intPart.length >= 6
        ? 'text-[42px]'
        : 'text-[48px]';

  return (
    <div className="hero-legible flex items-baseline tabular-nums leading-none min-w-0">
      <span
        className={`text-[22px] font-bold leading-none mr-1 ${
          overspent ? 'text-[#FDA4AF]/75' : 'text-white/70'
        }`}
      >
        ¥
      </span>
      <span
        className={`${intSizeClass} font-extrabold leading-none tracking-tight ${
          overspent ? 'text-[#FDA4AF]' : 'text-white'
        }`}
      >
        {intPart}
      </span>
      {decPart && (
        <span
          className={`text-[22px] font-bold leading-none ml-0.5 ${
            overspent ? 'text-[#FDA4AF]/75' : 'text-white/70'
          }`}
        >
          {decPart}
        </span>
      )}
    </div>
  );
}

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
      {points.map((point) => {
        const ratio = point.inCycle ? point.expense / maxBarValue : 0;
        const heightPct =
          point.expense > 0
            ? Math.max(18, Math.min(100, Math.round(ratio * 100)))
            : 12;

        const barClass = !point.inCycle
          ? 'bg-white/10'
          : point.isToday
            ? 'bg-white shadow-[0_0_10px_rgba(255,255,255,0.65)]'
            : point.expense === 0
              ? 'bg-white/[0.15]'
              : 'bg-white/25';

        return (
          <div
            key={point.date}
            title={`${point.date} 支出 ¥${formatAmount(point.expense)}`}
            className="flex flex-col items-center justify-end h-full"
          >
            <div
              className={`w-[7px] rounded-full transition-all duration-300 ${barClass}`}
              style={{ height: `${heightPct}%` }}
            />
          </div>
        );
      })}
    </div>
  );
}

const HERO_CARD_CLASS =
  'hero-glass rounded-[28px] p-5 backdrop-blur-2xl backdrop-saturate-125 border border-white/30 shadow-[0_20px_50px_rgba(0,0,0,0.28),inset_0_1px_1px_rgba(255,255,255,0.38)]';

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
      <section className={HERO_CARD_CLASS}>
        {/* Top row: icon + title + pure white pearl monthly tx count pill */}
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <div className="w-7 h-7 rounded-full bg-white/[0.16] border border-white/[0.22] flex items-center justify-center text-white/95">
              <Wallet className="w-3.5 h-3.5" strokeWidth={2.1} />
            </div>
            <span className="hero-legible text-[14px] font-bold text-white/90">
              今日支出
            </span>
          </div>

          <span className="bg-white text-[var(--theme-ink)] rounded-full px-3 py-1 text-[12px] font-bold tracking-wide tabular-nums shadow-[0_4px_14px_rgba(0,0,0,0.2)]">
            本月 {monthSummary.monthTxCount} 笔
          </span>
        </div>

        {/* Main row: Today's spending staggered figure + 7-day mini bar chart */}
        <div className="mt-4 flex items-end justify-between gap-3">
          <div className="min-w-0 flex-1">
            <StaggeredHeroAmount amount={monthSummary.todayExpense} />
            <div className="mt-2.5">
              <p className="hero-legible text-[13px] font-semibold text-white/65 tabular-nums">
                昨天支出 ¥{formatSmartAmount(monthSummary.yesterdayExpense)}
              </p>
            </div>
          </div>

          <SevenDayBars
            points={monthSummary.last7DaysBars}
            maxBarValue={maxBarValue}
          />
        </div>

        {/* Bottom 2-column inset dark glass capsules */}
        <div className="mt-5 grid grid-cols-2 gap-2.5">
          <div className="flex items-baseline justify-between gap-2 bg-black/[0.16] border border-white/[0.14] rounded-[18px] px-3.5 py-2.5">
            <span className="hero-legible text-[12px] font-semibold text-white/65 shrink-0">
              本月支出
            </span>
            <span className="hero-legible text-[15px] font-bold tabular-nums text-white">
              ¥{formatAmount(monthSummary.monthExpense)}
            </span>
          </div>

          <div className="flex items-baseline justify-between gap-2 bg-black/[0.16] border border-white/[0.14] rounded-[18px] px-3.5 py-2.5">
            <span className="hero-legible text-[12px] font-semibold text-white/65 shrink-0">
              本月日均
            </span>
            <span className="hero-legible text-[15px] font-bold tabular-nums text-white">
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
          <p className="hero-legible text-[13px] font-bold text-[#86EFAC] tabular-nums flex items-center gap-1">
            <span className="text-[10px]">▲</span>
            <span>昨天为自己省了 ¥{formatAmount(ys.amount)}</span>
          </p>
        );
      case 'exact':
        return (
          <p className="hero-legible text-[13px] font-semibold text-white/65">
            昨天刚好卡点花完预算
          </p>
        );
      case 'overspent':
        return (
          <p className="hero-legible text-[13px] font-bold text-[#FDA4AF] tabular-nums flex items-center gap-1">
            <span className="text-[10px]">▼</span>
            <span>昨天多花了 ¥{formatAmount(Math.abs(ys.amount))}</span>
          </p>
        );
      case 'first_day':
        return (
          <p className="hero-legible text-[13px] font-semibold text-white/65">
            新周期第 1 天 · 开启省钱节奏
          </p>
        );
      case 'cycle_upcoming':
        return (
          <p className="hero-legible text-[13px] font-semibold text-white/65">
            将于 {cycle.startDate} 正式开始
          </p>
        );
      case 'cycle_ended':
        return (
          <button
            type="button"
            onClick={onStartNewCycle}
            className="hero-legible text-[13px] font-bold text-white underline underline-offset-4 decoration-white/40 active:opacity-75"
          >
            本周期已结束 · 开启新周期 →
          </button>
        );
    }
  };

  return (
    <section className={HERO_CARD_CLASS}>
      {/* Top row: icon + title + pure white pearl remaining days pill */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <div className="w-7 h-7 rounded-full bg-white/[0.16] border border-white/[0.22] flex items-center justify-center text-white/95">
            <Wallet className="w-3.5 h-3.5" strokeWidth={2.1} />
          </div>
          <span className="hero-legible text-[14px] font-bold text-white/90">
            {summary.cycleStatus === 'ended' ? '本周期已结束' : '今日支出'}
          </span>
        </div>

        <span className="bg-white text-[var(--theme-ink)] rounded-full px-3 py-1 text-[12px] font-bold tracking-wide tabular-nums shadow-[0_4px_14px_rgba(0,0,0,0.2)]">
          {summary.cycleStatus === 'ended'
            ? '已结束'
            : summary.cycleStatus === 'upcoming'
              ? `共 ${summary.totalDays} 天`
              : `剩 ${summary.remainingDays} 天`}
        </span>
      </div>

      {/* Main row: Today's spending staggered figure + 7-day mini bar chart */}
      <div className="mt-4 flex items-end justify-between gap-3">
        <div className="min-w-0 flex-1">
          <StaggeredHeroAmount
            amount={summary.todayExpense}
            overspent={isTodayOverspent}
          />
          <div className="mt-2.5">{renderYesterdayFeedback()}</div>
        </div>

        <SevenDayBars points={recent7Days} maxBarValue={maxBarValue} />
      </div>

      {/* Bottom 2-column inset dark glass capsules */}
      <div className="mt-5 grid grid-cols-2 gap-2.5">
        <div className="flex items-baseline justify-between gap-2 bg-black/[0.16] border border-white/[0.14] rounded-[18px] px-3.5 py-2.5">
          <span className="hero-legible text-[12px] font-semibold text-white/65 shrink-0">
            总剩余
          </span>
          <span
            className={`hero-legible text-[15px] font-bold tabular-nums ${
              isNegativeTotalRemaining ? 'text-[#FDA4AF]' : 'text-white'
            }`}
          >
            {isNegativeTotalRemaining ? '-¥' : '¥'}
            {formatAmount(Math.abs(summary.totalRemainingBudget))}
          </span>
        </div>

        <div className="flex items-baseline justify-between gap-2 bg-black/[0.16] border border-white/[0.14] rounded-[18px] px-3.5 py-2.5">
          <span className="hero-legible text-[12px] font-semibold text-white/65 shrink-0">
            日均可花
          </span>
          <span
            className={`hero-legible text-[15px] font-bold tabular-nums ${
              isNegativeAllowance ? 'text-[#FDA4AF]' : 'text-white'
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
