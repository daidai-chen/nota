import { useEffect, useState } from 'react';
import { Calendar, ChevronDown, Minus, Plus, X } from 'lucide-react';
import type { DebtDirection, DebtItem, DebtMode } from '../types/ledger';
import { formatSmartAmount, isValidDateString, roundMoney } from '../core/budget';
import { DatePickerSheet } from './DatePickerSheet';
import { RollingAmount } from './RollingAmount';
import {
  applyDecimalAmountKey,
  DEBT_CURATED_EMOJIS,
  EmojiSelectorPanel,
  formatDateDot,
  FramelessNumericKeypad,
  GlassFormSheet,
} from './PlanningFormPrimitives';

export interface DebtFormDrawerProps {
  open: boolean;
  today: string;
  editingDebt?: DebtItem | null;
  onClose: () => void;
  onSave: (payload: {
    id?: string;
    direction: DebtDirection;
    mode: DebtMode;
    name: string;
    emoji: string;
    totalAmount: number;
    totalInstallments?: number;
    initialPaidInstallments?: number;
    dueDay?: number;
    dueDate?: string;
  }) => void;
}

const INSTALLMENT_PRESETS = [3, 6, 12, 24] as const;

export function DebtFormDrawer({
  open,
  today,
  editingDebt = null,
  onClose,
  onSave,
}: DebtFormDrawerProps) {
  const [direction, setDirection] = useState<DebtDirection>('payable');
  const [mode, setMode] = useState<DebtMode>('installment');
  const [name, setName] = useState('');
  const [emoji, setEmoji] = useState('💳');
  const [emojiTouched, setEmojiTouched] = useState(false);
  const [amountStr, setAmountStr] = useState('0');
  const [totalInstallments, setTotalInstallments] = useState(12);
  const [initialPaidInstallments, setInitialPaidInstallments] = useState(0);
  const [dueDay, setDueDay] = useState<number | undefined>(undefined);
  const [dueDayExpanded, setDueDayExpanded] = useState(false);
  const [dueDate, setDueDate] = useState('');
  const [datePickerOpen, setDatePickerOpen] = useState(false);

  useEffect(() => {
    if (!open) {
      setDatePickerOpen(false);
      return;
    }

    if (editingDebt) {
      setDirection(editingDebt.direction);
      setMode(editingDebt.mode);
      setName(editingDebt.name);
      setEmoji(
        editingDebt.emoji || (editingDebt.direction === 'payable' ? '💳' : '🤝'),
      );
      setEmojiTouched(true);
      setAmountStr(String(roundMoney(editingDebt.totalAmount)));
      setTotalInstallments(editingDebt.totalInstallments ?? 12);
      setInitialPaidInstallments(editingDebt.initialPaidInstallments ?? 0);
      setDueDay(editingDebt.dueDay);
      setDueDate(
        editingDebt.dueDate && isValidDateString(editingDebt.dueDate)
          ? editingDebt.dueDate
          : '',
      );
    } else {
      setDirection('payable');
      setMode('installment');
      setName('');
      setEmoji('💳');
      setEmojiTouched(false);
      setAmountStr('0');
      setTotalInstallments(12);
      setInitialPaidInstallments(0);
      setDueDay(undefined);
      setDueDate('');
    }
    setDueDayExpanded(false);
    setDatePickerOpen(false);
  }, [open, editingDebt]);

  const handleSelectDirection = (nextDir: DebtDirection) => {
    setDirection(nextDir);
    if (!editingDebt) {
      if (!emojiTouched) {
        setEmoji(nextDir === 'payable' ? '💳' : '🤝');
      }
      if (nextDir === 'receivable') {
        setMode('flexible');
      }
    }
  };

  const handleChangeTotalInstallments = (nextCount: number) => {
    const clamped = Math.max(2, Math.min(60, Math.floor(nextCount)));
    setTotalInstallments(clamped);
    setInitialPaidInstallments((prev) => Math.min(prev, clamped - 1));
  };

  const parsedAmount = roundMoney(parseFloat(amountStr) || 0);
  const perInstallmentPreview =
    mode === 'installment' && parsedAmount > 0 && totalInstallments > 0
      ? roundMoney(parsedAmount / totalInstallments)
      : 0;
  const trimmedName = name.trim();
  const canSubmit =
    trimmedName.length > 0 &&
    parsedAmount > 0 &&
    (mode !== 'installment' || totalInstallments >= 2);
  const isEditing = Boolean(editingDebt);

  const handleSubmit = () => {
    if (!canSubmit) return;
    onSave({
      ...(editingDebt ? { id: editingDebt.id } : {}),
      direction,
      mode,
      name: trimmedName,
      emoji,
      totalAmount: parsedAmount,
      ...(mode === 'installment'
        ? {
            totalInstallments,
            initialPaidInstallments: Math.min(
              initialPaidInstallments,
              totalInstallments - 1,
            ),
            ...(dueDay !== undefined ? { dueDay } : {}),
          }
        : {
            ...(dueDate && isValidDateString(dueDate) ? { dueDate } : {}),
          }),
    });
    onClose();
  };

  return (
    <>
      <GlassFormSheet
        open={open}
        ariaLabel={isEditing ? '编辑债务' : '新建债务'}
        onClose={onClose}
        disableEscape={datePickerOpen}
        header={
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              aria-label="关闭"
              onClick={onClose}
              className="liquid-glass-circle-btn relative before:content-[''] before:absolute before:-inset-0.5 w-10 h-10 rounded-full flex items-center justify-center text-[var(--text-primary)] active:scale-95 transition-transform shrink-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-black/25 dark:focus-visible:ring-white/35"
            >
              <X className="w-[18px] h-[18px]" strokeWidth={2} />
            </button>

            <h2 className="text-[16px] font-medium text-[var(--text-primary)] tracking-tight">
              {isEditing ? '编辑债务' : '新建债务'}
            </h2>

            <div className="w-10 h-10 shrink-0" aria-hidden="true" />
          </div>
        }
        topFixed={
          <div className="shrink-0 px-5 pt-0.5 pb-2 overflow-visible">
            <div className="text-center text-[12px] font-medium text-[var(--text-tertiary)] mb-0.5">
              {direction === 'payable' ? '待还总额' : '待收总额'}
            </div>
            <RollingAmount
              value={amountStr}
              isZero={amountStr === '0'}
              variant="budgetForm"
              layoutGroupId="nota-debt-form-amount"
              ariaLabelPrefix="债务总金额"
            />
            {mode === 'installment' && perInstallmentPreview > 0 && (
              <p className="mt-1 text-center text-[12.5px] font-medium text-[var(--text-secondary)] tabular-nums">
                分 {totalInstallments} 期 · 每期约 ¥
                {formatSmartAmount(perInstallmentPreview)}
              </p>
            )}
          </div>
        }
        footer={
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
              disabled={!canSubmit}
              onClick={handleSubmit}
              className={`nota-footer-btn mt-2 w-full rounded-full text-[15px] font-medium transition-all ${
                canSubmit
                  ? 'bg-[var(--accent-bg)] text-[var(--accent-text)] active:scale-[0.98]'
                  : 'bg-black/[0.06] dark:bg-white/[0.09] text-[var(--text-tertiary)] cursor-not-allowed'
              }`}
            >
              {isEditing ? '保存修改' : '保存债务'}
            </button>
          </>
        }
      >
        <div className="space-y-3 pt-1">
          {/* Direction 2-Segment Control: ↗ 我欠别人 | ↙ 别人欠我 */}
          <div
            role="tablist"
            aria-label="选择债务方向"
            className="relative grid grid-cols-2 p-[3px] rounded-full bg-black/[0.055] dark:bg-white/[0.09]"
          >
            <span
              aria-hidden="true"
              className="nota-reduced-transition pointer-events-none absolute top-[3px] bottom-[3px] left-[3px] w-[calc((100%-6px)/2)] rounded-full bg-[var(--accent-bg)] shadow-sm transition-transform duration-200 ease-out"
              style={{
                transform: `translate3d(${direction === 'payable' ? 0 : 100}%, 0, 0)`,
              }}
            />
            {(
              [
                { value: 'payable', label: '↗ 我欠别人' },
                { value: 'receivable', label: '↙ 别人欠我' },
              ] as const
            ).map((seg) => {
              const active = direction === seg.value;
              return (
                <button
                  key={seg.value}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => handleSelectDirection(seg.value)}
                  className={`relative z-10 h-9 rounded-full text-[13.5px] leading-none flex items-center justify-center transition-colors duration-200 ${
                    active
                      ? 'text-[var(--accent-text)] font-medium'
                      : 'text-[var(--text-secondary)] font-normal'
                  }`}
                >
                  {seg.label}
                </button>
              );
            })}
          </div>

          {/* Mode 2-Segment Control: 固定分期 | 灵活借还 */}
          <div
            role="tablist"
            aria-label="选择还款方式"
            className="relative grid grid-cols-2 p-[3px] rounded-full bg-black/[0.055] dark:bg-white/[0.09]"
          >
            <span
              aria-hidden="true"
              className="nota-reduced-transition pointer-events-none absolute top-[3px] bottom-[3px] left-[3px] w-[calc((100%-6px)/2)] rounded-full bg-[var(--bg-surface)] dark:bg-white/[0.16] shadow-sm transition-transform duration-200 ease-out"
              style={{
                transform: `translate3d(${mode === 'installment' ? 0 : 100}%, 0, 0)`,
              }}
            />
            {(
              [
                { value: 'installment', label: '固定分期' },
                { value: 'flexible', label: '灵活借还' },
              ] as const
            ).map((seg) => {
              const active = mode === seg.value;
              return (
                <button
                  key={seg.value}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setMode(seg.value)}
                  className={`relative z-10 h-9 rounded-full text-[13px] leading-none flex items-center justify-center transition-colors duration-200 ${
                    active
                      ? 'text-[var(--text-primary)] font-semibold'
                      : 'text-[var(--text-secondary)] font-normal'
                  }`}
                >
                  {seg.label}
                </button>
              );
            })}
          </div>

          {/* Emoji Selector */}
          <EmojiSelectorPanel
            value={emoji}
            presets={DEBT_CURATED_EMOJIS}
            onChange={(nextEmoji) => {
              setEmoji(nextEmoji);
              setEmojiTouched(true);
            }}
            tintSeed={editingDebt?.id ?? `${direction}-${emoji}`}
          />

          {/* Debt Name Input (16px font-size prevents iOS auto-zoom) */}
          <input
            type="text"
            maxLength={30}
            aria-label="债务名称"
            placeholder={
              direction === 'payable'
                ? '例如：花呗分期、电脑分期、借室友饭钱'
                : '例如：借给小明、聚餐垫付、押金待退'
            }
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="w-full h-11 px-3.5 rounded-2xl bg-black/[0.045] dark:bg-white/[0.08] text-[16px] text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)] placeholder:text-[14px] focus:outline-none focus-visible:ring-2 focus-visible:ring-black/20 dark:focus-visible:ring-white/30"
          />

          {/* Installment-specific settings */}
          {mode === 'installment' ? (
            <div className="space-y-2.5">
              {/* Total Installments */}
              <div className="rounded-2xl bg-black/[0.045] dark:bg-white/[0.08] p-3 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[13.5px] font-normal text-[var(--text-secondary)]">
                    总期数
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      aria-label="减少一期"
                      disabled={totalInstallments <= 2}
                      onClick={() =>
                        handleChangeTotalInstallments(totalInstallments - 1)
                      }
                      className="w-8 h-8 rounded-full bg-[var(--bg-surface)]/80 flex items-center justify-center text-[var(--text-primary)] disabled:opacity-35 active:scale-90 transition-transform"
                    >
                      <Minus className="w-3.5 h-3.5" strokeWidth={2.2} />
                    </button>
                    <span className="font-num min-w-[44px] text-center text-[14.5px] font-semibold text-[var(--text-primary)] tabular-nums">
                      {totalInstallments} 期
                    </span>
                    <button
                      type="button"
                      aria-label="增加一期"
                      disabled={totalInstallments >= 60}
                      onClick={() =>
                        handleChangeTotalInstallments(totalInstallments + 1)
                      }
                      className="w-8 h-8 rounded-full bg-[var(--bg-surface)]/80 flex items-center justify-center text-[var(--text-primary)] disabled:opacity-35 active:scale-90 transition-transform"
                    >
                      <Plus className="w-3.5 h-3.5" strokeWidth={2.2} />
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-4 gap-1.5">
                  {INSTALLMENT_PRESETS.map((n) => {
                    const selected = totalInstallments === n;
                    return (
                      <button
                        key={n}
                        type="button"
                        onClick={() => handleChangeTotalInstallments(n)}
                        className={`h-8 rounded-xl text-[12.5px] tabular-nums transition-all active:scale-95 ${
                          selected
                            ? 'bg-[var(--accent-bg)] text-[var(--accent-text)] font-medium'
                            : 'bg-[var(--bg-surface)]/75 text-[var(--text-primary)] font-normal'
                        }`}
                      >
                        {n}期
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Initial Paid Installments Stepper */}
              <div className="rounded-2xl bg-black/[0.045] dark:bg-white/[0.08] px-3.5 py-2.5 flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-[13.5px] font-normal text-[var(--text-secondary)]">
                    {direction === 'payable' ? '此前已还期数' : '此前已收期数'}
                  </div>
                  <div className="text-[11.5px] text-[var(--text-tertiary)]">
                    录入旧分期时可跳过已核销期数
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    aria-label="减少已核销期数"
                    disabled={initialPaidInstallments <= 0}
                    onClick={() =>
                      setInitialPaidInstallments((prev) =>
                        Math.max(0, prev - 1),
                      )
                    }
                    className="w-8 h-8 rounded-full bg-[var(--bg-surface)]/80 flex items-center justify-center text-[var(--text-primary)] disabled:opacity-35 active:scale-90 transition-transform"
                  >
                    <Minus className="w-3.5 h-3.5" strokeWidth={2.2} />
                  </button>
                  <span className="font-num min-w-[40px] text-center text-[14px] font-semibold text-[var(--text-primary)] tabular-nums">
                    {initialPaidInstallments} 期
                  </span>
                  <button
                    type="button"
                    aria-label="增加已核销期数"
                    disabled={initialPaidInstallments >= totalInstallments - 1}
                    onClick={() =>
                      setInitialPaidInstallments((prev) =>
                        Math.min(totalInstallments - 1, prev + 1),
                      )
                    }
                    className="w-8 h-8 rounded-full bg-[var(--bg-surface)]/80 flex items-center justify-center text-[var(--text-primary)] disabled:opacity-35 active:scale-90 transition-transform"
                  >
                    <Plus className="w-3.5 h-3.5" strokeWidth={2.2} />
                  </button>
                </div>
              </div>

              {/* Monthly Due Day Picker (1-31, optional) */}
              <div className="rounded-2xl bg-black/[0.045] dark:bg-white/[0.08] overflow-hidden">
                <button
                  type="button"
                  aria-expanded={dueDayExpanded}
                  onClick={() => setDueDayExpanded((prev) => !prev)}
                  className="w-full min-h-[44px] px-3.5 py-2.5 flex items-center justify-between gap-2 text-left"
                >
                  <span className="text-[13.5px] font-normal text-[var(--text-secondary)]">
                    {direction === 'payable'
                      ? '每月还款日（可选）'
                      : '每月收款日（可选）'}
                  </span>
                  <span className="inline-flex items-center gap-1 text-[13.5px] font-medium text-[var(--text-primary)] tabular-nums">
                    <span>{dueDay ? `每月 ${dueDay} 日` : '不设固定日'}</span>
                    <ChevronDown
                      className={`nota-reduced-transition w-4 h-4 text-[var(--text-secondary)] transition-transform duration-200 ${
                        dueDayExpanded ? 'rotate-180' : ''
                      }`}
                      strokeWidth={2}
                    />
                  </span>
                </button>

                {dueDayExpanded && (
                  <div className="px-3 pb-3 pt-2 border-t border-[var(--border-hairline)] space-y-2">
                    <button
                      type="button"
                      onClick={() => {
                        setDueDay(undefined);
                        setDueDayExpanded(false);
                      }}
                      className={`w-full h-8 rounded-xl text-[12.5px] transition-all ${
                        dueDay === undefined
                          ? 'bg-[var(--accent-bg)] text-[var(--accent-text)] font-medium'
                          : 'bg-[var(--bg-surface)]/80 text-[var(--text-secondary)]'
                      }`}
                    >
                      不设固定日
                    </button>
                    <div className="grid grid-cols-7 gap-1.5">
                      {Array.from({ length: 31 }, (_, i) => i + 1).map((day) => {
                        const selected = dueDay === day;
                        return (
                          <button
                            key={day}
                            type="button"
                            onClick={() => {
                              setDueDay(day);
                              setDueDayExpanded(false);
                            }}
                            className={`h-8 rounded-xl text-[12px] tabular-nums transition-all active:scale-95 ${
                              selected
                                ? 'bg-[var(--accent-bg)] text-[var(--accent-text)] font-medium'
                                : 'bg-[var(--bg-surface)]/80 text-[var(--text-primary)] font-normal'
                            }`}
                          >
                            {day}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            </div>
          ) : (
            /* Flexible mode: optional agreed due date via DatePickerSheet */
            <div className="space-y-1.5">
              <div className="px-0.5 flex items-center justify-between">
                <span className="text-[13px] font-normal text-[var(--text-secondary)]">
                  {direction === 'payable'
                    ? '约定还款日期（可选）'
                    : '约定收款日期（可选）'}
                </span>
                {dueDate && (
                  <button
                    type="button"
                    onClick={() => setDueDate('')}
                    className="text-[12px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] px-1.5 py-0.5"
                  >
                    清除日期
                  </button>
                )}
              </div>
              <button
                type="button"
                aria-label={
                  dueDate
                    ? `约定日期 ${formatDateDot(dueDate)}，点击修改`
                    : '选择约定日期'
                }
                onClick={() => setDatePickerOpen(true)}
                className="w-full min-h-[44px] px-3.5 py-2.5 rounded-2xl bg-black/[0.045] dark:bg-white/[0.08] flex items-center justify-between gap-2 text-left active:scale-[0.99] transition-transform"
              >
                <span className="inline-flex items-center gap-2 text-[14px] tabular-nums">
                  <Calendar
                    className="w-4 h-4 text-[var(--text-secondary)] shrink-0"
                    strokeWidth={1.85}
                    aria-hidden="true"
                  />
                  <span
                    className={
                      dueDate
                        ? 'text-[var(--text-primary)] font-medium'
                        : 'text-[var(--text-tertiary)] font-normal'
                    }
                  >
                    {dueDate ? formatDateDot(dueDate) : '不设约定日期'}
                  </span>
                </span>
                <span className="text-[12.5px] text-[var(--text-tertiary)]">
                  {dueDate ? '更改' : '选择'}
                </span>
              </button>
            </div>
          )}
        </div>
      </GlassFormSheet>

      <DatePickerSheet
        open={datePickerOpen}
        placement="viewport"
        title={direction === 'payable' ? '选择约定还款日' : '选择约定收款日'}
        value={dueDate || today}
        today={today}
        onCancel={() => setDatePickerOpen(false)}
        onConfirm={(nextDate) => {
          setDueDate(nextDate);
          setDatePickerOpen(false);
        }}
      />
    </>
  );
}
