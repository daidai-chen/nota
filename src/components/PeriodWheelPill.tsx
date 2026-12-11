import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';

export interface PeriodWheelPillProps {
  /** Current integer index within [minIndex, maxIndex] */
  valueIndex: number;
  /** Minimum selectable index (inclusive) */
  minIndex: number;
  /** Maximum selectable index (inclusive) */
  maxIndex: number;
  /** Format any integer index into a display label */
  formatLabel: (index: number) => string;
  /** Called whenever the active integer index changes */
  onChangeIndex: (nextIndex: number) => void;
  /** Resets wheel position cleanly when switching dimension (e.g. month -> week) */
  scopeKey: string;
  /** Accessible labels */
  ariaLabel: string;
  prevAriaLabel: string;
  nextAriaLabel: string;
  /** Minimum width class for the center drum viewport */
  minWidthClassName?: string;
  /** Maximum width class for the center drum viewport */
  maxWidthClassName?: string;
  /** Typography class for the wheel label */
  labelClassName?: string;
}

const PILL_HEIGHT = 46;
const DRAG_STEP_PX = 56;
const ANGLE_PER_STEP = 56;
const ANGLE_PER_STEP_RAD = (ANGLE_PER_STEP * Math.PI) / 180;
const SIN_ANGLE_PER_STEP = Math.sin(ANGLE_PER_STEP_RAD);
const HORIZONTAL_DRUM_HALF_SPAN = 64;

const VELOCITY_WINDOW_MS = 80;
const MAX_VELOCITY = 0.022; // steps per ms
const COAST_STOP_VELOCITY = 0.0014; // steps per ms
const COAST_TIME_CONSTANT_MS = 190;
const SNAP_STIFFNESS = 0.00042;
const SNAP_DAMPING = 0.04;
const WHEEL_STEP_PX = 28;

const HORIZONTAL_EDGE_FEATHER_MASK =
  'linear-gradient(to right, transparent 0%, black 10%, black 90%, transparent 100%)';

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

function applyRubberBand(raw: number, minIdx: number, maxIdx: number): number {
  if (raw < minIdx) {
    const over = minIdx - raw;
    return minIdx - (over * 0.28) / (1 + over * 0.22);
  }
  if (raw > maxIdx) {
    const over = raw - maxIdx;
    return maxIdx + (over * 0.28) / (1 + over * 0.22);
  }
  return raw;
}

function getCylinderX(offset: number): number {
  const radius = HORIZONTAL_DRUM_HALF_SPAN / SIN_ANGLE_PER_STEP;
  const clampedDeg = clamp(offset * ANGLE_PER_STEP, -82, 82);
  return Math.sin((clampedDeg * Math.PI) / 180) * radius;
}

function triggerWheelHaptic(): void {
  if (
    typeof navigator !== 'undefined' &&
    typeof navigator.vibrate === 'function'
  ) {
    try {
      navigator.vibrate(6);
    } catch {
      // Ignore environments without Vibration API
    }
  }
}

