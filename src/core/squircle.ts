/**
 * Exact Apple G2-continuous corner (Squircle) SVG path builder.
 *
 * Uses the standard iOS / Figma corner-smoothing construction:
 * each corner transitions smoothly from the straight edge (curvature = 0)
 * through a cubic Bezier segment into a circular arc of radius `r`
 * (curvature = 1/r), then mirrors out to the perpendicular edge.
 *
 * Unlike CSS `corner-shape: squircle` (superellipse(2)), this preserves the
 * nominal visual corner radius by extending the tangent transition outward
 * along the straight edge (up to `(1 + smoothing) * r`, smoothly clamped to
 * `min(width, height) / 2`), and works identically on all iOS Safari versions.
 */

export const APPLE_CORNER_SMOOTHING = 0.6;

function fmt(n: number): string {
  // Trim trailing zeros while keeping sub-pixel precision for Retina displays
  return Number(n.toFixed(3)).toString();
}

export interface SquirclePathOptions {
  width: number;
  height: number;
  radius: number;
  /** Apple continuous corner smoothing ratio, default 0.6 (iOS standard). */
  smoothing?: number;
  /** Optional uniform inward inset (e.g. 0.5 for crisp 1px SVG strokes). */
  inset?: number;
}

/**
 * Compute an SVG path `d` attribute for an Apple G2-continuous rounded rectangle.
 */
