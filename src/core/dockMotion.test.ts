import { describe, expect, it } from 'vitest';
import {
  applyNonLinearCurve,
  DOCK_DOWN_TRAVEL_PX,
  DOCK_TOP_DEADZONE_PX,
  DOCK_UP_TRAVEL_PX,
  resolveDockDetent,
  stepDockScrollProgress,
} from './dockMotion';

describe('dockMotion', () => {
  it('applies smoothstep non-linear shaping with gentle start and finish', () => {
    expect(applyNonLinearCurve(0)).toBe(0);
    expect(applyNonLinearCurve(0.5)).toBe(0.5);
    expect(applyNonLinearCurve(1)).toBe(1);
    // Surface tension near start: eased value trails linear value
    expect(applyNonLinearCurve(0.2)).toBeLessThan(0.2);
    // Cushioned finish near end: eased value leads linear value symmetrically
    expect(applyNonLinearCurve(0.8)).toBeGreaterThan(0.8);
    expect(applyNonLinearCurve(0.2) + applyNonLinearCurve(0.8)).toBeCloseTo(
      1,
      6,
    );
  });

  it('stays expanded on short non-scrollable pages', () => {
    const res = stepDockScrollProgress({
      rawProgress: 0.4,
      scrollY: 30,
      lastY: 0,
      maxScroll: 30,
      lastDirection: null,
    });
    expect(res.rawProgress).toBe(0);
    expect(res.easedTarget).toBe(0);
    expect(res.changed).toBe(true);
  });

  it('tracks downward scroll continuously without binary jumps', () => {
    const step1 = stepDockScrollProgress({
      rawProgress: 0,
      scrollY: DOCK_TOP_DEADZONE_PX + DOCK_DOWN_TRAVEL_PX / 2,
      lastY: DOCK_TOP_DEADZONE_PX,
      maxScroll: 600,
      lastDirection: null,
    });
    expect(step1.rawProgress).toBeCloseTo(0.5, 4);
    expect(step1.easedTarget).toBeCloseTo(0.5, 4);
    expect(step1.lastDirection).toBe('down');

    const step2 = stepDockScrollProgress({
      rawProgress: step1.rawProgress,
      scrollY: DOCK_TOP_DEADZONE_PX + DOCK_DOWN_TRAVEL_PX,
      lastY: step1.lastY,
      maxScroll: 600,
      lastDirection: step1.lastDirection,
    });
    expect(step2.rawProgress).toBe(1);
    expect(step2.easedTarget).toBe(1);
  });

  it('expands faster on upward scroll than it compacts downward', () => {
    const res = stepDockScrollProgress({
      rawProgress: 1,
      scrollY: 300 - DOCK_UP_TRAVEL_PX / 2,
      lastY: 300,
      maxScroll: 600,
      lastDirection: 'down',
    });
    expect(res.rawProgress).toBeCloseTo(0.5, 4);
    expect(res.lastDirection).toBe('up');
  });

  it('ignores upward rubber-band recoil near the bottom edge', () => {
    const res = stepDockScrollProgress({
      rawProgress: 1,
      scrollY: 585,
      lastY: 598,
      maxScroll: 600,
      lastDirection: 'down',
    });
    expect(res.rawProgress).toBe(1);
    expect(res.changed).toBe(false);
  });

  it('proportionally blooms back to 0 when approaching top of page', () => {
    const res = stepDockScrollProgress({
      rawProgress: 0.9,
      scrollY: 15,
      lastY: 18,
      maxScroll: 600,
      lastDirection: 'up',
    });
    expect(res.rawProgress).toBeLessThan(0.35);

    const atTop = stepDockScrollProgress({
      rawProgress: res.rawProgress,
      scrollY: 4,
      lastY: 15,
      maxScroll: 600,
      lastDirection: 'up',
    });
    expect(atTop.rawProgress).toBe(0);
  });

  it('resolves resting detent using direction and velocity projection', () => {
    expect(resolveDockDetent(0.4, 'down', 0)).toBe(1);
    expect(resolveDockDetent(0.25, 'down', 0)).toBe(0);
    expect(resolveDockDetent(0.25, 'down', 1.4)).toBe(1);

    expect(resolveDockDetent(0.55, 'up', 0)).toBe(0);
    expect(resolveDockDetent(0.75, 'up', 0)).toBe(1);
    expect(resolveDockDetent(0.75, 'up', -1.4)).toBe(0);
  });
});
