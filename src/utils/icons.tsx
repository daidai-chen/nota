import type { CSSProperties } from 'react';

export const DEFAULT_FALLBACK_EMOJI = '📦';

export const EMOJI_FONT_FAMILY =
  "'Apple Color Emoji', 'Segoe UI Emoji', 'Noto Color Emoji', 'Twemoji Mozilla', sans-serif";

/**
 * Curated high-frequency ledger Emojis (72 items = 12 rows x 6 columns)
 * covering all 24 default expense + 8 default income Emojis plus 40 common daily icons.
 */
export const CURATED_EMOJIS = [
  // Default expense (24)
  '🍴',
  '🥤',
  '☕',
  '🍪',
  '🥑',
  '🍻',
  '🎟️',
  '🚄',
  '📱',
  '🔗',
  '⚡',
  '✂️',
  '💊',
  '🧻',
  '🛍️',
  '👕',
  '💄',
  '💰',
  '🔑',
  '🎁',
  '🌽',
  '🏋️',
  '✈️',
  '📦',
  // Default income (8)
  '💼',
  '💳',
  '🛠️',
  '🏆',
  '🧧',
  '📈',
  '🔄',
  '🪙',
  // Extended daily ledger Emojis (40)
  '🍜',
  '🍚',
  '🧋',
  '🍰',
  '🍉',
  '🍔',
  '🍣',
  '🍺',
  '🚗',
  '🚇',
  '⛽',
  '🚲',
  '🚌',
  '🚕',
  '🏠',
  '🛋️',
  '🏨',
  '💻',
  '📷',
  '🎧',
  '⌚',
  '🎮',
  '🎵',
  '🎬',
  '📚',
  '🎓',
  '🐾',
  '👶',
  '🏥',
  '🦷',
  '💈',
  '🧴',
  '👟',
  '💐',
  '🧹',
  '🏦',
  '💸',
  '🧾',
  '📮',
  '❤️',
] as const;

/**
 * Complete legacy lucide-react icon name -> native Emoji mapping table
 * ensuring 100% lossless compatibility with historical data and legacy JSON backups.
 */
export const LEGACY_ICON_TO_EMOJI: Record<string, string> = {
  // Food & Drinks
  Soup: '🍴',
  Utensils: '🍴',
  CupSoda: '🥤',
  Coffee: '☕',
  Cookie: '🍪',
  Apple: '🥑',
  Wine: '🍻',
  CakeSlice: '🍰',
  // Entertainment & Social
  Popcorn: '🎟️',
  Gamepad2: '🎟️',
  Film: '🎬',
  Music: '🎵',
  // Transport & Travel
  Car: '🚄',
  TrainFront: '🚄',
  Bus: '🚌',
  Fuel: '⛽',
  Bike: '🚲',
  Plane: '✈️',
  Hotel: '🏨',
  // Utilities, Telecom & Subscriptions
  Smartphone: '📱',
  Layers: '🔗',
  Zap: '⚡',
  // Personal Care, Health & Daily Life
  Scissors: '✂️',
  HeartPulse: '💊',
  Pill: '💊',
  ShoppingBasket: '🧻',
  ShoppingCart: '🛒',
  ShoppingBag: '🛍️',
  Shirt: '👕',
  Sparkles: '💄',
  Home: '🔑',
  Gift: '🎁',
  Dumbbell: '🏋️',
  // Study, Tech, Pets & Misc
  BookOpen: '📚',
  GraduationCap: '🎓',
  Laptop: '💻',
  Camera: '📷',
  PawPrint: '🐾',
  Heart: '❤️',
  Wrench: '🛠️',
  // Income & Finance
  Wallet: '💼',
  Banknote: '💳',
  CreditCard: '💳',
  Briefcase: '🛠️',
  Award: '🏆',
  TrendingUp: '📈',
  RotateCcw: '🔄',
  Coins: '🪙',
  PiggyBank: '💰',
  PlusCircle: '🪙',
  // Fallbacks / Other
  MoreHorizontal: '📦',
  CircleEllipsis: '📦',
  Package: '📦',
  Tag: '📦',
};

interface GraphemeSegment {
  segment: string;
}

interface GraphemeSegmenter {
  segment(input: string): Iterable<GraphemeSegment>;
}

type IntlWithSegmenter = typeof Intl & {
  Segmenter?: new (
    locales?: string | string[],
    options?: { granularity: 'grapheme' | 'word' | 'sentence' },
  ) => GraphemeSegmenter;
};

/**
 * Split a string into extended grapheme clusters using Intl.Segmenter with safe fallback.
 */
export function splitGraphemes(input: string): string[] {
  if (!input) return [];
  const intlObj = Intl as IntlWithSegmenter;
  if (typeof intlObj.Segmenter === 'function') {
    const segmenter = new intlObj.Segmenter(undefined, {
      granularity: 'grapheme',
    });
    return Array.from(segmenter.segment(input), (item) => item.segment);
  }
  return Array.from(input);
}

