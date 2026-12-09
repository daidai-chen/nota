export interface DockScrollSample {
  /** Current linear scroll-driven progress in [0, 1] (0 = expanded, 1 = compact). */
  rawProgress: number;
  /** Current window.scrollY clamped >= 0. */
  scrollY: number;
  /** Last recorded scrollY clamped >= 0. */
  lastY: number;
  /** Maximum scrollable range (scrollHeight - innerHeight). */
  maxScroll: number;
  /** Most recent meaningful scroll direction. */
  lastDirection: 'up' | 'down' | null;
}

export interface DockScrollStepResult {
  rawProgress: number;
  /** Smoothstep-shaped non-linear target in [0, 1] for tactile surface-tension feel. */
  easedTarget: number;
  lastY: number;
  lastDirection: 'up' | 'down' | null;
  changed: boolean;
}

export const DOCK_TOP_DEADZONE_PX = 8;
export const DOCK_TOP_EXPAND_ZONE_PX = 36;
export const DOCK_DOWN_TRAVEL_PX = 80;
export const DOCK_UP_TRAVEL_PX = 56;
export const DOCK_BOTTOM_BOUNCE_GUARD_PX = 24;
export const DOCK_MIN_SCROLLABLE_RANGE_PX = 48;
export const DOCK_DELTA_NOISE_PX = 0.5;

export function clamp01(value: number): number {
  if (value <= 0) return 0;
  if (value >= 1) return 1;
  return value;
}

/**
 * Hermite smoothstep (3t^2 - 2t^3): adds subtle Apple-like surface tension at
 * the start of a scroll drag and a cushioned asymptotic finish at both ends.
 */
export function applyNonLinearCurve(t: number): number {
  const x = clamp01(t);
  return x * x * (3 - 2 * x);
}

/**
 * Advance continuous scroll-coupled dock progress without harsh binary cliffs.
 *
 * - Ignores micro-jitter (< 0.5px) and iOS bottom overscroll bounce recoil.
 * - Anchors smoothly back to 0 as scrollY approaches the top of the page.
 * - Expands slightly faster on upward scroll (56px) than it shrinks downward (80px)
 *   so navigation becomes immediately accessible when reversing scroll intent.
 */
export function stepDockScrollProgress(
  sample: DockScrollSample,
): DockScrollStepResult {
  const currentY = Math.max(0, sample.scrollY);
  const prevRaw = clamp01(sample.rawProgress);

  if (sample.maxScroll <= DOCK_MIN_SCROLLABLE_RANGE_PX) {
    return {
      rawProgress: 0,
      easedTarget: 0,
      lastY: currentY,
      lastDirection: null,
      changed: prevRaw !== 0,
    };
  }

  const delta = currentY - sample.lastY;

  if (currentY <= DOCK_TOP_DEADZONE_PX) {
    return {
      rawProgress: 0,
      easedTarget: 0,
      lastY: currentY,
      lastDirection: delta < -DOCK_DELTA_NOISE_PX ? 'up' : null,
      changed: prevRaw !== 0,
    };
  }

  if (Math.abs(delta) < DOCK_DELTA_NOISE_PX) {
    return {
      rawProgress: prevRaw,
      easedTarget: applyNonLinearCurve(prevRaw),
      lastY: currentY,
      lastDirection: sample.lastDirection,
      changed: false,
    };
  }

  // Guard against iOS rubber-band upward recoil at the bottom edge of the page
  if (delta < 0 && sample.maxScroll - currentY < DOCK_BOTTOM_BOUNCE_GUARD_PX) {
    return {
      rawProgress: prevRaw,
      easedTarget: applyNonLinearCurve(prevRaw),
      lastY: currentY,
      lastDirection: sample.lastDirection,
      changed: false,
    };
  }

  const direction: 'up' | 'down' = delta > 0 ? 'down' : 'up';
  let nextRaw =
    delta > 0
      ? clamp01(prevRaw + delta / DOCK_DOWN_TRAVEL_PX)
      : clamp01(prevRaw + delta / DOCK_UP_TRAVEL_PX);

  // Near top of page, cap compact progress proportionally so arriving at top always blooms to 0
  if (currentY < DOCK_TOP_EXPAND_ZONE_PX) {
    const topCap = clamp01(
      (currentY - DOCK_TOP_DEADZONE_PX) /
        (DOCK_TOP_EXPAND_ZONE_PX - DOCK_TOP_DEADZONE_PX),
    );
    nextRaw = Math.min(nextRaw, topCap);
  }

  return {
    rawProgress: nextRaw,
    easedTarget: applyNonLinearCurve(nextRaw),
    lastY: currentY,
    lastDirection: direction,
    changed: Math.abs(nextRaw - prevRaw) > 1e-4,
  };
}

/**
 * Resolve the resting detent (0 = expanded, 1 = compact) when a scroll gesture
 * pauses mid-transition, combining current progress with recent scroll intent.
 */
export function resolveDockDetent(
  rawProgress: number,
  lastDirection: 'up' | 'down' | null,
  velocityPerSec: number = 0,
): 0 | 1 {
  const clamped = clamp01(rawProgress);
  // Project ~110ms forward like Apple Fluid Interfaces gesture projection
  const projected = clamped + velocityPerSec * 0.11;

  if (lastDirection === 'down') {
    return projected >= 0.36 ? 1 : 0;
  }
  if (lastDirection === 'up') {
    return projected >= 0.64 ? 1 : 0;
  }
  return projected >= 0.5 ? 1 : 0;
}
