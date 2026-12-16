import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useReducedMotion } from 'motion/react';
import { AlertCircle, PieChart } from 'lucide-react';
import type { Category, SavingsGoal } from '../types/ledger';
import { formatMoney, roundMoney } from '../core/budget';
import {
  computeFillAllAmount,
  validateIncomeAllocation,
  type PendingPeriodIncomes,
} from '../core/incomeAllocation';
import { getSavingsOverview } from '../core/savings';
import { CategoryIcon, getCategoryBadgeBg } from '../utils/icons';
import { RollingAmount } from './RollingAmount';
import {
  applyDecimalAmountKey,
  formatLiveAmountDisplay,
  GlassFormSheet,
  InsetDivider,
  InsetGroupedCard,
  ModalSheetHeader,
  OnDemandKeypadDock,
  ROW_BADGE_MASK,
  triggerHaptic,
} from './PlanningFormPrimitives';

const BUDGET_ROW_KEY = '__budget__';

export interface IncomeAllocateConfirmPayload {
  budgetAdd: number;
  savingsAdds: Record<string, number>;
  nextBaselineAt: number;
}

export interface IncomeAllocateDrawerProps {
  open: boolean;
  today: string;
  currentBudgetAmount: number;
  pendingIncomes: PendingPeriodIncomes;
  categories: Category[];
  savingsGoals: SavingsGoal[];
  onClose: () => void;
  onConfirm: (payload: IncomeAllocateConfirmPayload) => void;
  onDismiss: (nextBaselineAt: number) => void;
}

function parseAmountString(raw: string | undefined): number {
  if (!raw) return 0;
  const parsed = parseFloat(raw);
  return Number.isFinite(parsed) && parsed > 0 ? roundMoney(parsed) : 0;
}

function formatAmountToInput(val: number): string {
  const rounded = roundMoney(val);
  if (rounded <= 0) return '0';
  return String(rounded);
}

