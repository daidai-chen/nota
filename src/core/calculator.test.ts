import { describe, expect, it } from 'vitest';
import {
  applyCalcKey,
  evaluateCalcExpression,
  hasCalcOperator,
  type CalcKey,
} from './calculator';

function typeKeys(keys: CalcKey[], initial = '0'): string {
  return keys.reduce((expr, key) => applyCalcKey(expr, key), initial);
}

describe('QuickAddModal calculator expression engine', () => {
  it('supports chained addition and subtraction with roundMoney precision', () => {
    const expr = typeKeys([
      '1',
      '8',
      '.',
      '5',
      '+',
      '6',
      '-',
      '2',
      '.',
      '5',
    ]);
    expect(expr).toBe('18.5+6-2.5');
    expect(hasCalcOperator(expr)).toBe(true);
    expect(evaluateCalcExpression(expr)).toBe(22);
    expect(applyCalcKey(expr, '=')).toBe('22');

    // Floating-point edge case: 0.1 + 0.2 = 0.3
    const floatExpr = typeKeys(['0', '.', '1', '+', '0', '.', '2']);
    expect(floatExpr).toBe('0.1+0.2');
    expect(applyCalcKey(floatExpr, '=')).toBe('0.3');
  });

  it('prevents consecutive operators and multiple decimal points in a segment', () => {
    // Consecutive operators replace the previous one
    expect(typeKeys(['1', '2', '+', '-', '+'])).toBe('12+');
    // Leading operator on '0' is ignored
    expect(typeKeys(['+'])).toBe('0');
    expect(typeKeys(['-'])).toBe('0');
    // Multiple dots in one segment are ignored, but allowed in next segment
    expect(typeKeys(['1', '.', '2', '.', '3', '+', '4', '.', '5', '.'])).toBe(
      '1.23+4.5',
    );
    // Max 2 decimal places per segment
    expect(typeKeys(['9', '.', '9', '9', '5'])).toBe('9.99');
    // Pressing '.' right after an operator inserts '0.'
    expect(typeKeys(['1', '0', '+', '.', '5'])).toBe('10+0.5');
    expect(evaluateCalcExpression('10+0.5')).toBe(10.5);
  });

  it('handles dangling trailing operators, backspace, and non-positive results safely', () => {
    expect(evaluateCalcExpression('18.5+6+')).toBe(24.5);
    expect(evaluateCalcExpression('18.')).toBe(18);
    expect(evaluateCalcExpression('5-12')).toBe(-7);
    expect(applyCalcKey('5-12', '=')).toBe('-7');
    expect(hasCalcOperator('-7')).toBe(false);
    expect(typeKeys(['backspace'], '-7')).toBe('0');
    expect(typeKeys(['backspace', 'backspace'], '12')).toBe('0');
  });
});
