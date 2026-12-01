import { useEffect, useState } from 'react';
import { getSkyThemeForDate, type SkyThemeColors } from '../core/skyTheme';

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
          top: '26%',
          left: '-20%',
          width: '70vw',
          height: '36vh',
          transform: 'translateZ(0)',
          background: theme.blob3,
          opacity: theme.blob3Opacity,
          WebkitFilter: 'blur(85px)',
          filter: 'blur(85px)',
        }}
      />

      {/* Blob 2: Top-Right Bright Saturated Halo */}
      <div
        className="sky-blob"
        style={{
          top: '-8%',
          right: '-12%',
          width: '75vw',
          height: '38vh',
          transform: 'translateZ(0)',
          background: theme.blob2,
          opacity: theme.blob2Opacity,
          WebkitFilter: 'blur(80px)',
          filter: 'blur(80px)',
        }}
      />

      {/* Blob 4: Top-Left Deep Anchor Darkening Zone */}
      <div
        className="sky-blob"
        style={{
          top: '-10%',
          left: '-15%',
          width: '65vw',
          height: '32vh',
          transform: 'translateZ(0)',
          background: theme.blob4,
          opacity: theme.blob4Opacity,
          WebkitFilter: 'blur(65px)',
          filter: 'blur(65px)',
        }}
      />

      {/* Blob 1: Core Diagonal Creamy-White / Pastel Luminous Band */}
      <div
        className="sky-blob"
        style={{
          top: '18%',
          right: '-18%',
          width: '92vw',
          height: '42vh',
          transform: 'rotate(-16deg) translateZ(0)',
          background: `linear-gradient(135deg, ${theme.blob1Start} 0%, ${theme.blob1End} 100%)`,
          opacity: theme.blob1Opacity,
          WebkitFilter: 'blur(72px)',
          filter: 'blur(72px)',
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
