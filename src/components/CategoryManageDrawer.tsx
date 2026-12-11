import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import {
  AnimatePresence,
  animate,
  motion,
  useMotionValue,
  useReducedMotion,
  useTransform,
  type AnimationPlaybackControls,
} from 'motion/react';
import {
  ArrowUpDown,
  ChevronLeft,
  ChevronRight,
  GripVertical,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import type { Category, Transaction, TransactionType } from '../types/ledger';
import {
  computeProgressiveSwipeOffset,
  shouldSnapSwipeOpen,
} from '../core/swipe';
import { buildSquircleMaskDataUri } from '../core/squircle';
import {
  CURATED_EMOJIS,
  CategoryIcon,
  DEFAULT_FALLBACK_EMOJI,
  extractLatestEmoji,
  getCategoryBadgeBg,
  resolveCategoryEmoji,
} from '../utils/icons';
import { SquircleSurface } from './SquircleSurface';

/**
 * Concentric iOS 26 continuous-curvature geometry unified with HomePage (DailyTransactionList):
 * Outer card radius (36px) - symmetric card inset (18px) = inner Emoji badge radius (18px).
 */
const CATEGORY_CARD_RADIUS = 36;
const BADGE_SIZE = 46;
const BADGE_RADIUS = 18;
const BADGE_SQUIRCLE_MASK = buildSquircleMaskDataUri(
  BADGE_SIZE,
  BADGE_SIZE,
  BADGE_RADIUS,
);
const PREVIEW_BADGE_MASK = buildSquircleMaskDataUri(56, 56, 20);

const SHEET_SPRING = 'cubic-bezier(0.22, 1, 0.36, 1)';
const SHEET_TRANSITION_MS = 380;
const FALLBACK_SHEET_HEIGHT = 600;
const DISMISS_HEIGHT_RATIO = 0.5;
const FLICK_MIN_DISTANCE_PX = 36;
const FLICK_VELOCITY_PX_PER_MS = 0.55;
const UPWARD_DAMPING = 0.18;

// Reorder constants
const LONG_PRESS_MS = 350;
const LONG_PRESS_MOVE_LIMIT_PX = 8;
const EDGE_AUTO_SCROLL_ZONE_PX = 56;
const EDGE_AUTO_SCROLL_MAX_SPEED = 9;
const SETTLE_TRANSITION_MS = 180;

// Swipe-to-delete constants (exact HomePage DailyTransactionList calibration)
const SWIPE_DELETE_OFFSET = 64;
const SWIPE_REVEAL_START = 26;
const SWIPE_TRACK_RATIO = 0.88;
const SWIPE_RUBBER_SLOPE = 0.18;
const SWIPE_MAX_OVERDRAG = 36;
const AXIS_LOCK_THRESHOLD = 6;
const HORIZONTAL_DOMINANCE_RATIO = 1.15;
const IOS_EDGE_BACK_GUARD_PX = 24;
const VELOCITY_STALE_MS = 120;
const MAX_SPRING_VELOCITY_PX_S = 1600;
const DISMISS_CLICK_GUARD_MS = 350;

const SWIPE_SPRING = {
  type: 'spring' as const,
  stiffness: 380,
  damping: 38,
};

const REDUCED_MOTION_SNAP = {
  duration: 0.01,
};

const ROW_EXIT_TRANSITION = {
  duration: 0.22,
  ease: [0.22, 1, 0.36, 1] as const,
};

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

interface SwipeableCategoryRowProps {
  cat: Category;
  index: number;
  showDivider: boolean;
  isReorderMode: boolean;
  isDragged: boolean;
  isSettlingDragged: boolean;
  isReorderingActive: boolean;
  reorderTransform: string;
  reorderTransition: string;
  canSwipe: boolean;
  isSwipeOpen: boolean;
  prefersReducedMotion: boolean;
  setRowRef: (el: HTMLDivElement | null) => void;
  onStartReorderPointerDown: (
    e: ReactPointerEvent<HTMLDivElement>,
    cat: Category,
    index: number,
    immediate: boolean,
  ) => void;
  onSwipeStart: () => void;
  onSwipeOpen: () => void;
  onSwipeClose: () => void;
  onEdit: (cat: Category) => void;
  onDelete: (cat: Category) => void;
  shouldConsumeDismissClick: () => boolean;
}

function SwipeableCategoryRow({
  cat,
  index,
  showDivider,
  isReorderMode,
  isDragged,
  isSettlingDragged,
  isReorderingActive,
  reorderTransform,
  reorderTransition,
  canSwipe,
  isSwipeOpen,
  prefersReducedMotion,
  setRowRef,
  onStartReorderPointerDown,
  onSwipeStart,
  onSwipeOpen,
  onSwipeClose,
  onEdit,
  onDelete,
  shouldConsumeDismissClick,
}: SwipeableCategoryRowProps) {
  const [isSwipeDragging, setIsSwipeDragging] = useState(false);

  const x = useMotionValue(0);
  const animRef = useRef<AnimationPlaybackControls | null>(null);
  const animTargetRef = useRef<number | null>(0);
  const isSwipeDraggingRef = useRef(false);
  const suppressClickRef = useRef(false);

  const swipeGestureRef = useRef<{
    pointerId: number | null;
    startX: number;
    startY: number;
    lastX: number;
    lastTime: number;
    velocityX: number;
    hasVelocity: boolean;
    baseOffset: number;
    axis: 'undecided' | 'horizontal' | 'vertical';
    currentOffset: number;
  }>({
    pointerId: null,
    startX: 0,
    startY: 0,
    lastX: 0,
    lastTime: 0,
    velocityX: 0,
    hasVelocity: false,
    baseOffset: 0,
    axis: 'undecided',
    currentOffset: 0,
  });

  // Exact HomePage iPhone Clock-style in-place delayed bloom & dissolve tied to x
  const buttonOpacity = useTransform(x, (v) => {
    const d = Math.max(0, -v);
    if (d <= SWIPE_REVEAL_START) return 0;
    return Math.min(
      1,
      (d - SWIPE_REVEAL_START) /
        (SWIPE_DELETE_OFFSET - 2 - SWIPE_REVEAL_START),
    );
  });
  const buttonScale = useTransform(x, (v) => {
    const d = Math.max(0, -v);
    if (d <= SWIPE_REVEAL_START) return 0.26;
    if (d <= SWIPE_DELETE_OFFSET) {
      const t =
        (d - SWIPE_REVEAL_START) / (SWIPE_DELETE_OFFSET - SWIPE_REVEAL_START);
      return 0.26 + 0.74 * t;
    }
    const extra = d - SWIPE_DELETE_OFFSET;
    return 1 + Math.min(0.08, extra / 220);
  });
  const buttonShiftX = useTransform(x, (v) => {
    const extra = Math.max(0, -v - SWIPE_DELETE_OFFSET);
    return -extra * 0.22;
  });

  // Sync x motion value when swipe open state changes externally
  useEffect(() => {
    if (isSwipeDraggingRef.current) return;
    const targetX = isSwipeOpen && canSwipe ? -SWIPE_DELETE_OFFSET : 0;
    if (animTargetRef.current === targetX) return;

    animTargetRef.current = targetX;
    animRef.current?.stop();
    animRef.current = animate(
      x,
      targetX,
      prefersReducedMotion ? REDUCED_MOTION_SNAP : SWIPE_SPRING,
    );
  }, [isSwipeOpen, canSwipe, prefersReducedMotion, x]);

  useEffect(() => {
    return () => {
      animRef.current?.stop();
    };
  }, []);

  const handlePointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;

    if (isReorderMode) {
      // In sort mode, pressing the dedicated drag handle starts immediate reorder;
      // pressing elsewhere on the row allows smooth scrolling or 350ms long-press reorder.
      const target = e.target as HTMLElement | null;
      const isHandle = Boolean(target?.closest('[data-reorder-handle="true"]'));
      onStartReorderPointerDown(e, cat, index, isHandle);
      return;
    }

    // Start long-press reorder candidate (cancels automatically if pointer moves >= 8px)
    if (!isSwipeOpen) {
      onStartReorderPointerDown(e, cat, index, false);
    }

    if (!canSwipe) return;

    animRef.current?.stop();
    animRef.current = null;

    const currentX = x.get();
    const now = performance.now();
    swipeGestureRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      lastX: e.clientX,
      lastTime: now,
      velocityX: 0,
      hasVelocity: false,
      baseOffset: currentX,
      axis: 'undecided',
      currentOffset: currentX,
    };
  };

  const handlePointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!canSwipe || isReorderMode || isReorderingActive) return;
    const g = swipeGestureRef.current;
    if (g.pointerId !== e.pointerId || g.axis === 'vertical') return;

    const dx = e.clientX - g.startX;
    const dy = e.clientY - g.startY;

    if (g.axis === 'undecided') {
      if (Math.max(Math.abs(dx), Math.abs(dy)) < AXIS_LOCK_THRESHOLD) {
        return;
      }

      if (Math.abs(dx) <= Math.abs(dy) * HORIZONTAL_DOMINANCE_RATIO) {
        g.axis = 'vertical';
        return;
      }

      if (g.startX < IOS_EDGE_BACK_GUARD_PX && dx > 0) {
        g.axis = 'vertical';
        return;
      }

      if (g.baseOffset >= -1 && dx > 0) {
        g.axis = 'vertical';
        return;
      }

      g.axis = 'horizontal';
      g.lastX = e.clientX;
      g.lastTime = performance.now();
      animTargetRef.current = null;
      isSwipeDraggingRef.current = true;
      onSwipeStart();

      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        // Ignore capture failure on synthetic or cancelled pointers
      }
      setIsSwipeDragging(true);
    }

    if (g.axis === 'horizontal') {
      const now = performance.now();
      const dt = now - g.lastTime;
      if (dt > 0) {
        const instantVx = (e.clientX - g.lastX) / dt;
        g.velocityX = g.hasVelocity
          ? g.velocityX * 0.35 + instantVx * 0.65
          : instantVx;
        g.hasVelocity = true;
        g.lastX = e.clientX;
        g.lastTime = now;
      }

      const nextOffset = computeProgressiveSwipeOffset(
        g.baseOffset,
        dx,
        SWIPE_DELETE_OFFSET,
        SWIPE_TRACK_RATIO,
        SWIPE_RUBBER_SLOPE,
        SWIPE_MAX_OVERDRAG,
      );
      g.currentOffset = nextOffset;
      x.set(nextOffset);
    }
  };

  const finishSwipeGesture = (
    e: ReactPointerEvent<HTMLDivElement>,
    cancelled: boolean,
  ) => {
    if (!canSwipe || isReorderMode) return;
    const g = swipeGestureRef.current;
    if (g.pointerId !== e.pointerId) return;

    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      try {
        e.currentTarget.releasePointerCapture(e.pointerId);
      } catch {
        // Ignore release errors
      }
    }

    const wasHorizontal = g.axis === 'horizontal';
    const finalOffset = g.currentOffset;
    const startedOpen = g.baseOffset < -SWIPE_DELETE_OFFSET * 0.5;
    const isStaleVelocity = performance.now() - g.lastTime > VELOCITY_STALE_MS;
    const releaseVelocityX = isStaleVelocity ? 0 : g.velocityX;

    g.pointerId = null;
    g.axis = 'undecided';

    if (wasHorizontal) {
      suppressClickRef.current = true;
      window.setTimeout(() => {
        suppressClickRef.current = false;
      }, 120);

      isSwipeDraggingRef.current = false;
      setIsSwipeDragging(false);

      const shouldOpen = cancelled
        ? startedOpen
        : shouldSnapSwipeOpen(
            finalOffset,
            releaseVelocityX,
            startedOpen,
            SWIPE_DELETE_OFFSET,
          );

      const targetX = shouldOpen ? -SWIPE_DELETE_OFFSET : 0;
      const clampedVelocity = Math.max(
        -MAX_SPRING_VELOCITY_PX_S,
        Math.min(MAX_SPRING_VELOCITY_PX_S, releaseVelocityX * 1000),
      );

      animTargetRef.current = targetX;
      animRef.current?.stop();
      animRef.current = animate(
        x,
        targetX,
        prefersReducedMotion
          ? REDUCED_MOTION_SNAP
          : { ...SWIPE_SPRING, velocity: clampedVelocity },
      );

      if (shouldOpen) {
        onSwipeOpen();
      } else {
        onSwipeClose();
      }
      return;
    }

    const expectedX = isSwipeOpen ? -SWIPE_DELETE_OFFSET : 0;
    if (Math.abs(x.get() - expectedX) > 0.5) {
      animTargetRef.current = expectedX;
      animRef.current?.stop();
      animRef.current = animate(
        x,
        expectedX,
        prefersReducedMotion ? REDUCED_MOTION_SNAP : SWIPE_SPRING,
      );
    }
  };

  const handleRowClick = () => {
    if (isReorderMode || isReorderingActive || suppressClickRef.current) return;
    if (isSwipeOpen) {
      onSwipeClose();
      return;
    }
    if (shouldConsumeDismissClick()) return;
    onEdit(cat);
  };

  const handleRowKeyDown = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'Escape' && isSwipeOpen) {
      e.preventDefault();
      onSwipeClose();
      return;
    }
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      handleRowClick();
    }
  };

  const handleDeleteClick = () => {
    try {
      navigator.vibrate?.(10);
    } catch {
      // Ignore environments without Vibration API
    }
    onDelete(cat);
    onSwipeClose();
  };

  return (
    <motion.div
      data-cat-swipe-row-id={cat.id}
      initial={false}
      exit={
        prefersReducedMotion
          ? { opacity: 0, transition: REDUCED_MOTION_SNAP }
          : {
              opacity: 0,
              height: 0,
              overflow: 'hidden',
              transition: ROW_EXIT_TRANSITION,
            }
      }
      className="relative"
      style={{ zIndex: isDragged ? 30 : 1 }}
    >
      <div
        ref={setRowRef}
        style={{
          WebkitTouchCallout: 'none',
          transform: reorderTransform,
          transition: reorderTransition,
        }}
        className={`relative overflow-x-clip isolate select-none will-change-transform ${
          isDragged && !isSettlingDragged
            ? 'rounded-[22px] surface-elevated'
            : isReorderingActive && !isDragged
              ? 'opacity-50'
              : 'opacity-100'
        }`}
      >
        {/* Delicate inset hairline aligned strictly to text left edge (18px + 46px + 14px = 78px) */}
        {showDivider && !isDragged && (
          <div
            aria-hidden="true"
            className="settings-inset-divider ml-[78px] mr-[18px] h-[0.5px] bg-black/[0.06] dark:bg-white/[0.07]"
          />
        )}

        {/* HomePage-exact iPhone Clock-style Pure Red Circular Delete Button */}
        {canSwipe && (
          <div
            aria-hidden={!isSwipeOpen}
            className="pointer-events-none absolute inset-y-0 right-0 pr-[14px] flex items-center justify-end"
          >
            <motion.div
              style={{
                opacity: buttonOpacity,
                scale: prefersReducedMotion ? 1 : buttonScale,
                x: prefersReducedMotion ? 0 : buttonShiftX,
                transformOrigin: 'center center',
              }}
              className="will-change-transform"
            >
              <button
                type="button"
                tabIndex={isSwipeOpen ? 0 : -1}
                aria-label={`删除${cat.name}`}
                onClick={(e) => {
                  e.stopPropagation();
                  handleDeleteClick();
                }}
                style={{
                  pointerEvents:
                    isSwipeOpen && !isSwipeDragging ? 'auto' : 'none',
                }}
                className="w-12 h-12 rounded-full flex items-center justify-center shrink-0 active:scale-90 active:brightness-90 transition-transform duration-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#FF3B30] dark:focus-visible:ring-[#FF453A]"
              >
                <span className="w-10 h-10 rounded-full bg-[#FF3B30] dark:bg-[#FF453A] text-white flex items-center justify-center">
                  <Trash2
                    className="w-[18px] h-[18px] shrink-0"
                    strokeWidth={2.1}
                    aria-hidden="true"
                  />
                </span>
              </button>
            </motion.div>
          </div>
        )}

        {/* Frameless Category Row unified with HomePage DailyTransactionList */}
        <motion.div
          role={isReorderMode ? undefined : 'button'}
          tabIndex={isReorderMode ? -1 : 0}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={(e) => finishSwipeGesture(e, false)}
          onPointerCancel={(e) => finishSwipeGesture(e, true)}
          onClick={handleRowClick}
          onKeyDown={handleRowKeyDown}
          onContextMenu={(e) => e.preventDefault()}
          style={{
            x,
            touchAction: isReorderingActive ? 'none' : 'pan-y',
          }}
          className={`relative z-10 w-full text-left py-[9px] px-[18px] flex items-center justify-between gap-3.5 select-none will-change-transform focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-black/20 dark:focus-visible:ring-white/30 focus-visible:rounded-[18px] ${
            isReorderMode
              ? ''
              : `cursor-pointer ${
                  !isSwipeDragging && !isSwipeOpen
                    ? 'active:opacity-65 transition-opacity duration-150'
                    : ''
                }`
          }`}
        >
          <div className="flex items-center gap-3.5 min-w-0 flex-1">
            <div
              className="category-badge-squircle w-[46px] h-[46px] rounded-[18px] flex items-center justify-center shrink-0"
              style={{
                backgroundColor: getCategoryBadgeBg(cat.id, cat.icon),
                WebkitMaskImage: BADGE_SQUIRCLE_MASK,
                maskImage: BADGE_SQUIRCLE_MASK,
                WebkitMaskSize: '100% 100%',
                maskSize: '100% 100%',
                WebkitMaskRepeat: 'no-repeat',
                maskRepeat: 'no-repeat',
              }}
            >
              <CategoryIcon name={cat.icon} className="text-[23px]" />
            </div>

            <span className="text-[1.0625rem] font-normal text-[var(--text-primary)] leading-snug truncate">
              {cat.name}
            </span>
          </div>

          {isReorderMode ? (
            <span
              data-reorder-handle="true"
              style={{ touchAction: 'none' }}
              className="w-11 h-11 -mr-2.5 flex items-center justify-center cursor-grab active:cursor-grabbing text-[var(--text-tertiary)] shrink-0"
              aria-label={`拖动排序${cat.name}`}
            >
              <GripVertical
                className="w-[18px] h-[18px]"
                strokeWidth={1.9}
                aria-hidden="true"
              />
            </span>
          ) : (
            <ChevronRight
              className="w-4 h-4 text-[var(--text-tertiary)] opacity-60 shrink-0"
              strokeWidth={2}
              aria-hidden="true"
            />
          )}
        </motion.div>
      </div>
    </motion.div>
  );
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
  const prefersReducedMotion = useReducedMotion() ?? false;

  // Sheet open/close animation
  const [rendered, setRendered] = useState(open);
  const [entered, setEntered] = useState(false);

  // Active tab, sort mode & editor states
  const [activeType, setActiveType] = useState<TransactionType>(initialType);
  const [isReorderMode, setIsReorderMode] = useState(false);
  const [openSwipeId, setOpenSwipeId] = useState<string | null>(null);
  const [editor, setEditor] = useState<EditorMode>(null);
  const [formName, setFormName] = useState('');
  const [formIcon, setFormIcon] = useState<string>('🍴');
  const [emojiInput, setEmojiInput] = useState('');
  const fallbackIconRef = useRef<string>('🍴');
  const isEmojiComposingRef = useRef(false);
  const [formError, setFormError] = useState('');
  const [confirmEditorDelete, setConfirmEditorDelete] = useState(false);
  const [drawerToast, setDrawerToast] = useState<string | null>(null);
  const drawerToastTimerRef = useRef<number | null>(null);

  const dismissedAtRef = useRef<number>(0);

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

  // List scroll & item refs for drag reorder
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
    stepHeight: 64,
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

  const closeOpenSwipe = useCallback(() => {
    setOpenSwipeId(null);
  }, []);

  const shouldConsumeDismissClick = useCallback(() => {
    return Date.now() - dismissedAtRef.current < DISMISS_CLICK_GUARD_MS;
  }, []);

  // Mount/unmount animation lifecycle & sync initialType when opening
  useEffect(() => {
    if (open) {
      setRendered(true);
      setActiveType(initialType);
      setIsReorderMode(false);
      setOpenSwipeId(null);
      setEditor(null);
      setFormError('');
      setConfirmEditorDelete(false);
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
    setIsReorderMode(false);
    setOpenSwipeId(null);
    setConfirmEditorDelete(false);
    clearDrawerToast();
    resetReorderImmediate();
    const timer = window.setTimeout(
      () => {
        setRendered(false);
        setSheetDragY(0);
      },
      prefersReducedMotion ? 20 : SHEET_TRANSITION_MS + 20,
    );
    return () => window.clearTimeout(timer);
  }, [
    open,
    initialType,
    prefersReducedMotion,
    resetReorderImmediate,
    clearDrawerToast,
  ]);

  // Escape key dismissal
  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (editor) {
        setEditor(null);
        setFormError('');
        setConfirmEditorDelete(false);
      } else if (openSwipeId) {
        setOpenSwipeId(null);
      } else if (isReorderMode) {
        setIsReorderMode(false);
      } else {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, editor, openSwipeId, isReorderMode, onClose]);

  // Cleanup timers on unmount
  useEffect(() => {
    return () => {
      clearReorderTimers();
      if (drawerToastTimerRef.current !== null) {
        window.clearTimeout(drawerToastTimerRef.current);
      }
    };
  }, [clearReorderTimers]);

  // Close open swipe row if its category disappears
  useEffect(() => {
    if (openSwipeId && !filteredCategories.some((c) => c.id === openSwipeId)) {
      closeOpenSwipe();
    }
  }, [filteredCategories, openSwipeId, closeOpenSwipe]);

  // Auto-collapse open swipe row on list scroll or tapping outside the open row
  useEffect(() => {
    if (!openSwipeId) return;

    const scrollEl = scrollContainerRef.current;
    const handleScroll = () => {
      closeOpenSwipe();
    };

    const handleDocPointerDown = (e: PointerEvent) => {
      const target = e.target as HTMLElement | null;
      const rowEl = target?.closest('[data-cat-swipe-row-id]');
      if (rowEl?.getAttribute('data-cat-swipe-row-id') === openSwipeId) {
        return;
      }
      if (scrollEl && target && scrollEl.contains(target)) {
        dismissedAtRef.current = Date.now();
      }
      closeOpenSwipe();
    };

    scrollEl?.addEventListener('scroll', handleScroll, { passive: true });
    document.addEventListener('pointerdown', handleDocPointerDown, true);
    return () => {
      scrollEl?.removeEventListener('scroll', handleScroll);
      document.removeEventListener('pointerdown', handleDocPointerDown, true);
    };
  }, [openSwipeId, closeOpenSwipe]);

  // Update dragged row deltaY & live targetIndex from current clientY + scrollTop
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

      r.settleTimer = window.setTimeout(
        () => {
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
        },
        prefersReducedMotion ? 10 : SETTLE_TRANSITION_MS,
      );
    },
    [prefersReducedMotion, resetReorderImmediate, stopAutoScroll],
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

  const beginDragSession = useCallback(
    (cat: Category, pointerId: number) => {
      const r = reorderRef.current;
      if (r.pointerId !== pointerId) return;

      const scrollEl = scrollContainerRef.current;
      const currentList = filteredRef.current;
      if (!scrollEl || currentList.length <= 1) {
        resetReorderImmediate();
        return;
      }

      const containerRect = scrollEl.getBoundingClientRect();
      const metrics: RowMetric[] = [];
      for (const item of currentList) {
        const el = itemRefs.current.get(item.id);
        if (!el) {
          resetReorderImmediate();
          return;
        }
        const rect = el.getBoundingClientRect();
        const top = rect.top - containerRect.top + scrollEl.scrollTop;
        metrics.push({
          id: item.id,
          top,
          height: rect.height,
          centerY: top + rect.height / 2,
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
              metrics[actualStartIndex].height,
              metrics[1].top - metrics[0].top,
            )
          : metrics[0].height;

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

      setOpenSwipeId(null);
      setReorderUi({
        phase: 'dragging',
        draggedId: cat.id,
        startIndex: actualStartIndex,
        targetIndex: actualStartIndex,
        deltaY: 0,
        stepHeight,
      });

      startAutoScrollLoop();
    },
    [resetReorderImmediate, startAutoScrollLoop],
  );

  const handleRowReorderPointerDown = useCallback(
    (
      e: ReactPointerEvent<HTMLDivElement>,
      cat: Category,
      index: number,
      immediate: boolean,
    ) => {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      if (filteredRef.current.length <= 1) return;

      const target = e.target as HTMLElement | null;
      if (target?.closest('button, input')) {
        return;
      }

      if (reorderRef.current.phase === 'settling') {
        return;
      }

      resetReorderImmediate();

      const pointerId = e.pointerId;
      const r = reorderRef.current;
      r.phase = 'pending';
      r.pointerId = pointerId;
      r.catId = cat.id;
      r.startIndex = index;
      r.targetIndex = index;
      r.startClientX = e.clientX;
      r.startClientY = e.clientY;
      r.lastClientY = e.clientY;
      r.type = activeType;

      if (immediate) {
        beginDragSession(cat, pointerId);
        return;
      }

      r.holdTimer = window.setTimeout(() => {
        if (r.phase !== 'pending' || r.pointerId !== pointerId) return;
        r.holdTimer = null;
        beginDragSession(cat, pointerId);
      }, LONG_PRESS_MS);
    },
    [activeType, beginDragSession, resetReorderImmediate],
  );

  // Header drag-to-dismiss handlers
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
    setOpenSwipeId(null);
    setIsReorderMode(false);
    const defaultEmoji = activeType === 'expense' ? '🍴' : '💼';
    setFormName('');
    setFormIcon(defaultEmoji);
    fallbackIconRef.current = defaultEmoji;
    setEmojiInput('');
    isEmojiComposingRef.current = false;
    setFormError('');
    setConfirmEditorDelete(false);
    setEditor({ kind: 'add', type: activeType });
  };

  const openEditForm = (cat: Category) => {
    resetReorderImmediate();
    setOpenSwipeId(null);
    const resolvedEmoji = resolveCategoryEmoji(cat.icon);
    setFormName(cat.name);
    setFormIcon(resolvedEmoji);
    fallbackIconRef.current = resolvedEmoji;
    setEmojiInput('');
    isEmojiComposingRef.current = false;
    setFormError('');
    setConfirmEditorDelete(false);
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
      setFormError('请输入类别名称');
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
    setConfirmEditorDelete(false);
  };

  const handleDeleteCategory = (cat: Category) => {
    resetReorderImmediate();
    const sameTypeCount = categories.filter((c) => c.type === cat.type).length;
    if (sameTypeCount <= 1) {
      showDrawerToast('至少保留 1 个类别');
      return false;
    }

    const usageCount = categoryUsageMap.get(cat.id) ?? 0;
    onDeleteCategory(cat.id);
    if (usageCount > 0) {
      showDrawerToast(`已删除「${cat.name}」，历史账单保留为未分类`);
    }
    return true;
  };

  const handleSwitchType = (nextType: TransactionType) => {
    if (nextType === activeType) return;
    resetReorderImmediate();
    setOpenSwipeId(null);
    setActiveType(nextType);
    scrollContainerRef.current?.scrollTo({ top: 0, behavior: 'instant' });
  };

  const handleToggleReorderMode = () => {
    if (filteredCategories.length <= 1) {
      showDrawerToast('类别少于 2 项，无需排序');
      return;
    }
    resetReorderImmediate();
    setOpenSwipeId(null);
    setIsReorderMode((prev) => !prev);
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
  const activeTabIndex = activeType === 'expense' ? 0 : 1;

  return (
    <div
      className="fixed inset-0 z-[70] flex items-end justify-center font-num"
      onClick={(e) => {
        e.stopPropagation();
        onClose();
      }}
    >
      {/* Dimmed Backdrop */}
      <div
        aria-hidden="true"
        className={`absolute inset-0 bg-black/45 dark:bg-black/65 backdrop-blur-[2px] ${
          isSheetDragging ? '' : 'nota-backdrop-motion'
        }`}
        style={{
          opacity: backdropOpacity,
          transition: isSheetDragging ? 'none' : undefined,
        }}
      />

      {/* Lightweight Auto-dismissing Toast Pill above sheet (outside transformed container so fixed positioning is viewport-exact) */}
      <div
        role="status"
        aria-live="polite"
        className={`pointer-events-none fixed left-1/2 -translate-x-1/2 top-[calc(env(safe-area-inset-top)+14px)] z-[80] transition-all duration-200 ease-out ${
          drawerToast
            ? 'opacity-100 translate-y-0 scale-100'
            : 'opacity-0 -translate-y-2 scale-95'
        }`}
      >
        {drawerToast && (
          <div className="px-4 py-1.5 rounded-full bg-[var(--accent-bg)] text-[var(--accent-text)] text-[13px] font-medium shadow-[0_8px_24px_rgba(0,0,0,0.22)] whitespace-nowrap">
            {drawerToast}
          </div>
        )}
      </div>

      {/* HomePage-Master Canvas Sheet (L1 #F2F2F7 / D1 #000000) */}
      <div
        ref={sheetRef}
        role="dialog"
        aria-modal="true"
        aria-label="类别管理"
        onClick={(e) => e.stopPropagation()}
        className={`relative w-full max-w-[480px] h-[88vh] max-h-[88vh] flex flex-col bg-[var(--bg-canvas)] rounded-t-[34px] border-t border-[var(--border-hairline)] shadow-[0_-12px_36px_rgba(17,19,21,0.12)] dark:shadow-[0_-20px_50px_rgba(0,0,0,0.72)] text-[var(--text-primary)] will-change-transform overflow-hidden ${
          isSheetDragging ? '' : 'nota-sheet-motion'
        }`}
        style={{
          transform: sheetTransform,
          transition: isSheetDragging ? 'none' : undefined,
        }}
      >

        {/* Top Draggable Dismiss Zone: Handle Bar + Minimalist iOS Top Bar */}
        <div
          onPointerDown={handleSheetDragDown}
          onPointerMove={handleSheetDragMove}
          onPointerUp={(e) => finishSheetDrag(e, false)}
          onPointerCancel={(e) => finishSheetDrag(e, true)}
          style={{ touchAction: 'none' }}
          className="shrink-0 cursor-grab active:cursor-grabbing select-none px-4 pt-2.5 pb-2"
        >
          {/* Centered Rounded Drag Handle Bar */}
          <div className="pb-2.5 flex justify-center">
            <div
              aria-hidden="true"
              className="w-9 h-1 rounded-full bg-black/15 dark:bg-white/20"
            />
          </div>

          {editor ? (
            <div className="relative flex items-center justify-center h-11 w-full">
              <button
                type="button"
                aria-label="返回类别列表"
                onClick={() => {
                  setEditor(null);
                  setFormError('');
                  setConfirmEditorDelete(false);
                }}
                className="liquid-glass-circle-btn absolute left-0 top-1/2 -translate-y-1/2 before:content-[''] before:absolute before:-inset-0.5 w-10 h-10 rounded-full flex items-center justify-center text-[var(--text-primary)] active:scale-95 transition-transform focus:outline-none focus-visible:ring-2 focus-visible:ring-black/25 dark:focus-visible:ring-white/35"
              >
                <ChevronLeft
                  className="w-5 h-5 -translate-x-[0.5px]"
                  strokeWidth={2}
                  aria-hidden="true"
                />
              </button>

              <h3 className="text-[17px] font-medium text-[var(--text-primary)] tracking-tight">
                {editor.kind === 'add'
                  ? `新建${editor.type === 'expense' ? '支出' : '收入'}类别`
                  : '编辑类别'}
              </h3>

              <button
                type="button"
                aria-label="关闭类别管理"
                onClick={onClose}
                className="liquid-glass-circle-btn absolute right-0 top-1/2 -translate-y-1/2 before:content-[''] before:absolute before:-inset-0.5 w-10 h-10 rounded-full flex items-center justify-center text-[var(--text-primary)] active:scale-95 transition-transform focus:outline-none focus-visible:ring-2 focus-visible:ring-black/25 dark:focus-visible:ring-white/35"
              >
                <X className="w-[18px] h-[18px]" strokeWidth={2} aria-hidden="true" />
              </button>
            </div>
          ) : (
            <div className="relative flex items-center justify-center h-11 w-full">
              <button
                type="button"
                aria-label="返回设置"
                onClick={onClose}
                className="liquid-glass-circle-btn absolute left-0 top-1/2 -translate-y-1/2 before:content-[''] before:absolute before:-inset-0.5 w-10 h-10 rounded-full flex items-center justify-center text-[var(--text-primary)] active:scale-95 transition-transform focus:outline-none focus-visible:ring-2 focus-visible:ring-black/25 dark:focus-visible:ring-white/35"
              >
                <ChevronLeft
                  className="w-5 h-5 -translate-x-[0.5px]"
                  strokeWidth={2}
                  aria-hidden="true"
                />
              </button>

              <h3 className="text-[17px] font-medium text-[var(--text-primary)] tracking-tight">
                类别
              </h3>
            </div>
          )}
        </div>

        {/* Main Drawer Body */}
        {editor ? (
          <form
            onSubmit={handleSubmitForm}
            className="flex-1 min-h-0 flex flex-col"
          >
            <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain no-scrollbar px-4 pt-2 pb-6 space-y-5">
              {/* Category Name Card */}
              <section>
                <div className="px-4 pb-2 text-[13px] font-normal text-[var(--text-secondary)]">
                  类别名称
                </div>
                <SquircleSurface radius={26} className="px-4 py-2.5">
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
                    }类别名称`}
                    maxLength={12}
                    autoFocus
                    className="w-full h-10 bg-transparent text-[16px] font-normal text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)] focus:outline-none"
                  />
                </SquircleSurface>
                {formError && (
                  <p className="text-[12.5px] text-[var(--danger-text)] px-4 pt-1.5">
                    {formError}
                  </p>
                )}
              </section>

              {/* Icon Picker Card with Live HomePage-style Squircle Preview */}
              <section>
                <div className="px-4 pb-2 text-[13px] font-normal text-[var(--text-secondary)]">
                  选择图标
                </div>
                <SquircleSurface radius={26} className="p-4 space-y-3.5">
                  <div className="flex items-center gap-3.5">
                    <div
                      aria-label={`当前选中图标 ${resolveCategoryEmoji(formIcon)}`}
                      className="category-badge-squircle w-14 h-14 rounded-[20px] flex items-center justify-center shrink-0"
                      style={{
                        backgroundColor: getCategoryBadgeBg(
                          editor.kind === 'edit'
                            ? editor.category.id
                            : undefined,
                          formIcon,
                        ),
                        WebkitMaskImage: PREVIEW_BADGE_MASK,
                        maskImage: PREVIEW_BADGE_MASK,
                        WebkitMaskSize: '100% 100%',
                        maskSize: '100% 100%',
                        WebkitMaskRepeat: 'no-repeat',
                        maskRepeat: 'no-repeat',
                      }}
                    >
                      <CategoryIcon name={formIcon} className="text-[28px]" />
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
                      className="flex-1 min-w-0 h-11 px-4 rounded-full bg-[var(--bg-subtle)] text-[16px] text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)] focus:outline-none focus:ring-2 focus:ring-black/15 dark:focus:ring-white/25"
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
                          <CategoryIcon name={emoji} className="text-[23px]" />
                        </button>
                      );
                    })}
                  </div>
                </SquircleSurface>
              </section>

              {/* Non-gesture Accessible Delete Option in Edit Mode */}
              {editor.kind === 'edit' && (
                <SquircleSurface radius={26} clipContent>
                  <button
                    type="button"
                    onClick={() => {
                      if (!confirmEditorDelete) {
                        if (
                          categories.filter(
                            (c) => c.type === editor.category.type,
                          ).length <= 1
                        ) {
                          showDrawerToast('至少保留 1 个类别');
                          return;
                        }
                        setConfirmEditorDelete(true);
                        return;
                      }
                      const deleted = handleDeleteCategory(editor.category);
                      if (deleted) {
                        setEditor(null);
                        setConfirmEditorDelete(false);
                      }
                    }}
                    className={`w-full min-h-[52px] px-4 py-2.5 flex items-center justify-center gap-2 text-[15.5px] font-normal transition-colors duration-150 focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#FF3B30] ${
                      confirmEditorDelete
                        ? 'bg-[#FF3B30] dark:bg-[#FF453A] text-white font-medium'
                        : 'text-[#FF3B30] dark:text-[#FF453A] active:bg-black/[0.04] dark:active:bg-white/[0.06]'
                    }`}
                  >
                    <Trash2 className="w-[17px] h-[17px]" strokeWidth={2} aria-hidden="true" />
                    <span>
                      {confirmEditorDelete ? '再次点击确认删除类别' : '删除类别'}
                    </span>
                  </button>
                </SquircleSurface>
              )}
            </div>

            {/* Fixed Form Action Footer */}
            <div className="shrink-0 px-4 pt-3 pb-[calc(env(safe-area-inset-bottom)+14px)] border-t border-[var(--border-hairline)] bg-[var(--bg-canvas)] flex items-center gap-2.5">
              <button
                type="button"
                onClick={() => {
                  setEditor(null);
                  setFormError('');
                  setConfirmEditorDelete(false);
                }}
                className="px-5 h-11 rounded-full bg-[var(--bg-surface)] text-[var(--text-primary)] text-[14.5px] font-medium border border-[var(--surface-border)] active:scale-95 transition-transform focus:outline-none focus-visible:ring-2 focus-visible:ring-black/25 dark:focus-visible:ring-white/35"
              >
                取消
              </button>
              <button
                type="submit"
                className="flex-1 h-11 rounded-full bg-[var(--accent-bg)] text-[var(--accent-text)] text-[14.5px] font-medium active:scale-[0.98] transition-transform focus:outline-none focus-visible:ring-2 focus-visible:ring-black/25 dark:focus-visible:ring-white/35"
              >
                {editor.kind === 'add' ? '保存类别' : '保存修改'}
              </button>
            </div>
          </form>
        ) : (
          <div className="relative flex-1 min-h-0 flex flex-col">
            {/* Sub-header Row: Section Title + Sort Mode Toggle (↑↓) */}
            <div className="shrink-0 px-5 pt-1 pb-2.5 flex items-center justify-between gap-2">
              <span className="text-[13.5px] font-normal text-[var(--text-secondary)]">
                {isReorderMode
                  ? `${activeType === 'expense' ? '支出类别' : '收入类别'} · 拖动排序`
                  : activeType === 'expense'
                    ? '支出类别'
                    : '收入类别'}
              </span>

              {isReorderMode ? (
                <button
                  type="button"
                  onClick={handleToggleReorderMode}
                  className="relative before:content-[''] before:absolute before:-inset-y-2 before:-inset-x-2 px-3 py-1 rounded-full bg-[var(--accent-bg)] text-[var(--accent-text)] text-[13px] font-medium active:scale-95 transition-transform focus:outline-none focus-visible:ring-2 focus-visible:ring-black/25 dark:focus-visible:ring-white/35"
                >
                  完成
                </button>
              ) : (
                <button
                  type="button"
                  onClick={handleToggleReorderMode}
                  aria-label="调整类别顺序"
                  aria-pressed={isReorderMode}
                  className="relative before:content-[''] before:absolute before:-inset-2.5 w-7 h-7 rounded-full flex items-center justify-center text-[var(--text-secondary)] active:opacity-60 transition-opacity focus:outline-none focus-visible:ring-2 focus-visible:ring-black/25 dark:focus-visible:ring-white/35"
                >
                  <ArrowUpDown
                    className="w-[17px] h-[17px]"
                    strokeWidth={1.9}
                    aria-hidden="true"
                  />
                </button>
              )}
            </div>

            {/* Scrollable HomePage-Style Squircle Category Card */}
            <div
              ref={scrollContainerRef}
              style={{
                touchAction: isReorderingActive ? 'none' : 'pan-y',
              }}
              className="flex-1 min-h-0 overflow-y-auto overscroll-contain no-scrollbar px-4 pt-0.5 pb-[calc(env(safe-area-inset-bottom)+96px)]"
            >
              <SquircleSurface
                radius={CATEGORY_CARD_RADIUS}
                clipContent={!isReorderingActive}
                className="py-[10px]"
              >
                <AnimatePresence initial={false}>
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
                          isSettlingDragged ? 1 : 1.02
                        })`
                      : translateY !== 0
                        ? `translate3d(0, ${translateY}px, 0)`
                        : 'translate3d(0, 0, 0)';

                    const transitionStyle = prefersReducedMotion
                      ? 'none'
                      : isDragged
                        ? isSettlingDragged
                          ? `transform ${SETTLE_TRANSITION_MS}ms ${SHEET_SPRING}, background-color 180ms ease, box-shadow 180ms ease`
                          : 'background-color 160ms ease, box-shadow 160ms ease'
                        : reorderUi
                          ? `transform 200ms ${SHEET_SPRING}, opacity 160ms ease`
                          : 'opacity 160ms ease';

                    return (
                      <SwipeableCategoryRow
                        key={cat.id}
                        cat={cat}
                        index={index}
                        showDivider={index > 0}
                        isReorderMode={isReorderMode}
                        isDragged={isDragged}
                        isSettlingDragged={isSettlingDragged}
                        isReorderingActive={isReorderingActive}
                        reorderTransform={transformStyle}
                        reorderTransition={transitionStyle}
                        canSwipe={!isReorderMode && !isReorderingActive}
                        isSwipeOpen={openSwipeId === cat.id}
                        prefersReducedMotion={prefersReducedMotion}
                        setRowRef={(el) => {
                          if (el) {
                            itemRefs.current.set(cat.id, el);
                          } else {
                            itemRefs.current.delete(cat.id);
                          }
                        }}
                        onStartReorderPointerDown={handleRowReorderPointerDown}
                        onSwipeStart={() => {
                          resetReorderImmediate();
                          if (openSwipeId && openSwipeId !== cat.id) {
                            setOpenSwipeId(null);
                          }
                        }}
                        onSwipeOpen={() => setOpenSwipeId(cat.id)}
                        onSwipeClose={closeOpenSwipe}
                        onEdit={openEditForm}
                        onDelete={handleDeleteCategory}
                        shouldConsumeDismissClick={shouldConsumeDismissClick}
                      />
                    );
                  })}
                </AnimatePresence>
              </SquircleSurface>
            </div>

            {/* Delicate Bottom Scroll Edge Veil matching FloatingNav */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-0 bottom-0 z-20 h-[calc(env(safe-area-inset-bottom)+84px)]"
              style={{
                background:
                  'linear-gradient(to top, color-mix(in srgb, var(--bg-canvas) 82%, transparent) 0%, color-mix(in srgb, var(--bg-canvas) 35%, transparent) 55%, transparent 100%)',
              }}
            />

            {/* Floating Liquid Glass Bottom Controls: [支出 | 收入] + [+ 新建] */}
            <div className="pointer-events-none absolute inset-x-0 bottom-[max(16px,calc(env(safe-area-inset-bottom)+10px))] z-30 px-4 flex items-center justify-between gap-3">
              {/* Bottom-Left Floating Liquid Glass Segmented Pill */}
              <div
                role="tablist"
                aria-label="收支类别切换"
                className="liquid-glass-nav pointer-events-auto relative h-[48px] min-w-[152px] rounded-full p-[4px] grid grid-cols-2 select-none"
              >
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute z-10 top-[4px] bottom-[4px] left-[4px] w-[calc((100%-8px)/2)] will-change-transform"
                  style={{
                    transform: `translate3d(${activeTabIndex * 100}%, 0, 0)`,
                    transition: prefersReducedMotion
                      ? 'none'
                      : `transform 320ms ${SHEET_SPRING}`,
                  }}
                >
                  <div className="liquid-glass-thumb w-full h-full rounded-full" />
                </div>

                {(['expense', 'income'] as const).map((tab) => {
                  const active = activeType === tab;
                  return (
                    <button
                      key={tab}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      onClick={() => handleSwitchType(tab)}
                      className={`relative z-20 h-full rounded-full text-[15px] leading-none flex items-center justify-center transition-colors duration-150 focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-black/25 dark:focus-visible:ring-white/35 ${
                        active
                          ? 'text-[var(--text-primary)] font-medium'
                          : 'text-[var(--text-secondary)] font-normal'
                      }`}
                    >
                      {tab === 'expense' ? '支出' : '收入'}
                    </button>
                  );
                })}
              </div>

              {/* Bottom-Right Floating Liquid Glass "+ 新建" Pill */}
              <button
                type="button"
                onClick={openAddForm}
                className="liquid-glass-nav relative pointer-events-auto h-[48px] px-5 rounded-full inline-flex items-center justify-center gap-1.5 text-[15px] font-medium text-[var(--text-primary)] active:scale-95 transition-transform duration-150 focus:outline-none focus-visible:ring-2 focus-visible:ring-black/25 dark:focus-visible:ring-white/35"
              >
                <Plus
                  className="w-[18px] h-[18px] shrink-0"
                  strokeWidth={2.2}
                  aria-hidden="true"
                />
                <span>新建</span>
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
