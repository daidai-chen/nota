import { describe, expect, it } from 'vitest';
import {
  SKY_KEYFRAMES,
  getSkyThemeForDate,
  getSkyThemeForMinutes,
} from './skyTheme';

const HEX_COLOR_RE = /^#[0-9A-F]{6}$/;

function assertValidTheme(theme: ReturnType<typeof getSkyThemeForMinutes>) {
  expect(theme.canvasBg).toMatch(HEX_COLOR_RE);
  expect(theme.themeColor).toMatch(HEX_COLOR_RE);
  expect(theme.blob1Start).toMatch(HEX_COLOR_RE);
  expect(theme.blob1End).toMatch(HEX_COLOR_RE);
  expect(theme.blob2).toMatch(HEX_COLOR_RE);
  expect(theme.blob3).toMatch(HEX_COLOR_RE);
  expect(theme.blob4).toMatch(HEX_COLOR_RE);
  expect(theme.vignetteBottom).toMatch(HEX_COLOR_RE);
  expect(theme.themeInk).toMatch(HEX_COLOR_RE);

  for (const opacity of [
    theme.blob1Opacity,
    theme.blob2Opacity,
    theme.blob3Opacity,
    theme.blob4Opacity,
  ]) {
    expect(Number.isFinite(opacity)).toBe(true);
    expect(opacity).toBeGreaterThanOrEqual(0);
    expect(opacity).toBeLessThanOrEqual(1);
  }
}

describe('skyTheme 24-hour Catalina interpolation', () => {
  it('returns exact values at all 5 keyframes', () => {
    for (const kf of SKY_KEYFRAMES) {
      const result = getSkyThemeForMinutes(kf.minute);
      expect(result.canvasBg).toBe(kf.canvasBg);
      expect(result.themeColor).toBe(kf.themeColor);
      expect(result.blob1Start).toBe(kf.blob1Start);
      expect(result.blob1End).toBe(kf.blob1End);
      expect(result.blob1Opacity).toBe(kf.blob1Opacity);
      expect(result.blob2).toBe(kf.blob2);
      expect(result.blob2Opacity).toBe(kf.blob2Opacity);
      expect(result.blob3).toBe(kf.blob3);
      expect(result.blob3Opacity).toBe(kf.blob3Opacity);
      expect(result.blob4).toBe(kf.blob4);
      expect(result.blob4Opacity).toBe(kf.blob4Opacity);
      expect(result.vignetteBottom).toBe(kf.vignetteBottom);
      expect(result.themeInk).toBe(kf.themeInk);
    }
  });

  it('interpolates smoothly between daytime keyframes without NaN', () => {
    // Midpoint between 06:00 (360) and 12:00 (720) -> 09:00 (540)
    const mid = getSkyThemeForMinutes(540);
    assertValidTheme(mid);
    expect(mid.blob1Opacity).toBeCloseTo(
      (SKY_KEYFRAMES[0].blob1Opacity + SKY_KEYFRAMES[1].blob1Opacity) / 2,
      4,
    );
    expect(mid.themeColor).not.toBe(SKY_KEYFRAMES[0].themeColor);
    expect(mid.themeColor).not.toBe(SKY_KEYFRAMES[1].themeColor);
  });

  it('wraps cleanly across midnight from 23:30 to 06:00 without NaN', () => {
    const preMidnight = getSkyThemeForMinutes(1435); // 23:55
    const midnight = getSkyThemeForMinutes(0); // 00:00
    const deepNight = getSkyThemeForMinutes(165); // 02:45 (midpoint of 23:30..06:00)
    const preDawn = getSkyThemeForMinutes(355); // 05:55

    assertValidTheme(preMidnight);
    assertValidTheme(midnight);
    assertValidTheme(deepNight);
    assertValidTheme(preDawn);

    // 23:30 -> 06:00 spans 390 minutes; 02:45 is 195 minutes past 23:30 (t = 0.5)
    expect(deepNight.blob1Opacity).toBeCloseTo(
      (SKY_KEYFRAMES[4].blob1Opacity + SKY_KEYFRAMES[0].blob1Opacity) / 2,
      4,
    );
    expect(deepNight.blob4Opacity).toBeCloseTo(
      (SKY_KEYFRAMES[4].blob4Opacity + SKY_KEYFRAMES[0].blob4Opacity) / 2,
      4,
    );
  });

  it('handles out-of-range, negative, and NaN inputs safely', () => {
    assertValidTheme(getSkyThemeForMinutes(-30));
    assertValidTheme(getSkyThemeForMinutes(1440));
    assertValidTheme(getSkyThemeForMinutes(Number.NaN));
    assertValidTheme(getSkyThemeForDate(new Date(2026, 11, 1, 20, 30)));
  });
});
