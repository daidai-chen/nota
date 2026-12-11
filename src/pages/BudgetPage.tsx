import { useMemo, useState } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import {
  CalendarRange,
  ChevronDown,
  ChevronRight,
  Plus,
  RotateCw,
} from 'lucide-react';
import type {
  BudgetCycle,
  BudgetPeriod,
  BudgetRule,
  Category,
  Transaction,
} from '../types/ledger';
import {
  addDays,
  diffDays,
  formatCycleRangeName,
  formatSmartAmount,
  roundMoney,
} from '../core/budget';
import {
  createImplicitCycleBudgetRule,
  getBudgetRuleSnapshot,
  isImplicitCycleBudgetRule,
  type BudgetRuleSnapshot,
} from '../core/budgetRules';
import { getSmartBudgetInsight } from '../core/budgetSmart';
import { buildSquircleMaskDataUri } from '../core/squircle';
import { CategoryIcon, getCategoryBadgeBg } from '../utils/icons';
import {
  BudgetFormDrawer,
  type BudgetFormPreset,
} from '../components/BudgetFormDrawer';
import { BudgetDetailDrawer } from '../components/BudgetDetailDrawer';
import { CycleManageDrawer } from '../components/CycleManageDrawer';
import { RollingAmount } from '../components/RollingAmount';
import { SquircleSurface } from '../components/SquircleSurface';

interface BudgetPageProps {
  today: string;
  cycles: BudgetCycle[];
  activeCycle: BudgetCycle | null;
  categories: Category[];
  transactions: Transaction[];
  budgetRules: BudgetRule[];
  onSelectCycle: (cycleId: string) => void;
  onCreateCycle: (payload: { startDate: string; endDate: string }) => void;
  onDeleteCycle: (cycleId: string) => void;
  onSaveBudgetRule: (payload: {
    id?: string;
    categoryId: string | null;
    period: BudgetPeriod;
    amount: number;
    startDay: number;
    rollover: boolean;
    customStartDate?: string;
    customEndDate?: string;
  }) => void;
  onDeleteBudgetRule: (id: string) => void;
  onEditTransaction: (tx: Transaction) => void;
  onDuplicateTransaction: (tx: Transaction) => void;
  onDeleteTransaction: (id: string) => void;
}

/**
 * Concentric iOS 26 continuous-curvature geometry unified with HomePage & StatsPage:
 * Outer SquircleSurface radius (36px) - card inset (18px) -> inner Emoji badge radius (17px).
 */
const CARD_SQUIRCLE_RADIUS = 36;
const BADGE_SIZE = 44;
const BADGE_RADIUS = 17;
const BADGE_SQUIRCLE_MASK = buildSquircleMaskDataUri(
  BADGE_SIZE,
  BADGE_SIZE,
  BADGE_RADIUS,
);

function PaceProgressBar({
  spentRatio,
  paceRatio,
  isOverBudget,
  compact = false,
}: {
  spentRatio: number;
  paceRatio: number;
  isOverBudget: boolean;
  compact?: boolean;
}) {
  const clampedSpent = Math.min(1, Math.max(0, spentRatio));
  const clampedPace = Math.min(1, Math.max(0, paceRatio));
  const fillPercent = isOverBudget ? 100 : clampedSpent * 100;

  return (
    <div className={`relative ${compact ? 'pt-[7px]' : 'pt-[9px]'}`}>
      {/* Sharp Monochrome Pace Indicator Triangle above outer track edge */}
      <span
        aria-hidden="true"
        className="pointer-events-none absolute top-0 -translate-x-1/2 flex items-center justify-center text-[var(--accent-bg)]"
        style={{ left: `${clampedPace * 100}%` }}
      >
        <svg
          width={compact ? '7' : '8'}
          height={compact ? '4.5' : '5'}
          viewBox="0 0 8 5"
          fill="none"
          className="block"
        >
          <path d="M4 5L0 0H8L4 5Z" fill="currentColor" />
        </svg>
      </span>

      {/* High-Contrast Track Groove (L1 #E5E5EA / D1 #2C2C2E) */}
      <div
        className={`w-full rounded-full bg-[var(--track-bg)] relative overflow-hidden ${
          compact ? 'h-[5px]' : 'h-[7px]'
        }`}
      >
        {/* Spent Fill: Monochrome Accent normally, restrained Crimson when overbudget */}
        <div
          className={`nota-reduced-transition h-full rounded-full transition-all duration-300 ease-out ${
            isOverBudget ? 'bg-[var(--budget-over)]' : 'bg-[var(--accent-bg)]'
          }`}
          style={{ width: `${fillPercent}%` }}
        />
      </div>
    </div>
  );
}

