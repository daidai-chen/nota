import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  type WheelEvent as ReactWheelEvent,
} from 'react';
import type { Category } from '../types/ledger';
import { CategoryIcon } from '../utils/icons';

export interface CategoryWheelPickerProps {
  categories: Category[];
  selectedCategoryId: string;
  onSelectCategory: (categoryId: string) => void;
  onTapCurrent: () => void;
  /** 5 rows on standard viewport; 3 rows when calc bar expanded or viewport height <= 700px */
  visibleRows: 3 | 5;
  /** Ultra-compact 32px row height on <=600px viewports when calc bar is expanded */
  compact?: boolean;
  /** Disable focus & interaction while covered by overlay or note mode */
  disabled?: boolean;
  onInteractionStart?: () => void;
}

const STANDARD_ITEM_HEIGHT = 38;
const COMPACT_ITEM_HEIGHT = 32;
const HEIGHT_5_ROWS = 184;
const HEIGHT_3_ROWS = 114;
const HEIGHT_3_ROWS_COMPACT = 96;

const ANGLE_PER_ROW = 22;
const ANGLE_PER_ROW_RAD = (ANGLE_PER_ROW * Math.PI) / 180;
const SIN_ANGLE_PER_ROW = Math.sin(ANGLE_PER_ROW_RAD);

const DRAG_THRESHOLD_PX = 6;
const WHEEL_STEP_PX = 32;
const VELOCITY_WINDOW_MS = 80;
const MAX_VELOCITY = 0.024; // rows per ms
const COAST_STOP_VELOCITY = 0.0014; // rows per ms
const COAST_TIME_CONSTANT_MS = 210;
const SNAP_STIFFNESS = 0.00038;
const SNAP_DAMPING = 0.038;

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

function applyRubberBand(raw: number, maxIdx: number): number {
  if (raw < 0) {
    const over = -raw;
    return -(over * 0.3) / (1 + over * 0.18);
  }
  if (raw > maxIdx) {
    const over = raw - maxIdx;
    return maxIdx + (over * 0.3) / (1 + over * 0.18);
  }
  return raw;
}

function getCylinderY(offset: number, itemHeight: number): number {
  const radius = itemHeight / SIN_ANGLE_PER_ROW;
  const clampedDeg = clamp(offset * ANGLE_PER_ROW, -74, 74);
  return Math.sin((clampedDeg * Math.PI) / 180) * radius;
}

function getWheelItemOpacity(absOffset: number, visibleRows: 3 | 5): number {
  if (absOffset <= 1) {
    // 0 -> 1.00, ±1 -> 0.54 (L1 ~3.95:1 / D1 ~5.9:1 with edge-only mask)
    return 1 - absOffset * 0.46;
  }
  if (visibleRows === 3) {
    // Compact 3-row mode fades smoothly beyond ±1
    return Math.max(0, 0.54 * (1 - (absOffset - 1) / 0.85));
  }
  if (absOffset <= 2) {
    // ±1 -> 0.54, ±2 -> 0.26 (authentic iPhone Clock cylindrical depth)
    return 0.54 - (absOffset - 1) * 0.28;
  }
  // Fade smoothly from 0.26 at ±2 to 0 at ±2.85
  return Math.max(0, 0.26 * (1 - (absOffset - 2) / 0.85));
}

function triggerWheelHaptic(): void {
  if (
    typeof navigator !== 'undefined' &&
    typeof navigator.vibrate === 'function'
  ) {
    navigator.vibrate(6);
  }
}

