import {
  forwardRef,
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ForwardedRef,
} from 'react';
import {
  AnimatePresence,
  animate,
  motion,
  useMotionValue,
  useReducedMotion,
  type MotionValue,
} from 'motion/react';

export interface AmountToken {
  key: string;
  char: string;
  kind: 'sign' | 'digit' | 'comma' | 'dot' | 'other';
}

/**
 * Format a numeric string with thousands-separator commas on the integer part
 * while preserving decimal point & fractional digits verbatim, and assign
 * deterministic stable keys so existing characters never remount during FLIP.
 *
 * Key stability guarantees:
 * - Integer digits anchor left-to-right with their value (`int-0-1`, `int-1-2`),
 *   so appending/deleting digits on the right or inserting commas never remounts
 *   earlier digits; replacing muted `0` (`int-0-0`) with `5` (`int-0-5`) cleanly
 *   blurs out `0` in-place while blooming `5` in the same slot; typing `.` after
 *   `0` keeps `int-0-0` mounted and slides it smoothly left.
 * - Thousands commas anchor right-to-left by group index (`comma-1`, `comma-2`),
 *   so `1,234` -> `12,345` slides `comma-1` smoothly while `1,234,567` only
 *   blooms `comma-2` and `7`.
 */
export function tokenizeFormattedAmount(rawValue: string): {
  formatted: string;
  tokens: AmountToken[];
} {
  if (!rawValue) {
    return { formatted: '', tokens: [] };
  }

  // Standard numeric display: optional leading '-', integer digits (with optional thousands commas), optional '.' + decimal digits
  const match = /^(-?)(\d+(?:,\d{3})*|\d+)(?:\.(\d*))?$/.exec(rawValue);
  if (!match) {
    const chars = Array.from(rawValue);
    return {
      formatted: rawValue,
      tokens: chars.map((char, idx) => ({
        key: `other-${idx}-${char}`,
        char,
        kind: 'other' as const,
      })),
    };
  }

  const [, sign, rawIntPart, decPart] = match;
  const intPart = rawIntPart.replace(/,/g, '');
  const hasDot = rawValue.includes('.');
  const tokens: AmountToken[] = [];
  let formatted = '';

  if (sign === '-') {
    tokens.push({ key: 'sign-minus', char: '−', kind: 'sign' });
    formatted += '-';
  }

  const intLen = intPart.length;
  for (let i = 0; i < intLen; i++) {
    const ch = intPart[i];
    tokens.push({
      key: `int-${i}-${ch}`,
      char: ch,
      kind: 'digit',
    });
    formatted += ch;

    const remaining = intLen - 1 - i;
    if (remaining > 0 && remaining % 3 === 0) {
      const groupFromRight = remaining / 3;
      tokens.push({
        key: `comma-${groupFromRight}`,
        char: ',',
        kind: 'comma',
      });
      formatted += ',';
    }
  }

  if (hasDot) {
    tokens.push({ key: 'decimal-dot', char: '.', kind: 'dot' });
    formatted += '.';
    if (decPart) {
      for (let i = 0; i < decPart.length; i++) {
        const ch = decPart[i];
        tokens.push({
          key: `dec-${i}-${ch}`,
          char: ch,
          kind: 'digit',
        });
        formatted += ch;
      }
    }
  }

  return { formatted, tokens };
}

function getVisualCharUnits(tokens: AmountToken[]): number {
  let units = 0;
  for (const token of tokens) {
    if (token.kind === 'comma' || token.kind === 'dot') {
      units += 0.42;
    } else if (token.kind === 'sign') {
      units += 0.72;
    } else {
      units += 1;
    }
  }
  return units;
}

function getScaleFactor(visualUnits: number): number {
  if (visualUnits > 9.5) return 0.6;
  if (visualUnits > 7.8) return 0.73;
  if (visualUnits > 6.2) return 0.85;
  return 1;
}

function getHeroVisualCharUnits(tokens: AmountToken[]): number {
  let units = 0;
  for (const token of tokens) {
    if (token.kind === 'comma' || token.kind === 'dot') {
      units += 0.42;
    } else if (token.kind === 'sign') {
      units += 0.72;
    } else {
      units += 1;
    }
  }
  return units;
}

function getHeroScaleFactor(visualUnits: number): number {
  if (visualUnits > 11.4) return 0.52;
  if (visualUnits > 9.8) return 0.62;
  if (visualUnits > 8.4) return 0.72;
  if (visualUnits > 7.2) return 0.84;
  return 1;
}

