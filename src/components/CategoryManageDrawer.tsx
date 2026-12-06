import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import { ChevronLeft, Pencil, Plus, Trash2, X } from 'lucide-react';
import type { Category, Transaction, TransactionType } from '../types/ledger';
import {
  CURATED_EMOJIS,
  CategoryIcon,
  DEFAULT_FALLBACK_EMOJI,
  extractLatestEmoji,
  resolveCategoryEmoji,
} from '../utils/icons';

const SHEET_SPRING = 'cubic-bezier(0.22, 1, 0.36, 1)';
const SHEET_TRANSITION_MS = 380;
const FALLBACK_SHEET_HEIGHT = 560;
const DISMISS_HEIGHT_RATIO = 0.5;
const FLICK_MIN_DISTANCE_PX = 36;
const FLICK_VELOCITY_PX_PER_MS = 0.55;
const UPWARD_DAMPING = 0.18;

const LONG_PRESS_MS = 350;
const LONG_PRESS_MOVE_LIMIT_PX = 8;
const ROW_GAP_PX = 8;
const EDGE_AUTO_SCROLL_ZONE_PX = 56;
const EDGE_AUTO_SCROLL_MAX_SPEED = 9;
const SETTLE_TRANSITION_MS = 180;

export interface CategoryManageDrawerProps {
  open: boolean;
  initialType?: TransactionType;
  categories: Category[];
  transactions?: Transaction[];
  onClose: () => void;
  onAddCategory: (name: string, type: TransactionType, icon: string) => void;
  onUpdateCategory: (id: string, name: string, icon: string) => void;
  onDeleteCategory: (id: string) => void;
  onReorderCategories: (type: TransactionType, orderedIds: string[]) => void;
}

interface RowMetric {
  id: string;
  top: number;
  height: number;
  centerY: number;
}

interface ReorderUiState {
  phase: 'dragging' | 'settling';
  draggedId: string;
  startIndex: number;
  targetIndex: number;
  deltaY: number;
  stepHeight: number;
}

type EditorMode =
  | null
  | { kind: 'add'; type: TransactionType }
  | { kind: 'edit'; category: Category };

function computeTargetIndex(
  draggedCenterY: number,
  startIndex: number,
  metrics: RowMetric[],
): number {
  let target = startIndex;
  if (draggedCenterY > metrics[startIndex].centerY) {
    for (let i = startIndex + 1; i < metrics.length; i++) {
      if (draggedCenterY > metrics[i].centerY) {
        target = i;
      } else {
        break;
      }
    }
  } else if (draggedCenterY < metrics[startIndex].centerY) {
    for (let i = startIndex - 1; i >= 0; i--) {
      if (draggedCenterY < metrics[i].centerY) {
        target = i;
      } else {
        break;
      }
    }
  }
  return target;
}

function buildReorderedIds(
  ids: string[],
  fromIndex: number,
  toIndex: number,
): string[] {
  if (
    fromIndex === toIndex ||
    fromIndex < 0 ||
    toIndex < 0 ||
    fromIndex >= ids.length ||
    toIndex >= ids.length
  ) {
    return ids;
  }
  const next = [...ids];
  const [moved] = next.splice(fromIndex, 1);
  next.splice(toIndex, 0, moved);
  return next;
}

