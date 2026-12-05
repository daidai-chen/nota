import { useMemo, useState } from 'react';
import { CalendarRange, ChevronDown, Plus } from 'lucide-react';
import type {
  BudgetCycle,
  BudgetPeriod,
  BudgetRule,
  Category,
  Transaction,
} from '../types/ledger';
import { formatCycleRangeName, formatSmartAmount } from '../core/budget';
import {
  createImplicitCycleBudgetRule,
  getBudgetRuleSnapshot,
  isImplicitCycleBudgetRule,
  type BudgetRuleSnapshot,
} from '../core/budgetRules';
import { CategoryIcon } from '../utils/icons';
import {
  BudgetFormDrawer,
  type BudgetFormPreset,
} from '../components/BudgetFormDrawer';
import { BudgetDetailDrawer } from '../components/BudgetDetailDrawer';
import { CycleManageDrawer } from '../components/CycleManageDrawer';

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

const HERO_CARD_CLASS =
  'hero-glass w-full text-left rounded-[28px] p-5 backdrop-blur-2xl backdrop-saturate-125 border border-white/30 shadow-[0_20px_50px_rgba(0,0,0,0.28),inset_0_1px_1px_rgba(255,255,255,0.38)] active:scale-[0.985] transition-transform';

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
    <div className="relative pt-[9px]">
      {/* Downward Solid Pure White Pace Indicator Triangle above outer track edge */}
      <span
        aria-hidden="true"
        className="pointer-events-none absolute top-0 -translate-x-1/2 flex items-center justify-center"
        style={{ left: `${clampedPace * 100}%` }}
      >
        <svg
          width="8"
          height="5"
          viewBox="0 0 8 5"
          fill="none"
          className="block drop-shadow-[0_1px_2px_rgba(0,0,0,0.35)]"
        >
          <path d="M4 5L0 0H8L4 5Z" fill="#FFFFFF" />
        </svg>
      </span>

      {/* Track Groove */}
      <div
        className={`w-full rounded-full bg-white/[0.10] relative ${
          compact ? 'h-[7px]' : 'h-[10px]'
        }`}
      >
        {/* Pure White Spent Fill */}
        <div
          className={`h-full rounded-full transition-all duration-300 ${
            isOverBudget
              ? 'bg-white shadow-[0_0_10px_rgba(255,255,255,0.35)]'
              : 'bg-white/[0.85]'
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

  return (
    <main className="min-h-screen max-w-[480px] mx-auto px-4 pt-[calc(env(safe-area-inset-top)+20px)] pb-[calc(env(safe-area-inset-bottom)+96px)] space-y-4">
      {/* Top Bar: Symmetric Spacer + Centered Title + Pure White Pearl '+' Button */}
      <header className="flex items-center justify-between gap-2 px-1">
        <div className="w-10 h-10 shrink-0" aria-hidden="true" />

        <h1 className="text-[15px] font-extrabold text-white tracking-tight text-center">
          预算
        </h1>

        <button
          type="button"
          aria-label="新建预算"
          onClick={() => openCreateDrawer(null)}
          className="w-10 h-10 rounded-full bg-white shadow-[0_6px_20px_rgba(0,0,0,0.22)] flex items-center justify-center text-[var(--theme-ink)] active:scale-95 transition-transform shrink-0"
        >
          <Plus className="w-5 h-5" strokeWidth={2.5} />
        </button>
      </header>

      {/* Centered Living-Expense Cycle Switcher / Creator Pill */}
      <div className="flex justify-center">
        <button
          type="button"
          aria-label={activeCycle ? '切换或新建生活费周期' : '设置生活费周期'}
          onClick={() => setCycleDrawerOpen(true)}
          className="inline-flex items-center gap-1.5 h-8 px-3.5 rounded-full bg-white/[0.10] backdrop-blur-xl border border-white/[0.16] shadow-[inset_0_1px_0_rgba(255,255,255,0.12)] text-[12.5px] font-semibold text-white/90 hover:bg-white/[0.15] active:scale-95 transition-all tabular-nums max-w-full"
        >
          <CalendarRange
            className="w-3.5 h-3.5 text-white/75 shrink-0"
            strokeWidth={2}
          />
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
              className="w-3.5 h-3.5 text-white/60 shrink-0"
              strokeWidth={2.2}
            />
          )}
        </button>
      </div>

      {/* Top Full-Width Total Budget Hero Card */}
      {totalRule && totalSnapshot ? (
        <button
          type="button"
          onClick={() => setDetailRuleId(totalRule.id)}
          className={HERO_CARD_CLASS}
        >
          {/* Top Row */}
          <div className="flex items-center justify-between gap-2">
            <span className="hero-legible text-[15px] font-bold text-white truncate min-w-0">
              总预算
            </span>
            <span className="hero-legible text-[12px] font-semibold text-white/55 tabular-nums shrink-0">
              {getDaysBadgeText(totalSnapshot)}
            </span>
          </div>

          {/* Main Value Row */}
          <div className="mt-3.5 flex items-baseline flex-wrap gap-x-2 gap-y-1 tabular-nums">
            {totalSnapshot.isOverBudget ? (
              <>
                <span className="hero-legible text-[32px] font-extrabold text-white leading-none tracking-tight">
                  已超支 ¥{formatSmartAmount(Math.abs(totalSnapshot.remaining))}
                </span>
                <span className="hero-legible text-[13px] font-medium text-white/60">
                  (共 ¥{formatSmartAmount(totalSnapshot.effectiveBudget)})
                </span>
              </>
            ) : (
              <>
                <span className="hero-legible text-[36px] font-extrabold text-white leading-none tracking-tight">
                  ¥{formatSmartAmount(totalSnapshot.remaining)}
                </span>
                <span className="hero-legible text-[13px] font-medium text-white/60">
                  剩余 (共 ¥{formatSmartAmount(totalSnapshot.effectiveBudget)})
                </span>
              </>
            )}
          </div>

          {/* Progress Bar + Pace Indicator */}
          <div className="mt-3.5">
            <PaceProgressBar
              spentRatio={totalSnapshot.spentRatio}
              paceRatio={totalSnapshot.paceRatio}
              isOverBudget={totalSnapshot.isOverBudget}
            />
          </div>

          {/* Bottom Caption */}
          <div className="mt-3 flex items-center justify-between gap-2 text-[12px] font-medium text-white/60 tabular-nums">
            <span>
              {totalSnapshot.status === 'ended'
                ? `本周期共花费 ¥${formatSmartAmount(totalSnapshot.spent)}`
                : totalSnapshot.isOverBudget || totalSnapshot.remaining <= 0
                  ? '本期预算已用完'
                  : `接下来 ${totalSnapshot.remainingDays} 天每天 ¥${formatSmartAmount(totalSnapshot.dailyRemaining)}`}
            </span>
            <span className="text-white/45 shrink-0">
              {totalSnapshot.periodLabel}
            </span>
          </div>
        </button>
      ) : (
        <button
          type="button"
          onClick={() => openCreateDrawer({ categoryId: null })}
          className={HERO_CARD_CLASS}
        >
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0 space-y-1">
              <span className="hero-legible block text-[16px] font-bold text-white">
                尚未设定总预算
              </span>
              <p className="hero-legible text-[12.5px] text-white/60 leading-relaxed">
                设定每期总支出上限，实时对照消费节奏与时间进度
              </p>
            </div>
            <span className="px-3.5 py-1.5 rounded-full bg-white text-[var(--theme-ink)] text-[12px] font-bold shrink-0 shadow-[0_4px_14px_rgba(0,0,0,0.22)]">
              去设定
            </span>
          </div>
        </button>
      )}

      {/* 2-Column Category Budget Grid */}
      {categoryCards.length > 0 ? (
        <section aria-label="分类预算" className="grid grid-cols-2 gap-3">
          {categoryCards.map(({ rule, category, snapshot }) => (
            <button
              key={rule.id}
              type="button"
              onClick={() => setDetailRuleId(rule.id)}
              className="rounded-[28px] bg-white/[0.045] backdrop-blur-xl border border-white/[0.09] shadow-[inset_0_1px_0_rgba(255,255,255,0.08)] p-4 text-left active:scale-[0.98] transition-transform flex flex-col justify-between min-w-0"
            >
              {/* Top: Frameless White Icon + Category Name */}
              <div className="flex items-center gap-2 min-w-0">
                <CategoryIcon
                  name={category?.icon ?? 'Tag'}
                  className="w-5 h-5 text-white/90 shrink-0"
                  strokeWidth={2}
                />
                <span className="text-[14px] font-bold text-white truncate">
                  {category?.name ?? '未分类'}
                </span>
              </div>

              {/* Middle: Remaining / Overbudget Amount + Days Remaining */}
              <div className="mt-3.5 min-w-0">
                {snapshot.isOverBudget ? (
                  <div className="text-[18px] font-extrabold text-white tabular-nums leading-tight truncate">
                    已超支 ¥{formatSmartAmount(Math.abs(snapshot.remaining))}
                  </div>
                ) : (
                  <div className="flex items-baseline gap-1 min-w-0 tabular-nums">
                    <span className="text-[22px] font-extrabold text-white leading-none tracking-tight truncate">
                      ¥{formatSmartAmount(snapshot.remaining)}
                    </span>
                    <span className="text-[11px] font-medium text-white/55 shrink-0">
                      剩余
                    </span>
                  </div>
                )}

                <div className="mt-1.5 text-[11px] font-medium text-white/55 tabular-nums">
                  {getDaysBadgeText(snapshot)}
                </div>
              </div>

              {/* Bottom: Compact Progress Bar + Pace Indicator */}
              <div className="mt-3">
                <PaceProgressBar
                  spentRatio={snapshot.spentRatio}
                  paceRatio={snapshot.paceRatio}
                  isOverBudget={snapshot.isOverBudget}
                  compact
                />
              </div>
            </button>
          ))}
        </section>
      ) : (
        <section
          aria-label="分类预算"
          className="rounded-[28px] bg-white/[0.045] backdrop-blur-xl border border-white/[0.09] shadow-[inset_0_1px_0_rgba(255,255,255,0.08)] px-5 py-7 text-center space-y-2.5"
        >
          <p className="text-[13px] text-white/60">
            还没有分类预算，点击右上角 + 为餐饮、交通等分类单独设限
          </p>
          <button
            type="button"
            onClick={() => openCreateDrawer(null)}
            className="inline-flex items-center gap-1 px-4 h-9 rounded-full bg-white/[0.12] border border-white/[0.16] text-[12px] font-semibold text-white hover:bg-white/[0.18] active:scale-95 transition-all"
          >
            <Plus className="w-3.5 h-3.5" strokeWidth={2.3} />
            <span>添加分类预算</span>
          </button>
        </section>
      )}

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
