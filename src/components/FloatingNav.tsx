import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import {
  animate,
  motion,
  useMotionValue,
  useReducedMotion,
  useSpring,
  useTransform,
  type AnimationPlaybackControls,
} from 'motion/react';
import { Plus } from 'lucide-react';
import {
  resolveDockDetent,
  stepDockScrollProgress,
} from '../core/dockMotion';

export type NavTab = 'home' | 'stats' | 'budget' | 'settings';

interface FloatingNavProps {
  activeTab: NavTab;
  onChange: (tab: NavTab) => void;
  onQuickAdd: () => void;
}

interface NavIconProps {
  className?: string;
  active?: boolean;
}

/**
 * Apple HIG / SF Symbols inspired 24x24 geometric icons:
 * - Zero overlapping or crossing strokes across all 4 glyphs
 * - Harmonized optical weight (~18.5-19.5u live area) and 1.85px outline stroke
 * - Filled solid active variants (HIG Tab bars: prefer filled symbols for active state)
 * - Opacity applied on the outer <svg> container (never semi-transparent overlapping paths)
 */
function HomeNavIcon({ className, active = false }: NavIconProps) {
  if (active) {
    return (
      <svg
        viewBox="0 0 24 24"
        fill="none"
        className={className}
        aria-hidden="true"
      >
        <path
          fill="currentColor"
          fillRule="evenodd"
          d="M3.75 5.45C4.12 4.35 5.15 3.6 6.35 3.6h10.05c1.1 0 1.98.8 2.08 1.85H3.75ZM5.2 6.7h13.2a2.8 2.8 0 0 1 2.8 2.8v1.65h-3.85a2.3 2.3 0 0 0 0 4.6h3.85v1.65a2.8 2.8 0 0 1-2.8 2.8H5.2a2.8 2.8 0 0 1-2.8-2.8V9.5a2.8 2.8 0 0 1 2.8-2.8Z"
        />
        <circle cx="17.55" cy="13.45" r="1.25" fill="currentColor" />
      </svg>
    );
  }

  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.85}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      <path d="M17.2 7.4V5.95a1.55 1.55 0 0 0-1.55-1.55H4.75a1.5 1.5 0 0 0 0 3H17.75a2.2 2.2 0 0 1 2.2 2.2v1.85" />
      <path d="M3.25 5.9v11.2a2.3 2.3 0 0 0 2.3 2.3h12.1a2.3 2.3 0 0 0 2.3-2.3v-1.75" />
      <path d="M19.95 11.45H17.1a1.95 1.95 0 0 0 0 3.9h2.85a.75.75 0 0 0 .75-.75v-2.4a.75.75 0 0 0-.75-.75Z" />
    </svg>
  );
}

function StatsNavIcon({ className, active = false }: NavIconProps) {
  if (active) {
    return (
      <svg
        viewBox="0 0 24 24"
        fill="none"
        className={className}
        aria-hidden="true"
      >
        <path
          fill="currentColor"
          d="M11.15 4.6A8.25 8.25 0 1 0 19.4 12.85H11.15V4.6Z"
        />
        <path
          fill="currentColor"
          d="M12.85 2.9A8.25 8.25 0 0 1 21.1 11.15H12.85V2.9Z"
        />
      </svg>
    );
  }

  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.85}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      <path d="M10.85 6A7.15 7.15 0 1 0 18 13.15H10.85V6Z" />
      <path d="M13.75 3.7A6.55 6.55 0 0 1 20.3 10.25H13.75V3.7Z" />
    </svg>
  );
}

