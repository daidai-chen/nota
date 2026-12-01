import {
  useEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from 'react';

export type NavTab = 'home' | 'stats' | 'settings';

interface FloatingNavProps {
  activeTab: NavTab;
  onChange: (tab: NavTab) => void;
}

interface NavIconProps {
  className?: string;
  strokeWidth?: number;
}

/**
 * Refined geometric icons with harmonized 24x24 optical proportions.
 */
function HomeNavIcon({ className, strokeWidth = 1.85 }: NavIconProps) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      <path d="M18.5 7.2H5.8a2.3 2.3 0 0 1 0-4.6h10.7a1 1 0 0 1 1 1v3.6" />
      <path d="M3.5 5.2v12.8a2.5 2.5 0 0 0 2.5 2.5h12.5a2 2 0 0 0 2-2v-9.3a2 2 0 0 0-2-2H5.8" />
      <path d="M20.5 12h-3.3a1.9 1.9 0 0 0 0 3.8h3.3" />
    </svg>
  );
}

function StatsNavIcon({ className, strokeWidth = 1.85 }: NavIconProps) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      <path d="M20.8 14.5A8.8 8.8 0 1 1 9.5 3.2" />
      <path d="M21 11.2A8.8 8.8 0 0 0 12.8 3v8.2H21Z" />
    </svg>
  );
}

function SettingsNavIcon({ className, strokeWidth = 1.85 }: NavIconProps) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      <line x1="4" y1="7.5" x2="11" y2="7.5" />
      <line x1="16.5" y1="7.5" x2="20" y2="7.5" />
      <circle cx="13.75" cy="7.5" r="2.75" />
      <line x1="4" y1="16.5" x2="7.5" y2="16.5" />
      <line x1="13" y1="16.5" x2="20" y2="16.5" />
      <circle cx="10.25" cy="16.5" r="2.75" />
    </svg>
  );
}

const NAV_ITEMS: {
  id: NavTab;
  label: string;
  icon: (props: NavIconProps) => JSX.Element;
}[] = [
  { id: 'home', label: '首页', icon: HomeNavIcon },
  { id: 'stats', label: '统计', icon: StatsNavIcon },
  { id: 'settings', label: '设置', icon: SettingsNavIcon },
];

const TRACK_PADDING = 3;
const TRACK_BORDER = 1;
const NAV_WIDTH = 228;
const DEFAULT_SLOT_WIDTH =
  (NAV_WIDTH - TRACK_BORDER * 2 - TRACK_PADDING * 2) / NAV_ITEMS.length;
const DRAG_THRESHOLD_PX = 4;
const HOLD_MORPH_MS = 140;
const EDGE_RUBBER_DAMPING = 0.22;
const SPRING_CURVE = 'cubic-bezier(0.34, 1.4, 0.64, 1)';

function clampIndex(idx: number): number {
  return Math.max(0, Math.min(NAV_ITEMS.length - 1, idx));
}

