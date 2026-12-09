import {
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import {
  APPLE_CORNER_SMOOTHING,
  buildAppleSquirclePath,
} from '../core/squircle';

interface SquircleSurfaceProps {
  /** Nominal Apple continuous corner radius in CSS pixels */
  radius: number;
  /** Apple corner smoothing factor (0..1), defaults to 0.6 (iOS standard) */
  smoothing?: number;
  /** CSS color or custom property for the 1px hairline stroke */
  borderColor?: string;
  /** Clip foreground content strictly to the inner continuous squircle contour (keeps 1px border & outer shadow intact) */
  clipContent?: boolean;
  /** Padding / layout classes applied to the inner content wrapper */
  className?: string;
  /** Outer wrapper classes (margins, width, etc.) */
  outerClassName?: string;
  children: ReactNode;
}

/**
 * Dynamic-size Apple G2 continuous-curvature (Squircle) surface container.
 *
 * Renders an exact, non-distorted continuous-curvature SVG fill + concentric 1px
 * hairline stroke behind foreground content, giving true iOS continuous corners
 * on all iOS Safari versions without clipping shadows or stretching corners.
 */
export function SquircleSurface({
  radius,
  smoothing = APPLE_CORNER_SMOOTHING,
  borderColor = 'var(--surface-border)',
  clipContent = false,
  className = '',
  outerClassName = '',
  children,
}: SquircleSurfaceProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [size, setSize] = useState<{ width: number; height: number } | null>(
    null,
  );

  useLayoutEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const update = () => {
      const rect = el.getBoundingClientRect();
      const width = Math.round(rect.width * 2) / 2;
      const height = Math.round(rect.height * 2) / 2;
      if (width <= 0 || height <= 0) return;
      setSize((prev) =>
        prev && prev.width === width && prev.height === height
          ? prev
          : { width, height },
      );
    };

    update();

    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(update);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const paths = useMemo(() => {
    if (!size) return null;
    return {
      fill: buildAppleSquirclePath({
        width: size.width,
        height: size.height,
        radius,
        smoothing,
      }),
      stroke: buildAppleSquirclePath({
        width: size.width,
        height: size.height,
        radius,
        smoothing,
        inset: 0.5,
      }),
      clip: clipContent
        ? buildAppleSquirclePath({
            width: size.width,
            height: size.height,
            radius,
            smoothing,
            inset: 1,
          })
        : '',
    };
  }, [size, radius, smoothing, clipContent]);

  const hasSvg = Boolean(size && paths && paths.fill);

  return (
    <div
      ref={containerRef}
      className={`relative ${outerClassName}`}
      style={
        hasSvg
          ? undefined
          : {
              borderRadius: `${radius}px`,
              backgroundColor: 'var(--bg-surface)',
              border: `1px solid ${borderColor}`,
              boxShadow: 'var(--surface-shadow)',
            }
      }
    >
      {hasSvg && size && paths && (
        <svg
          aria-hidden="true"
          width={size.width}
          height={size.height}
          viewBox={`0 0 ${size.width} ${size.height}`}
          className="pointer-events-none select-none absolute inset-0 z-0 w-full h-full overflow-visible"
          style={{ filter: 'var(--squircle-shadow)' }}
        >
          <path d={paths.fill} fill="var(--bg-surface)" />
          <path
            d={paths.stroke}
            fill="none"
            stroke={borderColor}
            strokeWidth={1}
          />
        </svg>
      )}
      <div
        className={`relative z-10 ${className}`}
        style={
          clipContent
            ? hasSvg && paths?.clip
              ? {
                  clipPath: `path('${paths.clip}')`,
                  WebkitClipPath: `path('${paths.clip}')`,
                }
              : {
                  borderRadius: `${radius}px`,
                  overflow: 'hidden',
                }
            : undefined
        }
      >
        {children}
      </div>
    </div>
  );
}