export function CategoryManageDrawer({
  open,
  initialType = 'expense',
  categories,
  transactions = [],
  onClose,
  onAddCategory,
  onUpdateCategory,
  onDeleteCategory,
  onReorderCategories,
}: CategoryManageDrawerProps) {
  // Sheet open/close animation
  const [rendered, setRendered] = useState(open);
  const [entered, setEntered] = useState(false);

  // Active tab & form states
  const [activeType, setActiveType] = useState<TransactionType>(initialType);
  const [editor, setEditor] = useState<EditorMode>(null);
  const [formName, setFormName] = useState('');
  const [formIcon, setFormIcon] = useState<string>('🍴');
  const [emojiInput, setEmojiInput] = useState('');
  const fallbackIconRef = useRef<string>('🍴');
  const isEmojiComposingRef = useRef(false);
  const [formError, setFormError] = useState('');
  const [pendingDeleteId, setPendingDeleteId] = useState<string | null>(null);
  const [drawerToast, setDrawerToast] = useState<string | null>(null);
  const drawerToastTimerRef = useRef<number | null>(null);

  // Header pull-down dismiss drag state
  const sheetRef = useRef<HTMLDivElement | null>(null);
  const [sheetDragY, setSheetDragY] = useState(0);
  const [isSheetDragging, setIsSheetDragging] = useState(false);
  const sheetDragRef = useRef<{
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

  // List scroll & item refs for long-press drag reorder
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const itemRefs = useRef<Map<string, HTMLDivElement>>(new Map());
  const [reorderUi, setReorderUi] = useState<ReorderUiState | null>(null);

  const reorderRef = useRef<{
    phase: 'idle' | 'pending' | 'dragging' | 'settling';
    pointerId: number | null;
    catId: string | null;
    startIndex: number;
    targetIndex: number;
    startClientX: number;
    startClientY: number;
    lastClientY: number;
    dragStartContentY: number;
    minDeltaY: number;
    maxDeltaY: number;
    stepHeight: number;
    metrics: RowMetric[];
    orderedIds: string[];
    type: TransactionType;
    holdTimer: number | null;
    settleTimer: number | null;
    autoScrollRaf: number | null;
  }>({
    phase: 'idle',
    pointerId: null,
    catId: null,
    startIndex: -1,
    targetIndex: -1,
    startClientX: 0,
    startClientY: 0,
    lastClientY: 0,
    dragStartContentY: 0,
    minDeltaY: 0,
    maxDeltaY: 0,
    stepHeight: 56,
    metrics: [],
    orderedIds: [],
    type: 'expense',
    holdTimer: null,
    settleTimer: null,
    autoScrollRaf: null,
  });

  const filteredCategories = useMemo(
    () => categories.filter((c) => c.type === activeType),
    [categories, activeType],
  );

  const filteredRef = useRef<Category[]>(filteredCategories);
  filteredRef.current = filteredCategories;

  const onReorderRef = useRef(onReorderCategories);
  onReorderRef.current = onReorderCategories;

  // Map categoryId -> historical transaction count for gentle delete notice
  const categoryUsageMap = useMemo(() => {
    const counts = new Map<string, number>();
    for (const tx of transactions) {
      counts.set(tx.categoryId, (counts.get(tx.categoryId) ?? 0) + 1);
    }
    return counts;
  }, [transactions]);

  const stopAutoScroll = useCallback(() => {
    const r = reorderRef.current;
    if (r.autoScrollRaf !== null) {
      window.cancelAnimationFrame(r.autoScrollRaf);
      r.autoScrollRaf = null;
    }
  }, []);

  const clearReorderTimers = useCallback(() => {
    const r = reorderRef.current;
    if (r.holdTimer !== null) {
      window.clearTimeout(r.holdTimer);
      r.holdTimer = null;
    }
    if (r.settleTimer !== null) {
      window.clearTimeout(r.settleTimer);
      r.settleTimer = null;
    }
    stopAutoScroll();
  }, [stopAutoScroll]);

  const resetReorderImmediate = useCallback(() => {
    clearReorderTimers();
    const r = reorderRef.current;
    r.phase = 'idle';
    r.pointerId = null;
    r.catId = null;
    r.startIndex = -1;
    r.targetIndex = -1;
    r.metrics = [];
    r.orderedIds = [];
    setReorderUi(null);
  }, [clearReorderTimers]);

  const clearDrawerToast = useCallback(() => {
    if (drawerToastTimerRef.current !== null) {
      window.clearTimeout(drawerToastTimerRef.current);
      drawerToastTimerRef.current = null;
    }
    setDrawerToast(null);
  }, []);

  const showDrawerToast = useCallback((message: string) => {
    setDrawerToast(message);
    if (drawerToastTimerRef.current !== null) {
      window.clearTimeout(drawerToastTimerRef.current);
    }
    drawerToastTimerRef.current = window.setTimeout(() => {
      drawerToastTimerRef.current = null;
      setDrawerToast(null);
    }, 2400);
  }, []);

  // Mount/unmount animation lifecycle & sync initialType when opening
  useEffect(() => {
    if (open) {
      setRendered(true);
      setActiveType(initialType);
      setEditor(null);
      setFormError('');
      setPendingDeleteId(null);
      clearDrawerToast();
      setSheetDragY(0);
      setIsSheetDragging(false);
      resetReorderImmediate();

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
    setIsSheetDragging(false);
    setPendingDeleteId(null);
    clearDrawerToast();
    resetReorderImmediate();
    const timer = window.setTimeout(() => {
      setRendered(false);
      setSheetDragY(0);
    }, SHEET_TRANSITION_MS + 20);
    return () => window.clearTimeout(timer);
  }, [open, initialType, resetReorderImmediate, clearDrawerToast]);

  // Cleanup timers on unmount
  useEffect(() => {
    return () => {
      clearReorderTimers();
      if (drawerToastTimerRef.current !== null) {
        window.clearTimeout(drawerToastTimerRef.current);
      }
    };
  }, [clearReorderTimers]);

  // Update dragged capsule deltaY & live targetIndex from current clientY + scrollTop
  const updateDragPosition = useCallback((clientY: number) => {
    const r = reorderRef.current;
    if (r.phase !== 'dragging' || !r.catId || r.metrics.length === 0) return;

    const scrollEl = scrollContainerRef.current;
    if (!scrollEl) return;

    r.lastClientY = clientY;
    const containerRect = scrollEl.getBoundingClientRect();
    const currentContentY = clientY - containerRect.top + scrollEl.scrollTop;
    const rawDelta = currentContentY - r.dragStartContentY;
    const clampedDelta = Math.max(
      r.minDeltaY,
      Math.min(r.maxDeltaY, rawDelta),
    );

    const draggedCenterY = r.metrics[r.startIndex].centerY + clampedDelta;
    const nextTarget = computeTargetIndex(
      draggedCenterY,
      r.startIndex,
      r.metrics,
    );

    r.targetIndex = nextTarget;
    setReorderUi({
      phase: 'dragging',
      draggedId: r.catId,
      startIndex: r.startIndex,
      targetIndex: nextTarget,
      deltaY: clampedDelta,
      stepHeight: r.stepHeight,
    });
  }, []);

  // Auto-scroll loop near top/bottom edges while dragging
  const startAutoScrollLoop = useCallback(() => {
    stopAutoScroll();
    const tick = () => {
      const r = reorderRef.current;
      if (r.phase !== 'dragging') {
        r.autoScrollRaf = null;
        return;
      }

      const scrollEl = scrollContainerRef.current;
      if (scrollEl) {
        const rect = scrollEl.getBoundingClientRect();
        const distTop = r.lastClientY - rect.top;
        const distBottom = rect.bottom - r.lastClientY;

        let speed = 0;
        if (distTop < EDGE_AUTO_SCROLL_ZONE_PX && scrollEl.scrollTop > 0) {
          const ratio = Math.max(
            0,
            Math.min(1, 1 - distTop / EDGE_AUTO_SCROLL_ZONE_PX),
          );
          speed = -Math.max(1.5, ratio * EDGE_AUTO_SCROLL_MAX_SPEED);
        } else if (distBottom < EDGE_AUTO_SCROLL_ZONE_PX) {
          const maxScroll = scrollEl.scrollHeight - scrollEl.clientHeight;
          if (scrollEl.scrollTop < maxScroll) {
            const ratio = Math.max(
              0,
              Math.min(1, 1 - distBottom / EDGE_AUTO_SCROLL_ZONE_PX),
            );
            speed = Math.max(1.5, ratio * EDGE_AUTO_SCROLL_MAX_SPEED);
          }
        }

        if (speed !== 0) {
          const prevScroll = scrollEl.scrollTop;
          scrollEl.scrollTop += speed;
          if (scrollEl.scrollTop !== prevScroll) {
            updateDragPosition(r.lastClientY);
          }
        }
      }

      r.autoScrollRaf = window.requestAnimationFrame(tick);
    };

    reorderRef.current.autoScrollRaf = window.requestAnimationFrame(tick);
  }, [stopAutoScroll, updateDragPosition]);

  const finishReorderDrag = useCallback(
    (cancelled: boolean) => {
      const r = reorderRef.current;
      if (r.phase === 'pending') {
        resetReorderImmediate();
        return;
      }
      if (r.phase !== 'dragging' || !r.catId) return;

      stopAutoScroll();
      const finalTarget = cancelled ? r.startIndex : r.targetIndex;
      const settleDeltaY =
        r.metrics[finalTarget] && r.metrics[r.startIndex]
          ? r.metrics[finalTarget].top - r.metrics[r.startIndex].top
          : 0;
      const commitIds =
        finalTarget !== r.startIndex
          ? buildReorderedIds(r.orderedIds, r.startIndex, finalTarget)
          : null;
      const commitType = r.type;
      const draggedId = r.catId;
      const startIndex = r.startIndex;
      const stepHeight = r.stepHeight;

      r.phase = 'settling';
      r.pointerId = null;

      setReorderUi({
        phase: 'settling',
        draggedId,
        startIndex,
        targetIndex: finalTarget,
        deltaY: settleDeltaY,
        stepHeight,
      });

      r.settleTimer = window.setTimeout(() => {
        r.settleTimer = null;
        r.phase = 'idle';
        r.catId = null;
        r.startIndex = -1;
        r.targetIndex = -1;
        r.metrics = [];
        r.orderedIds = [];
        if (commitIds) {
          onReorderRef.current(commitType, commitIds);
        }
        setReorderUi(null);
      }, SETTLE_TRANSITION_MS);
    },
    [resetReorderImmediate, stopAutoScroll],
  );

  // Global pointer & non-passive touchmove listeners for reliable iOS Safari drag reorder
  useEffect(() => {
    if (!rendered) return;

    const handleWindowPointerMove = (e: PointerEvent) => {
      const r = reorderRef.current;
      if (r.pointerId !== e.pointerId) return;

      if (r.phase === 'pending') {
        const dx = Math.abs(e.clientX - r.startClientX);
        const dy = Math.abs(e.clientY - r.startClientY);
        if (
          dx >= LONG_PRESS_MOVE_LIMIT_PX ||
          dy >= LONG_PRESS_MOVE_LIMIT_PX ||
          Math.hypot(dx, dy) >= LONG_PRESS_MOVE_LIMIT_PX
        ) {
          // User started scrolling before 350ms -> cancel long press immediately
          resetReorderImmediate();
          return;
        }
        r.lastClientY = e.clientY;
        return;
      }

      if (r.phase === 'dragging') {
        updateDragPosition(e.clientY);
      }
    };

    const handleWindowPointerUp = (e: PointerEvent) => {
      const r = reorderRef.current;
      if (r.pointerId !== e.pointerId) return;
      finishReorderDrag(false);
    };

    const handleWindowPointerCancel = (e: PointerEvent) => {
      const r = reorderRef.current;
      if (r.pointerId !== e.pointerId) return;
      if (r.phase === 'pending') {
        resetReorderImmediate();
      } else if (r.phase === 'dragging') {
        finishReorderDrag(true);
      }
    };

    // Crucial for iOS Safari: non-passive touchmove blocks native scroll ONLY once long-press drag is active
    const handleTouchMove = (e: TouchEvent) => {
      const r = reorderRef.current;
      if (r.phase === 'dragging') {
        if (e.cancelable) {
          e.preventDefault();
        }
        const touch = e.touches[0];
        if (touch) {
          updateDragPosition(touch.clientY);
        }
      }
    };

    const handleTouchEnd = () => {
      const r = reorderRef.current;
      if (r.phase === 'dragging') {
        finishReorderDrag(false);
      } else if (r.phase === 'pending') {
        resetReorderImmediate();
      }
    };

    window.addEventListener('pointermove', handleWindowPointerMove);
    window.addEventListener('pointerup', handleWindowPointerUp);
    window.addEventListener('pointercancel', handleWindowPointerCancel);
    window.addEventListener('touchmove', handleTouchMove, { passive: false });
    window.addEventListener('touchend', handleTouchEnd);
    window.addEventListener('touchcancel', handleTouchEnd);

    return () => {
      window.removeEventListener('pointermove', handleWindowPointerMove);
      window.removeEventListener('pointerup', handleWindowPointerUp);
      window.removeEventListener('pointercancel', handleWindowPointerCancel);
      window.removeEventListener('touchmove', handleTouchMove);
      window.removeEventListener('touchend', handleTouchEnd);
      window.removeEventListener('touchcancel', handleTouchEnd);
    };
  }, [rendered, resetReorderImmediate, updateDragPosition, finishReorderDrag]);

  const handleRowPointerDown = useCallback(
    (
      e: ReactPointerEvent<HTMLDivElement>,
      cat: Category,
      index: number,
    ) => {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      if (filteredRef.current.length <= 1) return;

      const target = e.target as HTMLElement | null;
      if (target?.closest('[data-cat-action="true"], button, input')) {
        return;
      }

      setPendingDeleteId(null);

      // If previous settle animation is finishing, flush immediately
      if (reorderRef.current.phase === 'settling') {
        return;
      }

      resetReorderImmediate();

      const pointerId = e.pointerId;
      const startClientX = e.clientX;
      const startClientY = e.clientY;

      const r = reorderRef.current;
      r.phase = 'pending';
      r.pointerId = pointerId;
      r.catId = cat.id;
      r.startIndex = index;
      r.targetIndex = index;
      r.startClientX = startClientX;
      r.startClientY = startClientY;
      r.lastClientY = startClientY;
      r.type = activeType;

      r.holdTimer = window.setTimeout(() => {
        if (r.phase !== 'pending' || r.pointerId !== pointerId) return;
        r.holdTimer = null;

        const scrollEl = scrollContainerRef.current;
        const currentList = filteredRef.current;
        if (!scrollEl || currentList.length <= 1) {
          resetReorderImmediate();
          return;
        }

        const metrics: RowMetric[] = [];
        for (const item of currentList) {
          const el = itemRefs.current.get(item.id);
          if (!el) {
            resetReorderImmediate();
            return;
          }
          metrics.push({
            id: item.id,
            top: el.offsetTop,
            height: el.offsetHeight,
            centerY: el.offsetTop + el.offsetHeight / 2,
          });
        }

        const actualStartIndex = metrics.findIndex((m) => m.id === cat.id);
        if (actualStartIndex < 0) {
          resetReorderImmediate();
          return;
        }

        const stepHeight =
          metrics.length > 1
            ? Math.max(
                metrics[actualStartIndex].height + ROW_GAP_PX,
                metrics[1].top - metrics[0].top,
              )
            : metrics[0].height + ROW_GAP_PX;

        const containerRect = scrollEl.getBoundingClientRect();
        r.phase = 'dragging';
        r.startIndex = actualStartIndex;
        r.targetIndex = actualStartIndex;
        r.metrics = metrics;
        r.orderedIds = currentList.map((c) => c.id);
        r.stepHeight = stepHeight;
        r.dragStartContentY =
          r.lastClientY - containerRect.top + scrollEl.scrollTop;
        r.minDeltaY = metrics[0].top - metrics[actualStartIndex].top - 14;
        r.maxDeltaY =
          metrics[metrics.length - 1].top - metrics[actualStartIndex].top + 14;

        if (
          typeof navigator !== 'undefined' &&
          typeof navigator.vibrate === 'function'
        ) {
          navigator.vibrate(12);
        }

        setReorderUi({
          phase: 'dragging',
          draggedId: cat.id,
          startIndex: actualStartIndex,
          targetIndex: actualStartIndex,
          deltaY: 0,
          stepHeight,
        });

        startAutoScrollLoop();
      }, LONG_PRESS_MS);
    },
    [activeType, resetReorderImmediate, startAutoScrollLoop],
  );

  // Header drag-to-dismiss handlers (only bound to top handle & header bar)
  const handleSheetDragDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    if (reorderRef.current.phase !== 'idle') return;
    const target = e.target as HTMLElement | null;
    if (target && target.closest('button, input, label, a, textarea, select')) {
      return;
    }

    e.currentTarget.setPointerCapture(e.pointerId);
    const sheetHeight =
      sheetRef.current?.offsetHeight || FALLBACK_SHEET_HEIGHT;
    const now = performance.now();
    sheetDragRef.current = {
      pointerId: e.pointerId,
      startY: e.clientY,
      lastY: e.clientY,
      lastTime: now,
      velocityY: 0,
      sheetHeight,
      active: true,
    };
    setIsSheetDragging(true);
  };

  const handleSheetDragMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const state = sheetDragRef.current;
    if (!state.active || state.pointerId !== e.pointerId) return;

    const now = performance.now();
    const dt = Math.max(1, now - state.lastTime);
    const instVelocity = (e.clientY - state.lastY) / dt;
    state.velocityY = state.velocityY * 0.35 + instVelocity * 0.65;
    state.lastY = e.clientY;
    state.lastTime = now;

    const dy = e.clientY - state.startY;
    if (dy >= 0) {
      setSheetDragY(dy);
    } else {
      setSheetDragY(dy * UPWARD_DAMPING);
    }
  };

  const finishSheetDrag = (
    e: ReactPointerEvent<HTMLDivElement>,
    cancelled: boolean,
  ) => {
    const state = sheetDragRef.current;
    if (!state.active || state.pointerId !== e.pointerId) return;

    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    state.active = false;
    state.pointerId = null;

    const sheetHeight =
      sheetRef.current?.offsetHeight ||
      state.sheetHeight ||
      FALLBACK_SHEET_HEIGHT;
    const dragOffset = e.clientY - state.startY;
    const isPastThreshold = dragOffset > sheetHeight * DISMISS_HEIGHT_RATIO;
    const isQuickFlick =
      dragOffset > FLICK_MIN_DISTANCE_PX &&
      state.velocityY > FLICK_VELOCITY_PX_PER_MS;
    const shouldDismiss = !cancelled && (isPastThreshold || isQuickFlick);

    setIsSheetDragging(false);
    if (shouldDismiss) {
      onClose();
    } else {
      setSheetDragY(0);
    }
  };

  const openAddForm = () => {
    resetReorderImmediate();
    setPendingDeleteId(null);
    const defaultEmoji = activeType === 'expense' ? '🍴' : '💼';
    setFormName('');
    setFormIcon(defaultEmoji);
    fallbackIconRef.current = defaultEmoji;
    setEmojiInput('');
    isEmojiComposingRef.current = false;
    setFormError('');
    setEditor({ kind: 'add', type: activeType });
  };

  const openEditForm = (cat: Category) => {
    resetReorderImmediate();
    setPendingDeleteId(null);
    const resolvedEmoji = resolveCategoryEmoji(cat.icon);
    setFormName(cat.name);
    setFormIcon(resolvedEmoji);
    fallbackIconRef.current = resolvedEmoji;
    setEmojiInput('');
    isEmojiComposingRef.current = false;
    setFormError('');
    setEditor({ kind: 'edit', category: cat });
  };

  const applyCustomEmojiInput = (raw: string) => {
    if (raw === '') {
      setEmojiInput('');
      setFormIcon(
        resolveCategoryEmoji(fallbackIconRef.current || DEFAULT_FALLBACK_EMOJI),
      );
      return;
    }

    const extracted = extractLatestEmoji(raw);
    if (extracted) {
      setFormIcon((prev) => {
        if (prev && prev !== extracted) {
          fallbackIconRef.current = prev;
        }
        return extracted;
      });
      setEmojiInput(extracted);
    } else {
      setEmojiInput('');
    }
  };

  const handleSubmitForm = (e: FormEvent) => {
    e.preventDefault();
    const trimmed = formName.trim();
    if (!trimmed) {
      setFormError('请输入分类名称');
      return;
    }

    const safeIcon = resolveCategoryEmoji(formIcon);
    if (editor?.kind === 'add') {
      onAddCategory(trimmed, editor.type, safeIcon);
    } else if (editor?.kind === 'edit') {
      onUpdateCategory(editor.category.id, trimmed, safeIcon);
    }
    setEditor(null);
    setFormError('');
  };

  const handleDeleteButtonClick = (cat: Category) => {
    resetReorderImmediate();
    if (filteredCategories.length <= 1) {
      setPendingDeleteId(null);
      showDrawerToast('至少保留 1 个分类');
      return;
    }

    if (pendingDeleteId === cat.id) {
      const usageCount = categoryUsageMap.get(cat.id) ?? 0;
      onDeleteCategory(cat.id);
      setPendingDeleteId(null);
      if (usageCount > 0) {
        showDrawerToast(`已删除「${cat.name}」，历史账单保留为未分类`);
      }
      return;
    }

    setPendingDeleteId(cat.id);
  };

  if (!rendered) return null;

  const backdropBaseOpacity = entered ? 1 : 0;
  const dragOpacityFactor =
    sheetDragY > 0
      ? Math.max(0, 1 - sheetDragY / sheetDragRef.current.sheetHeight)
      : 1;
  const backdropOpacity = backdropBaseOpacity * dragOpacityFactor;

  const sheetTransform = entered
    ? `translate3d(0, ${sheetDragY}px, 0)`
    : 'translate3d(0, 100%, 0)';

  const isReorderingActive = reorderUi?.phase === 'dragging';

  return (
    <div
      className="fixed inset-0 z-[70] flex items-end justify-center"
      onClick={(e) => {
        e.stopPropagation();
        onClose();
      }}
    >
      {/* Dimmed Backdrop */}
      <div
        aria-hidden="true"
        className="absolute inset-0 bg-black/45 dark:bg-black/65 backdrop-blur-[2px]"
        style={{
          opacity: backdropOpacity,
          transition: isSheetDragging
            ? 'none'
            : `opacity ${SHEET_TRANSITION_MS}ms ${SHEET_SPRING}`,
        }}
      />

      {/* Solid Surface Category Management Sheet */}
      <div
        ref={sheetRef}
        role="dialog"
        aria-modal="true"
        aria-label="分类管理"
        onClick={(e) => {
          e.stopPropagation();
          if (pendingDeleteId !== null) {
            setPendingDeleteId(null);
          }
        }}
        className="relative w-full max-w-[480px] h-[82vh] max-h-[82vh] flex flex-col bg-[var(--bg-surface)] rounded-t-[32px] border-t border-[var(--border-hairline)] shadow-[0_-12px_36px_rgba(17,19,21,0.12)] dark:shadow-[0_-20px_50px_rgba(0,0,0,0.65)] text-[var(--text-primary)] will-change-transform"
        style={{
          transform: sheetTransform,
          transition: isSheetDragging
            ? 'none'
            : `transform ${SHEET_TRANSITION_MS}ms ${SHEET_SPRING}`,
        }}
      >
        {/* Lightweight Auto-dismissing Toast Pill above sheet */}
        <div
          aria-live="polite"
          className={`pointer-events-none absolute left-1/2 -translate-x-1/2 -top-11 z-30 transition-all duration-200 ease-out ${
            drawerToast
              ? 'opacity-100 translate-y-0 scale-100'
              : 'opacity-0 translate-y-2 scale-95'
          }`}
        >
          {drawerToast && (
            <div className="px-4 py-1.5 rounded-full bg-[var(--accent-bg)] text-[var(--accent-text)] text-[12px] font-semibold shadow-[0_8px_24px_rgba(0,0,0,0.22)] whitespace-nowrap">
              {drawerToast}
            </div>
          )}
        </div>
        {/* Top Draggable Dismiss Zone: Handle Bar + Drawer Header */}
        <div
          onPointerDown={handleSheetDragDown}
          onPointerMove={handleSheetDragMove}
          onPointerUp={(e) => finishSheetDrag(e, false)}
          onPointerCancel={(e) => finishSheetDrag(e, true)}
          style={{ touchAction: 'none' }}
          className="shrink-0 cursor-grab active:cursor-grabbing select-none px-4 pt-2.5 pb-2.5"
        >
          {/* Centered Rounded Drag Handle Bar */}
          <div className="pb-2.5 flex justify-center">
            <div
              aria-hidden="true"
              className="w-9 h-1 rounded-full bg-black/15 dark:bg-white/20"
            />
          </div>

          {editor ? (
            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                aria-label="返回分类列表"
                onClick={() => {
                  setEditor(null);
                  setFormError('');
                }}
                className="relative before:content-[''] before:absolute before:-inset-1 w-9 h-9 rounded-full bg-[var(--bg-subtle)] flex items-center justify-center text-[var(--text-primary)] active:scale-95 transition-transform"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>

              <h3 className="text-[15px] font-bold text-[var(--text-primary)] tracking-tight">
                {editor.kind === 'add'
                  ? `新增${editor.type === 'expense' ? '支出' : '收入'}分类`
                  : '编辑分类'}
              </h3>

              <button
                type="button"
                aria-label="关闭分类管理"
                onClick={onClose}
                className="relative before:content-[''] before:absolute before:-inset-1 w-9 h-9 rounded-full bg-[var(--bg-subtle)] flex items-center justify-center text-[var(--text-primary)] active:scale-95 transition-transform"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          ) : (
            <div className="flex items-center justify-between gap-2">
              <div className="w-9" aria-hidden="true" />

              {/* Monochrome Segmented Toggle */}
              <div
                role="tablist"
                aria-label="收支分类切换"
                className="inline-flex items-center bg-[var(--bg-subtle)] rounded-full p-[3px]"
              >
                {(['expense', 'income'] as const).map((tab) => {
                  const active = activeType === tab;
                  return (
                    <button
                      key={tab}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      onClick={() => {
                        if (tab === activeType) return;
                        resetReorderImmediate();
                        setPendingDeleteId(null);
                        setActiveType(tab);
                      }}
                      className={`px-4 py-1.5 rounded-full text-[13px] leading-none transition-all duration-200 ${
                        active
                          ? 'bg-[var(--accent-bg)] text-[var(--accent-text)] font-semibold shadow-sm'
                          : 'text-[var(--text-secondary)] font-medium'
                      }`}
                    >
                      {tab === 'expense' ? '支出' : '收入'}
                    </button>
                  );
                })}
              </div>

              <button
                type="button"
                aria-label="关闭分类管理"
                onClick={onClose}
                className="relative before:content-[''] before:absolute before:-inset-1 w-9 h-9 rounded-full bg-[var(--bg-subtle)] flex items-center justify-center text-[var(--text-primary)] active:scale-95 transition-transform"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          )}
        </div>

        {/* Main Drawer Body */}
        {editor ? (
          <form
            onSubmit={handleSubmitForm}
            className="flex-1 min-h-0 flex flex-col"
          >
            <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain no-scrollbar px-4 pt-1 pb-4 space-y-4">
              {/* Category Name Input */}
              <div className="space-y-1.5">
                <div className="text-[12px] font-medium text-[var(--text-secondary)] px-1">
                  分类名称
                </div>
                <input
                  type="text"
                  value={formName}
                  onChange={(e) => {
                    setFormName(e.target.value);
                    if (formError) setFormError('');
                  }}
                  placeholder={`输入${
                    (editor.kind === 'add'
                      ? editor.type
                      : editor.category.type) === 'expense'
                      ? '支出'
                      : '收入'
                  }分类名称`}
                  maxLength={12}
                  autoFocus
                  className="w-full h-11 px-4 rounded-full bg-[var(--bg-subtle)] text-[14px] text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)] focus:outline-none focus:ring-2 focus:ring-black/15 dark:focus:ring-white/25"
                />
                {formError && (
                  <p className="text-[12px] text-[var(--danger-text)] px-1">{formError}</p>
                )}
              </div>

              {/* Dual Emoji Picker: Custom Preview + Native Keyboard Input + Curated Grid */}
              <div className="space-y-3">
                <div className="text-[12px] font-medium text-[var(--text-secondary)] px-1">
                  选择图标
                </div>

                {/* Top Custom Preview Tile + System Emoji Keyboard Input */}
                <div className="flex items-center gap-3">
                  <div
                    aria-label={`当前选中图标 ${resolveCategoryEmoji(formIcon)}`}
                    className="w-14 h-14 rounded-[16px] squircle bg-[var(--bg-subtle)] border border-[var(--border-hairline)] flex items-center justify-center shrink-0"
                  >
                    <CategoryIcon name={formIcon} className="text-[30px]" />
                  </div>
                  <input
                    type="text"
                    inputMode="text"
                    value={emojiInput}
                    onCompositionStart={() => {
                      isEmojiComposingRef.current = true;
                    }}
                    onCompositionEnd={(e) => {
                      isEmojiComposingRef.current = false;
                      applyCustomEmojiInput(e.currentTarget.value);
                    }}
                    onChange={(e) => {
                      const raw = e.target.value;
                      if (isEmojiComposingRef.current) {
                        setEmojiInput(raw);
                        return;
                      }
                      applyCustomEmojiInput(raw);
                    }}
                    placeholder="点此用键盘输入任意 Emoji"
                    aria-label="自定义 Emoji 输入"
                    autoComplete="off"
                    autoCorrect="off"
                    spellCheck={false}
                    className="flex-1 min-w-0 h-11 px-4 rounded-full bg-[var(--bg-subtle)] border border-transparent text-[14px] text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)] focus:outline-none focus:ring-2 focus:ring-black/15 dark:focus:ring-white/25"
                  />
                </div>

                {/* Curated High-Frequency Emoji Grid (6 columns x 12 rows = 72) */}
                <div className="grid grid-cols-6 gap-2">
                  {CURATED_EMOJIS.map((emoji) => {
                    const selected = resolveCategoryEmoji(formIcon) === emoji;
                    return (
                      <button
                        key={emoji}
                        type="button"
                        aria-label={`图标 ${emoji}`}
                        aria-pressed={selected}
                        onClick={() => {
                          setFormIcon((prev) => {
                            if (prev && prev !== emoji) {
                              fallbackIconRef.current = prev;
                            }
                            return emoji;
                          });
                          setEmojiInput('');
                        }}
                        className={`h-11 rounded-[14px] squircle flex items-center justify-center transition-all duration-150 active:scale-95 ${
                          selected
                            ? 'bg-[var(--accent-bg)] shadow-sm'
                            : 'bg-[var(--bg-subtle)]'
                        }`}
                      >
                        <CategoryIcon name={emoji} className="text-[24px]" />
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* Fixed Form Action Footer */}
            <div className="shrink-0 px-4 pt-3 pb-[calc(env(safe-area-inset-bottom)+14px)] border-t border-[var(--border-hairline)] flex items-center gap-2.5">
              <button
                type="button"
                onClick={() => {
                  setEditor(null);
                  setFormError('');
                }}
                className="px-5 h-11 rounded-full bg-[var(--bg-subtle)] text-[var(--text-primary)] text-[14px] font-semibold active:scale-95 transition-transform"
              >
                取消
              </button>
              <button
                type="submit"
                className="flex-1 h-11 rounded-full bg-[var(--accent-bg)] text-[var(--accent-text)] text-[14px] font-bold active:scale-[0.98] transition-transform"
              >
                {editor.kind === 'add' ? '保存分类' : '保存修改'}
              </button>
            </div>
          </form>
        ) : (
          <>
            {/* Light Drag-to-Reorder Hint */}
            <div className="shrink-0 px-4 pb-2 flex items-center justify-between">
              <span className="text-[11px] text-[var(--text-tertiary)]">
                长按分类可上下拖动排序
              </span>
              <span className="text-[11px] text-[var(--text-tertiary)] tabular-nums">
                共 {filteredCategories.length} 项
              </span>
            </div>

            {/* Scrollable Full-Pill Category List */}
            <div
              ref={scrollContainerRef}
              style={{
                touchAction: isReorderingActive ? 'none' : 'pan-y',
              }}
              className="flex-1 min-h-0 overflow-y-auto overscroll-contain no-scrollbar px-4 pt-0.5 pb-4"
            >
              <div className="relative space-y-2">
                {filteredCategories.map((cat, index) => {
                  const isDragged = reorderUi?.draggedId === cat.id;
                  const isSettlingDragged =
                    isDragged && reorderUi?.phase === 'settling';

                  let translateY = 0;
                  if (reorderUi && !isDragged) {
                    const { startIndex, targetIndex, stepHeight } = reorderUi;
                    if (
                      targetIndex > startIndex &&
                      index > startIndex &&
                      index <= targetIndex
                    ) {
                      translateY = -stepHeight;
                    } else if (
                      targetIndex < startIndex &&
                      index >= targetIndex &&
                      index < startIndex
                    ) {
                      translateY = stepHeight;
                    }
                  }

                  const transformStyle = isDragged
                    ? `translate3d(0, ${reorderUi.deltaY}px, 0) scale(${
                        isSettlingDragged ? 1 : 1.03
                      })`
                    : translateY !== 0
                      ? `translate3d(0, ${translateY}px, 0)`
                      : 'translate3d(0, 0, 0)';

                  const transitionStyle = isDragged
                    ? isSettlingDragged
                      ? `transform ${SETTLE_TRANSITION_MS}ms ${SHEET_SPRING}, background-color 180ms ease, border-color 180ms ease, box-shadow 180ms ease`
                      : 'background-color 160ms ease, border-color 160ms ease, box-shadow 160ms ease'
                    : reorderUi
                      ? `transform 200ms ${SHEET_SPRING}, opacity 160ms ease`
                      : 'opacity 160ms ease, background-color 150ms ease';

                  return (
                    <div
                      key={cat.id}
                      ref={(el) => {
                        if (el) {
                          itemRefs.current.set(cat.id, el);
                        } else {
                          itemRefs.current.delete(cat.id);
                        }
                      }}
                      onPointerDown={(e) => handleRowPointerDown(e, cat, index)}
                      onContextMenu={(e) => e.preventDefault()}
                      style={{
                        WebkitTouchCallout: 'none',
                        transform: transformStyle,
                        transition: transitionStyle,
                        zIndex: isDragged ? 30 : 1,
                      }}
                      className={`relative flex items-center justify-between gap-2 pl-4 pr-2.5 py-2.5 rounded-full select-none will-change-transform ${
                        isDragged && !isSettlingDragged
                          ? 'surface-elevated'
                          : `bg-[var(--bg-subtle)] border border-transparent transition-colors ${
                              isReorderingActive && !isDragged
                                ? 'opacity-55 transition-opacity'
                                : 'opacity-100 transition-opacity'
                            }`
                      }`}
                    >
                      <div className="flex items-center gap-3 min-w-0 flex-1 pointer-events-none">
                        <CategoryIcon
                          name={cat.icon}
                          className="w-7 text-[21px] shrink-0"
                        />
                        <span className="text-[14px] font-semibold text-[var(--text-primary)] truncate">
                          {cat.name}
                        </span>
                      </div>

                      <div
                        data-cat-action="true"
                        className="flex items-center gap-2.5 shrink-0"
                      >
                        <button
                          type="button"
                          data-cat-action="true"
                          aria-label={`编辑${cat.name}`}
                          onClick={(e) => {
                            e.stopPropagation();
                            openEditForm(cat);
                          }}
                          className="w-9 h-9 rounded-full bg-[var(--bg-surface)] border border-[var(--border-hairline)] text-[var(--text-primary)] flex items-center justify-center active:scale-95 transition-all"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>

                        <button
                          type="button"
                          data-cat-action="true"
                          aria-label={
                            pendingDeleteId === cat.id
                              ? `再次点击确认删除${cat.name}`
                              : `删除${cat.name}`
                          }
                          aria-pressed={pendingDeleteId === cat.id}
                          onClick={(e) => {
                            e.stopPropagation();
                            handleDeleteButtonClick(cat);
                          }}
                          className={`w-9 h-9 rounded-full border flex items-center justify-center active:scale-95 transition-all duration-200 ease-out ${
                            pendingDeleteId === cat.id
                              ? 'bg-[var(--danger-bg)] border-[var(--danger-bg)] text-white shadow-sm'
                              : filteredCategories.length <= 1
                                ? 'bg-[var(--danger-soft)] border-transparent text-[var(--danger-text)] opacity-45'
                                : 'bg-[var(--danger-soft)] border-transparent text-[var(--danger-text)]'
                          }`}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Fixed Bottom Action Button (with safe-area inset) */}
            <div className="shrink-0 px-4 pt-3 pb-[calc(env(safe-area-inset-bottom)+14px)] border-t border-[var(--border-hairline)]">
              <button
                type="button"
                onClick={openAddForm}
                className="w-full h-11 rounded-full bg-[var(--accent-bg)] text-[var(--accent-text)] text-[14px] font-bold inline-flex items-center justify-center gap-1.5 active:scale-[0.98] transition-transform"
              >
                <Plus className="w-4 h-4" strokeWidth={2.5} />
                <span>
                  新增{activeType === 'expense' ? '支出' : '收入'}分类
                </span>
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
