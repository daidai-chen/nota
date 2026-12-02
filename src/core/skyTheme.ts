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
const DEFAULT_FALLBACK_MINUTE = 1170; // 19:30 日落蓝调

/**
 * 8-node 24-hour macOS Catalina continuous skylight keyframes (sorted by minute of day).
 */
export const SKY_KEYFRAMES: readonly SkyKeyframe[] = [
  {
    minute: 330, // 05:30 破晓晨曦
    label: '破晓晨曦',
    canvasBg: '#111224',
    themeColor: '#1C1E3B',
    blob1Start: '#E5CBE0',
    blob1End: '#B5A0CF',
    blob1Opacity: 0.72,
    blob2: '#64538F',
    blob2Opacity: 0.82,
    blob3: '#3F3D73',
    blob3Opacity: 0.78,
    blob4: '#1E1F40',
    blob4Opacity: 0.85,
    vignetteBottom: '#090A17',
    themeInk: '#1D1B38',
  },
  {
    minute: 420, // 07:00 日出金光
    label: '日出金光',
    canvasBg: '#141926',
    themeColor: '#222B40',
    blob1Start: '#F2DEC8',
    blob1End: '#CFB49E',
    blob1Opacity: 0.74,
    blob2: '#7E748A',
    blob2Opacity: 0.82,
    blob3: '#445373',
    blob3Opacity: 0.78,
    blob4: '#1F283D',
    blob4Opacity: 0.85,
    vignetteBottom: '#0B0E17',
    themeInk: '#1C2538',
  },
  {
    minute: 570, // 09:30 晴朗上午
    label: '晴朗上午',
    canvasBg: '#091926',
    themeColor: '#12324A',
    blob1Start: '#CBEBF2',
    blob1End: '#8EC4D6',
    blob1Opacity: 0.74,
    blob2: '#367B9E',
    blob2Opacity: 0.82,
    blob3: '#225475',
    blob3Opacity: 0.78,
    blob4: '#112F47',
    blob4Opacity: 0.85,
    vignetteBottom: '#050E17',
    themeInk: '#0F293D',
  },
  {
    minute: 750, // 12:30 正午艳阳
    label: '正午艳阳',
    canvasBg: '#081526',
    themeColor: '#102B4A',
    blob1Start: '#DCF0FA',
    blob1End: '#9AC5E3',
    blob1Opacity: 0.76,
    blob2: '#3477B5',
    blob2Opacity: 0.84,
    blob3: '#225082',
    blob3Opacity: 0.78,
    blob4: '#102845',
    blob4Opacity: 0.86,
    vignetteBottom: '#050D17',
    themeInk: '#0E233D',
  },
  {
    minute: 930, // 15:30 午后暖阳
    label: '午后暖阳',
    canvasBg: '#101726',
    themeColor: '#1E2A42',
    blob1Start: '#EFE2CE',
    blob1End: '#C9B7A1',
    blob1Opacity: 0.74,
    blob2: '#69738F',
    blob2Opacity: 0.8,
    blob3: '#3B4C6E',
    blob3Opacity: 0.78,
    blob4: '#1B263D',
    blob4Opacity: 0.85,
    vignetteBottom: '#090D17',
    themeInk: '#192438',
  },
  {
    minute: 1050, // 17:30 金色黄昏
    label: '金色黄昏',
    canvasBg: '#170F1C',
    themeColor: '#291B33',
    blob1Start: '#F2D3C2',
    blob1End: '#CFA098',
    blob1Opacity: 0.74,
    blob2: '#8F5370',
    blob2Opacity: 0.82,
    blob3: '#543B69',
    blob3Opacity: 0.78,
    blob4: '#261833',
    blob4Opacity: 0.86,
    vignetteBottom: '#0D0810',
    themeInk: '#291828',
  },
  {
    minute: 1170, // 19:30 日落蓝调
    label: '日落蓝调',
    canvasBg: '#0A101D',
    themeColor: '#152136',
    blob1Start: '#BFCFE3',
    blob1End: '#859EC2',
    blob1Opacity: 0.66,
    blob2: '#3B5580',
    blob2Opacity: 0.8,
    blob3: '#273B5C',
    blob3Opacity: 0.78,
    blob4: '#131E33',
    blob4Opacity: 0.88,
    vignetteBottom: '#060912',
    themeInk: '#131E30',
  },
  {
    minute: 1350, // 22:30 静谧子夜
    label: '静谧子夜',
    canvasBg: '#060912',
    themeColor: '#0C1221',
    blob1Start: '#8CA2C4',
    blob1End: '#597096',
    blob1Opacity: 0.46,
    blob2: '#243659',
    blob2Opacity: 0.72,
    blob3: '#192642',
    blob3Opacity: 0.72,
    blob4: '#0A101F',
    blob4Opacity: 0.9,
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
 * Wraps seamlessly across midnight from 22:30 (1350) to 05:30 (330).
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
    // Wrap-around segment: 22:30 (1350) -> next day 05:30 (330)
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
