import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import {
  animate,
  motion,
  useMotionValue,
  useReducedMotion,
  useTransform,
  type AnimationPlaybackControls,
} from 'motion/react';
import { ChevronRight } from 'lucide-react';
import type { SavingsGoal } from '../types/ledger';
import { formatSmartAmount } from '../core/budget';
import {
  getSavingsOverview,
  type SavingsGoalSnapshot,
} from '../core/savings';
import {
  computeProgressiveSwipeOffset,
  shouldSnapSwipeOpen,
} from '../core/swipe';
import { CategoryIcon, getCategoryBadgeBg } from '../utils/icons';
import { RollingAmount } from './RollingAmount';
import { SquircleSurface } from './SquircleSurface';
import {
  CARD_SQUIRCLE_RADIUS,
  formatDateDot,
  ROW_BADGE_MASK,
  triggerHaptic,
} from './PlanningFormPrimitives';

const SWIPE_ACTION_OFFSET = 78;
const SWIPE_REVEAL_START = 26;
const SWIPE_TRACK_RATIO = 0.88;
const SWIPE_RUBBER_SLOPE = 0.18;
const SWIPE_MAX_OVERDRAG = 32;
const AXIS_LOCK_THRESHOLD = 6;
const HORIZONTAL_DOMINANCE_RATIO = 1.15;
const IOS_EDGE_BACK_GUARD_PX = 24;
const VELOCITY_STALE_MS = 120;
const MAX_SPRING_VELOCITY_PX_S = 1600;
const DISMISS_CLICK_GUARD_MS = 350;

const SWIPE_SPRING = {
  type: 'spring' as const,
  stiffness: 380,
  damping: 38,
};

const REDUCED_MOTION_SNAP = { duration: 0.01 };

interface SavingsRowProps {
  snapshot: SavingsGoalSnapshot;
  canSwipe: boolean;
  isOpen: boolean;
  prefersReducedMotion: boolean;
  onSwipeStart: () => void;
  onSwipeOpen: () => void;
  onSwipeClose: () => void;
  onOpenDetail: (goal: SavingsGoal) => void;
  onQuickDeposit: (goal: SavingsGoal) => void;
  shouldConsumeDismissClick: () => boolean;
}

