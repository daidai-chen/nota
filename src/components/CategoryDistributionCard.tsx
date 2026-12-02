import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';
import type { Category, Transaction, TransactionType } from '../types/ledger';
import { formatSmartAmount } from '../core/budget';
import {
  DONUT_CENTER,
  DONUT_INNER_RADIUS,
  DONUT_MID_RADIUS,
  DONUT_OUTER_RADIUS,
  DONUT_SIZE,
  buildCategoryDistribution,
} from '../core/categoryDistribution';
import { CategoryIcon } from '../utils/icons';

const AUTO_RESTORE_MS = 3000;
const MAX_COLLAPSED_ITEMS = 5;
const SLICE_ICON_SIZE = 17;

export interface CategoryDistributionCardProps {
  transactions: Transaction[];
  categories: Category[];
  /** Changes when the user switches month or budget cycle, resetting selection & collapse state */
  scopeKey: string;
  /** Contextual period prefix for empty expense copy, e.g. "本月" or "本周期" */
  emptyPeriodPrefix?: string;
  /** Called when a user taps a category row to drill down into TransactionDrawer */
  onSelectCategory: (categoryId: string, type: TransactionType) => void;
}

function getCenterAmountSizeClass(text: string): string {
  if (text.length <= 7) return 'text-[22px]';
  if (text.length <= 9) return 'text-[18px]';
  return 'text-[15px]';
}