function getStatsScaleFactor(visualUnits: number): number {
  if (visualUnits > 11.4) return 0.56;
  if (visualUnits > 9.8) return 0.66;
  if (visualUnits > 8.4) return 0.76;
  if (visualUnits > 7.2) return 0.86;
  return 1;
}

function getDonutScaleFactor(visualUnits: number): number {
  if (visualUnits > 9.8) return 0.52;
  if (visualUnits > 8.2) return 0.62;
  if (visualUnits > 6.8) return 0.72;
  if (visualUnits > 5.5) return 0.84;
  return 1;
}

function getGaugeScaleFactor(visualUnits: number): number {
  if (visualUnits > 10.2) return 0.54;
  if (visualUnits > 8.6) return 0.64;
  if (visualUnits > 7.2) return 0.74;
  if (visualUnits > 5.8) return 0.86;
  return 1;
}

const ENTER_SPRING = {
  type: 'spring' as const,
  stiffness: 460,
  damping: 32,
  mass: 0.8,
};

const LAYOUT_SPRING = {
  type: 'spring' as const,
  stiffness: 460,
  damping: 34,
  mass: 0.8,
};

const EXIT_TRANSITION = {
  duration: 0.16,
  ease: [0.22, 1, 0.36, 1] as const,
};

const SCALE_TRANSITION = {
  duration: 0.2,
  ease: [0.22, 1, 0.36, 1] as const,
};

const INSTANT_TRANSITION = {
  duration: 0,
};

const CURRENCY_SYMBOL_KEY = '__currency_symbol__';
const FLIP_EPSILON_PX = 0.5;

/**
 * Compute a character's horizontal center relative to its container center using
 * untransformed layout-box metrics (`offsetLeft` / `offsetWidth` / `clientWidth`).
 * Completely ignores vertical position (`top` / `offsetTop`) and ancestor CSS
 * transforms (`translate3d` / `scale`), preventing parent drawer drags or page
 * scrolling from ever inducing vertical FLIP lag.
 */
export function computeRelativeCenterX(
  offsetLeft: number,
  offsetWidth: number,
  containerWidth: number,
): number {
  return offsetLeft + offsetWidth / 2 - containerWidth / 2;
}

/**
 * Compute pure horizontal (X-axis only) FLIP inversion delta from an item's
 * previous visual offset to its new layout offset. Returns 0 within sub-pixel noise.
 */
export function computeHorizontalFlipDelta(
  prevRelX: number | undefined,
  currentAnimatedX: number,
  nextRelX: number,
): number {
  if (prevRelX === undefined) return 0;
  const deltaX = prevRelX + currentAnimatedX - nextRelX;
  return Math.abs(deltaX) > FLIP_EPSILON_PX ? deltaX : 0;
}

interface FlipItemEntry {
  el: HTMLSpanElement;
  x: MotionValue<number>;
}

function assignRef<T>(ref: ForwardedRef<T>, value: T | null): void {
  if (typeof ref === 'function') {
    ref(value);
  } else if (ref) {
    ref.current = value;
  }
}

interface RollingTokenSpanProps {
  tokenKey: string;
  char: string;
  className: string;
  prefersReducedMotion: boolean;
  enterBlur: string;
  exitBlur: string;
  registerItem: (
    key: string,
    entry: FlipItemEntry | null,
    prevEl: HTMLSpanElement | null,
  ) => void;
}

