import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  CalendarRange,
  Check,
  RotateCw,
  Trash2,
  X,
} from 'lucide-react';
import type { BudgetCycle } from '../types/ledger';
import {
  addDays,
  diffDays,
  formatCycleRangeName,
  getDaysInMonth,
  getYearMonth,
  isValidDateString,
} from '../core/budget';
import { BottomSheet } from './BottomSheet';

export interface CycleManageDrawerProps {
  open: boolean;
  today: string;
  cycles: BudgetCycle[];
  activeCycleId: string | null;
  onClose: () => void;
  onSelectCycle: (cycleId: string) => void;
  onCreateCycle: (payload: { startDate: string; endDate: string }) => void;
  onDeleteCycle: (cycleId: string) => void;
}

function getLatestCycle(cycles: BudgetCycle[]): BudgetCycle | null {
  if (cycles.length === 0) return null;
  return [...cycles].sort((a, b) => {
    if (a.endDate !== b.endDate) return a.endDate < b.endDate ? 1 : -1;
    if (a.startDate !== b.startDate) return a.startDate < b.startDate ? 1 : -1;
    return b.createdAt - a.createdAt;
  })[0];
}

function getDefaultNewCycleDates(
  today: string,
  latestCycle: BudgetCycle | null,
): { startDate: string; endDate: string } {
  if (latestCycle) {
    const prevDays = Math.max(
      1,
      diffDays(latestCycle.startDate, latestCycle.endDate) + 1,
    );
    const startDate = addDays(latestCycle.endDate, 1);
    const endDate = addDays(startDate, prevDays - 1);
    return { startDate, endDate };
  }

  const ym = getYearMonth(today);
  const lastDay = String(getDaysInMonth(ym)).padStart(2, '0');
  return {
    startDate: `${ym}-01`,
    endDate: `${ym}-${lastDay}`,
  };
}