const EMOJI_GRAPHEME_RE =
  /\p{Extended_Pictographic}|[\u{1F1E6}-\u{1F1FF}]{2}|[#*0-9]\uFE0F?\u20E3/u;

/**
 * Returns true if the given grapheme/string represents a valid Emoji.
 */
export function isEmojiString(value: string): boolean {
  const trimmed = value.trim();
  if (!trimmed) return false;
  return EMOJI_GRAPHEME_RE.test(trimmed);
}

/**
 * Extract the latest (rightmost) complete Emoji grapheme from user input.
 * Supports VS16 (e.g. 🛍️, 🏋️, 🎟️), flags, keycaps, and ZWJ sequences.
 * Returns null if no valid Emoji is found.
 */
export function extractLatestEmoji(input: string): string | null {
  if (!input) return null;
  const graphemes = splitGraphemes(input);
  for (let i = graphemes.length - 1; i >= 0; i--) {
    const g = graphemes[i].trim();
    if (g && EMOJI_GRAPHEME_RE.test(g)) {
      return g;
    }
  }
  return null;
}

/**
 * Resolve any category icon value (native Emoji or legacy lucide-react name)
 * into a renderable native Emoji, falling back safely to '📦'.
 */
export function resolveCategoryEmoji(icon?: string | null): string {
  if (typeof icon !== 'string') return DEFAULT_FALLBACK_EMOJI;
  const trimmed = icon.trim();
  if (!trimmed) return DEFAULT_FALLBACK_EMOJI;

  const legacyMapped = LEGACY_ICON_TO_EMOJI[trimmed];
  if (legacyMapped) return legacyMapped;

  const extracted = extractLatestEmoji(trimmed);
  if (extracted) return extracted;

  return DEFAULT_FALLBACK_EMOJI;
}

export type CategoryTintKey =
  | 'sky'
  | 'amber'
  | 'mint'
  | 'lavender'
  | 'rose'
  | 'neutral';

const CATEGORY_ID_TINT: Record<string, CategoryTintKey> = {
  // Sky (dining, transit, travel, telecom, subscriptions)
  cat_exp_food: 'sky',
  cat_exp_transport: 'sky',
  cat_exp_travel: 'sky',
  cat_exp_telecom: 'sky',
  cat_exp_subscription: 'sky',
  // Amber (coffee, snacks, groceries, utilities, primary income)
  cat_exp_drink: 'amber',
  cat_exp_snack: 'amber',
  cat_exp_utilities: 'amber',
  cat_exp_grocery: 'amber',
  cat_inc_salary: 'amber',
  cat_inc_bonus: 'amber',
  cat_inc_redpacket: 'amber',
  // Mint (fruit, health, fitness, investments, allowance)
  cat_exp_fruit: 'mint',
  cat_exp_medical: 'mint',
  cat_exp_fitness: 'mint',
  cat_inc_allowance: 'mint',
  cat_inc_invest: 'mint',
  // Lavender (social, entertainment, shopping, beauty, gifts)
  cat_exp_social: 'lavender',
  cat_exp_fun: 'lavender',
  cat_exp_shopping: 'lavender',
  cat_exp_beauty: 'lavender',
  cat_exp_gift: 'lavender',
  // Rose (beverages, apparel, personal care, repayment)
  cat_exp_beverage: 'rose',
  cat_exp_clothes: 'rose',
  cat_exp_haircut: 'rose',
  cat_exp_repay: 'rose',
  // Neutral (housing, daily essentials, misc, refunds)
  cat_exp_daily: 'neutral',
  cat_exp_housing: 'neutral',
  cat_exp_other: 'neutral',
  cat_inc_parttime: 'neutral',
  cat_inc_refund: 'neutral',
  cat_inc_other: 'neutral',
};

const CUSTOM_TINT_CYCLE: readonly CategoryTintKey[] = [
  'sky',
  'amber',
  'mint',
  'lavender',
  'rose',
];

const TINT_VAR_MAP: Record<CategoryTintKey, string> = {
  sky: 'var(--tint-sky)',
  amber: 'var(--tint-amber)',
  mint: 'var(--tint-mint)',
  lavender: 'var(--tint-lavender)',
  rose: 'var(--tint-rose)',
  neutral: 'var(--tint-neutral)',
};

/**
 * Resolve a restrained Apple-grade low-saturation pastel surface token for a category badge.
 * Automatically adapts to Light, OLED Dark, and Increased Contrast via CSS custom properties.
 */
export function getCategoryBadgeBg(
  categoryId?: string | null,
  icon?: string | null,
): string {
  if (categoryId && CATEGORY_ID_TINT[categoryId]) {
    return TINT_VAR_MAP[CATEGORY_ID_TINT[categoryId]];
  }
  const seed = (categoryId || icon || '').trim();
  if (!seed) {
    return TINT_VAR_MAP.neutral;
  }
  let hash = 0;
  for (let i = 0; i < seed.length; i++) {
    hash = (hash * 31 + seed.charCodeAt(i)) | 0;
  }
  const key = CUSTOM_TINT_CYCLE[Math.abs(hash) % CUSTOM_TINT_CYCLE.length];
  return TINT_VAR_MAP[key];
}

export function CategoryIcon({
  name,
  className = 'text-[20px]',
  size,
  style,
}: {
  name?: string | null;
  className?: string;
  size?: number;
  style?: CSSProperties;
}) {
  const emoji = resolveCategoryEmoji(name);
  return (
    <span
      aria-hidden="true"
      className={`h-[1em] min-w-[1em] leading-none select-none inline-flex items-center justify-center shrink-0 ${className}`}
      style={{
        fontFamily: EMOJI_FONT_FAMILY,
        fontStyle: 'normal',
        fontWeight: 400,
        ...(size !== undefined ? { fontSize: `${size}px` } : {}),
        ...style,
      }}
    >
      {emoji}
    </span>
  );
}
