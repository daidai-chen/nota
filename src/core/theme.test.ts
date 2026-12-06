import { describe, expect, it } from 'vitest';
import {
  THEME_CANVAS_COLORS,
  THEME_MODE_STORAGE_KEY,
  applyResolvedTheme,
  loadThemeMode,
  resolveTheme,
  saveThemeMode,
  subscribeSystemThemeChange,
} from './theme';

function createMemoryStorage(initial: Record<string, string> = {}) {
  const map = new Map<string, string>(Object.entries(initial));
  return {
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => {
      map.set(key, value);
    },
    dump: () => Object.fromEntries(map.entries()),
  };
}

function createFakeDocument() {
  const classes = new Set<string>();
  const rootAttrs = new Map<string, string>();
  const metas = new Map<string, Map<string, string>>([
    ['theme-color', new Map([['content', '#F2F2F7']])],
    ['color-scheme', new Map([['content', 'light dark']])],
    [
      'apple-mobile-web-app-status-bar-style',
      new Map([['content', 'default']]),
    ],
  ]);

  const makeMetaHandle = (name: string) => ({
    setAttribute: (k: string, v: string) => {
      metas.get(name)?.set(k, v);
    },
    getAttribute: (k: string) => metas.get(name)?.get(k) ?? null,
  });

  const doc = {
    documentElement: {
      classList: {
        toggle: (cls: string, force?: boolean) => {
          if (force === undefined) {
            if (classes.has(cls)) classes.delete(cls);
            else classes.add(cls);
          } else if (force) {
            classes.add(cls);
          } else {
            classes.delete(cls);
          }
          return classes.has(cls);
        },
        contains: (cls: string) => classes.has(cls),
      },
      setAttribute: (k: string, v: string) => rootAttrs.set(k, v),
      getAttribute: (k: string) => rootAttrs.get(k) ?? null,
      style: {
        colorScheme: '',
        backgroundColor: '',
      },
    },
    body: {
      style: {
        backgroundColor: '',
      },
    },
    head: {
      appendChild: () => {},
    },
    querySelector: (selector: string) => {
      const match = selector.match(/^meta\[name="(.+)"\]$/);
      if (!match) return null;
      const name = match[1];
      return metas.has(name) ? makeMetaHandle(name) : null;
    },
    createElement: () => makeMetaHandle('theme-color'),
  };

  return {
    doc: doc as unknown as Document,
    hasDarkClass: () => classes.has('dark'),
    getRootAttr: (k: string) => rootAttrs.get(k),
    getMetaContent: (name: string) => metas.get(name)?.get('content'),
    getRootStyle: () => doc.documentElement.style,
    getBodyStyle: () => doc.body.style,
  };
}

describe('theme engine (system / light / dark)', () => {
  it('defaults to system when storage is empty or invalid', () => {
    const empty = createMemoryStorage();
    expect(loadThemeMode(empty)).toBe('system');

    const invalid = createMemoryStorage({
      [THEME_MODE_STORAGE_KEY]: 'sepia',
    });
    expect(loadThemeMode(invalid)).toBe('system');
  });

  it('persists and reloads all three ThemeMode values', () => {
    const storage = createMemoryStorage();

    saveThemeMode('light', storage);
    expect(loadThemeMode(storage)).toBe('light');

    saveThemeMode('dark', storage);
    expect(loadThemeMode(storage)).toBe('dark');

    saveThemeMode('system', storage);
    expect(loadThemeMode(storage)).toBe('system');
    expect(storage.dump()[THEME_MODE_STORAGE_KEY]).toBe('system');
  });

  it('resolves light, dark, and system modes accurately', () => {
    expect(resolveTheme('light', true)).toBe('light');
    expect(resolveTheme('light', false)).toBe('light');
    expect(resolveTheme('dark', false)).toBe('dark');
    expect(resolveTheme('dark', true)).toBe('dark');
    expect(resolveTheme('system', false)).toBe('light');
    expect(resolveTheme('system', true)).toBe('dark');
  });

  it('synchronizes html dark class, data-theme, color-scheme, body bg, and theme-color meta', () => {
    const fake = createFakeDocument();

    applyResolvedTheme('dark', fake.doc);
    expect(fake.hasDarkClass()).toBe(true);
    expect(fake.getRootAttr('data-theme')).toBe('dark');
    expect(fake.getRootStyle().colorScheme).toBe('dark');
    expect(fake.getRootStyle().backgroundColor).toBe(THEME_CANVAS_COLORS.dark);
    expect(fake.getBodyStyle().backgroundColor).toBe('#000000');
    expect(fake.getMetaContent('theme-color')).toBe('#000000');
    expect(fake.getMetaContent('color-scheme')).toBe('dark');
    expect(fake.getMetaContent('apple-mobile-web-app-status-bar-style')).toBe(
      'black-translucent',
    );

    applyResolvedTheme('light', fake.doc);
    expect(fake.hasDarkClass()).toBe(false);
    expect(fake.getRootAttr('data-theme')).toBe('light');
    expect(fake.getRootStyle().colorScheme).toBe('light');
    expect(fake.getRootStyle().backgroundColor).toBe(THEME_CANVAS_COLORS.light);
    expect(fake.getBodyStyle().backgroundColor).toBe('#F2F2F7');
    expect(fake.getMetaContent('theme-color')).toBe('#F2F2F7');
    expect(fake.getMetaContent('color-scheme')).toBe('light');
    expect(fake.getMetaContent('apple-mobile-web-app-status-bar-style')).toBe(
      'default',
    );
  });

  it('subscribes to and unsubscribes from prefers-color-scheme media changes', () => {
    const listeners = new Set<(e: MediaQueryListEvent) => void>();
    const fakeMatchMedia = () =>
      ({
        matches: false,
        addEventListener: (_type: string, fn: (e: MediaQueryListEvent) => void) =>
          listeners.add(fn),
        removeEventListener: (
          _type: string,
          fn: (e: MediaQueryListEvent) => void,
        ) => listeners.delete(fn),
      }) as unknown as MediaQueryList;

    const observed: boolean[] = [];
    const unsubscribe = subscribeSystemThemeChange(
      (prefersDark) => observed.push(prefersDark),
      fakeMatchMedia,
    );

    listeners.forEach((fn) => fn({ matches: true } as MediaQueryListEvent));
    listeners.forEach((fn) => fn({ matches: false } as MediaQueryListEvent));
    expect(observed).toEqual([true, false]);

    unsubscribe();
    expect(listeners.size).toBe(0);
  });
});
