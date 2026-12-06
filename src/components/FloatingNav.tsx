import {
  useEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import { Plus, Scale } from 'lucide-react';

export type NavTab = 'home' | 'stats' | 'budget' | 'settings';

interface FloatingNavProps {
  activeTab: NavTab;
  onChange: (tab: NavTab) => void;
  onQuickAdd: () => void;
}

interface NavIconProps {
  className?: string;
  strokeWidth?: number;
}

/**
 * Refined geometric icons with harmonized 24x24 optical proportions.
 */
function HomeNavIcon({ className, strokeWidth = 2.1 }: NavIconProps) {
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

function StatsNavIcon({ className, strokeWidth = 2.1 }: NavIconProps) {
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

function SettingsNavIcon({ className, strokeWidth = 2.1 }: NavIconProps) {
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

function BudgetNavIcon({ className, strokeWidth = 2.1 }: NavIconProps) {
  return (
    <Scale
      className={className}
      strokeWidth={strokeWidth}
      aria-hidden="true"
    />
  );
}

type NavSlot =
  | {
      kind: 'tab';
      slotIndex: 0 | 1 | 3 | 4;
      id: NavTab;
      label: string;
      icon: (props: NavIconProps) => JSX.Element;
    }
  | {
      kind: 'action';
      slotIndex: 2;
      id: 'add';
      label: string;
    };

const NAV_SLOTS: readonly NavSlot[] = [
  { kind: 'tab', slotIndex: 0, id: 'home', label: '首页', icon: HomeNavIcon },
  { kind: 'tab', slotIndex: 1, id: 'stats', label: '统计', icon: StatsNavIcon },
  { kind: 'action', slotIndex: 2, id: 'add', label: '记一笔' },
  {
    kind: 'tab',
    slotIndex: 3,
    id: 'budget',
    label: '预算',
    icon: BudgetNavIcon,
  },
  {
    kind: 'tab',
    slotIndex: 4,
    id: 'settings',
    label: '设置',
    icon: SettingsNavIcon,
  },
];

const TAB_TO_SLOT: Record<NavTab, 0 | 1 | 3 | 4> = {
  home: 0,
  stats: 1,
  budget: 3,
  settings: 4,
};

const SLOT_TO_TAB: Partial<Record<number, NavTab>> = {
  0: 'home',
  1: 'stats',
  3: 'budget',
  4: 'settings',
};

const VALID_TAB_SLOTS = [0, 1, 3, 4] as const;
const TOTAL_SLOTS = 5;
const ADD_SLOT_INDEX = 2;

const TRACK_PADDING = 4;
const TRACK_BORDER = 1;
const NAV_WIDTH = 324;
const DEFAULT_SLOT_WIDTH =
  (NAV_WIDTH - TRACK_BORDER * 2 - TRACK_PADDING * 2) / TOTAL_SLOTS;
const DRAG_THRESHOLD_PX = 4;
const HOLD_MORPH_MS = 140;
const EDGE_RUBBER_DAMPING = 0.22;
const SPRING_CURVE = 'cubic-bezier(0.34, 1.4, 0.64, 1)';

function clampSlot(idx: number): number {
  return Math.max(0, Math.min(TOTAL_SLOTS - 1, idx));
}

/**
 * Magnetically snap a continuous slot position [0..4] to the nearest valid page tab
 * (0: home, 1: stats, 3: budget, 4: settings), never resting on index 2 (+).
 */
function snapToNearestTabSlot(
  floatSlot: number,
  dragDeltaX: number,
  fallbackSlot: 0 | 1 | 3 | 4,
): 0 | 1 | 3 | 4 {
  const clamped = Math.max(0, Math.min(TOTAL_SLOTS - 1, floatSlot));

  if (Math.abs(clamped - ADD_SLOT_INDEX) < 1e-4) {
    if (dragDeltaX > 0) return 3;
    if (dragDeltaX < 0) return 1;
    return fallbackSlot;
  }

  let bestSlot: 0 | 1 | 3 | 4 = VALID_TAB_SLOTS[0];
  let bestDist = Infinity;

  for (const slot of VALID_TAB_SLOTS) {
    const dist = Math.abs(slot - clamped);
    if (dist < bestDist) {
      bestDist = dist;
      bestSlot = slot;
    }
  }

  return bestSlot;
}

export function FloatingNav({
  activeTab,
  onChange,
  onQuickAdd,
}: FloatingNavProps) {
  const activeSlotIndex = TAB_TO_SLOT[activeTab] ?? 0;

  const trackRef = useRef<HTMLDivElement | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [dragOffsetPx, setDragOffsetPx] = useState<number | null>(null);

  const gestureRef = useRef<{
    pointerId: number | null;
    startX: number;
    rectLeft: number;
    slotWidth: number;
    grabOffset: number;
    downSlot: number;
    didDrag: boolean;
    holdTimer: number | null;
    suppressNextClick: boolean;
  }>({
    pointerId: null,
    startX: 0,
    rectLeft: 0,
    slotWidth: DEFAULT_SLOT_WIDTH,
    grabOffset: DEFAULT_SLOT_WIDTH / 2,
    downSlot: 0,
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
    const maxOffset = g.slotWidth * (TOTAL_SLOTS - 1);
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

    // Never intercept taps on the central pure-action '+' pearl button
    const target = e.target as HTMLElement | null;
    if (target?.closest('[data-nav-action="add"]')) {
      return;
    }

    const el = trackRef.current;
    if (!el) return;

    const rect = el.getBoundingClientRect();
    const borderLeft = el.clientLeft || TRACK_BORDER;
    const innerWidth = el.clientWidth || rect.width - TRACK_BORDER * 2;
    const slotWidth = Math.max(
      1,
      (innerWidth - TRACK_PADDING * 2) / TOTAL_SLOTS,
    );
    const localX = e.clientX - (rect.left + borderLeft) - TRACK_PADDING;
    const downSlot = clampSlot(Math.floor(localX / slotWidth));

    if (downSlot === ADD_SLOT_INDEX) {
      return;
    }

    const activeStartX = activeSlotIndex * slotWidth;
    const startedOnActive = downSlot === activeSlotIndex;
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
      downSlot,
      didDrag: false,
      holdTimer: window.setTimeout(() => {
        if (gestureRef.current.pointerId !== e.pointerId) return;
        gestureRef.current.didDrag = true;
        const offset = computeDampedOffset(gestureRef.current.startX);
        setIsDragging(true);
        setDragOffsetPx(offset);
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
    }
  };

  const finishGesture = (
    e: ReactPointerEvent<HTMLDivElement>,
    cancelled: boolean,
  ) => {
    const g = gestureRef.current;
    if (g.pointerId !== e.pointerId) return;

    clearHoldTimer();
    const el = trackRef.current;
    if (el && el.hasPointerCapture(e.pointerId)) {
      el.releasePointerCapture(e.pointerId);
    }

    let targetSlot: 0 | 1 | 3 | 4 = activeSlotIndex;
    if (!cancelled) {
      if (g.didDrag) {
        const finalOffset = computeDampedOffset(e.clientX);
        targetSlot = snapToNearestTabSlot(
          finalOffset / g.slotWidth,
          e.clientX - g.startX,
          activeSlotIndex,
        );
      } else {
        const localX = e.clientX - g.rectLeft - TRACK_PADDING;
        const tappedSlot = clampSlot(Math.floor(localX / g.slotWidth));
        if (
          tappedSlot === 0 ||
          tappedSlot === 1 ||
          tappedSlot === 3 ||
          tappedSlot === 4
        ) {
          targetSlot = tappedSlot;
        }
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

    if (!cancelled) {
      const nextTab = SLOT_TO_TAB[targetSlot];
      if (nextTab && nextTab !== activeTab) {
        onChange(nextTab);
      }
    }
  };

  const thumbTranslateX =
    isDragging && dragOffsetPx !== null
      ? `${dragOffsetPx}px`
      : `${activeSlotIndex * 100}%`;

  return (
    <nav
      aria-label="底部导航"
      className="fixed left-1/2 -translate-x-1/2 z-40 bottom-[max(14px,calc(env(safe-area-inset-bottom)-6px))]"
    >
      <div
        ref={trackRef}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={(e) => finishGesture(e, false)}
        onPointerCancel={(e) => finishGesture(e, true)}
        style={{ touchAction: 'none' }}
        className="liquid-glass-nav relative w-[324px] max-w-[calc(100vw-24px)] h-[62px] rounded-full p-[4px] bg-white/[0.74] dark:bg-[#242426]/[0.76] backdrop-blur-[28px] backdrop-saturate-[1.6] border border-black/[0.08] dark:border-white/[0.14] shadow-[0_10px_30px_rgba(17,19,21,0.10),0_2px_8px_rgba(17,19,21,0.05),inset_0_1px_0_rgba(255,255,255,0.92)] dark:shadow-[0_12px_36px_rgba(0,0,0,0.65),inset_0_1px_0_rgba(255,255,255,0.20)] grid grid-cols-5 select-none"
      >
        {/* Specular sliding droplet (no nested backdrop-filter to prevent glass-on-glass Safari compositing artifacts) */}
        <div
          aria-hidden="true"
          className="liquid-glass-nav-slider pointer-events-none absolute z-10 top-[4px] bottom-[4px] left-[4px] w-[calc((100%-8px)/5)] will-change-transform"
          style={{
            transform: `translate3d(${thumbTranslateX}, 0, 0)`,
            transition: isDragging
              ? 'none'
              : `transform 380ms ${SPRING_CURVE}`,
          }}
        >
          <div
            className="liquid-glass-thumb w-full h-full rounded-full bg-black/[0.09] dark:bg-white/[0.18] border border-black/[0.05] dark:border-white/[0.14] shadow-[inset_0_1px_0_rgba(255,255,255,0.72)] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.22)] transition-transform duration-200"
            style={{
              transform: isDragging ? 'scale(1.12)' : 'scale(1)',
              transitionTimingFunction: SPRING_CURVE,
            }}
          />
        </div>

        {NAV_SLOTS.map((slot) => {
          if (slot.kind === 'action') {
            return (
              <div
                key={slot.id}
                className="relative z-20 h-full flex items-center justify-center"
              >
                <button
                  type="button"
                  data-nav-action="add"
                  aria-label={slot.label}
                  onClick={onQuickAdd}
                  className="w-[46px] h-[46px] rounded-full bg-[#111315] text-white dark:bg-white dark:text-black shadow-[0_4px_14px_rgba(17,19,21,0.22)] dark:shadow-[0_4px_14px_rgba(0,0,0,0.45)] flex items-center justify-center active:scale-[0.92] transition-transform focus:outline-none"
                >
                  <Plus className="w-[22px] h-[22px]" strokeWidth={2.5} />
                </button>
              </div>
            );
          }

          const Icon = slot.icon;
          const isActive = activeTab === slot.id;

          return (
            <button
              key={slot.id}
              type="button"
              aria-label={slot.label}
              aria-current={isActive ? 'page' : undefined}
              onClick={() => {
                if (gestureRef.current.suppressNextClick) return;
                onChange(slot.id);
              }}
              className="relative z-[15] h-full rounded-full flex items-center justify-center text-[#111315] dark:text-white focus:outline-none touch-none"
            >
              <Icon className="w-6 h-6" strokeWidth={isActive ? 2.3 : 1.9} />
            </button>
          );
        })}
      </div>
    </nav>
  );
}
