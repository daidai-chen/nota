import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import {
  BarChart3,
  Inbox,
  PieChart,
  ReceiptText,
  Search,
  Target,
} from 'lucide-react';
import {
  EMPTY_STATE_COPY,
  EMPTY_STATE_DEFAULT_SPACING,
  EMPTY_STATE_HEADERLESS_PAGE_SPACING,
  EMPTY_STATE_ICON_SIZE,
  EMPTY_STATE_ICON_STROKE_WIDTH,
  EmptyState,
} from './EmptyState';

describe('EmptyState', () => {
  it('defines unified 暂无-prefixed minimal empty-state copy across pages, charts, and drawers', () => {
    expect(EMPTY_STATE_COPY.records).toBe('暂无记录');
    expect(EMPTY_STATE_COPY.stats).toBe('暂无分析');
    expect(EMPTY_STATE_COPY.budget).toBe('暂无预算');
    expect(EMPTY_STATE_COPY.totalBudget).toBe('暂无总预算');
    expect(EMPTY_STATE_COPY.categoryBudget).toBe('暂无分类预算');
    expect(EMPTY_STATE_COPY.savings).toBe('暂无储蓄');
    expect(EMPTY_STATE_COPY.debts).toBe('暂无债务');
    expect(EMPTY_STATE_COPY.searchNoResults).toBe('暂无相关记录');
    expect(EMPTY_STATE_COPY.noExpense).toBe('暂无支出');
    expect(EMPTY_STATE_COPY.noIncome).toBe('暂无收入');
  });

  it('renders frameless page empty states with 52px 2.0-stroke icon, 18px semibold label, and zero buttons or cards', () => {
    const cases = [
      { icon: Inbox, label: EMPTY_STATE_COPY.records },
      { icon: BarChart3, label: EMPTY_STATE_COPY.stats },
      { icon: PieChart, label: EMPTY_STATE_COPY.budget },
      { icon: Target, label: EMPTY_STATE_COPY.savings },
      { icon: ReceiptText, label: EMPTY_STATE_COPY.debts },
    ] as const;

    for (const item of cases) {
      const html = renderToStaticMarkup(
        createElement(EmptyState, {
          icon: item.icon,
          label: item.label,
          variant: 'page',
        }),
      );

      expect(html).toContain(item.label);
      expect(html).toContain(EMPTY_STATE_DEFAULT_SPACING.page);
      expect(html).toContain(`width="${EMPTY_STATE_ICON_SIZE.page}"`);
      expect(html).toContain(`height="${EMPTY_STATE_ICON_SIZE.page}"`);
      expect(html).toContain(`stroke-width="${EMPTY_STATE_ICON_STROKE_WIDTH}"`);
      expect(html).toContain('text-[var(--text-secondary)] shrink-0');
      expect(html).toContain(
        'mt-4 text-[18px] font-semibold tracking-[-0.015em] text-[var(--text-secondary)]',
      );
      expect(html).not.toContain('<button');
      expect(html).not.toContain('bg-[var(--bg-surface)]');
      expect(html).not.toContain('bg-[var(--bg-subtle)]');
      expect(html).not.toContain('shadow-');
    }

    const headerlessHtml = renderToStaticMarkup(
      createElement(EmptyState, {
        icon: Inbox,
        label: EMPTY_STATE_COPY.records,
        variant: 'page',
        spacingClassName: EMPTY_STATE_HEADERLESS_PAGE_SPACING,
      }),
    );
    expect(headerlessHtml).toContain(EMPTY_STATE_HEADERLESS_PAGE_SPACING);
    expect(headerlessHtml).not.toContain(EMPTY_STATE_DEFAULT_SPACING.page);
  });

  it('renders compact drawer empty state with 36px icon, 15px semibold label, clean spacing override, and optional note', () => {
    const searchHtml = renderToStaticMarkup(
      createElement(EmptyState, {
        icon: Search,
        label: EMPTY_STATE_COPY.searchNoResults,
        variant: 'drawer',
        spacingClassName: 'pt-16 pb-10',
      }),
    );

    expect(searchHtml).toContain('暂无相关记录');
    expect(searchHtml).toContain(`width="${EMPTY_STATE_ICON_SIZE.drawer}"`);
    expect(searchHtml).toContain(`height="${EMPTY_STATE_ICON_SIZE.drawer}"`);
    expect(searchHtml).toContain('mt-3 text-[15px] font-semibold');
    expect(searchHtml).toContain('pt-16 pb-10');
    expect(searchHtml).not.toContain('py-10');
    expect(searchHtml).not.toContain('<button');

    const debtHtml = renderToStaticMarkup(
      createElement(EmptyState, {
        icon: Inbox,
        label: EMPTY_STATE_COPY.records,
        note: '已含期初 3 期',
        variant: 'drawer',
        spacingClassName: 'py-8',
      }),
    );

    expect(debtHtml).toContain('暂无记录');
    expect(debtHtml).toContain('已含期初 3 期');
    expect(debtHtml).toContain('py-8');
    expect(debtHtml).not.toContain('py-10');
    expect(debtHtml).not.toContain('<button');
  });
});
