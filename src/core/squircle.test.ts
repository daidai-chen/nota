import { describe, expect, it } from 'vitest';
import {
  buildAppleSquirclePath,
  buildSquircleMaskDataUri,
} from './squircle';

describe('buildAppleSquirclePath', () => {
  it('returns empty string for non-positive dimensions', () => {
    expect(buildAppleSquirclePath({ width: 0, height: 100, radius: 24 })).toBe('');
    expect(buildAppleSquirclePath({ width: 100, height: -5, radius: 24 })).toBe('');
    expect(
      buildAppleSquirclePath({ width: 1, height: 1, radius: 10, inset: 0.5 }),
    ).toBe('');
  });

  it('produces G2-continuous Bezier + arc commands for a 36px daily card', () => {
    const path = buildAppleSquirclePath({
      width: 358,
      height: 124,
      radius: 36,
    });
    expect(path.startsWith('M 57.6 0')).toBe(true);
    expect(path.endsWith('Z')).toBe(true);
    // 8 cubic Beziers (2 per corner) and 4 circular arcs (1 per corner)
    expect(path.match(/\bC\b/g)?.length).toBe(8);
    expect(path.match(/\bA\b/g)?.length).toBe(4);
    expect(path).not.toContain('NaN');
  });

  it('smoothly clamps transition extent for a concentric 46x46 R=18 badge', () => {
    const path = buildAppleSquirclePath({
      width: 46,
      height: 46,
      radius: 18,
    });
    // p = min(1.6 * 18, 23) = 23 (exact midpoint of 46px side)
    expect(path.startsWith('M 23 0')).toBe(true);
    expect(path.match(/\bC\b/g)?.length).toBe(8);
    expect(path.match(/\bA\b/g)?.length).toBe(4);
    expect(path).not.toContain('NaN');
  });

  it('falls back cleanly to pure circular arcs for full circles (r == half width)', () => {
    const path = buildAppleSquirclePath({
      width: 44,
      height: 44,
      radius: 22,
    });
    expect(path.match(/\bC\b/g)).toBeNull();
    expect(path.match(/\bA\b/g)?.length).toBe(4);
  });

  it('supports 0.5px inset for crisp concentric hairline borders', () => {
    const strokePath = buildAppleSquirclePath({
      width: 358,
      height: 200,
      radius: 36,
      inset: 0.5,
    });
    expect(strokePath.startsWith('M 57.3 0.5')).toBe(true);
    expect(strokePath).not.toContain('NaN');
  });

  it('generates a valid encoded SVG data URI for CSS mask-image', () => {
    const uri = buildSquircleMaskDataUri(46, 46, 18);
    expect(uri.startsWith('url("data:image/svg+xml,')).toBe(true);
    expect(uri.endsWith('")')).toBe(true);
  });
});
