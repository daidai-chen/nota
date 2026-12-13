import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import {
  CalendarRange,
  MoreHorizontal,
  Pencil,
  PieChart,
  Trash2,
  X,
} from 'lucide-react';
import type {
  BudgetCycle,
  BudgetRule,
  Category,
  Transaction,
} from '../types/ledger';
import { formatMoney } from '../core/budget';
import {
  getBudgetPeriodRange,
  getBudgetRuleSnapshot,
  hasValidCustomCycleDates,
  isImplicitCycleBudgetRule,
  sortCyclesChronologically,
  type BudgetRuleSnapshot,
} from '../core/budgetRules';
import { getSmartBudgetInsight } from '../core/budgetSmart';
import { buildSquircleMaskDataUri } from '../core/squircle';
import { CategoryIcon, getCategoryBadgeBg } from '../utils/icons';
import { BottomSheet } from './BottomSheet';
import { DailyExpenseChart } from './DailyExpenseChart';
import { DailyTransactionList } from './DailyTransactionList';
import { EMPTY_STATE_COPY, EmptyState } from './EmptyState';
import { PeriodWheelPill } from './PeriodWheelPill';
import { RollingAmount } from './RollingAmount';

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
  onManageCycles?: () => void;
  onEditTransaction: (tx: Transaction) => void;
  onDuplicateTransaction: (tx: Transaction) => void;
  onDeleteTransaction: (id: string) => void;
}

const ARC_CX = 130;
const ARC_CY = 122;
const ARC_RADIUS = 93;
const ARC_START_DEG = 150;
const ARC_SWEEP_DEG = 240;
const ARC_STROKE = 16;

const HEADER_BADGE_SIZE = 28;
const HEADER_BADGE_RADIUS = 10;
const HEADER_BADGE_MASK = buildSquircleMaskDataUri(
  HEADER_BADGE_SIZE,
  HEADER_BADGE_SIZE,
  HEADER_BADGE_RADIUS,
);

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