function BudgetNavIcon({ className, active = false }: NavIconProps) {
  if (active) {
    return (
      <svg
        viewBox="0 0 24 24"
        fill="none"
        className={className}
        aria-hidden="true"
      >
        <path
          d="M4.6 5.95Q12 4.1 19.4 5.95"
          stroke="currentColor"
          strokeWidth={2}
          strokeLinecap="round"
        />
        <path
          d="M12 5.2V18.6"
          stroke="currentColor"
          strokeWidth={2}
          strokeLinecap="round"
        />
        <path
          d="M3.4 13.2 5.8 6.1 8.2 13.2M15.8 13.2 18.2 6.1 20.6 13.2"
          stroke="currentColor"
          strokeWidth={1.35}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path
          fill="currentColor"
          fillRule="evenodd"
          d="M2.55 13.15h6.5a3.25 3.1 0 0 1-6.5 0ZM14.95 13.15h6.5a3.25 3.1 0 0 1-6.5 0ZM7.3 19.95h9.4a1.6 1.6 0 0 0-1.6-1.6H8.9a1.6 1.6 0 0 0-1.6 1.6Z"
        />
      </svg>
    );
  }

  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.85}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      <path d="M4.8 5.95Q12 4.15 19.2 5.95" />
      <path d="M12 5.15V19" />
      <path d="M8.1 19h7.8" />
      <path d="M3.35 13.3 5.8 6.15 8.25 13.3" strokeWidth={1.35} />
      <path d="M15.75 13.3 18.2 6.15 20.65 13.3" strokeWidth={1.35} />
      <path d="M3.25 13.45a2.55 2.4 0 0 0 5.1 0" />
      <path d="M15.65 13.45a2.55 2.4 0 0 0 5.1 0" />
    </svg>
  );
}

function SettingsNavIcon({ className, active = false }: NavIconProps) {
  if (active) {
    return (
      <svg
        viewBox="0 0 24 24"
        fill="none"
        className={className}
        aria-hidden="true"
      >
        <g stroke="currentColor" strokeWidth={2.05} strokeLinecap="round">
          <line x1="3.25" y1="5.5" x2="10.65" y2="5.5" />
          <line x1="19.35" y1="5.5" x2="20.75" y2="5.5" />
          <line x1="3.25" y1="12" x2="4.65" y2="12" />
          <line x1="13.35" y1="12" x2="20.75" y2="12" />
          <line x1="3.25" y1="18.5" x2="9.45" y2="18.5" />
          <line x1="18.15" y1="18.5" x2="20.75" y2="18.5" />
        </g>
        <circle cx="15" cy="5.5" r="2.85" fill="currentColor" />
        <circle cx="9" cy="12" r="2.85" fill="currentColor" />
        <circle cx="13.8" cy="18.5" r="2.85" fill="currentColor" />
      </svg>
    );
  }

  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.85}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      <line x1="3.25" y1="5.5" x2="10.8" y2="5.5" />
      <line x1="19.2" y1="5.5" x2="20.75" y2="5.5" />
      <circle cx="15" cy="5.5" r="1.95" />
      <line x1="3.25" y1="12" x2="4.8" y2="12" />
      <line x1="13.2" y1="12" x2="20.75" y2="12" />
      <circle cx="9" cy="12" r="1.95" />
      <line x1="3.25" y1="18.5" x2="9.6" y2="18.5" />
      <line x1="18" y1="18.5" x2="20.75" y2="18.5" />
      <circle cx="13.8" cy="18.5" r="1.95" />
    </svg>
  );
}

interface TabSlot {
  slotIndex: 0 | 1 | 2 | 3;
  id: NavTab;
  label: string;
  icon: (props: NavIconProps) => JSX.Element;
}

const TAB_SLOTS: readonly TabSlot[] = [
  { slotIndex: 0, id: 'home', label: '明细', icon: HomeNavIcon },
  { slotIndex: 1, id: 'stats', label: '统计', icon: StatsNavIcon },
  { slotIndex: 2, id: 'budget', label: '预算', icon: BudgetNavIcon },
  { slotIndex: 3, id: 'settings', label: '设置', icon: SettingsNavIcon },
];

const TAB_TO_SLOT: Record<NavTab, 0 | 1 | 2 | 3> = {
  home: 0,
  stats: 1,
  budget: 2,
  settings: 3,
};

const SLOT_TO_TAB: Record<0 | 1 | 2 | 3, NavTab> = {
  0: 'home',
  1: 'stats',
  2: 'budget',
  3: 'settings',
};