function prefersReducedMotionNow(): boolean {
  if (typeof window === 'undefined' || !window.matchMedia) return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export function CategoryWheelPicker({
  categories,
  selectedCategoryId,
  onSelectCategory,
  onTapCurrent,
  visibleRows,
  compact = false,
  disabled = false,
  onInteractionStart,
}: CategoryWheelPickerProps) {
  const itemHeight =
    compact && visibleRows === 3 ? COMPACT_ITEM_HEIGHT : STANDARD_ITEM_HEIGHT;
  const itemHeightRef = useRef<number>(itemHeight);
  itemHeightRef.current = itemHeight;

  const selectedIndex = Math.max(
    0,
    categories.findIndex((c) => c.id === selectedCategoryId),
  );
  const maxIdx = Math.max(0, categories.length - 1);

  const [floatIndex, setFloatIndex] = useState<number>(selectedIndex);
  const floatIndexRef = useRef<number>(selectedIndex);
  const lastCommittedIdxRef = useRef<number>(selectedIndex);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const rafRef = useRef<number | null>(null);
  const isAnimatingRef = useRef<boolean>(false);
  const targetIdxRef = useRef<number>(selectedIndex);

  // Track latest props inside RAF callbacks
  const categoriesRef = useRef<Category[]>(categories);
  categoriesRef.current = categories;
  const onSelectRef = useRef(onSelectCategory);
  onSelectRef.current = onSelectCategory;

  // Track category list identity (e.g. expense <-> income switch)
  const listSignature = categories.map((c) => c.id).join('|');
  const prevListSignatureRef = useRef<string>(listSignature);

  // Pointer drag state with 80ms sliding sample window (120Hz ProMotion smooth velocity)
  const dragRef = useRef<{
    active: boolean;
    pointerId: number | null;
    startX: number;
    startY: number;
    startFloatIndex: number;
    samples: Array<{ y: number; t: number }>;
    moved: boolean;
    caughtWhileSpinning: boolean;
  }>({
    active: false,
    pointerId: null,
    startX: 0,
    startY: 0,
    startFloatIndex: 0,
    samples: [],
    moved: false,
    caughtWhileSpinning: false,
  });

  // Desktop wheel accumulation
  const wheelAccumRef = useRef<{ delta: number; lastTime: number }>({
    delta: 0,
    lastTime: 0,
  });

  const stopAnimation = useCallback(() => {
    if (rafRef.current !== null) {
      window.cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    isAnimatingRef.current = false;
  }, []);

  const setFloatSync = useCallback((next: number) => {
    floatIndexRef.current = next;
    setFloatIndex(next);
  }, []);

  const commitIndexIfChanged = useCallback((idx: number, haptic: boolean) => {
    const cats = categoriesRef.current;
    const clamped = clamp(idx, 0, Math.max(0, cats.length - 1));
    if (clamped !== lastCommittedIdxRef.current) {
      lastCommittedIdxRef.current = clamped;
      if (haptic) triggerWheelHaptic();
      const cat = cats[clamped];
      if (cat) {
        onSelectRef.current(cat.id);
      }
    }
  }, []);

  /** Smoothly animate floatIndex to a target integer index using a critically damped magnetic spring */
  const animateToIndex = useCallback(
    (targetIdx: number, initialVelocity = 0) => {
      stopAnimation();
      const cats = categoriesRef.current;
      const clampedTarget = clamp(targetIdx, 0, Math.max(0, cats.length - 1));

      if (prefersReducedMotionNow()) {
        targetIdxRef.current = clampedTarget;
        setFloatSync(clampedTarget);
        commitIndexIfChanged(clampedTarget, true);
        return;
      }

      isAnimatingRef.current = true;
      targetIdxRef.current = clampedTarget;
      let pos = floatIndexRef.current;
      let vel = initialVelocity;
      let prevTime = performance.now();

      const step = (now: number) => {
        const dt = Math.min(32, Math.max(1, now - prevTime));
        prevTime = now;

        const force = (clampedTarget - pos) * SNAP_STIFFNESS;
        const drag = vel * SNAP_DAMPING;
        vel += (force - drag) * dt;
        pos += vel * dt;

        setFloatSync(pos);
        commitIndexIfChanged(Math.round(pos), true);

        if (
          Math.abs(clampedTarget - pos) < 0.0025 &&
          Math.abs(vel) < 0.00018
        ) {
          setFloatSync(clampedTarget);
          commitIndexIfChanged(clampedTarget, false);
          rafRef.current = null;
          isAnimatingRef.current = false;
          return;
        }

        rafRef.current = window.requestAnimationFrame(step);
      };

      rafRef.current = window.requestAnimationFrame(step);
    },
    [stopAnimation, setFloatSync, commitIndexIfChanged],
  );

  /** Momentum coasting deceleration seamlessly transitioning into magnetic integer snap */
  const startMomentumAndSnap = useCallback(
    (initialVelocity: number) => {
      stopAnimation();
      const maxValidIdx = Math.max(0, categoriesRef.current.length - 1);

      if (prefersReducedMotionNow()) {
        const nearest = clamp(Math.round(floatIndexRef.current), 0, maxValidIdx);
        targetIdxRef.current = nearest;
        setFloatSync(nearest);
        commitIndexIfChanged(nearest, true);
        return;
      }

      const startPos = floatIndexRef.current;
      const outOfBounds = startPos < 0 || startPos > maxValidIdx;
      if (outOfBounds || Math.abs(initialVelocity) <= COAST_STOP_VELOCITY) {
        animateToIndex(
          clamp(Math.round(startPos), 0, maxValidIdx),
          initialVelocity * 0.5,
        );
        return;
      }

      isAnimatingRef.current = true;
      let pos = startPos;
      let vel = clamp(initialVelocity, -MAX_VELOCITY, MAX_VELOCITY);
      let prevTime = performance.now();

      const step = (now: number) => {
        const dt = Math.min(32, Math.max(1, now - prevTime));
        prevTime = now;

        pos += vel * dt;
        vel *= Math.exp(-dt / COAST_TIME_CONSTANT_MS);

        // Soft rubber-band boundary stop
        if (pos < -0.35 || pos > maxValidIdx + 0.35) {
          const bound = pos < 0 ? 0 : maxValidIdx;
          setFloatSync(clamp(pos, -0.45, maxValidIdx + 0.45));
          animateToIndex(bound, vel * 0.25);
          return;
        }
        if (pos < 0 || pos > maxValidIdx) {
          vel *= Math.exp(-dt / 45);
        }

        setFloatSync(pos);
        commitIndexIfChanged(Math.round(pos), true);

        if (Math.abs(vel) <= COAST_STOP_VELOCITY) {
          const target = clamp(Math.round(pos), 0, maxValidIdx);
          animateToIndex(target, vel);
          return;
        }

        rafRef.current = window.requestAnimationFrame(step);
      };

      rafRef.current = window.requestAnimationFrame(step);
    },
    [stopAnimation, setFloatSync, commitIndexIfChanged, animateToIndex],
  );

  // Sync when selectedCategoryId or category list changes externally (e.g. full grid or expense/income switch)
  useEffect(() => {
    const listChanged = prevListSignatureRef.current !== listSignature;
    prevListSignatureRef.current = listSignature;

    if (dragRef.current.active) return;

    if (listChanged) {
      stopAnimation();
      lastCommittedIdxRef.current = selectedIndex;
      targetIdxRef.current = selectedIndex;
      setFloatSync(selectedIndex);
      return;
    }

    if (selectedIndex !== lastCommittedIdxRef.current) {
      lastCommittedIdxRef.current = selectedIndex;
      if (!isAnimatingRef.current) {
        stopAnimation();
        targetIdxRef.current = selectedIndex;
        setFloatSync(selectedIndex);
      }
    }
  }, [selectedIndex, listSignature, stopAnimation, setFloatSync]);

  // Cleanup RAF on unmount
  useEffect(() => stopAnimation, [stopAnimation]);

  const handlePointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    // Strictly isolate wheel gestures from outer sheet pull-to-dismiss
    e.stopPropagation();
    if (disabled) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    if (categories.length === 0) return;

    // P0-2: Capture whether user caught a spinning wheel mid-flight
    const wasSpinning =
      isAnimatingRef.current ||
      Math.abs(floatIndexRef.current - Math.round(floatIndexRef.current)) > 0.04;

    stopAnimation();
    e.currentTarget.setPointerCapture(e.pointerId);

    const now = performance.now();
    dragRef.current = {
      active: true,
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      startFloatIndex: floatIndexRef.current,
      samples: [{ y: e.clientY, t: now }],
      moved: false,
      caughtWhileSpinning: wasSpinning,
    };
  };

  const handlePointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const state = dragRef.current;
    if (!state.active || state.pointerId !== e.pointerId) return;
    e.stopPropagation();

    // Lock stationary when only 1 category exists
    if (categories.length <= 1) return;

    const dx = e.clientX - state.startX;
    const dy = e.clientY - state.startY;
    if (!state.moved && Math.hypot(dx, dy) >= DRAG_THRESHOLD_PX) {
      state.moved = true;
      onInteractionStart?.();
    }
    if (!state.moved) return;

    const now = performance.now();
    // P1-3: Sliding 80ms sample window for crisp 120Hz ProMotion flick velocity
    state.samples.push({ y: e.clientY, t: now });
    const cutoff = now - VELOCITY_WINDOW_MS;
    while (state.samples.length > 2 && state.samples[0].t < cutoff) {
      state.samples.shift();
    }

    const rawIndex = state.startFloatIndex - dy / itemHeightRef.current;
    const dampedIndex = applyRubberBand(rawIndex, maxIdx);
    setFloatSync(dampedIndex);
    commitIndexIfChanged(Math.round(dampedIndex), true);
  };

  const finishPointer = (
    e: ReactPointerEvent<HTMLDivElement>,
    cancelled: boolean,
  ) => {
    const state = dragRef.current;
    if (!state.active || state.pointerId !== e.pointerId) return;
    e.stopPropagation();

    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }

    const wasMoved = state.moved;
    const wasCaughtSpinning = state.caughtWhileSpinning;
    const now = performance.now();

    let releaseVelocity = 0;
    if (wasMoved && state.samples.length >= 2) {
      const latest = state.samples[state.samples.length - 1];
      if (now - latest.t <= 90) {
        const earliest = state.samples[0];
        const spanMs = latest.t - earliest.t;
        if (spanMs >= 6) {
          releaseVelocity =
            -(latest.y - earliest.y) / itemHeightRef.current / spanMs;
        }
      }
    }

    state.active = false;
    state.pointerId = null;
    state.moved = false;
    state.caughtWhileSpinning = false;
    state.samples = [];

    if (cancelled) {
      animateToIndex(clamp(Math.round(floatIndexRef.current), 0, maxIdx));
      return;
    }

    if (!wasMoved) {
      // P0-2: Catch-to-stop during momentum spin snaps cleanly without opening full grid
      if (wasCaughtSpinning) {
        animateToIndex(clamp(Math.round(floatIndexRef.current), 0, maxIdx));
        return;
      }

      // Stationary tap: center pill opens full 4-column Emoji picker; visible neighbor rolls into center
      const rect = containerRef.current?.getBoundingClientRect();
      if (!rect || categories.length <= 1) {
        onTapCurrent();
        return;
      }

      const relY = e.clientY - (rect.top + rect.height / 2);
      if (Math.abs(relY) <= itemHeightRef.current / 2 + 2) {
        onTapCurrent();
        return;
      }

      const maxRowRadius = visibleRows === 5 ? 2 : 1;
      const baseIdx = clamp(Math.round(floatIndexRef.current), 0, maxIdx);
      let bestOffset = 0;
      let bestDist = Math.abs(relY);

      for (let d = -maxRowRadius; d <= maxRowRadius; d++) {
        if (d === 0) continue;
        const candidateIdx = baseIdx + d;
        if (candidateIdx < 0 || candidateIdx > maxIdx) continue;
        const dist = Math.abs(relY - getCylinderY(d, itemHeightRef.current));
        if (dist < bestDist) {
          bestDist = dist;
          bestOffset = d;
        }
      }

      if (bestOffset !== 0) {
        onInteractionStart?.();
        animateToIndex(baseIdx + bestOffset);
      } else {
        onTapCurrent();
      }
      return;
    }

    startMomentumAndSnap(releaseVelocity);
  };

  const handleWheel = (e: ReactWheelEvent<HTMLDivElement>) => {
    e.stopPropagation();
    if (disabled || categories.length <= 1) return;

    const now = performance.now();
    if (now - wheelAccumRef.current.lastTime > 150) {
      wheelAccumRef.current.delta = 0;
    }
    wheelAccumRef.current.lastTime = now;
    wheelAccumRef.current.delta += e.deltaY;

    if (Math.abs(wheelAccumRef.current.delta) < WHEEL_STEP_PX) return;

    const direction = wheelAccumRef.current.delta > 0 ? 1 : -1;
    wheelAccumRef.current.delta = 0;

    const baseIdx = isAnimatingRef.current
      ? targetIdxRef.current
      : clamp(Math.round(floatIndexRef.current), 0, maxIdx);
    const nextIdx = clamp(baseIdx + direction, 0, maxIdx);
    if (nextIdx !== baseIdx) {
      onInteractionStart?.();
      animateToIndex(nextIdx);
    }
  };

  const handleKeyDown = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    if (disabled) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (categories.length <= 1) return;
      const delta = e.key === 'ArrowDown' ? 1 : -1;
      const baseIdx = isAnimatingRef.current
        ? targetIdxRef.current
        : selectedIndex;
      const nextIdx = clamp(baseIdx + delta, 0, maxIdx);
      if (nextIdx !== baseIdx) {
        onInteractionStart?.();
        animateToIndex(nextIdx);
      }
    } else if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      onTapCurrent();
    }
  };

  const activeCategory = categories[selectedIndex] ?? null;
  const containerHeight =
    visibleRows === 5
      ? HEIGHT_5_ROWS
      : compact
        ? HEIGHT_3_ROWS_COMPACT
        : HEIGHT_3_ROWS;
  const renderRadius = visibleRows === 5 ? 3.2 : 2.1;

  // P0-1: Edge-only feathering avoids double-dimming visible ±1 / ±2 rows
  const maskGradient =
    visibleRows === 5
      ? 'linear-gradient(to bottom, transparent 0%, black 11%, black 89%, transparent 100%)'
      : 'linear-gradient(to bottom, transparent 0%, black 10%, black 90%, transparent 100%)';

  return (
    <div
      ref={containerRef}
      data-category-wheel="true"
      role="listbox"
      tabIndex={disabled ? -1 : 0}
      aria-activedescendant={
        activeCategory ? `nota-wheel-opt-${activeCategory.id}` : undefined
      }
      aria-label={`分类滚轮，当前选中 ${activeCategory?.name ?? '未选择'}，上下滑动切换或轻点中央展开全部分类`}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={(e) => finishPointer(e, false)}
      onPointerCancel={(e) => finishPointer(e, true)}
      onWheel={handleWheel}
      onKeyDown={handleKeyDown}
      style={{
        height: containerHeight,
        touchAction: 'none',
        perspective: '900px',
      }}
      className="nota-wheel-stage relative w-[88%] max-w-[320px] mx-auto select-none overflow-hidden cursor-grab active:cursor-grabbing focus:outline-none focus-visible:ring-2 focus-visible:ring-black/20 dark:focus-visible:ring-white/30 rounded-[24px]"
    >
      {/* Stationary Center Highlight Pill Band (L1 tertiarySystemFill parity + D1 OLED subtle glass) */}
      <div
        aria-hidden="true"
        style={{ height: itemHeight }}
        className="nota-wheel-highlight pointer-events-none absolute inset-x-0 top-1/2 -translate-y-1/2 rounded-full bg-black/[0.065] dark:bg-white/[0.09]"
      />

      {/* 3D Cylindrical Drum Stage with Edge-Only Alpha Feather */}
      <div
        className="pointer-events-none absolute inset-0"
        style={{
          transformStyle: 'preserve-3d',
          WebkitMaskImage: maskGradient,
          maskImage: maskGradient,
        }}
      >
        {categories.map((cat, idx) => {
          const offset = idx - floatIndex;
          const absOffset = Math.abs(offset);
          if (absOffset > renderRadius) return null;

          const opacity = getWheelItemOpacity(absOffset, visibleRows);
          if (opacity <= 0.005) return null;

          const isCentered = absOffset < 0.35;
          const isRestingCenter = absOffset < 0.002;

          // P1-3: Pure 2D transform for resting center item ensures razor-sharp Retina text in WebKit
          const transform = isRestingCenter
            ? 'translate3d(0, 0, 0)'
            : `translate3d(0, ${getCylinderY(offset, itemHeight)}px, 0) rotateX(${-offset * ANGLE_PER_ROW}deg) scale(${Math.max(0.76, 1 - absOffset * 0.1)})`;

          return (
            <div
              key={cat.id}
              id={`nota-wheel-opt-${cat.id}`}
              role="option"
              aria-selected={idx === selectedIndex}
              style={{
                height: itemHeight,
                marginTop: -itemHeight / 2,
                transform,
                transformOrigin: 'center center',
                backfaceVisibility: 'hidden',
                WebkitBackfaceVisibility: 'hidden',
                opacity,
              }}
              className="absolute left-0 right-0 top-1/2 flex items-center justify-center gap-1.5 whitespace-nowrap px-4"
            >
              <CategoryIcon
                name={cat.icon}
                className={compact && visibleRows === 3 ? 'text-[16px]' : 'text-[18px]'}
              />
              <span
                className={`${
                  compact && visibleRows === 3 ? 'text-[15px]' : 'text-[16px]'
                } tracking-tight truncate max-w-[210px] ${
                  isCentered
                    ? 'font-semibold text-[var(--text-primary)]'
                    : 'font-medium text-[var(--text-primary)]'
                }`}
              >
                {cat.name}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}
