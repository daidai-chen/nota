import { useEffect, useState } from 'react';
import { Calendar, X } from 'lucide-react';
import type { SavingsGoal } from '../types/ledger';
import { isValidDateString, roundMoney } from '../core/budget';
import { DatePickerSheet } from './DatePickerSheet';
import { RollingAmount } from './RollingAmount';
import {
  applyDecimalAmountKey,
  EmojiSelectorPanel,
  formatDateDot,
  FramelessNumericKeypad,
  GlassFormSheet,
  SAVINGS_CURATED_EMOJIS,
} from './PlanningFormPrimitives';

export interface SavingsFormDrawerProps {
  open: boolean;
  today: string;
  editingGoal?: SavingsGoal | null;
  onClose: () => void;
  onSave: (payload: {
    id?: string;
    name: string;
    emoji: string;
    targetAmount: number;
    deadline?: string;
  }) => void;
}

export function SavingsFormDrawer({
  open,
  today,
  editingGoal = null,
  onClose,
  onSave,
}: SavingsFormDrawerProps) {
  const [name, setName] = useState('');
  const [emoji, setEmoji] = useState('🎯');
  const [amountStr, setAmountStr] = useState('0');
  const [deadline, setDeadline] = useState<string>('');
  const [datePickerOpen, setDatePickerOpen] = useState(false);

  useEffect(() => {
    if (!open) {
      setDatePickerOpen(false);
      return;
    }

    if (editingGoal) {
      setName(editingGoal.name);
      setEmoji(editingGoal.emoji || '🎯');
      setAmountStr(String(roundMoney(editingGoal.targetAmount)));
      setDeadline(
        editingGoal.deadline && isValidDateString(editingGoal.deadline)
          ? editingGoal.deadline
          : '',
      );
    } else {
      setName('');
      setEmoji('🎯');
      setAmountStr('0');
      setDeadline('');
    }
    setDatePickerOpen(false);
  }, [open, editingGoal]);

  const parsedAmount = roundMoney(parseFloat(amountStr) || 0);
  const trimmedName = name.trim();
  const canSubmit = trimmedName.length > 0 && parsedAmount > 0;
  const isEditing = Boolean(editingGoal);

  const handleSubmit = () => {
    if (!canSubmit) return;
    onSave({
      ...(editingGoal ? { id: editingGoal.id } : {}),
      name: trimmedName,
      emoji,
      targetAmount: parsedAmount,
      ...(deadline && isValidDateString(deadline) ? { deadline } : {}),
    });
    onClose();
  };

  return (
    <>
      <GlassFormSheet
        open={open}
        ariaLabel={isEditing ? '编辑储蓄目标' : '新建储蓄目标'}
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
              {isEditing ? '编辑储蓄目标' : '新建储蓄目标'}
            </h2>

            <div className="w-10 h-10 shrink-0" aria-hidden="true" />
          </div>
        }
        topFixed={
          <div className="shrink-0 px-5 pt-0.5 pb-2 overflow-visible">
            <div className="text-center text-[12px] font-medium text-[var(--text-tertiary)] mb-0.5">
              目标金额
            </div>
            <RollingAmount
              value={amountStr}
              isZero={amountStr === '0'}
              variant="budgetForm"
              layoutGroupId="nota-savings-form-amount"
              ariaLabelPrefix="目标金额"
            />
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
              {isEditing ? '保存修改' : '创建储蓄目标'}
            </button>
          </>
        }
      >
        <div className="space-y-3 pt-1">
          {/* Emoji Selector */}
          <section aria-label="目标图标" className="space-y-1.5">
            <div className="px-0.5 text-[13px] font-normal text-[var(--text-secondary)]">
              目标图标
            </div>
            <EmojiSelectorPanel
              value={emoji}
              presets={SAVINGS_CURATED_EMOJIS}
              onChange={setEmoji}
              tintSeed={editingGoal?.id ?? emoji}
            />
          </section>

          {/* Goal Name Input (16px prevents iOS Safari auto-zoom) */}
          <section aria-label="目标名称" className="space-y-1.5">
            <label
              htmlFor="nota-savings-name"
              className="block px-0.5 text-[13px] font-normal text-[var(--text-secondary)]"
            >
              目标名称
            </label>
            <input
              id="nota-savings-name"
              type="text"
              maxLength={30}
              placeholder="例如：换新手机、应急基金、旅行计划"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full h-11 px-3.5 rounded-2xl bg-black/[0.045] dark:bg-white/[0.08] text-[16px] text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)] placeholder:text-[14px] focus:outline-none focus-visible:ring-2 focus-visible:ring-black/20 dark:focus-visible:ring-white/30"
            />
          </section>

          {/* Optional Deadline Picker */}
          <section aria-label="截止日期（可选）" className="space-y-1.5">
            <div className="px-0.5 flex items-center justify-between">
              <span className="text-[13px] font-normal text-[var(--text-secondary)]">
                截止日期（可选）
              </span>
              {deadline && (
                <button
                  type="button"
                  onClick={() => setDeadline('')}
                  className="text-[12px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] px-1.5 py-0.5"
                >
                  清除日期
                </button>
              )}
            </div>
            <button
              type="button"
              aria-label={
                deadline
                  ? `截止日期 ${formatDateDot(deadline)}，点击修改`
                  : '选择截止日期'
              }
              onClick={() => setDatePickerOpen(true)}
              className="w-full min-h-[44px] px-3.5 py-2.5 rounded-2xl bg-black/[0.045] dark:bg-white/[0.08] flex items-center justify-between gap-2 text-left active:scale-[0.99] transition-transform focus:outline-none focus-visible:ring-2 focus-visible:ring-black/20 dark:focus-visible:ring-white/30"
            >
              <span className="inline-flex items-center gap-2 text-[14.5px] tabular-nums">
                <Calendar
                  className="w-4 h-4 text-[var(--text-secondary)] shrink-0"
                  strokeWidth={1.85}
                  aria-hidden="true"
                />
                <span
                  className={
                    deadline
                      ? 'text-[var(--text-primary)] font-medium'
                      : 'text-[var(--text-tertiary)] font-normal'
                  }
                >
                  {deadline ? formatDateDot(deadline) : '不设截止日期'}
                </span>
              </span>
              <span className="text-[12.5px] text-[var(--text-tertiary)]">
                {deadline ? '更改' : '选择'}
              </span>
            </button>
          </section>
        </div>
      </GlassFormSheet>

      <DatePickerSheet
        open={datePickerOpen}
        placement="viewport"
        title="选择截止日期"
        value={deadline || today}
        today={today}
        onCancel={() => setDatePickerOpen(false)}
        onConfirm={(nextDate) => {
          setDeadline(nextDate);
          setDatePickerOpen(false);
        }}
      />
    </>
  );
}