export function CategoryDistributionCard({
  transactions,
  categories,
  scopeKey,
  emptyPeriodPrefix = '当前周期',
  onSelectCategory,
}: CategoryDistributionCardProps) {
  const [activeType, setActiveType] = useState<TransactionType>('expense');
  const [selectedCategoryId, setSelectedCategoryId] = useState<string | null>(
    null,
  );
  const [expanded, setExpanded] = useState(false);

  const restoreTimerRef = useRef<number | null>(null);

  const clearRestoreTimer = useCallback(() => {
    if (restoreTimerRef.current !== null) {
      window.clearTimeout(restoreTimerRef.current);
      restoreTimerRef.current = null;
    }
  }, []);

  const resetSelection = useCallback(() => {
    clearRestoreTimer();
    setSelectedCategoryId(null);
  }, [clearRestoreTimer]);

  // Clear pending timer on unmount
  useEffect(() => {
    return () => {
      clearRestoreTimer();
    };
  }, [clearRestoreTimer]);

  // Reset donut selection and list expansion when switching period/month
  useEffect(() => {
    resetSelection();
    setExpanded(false);
  }, [scopeKey, resetSelection]);

  const distribution = useMemo(
    () => buildCategoryDistribution(transactions, categories, activeType),
    [transactions, categories, activeType],
  );

  // If live edits/deletions remove the currently selected category, restore default immediately
  useEffect(() => {
    if (
      selectedCategoryId &&
      !distribution.items.some((item) => item.categoryId === selectedCategoryId)
    ) {
      resetSelection();
    }
  }, [distribution.items, selectedCategoryId, resetSelection]);

  const handleSwitchType = useCallback(
    (nextType: TransactionType) => {
      if (nextType === activeType) return;
      resetSelection();
      setExpanded(false);
      setActiveType(nextType);
    },
    [activeType, resetSelection],
  );

  const handleSelectSlice = useCallback(
    (categoryId: string) => {
      if (selectedCategoryId === categoryId) {
        resetSelection();
        return;
      }
      clearRestoreTimer();
      setSelectedCategoryId(categoryId);
      restoreTimerRef.current = window.setTimeout(() => {
        restoreTimerRef.current = null;
        setSelectedCategoryId(null);
      }, AUTO_RESTORE_MS);
    },
    [selectedCategoryId, resetSelection, clearRestoreTimer],
  );

  const isIncome = activeType === 'income';
  const amountColorClass = isIncome ? 'text-white/85' : 'text-white';
  const isEmpty = distribution.items.length === 0;

  const selectedItem = useMemo(
    () =>
      selectedCategoryId
        ? (distribution.items.find(
            (item) => item.categoryId === selectedCategoryId,
          ) ?? null)
        : null,
    [distribution.items, selectedCategoryId],
  );

  const hasSelection = selectedItem !== null;
  const hasOverflow = distribution.items.length > MAX_COLLAPSED_ITEMS;
  const visibleItems =
    expanded || !hasOverflow
      ? distribution.items
      : distribution.items.slice(0, MAX_COLLAPSED_ITEMS);

  const totalAmountText = `¥${formatSmartAmount(distribution.totalAmount)}`;
  const selectedAmountText = selectedItem
    ? `¥${formatSmartAmount(selectedItem.amount)}`
    : '';
  const ringThickness = DONUT_OUTER_RADIUS - DONUT_INNER_RADIUS;

  return (
    <section className="bg-white/[0.06] backdrop-blur-xl border border-white/[0.09] shadow-[inset_0_1px_0_rgba(255,255,255,0.08)] rounded-[28px] p-5">
      {/* Header: Dynamic Title + Smoked Glass Segmented Toggle */}
      <div className="flex items-center justify-between gap-3 mb-4">
        <h2 className="text-[15px] font-bold text-white tracking-tight">
          {isIncome ? '收入分布' : '支出分布'}
        </h2>

        <div
          role="tablist"
          aria-label="收支分布切换"
          className="inline-flex items-center bg-white/[0.08] border border-white/[0.12] rounded-full p-[2px]"
        >
          {(['expense', 'income'] as const).map((tab) => {
            const active = activeType === tab;
            return (
              <button
                key={tab}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => handleSwitchType(tab)}
                className={`px-3 py-1 rounded-full text-[12px] leading-none transition-all duration-200 ${
                  active
                    ? 'bg-white/[0.22] text-white font-semibold shadow-[inset_0_1px_0_rgba(255,255,255,0.18)]'
                    : 'text-white/55 hover:text-white/80 font-medium'
                }`}
              >
                {tab === 'expense' ? '支出' : '收入'}
              </button>
            );
          })}
        </div>
      </div>

      {/* Pure SVG Frosted Opacity-Step Donut Chart (Plan A · No External Leader Lines) */}
      <div
        className="relative mx-auto flex items-center justify-center my-1"
        style={{ width: DONUT_SIZE, height: DONUT_SIZE }}
      >
        <svg
          width={DONUT_SIZE}
          height={DONUT_SIZE}
          viewBox={`0 0 ${DONUT_SIZE} ${DONUT_SIZE}`}
          className="overflow-visible select-none"
          role="img"
          aria-label={
            isIncome
              ? `收入分布环形图，总收入 ${totalAmountText}`
              : `支出分布环形图，总支出 ${totalAmountText}`
          }
        >
          {isEmpty ? (
            <g aria-hidden="true">
              <circle
                cx={DONUT_CENTER}
                cy={DONUT_CENTER}
                r={DONUT_MID_RADIUS}
                fill="none"
                stroke="rgba(255, 255, 255, 0.10)"
                strokeWidth={ringThickness}
              />
              <circle
                cx={DONUT_CENTER}
                cy={DONUT_CENTER}
                r={DONUT_MID_RADIUS}
                fill="none"
                stroke="rgba(255, 255, 255, 0.14)"
                strokeWidth={1.25}
                strokeDasharray="4 6"
              />
            </g>
          ) : (
            distribution.items.map((item) => {
              const isSelected = selectedCategoryId === item.categoryId;
              const catName = item.category?.name ?? '未分类';

              return (
                <g
                  key={item.categoryId}
                  role="button"
                  tabIndex={0}
                  aria-label={`${catName} ¥${formatSmartAmount(item.amount)}，占比 ${item.percentLabel}%`}
                  aria-pressed={isSelected}
                  onClick={() => handleSelectSlice(item.categoryId)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      handleSelectSlice(item.categoryId);
                    }
                  }}
                  className="cursor-pointer outline-none"
                  style={{
                    transformOrigin: `${DONUT_CENTER}px ${DONUT_CENTER}px`,
                    transform: isSelected ? 'scale(1.04)' : 'scale(1)',
                    opacity: hasSelection && !isSelected ? 0.55 : 1,
                    filter: isSelected
                      ? 'drop-shadow(0 0 10px rgba(255, 255, 255, 0.34))'
                      : 'none',
                    transition:
                      'transform 260ms cubic-bezier(0.22, 1, 0.36, 1), opacity 220ms ease, filter 260ms ease',
                  }}
                >
                  <path
                    d={item.path}
                    fill={item.fillColor}
                    fillRule={item.isFullCircle ? 'evenodd' : undefined}
                  />
                  {item.showIcon && (
                    <g
                      transform={`translate(${item.iconX - SLICE_ICON_SIZE / 2}, ${item.iconY - SLICE_ICON_SIZE / 2})`}
                      style={{ color: item.iconColor, pointerEvents: 'none' }}
                    >
                      <CategoryIcon
                        name={item.category?.icon ?? 'Tag'}
                        size={SLICE_ICON_SIZE}
                        className=""
                        strokeWidth={2.1}
                      />
                    </g>
                  )}
                </g>
              );
            })
          )}
        </svg>

        {/* Interactive Center Circle: tap to restore default when a slice is selected */}
        <button
          type="button"
          onClick={() => {
            if (hasSelection) resetSelection();
          }}
          aria-label={hasSelection ? '恢复总计显示' : undefined}
          tabIndex={hasSelection ? 0 : -1}
          className={`absolute rounded-full flex flex-col items-center justify-center text-center px-1.5 outline-none ${
            hasSelection ? 'cursor-pointer' : 'cursor-default'
          }`}
          style={{
            width: DONUT_INNER_RADIUS * 2 - 2,
            height: DONUT_INNER_RADIUS * 2 - 2,
          }}
        >
          {isEmpty ? (
            isIncome ? (
              <div
                key="empty-income"
                className="nota-donut-center-in flex flex-col items-center justify-center"
              >
                <span className="text-[12px] font-medium text-white/55 leading-snug">
                  暂无收入记录
                </span>
              </div>
            ) : (
              <div
                key="empty-expense"
                className="nota-donut-center-in flex flex-col items-center justify-center"
              >
                <span className="text-[12px] font-medium text-white/55 leading-tight">
                  总支出
                </span>
                <span className="text-[22px] font-extrabold tabular-nums text-white leading-tight mt-0.5">
                  ¥0
                </span>
              </div>
            )
          ) : selectedItem ? (
            <div
              key={`selected-${selectedItem.categoryId}`}
              className="nota-donut-center-in flex flex-col items-center justify-center max-w-full"
            >
              <CategoryIcon
                name={selectedItem.category?.icon ?? 'Tag'}
                className="w-[22px] h-[22px] text-white shrink-0 mb-1"
                strokeWidth={2}
              />
              <span
                className={`${getCenterAmountSizeClass(selectedAmountText)} font-extrabold tabular-nums leading-tight tracking-tight ${amountColorClass}`}
              >
                {selectedAmountText}
              </span>
              <span className="text-[12px] font-medium text-white/65 leading-tight mt-1 max-w-[92px] truncate">
                {selectedItem.category?.name ?? '未分类'}
              </span>
            </div>
          ) : (
            <div
              key={`default-${activeType}`}
              className="nota-donut-center-in flex flex-col items-center justify-center max-w-full"
            >
              <span className="text-[12px] font-medium text-white/55 leading-tight">
                {isIncome ? '总收入' : '总支出'}
              </span>
              <span
                className={`${getCenterAmountSizeClass(totalAmountText)} font-extrabold tabular-nums leading-tight tracking-tight mt-1 ${amountColorClass}`}
              >
                {totalAmountText}
              </span>
            </div>
          )}
        </button>
      </div>

      {/* Category Progress List or Empty State Hint */}
      {isEmpty ? (
        !isIncome && (
          <p className="text-[12px] text-white/45 text-center mt-2">
            {emptyPeriodPrefix}暂无支出记录
          </p>
        )
      ) : (
        <div className="mt-4">
          <div className="space-y-2">
            {visibleItems.map((item) => {
              const isHighlighted = selectedCategoryId === item.categoryId;
              const catName = item.category?.name ?? '未分类';

              return (
                <button
                  key={item.categoryId}
                  type="button"
                  onClick={() => onSelectCategory(item.categoryId, activeType)}
                  className={`w-full text-left rounded-full backdrop-blur-xl border shadow-[inset_0_1px_0_rgba(255,255,255,0.12)] px-4 py-2.5 flex items-center gap-3 active:scale-[0.99] transition-all duration-200 ${
                    isHighlighted
                      ? 'bg-white/[0.16] border-white/[0.28]'
                      : 'bg-white/[0.08] border-white/[0.14] hover:bg-white/[0.11] active:bg-white/[0.14]'
                  }`}
                >
                  {/* Left: Clean borderless white linear category icon */}
                  <CategoryIcon
                    name={item.category?.icon ?? 'Tag'}
                    className="w-5 h-5 text-white/90 shrink-0"
                    strokeWidth={2}
                  />

                  {/* Middle: Category Name + Percent + Opacity-Matched Thin Progress Bar */}
                  <div className="flex-1 min-w-0">
                    <div className="flex items-baseline gap-2 mb-1.5 min-w-0">
                      <span className="text-[14px] font-semibold text-white truncate">
                        {catName}
                      </span>
                      <span className="text-[12px] text-white/55 tabular-nums shrink-0">
                        {item.percentLabel}%
                      </span>
                    </div>
                    <div className="h-[4px] w-full rounded-full bg-white/[0.10] overflow-hidden">
                      <div
                        className="h-full rounded-full transition-all duration-300"
                        style={{
                          width: `${Math.max(3, Math.min(100, item.rawPercent))}%`,
                          backgroundColor: item.fillColor,
                        }}
                      />
                    </div>
                  </div>

                  {/* Right: Bold Tabular Amount + Subtle Chevron */}
                  <div className="flex items-center gap-1 shrink-0 tabular-nums">
                    <span
                      className={`text-[14px] font-bold tabular-nums ${amountColorClass}`}
                    >
                      ¥{formatSmartAmount(item.amount)}
                    </span>
                    <ChevronRight
                      className="w-4 h-4 text-white/35 shrink-0"
                      aria-hidden="true"
                    />
                  </div>
                </button>
              );
            })}
          </div>

          {hasOverflow && (
            <div className="mt-3 flex justify-center">
              <button
                type="button"
                onClick={() => setExpanded((prev) => !prev)}
                className="inline-flex items-center gap-1 px-4 py-1.5 rounded-full bg-white/[0.08] border border-white/[0.12] text-[12px] font-medium text-white/75 hover:bg-white/[0.13] hover:text-white active:scale-95 transition-all"
              >
                <span>{expanded ? '收起' : '查看更多'}</span>
                <ChevronDown
                  className={`w-3.5 h-3.5 text-white/55 transition-transform duration-200 ${
                    expanded ? 'rotate-180' : ''
                  }`}
                  aria-hidden="true"
                />
              </button>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