function prefersReducedMotionNow(): boolean {
  if (typeof window === 'undefined' || !window.matchMedia) return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/**
 * Single-slot iPhone-style horizontal 3D cylindrical period wheel housed in a tactile glass capsule.
 * At rest, strictly displays only the active period (no adjacent dates peeking on left/right).
 * Supports horizontal touch drag with 120Hz inertial momentum, magnetic detent snapping,
 * boundary rubber-banding, trackpad/mouse wheel scrolling, keyboard arrows, and ‹ / › spin buttons.
 */
export function PeriodWheelPill({
  valueIndex,
  minIndex,
  maxIndex,
  formatLabel,
  onChangeIndex,
  scopeKey,
  ariaLabel,
  prevAriaLabel,
  nextAriaLabel,
  minWidthClassName = 'min-w-[104px]',
  maxWidthClassName = 'max-w-[180px]',
  labelClassName = 'text-[15px] font-semibold',
}: PeriodWheelPillProps) {
  const safeMin = Math.min(minIndex, maxIndex);
  const safeMax = Math.max(minIndex, maxIndex);
  const clampedValue = clamp(valueIndex, safeMin, safeMax);

  const [floatIndex, setFloatIndex] = useState<number>(clampedValue);
  const [isDragging, setIsDragging] = useState(false);
  const floatIndexRef = useRef<number>(clampedValue);
  const lastCommittedRef = useRef<number>(clampedValue);
  const targetIdxRef = useRef<number>(clampedValue);
  const isAnimatingRef = useRef<boolean>(false);
  const rafRef = useRef<number | null>(null);
  const prevScopeKeyRef = useRef<string>(scopeKey);
  const drumRef = useRef<HTMLDivElement | null>(null);

  const boundsRef = useRef({ min: safeMin, max: safeMax });
  boundsRef.current = { min: safeMin, max: safeMax };

  const onChangeRef = useRef(onChangeIndex);
  onChangeRef.current = onChangeIndex;

  const dragRef = useRef<{
    pointerId: number | null;
    active: boolean;
    verticalLocked: boolean;
    startX: number;
    startY: number;
    startFloatIndex: number;
    samples: Array<{ x: number; t: number }>;
  }>({
    pointerId: null,
    active: false,
    verticalLocked: false,
    startX: 0,
    startY: 0,
    startFloatIndex: clampedValue,
    samples: [],
  });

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

  const commitIfChanged = useCallback((idx: number, haptic: boolean) => {
    const { min, max } = boundsRef.current;
    const clamped = clamp(idx, min, max);
    if (clamped !== lastCommittedRef.current) {
      lastCommittedRef.current = clamped;
      if (haptic) triggerWheelHaptic();
      onChangeRef.current(clamped);
    }
  }, []);

  const animateToIndex = useCallback(
    (targetIdx: number, initialVelocity = 0) => {
      stopAnimation();
      const { min, max } = boundsRef.current;
      const clampedTarget = clamp(targetIdx, min, max);

      if (prefersReducedMotionNow()) {
        targetIdxRef.current = clampedTarget;
        setFloatSync(clampedTarget);
        commitIfChanged(clampedTarget, true);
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
        commitIfChanged(Math.round(pos), true);

        if (
          Math.abs(clampedTarget - pos) < 0.0025 &&
          Math.abs(vel) < 0.00018
        ) {
          setFloatSync(clampedTarget);
          commitIfChanged(clampedTarget, false);
          rafRef.current = null;
          isAnimatingRef.current = false;
          return;
        }

        rafRef.current = window.requestAnimationFrame(step);
      };

      rafRef.current = window.requestAnimationFrame(step);
    },
    [stopAnimation, setFloatSync, commitIfChanged],
  );

  const coastThenSnap = useCallback(
    (initialVelocity: number) => {
      stopAnimation();
      if (prefersReducedMotionNow()) {
        const { min, max } = boundsRef.current;
        const snapped = clamp(Math.round(floatIndexRef.current), min, max);
        targetIdxRef.current = snapped;
        setFloatSync(snapped);
        commitIfChanged(snapped, true);
        return;
      }

      isAnimatingRef.current = true;
      let pos = floatIndexRef.current;
      let vel = clamp(initialVelocity, -MAX_VELOCITY, MAX_VELOCITY);
      let prevTime = performance.now();

      const step = (now: number) => {
        const dt = Math.min(32, Math.max(1, now - prevTime));
        prevTime = now;
        const { min, max } = boundsRef.current;

        const decay = Math.exp(-dt / COAST_TIME_CONSTANT_MS);
        vel *= decay;
        pos += vel * dt;

        if (pos < min || pos > max) {
          const boundedTarget = pos < min ? min : max;
          setFloatSync(applyRubberBand(pos, min, max));
          commitIfChanged(boundedTarget, true);
          animateToIndex(boundedTarget, vel * 0.22);
          return;
        }

        setFloatSync(pos);
        commitIfChanged(Math.round(pos), true);

        if (Math.abs(vel) < COAST_STOP_VELOCITY) {
          const snapTarget = clamp(Math.round(pos), min, max);
          animateToIndex(snapTarget, vel);
          return;
        }

        rafRef.current = window.requestAnimationFrame(step);
      };

      rafRef.current = window.requestAnimationFrame(step);
    },
    [stopAnimation, setFloatSync, commitIfChanged, animateToIndex],
  );

  // Cleanly sync when switching dimension or external value changes
  useEffect(() => {
    const scopeChanged = prevScopeKeyRef.current !== scopeKey;
    prevScopeKeyRef.current = scopeKey;

    if (scopeChanged) {
      stopAnimation();
      lastCommittedRef.current = clampedValue;
      targetIdxRef.current = clampedValue;
      setFloatSync(clampedValue);
      return;
    }

    if (dragRef.current.active) return;

    if (isAnimatingRef.current && clampedValue === lastCommittedRef.current) {
      return;
    }

    if (clampedValue !== lastCommittedRef.current) {
      lastCommittedRef.current = clampedValue;
      animateToIndex(clampedValue);
    }
  }, [scopeKey, clampedValue, stopAnimation, setFloatSync, animateToIndex]);

  useEffect(() => stopAnimation, [stopAnimation]);

  const handleStep = useCallback(
    (delta: number) => {
      const base = isAnimatingRef.current
        ? targetIdxRef.current
        : Math.round(floatIndexRef.current);
      const { min, max } = boundsRef.current;
      const next = clamp(base + delta, min, max);
      if (next === base && !isAnimatingRef.current) return;
      animateToIndex(next);
    },
    [animateToIndex],
  );

  const handlePointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    if (safeMin === safeMax) return;
    stopAnimation();
    const now = performance.now();
    dragRef.current = {
      pointerId: e.pointerId,
      active: e.pointerType === 'mouse',
      verticalLocked: false,
      startX: e.clientX,
      startY: e.clientY,
      startFloatIndex: floatIndexRef.current,
      samples: [{ x: e.clientX, t: now }],
    };
    if (e.pointerType === 'mouse') {
      e.currentTarget.setPointerCapture(e.pointerId);
      setIsDragging(true);
    }
  };

  const handlePointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const d = dragRef.current;
    if (d.pointerId !== e.pointerId || d.verticalLocked) return;

    const dx = e.clientX - d.startX;
    const dy = e.clientY - d.startY;

    if (!d.active) {
      if (Math.abs(dy) > 10 && Math.abs(dy) > Math.abs(dx) * 1.2) {
        d.verticalLocked = true;
        return;
      }
      if (Math.abs(dx) < 4) return;
      d.active = true;
      setIsDragging(true);
      e.currentTarget.setPointerCapture(e.pointerId);
    }

    const now = performance.now();
    d.samples.push({ x: e.clientX, t: now });
    const cutoff = now - VELOCITY_WINDOW_MS;
    while (d.samples.length > 2 && d.samples[0].t < cutoff) {
      d.samples.shift();
    }

    // Swiping LEFT (dx < 0) advances toward newer periods; swiping RIGHT (dx > 0) pulls older periods in
    const raw = d.startFloatIndex - dx / DRAG_STEP_PX;
    const { min, max } = boundsRef.current;
    const banded = applyRubberBand(raw, min, max);
    setFloatSync(banded);
    commitIfChanged(Math.round(clamp(raw, min, max)), true);
  };

  const finishPointer = (
    e: ReactPointerEvent<HTMLDivElement>,
    cancelled: boolean,
  ) => {
    const d = dragRef.current;
    if (d.pointerId !== e.pointerId) return;

    const wasActive = d.active;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    d.pointerId = null;
    d.active = false;
    d.verticalLocked = false;
    setIsDragging(false);

    if (!wasActive) return;

    if (cancelled) {
      animateToIndex(Math.round(floatIndexRef.current));
      return;
    }

    const samples = d.samples;
    let velocity = 0;
    if (samples.length >= 2) {
      const first = samples[0];
      const last = samples[samples.length - 1];
      const dt = last.t - first.t;
      if (dt > 4) {
        velocity = -((last.x - first.x) / DRAG_STEP_PX) / dt;
      }
    }

    const { min, max } = boundsRef.current;
    if (floatIndexRef.current < min || floatIndexRef.current > max) {
      animateToIndex(clamp(Math.round(floatIndexRef.current), min, max));
      return;
    }

    if (Math.abs(velocity) > COAST_STOP_VELOCITY * 1.6) {
      coastThenSnap(velocity);
    } else {
      animateToIndex(clamp(Math.round(floatIndexRef.current), min, max));
    }
  };

  useEffect(() => {
    const el = drumRef.current;
    if (!el) return;

    const onWheelNative = (e: WheelEvent) => {
      const { min, max } = boundsRef.current;
      if (min === max) return;
      const primaryDelta =
        Math.abs(e.deltaX) >= Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
      if (Math.abs(primaryDelta) < 0.5) return;
      e.preventDefault();
      const now = performance.now();
      if (now - wheelAccumRef.current.lastTime > 160) {
        wheelAccumRef.current.delta = 0;
      }
      wheelAccumRef.current.lastTime = now;
      wheelAccumRef.current.delta += primaryDelta;

      if (Math.abs(wheelAccumRef.current.delta) >= WHEEL_STEP_PX) {
        const steps = Math.trunc(wheelAccumRef.current.delta / WHEEL_STEP_PX);
        wheelAccumRef.current.delta -= steps * WHEEL_STEP_PX;
        handleStep(steps);
      }
    };

    el.addEventListener('wheel', onWheelNative, { passive: false });
    return () => el.removeEventListener('wheel', onWheelNative);
  }, [handleStep]);

  const handleKeyDown = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
      e.preventDefault();
      handleStep(-1);
    } else if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
      e.preventDefault();
      handleStep(1);
    }
  };

  const canGoPrev = clampedValue > safeMin;
  const canGoNext = clampedValue < safeMax;
  const isRolling =
    isDragging || Math.abs(floatIndex - Math.round(floatIndex)) > 0.002;

  // Render strictly the visible center ± 1 indices on the horizontal 3D drum
  const baseIdx = Math.floor(floatIndex);
  const candidateIndices: number[] = [];
  for (let idx = baseIdx - 1; idx <= baseIdx + 2; idx++) {
    if (idx >= safeMin && idx <= safeMax) {
      candidateIndices.push(idx);
    }
  }

  return (
    <div className="nota-glass-pill h-[46px] rounded-full px-1 inline-flex items-center gap-0.5 max-w-full">
      <button
        type="button"
        aria-label={prevAriaLabel}
        disabled={!canGoPrev}
        onClick={() => handleStep(-1)}
        className={`relative before:content-[''] before:absolute before:-inset-1 w-9 h-9 rounded-full flex items-center justify-center transition-all duration-150 shrink-0 ${
          canGoPrev
            ? 'text-[var(--text-primary)] active:scale-90 active:bg-black/[0.06] dark:active:bg-white/[0.1]'
            : 'text-[var(--text-tertiary)] opacity-35 cursor-not-allowed'
        }`}
      >
        <ChevronLeft className="w-4 h-4" strokeWidth={2.1} />
      </button>

      {/* Single-Slot Horizontal 3D Cylindrical Drum Viewport (no adjacent dates peeking on left/right) */}
      <div
        ref={drumRef}
        role="spinbutton"
        tabIndex={0}
        aria-label={ariaLabel}
        aria-valuemin={safeMin}
        aria-valuemax={safeMax}
        aria-valuenow={clampedValue}
        aria-valuetext={formatLabel(clampedValue)}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={(e) => finishPointer(e, false)}
        onPointerCancel={(e) => finishPointer(e, true)}
        onKeyDown={handleKeyDown}
        style={{
          height: PILL_HEIGHT,
          touchAction: 'pan-y',
          perspective: '600px',
        }}
        className={`relative ${minWidthClassName} ${maxWidthClassName} px-3 overflow-hidden select-none cursor-ew-resize active:cursor-grabbing focus:outline-none focus-visible:ring-2 focus-visible:ring-black/20 dark:focus-visible:ring-white/30 rounded-full`}
      >
        <div
          className="pointer-events-none absolute inset-0"
          style={{
            transformStyle: 'preserve-3d',
            WebkitMaskImage: isRolling ? HORIZONTAL_EDGE_FEATHER_MASK : 'none',
            maskImage: isRolling ? HORIZONTAL_EDGE_FEATHER_MASK : 'none',
          }}
        >
          {candidateIndices.map((idx) => {
            const offset = idx - floatIndex;
            const absOffset = Math.abs(offset);
            if (absOffset > 1.15) return null;

            const isRestingCenter = absOffset < 0.002;
            const opacity = isRestingCenter
              ? 1
              : Math.max(0, 1 - absOffset * 1.06);
            if (opacity <= 0.005) return null;

            // Pure 2D transform at rest for razor-sharp Retina typography in WebKit
            const transform = isRestingCenter
              ? 'translate3d(0, 0, 0)'
              : `translate3d(${getCylinderX(offset)}px, 0, 0) rotateY(${offset * ANGLE_PER_STEP}deg) scale(${Math.max(0.82, 1 - absOffset * 0.16)})`;

            return (
              <div
                key={idx}
                aria-hidden={!isRestingCenter && idx !== clampedValue}
                style={{
                  height: PILL_HEIGHT,
                  marginTop: -PILL_HEIGHT / 2,
                  transform,
                  transformOrigin: 'center center',
                  backfaceVisibility: 'hidden',
                  WebkitBackfaceVisibility: 'hidden',
                  opacity,
                }}
                className="absolute inset-x-0 top-1/2 flex items-center justify-center whitespace-nowrap"
              >
                <span className={`${labelClassName} text-[var(--text-primary)] tracking-tight tabular-nums leading-none truncate`}>
                  {formatLabel(idx)}
                </span>
              </div>
            );
          })}
        </div>
      </div>

      <button
        type="button"
        aria-label={nextAriaLabel}
        disabled={!canGoNext}
        onClick={() => handleStep(1)}
        className={`relative before:content-[''] before:absolute before:-inset-1 w-9 h-9 rounded-full flex items-center justify-center transition-all duration-150 shrink-0 ${
          canGoNext
            ? 'text-[var(--text-primary)] active:scale-90 active:bg-black/[0.06] dark:active:bg-white/[0.1]'
            : 'text-[var(--text-tertiary)] opacity-35 cursor-not-allowed'
        }`}
      >
        <ChevronRight className="w-4 h-4" strokeWidth={2.1} />
      </button>
    </div>
  );
}
