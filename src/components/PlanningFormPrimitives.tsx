import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from 'react';
import { Check, Delete, X } from 'lucide-react';
import {
  formatMoney,
  isValidDateString,
  parseDateString,
  roundMoney,
} from '../core/budget';
import { buildSquircleMaskDataUri } from '../core/squircle';
import {
  CategoryIcon,
  extractLatestEmoji,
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

export function formatShortMonthDay(dateStr: string): string {
  if (!isValidDateString(dateStr)) return '';
  const { month, day } = parseDateString(dateStr);
  return `${month}月${day}日`;
}

export function formatChineseFullDate(dateStr: string): string {
  if (!isValidDateString(dateStr)) return '';
  const { year, month, day } = parseDateString(dateStr);
  return `${year}年${month}月${day}日`;
}

/**
 * Format an editable amount string for display in Inset Grouped rows:
 * - While keypad is active (isEditing=true), adds thousands commas to the integer part
 *   while preserving trailing '.' or partial decimals so typing feels immediate.
 * - When keypad is closed (isEditing=false), settles cleanly via unified formatMoney().
 */
export function formatLiveAmountDisplay(
  amountStr: string,
  isEditing: boolean,
): string {
  if (!isEditing) {
    return formatMoney(roundMoney(parseFloat(amountStr) || 0));
  }
  const match = /^(\d+)(?:\.(\d*))?$/.exec(amountStr);
  if (!match) {
    return formatMoney(roundMoney(parseFloat(amountStr) || 0));
  }
  const [, intPart, decPart] = match;
  const formattedInt = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  if (amountStr.includes('.')) {
    return `${formattedInt}.${decPart ?? ''}`;
  }
  return formattedInt;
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
}: EmojiSelectorPanelProps) {
  const [expanded, setExpanded] = useState(false);

  // Deduplicated monochrome quick row: if the selected emoji is outside the first 8 presets, show it first without duplication
  const quickRowEmojis = (() => {
    const base = presets.slice(0, 8);
    if (value && !base.includes(value)) {
      return [value, ...base.slice(0, 7)];
    }
    return Array.from(new Set(base));
  })();

  return (
    <div className="space-y-2">
      <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar py-0.5">
        {quickRowEmojis.map((emoji) => {
          const selected = value === emoji;
          return (
            <button
              key={emoji}
              type="button"
              aria-label={`选择图标 ${emoji}`}
              aria-pressed={selected}
              onClick={() => onChange(emoji)}
              className={`w-10 h-10 rounded-full shrink-0 flex items-center justify-center transition-all active:scale-90 focus:outline-none focus-visible:ring-2 focus-visible:ring-black/25 dark:focus-visible:ring-white/35 ${
                selected
                  ? 'bg-[var(--accent-bg)] ring-1 ring-inset ring-black/10 dark:ring-white/20 shadow-sm'
                  : 'bg-black/[0.045] dark:bg-white/[0.08]'
              }`}
            >
              <CategoryIcon name={emoji} className="text-[19px]" />
            </button>
          );
        })}
        <button
          type="button"
          aria-expanded={expanded}
          onClick={() => setExpanded((prev) => !prev)}
          className="h-10 px-3.5 rounded-full shrink-0 bg-black/[0.045] dark:bg-white/[0.08] text-[12.5px] font-medium text-[var(--text-secondary)] active:scale-95 transition-transform"
        >
          {expanded ? '收起' : '更多'}
        </button>
      </div>

      {expanded && (
        <div className="rounded-2xl bg-black/[0.04] dark:bg-white/[0.07] p-3 space-y-2.5">
          <div className="grid grid-cols-6 gap-1.5 justify-items-center">
            {Array.from(new Set(presets)).map((emoji) => {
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
                  className={`w-10 h-10 rounded-full flex items-center justify-center transition-all active:scale-90 ${
                    selected
                      ? 'bg-[var(--accent-bg)] ring-1 ring-inset ring-black/10 dark:ring-white/20 shadow-sm'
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

export interface ModalSheetHeaderProps {
  title: string;
  canSubmit: boolean;
  onClose: () => void;
  onSubmit: () => void;
  closeAriaLabel?: string;
  confirmAriaLabel?: string;
}

/**
 * Native iOS Modal Sheet top toolbar:
 * Leading Cancel (×) circle + centered 17px Semibold title + trailing prominent Confirm (✓) circle.
 */
export function ModalSheetHeader({
  title,
  canSubmit,
  onClose,
  onSubmit,
  closeAriaLabel = '取消',
  confirmAriaLabel = '完成',
}: ModalSheetHeaderProps) {
  return (
    <div className="flex items-center justify-between gap-2">
      <button
        type="button"
        aria-label={closeAriaLabel}
        onClick={onClose}
        className="relative before:content-[''] before:absolute before:-inset-0.5 w-10 h-10 rounded-full bg-black/[0.06] dark:bg-white/[0.12] flex items-center justify-center text-[var(--text-primary)] active:scale-95 transition-transform shrink-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-black/25 dark:focus-visible:ring-white/35"
      >
        <X className="w-[18px] h-[18px]" strokeWidth={2.1} aria-hidden="true" />
      </button>

      <h2 className="text-[17px] font-semibold text-[var(--text-primary)] tracking-[-0.015em] leading-none truncate">
        {title}
      </h2>

      <button
        type="button"
        disabled={!canSubmit}
        aria-label={confirmAriaLabel}
        onClick={onSubmit}
        className={`relative before:content-[''] before:absolute before:-inset-0.5 w-10 h-10 rounded-full flex items-center justify-center shrink-0 transition-all focus:outline-none focus-visible:ring-2 focus-visible:ring-black/25 dark:focus-visible:ring-white/35 ${
          canSubmit
            ? 'bg-[var(--accent-bg)] text-[var(--accent-text)] shadow-[0_4px_12px_rgba(17,19,21,0.16)] dark:shadow-[0_4px_14px_rgba(0,0,0,0.48)] active:scale-90'
            : 'bg-black/[0.05] dark:bg-white/[0.08] text-black/25 dark:text-white/25 cursor-not-allowed'
        }`}
      >
        <Check
          className="w-[19px] h-[19px]"
          strokeWidth={2.5}
          aria-hidden="true"
        />
      </button>
    </div>
  );
}

export function InsetGroupedCard({
  children,
  className = '',
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={`rounded-[24px] bg-white dark:bg-[#1C1C1E] shadow-[0_1px_4px_rgba(17,19,21,0.03)] dark:shadow-none dark:ring-1 dark:ring-inset dark:ring-white/[0.06] overflow-hidden ${className}`}
    >
      {children}
    </div>
  );
}

export function InsetDivider({ insetClassName = 'ml-4' }: { insetClassName?: string }) {
  return (
    <div
      aria-hidden="true"
      className={`${insetClassName} h-[0.5px] bg-black/[0.07] dark:bg-white/[0.08]`}
    />
  );
}

export interface OnDemandKeypadDockProps {
  open: boolean;
  onKey: (key: string) => void;
  onClear: () => void;
  onDone: () => void;
  disabledTabIndex?: boolean;
  allowDecimal?: boolean;
  label?: string;
}

/**
 * Smooth on-demand dock for Nota's frameless 72px radial-halo numeric keypad.
 * Hidden by default when a modal form sheet opens so system Chinese keyboard and
 * custom numeric keypad never collide.
 */
export function OnDemandKeypadDock({
  open,
  onKey,
  onClear,
  onDone,
  disabledTabIndex = false,
  allowDecimal = true,
  label,
}: OnDemandKeypadDockProps) {
  return (
    <div
      aria-hidden={!open}
      data-keypad-dock="true"
      className={`nota-reduced-transition shrink-0 grid transition-[grid-template-rows,opacity] duration-200 ease-out ${
        open
          ? 'grid-rows-[1fr] opacity-100'
          : 'grid-rows-[0fr] opacity-0 pointer-events-none'
      }`}
    >
      <div className="overflow-hidden">
        <div
          onClick={(e) => e.stopPropagation()}
          className="bg-white dark:bg-[#1C1C1E] border-t border-black/[0.06] dark:border-white/[0.08] rounded-t-[26px] shadow-[0_-8px_24px_rgba(17,19,21,0.06)] dark:shadow-[0_-10px_28px_rgba(0,0,0,0.48)] px-4 pt-2 pb-[calc(env(safe-area-inset-bottom)+10px)]"
        >
          <div className="flex items-center justify-between px-1 pb-1">
            <span className="text-[12.5px] font-medium text-[var(--text-tertiary)] leading-none">
              {label ?? ''}
            </span>
            <button
              type="button"
              tabIndex={open && !disabledTabIndex ? 0 : -1}
              aria-label="收起数字键盘"
              onClick={onDone}
              className="relative before:content-[''] before:absolute before:-inset-y-1.5 before:-inset-x-2 h-8 px-3.5 rounded-full bg-black/[0.055] dark:bg-white/[0.11] text-[14px] font-semibold text-[var(--text-primary)] active:scale-95 transition-transform focus:outline-none focus-visible:ring-2 focus-visible:ring-black/25 dark:focus-visible:ring-white/35"
            >
              完成
            </button>
          </div>
          <FramelessNumericKeypad
            disabledTabIndex={!open || disabledTabIndex}
            allowDecimal={allowDecimal}
            onKey={onKey}
            onClear={onClear}
          />
        </div>
      </div>
    </div>
  );
}

export interface GlassFormSheetProps {
  open: boolean;
  ariaLabel: string;
  onClose: () => void;
  /** Disable Escape key close when a child overlay (like DatePickerSheet) handles Escape */
  disableEscape?: boolean;
  /** 'glass' for detail sheets, 'grouped' for Apple HIG Inset Grouped modal form sheets (#F2F2F7 / #141416) */
  surfaceVariant?: 'glass' | 'grouped';
  /** Optional click handler when user taps empty canvas space inside the sheet body */
  onBodyBlankClick?: () => void;
  header: ReactNode;
  topFixed?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  bottomOverlay?: ReactNode;
  zIndexClassName?: string;
}

/**
 * Reusable iOS 26 Modal Form Sheet with 50% pull-down damping dismiss,
 * supporting both Liquid Glass ('glass') and native Inset Grouped ('grouped') hierarchies.
 */
export function GlassFormSheet({
  open,
  ariaLabel,
  onClose,
  disableEscape = false,
  surfaceVariant = 'glass',
  onBodyBlankClick,
  header,
  topFixed,
  children,
  footer,
  bottomOverlay,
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
        className={`absolute inset-0 ${
          surfaceVariant === 'grouped'
            ? 'bg-black/40 dark:bg-black/68'
            : 'bg-black/30 dark:bg-black/45'
        } ${isDragging ? '' : 'nota-backdrop-motion'}`}
        style={{ opacity: backdropOpacity }}
      />

      <div
        ref={sheetRef}
        role="dialog"
        aria-modal="true"
        aria-label={ariaLabel}
        onClick={(e) => e.stopPropagation()}
        className={`relative w-full max-w-[480px] ${
          surfaceVariant === 'grouped'
            ? 'h-[84dvh] max-h-[calc(100dvh-env(safe-area-inset-top)-10px)] sm:max-h-[720px] bg-[#F2F2F7] dark:bg-[#141416] border-t border-black/[0.06] dark:border-white/[0.08] shadow-[0_-14px_40px_rgba(17,19,21,0.14)] dark:shadow-[0_-20px_56px_rgba(0,0,0,0.72)]'
            : 'max-h-[calc(100dvh-env(safe-area-inset-top)-8px)] liquid-glass-sheet'
        } flex flex-col rounded-t-[36px] text-[var(--text-primary)] overflow-hidden will-change-transform ${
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
          className="shrink-0 cursor-grab active:cursor-grabbing select-none px-4 pt-2.5 pb-2"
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

        <div
          onClick={(e) => {
            if (!onBodyBlankClick) return;
            const target = e.target as HTMLElement | null;
            if (
              target &&
              target.closest(
                'button, input, label, a, textarea, select, [data-keep-keypad="true"]',
              )
            ) {
              return;
            }
            onBodyBlankClick();
          }}
          className={`flex-1 min-h-0 overflow-y-auto overscroll-contain no-scrollbar px-4 ${
            surfaceVariant === 'grouped'
              ? 'pb-[calc(env(safe-area-inset-bottom)+20px)]'
              : 'pb-3'
          }`}
        >
          {children}
        </div>

        {footer && (
          <div className="shrink-0 px-4 pt-1.5 pb-[calc(env(safe-area-inset-bottom)+14px)] border-t border-[var(--border-hairline)]">
            {footer}
          </div>
        )}

        {bottomOverlay}
      </div>
    </div>
  );
}