export function buildAppleSquirclePath({
  width,
  height,
  radius,
  smoothing = APPLE_CORNER_SMOOTHING,
  inset = 0,
}: SquirclePathOptions): string {
  const w = width - inset * 2;
  const h = height - inset * 2;
  if (w <= 0 || h <= 0) return '';

  const ox = inset;
  const oy = inset;
  const maxR = Math.min(w, h) / 2;
  const r = Math.max(0, Math.min(radius - inset, maxR));

  if (r <= 0.01) {
    return `M ${fmt(ox)} ${fmt(oy)} H ${fmt(ox + w)} V ${fmt(oy + h)} H ${fmt(ox)} Z`;
  }

  const clampedSmoothing = Math.max(0, Math.min(1, smoothing));
  // Tangent transition extent along each straight edge, clamped to half the shorter side
  const p = Math.min((1 + clampedSmoothing) * r, maxR);
  const s = Math.max(0, Math.min(clampedSmoothing, p / r - 1));

  // When effective smoothing approaches 0 (e.g. pill or full circle where r == maxR),
  // fall back to exact circular arcs with zero continuity kink.
  if (s < 1e-4) {
    return [
      `M ${fmt(ox + r)} ${fmt(oy)}`,
      `H ${fmt(ox + w - r)}`,
      `A ${fmt(r)} ${fmt(r)} 0 0 1 ${fmt(ox + w)} ${fmt(oy + r)}`,
      `V ${fmt(oy + h - r)}`,
      `A ${fmt(r)} ${fmt(r)} 0 0 1 ${fmt(ox + w - r)} ${fmt(oy + h)}`,
      `H ${fmt(ox + r)}`,
      `A ${fmt(r)} ${fmt(r)} 0 0 1 ${fmt(ox)} ${fmt(oy + h - r)}`,
      `V ${fmt(oy + r)}`,
      `A ${fmt(r)} ${fmt(r)} 0 0 1 ${fmt(ox + r)} ${fmt(oy)}`,
      'Z',
    ].join(' ');
  }

  // Exact G2-continuous transition parameters (normalized relative to a corner at (0, 0)):
  // Horizontal edge starts curving at x = p, y = 0; joins circular arc at (ax, ay)
  // where tangent angle is theta = (pi/4) * s and curvature equals 1/r.
  const theta = (Math.PI / 4) * s;
  const sinT = Math.sin(theta);
  const cosT = Math.cos(theta);
  const L2 = r * Math.tan(theta / 2);
  const tCoord = r * (1 - sinT) + L2 * cosT;
  const L1 = (1.5 * L2 * L2) / (r * sinT);

  const c1 = Math.min(p, tCoord + L1);
  const c2 = tCoord;
  const ax = r * (1 - sinT);
  const ay = r * (1 - cosT);

  // Corner coordinates mapped clockwise around [ox, ox + w] x [oy, oy + h]:
  // Top edge -> Top-Right corner -> Right edge -> Bottom-Right corner ->
  // Bottom edge -> Bottom-Left corner -> Left edge -> Top-Left corner
  const x0 = ox;
  const y0 = oy;
  const x1 = ox + w;
  const y1 = oy + h;

  return [
    // Start at top edge after top-left transition
    `M ${fmt(x0 + p)} ${fmt(y0)}`,
    // Top straight segment
    `H ${fmt(x1 - p)}`,
    // Top-Right corner: horizontal Bezier -> circular arc -> vertical Bezier
    `C ${fmt(x1 - c1)} ${fmt(y0)} ${fmt(x1 - c2)} ${fmt(y0)} ${fmt(x1 - ax)} ${fmt(y0 + ay)}`,
    `A ${fmt(r)} ${fmt(r)} 0 0 1 ${fmt(x1 - ay)} ${fmt(y0 + ax)}`,
    `C ${fmt(x1)} ${fmt(y0 + c2)} ${fmt(x1)} ${fmt(y0 + c1)} ${fmt(x1)} ${fmt(y0 + p)}`,
    // Right straight segment
    `V ${fmt(y1 - p)}`,
    // Bottom-Right corner: vertical Bezier -> circular arc -> horizontal Bezier
    `C ${fmt(x1)} ${fmt(y1 - c1)} ${fmt(x1)} ${fmt(y1 - c2)} ${fmt(x1 - ay)} ${fmt(y1 - ax)}`,
    `A ${fmt(r)} ${fmt(r)} 0 0 1 ${fmt(x1 - ax)} ${fmt(y1 - ay)}`,
    `C ${fmt(x1 - c2)} ${fmt(y1)} ${fmt(x1 - c1)} ${fmt(y1)} ${fmt(x1 - p)} ${fmt(y1)}`,
    // Bottom straight segment
    `H ${fmt(x0 + p)}`,
    // Bottom-Left corner: horizontal Bezier -> circular arc -> vertical Bezier
    `C ${fmt(x0 + c1)} ${fmt(y1)} ${fmt(x0 + c2)} ${fmt(y1)} ${fmt(x0 + ax)} ${fmt(y1 - ay)}`,
    `A ${fmt(r)} ${fmt(r)} 0 0 1 ${fmt(x0 + ay)} ${fmt(y1 - ax)}`,
    `C ${fmt(x0)} ${fmt(y1 - c2)} ${fmt(x0)} ${fmt(y1 - c1)} ${fmt(x0)} ${fmt(y1 - p)}`,
    // Left straight segment
    `V ${fmt(y0 + p)}`,
    // Top-Left corner: vertical Bezier -> circular arc -> horizontal Bezier
    `C ${fmt(x0)} ${fmt(y0 + c1)} ${fmt(x0)} ${fmt(y0 + c2)} ${fmt(x0 + ay)} ${fmt(y0 + ax)}`,
    `A ${fmt(r)} ${fmt(r)} 0 0 1 ${fmt(x0 + ax)} ${fmt(y0 + ay)}`,
    `C ${fmt(x0 + c2)} ${fmt(y0)} ${fmt(x0 + c1)} ${fmt(y0)} ${fmt(x0 + p)} ${fmt(y0)}`,
    'Z',
  ].join(' ');
}

/**
 * Generate a data-URI SVG mask string for fixed-size squircle elements (e.g. Emoji badges).
 */
export function buildSquircleMaskDataUri(
  width: number,
  height: number,
  radius: number,
  smoothing = APPLE_CORNER_SMOOTHING,
): string {
  const path = buildAppleSquirclePath({ width, height, radius, smoothing });
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}"><path fill="#000" d="${path}"/></svg>`;
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
}
