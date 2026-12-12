import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from 'react';
import { Delete } from 'lucide-react';
import { isValidDateString, parseDateString } from '../core/budget';
import { buildSquircleMaskDataUri } from '../core/squircle';
import {
  CategoryIcon,
  extractLatestEmoji,
  getCategoryBadgeBg,
} from '../utils/icons';

const SHEET_TRANSITION_MS = 380;
const FALLBACK_SHEET_HEIGHT = 600;
const DISMISS_HEIGHT_RATIO = 0.5;
const FLICK_MIN_DISTANCE_PX = 36;
const FLICK_VELOCITY_PX_PER_MS = 0.55;
const UPWARD_DAMPING = 0.18;
const BACKSPACE_LONG_PRESS_MS = 420;

export const CARD_SQUIRCLE_RADIUS = 36;
export const ROW_BADGE_SIZE = 44;
export const ROW_BADGE_RADIUS = 17;
export const ROW_BADGE_MASK = buildSquircleMaskDataUri(
  ROW_BADGE_SIZE,
  ROW_BADGE_SIZE,
  ROW_BADGE_RADIUS,
);
export const HEADER_BADGE_MASK = buildSquircleMaskDataUri(28, 28, 10);

export const SAVINGS_CURATED_EMOJIS = [
  '🎯',
  '📱',
  '💻',
  '✈️',
  '🏠',
  '🚗',
  '💍',
  '🎓',
  '📷',
  '🎧',
  '⌚',
  '🛍️',
  '💰',
  '🏦',
  '🎁',
  '🐾',
  '🏋️',
  '❤️',
] as const;

export const DEBT_CURATED_EMOJIS = [
  '💳',
  '🤝',
  '🏦',
  '📱',
  '💻',
  '🏠',
  '🚗',
  '⚡',
  '🍴',
  '🍻',
  '✈️',
  '🛍️',
  '💊',
  '🎓',
  '🔑',
  '🧾',
  '💰',
  '📦',
] as const;

export function triggerHaptic(durationMs = 8): void {
  if (
    typeof navigator !== 'undefined' &&
    typeof navigator.vibrate === 'function'
  ) {
    try {
      navigator.vibrate(durationMs);
    } catch {
      // Ignore environments without Vibration API
    }
  }
}

export function formatDateDot(dateStr: string): string {
  if (!isValidDateString(dateStr)) return '选择日期';
  const { year, month, day } = parseDateString(dateStr);
  return `${year}.${String(month).padStart(2, '0')}.${String(day).padStart(2, '0')}`;
}

export function formatShortDateDot(dateStr: string): string {
  if (!isValidDateString(dateStr)) return '';
  const { month, day } = parseDateString(dateStr);
  return `${month}.${day}`;
}

export function applyDecimalAmountKey(current: string, key: string): string {
  if (key === 'backspace') {
    if (current.length <= 1) return '0';
    const next = current.slice(0, -1);
    return next === '' || next === '-' ? '0' : next;
  }

  if (key === '.') {
    if (current.includes('.')) return current;
    return `${current}.`;
  }

  if (current === '0') {
    return key;
  }

  const dotIdx = current.indexOf('.');
  if (dotIdx !== -1) {
    if (current.length - dotIdx - 1 >= 2) return current;
    return `${current}${key}`;
  }

  if (current.length >= 8) return current;
  return `${current}${key}`;
}

interface FramelessKeyProps {
  children: ReactNode;
  ariaLabel?: string;
  tabIndex?: number;
  onClick: () => void;
  onLongPress?: () => void;
}

