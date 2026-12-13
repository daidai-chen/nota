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
import type { Category, DebtItem } from '../types/ledger';
import { formatMoney, roundMoney } from '../core/budget';
import {
  findDefaultDebtSyncCategory,
  getDebtItemSnapshot,
} from '../core/debts';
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

export interface DebtSettlePayload {
  amount: number;
  date: string;
  installmentNumber?: number;
  note?: string;
  syncTransaction: boolean;
  syncCategoryId?: string;
}

export interface DebtDetailDrawerProps {
  open: boolean;
  debt: DebtItem | null;
  today: string;
  categories: Category[];
  initialSettleMode?: boolean;
  onClose: () => void;
  onEditDebt: (debt: DebtItem) => void;
  onDeleteDebt: (debtId: string) => void;
  onSettleDebt: (debtId: string, payload: DebtSettlePayload) => void;
  onDeleteRecord: (debtId: string, recordId: string) => void;
}

export function DebtProgressBar({
  direction,
  mode,
  totalInstallments,
  paidInstallments,
  progressRatio,
  compact = false,
}: {
  direction: 'payable' | 'receivable';
  mode: 'installment' | 'flexible';
  totalInstallments: number | null;
  paidInstallments: number;
  progressRatio: number;
  compact?: boolean;
}) {
  const fillClass =
    direction === 'payable'
      ? compact
        ? 'nota-progress-fill-compact'
        : 'bg-[var(--accent-bg)]'
      : 'bg-[var(--text-secondary)]';
  const trackClass = compact
    ? 'nota-progress-track'
    : 'nota-progress-track-glass';
  const heightClass = compact ? 'h-[8px]' : 'h-[12px]';
  const segmentGapClass = compact ? 'gap-[4px]' : 'gap-[4.5px]';

  if (
    mode === 'installment' &&
    totalInstallments !== null &&
    totalInstallments >= 2 &&
    totalInstallments <= 12
  ) {
    return (
      <div
        className={`w-full grid ${segmentGapClass}`}
        style={{
          gridTemplateColumns: `repeat(${totalInstallments}, minmax(0, 1fr))`,
        }}
        aria-hidden="true"
      >
        {Array.from({ length: totalInstallments }, (_, idx) => {
          const filled = idx < paidInstallments;
          return (
            <span
              key={idx}
              className={`nota-reduced-transition ${heightClass} rounded-full transition-colors duration-200 ${
                filled ? fillClass : trackClass
              }`}
            />
          );
        })}
      </div>
    );
  }

  return (
    <div
      className={`w-full ${heightClass} rounded-full ${trackClass} overflow-hidden`}
      aria-hidden="true"
    >
      <div
        className={`nota-reduced-transition h-full rounded-full ${fillClass} transition-all duration-300 ease-out`}
        style={{ width: `${Math.min(1, Math.max(0, progressRatio)) * 100}%` }}
      />
    </div>
  );
}

