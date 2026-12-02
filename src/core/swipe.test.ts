import { describe, expect, it } from 'vitest';
import {
  SWIPE_ACTION_WIDTH,
  computeDampedSwipeOffset,
  shouldSnapSwipeOpen,
} from './swipe';

describe('swipe gesture physics', () => {
  it('tracks 1:1 within [-132, 0] and applies 0.25 rubber-band resistance beyond bounds', () => {
    expect(computeDampedSwipeOffset(0, -60)).toBe(-60);
    expect(computeDampedSwipeOffset(0, -SWIPE_ACTION_WIDTH)).toBe(
      -SWIPE_ACTION_WIDTH,
    );
    // Over-drag left by 40px -> 40 * 0.25 = 10px extra
    expect(computeDampedSwipeOffset(0, -(SWIPE_ACTION_WIDTH + 40))).toBe(
      -(SWIPE_ACTION_WIDTH + 10),
    );
    // Pull right by 40px from closed -> 10px rubber band
    expect(computeDampedSwipeOffset(0, 40)).toBe(10);
  });

  it('opens when displacement exceeds 42% even with slow release', () => {
    expect(shouldSnapSwipeOpen(-56, -0.05, false)).toBe(true);
    expect(shouldSnapSwipeOpen(-50, -0.05, false)).toBe(false);
  });

  it('opens on fast left flick once displacement passes 28%', () => {
    // 28% of 132 = 36.96px
    expect(shouldSnapSwipeOpen(-38, -0.5, false)).toBe(true);
    expect(shouldSnapSwipeOpen(-30, -0.5, false)).toBe(false);
  });

  it('closes cleanly from open state on right flick or >42% rightward drag', () => {
    expect(shouldSnapSwipeOpen(-110, 0.5, true)).toBe(false);
    expect(shouldSnapSwipeOpen(-90, 0, true)).toBe(true);
    expect(shouldSnapSwipeOpen(-70, 0, true)).toBe(false);
  });
});
