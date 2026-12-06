export type ThemeMode = 'system' | 'light' | 'dark';
export type ResolvedTheme = 'light' | 'dark';

export const THEME_MODE_STORAGE_KEY = 'minimal_ledger_v1_theme_mode';

export const THEME_CANVAS_COLORS: Record<ResolvedTheme, string> = {
  light: '#F2F2F7',
  dark: '#000000',
};

export function isThemeMode(value: unknown): value is ThemeMode {
  return value === 'system' || value === 'light' || value === 'dark';
}

export function loadThemeMode(
  storage?: Pick<Storage, 'getItem'> | null,
): ThemeMode {
  const target =
    storage !== undefined
      ? storage
      : typeof window !== 'undefined'
        ? window.localStorage
        : null;
  if (!target) return 'system';
  try {
    const raw = target.getItem(THEME_MODE_STORAGE_KEY);
    return isThemeMode(raw) ? raw : 'system';
  } catch {
    return 'system';
  }
}

export function saveThemeMode(
  mode: ThemeMode,
  storage?: Pick<Storage, 'setItem'> | null,
): void {
  const target =
    storage !== undefined
      ? storage
      : typeof window !== 'undefined'
        ? window.localStorage
        : null;
  if (!target) return;
  try {
    target.setItem(THEME_MODE_STORAGE_KEY, mode);
  } catch {
    // Ignore storage quota / private mode failures
  }
}

export function getSystemPrefersDark(
  matchMediaFn?: (query: string) => MediaQueryList,
): boolean {
  const mm =
    matchMediaFn ??
    (typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia.bind(window)
      : undefined);
  if (!mm) return false;
  try {
    return Boolean(mm('(prefers-color-scheme: dark)').matches);
  } catch {
    return false;
  }
}

export function resolveTheme(
  mode: ThemeMode,
  systemPrefersDark: boolean,
): ResolvedTheme {
  if (mode === 'light') return 'light';
  if (mode === 'dark') return 'dark';
  return systemPrefersDark ? 'dark' : 'light';
}

export function applyResolvedTheme(
  resolved: ResolvedTheme,
  doc?: Document,
): void {
  const targetDoc = doc ?? (typeof document !== 'undefined' ? document : undefined);
  if (!targetDoc) return;

  const isDark = resolved === 'dark';
  const canvasColor = THEME_CANVAS_COLORS[resolved];
  const root = targetDoc.documentElement;

  if (root) {
    root.classList.toggle('dark', isDark);
    root.setAttribute('data-theme', resolved);
    root.style.colorScheme = resolved;
    root.style.backgroundColor = canvasColor;
  }

  if (targetDoc.body) {
    targetDoc.body.style.backgroundColor = canvasColor;
  }

  let themeColorMeta = targetDoc.querySelector('meta[name="theme-color"]');
  if (!themeColorMeta && targetDoc.head) {
    themeColorMeta = targetDoc.createElement('meta');
    themeColorMeta.setAttribute('name', 'theme-color');
    targetDoc.head.appendChild(themeColorMeta);
  }
  if (themeColorMeta) {
    themeColorMeta.setAttribute('content', canvasColor);
  }

  const colorSchemeMeta = targetDoc.querySelector('meta[name="color-scheme"]');
  if (colorSchemeMeta) {
    colorSchemeMeta.setAttribute('content', resolved);
  }

  const statusBarMeta = targetDoc.querySelector(
    'meta[name="apple-mobile-web-app-status-bar-style"]',
  );
  if (statusBarMeta) {
    statusBarMeta.setAttribute(
      'content',
      isDark ? 'black-translucent' : 'default',
    );
  }
}

export function subscribeSystemThemeChange(
  onChange: (prefersDark: boolean) => void,
  matchMediaFn?: (query: string) => MediaQueryList,
): () => void {
  const mm =
    matchMediaFn ??
    (typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia.bind(window)
      : undefined);
  if (!mm) return () => {};

  const mediaQuery = mm('(prefers-color-scheme: dark)');
  const handler = (event: MediaQueryListEvent) => {
    onChange(Boolean(event.matches));
  };

  if (typeof mediaQuery.addEventListener === 'function') {
    mediaQuery.addEventListener('change', handler);
    return () => mediaQuery.removeEventListener('change', handler);
  }
  if (typeof mediaQuery.addListener === 'function') {
    mediaQuery.addListener(handler);
    return () => mediaQuery.removeListener(handler);
  }
  return () => {};
}
