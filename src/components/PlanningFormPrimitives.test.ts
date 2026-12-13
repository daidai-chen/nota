import { describe, expect, it } from 'vitest';
import {
  applyDecimalAmountKey,
  formatChineseFullDate,
  formatLiveAmountDisplay,
  formatShortMonthDay,
} from './PlanningFormPrimitives';

describe('PlanningFormPrimitives formatting & keypad helpers', () => {
  it('formats Chinese full and short dates cleanly', () => {
    expect(formatChineseFullDate('2027-01-08')).toBe('2027年1月8日');
    expect(formatChineseFullDate('2026-12-25')).toBe('2026年12月25日');
    expect(formatChineseFullDate('invalid')).toBe('');

    expect(formatShortMonthDay('2027-01-08')).toBe('1月8日');
    expect(formatShortMonthDay('2026-12-13')).toBe('12月13日');
    expect(formatShortMonthDay('')).toBe('');
  });

  it('formats live amount input with thousands commas while editing and settles via formatMoney when closed', () => {
    // While keypad is open (editing): preserves trailing dot and single decimal digit
    expect(formatLiveAmountDisplay('0', true)).toBe('0');
    expect(formatLiveAmountDisplay('1500', true)).toBe('1,500');
    expect(formatLiveAmountDisplay('1500.', true)).toBe('1,500.');
    expect(formatLiveAmountDisplay('1500.5', true)).toBe('1,500.5');
    expect(formatLiveAmountDisplay('1500.50', true)).toBe('1,500.50');

    // When keypad is closed: settles via global formatMoney rules
    expect(formatLiveAmountDisplay('0', false)).toBe('0');
    expect(formatLiveAmountDisplay('1500', false)).toBe('1,500');
    expect(formatLiveAmountDisplay('1500.', false)).toBe('1,500');
    expect(formatLiveAmountDisplay('1500.5', false)).toBe('1,500.50');
    expect(formatLiveAmountDisplay('1711.03', false)).toBe('1,711.03');
  });

  it('applies decimal keypad keys safely with 2-decimal and 8-digit integer bounds', () => {
    let val = '0';
    val = applyDecimalAmountKey(val, '1');
    val = applyDecimalAmountKey(val, '2');
    val = applyDecimalAmountKey(val, '.');
    val = applyDecimalAmountKey(val, '.'); // duplicate ignored
    val = applyDecimalAmountKey(val, '5');
    val = applyDecimalAmountKey(val, '9');
    val = applyDecimalAmountKey(val, '3'); // 3rd decimal ignored
    expect(val).toBe('12.59');

    expect(applyDecimalAmountKey('12.59', 'backspace')).toBe('12.5');
    expect(applyDecimalAmountKey('5', 'backspace')).toBe('0');
  });
});
