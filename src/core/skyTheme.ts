export interface SkyThemeColors {
  canvasBg: string;
  themeColor: string;
  blob1Start: string;
  blob1End: string;
  blob1Opacity: number;
  blob2: string;
  blob2Opacity: number;
  blob3: string;
  blob3Opacity: number;
  blob4: string;
  blob4Opacity: number;
  vignetteBottom: string;
  themeInk: string;
}

export interface SkyKeyframe extends SkyThemeColors {
  minute: number; // 0..1439
  label: string;
}

const MINUTES_PER_DAY = 1440;
const DEFAULT_FALLBACK_MINUTE = 1170; // 19:30 蓝调入夜

/**
 * 5-node 24-hour Catalina continuous skylight keyframes (sorted by minute of day).
 */
export const SKY_KEYFRAMES: readonly SkyKeyframe[] = [
  {
    minute: 360, // 06:00 破晓晨雾
    label: '破晓晨雾',
    canvasBg: '#0A0B14',
    themeColor: '#302D56',
    blob1Start: '#DCD7F2',
    blob1End: '#B8B0DC',
    blob1Opacity: 0.85,
    blob2: '#695BA8',
    blob2Opacity: 0.72,
    blob3: '#4E4A8A',
    blob3Opacity: 0.72,
    blob4: '#282856',
    blob4Opacity: 0.74,
    vignetteBottom: '#07080F',
    themeInk: '#1A1833',
  },
  {
    minute: 720, // 12:00 晴空海岸
    label: '晴空海岸',
    canvasBg: '#07111D',
    themeColor: '#1F3E5B',
    blob1Start: '#DCEFF8',
    blob1End: '#A8D4EC',
    blob1Opacity: 0.82,
    blob2: '#3B78AC',
    blob2Opacity: 0.72,
    blob3: '#2B5B87',
    blob3Opacity: 0.72,
    blob4: '#1C3A59',
    blob4Opacity: 0.74,
    vignetteBottom: '#050C14',
    themeInk: '#112438',
  },
  {
    minute: 1050, // 17:30 金色黄昏
    label: '金色黄昏',
    canvasBg: '#0F0B14',
    themeColor: '#3E2741',
    blob1Start: '#F7E3D4',
    blob1End: '#E6B39A',
    blob1Opacity: 0.8,
    blob2: '#8E4D6E',
    blob2Opacity: 0.72,
    blob3: '#4D3D7A',
    blob3Opacity: 0.72,
    blob4: '#2E2247',
    blob4Opacity: 0.74,
    vignetteBottom: '#09070D',
    themeInk: '#291826',
  },
  {
    minute: 1170, // 19:30 蓝调入夜
    label: '蓝调入夜',
    canvasBg: '#080D17',
    themeColor: '#1B293F',
    blob1Start: '#C8D6E8',
    blob1End: '#8FA7C7',
    blob1Opacity: 0.68,
    blob2: '#345074',
    blob2Opacity: 0.7,
    blob3: '#263A59',
    blob3Opacity: 0.72,
    blob4: '#19273E',
    blob4Opacity: 0.76,
    vignetteBottom: '#05080F',
    themeInk: '#121D2E',
  },
  {
    minute: 1410, // 23:30 静谧子夜
    label: '静谧子夜',
    canvasBg: '#050810',
    themeColor: '#111A2F',
    blob1Start: '#9BB3D6',
    blob1End: '#637CA6',
    blob1Opacity: 0.46,
    blob2: '#21355C',
    blob2Opacity: 0.66,
    blob3: '#192847',
    blob3Opacity: 0.65,
    blob4: '#11192E',
    blob4Opacity: 0.78,
    vignetteBottom: '#03050A',
    themeInk: '#0D1424',
  },
] as const;

