import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  MoreHorizontal,
  Pencil,
  Target,
  Trash2,
  X,
} from 'lucide-react';
import type {
  BudgetCycle,
  BudgetRule,
  Category,
  Transaction,
} from '../types/ledger';
import { formatSmartAmount } from '../core/budget';
import {
  getBudgetRuleSnapshot,
  isImplicitCycleBudgetRule,
  type BudgetRuleSnapshot,
} from '../core/budgetRules';
import { CategoryIcon } from '../utils/icons';
import { BottomSheet } from './BottomSheet';
import { DailyExpenseChart } from './DailyExpenseChart';
import { DailyTransactionList } from './DailyTransactionList';

export interface BudgetDetailDrawerProps {
  open: boolean;
  rule: BudgetRule | null;
  today: string;
  cycles: BudgetCycle[];
  activeCycleId: string | null;
  categories: Category[];
  transactions: Transaction[];
  onClose: () => void;
  onEditRule: (rule: BudgetRule) => void;
  onDeleteRule: (ruleId: string) => void;
  onCreateRuleFromCycle: (cycleRule: BudgetRule) => void;
  onEditTransaction: (tx: Transaction) => void;
  onDuplicateTransaction: (tx: Transaction) => void;
  onDeleteTransaction: (id: string) => void;
}

const ARC_CX = 130;
const ARC_CY = 122;
const ARC_RADIUS = 92;
const ARC_START_DEG = 150;
const ARC_SWEEP_DEG = 240;
const ARC_STROKE = 12;

function polarToCartesian(cx: number, cy: number, r: number, deg: number) {
  const rad = (deg * Math.PI) / 180;
  return {
    x: cx + r * Math.cos(rad),
    y: cy + r * Math.sin(rad),
  };
}

function describeArcPath(
  cx: number,
  cy: number,
  r: number,
  startDeg: number,
  endDeg: number,
): string {
  const start = polarToCartesian(cx, cy, r, startDeg);
  const end = polarToCartesian(cx, cy, r, endDeg);
  const largeArcFlag = endDeg - startDeg > 180 ? 1 : 0;
  return `M ${start.x.toFixed(2)} ${start.y.toFixed(2)} A ${r} ${r} 0 ${largeArcFlag} 1 ${end.x.toFixed(2)} ${end.y.toFixed(2)}`;
}