export function FloatingNav({ activeTab, onChange }: FloatingNavProps) {
  const activeIndex = Math.max(
    0,
    NAV_ITEMS.findIndex((item) => item.id === activeTab),
  );

  const trackRef = useRef<HTMLDivElement | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [dragOffsetPx, setDragOffsetPx] = useState<number | null>(null);
  const [hoveredIndex, setHoveredIndex] = useState<number | null>(null);

  const gestureRef = useRef<{
    pointerId: number | null;
    startX: number;
    rectLeft: number;
    slotWidth: number;
    grabOffset: number;
    downIndex: number;
    didDrag: boolean;
    holdTimer: number | null;
    suppressNextClick: boolean;
  }>({
    pointerId: null,
    startX: 0,
    rectLeft: 0,
    slotWidth: DEFAULT_SLOT_WIDTH,
    grabOffset: DEFAULT_SLOT_WIDTH / 2,
    downIndex: 0,
    didDrag: false,
    holdTimer: null,
    suppressNextClick: false,
  });

  useEffect(() => {
    return () => {
      if (gestureRef.current.holdTimer !== null) {
        window.clearTimeout(gestureRef.current.holdTimer);
      }
    };
  }, []);

  const clearHoldTimer = () => {
    if (gestureRef.current.holdTimer !== null) {
      window.clearTimeout(gestureRef.current.holdTimer);
      gestureRef.current.holdTimer = null;
    }
  };

  const computeDampedOffset = (clientX: number) => {
    const g = gestureRef.current;
    const maxOffset = g.slotWidth * (NAV_ITEMS.length - 1);
    const raw = clientX - g.rectLeft - TRACK_PADDING - g.grabOffset;
    if (raw < 0) {
      return raw * EDGE_RUBBER_DAMPING;
    }
    if (raw > maxOffset) {
      return maxOffset + (raw - maxOffset) * EDGE_RUBBER_DAMPING;
    }
    return raw;
  };

  const handlePointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    const el = trackRef.current;
    if (!el) return;

    const rect = el.getBoundingClientRect();
    const borderLeft = el.clientLeft || TRACK_BORDER;
    const innerWidth = el.clientWidth || rect.width - TRACK_BORDER * 2;
    const slotWidth = Math.max(
      1,
      (innerWidth - TRACK_PADDING * 2) / NAV_ITEMS.length,
    );
    const localX = e.clientX - (rect.left + borderLeft) - TRACK_PADDING;
    const downIndex = clampIndex(Math.floor(localX / slotWidth));
    const activeStartX = activeIndex * slotWidth;
    const startedOnActive = downIndex === activeIndex;
    const grabOffset = startedOnActive
      ? Math.max(
          slotWidth * 0.25,
          Math.min(slotWidth * 0.75, localX - activeStartX),
        )
      : slotWidth / 2;

    el.setPointerCapture(e.pointerId);
    clearHoldTimer();

    gestureRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      rectLeft: rect.left + borderLeft,
      slotWidth,
      grabOffset,
      downIndex,
      didDrag: false,
      holdTimer: window.setTimeout(() => {
        if (gestureRef.current.pointerId !== e.pointerId) return;
        gestureRef.current.didDrag = true;
        const offset = computeDampedOffset(gestureRef.current.startX);
        setIsDragging(true);
        setDragOffsetPx(offset);
        setHoveredIndex(clampIndex(Math.round(offset / slotWidth)));
      }, HOLD_MORPH_MS),
      suppressNextClick: false,
    };
  };

  const handlePointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const g = gestureRef.current;
    if (g.pointerId !== e.pointerId) return;

    if (!g.didDrag && Math.abs(e.clientX - g.startX) >= DRAG_THRESHOLD_PX) {
      clearHoldTimer();
      g.didDrag = true;
      setIsDragging(true);
    }

    if (g.didDrag) {
      const offset = computeDampedOffset(e.clientX);
      setDragOffsetPx(offset);
      setHoveredIndex(clampIndex(Math.round(offset / g.slotWidth)));
    }
  };

  const finishGesture = (e: ReactPointerEvent<HTMLDivElement>, cancelled: boolean) => {
    const g = gestureRef.current;
    if (g.pointerId !== e.pointerId) return;

    clearHoldTimer();
    const el = trackRef.current;
    if (el && el.hasPointerCapture(e.pointerId)) {
      el.releasePointerCapture(e.pointerId);
    }

    let targetIndex = activeIndex;
    if (!cancelled) {
      if (g.didDrag) {
        const finalOffset = computeDampedOffset(e.clientX);
        targetIndex = clampIndex(Math.round(finalOffset / g.slotWidth));
      } else {
        const localX = e.clientX - g.rectLeft - TRACK_PADDING;
        targetIndex = clampIndex(Math.floor(localX / g.slotWidth));
      }
      g.suppressNextClick = true;
      window.setTimeout(() => {
        gestureRef.current.suppressNextClick = false;
      }, 80);
    }

    g.pointerId = null;
    g.didDrag = false;
    setIsDragging(false);
    setDragOffsetPx(null);
    setHoveredIndex(null);

    if (!cancelled) {
      const nextTab = NAV_ITEMS[targetIndex]?.id;
      if (nextTab && nextTab !== activeTab) {
        onChange(nextTab);
      }
    }
  };

  const highlightedIndex =
    isDragging && hoveredIndex !== null ? hoveredIndex : activeIndex;

  const thumbTranslateX =
    isDragging && dragOffsetPx !== null
      ? `${dragOffsetPx}px`
      : `${activeIndex * gestureRef.current.slotWidth}px`;

  return (
    <nav
      aria-label="底部导航"
      className="fixed left-1/2 -translate-x-1/2 z-40 bottom-[max(12px,calc(env(safe-area-inset-bottom)-12px))]"
    >
      <div
        ref={trackRef}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={(e) => finishGesture(e, false)}
        onPointerCancel={(e) => finishGesture(e, true)}
        style={{ touchAction: 'none' }}
        className="relative w-[228px] h-[52px] rounded-full p-[3px] bg-white/[0.14] backdrop-blur-2xl backdrop-saturate-150 border border-white/[0.22] shadow-[0_12px_32px_rgba(0,0,0,0.35),inset_0_1px_0_rgba(255,255,255,0.22)] grid grid-cols-3 select-none"
      >
        {/* Pure white pearl liquid-glass sliding droplet (outer tracks X, inner morphs scale smoothly) */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute top-[3px] bottom-[3px] left-[3px] w-[calc((100%-6px)/3)] will-change-transform"
          style={{
            transform: `translate3d(${thumbTranslateX}, 0, 0)`,
            transition: isDragging
              ? 'none'
              : `transform 380ms ${SPRING_CURVE}`,
          }}
        >
          <div
            className={`w-full h-full rounded-full bg-white transition-[transform,box-shadow] duration-200 ${
              isDragging
                ? 'shadow-[0_6px_20px_rgba(0,0,0,0.28)]'
                : 'shadow-[0_2px_12px_rgba(0,0,0,0.20)]'
            }`}
            style={{
              transform: isDragging ? 'scale(1.12)' : 'scale(1)',
              transitionTimingFunction: SPRING_CURVE,
            }}
          />
        </div>

        {NAV_ITEMS.map(({ id, label, icon: Icon }, index) => {
          const isActive = activeTab === id;
          const isHighlighted = highlightedIndex === index;

          return (
            <button
              key={id}
              type="button"
              aria-label={label}
              aria-current={isActive ? 'page' : undefined}
              onClick={() => {
                if (gestureRef.current.suppressNextClick) return;
                onChange(id);
              }}
              className={`relative z-10 h-full rounded-full flex items-center justify-center transition-colors duration-200 focus:outline-none touch-none ${
                isHighlighted ? 'text-[var(--theme-ink)]' : 'text-white/75'
              }`}
            >
              <span
                className="inline-flex items-center justify-center transition-transform duration-200"
                style={{
                  transform: isHighlighted ? 'scale(1.06)' : 'scale(1)',
                  transitionTimingFunction: SPRING_CURVE,
                }}
              >
                <Icon
                  className="w-[22px] h-[22px]"
                  strokeWidth={isHighlighted ? 2.2 : 1.85}
                />
              </span>
            </button>
          );
        })}
      </div>
    </nav>
  );
}
