import { describe, expect, it } from 'vitest';
import { DEFAULT_CATEGORIES, type Transaction } from '../types/ledger';
import {
  extractQuickSearchTags,
  formatDayHeadingWithWeekday,
  formatTransactionDate,
  formatTransactionDateTime,
  searchTransactions,
  splitHighlightSegments,
} from './search';

const sampleTransactions: Transaction[] = [
  {
    id: 'tx_1',
    type: 'expense',
    amount: 18.5,
    categoryId: 'cat_exp_drink',
    note: '瑞幸生椰拿铁',
    date: '2026-12-01',
    createdAt: new Date(2026, 11, 1, 9, 15).getTime(),
  },
  {
    id: 'tx_2',
    type: 'expense',
    amount: 32,
    categoryId: 'cat_exp_food',
    note: '午饭黄焖鸡',
    date: '2026-12-01',
    createdAt: new Date(2026, 11, 1, 12, 30).getTime(),
  },
  {
    id: 'tx_3',
    type: 'income',
    amount: 200,
    categoryId: 'cat_inc_parttime',
    note: 'Coffee shop shift',
    date: '2025-11-20',
    createdAt: new Date(2025, 10, 20, 18, 5).getTime(),
  },
  {
    id: 'tx_4',
    type: 'expense',
    amount: 16,
    categoryId: 'cat_exp_drink',
    note: '瑞幸美式',
    date: '2026-11-28',
    createdAt: new Date(2026, 10, 28, 10, 0).getTime(),
  },
];

describe('searchTransactions', () => {
  it('matches notes and category names case-insensitively across all dates and summarizes totals', () => {
    const byNote = searchTransactions(
      sampleTransactions,
      DEFAULT_CATEGORIES,
      '瑞幸',
    );
    expect(byNote.items.map((t) => t.id)).toEqual(['tx_1', 'tx_4']);
    expect(byNote.totalExpense).toBe(34.5);
    expect(byNote.totalIncome).toBe(0);

    const byEnglishNote = searchTransactions(
      sampleTransactions,
      DEFAULT_CATEGORIES,
      'coffee',
    );
    expect(byEnglishNote.items.map((t) => t.id)).toEqual(['tx_3']);
    expect(byEnglishNote.totalExpense).toBe(0);
    expect(byEnglishNote.totalIncome).toBe(200);

    const byCategory = searchTransactions(
      sampleTransactions,
      DEFAULT_CATEGORIES,
      '奶茶咖啡',
    );
    expect(byCategory.items.map((t) => t.id)).toEqual(['tx_1', 'tx_4']);
  });

  it('sorts matches by date descending then createdAt descending', () => {
    const txs: Transaction[] = [
      {
        id: 'a',
        type: 'expense',
        amount: 10,
        categoryId: 'cat_exp_food',
        note: '面条',
        date: '2026-12-01',
        createdAt: 1000,
      },
      {
        id: 'b',
        type: 'expense',
        amount: 20,
        categoryId: 'cat_exp_food',
        note: '面条',
        date: '2026-12-01',
        createdAt: 2000,
      },
      {
        id: 'c',
        type: 'expense',
        amount: 30,
        categoryId: 'cat_exp_food',
        note: '面条',
        date: '2026-12-02',
        createdAt: 500,
      },
    ];

    const res = searchTransactions(txs, DEFAULT_CATEGORIES, '面条');
    expect(res.items.map((t) => t.id)).toEqual(['c', 'b', 'a']);
  });
});

describe('extractQuickSearchTags', () => {
  it('extracts frequent categories and notes up to maxCount with deduplication', () => {
    const tags = extractQuickSearchTags(
      sampleTransactions,
      DEFAULT_CATEGORIES,
      6,
    );
    expect(tags.length).toBeGreaterThanOrEqual(4);
    expect(tags.length).toBeLessThanOrEqual(6);
    expect(tags).toContain('奶茶咖啡');
    expect(tags).toContain('餐饮');
    expect(tags).toContain('瑞幸生椰拿铁');
  });

  it('falls back to default categories when history is empty', () => {
    const tags = extractQuickSearchTags([], DEFAULT_CATEGORIES, 6);
    expect(tags).toEqual(['餐饮', '饮料', '奶茶咖啡', '零食']);
  });
});

describe('date formatting & highlight helpers', () => {
  it('formats same-year vs cross-year transaction dates without time', () => {
    expect(formatTransactionDate(sampleTransactions[0].date, 2026)).toBe(
      '12月1日',
    );
    expect(formatTransactionDate(sampleTransactions[2].date, 2026)).toBe(
      '2025.11.20',
    );
    expect(formatTransactionDate('2026-12-07')).toBe('12月7日');
  });

  it('formats same-year vs cross-year transaction timestamps correctly', () => {
    expect(formatTransactionDateTime(sampleTransactions[0], 2026)).toBe(
      '12月1日 09:15',
    );
    expect(formatTransactionDateTime(sampleTransactions[2], 2026)).toBe(
      '2025.11.20 18:05',
    );
  });

  it('formats day heading with Chinese weekday', () => {
    // 2026-12-01 is Tuesday (周二)
    expect(formatDayHeadingWithWeekday('2026-12-01')).toBe('12月1日 周二');
  });

  it('splits highlight segments case-insensitively', () => {
    expect(splitHighlightSegments('Coffee Shop', 'coffee')).toEqual([
      { text: 'Coffee', highlight: true },
      { text: ' Shop', highlight: false },
    ]);
  });
});