function BudgetArcGauge({
  rule,
  snapshot,
}: {
  rule: BudgetRule;
  snapshot: BudgetRuleSnapshot;
}) {
  const trackPath = describeArcPath(
    ARC_CX,
    ARC_CY,
    ARC_RADIUS,
    ARC_START_DEG,
    ARC_START_DEG + ARC_SWEEP_DEG,
  );

  const ratio = snapshot.isOverBudget
    ? 1
    : Math.min(1, Math.max(0, snapshot.spentRatio));
  const arcTotalLen = (ARC_SWEEP_DEG / 360) * 2 * Math.PI * ARC_RADIUS;
  const spentLen = ratio * arcTotalLen;

  // Outer-ring Pace Indicator triangle pointing radially inward toward center
  const clampedPace = Math.min(1, Math.max(0, snapshot.paceRatio));
  const paceDeg = ARC_START_DEG + clampedPace * ARC_SWEEP_DEG;
  const paceRad = (paceDeg * Math.PI) / 180;
  const ux = Math.cos(paceRad);
  const uy = Math.sin(paceRad);
  const tx = -uy;
  const ty = ux;

  const tipR = ARC_RADIUS + 9.5;
  const baseR = ARC_RADIUS + 17.5;
  const halfBase = 4.6;

  const pTipX = ARC_CX + ux * tipR;
  const pTipY = ARC_CY + uy * tipR;
  const pLeftX = ARC_CX + ux * baseR - tx * halfBase;
  const pLeftY = ARC_CY + uy * baseR - ty * halfBase;
  const pRightX = ARC_CX + ux * baseR + tx * halfBase;
  const pRightY = ARC_CY + uy * baseR + ty * halfBase;

  const paceTrianglePoints = `${pTipX.toFixed(2)},${pTipY.toFixed(2)} ${pLeftX.toFixed(2)},${pLeftY.toFixed(2)} ${pRightX.toFixed(2)},${pRightY.toFixed(2)}`;

  const showRollover = rule.rollover && snapshot.rolloverAmount !== 0;
  const rolloverPrefix = snapshot.rolloverAmount > 0 ? '+¥' : '-¥';

  const mainDisplayAmount = snapshot.isOverBudget
    ? formatSmartAmount(Math.abs(snapshot.remaining))
    : formatSmartAmount(snapshot.remaining);

  const amountSizeClass =
    mainDisplayAmount.length >= 8
      ? 'text-[26px]'
      : mainDisplayAmount.length >= 6
        ? 'text-[30px]'
        : 'text-[34px]';

  return (
    <div className="relative flex items-center justify-center pt-1 pb-1">
      <svg
        viewBox="0 0 260 198"
        className="w-[260px] h-[198px] overflow-visible select-none"
        role="img"
        aria-label={`预算进度 ${Math.round(ratio * 100)}%`}
      >
        {/* Background Arc Track */}
        <path
          d={trackPath}
          fill="none"
          stroke="rgba(255,255,255,0.10)"
          strokeWidth={ARC_STROKE}
          strokeLinecap="round"
        />

        {/* Spent Progress Arc */}
        {ratio > 0 && (
          <path
            d={trackPath}
            fill="none"
            stroke={snapshot.isOverBudget ? '#FFFFFF' : 'rgba(255,255,255,0.88)'}
            strokeWidth={ARC_STROKE}
            strokeLinecap="round"
            strokeDasharray={`${spentLen.toFixed(2)} ${(arcTotalLen + 4).toFixed(2)}`}
            style={{
              transition: 'stroke-dasharray 320ms cubic-bezier(0.22, 1, 0.36, 1)',
              filter: snapshot.isOverBudget
                ? 'drop-shadow(0 0 8px rgba(255,255,255,0.45))'
                : undefined,
            }}
          />
        )}

        {/* Outer-Ring Solid Pure White Pace Indicator Triangle */}
        <polygon
          points={paceTrianglePoints}
          fill="#FFFFFF"
          style={{
            filter: 'drop-shadow(0 1px 3px rgba(0,0,0,0.45))',
          }}
        />
      </svg>

      {/* Center Readout Overlay */}
      <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center pt-4 px-10 text-center">
        <div
          className={`${amountSizeClass} font-extrabold text-white tabular-nums leading-none tracking-tight`}
        >
          ¥{mainDisplayAmount}
        </div>
        <div className="mt-2 text-[12px] font-medium text-white/55 tabular-nums">
          {snapshot.isOverBudget
            ? `已超支 (共 ¥${formatSmartAmount(snapshot.effectiveBudget)})`
            : `剩余 (共 ¥${formatSmartAmount(snapshot.effectiveBudget)})`}
        </div>
        {showRollover && (
          <div className="mt-1 text-[11px] font-medium text-white/45 tabular-nums">
            含上期结转 {rolloverPrefix}
            {formatSmartAmount(Math.abs(snapshot.rolloverAmount))}
          </div>
        )}
      </div>
    </div>
  );
}

