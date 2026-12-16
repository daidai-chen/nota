import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent as ReactChangeEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import {
  AlignLeft,
  Calculator,
  Calendar,
  ChevronsUpDown,
  Delete,
  ScanLine,
  Settings,
  Trash2,
  X,
} from 'lucide-react';
import type { Category, Transaction, TransactionType } from '../types/ledger';
import {
  formatMoney,
  formatSmartAmount,
  getTodayDateString,
  parseDateString,
  roundMoney,
} from '../core/budget';
import {
  applyCalcKey,
  evaluateCalcExpression,
  formatCalcExpressionForDisplay,
  formatCalcResult,
  hasCalcOperator,
  type CalcKey,
} from '../core/calculator';
import type { HiddenNotesMap } from '../core/noteSuggestions';
import { recognizeReceiptImage } from '../services/aiReceipt';
import { CategoryIcon } from '../utils/icons';
import { CategoryWheelPicker } from './CategoryWheelPicker';
import { DatePickerSheet } from './DatePickerSheet';
import { RollingAmount } from './RollingAmount';

interface QuickAddModalProps {
  open: boolean;
  categories: Category[];
  transactions?: Transaction[];
  hiddenNotes?: HiddenNotesMap;
  today?: string;
  editingTransaction?: Transaction | null;
  onClose: () => void;
  onSave: (payload: {
    id?: string;
    type: TransactionType;
    amount: number;
    categoryId: string;
    note: string;
    date: string;
  }) => void;
  onDelete?: (id: string) => void;
  onHideNoteSuggestion?: (
    type: TransactionType,
    categoryId: string,
    note: string,
  ) => void;
  onOpenCategoryManager?: (type: TransactionType) => void;
}

const SHEET_TRANSITION_MS = 380;
const FALLBACK_SHEET_HEIGHT = 560;
const DISMISS_HEIGHT_RATIO = 0.5;
const SHEET_DRAG_DEADZONE = 6;
const UPWARD_DAMPING = 0.18;

const BACKSPACE_LONG_PRESS_MS = 420;
const OVERLAY_SWIPE_CLOSE_PX = 56;
const SOFT_KEYBOARD_THRESHOLD_PX = 100;

function formatCompactMonthDay(dateStr: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return dateStr;
  const { month, day } = parseDateString(dateStr);
  return `${month}月${day}日`;
}

function triggerHaptic(durationMs: number): void {
  if (
    typeof navigator !== 'undefined' &&
    typeof navigator.vibrate === 'function'
  ) {
    navigator.vibrate(durationMs);
  }
}

interface FramelessKeyProps {
  children: ReactNode;
  ariaLabel?: string;
  tabIndex?: number;
  onClick: () => void;
  onLongPress?: () => void;
  className?: string;
}

function FramelessKey({
  children,
  ariaLabel,
  tabIndex,
  onClick,
  onLongPress,
  className = '',
}: FramelessKeyProps) {
  const [pressed, setPressed] = useState(false);
  const longPressTimerRef = useRef<number | null>(null);
  const suppressClickRef = useRef<boolean>(false);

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
      className={`nota-keypad-key relative w-full flex items-center justify-center select-none bg-transparent border-0 shadow-none focus:outline-none focus-visible:ring-2 focus-visible:ring-black/20 dark:focus-visible:ring-white/30 rounded-2xl ${className}`}
    >
      {/* Pure Radial-Gradient Touch Halo (0ms flash on press, 220ms fade-out) */}
      <span
        aria-hidden="true"
        data-pressed={pressed ? 'true' : 'false'}
        className="nota-key-halo pointer-events-none absolute w-[72px] h-[72px] rounded-full"
      />

      {/* Floating Glyph */}
      <span
        data-pressed={pressed ? 'true' : 'false'}
        className="nota-key-glyph font-num relative z-10 inline-flex items-center justify-center text-[28px] font-medium tabular-nums text-[var(--text-primary)] leading-none"
      >
        {children}
      </span>
    </button>
  );
}

