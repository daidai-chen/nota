import type { LucideIcon } from 'lucide-react';

export const EMPTY_STATE_COPY = {
  records: '暂无记录',
  stats: '暂无分析',
  budget: '暂无预算',
  totalBudget: '暂无总预算',
  categoryBudget: '暂无分类预算',
  savings: '暂无储蓄',
  debts: '暂无债务',
  searchNoResults: '暂无相关记录',
  noExpense: '暂无支出',
  noIncome: '暂无收入',
} as const;

export type EmptyStateVariant = 'page' | 'drawer';

export interface EmptyStateProps {
  icon: LucideIcon;
  label: string;
  /** Optional single-line muted note when domain context is required (e.g. initial paid installments) */
  note?: string;
  /**
   * - 'page': full-canvas main view empty state (52px bold-stroke icon, 18px semibold label, optical golden center)
   * - 'drawer': sheet/drawer empty state (36px bold-stroke icon, 15px semibold label, compact vertical rhythm)
   */
  variant?: EmptyStateVariant;
  /** Replaces the variant's default vertical height/padding cleanly (avoids conflicting Tailwind utilities) */
  spacingClassName?: string;
  className?: string;
  ariaLabel?: string;
}

export const EMPTY_STATE_ICON_SIZE: Record<EmptyStateVariant, number> = {
  page: 52,
  drawer: 36,
};

export const EMPTY_STATE_ICON_STROKE_WIDTH = 2;

export const EMPTY_STATE_DEFAULT_SPACING: Record<EmptyStateVariant, string> = {
  page: 'min-h-[calc(100dvh-env(safe-area-inset-top)-env(safe-area-inset-bottom)-180px)] pb-6',
  drawer: 'py-10',
};

/** Exact headerless main-page spacing so Home/Stats align 0px-locked with Planning's 58px header */
export const EMPTY_STATE_HEADERLESS_PAGE_SPACING =
  'min-h-[calc(100dvh-env(safe-area-inset-top)-env(safe-area-inset-bottom)-122px)] pt-[58px] pb-6';

export function EmptyState({
  icon: Icon,
  label,
  note,
  variant = 'page',
  spacingClassName,
  className = '',
  ariaLabel,
}: EmptyStateProps) {
  const iconSize = EMPTY_STATE_ICON_SIZE[variant];
  const resolvedSpacing =
    spacingClassName ?? EMPTY_STATE_DEFAULT_SPACING[variant];
  const labelClassName =
    variant === 'drawer'
      ? 'mt-3 text-[15px] font-semibold tracking-[-0.01em] text-[var(--text-secondary)] leading-snug'
      : 'mt-4 text-[18px] font-semibold tracking-[-0.015em] text-[var(--text-secondary)] leading-snug';

  return (
    <div
      role={ariaLabel ? 'status' : undefined}
      aria-label={ariaLabel}
      className={`flex flex-col items-center justify-center text-center select-none px-4 ${resolvedSpacing} ${className}`.trim()}
    >
      <Icon
        size={iconSize}
        strokeWidth={EMPTY_STATE_ICON_STROKE_WIDTH}
        aria-hidden="true"
        className="text-[var(--text-secondary)] shrink-0"
      />
      <p className={labelClassName}>{label}</p>
      {note && (
        <p className="mt-1.5 text-[13px] font-medium text-[var(--text-tertiary)] tabular-nums leading-snug">
          {note}
        </p>
      )}
    </div>
  );
}