export function DebtDetailDrawer({
  open,
  debt,
  today,
  categories,
  initialSettleMode = false,
  onClose,
  onEditDebt,
  onDeleteDebt,
  onSettleDebt,
  onDeleteRecord,
}: DebtDetailDrawerProps) {
  const prefersReducedMotion = useReducedMotion() ?? false;
  const lastDebtRef = useRef<DebtItem | null>(debt);
  if (debt) {
    lastDebtRef.current = debt;
  }
  const activeDebt = debt ?? lastDebtRef.current;

  const [menuOpen, setMenuOpen] = useState(false);
  const [confirmDeleteDebt, setConfirmDeleteDebt] = useState(false);
  const [confirmDeleteRecordId, setConfirmDeleteRecordId] = useState<
    string | null
  >(null);

  // Inline settlement panel state (single-sheet discipline)
  const [settleOpen, setSettleOpen] = useState(false);
  const [amountStr, setAmountStr] = useState('0');
  const [recordDate, setRecordDate] = useState(today);
  const [note, setNote] = useState('');
  const [syncTx, setSyncTx] = useState(false);
  const [syncCategoryId, setSyncCategoryId] = useState<string>('');
  const [datePickerOpen, setDatePickerOpen] = useState(false);

  const snapshot = useMemo(() => {
    if (!activeDebt) return null;
    return getDebtItemSnapshot(activeDebt, today);
  }, [activeDebt, today]);

  const syncTxType = activeDebt?.direction === 'payable' ? 'expense' : 'income';

  const eligibleSyncCategories = useMemo(
    () => categories.filter((c) => c.type === syncTxType),
    [categories, syncTxType],
  );

  const defaultSyncCategory = useMemo(() => {
    if (!activeDebt) return null;
    return findDefaultDebtSyncCategory(activeDebt.direction, categories);
  }, [activeDebt, categories]);

  const initSettlePanel = (targetDebt: DebtItem, snap: ReturnType<typeof getDebtItemSnapshot>) => {
    const defaultAmt =
      targetDebt.mode === 'installment' && snap.currentInstallmentAmount > 0
        ? String(snap.currentInstallmentAmount)
        : '0';
    setAmountStr(defaultAmt);
    setRecordDate(today);
    setNote('');
    setSyncTx(false); // Always OFF by default
    const defCat = findDefaultDebtSyncCategory(targetDebt.direction, categories);
    setSyncCategoryId(defCat?.id ?? '');
    setSettleOpen(true);
  };

  useEffect(() => {
    if (open && activeDebt) {
      setMenuOpen(false);
      setConfirmDeleteDebt(false);
      setConfirmDeleteRecordId(null);
      setDatePickerOpen(false);
      const snap = getDebtItemSnapshot(activeDebt, today);
      if (initialSettleMode && !snap.isSettled) {
        initSettlePanel(activeDebt, snap);
      } else {
        setSettleOpen(false);
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, debt?.id, initialSettleMode]);

  useEffect(() => {
    if (!menuOpen) return;
    const handleOutside = (e: PointerEvent) => {
      const target = e.target as HTMLElement | null;
      if (target?.closest('[data-debt-detail-menu]')) return;
      setMenuOpen(false);
      setConfirmDeleteDebt(false);
    };
    document.addEventListener('pointerdown', handleOutside, true);
    return () =>
      document.removeEventListener('pointerdown', handleOutside, true);
  }, [menuOpen]);

  const selectedSyncCategory = useMemo(
    () =>
      eligibleSyncCategories.find((c) => c.id === syncCategoryId) ??
      defaultSyncCategory,
    [eligibleSyncCategories, syncCategoryId, defaultSyncCategory],
  );

  const parsedAmount = roundMoney(parseFloat(amountStr) || 0);
  const canSubmitSettle =
    activeDebt !== null && snapshot !== null && parsedAmount > 0;

  const isPayable = activeDebt?.direction === 'payable';

  const handleSubmitSettle = () => {
    if (!activeDebt || !snapshot || !canSubmitSettle) return;
    onSettleDebt(activeDebt.id, {
      amount: parsedAmount,
      date: recordDate,
      ...(activeDebt.mode === 'installment' &&
      snapshot.currentInstallmentNumber !== null
        ? { installmentNumber: snapshot.currentInstallmentNumber }
        : {}),
      ...(note.trim() ? { note: note.trim() } : {}),
      syncTransaction: syncTx,
      ...(syncTx && selectedSyncCategory
        ? { syncCategoryId: selectedSyncCategory.id }
        : {}),
    });
    setSettleOpen(false);
    setAmountStr('0');
    setNote('');
    setSyncTx(false);
  };

  const primarySettleButtonLabel = (() => {
    if (!activeDebt || !snapshot) return '';
    if (
      activeDebt.mode === 'installment' &&
      snapshot.currentInstallmentNumber !== null
    ) {
      return `${isPayable ? '还' : '收'}第 ${snapshot.currentInstallmentNumber} 期 · ¥${formatMoney(snapshot.currentInstallmentAmount)}`;
    }
    return isPayable ? '还一笔' : '收一笔';
  })();

  const header = settleOpen ? (
    <div className="relative flex items-center justify-between gap-2">
      <button
        type="button"
        aria-label="返回债务详情"
        onClick={() => setSettleOpen(false)}
        className="liquid-glass-circle-btn relative before:content-[''] before:absolute before:-inset-0.5 w-10 h-10 rounded-full flex items-center justify-center text-[var(--text-primary)] active:scale-95 transition-transform shrink-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-black/25 dark:focus-visible:ring-white/35"
      >
        <ArrowLeft className="w-[18px] h-[18px]" strokeWidth={2} />
      </button>

      <h2 className="text-[16px] font-medium text-[var(--text-primary)] tracking-tight truncate">
        {activeDebt?.mode === 'installment' && snapshot?.currentInstallmentNumber
          ? `${isPayable ? '还' : '收'}第 ${snapshot.currentInstallmentNumber} 期`
          : isPayable
            ? '还一笔'
            : '收一笔'}
        {activeDebt ? ` · ${activeDebt.name}` : ''}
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
        {activeDebt && (
          <div
            className="category-badge-squircle w-[28px] h-[28px] rounded-[10px] flex items-center justify-center shrink-0"
            style={{
              backgroundColor: getCategoryBadgeBg(
                activeDebt.id,
                activeDebt.emoji,
              ),
              WebkitMaskImage: HEADER_BADGE_MASK,
              maskImage: HEADER_BADGE_MASK,
              WebkitMaskSize: '100% 100%',
              maskSize: '100% 100%',
              WebkitMaskRepeat: 'no-repeat',
              maskRepeat: 'no-repeat',
            }}
          >
            <CategoryIcon name={activeDebt.emoji} className="text-[15px]" />
          </div>
        )}
        <h2 className="text-[16px] font-medium text-[var(--text-primary)] tracking-tight truncate">
          {activeDebt?.name ?? '债务详情'}
        </h2>
      </div>

      <div className="relative shrink-0" data-debt-detail-menu>
        <button
          type="button"
          aria-label="更多操作"
          aria-haspopup="menu"
          aria-expanded={menuOpen}
          onClick={() => {
            setMenuOpen((prev) => !prev);
            setConfirmDeleteDebt(false);
          }}
          className="liquid-glass-circle-btn relative before:content-[''] before:absolute before:-inset-0.5 w-10 h-10 rounded-full flex items-center justify-center text-[var(--text-primary)] active:scale-95 transition-transform focus:outline-none focus-visible:ring-2 focus-visible:ring-black/25 dark:focus-visible:ring-white/35"
        >
          <MoreHorizontal className="w-[18px] h-[18px]" strokeWidth={2} />
        </button>

        <AnimatePresence>
          {menuOpen && activeDebt && (
            <motion.div
              role="menu"
              aria-label="债务操作菜单"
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
                  setConfirmDeleteDebt(false);
                  onEditDebt(activeDebt);
                }}
                className="w-full px-3.5 py-2.5 rounded-[15px] flex items-center gap-2.5 text-[14px] font-normal text-[var(--text-primary)] hover:bg-black/[0.04] dark:hover:bg-white/[0.08] active:scale-[0.98] transition-all"
              >
                <Pencil
                  className="w-4 h-4 text-[var(--text-secondary)] shrink-0"
                  strokeWidth={1.9}
                />
                <span>编辑债务</span>
              </button>

              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  if (confirmDeleteDebt) {
                    setMenuOpen(false);
                    setConfirmDeleteDebt(false);
                    onDeleteDebt(activeDebt.id);
                  } else {
                    setConfirmDeleteDebt(true);
                  }
                }}
                className={`w-full px-3.5 py-2.5 rounded-[15px] flex items-center gap-2.5 text-[14px] active:scale-[0.98] transition-all ${
                  confirmDeleteDebt
                    ? 'bg-[#E0434B] text-white font-medium shadow-sm'
                    : 'text-[var(--danger-text)] font-normal hover:bg-[var(--danger-soft)]'
                }`}
              >
                <Trash2 className="w-4 h-4 shrink-0" strokeWidth={1.9} />
                <span>{confirmDeleteDebt ? '确认删除' : '删除债务'}</span>
              </button>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </div>
  );

  const footer =
    activeDebt && snapshot ? (
      settleOpen ? (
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
            disabled={!canSubmitSettle}
            onClick={handleSubmitSettle}
            className={`nota-footer-btn mt-2 w-full rounded-full text-[15px] font-medium transition-all ${
              canSubmitSettle
                ? 'bg-[var(--accent-bg)] text-[var(--accent-text)] active:scale-[0.98]'
                : 'bg-black/[0.06] dark:bg-white/[0.09] text-[var(--text-tertiary)] cursor-not-allowed'
            }`}
          >
            {isPayable ? '确认还款' : '确认收款'}
          </button>
        </>
      ) : !snapshot.isSettled ? (
        <div className="pt-1">
          <button
            type="button"
            onClick={() => initSettlePanel(activeDebt, snapshot)}
            className="w-full h-[50px] rounded-full bg-[var(--accent-bg)] text-[var(--accent-text)] text-[15px] font-semibold tabular-nums active:scale-[0.98] transition-transform focus:outline-none focus-visible:ring-2 focus-visible:ring-black/25 dark:focus-visible:ring-white/35"
          >
            {primarySettleButtonLabel}
          </button>
        </div>
      ) : (
        <div className="pt-1">
          <div className="w-full h-[46px] rounded-full bg-black/[0.045] dark:bg-white/[0.08] text-[14px] font-medium text-[var(--text-secondary)] flex items-center justify-center">
            已全部结清
          </div>
        </div>
      )
    ) : null;

  const previewAmountText =
    parsedAmount > 0
      ? formatMoney(parsedAmount)
      : formatMoney(snapshot?.currentInstallmentAmount || 0);

  return (
    <>
      <GlassFormSheet
        open={open}
        ariaLabel={activeDebt ? `${activeDebt.name}详情` : '债务详情'}
        onClose={() => {
          if (settleOpen) {
            setSettleOpen(false);
          } else {
            onClose();
          }
        }}
        disableEscape={datePickerOpen}
        zIndexClassName="z-[55]"
        header={header}
        topFixed={
          settleOpen && snapshot ? (
            <div className="shrink-0 px-5 pt-0.5 pb-2 overflow-visible">
              <RollingAmount
                value={amountStr}
                isZero={amountStr === '0'}
                variant="budgetForm"
                layoutGroupId="nota-debt-settle-amount"
                ariaLabelPrefix={isPayable ? '还款金额' : '收款金额'}
              />
              {snapshot.remainingAmount > 0 && (
                <div className="mt-1.5 flex items-center justify-center gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      setAmountStr(String(snapshot.remainingAmount))
                    }
                    className="h-8 px-3 rounded-full bg-black/[0.045] dark:bg-white/[0.08] text-[12px] font-medium text-[var(--text-secondary)] tabular-nums active:scale-95 transition-transform"
                  >
                    全部结清 ¥{formatMoney(snapshot.remainingAmount)}
                  </button>
                </div>
              )}
            </div>
          ) : null
        }
        footer={footer}
      >
        {activeDebt && snapshot ? (
          settleOpen ? (
            <div className="space-y-2.5 pt-1">
              {/* Date */}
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

              {/* Note (16px font-size prevents iOS zoom) */}
              <input
                type="text"
                maxLength={40}
                aria-label="备注"
                placeholder="添加备注（可选）"
                value={note}
                onChange={(e) => setNote(e.target.value)}
                className="w-full h-11 px-3.5 rounded-2xl bg-black/[0.045] dark:bg-white/[0.08] text-[16px] text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)] placeholder:text-[14px] focus:outline-none focus-visible:ring-2 focus-visible:ring-black/20 dark:focus-visible:ring-white/30"
              />

              {/* Lightweight Sync Transaction Toggle Row (OFF by default) */}
              <div className="rounded-2xl bg-black/[0.045] dark:bg-white/[0.08] px-3.5 py-2.5 space-y-2.5">
                <div className="flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="text-[13.5px] font-medium text-[var(--text-primary)] leading-tight">
                      {isPayable ? '同步记一笔支出' : '同步记一笔收入'}
                    </div>
                    <div className="mt-0.5 text-[12px] font-normal text-[var(--text-secondary)] leading-snug tabular-nums">
                      开启后将在账单明细中新增「
                      {selectedSyncCategory
                        ? `${selectedSyncCategory.icon} ${selectedSyncCategory.name}`
                        : isPayable
                          ? '💰 还款'
                          : '🔄 退款报销'}
                      {' · ¥'}
                      {previewAmountText}」
                    </div>
                  </div>

                  <button
                    type="button"
                    role="switch"
                    aria-checked={syncTx}
                    aria-label={isPayable ? '同步记一笔支出' : '同步记一笔收入'}
                    onClick={() => setSyncTx((prev) => !prev)}
                    className={`nota-reduced-transition relative before:content-[''] before:absolute before:-inset-y-2 before:-inset-x-1 inline-flex h-[28px] w-[48px] shrink-0 items-center rounded-full transition-colors duration-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-black/25 dark:focus-visible:ring-white/35 ${
                      syncTx
                        ? 'bg-[var(--accent-bg)]'
                        : 'bg-black/15 dark:bg-white/20'
                    }`}
                  >
                    <span
                      aria-hidden="true"
                      className={`nota-reduced-transition inline-block h-[22px] w-[22px] rounded-full shadow-sm transition-transform duration-200 ${
                        syncTx
                          ? 'translate-x-[23px] bg-[var(--accent-text)]'
                          : 'translate-x-[3px] bg-white'
                      }`}
                    />
                  </button>
                </div>

                {/* Category selector when sync toggle is ON */}
                {syncTx && eligibleSyncCategories.length > 0 && (
                  <div className="pt-2 border-t border-[var(--border-hairline)] flex items-center gap-1.5 overflow-x-auto no-scrollbar">
                    {eligibleSyncCategories.map((cat) => {
                      const active = selectedSyncCategory?.id === cat.id;
                      return (
                        <button
                          key={cat.id}
                          type="button"
                          onClick={() => setSyncCategoryId(cat.id)}
                          className={`h-8 px-3 rounded-full inline-flex items-center gap-1.5 text-[12.5px] whitespace-nowrap shrink-0 transition-all active:scale-95 ${
                            active
                              ? 'bg-[var(--accent-bg)] text-[var(--accent-text)] font-medium shadow-sm'
                              : 'bg-[var(--bg-surface)]/80 text-[var(--text-primary)] font-normal'
                          }`}
                        >
                          <CategoryIcon
                            name={cat.icon}
                            className="text-[15px]"
                          />
                          <span>{cat.name}</span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          ) : (
            <div className="space-y-4 pb-2">
              {/* Hero Summary inside Glass Sheet */}
              <section className="pt-2 pb-1 flex flex-col items-center text-center overflow-visible">
                <span className="text-[13.5px] font-medium text-[var(--text-secondary)] leading-none">
                  {snapshot.isSettled
                    ? isPayable
                      ? '↗ 已还清'
                      : '↙ 已收回'
                    : isPayable
                      ? '↗ 剩余待还'
                      : '↙ 剩余待收'}
                </span>

                <div className="w-full mt-2 overflow-visible">
                  <RollingAmount
                    value={formatMoney(snapshot.remainingAmount)}
                    variant="budgetHero"
                    layoutGroupId={`nota-debt-detail-${activeDebt.id}`}
                    ariaLabelPrefix={isPayable ? '剩余待还' : '剩余待收'}
                  />
                </div>

                <p className="mt-1.5 text-[13px] font-medium text-[var(--text-secondary)] tabular-nums">
                  {activeDebt.mode === 'installment' &&
                  snapshot.totalInstallments ? (
                    <>
                      {isPayable ? '已还' : '已收'} {snapshot.paidInstallments}{' '}
                      / {snapshot.totalInstallments} 期 · 每期 ¥
                      {formatMoney(snapshot.perInstallmentAmount ?? 0)}
                    </>
                  ) : (
                    <>
                      总额 ¥{formatMoney(snapshot.totalAmount)} ·{' '}
                      {isPayable ? '已还' : '已收'} ¥
                      {formatMoney(snapshot.paidAmount)}
                    </>
                  )}
                </p>

                {/* Next Due Date / Overdue Caption (WCAG AA var(--danger-text) + explicit text) */}
                {!snapshot.isSettled && snapshot.nextDueDate && (
                  <p
                    className={`mt-1 text-[12.5px] font-medium tabular-nums ${
                      snapshot.isOverdue
                        ? 'text-[var(--danger-text)]'
                        : 'text-[var(--text-tertiary)]'
                    }`}
                  >
                    {snapshot.isOverdue
                      ? `已逾期 ${snapshot.overdueDays} 天（原定 ${formatDateDot(snapshot.nextDueDate)}）`
                      : snapshot.daysUntilDue === 0
                        ? `今天到期（${formatDateDot(snapshot.nextDueDate)}）`
                        : `下个${isPayable ? '还款' : '收款'}日 ${formatDateDot(snapshot.nextDueDate)} · 还剩 ${snapshot.daysUntilDue} 天`}
                  </p>
                )}

                {/* Progress Bar */}
                <div className="mt-4 w-full px-1">
                  <DebtProgressBar
                    direction={activeDebt.direction}
                    mode={activeDebt.mode}
                    totalInstallments={snapshot.totalInstallments}
                    paidInstallments={snapshot.paidInstallments}
                    progressRatio={snapshot.progressRatio}
                  />
                  <div className="mt-1.5 flex items-center justify-between text-[12px] font-medium text-[var(--text-tertiary)] tabular-nums">
                    <span>核销进度 {snapshot.progressPercent}%</span>
                    <span>
                      总额 ¥{formatMoney(snapshot.totalAmount)}
                    </span>
                  </div>
                </div>
              </section>

              {/* Historical Settlement Records */}
              <section aria-label="核销记录" className="space-y-2">
                <div className="px-1 flex items-center justify-between">
                  <h3 className="text-[14px] font-semibold text-[var(--text-primary)]">
                    {isPayable ? '还款记录' : '收款记录'}
                  </h3>
                  <span className="text-[12.5px] text-[var(--text-tertiary)] tabular-nums">
                    共 {snapshot.sortedRecords.length} 笔
                  </span>
                </div>

                {snapshot.sortedRecords.length === 0 ? (
                  <EmptyState
                    icon={Inbox}
                    label={EMPTY_STATE_COPY.records}
                    note={
                      snapshot.initialPaidAmount > 0 &&
                      (activeDebt.initialPaidInstallments ?? 0) > 0
                        ? `已含期初 ${activeDebt.initialPaidInstallments} 期`
                        : undefined
                    }
                    variant="drawer"
                    spacingClassName="py-8"
                  />
                ) : (
                  <div className="rounded-[24px] bg-[var(--bg-surface)]/85 dark:bg-white/[0.06] border border-[var(--border-hairline)] divide-y divide-[var(--border-hairline)] overflow-hidden">
                    {snapshot.sortedRecords.map((rec) => {
                      const isConfirming = confirmDeleteRecordId === rec.id;
                      return (
                        <div
                          key={rec.id}
                          className="px-4 py-3 flex items-center justify-between gap-3"
                        >
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="text-[14.5px] font-medium text-[var(--text-primary)]">
                                {rec.installmentNumber
                                  ? `第 ${rec.installmentNumber} 期`
                                  : isPayable
                                    ? '还款'
                                    : '收款'}
                              </span>
                              <span className="text-[12px] text-[var(--text-tertiary)] tabular-nums">
                                {formatDateDot(rec.date)}
                              </span>
                              {rec.linkedTransactionId && (
                                <span className="text-[11px] px-1.5 py-0.5 rounded-full bg-black/[0.05] dark:bg-white/[0.1] text-[var(--text-secondary)] leading-none">
                                  已同步账单
                                </span>
                              )}
                            </div>
                            {rec.note && (
                              <p className="mt-0.5 text-[12.5px] text-[var(--text-secondary)] truncate">
                                {rec.note}
                              </p>
                            )}
                          </div>

                          <div className="flex items-center gap-2 shrink-0">
                            <span className="font-num text-[15px] font-semibold text-[var(--text-primary)] tabular-nums">
                              ¥{formatMoney(rec.amount)}
                            </span>

                            <button
                              type="button"
                              aria-label={
                                isConfirming ? '确认删除此记录' : '删除此记录'
                              }
                              onClick={() => {
                                if (isConfirming) {
                                  onDeleteRecord(activeDebt.id, rec.id);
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
        title={isPayable ? '选择还款日期' : '选择收款日期'}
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