function FramelessKey({
  children,
  ariaLabel,
  tabIndex,
  onClick,
  onLongPress,
}: FramelessKeyProps) {
  const [pressed, setPressed] = useState(false);
  const longPressTimerRef = useRef<number | null>(null);
  const suppressClickRef = useRef(false);

  const clearLongPressTimer = useCallback(() => {
    if (longPressTimerRef.current !== null) {
      window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
  }, []);

  useEffect(() => clearLongPressTimer, [clearLongPressTimer]);

  const handlePointerDown = (e: ReactPointerEvent<HTMLButtonElement>) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    setPressed(true);
    suppressClickRef.current = false;

    if (onLongPress) {
      clearLongPressTimer();
      longPressTimerRef.current = window.setTimeout(() => {
        longPressTimerRef.current = null;
        suppressClickRef.current = true;
        triggerHaptic(10);
        onLongPress();
      }, BACKSPACE_LONG_PRESS_MS);
    }
  };

  const handlePointerRelease = () => {
    setPressed(false);
    clearLongPressTimer();
  };

  return (
    <button
      type="button"
      tabIndex={tabIndex}
      aria-label={ariaLabel}
      onPointerDown={handlePointerDown}
      onPointerUp={handlePointerRelease}
      onPointerLeave={handlePointerRelease}
      onPointerCancel={handlePointerRelease}
      onContextMenu={(e) => e.preventDefault()}
      onClick={() => {
        if (suppressClickRef.current) {
          suppressClickRef.current = false;
          return;
        }
        onClick();
      }}
      className="nota-budget-key relative w-full flex items-center justify-center select-none bg-transparent border-0 shadow-none focus:outline-none focus-visible:ring-2 focus-visible:ring-black/20 dark:focus-visible:ring-white/30 rounded-2xl"
    >
      <span
        aria-hidden="true"
        data-pressed={pressed ? 'true' : 'false'}
        className="nota-key-halo pointer-events-none absolute w-[72px] h-[72px] rounded-full"
      />
      <span
        data-pressed={pressed ? 'true' : 'false'}
        className="nota-key-glyph font-num relative z-10 inline-flex items-center justify-center text-[26px] font-normal tabular-nums text-[var(--text-primary)] leading-none"
      >
        {children}
      </span>
    </button>
  );
}

export interface FramelessNumericKeypadProps {
  onKey: (key: string) => void;
  onClear: () => void;
  disabledTabIndex?: boolean;
  allowDecimal?: boolean;
}

export function FramelessNumericKeypad({
  onKey,
  onClear,
  disabledTabIndex = false,
  allowDecimal = true,
}: FramelessNumericKeypadProps) {
  const tabIndex = disabledTabIndex ? -1 : 0;

  return (
    <div className="grid grid-cols-3 gap-x-2 gap-y-0">
      {(['1', '2', '3', '4', '5', '6', '7', '8', '9'] as const).map((digit) => (
        <FramelessKey
          key={digit}
          tabIndex={tabIndex}
          onClick={() => onKey(digit)}
        >
          {digit}
        </FramelessKey>
      ))}

      {allowDecimal ? (
        <FramelessKey
          ariaLabel="小数点"
          tabIndex={tabIndex}
          onClick={() => onKey('.')}
        >
          <span className="text-[30px] font-normal -translate-y-[3px] leading-none">
            .
          </span>
        </FramelessKey>
      ) : (
        <div aria-hidden="true" className="nota-budget-key" />
      )}

      <FramelessKey tabIndex={tabIndex} onClick={() => onKey('0')}>
        0
      </FramelessKey>

      <FramelessKey
        ariaLabel="退格（长按清空）"
        tabIndex={tabIndex}
        onClick={() => onKey('backspace')}
        onLongPress={onClear}
      >
        <Delete className="w-[24px] h-[24px]" strokeWidth={1.95} />
      </FramelessKey>
    </div>
  );
}

export interface EmojiSelectorPanelProps {
  value: string;
  presets: readonly string[];
  onChange: (emoji: string) => void;
  tintSeed?: string;
}

