export const SWIPE_ACTION_WIDTH = 132;
export const SWIPE_RUBBER_DAMPING = 0.25;
export const SWIPE_OPEN_DISTANCE_RATIO = 0.42;
export const SWIPE_FLICK_DISTANCE_RATIO = 0.28;
export const SWIPE_FLICK_VELOCITY_PX_MS = 0.35;

/**
 * Compute damped horizontal translation offset (in px, negative = swiped left)
 * with 1:1 tracking inside [-actionWidth, 0] and 0.25 rubber-band resistance
 * beyond -actionWidth or when pulling right past 0.
 */
export function computeDampedSwipeOffset(
  baseOffset: number,
  dx: number,
  actionWidth: number = SWIPE_ACTION_WIDTH,
  damping: number = SWIPE_RUBBER_DAMPING,
): number {
  const raw = baseOffset + dx;
  if (raw > 0) {
    return raw * damping;
  }
  if (raw < -actionWidth) {
    return -actionWidth + (raw + actionWidth) * damping;
  }
  return raw;
}

/**
 * Compute progressive iOS-style rubber-band swipe offset (negative = swiped left).
 *
 * Applies a subtle weighted tracking ratio (`inBoundsRatio`) inside [-actionWidth, 0]
 * and Apple's hyperbolic asymptotic rubber-band curve beyond bounds so over-drag
 * builds smooth, progressive tension without feeling loose or snapping abruptly.
 */
export function computeProgressiveSwipeOffset(
  baseOffset: number,
  dx: number,
  actionWidth: number = SWIPE_ACTION_WIDTH,
  inBoundsRatio: number = 0.88,
  rubberSlope: number = 0.18,
  maxOverdrag: number = 36,
): number {
  const raw = baseOffset + dx * inBoundsRatio;
  if (raw > 0) {
    return (raw * maxOverdrag * rubberSlope) / (maxOverdrag + rubberSlope * raw);
  }
  if (raw < -actionWidth) {
    const excess = -(raw + actionWidth);
    const dampedExcess =
      (excess * maxOverdrag * rubberSlope) /
      (maxOverdrag + rubberSlope * excess);
    return -actionWidth - dampedExcess;
  }
  return raw;
}

/**
 * Decide whether a swipe row should snap open or closed on pointer release,
 * combining displacement ratio (42%) with flick velocity (28% + fast left swipe).
 *
 * @param finalSignedOffset Final horizontal offset in px (negative = left).
 * @param velocityX Horizontal pointer velocity in px/ms (negative = swiping left).
 * @param startedOpen Whether the row was already open before this gesture.
 */
export function shouldSnapSwipeOpen(
  finalSignedOffset: number,
  velocityX: number,
  startedOpen: boolean,
  actionWidth: number = SWIPE_ACTION_WIDTH,
): boolean {
  const leftOffset = Math.max(0, -finalSignedOffset);

  if (startedOpen) {
    if (velocityX >= SWIPE_FLICK_VELOCITY_PX_MS) {
      return false;
    }
    if (velocityX <= -SWIPE_FLICK_VELOCITY_PX_MS) {
      return true;
    }
    return leftOffset >= actionWidth * (1 - SWIPE_OPEN_DISTANCE_RATIO);
  }

  if (leftOffset >= actionWidth * SWIPE_OPEN_DISTANCE_RATIO) {
    return true;
  }

  if (
    velocityX <= -SWIPE_FLICK_VELOCITY_PX_MS &&
    leftOffset >= actionWidth * SWIPE_FLICK_DISTANCE_RATIO
  ) {
    return true;
  }

  return false;
}
