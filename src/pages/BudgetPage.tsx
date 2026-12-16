import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { ChevronRight, PieChart, RotateCw } from 'lucide-react';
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
  formatMoney,
  parseDateString,
  roundMoney,
} from '../core/budget';
import {
  createImplicitCycleBudgetRule,
  getBudgetRuleSnapshot,
  isImplicitCycleBudgetRule,
  type BudgetRuleSnapshot,
} from '../core/budgetRules';
import {
  getBudgetDailyRhythm,
  getCategoryAllocationSummary,
  getSmartBudgetInsight,
  type BudgetDailyRhythmDay,
} from '../core/budgetSmart';
import {
  formatIncomeAllocationToast,
  getPendingPeriodIncomes,
} from '../core/incomeAllocation';
import { getSavingsGoalSnapshot } from '../core/savings';
import { getDebtItemSnapshot } from '../core/debts';
import { buildSquircleMaskDataUri } from '../core/squircle';
import { CategoryIcon, getCategoryBadgeBg } from '../utils/icons';
import {
  BudgetFormDrawer,
  type BudgetFormPreset,
} from '../components/BudgetFormDrawer';
import { BudgetDetailDrawer } from '../components/BudgetDetailDrawer';
import {
  IncomeAllocateDrawer,
  type IncomeAllocateConfirmPayload,
} from '../components/IncomeAllocateDrawer';
import { CycleManageDrawer } from '../components/CycleManageDrawer';
import { EMPTY_STATE_COPY, EmptyState } from '../components/EmptyState';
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
  { id: 'savings', label: '储蓄', addAriaLabel: '新建储蓄' },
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
  onAllocateIncome: (payload: {
    totalRuleId: string;
    budgetAdd: number;
    savingsAdds: Record<string, number>;
    nextBaselineAt: number;
    date: string;
  }) => void;
  onDismissPendingIncome: (totalRuleId: string, nextBaselineAt: number) => void;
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
 * Concentric iOS 26 continuous-curvature geometry for Nota's 2-column G2 category cards
 * and 7-day rhythm strip card.
 */
const RHYTHM_CARD_RADIUS = 30;
const CAT_CARD_RADIUS = 26;
const CAT_BADGE_SIZE = 46;
const CAT_BADGE_RADIUS = 14;
const CAT_BADGE_SQUIRCLE_MASK = buildSquircleMaskDataUri(
  CAT_BADGE_SIZE,
  CAT_BADGE_SIZE,
  CAT_BADGE_RADIUS,
);

function PaceProgressBar({
  spent,
  spentRatio,
  paceRatio,
  isOverBudget,
  showTodayTick = true,
  compact = false,
}: {
  spent: number;
  spentRatio: number;
  paceRatio: number;
  isOverBudget: boolean;
  showTodayTick?: boolean;
  compact?: boolean;
}) {
  const clampedSpent = Math.min(1, Math.max(0, spentRatio));
  const clampedPace = Math.min(1, Math.max(0, paceRatio));
  const fillPercent = isOverBudget ? 100 : clampedSpent * 100;
  const hasVisibleSpend = isOverBudget || spent > 0 || clampedSpent > 0;
  const tickLeftPercent = Math.min(98, Math.max(2, clampedPace * 100));

  return (
    <div className="relative py-[2px]">
      <div className="nota-progress-track w-full h-[10px] rounded-full relative overflow-hidden">
        <div
          className={`nota-reduced-transition h-full rounded-full transition-all duration-300 ease-out ${
            hasVisibleSpend ? 'min-w-[10px]' : ''
          } ${
            isOverBudget
              ? 'bg-[var(--budget-over)]'
              : compact
                ? 'nota-progress-fill-compact'
                : 'bg-[var(--accent-bg)]'
          }`}
          style={{ width: `${fillPercent}%` }}
        />
      </div>

      {/* High-contrast vertical "today" hairline tick (replaces legacy Dime triangle pointer) */}
      {showTodayTick && (
        <span
          aria-hidden="true"
          className={`pointer-events-none absolute top-0 bottom-0 -translate-x-1/2 rounded-full bg-[var(--accent-bg)] ring-[1.5px] ${
            compact
              ? 'w-[2.5px] ring-[var(--bg-surface)]'
              : 'w-[2px] ring-[var(--bg-canvas)]'
          }`}
          style={{ left: `${tickLeftPercent}%` }}
        />
      )}
    </div>
  );
}

