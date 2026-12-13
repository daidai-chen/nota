import { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import {
  ArrowLeft,
  Calendar,
  Inbox,
  MoreHorizontal,
  Pencil,
  Trash2,
  X,
} from 'lucide-react';
import type { SavingsGoal } from '../types/ledger';
import { formatMoney, roundMoney } from '../core/budget';
import { getSavingsGoalSnapshot } from '../core/savings';
import { CategoryIcon, getCategoryBadgeBg } from '../utils/icons';
import { DatePickerSheet } from './DatePickerSheet';
import { EMPTY_STATE_COPY, EmptyState } from './EmptyState';
import { RollingAmount } from './RollingAmount';
import {
  applyDecimalAmountKey,
  formatDateDot,
  FramelessNumericKeypad,
  GlassFormSheet,
  HEADER_BADGE_MASK,
} from './PlanningFormPrimitives';

export type SavingsActionMode = 'deposit' | 'withdraw';

export interface SavingsDetailDrawerProps {
  open: boolean;
  goal: SavingsGoal | null;
  today: string;
  initialAction?: SavingsActionMode | null;
  onClose: () => void;
  onEditGoal: (goal: SavingsGoal) => void;
  onDeleteGoal: (goalId: string) => void;
  onAddRecord: (
    goalId: string,
    payload: {
      type: SavingsActionMode;
      amount: number;
      date: string;
      note?: string;
    },
  ) => void;
  onDeleteRecord: (goalId: string, recordId: string) => void;
}

export function SavingsDetailDrawer({
  open,
  goal,
  today,
  initialAction = null,
  onClose,
  onEditGoal,
  onDeleteGoal,
  onAddRecord,
  onDeleteRecord,
}: SavingsDetailDrawerProps) {
  const prefersReducedMotion = useReducedMotion() ?? false;
  const lastGoalRef = useRef<SavingsGoal | null>(goal);
  if (goal) {
    lastGoalRef.current = goal;
  }
  const activeGoal = goal ?? lastGoalRef.current;

  const [menuOpen, setMenuOpen] = useState(false);
  const [confirmDeleteGoal, setConfirmDeleteGoal] = useState(false);
  const [confirmDeleteRecordId, setConfirmDeleteRecordId] = useState<
    string | null
  >(null);

  // Inline deposit / withdraw entry mode (single-sheet discipline, zero stacked sheets)
  const [actionMode, setActionMode] = useState<SavingsActionMode | null>(null);
  const [amountStr, setAmountStr] = useState('0');
  const [recordDate, setRecordDate] = useState(today);
  const [note, setNote] = useState('');
  const [datePickerOpen, setDatePickerOpen] = useState(false);

  useEffect(() => {
    if (open) {
      setMenuOpen(false);
      setConfirmDeleteGoal(false);
      setConfirmDeleteRecordId(null);
      setDatePickerOpen(false);
      if (initialAction) {
        setActionMode(initialAction);
        setAmountStr('0');
        setRecordDate(today);
        setNote('');
      } else {
        setActionMode(null);
      }
    }
  }, [open, goal?.id, initialAction, today]);

  useEffect(() => {
    if (!menuOpen) return;
    const handleOutside = (e: PointerEvent) => {
      const target = e.target as HTMLElement | null;
      if (target?.closest('[data-savings-detail-menu]')) return;
      setMenuOpen(false);
      setConfirmDeleteGoal(false);
    };
    document.addEventListener('pointerdown', handleOutside, true);
    return () =>
      document.removeEventListener('pointerdown', handleOutside, true);
  }, [menuOpen]);

  const snapshot = useMemo(() => {
    if (!activeGoal) return null;
    return getSavingsGoalSnapshot(activeGoal, today);
  }, [activeGoal, today]);

  const enterActionMode = (mode: SavingsActionMode) => {
    setMenuOpen(false);
    setConfirmDeleteGoal(false);
    setConfirmDeleteRecordId(null);
    setActionMode(mode);
    setAmountStr('0');
    setRecordDate(today);
    setNote('');
  };

  const parsedAmount = roundMoney(parseFloat(amountStr) || 0);
  const maxWithdrawExceeded =
    actionMode === 'withdraw' &&
    snapshot !== null &&
    parsedAmount > snapshot.savedAmount;
  const canSubmitRecord =
    activeGoal !== null &&
    actionMode !== null &&
    parsedAmount > 0 &&
    !maxWithdrawExceeded;

  const handleSubmitRecord = () => {
    if (!activeGoal || !actionMode || !canSubmitRecord) return;
    onAddRecord(activeGoal.id, {
      type: actionMode,
      amount: parsedAmount,
      date: recordDate,
      ...(note.trim() ? { note: note.trim() } : {}),
    });
    setActionMode(null);
    setAmountStr('0');
    setNote('');
  };

  const isInputMode = actionMode !== null;

  const header = isInputMode ? (
    <div className="relative flex items-center justify-between gap-2">
      <button
        type="button"
        aria-label="返回目标详情"
        onClick={() => setActionMode(null)}
        className="liquid-glass-circle-btn relative before:content-[''] before:absolute before:-inset-0.5 w-10 h-10 rounded-full flex items-center justify-center text-[var(--text-primary)] active:scale-95 transition-transform shrink-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-black/25 dark:focus-visible:ring-white/35"
      >
        <ArrowLeft className="w-[18px] h-[18px]" strokeWidth={2} />
      </button>

      <h2 className="text-[16px] font-medium text-[var(--text-primary)] tracking-tight truncate">
        {actionMode === 'deposit' ? '存一笔' : '取一笔'}
        {activeGoal ? ` · ${activeGoal.name}` : ''}
      </h2>

      <div className="w-10 h-10 shrink-0" aria-hidden="true" />
    </div>
  ) : (
    <div className="relative flex items-center justify-between gap-2">
      <button
        type="button"
        aria-label="关闭"
        onClick={onClose}
        className="liquid-glass-circle-btn relative before:content-[''] before:absolute before:-inset-0.5 w-10 h-10 rounded-full flex items-center justify-center text-[var(--text-primary)] active:scale-95 transition-transform shrink-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-black/25 dark:focus-visible:ring-white/35"
      >
        <X className="w-[18px] h-[18px]" strokeWidth={2} />
      </button>

      <div className="min-w-0 flex-1 flex items-center justify-center gap-2 px-1">
        {activeGoal && (
          <div
            className="category-badge-squircle w-[28px] h-[28px] rounded-[10px] flex items-center justify-center shrink-0"
            style={{
              backgroundColor: getCategoryBadgeBg(
                activeGoal.id,
                activeGoal.emoji,
              ),
              WebkitMaskImage: HEADER_BADGE_MASK,
              maskImage: HEADER_BADGE_MASK,
              WebkitMaskSize: '100% 100%',
              maskSize: '100% 100%',
              WebkitMaskRepeat: 'no-repeat',
              maskRepeat: 'no-repeat',
            }}
          >
            <CategoryIcon name={activeGoal.emoji} className="text-[15px]" />
          </div>
        )}
        <h2 className="text-[16px] font-medium text-[var(--text-primary)] tracking-tight truncate">
          {activeGoal?.name ?? '储蓄目标'}
        </h2>
      </div>

      <div className="relative shrink-0" data-savings-detail-menu>
        <button
          type="button"
          aria-label="更多操作"
          aria-haspopup="menu"
          aria-expanded={menuOpen}
          onClick={() => {
            setMenuOpen((prev) => !prev);
            setConfirmDeleteGoal(false);
          }}
          className="liquid-glass-circle-btn relative before:content-[''] before:absolute before:-inset-0.5 w-10 h-10 rounded-full flex items-center justify-center text-[var(--text-primary)] active:scale-95 transition-transform focus:outline-none focus-visible:ring-2 focus-visible:ring-black/25 dark:focus-visible:ring-white/35"
        >
          <MoreHorizontal className="w-[18px] h-[18px]" strokeWidth={2} />
        </button>

        <AnimatePresence>
          {menuOpen && activeGoal && (
            <motion.div
              role="menu"
              aria-label="储蓄目标操作菜单"
              initial={
                prefersReducedMotion
                  ? { opacity: 0 }
                  : { opacity: 0, scale: 0.78, y: -8, filter: 'blur(5px)' }
              }
              animate={
                prefersReducedMotion
                  ? { opacity: 1 }
                  : { opacity: 1, scale: 1, y: 0, filter: 'blur(0px)' }
              }
              exit={
                prefersReducedMotion
                  ? { opacity: 0, transition: { duration: 0.1 } }
                  : {
                      opacity: 0,
                      scale: 0.85,
                      y: -6,
                      filter: 'blur(4px)',
                      transition: { duration: 0.14 },
                    }
              }
              transition={
                prefersReducedMotion
                  ? { duration: 0.1 }
                  : { type: 'spring', stiffness: 460, damping: 30, mass: 0.76 }
              }
              style={{ transformOrigin: 'top right' }}
              className="liquid-glass-menu absolute right-0 top-[48px] z-40 w-[176px] rounded-[22px] p-1.5 space-y-0.5 will-change-transform"
            >
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setMenuOpen(false);
                  setConfirmDeleteGoal(false);
                  onEditGoal(activeGoal);
                }}
                className="w-full px-3.5 py-2.5 rounded-[15px] flex items-center gap-2.5 text-[14px] font-normal text-[var(--text-primary)] hover:bg-black/[0.04] dark:hover:bg-white/[0.08] active:scale-[0.98] transition-all"
              >
                <Pencil
                  className="w-4 h-4 text-[var(--text-secondary)] shrink-0"
                  strokeWidth={1.9}
                />
                <span>编辑目标</span>
              </button>

              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  if (confirmDeleteGoal) {
                    setMenuOpen(false);
                    setConfirmDeleteGoal(false);
                    onDeleteGoal(activeGoal.id);
                  } else {
                    setConfirmDeleteGoal(true);
                  }
                }}
                className={`w-full px-3.5 py-2.5 rounded-[15px] flex items-center gap-2.5 text-[14px] active:scale-[0.98] transition-all ${
                  confirmDeleteGoal
                    ? 'bg-[#E0434B] text-white font-medium shadow-sm'
                    : 'text-[var(--danger-text)] font-normal hover:bg-[var(--danger-soft)]'
                }`}
              >
                <Trash2 className="w-4 h-4 shrink-0" strokeWidth={1.9} />
                <span>{confirmDeleteGoal ? '确认删除' : '删除目标'}</span>
              </button>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </div>
  );

  const footer =
    activeGoal && snapshot ? (
      isInputMode ? (
        <>
          <FramelessNumericKeypad
            disabledTabIndex={datePickerOpen}
            onKey={(key) =>
              setAmountStr((prev) => applyDecimalAmountKey(prev, key))
            }
            onClear={() => setAmountStr('0')}
          />
          <button
            type="button"
            disabled={!canSubmitRecord}
            onClick={handleSubmitRecord}
            className={`nota-footer-btn mt-2 w-full rounded-full text-[15px] font-medium transition-all ${
              canSubmitRecord
                ? 'bg-[var(--accent-bg)] text-[var(--accent-text)] active:scale-[0.98]'
                : 'bg-black/[0.06] dark:bg-white/[0.09] text-[var(--text-tertiary)] cursor-not-allowed'
            }`}
          >
            {actionMode === 'deposit' ? '确认存入' : '确认取出'}
          </button>
        </>
      ) : (
        <div className="grid grid-cols-2 gap-2.5 pt-1">
          <button
            type="button"
            onClick={() => enterActionMode('deposit')}
            className="h-[50px] rounded-full bg-[var(--accent-bg)] text-[var(--accent-text)] text-[15px] font-semibold active:scale-[0.98] transition-transform focus:outline-none focus-visible:ring-2 focus-visible:ring-black/25 dark:focus-visible:ring-white/35"
          >
            存一笔
          </button>
          <button
            type="button"
            disabled={snapshot.savedAmount <= 0}
            onClick={() => enterActionMode('withdraw')}
            className={`h-[50px] rounded-full text-[15px] font-semibold transition-all focus:outline-none focus-visible:ring-2 focus-visible:ring-black/25 dark:focus-visible:ring-white/35 ${
              snapshot.savedAmount > 0
                ? 'bg-[var(--bg-subtle)] text-[var(--text-primary)] active:scale-[0.98]'
                : 'bg-black/[0.045] dark:bg-white/[0.07] text-[var(--text-tertiary)] cursor-not-allowed'
            }`}
          >
            取一笔
          </button>
        </div>
      )
    ) : null;

  return (
    <>
      <GlassFormSheet
        open={open}
        ariaLabel={activeGoal ? `${activeGoal.name}详情` : '储蓄目标详情'}
        onClose={() => {
          if (isInputMode) {
            setActionMode(null);
          } else {
            onClose();
          }
        }}
        disableEscape={datePickerOpen}
        zIndexClassName="z-[55]"
        header={header}
        topFixed={
          isInputMode && snapshot ? (
            <div className="shrink-0 px-5 pt-0.5 pb-2 overflow-visible">
              <RollingAmount
                value={amountStr}
                isZero={amountStr === '0'}
                variant="budgetForm"
                layoutGroupId="nota-savings-record-amount"
                ariaLabelPrefix={
                  actionMode === 'deposit' ? '存入金额' : '取出金额'
                }
              />

              {/* Helpful quick-fill chip & inline validation */}
              <div className="mt-1.5 flex items-center justify-center gap-2">
                {actionMode === 'deposit' && snapshot.remainingAmount > 0 && (
                  <button
                    type="button"
                    onClick={() =>
                      setAmountStr(String(snapshot.remainingAmount))
                    }
                    className="h-8 px-3 rounded-full bg-black/[0.045] dark:bg-white/[0.08] text-[12px] font-medium text-[var(--text-secondary)] tabular-nums active:scale-95 transition-transform"
                  >
                    补齐差额 ¥{formatMoney(snapshot.remainingAmount)}
                  </button>
                )}
                {actionMode === 'withdraw' && snapshot.savedAmount > 0 && (
                  <button
                    type="button"
                    onClick={() => setAmountStr(String(snapshot.savedAmount))}
                    className="h-8 px-3 rounded-full bg-black/[0.045] dark:bg-white/[0.08] text-[12px] font-medium text-[var(--text-secondary)] tabular-nums active:scale-95 transition-transform"
                  >
                    最多可取 ¥{formatMoney(snapshot.savedAmount)}
                  </button>
                )}
              </div>

              {maxWithdrawExceeded && (
                <p className="mt-1.5 text-center text-[12px] font-medium text-[var(--danger-text)] tabular-nums">
                  取出金额不能超过当前已存 ¥
                  {formatMoney(snapshot.savedAmount)}
                </p>
              )}
            </div>
          ) : null
        }
        footer={footer}
      >
        {activeGoal && snapshot ? (
          isInputMode ? (
            <div className="space-y-2.5 pt-1">
              <button
                type="button"
                aria-label={`日期 ${formatDateDot(recordDate)}，点击更改`}
                onClick={() => setDatePickerOpen(true)}
                className="w-full min-h-[44px] px-3.5 py-2.5 rounded-2xl bg-black/[0.045] dark:bg-white/[0.08] flex items-center justify-between gap-2 active:scale-[0.99] transition-transform"
              >
                <span className="text-[13.5px] text-[var(--text-secondary)]">
                  日期
                </span>
                <span className="inline-flex items-center gap-1.5 text-[14px] font-medium text-[var(--text-primary)] tabular-nums">
                  <Calendar
                    className="w-3.5 h-3.5 text-[var(--text-secondary)]"
                    strokeWidth={1.85}
                    aria-hidden="true"
                  />
                  <span>{formatDateDot(recordDate)}</span>
                </span>
              </button>

              <input
                type="text"
                maxLength={40}
                aria-label="备注"
                placeholder="添加备注（可选）"
                value={note}
                onChange={(e) => setNote(e.target.value)}
                className="w-full h-11 px-3.5 rounded-2xl bg-black/[0.045] dark:bg-white/[0.08] text-[16px] text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)] placeholder:text-[14px] focus:outline-none focus-visible:ring-2 focus-visible:ring-black/20 dark:focus-visible:ring-white/30"
              />
            </div>
          ) : (
            <div className="space-y-4 pb-2">
              {/* Hero Summary inside Glass Sheet */}
              <section className="pt-2 pb-1 flex flex-col items-center text-center overflow-visible">
                <span className="text-[13.5px] font-medium text-[var(--text-secondary)] leading-none">
                  已存金额
                </span>
                <div className="w-full mt-2 overflow-visible">
                  <RollingAmount
                    value={formatMoney(snapshot.savedAmount)}
                    variant="budgetHero"
                    layoutGroupId={`nota-savings-detail-${activeGoal.id}`}
                    ariaLabelPrefix="已存金额"
                  />
                </div>
                <p className="mt-1.5 text-[13px] font-medium text-[var(--text-secondary)] tabular-nums">
                  {snapshot.isAchieved ? (
                    <>已达成 · 目标 ¥{formatMoney(snapshot.targetAmount)}</>
                  ) : (
                    <>
                      目标 ¥{formatMoney(snapshot.targetAmount)} · 还差 ¥
                      {formatMoney(snapshot.remainingAmount)}
                    </>
                  )}
                </p>

                {activeGoal.deadline && (
                  <p
                    className={`mt-1 text-[12px] font-medium tabular-nums ${
                      snapshot.isDeadlinePassed
                        ? 'text-[var(--danger-text)]'
                        : 'text-[var(--text-tertiary)]'
                    }`}
                  >
                    {snapshot.isDeadlinePassed
                      ? `目标日期 ${formatDateDot(activeGoal.deadline)} · 已超期 ${Math.abs(snapshot.daysUntilDeadline ?? 0)} 天`
                      : `目标日期 ${formatDateDot(activeGoal.deadline)}${
                          !snapshot.isAchieved &&
                          snapshot.daysUntilDeadline !== null
                            ? ` · 还剩 ${snapshot.daysUntilDeadline} 天`
                            : ''
                        }`}
                  </p>
                )}

                {/* Progress Bar */}
                <div className="mt-4 w-full px-1">
                  <div className="nota-progress-track-glass w-full h-[12px] rounded-full overflow-hidden">
                    <div
                      className="nota-reduced-transition h-full rounded-full bg-[var(--accent-bg)] transition-all duration-300 ease-out"
                      style={{ width: `${snapshot.progressRatio * 100}%` }}
                    />
                  </div>
                  <div className="mt-1.5 flex items-center justify-between text-[12px] font-medium text-[var(--text-tertiary)] tabular-nums">
                    <span>完成进度</span>
                    <span>
                      {snapshot.savedAmount > 0 && snapshot.progressPercent === 0
                        ? '<1%'
                        : `${snapshot.progressPercent}%`}
                    </span>
                  </div>
                </div>
              </section>

              {/* Reverse-chronological Deposit / Withdraw History */}
              <section aria-label="存取明细" className="space-y-2">
                <div className="px-1 flex items-center justify-between">
                  <h3 className="text-[14px] font-semibold text-[var(--text-primary)]">
                    存取明细
                  </h3>
                  <span className="text-[12.5px] text-[var(--text-tertiary)] tabular-nums">
                    共 {snapshot.sortedRecords.length} 笔
                  </span>
                </div>

                {snapshot.sortedRecords.length === 0 ? (
                  <EmptyState
                    icon={Inbox}
                    label={EMPTY_STATE_COPY.records}
                    variant="drawer"
                    spacingClassName="py-8"
                  />
                ) : (
                  <div className="rounded-[24px] bg-[var(--bg-surface)]/85 dark:bg-white/[0.06] border border-[var(--border-hairline)] divide-y divide-[var(--border-hairline)] overflow-hidden">
                    {snapshot.sortedRecords.map((rec) => {
                      const isDeposit = rec.type === 'deposit';
                      const isConfirming = confirmDeleteRecordId === rec.id;

                      return (
                        <div
                          key={rec.id}
                          className="px-4 py-3 flex items-center justify-between gap-3"
                        >
                          <div className="min-w-0 flex-1">
                            <div className="flex items-baseline gap-2">
                              <span className="text-[14.5px] font-medium text-[var(--text-primary)]">
                                {isDeposit ? '存入' : '取出'}
                              </span>
                              <span className="text-[12px] text-[var(--text-tertiary)] tabular-nums">
                                {formatDateDot(rec.date)}
                              </span>
                            </div>
                            {rec.note && (
                              <p className="mt-0.5 text-[12.5px] text-[var(--text-secondary)] truncate">
                                {rec.note}
                              </p>
                            )}
                          </div>

                          <div className="flex items-center gap-2 shrink-0">
                            <span
                              className={`font-num text-[15px] tabular-nums ${
                                isDeposit
                                  ? 'font-semibold text-[var(--text-primary)]'
                                  : 'font-medium text-[var(--text-secondary)]'
                              }`}
                            >
                              {isDeposit ? '+¥' : '-¥'}
                              {formatMoney(rec.amount)}
                            </span>

                            <button
                              type="button"
                              aria-label={
                                isConfirming ? '确认删除此记录' : '删除此记录'
                              }
                              onClick={() => {
                                if (isConfirming) {
                                  onDeleteRecord(activeGoal.id, rec.id);
                                  setConfirmDeleteRecordId(null);
                                } else {
                                  setConfirmDeleteRecordId(rec.id);
                                }
                              }}
                              className={`relative before:content-[''] before:absolute before:-inset-1.5 h-7 rounded-full flex items-center justify-center transition-all active:scale-95 ${
                                isConfirming
                                  ? 'px-2.5 bg-[var(--danger-bg)] text-white text-[11.5px] font-medium'
                                  : 'w-7 text-[var(--text-tertiary)] hover:text-[var(--danger-text)] hover:bg-[var(--danger-soft)]'
                              }`}
                            >
                              {isConfirming ? (
                                '确认'
                              ) : (
                                <Trash2
                                  className="w-3.5 h-3.5"
                                  strokeWidth={1.9}
                                  aria-hidden="true"
                                />
                              )}
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>
            </div>
          )
        ) : null}
      </GlassFormSheet>

      <DatePickerSheet
        open={datePickerOpen}
        placement="viewport"
        title="选择存取日期"
        value={recordDate || today}
        today={today}
        onCancel={() => setDatePickerOpen(false)}
        onConfirm={(nextDate) => {
          setRecordDate(nextDate);
          setDatePickerOpen(false);
        }}
      />
    </>
  );
}
