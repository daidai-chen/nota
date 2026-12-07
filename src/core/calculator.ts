import { formatSmartAmount, roundMoney } from './budget';

export type CalcKey =
  | '0'
  | '1'
  | '2'
  | '3'
  | '4'
  | '5'
  | '6'
  | '7'
  | '8'
  | '9'
  | '.'
  | '+'
  | '-'
  | '×'
  | '÷'
  | 'backspace'
  | '=';

const MAX_EXPR_LENGTH = 32;
const MAX_INT_DIGITS = 7;
const MAX_DEC_DIGITS = 2;

function isOperatorChar(ch: string): boolean {
  return (
    ch === '+' ||
    ch === '-' ||
    ch === '×' ||
    ch === '÷' ||
    ch === '*' ||
    ch === '/'
  );
}

/**
 * Return the trailing numeric segment after the last infix operator (+, -, ×, ÷).
 * Leading '-' (negative settled result) is treated as part of the sign, not an infix op.
 */
function getCurrentSegment(expr: string): { prefix: string; segment: string } {
  let lastOpIdx = -1;
  for (let i = 1; i < expr.length; i++) {
    if (isOperatorChar(expr[i])) {
      lastOpIdx = i;
    }
  }
  if (lastOpIdx === -1) {
    if (expr.startsWith('-')) {
      return { prefix: '-', segment: expr.slice(1) };
    }
    return { prefix: '', segment: expr };
  }
  return {
    prefix: expr.slice(0, lastOpIdx + 1),
    segment: expr.slice(lastOpIdx + 1),
  };
}

/**
 * Whether the expression currently contains an infix arithmetic operator.
 */
export function hasCalcOperator(expr: string): boolean {
  for (let i = 1; i < expr.length; i++) {
    if (isOperatorChar(expr[i])) return true;
  }
  return false;
}

/**
 * Format an arithmetic expression with balanced spacing around infix operators
 * for the live formula preview line (e.g. "128.5+32" -> "128.5 + 32").
 */
export function formatCalcExpressionForDisplay(expr: string): string {
  if (!expr) return '';
  let out = '';
  for (let i = 0; i < expr.length; i++) {
    const ch = expr[i];
    if (i > 0 && isOperatorChar(ch)) {
      const symbol = ch === '*' ? '×' : ch === '/' ? '÷' : ch === '-' ? '−' : ch;
      out += ` ${symbol} `;
    } else {
      out += ch;
    }
  }
  return out.trimEnd();
}

/**
 * Safely evaluate a chained arithmetic expression supporting +, -, ×, ÷
 * with standard operator precedence (×/÷ before +/-) and division-by-zero protection.
 * Trailing dangling operators or decimal points are stripped before evaluation.
 * Returns null if the expression is malformed or divides by zero.
 */
export function evaluateCalcExpression(expr: string): number | null {
  const cleaned = expr.trim().replace(/[+\-×÷*/.]+$/, '');
  if (!cleaned) return 0;

  let index = 0;
  let initialSign = 1;

  if (cleaned[0] === '-') {
    initialSign = -1;
    index = 1;
  } else if (cleaned[0] === '+') {
    index = 1;
  }

  const readNumber = (): number | null => {
    const start = index;
    while (index < cleaned.length && !isOperatorChar(cleaned[index])) {
      index += 1;
    }
    const token = cleaned.slice(start, index);
    if (!/^\d+(?:\.\d+)?$/.test(token)) {
      return null;
    }
    const num = Number(token);
    return Number.isFinite(num) ? num : null;
  };

  const firstNum = readNumber();
  if (firstNum === null) return null;

  let total = 0;
  let currentTerm = initialSign * firstNum;

  while (index < cleaned.length) {
    const op = cleaned[index];
    index += 1;

    const nextNum = readNumber();
    if (nextNum === null) return null;

    if (op === '+') {
      total += currentTerm;
      currentTerm = nextNum;
    } else if (op === '-') {
      total += currentTerm;
      currentTerm = -nextNum;
    } else if (op === '×' || op === '*') {
      currentTerm *= nextNum;
    } else if (op === '÷' || op === '/') {
      if (nextNum === 0) return null;
      currentTerm /= nextNum;
    } else {
      return null;
    }

    if (!Number.isFinite(currentTerm) || !Number.isFinite(total)) {
      return null;
    }
  }

  total += currentTerm;
  if (!Number.isFinite(total)) return null;
  return roundMoney(total);
}

/**
 * Format a numeric value cleanly for display inside the calculator input.
 */
export function formatCalcResult(val: number): string {
  const rounded = roundMoney(val);
  if (rounded === 0) return '0';
  if (rounded < 0) {
    return `-${formatSmartAmount(Math.abs(rounded))}`;
  }
  return formatSmartAmount(rounded);
}

/**
 * Apply a single calculator keypad input to the current expression string.
 */
export function applyCalcKey(expr: string, key: CalcKey): string {
  if (key === '=') {
    const val = evaluateCalcExpression(expr);
    if (val === null) return expr;
    return formatCalcResult(val);
  }

  if (key === 'backspace') {
    if (expr.length <= 1) return '0';
    const next = expr.slice(0, -1);
    if (next === '' || next === '-' || next === '-0') return '0';
    return next;
  }

  if (key === '+' || key === '-' || key === '×' || key === '÷') {
    if (expr === '0' || expr === '-') return expr;
    const lastChar = expr[expr.length - 1];
    if (isOperatorChar(lastChar)) {
      // Replace consecutive operator cleanly
      return expr.slice(0, -1) + key;
    }
    if (expr.length >= MAX_EXPR_LENGTH) return expr;
    if (lastChar === '.') {
      return expr.slice(0, -1) + key;
    }
    return expr + key;
  }

  if (key === '.') {
    if (expr.length >= MAX_EXPR_LENGTH) return expr;
    const { segment } = getCurrentSegment(expr);
    if (segment.includes('.')) return expr;
    if (segment === '') {
      return `${expr}0.`;
    }
    return `${expr}.`;
  }

  // Digits 0-9
  const { prefix, segment } = getCurrentSegment(expr);
  if (segment === '0') {
    return prefix + key;
  }
  if (expr.length >= MAX_EXPR_LENGTH) return expr;

  const dotIdx = segment.indexOf('.');
  if (dotIdx !== -1) {
    if (segment.length - dotIdx - 1 >= MAX_DEC_DIGITS) return expr;
    return expr + key;
  }
  if (segment.length >= MAX_INT_DIGITS) return expr;
  return expr + key;
}