export function EmojiSelectorPanel({
  value,
  presets,
  onChange,
  tintSeed,
}: EmojiSelectorPanelProps) {
  const [expanded, setExpanded] = useState(false);

  return (
    <div className="space-y-2">
      <div className="flex items-center gap-2.5">
        <button
          type="button"
          aria-expanded={expanded}
          aria-label="选择图标"
          onClick={() => setExpanded((prev) => !prev)}
          className="category-badge-squircle w-[44px] h-[44px] rounded-[17px] flex items-center justify-center shrink-0 active:scale-95 transition-transform focus:outline-none focus-visible:ring-2 focus-visible:ring-black/25 dark:focus-visible:ring-white/35"
          style={{
            backgroundColor: getCategoryBadgeBg(tintSeed, value),
            WebkitMaskImage: ROW_BADGE_MASK,
            maskImage: ROW_BADGE_MASK,
            WebkitMaskSize: '100% 100%',
            maskSize: '100% 100%',
            WebkitMaskRepeat: 'no-repeat',
            maskRepeat: 'no-repeat',
          }}
        >
          <CategoryIcon name={value} className="text-[22px]" />
        </button>

        <div className="flex-1 min-w-0 flex items-center gap-1.5 overflow-x-auto no-scrollbar py-0.5">
          {presets.slice(0, 8).map((emoji) => {
            const selected = value === emoji;
            return (
              <button
                key={emoji}
                type="button"
                aria-label={`选择图标 ${emoji}`}
                aria-pressed={selected}
                onClick={() => onChange(emoji)}
                className={`w-9 h-9 rounded-full shrink-0 flex items-center justify-center transition-all active:scale-90 ${
                  selected
                    ? 'bg-[var(--accent-bg)] ring-1 ring-inset ring-black/10 dark:ring-white/20 shadow-sm'
                    : 'bg-black/[0.045] dark:bg-white/[0.08]'
                }`}
              >
                <CategoryIcon name={emoji} className="text-[18px]" />
              </button>
            );
          })}
          <button
            type="button"
            onClick={() => setExpanded((prev) => !prev)}
            className="h-9 px-3 rounded-full shrink-0 bg-black/[0.045] dark:bg-white/[0.08] text-[12.5px] font-medium text-[var(--text-secondary)] active:scale-95 transition-transform"
          >
            {expanded ? '收起' : '更多'}
          </button>
        </div>
      </div>

      {expanded && (
        <div className="rounded-2xl bg-black/[0.04] dark:bg-white/[0.07] p-3 space-y-2.5">
          <div className="grid grid-cols-6 gap-1.5">
            {presets.map((emoji) => {
              const selected = value === emoji;
              return (
                <button
                  key={emoji}
                  type="button"
                  aria-label={`选择图标 ${emoji}`}
                  aria-pressed={selected}
                  onClick={() => {
                    onChange(emoji);
                    setExpanded(false);
                  }}
                  className={`h-10 rounded-xl flex items-center justify-center transition-all active:scale-90 ${
                    selected
                      ? 'bg-[var(--accent-bg)] shadow-sm'
                      : 'bg-[var(--bg-surface)]/75'
                  }`}
                >
                  <CategoryIcon name={emoji} className="text-[20px]" />
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-2 pt-1 border-t border-[var(--border-hairline)]">
            <span className="text-[12.5px] text-[var(--text-secondary)] shrink-0">
              自定义 Emoji
            </span>
            <input
              type="text"
              inputMode="text"
              aria-label="输入自定义 Emoji"
              placeholder="输入任意 Emoji"
              value=""
              onChange={(e) => {
                const extracted = extractLatestEmoji(e.target.value);
                if (extracted) {
                  onChange(extracted);
                  setExpanded(false);
                }
              }}
              className="flex-1 min-w-0 h-9 px-3 rounded-xl bg-[var(--bg-surface)]/90 text-[16px] text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)] placeholder:text-[13px] focus:outline-none focus-visible:ring-2 focus-visible:ring-black/20 dark:focus-visible:ring-white/30"
            />
          </div>
        </div>
      )}
    </div>
  );
}

export interface GlassFormSheetProps {
  open: boolean;
  ariaLabel: string;
  onClose: () => void;
  /** Disable Escape key close when a child overlay (like DatePickerSheet) handles Escape */
  disableEscape?: boolean;
  header: ReactNode;
  topFixed?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  zIndexClassName?: string;
}

/**
 * Reusable iOS 26 Liquid Glass Form Sheet with 50% pull-down damping dismiss
 * and pinned bottom thumb-zone keypad/action footer (mirrors BudgetFormDrawer).
 */
export function GlassFormSheet({
  open,
  ariaLabel,
  onClose,
  disableEscape = false,
  header,
  topFixed,
  children,
  footer,
  zIndexClassName = 'z-[60]',
}: GlassFormSheetProps) {
  const [rendered, setRendered] = useState(open);
  const [entered, setEntered] = useState(false);

  const sheetRef = useRef<HTMLDivElement | null>(null);
  const [dragY, setDragY] = useState(0);
  const [isDragging, setIsDragging] = useState(false);
  const dragRef = useRef<{
    pointerId: number | null;
    startY: number;
    lastY: number;
    lastTime: number;
    velocityY: number;
    sheetHeight: number;
    active: boolean;
  }>({
    pointerId: null,
    startY: 0,
    lastY: 0,
    lastTime: 0,
    velocityY: 0,
    sheetHeight: FALLBACK_SHEET_HEIGHT,
    active: false,
  });

  useEffect(() => {
    if (open) {
      setRendered(true);
      setDragY(0);
      setIsDragging(false);

      let raf1 = 0;
      let raf2 = 0;
      raf1 = window.requestAnimationFrame(() => {
        raf2 = window.requestAnimationFrame(() => {
          setEntered(true);
        });
      });
      return () => {
        window.cancelAnimationFrame(raf1);
        window.cancelAnimationFrame(raf2);
      };
    }

    setEntered(false);
    setIsDragging(false);
    const timer = window.setTimeout(() => {
      setRendered(false);
      setDragY(0);
    }, SHEET_TRANSITION_MS + 20);
    return () => window.clearTimeout(timer);
  }, [open]);

  useEffect(() => {
    if (!open || disableEscape) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, disableEscape, onClose]);

  const handleDragPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    const target = e.target as HTMLElement | null;
    if (target && target.closest('button, input, label, a, textarea, select')) {
      return;
    }
    e.currentTarget.setPointerCapture(e.pointerId);
    const now = performance.now();
    dragRef.current = {
      pointerId: e.pointerId,
      startY: e.clientY,
      lastY: e.clientY,
      lastTime: now,
      velocityY: 0,
      sheetHeight: sheetRef.current?.offsetHeight || FALLBACK_SHEET_HEIGHT,
      active: true,
    };
    setIsDragging(true);
  };

  const handleDragPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const s = dragRef.current;
    if (!s.active || s.pointerId !== e.pointerId) return;
    const now = performance.now();
    const dt = Math.max(1, now - s.lastTime);
    const instVelocity = (e.clientY - s.lastY) / dt;
    s.velocityY = s.velocityY * 0.35 + instVelocity * 0.65;
    s.lastY = e.clientY;
    s.lastTime = now;

    const dy = e.clientY - s.startY;
    setDragY(dy >= 0 ? dy : dy * UPWARD_DAMPING);
  };

  const finishDrag = (
    e: ReactPointerEvent<HTMLDivElement>,
    cancelled: boolean,
  ) => {
    const s = dragRef.current;
    if (!s.active || s.pointerId !== e.pointerId) return;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    s.active = false;
    s.pointerId = null;
    const sheetHeight =
      sheetRef.current?.offsetHeight || s.sheetHeight || FALLBACK_SHEET_HEIGHT;
    const dragOffset = e.clientY - s.startY;
    const isPastThreshold = dragOffset > sheetHeight * DISMISS_HEIGHT_RATIO;
    const isQuickFlick =
      dragOffset > FLICK_MIN_DISTANCE_PX &&
      s.velocityY > FLICK_VELOCITY_PX_PER_MS;
    setIsDragging(false);
    if (!cancelled && (isPastThreshold || isQuickFlick)) {
      onClose();
    } else {
      setDragY(0);
    }
  };

  if (!rendered) return null;

  const backdropBaseOpacity = entered ? 1 : 0;
  const dragOpacityFactor =
    dragY > 0 ? Math.max(0, 1 - dragY / dragRef.current.sheetHeight) : 1;
  const backdropOpacity = backdropBaseOpacity * dragOpacityFactor;
  const sheetTransform = entered
    ? `translate3d(0, ${dragY}px, 0)`
    : 'translate3d(0, 100%, 0)';

  return (
    <div
      className={`fixed inset-0 ${zIndexClassName} flex items-end justify-center`}
      onClick={onClose}
    >
      <div
        aria-hidden="true"
        className={`absolute inset-0 bg-black/30 dark:bg-black/45 ${
          isDragging ? '' : 'nota-backdrop-motion'
        }`}
        style={{ opacity: backdropOpacity }}
      />

      <div
        ref={sheetRef}
        role="dialog"
        aria-modal="true"
        aria-label={ariaLabel}
        onClick={(e) => e.stopPropagation()}
        className={`relative w-full max-w-[480px] max-h-[calc(100dvh-env(safe-area-inset-top)-8px)] flex flex-col liquid-glass-sheet rounded-t-[36px] text-[var(--text-primary)] overflow-hidden will-change-transform ${
          isDragging ? '' : 'nota-sheet-motion'
        }`}
        style={{ transform: sheetTransform }}
      >
        <div
          onPointerDown={handleDragPointerDown}
          onPointerMove={handleDragPointerMove}
          onPointerUp={(e) => finishDrag(e, false)}
          onPointerCancel={(e) => finishDrag(e, true)}
          style={{ touchAction: 'none' }}
          className="shrink-0 cursor-grab active:cursor-grabbing select-none px-4 pt-2.5 pb-1.5"
        >
          <div className="pb-2 flex justify-center">
            <div
              aria-hidden="true"
              className="w-9 h-1 rounded-full bg-black/15 dark:bg-white/20"
            />
          </div>
          {header}
        </div>

        {topFixed}

        <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain no-scrollbar px-4 pb-3">
          {children}
        </div>

        {footer && (
          <div className="shrink-0 px-4 pt-1.5 pb-[calc(env(safe-area-inset-bottom)+14px)] border-t border-[var(--border-hairline)]">
            {footer}
          </div>
        )}
      </div>
    </div>
  );
}
