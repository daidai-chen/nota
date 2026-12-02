import { describe, expect, it } from 'vitest';
import type { Transaction } from '../types/ledger';
import {
  extractCategoryNoteSuggestions,
  getHiddenNotesKey,
  hideNoteSuggestion,
  isNoteSuggestionActive,
  toggleNoteSuggestion,
  unhideMatchingNotes,
  type HiddenNotesMap,
} from './noteSuggestions';

function makeTx(
  overrides: Partial<Transaction> & { id: string },
): Transaction {
  return {
    type: 'expense',
    amount: 20,
    categoryId: 'cat_exp_food',
    note: '',
    date: '2026-12-02',
    createdAt: 1_700_000_000_000,
    ...overrides,
  };
}

describe('extractCategoryNoteSuggestions', () => {
  const today = '2026-12-02';

  it('returns empty array when no matching non-empty notes exist for the category', () => {
    const txs: Transaction[] = [
      makeTx({ id: '1', categoryId: 'cat_exp_food', note: '   ' }),
      makeTx({ id: '2', categoryId: 'cat_exp_food', note: '' }),
      makeTx({ id: '3', categoryId: 'cat_exp_drink', note: '瑞幸拿铁' }),
      makeTx({ id: '4', type: 'income', categoryId: 'cat_exp_food', note: '餐补' }),
    ];

    expect(
      extractCategoryNoteSuggestions(txs, 'expense', 'cat_exp_food', today),
    ).toEqual([]);
  });

  it('filters strictly by both type and categoryId and trims whitespace for deduplication', () => {
    const txs: Transaction[] = [
      makeTx({ id: '1', categoryId: 'cat_exp_food', note: ' 食堂午饭 ', date: '2026-12-01' }),
      makeTx({ id: '2', categoryId: 'cat_exp_food', note: '食堂午饭', date: '2026-11-30' }),
      makeTx({ id: '3', categoryId: 'cat_exp_food', note: '黄焖鸡', date: '2026-12-02' }),
      makeTx({ id: '4', categoryId: 'cat_exp_drink', note: '生椰拿铁', date: '2026-12-02' }),
      makeTx({ id: '5', type: 'income', categoryId: 'cat_inc_parttime', note: '家教', date: '2026-12-02' }),
    ];

    expect(
      extractCategoryNoteSuggestions(txs, 'expense', 'cat_exp_food', today),
    ).toEqual(['食堂午饭', '黄焖鸡']);

    expect(
      extractCategoryNoteSuggestions(txs, 'income', 'cat_inc_parttime', today),
    ).toEqual(['家教']);
  });

  it('weights frequency (+1) and recency within 60 days (+1.5) accurately', () => {
    // Reference: 2026-12-02
    // 60 days before 2026-12-02 is 2026-10-03 (inclusive -> +1.5, total 2.5)
    // 61 days before 2026-12-02 is 2026-10-02 (outside -> +0, total 1.0)
    const txs: Transaction[] = [
      // "老店拉面": 3 times older than 60 days => 3 * 1 = 3.0
      makeTx({ id: 'old1', note: '老店拉面', date: '2026-09-01', createdAt: 100 }),
      makeTx({ id: 'old2', note: '老店拉面', date: '2026-09-10', createdAt: 200 }),
      makeTx({ id: 'old3', note: '老店拉面', date: '2026-10-02', createdAt: 300 }),
      // "轻食沙拉": 2 times within 60 days => 2 * 2.5 = 5.0
      makeTx({ id: 'rec1', note: '轻食沙拉', date: '2026-10-03', createdAt: 400 }),
      makeTx({ id: 'rec2', note: '轻食沙拉', date: '2026-12-01', createdAt: 500 }),
      // "牛肉面": 1 time within 60 days => 2.5
      makeTx({ id: 'rec3', note: '牛肉面', date: '2026-11-25', createdAt: 600 }),
      // "麻辣烫": 2 times older than 60 days => 2.0
      makeTx({ id: 'old4', note: '麻辣烫', date: '2026-08-10', createdAt: 700 }),
      makeTx({ id: 'old5', note: '麻辣烫', date: '2026-08-15', createdAt: 800 }),
    ];

    // Expected score order: 轻食沙拉 (5.0) > 老店拉面 (3.0) > 牛肉面 (2.5) > 麻辣烫 (2.0)
    expect(
      extractCategoryNoteSuggestions(txs, 'expense', 'cat_exp_food', today),
    ).toEqual(['轻食沙拉', '老店拉面', '牛肉面', '麻辣烫']);
  });

  it('caps output to top 6 suggestions and breaks ties by most recent usage', () => {
    const txs: Transaction[] = [
      makeTx({ id: '1', note: '备注A', date: '2026-11-10', createdAt: 100 }),
      makeTx({ id: '2', note: '备注B', date: '2026-11-12', createdAt: 200 }),
      makeTx({ id: '3', note: '备注C', date: '2026-11-15', createdAt: 300 }),
      makeTx({ id: '4', note: '备注D', date: '2026-11-18', createdAt: 400 }),
      makeTx({ id: '5', note: '备注E', date: '2026-11-20', createdAt: 500 }),
      makeTx({ id: '6', note: '备注F', date: '2026-11-25', createdAt: 600 }),
      makeTx({ id: '7', note: '备注G', date: '2026-12-01', createdAt: 700 }),
      makeTx({ id: '8', note: '备注H', date: '2026-12-01', createdAt: 900 }),
    ];

    expect(
      extractCategoryNoteSuggestions(txs, 'expense', 'cat_exp_food', today),
    ).toEqual(['备注H', '备注G', '备注F', '备注E', '备注D', '备注C']);
  });
});