const TOTAL_SLOTS = 4;
const TRACK_PADDING = 4;
const DEFAULT_SLOT_WIDTH = 68;
const DRAG_THRESHOLD_PX = 4;
const HOLD_MORPH_MS = 140;
const EDGE_RUBBER_DAMPING = 0.22;
const SPRING_CURVE = 'cubic-bezier(0.34, 1.4, 0.64, 1)';

// Apple-calibrated nonlinear spring physics (WWDC23 Animate with Springs)
// 1. Active scroll tracking: critically damped liquid follower (zeta ~= 1.01)
const DOCK_TRACK_SPRING = {
  type: 'spring' as const,
  stiffness: 260,
  damping: 30,
  mass: 0.85,
};

// 2. Compact tuck settle: calm, weighty Apple .smooth curve (zeta ~= 0.94, zero bounce distraction)
const DOCK_COMPACT_SPRING = {
  type: 'spring' as const,
  stiffness: 220,
  damping: 28,
  mass: 1.0,
};

// 3. Expand bloom settle: buoyant Apple .snappy Liquid Glass cushion (zeta ~= 0.74, ~3% micro-breath)
const DOCK_EXPAND_SPRING = {
  type: 'spring' as const,
  stiffness: 285,
  damping: 24.5,
  mass: 0.95,
};

// 4. Secondary trailing spring for detached '+' droplet magnetic cohesion
const CTA_DROPLET_SPRING = {
  stiffness: 300,
  damping: 26,
  mass: 0.8,
};

const SCROLL_SETTLE_IDLE_MS = 130;
const TOUCH_SETTLE_IDLE_MS = 90;

function clampSlot(idx: number): 0 | 1 | 2 | 3 {
  if (idx <= 0) return 0;
  if (idx === 1) return 1;
  if (idx === 2) return 2;
  return 3;
}

