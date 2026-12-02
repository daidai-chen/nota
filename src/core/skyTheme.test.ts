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

describe('skyTheme 24-hour Catalina 8-node interpolation', () => {
  it('returns exact values at all 8 keyframes', () => {
    expect(SKY_KEYFRAMES).toHaveLength(8);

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

    // Spot-check anchor keyframes: 05:30, 12:30, 17:30, 22:30
    expect(getSkyThemeForMinutes(330)).toMatchObject({
      canvasBg: '#111224',
      themeColor: '#1C1E3B',
      blob1Start: '#E5CBE0',
      blob2: '#64538F',
      vignetteBottom: '#090A17',
      themeInk: '#1D1B38',
    });
    expect(getSkyThemeForMinutes(750)).toMatchObject({
      canvasBg: '#081526',
      themeColor: '#102B4A',
      blob1Start: '#DCF0FA',
      blob2: '#3477B5',
      vignetteBottom: '#050D17',
      themeInk: '#0E233D',
    });
    expect(getSkyThemeForMinutes(1050)).toMatchObject({
      canvasBg: '#170F1C',
      themeColor: '#291B33',
      blob1Start: '#F2D3C2',
      blob2: '#8F5370',
      vignetteBottom: '#0D0810',
      themeInk: '#291828',
    });
    expect(getSkyThemeForMinutes(1350)).toMatchObject({
      canvasBg: '#060912',
      themeColor: '#0C1221',
      blob1Start: '#8CA2C4',
      blob2: '#243659',
      vignetteBottom: '#03050A',
      themeInk: '#0D1424',
    });
  });

  it('interpolates smoothly between daytime keyframes without NaN', () => {
    // Midpoint between 09:30 (570) and 12:30 (750) -> 11:00 (660)
    const lateMorning = getSkyThemeForMinutes(660);
    assertValidTheme(lateMorning);
    expect(lateMorning.blob1Opacity).toBeCloseTo(
      (SKY_KEYFRAMES[2].blob1Opacity + SKY_KEYFRAMES[3].blob1Opacity) / 2,
      4,
    );
    expect(lateMorning.blob2Opacity).toBeCloseTo(
      (SKY_KEYFRAMES[2].blob2Opacity + SKY_KEYFRAMES[3].blob2Opacity) / 2,
      4,
    );
    expect(lateMorning.themeColor).not.toBe(SKY_KEYFRAMES[2].themeColor);
    expect(lateMorning.themeColor).not.toBe(SKY_KEYFRAMES[3].themeColor);

    // Midpoint between 17:30 (1050) and 19:30 (1170) -> 18:30 (1110)
    const twilight = getSkyThemeForMinutes(1110);
    assertValidTheme(twilight);
    expect(twilight.blob1Opacity).toBeCloseTo(
      (SKY_KEYFRAMES[5].blob1Opacity + SKY_KEYFRAMES[6].blob1Opacity) / 2,
      4,
    );
  });

  it('wraps cleanly across midnight from 22:30 to 05:30 without NaN', () => {
    const preMidnight = getSkyThemeForMinutes(1435); // 23:55
    const midnight = getSkyThemeForMinutes(0); // 00:00
    const deepNight = getSkyThemeForMinutes(120); // 02:00 (exact midpoint of 22:30..05:30)
    const preDawn = getSkyThemeForMinutes(325); // 05:25

    assertValidTheme(preMidnight);
    assertValidTheme(midnight);
    assertValidTheme(deepNight);
    assertValidTheme(preDawn);

    // 22:30 -> 05:30 spans 420 minutes; 02:00 is 210 minutes past 22:30 (t = 0.5)
    expect(deepNight.blob1Opacity).toBeCloseTo(
      (SKY_KEYFRAMES[7].blob1Opacity + SKY_KEYFRAMES[0].blob1Opacity) / 2,
      4,
    );
    expect(deepNight.blob4Opacity).toBeCloseTo(
      (SKY_KEYFRAMES[7].blob4Opacity + SKY_KEYFRAMES[0].blob4Opacity) / 2,
      4,
    );
    expect(midnight.themeColor).not.toBe(SKY_KEYFRAMES[7].themeColor);
    expect(midnight.themeColor).not.toBe(SKY_KEYFRAMES[0].themeColor);
  });

  it('handles out-of-range, negative, and NaN inputs safely', () => {
    assertValidTheme(getSkyThemeForMinutes(-30));
    assertValidTheme(getSkyThemeForMinutes(1440));
    assertValidTheme(getSkyThemeForMinutes(Number.NaN));
    assertValidTheme(getSkyThemeForDate(new Date(2026, 11, 1, 20, 30)));
  });
});
