import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useReducedMotion } from 'motion/react';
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
import { buildSquircleMaskDataUri } from '../core/squircle';
import type { ResolvedTheme } from '../core/theme';
import {
  CategoryIcon,
  EMOJI_FONT_FAMILY,
  getCategoryBadgeBg,
  resolveCategoryEmoji,
} from '../utils/icons';
import { RollingAmount } from './RollingAmount';
import { SquircleSurface } from './SquircleSurface';

const AUTO_RESTORE_MS = 3000;
const MAX_COLLAPSED_ITEMS = 5;
const DONUT_RENDER_SIZE = 248;
const SLICE_ICON_SIZE = 21;
const CENTER_BUTTON_SIZE =
  Math.round((DONUT_INNER_RADIUS * 2 * DONUT_RENDER_SIZE) / DONUT_SIZE) - 6;
const CARD_SQUIRCLE_RADIUS = 36;
const BADGE_SIZE = 44;
const BADGE_RADIUS = 17;
const BADGE_SQUIRCLE_MASK = buildSquircleMaskDataUri(
  BADGE_SIZE,
  BADGE_SIZE,
  BADGE_RADIUS,
);
const CENTER_BADGE_SIZE = 36;
const CENTER_BADGE_RADIUS = 14;
const CENTER_BADGE_SQUIRCLE_MASK = buildSquircleMaskDataUri(
  CENTER_BADGE_SIZE,
  CENTER_BADGE_SIZE,
  CENTER_BADGE_RADIUS,
);

export interface CategoryDistributionCardProps {
  transactions: Transaction[];
  categories: Category[];
  resolvedTheme?: ResolvedTheme;
  /** Optional controlled transaction type ('expense' | 'income') synced with lower trend charts */
  activeType?: TransactionType;
  onChangeType?: (nextType: TransactionType) => void;
  /** Changes when the user switches month or budget cycle, resetting selection & collapse state */
  scopeKey: string;
  /** Contextual period prefix for empty expense copy, e.g. "本月" or "本周期" */
  emptyPeriodPrefix?: string;
  /** Called when a user taps a category row to drill down into TransactionDrawer */
  onSelectCategory: (categoryId: string, type: TransactionType) => void;
}

