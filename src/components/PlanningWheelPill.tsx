import { useEffect, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { Check, ChevronsUpDown } from 'lucide-react';

export interface PlanningWheelOption<T extends string> {
  id: T;
  label: string;
}

export interface PlanningWheelPillProps<T extends string> {
  options: readonly PlanningWheelOption<T>[];
  activeId: T;
  onChange: (nextId: T) => void;
  ariaLabel?: string;
}

/**
 * Native iOS Pop-Up Button (Apple HIG › Pop-up buttons) styled in Nota's 46px Liquid Glass capsule:
 * - Full-bodied 17px Semibold label + 17px up/down chevron indicator with snug horizontal padding
 * - Tapping opens an Apple non-linear spring Liquid Glass menu of mutually exclusive planning sections
 */
export function PlanningWheelPill<T extends string>({
  options,
  activeId,
  onChange,
  ariaLabel = '切换规划板块',
}: PlanningWheelPillProps<T>) {
  const prefersReducedMotion = useReducedMotion() ?? false;
  const [menuOpen, setMenuOpen] = useState(false);

  const activeOption =
    options.find((opt) => opt.id === activeId) ?? options[0];

  useEffect(() => {
    if (!menuOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setMenuOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [menuOpen]);

  return (
    <div className="relative inline-flex justify-center">
      <motion.button
        type="button"
        aria-label={`${ariaLabel}，当前${activeOption?.label ?? ''}`}
        aria-haspopup="menu"
        aria-expanded={menuOpen}
        data-active={menuOpen ? 'true' : 'false'}
        onClick={() => setMenuOpen((prev) => !prev)}
        whileTap={prefersReducedMotion ? undefined : { scale: 0.95 }}
        transition={{ type: 'spring', stiffness: 520, damping: 28 }}
        className="nota-glass-pill h-[46px] pl-[18px] pr-[13px] rounded-full inline-flex items-center justify-center gap-1.5 select-none focus:outline-none focus-visible:ring-2 focus-visible:ring-black/25 dark:focus-visible:ring-white/35"
      >
        <span className="text-[17px] font-semibold text-[var(--text-primary)] tracking-[-0.01em] leading-[1.2] translate-y-[0.5px] whitespace-nowrap">
          {activeOption?.label ?? ''}
        </span>
        <ChevronsUpDown
          className={`w-[17px] h-[17px] shrink-0 transition-colors duration-150 ${
            menuOpen
              ? 'text-[var(--text-primary)]'
              : 'text-[var(--text-secondary)]'
          }`}
          strokeWidth={2.2}
          aria-hidden="true"
        />
      </motion.button>

      <AnimatePresence>
        {menuOpen && (
          <>
            <motion.div
              key="planning-popup-backdrop"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.16 }}
              className="fixed inset-0 z-30"
              onClick={() => setMenuOpen(false)}
              aria-hidden="true"
            />
            <div className="pointer-events-none absolute left-1/2 -translate-x-1/2 top-[54px] z-40">
              <motion.div
                key="planning-popup-menu"
                role="menu"
                aria-label={ariaLabel}
                initial={
                  prefersReducedMotion
                    ? { opacity: 0 }
                    : { opacity: 0, scale: 0.72, y: -10, filter: 'blur(6px)' }
                }
                animate={
                  prefersReducedMotion
                    ? { opacity: 1 }
                    : { opacity: 1, scale: 1, y: 0, filter: 'blur(0px)' }
                }
                exit={
                  prefersReducedMotion
                    ? { opacity: 0, transition: { duration: 0.12 } }
                    : {
                        opacity: 0,
                        scale: 0.82,
                        y: -8,
                        filter: 'blur(4px)',
                        transition: {
                          duration: 0.16,
                          ease: [0.32, 0, 0.67, 0],
                        },
                      }
                }
                transition={
                  prefersReducedMotion
                    ? { duration: 0.12 }
                    : { type: 'spring', stiffness: 460, damping: 30, mass: 0.76 }
                }
                style={{ transformOrigin: 'top center' }}
                className="pointer-events-auto liquid-glass-menu min-w-[144px] rounded-[22px] p-1.5 space-y-0.5 will-change-transform"
              >
                {options.map((opt) => {
                  const isSelected = opt.id === activeId;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      role="menuitemradio"
                      aria-checked={isSelected}
                      onClick={() => {
                        setMenuOpen(false);
                        if (opt.id !== activeId) {
                          onChange(opt.id);
                        }
                      }}
                      className={`w-full px-3.5 py-2.5 rounded-[15px] text-[15px] flex items-center justify-between gap-3 transition-all duration-150 active:scale-[0.97] ${
                        isSelected
                          ? 'bg-black/[0.07] dark:bg-white/[0.13] text-[var(--text-primary)] font-semibold'
                          : 'text-[var(--text-secondary)] hover:bg-black/[0.04] dark:hover:bg-white/[0.07] hover:text-[var(--text-primary)] font-medium'
                      }`}
                    >
                      <span>{opt.label}</span>
                      {isSelected && (
                        <Check
                          className="w-4 h-4 text-[var(--text-primary)] shrink-0"
                          strokeWidth={2.3}
                          aria-hidden="true"
                        />
                      )}
                    </button>
                  );
                })}
              </motion.div>
            </div>
          </>
        )}
      </AnimatePresence>
    </div>
  );
}