function parseHex(hex: string): [number, number, number] {
  const clean = hex.replace(/^#/, '');
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return [
    Number.isFinite(r) ? r : 0,
    Number.isFinite(g) ? g : 0,
    Number.isFinite(b) ? b : 0,
  ];
}

function toHexByte(channel: number): string {
  const clamped = Math.max(0, Math.min(255, Math.round(channel)));
  return clamped.toString(16).padStart(2, '0').toUpperCase();
}

export function lerpHexColor(hexA: string, hexB: string, t: number): string {
  const ratio = Math.max(0, Math.min(1, Number.isFinite(t) ? t : 0));
  if (ratio <= 0) return hexA.toUpperCase();
  if (ratio >= 1) return hexB.toUpperCase();
  const [r1, g1, b1] = parseHex(hexA);
  const [r2, g2, b2] = parseHex(hexB);
  const r = r1 + (r2 - r1) * ratio;
  const g = g1 + (g2 - g1) * ratio;
  const b = b1 + (b2 - b1) * ratio;
  return `#${toHexByte(r)}${toHexByte(g)}${toHexByte(b)}`;
}

function lerpNumber(a: number, b: number, t: number): number {
  const ratio = Math.max(0, Math.min(1, Number.isFinite(t) ? t : 0));
  const value = a + (b - a) * ratio;
  return Math.round(value * 10000) / 10000;
}

function extractColors(kf: SkyKeyframe): SkyThemeColors {
  return {
    canvasBg: kf.canvasBg,
    themeColor: kf.themeColor,
    blob1Start: kf.blob1Start,
    blob1End: kf.blob1End,
    blob1Opacity: kf.blob1Opacity,
    blob2: kf.blob2,
    blob2Opacity: kf.blob2Opacity,
    blob3: kf.blob3,
    blob3Opacity: kf.blob3Opacity,
    blob4: kf.blob4,
    blob4Opacity: kf.blob4Opacity,
    vignetteBottom: kf.vignetteBottom,
    themeInk: kf.themeInk,
  };
}

/**
 * Compute smoothly interpolated Catalina sky theme for any minute of day (0..1439).
 * Wraps seamlessly across midnight from 23:30 (1410) to 06:00 (360).
 */
export function getSkyThemeForMinutes(minutes: number): SkyThemeColors {
  const safeMinutes = Number.isFinite(minutes)
    ? ((minutes % MINUTES_PER_DAY) + MINUTES_PER_DAY) % MINUTES_PER_DAY
    : DEFAULT_FALLBACK_MINUTE;

  const count = SKY_KEYFRAMES.length;
  const first = SKY_KEYFRAMES[0];
  const last = SKY_KEYFRAMES[count - 1];

  let from: SkyKeyframe;
  let to: SkyKeyframe;
  let t: number;

  if (safeMinutes < first.minute || safeMinutes >= last.minute) {
    // Wrap-around segment: 23:30 (1410) -> next day 06:00 (360)
    from = last;
    to = first;
    const span = MINUTES_PER_DAY - last.minute + first.minute;
    const elapsed =
      safeMinutes >= last.minute
        ? safeMinutes - last.minute
        : MINUTES_PER_DAY - last.minute + safeMinutes;
    t = elapsed / span;
  } else {
    from = first;
    to = SKY_KEYFRAMES[1];
    for (let i = 0; i < count - 1; i++) {
      const curr = SKY_KEYFRAMES[i];
      const next = SKY_KEYFRAMES[i + 1];
      if (safeMinutes >= curr.minute && safeMinutes < next.minute) {
        from = curr;
        to = next;
        break;
      }
    }
    const span = to.minute - from.minute;
    t = span > 0 ? (safeMinutes - from.minute) / span : 0;
  }

  if (t <= 0) return extractColors(from);
  if (t >= 1) return extractColors(to);

  return {
    canvasBg: lerpHexColor(from.canvasBg, to.canvasBg, t),
    themeColor: lerpHexColor(from.themeColor, to.themeColor, t),
    blob1Start: lerpHexColor(from.blob1Start, to.blob1Start, t),
    blob1End: lerpHexColor(from.blob1End, to.blob1End, t),
    blob1Opacity: lerpNumber(from.blob1Opacity, to.blob1Opacity, t),
    blob2: lerpHexColor(from.blob2, to.blob2, t),
    blob2Opacity: lerpNumber(from.blob2Opacity, to.blob2Opacity, t),
    blob3: lerpHexColor(from.blob3, to.blob3, t),
    blob3Opacity: lerpNumber(from.blob3Opacity, to.blob3Opacity, t),
    blob4: lerpHexColor(from.blob4, to.blob4, t),
    blob4Opacity: lerpNumber(from.blob4Opacity, to.blob4Opacity, t),
    vignetteBottom: lerpHexColor(from.vignetteBottom, to.vignetteBottom, t),
    themeInk: lerpHexColor(from.themeInk, to.themeInk, t),
  };
}

/**
 * Compute smoothly interpolated Catalina sky theme for a local Date instance.
 */
export function getSkyThemeForDate(date: Date = new Date()): SkyThemeColors {
  const minutes = date.getHours() * 60 + date.getMinutes();
  return getSkyThemeForMinutes(minutes);
}