export function QuickAddModal({
  open,
  categories,
  today,
  editingTransaction,
  onClose,
  onSave,
  onDelete,
  onOpenCategoryManager,
}: QuickAddModalProps) {
  const prefersReducedMotion = useReducedMotion() ?? false;

  // Mount/unmount animation states for native CSS CoreAnimation enter & exit (.nota-sheet-motion)
  const [rendered, setRendered] = useState(open);
  const [entered, setEntered] = useState(false);

  // Compact height detection for responsive 3-row wheel & ultra-short viewport safety (iPhone SE / 13 mini Safari)
  const [isCompactHeight, setIsCompactHeight] = useState<boolean>(() =>
    typeof window !== 'undefined'
      ? window.matchMedia('(max-height: 700px)').matches
      : false,
  );
  const [isUltraCompactHeight, setIsUltraCompactHeight] = useState<boolean>(
    () =>
      typeof window !== 'undefined'
        ? window.matchMedia('(max-height: 600px)').matches
        : false,
  );

  // Snapshot edit mode while closing so footer doesn't flicker during exit animation
  const [activeEditId, setActiveEditId] = useState<string | null>(null);
  const [type, setType] = useState<TransactionType>('expense');
  const [amountExpr, setAmountExpr] = useState<string>('0');
  const [categoryId, setCategoryId] = useState<string>('');
  const [note, setNote] = useState<string>('');
  const [date, setDate] = useState<string>(getTodayDateString());
  const [errorTip, setErrorTip] = useState<string>('');
  const [shakeCount, setShakeCount] = useState<number>(0);
  const [confirmDelete, setConfirmDelete] = useState<boolean>(false);

  // Collapsible calculator operator bar
  const [showCalcBar, setShowCalcBar] = useState<boolean>(false);

  // Full 4-column category picker overlay (tapped from center of 3D wheel)
  const [categoryPickerOpen, setCategoryPickerOpen] = useState<boolean>(false);
  const overlayDragRef = useRef<{
    pointerId: number | null;
    startY: number;
    active: boolean;
  }>({ pointerId: null, startY: 0, active: false });

  // Custom half-screen continuous calendar date picker drawer
  const [datePickerOpen, setDatePickerOpen] = useState<boolean>(false);

  // Direct frameless in-place note input & iOS Safari/PWA visualViewport tracking
  const [isNoteEditing, setIsNoteEditing] = useState<boolean>(false);
  const [viewportMetrics, setViewportMetrics] = useState<{
    height: number;
    offsetTop: number;
    keyboardInset: number;
  } | null>(null);
  const restingMetricsRef = useRef<{
    viewportHeight: number;
    sheetHeight: number;
    funcRowBottom: number;
  }>({
    viewportHeight: 0,
    sheetHeight: 0,
    funcRowBottom: 0,
  });
  const scrollSettleCleanupRef = useRef<(() => void) | null>(null);
  const noteInputRef = useRef<HTMLInputElement | null>(null);
  const funcRowRef = useRef<HTMLDivElement | null>(null);
  const keypadAreaRef = useRef<HTMLDivElement | null>(null);

  // Continuous bookkeeping toast pill
  const [toastText, setToastText] = useState<string | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  // V5.9 AI receipt single-entry scan & prefill state
  const [isScanning, setIsScanning] = useState<boolean>(false);
  const [scanPreviewUrl, setScanPreviewUrl] = useState<string | null>(null);
  const receiptInputRef = useRef<HTMLInputElement | null>(null);
  const scanAbortRef = useRef<AbortController | null>(null);
  const scanPreviewUrlRef = useRef<string | null>(null);

  // Vertical drag-to-dismiss state (sheet, with 6px deadzone; 100% imperative GPU style, 0 setState)
  const sheetRef = useRef<HTMLDivElement | null>(null);
  const backdropRef = useRef<HTMLDivElement | null>(null);
  const dragRef = useRef<{
    pointerId: number | null;
    startY: number;
    sheetHeight: number;
    active: boolean;
    started: boolean;
    offset: number;
  }>({
    pointerId: null,
    startY: 0,
    sheetHeight: FALLBACK_SHEET_HEIGHT,
    active: false,
    started: false,
    offset: 0,
  });

  const categoriesRef = useRef<Category[]>(categories);
  categoriesRef.current = categories;

  const isEditing = activeEditId !== null;

  const filteredCategories = useMemo(
    () => categories.filter((c) => c.type === type),
    [categories, type],
  );

  // Watch viewport height media queries for compact-screen responsiveness
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const mql700 = window.matchMedia('(max-height: 700px)');
    const mql600 = window.matchMedia('(max-height: 600px)');
    const onChange = () => {
      setIsCompactHeight(mql700.matches);
      setIsUltraCompactHeight(mql600.matches);
    };
    onChange();
    mql700.addEventListener?.('change', onChange);
    mql600.addEventListener?.('change', onChange);
    return () => {
      mql700.removeEventListener?.('change', onChange);
      mql600.removeEventListener?.('change', onChange);
    };
  }, []);

  // iOS PWA-safe background scroll lock: avoids `body { position: fixed }` which shrinks
  // `fixed inset-0` / `100dvh` by ~safe-area-inset-top in iOS standalone `viewport-fit=cover` PWAs,
  // while pinning `window.scrollY` against Safari input-focus scroll-through and restoring it on close.
  useLayoutEffect(() => {
    if (
      !open ||
      typeof window === 'undefined' ||
      typeof document === 'undefined'
    ) {
      return;
    }

    scrollSettleCleanupRef.current?.();
    scrollSettleCleanupRef.current = null;

    const html = document.documentElement;
    const { body } = document;
    const savedScrollY = window.scrollY || window.pageYOffset || 0;
    const prevHtmlOverflow = html.style.overflow;
    const prevHtmlOverscroll = html.style.overscrollBehavior;
    const prevBodyOverflow = body.style.overflow;
    const prevBodyOverscroll = body.style.overscrollBehavior;

    const restoreScrollImmediate = () => {
      try {
        window.scrollTo({
          top: savedScrollY,
          behavior: 'instant' as ScrollBehavior,
        });
      } catch {
        window.scrollTo(0, savedScrollY);
      }
    };

    html.style.overflow = 'hidden';
    html.style.overscrollBehavior = 'none';
    body.style.overflow = 'hidden';
    body.style.overscrollBehavior = 'none';

    let guardRaf: number | null = null;
    const onWindowScroll = () => {
      const currentY = window.scrollY || window.pageYOffset || 0;
      if (Math.abs(currentY - savedScrollY) < 1) return;
      restoreScrollImmediate();
      if (guardRaf === null) {
        guardRaf = window.requestAnimationFrame(() => {
          guardRaf = null;
          if (Math.abs((window.scrollY || 0) - savedScrollY) >= 1) {
            restoreScrollImmediate();
          }
        });
      }
    };

    window.addEventListener('scroll', onWindowScroll, { passive: true });

    return () => {
      window.removeEventListener('scroll', onWindowScroll);
      if (guardRaf !== null) {
        window.cancelAnimationFrame(guardRaf);
        guardRaf = null;
      }

      html.style.overflow = prevHtmlOverflow;
      html.style.overscrollBehavior = prevHtmlOverscroll;
      body.style.overflow = prevBodyOverflow;
      body.style.overscrollBehavior = prevBodyOverscroll;

      restoreScrollImmediate();

      // Guard against delayed iOS keyboard-dismissal scroll drift after close;
      // cancel immediately as soon as the user interacts with the underlying page.
      let cancelledByUser = false;
      const cleanupSettle = () => {
        cancelledByUser = true;
        window.cancelAnimationFrame(settleRaf);
        window.clearTimeout(settleTimer);
        window.removeEventListener('touchstart', cleanupSettle);
        window.removeEventListener('wheel', cleanupSettle);
        if (scrollSettleCleanupRef.current === cleanupSettle) {
          scrollSettleCleanupRef.current = null;
        }
      };
      window.addEventListener('touchstart', cleanupSettle, { passive: true });
      window.addEventListener('wheel', cleanupSettle, { passive: true });

      const settleRaf = window.requestAnimationFrame(() => {
        if (!cancelledByUser) restoreScrollImmediate();
      });
      const settleTimer = window.setTimeout(() => {
        if (!cancelledByUser) restoreScrollImmediate();
        cleanupSettle();
      }, 140);

      scrollSettleCleanupRef.current = cleanupSettle;
    };
  }, [open]);

  // Capture resting (non-keyboard) layout geometry into a ref (zero extra renders on open)
  useEffect(() => {
    if (!open || !rendered || isNoteEditing || typeof window === 'undefined') {
      return;
    }
    const updateRestingMetrics = () => {
      const vh = Math.round(window.innerHeight);
      const sheetHeight = sheetRef.current?.offsetHeight || 0;
      const keypadHeight = keypadAreaRef.current?.offsetHeight || 0;
      restingMetricsRef.current = {
        viewportHeight: vh,
        sheetHeight:
          sheetHeight > 0 ? sheetHeight : restingMetricsRef.current.sheetHeight,
        funcRowBottom:
          keypadHeight > 0
            ? Math.max(0, vh - keypadHeight)
            : restingMetricsRef.current.funcRowBottom,
      };
    };
    const raf = window.requestAnimationFrame(updateRestingMetrics);
    window.addEventListener('resize', updateRestingMetrics);
    return () => {
      window.cancelAnimationFrame(raf);
      window.removeEventListener('resize', updateRestingMetrics);
    };
  }, [open, rendered, isNoteEditing, showCalcBar, isEditing]);

  // Track iOS visualViewport height, offsetTop & keyboardInset via rAF-coalesced updates while editing note
  useEffect(() => {
    if (!open || !isNoteEditing || typeof window === 'undefined') {
      setViewportMetrics(null);
      return;
    }

    const vv = window.visualViewport;
    if (!vv) return;

    if (restingMetricsRef.current.viewportHeight <= 0) {
      const vh = Math.round(window.innerHeight);
      const sheetHeight = sheetRef.current?.offsetHeight || 0;
      const keypadHeight = keypadAreaRef.current?.offsetHeight || 0;
      restingMetricsRef.current = {
        viewportHeight: vh,
        sheetHeight,
        funcRowBottom: keypadHeight > 0 ? Math.max(0, vh - keypadHeight) : 0,
      };
    }

    let rafId: number | null = null;
    const applyViewportMetrics = () => {
      rafId = null;
      const nextHeight = Math.round(vv.height);
      const nextOffsetTop = Math.max(0, Math.round(vv.offsetTop));
      const baseViewportHeight = Math.max(
        window.innerHeight,
        restingMetricsRef.current.viewportHeight,
      );
      const nextKeyboardInset = Math.max(
        0,
        Math.round(baseViewportHeight - vv.height - vv.offsetTop),
      );
      setViewportMetrics((prev) => {
        if (
          prev &&
          prev.height === nextHeight &&
          prev.offsetTop === nextOffsetTop &&
          prev.keyboardInset === nextKeyboardInset
        ) {
          return prev;
        }
        return {
          height: nextHeight,
          offsetTop: nextOffsetTop,
          keyboardInset: nextKeyboardInset,
        };
      });
    };

    const scheduleViewportUpdate = () => {
      if (rafId !== null) return;
      rafId = window.requestAnimationFrame(applyViewportMetrics);
    };

    applyViewportMetrics();
    vv.addEventListener('resize', scheduleViewportUpdate);
    vv.addEventListener('scroll', scheduleViewportUpdate);
    window.addEventListener('resize', scheduleViewportUpdate);

    return () => {
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId);
        rafId = null;
      }
      vv.removeEventListener('resize', scheduleViewportUpdate);
      vv.removeEventListener('scroll', scheduleViewportUpdate);
      window.removeEventListener('resize', scheduleViewportUpdate);
    };
  }, [open, isNoteEditing]);

  const referenceToday = today || getTodayDateString();

  const exitNoteEditing = useCallback(() => {
    noteInputRef.current?.blur();
    setIsNoteEditing(false);
    setViewportMetrics(null);
  }, []);

  const revokeScanPreview = useCallback(() => {
    if (scanPreviewUrlRef.current) {
      URL.revokeObjectURL(scanPreviewUrlRef.current);
      scanPreviewUrlRef.current = null;
    }
    setScanPreviewUrl(null);
  }, []);

  const cancelReceiptScan = useCallback(() => {
    if (scanAbortRef.current) {
      scanAbortRef.current.abort();
      scanAbortRef.current = null;
    }
    setIsScanning(false);
    revokeScanPreview();
  }, [revokeScanPreview]);

  const handleRequestClose = useCallback(() => {
    exitNoteEditing();
    cancelReceiptScan();
    onClose();
  }, [exitNoteEditing, cancelReceiptScan, onClose]);

  const handleToggleType = useCallback(() => {
    if (isScanning) return;
    triggerHaptic(6);
    setErrorTip('');
    const nextType: TransactionType = type === 'expense' ? 'income' : 'expense';
    setType(nextType);
    const firstCat = categories.find((c) => c.type === nextType);
    setCategoryId(firstCat?.id ?? '');
  }, [isScanning, type, categories]);

  // Handle open/close form state & mount lifecycle
  useEffect(() => {
    if (open) {
      setRendered(true);
      dragRef.current = {
        pointerId: null,
        startY: 0,
        sheetHeight: FALLBACK_SHEET_HEIGHT,
        active: false,
        started: false,
        offset: 0,
      };
      setErrorTip('');
      setConfirmDelete(false);
      setToastText(null);
      setShowCalcBar(false);
      setCategoryPickerOpen(false);
      setDatePickerOpen(false);
      setIsNoteEditing(false);
      setViewportMetrics(null);
      cancelReceiptScan();
      if (toastTimerRef.current) {
        window.clearTimeout(toastTimerRef.current);
        toastTimerRef.current = null;
      }

      if (editingTransaction) {
        setActiveEditId(editingTransaction.id);
        setType(editingTransaction.type);
        setAmountExpr(formatSmartAmount(editingTransaction.amount));
        setCategoryId(editingTransaction.categoryId);
        setNote(editingTransaction.note);
        setDate(editingTransaction.date);
      } else {
        setActiveEditId(null);
        setType('expense');
        setAmountExpr('0');
        const firstExpense = categoriesRef.current.find(
          (c) => c.type === 'expense',
        );
        setCategoryId(firstExpense?.id ?? '');
        setNote('');
        setDate(getTodayDateString());
      }
      return;
    }

    dragRef.current.active = false;
    dragRef.current.started = false;
    dragRef.current.pointerId = null;
    dragRef.current.offset = 0;
    if (sheetRef.current) {
      sheetRef.current.style.transition = '';
    }
    if (backdropRef.current) {
      backdropRef.current.style.transition = '';
    }
    setEntered(false);
    setCategoryPickerOpen(false);
    setDatePickerOpen(false);
    setIsNoteEditing(false);
    setViewportMetrics(null);
    cancelReceiptScan();
    const timer = window.setTimeout(() => {
      setRendered(false);
    }, SHEET_TRANSITION_MS + 20);
    return () => window.clearTimeout(timer);
  }, [open, editingTransaction, cancelReceiptScan]);

  // Trigger CSS CoreAnimation slide-up strictly AFTER the sheet DOM has mounted at translate3d(0, 100%, 0)
  useEffect(() => {
    if (!open || !rendered) return;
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
  }, [open, rendered]);

  // Escape key closes date picker, category overlay, note editing, scan state, or modal on desktop
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (datePickerOpen) {
        setDatePickerOpen(false);
      } else if (categoryPickerOpen) {
        setCategoryPickerOpen(false);
      } else if (isScanning) {
        cancelReceiptScan();
      } else if (isNoteEditing) {
        exitNoteEditing();
      } else {
        handleRequestClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    open,
    datePickerOpen,
    categoryPickerOpen,
    isScanning,
    isNoteEditing,
    cancelReceiptScan,
    exitNoteEditing,
    handleRequestClose,
  ]);

  // Keep selected category valid when switching expense/income or editing categories
  useEffect(() => {
    if (!open) return;
    if (!filteredCategories.some((c) => c.id === categoryId)) {
      setCategoryId(filteredCategories[0]?.id ?? '');
    }
  }, [filteredCategories, categoryId, open]);

  // Cleanup timers, in-flight scan requests, and preview URLs on unmount
  useEffect(() => {
    return () => {
      scrollSettleCleanupRef.current?.();
      scrollSettleCleanupRef.current = null;
      if (toastTimerRef.current) {
        window.clearTimeout(toastTimerRef.current);
      }
      if (scanAbortRef.current) {
        scanAbortRef.current.abort();
        scanAbortRef.current = null;
      }
      if (scanPreviewUrlRef.current) {
        URL.revokeObjectURL(scanPreviewUrlRef.current);
        scanPreviewUrlRef.current = null;
      }
    };
  }, []);

  const showToast = useCallback((message: string, durationMs = 2200) => {
    setToastText(message);
    if (toastTimerRef.current) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => {
      setToastText(null);
      toastTimerRef.current = null;
    }, durationMs);
  }, []);

  const handleScanButtonClick = useCallback(() => {
    if (isScanning) return;
    if (isNoteEditing) exitNoteEditing();
    setErrorTip('');
    receiptInputRef.current?.click();
  }, [isScanning, isNoteEditing, exitNoteEditing]);

  const handleReceiptFileChange = useCallback(
    async (e: ReactChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      e.target.value = '';
      if (!file) return;

      cancelReceiptScan();
      setErrorTip('');

      const previewUrl = URL.createObjectURL(file);
      scanPreviewUrlRef.current = previewUrl;
      setScanPreviewUrl(previewUrl);

      const controller = new AbortController();
      scanAbortRef.current = controller;
      setIsScanning(true);

      try {
        const parsed = await recognizeReceiptImage({
          file,
          categories: categoriesRef.current,
          todayStr: referenceToday,
          signal: controller.signal,
        });

        if (controller.signal.aborted || scanAbortRef.current !== controller) {
          return;
        }

        scanAbortRef.current = null;
        setIsScanning(false);
        revokeScanPreview();

        setType(parsed.type);
        setAmountExpr(formatSmartAmount(parsed.amount));
        setCategoryId(parsed.categoryId);
        setDate(parsed.date);
        setNote(parsed.note);
        setErrorTip('');
        triggerHaptic(8);
        showToast('已识别账单 · 请核对后保存', 2500);
      } catch (err) {
        if (
          controller.signal.aborted ||
          scanAbortRef.current !== controller ||
          (err instanceof DOMException && err.name === 'AbortError') ||
          (err instanceof Error && err.name === 'AbortError')
        ) {
          return;
        }
        scanAbortRef.current = null;
        setIsScanning(false);
        revokeScanPreview();
        setErrorTip(err instanceof Error ? err.message : '识别失败，请重试');
      }
    },
    [cancelReceiptScan, referenceToday, revokeScanPreview, showToast],
  );

  const triggerInvalidAmount = useCallback((tip: string) => {
    setErrorTip(tip);
    setShakeCount((c) => c + 1);
  }, []);

  const handleKeyPress = useCallback(
    (key: CalcKey) => {
      if (isScanning) return;
      setErrorTip('');
      if (key === '=') {
        const evaluated = evaluateCalcExpression(amountExpr);
        if (evaluated === null) {
          triggerInvalidAmount('不能除以 0，请检查算式');
          return;
        }
        setAmountExpr(formatCalcResult(evaluated));
        return;
      }
      setAmountExpr((prev) => applyCalcKey(prev, key));
    },
    [isScanning, amountExpr, triggerInvalidAmount],
  );

  const handleClearAmount = useCallback(() => {
    if (isScanning) return;
    setErrorTip('');
    setAmountExpr('0');
  }, [isScanning]);

  const validateAndSettleAmount = useCallback((): number | null => {
    const settled = evaluateCalcExpression(amountExpr);
    if (settled === null || !Number.isFinite(settled)) {
      triggerInvalidAmount(
        amountExpr.includes('÷')
          ? '不能除以 0，请检查算式'
          : '算式无效，请检查后重试',
      );
      return null;
    }
    const finalNum = roundMoney(settled);
    if (finalNum <= 0) {
      if (hasCalcOperator(amountExpr)) {
        setAmountExpr(
          finalNum === 0 ? '0' : `-${formatSmartAmount(Math.abs(finalNum))}`,
        );
      }
      triggerInvalidAmount('请输入大于 0 的金额');
      return null;
    }
    return finalNum;
  }, [amountExpr, triggerInvalidAmount]);

  const handleSaveEntry = useCallback(
    (keepOpenForNext: boolean) => {
      if (!open) return;
      const amount = validateAndSettleAmount();
      if (amount === null) return;
      if (!categoryId) {
        setErrorTip('请选择一个分类');
        return;
      }

      const finalDate = date || getTodayDateString();
      onSave({
        id: activeEditId ?? undefined,
        type,
        amount,
        categoryId,
        note: note.trim(),
        date: finalDate,
      });

      if (keepOpenForNext && !activeEditId) {
        const catName =
          categories.find((c) => c.id === categoryId)?.name ?? '账单';
        const prefix = type === 'income' ? '+¥' : '¥';
        showToast(`已记一笔 · ${catName} ${prefix}${formatMoney(amount)}`);
        setAmountExpr('0');
        setNote('');
        exitNoteEditing();
        setErrorTip('');
        return;
      }

      exitNoteEditing();
      onClose();
    },
    [
      open,
      validateAndSettleAmount,
      categoryId,
      date,
      onSave,
      activeEditId,
      type,
      note,
      categories,
      showToast,
      exitNoteEditing,
      onClose,
    ],
  );

  // Pointer drag-to-dismiss handlers (header + non-wheel whitespace, with 6px deadzone)
  // Mutates GPU style directly with zero React setState; restores CSS CoreAnimation transition on release.
  const handleDragPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    const target = e.target as HTMLElement | null;
    if (
      target &&
      target.closest(
        'button, input, label, a, [data-category-wheel="true"], [data-note-area="true"]',
      )
    ) {
      return;
    }

    e.currentTarget.setPointerCapture(e.pointerId);
    const sheetHeight = sheetRef.current?.offsetHeight || FALLBACK_SHEET_HEIGHT;
    dragRef.current = {
      pointerId: e.pointerId,
      startY: e.clientY,
      sheetHeight,
      active: true,
      started: false,
      offset: 0,
    };
    if (sheetRef.current) {
      sheetRef.current.style.transition = 'none';
    }
    if (backdropRef.current) {
      backdropRef.current.style.transition = 'none';
    }
  };

  const handleDragPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const state = dragRef.current;
    if (!state.active || state.pointerId !== e.pointerId) return;

    const dy = e.clientY - state.startY;
    if (!state.started) {
      if (Math.abs(dy) < SHEET_DRAG_DEADZONE) return;
      state.started = true;
    }

    const offset =
      dy >= 0
        ? Math.max(0, dy - SHEET_DRAG_DEADZONE)
        : Math.min(0, dy + SHEET_DRAG_DEADZONE) * UPWARD_DAMPING;
    state.offset = offset;

    if (sheetRef.current) {
      sheetRef.current.style.transform = `translate3d(0, ${offset}px, 0)`;
    }
    if (backdropRef.current) {
      const opacity =
        offset > 0 ? Math.max(0, 1 - offset / state.sheetHeight) : 1;
      backdropRef.current.style.opacity = String(opacity);
    }
  };

  const finishDrag = (
    e: ReactPointerEvent<HTMLDivElement>,
    cancelled: boolean,
  ) => {
    const state = dragRef.current;
    if (!state.active || state.pointerId !== e.pointerId) return;

    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }

    const wasStarted = state.started;
    const sheetHeight =
      sheetRef.current?.offsetHeight ||
      state.sheetHeight ||
      FALLBACK_SHEET_HEIGHT;
    const dragOffset = wasStarted
      ? Math.max(0, e.clientY - state.startY - SHEET_DRAG_DEADZONE)
      : 0;

    state.active = false;
    state.started = false;
    state.pointerId = null;
    state.offset = 0;

    if (sheetRef.current) {
      sheetRef.current.style.transition = '';
    }
    if (backdropRef.current) {
      backdropRef.current.style.transition = '';
    }

    const shouldDismiss =
      !cancelled &&
      wasStarted &&
      dragOffset > sheetHeight * DISMISS_HEIGHT_RATIO;

    if (shouldDismiss) {
      setEntered(false);
      handleRequestClose();
      return;
    }

    if (wasStarted) {
      if (sheetRef.current) {
        sheetRef.current.style.transform = 'translate3d(0, 0px, 0)';
      }
      if (backdropRef.current) {
        backdropRef.current.style.opacity = '1';
      }
    }
  };

  // Swipe down on full category overlay header to dismiss overlay
  const handleOverlayHeaderPointerDown = (
    e: ReactPointerEvent<HTMLDivElement>,
  ) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    const target = e.target as HTMLElement | null;
    if (target?.closest('button')) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    overlayDragRef.current = {
      pointerId: e.pointerId,
      startY: e.clientY,
      active: true,
    };
  };

  const handleOverlayHeaderPointerUp = (
    e: ReactPointerEvent<HTMLDivElement>,
    cancelled: boolean,
  ) => {
    const state = overlayDragRef.current;
    if (!state.active || state.pointerId !== e.pointerId) return;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    const dy = e.clientY - state.startY;
    state.active = false;
    state.pointerId = null;
    if (!cancelled && dy >= OVERLAY_SWIPE_CLOSE_PX) {
      setCategoryPickerOpen(false);
    }
  };

  if (!rendered) return null;

  const hasOp = hasCalcOperator(amountExpr);
  const previewVal = hasOp ? evaluateCalcExpression(amountExpr) : null;
  const displayAmount = hasOp
    ? previewVal !== null
      ? formatCalcResult(previewVal)
      : '—'
    : amountExpr;
  const isAmountZero = hasOp ? previewVal === 0 : amountExpr === '0';
  const expressionPreview = hasOp
    ? formatCalcExpressionForDisplay(amountExpr)
    : undefined;

  const isTodaySelected = date === referenceToday;
  const dateDisplayLabel = isTodaySelected
    ? '今天'
    : formatCompactMonthDay(date);

  const wheelVisibleRows: 3 | 5 = showCalcBar || isCompactHeight ? 3 : 5;
  const compactEmptyFormula = isCompactHeight || showCalcBar;
  const hasModalOverlay = categoryPickerOpen || datePickerOpen;
  // Detect genuine system soft keyboard elevation while editing note.
  // Keep outer container full-screen (`fixed inset-0`) & sheet solid all the way down
  // behind iOS 26's translucent keyboard accessory bar so underlying Home rows never bleed through.
  const isSoftKeyboardOpen = Boolean(
    isNoteEditing &&
      viewportMetrics !== null &&
      viewportMetrics.keyboardInset > SOFT_KEYBOARD_THRESHOLD_PX,
  );
  const lockedSheetHeight =
    isSoftKeyboardOpen && restingMetricsRef.current.sheetHeight > 0
      ? restingMetricsRef.current.sheetHeight
      : null;
  const keyboardLiftPx =
    isSoftKeyboardOpen &&
    viewportMetrics !== null &&
    restingMetricsRef.current.funcRowBottom > 0
      ? Math.max(
          0,
          restingMetricsRef.current.funcRowBottom - viewportMetrics.height + 8,
        )
      : 0;

  return (
    <div
      className="fixed inset-0 z-[60] flex items-end justify-center"
      style={
        isSoftKeyboardOpen && viewportMetrics && viewportMetrics.offsetTop > 0
          ? {
              transform: `translate3d(0, ${viewportMetrics.offsetTop}px, 0)`,
              transition: 'none',
            }
          : undefined
      }
      onClick={handleRequestClose}
    >
      {/* Dimmed Backdrop with native CSS CoreAnimation opacity (no blur on dismiss) */}
      <div
        ref={backdropRef}
        aria-hidden="true"
        className="nota-backdrop-motion absolute inset-0 bg-black/45 dark:bg-black/70"
        style={{
          opacity: entered ? 1 : 0,
          touchAction: 'none',
        }}
      />

      {/* Solid Pure-Canvas Bottom Sheet (L1 #FFFFFF / D1 #000000) */}
      <div
        ref={sheetRef}
        role="dialog"
        aria-modal="true"
        aria-label={isEditing ? '编辑账单' : '记一笔'}
        onClick={(e) => {
          e.stopPropagation();
          const target = e.target as HTMLElement | null;
          if (
            isNoteEditing &&
            !target?.closest('[data-note-area="true"]') &&
            !target?.closest('[data-top-control="true"]')
          ) {
            exitNoteEditing();
          }
        }}
        className={`nota-sheet-motion relative isolate w-full max-w-[480px] h-[calc(100dvh-env(safe-area-inset-top)-8px)] max-h-[calc(100dvh-env(safe-area-inset-top)-8px)] sm:max-h-[780px] flex flex-col bg-white dark:bg-[#000000] rounded-t-[36px] border-t border-[var(--border-hairline)] shadow-[0_-12px_36px_rgba(17,19,21,0.12)] dark:shadow-[0_-18px_52px_rgba(0,0,0,0.8)] text-[var(--text-primary)] overflow-hidden will-change-transform ${
          showCalcBar ? 'nota-calc-open' : ''
        }`}
        style={{
          transform: entered
            ? 'translate3d(0, 0px, 0)'
            : 'translate3d(0, 100%, 0)',
          ...(lockedSheetHeight !== null
            ? {
                height: `${lockedSheetHeight}px`,
                maxHeight: `${lockedSheetHeight}px`,
              }
            : {}),
        }}
      >
        {/* Lightweight Top Feedback Lane: Validation Error OR Continuous Entry Toast */}
        <div
          aria-live={errorTip ? 'assertive' : 'polite'}
          className={`nota-quickadd-toast nota-reduced-transition pointer-events-none absolute left-1/2 -translate-x-1/2 z-20 transition-all duration-200 ease-out ${
            (errorTip && !isNoteEditing) || toastText
              ? 'opacity-100 translate-y-0 scale-100'
              : 'opacity-0 -translate-y-1.5 scale-95'
          }`}
        >
          {errorTip && !isNoteEditing ? (
            <div className="px-4 py-1.5 rounded-full bg-[var(--bg-elevated)] border border-[var(--border-hairline)] text-[var(--danger-text)] text-[12px] font-semibold shadow-[var(--elevated-shadow)] whitespace-nowrap max-w-[330px] truncate">
              {errorTip}
            </div>
          ) : toastText ? (
            <div className="px-4 py-1.5 rounded-full bg-[var(--accent-bg)] text-[var(--accent-text)] text-[12px] font-bold shadow-[0_8px_24px_rgba(0,0,0,0.22)] whitespace-nowrap tabular-nums">
              {toastText}
            </div>
          ) : null}
        </div>

        {/* Main Sheet Body (aria-hidden & non-interactive while Full Category or Date Picker Overlay is open) */}
        <div
          aria-hidden={hasModalOverlay}
          className={`flex-1 min-h-0 flex flex-col ${
            hasModalOverlay ? 'pointer-events-none' : ''
          }`}
        >
          {/* Draggable Upper + Golden Whitespace Zone (isolated from 3D wheel & note input) */}
          <div
            onPointerDown={handleDragPointerDown}
            onPointerMove={handleDragPointerMove}
            onPointerUp={(e) => finishDrag(e, false)}
            onPointerCancel={(e) => finishDrag(e, true)}
            style={{ touchAction: 'none' }}
            className="flex-1 min-h-0 flex flex-col select-none"
          >
            {/* Centered Rounded Drag Handle Bar */}
            <div className="shrink-0 pt-2.5 pb-0.5 flex justify-center cursor-grab active:cursor-grabbing">
              <div
                aria-hidden="true"
                className="w-9 h-1 rounded-full bg-black/15 dark:bg-white/20"
              />
            </div>

            {/* 1. Unified 3-Element iOS 26 Liquid Glass Top Bar (46px orbs + 46px 1-tap toggle capsule) */}
            <div
              data-top-control="true"
              className="relative z-10 shrink-0 flex items-center justify-between gap-2.5 px-4 pt-1"
            >
              {/* Left: Calculator Bar Toggle Orb */}
              <motion.button
                type="button"
                tabIndex={hasModalOverlay ? -1 : 0}
                aria-label="计算器"
                aria-pressed={showCalcBar}
                onClick={() => {
                  if (isScanning) return;
                  triggerHaptic(6);
                  if (isNoteEditing) {
                    exitNoteEditing();
                    setShowCalcBar(true);
                  } else {
                    setShowCalcBar((prev) => !prev);
                  }
                }}
                whileTap={prefersReducedMotion ? undefined : { scale: 0.92 }}
                transition={{ type: 'spring', stiffness: 520, damping: 28 }}
                className={`nota-quickadd-orb relative before:content-[''] before:absolute before:-inset-1 rounded-full flex items-center justify-center shrink-0 transition-colors duration-150 focus:outline-none focus-visible:ring-2 focus-visible:ring-black/25 dark:focus-visible:ring-white/35 ${
                  showCalcBar
                    ? 'bg-[var(--accent-bg)] text-[var(--accent-text)] shadow-[0_4px_14px_rgba(17,19,21,0.18)] dark:shadow-[0_6px_18px_rgba(0,0,0,0.55)]'
                    : 'nota-sheet-glass-orb text-[var(--text-primary)]'
                }`}
              >
                <Calculator
                  className="w-[20px] h-[20px]"
                  strokeWidth={1.85}
                  aria-hidden="true"
                />
              </motion.button>

              {/* Center: Expense / Income 1-Tap Toggle Capsule (unified with PlanningWheelPill 46px / 17px geometry) */}
              <motion.button
                type="button"
                tabIndex={hasModalOverlay ? -1 : 0}
                aria-label={`切换收支类型，当前为${type === 'expense' ? '支出' : '收入'}`}
                onClick={handleToggleType}
                whileTap={prefersReducedMotion ? undefined : { scale: 0.95 }}
                transition={{ type: 'spring', stiffness: 520, damping: 28 }}
                className="nota-sheet-glass-pill nota-quickadd-pill relative before:content-[''] before:absolute before:-inset-y-1 before:inset-x-0 pl-[18px] pr-[13px] rounded-full inline-flex items-center justify-center gap-1.5 select-none focus:outline-none focus-visible:ring-2 focus-visible:ring-black/25 dark:focus-visible:ring-white/35"
              >
                <span className="inline-grid grid-cols-1 grid-rows-1 items-center justify-items-center">
                  <AnimatePresence initial={false}>
                    <motion.span
                      key={type}
                      initial={
                        prefersReducedMotion
                          ? { opacity: 1 }
                          : {
                              opacity: 0,
                              y: type === 'income' ? 5 : -5,
                              filter: 'blur(3px)',
                            }
                      }
                      animate={{
                        opacity: 1,
                        y: 0,
                        filter: 'blur(0px)',
                        transitionEnd: { filter: 'none' },
                      }}
                      exit={
                        prefersReducedMotion
                          ? { opacity: 0, transition: { duration: 0 } }
                          : {
                              opacity: 0,
                              y: type === 'income' ? -5 : 5,
                              filter: 'blur(3px)',
                              transition: {
                                duration: 0.14,
                                ease: [0.32, 0, 0.67, 0],
                              },
                            }
                      }
                      transition={
                        prefersReducedMotion
                          ? { duration: 0 }
                          : {
                              duration: 0.18,
                              ease: [0.22, 1, 0.36, 1],
                            }
                      }
                      className="col-start-1 row-start-1 text-[17px] font-semibold text-[var(--text-primary)] tracking-[-0.01em] leading-[1.2] translate-y-[0.5px] whitespace-nowrap"
                    >
                      {type === 'expense' ? '支出' : '收入'}
                    </motion.span>
                  </AnimatePresence>
                </span>
                <ChevronsUpDown
                  className="w-[17px] h-[17px] shrink-0 text-[var(--text-secondary)]"
                  strokeWidth={2.2}
                  aria-hidden="true"
                />
              </motion.button>

              {/* Right: Close Orb */}
              <motion.button
                type="button"
                tabIndex={hasModalOverlay ? -1 : 0}
                aria-label="关闭"
                onClick={handleRequestClose}
                whileTap={prefersReducedMotion ? undefined : { scale: 0.92 }}
                transition={{ type: 'spring', stiffness: 520, damping: 28 }}
                className="nota-sheet-glass-orb nota-quickadd-orb relative before:content-[''] before:absolute before:-inset-1 rounded-full text-[var(--text-primary)] flex items-center justify-center shrink-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-black/25 dark:focus-visible:ring-white/35"
              >
                <X
                  className="w-[20px] h-[20px]"
                  strokeWidth={1.9}
                  aria-hidden="true"
                />
              </motion.button>
            </div>

            {/* 2. Central Golden Whitespace Hero: Permanently Anchored Rolling Amount + 3D Wheel (0px shift) */}
            <div className="flex-1 min-h-0 overflow-hidden flex flex-col items-center justify-center relative">
              <div
                aria-hidden={isScanning}
                className={`nota-reduced-transition w-full flex flex-col items-center justify-center transition-opacity duration-200 ease-out ${
                  isScanning ? 'opacity-0 pointer-events-none' : 'opacity-100'
                }`}
              >
                {/* 2.1 iOS .numericText() Blur-Scale + FLIP Amount */}
                <RollingAmount
                  value={displayAmount}
                  expression={expressionPreview}
                  isZero={isAmountZero}
                  shakeKey={shakeCount}
                  compactEmptyFormula={compactEmptyFormula}
                />

                {/* 2.2 Permanent 3D Cylindrical Category Wheel (strictly stationary during note editing) */}
                <div className="nota-wheel-wrap w-full flex justify-center">
                  <CategoryWheelPicker
                    categories={filteredCategories}
                    selectedCategoryId={categoryId}
                    onSelectCategory={(nextId) => {
                      setCategoryId(nextId);
                    }}
                    onTapCurrent={() => {
                      if (isNoteEditing) {
                        exitNoteEditing();
                        return;
                      }
                      setCategoryPickerOpen(true);
                    }}
                    onInteractionStart={() => {
                      if (isNoteEditing) {
                        exitNoteEditing();
                      }
                    }}
                    visibleRows={wheelVisibleRows}
                    compact={isUltraCompactHeight && showCalcBar}
                    disabled={hasModalOverlay || isScanning}
                  />
                </div>
              </div>

              {/* 2.3 In-Place AI Receipt Scanning Overlay (strictly locked container height, zero layout shift) */}
              <AnimatePresence>
                {isScanning && (
                  <motion.div
                    key="nota-receipt-scanning"
                    role="status"
                    aria-live="polite"
                    initial={
                      prefersReducedMotion
                        ? { opacity: 1 }
                        : { opacity: 0, scale: 0.96 }
                    }
                    animate={{ opacity: 1, scale: 1 }}
                    exit={
                      prefersReducedMotion
                        ? { opacity: 0, transition: { duration: 0 } }
                        : { opacity: 0, scale: 0.96 }
                    }
                    transition={
                      prefersReducedMotion
                        ? { duration: 0 }
                        : { duration: 0.2, ease: [0.22, 1, 0.36, 1] }
                    }
                    className="absolute inset-0 flex flex-col items-center justify-center px-6"
                  >
                    <div className="relative w-[84px] h-[108px] rounded-[18px] overflow-hidden border border-black/[0.08] dark:border-white/[0.12] bg-[var(--bg-subtle)] shadow-[0_8px_24px_rgba(17,19,21,0.10)] dark:shadow-[0_10px_28px_rgba(0,0,0,0.45)]">
                      {scanPreviewUrl && (
                        <img
                          src={scanPreviewUrl}
                          alt="待识别账单截图"
                          className="w-full h-full object-cover"
                        />
                      )}
                      {!prefersReducedMotion && (
                        <div
                          aria-hidden="true"
                          className="nota-receipt-scanline pointer-events-none absolute inset-x-0 top-0 h-[34%]"
                        />
                      )}
                    </div>
                    <p className="mt-3.5 text-[14px] font-medium text-[var(--text-primary)] tracking-[-0.01em]">
                      正在识别账单…
                    </p>
                    <button
                      type="button"
                      onClick={cancelReceiptScan}
                      className="mt-0.5 min-w-[44px] min-h-[44px] px-4 rounded-full text-[13.5px] font-medium text-[var(--text-secondary)] active:opacity-65 transition-opacity focus:outline-none focus-visible:ring-2 focus-visible:ring-black/25 dark:focus-visible:ring-white/35"
                    >
                      取消
                    </button>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          </div>

          {/* Bottom Stationary Zone: Function Row (with direct frameless note input) + Keypad + Dual Capsules */}
          <div className="shrink-0">
            {/* 3. Function Row: 3-column balanced (日期 · 识图 · 备注) on new entry; 2-column (日期 · 备注) on edit */}
            <div
              ref={funcRowRef}
              style={
                keyboardLiftPx > 0
                  ? {
                      transform: `translate3d(0, -${keyboardLiftPx}px, 0)`,
                      transition: 'none',
                    }
                  : undefined
              }
              className={`nota-func-row relative z-20 ${
                isEditing ? 'px-6 pb-2' : 'px-5 pb-3'
              } ${
                keyboardLiftPx > 0 ? 'bg-white dark:bg-[#000000] pt-1.5' : ''
              }`}
            >
              <input
                ref={receiptInputRef}
                type="file"
                accept="image/*"
                onChange={handleReceiptFileChange}
                className="hidden"
                aria-hidden="true"
                tabIndex={-1}
              />

              <div
                className={
                  isEditing
                    ? 'flex items-center justify-between gap-3 min-h-[36px]'
                    : 'grid grid-cols-3 items-center gap-2 min-h-[36px]'
                }
              >
                {/* Left: Custom Continuous Calendar Date Picker Trigger (≥44pt hit target) */}
                <button
                  type="button"
                  tabIndex={hasModalOverlay || isScanning ? -1 : 0}
                  disabled={isScanning}
                  aria-label={`选择日期，当前为${dateDisplayLabel}`}
                  onClick={() => {
                    if (isNoteEditing) exitNoteEditing();
                    setDatePickerOpen(true);
                  }}
                  className="justify-self-start relative inline-flex items-center gap-1.5 min-h-[44px] -my-1.5 px-2 -mx-2 text-[16px] font-medium text-[var(--text-secondary)] active:opacity-70 transition-opacity disabled:opacity-45 cursor-pointer shrink-0"
                >
                  <Calendar
                    className="w-4 h-4 shrink-0"
                    strokeWidth={1.85}
                  />
                  <span className="font-num tabular-nums">{dateDisplayLabel}</span>
                </button>

                {/* Center (New Entry Only): AI Receipt Scan Trigger (≥44×44pt hit target) */}
                {!isEditing && (
                  <button
                    type="button"
                    tabIndex={
                      hasModalOverlay || isNoteEditing || isScanning ? -1 : 0
                    }
                    disabled={isScanning}
                    aria-label="识图"
                    onClick={handleScanButtonClick}
                    className={`justify-self-center inline-flex items-center justify-center gap-1.5 min-w-[44px] min-h-[44px] -my-1.5 px-3 text-[14px] font-medium text-[var(--text-secondary)] active:opacity-70 transition-opacity disabled:opacity-45 cursor-pointer rounded-full focus:outline-none focus-visible:ring-2 focus-visible:ring-black/25 dark:focus-visible:ring-white/35 ${
                      isNoteEditing ? 'hidden' : ''
                    }`}
                  >
                    <ScanLine
                      className="w-4 h-4 shrink-0"
                      strokeWidth={1.85}
                      aria-hidden="true"
                    />
                    <span>识图</span>
                  </button>
                )}

                {/* Right: Direct Frameless Inline Note Input pinned to the far right (size=1 prevents 20-char intrinsic expansion) */}
                <div
                  data-note-area="true"
                  onMouseDown={(e) => {
                    if (isScanning) return;
                    if (document.activeElement !== noteInputRef.current) {
                      e.preventDefault();
                    }
                  }}
                  onClick={() => {
                    if (isScanning) return;
                    if (document.activeElement !== noteInputRef.current) {
                      noteInputRef.current?.focus({ preventScroll: true });
                    }
                  }}
                  className={`justify-self-end inline-flex items-center justify-end gap-1.5 min-h-[44px] -my-1.5 pl-2 pr-2 -mr-2 min-w-0 shrink cursor-text ${
                    isEditing
                      ? 'max-w-[66%]'
                      : isNoteEditing
                        ? 'col-span-2 max-w-full'
                        : 'max-w-full'
                  } ${isScanning ? 'opacity-45 pointer-events-none' : ''}`}
                >
                  <AlignLeft
                    aria-hidden="true"
                    className="w-4 h-4 shrink-0 text-[var(--text-secondary)]"
                    strokeWidth={1.85}
                  />
                  <span className="inline-grid grid-cols-1 grid-rows-1 items-center min-w-[34px] max-w-full overflow-hidden">
                    <span
                      aria-hidden="true"
                      className="col-start-1 row-start-1 invisible whitespace-pre text-[16px] font-medium px-0.5 overflow-hidden text-ellipsis"
                    >
                      {note || '备注'}
                    </span>
                    <input
                      ref={noteInputRef}
                      type="text"
                      size={1}
                      tabIndex={hasModalOverlay || isScanning ? -1 : 0}
                      disabled={isScanning}
                      value={note}
                      onFocus={() => {
                        setDatePickerOpen(false);
                        setIsNoteEditing(true);
                      }}
                      onBlur={() => {
                        setIsNoteEditing(false);
                        setViewportMetrics(null);
                      }}
                      onChange={(e) => setNote(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          exitNoteEditing();
                        }
                      }}
                      placeholder="备注"
                      maxLength={40}
                      enterKeyHint="done"
                      aria-label="备注"
                      className={`col-start-1 row-start-1 w-full min-w-0 bg-transparent border-0 p-0 px-0.5 text-[16px] font-medium text-[var(--text-primary)] placeholder:text-[var(--text-secondary)] caret-[var(--text-primary)] focus:outline-none ${
                        isNoteEditing ? '' : 'truncate'
                      }`}
                    />
                  </span>

                  {/* HIG trailing clear button (shown only while focused & non-empty; 44×44pt hit target) */}
                  {isNoteEditing && note.length > 0 && (
                    <button
                      type="button"
                      aria-label="清空备注"
                      onPointerDown={(e) => e.preventDefault()}
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={(e) => {
                        e.stopPropagation();
                        setNote('');
                        noteInputRef.current?.focus({ preventScroll: true });
                      }}
                      className="relative before:content-[''] before:absolute before:-inset-3 w-5 h-5 rounded-full bg-black/10 dark:bg-white/15 text-[var(--text-secondary)] flex items-center justify-center shrink-0 active:scale-90 transition-transform"
                    >
                      <X className="w-3 h-3" strokeWidth={2.5} />
                    </button>
                  )}
                </div>
              </div>
            </div>

            {/* Stationary Keypad + Calc Bar + Footer Wrapper (keeps full locked height & fades cleanly behind translucent iOS 26 keyboard bar) */}
            <div
              ref={keypadAreaRef}
              aria-hidden={isNoteEditing || isScanning}
              className={`nota-reduced-transition transition-opacity duration-150 ${
                isSoftKeyboardOpen
                  ? 'opacity-0 pointer-events-none'
                  : isScanning
                    ? 'opacity-45 pointer-events-none'
                    : 'opacity-100'
              }`}
            >
              {/* 4.1 Collapsible Calculator Operator Strip (+ - × ÷ =) (44pt height) */}
              <div
                aria-hidden={!showCalcBar}
                className={`nota-reduced-transition grid transition-[grid-template-rows,opacity,margin] duration-200 ease-out ${
                  showCalcBar
                    ? 'grid-rows-[1fr] opacity-100 mb-1.5'
                    : 'grid-rows-[0fr] opacity-0 mb-0 pointer-events-none'
                }`}
              >
                <div className="overflow-hidden">
                  <div className="px-5 py-0.5 grid grid-cols-5 gap-2">
                    {(
                      [
                        { key: '+', label: '+', aria: '加' },
                        { key: '-', label: '−', aria: '减' },
                        { key: '×', label: '×', aria: '乘' },
                        { key: '÷', label: '÷', aria: '除' },
                      ] as const
                    ).map((op) => (
                      <button
                        key={op.key}
                        type="button"
                        tabIndex={
                          showCalcBar && !isNoteEditing && !hasModalOverlay
                            ? 0
                            : -1
                        }
                        aria-label={op.aria}
                        onClick={() => handleKeyPress(op.key)}
                        className="h-11 rounded-full bg-[var(--bg-subtle)] text-[var(--text-primary)] text-[20px] font-semibold flex items-center justify-center active:scale-95 transition-transform"
                      >
                        {op.label}
                      </button>
                    ))}
                    <button
                      type="button"
                      tabIndex={
                        showCalcBar && !isNoteEditing && !hasModalOverlay
                          ? 0
                          : -1
                      }
                      aria-label="等于"
                      onClick={() => handleKeyPress('=')}
                      className="h-11 rounded-full bg-black/[0.11] dark:bg-white/[0.18] border border-black/[0.06] dark:border-white/[0.10] text-[var(--text-primary)] text-[20px] font-bold flex items-center justify-center active:scale-95 transition-transform"
                    >
                      =
                    </button>
                  </div>
                </div>
              </div>

              {/* 4.2 Frameless Floating 3×4 Numeric Keypad with Pure Radial Halo */}
              <div className="px-4 grid grid-cols-3 gap-x-2 gap-y-0.5">
                {(['1', '2', '3', '4', '5', '6', '7', '8', '9'] as const).map(
                  (digit) => (
                    <FramelessKey
                      key={digit}
                      tabIndex={
                        isNoteEditing || hasModalOverlay ? -1 : 0
                      }
                      onClick={() => handleKeyPress(digit)}
                    >
                      {digit}
                    </FramelessKey>
                  ),
                )}

                {/* Optically balanced decimal point */}
                <FramelessKey
                  ariaLabel="小数点"
                  tabIndex={isNoteEditing || hasModalOverlay ? -1 : 0}
                  onClick={() => handleKeyPress('.')}
                >
                  <span className="text-[32px] font-normal -translate-y-[3px] leading-none">
                    .
                  </span>
                </FramelessKey>

                <FramelessKey
                  tabIndex={isNoteEditing || hasModalOverlay ? -1 : 0}
                  onClick={() => handleKeyPress('0')}
                >
                  0
                </FramelessKey>

                {/* Optically balanced backspace strokeWeight */}
                <FramelessKey
                  ariaLabel="退格（长按清空）"
                  tabIndex={isNoteEditing || hasModalOverlay ? -1 : 0}
                  onClick={() => handleKeyPress('backspace')}
                  onLongPress={handleClearAmount}
                >
                  <Delete className="w-[25px] h-[25px]" strokeWidth={2.1} />
                </FramelessKey>
              </div>

              {/* 5. Bottom 1:2 Asymmetric Dual-Capsule Action Footer */}
              <div className="nota-footer-wrap px-5 pt-2 pb-[calc(env(safe-area-inset-bottom)+16px)]">
                {isEditing ? (
                  <div className="grid grid-cols-3 gap-3">
                    {onDelete && activeEditId && (
                      <button
                        type="button"
                        tabIndex={
                          hasModalOverlay || isNoteEditing ? -1 : 0
                        }
                        aria-label="删除账单"
                        onClick={() => {
                          if (confirmDelete) {
                            onDelete(activeEditId);
                            onClose();
                          } else {
                            setConfirmDelete(true);
                          }
                        }}
                        className={`nota-footer-btn col-span-1 px-2 rounded-full inline-flex items-center justify-center gap-1.5 text-[15px] transition-all active:scale-[0.97] ${
                          confirmDelete
                            ? 'bg-[var(--danger-bg)] text-white font-bold shadow-sm'
                            : 'bg-[var(--danger-soft)] text-[var(--danger-text)] font-semibold'
                        }`}
                      >
                        {!confirmDelete && (
                          <Trash2 className="w-4 h-4 shrink-0" />
                        )}
                        <span className="truncate">
                          {confirmDelete ? '确认删除' : '删除'}
                        </span>
                      </button>
                    )}
                    <button
                      type="button"
                      tabIndex={hasModalOverlay || isNoteEditing ? -1 : 0}
                      aria-label={hasOp ? '计算结果' : '保存'}
                      onClick={() => {
                        if (hasOp) {
                          handleKeyPress('=');
                        } else {
                          handleSaveEntry(false);
                        }
                      }}
                      className={`nota-footer-btn ${
                        onDelete && activeEditId ? 'col-span-2' : 'col-span-3'
                      } rounded-full bg-[var(--accent-bg)] text-[var(--accent-text)] ${
                        hasOp ? 'text-[22px]' : 'text-[16px]'
                      } font-bold tracking-wide active:scale-[0.98] transition-transform flex items-center justify-center`}
                    >
                      {hasOp ? '=' : '保存'}
                    </button>
                  </div>
                ) : (
                  <div className="grid grid-cols-3 gap-3">
                    <button
                      type="button"
                      tabIndex={hasModalOverlay || isNoteEditing ? -1 : 0}
                      onClick={() => handleSaveEntry(true)}
                      className="nota-footer-btn col-span-1 rounded-full bg-[var(--bg-subtle)] text-[var(--text-primary)] text-[15px] font-semibold tracking-wide active:scale-[0.97] transition-transform flex items-center justify-center"
                    >
                      再记
                    </button>
                    <button
                      type="button"
                      tabIndex={hasModalOverlay || isNoteEditing ? -1 : 0}
                      aria-label={hasOp ? '计算结果' : '完成'}
                      onClick={() => {
                        if (hasOp) {
                          handleKeyPress('=');
                        } else {
                          handleSaveEntry(false);
                        }
                      }}
                      className={`nota-footer-btn col-span-2 rounded-full bg-[var(--accent-bg)] text-[var(--accent-text)] ${
                        hasOp ? 'text-[22px]' : 'text-[16px]'
                      } font-bold tracking-wide active:scale-[0.98] transition-transform flex items-center justify-center`}
                    >
                      {hasOp ? '=' : '完成'}
                    </button>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>

        {/* Custom Half-Screen Continuous Calendar Date Picker Sheet */}
        <DatePickerSheet
          open={datePickerOpen}
          value={date}
          today={referenceToday}
          onCancel={() => setDatePickerOpen(false)}
          onConfirm={(nextDate) => {
            setDate(nextDate);
            setDatePickerOpen(false);
          }}
        />

        {/* In-Sheet Lightweight Full Category Picker Overlay (24+8 Emoji Grid + Manage Entry) */}
        <div
          aria-hidden={!categoryPickerOpen}
          className={`absolute inset-0 z-30 flex flex-col bg-white dark:bg-[#000000] rounded-t-[36px] transition-all duration-200 ease-out ${
            categoryPickerOpen
              ? 'opacity-100 translate-y-0 pointer-events-auto'
              : 'opacity-0 translate-y-4 pointer-events-none'
          }`}
        >
          {/* Overlay Header (spatially aligned 3-slot Liquid Glass bar + swipe-down to dismiss) */}
          <div
            onPointerDown={handleOverlayHeaderPointerDown}
            onPointerUp={(e) => handleOverlayHeaderPointerUp(e, false)}
            onPointerCancel={(e) => handleOverlayHeaderPointerUp(e, true)}
            style={{ touchAction: 'none' }}
            className="shrink-0 flex flex-col border-b border-[var(--border-hairline)] select-none"
          >
            <div className="pt-2.5 pb-0.5 flex justify-center">
              <div
                aria-hidden="true"
                className="w-9 h-1 rounded-full bg-black/15 dark:bg-white/20"
              />
            </div>
            <div className="flex items-center justify-between gap-2.5 px-4 pt-1 pb-3">
              {onOpenCategoryManager ? (
                <motion.button
                  type="button"
                  tabIndex={categoryPickerOpen ? 0 : -1}
                  aria-label="管理分类"
                  onClick={() => {
                    onOpenCategoryManager(type);
                  }}
                  whileTap={prefersReducedMotion ? undefined : { scale: 0.92 }}
                  transition={{ type: 'spring', stiffness: 520, damping: 28 }}
                  className="nota-sheet-glass-orb nota-quickadd-orb relative before:content-[''] before:absolute before:-inset-1 rounded-full text-[var(--text-primary)] flex items-center justify-center shrink-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-black/25 dark:focus-visible:ring-white/35"
                >
                  <Settings
                    className="w-[20px] h-[20px]"
                    strokeWidth={1.85}
                    aria-hidden="true"
                  />
                </motion.button>
              ) : (
                <div
                  className="nota-quickadd-orb shrink-0"
                  aria-hidden="true"
                />
              )}

              <h3 className="text-[17px] font-semibold text-[var(--text-primary)] tracking-[-0.01em] leading-none truncate">
                {type === 'expense' ? '选择支出分类' : '选择收入分类'}
              </h3>

              <motion.button
                type="button"
                tabIndex={categoryPickerOpen ? 0 : -1}
                aria-label="收起分类列表"
                onClick={() => setCategoryPickerOpen(false)}
                whileTap={prefersReducedMotion ? undefined : { scale: 0.92 }}
                transition={{ type: 'spring', stiffness: 520, damping: 28 }}
                className="nota-sheet-glass-orb nota-quickadd-orb relative before:content-[''] before:absolute before:-inset-1 rounded-full text-[var(--text-primary)] flex items-center justify-center shrink-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-black/25 dark:focus-visible:ring-white/35"
              >
                <X
                  className="w-[20px] h-[20px]"
                  strokeWidth={1.9}
                  aria-hidden="true"
                />
              </motion.button>
            </div>
          </div>

          {/* 4-Column Native Emoji Category Grid */}
          <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain no-scrollbar px-5 pt-4 pb-[calc(env(safe-area-inset-bottom)+24px)]">
            <div className="grid grid-cols-4 gap-x-3 gap-y-4">
              {filteredCategories.map((cat) => {
                const selected = cat.id === categoryId;
                return (
                  <button
                    key={cat.id}
                    type="button"
                    tabIndex={categoryPickerOpen ? 0 : -1}
                    aria-pressed={selected}
                    onClick={() => {
                      setCategoryId(cat.id);
                      setCategoryPickerOpen(false);
                    }}
                    className="flex flex-col items-center justify-start min-w-0 active:scale-95 transition-transform"
                  >
                    <div
                      className={`w-[60px] h-[60px] rounded-[18px] squircle flex items-center justify-center transition-colors duration-150 ${
                        selected
                          ? 'bg-[var(--accent-bg)]'
                          : 'bg-[var(--bg-subtle)]'
                      }`}
                    >
                      <CategoryIcon name={cat.icon} className="text-[28px]" />
                    </div>
                    <span
                      className={`mt-1.5 text-[12px] leading-tight truncate max-w-full transition-colors duration-150 ${
                        selected
                          ? 'text-[var(--text-primary)] font-bold'
                          : 'text-[var(--text-secondary)] font-medium'
                      }`}
                    >
                      {cat.name}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