export function FloatingNav({
  activeTab,
  onChange,
  onQuickAdd,
}: FloatingNavProps) {
  const activeSlotIndex = TAB_TO_SLOT[activeTab] ?? 0;

  const prefersReducedMotion = useReducedMotion();
  const trackRef = useRef<HTMLDivElement | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [dragOffsetPx, setDragOffsetPx] = useState<number | null>(null);

  const isDraggingRef = useRef(false);
  isDraggingRef.current = isDragging;

  // Continuous nonlinear dock morph progress: 0 = full expanded, 1 = compact
  const dockProgress = useMotionValue(0);
  const ctaProgress = useSpring(dockProgress, CTA_DROPLET_SPRING);

  // Orchestrated compositor-only transforms (zero layout reflow, zero React re-renders on scroll)
  const dockScale = useTransform(dockProgress, [0, 1], [1, 0.88], {
    clamp: false,
  });
  const dockY = useTransform(dockProgress, [0, 1], [0, 5], {
    clamp: false,
  });
  const navPullX = useTransform(dockProgress, [0, 1], [0, 1], {
    clamp: false,
  });
  const ctaPullX = useTransform(ctaProgress, [0, 1], [0, -2.5], {
    clamp: false,
  });
  const ctaRelativeScale = useTransform(ctaProgress, [0, 1], [1, 0.965], {
    clamp: false,
  });
  const veilOpacity = useTransform(dockProgress, [0, 1], [1, 0.72]);

  const dockAnimRef = useRef<AnimationPlaybackControls | null>(null);
  const lastAnimSpecRef = useRef<{
    target: number;
    mode: 'track' | 'compact' | 'expand';
  }>({ target: 0, mode: 'expand' });
  const scrollStateRef = useRef<{
    rawProgress: number;
    lastY: number;
    lastDirection: 'up' | 'down' | null;
    isTouching: boolean;
    settleTimer: number | null;
  }>({
    rawProgress: 0,
    lastY: 0,
    lastDirection: null,
    isTouching: false,
    settleTimer: null,
  });

  const clearSettleTimer = useCallback(() => {
    if (scrollStateRef.current.settleTimer !== null) {
      window.clearTimeout(scrollStateRef.current.settleTimer);
      scrollStateRef.current.settleTimer = null;
    }
  }, []);

  const animateDockTo = useCallback(
    (target: number, mode: 'track' | 'compact' | 'expand') => {
      if (prefersReducedMotion) {
        dockAnimRef.current?.stop();
        dockAnimRef.current = null;
        dockProgress.jump(0);
        lastAnimSpecRef.current = { target: 0, mode: 'expand' };
        return;
      }

      const prev = lastAnimSpecRef.current;
      if (
        prev.mode === mode &&
        Math.abs(prev.target - target) < 0.002
      ) {
        return;
      }

      lastAnimSpecRef.current = { target, mode };
      const springConfig =
        mode === 'compact'
          ? DOCK_COMPACT_SPRING
          : mode === 'expand'
            ? DOCK_EXPAND_SPRING
            : DOCK_TRACK_SPRING;

      dockAnimRef.current = animate(dockProgress, target, springConfig);
    },
    [dockProgress, prefersReducedMotion],
  );

  const expandDock = useCallback(() => {
    clearSettleTimer();
    scrollStateRef.current.rawProgress = 0;
    scrollStateRef.current.lastDirection = 'up';
    scrollStateRef.current.lastY = Math.max(0, window.scrollY);
    animateDockTo(0, 'expand');
  }, [animateDockTo, clearSettleTimer]);

  const gestureRef = useRef<{
    pointerId: number | null;
    startX: number;
    slotWidth: number;
    grabOffset: number;
    downSlot: 0 | 1 | 2 | 3;
    didDrag: boolean;
    holdTimer: number | null;
    suppressNextClick: boolean;
  }>({
    pointerId: null,
    startX: 0,
    slotWidth: DEFAULT_SLOT_WIDTH,
    grabOffset: DEFAULT_SLOT_WIDTH / 2,
    downSlot: 0,
    didDrag: false,
    holdTimer: null,
    suppressNextClick: false,
  });

  // Always expand dock cleanly when switching tabs
  useEffect(() => {
    expandDock();
  }, [activeTab, expandDock]);

  // Continuous scroll-coupled nonlinear Apple spring controller
  useEffect(() => {
    if (prefersReducedMotion) {
      clearSettleTimer();
      dockAnimRef.current?.stop();
      dockAnimRef.current = null;
      dockProgress.jump(0);
      scrollStateRef.current.rawProgress = 0;
      lastAnimSpecRef.current = { target: 0, mode: 'expand' };
      return;
    }

    scrollStateRef.current.lastY = Math.max(0, window.scrollY);
    let rafId: number | null = null;

    const scheduleDetentSettle = (delayMs: number) => {
      clearSettleTimer();
      scrollStateRef.current.settleTimer = window.setTimeout(() => {
        scrollStateRef.current.settleTimer = null;
        const s = scrollStateRef.current;
        if (s.isTouching || isDraggingRef.current) return;
        if (s.rawProgress <= 0.02 || s.rawProgress >= 0.98) return;

        const detent = resolveDockDetent(
          s.rawProgress,
          s.lastDirection,
          dockProgress.getVelocity(),
        );
        s.rawProgress = detent;
        animateDockTo(detent, detent === 1 ? 'compact' : 'expand');
      }, delayMs);
    };

    const evaluateScroll = () => {
      rafId = null;
      const currentY = Math.max(0, window.scrollY);
      const maxScroll =
        document.documentElement.scrollHeight - window.innerHeight;
      const s = scrollStateRef.current;

      if (isDraggingRef.current) {
        s.lastY = currentY;
        return;
      }

      const next = stepDockScrollProgress({
        rawProgress: s.rawProgress,
        scrollY: currentY,
        lastY: s.lastY,
        maxScroll,
        lastDirection: s.lastDirection,
      });

      s.rawProgress = next.rawProgress;
      s.lastY = next.lastY;
      s.lastDirection = next.lastDirection;

      if (!next.changed) return;

      if (next.rawProgress >= 1) {
        clearSettleTimer();
        animateDockTo(1, 'compact');
      } else if (next.rawProgress <= 0) {
        clearSettleTimer();
        animateDockTo(0, 'expand');
      } else {
        animateDockTo(next.easedTarget, 'track');
        scheduleDetentSettle(SCROLL_SETTLE_IDLE_MS);
      }
    };

    const handleScroll = () => {
      if (rafId !== null) return;
      rafId = window.requestAnimationFrame(evaluateScroll);
    };

    const handleTouchStart = () => {
      scrollStateRef.current.isTouching = true;
      clearSettleTimer();
    };

    const handleTouchEnd = () => {
      scrollStateRef.current.isTouching = false;
      const raw = scrollStateRef.current.rawProgress;
      if (raw > 0.02 && raw < 0.98) {
        scheduleDetentSettle(TOUCH_SETTLE_IDLE_MS);
      }
    };

    window.addEventListener('scroll', handleScroll, { passive: true });
    window.addEventListener('touchstart', handleTouchStart, { passive: true });
    window.addEventListener('touchend', handleTouchEnd, { passive: true });
    window.addEventListener('touchcancel', handleTouchEnd, { passive: true });

    return () => {
      window.removeEventListener('scroll', handleScroll);
      window.removeEventListener('touchstart', handleTouchStart);
      window.removeEventListener('touchend', handleTouchEnd);
      window.removeEventListener('touchcancel', handleTouchEnd);
      clearSettleTimer();
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId);
      }
      dockAnimRef.current?.stop();
    };
  }, [animateDockTo, clearSettleTimer, dockProgress, prefersReducedMotion]);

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

  /**
   * Convert viewport clientX into the track's unscaled local X coordinate
   * so tap/drag remains pixel-exact even while the dock is scaled (0.87 -> 1).
   */
  const getLocalTrackMetrics = (clientX: number) => {
    const el = trackRef.current;
    if (!el) {
      return {
        localX: 0,
        slotWidth: gestureRef.current.slotWidth,
      };
    }
    const rect = el.getBoundingClientRect();
    const layoutWidth = el.clientWidth || rect.width;
    const scaleX = layoutWidth > 0 ? rect.width / layoutWidth : 1;
    const slotWidth = Math.max(
      1,
      (layoutWidth - TRACK_PADDING * 2) / TOTAL_SLOTS,
    );
    const localX = (clientX - rect.left) / (scaleX || 1) - TRACK_PADDING;
    return { localX, slotWidth };
  };

  const computeDampedOffset = (clientX: number) => {
    const g = gestureRef.current;
    const { localX, slotWidth } = getLocalTrackMetrics(clientX);
    const maxOffset = slotWidth * (TOTAL_SLOTS - 1);
    const raw = localX - g.grabOffset;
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

    // Immediately expand dock on direct touch/click (HIG Tab bars: tapping exits minimized state)
    expandDock();

    const { localX, slotWidth } = getLocalTrackMetrics(e.clientX);
    const downSlot = clampSlot(Math.floor(localX / slotWidth));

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

    let targetSlot: 0 | 1 | 2 | 3 = activeSlotIndex;
    if (!cancelled) {
      if (g.didDrag) {
        const finalOffset = computeDampedOffset(e.clientX);
        const { slotWidth } = getLocalTrackMetrics(e.clientX);
        targetSlot = clampSlot(Math.round(finalOffset / slotWidth));
      } else {
        const { localX, slotWidth } = getLocalTrackMetrics(e.clientX);
        targetSlot = clampSlot(Math.floor(localX / slotWidth));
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
    <>
      {/* Delicate bottom scroll edge veil: softens subtly in sync with dock compaction */}
      <motion.div
        aria-hidden="true"
        className="pointer-events-none fixed inset-x-0 bottom-0 z-30 h-[calc(env(safe-area-inset-bottom)+70px)]"
        style={{
          opacity: prefersReducedMotion ? 1 : veilOpacity,
          background:
            'linear-gradient(to top, color-mix(in srgb, var(--bg-canvas) 54%, transparent) 0%, color-mix(in srgb, var(--bg-canvas) 20%, transparent) 48%, transparent 100%)',
        }}
      />

      {/* iOS 26 style floating dock: nonlinear spring-driven Liquid Glass capsule + magnetic '+' droplet */}
      <div className="pointer-events-none fixed inset-x-0 bottom-[max(14px,calc(env(safe-area-inset-bottom)-6px))] z-40 flex justify-center px-3">
        <motion.div
          className="liquid-glass-dock pointer-events-auto w-[354px] max-w-full flex items-center gap-2.5"
          style={
            prefersReducedMotion
              ? undefined
              : {
                  scale: dockScale,
                  y: dockY,
                  transformOrigin: 'center bottom',
                }
          }
        >
          <motion.nav
            aria-label="底部导航"
            className="flex-1 min-w-0"
            style={prefersReducedMotion ? undefined : { x: navPullX }}
          >
            <div
              ref={trackRef}
              onPointerDown={handlePointerDown}
              onPointerMove={handlePointerMove}
              onPointerUp={(e) => finishGesture(e, false)}
              onPointerCancel={(e) => finishGesture(e, true)}
              style={{ touchAction: 'none' }}
              className="liquid-glass-nav relative w-full h-[58px] rounded-full p-[4px] grid grid-cols-4 select-none"
            >
              {/* Borderless luminous sliding droplet (avoids nested backdrop-filter Safari artifacts) */}
              <div
                aria-hidden="true"
                className="liquid-glass-nav-slider pointer-events-none absolute z-10 top-[4px] bottom-[4px] left-[4px] w-[calc((100%-8px)/4)] will-change-transform"
                style={{
                  transform: `translate3d(${thumbTranslateX}, 0, 0)`,
                  transition: isDragging
                    ? 'none'
                    : `transform 380ms ${SPRING_CURVE}`,
                }}
              >
                <div
                  data-dragging={isDragging ? 'true' : 'false'}
                  className="liquid-glass-thumb w-full h-full rounded-full transition-transform duration-200"
                  style={{
                    transform: isDragging ? 'scale(1.07)' : 'scale(1)',
                    transitionTimingFunction: SPRING_CURVE,
                  }}
                />
              </div>

              {TAB_SLOTS.map((slot) => {
                const Icon = slot.icon;
                const isActive = activeTab === slot.id;

                return (
                  <button
                    key={slot.id}
                    type="button"
                    aria-label={slot.label}
                    aria-current={isActive ? 'page' : undefined}
                    onClick={() => {
                      expandDock();
                      if (gestureRef.current.suppressNextClick) return;
                      onChange(slot.id);
                    }}
                    className="relative z-[15] h-full rounded-full flex items-center justify-center touch-none text-[#111315] dark:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-black/35 dark:focus-visible:ring-white/55"
                  >
                    <Icon
                      className={`w-[22px] h-[22px] transition-opacity duration-150 ${
                        isActive
                          ? 'opacity-100'
                          : 'opacity-[0.58] dark:opacity-[0.78]'
                      }`}
                      active={isActive}
                    />
                  </button>
                );
              })}
            </div>
          </motion.nav>

          {/* Detached primary '+' action button with trailing liquid droplet spring */}
          <motion.div
            className="shrink-0"
            style={
              prefersReducedMotion
                ? undefined
                : {
                    x: ctaPullX,
                    scale: ctaRelativeScale,
                  }
            }
          >
            <button
              type="button"
              data-nav-action="add"
              aria-label="记一笔"
              onClick={() => {
                expandDock();
                onQuickAdd();
              }}
              className="w-[58px] h-[58px] rounded-full bg-[#111315] text-white dark:bg-[#f5f5f7] dark:text-[#111315] shadow-[0_8px_24px_rgba(17,19,21,0.22),0_2px_6px_rgba(17,19,21,0.12)] dark:shadow-[0_10px_28px_rgba(0,0,0,0.58),inset_0_1px_0_rgba(255,255,255,0.85)] flex items-center justify-center active:scale-[0.92] transition-transform focus:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-black/40 dark:focus-visible:ring-white/60 dark:focus-visible:ring-offset-black"
            >
              <Plus className="w-[24px] h-[24px]" strokeWidth={2.4} />
            </button>
          </motion.div>
        </motion.div>
      </div>
    </>
  );
}