function getRhythmDayAriaLabel(day: BudgetDailyRhythmDay): string {
  const { month, day: dayNum } = parseDateString(day.date);
  const datePart = day.isToday ? `今天，${month}月${dayNum}日` : `${month}月${dayNum}日`;
  if (day.status === 'future') return `${datePart}，尚未到来`;
  if (day.status === 'empty') return `${datePart}，无支出`;
  if (day.status === 'over') {
    return `${datePart}，单日超支，共花费 ¥${formatMoney(day.spent)}`;
  }
  return `${datePart}，守住节奏，共花费 ¥${formatMoney(day.spent)}`;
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
  onAllocateIncome,
  onDismissPendingIncome,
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
  const [detailInitialDate, setDetailInitialDate] = useState<string | null>(null);
  const [cycleDrawerOpen, setCycleDrawerOpen] = useState(false);
  const [incomeAllocateOpen, setIncomeAllocateOpen] = useState(false);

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

  const totalRhythm = useMemo(() => {
    if (!totalSnapshot) return null;
    return getBudgetDailyRhythm({
      snapshot: totalSnapshot,
      today,
      categories,
    });
  }, [totalSnapshot, today, categories]);

  const pendingIncomes = useMemo(() => {
    if (
      !totalRule ||
      !totalSnapshot ||
      totalSnapshot.status !== 'active' ||
      isImplicitCycleBudgetRule(totalRule)
    ) {
      return { items: [], totalAmount: 0, latestCreatedAt: 0 };
    }
    return getPendingPeriodIncomes({
      transactions,
      totalBudgetRule: totalRule,
      periodStart: totalSnapshot.startDate,
      periodEnd: totalSnapshot.endDate,
    });
  }, [totalRule, totalSnapshot, transactions]);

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

  const categoryRules = useMemo(
    () => budgetRules.filter((r) => r.categoryId !== null),
    [budgetRules],
  );

  const categoryCards = useMemo(() => {
    return categoryRules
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
  }, [categoryRules, transactions, today, cycles, activeCycle, categoryMap]);

  const categoryAllocationSummary = useMemo(() => {
    if (!totalRule || !totalSnapshot) return null;
    return getCategoryAllocationSummary({
      totalRule,
      totalSnapshot,
      categoryRules,
      activeCycle,
    });
  }, [totalRule, totalSnapshot, categoryRules, activeCycle]);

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

  const openDetailForRule = useCallback(
    (ruleId: string, selectedDate: string | null = null) => {
      setDetailInitialDate(selectedDate);
      setDetailRuleId(ruleId);
    },
    [],
  );

  // Strict single-sheet handoff from BudgetDetailDrawer -> CycleManageDrawer
  const handleManageCyclesFromDetail = useCallback(() => {
    setDetailRuleId(null);
    setDetailInitialDate(null);
    if (sheetSwapTimerRef.current !== null) {
      window.clearTimeout(sheetSwapTimerRef.current);
    }
    const delay = prefersReducedMotion ? 0 : 240;
    sheetSwapTimerRef.current = window.setTimeout(() => {
      sheetSwapTimerRef.current = null;
      setCycleDrawerOpen(true);
    }, delay);
  }, [prefersReducedMotion]);

  const handleConfirmIncomeAllocation = useCallback(
    (payload: IncomeAllocateConfirmPayload) => {
      if (!totalRule || isImplicitCycleBudgetRule(totalRule)) return;
      onAllocateIncome({
        totalRuleId: totalRule.id,
        budgetAdd: payload.budgetAdd,
        savingsAdds: payload.savingsAdds,
        nextBaselineAt: payload.nextBaselineAt,
        date: today,
      });

      const savingsTotal = roundMoney(
        Object.values(payload.savingsAdds).reduce((sum, v) => sum + v, 0),
      );
      const toast = formatIncomeAllocationToast(
        payload.budgetAdd,
        savingsTotal,
      );
      if (toast) {
        showToast(toast);
      }
    },
    [totalRule, onAllocateIncome, today, showToast],
  );

  const handleDismissPendingIncome = useCallback(
    (nextBaselineAt: number) => {
      if (!totalRule || isImplicitCycleBudgetRule(totalRule)) return;
      onDismissPendingIncome(totalRule.id, nextBaselineAt);
    },
    [totalRule, onDismissPendingIncome],
  );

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

  const heroDisplay = useMemo(() => {
    if (!totalSnapshot) return null;

    const eyebrowText =
      totalSnapshot.status === 'ended'
        ? '周期已结束'
        : totalSnapshot.status === 'upcoming'
          ? `共 ${totalSnapshot.totalDays} 天`
          : `还剩 ${totalSnapshot.remainingDays} 天`;

    if (totalSnapshot.isOverBudget) {
      return {
        eyebrowText,
        amount: formatMoney(Math.abs(totalSnapshot.remaining)),
        isDanger: true,
        ariaPrefix: '总预算已超支',
      };
    }

    return {
      eyebrowText,
      amount: formatMoney(totalSnapshot.remaining),
      isDanger: false,
      ariaPrefix: '总预算剩余',
    };
  }, [totalSnapshot]);

  const heroMetrics = useMemo((): Array<{
    label: string;
    value: string;
    danger: boolean;
    subLabel?: string;
  }> | null => {
    if (!totalSnapshot) return null;

    if (totalSnapshot.status === 'ended') {
      const avgDaily = roundMoney(
        totalSnapshot.spent / Math.max(1, totalSnapshot.totalDays),
      );
      return [
        {
          label: '共花费',
          value: `¥${formatMoney(totalSnapshot.spent)}`,
          danger: false,
        },
        {
          label: totalSnapshot.remaining >= 0 ? '结余' : '超支',
          value: `¥${formatMoney(Math.abs(totalSnapshot.remaining))}`,
          danger: totalSnapshot.remaining < 0,
        },
        {
          label: '日均花费',
          value: `¥${formatMoney(avgDaily)}`,
          danger: false,
        },
      ];
    }

    const dailyMetric = {
      label: '每日可花',
      value: `¥${formatMoney(
        totalInsight?.dailyRemaining ?? totalSnapshot.dailyRemaining,
      )}`,
      danger: false,
    };

    const yesterdayMetric = (() => {
      const yesterdaySubLabel = totalInsight?.yesterdayHasNoExpense
        ? '昨日无记录'
        : undefined;
      if (totalInsight?.yesterdayStatus === 'saved') {
        return {
          label: '昨日省下',
          value: `¥${formatMoney(totalInsight.yesterdaySaved ?? 0)}`,
          danger: false,
          subLabel: yesterdaySubLabel,
        };
      }
      if (totalInsight?.yesterdayStatus === 'overspent') {
        return {
          label: '昨日多花',
          value: `¥${formatMoney(Math.abs(totalInsight.yesterdaySaved ?? 0))}`,
          danger: true,
          subLabel: yesterdaySubLabel,
        };
      }
      if (totalInsight?.yesterdayStatus === 'exact') {
        return {
          label: '昨日支出',
          value: '刚好卡点',
          danger: false,
          subLabel: yesterdaySubLabel,
        };
      }
      return {
        label: '日均基准',
        value: `¥${formatMoney(
          roundMoney(
            totalSnapshot.effectiveBudget / Math.max(1, totalSnapshot.totalDays),
          ),
        )}`,
        danger: false,
      };
    })();

    return [
      {
        label: '已花费',
        value: `¥${formatMoney(totalSnapshot.spent)}`,
        danger: false,
      },
      dailyMetric,
      yesterdayMetric,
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
    <main className="min-h-screen max-w-[480px] mx-auto px-4 pt-[calc(env(safe-area-inset-top)+18px)] pb-[calc(env(safe-area-inset-bottom)+116px)] overflow-visible">
      <h1 className="sr-only">规划中心 · {activeSegmentMeta.label}</h1>

      {/* Document-flow Top Bar (46px height, never fixed): 62px Spacer + iOS Pop-Up Glass Pill + 46px Glass '新建' Pill */}
      <header className="relative z-30 flex items-center justify-between gap-2.5 px-0.5 pt-3">
        <div className="w-[62px] h-[46px] shrink-0" aria-hidden="true" />

        <div className="min-w-0 flex-1 flex justify-center">
          <PlanningWheelPill
            options={PLANNING_SEGMENTS}
            activeId={activeSegment}
            onChange={setActiveSegment}
            ariaLabel="切换规划板块"
          />
        </div>

        {/* Context-aware Top-Right 46px Liquid Glass '新建' Pill (disambiguated from bottom dock '+' quick-add) */}
        <motion.button
          type="button"
          aria-label={activeSegmentMeta.addAriaLabel}
          onClick={handleTopAddClick}
          whileTap={prefersReducedMotion ? undefined : { scale: 0.94 }}
          transition={{ type: 'spring', stiffness: 520, damping: 28 }}
          className="nota-glass-pill relative h-[46px] min-w-[62px] px-4 rounded-full text-[15px] font-semibold tracking-[-0.01em] leading-none text-[var(--text-primary)] inline-flex items-center justify-center whitespace-nowrap shrink-0 select-none focus:outline-none focus-visible:ring-2 focus-visible:ring-black/25 dark:focus-visible:ring-white/35"
        >
          新建
        </motion.button>
      </header>

      {/* Segment 1: Budget */}
      {activeSegment === 'budget' && (
        <div role="tabpanel" aria-label="预算" className="space-y-4">
          {!totalRule && categoryCards.length === 0 ? (
            <EmptyState
              icon={PieChart}
              label={EMPTY_STATE_COPY.budget}
              variant="page"
              ariaLabel="预算空状态"
            />
          ) : (
            <>
              <section
                aria-label="总预算概览"
                className="pt-5 pb-1 flex flex-col items-center text-center overflow-visible"
              >
                {totalRule && totalSnapshot && heroDisplay ? (
                  <div className="w-full overflow-visible">
                    <button
                      type="button"
                      onClick={() => openDetailForRule(totalRule.id, null)}
                      className="w-full text-center flex flex-col items-center rounded-[24px] overflow-visible active:opacity-75 transition-opacity duration-150 focus:outline-none focus-visible:ring-2 focus-visible:ring-black/20 dark:focus-visible:ring-white/30"
                    >
                      {/* Clean Hero Eyebrow: 还剩 X 天 › / 周期已结束 › */}
                      <div className="inline-flex items-center justify-center gap-1 text-[14.5px] font-medium text-[var(--text-secondary)] font-num tabular-nums leading-none">
                        <span>{heroDisplay.eyebrowText}</span>
                        <ChevronRight
                          className="w-[14px] h-[14px] text-[var(--text-tertiary)] shrink-0"
                          strokeWidth={2}
                          aria-hidden="true"
                        />
                      </div>

                      <div className="w-full mt-2 overflow-visible">
                        <RollingAmount
                          value={heroDisplay.amount}
                          variant="budgetHero"
                          tone={heroDisplay.isDanger ? 'danger' : 'primary'}
                          layoutGroupId="nota-budget-hero-amount"
                          ariaLabelPrefix={heroDisplay.ariaPrefix}
                        />
                      </div>

                      {/* Secondary Context: 共 ¥XX (or 已超支 · 共 ¥XX) */}
                      <p className="mt-1.5 text-[13px] font-medium font-num tabular-nums leading-none">
                        {totalSnapshot.isOverBudget ? (
                          <>
                            <span className="text-[var(--danger-text)]">
                              已超支
                            </span>
                            <span className="text-[var(--text-tertiary)]">
                              {' '}
                              · 共 ¥
                              {formatMoney(totalSnapshot.effectiveBudget)}
                            </span>
                          </>
                        ) : (
                          <span className="text-[var(--text-tertiary)]">
                            共 ¥{formatMoney(totalSnapshot.effectiveBudget)}
                          </span>
                        )}
                      </p>

                      <div className="mt-4 w-full px-1">
                        <PaceProgressBar
                          spent={totalSnapshot.spent}
                          spentRatio={totalSnapshot.spentRatio}
                          paceRatio={totalSnapshot.paceRatio}
                          isOverBudget={totalSnapshot.isOverBudget}
                          showTodayTick={totalSnapshot.status === 'active'}
                        />
                      </div>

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
                                    ? 'text-[var(--danger-text)]'
                                    : 'text-[var(--text-primary)]'
                                }`}
                              >
                                {metric.value}
                              </span>
                              {metric.subLabel && (
                                <span className="mt-0.5 text-[11px] font-normal leading-tight text-[var(--text-tertiary)]">
                                  {metric.subLabel}
                                </span>
                              )}
                            </div>
                          ))}
                        </div>
                      )}
                    </button>

                    {/* Solid content-layer micro-pill (de-glassed per Liquid Glass layer discipline) */}
                    {pendingIncomes.totalAmount > 0 && (
                      <div className="mt-4 flex justify-center">
                        <motion.button
                          type="button"
                          onClick={() => setIncomeAllocateOpen(true)}
                          whileTap={
                            prefersReducedMotion ? undefined : { scale: 0.96 }
                          }
                          transition={{
                            type: 'spring',
                            stiffness: 520,
                            damping: 28,
                          }}
                          aria-label={`本期新入 ¥${formatMoney(pendingIncomes.totalAmount)}，点击分配收入`}
                          className="min-h-[44px] px-4 py-2 rounded-full bg-[var(--bg-subtle)] border border-[var(--border-hairline)] inline-flex items-center gap-1.5 text-[13px] font-medium text-[var(--text-primary)] active:opacity-80 transition-opacity focus:outline-none focus-visible:ring-2 focus-visible:ring-black/25 dark:focus-visible:ring-white/35"
                        >
                          <span>
                            本期新入{' '}
                            <span className="font-num font-normal tabular-nums">
                              ¥{formatMoney(pendingIncomes.totalAmount)}
                            </span>
                          </span>
                          <span
                            aria-hidden="true"
                            className="text-[var(--text-tertiary)]"
                          >
                            ·
                          </span>
                          <span className="text-[var(--text-secondary)]">
                            分配
                          </span>
                          <ChevronRight
                            className="w-3.5 h-3.5 -ml-0.5 text-[var(--text-tertiary)] shrink-0"
                            strokeWidth={2}
                            aria-hidden="true"
                          />
                        </motion.button>
                      </div>
                    )}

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
                  <EmptyState
                    icon={PieChart}
                    label={EMPTY_STATE_COPY.totalBudget}
                    variant="drawer"
                    spacingClassName="py-5"
                  />
                )}
              </section>

              {/* Nota Signature 7-Day Full-Color Emoji Rhythm Strip (strictly in-period, zero horizontal swipe) */}
              {totalRule &&
                totalRhythm &&
                totalRhythm.recent7Days.length > 0 && (
                  <section aria-label="近 7 天消费节奏">
                    <SquircleSurface
                      radius={RHYTHM_CARD_RADIUS}
                      clipContent
                      className="px-3 py-4"
                    >
                      <div className="px-1.5 mb-3 flex items-center justify-between">
                        <span className="text-[13px] font-medium text-[var(--text-secondary)] leading-none">
                          近 {totalRhythm.recent7Days.length} 天节奏
                        </span>
                      </div>

                      <div
                        className="grid gap-1"
                        style={{
                          gridTemplateColumns: `repeat(${totalRhythm.recent7Days.length}, minmax(0, 1fr))`,
                        }}
                      >
                        {totalRhythm.recent7Days.map((day) => {
                          const cellInner = (
                            <>
                              <div
                                className={`w-full max-w-[46px] aspect-square rounded-[14px] flex items-center justify-center transition-colors ${
                                  !day.isFuture && day.topCategoryEmoji
                                    ? 'bg-[var(--bg-subtle)]/55'
                                    : 'bg-transparent'
                                }`}
                              >
                                {day.isFuture ? (
                                  <span
                                    aria-hidden="true"
                                    className="w-[6px] h-[6px] rounded-full bg-[var(--text-tertiary)]/25"
                                  />
                                ) : day.topCategoryEmoji ? (
                                  <CategoryIcon
                                    name={day.topCategoryEmoji}
                                    className="text-[24px]"
                                  />
                                ) : day.isToday ? (
                                  <span
                                    aria-hidden="true"
                                    className="w-[18px] h-[18px] rounded-full border-[1.5px] border-dashed border-[var(--text-tertiary)]/70"
                                  />
                                ) : (
                                  <span
                                    aria-hidden="true"
                                    className="w-[8px] h-[8px] rounded-full border-[1.5px] border-[var(--text-tertiary)]/40"
                                  />
                                )}
                              </div>

                              {/* Distinct-shape Rhythm Micro-Indicator (crimson dot for over, flat hairline dash for saved) */}
                              <div className="h-[5px] flex items-center justify-center">
                                {day.status === 'over' ? (
                                  <span
                                    aria-hidden="true"
                                    className="w-[5px] h-[5px] rounded-full bg-[var(--danger-text)]"
                                  />
                                ) : day.status === 'saved' ? (
                                  <span
                                    aria-hidden="true"
                                    className="w-[7px] h-[2px] rounded-full bg-[var(--text-tertiary)]/45"
                                  />
                                ) : null}
                              </div>

                              <span
                                className={`font-num text-[12px] tabular-nums leading-none ${
                                  day.isToday
                                    ? 'font-semibold text-[var(--text-primary)]'
                                    : day.isFuture
                                      ? 'font-normal text-[var(--text-tertiary)]'
                                      : 'font-medium text-[var(--text-tertiary)]'
                                }`}
                              >
                                {day.isToday ? '今' : day.dayOfMonth}
                              </span>
                            </>
                          );

                          if (day.isFuture) {
                            return (
                              <div
                                key={day.date}
                                aria-label={getRhythmDayAriaLabel(day)}
                                className="min-h-[68px] flex flex-col items-center justify-start gap-1.5 py-0.5 rounded-[15px] select-none"
                              >
                                {cellInner}
                              </div>
                            );
                          }

                          return (
                            <button
                              key={day.date}
                              type="button"
                              aria-label={getRhythmDayAriaLabel(day)}
                              onClick={() =>
                                openDetailForRule(totalRule.id, day.date)
                              }
                              className="min-h-[68px] w-full flex flex-col items-center justify-start gap-1.5 py-0.5 rounded-[15px] select-none active:scale-95 active:opacity-75 transition-transform duration-150 focus:outline-none focus-visible:ring-2 focus-visible:ring-black/20 dark:focus-visible:ring-white/30"
                            >
                              {cellInner}
                            </button>
                          );
                        })}
                      </div>
                    </SquircleSurface>
                  </section>
                )}

              {/* 2-Column G2 Squircle Category Budget Grid */}
              <section aria-label="分类预算">
                <div className="px-1 mb-2.5 flex items-center justify-between gap-2">
                  <h2 className="text-[15.5px] font-semibold text-[var(--text-primary)] tracking-tight leading-none shrink-0">
                    分类预算
                  </h2>
                  {categoryCards.length > 0 &&
                    (categoryAllocationSummary &&
                    categoryAllocationSummary.samePeriodCount > 0 ? (
                      categoryAllocationSummary.allocatedTotal >
                      categoryAllocationSummary.totalBudget ? (
                        <span className="min-w-0 truncate text-right text-[12.5px] font-medium text-[var(--danger-text)] font-num tabular-nums leading-none">
                          已超总预算 ¥
                          {formatMoney(
                            roundMoney(
                              categoryAllocationSummary.allocatedTotal -
                                categoryAllocationSummary.totalBudget,
                            ),
                          )}
                        </span>
                      ) : (
                        <span className="min-w-0 truncate text-right text-[12.5px] font-medium text-[var(--text-tertiary)] font-num tabular-nums leading-none">
                          已分配 ¥
                          {formatMoney(categoryAllocationSummary.allocatedTotal)}{' '}
                          · 共 {categoryCards.length} 项
                        </span>
                      )
                    ) : (
                      <span className="shrink-0 text-[12.5px] font-medium text-[var(--text-tertiary)] font-num tabular-nums leading-none">
                        共 {categoryCards.length} 项
                      </span>
                    ))}
                </div>

                {categoryCards.length > 0 ? (
                  <div className="grid grid-cols-2 gap-3">
                    {categoryCards.map(({ rule, category, snapshot }) => {
                      const isConstrainedByTotal =
                        totalSnapshot !== null &&
                        snapshot.remaining > 0 &&
                        snapshot.remaining > totalSnapshot.remaining;
                      const isTotalOverdrawn =
                        totalSnapshot !== null && totalSnapshot.remaining <= 0;

                      return (
                        <SquircleSurface
                          key={rule.id}
                          radius={CAT_CARD_RADIUS}
                          clipContent
                          className="h-full"
                        >
                          <button
                            type="button"
                            aria-label={`${category?.name ?? '未分类'}预算，${
                              snapshot.isOverBudget
                                ? `已超支 ¥${formatMoney(Math.abs(snapshot.remaining))}`
                                : `剩余 ¥${formatMoney(snapshot.remaining)}`
                            }，已花 ¥${formatMoney(snapshot.spent)}，${getDaysBadgeText(snapshot)}`}
                            onClick={() => openDetailForRule(rule.id, null)}
                            className="w-full h-full text-left p-3.5 flex flex-col active:opacity-70 transition-opacity duration-150 focus:outline-none focus-visible:bg-[var(--bg-subtle)]/70"
                          >
                            <div className="flex items-start justify-between gap-2">
                              <div
                                className="category-badge-squircle w-[46px] h-[46px] rounded-[14px] flex items-center justify-center shrink-0"
                                style={{
                                  backgroundColor: getCategoryBadgeBg(
                                    category?.id,
                                    category?.icon,
                                  ),
                                  WebkitMaskImage: CAT_BADGE_SQUIRCLE_MASK,
                                  maskImage: CAT_BADGE_SQUIRCLE_MASK,
                                  WebkitMaskSize: '100% 100%',
                                  maskSize: '100% 100%',
                                  WebkitMaskRepeat: 'no-repeat',
                                  maskRepeat: 'no-repeat',
                                }}
                              >
                                <CategoryIcon
                                  name={category?.icon}
                                  className="text-[24px]"
                                />
                              </div>
                              <span className="text-[11px] font-medium text-[var(--text-tertiary)] font-num tabular-nums leading-none pt-1 shrink-0">
                                {getDaysBadgeText(snapshot)}
                              </span>
                            </div>

                            <div className="mt-3.5 flex items-baseline gap-1 min-w-0">
                              <span
                                className={`font-num text-[20px] font-semibold tracking-[-0.02em] tabular-nums leading-none truncate ${
                                  snapshot.isOverBudget
                                    ? 'text-[var(--danger-text)]'
                                    : 'text-[var(--text-primary)]'
                                }`}
                              >
                                ¥
                                {formatMoney(
                                  snapshot.isOverBudget
                                    ? Math.abs(snapshot.remaining)
                                    : snapshot.remaining,
                                )}
                              </span>
                              <span
                                className={`text-[11.5px] font-medium leading-none shrink-0 ${
                                  snapshot.isOverBudget
                                    ? 'text-[var(--danger-text)]'
                                    : 'text-[var(--text-tertiary)]'
                                }`}
                              >
                                {snapshot.isOverBudget ? '超支' : '剩余'}
                              </span>
                            </div>

                            <div className="mt-2.5">
                              <PaceProgressBar
                                spent={snapshot.spent}
                                spentRatio={snapshot.spentRatio}
                                paceRatio={snapshot.paceRatio}
                                isOverBudget={snapshot.isOverBudget}
                                showTodayTick={snapshot.status === 'active'}
                                compact
                              />
                            </div>

                            <div className="mt-2 text-[11.5px] font-medium text-[var(--text-tertiary)] font-num tabular-nums truncate leading-none">
                              已花 ¥{formatMoney(snapshot.spent)}
                            </div>

                            {isConstrainedByTotal && (
                              <div
                                className={`mt-1 text-[11px] font-medium leading-none truncate ${
                                  isTotalOverdrawn
                                    ? 'text-[var(--danger-text)]'
                                    : 'text-[var(--text-tertiary)]'
                                }`}
                              >
                                {isTotalOverdrawn
                                  ? '总预算已超支'
                                  : '受总预算限制'}
                              </div>
                            )}
                          </button>
                        </SquircleSurface>
                      );
                    })}
                  </div>
                ) : (
                  <SquircleSurface
                    radius={CAT_CARD_RADIUS}
                    clipContent
                    className="px-4 py-4 flex items-center justify-center gap-2 text-center select-none"
                  >
                    <PieChart
                      className="w-4 h-4 text-[var(--text-tertiary)] shrink-0"
                      strokeWidth={1.9}
                      aria-hidden="true"
                    />
                    <span className="text-[13px] font-medium text-[var(--text-tertiary)] leading-none">
                      {EMPTY_STATE_COPY.categoryBudget}
                    </span>
                  </SquircleSurface>
                )}
              </section>
            </>
          )}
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

      {/* Pending Income Allocation Drawer */}
      <IncomeAllocateDrawer
        open={incomeAllocateOpen}
        today={today}
        currentBudgetAmount={
          totalSnapshot?.effectiveBudget ?? totalRule?.amount ?? 0
        }
        pendingIncomes={pendingIncomes}
        categories={categories}
        savingsGoals={savingsGoals}
        onClose={() => setIncomeAllocateOpen(false)}
        onConfirm={handleConfirmIncomeAllocation}
        onDismiss={handleDismissPendingIncome}
      />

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
        cycles={cycles}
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
        initialSelectedDate={detailInitialDate}
        onClose={() => {
          setDetailRuleId(null);
          setDetailInitialDate(null);
        }}
        onEditRule={(rule) => {
          setDetailRuleId(null);
          setDetailInitialDate(null);
          openEditBudgetDrawer(rule);
        }}
        onDeleteRule={(ruleId) => {
          onDeleteBudgetRule(ruleId);
          setDetailRuleId(null);
          setDetailInitialDate(null);
        }}
        onCreateRuleFromCycle={(cycleRule) => {
          setDetailRuleId(null);
          setDetailInitialDate(null);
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
