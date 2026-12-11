import {
  useEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from 'react';

const SHEET_SPRING = 'cubic-bezier(0.22, 1, 0.36, 1)';
const SHEET_TRANSITION_MS = 380;
const FALLBACK_SHEET_HEIGHT = 520;
const DISMISS_HEIGHT_RATIO = 0.5;
const FLICK_MIN_DISTANCE_PX = 36;
const FLICK_VELOCITY_PX_PER_MS = 0.55;
const UPWARD_DAMPING = 0.18;

export interface BottomSheetProps {
  open: boolean;
  ariaLabel: string;
  onClose: () => void;
  /** Non-scrolling upper header region (also serves as drag-to-dismiss handle zone) */
  header: ReactNode;
  /** Scrollable body content below the header */
  children: ReactNode;
  /** Optional floating overlay anchored inside the sheet (e.g. bottom period pill) */
  overlay?: ReactNode;
  /** Optional height class, e.g. 'max-h-[78vh]' or 'h-[82vh] max-h-[82vh]' */
  heightClassName?: string;
  /** Surface material: solid surface card or iOS 26 Liquid Glass translucent sheet */
  surfaceVariant?: 'solid' | 'glass';
  /** Whether to show the top drag grabber pill */
  showGrabber?: boolean;
  /** Optional padding class for the draggable header region */
  headerPaddingClassName?: string;
}

export function BottomSheet({
  open,
  ariaLabel,
  onClose,
  header,
  children,
  overlay,
  heightClassName = 'max-h-[78vh]',
  surfaceVariant = 'solid',
  showGrabber = true,
  headerPaddingClassName = 'px-4 pt-2.5 pb-3',
}: BottomSheetProps) {
  const [rendered, setRendered] = useState(open);
  const [entered, setEntered] = useState(false);

  const sheetRef = useRef<HTMLDivElement | null>(null);
  const [dragY, setDragY] = useState(0);
  const [isDragging, setIsDragging] = useState(false);

  const dragRef = useRef<{
    pointerId: number | null;
    startY: number;
    lastY: number;
    lastTime: number;
    velocityY: number;
    sheetHeight: number;
    active: boolean;
  }>({
    pointerId: null,
    startY: 0,
    lastY: 0,
    lastTime: 0,
    velocityY: 0,
    sheetHeight: FALLBACK_SHEET_HEIGHT,
    active: false,
  });

  useEffect(() => {
    if (open) {
      setRendered(true);
      setDragY(0);
      setIsDragging(false);

      let raf1 = 0;
      let raf2 = 0;
      raf1 = window.requestAnimationFrame(() => {
        raf2 = window.requestAnimationFrame(() => {
          setEntered(true);
        });
      });
      return () => {
        window.cancelAnimationFrame(raf1);
        window.cancelAnimationFrame(raf2);
      };
    }

    setEntered(false);
    setIsDragging(false);
    const timer = window.setTimeout(() => {
      setRendered(false);
      setDragY(0);
    }, SHEET_TRANSITION_MS + 20);
    return () => window.clearTimeout(timer);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, onClose]);

  const handleDragPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    const target = e.target as HTMLElement | null;
    if (target && target.closest('button, input, label, a, textarea, select')) {
      return;
    }

    e.currentTarget.setPointerCapture(e.pointerId);
    const sheetHeight = sheetRef.current?.offsetHeight || FALLBACK_SHEET_HEIGHT;
    const now = performance.now();
    dragRef.current = {
      pointerId: e.pointerId,
      startY: e.clientY,
      lastY: e.clientY,
      lastTime: now,
      velocityY: 0,
      sheetHeight,
      active: true,
    };
    setIsDragging(true);
  };

  const handleDragPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const state = dragRef.current;
    if (!state.active || state.pointerId !== e.pointerId) return;

    const now = performance.now();
    const dt = Math.max(1, now - state.lastTime);
    const instVelocity = (e.clientY - state.lastY) / dt;
    state.velocityY = state.velocityY * 0.35 + instVelocity * 0.65;
    state.lastY = e.clientY;
    state.lastTime = now;

    const dy = e.clientY - state.startY;
    if (dy >= 0) {
      setDragY(dy);
    } else {
      setDragY(dy * UPWARD_DAMPING);
    }
  };

  const finishDrag = (
    e: ReactPointerEvent<HTMLDivElement>,
    cancelled: boolean,
  ) => {
    const state = dragRef.current;
    if (!state.active || state.pointerId !== e.pointerId) return;

    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    state.active = false;
    state.pointerId = null;

    const sheetHeight =
      sheetRef.current?.offsetHeight ||
      state.sheetHeight ||
      FALLBACK_SHEET_HEIGHT;
    const dragOffset = e.clientY - state.startY;
    const isPastThreshold = dragOffset > sheetHeight * DISMISS_HEIGHT_RATIO;
    const isQuickFlick =
      dragOffset > FLICK_MIN_DISTANCE_PX &&
      state.velocityY > FLICK_VELOCITY_PX_PER_MS;
    const shouldDismiss = !cancelled && (isPastThreshold || isQuickFlick);

    setIsDragging(false);
    if (shouldDismiss) {
      onClose();
    } else {
      setDragY(0);
    }
  };

  if (!rendered) return null;

  const backdropBaseOpacity = entered ? 1 : 0;
  const dragOpacityFactor =
    dragY > 0 ? Math.max(0, 1 - dragY / dragRef.current.sheetHeight) : 1;
  const backdropOpacity = backdropBaseOpacity * dragOpacityFactor;

  const sheetTransform = entered
    ? `translate3d(0, ${dragY}px, 0)`
    : 'translate3d(0, 100%, 0)';

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center"
      onClick={onClose}
    >
      {/* Dimmed Backdrop with drag-synced opacity */}
      <div
        aria-hidden="true"
        className={`absolute inset-0 ${
          surfaceVariant === 'glass'
            ? 'bg-black/30 dark:bg-black/45'
            : 'bg-black/45 dark:bg-black/65 backdrop-blur-[2px]'
        }`}
        style={{
          opacity: backdropOpacity,
          transition: isDragging
            ? 'none'
            : `opacity ${SHEET_TRANSITION_MS}ms ${SHEET_SPRING}`,
        }}
      />

      {/* Bottom Sheet Surface (Solid or iOS 26 Liquid Glass) */}
      <div
        ref={sheetRef}
        role="dialog"
        aria-modal="true"
        aria-label={ariaLabel}
        onClick={(e) => e.stopPropagation()}
        className={`relative w-full max-w-[480px] ${heightClassName} flex flex-col ${
          surfaceVariant === 'glass'
            ? 'liquid-glass-sheet rounded-t-[36px]'
            : 'bg-[var(--bg-surface)] rounded-t-[32px] border-t border-[var(--border-hairline)] shadow-[0_-12px_36px_rgba(17,19,21,0.12)] dark:shadow-[0_-20px_50px_rgba(0,0,0,0.65)]'
        } text-[var(--text-primary)] will-change-transform`}
        style={{
          transform: sheetTransform,
          transition: isDragging
            ? 'none'
            : `transform ${SHEET_TRANSITION_MS}ms ${SHEET_SPRING}`,
        }}
      >
        {/* Draggable Upper Zone: Handle + Header */}
        <div
          onPointerDown={handleDragPointerDown}
          onPointerMove={handleDragPointerMove}
          onPointerUp={(e) => finishDrag(e, false)}
          onPointerCancel={(e) => finishDrag(e, true)}
          style={{ touchAction: 'none' }}
          className={`shrink-0 cursor-grab active:cursor-grabbing select-none ${headerPaddingClassName}`}
        >
          {showGrabber && (
            <div className="pb-2.5 flex justify-center">
              <div
                aria-hidden="true"
                className="w-9 h-1 rounded-full bg-black/15 dark:bg-white/20"
              />
            </div>
          )}
          {header}
        </div>

        {/* Scrollable Content Zone */}
        <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain no-scrollbar px-4 pb-[calc(env(safe-area-inset-bottom)+20px)]">
          {children}
        </div>

        {overlay}
      </div>
    </div>
  );
}