const RollingTokenSpan = forwardRef<HTMLSpanElement, RollingTokenSpanProps>(
  function RollingTokenSpan(
    {
      tokenKey,
      char,
      className,
      prefersReducedMotion,
      enterBlur,
      exitBlur,
      registerItem,
    },
    forwardedRef,
  ) {
    const x = useMotionValue(0);
    const elRef = useRef<HTMLSpanElement | null>(null);

    useEffect(() => {
      return () => {
        x.stop();
      };
    }, [x]);

    const setRef = useCallback(
      (node: HTMLSpanElement | null) => {
        const prevEl = elRef.current;
        elRef.current = node;
        registerItem(tokenKey, node ? { el: node, x } : null, prevEl);
        assignRef(forwardedRef, node);
      },
      [forwardedRef, registerItem, tokenKey, x],
    );

    return (
      <motion.span
        ref={setRef}
        aria-hidden="true"
        initial={
          prefersReducedMotion
            ? { opacity: 1 }
            : { opacity: 0, scale: 0.58, filter: enterBlur }
        }
        animate={
          prefersReducedMotion
            ? { opacity: 1 }
            : {
                opacity: 1,
                scale: 1,
                filter: 'blur(0px)',
                transitionEnd: { filter: 'none' },
              }
        }
        exit={
          prefersReducedMotion
            ? { opacity: 0, transition: INSTANT_TRANSITION }
            : {
                opacity: 0,
                scale: 0.58,
                filter: exitBlur,
                transition: EXIT_TRANSITION,
              }
        }
        transition={
          prefersReducedMotion
            ? INSTANT_TRANSITION
            : {
                opacity: ENTER_SPRING,
                scale: ENTER_SPRING,
                filter: ENTER_SPRING,
              }
        }
        style={{ transformOrigin: 'center center', x }}
        className={className}
      >
        {char}
      </motion.span>
    );
  },
);

export interface RollingAmountProps {
  /** Primary numeric display string, e.g. "0", "128.5", "123456", or "—" */
  value: string;
  /** Optional arithmetic expression preview shown softly above the primary amount */
  expression?: string;
  /** Whether the amount is in muted zero state */
  isZero?: boolean;
  /** Incremented to trigger horizontal shake on invalid submission (without remounting digits) */
  shakeKey?: number;
  /** Currency prefix symbol */
  symbol?: string;
  /** Collapse empty formula row on tight viewports to reclaim vertical space */
  compactEmptyFormula?: boolean;
  /** Visual presentation preset */
  variant?:
    | 'modal'
    | 'hero'
    | 'stats'
    | 'donut'
    | 'budgetHero'
    | 'gauge'
    | 'budgetForm';
  /** Optional text tone for 'donut' / 'stats' / 'budgetHero' / 'gauge' variants */
  tone?: 'primary' | 'secondary' | 'danger';
  /** Unique LayoutGroup identifier to prevent cross-instance FLIP interference */
  layoutGroupId?: string;
  /** Screen reader label prefix */
  ariaLabelPrefix?: string;
}