export function CycleManageDrawer({
  open,
  today,
  cycles,
  activeCycleId,
  onClose,
  onSelectCycle,
  onCreateCycle,
  onDeleteCycle,
}: CycleManageDrawerProps) {
  const latestCycle = useMemo(() => getLatestCycle(cycles), [cycles]);

  const sortedCyclesDesc = useMemo(() => {
    return [...cycles].sort((a, b) => {
      if (a.startDate !== b.startDate) return a.startDate < b.startDate ? 1 : -1;
      if (a.endDate !== b.endDate) return a.endDate < b.endDate ? 1 : -1;
      return b.createdAt - a.createdAt;
    });
  }, [cycles]);

  const renewalPreset = useMemo(() => {
    if (!latestCycle) return null;
    const days = Math.max(
      1,
      diffDays(latestCycle.startDate, latestCycle.endDate) + 1,
    );
    const startDate = addDays(latestCycle.endDate, 1);
    const endDate = addDays(startDate, days - 1);
    return {
      days,
      startDate,
      endDate,
      rangeLabel: formatCycleRangeName(startDate, endDate),
    };
  }, [latestCycle]);

  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [error, setError] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    const defaults = getDefaultNewCycleDates(today, latestCycle);
    setStartDate(defaults.startDate);
    setEndDate(defaults.endDate);
    setError('');
    setConfirmDeleteId(null);
  }, [open, today, latestCycle]);

  const isRangeValid =
    isValidDateString(startDate) &&
    isValidDateString(endDate) &&
    endDate >= startDate;

  const selectedDays = isRangeValid ? diffDays(startDate, endDate) + 1 : 0;

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!isRangeValid) {
      setError('请选择有效的开始与结束日期（结束日期不能早于开始日期）');
      return;
    }
    onCreateCycle({ startDate, endDate });
    onClose();
  };

  const handleQuickRenew = () => {
    if (!renewalPreset) return;
    onCreateCycle({
      startDate: renewalPreset.startDate,
      endDate: renewalPreset.endDate,
    });
    onClose();
  };

  const header = (
    <div className="flex items-center justify-between gap-2">
      <button
        type="button"
        aria-label="关闭"
        onClick={onClose}
        className="relative before:content-[''] before:absolute before:-inset-1 w-9 h-9 rounded-full bg-[var(--bg-subtle)] flex items-center justify-center text-[var(--text-primary)] active:scale-95 transition-transform shrink-0"
      >
        <X className="w-4 h-4" strokeWidth={2.2} />
      </button>

      <div className="flex items-center gap-1.5 min-w-0">
        <CalendarRange
          className="w-[17px] h-[17px] text-[var(--text-primary)] shrink-0"
          strokeWidth={2}
        />
        <h2 className="text-[15px] font-extrabold text-[var(--text-primary)] tracking-tight truncate">
          生活费周期
        </h2>
      </div>

      <div className="w-9 h-9 shrink-0" aria-hidden="true" />
    </div>
  );

  return (
    <BottomSheet
      open={open}
      ariaLabel="管理生活费周期"
      onClose={onClose}
      header={header}
      heightClassName="max-h-[84vh]"
    >
      <div
        className="space-y-4 pb-2"
        onClick={() => {
          if (confirmDeleteId !== null) setConfirmDeleteId(null);
        }}
      >
        {/* Existing & Historical Cycles */}
        {sortedCyclesDesc.length > 0 && (
          <section aria-label="已建生活费周期" className="space-y-2">
            <div className="px-1 flex items-center justify-between">
              <span className="text-[12px] font-medium text-[var(--text-secondary)]">
                切换周期（同步统计页）
              </span>
              <span className="text-[11px] font-medium text-[var(--text-tertiary)] tabular-nums">
                共 {sortedCyclesDesc.length} 期
              </span>
            </div>

            <div className="space-y-2">
              {sortedCyclesDesc.map((cycle) => {
                const isActive = cycle.id === activeCycleId;
                const isConfirming = confirmDeleteId === cycle.id;
                const days = Math.max(
                  1,
                  diffDays(cycle.startDate, cycle.endDate) + 1,
                );
                const label =
                  cycle.name ||
                  formatCycleRangeName(cycle.startDate, cycle.endDate);

                return (
                  <div
                    key={cycle.id}
                    className={`rounded-[22px] border px-3.5 py-3 flex items-center justify-between gap-2.5 transition-colors ${
                      isActive
                        ? 'bg-[var(--bg-subtle)] border-black/15 dark:border-white/25'
                        : 'bg-[var(--bg-subtle)]/70 border-transparent'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setConfirmDeleteId(null);
                        onSelectCycle(cycle.id);
                        onClose();
                      }}
                      className="min-w-0 flex-1 text-left"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="text-[14.5px] font-bold text-[var(--text-primary)] tabular-nums truncate">
                          {label}
                        </span>
                        {isActive && (
                          <span className="inline-flex items-center gap-0.5 px-2 py-0.5 rounded-full bg-[var(--accent-bg)] text-[var(--accent-text)] text-[11px] font-bold shrink-0">
                            <Check className="w-3 h-3" strokeWidth={2.8} />
                            当前
                          </span>
                        )}
                      </div>
                      <div className="mt-0.5 text-[11.5px] text-[var(--text-secondary)] tabular-nums truncate">
                        {cycle.startDate} ~ {cycle.endDate} · 共 {days} 天
                      </div>
                    </button>

                    <button
                      type="button"
                      aria-label={isConfirming ? '确认删除周期' : '删除周期'}
                      onClick={(e) => {
                        e.stopPropagation();
                        if (isConfirming) {
                          onDeleteCycle(cycle.id);
                          setConfirmDeleteId(null);
                        } else {
                          setConfirmDeleteId(cycle.id);
                        }
                      }}
                      className={`shrink-0 rounded-full transition-all active:scale-95 flex items-center justify-center ${
                        isConfirming
                          ? 'h-8 px-3 bg-[var(--danger-bg)] text-white text-[12px] font-bold shadow-sm'
                          : 'w-8 h-8 bg-[var(--bg-surface)] border border-[var(--border-hairline)] text-[var(--text-secondary)] hover:bg-[var(--danger-soft)] hover:text-[var(--danger-text)]'
                      }`}
                    >
                      {isConfirming ? (
                        '确认删除'
                      ) : (
                        <Trash2 className="w-3.5 h-3.5" strokeWidth={2} />
                      )}
                    </button>
                  </div>
                );
              })}
            </div>
          </section>
        )}

        {/* One-tap Renewal from Latest Cycle */}
        {renewalPreset && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              handleQuickRenew();
            }}
            className="w-full rounded-[22px] bg-[var(--bg-subtle)] px-4 py-3.5 flex items-center justify-between gap-3 text-left active:scale-[0.985] transition-all"
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-9 h-9 rounded-full bg-[var(--bg-surface)] flex items-center justify-center shrink-0">
                <RotateCw
                  className="w-4 h-4 text-[var(--text-primary)]"
                  strokeWidth={2.2}
                />
              </div>
              <div className="min-w-0">
                <div className="text-[13.5px] font-bold text-[var(--text-primary)] truncate">
                  沿用上期 {renewalPreset.days} 天开启新周期
                </div>
                <div className="text-[11.5px] text-[var(--text-secondary)] tabular-nums truncate mt-0.5">
                  {renewalPreset.rangeLabel}（{renewalPreset.startDate} 起）
                </div>
              </div>
            </div>
            <span className="px-3 py-1 rounded-full bg-[var(--accent-bg)] text-[var(--accent-text)] text-[11.5px] font-bold shrink-0">
              开启
            </span>
          </button>
        )}

        {/* Create New Custom Cycle Form */}
        <form
          onSubmit={handleSubmit}
          onClick={(e) => e.stopPropagation()}
          className="rounded-[24px] bg-[var(--bg-subtle)] p-4 space-y-3.5"
        >
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-[13.5px] font-bold text-[var(--text-primary)]">
              新建生活费周期
            </h3>
            {selectedDays > 0 && (
              <span className="text-[11.5px] font-semibold text-[var(--text-secondary)] tabular-nums">
                共 {selectedDays} 天
              </span>
            )}
          </div>

          <div className="grid grid-cols-2 gap-3">
            <label className="block min-w-0 w-full overflow-hidden">
              <span className="block text-[12px] font-medium text-[var(--text-secondary)]">
                开始日期
              </span>
              <input
                type="date"
                value={startDate}
                onChange={(e) => {
                  const nextStart = e.target.value;
                  setStartDate(nextStart);
                  if (nextStart && endDate && nextStart > endDate) {
                    setEndDate(nextStart);
                  }
                  setError('');
                }}
                className="mt-1.5 flex items-center w-full min-w-0 max-w-full box-border appearance-none h-11 px-3 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-hairline)] text-[14px] text-[var(--text-primary)] focus:outline-none focus:ring-2 focus:ring-black/15 dark:focus:ring-white/25"
                required
              />
            </label>

            <label className="block min-w-0 w-full overflow-hidden">
              <span className="block text-[12px] font-medium text-[var(--text-secondary)]">
                结束日期
              </span>
              <input
                type="date"
                value={endDate}
                min={startDate || undefined}
                onChange={(e) => {
                  setEndDate(e.target.value);
                  setError('');
                }}
                className="mt-1.5 flex items-center w-full min-w-0 max-w-full box-border appearance-none h-11 px-3 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-hairline)] text-[14px] text-[var(--text-primary)] focus:outline-none focus:ring-2 focus:ring-black/15 dark:focus:ring-white/25"
                required
              />
            </label>
          </div>

          {error && (
            <p className="text-[12px] font-medium text-[var(--danger-text)] text-center">
              {error}
            </p>
          )}

          <button
            type="submit"
            disabled={!isRangeValid}
            className={`w-full h-11 rounded-full text-[14px] font-bold transition-all ${
              isRangeValid
                ? 'bg-[var(--accent-bg)] text-[var(--accent-text)] active:scale-[0.98]'
                : 'bg-[var(--bg-surface)] text-[var(--text-tertiary)] cursor-not-allowed'
            }`}
          >
            保存并设为当前周期
          </button>
        </form>
      </div>
    </BottomSheet>
  );
}