function SwipeableSavingsRow({
  snapshot,
  canSwipe,
  isOpen,
  prefersReducedMotion,
  onSwipeStart,
  onSwipeOpen,
  onSwipeClose,
  onOpenDetail,
  onQuickDeposit,
  shouldConsumeDismissClick,
}: SavingsRowProps) {
  const { goal } = snapshot;
  const [isDragging, setIsDragging] = useState(false);

  const x = useMotionValue(0);
  const animRef = useRef<AnimationPlaybackControls | null>(null);
  const animTargetRef = useRef<number | null>(0);
  const isDraggingRef = useRef(false);
  const suppressClickRef = useRef(false);

  const gestureRef = useRef<{
    pointerId: number | null;
    startX: number;
    startY: number;
    lastX: number;
    lastTime: number;
    velocityX: number;
    hasVelocity: boolean;
    baseOffset: number;
    axis: 'undecided' | 'horizontal' | 'vertical';
    currentOffset: number;
  }>({
    pointerId: null,
    startX: 0,
    startY: 0,
    lastX: 0,
    lastTime: 0,
    velocityX: 0,
    hasVelocity: false,
    baseOffset: 0,
    axis: 'undecided',
    currentOffset: 0,
  });

  const actionOpacity = useTransform(x, (v) => {
    const d = Math.max(0, -v);
    if (d <= SWIPE_REVEAL_START) return 0;
    return Math.min(
      1,
      (d - SWIPE_REVEAL_START) / (SWIPE_ACTION_OFFSET - 4 - SWIPE_REVEAL_START),
    );
  });

  const actionScale = useTransform(x, (v) => {
    const d = Math.max(0, -v);
    if (d <= SWIPE_REVEAL_START) return 0.72;
    const t = Math.min(
      1,
      (d - SWIPE_REVEAL_START) / (SWIPE_ACTION_OFFSET - SWIPE_REVEAL_START),
    );
    return 0.72 + 0.28 * t;
  });

  useEffect(() => {
    if (isDraggingRef.current) return;
    const targetX = isOpen && canSwipe ? -SWIPE_ACTION_OFFSET : 0;
    if (animTargetRef.current === targetX) return;
    animTargetRef.current = targetX;
    animRef.current?.stop();
    animRef.current = animate(
      x,
      targetX,
      prefersReducedMotion ? REDUCED_MOTION_SNAP : SWIPE_SPRING,
    );
  }, [isOpen, canSwipe, prefersReducedMotion, x]);

  useEffect(() => {
    return () => {
      animRef.current?.stop();
    };
  }, []);

  const handlePointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!canSwipe) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;

    animRef.current?.stop();
    animRef.current = null;
    const currentX = x.get();
    gestureRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      lastX: e.clientX,
      lastTime: performance.now(),
      velocityX: 0,
      hasVelocity: false,
      baseOffset: currentX,
      axis: 'undecided',
      currentOffset: currentX,
    };
  };

  const handlePointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!canSwipe) return;
    const g = gestureRef.current;
    if (g.pointerId !== e.pointerId || g.axis === 'vertical') return;

    const dx = e.clientX - g.startX;
    const dy = e.clientY - g.startY;

    if (g.axis === 'undecided') {
      if (Math.max(Math.abs(dx), Math.abs(dy)) < AXIS_LOCK_THRESHOLD) return;
      if (Math.abs(dx) <= Math.abs(dy) * HORIZONTAL_DOMINANCE_RATIO) {
        g.axis = 'vertical';
        return;
      }
      if (g.startX < IOS_EDGE_BACK_GUARD_PX && dx > 0) {
        g.axis = 'vertical';
        return;
      }
      if (g.baseOffset >= -1 && dx > 0) {
        g.axis = 'vertical';
        return;
      }
      g.axis = 'horizontal';
      g.lastX = e.clientX;
      g.lastTime = performance.now();
      animTargetRef.current = null;
      isDraggingRef.current = true;
      onSwipeStart();
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        // Ignore capture failure
      }
      setIsDragging(true);
    }

    if (g.axis === 'horizontal') {
      const now = performance.now();
      const dt = now - g.lastTime;
      if (dt > 0) {
        const instantVx = (e.clientX - g.lastX) / dt;
        g.velocityX = g.hasVelocity
          ? g.velocityX * 0.35 + instantVx * 0.65
          : instantVx;
        g.hasVelocity = true;
        g.lastX = e.clientX;
        g.lastTime = now;
      }
      const nextOffset = computeProgressiveSwipeOffset(
        g.baseOffset,
        dx,
        SWIPE_ACTION_OFFSET,
        SWIPE_TRACK_RATIO,
        SWIPE_RUBBER_SLOPE,
        SWIPE_MAX_OVERDRAG,
      );
      g.currentOffset = nextOffset;
      x.set(nextOffset);
    }
  };

  const finishGesture = (
    e: ReactPointerEvent<HTMLDivElement>,
    cancelled: boolean,
  ) => {
    if (!canSwipe) return;
    const g = gestureRef.current;
    if (g.pointerId !== e.pointerId) return;

    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      try {
        e.currentTarget.releasePointerCapture(e.pointerId);
      } catch {
        // Ignore
      }
    }

    const wasHorizontal = g.axis === 'horizontal';
    const finalOffset = g.currentOffset;
    const startedOpen = g.baseOffset < -SWIPE_ACTION_OFFSET * 0.5;
    const isStaleVelocity = performance.now() - g.lastTime > VELOCITY_STALE_MS;
    const releaseVelocityX = isStaleVelocity ? 0 : g.velocityX;

    g.pointerId = null;
    g.axis = 'undecided';

    if (wasHorizontal) {
      suppressClickRef.current = true;
      window.setTimeout(() => {
        suppressClickRef.current = false;
      }, 120);
      isDraggingRef.current = false;
      setIsDragging(false);

      const shouldOpen = cancelled
        ? startedOpen
        : shouldSnapSwipeOpen(
            finalOffset,
            releaseVelocityX,
            startedOpen,
            SWIPE_ACTION_OFFSET,
          );
      const targetX = shouldOpen ? -SWIPE_ACTION_OFFSET : 0;
      const clampedVelocity = Math.max(
        -MAX_SPRING_VELOCITY_PX_S,
        Math.min(MAX_SPRING_VELOCITY_PX_S, releaseVelocityX * 1000),
      );
      animTargetRef.current = targetX;
      animRef.current?.stop();
      animRef.current = animate(
        x,
        targetX,
        prefersReducedMotion
          ? REDUCED_MOTION_SNAP
          : { ...SWIPE_SPRING, velocity: clampedVelocity },
      );

      if (shouldOpen) onSwipeOpen();
      else onSwipeClose();
    }
  };

  const handleRowClick = () => {
    if (suppressClickRef.current) return;
    if (isOpen) {
      onSwipeClose();
      return;
    }
    if (shouldConsumeDismissClick()) return;
    onOpenDetail(goal);
  };

  const handleRowKeyDown = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'Escape' && isOpen) {
      e.preventDefault();
      onSwipeClose();
      return;
    }
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      handleRowClick();
    }
  };

  const subtitleText = snapshot.isAchieved
    ? '已达成目标'
    : snapshot.goal.deadline
      ? `还差 ¥${formatSmartAmount(snapshot.remainingAmount)} · ${formatDateDot(snapshot.goal.deadline)}`
      : `还差 ¥${formatSmartAmount(snapshot.remainingAmount)}`;

  return (
    <div
      data-savings-swipe-id={goal.id}
      className="relative overflow-x-clip isolate"
    >
      {canSwipe && (
        <div
          aria-hidden={!isOpen}
          className="pointer-events-none absolute inset-y-0 right-0 pr-3.5 flex items-center justify-end"
        >
          <motion.div
            style={{
              opacity: actionOpacity,
              scale: prefersReducedMotion ? 1 : actionScale,
              transformOrigin: 'center center',
            }}
            className="will-change-transform"
          >
            <button
              type="button"
              tabIndex={isOpen ? 0 : -1}
              aria-label={`为${goal.name}存一笔`}
              onClick={(e) => {
                e.stopPropagation();
                triggerHaptic(8);
                onSwipeClose();
                onQuickDeposit(goal);
              }}
              style={{ pointerEvents: isOpen && !isDragging ? 'auto' : 'none' }}
              className="h-9 px-3.5 rounded-full bg-[var(--accent-bg)] text-[var(--accent-text)] text-[13px] font-semibold active:scale-95 transition-transform shadow-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-black/25 dark:focus-visible:ring-white/35"
            >
              存一笔
            </button>
          </motion.div>
        </div>
      )}

      <motion.div
        role="button"
        tabIndex={0}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={(e) => finishGesture(e, false)}
        onPointerCancel={(e) => finishGesture(e, true)}
        onClick={handleRowClick}
        onKeyDown={handleRowKeyDown}
        style={{ x, touchAction: 'pan-y' }}
        className={`relative z-10 w-full text-left px-[18px] py-3 flex items-center gap-3.5 select-none will-change-transform cursor-pointer focus:outline-none focus-visible:bg-[var(--bg-subtle)]/70 ${
          !isDragging && !isOpen
            ? 'active:opacity-65 transition-opacity duration-150'
            : ''
        }`}
      >
        {/* Left: Concentric 44x44 (r=17) Morandi Pastel Emoji Badge */}
        <div
          className="category-badge-squircle w-[44px] h-[44px] rounded-[17px] flex items-center justify-center shrink-0"
          style={{
            backgroundColor: getCategoryBadgeBg(goal.id, goal.emoji),
            WebkitMaskImage: ROW_BADGE_MASK,
            maskImage: ROW_BADGE_MASK,
            WebkitMaskSize: '100% 100%',
            maskSize: '100% 100%',
            WebkitMaskRepeat: 'no-repeat',
            maskRepeat: 'no-repeat',
          }}
        >
          <CategoryIcon name={goal.emoji} className="text-[22px]" />
        </div>

        {/* Middle: Goal Name + Subtitle + Monochrome Progress Bar */}
        <div className="flex-1 min-w-0">
          <div className="flex items-baseline justify-between gap-2 min-w-0">
            <span className="text-[16px] font-semibold text-[var(--text-primary)] truncate leading-snug">
              {goal.name}
            </span>
          </div>

          <div
            className={`mt-0.5 text-[12px] font-normal tabular-nums truncate leading-tight ${
              snapshot.isDeadlinePassed
                ? 'text-[var(--danger-text)] font-medium'
                : 'text-[var(--text-tertiary)]'
            }`}
          >
            {snapshot.isDeadlinePassed
              ? `已超目标日期 · 还差 ¥${formatSmartAmount(snapshot.remainingAmount)}`
              : subtitleText}
          </div>

          <div className="mt-2 nota-progress-track w-full h-[8px] rounded-full overflow-hidden">
            <div
              className="nota-reduced-transition h-full rounded-full nota-progress-fill-compact transition-all duration-300 ease-out"
              style={{ width: `${snapshot.progressRatio * 100}%` }}
            />
          </div>
        </div>

        {/* Right: Saved / Target + Percent + Chevron */}
        <div className="flex items-center gap-1 shrink-0 tabular-nums">
          <div className="text-right">
            <div className="font-num text-[16px] font-semibold tracking-[-0.01em] text-[var(--text-primary)] leading-tight">
              ¥{formatSmartAmount(snapshot.savedAmount)}
            </div>
            <div className="mt-0.5 text-[11.5px] font-medium text-[var(--text-tertiary)] leading-none">
              / ¥{formatSmartAmount(snapshot.targetAmount)} ·{' '}
              {snapshot.progressPercent}%
            </div>
          </div>
          <ChevronRight
            className="w-4 h-4 text-[var(--text-tertiary)] shrink-0"
            strokeWidth={1.85}
            aria-hidden="true"
          />
        </div>
      </motion.div>
    </div>
  );
}

