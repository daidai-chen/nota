import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { ChevronRight, Plus, RotateCw } from 'lucide-react';
import type {
  BudgetCycle,
  BudgetPeriod,
  BudgetRule,
  Category,
  DebtDirection,
  DebtItem,
  DebtMode,
  SavingsGoal,
  Transaction,
} from '../types/ledger';
import {
  addDays,
  diffDays,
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
import { getSavingsGoalSnapshot } from '../core/savings';
import { getDebtItemSnapshot } from '../core/debts';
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
import { PlanningWheelPill } from '../components/PlanningWheelPill';
import { SavingsTabView } from '../components/SavingsTabView';
import { SavingsFormDrawer } from '../components/SavingsFormDrawer';
import {
  SavingsDetailDrawer,
  type SavingsActionMode,
} from '../components/SavingsDetailDrawer';
import { DebtsTabView } from '../components/DebtsTabView';
import { DebtFormDrawer } from '../components/DebtFormDrawer';
import {
  DebtDetailDrawer,
  type DebtSettlePayload,
} from '../components/DebtDetailDrawer';

type PlanningSegment = 'budget' | 'savings' | 'debts';

const PLANNING_SEGMENTS: readonly {
  id: PlanningSegment;
  label: string;
  addAriaLabel: string;
}[] = [
  { id: 'budget', label: '预算', addAriaLabel: '新建预算' },
  { id: 'savings', label: '储蓄', addAriaLabel: '新建储蓄目标' },
  { id: 'debts', label: '债务', addAriaLabel: '新建债务' },
];

const TOAST_DURATION_MS = 2500;

interface BudgetPageProps {
  today: string;
  cycles: BudgetCycle[];
  activeCycle: BudgetCycle | null;
  categories: Category[];
  transactions: Transaction[];
  budgetRules: BudgetRule[];
  savingsGoals: SavingsGoal[];
  debtItems: DebtItem[];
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
  onSaveSavingsGoal: (payload: {
    id?: string;
    name: string;
    emoji: string;
    targetAmount: number;
    deadline?: string;
  }) => void;
  onDeleteSavingsGoal: (goalId: string) => void;
  onAddSavingsRecord: (
    goalId: string,
    payload: {
      type: 'deposit' | 'withdraw';
      amount: number;
      date: string;
      note?: string;
    },
  ) => void;
  onDeleteSavingsRecord: (goalId: string, recordId: string) => void;
  onSaveDebtItem: (payload: {
    id?: string;
    direction: DebtDirection;
    mode: DebtMode;
    name: string;
    emoji: string;
    totalAmount: number;
    totalInstallments?: number;
    initialPaidInstallments?: number;
    dueDay?: number;
    dueDate?: string;
  }) => void;
  onDeleteDebtItem: (debtId: string) => void;
  onSettleDebt: (debtId: string, payload: DebtSettlePayload) => void;
  onDeleteDebtRecord: (debtId: string, recordId: string) => void;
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
    <div className={`relative ${compact ? 'pt-[8.5px]' : 'pt-[11px]'}`}>
      <span
        aria-hidden="true"
        className="pointer-events-none absolute top-0 -translate-x-1/2 flex items-center justify-center text-[var(--accent-bg)]"
        style={{ left: `${clampedPace * 100}%` }}
      >
        <svg
          width={compact ? '8' : '9.5'}
          height={compact ? '5' : '6'}
          viewBox="0 0 8 5"
          fill="none"
          className="block"
        >
          <path d="M4 5L0 0H8L4 5Z" fill="currentColor" />
        </svg>
      </span>

      <div
        className={`nota-progress-track w-full rounded-full relative overflow-hidden ${
          compact ? 'h-[8px]' : 'h-[12px]'
        }`}
      >
        <div
          className={`nota-reduced-transition h-full rounded-full transition-all duration-300 ease-out ${
            isOverBudget
              ? 'bg-[var(--budget-over)]'
              : compact
                ? 'nota-progress-fill-compact'
                : 'bg-[var(--accent-bg)]'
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
  savingsGoals,
  debtItems,
  onSelectCycle,
  onCreateCycle,
  onDeleteCycle,
  onSaveBudgetRule,
  onDeleteBudgetRule,
  onSaveSavingsGoal,
  onDeleteSavingsGoal,
  onAddSavingsRecord,
  onDeleteSavingsRecord,
  onSaveDebtItem,
  onDeleteDebtItem,
  onSettleDebt,
  onDeleteDebtRecord,
  onEditTransaction,
  onDuplicateTransaction,
  onDeleteTransaction,
}: BudgetPageProps) {
  const prefersReducedMotion = useReducedMotion() ?? false;
  const [activeSegment, setActiveSegment] = useState<PlanningSegment>('budget');

  // Budget drawers
  const [budgetFormOpen, setBudgetFormOpen] = useState(false);
  const [editingRule, setEditingRule] = useState<BudgetRule | null>(null);
  const [formPreset, setFormPreset] = useState<BudgetFormPreset | null>(null);
  const [detailRuleId, setDetailRuleId] = useState<string | null>(null);
  const [cycleDrawerOpen, setCycleDrawerOpen] = useState(false);

  // Savings drawers
  const [savingsFormOpen, setSavingsFormOpen] = useState(false);
  const [editingSavingsGoal, setEditingSavingsGoal] =
    useState<SavingsGoal | null>(null);
  const [detailSavingsId, setDetailSavingsId] = useState<string | null>(null);
  const [detailSavingsInitialAction, setDetailSavingsInitialAction] =
    useState<SavingsActionMode | null>(null);

  // Debts drawers
  const [debtFormOpen, setDebtFormOpen] = useState(false);
  const [editingDebt, setEditingDebt] = useState<DebtItem | null>(null);
  const [detailDebtId, setDetailDebtId] = useState<string | null>(null);
  const [detailDebtInitialSettle, setDetailDebtInitialSettle] = useState(false);

  // Non-blocking 2.5s feedback toast (for achieved goals / settled debts)
  const [toastText, setToastText] = useState<string | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const sheetSwapTimerRef = useRef<number | null>(null);

  const showToast = useCallback((text: string) => {
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    setToastText(text);
    toastTimerRef.current = window.setTimeout(() => {
      toastTimerRef.current = null;
      setToastText(null);
    }, TOAST_DURATION_MS);
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
      if (sheetSwapTimerRef.current !== null) {
        window.clearTimeout(sheetSwapTimerRef.current);
      }
    };
  }, []);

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

  const activeDetailSavingsGoal = useMemo(() => {
    if (!detailSavingsId) return null;
    return savingsGoals.find((g) => g.id === detailSavingsId) ?? null;
  }, [detailSavingsId, savingsGoals]);

  const activeDetailDebt = useMemo(() => {
    if (!detailDebtId) return null;
    return debtItems.find((d) => d.id === detailDebtId) ?? null;
  }, [detailDebtId, debtItems]);

  const openCreateBudgetDrawer = (preset: BudgetFormPreset | null = null) => {
    setEditingRule(null);
    setFormPreset(preset);
    setBudgetFormOpen(true);
  };

  const openEditBudgetDrawer = (rule: BudgetRule) => {
    setEditingRule(rule);
    setFormPreset(null);
    setBudgetFormOpen(true);
  };

  const openCreateSavingsDrawer = () => {
    setEditingSavingsGoal(null);
    setSavingsFormOpen(true);
  };

  const openCreateDebtDrawer = () => {
    setEditingDebt(null);
    setDebtFormOpen(true);
  };

  // Strict single-sheet handoff from BudgetDetailDrawer -> CycleManageDrawer
  const handleManageCyclesFromDetail = useCallback(() => {
    setDetailRuleId(null);
    if (sheetSwapTimerRef.current !== null) {
      window.clearTimeout(sheetSwapTimerRef.current);
    }
    const delay = prefersReducedMotion ? 0 : 240;
    sheetSwapTimerRef.current = window.setTimeout(() => {
      sheetSwapTimerRef.current = null;
      setCycleDrawerOpen(true);
    }, delay);
  }, [prefersReducedMotion]);

  // Wrapped savings record add to detect transition to achieved and show 2.5s toast
  const handleAddSavingsRecordWithToast = useCallback(
    (
      goalId: string,
      payload: {
        type: 'deposit' | 'withdraw';
        amount: number;
        date: string;
        note?: string;
      },
    ) => {
      const targetGoal = savingsGoals.find((g) => g.id === goalId);
      const wasAchieved = targetGoal
        ? getSavingsGoalSnapshot(targetGoal, today).isAchieved
        : false;

      onAddSavingsRecord(goalId, payload);

      if (targetGoal && !wasAchieved && payload.type === 'deposit') {
        const nextSim: SavingsGoal = {
          ...targetGoal,
          records: [
            ...targetGoal.records,
            {
              id: '__sim__',
              type: payload.type,
              amount: payload.amount,
              date: payload.date,
              createdAt: Date.now(),
            },
          ],
        };
        if (getSavingsGoalSnapshot(nextSim, today).isAchieved) {
          setDetailSavingsId(null);
          showToast(`「${targetGoal.name}」已达成 · 已收纳至底部`);
        }
      }
    },
    [savingsGoals, today, onAddSavingsRecord, showToast],
  );

  // Wrapped debt settlement to detect transition to settled and show 2.5s toast
  const handleSettleDebtWithToast = useCallback(
    (debtId: string, payload: DebtSettlePayload) => {
      const targetDebt = debtItems.find((d) => d.id === debtId);
      const wasSettled = targetDebt
        ? getDebtItemSnapshot(targetDebt, today).isSettled
        : false;

      onSettleDebt(debtId, payload);

      if (targetDebt && !wasSettled) {
        const nextSim: DebtItem = {
          ...targetDebt,
          records: [
            ...targetDebt.records,
            {
              id: '__sim__',
              amount: payload.amount,
              date: payload.date,
              installmentNumber: payload.installmentNumber,
              createdAt: Date.now(),
            },
          ],
        };
        if (getDebtItemSnapshot(nextSim, today).isSettled) {
          setDetailDebtId(null);
          showToast(`「${targetDebt.name}」已结清 · 已收纳至底部`);
        }
      }
    },
    [debtItems, today, onSettleDebt, showToast],
  );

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

  const activeSegmentIndex = PLANNING_SEGMENTS.findIndex(
    (s) => s.id === activeSegment,
  );
  const activeSegmentMeta =
    PLANNING_SEGMENTS[activeSegmentIndex] ?? PLANNING_SEGMENTS[0];

  const handleTopAddClick = () => {
    if (activeSegment === 'budget') {
      openCreateBudgetDrawer(null);
    } else if (activeSegment === 'savings') {
      openCreateSavingsDrawer();
    } else {
      openCreateDebtDrawer();
    }
  };

  return (
    <main className="min-h-screen max-w-[480px] mx-auto px-4 pt-[calc(env(safe-area-inset-top)+18px)] pb-[calc(env(safe-area-inset-bottom)+104px)] overflow-visible">
      <h1 className="sr-only">规划中心 · {activeSegmentMeta.label}</h1>

      {/* Document-flow Top Bar (46px height, never fixed): 46px Spacer + iOS Pop-Up Glass Pill + 46px Glass '+' Orb */}
      <header className="relative z-30 flex items-center justify-between gap-2.5 px-0.5 pt-3">
        <div className="w-[46px] h-[46px] shrink-0" aria-hidden="true" />

        <div className="min-w-0 flex-1 flex justify-center">
          <PlanningWheelPill
            options={PLANNING_SEGMENTS}
            activeId={activeSegment}
            onChange={setActiveSegment}
            ariaLabel="切换规划板块"
          />
        </div>

        {/* Context-aware Top-Right 46px Liquid Glass '+' Orb (thinner 1.85 stroke disambiguated from bottom dock '+') */}
        <motion.button
          type="button"
          aria-label={activeSegmentMeta.addAriaLabel}
          onClick={handleTopAddClick}
          whileTap={prefersReducedMotion ? undefined : { scale: 0.92 }}
          transition={{ type: 'spring', stiffness: 520, damping: 28 }}
          className="nota-glass-orb relative w-[46px] h-[46px] rounded-full text-[var(--text-primary)] flex items-center justify-center shrink-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-black/25 dark:focus-visible:ring-white/35"
        >
          <Plus className="w-[20px] h-[20px]" strokeWidth={1.85} />
        </motion.button>
      </header>

      {/* Segment 1: Budget */}
      {activeSegment === 'budget' && (
        <div role="tabpanel" aria-label="预算" className="space-y-4">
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
                  {/* Clean Hero Eyebrow: 总预算 · 还剩 X 天 › */}
                  <div className="inline-flex items-center justify-center gap-1.5 text-[14.5px] font-medium text-[var(--text-secondary)] tabular-nums leading-none">
                    <span>总预算</span>
                    <span
                      aria-hidden="true"
                      className="text-[var(--text-tertiary)]"
                    >
                      ·
                    </span>
                    <span>{getDaysBadgeText(totalSnapshot)}</span>
                    <ChevronRight
                      className="w-[14px] h-[14px] text-[var(--text-tertiary)] shrink-0"
                      strokeWidth={2}
                      aria-hidden="true"
                    />
                  </div>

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
                        totalSnapshot.isOverBudget
                          ? '总预算已超支'
                          : '总预算剩余'
                      }
                    />
                  </div>

                  <p className="mt-1.5 text-[13px] font-medium tabular-nums leading-none">
                    {totalSnapshot.isOverBudget ? (
                      <>
                        <span className="text-[var(--budget-over)]">
                          已超支
                        </span>
                        <span className="text-[var(--text-tertiary)]">
                          {' '}
                          · 共 ¥
                          {formatSmartAmount(totalSnapshot.effectiveBudget)}
                        </span>
                      </>
                    ) : (
                      <span className="text-[var(--text-tertiary)]">
                        剩余 · 共 ¥
                        {formatSmartAmount(totalSnapshot.effectiveBudget)}
                      </span>
                    )}
                  </p>

                  <div className="mt-4 w-full px-1">
                    <PaceProgressBar
                      spentRatio={totalSnapshot.spentRatio}
                      paceRatio={totalSnapshot.paceRatio}
                      isOverBudget={totalSnapshot.isOverBudget}
                    />
                  </div>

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

                {/* Solid content-layer micro-pill (de-glassed per Liquid Glass layer discipline) */}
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
                      whileTap={
                        prefersReducedMotion ? undefined : { scale: 0.96 }
                      }
                      transition={{
                        type: 'spring',
                        stiffness: 520,
                        damping: 28,
                      }}
                      className="relative before:content-[''] before:absolute before:-inset-y-1 before:inset-x-0 h-9 px-4 rounded-full bg-[var(--bg-subtle)] border border-[var(--border-hairline)] inline-flex items-center gap-1.5 text-[13px] font-medium text-[var(--text-primary)] focus:outline-none focus-visible:ring-2 focus-visible:ring-black/25 dark:focus-visible:ring-white/35"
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
              /* Restrained Empty State with anti-deadlock '管理生活费周期 ›' secondary entry */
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
                  onClick={() => openCreateBudgetDrawer({ categoryId: null })}
                  className="mt-4 relative before:content-[''] before:absolute before:-inset-y-0.5 before:inset-x-0 h-10 px-5 rounded-full bg-[var(--accent-bg)] text-[var(--accent-text)] text-[14px] font-semibold active:scale-95 transition-transform focus:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-black/30 dark:focus-visible:ring-white/40"
                >
                  设定总预算
                </button>

                {/* Anti-deadlock Cycle Management Entry (>= 44x44px hit target) */}
                <button
                  type="button"
                  onClick={() => setCycleDrawerOpen(true)}
                  className="mt-1.5 min-h-[44px] min-w-[44px] px-3 inline-flex items-center justify-center gap-0.5 rounded-full text-[13.5px] font-medium text-[var(--text-secondary)] active:opacity-65 transition-opacity focus:outline-none focus-visible:ring-2 focus-visible:ring-black/25 dark:focus-visible:ring-white/35"
                >
                  <span>管理生活费周期</span>
                  <ChevronRight
                    className="w-4 h-4 text-[var(--text-tertiary)] shrink-0"
                    strokeWidth={1.9}
                    aria-hidden="true"
                  />
                </button>

                {endedCycleRenewal && (
                  <div className="mt-2 flex justify-center">
                    <motion.button
                      type="button"
                      onClick={() =>
                        onCreateCycle({
                          startDate: endedCycleRenewal.startDate,
                          endDate: endedCycleRenewal.endDate,
                        })
                      }
                      whileTap={
                        prefersReducedMotion ? undefined : { scale: 0.96 }
                      }
                      transition={{
                        type: 'spring',
                        stiffness: 520,
                        damping: 28,
                      }}
                      className="relative before:content-[''] before:absolute before:-inset-y-1 before:inset-x-0 h-9 px-4 rounded-full bg-[var(--bg-subtle)] border border-[var(--border-hairline)] inline-flex items-center gap-1.5 text-[13px] font-medium text-[var(--text-primary)] focus:outline-none focus-visible:ring-2 focus-visible:ring-black/25 dark:focus-visible:ring-white/35"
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

          <section aria-label="分类预算">
            {categoryCards.length > 0 ? (
              <SquircleSurface
                radius={CARD_SQUIRCLE_RADIUS}
                clipContent
                className="pt-5 pb-3"
              >
                <div className="px-[18px] pb-2 flex items-center justify-between gap-2">
                  <h2 className="text-[16.5px] font-semibold text-[var(--text-primary)] tracking-tight leading-none">
                    分类预算
                  </h2>
                  <span className="text-[13px] font-medium text-[var(--text-tertiary)] tabular-nums leading-none">
                    共 {categoryCards.length} 项
                  </span>
                </div>

                <div className="space-y-0.5">
                  {categoryCards.map(({ rule, category, snapshot }) => (
                    <button
                      key={rule.id}
                      type="button"
                      onClick={() => setDetailRuleId(rule.id)}
                      className="relative w-full text-left px-[18px] py-3 flex items-center gap-3.5 active:opacity-65 transition-opacity duration-150 focus:outline-none focus-visible:bg-[var(--bg-subtle)]/70"
                    >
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
                  onClick={() => openCreateBudgetDrawer(null)}
                  className="inline-flex items-center gap-1.5 h-10 px-4 rounded-full bg-[var(--accent-bg)] text-[var(--accent-text)] text-[0.875rem] font-semibold active:scale-95 transition-transform focus:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-black/30 dark:focus-visible:ring-white/50"
                >
                  <Plus
                    className="w-4 h-4"
                    strokeWidth={2.4}
                    aria-hidden="true"
                  />
                  <span>添加分类预算</span>
                </button>
              </SquircleSurface>
            )}
          </section>
        </div>
      )}

      {/* Segment 2: Savings */}
      {activeSegment === 'savings' && (
        <div role="tabpanel" aria-label="储蓄">
          <SavingsTabView
            today={today}
            goals={savingsGoals}
            onCreateGoal={openCreateSavingsDrawer}
            onOpenDetail={(goal, quickAction) => {
              setDetailSavingsInitialAction(quickAction ?? null);
              setDetailSavingsId(goal.id);
            }}
          />
        </div>
      )}

      {/* Segment 3: Debts */}
      {activeSegment === 'debts' && (
        <div role="tabpanel" aria-label="债务">
          <DebtsTabView
            today={today}
            debtItems={debtItems}
            onCreateDebt={openCreateDebtDrawer}
            onOpenDetail={(debt, quickSettle) => {
              setDetailDebtInitialSettle(Boolean(quickSettle));
              setDetailDebtId(debt.id);
            }}
          />
        </div>
      )}

      {/* Non-blocking 2.5s Toast above FloatingNav */}
      <div
        role="status"
        aria-live="polite"
        className="pointer-events-none fixed inset-x-0 bottom-[calc(env(safe-area-inset-bottom)+88px)] z-50 flex justify-center px-4"
      >
        <AnimatePresence>
          {toastText && (
            <motion.button
              key={toastText}
              type="button"
              onClick={() => setToastText(null)}
              initial={
                prefersReducedMotion
                  ? { opacity: 1 }
                  : { opacity: 0, y: 8, scale: 0.96 }
              }
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={
                prefersReducedMotion
                  ? { opacity: 0 }
                  : { opacity: 0, y: 6, scale: 0.97 }
              }
              transition={
                prefersReducedMotion ? { duration: 0 } : { duration: 0.18 }
              }
              className="pointer-events-auto px-4 py-2 rounded-full bg-[var(--accent-bg)] text-[var(--accent-text)] text-[13px] font-medium shadow-[0_8px_24px_rgba(0,0,0,0.18)] max-w-[340px] truncate"
            >
              {toastText}
            </motion.button>
          )}
        </AnimatePresence>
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

      {/* Budget Form & Detail Drawers */}
      <BudgetFormDrawer
        open={budgetFormOpen}
        today={today}
        editingRule={editingRule}
        preset={formPreset}
        existingRules={budgetRules}
        categories={categories}
        transactions={transactions}
        activeCycle={activeCycle}
        onClose={() => {
          setBudgetFormOpen(false);
          setEditingRule(null);
          setFormPreset(null);
        }}
        onSave={onSaveBudgetRule}
      />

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
          openEditBudgetDrawer(rule);
        }}
        onDeleteRule={(ruleId) => {
          onDeleteBudgetRule(ruleId);
          setDetailRuleId(null);
        }}
        onCreateRuleFromCycle={(cycleRule) => {
          setDetailRuleId(null);
          openCreateBudgetDrawer({
            categoryId: null,
            period: 'cycle',
            amount: activeCycle?.initialBudget ?? cycleRule.amount,
            customStartDate: activeCycle?.startDate,
            customEndDate: activeCycle?.endDate,
            rollover: false,
            isLegacyEdit: true,
          });
        }}
        onManageCycles={handleManageCyclesFromDetail}
        onEditTransaction={onEditTransaction}
        onDuplicateTransaction={onDuplicateTransaction}
        onDeleteTransaction={onDeleteTransaction}
      />

      {/* Savings Form & Detail Drawers */}
      <SavingsFormDrawer
        open={savingsFormOpen}
        today={today}
        editingGoal={editingSavingsGoal}
        onClose={() => {
          setSavingsFormOpen(false);
          setEditingSavingsGoal(null);
        }}
        onSave={onSaveSavingsGoal}
      />

      <SavingsDetailDrawer
        open={activeDetailSavingsGoal !== null}
        goal={activeDetailSavingsGoal}
        today={today}
        initialAction={detailSavingsInitialAction}
        onClose={() => {
          setDetailSavingsId(null);
          setDetailSavingsInitialAction(null);
        }}
        onEditGoal={(goal) => {
          setDetailSavingsId(null);
          setDetailSavingsInitialAction(null);
          setEditingSavingsGoal(goal);
          setSavingsFormOpen(true);
        }}
        onDeleteGoal={(goalId) => {
          onDeleteSavingsGoal(goalId);
          setDetailSavingsId(null);
          setDetailSavingsInitialAction(null);
        }}
        onAddRecord={handleAddSavingsRecordWithToast}
        onDeleteRecord={onDeleteSavingsRecord}
      />

      {/* Debts Form & Detail Drawers */}
      <DebtFormDrawer
        open={debtFormOpen}
        today={today}
        editingDebt={editingDebt}
        onClose={() => {
          setDebtFormOpen(false);
          setEditingDebt(null);
        }}
        onSave={onSaveDebtItem}
      />

      <DebtDetailDrawer
        open={activeDetailDebt !== null}
        debt={activeDetailDebt}
        today={today}
        categories={categories}
        initialSettleMode={detailDebtInitialSettle}
        onClose={() => {
          setDetailDebtId(null);
          setDetailDebtInitialSettle(false);
        }}
        onEditDebt={(debt) => {
          setDetailDebtId(null);
          setDetailDebtInitialSettle(false);
          setEditingDebt(debt);
          setDebtFormOpen(true);
        }}
        onDeleteDebt={(debtId) => {
          onDeleteDebtItem(debtId);
          setDetailDebtId(null);
          setDetailDebtInitialSettle(false);
        }}
        onSettleDebt={handleSettleDebtWithToast}
        onDeleteRecord={onDeleteDebtRecord}
      />
    </main>
  );
}
