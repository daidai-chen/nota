import { describe, expect, it } from 'vitest';
import {
  applyCalcKey,
  evaluateCalcExpression,
  formatCalcExpressionForDisplay,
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

  it('supports multiplication and division with standard precedence and roundMoney precision', () => {
    // Precedence: 10 + 2 × 5 = 20
    const mulExpr = typeKeys(['1', '0', '+', '2', '×', '5']);
    expect(mulExpr).toBe('10+2×5');
    expect(hasCalcOperator(mulExpr)).toBe(true);
    expect(evaluateCalcExpression(mulExpr)).toBe(20);
    expect(applyCalcKey(mulExpr, '=')).toBe('20');

    // Precedence with subtraction and division: 20 - 12 ÷ 4 = 17
    const divExpr = typeKeys(['2', '0', '-', '1', '2', '÷', '4']);
    expect(divExpr).toBe('20-12÷4');
    expect(evaluateCalcExpression(divExpr)).toBe(17);
    expect(applyCalcKey(divExpr, '=')).toBe('17');

    // Repeating decimals rounded to 2 decimal places: 100 ÷ 3 = 33.33
    expect(evaluateCalcExpression('100÷3')).toBe(33.33);
    expect(applyCalcKey('100÷3', '=')).toBe('33.33');

    // Left-to-right chained multiplication & division without premature rounding loss
    expect(evaluateCalcExpression('100÷3×3')).toBe(100);
    expect(evaluateCalcExpression('18.5×2÷4')).toBe(9.25);

    // Negative leading number with multiplication
    expect(evaluateCalcExpression('-6×2.5')).toBe(-15);
    expect(applyCalcKey('-6×2.5', '=')).toBe('-15');

    // Display formatting adds balanced spaces around infix operators
    expect(formatCalcExpressionForDisplay('128.5+32×2-4÷2')).toBe(
      '128.5 + 32 × 2 − 4 ÷ 2',
    );
    expect(formatCalcExpressionForDisplay('-7+10')).toBe('-7 + 10');
  });

  it('protects against division by zero and malformed operator sequences', () => {
    // Direct division by zero
    expect(evaluateCalcExpression('10÷0')).toBeNull();
    expect(evaluateCalcExpression('10÷0.00')).toBeNull();
    expect(evaluateCalcExpression('10÷0.')).toBeNull();
    expect(evaluateCalcExpression('5+10÷0')).toBeNull();
    // Pressing '=' on division by zero leaves expression intact instead of producing Infinity/NaN
    expect(applyCalcKey('10÷0', '=')).toBe('10÷0');

    // Non-zero decimal divisor works normally
    expect(evaluateCalcExpression('10÷0.5')).toBe(20);
    expect(evaluateCalcExpression('0÷5')).toBe(0);

    // Dangling × or ÷ is stripped cleanly for live preview
    expect(evaluateCalcExpression('24×')).toBe(24);
    expect(evaluateCalcExpression('24÷')).toBe(24);
    expect(evaluateCalcExpression('10+5×')).toBe(15);

    // Consecutive operators replace previous across all 4 operators
    expect(typeKeys(['1', '2', '×', '÷', '+', '-'])).toBe('12-');
    expect(typeKeys(['1', '2', '.', '×'])).toBe('12×');
    expect(typeKeys(['×'])).toBe('0');
    expect(typeKeys(['÷'])).toBe('0');

    // Malformed double operators rejected
    expect(evaluateCalcExpression('10÷÷2')).toBeNull();
    expect(evaluateCalcExpression('10××2')).toBeNull();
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
    expect(typeKeys(['1', '0', '×', '.', '5'])).toBe('10×0.5');
    expect(evaluateCalcExpression('10×0.5')).toBe(5);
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