export function BudgetDetailDrawer({
  open,
  rule,
  today,
  cycles,
  activeCycleId,
  categories,
  transactions,
  onClose,
  onEditRule,
  onDeleteRule,
  onCreateRuleFromCycle,
  onEditTransaction,
  onDuplicateTransaction,
  onDeleteTransaction,
}: BudgetDetailDrawerProps) {
  const [offset, setOffset] = useState(0);
  const [menuOpen, setMenuOpen] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const lastRuleRef = useRef<BudgetRule | null>(rule);

  if (rule) {
    lastRuleRef.current = rule;
  }
  const activeRule = rule ?? lastRuleRef.current;

  // Reset offset & menu whenever drawer opens or switches rule
  useEffect(() => {
    if (open) {
      setOffset(0);
      setMenuOpen(false);
      setConfirmDelete(false);
    }
  }, [open, rule?.id]);

  // Close overflow menu when tapping anywhere outside
  useEffect(() => {
    if (!menuOpen) return;
    const handleOutside = (e: PointerEvent) => {
      const target = e.target as HTMLElement | null;
      if (target?.closest('[data-budget-detail-menu]')) return;
      setMenuOpen(false);
      setConfirmDelete(false);
    };
    document.addEventListener('pointerdown', handleOutside, true);
    return () =>
      document.removeEventListener('pointerdown', handleOutside, true);
  }, [menuOpen]);

  const isImplicitCycle = activeRule
    ? isImplicitCycleBudgetRule(activeRule)
    : false;

  const snapshot = useMemo(() => {
    if (!activeRule) return null;
    return getBudgetRuleSnapshot(activeRule, transactions, today, offset, {
      cycles,
      activeCycleId,
      useCycleInitialBudget: isImplicitCycle,
    });
  }, [activeRule, transactions, today, offset, cycles, activeCycleId, isImplicitCycle]);

  const category = useMemo(() => {
    if (!activeRule || activeRule.categoryId === null) return null;
    return categories.find((c) => c.id === activeRule.categoryId) ?? null;
  }, [activeRule, categories]);

  const title =
    !activeRule || activeRule.categoryId === null
      ? '总预算'
      : category?.name ?? '未分类';

  const header = (
    <div className="relative flex items-center justify-between gap-2">
      <button
        type="button"
        aria-label="关闭"
        onClick={onClose}
        className="w-9 h-9 rounded-full bg-white/[0.10] border border-white/[0.12] flex items-center justify-center text-white/85 active:scale-95 transition-transform shrink-0"
      >
        <X className="w-4 h-4" strokeWidth={2.2} />
      </button>

      <div className="min-w-0 flex-1 flex items-center justify-center gap-2 px-1">
        {!activeRule || activeRule.categoryId === null ? (
          <Target
            className="w-[18px] h-[18px] text-white/90 shrink-0"
            strokeWidth={2}
          />
        ) : (
          <CategoryIcon
            name={category?.icon ?? 'Tag'}
            className="w-[18px] h-[18px] text-white/90 shrink-0"
            strokeWidth={2}
          />
        )}
        <h2 className="text-[15px] font-extrabold text-white tracking-tight truncate">
          {title}
        </h2>
      </div>

      <div className="relative shrink-0" data-budget-detail-menu>
        <button
          type="button"
          aria-label="更多操作"
          aria-expanded={menuOpen}
          onClick={() => {
            setMenuOpen((prev) => !prev);
            setConfirmDelete(false);
          }}
          className="w-9 h-9 rounded-full bg-white/[0.10] border border-white/[0.12] flex items-center justify-center text-white/85 active:scale-95 transition-transform"
        >
          <MoreHorizontal className="w-4 h-4" strokeWidth={2.2} />
        </button>

        {menuOpen && activeRule && (
          <div className="absolute right-0 top-11 z-40 w-[176px] rounded-[22px] bg-[#181A2E]/95 backdrop-blur-2xl border border-white/[0.16] shadow-[0_14px_36px_rgba(0,0,0,0.48)] p-1.5 space-y-1">
            {isImplicitCycle ? (
              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false);
                  onCreateRuleFromCycle(activeRule);
                }}
                className="w-full px-3.5 py-2.5 rounded-[16px] flex items-center gap-2.5 text-[13px] font-semibold text-white/90 hover:bg-white/[0.10] active:scale-[0.98] transition-all"
              >
                <Pencil className="w-4 h-4 text-white/75 shrink-0" />
                <span>编辑预算</span>
              </button>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    setConfirmDelete(false);
                    onEditRule(activeRule);
                  }}
                  className="w-full px-3.5 py-2.5 rounded-[16px] flex items-center gap-2.5 text-[13px] font-semibold text-white/90 hover:bg-white/[0.10] active:scale-[0.98] transition-all"
                >
                  <Pencil className="w-4 h-4 text-white/75 shrink-0" />
                  <span>编辑预算</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    if (confirmDelete) {
                      setMenuOpen(false);
                      setConfirmDelete(false);
                      onDeleteRule(activeRule.id);
                    } else {
                      setConfirmDelete(true);
                    }
                  }}
                  className={`w-full px-3.5 py-2.5 rounded-[16px] flex items-center gap-2.5 text-[13px] active:scale-[0.98] transition-all ${
                    confirmDelete
                      ? 'bg-[#E0434B] text-white font-bold shadow-sm'
                      : 'text-[#F25C61] font-semibold hover:bg-[#E0434B]/[0.16]'
                  }`}
                >
                  <Trash2 className="w-4 h-4 shrink-0" />
                  <span>{confirmDelete ? '确认删除' : '删除预算'}</span>
                </button>
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );

  const periodPillOverlay = snapshot ? (
    <div className="pointer-events-none absolute inset-x-0 bottom-[calc(env(safe-area-inset-bottom)+14px)] z-30 flex justify-center px-4">
      <div className="pointer-events-auto inline-flex items-center gap-1.5 px-2 py-1.5 rounded-full bg-[#181A2C]/85 backdrop-blur-2xl border border-white/[0.16] shadow-[0_12px_32px_rgba(0,0,0,0.45)] max-w-full">
        <button
          type="button"
          aria-label="上一周期"
          disabled={!snapshot.hasPrevious}
          onClick={() => setOffset((prev) => prev - 1)}
          className={`w-8 h-8 rounded-full flex items-center justify-center transition-all ${
            snapshot.hasPrevious
              ? 'text-white hover:bg-white/[0.12] active:scale-90'
              : 'text-white/25 cursor-not-allowed'
          }`}
        >
          <ChevronLeft className="w-4 h-4" strokeWidth={2.4} />
        </button>

        <span className="px-2 text-[13px] font-bold text-white tabular-nums truncate">
          {snapshot.periodLabel}
        </span>

        <button
          type="button"
          aria-label="下一周期"
          disabled={!snapshot.hasNext}
          onClick={() => setOffset((prev) => Math.min(0, prev + 1))}
          className={`w-8 h-8 rounded-full flex items-center justify-center transition-all ${
            snapshot.hasNext
              ? 'text-white hover:bg-white/[0.12] active:scale-90'
              : 'text-white/25 cursor-not-allowed'
          }`}
        >
          <ChevronRight className="w-4 h-4" strokeWidth={2.4} />
        </button>
      </div>
    </div>
  ) : null;

  return (
    <BottomSheet
      open={open}
      ariaLabel={`${title}详情`}
      onClose={onClose}
      header={header}
      overlay={periodPillOverlay}
      heightClassName="h-[88vh] max-h-[88vh]"
    >
      {activeRule && snapshot ? (
        <div className="space-y-4 pb-20">
          {/* Top SVG Arc Gauge */}
          <section className="rounded-[28px] bg-white/[0.045] border border-white/[0.09] shadow-[inset_0_1px_0_rgba(255,255,255,0.08)] px-4 pt-3 pb-4">
            <BudgetArcGauge rule={activeRule} snapshot={snapshot} />

            {/* Dual-side Core Metrics Row */}
            <div className="mt-1 pt-3 border-t border-white/[0.08] flex items-center justify-between gap-3 text-[12.5px] font-semibold tabular-nums">
              {snapshot.status === 'ended' ? (
                <>
                  <span className="text-white/75 truncate">
                    本周期共花费 ¥{formatSmartAmount(snapshot.spent)}
                  </span>
                  <span className="text-white/90 shrink-0">
                    {snapshot.remaining >= 0
                      ? `结余 ¥${formatSmartAmount(snapshot.remaining)}`
                      : `超支 ¥${formatSmartAmount(Math.abs(snapshot.remaining))}`}
                  </span>
                </>
              ) : (
                <>
                  <span className="text-white/75 truncate">
                    {snapshot.isOverBudget || snapshot.remaining <= 0
                      ? '本期预算已用完'
                      : `接下来 ${snapshot.remainingDays} 天每天 ¥${formatSmartAmount(snapshot.dailyRemaining)}`}
                  </span>
                  <span className="text-white/90 shrink-0">
                    预计 ~¥{formatSmartAmount(snapshot.projectedExpense)}
                  </span>
                </>
              )}
            </div>
          </section>

          {/* Middle Daily (or Monthly for yearly rule) Expense Bar Chart */}
          <DailyExpenseChart
            startDate={snapshot.startDate}
            endDate={snapshot.endDate}
            transactions={transactions}
            filterCategoryId={activeRule.categoryId}
            granularity={activeRule.period === 'yearly' ? 'month' : 'auto'}
          />

          {/* Lower Daily Grouped Expense List */}
          <DailyTransactionList
            transactions={snapshot.matchedTransactions}
            categories={categories}
            onEditTransaction={onEditTransaction}
            onDuplicateTransaction={onDuplicateTransaction}
            onDeleteTransaction={onDeleteTransaction}
            emptyText="本周期暂无相关支出"
          />
        </div>
      ) : (
        <div className="py-12 text-center text-[13px] text-white/55">
          暂无预算周期数据
        </div>
      )}
    </BottomSheet>
  );
}
