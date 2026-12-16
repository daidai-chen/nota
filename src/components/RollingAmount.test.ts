import { describe, expect, it } from 'vitest';
import {
  computeHorizontalFlipDelta,
  computeRelativeCenterX,
  tokenizeFormattedAmount,
} from './RollingAmount';

describe('tokenizeFormattedAmount', () => {
  it('formats thousands separators on integer part while preserving decimals verbatim', () => {
    expect(tokenizeFormattedAmount('123456').formatted).toBe('123,456');
    expect(tokenizeFormattedAmount('12345.6').formatted).toBe('12,345.6');
    expect(tokenizeFormattedAmount('1234567.89').formatted).toBe(
      '1,234,567.89',
    );
    expect(tokenizeFormattedAmount('0.').formatted).toBe('0.');
    expect(tokenizeFormattedAmount('-1234.5').formatted).toBe('-1,234.5');
  });

  it('keeps stable keys for existing digits when entering 4th digit and inserting comma', () => {
    const before = tokenizeFormattedAmount('123').tokens;
    const after = tokenizeFormattedAmount('1234').tokens;

    // 1, 2, 3 must keep identical keys so they FLIP-slide without replaying enter animation
    const beforeKeys = before.map((t) => t.key);
    const afterKeys = after.map((t) => t.key);

    expect(beforeKeys).toEqual(['int-0-1', 'int-1-2', 'int-2-3']);
    expect(afterKeys).toEqual([
      'int-0-1',
      'comma-1',
      'int-1-2',
      'int-2-3',
      'int-3-4',
    ]);
  });

  it('anchors commas right-to-left by group so growing past millions keeps comma-1 stable', () => {
    const k4 = tokenizeFormattedAmount('1234').tokens.map((t) => t.key);
    const k5 = tokenizeFormattedAmount('12345').tokens.map((t) => t.key);
    const k7 = tokenizeFormattedAmount('1234567').tokens.map((t) => t.key);

    expect(k4).toContain('comma-1');
    expect(k5).toContain('comma-1');
    expect(k7).toEqual([
      'int-0-1',
      'comma-2',
      'int-1-2',
      'int-2-3',
      'int-3-4',
      'comma-1',
      'int-4-5',
      'int-5-6',
      'int-6-7',
    ]);
  });

  it('swaps key when initial muted 0 is replaced by first digit, but keeps key when typing decimal dot', () => {
    const zeroKey = tokenizeFormattedAmount('0').tokens[0].key;
    const fiveKey = tokenizeFormattedAmount('5').tokens[0].key;
    const zeroDotTokens = tokenizeFormattedAmount('0.').tokens;

    expect(zeroKey).not.toBe(fiveKey);
    expect(zeroDotTokens[0].key).toBe(zeroKey);
    expect(zeroDotTokens[1].key).toBe('decimal-dot');
  });

  it('handles non-numeric fallback display cleanly', () => {
    const fallback = tokenizeFormattedAmount('—');
    expect(fallback.formatted).toBe('—');
    expect(fallback.tokens).toHaveLength(1);
    expect(fallback.tokens[0].char).toBe('—');
  });

  it('accepts already comma-formatted formatMoney strings with identical stable FLIP keys', () => {
    expect(tokenizeFormattedAmount('1,500')).toEqual(
      tokenizeFormattedAmount('1500'),
    );
    expect(tokenizeFormattedAmount('1,711.03')).toEqual(
      tokenizeFormattedAmount('1711.03'),
    );
    expect(tokenizeFormattedAmount('-1,234.50')).toEqual(
      tokenizeFormattedAmount('-1234.50'),
    );
  });
});

describe('pure horizontal FLIP math', () => {
  it('computes relative horizontal center invariant to container width changes', () => {
    // 100px content centered inside 400px container starts at left=150; a 20px char at local u=10 has offsetLeft=160
    const rel400 = computeRelativeCenterX(160, 20, 400);
    // Same 100px content centered inside 320px container starts at left=110; same char has offsetLeft=120
    const rel320 = computeRelativeCenterX(120, 20, 320);

    expect(rel400).toBe(-30);
    expect(rel320).toBe(-30);
  });

  it('returns 0 for newly mounted tokens and sub-pixel noise, and accumulates in-flight X offset cleanly', () => {
    expect(computeHorizontalFlipDelta(undefined, 0, -20)).toBe(0);
    expect(computeHorizontalFlipDelta(-20, 0, -20.3)).toBe(0);
    // Digit shifted left by 16px in layout -> starts +16px right of its new slot
    expect(computeHorizontalFlipDelta(16, 0, 0)).toBe(16);
    // Rapid second keystroke while previous spring is still at +9px -> starts at +25px
    expect(computeHorizontalFlipDelta(0, 9, -16)).toBe(25);
  });
});