export const RollingAmount = memo(function RollingAmount({
  value,
  expression,
  isZero = false,
  shakeKey = 0,
  symbol = '¥',
  compactEmptyFormula = false,
  variant = 'modal',
  tone = 'primary',
  layoutGroupId = 'nota-rolling-amount',
  ariaLabelPrefix = '金额',
}: RollingAmountProps) {
  const prefersReducedMotion = useReducedMotion() ?? false;
  const [shaking, setShaking] = useState(false);
  const rowRef = useRef<HTMLDivElement | null>(null);
  const itemNodesRef = useRef<Map<string, FlipItemEntry>>(new Map());
  const prevRelXRef = useRef<Map<string, number>>(new Map());
  const prevLayoutGroupIdRef = useRef<string>(layoutGroupId);
  const symbolX = useMotionValue(0);
  const symbolElRef = useRef<HTMLSpanElement | null>(null);
  const isModal = variant === 'modal';
  const isHero = variant === 'hero';
  const isStats = variant === 'stats';
  const isDonut = variant === 'donut';
  const isBudgetHero = variant === 'budgetHero';
  const isGauge = variant === 'gauge';
  const isBudgetForm = variant === 'budgetForm';

  useEffect(() => {
    return () => {
      symbolX.stop();
    };
  }, [symbolX]);

  const registerItem = useCallback(
    (
      key: string,
      entry: FlipItemEntry | null,
      prevEl: HTMLSpanElement | null,
    ) => {
      const map = itemNodesRef.current;
      if (entry) {
        map.set(key, entry);
      } else {
        const existing = map.get(key);
        if (existing && (!prevEl || existing.el === prevEl)) {
          map.delete(key);
        }
      }
    },
    [],
  );

  const setSymbolRef = useCallback(
    (node: HTMLSpanElement | null) => {
      const prevEl = symbolElRef.current;
      symbolElRef.current = node;
      registerItem(
        CURRENCY_SYMBOL_KEY,
        node ? { el: node, x: symbolX } : null,
        prevEl,
      );
    },
    [registerItem, symbolX],
  );

  // Replay horizontal shake cleanly without remounting character spans
  useEffect(() => {
    if (shakeKey <= 0) return;
    setShaking(false);
    let timer = 0;
    const raf = window.requestAnimationFrame(() => {
      setShaking(true);
      timer = window.setTimeout(() => {
        setShaking(false);
      }, 340);
    });
    return () => {
      window.cancelAnimationFrame(raf);
      if (timer) window.clearTimeout(timer);
    };
  }, [shakeKey]);

  const { formatted, tokens } = useMemo(
    () => tokenizeFormattedAmount(value),
    [value],
  );
  const layoutSignature = `${symbol}\u0000${formatted}`;
  const activeTokenKeys = useMemo(
    () => [CURRENCY_SYMBOL_KEY, ...tokens.map((t) => t.key)],
    [tokens],
  );

  // Pure horizontal-only FLIP: triggers strictly when formatted amount / symbol
  // changes, measuring untransformed local X offset relative to container center.
  useLayoutEffect(() => {
    const rowEl = rowRef.current;
    if (!rowEl) return;

    const groupChanged = prevLayoutGroupIdRef.current !== layoutGroupId;
    if (groupChanged) {
      prevLayoutGroupIdRef.current = layoutGroupId;
      prevRelXRef.current.clear();
    }

    const containerWidth = rowEl.clientWidth;
    if (containerWidth <= 0) return;

    const prevRelXMap = prevRelXRef.current;
    const nextRelXMap = new Map<string, number>();

    for (const key of activeTokenKeys) {
      const entry = itemNodesRef.current.get(key);
      if (!entry) continue;

      const nextRelX = computeRelativeCenterX(
        entry.el.offsetLeft,
        entry.el.offsetWidth,
        containerWidth,
      );
      nextRelXMap.set(key, nextRelX);

      if (prefersReducedMotion || groupChanged) {
        entry.x.stop();
        entry.x.jump(0);
        continue;
      }

      const prevRelX = prevRelXMap.get(key);
      const deltaX = computeHorizontalFlipDelta(
        prevRelX,
        entry.x.get(),
        nextRelX,
      );

      if (deltaX !== 0) {
        const velocity = entry.x.getVelocity();
        entry.x.stop();
        entry.x.jump(deltaX);
        animate(entry.x, 0, { ...LAYOUT_SPRING, velocity });
      } else if (entry.x.get() !== 0) {
        entry.x.stop();
        entry.x.jump(0);
      }
    }

    prevRelXRef.current = nextRelXMap;
  }, [layoutSignature, layoutGroupId, prefersReducedMotion, activeTokenKeys]);
  const scale = useMemo(() => {
    if (isHero) return getHeroScaleFactor(getHeroVisualCharUnits(tokens));
    if (isStats || isBudgetHero)
      return getStatsScaleFactor(getHeroVisualCharUnits(tokens));
    if (isDonut) return getDonutScaleFactor(getHeroVisualCharUnits(tokens));
    if (isGauge) return getGaugeScaleFactor(getHeroVisualCharUnits(tokens));
    return getScaleFactor(getVisualCharUnits(tokens));
  }, [isHero, isStats, isBudgetHero, isDonut, isGauge, tokens]);

  const hasExpression = Boolean(expression && expression.trim().length > 0);
  const collapseFormulaRow = compactEmptyFormula && !hasExpression;
  const enterBlur = isDonut || isGauge ? 'blur(3.5px)' : 'blur(6px)';
  const exitBlur = isDonut || isGauge ? 'blur(3px)' : 'blur(5px)';

  const dangerSymbolClass = 'text-[var(--danger-text)] opacity-80';

  const symbolVariantClass = isHero
    ? 'text-[54px] text-[var(--text-symbol)] mr-1 pb-[0.11em]'
    : isStats
      ? 'text-[42px] text-[var(--text-symbol)] mr-1 pb-[0.11em]'
      : isBudgetHero
        ? `text-[42px] ${tone === 'danger' ? dangerSymbolClass : 'text-[var(--text-symbol)]'} mr-1 pb-[0.11em]`
        : isDonut
          ? 'text-[18px] text-[var(--text-symbol)] mr-0.5 pb-[0.09em]'
          : isGauge
            ? `text-[20px] ${tone === 'danger' ? dangerSymbolClass : 'text-[var(--text-symbol)]'} mr-0.5 pb-[0.1em]`
            : isBudgetForm
              ? `nota-budget-symbol-text ${isZero ? 'text-[var(--text-tertiary)]' : 'text-[var(--text-symbol)]'} mr-1 pb-[0.18em]`
              : 'nota-rolling-symbol-text text-[var(--text-secondary)] mr-1.5 pb-[0.22em]';

  const toneTextClass =
    tone === 'danger'
      ? 'text-[var(--danger-text)]'
      : tone === 'secondary'
        ? 'text-[var(--text-secondary)]'
        : 'text-[var(--text-primary)]';

  const digitVariantClass = isHero
    ? 'text-[62px] font-medium tracking-[-0.03em] text-[var(--text-primary)]'
    : isStats
      ? `text-[52px] font-medium tracking-[-0.03em] ${toneTextClass}`
      : isBudgetHero
        ? `text-[52px] font-medium tracking-[-0.03em] ${toneTextClass}`
        : isDonut
          ? `text-[26px] font-semibold tracking-[-0.025em] ${toneTextClass}`
          : isGauge
            ? `text-[30px] font-semibold tracking-[-0.025em] ${toneTextClass}`
            : isBudgetForm
              ? `nota-budget-amount-text font-normal tracking-[-0.025em] ${
                  isZero
                    ? 'text-[var(--text-tertiary)]'
                    : 'text-[var(--text-primary)]'
                }`
              : `nota-rolling-amount-text tracking-[-0.02em] ${
                  isZero
                    ? 'font-normal text-[var(--text-tertiary)]'
                    : 'font-medium text-[var(--text-primary)]'
                }`;

  return (
    <div
      className={`w-full flex flex-col items-center justify-center select-none overflow-visible ${
        isModal ? 'px-4' : 'px-0'
      }`}
    >
      {/* Live Formula Preview Row (modal calculator only) */}
      {isModal && (
        <div
          aria-live="polite"
          className={`nota-reduced-transition max-w-full flex items-center justify-center transition-[height,margin,opacity,transform] duration-200 ease-out overflow-hidden ${
            collapseFormulaRow
              ? 'h-0 mb-0 opacity-0 pointer-events-none'
              : hasExpression
                ? 'h-6 mb-1 opacity-100 translate-y-0'
                : 'h-6 mb-1 opacity-0 translate-y-1 pointer-events-none'
          }`}
        >
          <span className="font-num text-[15px] font-normal text-[var(--text-secondary)] tabular-nums truncate max-w-[290px]">
            {expression ?? ''}
          </span>
        </div>
      )}

      {/* Outer Horizontal-Shake Wrapper (decoupled from GPU scale & character FLIP) */}
      <div
        aria-label={`${ariaLabelPrefix} ${symbol}${formatted}`}
        className={`w-full flex items-center justify-center overflow-visible ${
          shaking ? 'nota-shake' : ''
        }`}
      >
        {/* Full-width stationary offsetParent for popLayout so exiting chars dissolve dead in place */}
        <motion.div
          ref={rowRef}
          animate={{ scale }}
          transition={
            prefersReducedMotion ? INSTANT_TRANSITION : SCALE_TRANSITION
          }
          style={{ transformOrigin: 'center center' }}
          className="relative w-full flex items-center justify-center whitespace-nowrap overflow-visible"
        >
          {/* Currency Symbol participates in pure horizontal FLIP centering (0px Y-axis projection) */}
          <motion.span
            ref={setSymbolRef}
            aria-hidden="true"
            style={{ x: symbolX }}
            className={`font-num nota-reduced-transition font-normal leading-none self-end shrink-0 transition-colors duration-200 ease-out ${symbolVariantClass}`}
          >
            {symbol}
          </motion.span>

          {/* Digits & Punctuation: iOS .numericText() In-Place Blur Scale + Pure Horizontal FLIP */}
          <AnimatePresence mode="popLayout" initial={false}>
            {tokens.map((token) => (
              <RollingTokenSpan
                key={token.key}
                tokenKey={token.key}
                char={token.char}
                prefersReducedMotion={prefersReducedMotion}
                enterBlur={enterBlur}
                exitBlur={exitBlur}
                registerItem={registerItem}
                className={`font-num nota-reduced-transition inline-flex h-[1.14em] leading-[1.14em] tabular-nums items-center justify-center transition-colors duration-200 ease-out ${digitVariantClass}`}
              />
            ))}
          </AnimatePresence>
        </motion.div>
      </div>
    </div>
  );
});