describe('toggleNoteSuggestion & isNoteSuggestionActive', () => {
  it('fills directly when empty, concatenates with single space when non-empty, and toggles off when already present', () => {
    const step1 = toggleNoteSuggestion('', '午饭');
    expect(step1).toBe('午饭');
    expect(isNoteSuggestionActive(step1, '午饭')).toBe(true);
    expect(isNoteSuggestionActive(step1, '外卖')).toBe(false);

    const step2 = toggleNoteSuggestion('午饭   ', '外卖');
    expect(step2).toBe('午饭 外卖');
    expect(isNoteSuggestionActive(step2, '午饭')).toBe(true);
    expect(isNoteSuggestionActive(step2, '外卖')).toBe(true);

    const step3 = toggleNoteSuggestion(step2, '午饭');
    expect(step3).toBe('外卖');
    expect(isNoteSuggestionActive(step3, '午饭')).toBe(false);
    expect(isNoteSuggestionActive(step3, '外卖')).toBe(true);

    const step4 = toggleNoteSuggestion(step3, '外卖');
    expect(step4).toBe('');
  });

  it('handles multi-word suggestions cleanly in space-delimited notes', () => {
    const combined = toggleNoteSuggestion('午饭', 'Coffee shop');
    expect(combined).toBe('午饭 Coffee shop');
    expect(isNoteSuggestionActive(combined, 'Coffee shop')).toBe(true);
    expect(isNoteSuggestionActive('Coffee', 'Coffee shop')).toBe(false);

    const removed = toggleNoteSuggestion(combined, 'Coffee shop');
    expect(removed).toBe('午饭');
  });
});

describe('hidden notes filtering & automatic restoration', () => {
  const today = '2026-12-02';

  it('filters out hidden notes for the active category without modifying transactions', () => {
    const txs: Transaction[] = [
      makeTx({ id: '1', categoryId: 'cat_exp_food', note: '测试', date: '2026-12-02' }),
      makeTx({ id: '2', categoryId: 'cat_exp_food', note: '午饭', date: '2026-12-01' }),
      makeTx({ id: '3', categoryId: 'cat_exp_food', note: '代付', date: '2026-12-01' }),
    ];

    let hidden: HiddenNotesMap = {};
    hidden = hideNoteSuggestion(hidden, 'expense', 'cat_exp_food', '测试');
    hidden = hideNoteSuggestion(hidden, 'expense', 'cat_exp_food', '测试'); // dedupe
    hidden = hideNoteSuggestion(hidden, 'expense', 'cat_exp_food', '代付');

    const key = getHiddenNotesKey('expense', 'cat_exp_food');
    expect(key).toBe('expense_cat_exp_food');
    expect(hidden[key]).toEqual(['测试', '代付']);

    const suggestions = extractCategoryNoteSuggestions(
      txs,
      'expense',
      'cat_exp_food',
      today,
      6,
      hidden[key],
    );
    expect(suggestions).toEqual(['午饭']);
    // Historical transactions remain untouched
    expect(txs).toHaveLength(3);
  });

  it('auto-restores hidden notes when re-entered directly or inside space-separated tokens', () => {
    const initial: HiddenNotesMap = {
      expense_cat_exp_food: ['测试', '代付', 'Coffee shop'],
      income_cat_inc_parttime: ['代付'],
    };

    // Unrelated note returns exact same reference
    const unchanged = unhideMatchingNotes(
      initial,
      'expense',
      'cat_exp_food',
      '黄焖鸡',
    );
    expect(unchanged).toBe(initial);

    // Space-separated token + multi-word phrase match restores both in target category only
    const afterPartial = unhideMatchingNotes(
      initial,
      'expense',
      'cat_exp_food',
      '午饭 代付 Coffee shop',
    );
    expect(afterPartial.expense_cat_exp_food).toEqual(['测试']);
    expect(afterPartial.income_cat_inc_parttime).toEqual(['代付']);

    // Restoring last hidden item cleans up the category key
    const afterAll = unhideMatchingNotes(
      afterPartial,
      'expense',
      'cat_exp_food',
      ' 测试 ',
    );
    expect(afterAll.expense_cat_exp_food).toBeUndefined();
    expect(afterAll.income_cat_inc_parttime).toEqual(['代付']);
  });
});
