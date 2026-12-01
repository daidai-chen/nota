import { useEffect, useState } from 'react';
import { getSkyThemeForDate, type SkyThemeColors } from '../core/skyTheme';

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace(/^#/, '').trim();
  const expanded =
    clean.length === 3
      ? clean
          .split('')
          .map((ch) => ch + ch)
          .join('')
      : clean;
  const r = parseInt(expanded.slice(0, 2), 16);
  const g = parseInt(expanded.slice(2, 4), 16);
  const b = parseInt(expanded.slice(4, 6), 16);
  return [
    Number.isFinite(r) ? r : 0,
    Number.isFinite(g) ? g : 0,
    Number.isFinite(b) ? b : 0,
  ];
}

function syncDocumentSkyTheme(theme: SkyThemeColors) {
  const root = document.documentElement;
  root.style.setProperty('--sky-canvas-bg', theme.canvasBg);
  root.style.setProperty('--sky-theme-color', theme.themeColor);
  root.style.setProperty(
    '--sky-blob-1-bg',
    `linear-gradient(135deg, ${theme.blob1Start} 0%, ${theme.blob1End} 100%)`,
  );
  root.style.setProperty('--sky-blob-1-opacity', String(theme.blob1Opacity));
  root.style.setProperty('--sky-blob-2-bg', theme.blob2);
  root.style.setProperty('--sky-blob-2-opacity', String(theme.blob2Opacity));
  root.style.setProperty('--sky-blob-3-bg', theme.blob3);
  root.style.setProperty('--sky-blob-3-opacity', String(theme.blob3Opacity));
  root.style.setProperty('--sky-blob-4-bg', theme.blob4);
  root.style.setProperty('--sky-blob-4-opacity', String(theme.blob4Opacity));
  root.style.setProperty('--sky-vignette-bottom', theme.vignetteBottom);
  root.style.setProperty('--theme-ink', theme.themeInk);

  root.style.backgroundColor = theme.themeColor;
  document.body.style.backgroundColor = theme.themeColor;

  let metaTheme = document.querySelector<HTMLMetaElement>(
    'meta[name="theme-color"]',
  );
  if (!metaTheme) {
    metaTheme = document.createElement('meta');
    metaTheme.name = 'theme-color';
    document.head.appendChild(metaTheme);
  }
  metaTheme.content = theme.themeColor;
}

export function SkyBackdrop() {
  const [theme, setTheme] = useState<SkyThemeColors>(() =>
    getSkyThemeForDate(new Date()),
  );

  useEffect(() => {
    const refresh = () => {
      const next = getSkyThemeForDate(new Date());
      setTheme(next);
      syncDocumentSkyTheme(next);
    };

    refresh();

    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        refresh();
      }
    };

    document.addEventListener('visibilitychange', onVisibilityChange);
    const timer = window.setInterval(refresh, 60_000);

    return () => {
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.clearInterval(timer);
    };
  }, []);

  const [r, g, b] = hexToRgb(theme.themeColor);
  const topBlendGradient = `linear-gradient(180deg, rgba(${r}, ${g}, ${b}, 1) 0%, rgba(${r}, ${g}, ${b}, 0.72) 28%, rgba(${r}, ${g}, ${b}, 0.25) 60%, rgba(${r}, ${g}, ${b}, 0) 100%)`;

  return (
    <div
      className="sky-backdrop fixed inset-0 -z-10 overflow-hidden pointer-events-none"
      style={{ backgroundColor: theme.canvasBg }}
      aria-hidden="true"
    >
      {/* Blob 3: Mid-Left Transition Glow */}
      <div
        className="sky-blob"
        style={{
          top: '24%',
          left: '-22%',
          width: '78vw',
          height: '42vh',
          transform: 'translateZ(0)',
          background: theme.blob3,
          opacity: theme.blob3Opacity,
          WebkitFilter: 'blur(105px)',
          filter: 'blur(105px)',
        }}
      />

      {/* Blob 2: Top-Right Soft Atmospheric Halo */}
      <div
        className="sky-blob"
        style={{
          top: '-18%',
          right: '-18%',
          width: '96vw',
          height: '54vh',
          transform: 'translateZ(0)',
          background: theme.blob2,
          opacity: theme.blob2Opacity,
          WebkitFilter: 'blur(115px)',
          filter: 'blur(115px)',
        }}
      />

      {/* Blob 4: Top-Left Soft Anchor Glow (wide, high-blur for seamless Dynamic Island transition) */}
      <div
        className="sky-blob"
        style={{
          top: '-22%',
          left: '-20%',
          width: '92vw',
          height: '52vh',
          transform: 'translateZ(0)',
          background: theme.blob4,
          opacity: theme.blob4Opacity,
          WebkitFilter: 'blur(118px)',
          filter: 'blur(118px)',
        }}
      />

      {/* Blob 1: Core Diagonal Creamy-White / Pastel Luminous Band */}
      <div
        className="sky-blob"
        style={{
          top: '21%',
          right: '-20%',
          width: '96vw',
          height: '46vh',
          transform: 'rotate(-16deg) translateZ(0)',
          background: `linear-gradient(135deg, ${theme.blob1Start} 0%, ${theme.blob1End} 100%)`,
          opacity: theme.blob1Opacity,
          WebkitFilter: 'blur(105px)',
          filter: 'blur(105px)',
        }}
      />

      {/* Top Seamless Status-Bar / Dynamic Island Blend Layer */}
      <div
        className="absolute top-0 left-0 right-0 pointer-events-none"
        style={{
          height: 'calc(env(safe-area-inset-top, 0px) + 140px)',
          background: topBlendGradient,
        }}
      />

      {/* Bottom 35% Natural Deep Vignette */}
      <div
        className="absolute inset-x-0 bottom-0 pointer-events-none"
        style={{
          height: '35%',
          background: `linear-gradient(to bottom, transparent 0%, ${theme.vignetteBottom} 100%)`,
        }}
      />

      {/* Ultra-Fine SVG Film Grain to Eliminate OLED Gradient Banding */}
      <div className="sky-grain" />
    </div>
  );
}