export function CategoryDistributionCard({
  transactions,
  categories,
  resolvedTheme = 'light',
  activeType: controlledType,
  onChangeType,
  scopeKey,
  emptyPeriodPrefix = '当前周期',
  onSelectCategory,
}: CategoryDistributionCardProps) {
  const prefersReducedMotion = useReducedMotion() ?? false;
  const [internalType, setInternalType] = useState<TransactionType>('expense');
  const activeType = controlledType ?? internalType;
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

  // Reset donut selection and list expansion when switching period/month or transaction type
  useEffect(() => {
    resetSelection();
    setExpanded(false);
  }, [scopeKey, activeType, resetSelection]);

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
      if (onChangeType) {
        onChangeType(nextType);
      } else {
        setInternalType(nextType);
      }
    },
    [activeType, onChangeType, resetSelection],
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
  const centerAmountValue = isEmpty
    ? '0'
    : selectedItem
      ? formatSmartAmount(selectedItem.amount)
      : formatSmartAmount(distribution.totalAmount);
  const centerAmountAriaPrefix = selectedItem
    ? (selectedItem.category?.name ?? '未分类')
    : isIncome
      ? '总收入'
      : '总支出';
  const ringThickness = DONUT_OUTER_RADIUS - DONUT_INNER_RADIUS;

  return (
    <SquircleSurface
      radius={CARD_SQUIRCLE_RADIUS}
      clipContent
      className="pt-5 pb-4"
    >
      {/* Header: HomePage-aligned Semibold Title + Porcelain Segmented Toggle */}
      <div className="px-[18px] flex items-center justify-between gap-3 mb-2">
        <h2 className="text-[16.5px] font-semibold text-[var(--text-primary)] tracking-tight">
          {isIncome ? '收入分布' : '支出分布'}
        </h2>

        <div
          role="tablist"
          aria-label="收支分布切换"
          className="nota-segmented-track relative grid grid-cols-2 p-[3px] rounded-full shrink-0"
        >
          <span
            aria-hidden="true"
            className="nota-segmented-thumb nota-reduced-transition pointer-events-none absolute top-[3px] bottom-[3px] left-[3px] w-[calc((100%-6px)/2)] rounded-full transition-transform duration-200 ease-out"
            style={{
              transform: `translate3d(${activeType === 'income' ? 100 : 0}%, 0, 0)`,
            }}
          />
          {(['expense', 'income'] as const).map((tab) => {
            const active = activeType === tab;
            return (
              <button
                key={tab}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => handleSwitchType(tab)}
                className={`nota-reduced-transition relative z-10 min-w-[48px] min-h-[30px] px-3.5 py-1.5 rounded-full text-[13.5px] leading-none flex items-center justify-center transition-colors duration-200 before:content-[''] before:absolute before:-inset-y-[7px] before:inset-x-0 ${
                  active
                    ? 'text-[var(--text-primary)] font-semibold'
                    : 'text-[#636366] dark:text-[var(--text-secondary)] font-medium'
                }`}
              >
                {tab === 'expense' ? '支出' : '收入'}
              </button>
            );
          })}
        </div>
      </div>

      {/* Pure SVG High-Contrast Monochrome Slender Rounded Donut Chart */}
      <div className="relative mx-auto flex items-center justify-center w-[248px] h-[248px] -mb-1">
        <svg
          width={DONUT_RENDER_SIZE}
          height={DONUT_RENDER_SIZE}
          viewBox={`0 0 ${DONUT_SIZE} ${DONUT_SIZE}`}
          className="w-full h-full overflow-visible select-none"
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
                    transform:
                      isSelected && !prefersReducedMotion
                        ? 'scale(1.04)'
                        : 'scale(1)',
                    opacity: hasSelection && !isSelected ? 0.45 : 1,
                    transition: prefersReducedMotion
                      ? 'none'
                      : 'transform 260ms cubic-bezier(0.22, 1, 0.36, 1), opacity 220ms ease',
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
                      dy="-0.03em"
                      textAnchor="middle"
                      dominantBaseline="central"
                      fontSize={SLICE_ICON_SIZE}
                      aria-hidden="true"
                      className="pointer-events-none select-none"
                      style={{
                        fontFamily: EMOJI_FONT_FAMILY,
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

        {/* Interactive Center Circle: Concentric Badge Emoji + RollingAmount + Category Name */}
        <button
          type="button"
          onClick={() => {
            if (hasSelection) resetSelection();
          }}
          aria-label={hasSelection ? '恢复总计显示' : undefined}
          tabIndex={hasSelection ? 0 : -1}
          className={`absolute rounded-full flex flex-col items-center justify-center text-center px-2 outline-none ${
            hasSelection ? 'cursor-pointer' : 'cursor-default'
          }`}
          style={{
            width: CENTER_BUTTON_SIZE,
            height: CENTER_BUTTON_SIZE,
          }}
        >
          {isEmpty && isIncome ? (
            <div
              key="empty-income"
              className="nota-donut-center-in flex flex-col items-center justify-center"
            >
              <span className="text-[13px] font-normal text-[var(--text-secondary)] leading-snug">
                暂无收入记录
              </span>
            </div>
          ) : (
            <div className="w-full flex flex-col items-center justify-center max-w-full overflow-visible">
              {selectedItem ? (
                <div
                  key={`icon-${selectedItem.categoryId}`}
                  className="nota-donut-center-in category-badge-squircle w-9 h-9 rounded-[14px] flex items-center justify-center shrink-0 mb-1"
                  style={{
                    backgroundColor: getCategoryBadgeBg(
                      selectedItem.categoryId,
                      selectedItem.category?.icon,
                    ),
                    WebkitMaskImage: CENTER_BADGE_SQUIRCLE_MASK,
                    maskImage: CENTER_BADGE_SQUIRCLE_MASK,
                    WebkitMaskSize: '100% 100%',
                    maskSize: '100% 100%',
                    WebkitMaskRepeat: 'no-repeat',
                    maskRepeat: 'no-repeat',
                  }}
                >
                  <CategoryIcon
                    name={selectedItem.category?.icon}
                    className="text-[20px]"
                  />
                </div>
              ) : (
                <span
                  key={`label-${activeType}`}
                  className="nota-donut-center-in text-[13px] font-medium text-[var(--text-secondary)] leading-tight mb-0.5"
                >
                  {isIncome ? '总收入' : '总支出'}
                </span>
              )}

              <RollingAmount
                value={centerAmountValue}
                variant="donut"
                tone={isIncome ? 'secondary' : 'primary'}
                layoutGroupId="nota-stats-donut-center"
                ariaLabelPrefix={centerAmountAriaPrefix}
              />

              {selectedItem && (
                <span
                  key={`name-${selectedItem.categoryId}`}
                  className="nota-donut-center-in text-[13px] font-medium text-[var(--text-secondary)] leading-tight mt-0.5 max-w-[104px] truncate"
                >
                  {selectedItem.category?.name ?? '未分类'}
                </span>
              )}
            </div>
          )}
        </button>
      </div>

      {/* Category Open Ranking List (HomePage-unified Pastel G2 Squircle Badges + Frameless Rhythm) */}
      {isEmpty ? (
        !isIncome && (
          <p className="px-[18px] text-[13.5px] font-normal text-[var(--text-tertiary)] text-center mt-2">
            {emptyPeriodPrefix}暂无支出记录
          </p>
        )
      ) : (
        <div className="mt-3">
          <div className="space-y-0.5">
            {visibleItems.map((item) => {
              const isHighlighted = selectedCategoryId === item.categoryId;
              const catName = item.category?.name ?? '未分类';
              const sliceFill = getDonutSliceColor(item.rank, resolvedTheme);

              return (
                <button
                  key={item.categoryId}
                  type="button"
                  onClick={() => onSelectCategory(item.categoryId, activeType)}
                  className={`relative w-full text-left px-[18px] py-3 flex items-center gap-3.5 active:opacity-65 transition-all duration-150 ${
                    isHighlighted ? 'bg-[var(--bg-subtle)]/65' : ''
                  }`}
                >
                  {/* Left: Concentric Apple G2 Squircle Emoji Badge matching HomePage Pastel Tints */}
                  <div
                    className="category-badge-squircle w-[44px] h-[44px] rounded-[17px] flex items-center justify-center shrink-0"
                    style={{
                      backgroundColor: getCategoryBadgeBg(
                        item.categoryId,
                        item.category?.icon,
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
                      name={item.category?.icon}
                      className="text-[22px]"
                    />
                  </div>

                  {/* Middle: HomePage-matched Semibold Category Name + Percent + 10px Recessed Monochrome Step Bar */}
                  <div className="flex-1 min-w-0">
                    <div className="flex items-baseline gap-2 min-w-0">
                      <span className="text-[16px] font-semibold text-[var(--text-primary)] truncate leading-snug">
                        {catName}
                      </span>
                      <span className="text-[13px] font-medium text-[var(--text-secondary)] tabular-nums shrink-0 leading-none">
                        {item.percentLabel}%
                      </span>
                    </div>
                    <div className="mt-2 nota-progress-track h-[10px] w-full rounded-full overflow-hidden">
                      {(() => {
                        const isDarkTopRank =
                          resolvedTheme === 'dark' &&
                          sliceFill.toUpperCase() === '#FFFFFF';
                        return (
                          <div
                            className={`h-full min-w-[10px] rounded-full transition-all duration-300 motion-reduce:transition-none ${
                              isDarkTopRank ? 'nota-progress-fill-compact' : ''
                            }`}
                            style={{
                              width: `${Math.max(3, Math.min(100, item.rawPercent))}%`,
                              ...(isDarkTopRank
                                ? {}
                                : { backgroundColor: sliceFill }),
                            }}
                          />
                        );
                      })()}
                    </div>
                  </div>

                  {/* Right: Semibold Tabular Amount + Subtle Chevron */}
                  <div className="flex items-center gap-0.5 shrink-0 tabular-nums">
                    <span
                      className={`font-num text-[16.5px] ${
                        isIncome ? 'font-medium' : 'font-semibold'
                      } tracking-[-0.01em] tabular-nums ${amountColorClass}`}
                    >
                      ¥{formatSmartAmount(item.amount)}
                    </span>
                    <ChevronRight
                      className="w-4 h-4 text-[var(--text-tertiary)] shrink-0"
                      strokeWidth={1.85}
                      aria-hidden="true"
                    />
                  </div>
                </button>
              );
            })}
          </div>

          {hasOverflow && (
            <div className="mt-2.5 flex justify-center">
              <button
                type="button"
                onClick={() => setExpanded((prev) => !prev)}
                className="relative before:content-[''] before:absolute before:-inset-y-2 before:-inset-x-2 inline-flex items-center gap-1 px-4 py-1.5 rounded-full bg-[var(--bg-subtle)] text-[13px] font-medium text-[var(--text-secondary)] active:scale-95 transition-all motion-reduce:transition-none"
              >
                <span>{expanded ? '收起' : '查看更多'}</span>
                <ChevronDown
                  className={`w-3.5 h-3.5 text-[var(--text-tertiary)] transition-transform duration-200 motion-reduce:transition-none ${
                    expanded ? 'rotate-180' : ''
                  }`}
                  strokeWidth={2}
                  aria-hidden="true"
                />
              </button>
            </div>
          )}
        </div>
      )}
    </SquircleSurface>
  );
}