function getDaysBadgeText(snapshot: BudgetRuleSnapshot): string {
  if (snapshot.status === 'ended') return '已结束';
  if (snapshot.status === 'upcoming') return `共 ${snapshot.totalDays} 天`;
  return `还剩 ${snapshot.remainingDays} 天`;
}

export function BudgetPage({
  today,
  cycles,
  activeCycle,
  categories,
  transactions,
  budgetRules,
  onSelectCycle,
  onCreateCycle,
  onDeleteCycle,
  onSaveBudgetRule,
  onDeleteBudgetRule,
  onEditTransaction,
  onDuplicateTransaction,
  onDeleteTransaction,
}: BudgetPageProps) {
  const prefersReducedMotion = useReducedMotion() ?? false;
  const [formOpen, setFormOpen] = useState(false);
  const [editingRule, setEditingRule] = useState<BudgetRule | null>(null);
  const [formPreset, setFormPreset] = useState<BudgetFormPreset | null>(null);
  const [detailRuleId, setDetailRuleId] = useState<string | null>(null);
  const [cycleDrawerOpen, setCycleDrawerOpen] = useState(false);

  const categoryMap = useMemo(
    () => new Map(categories.map((c) => [c.id, c])),
    [categories],
  );

  // Explicit total budget rule takes priority; otherwise seamlessly inherit legacy activeCycle with initialBudget > 0
  const explicitTotalRule = useMemo(
    () => budgetRules.find((r) => r.categoryId === null) ?? null,
    [budgetRules],
  );

  const implicitCycleRule = useMemo(() => {
    if (explicitTotalRule) return null;
    if (activeCycle && activeCycle.initialBudget > 0) {
      return createImplicitCycleBudgetRule(activeCycle);
    }
    return null;
  }, [explicitTotalRule, activeCycle]);

  const totalRule = explicitTotalRule ?? implicitCycleRule;

  const totalSnapshot = useMemo(() => {
    if (!totalRule) return null;
    return getBudgetRuleSnapshot(totalRule, transactions, today, 0, {
      cycles,
      activeCycleId: activeCycle?.id ?? null,
      useCycleInitialBudget: isImplicitCycleBudgetRule(totalRule),
    });
  }, [totalRule, transactions, today, cycles, activeCycle]);

  const totalInsight = useMemo(() => {
    if (!totalRule || !totalSnapshot) return null;
    return getSmartBudgetInsight({
      rule: totalRule,
      snapshot: totalSnapshot,
      today,
      categories,
    });
  }, [totalRule, totalSnapshot, today, categories]);

  // One-tap renewal payload when the active living-expense cycle has already ended
  const endedCycleRenewal = useMemo(() => {
    if (!activeCycle || today <= activeCycle.endDate) return null;
    const days = Math.max(
      1,
      diffDays(activeCycle.startDate, activeCycle.endDate) + 1,
    );
    const startDate = addDays(activeCycle.endDate, 1);
    const endDate = addDays(startDate, days - 1);
    return { startDate, endDate, days };
  }, [activeCycle, today]);

  const categoryCards = useMemo(() => {
    return budgetRules
      .filter((r) => r.categoryId !== null)
      .map((rule) => {
        const snapshot = getBudgetRuleSnapshot(rule, transactions, today, 0, {
          cycles,
          activeCycleId: activeCycle?.id ?? null,
        });
        return {
          rule,
          category: rule.categoryId ? categoryMap.get(rule.categoryId) : undefined,
          snapshot,
        };
      })
      .filter(
        (
          item,
        ): item is {
          rule: BudgetRule;
          category: Category | undefined;
          snapshot: BudgetRuleSnapshot;
        } => item.snapshot !== null,
      );
  }, [budgetRules, transactions, today, cycles, activeCycle, categoryMap]);

  const activeDetailRule = useMemo(() => {
    if (!detailRuleId) return null;
    if (totalRule && totalRule.id === detailRuleId) return totalRule;
    return budgetRules.find((r) => r.id === detailRuleId) ?? null;
  }, [detailRuleId, totalRule, budgetRules]);

  const openCreateDrawer = (preset: BudgetFormPreset | null = null) => {
    setEditingRule(null);
    setFormPreset(preset);
    setFormOpen(true);
  };

  const openEditDrawer = (rule: BudgetRule) => {
    setEditingRule(rule);
    setFormPreset(null);
    setFormOpen(true);
  };

  // Compute StatsPage-aligned 3-column metrics strip for Total Budget Hero
  const heroMetrics = useMemo(() => {
    if (!totalSnapshot) return null;

    if (totalSnapshot.status === 'ended') {
      const avgDaily = roundMoney(
        totalSnapshot.spent / Math.max(1, totalSnapshot.totalDays),
      );
      return [
        {
          label: '共花费',
          value: `¥${formatSmartAmount(totalSnapshot.spent)}`,
          danger: false,
        },
        {
          label: totalSnapshot.remaining >= 0 ? '结余' : '超支',
          value: `¥${formatSmartAmount(Math.abs(totalSnapshot.remaining))}`,
          danger: totalSnapshot.remaining < 0,
        },
        {
          label: '日均花费',
          value: `¥${formatSmartAmount(avgDaily)}`,
          danger: false,
        },
      ];
    }

    const thirdMetric = (() => {
      if (totalInsight?.yesterdayStatus === 'saved') {
        return {
          label: '昨日省下',
          value: `¥${formatSmartAmount(totalInsight.yesterdaySaved ?? 0)}`,
          danger: false,
        };
      }
      if (totalInsight?.yesterdayStatus === 'overspent') {
        return {
          label: '昨日多花',
          value: `¥${formatSmartAmount(Math.abs(totalInsight.yesterdaySaved ?? 0))}`,
          danger: true,
        };
      }
      if (totalInsight?.yesterdayStatus === 'exact') {
        return {
          label: '昨日支出',
          value: '刚好卡点',
          danger: false,
        };
      }
      return {
        label: '预计花费',
        value: `~¥${formatSmartAmount(totalSnapshot.projectedExpense)}`,
        danger: false,
      };
    })();

    return [
      {
        label: '已花费',
        value: `¥${formatSmartAmount(totalSnapshot.spent)}`,
        danger: false,
      },
      {
        label: '每日可花',
        value:
          totalSnapshot.isOverBudget || totalSnapshot.remaining <= 0
            ? '¥0'
            : `¥${formatSmartAmount(totalSnapshot.dailyRemaining)}`,
        danger: false,
      },
      thirdMetric,
    ];
  }, [totalSnapshot, totalInsight]);

  return (
    <main className="min-h-screen max-w-[480px] mx-auto px-4 pt-[calc(env(safe-area-inset-top)+18px)] pb-[calc(env(safe-area-inset-bottom)+104px)] overflow-visible">
      <h1 className="sr-only">预算</h1>

      {/* Top Bar: 46px Tactile Glass Orbs & Pill — pixel-locked with StatsPage */}
      <header className="relative z-30 flex items-center justify-between gap-2.5 px-0.5 pt-3">
        {/* Left symmetric spacer matching 46px right orb for true optical centering */}
        <div className="w-[46px] h-[46px] shrink-0" aria-hidden="true" />

        {/* Centered Living-Expense Cycle Liquid Glass Pill (46px height, Semibold label) */}
        <div className="min-w-0 flex-1 flex justify-center">
          <motion.button
            type="button"
            aria-label={activeCycle ? '切换或新建生活费周期' : '设置生活费周期'}
            onClick={() => setCycleDrawerOpen(true)}
            whileTap={prefersReducedMotion ? undefined : { scale: 0.96 }}
            transition={{ type: 'spring', stiffness: 520, damping: 28 }}
            className="nota-glass-pill h-[46px] px-5 rounded-full inline-flex items-center justify-center gap-1.5 text-[15px] font-semibold text-[var(--text-primary)] tracking-tight tabular-nums max-w-full focus:outline-none focus-visible:ring-2 focus-visible:ring-black/25 dark:focus-visible:ring-white/35"
          >
            {activeCycle && (
              <CalendarRange
                className="w-4 h-4 text-[var(--text-secondary)] shrink-0"
                strokeWidth={1.9}
                aria-hidden="true"
              />
            )}
            <span className="truncate">
              {activeCycle
                ? activeCycle.name ||
                  formatCycleRangeName(
                    activeCycle.startDate,
                    activeCycle.endDate,
                  )
                : '+ 设置生活费周期'}
            </span>
            {activeCycle && (
              <ChevronDown
                className="w-3.5 h-3.5 text-[var(--text-secondary)] shrink-0"
                strokeWidth={2.1}
                aria-hidden="true"
              />
            )}
          </motion.button>
        </div>

        {/* Top-Right 46px Liquid Glass '+' Orb aligned with StatsPage Search Orb */}
        <motion.button
          type="button"
          aria-label="新建预算"
          onClick={() => openCreateDrawer(null)}
          whileTap={prefersReducedMotion ? undefined : { scale: 0.92 }}
          transition={{ type: 'spring', stiffness: 520, damping: 28 }}
          className="nota-glass-orb relative w-[46px] h-[46px] rounded-full text-[var(--text-primary)] flex items-center justify-center shrink-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-black/25 dark:focus-visible:ring-white/35"
        >
          <Plus className="w-[20px] h-[20px]" strokeWidth={2} />
        </motion.button>
      </header>

      <div className="space-y-4">
        {/* Warm Solid Focus Overview aligned with HomePage & StatsPage Hero Weight & Rhythm */}
        <section
          aria-label="总预算概览"
          className="pt-5 pb-3 flex flex-col items-center text-center overflow-visible"
        >
          {totalRule && totalSnapshot ? (
            <div className="w-full overflow-visible">
              <button
                type="button"
                onClick={() => setDetailRuleId(totalRule.id)}
                className="w-full text-center flex flex-col items-center rounded-[24px] overflow-visible active:opacity-75 transition-opacity duration-150 focus:outline-none focus-visible:ring-2 focus-visible:ring-black/20 dark:focus-visible:ring-white/30"
              >
                {/* Eyebrow aligned with StatsPage ("总支出" 14.5px font-medium) */}
                <div className="inline-flex items-center justify-center gap-1.5 text-[14.5px] font-medium text-[var(--text-secondary)] tabular-nums leading-none">
                  <span>总预算</span>
                  <span aria-hidden="true" className="text-[var(--text-tertiary)]">
                    ·
                  </span>
                  <span>{getDaysBadgeText(totalSnapshot)}</span>
                </div>

                {/* Grounded RollingAmount Hero (52px font-medium, 42px symbol — identical to StatsPage) */}
                <div className="w-full mt-2 overflow-visible">
                  <RollingAmount
                    value={formatSmartAmount(
                      totalSnapshot.isOverBudget
                        ? Math.abs(totalSnapshot.remaining)
                        : totalSnapshot.remaining,
                    )}
                    variant="budgetHero"
                    tone={totalSnapshot.isOverBudget ? 'danger' : 'primary'}
                    layoutGroupId="nota-budget-hero-amount"
                    ariaLabelPrefix={
                      totalSnapshot.isOverBudget ? '总预算已超支' : '总预算剩余'
                    }
                  />
                </div>

                {/* Status Subtitle aligned with StatsPage comparison caption (12.5px font-medium) */}
                <p className="mt-1.5 text-[13px] font-medium tabular-nums leading-none">
                  {totalSnapshot.isOverBudget ? (
                    <>
                      <span className="text-[var(--budget-over)]">已超支</span>
                      <span className="text-[var(--text-tertiary)]">
                        {' '}
                        · 共 ¥{formatSmartAmount(totalSnapshot.effectiveBudget)}
                      </span>
                    </>
                  ) : (
                    <span className="text-[var(--text-tertiary)]">
                      剩余 · 共 ¥{formatSmartAmount(totalSnapshot.effectiveBudget)}
                    </span>
                  )}
                </p>

                {/* Slender Monochrome Pace Progress Bar */}
                <div className="mt-4 w-full px-1">
                  <PaceProgressBar
                    spentRatio={totalSnapshot.spentRatio}
                    paceRatio={totalSnapshot.paceRatio}
                    isOverBudget={totalSnapshot.isOverBudget}
                  />
                </div>

                {/* 4-State Concrete-Yuan Diagnosis Micro-Copy */}
                {totalInsight && (
                  <p
                    className={`mt-2 text-[12.5px] font-medium tabular-nums leading-snug text-center ${
                      totalInsight.diagnosisTone === 'over'
                        ? 'text-[var(--budget-over)]'
                        : 'text-[var(--text-secondary)]'
                    }`}
                  >
                    {totalInsight.diagnosisText}
                  </p>
                )}

                {/* Grounded 3-Column Metrics Strip identical to StatsPage (Income · Balance · Daily Avg) */}
                {heroMetrics && (
                  <div className="mt-5 w-full grid grid-cols-3 divide-x divide-[var(--border-hairline)]">
                    {heroMetrics.map((metric) => (
                      <div
                        key={metric.label}
                        className="px-2 flex flex-col items-center min-w-0"
                      >
                        <span className="text-[12.5px] font-medium text-[var(--text-tertiary)] leading-none">
                          {metric.label}
                        </span>
                        <span
                          className={`font-num mt-1.5 text-[16px] font-semibold tabular-nums leading-none truncate max-w-full ${
                            metric.danger
                              ? 'text-[var(--budget-over)]'
                              : 'text-[var(--text-primary)]'
                          }`}
                        >
                          {metric.value}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </button>

              {/* Cycle-Ended One-Tap Renewal Liquid Glass Micro-Pill */}
              {endedCycleRenewal && (
                <div className="mt-4 flex justify-center">
                  <motion.button
                    type="button"
                    onClick={() =>
                      onCreateCycle({
                        startDate: endedCycleRenewal.startDate,
                        endDate: endedCycleRenewal.endDate,
                      })
                    }
                    whileTap={prefersReducedMotion ? undefined : { scale: 0.96 }}
                    transition={{ type: 'spring', stiffness: 520, damping: 28 }}
                    className="nota-glass-pill relative before:content-[''] before:absolute before:-inset-y-1 before:inset-x-0 h-9 px-4 rounded-full inline-flex items-center gap-1.5 text-[13px] font-medium text-[var(--text-primary)] focus:outline-none focus-visible:ring-2 focus-visible:ring-black/25 dark:focus-visible:ring-white/35"
                  >
                    <RotateCw
                      className="w-3.5 h-3.5 text-[var(--text-secondary)] shrink-0"
                      strokeWidth={1.9}
                      aria-hidden="true"
                    />
                    <span>周期已结束 · 一键沿用续期</span>
                  </motion.button>
                </div>
              )}
            </div>
          ) : (
            /* Restrained Frameless Empty State aligned with HomePage & StatsPage warmth */
            <div className="py-5 px-2 flex flex-col items-center text-center">
              <span className="text-[14.5px] font-medium text-[var(--text-secondary)] leading-none">
                总预算
              </span>
              <p className="mt-3 text-[22px] font-semibold text-[var(--text-primary)] tracking-tight leading-snug">
                尚未设定总预算
              </p>
              <p className="mt-1.5 text-[13.5px] font-normal text-[var(--text-secondary)] leading-relaxed max-w-[260px]">
                设定每期总支出上限，实时对照消费节奏与时间进度
              </p>
              <button
                type="button"
                onClick={() => openCreateDrawer({ categoryId: null })}
                className="mt-4 relative before:content-[''] before:absolute before:-inset-y-0.5 before:inset-x-0 h-10 px-5 rounded-full bg-[var(--accent-bg)] text-[var(--accent-text)] text-[14px] font-semibold active:scale-95 transition-transform focus:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-black/30 dark:focus-visible:ring-white/40"
              >
                设定总预算
              </button>

              {endedCycleRenewal && (
                <div className="mt-3.5 flex justify-center">
                  <motion.button
                    type="button"
                    onClick={() =>
                      onCreateCycle({
                        startDate: endedCycleRenewal.startDate,
                        endDate: endedCycleRenewal.endDate,
                      })
                    }
                    whileTap={prefersReducedMotion ? undefined : { scale: 0.96 }}
                    transition={{ type: 'spring', stiffness: 520, damping: 28 }}
                    className="nota-glass-pill relative before:content-[''] before:absolute before:-inset-y-1 before:inset-x-0 h-9 px-4 rounded-full inline-flex items-center gap-1.5 text-[13px] font-medium text-[var(--text-primary)] focus:outline-none focus-visible:ring-2 focus-visible:ring-black/25 dark:focus-visible:ring-white/35"
                  >
                    <RotateCw
                      className="w-3.5 h-3.5 text-[var(--text-secondary)] shrink-0"
                      strokeWidth={1.9}
                      aria-hidden="true"
                    />
                    <span>周期已结束 · 一键沿用续期</span>
                  </motion.button>
                </div>
              )}
            </div>
          )}
        </section>

        {/* Category Budgets Card — Unified Apple G2 radius=36 SquircleSurface + Open List matching Home & Stats */}
        <section aria-label="分类预算">
          {categoryCards.length > 0 ? (
            <SquircleSurface
              radius={CARD_SQUIRCLE_RADIUS}
              clipContent
              className="pt-5 pb-3"
            >
              {/* Card Header aligned with CategoryDistributionCard ("支出分布" 16.5px font-semibold) */}
              <div className="px-[18px] pb-2 flex items-center justify-between gap-2">
                <h2 className="text-[16.5px] font-semibold text-[var(--text-primary)] tracking-tight leading-none">
                  分类预算
                </h2>
                <span className="text-[13px] font-medium text-[var(--text-tertiary)] tabular-nums leading-none">
                  共 {categoryCards.length} 项
                </span>
              </div>

              {/* Open Frameless Category Rows matching CategoryDistributionCard & DailyTransactionList */}
              <div className="space-y-0.5">
                {categoryCards.map(({ rule, category, snapshot }) => (
                  <button
                    key={rule.id}
                    type="button"
                    onClick={() => setDetailRuleId(rule.id)}
                    className="relative w-full text-left px-[18px] py-3 flex items-center gap-3.5 active:opacity-65 transition-opacity duration-150 focus:outline-none focus-visible:bg-[var(--bg-subtle)]/70"
                  >
                    {/* Left: Concentric 44×44 (r=17) Morandi Squircle Emoji Badge */}
                    <div
                      className="category-badge-squircle w-[44px] h-[44px] rounded-[17px] flex items-center justify-center shrink-0"
                      style={{
                        backgroundColor: getCategoryBadgeBg(
                          category?.id,
                          category?.icon,
                        ),
                        WebkitMaskImage: BADGE_SQUIRCLE_MASK,
                        maskImage: BADGE_SQUIRCLE_MASK,
                        WebkitMaskSize: '100% 100%',
                        maskSize: '100% 100%',
                        WebkitMaskRepeat: 'no-repeat',
                        maskRepeat: 'no-repeat',
                      }}
                    >
                      <CategoryIcon
                        name={category?.icon}
                        className="text-[22px]"
                      />
                    </div>

                    {/* Middle: Semibold Category Name + Days Remaining + Pace Progress Bar + Spent/Total */}
                    <div className="flex-1 min-w-0">
                      <div className="flex items-baseline gap-2 mb-1 min-w-0">
                        <span className="text-[16px] font-semibold text-[var(--text-primary)] truncate leading-snug">
                          {category?.name ?? '未分类'}
                        </span>
                        <span className="text-[12.5px] font-medium text-[var(--text-tertiary)] tabular-nums shrink-0 leading-none">
                          {getDaysBadgeText(snapshot)}
                        </span>
                      </div>

                      <PaceProgressBar
                        spentRatio={snapshot.spentRatio}
                        paceRatio={snapshot.paceRatio}
                        isOverBudget={snapshot.isOverBudget}
                        compact
                      />

                      <div className="mt-1.5 text-[12px] font-normal text-[var(--text-tertiary)] tabular-nums truncate leading-none">
                        已花 ¥{formatSmartAmount(snapshot.spent)} · 共 ¥
                        {formatSmartAmount(snapshot.effectiveBudget)}
                      </div>
                    </div>

                    {/* Right: Semibold Remaining / Overbudget Readout + Subtle Chevron */}
                    <div className="flex items-center gap-1 shrink-0 tabular-nums">
                      <div className="text-right">
                        <div
                          className={`font-num text-[16.5px] font-semibold tracking-[-0.01em] leading-tight ${
                            snapshot.isOverBudget
                              ? 'text-[var(--budget-over)]'
                              : 'text-[var(--text-primary)]'
                          }`}
                        >
                          ¥
                          {formatSmartAmount(
                            snapshot.isOverBudget
                              ? Math.abs(snapshot.remaining)
                              : snapshot.remaining,
                          )}
                        </div>
                        <div
                          className={`mt-0.5 text-[11.5px] font-medium leading-none ${
                            snapshot.isOverBudget
                              ? 'text-[var(--budget-over)]'
                              : 'text-[var(--text-tertiary)]'
                          }`}
                        >
                          {snapshot.isOverBudget ? '已超支' : '剩余'}
                        </div>
                      </div>

                      <ChevronRight
                        className="w-4 h-4 text-[var(--text-tertiary)] shrink-0"
                        strokeWidth={1.85}
                        aria-hidden="true"
                      />
                    </div>
                  </button>
                ))}
              </div>
            </SquircleSurface>
          ) : (
            <SquircleSurface
              radius={CARD_SQUIRCLE_RADIUS}
              className="px-5 py-8 text-center flex flex-col items-center gap-3"
            >
              <p className="text-[0.9375rem] text-[var(--text-secondary)] leading-relaxed">
                还没有分类预算，轻点右上角 + 为餐饮、交通等分类单独设限
              </p>
              <button
                type="button"
                onClick={() => openCreateDrawer(null)}
                className="inline-flex items-center gap-1.5 h-10 px-4 rounded-full bg-[var(--accent-bg)] text-[var(--accent-text)] text-[0.875rem] font-semibold active:scale-95 transition-transform focus:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-black/30 dark:focus-visible:ring-white/50"
              >
                <Plus className="w-4 h-4" strokeWidth={2.4} aria-hidden="true" />
                <span>添加分类预算</span>
              </button>
            </SquircleSurface>
          )}
        </section>
      </div>

      {/* Living-Expense Cycle Management Drawer */}
      <CycleManageDrawer
        open={cycleDrawerOpen}
        today={today}
        cycles={cycles}
        activeCycleId={activeCycle?.id ?? null}
        onClose={() => setCycleDrawerOpen(false)}
        onSelectCycle={onSelectCycle}
        onCreateCycle={onCreateCycle}
        onDeleteCycle={onDeleteCycle}
      />

      {/* Structured Budget Form Drawer */}
      <BudgetFormDrawer
        open={formOpen}
        today={today}
        editingRule={editingRule}
        preset={formPreset}
        existingRules={budgetRules}
        categories={categories}
        transactions={transactions}
        activeCycle={activeCycle}
        onClose={() => {
          setFormOpen(false);
          setEditingRule(null);
          setFormPreset(null);
        }}
        onSave={onSaveBudgetRule}
      />

      {/* Budget Detail Drawer */}
      <BudgetDetailDrawer
        open={activeDetailRule !== null}
        rule={activeDetailRule}
        today={today}
        cycles={cycles}
        activeCycleId={activeCycle?.id ?? null}
        categories={categories}
        transactions={transactions}
        onClose={() => setDetailRuleId(null)}
        onEditRule={(rule) => {
          setDetailRuleId(null);
          openEditDrawer(rule);
        }}
        onDeleteRule={(ruleId) => {
          onDeleteBudgetRule(ruleId);
          setDetailRuleId(null);
        }}
        onCreateRuleFromCycle={(cycleRule) => {
          setDetailRuleId(null);
          openCreateDrawer({
            categoryId: null,
            period: 'cycle',
            amount: activeCycle?.initialBudget ?? cycleRule.amount,
            customStartDate: activeCycle?.startDate,
            customEndDate: activeCycle?.endDate,
            rollover: false,
            isLegacyEdit: true,
          });
        }}
        onEditTransaction={onEditTransaction}
        onDuplicateTransaction={onDuplicateTransaction}
        onDeleteTransaction={onDeleteTransaction}
      />
    </main>
  );
}