function resolveCurrentCycleIdx(
  cycles: BudgetCycle[],
  referenceToday: string,
  activeCycleId: string | null,
): number {
  const ordered = sortCyclesChronologically(cycles);
  if (ordered.length === 0) return -1;
  if (activeCycleId) {
    const idx = ordered.findIndex((c) => c.id === activeCycleId);
    if (idx !== -1) return idx;
  }
  const containingIdx = ordered.findIndex(
    (c) => referenceToday >= c.startDate && referenceToday <= c.endDate,
  );
  if (containingIdx !== -1) return containingIdx;
  return ordered.length - 1;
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

  const tipR = ARC_RADIUS + 12;
  const baseR = ARC_RADIUS + 20.5;
  const halfBase = 5.2;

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
    ? formatMoney(Math.abs(snapshot.remaining))
    : formatMoney(snapshot.remaining);

  return (
    <div className="relative flex items-center justify-center pt-1 pb-1 overflow-visible">
      <svg
        viewBox="0 0 260 198"
        className="w-[260px] h-[198px] overflow-visible select-none"
        role="img"
        aria-label={`预算进度 ${Math.round(ratio * 100)}%`}
      >
        {/* High-Contrast Background Arc Track (L1/D1 Glass-adaptive) */}
        <path
          d={trackPath}
          fill="none"
          stroke="var(--glass-track-bg)"
          strokeWidth={ARC_STROKE}
          strokeLinecap="round"
        />

        {/* Spent Progress Arc: Monochrome normally, restrained Crimson when overbudget */}
        {ratio > 0 && (
          <path
            d={trackPath}
            fill="none"
            stroke={
              snapshot.isOverBudget ? 'var(--budget-over)' : 'var(--accent-bg)'
            }
            strokeWidth={ARC_STROKE}
            strokeLinecap="round"
            strokeDasharray={`${spentLen.toFixed(2)} ${(arcTotalLen + 4).toFixed(2)}`}
            className="nota-reduced-transition"
            style={{
              transition:
                'stroke-dasharray 320ms cubic-bezier(0.22, 1, 0.36, 1), stroke 220ms ease',
            }}
          />
        )}

        {/* Outer-Ring Monochrome Pace Indicator Triangle */}
        <polygon points={paceTrianglePoints} fill="var(--accent-bg)" />
      </svg>

      {/* Center Readout Overlay with RollingAmount (overflow-visible prevents blur clip) */}
      <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center pt-5 px-8 text-center overflow-visible">
        <div className="w-[164px] max-w-full overflow-visible">
          <RollingAmount
            value={mainDisplayAmount}
            variant="gauge"
            tone={snapshot.isOverBudget ? 'danger' : 'primary'}
            layoutGroupId={`nota-budget-gauge-${rule.id}`}
            ariaLabelPrefix={snapshot.isOverBudget ? '已超支' : '剩余预算'}
          />
        </div>
        <div className="mt-1.5 text-[12.5px] font-normal tabular-nums leading-none">
          {snapshot.isOverBudget ? (
            <>
              <span className="text-[var(--budget-over)]">已超支</span>
              <span className="text-[var(--text-secondary)]">
                {' '}
                · 共 ¥{formatMoney(snapshot.effectiveBudget)}
              </span>
            </>
          ) : (
            <span className="text-[var(--text-secondary)]">
              剩余 · 共 ¥{formatMoney(snapshot.effectiveBudget)}
            </span>
          )}
        </div>
        {showRollover && (
          <div className="mt-1 text-[11.5px] font-normal text-[var(--text-tertiary)] tabular-nums leading-none">
            含上期结转 {rolloverPrefix}
            {formatMoney(Math.abs(snapshot.rolloverAmount))}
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
  onManageCycles,
  onEditTransaction,
  onDuplicateTransaction,
  onDeleteTransaction,
}: BudgetDetailDrawerProps) {
  const prefersReducedMotion = useReducedMotion() ?? false;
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

  const isOneTimeCustomRange = activeRule
    ? hasValidCustomCycleDates(activeRule)
    : false;

  // Compute safe wheel offset bounds (always locked at maxIndex = 0 so user never enters future periods)
  const wheelMinIndex = useMemo(() => {
    if (!activeRule || isOneTimeCustomRange) return 0;
    if (activeRule.period === 'cycle') {
      const currentIdx = resolveCurrentCycleIdx(cycles, today, activeCycleId);
      return currentIdx > 0 ? -currentIdx : 0;
    }
    if (activeRule.period === 'daily') return -3650;
    if (activeRule.period === 'weekly') return -520;
    if (activeRule.period === 'monthly') return -120;
    return -30; // yearly
  }, [activeRule, isOneTimeCustomRange, cycles, today, activeCycleId]);

  const clampedOffset = Math.max(wheelMinIndex, Math.min(0, offset));

  const snapshot = useMemo(() => {
    if (!activeRule) return null;
    return getBudgetRuleSnapshot(
      activeRule,
      transactions,
      today,
      clampedOffset,
      {
        cycles,
        activeCycleId,
        useCycleInitialBudget: isImplicitCycle,
      },
    );
  }, [
    activeRule,
    transactions,
    today,
    clampedOffset,
    cycles,
    activeCycleId,
    isImplicitCycle,
  ]);

  const category = useMemo(() => {
    if (!activeRule || activeRule.categoryId === null) return null;
    return categories.find((c) => c.id === activeRule.categoryId) ?? null;
  }, [activeRule, categories]);

  const insight = useMemo(() => {
    if (!activeRule || !snapshot) return null;
    return getSmartBudgetInsight({
      rule: activeRule,
      snapshot,
      today,
      categories,
    });
  }, [activeRule, snapshot, today, categories]);

  const formatPeriodOffsetLabel = useCallback(
    (idx: number) => {
      if (!activeRule) return '';
      return (
        getBudgetPeriodRange(activeRule, today, idx, cycles, activeCycleId)
          ?.label ?? ''
      );
    },
    [activeRule, today, cycles, activeCycleId],
  );

  const handleChangePeriodOffset = useCallback((nextIdx: number) => {
    setOffset(Math.min(0, nextIdx));
  }, []);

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
        className="liquid-glass-circle-btn relative before:content-[''] before:absolute before:-inset-0.5 w-10 h-10 rounded-full flex items-center justify-center text-[var(--text-primary)] active:scale-95 transition-transform shrink-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-black/25 dark:focus-visible:ring-white/35"
      >
        <X className="w-[18px] h-[18px]" strokeWidth={2} />
      </button>

      {/* Total budget remains pure icon-free text; category budgets show concentric Morandi Emoji badge */}
      <div className="min-w-0 flex-1 flex items-center justify-center gap-2 px-1">
        {activeRule && activeRule.categoryId !== null && (
          <div
            className="category-badge-squircle w-[28px] h-[28px] rounded-[10px] flex items-center justify-center shrink-0"
            style={{
              backgroundColor: getCategoryBadgeBg(
                category?.id,
                category?.icon,
              ),
              WebkitMaskImage: HEADER_BADGE_MASK,
              maskImage: HEADER_BADGE_MASK,
              WebkitMaskSize: '100% 100%',
              maskSize: '100% 100%',
              WebkitMaskRepeat: 'no-repeat',
              maskRepeat: 'no-repeat',
            }}
          >
            <CategoryIcon name={category?.icon} className="text-[15px]" />
          </div>
        )}
        <h2 className="text-[16px] font-medium text-[var(--text-primary)] tracking-tight truncate">
          {title}
        </h2>
      </div>

      <div className="relative shrink-0" data-budget-detail-menu>
        <button
          type="button"
          aria-label="更多操作"
          aria-haspopup="menu"
          aria-expanded={menuOpen}
          onClick={() => {
            setMenuOpen((prev) => !prev);
            setConfirmDelete(false);
          }}
          className="liquid-glass-circle-btn relative before:content-[''] before:absolute before:-inset-0.5 w-10 h-10 rounded-full flex items-center justify-center text-[var(--text-primary)] active:scale-95 transition-transform focus:outline-none focus-visible:ring-2 focus-visible:ring-black/25 dark:focus-visible:ring-white/35"
        >
          <MoreHorizontal className="w-[18px] h-[18px]" strokeWidth={2} />
        </button>

        <AnimatePresence>
          {menuOpen && activeRule && (
            <motion.div
              role="menu"
              aria-label="预算操作菜单"
              initial={
                prefersReducedMotion
                  ? { opacity: 0 }
                  : { opacity: 0, scale: 0.78, y: -8, filter: 'blur(5px)' }
              }
              animate={
                prefersReducedMotion
                  ? { opacity: 1 }
                  : { opacity: 1, scale: 1, y: 0, filter: 'blur(0px)' }
              }
              exit={
                prefersReducedMotion
                  ? { opacity: 0, transition: { duration: 0.1 } }
                  : {
                      opacity: 0,
                      scale: 0.85,
                      y: -6,
                      filter: 'blur(4px)',
                      transition: { duration: 0.14 },
                    }
              }
              transition={
                prefersReducedMotion
                  ? { duration: 0.1 }
                  : { type: 'spring', stiffness: 460, damping: 30, mass: 0.76 }
              }
              style={{ transformOrigin: 'top right' }}
              className="liquid-glass-menu absolute right-0 top-[48px] z-40 w-[176px] rounded-[22px] p-1.5 space-y-0.5 will-change-transform"
            >
              {isImplicitCycle ? (
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setMenuOpen(false);
                    onCreateRuleFromCycle(activeRule);
                  }}
                  className="w-full px-3.5 py-2.5 rounded-[15px] flex items-center gap-2.5 text-[14px] font-normal text-[var(--text-primary)] hover:bg-black/[0.04] dark:hover:bg-white/[0.08] active:scale-[0.98] transition-all"
                >
                  <Pencil
                    className="w-4 h-4 text-[var(--text-secondary)] shrink-0"
                    strokeWidth={1.9}
                  />
                  <span>编辑预算</span>
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setMenuOpen(false);
                      setConfirmDelete(false);
                      onEditRule(activeRule);
                    }}
                    className="w-full px-3.5 py-2.5 rounded-[15px] flex items-center gap-2.5 text-[14px] font-normal text-[var(--text-primary)] hover:bg-black/[0.04] dark:hover:bg-white/[0.08] active:scale-[0.98] transition-all"
                  >
                    <Pencil
                      className="w-4 h-4 text-[var(--text-secondary)] shrink-0"
                      strokeWidth={1.9}
                    />
                    <span>编辑预算</span>
                  </button>

                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      if (confirmDelete) {
                        setMenuOpen(false);
                        setConfirmDelete(false);
                        onDeleteRule(activeRule.id);
                      } else {
                        setConfirmDelete(true);
                      }
                    }}
                    className={`w-full px-3.5 py-2.5 rounded-[15px] flex items-center gap-2.5 text-[14px] active:scale-[0.98] transition-all ${
                      confirmDelete
                        ? 'bg-[#E0434B] text-white font-medium shadow-sm'
                        : 'text-[var(--budget-over)] font-normal hover:bg-[var(--danger-soft)]'
                    }`}
                  >
                    <Trash2 className="w-4 h-4 shrink-0" strokeWidth={1.9} />
                    <span>{confirmDelete ? '确认删除' : '删除预算'}</span>
                  </button>
                </>
              )}
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </div>
  );

  const periodPillOverlay =
    activeRule && snapshot ? (
      <div className="pointer-events-none absolute inset-x-0 bottom-[calc(env(safe-area-inset-bottom)+14px)] z-30 flex justify-center px-4">
        <div className="pointer-events-auto max-w-full flex items-center gap-2">
          {isOneTimeCustomRange ? (
            <div
              aria-label={`自定义预算周期 ${snapshot.periodLabel}`}
              className="nota-glass-pill h-[46px] rounded-full px-5 inline-flex items-center justify-center max-w-full"
            >
              <span className="text-[14.5px] font-medium text-[var(--text-primary)] tracking-tight tabular-nums truncate max-w-[216px]">
                {snapshot.periodLabel}
              </span>
            </div>
          ) : (
            <PeriodWheelPill
              scopeKey={`${activeRule.id}:${activeRule.period}:${activeRule.startDay}:${activeCycleId ?? ''}`}
              valueIndex={clampedOffset}
              minIndex={wheelMinIndex}
              maxIndex={0}
              formatLabel={formatPeriodOffsetLabel}
              onChangeIndex={handleChangePeriodOffset}
              ariaLabel="历史预算周期滚轮，左右滑动或点击箭头切换周期"
              prevAriaLabel="上一周期"
              nextAriaLabel="下一周期"
              minWidthClassName="min-w-[148px]"
              maxWidthClassName="max-w-[220px]"
              labelClassName="text-[14px] font-medium"
            />
          )}

          {onManageCycles && (
            <motion.button
              type="button"
              aria-label="管理生活费周期"
              onClick={() => {
                setMenuOpen(false);
                setConfirmDelete(false);
                onManageCycles();
              }}
              whileTap={prefersReducedMotion ? undefined : { scale: 0.92 }}
              transition={{ type: 'spring', stiffness: 520, damping: 28 }}
              className="nota-glass-orb w-[46px] h-[46px] rounded-full flex items-center justify-center text-[var(--text-primary)] shrink-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-black/25 dark:focus-visible:ring-white/35"
            >
              <CalendarRange
                className="w-[18px] h-[18px]"
                strokeWidth={1.9}
                aria-hidden="true"
              />
            </motion.button>
          )}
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
      surfaceVariant="glass"
      showGrabber={true}
      headerPaddingClassName="px-4 pt-2.5 pb-2"
      heightClassName="h-[88vh] max-h-[88vh]"
    >
      {activeRule && snapshot ? (
        <div className="space-y-4 pb-24">
          {/* Frameless Semicircular Arc Gauge blended directly into glass sheet */}
          <section className="bg-transparent border-0 shadow-none px-1 pt-1 pb-1 overflow-visible">
            <BudgetArcGauge rule={activeRule} snapshot={snapshot} />

            {/* Live Smart Diagnosis Micro-Badge (yields to settlement summary on ended historical periods) */}
            {snapshot.status !== 'ended' && insight?.diagnosisBadge && (
              <div className="mt-0.5 mb-2.5 flex justify-center">
                <span
                  className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[11.5px] font-medium tabular-nums leading-snug ${
                    insight.diagnosisTone === 'over'
                      ? 'bg-[var(--danger-soft)] text-[var(--budget-over)]'
                      : 'bg-black/[0.05] dark:bg-white/[0.09] text-[var(--text-secondary)]'
                  }`}
                >
                  {insight.diagnosisBadge}
                </span>
              </div>
            )}

            {/* Dual-side Core Metrics Row (live daily allowance + yesterday saved, or historical settlement) */}
            <div className="mt-1 pt-3 border-t border-[var(--border-hairline)] flex items-center justify-between gap-3 text-[13px] font-medium tabular-nums">
              {snapshot.status === 'ended' ? (
                <>
                  <span className="text-[var(--text-secondary)] truncate">
                    本周期共花费{' '}
                    <span className="font-semibold text-[var(--text-primary)]">
                      ¥{formatMoney(snapshot.spent)}
                    </span>
                  </span>
                  <span
                    className={`shrink-0 font-semibold ${
                      snapshot.remaining < 0
                        ? 'text-[var(--budget-over)]'
                        : 'text-[var(--text-primary)]'
                    }`}
                  >
                    {snapshot.remaining >= 0
                      ? `结余 ¥${formatMoney(snapshot.remaining)}`
                      : `超支 ¥${formatMoney(Math.abs(snapshot.remaining))}`}
                  </span>
                </>
              ) : (
                <>
                  <span className="text-[var(--text-secondary)] truncate">
                    {snapshot.isOverBudget || snapshot.remaining <= 0
                      ? '本期预算已用完'
                      : `接下来 ${snapshot.remainingDays} 天每天 ¥${formatMoney(
                          snapshot.dailyRemaining,
                        )}`}
                  </span>
                  <span
                    className={`shrink-0 font-semibold ${
                      insight?.yesterdayStatus === 'overspent'
                        ? 'text-[var(--budget-over)]'
                        : 'text-[var(--text-primary)]'
                    }`}
                  >
                    {insight?.yesterdayLabel ??
                      `预计 ~¥${formatMoney(snapshot.projectedExpense)}`}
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

          {/* Lower Daily Grouped Expense List (V5.6.2 open feed with concentric squircle Emoji badges) */}
          <DailyTransactionList
            today={today}
            transactions={snapshot.matchedTransactions}
            categories={categories}
            onEditTransaction={onEditTransaction}
            onDuplicateTransaction={onDuplicateTransaction}
            onDeleteTransaction={onDeleteTransaction}
            emptyText={EMPTY_STATE_COPY.records}
            emptySpacingClassName="py-7"
            nested
          />
        </div>
      ) : (
        <EmptyState
          icon={PieChart}
          label={EMPTY_STATE_COPY.budget}
          variant="drawer"
          spacingClassName="py-14"
        />
      )}
    </BottomSheet>
  );
}
