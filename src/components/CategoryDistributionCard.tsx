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
  getDonutSliceColor,
} from '../core/categoryDistribution';
import type { ResolvedTheme } from '../core/theme';
import {
  CategoryIcon,
  EMOJI_FONT_FAMILY,
  resolveCategoryEmoji,
} from '../utils/icons';

const AUTO_RESTORE_MS = 3000;
const MAX_COLLAPSED_ITEMS = 5;
const SLICE_ICON_SIZE = 17;

export interface CategoryDistributionCardProps {
  transactions: Transaction[];
  categories: Category[];
  resolvedTheme?: ResolvedTheme;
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
  resolvedTheme = 'light',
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
  const amountColorClass = isIncome
    ? 'text-[var(--text-secondary)]'
    : 'text-[var(--text-primary)]';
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
    <section className="surface-card-lg p-5">
      {/* Header: Dynamic Title + Monochrome Segmented Toggle */}
      <div className="flex items-center justify-between gap-3 mb-4">
        <h2 className="text-[16px] font-bold text-[var(--text-primary)] tracking-tight">
          {isIncome ? '收入分布' : '支出分布'}
        </h2>

        <div
          role="tablist"
          aria-label="收支分布切换"
          className="inline-flex items-center bg-[var(--bg-subtle)] rounded-full p-[3px]"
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
                    ? 'bg-[var(--accent-bg)] text-[var(--accent-text)] font-semibold shadow-sm'
                    : 'text-[var(--text-secondary)] font-medium'
                }`}
              >
                {tab === 'expense' ? '支出' : '收入'}
              </button>
            );
          })}
        </div>
      </div>

      {/* Pure SVG Monochrome Step Donut Chart */}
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
                stroke="var(--bg-subtle)"
                strokeWidth={ringThickness}
              />
              <circle
                cx={DONUT_CENTER}
                cy={DONUT_CENTER}
                r={DONUT_MID_RADIUS}
                fill="none"
                stroke="var(--border-hairline)"
                strokeWidth={1.25}
                strokeDasharray="4 6"
              />
            </g>
          ) : (
            distribution.items.map((item) => {
              const isSelected = selectedCategoryId === item.categoryId;
              const catName = item.category?.name ?? '未分类';
              const sliceFill = getDonutSliceColor(item.rank, resolvedTheme);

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
                    opacity: hasSelection && !isSelected ? 0.5 : 1,
                    transition:
                      'transform 260ms cubic-bezier(0.22, 1, 0.36, 1), opacity 220ms ease',
                  }}
                >
                  <path
                    d={item.path}
                    fill={sliceFill}
                    fillRule={item.isFullCircle ? 'evenodd' : undefined}
                  />
                  {item.showIcon && (
                    <text
                      x={item.iconX}
                      y={item.iconY}
                      dy="0.03em"
                      textAnchor="middle"
                      dominantBaseline="central"
                      fontSize={SLICE_ICON_SIZE}
                      aria-hidden="true"
                      style={{
                        fontFamily: EMOJI_FONT_FAMILY,
                        pointerEvents: 'none',
                        userSelect: 'none',
                      }}
                    >
                      {resolveCategoryEmoji(item.category?.icon)}
                    </text>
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
                <span className="text-[13px] font-medium text-[var(--text-secondary)] leading-snug">
                  暂无收入记录
                </span>
              </div>
            ) : (
              <div
                key="empty-expense"
                className="nota-donut-center-in flex flex-col items-center justify-center"
              >
                <span className="text-[13px] font-medium text-[var(--text-secondary)] leading-tight">
                  总支出
                </span>
                <span className="font-num text-[22px] font-medium tabular-nums text-[var(--text-primary)] leading-tight tracking-[-0.02em] mt-0.5">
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
                name={selectedItem.category?.icon}
                className="text-[24px] shrink-0 mb-1"
              />
              <span
                className={`font-num ${getCenterAmountSizeClass(selectedAmountText)} ${isIncome ? 'font-normal' : 'font-medium'} tabular-nums leading-tight tracking-[-0.02em] ${amountColorClass}`}
              >
                {selectedAmountText}
              </span>
              <span className="text-[13px] font-medium text-[var(--text-secondary)] leading-tight mt-1 max-w-[92px] truncate">
                {selectedItem.category?.name ?? '未分类'}
              </span>
            </div>
          ) : (
            <div
              key={`default-${activeType}`}
              className="nota-donut-center-in flex flex-col items-center justify-center max-w-full"
            >
              <span className="text-[13px] font-medium text-[var(--text-secondary)] leading-tight">
                {isIncome ? '总收入' : '总支出'}
              </span>
              <span
                className={`font-num ${getCenterAmountSizeClass(totalAmountText)} ${isIncome ? 'font-normal' : 'font-medium'} tabular-nums leading-tight tracking-[-0.02em] mt-1 ${amountColorClass}`}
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
          <p className="text-[13px] text-[var(--text-tertiary)] text-center mt-2">
            {emptyPeriodPrefix}暂无支出记录
          </p>
        )
      ) : (
        <div className="mt-4">
          <div className="space-y-2">
            {visibleItems.map((item) => {
              const isHighlighted = selectedCategoryId === item.categoryId;
              const catName = item.category?.name ?? '未分类';
              const sliceFill = getDonutSliceColor(item.rank, resolvedTheme);

              return (
                <button
                  key={item.categoryId}
                  type="button"
                  onClick={() => onSelectCategory(item.categoryId, activeType)}
                  className={`w-full text-left rounded-full border px-4 py-2.5 flex items-center gap-3 active:scale-[0.99] transition-all duration-200 ${
                    isHighlighted
                      ? 'bg-[var(--bg-subtle)] border-black/15 dark:border-white/25'
                      : 'bg-[var(--bg-subtle)]/75 border-transparent hover:bg-[var(--bg-subtle)]'
                  }`}
                >
                  {/* Left: Clean frameless Emoji category icon */}
                  <CategoryIcon
                    name={item.category?.icon}
                    className="w-7 text-[21px] shrink-0"
                  />

                  {/* Middle: Category Name + Percent + Monochrome Thin Progress Bar */}
                  <div className="flex-1 min-w-0">
                    <div className="flex items-baseline gap-2 mb-1.5 min-w-0">
                      <span className="text-[15px] font-semibold text-[var(--text-primary)] truncate">
                        {catName}
                      </span>
                      <span className="text-[13.5px] text-[var(--text-secondary)] tabular-nums shrink-0">
                        {item.percentLabel}%
                      </span>
                    </div>
                    <div className="h-[4px] w-full rounded-full bg-black/[0.06] dark:bg-white/[0.10] overflow-hidden">
                      <div
                        className="h-full rounded-full transition-all duration-300"
                        style={{
                          width: `${Math.max(3, Math.min(100, item.rawPercent))}%`,
                          backgroundColor: sliceFill,
                        }}
                      />
                    </div>
                  </div>

                  {/* Right: Bold Tabular Amount + Subtle Chevron */}
                  <div className="flex items-center gap-1 shrink-0 tabular-nums">
                    <span
                      className={`font-num text-[15px] ${isIncome ? 'font-medium' : 'font-semibold'} tabular-nums ${amountColorClass}`}
                    >
                      ¥{formatSmartAmount(item.amount)}
                    </span>
                    <ChevronRight
                      className="w-4 h-4 text-[var(--text-tertiary)] shrink-0"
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
                className="inline-flex items-center gap-1 px-4 py-1.5 rounded-full bg-[var(--bg-subtle)] text-[12px] font-medium text-[var(--text-primary)] active:scale-95 transition-all"
              >
                <span>{expanded ? '收起' : '查看更多'}</span>
                <ChevronDown
                  className={`w-3.5 h-3.5 text-[var(--text-secondary)] transition-transform duration-200 ${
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
