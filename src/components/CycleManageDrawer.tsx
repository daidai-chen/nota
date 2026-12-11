import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Calendar, Check, RotateCw, Trash2, X } from 'lucide-react';
import type { BudgetCycle } from '../types/ledger';
import {
  addDays,
  diffDays,
  formatCycleRangeName,
  getDaysInMonth,
  getYearMonth,
  isValidDateString,
  parseDateString,
} from '../core/budget';
import { BottomSheet } from './BottomSheet';
import { DatePickerSheet } from './DatePickerSheet';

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

function formatDateButtonLabel(dateStr: string): string {
  if (!isValidDateString(dateStr)) return '选择日期';
  const { year, month, day } = parseDateString(dateStr);
  return `${year}.${String(month).padStart(2, '0')}.${String(day).padStart(2, '0')}`;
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
  const [datePickerTarget, setDatePickerTarget] = useState<
    'start' | 'end' | null
  >(null);
  const [error, setError] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  useEffect(() => {
    if (!open) {
      setDatePickerTarget(null);
      return;
    }
    const defaults = getDefaultNewCycleDates(today, latestCycle);
    setStartDate(defaults.startDate);
    setEndDate(defaults.endDate);
    setDatePickerTarget(null);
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
        className="liquid-glass-circle-btn relative before:content-[''] before:absolute before:-inset-0.5 w-10 h-10 rounded-full flex items-center justify-center text-[var(--text-primary)] active:scale-95 transition-transform shrink-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-black/25 dark:focus-visible:ring-white/35"
      >
        <X className="w-[18px] h-[18px]" strokeWidth={2} />
      </button>

      <h2 className="text-[16px] font-medium text-[var(--text-primary)] tracking-tight truncate">
        生活费周期
      </h2>

      <div className="w-10 h-10 shrink-0" aria-hidden="true" />
    </div>
  );

  return (
    <>
      <BottomSheet
        open={open}
        ariaLabel="管理生活费周期"
        onClose={onClose}
        header={header}
        surfaceVariant="glass"
        showGrabber={true}
        headerPaddingClassName="px-4 pt-2.5 pb-2"
        heightClassName="max-h-[86vh]"
      >
        <div
          className="space-y-5 pb-3 pt-1"
          onClick={() => {
            if (confirmDeleteId !== null) setConfirmDeleteId(null);
          }}
        >
          {/* Open Regular-Weight List of Existing & Historical Cycles */}
          {sortedCyclesDesc.length > 0 && (
            <section aria-label="已建生活费周期" className="space-y-1">
              <div className="px-1 pb-1 flex items-center justify-between">
                <span className="text-[13px] font-normal text-[var(--text-secondary)]">
                  切换周期（同步统计页）
                </span>
                <span className="text-[12px] font-normal text-[var(--text-tertiary)] tabular-nums">
                  共 {sortedCyclesDesc.length} 期
                </span>
              </div>

              <div className="divide-y divide-[var(--border-hairline)]">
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
                      className="py-3 px-1 flex items-center justify-between gap-3"
                    >
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setConfirmDeleteId(null);
                          onSelectCycle(cycle.id);
                          onClose();
                        }}
                        className="min-w-0 flex-1 text-left active:opacity-65 transition-opacity"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <span
                            className={`text-[15px] tabular-nums truncate ${
                              isActive
                                ? 'font-medium text-[var(--text-primary)]'
                                : 'font-normal text-[var(--text-primary)]'
                            }`}
                          >
                            {label}
                          </span>
                          {isActive && (
                            <span className="inline-flex items-center gap-0.5 px-2 py-0.5 rounded-full bg-[var(--accent-bg)] text-[var(--accent-text)] text-[11px] font-medium shrink-0">
                              <Check className="w-3 h-3" strokeWidth={2.4} />
                              当前
                            </span>
                          )}
                        </div>
                        <div className="mt-1 text-[12.5px] font-normal text-[var(--text-secondary)] tabular-nums truncate">
                          {cycle.startDate} ~ {cycle.endDate} · 共 {days} 天
                        </div>
                      </button>

                      {/* Two-step in-place delete with #E0434B confirmation & 44×44px invisible hit target */}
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
                        className={`relative shrink-0 rounded-full transition-all active:scale-95 flex items-center justify-center ${
                          isConfirming
                            ? "before:content-[''] before:absolute before:-inset-y-1.5 before:-inset-x-0.5 h-8 px-3 bg-[#E0434B] text-white text-[12px] font-medium shadow-sm"
                            : "before:content-[''] before:absolute before:-inset-1.5 w-8 h-8 bg-black/[0.05] dark:bg-white/[0.1] text-[var(--text-secondary)] hover:bg-[var(--danger-soft)] hover:text-[var(--budget-over)]"
                        }`}
                      >
                        {isConfirming ? (
                          '确认删除'
                        ) : (
                          <Trash2 className="w-3.5 h-3.5" strokeWidth={1.9} />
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
              className="w-full rounded-[22px] bg-black/[0.045] dark:bg-white/[0.08] px-4 py-3.5 flex items-center justify-between gap-3 text-left active:scale-[0.985] transition-transform"
            >
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-9 h-9 rounded-full bg-black/[0.06] dark:bg-white/[0.12] flex items-center justify-center shrink-0">
                  <RotateCw
                    className="w-4 h-4 text-[var(--text-primary)]"
                    strokeWidth={1.9}
                  />
                </div>
                <div className="min-w-0">
                  <div className="text-[14px] font-medium text-[var(--text-primary)] truncate">
                    沿用上期 {renewalPreset.days} 天开启新周期
                  </div>
                  <div className="text-[12.5px] font-normal text-[var(--text-secondary)] tabular-nums truncate mt-0.5">
                    {renewalPreset.rangeLabel}（{renewalPreset.startDate} 起）
                  </div>
                </div>
              </div>
              <span className="px-3.5 py-1.5 rounded-full bg-[var(--accent-bg)] text-[var(--accent-text)] text-[12px] font-medium shrink-0">
                开启
              </span>
            </button>
          )}

          {/* Create New Custom Cycle Form using unified DatePickerSheet */}
          <form
            onSubmit={handleSubmit}
            onClick={(e) => e.stopPropagation()}
            className="pt-2 border-t border-[var(--border-hairline)] space-y-3.5"
          >
            <div className="px-0.5 flex items-center justify-between gap-2">
              <h3 className="text-[14px] font-medium text-[var(--text-primary)]">
                新建生活费周期
              </h3>
              {selectedDays > 0 && (
                <span className="text-[12.5px] font-normal text-[var(--text-secondary)] tabular-nums">
                  共 {selectedDays} 天
                </span>
              )}
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                aria-label={`选择开始日期，当前为 ${formatDateButtonLabel(startDate)}`}
                onClick={() => setDatePickerTarget('start')}
                className="min-h-[48px] px-3.5 py-2.5 rounded-2xl bg-black/[0.05] dark:bg-white/[0.09] text-left flex flex-col justify-center active:scale-[0.98] transition-transform focus:outline-none focus-visible:ring-2 focus-visible:ring-black/20 dark:focus-visible:ring-white/30"
              >
                <span className="text-[11.5px] font-normal text-[var(--text-secondary)] leading-none">
                  开始日期
                </span>
                <span className="mt-1.5 inline-flex items-center gap-1.5 text-[14px] font-normal text-[var(--text-primary)] tabular-nums leading-none">
                  <Calendar
                    className="w-3.5 h-3.5 text-[var(--text-secondary)] shrink-0"
                    strokeWidth={1.85}
                    aria-hidden="true"
                  />
                  <span className="truncate">
                    {formatDateButtonLabel(startDate)}
                  </span>
                </span>
              </button>

              <button
                type="button"
                aria-label={`选择结束日期，当前为 ${formatDateButtonLabel(endDate)}`}
                onClick={() => setDatePickerTarget('end')}
                className="min-h-[48px] px-3.5 py-2.5 rounded-2xl bg-black/[0.05] dark:bg-white/[0.09] text-left flex flex-col justify-center active:scale-[0.98] transition-transform focus:outline-none focus-visible:ring-2 focus-visible:ring-black/20 dark:focus-visible:ring-white/30"
              >
                <span className="text-[11.5px] font-normal text-[var(--text-secondary)] leading-none">
                  结束日期
                </span>
                <span className="mt-1.5 inline-flex items-center gap-1.5 text-[14px] font-normal text-[var(--text-primary)] tabular-nums leading-none">
                  <Calendar
                    className="w-3.5 h-3.5 text-[var(--text-secondary)] shrink-0"
                    strokeWidth={1.85}
                    aria-hidden="true"
                  />
                  <span className="truncate">
                    {formatDateButtonLabel(endDate)}
                  </span>
                </span>
              </button>
            </div>

            {error && (
              <p className="text-[12px] font-normal text-[var(--budget-over)] text-center">
                {error}
              </p>
            )}

            <button
              type="submit"
              disabled={!isRangeValid}
              className={`w-full h-12 rounded-full text-[15px] font-medium transition-all ${
                isRangeValid
                  ? 'bg-[var(--accent-bg)] text-[var(--accent-text)] active:scale-[0.98]'
                  : 'bg-black/[0.06] dark:bg-white/[0.09] text-[var(--text-tertiary)] cursor-not-allowed'
              }`}
            >
              保存并设为当前周期
            </button>
          </form>
        </div>
      </BottomSheet>

      {/* Unified Half-Screen Continuous Calendar Date Picker Sheet */}
      <DatePickerSheet
        open={datePickerTarget !== null}
        placement="viewport"
        title={datePickerTarget === 'end' ? '选择结束日期' : '选择开始日期'}
        value={
          datePickerTarget === 'end' ? endDate || today : startDate || today
        }
        today={today}
        onCancel={() => setDatePickerTarget(null)}
        onConfirm={(nextDate) => {
          if (datePickerTarget === 'start') {
            setStartDate(nextDate);
            if (endDate && nextDate > endDate) {
              setEndDate(nextDate);
            }
          } else if (datePickerTarget === 'end') {
            setEndDate(nextDate);
          }
          setError('');
          setDatePickerTarget(null);
        }}
      />
    </>
  );
}
