import { useEffect } from 'react';
import { Check, ChevronLeft } from 'lucide-react';
import type { ThemeMode } from '../core/theme';
import { SquircleSurface } from './SquircleSurface';

export const THEME_OPTIONS: readonly { value: ThemeMode; label: string }[] = [
  { value: 'system', label: '跟随系统' },
  { value: 'light', label: '浅色' },
  { value: 'dark', label: '深色' },
];

export function getThemeModeLabel(mode: ThemeMode): string {
  return THEME_OPTIONS.find((opt) => opt.value === mode)?.label ?? '跟随系统';
}

interface ThemeSettingsViewProps {
  themeMode: ThemeMode;
  onChangeThemeMode: (mode: ThemeMode) => void;
  onBack: () => void;
}

/**
 * Minimalist iOS-style "外观" secondary single-select view.
 * Changes take effect immediately and persist without requiring an app restart.
 */
export function ThemeSettingsView({
  themeMode,
  onChangeThemeMode,
  onBack,
}: ThemeSettingsViewProps) {
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onBack();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onBack]);

  return (
    <div className="w-full">
      {/* Minimalist Top Bar: 44x44px hit-expanded circular back button + centered title */}
      <header className="pt-3 mb-5">
        <div className="relative flex items-center justify-center h-11 w-full">
          <button
            type="button"
            onClick={onBack}
            aria-label="返回设置"
            className="liquid-glass-circle-btn absolute left-0 top-1/2 -translate-y-1/2 before:content-[''] before:absolute before:-inset-0.5 w-10 h-10 rounded-full flex items-center justify-center text-[var(--text-primary)] active:scale-95 transition-transform duration-150 focus:outline-none focus-visible:ring-2 focus-visible:ring-black/25 dark:focus-visible:ring-white/35"
          >
            <ChevronLeft
              className="w-5 h-5 -translate-x-[0.5px]"
              strokeWidth={2}
              aria-hidden="true"
            />
          </button>

          <h1 className="text-[17px] font-medium tracking-tight text-[var(--text-primary)]">
            外观
          </h1>
        </div>
      </header>

      {/* Single-select Inset Grouped G2 Squircle Card */}
      <SquircleSurface radius={26} clipContent>
        <div role="radiogroup" aria-label="外观模式">
          {THEME_OPTIONS.map((opt, index) => {
            const selected = themeMode === opt.value;
            return (
              <div key={opt.value}>
                {index > 0 && (
                  <div
                    aria-hidden="true"
                    className="settings-inset-divider ml-4 h-[0.5px] bg-black/[0.08] dark:bg-white/[0.08]"
                  />
                )}
                <button
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  onClick={() => onChangeThemeMode(opt.value)}
                  className="w-full min-h-[54px] px-4 py-2.5 flex items-center justify-between gap-3 text-left transition-colors duration-150 active:bg-black/[0.04] dark:active:bg-white/[0.06] focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-black/25 dark:focus-visible:ring-white/35"
                >
                  <span className="text-[15.5px] font-normal text-[var(--text-primary)] leading-snug">
                    {opt.label}
                  </span>
                  {selected && (
                    <Check
                      className="w-[18px] h-[18px] text-[var(--text-primary)] shrink-0"
                      strokeWidth={2.2}
                      aria-hidden="true"
                    />
                  )}
                </button>
              </div>
            );
          })}
        </div>
      </SquircleSurface>
    </div>
  );
}