export function IncomeAllocateDrawer({
  open,
  today,
  currentBudgetAmount,
  pendingIncomes,
  categories,
  savingsGoals,
  onClose,
  onConfirm,
  onDismiss,
}: IncomeAllocateDrawerProps) {
  const prefersReducedMotion = useReducedMotion() ?? false;
  const [budgetStr, setBudgetStr] = useState('0');
  const [savingsStrMap, setSavingsStrMap] = useState<Record<string, string>>(
    {},
  );
  const [activeTarget, setActiveTarget] = useState<string | null>(null);

  const rowRefs = useRef<Record<string, HTMLDivElement | null>>({});

  const categoryMap = useMemo(
    () => new Map(categories.map((c) => [c.id, c])),
    [categories],
  );

  // Only show unachieved (< 100%) savings goals
  const activeSavingsSnapshots = useMemo(
    () => getSavingsOverview(savingsGoals, today).activeSnapshots,
    [savingsGoals, today],
  );

  // Reset allocation inputs and keep keypad collapsed whenever drawer opens/closes
  useEffect(() => {
    setBudgetStr('0');
    setSavingsStrMap({});
    setActiveTarget(null);
  }, [open]);

  // Escape closes keypad first, then allows GlassFormSheet to close
  useEffect(() => {
    if (!open || activeTarget === null) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setActiveTarget(null);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, activeTarget]);

  // Keep focused row cleanly visible above the on-demand keypad on compact viewports (iPhone SE)
  useEffect(() => {
    if (!open || !activeTarget) return;
    const scrollActiveRow = () => {
      const node = rowRefs.current[activeTarget];
      if (!node) return;
      node.scrollIntoView({
        behavior: prefersReducedMotion ? 'auto' : 'smooth',
        block: 'nearest',
      });
    };
    scrollActiveRow();
    const timer = window.setTimeout(
      scrollActiveRow,
      prefersReducedMotion ? 0 : 220,
    );
    return () => window.clearTimeout(timer);
  }, [open, activeTarget, prefersReducedMotion]);

  const budgetAdd = useMemo(() => parseAmountString(budgetStr), [budgetStr]);

  const savingsAdds = useMemo(() => {
    const result: Record<string, number> = {};
    for (const snap of activeSavingsSnapshots) {
      const val = parseAmountString(savingsStrMap[snap.goal.id]);
      if (val > 0) {
        result[snap.goal.id] = val;
      }
    }
    return result;
  }, [activeSavingsSnapshots, savingsStrMap]);

  const validation = useMemo(
    () =>
      validateIncomeAllocation(
        pendingIncomes.totalAmount,
        budgetAdd,
        savingsAdds,
      ),
    [pendingIncomes.totalAmount, budgetAdd, savingsAdds],
  );

  const singleIncomeMeta = useMemo(() => {
    if (pendingIncomes.items.length !== 1) return null;
    const tx = pendingIncomes.items[0];
    const cat = categoryMap.get(tx.categoryId);
    return {
      emoji: cat?.icon ?? '🪙',
      name: cat?.name ?? '收入',
      note: tx.note.trim(),
    };
  }, [pendingIncomes.items, categoryMap]);

  const activeKeypadLabel = useMemo(() => {
    if (!activeTarget) return '';
    if (activeTarget === BUDGET_ROW_KEY) return '追加至本期总预算';
    const targetGoal = activeSavingsSnapshots.find(
      (s) => s.goal.id === activeTarget,
    )?.goal;
    return targetGoal ? `存入「${targetGoal.name}」` : '存入金额';
  }, [activeTarget, activeSavingsSnapshots]);

  const handleSelectRow = useCallback((rowKey: string) => {
    setActiveTarget(rowKey);
  }, []);

  const handleKeypadKey = useCallback(
    (key: string) => {
      if (!activeTarget) return;
      if (activeTarget === BUDGET_ROW_KEY) {
        setBudgetStr((prev) => applyDecimalAmountKey(prev, key));
        return;
      }
      setSavingsStrMap((prev) => ({
        ...prev,
        [activeTarget]: applyDecimalAmountKey(prev[activeTarget] ?? '0', key),
      }));
    },
    [activeTarget],
  );

  const handleKeypadClear = useCallback(() => {
    if (!activeTarget) return;
    if (activeTarget === BUDGET_ROW_KEY) {
      setBudgetStr('0');
      return;
    }
    setSavingsStrMap((prev) => ({
      ...prev,
      [activeTarget]: '0',
    }));
  }, [activeTarget]);

  const handleFillAll = useCallback(
    (rowKey: string) => {
      const currentVal =
        rowKey === BUDGET_ROW_KEY
          ? budgetAdd
          : (savingsAdds[rowKey] ?? 0);
      const nextVal = computeFillAllAmount(
        pendingIncomes.totalAmount,
        currentVal,
        validation.allocatedTotal,
      );
      if (nextVal === currentVal) return;

      triggerHaptic(6);
      const nextStr = formatAmountToInput(nextVal);
      if (rowKey === BUDGET_ROW_KEY) {
        setBudgetStr(nextStr);
      } else {
        setSavingsStrMap((prev) => ({
          ...prev,
          [rowKey]: nextStr,
        }));
      }
    },
    [
      budgetAdd,
      savingsAdds,
      pendingIncomes.totalAmount,
      validation.allocatedTotal,
    ],
  );

  const handleSubmit = useCallback(() => {
    if (!validation.isValid) return;
    const nextBaselineAt = Math.max(Date.now(), pendingIncomes.latestCreatedAt);
    onConfirm({
      budgetAdd: validation.budgetAdd,
      savingsAdds,
      nextBaselineAt,
    });
    onClose();
  }, [
    validation.isValid,
    validation.budgetAdd,
    pendingIncomes.latestCreatedAt,
    savingsAdds,
    onConfirm,
    onClose,
  ]);

  const handleDismiss = useCallback(() => {
    const nextBaselineAt = Math.max(Date.now(), pendingIncomes.latestCreatedAt);
    onDismiss(nextBaselineAt);
    onClose();
  }, [pendingIncomes.latestCreatedAt, onDismiss, onClose]);

  const keypadOpen = activeTarget !== null;
  const budgetActive = activeTarget === BUDGET_ROW_KEY;
  const budgetFillTarget = computeFillAllAmount(
    pendingIncomes.totalAmount,
    budgetAdd,
    validation.allocatedTotal,
  );
  const canFillBudget = budgetFillTarget !== budgetAdd;
  const budgetDisplayText = formatLiveAmountDisplay(budgetStr, budgetActive);
  const budgetIsZero = budgetAdd === 0 && !budgetStr.includes('.');

  return (
    <GlassFormSheet
      open={open}
      ariaLabel="分配收入"
      onClose={onClose}
      surfaceVariant="grouped"
      disableEscape={keypadOpen}
      onBodyBlankClick={() => {
        if (keypadOpen) setActiveTarget(null);
      }}
      header={
        <ModalSheetHeader
          title="分配收入"
          canSubmit={validation.isValid}
          onClose={onClose}
          onSubmit={handleSubmit}
          closeAriaLabel="取消"
          confirmAriaLabel="确认分配收入"
        />
      }
      bottomOverlay={
        <OnDemandKeypadDock
          open={keypadOpen}
          label={activeKeypadLabel}
          onKey={handleKeypadKey}
          onClear={handleKeypadClear}
          onDone={() => setActiveTarget(null)}
        />
      }
    >
      <div className="space-y-4 pt-1.5 pb-2">
        {/* Top Pending Income Summary Hero */}
        <section
          aria-label="待分配收入汇总"
          className="flex flex-col items-center text-center pt-1.5 pb-1 overflow-visible"
        >
          <div className="w-full overflow-visible">
            <RollingAmount
              value={formatMoney(pendingIncomes.totalAmount)}
              variant="budgetForm"
              layoutGroupId="nota-income-allocate-pending"
              ariaLabelPrefix="待分配收入"
            />
          </div>

          {/* Source Summary */}
          <div className="mt-1.5 flex items-center justify-center gap-1 text-[13px] text-[var(--text-secondary)] max-w-full px-3">
            {singleIncomeMeta ? (
              <>
                <CategoryIcon
                  name={singleIncomeMeta.emoji}
                  className="text-[14px] shrink-0"
                />
                <span className="truncate">
                  {singleIncomeMeta.note
                    ? `${singleIncomeMeta.name} · ${singleIncomeMeta.note}`
                    : singleIncomeMeta.name}
                </span>
              </>
            ) : (
              <span className="font-num tabular-nums">
                共 {pendingIncomes.items.length} 笔新收入
              </span>
            )}
          </div>

          {/* Live Remaining / Status Indicator */}
          <p
            role="status"
            aria-live="polite"
            className="mt-1 px-3 text-[13px] font-num tabular-nums leading-snug"
          >
            {validation.isOverAllocated ? (
              <span className="inline-flex items-center justify-center gap-1 font-medium text-[var(--danger-text)]">
                <AlertCircle
                  className="w-3.5 h-3.5 shrink-0"
                  strokeWidth={2}
                  aria-hidden="true"
                />
                <span>已超出待分配金额</span>
              </span>
            ) : validation.allocatedTotal > 0 && validation.remaining === 0 ? (
              <span className="font-medium text-[var(--text-primary)]">
                已全部分配
              </span>
            ) : (
              <span className="text-[var(--text-tertiary)]">
                剩余 ¥{formatMoney(validation.remaining)} 将留作结余
              </span>
            )}
          </p>
        </section>

        {/* Single Clean Inset Grouped Allocation Targets Card */}
        <InsetGroupedCard>
          {/* Row 1: Append to Current Total Budget */}
          <div
            ref={(el) => {
              rowRefs.current[BUDGET_ROW_KEY] = el;
            }}
            className={`flex items-center transition-colors ${
              budgetActive
                ? 'bg-black/[0.03] dark:bg-white/[0.06]'
                : ''
            }`}
          >
            <button
              type="button"
              data-keep-keypad="true"
              aria-label={`追加至本期总预算，当前分配 ¥${budgetDisplayText}，点击输入金额`}
              onClick={() => handleSelectRow(BUDGET_ROW_KEY)}
              className="flex-1 min-w-0 min-h-[64px] pl-4 pr-2 py-3 flex items-center gap-3 text-left active:bg-black/[0.03] dark:active:bg-white/[0.05] transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-black/20 dark:focus-visible:ring-white/30"
            >
              <div
                className="category-badge-squircle w-[44px] h-[44px] rounded-[17px] bg-[var(--bg-subtle)] flex items-center justify-center shrink-0 text-[var(--text-primary)]"
                style={{
                  WebkitMaskImage: ROW_BADGE_MASK,
                  maskImage: ROW_BADGE_MASK,
                  WebkitMaskSize: '100% 100%',
                  maskSize: '100% 100%',
                  WebkitMaskRepeat: 'no-repeat',
                  maskRepeat: 'no-repeat',
                }}
              >
                <PieChart
                  className="w-[20px] h-[20px]"
                  strokeWidth={1.85}
                  aria-hidden="true"
                />
              </div>

              <div className="flex-1 min-w-0">
                <div className="text-[15.5px] font-medium text-[var(--text-primary)] truncate leading-snug">
                  追加至本期总预算
                </div>
                <div
                  className={`mt-0.5 text-[12.5px] font-num tabular-nums truncate leading-tight ${
                    budgetAdd > 0
                      ? 'text-[var(--text-secondary)]'
                      : 'text-[var(--text-tertiary)]'
                  }`}
                >
                  {budgetAdd > 0
                    ? `将调整为 ¥${formatMoney(roundMoney(currentBudgetAmount + budgetAdd))}`
                    : `当前 ¥${formatMoney(currentBudgetAmount)}`}
                </div>
              </div>

              <span
                className={`shrink-0 inline-flex items-center px-2.5 py-1 rounded-[10px] font-num text-[16px] font-normal tabular-nums tracking-[-0.01em] transition-colors ${
                  budgetActive
                    ? 'bg-black/[0.06] dark:bg-white/[0.12] text-[var(--text-primary)] ring-1 ring-inset ring-black/[0.12] dark:ring-white/[0.22]'
                    : budgetIsZero
                      ? 'text-[var(--text-tertiary)]'
                      : 'text-[var(--text-primary)]'
                }`}
              >
                ¥{budgetDisplayText}
              </span>
            </button>

            <div className="shrink-0 pr-3.5 pl-1 flex items-center">
              <button
                type="button"
                disabled={!canFillBudget}
                aria-label="将剩余待分配金额全部追加至本期总预算"
                onClick={() => handleFillAll(BUDGET_ROW_KEY)}
                className={`relative before:content-[''] before:absolute before:-inset-y-2 before:-inset-x-1 h-7 min-w-[44px] px-2.5 rounded-full text-[12.5px] font-medium whitespace-nowrap transition-all focus:outline-none focus-visible:ring-2 focus-visible:ring-black/25 dark:focus-visible:ring-white/35 ${
                  canFillBudget
                    ? 'bg-[var(--bg-subtle)] text-[var(--text-primary)] active:scale-95'
                    : 'bg-[var(--bg-subtle)]/60 text-[var(--text-tertiary)] opacity-50 cursor-not-allowed'
                }`}
              >
                全部
              </button>
            </div>
          </div>

          {/* Rows 2..N: Unachieved Savings Goals */}
          {activeSavingsSnapshots.map((snap) => {
            const { goal, remainingAmount } = snap;
            const rawStr = savingsStrMap[goal.id] ?? '0';
            const val = savingsAdds[goal.id] ?? 0;
            const isRowActive = activeTarget === goal.id;
            const displayText = formatLiveAmountDisplay(rawStr, isRowActive);
            const isRowZero = val === 0 && !rawStr.includes('.');
            const fillTarget = computeFillAllAmount(
              pendingIncomes.totalAmount,
              val,
              validation.allocatedTotal,
            );
            const canFillRow = fillTarget !== val;

            return (
              <div key={goal.id}>
                <InsetDivider insetClassName="ml-[72px]" />
                <div
                  ref={(el) => {
                    rowRefs.current[goal.id] = el;
                  }}
                  className={`flex items-center transition-colors ${
                    isRowActive
                      ? 'bg-black/[0.03] dark:bg-white/[0.06]'
                      : ''
                  }`}
                >
                  <button
                    type="button"
                    data-keep-keypad="true"
                    aria-label={`存入储蓄目标 ${goal.name}，当前分配 ¥${displayText}，点击输入金额`}
                    onClick={() => handleSelectRow(goal.id)}
                    className="flex-1 min-w-0 min-h-[64px] pl-4 pr-2 py-3 flex items-center gap-3 text-left active:bg-black/[0.03] dark:active:bg-white/[0.05] transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-black/20 dark:focus-visible:ring-white/30"
                  >
                    <div
                      className="category-badge-squircle w-[44px] h-[44px] rounded-[17px] flex items-center justify-center shrink-0"
                      style={{
                        backgroundColor: getCategoryBadgeBg(
                          goal.id,
                          goal.emoji,
                        ),
                        WebkitMaskImage: ROW_BADGE_MASK,
                        maskImage: ROW_BADGE_MASK,
                        WebkitMaskSize: '100% 100%',
                        maskSize: '100% 100%',
                        WebkitMaskRepeat: 'no-repeat',
                        maskRepeat: 'no-repeat',
                      }}
                    >
                      <CategoryIcon name={goal.emoji} className="text-[22px]" />
                    </div>

                    <div className="flex-1 min-w-0">
                      <div className="text-[15.5px] font-medium text-[var(--text-primary)] truncate leading-snug">
                        {goal.name}
                      </div>
                      <div className="mt-0.5 text-[12.5px] font-num tabular-nums text-[var(--text-tertiary)] truncate leading-tight">
                        还差 ¥{formatMoney(remainingAmount)}
                      </div>
                    </div>

                    <span
                      className={`shrink-0 inline-flex items-center px-2.5 py-1 rounded-[10px] font-num text-[16px] font-normal tabular-nums tracking-[-0.01em] transition-colors ${
                        isRowActive
                          ? 'bg-black/[0.06] dark:bg-white/[0.12] text-[var(--text-primary)] ring-1 ring-inset ring-black/[0.12] dark:ring-white/[0.22]'
                          : isRowZero
                            ? 'text-[var(--text-tertiary)]'
                            : 'text-[var(--text-primary)]'
                      }`}
                    >
                      ¥{displayText}
                    </span>
                  </button>

                  <div className="shrink-0 pr-3.5 pl-1 flex items-center">
                    <button
                      type="button"
                      disabled={!canFillRow}
                      aria-label={`将剩余待分配金额全部存入 ${goal.name}`}
                      onClick={() => handleFillAll(goal.id)}
                      className={`relative before:content-[''] before:absolute before:-inset-y-2 before:-inset-x-1 h-7 min-w-[44px] px-2.5 rounded-full text-[12.5px] font-medium whitespace-nowrap transition-all focus:outline-none focus-visible:ring-2 focus-visible:ring-black/25 dark:focus-visible:ring-white/35 ${
                        canFillRow
                          ? 'bg-[var(--bg-subtle)] text-[var(--text-primary)] active:scale-95'
                          : 'bg-[var(--bg-subtle)]/60 text-[var(--text-tertiary)] opacity-50 cursor-not-allowed'
                      }`}
                    >
                      全部
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </InsetGroupedCard>

        {/* Bottom Lightweight Text-Only Ignore Exit */}
        <div className="pt-0.5 flex justify-center">
          <button
            type="button"
            onClick={handleDismiss}
            className="min-h-[44px] px-4 rounded-full inline-flex items-center justify-center text-[13.5px] font-medium text-[var(--text-tertiary)] active:opacity-60 transition-opacity focus:outline-none focus-visible:ring-2 focus-visible:ring-black/20 dark:focus-visible:ring-white/30"
          >
            暂不分配，忽略本次
          </button>
        </div>
      </div>
    </GlassFormSheet>
  );
}