export interface SavingsTabViewProps {
  today: string;
  goals: SavingsGoal[];
  onCreateGoal: () => void;
  onOpenDetail: (goal: SavingsGoal, quickAction?: 'deposit') => void;
}

export function SavingsTabView({
  today,
  goals,
  onCreateGoal,
  onOpenDetail,
}: SavingsTabViewProps) {
  const prefersReducedMotion = useReducedMotion() ?? false;
  const [achievedExpanded, setAchievedExpanded] = useState(false);
  const [openSwipeId, setOpenSwipeId] = useState<string | null>(null);
  const listContainerRef = useRef<HTMLDivElement | null>(null);
  const dismissedAtRef = useRef(0);

  const overview = useMemo(
    () => getSavingsOverview(goals, today),
    [goals, today],
  );

  const closeOpenSwipe = useCallback(() => setOpenSwipeId(null), []);

  useEffect(() => {
    if (openSwipeId && !goals.some((g) => g.id === openSwipeId)) {
      closeOpenSwipe();
    }
  }, [goals, openSwipeId, closeOpenSwipe]);

  useEffect(() => {
    if (!openSwipeId) return;
    const handleScroll = () => closeOpenSwipe();
    const handleDocPointerDown = (e: PointerEvent) => {
      const target = e.target as HTMLElement | null;
      const rowEl = target?.closest('[data-savings-swipe-id]');
      if (rowEl?.getAttribute('data-savings-swipe-id') === openSwipeId) return;
      if (
        listContainerRef.current &&
        target &&
        listContainerRef.current.contains(target)
      ) {
        dismissedAtRef.current = Date.now();
      }
      closeOpenSwipe();
    };
    window.addEventListener('scroll', handleScroll, { passive: true });
    document.addEventListener('pointerdown', handleDocPointerDown, true);
    return () => {
      window.removeEventListener('scroll', handleScroll);
      document.removeEventListener('pointerdown', handleDocPointerDown, true);
    };
  }, [openSwipeId, closeOpenSwipe]);

  const shouldConsumeDismissClick = useCallback(
    () => Date.now() - dismissedAtRef.current < DISMISS_CLICK_GUARD_MS,
    [],
  );

  if (overview.goalCount === 0) {
    return (
      <section
        aria-label="储蓄目标空状态"
        className="pt-8 pb-6 px-2 flex flex-col items-center text-center"
      >
        <span className="text-[14.5px] font-medium text-[var(--text-secondary)] leading-none">
          储蓄目标
        </span>
        <p className="mt-3 text-[22px] font-semibold text-[var(--text-primary)] tracking-tight leading-snug">
          还没有储蓄计划
        </p>
        <p className="mt-1.5 text-[13.5px] font-normal text-[var(--text-secondary)] leading-relaxed max-w-[260px]">
          为心愿或应急备用金设一个清晰目标，每次存入都能看见进度推进
        </p>
        <button
          type="button"
          onClick={onCreateGoal}
          className="mt-5 relative before:content-[''] before:absolute before:-inset-y-0.5 before:inset-x-0 h-10 px-5 rounded-full bg-[var(--accent-bg)] text-[var(--accent-text)] text-[14px] font-semibold active:scale-95 transition-transform focus:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-black/30 dark:focus-visible:ring-white/40"
        >
          新建储蓄目标
        </button>
      </section>
    );
  }

  return (
    <div ref={listContainerRef} className="space-y-4">
      {/* Frameless Centered Hero */}
      <section
        aria-label="储蓄概览"
        className="pt-5 pb-3 flex flex-col items-center text-center overflow-visible"
      >
        <div className="text-[14.5px] font-medium text-[var(--text-secondary)] leading-none">
          累计已存
        </div>

        <div className="w-full mt-2 overflow-visible">
          <RollingAmount
            value={formatSmartAmount(overview.totalSaved)}
            variant="budgetHero"
            layoutGroupId="nota-savings-hero-amount"
            ariaLabelPrefix="累计已存"
          />
        </div>

        <p className="mt-1.5 text-[13px] font-medium text-[var(--text-tertiary)] tabular-nums leading-none">
          共 {overview.goalCount} 个目标 · 总目标 ¥
          {formatSmartAmount(overview.totalTarget)}
        </p>

        {/* High-contrast Monochrome Overall Progress Bar */}
        <div className="mt-4 w-full px-1">
          <div className="nota-progress-track w-full h-[12px] rounded-full overflow-hidden">
            <div
              className="nota-reduced-transition h-full rounded-full bg-[var(--accent-bg)] transition-all duration-300 ease-out"
              style={{ width: `${overview.overallProgressRatio * 100}%` }}
            />
          </div>
          <div className="mt-1.5 flex items-center justify-between text-[12px] font-medium text-[var(--text-tertiary)] tabular-nums">
            <span>总进度 {overview.overallProgressPercent}%</span>
            <span>
              {overview.totalRemaining > 0
                ? `还差 ¥${formatSmartAmount(overview.totalRemaining)}`
                : '全部目标已达成'}
            </span>
          </div>
        </div>
      </section>

      {/* Active Savings Goals Single-Column Squircle Card */}
      {overview.activeSnapshots.length > 0 && (
        <section aria-label="进行中的储蓄目标">
          <SquircleSurface
            radius={CARD_SQUIRCLE_RADIUS}
            clipContent
            className="pt-5 pb-3"
          >
            <div className="px-[18px] pb-2 flex items-center justify-between gap-2">
              <h2 className="text-[16.5px] font-semibold text-[var(--text-primary)] tracking-tight leading-none">
                进行中
              </h2>
              <span className="text-[13px] font-medium text-[var(--text-tertiary)] tabular-nums leading-none">
                共 {overview.activeSnapshots.length} 项
              </span>
            </div>

            <div className="space-y-0.5">
              {overview.activeSnapshots.map((snap) => (
                <SwipeableSavingsRow
                  key={snap.goal.id}
                  snapshot={snap}
                  canSwipe
                  isOpen={openSwipeId === snap.goal.id}
                  prefersReducedMotion={prefersReducedMotion}
                  onSwipeStart={() => {
                    if (openSwipeId && openSwipeId !== snap.goal.id) {
                      setOpenSwipeId(null);
                    }
                  }}
                  onSwipeOpen={() => setOpenSwipeId(snap.goal.id)}
                  onSwipeClose={closeOpenSwipe}
                  onOpenDetail={(g) => onOpenDetail(g)}
                  onQuickDeposit={(g) => onOpenDetail(g, 'deposit')}
                  shouldConsumeDismissClick={shouldConsumeDismissClick}
                />
              ))}
            </div>
          </SquircleSurface>
        </section>
      )}

      {/* Auto-collapsed Achieved Goals Disclosure Row */}
      {overview.achievedSnapshots.length > 0 && (
        <section aria-label="已达成目标" className="space-y-2.5">
          <button
            type="button"
            aria-expanded={achievedExpanded}
            onClick={() => setAchievedExpanded((prev) => !prev)}
            className="w-full min-h-[44px] px-2 flex items-center justify-between text-left rounded-2xl active:opacity-70 transition-opacity focus:outline-none focus-visible:ring-2 focus-visible:ring-black/20 dark:focus-visible:ring-white/30"
          >
            <span className="inline-flex items-center gap-1.5 text-[14px] font-medium text-[var(--text-secondary)] tabular-nums">
              <ChevronRight
                className={`nota-reduced-transition w-4 h-4 text-[var(--text-tertiary)] transition-transform duration-200 ${
                  achievedExpanded ? 'rotate-90' : ''
                }`}
                strokeWidth={2}
                aria-hidden="true"
              />
              <span>已达成 · {overview.achievedCount}</span>
            </span>
            <span className="text-[12.5px] text-[var(--text-tertiary)]">
              {achievedExpanded ? '收起' : '展开'}
            </span>
          </button>

          {achievedExpanded && (
            <SquircleSurface
              radius={CARD_SQUIRCLE_RADIUS}
              clipContent
              className="py-2.5"
            >
              <div className="space-y-0.5">
                {overview.achievedSnapshots.map((snap) => (
                  <SwipeableSavingsRow
                    key={snap.goal.id}
                    snapshot={snap}
                    canSwipe={false}
                    isOpen={false}
                    prefersReducedMotion={prefersReducedMotion}
                    onSwipeStart={() => {}}
                    onSwipeOpen={() => {}}
                    onSwipeClose={() => {}}
                    onOpenDetail={(g) => onOpenDetail(g)}
                    onQuickDeposit={(g) => onOpenDetail(g, 'deposit')}
                    shouldConsumeDismissClick={() => false}
                  />
                ))}
              </div>
            </SquircleSurface>
          )}
        </section>
      )}
    </div>
  );
}
