import { useEffect, useRef, useState } from 'react';
import { ChevronRight, Pencil, X } from 'lucide-react';
import type { SavingsGoal } from '../types/ledger';
import { isValidDateString, roundMoney } from '../core/budget';
import { CategoryIcon, extractLatestEmoji } from '../utils/icons';
import { DatePickerSheet } from './DatePickerSheet';
import {
  applyDecimalAmountKey,
  formatChineseFullDate,
  formatLiveAmountDisplay,
  GlassFormSheet,
  InsetDivider,
  InsetGroupedCard,
  ModalSheetHeader,
  OnDemandKeypadDock,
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
  const [keypadOpen, setKeypadOpen] = useState(false);
  const [emojiPickerOpen, setEmojiPickerOpen] = useState(false);

  const nameInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open) {
      setDatePickerOpen(false);
      setKeypadOpen(false);
      setEmojiPickerOpen(false);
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
    setKeypadOpen(false);
    setEmojiPickerOpen(false);
  }, [open, editingGoal]);

  // Escape closes DatePickerSheet -> keypad -> emoji picker -> modal sheet
  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (datePickerOpen) {
        setDatePickerOpen(false);
      } else if (keypadOpen) {
        setKeypadOpen(false);
      } else if (emojiPickerOpen) {
        setEmojiPickerOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, datePickerOpen, keypadOpen, emojiPickerOpen]);

  const blurActiveTextInput = () => {
    nameInputRef.current?.blur();
    const activeEl = document.activeElement as HTMLElement | null;
    if (activeEl && activeEl.tagName === 'INPUT') {
      activeEl.blur();
    }
  };

  const parsedAmount = roundMoney(parseFloat(amountStr) || 0);
  const trimmedName = name.trim();
  const canSubmit = trimmedName.length > 0 && parsedAmount > 0;
  const isEditing = Boolean(editingGoal);

  const handleSubmit = () => {
    if (!canSubmit) return;
    blurActiveTextInput();
    onSave({
      ...(editingGoal ? { id: editingGoal.id } : {}),
      name: trimmedName,
      emoji,
      targetAmount: parsedAmount,
      ...(deadline && isValidDateString(deadline) ? { deadline } : {}),
    });
    onClose();
  };

  const amountDisplayText = formatLiveAmountDisplay(amountStr, keypadOpen);
  const isZeroDisplay = parsedAmount === 0 && !amountStr.includes('.');

  return (
    <>
      <GlassFormSheet
        open={open}
        ariaLabel={isEditing ? '编辑储蓄' : '新储蓄'}
        onClose={onClose}
        surfaceVariant="grouped"
        disableEscape={datePickerOpen || keypadOpen || emojiPickerOpen}
        onBodyBlankClick={() => {
          blurActiveTextInput();
          if (keypadOpen) setKeypadOpen(false);
        }}
        header={
          <ModalSheetHeader
            title={isEditing ? '编辑储蓄' : '新储蓄'}
            canSubmit={canSubmit}
            onClose={onClose}
            onSubmit={handleSubmit}
            confirmAriaLabel={isEditing ? '保存储蓄修改' : '保存新储蓄'}
          />
        }
        bottomOverlay={
          <OnDemandKeypadDock
            open={keypadOpen}
            label="目标金额"
            disabledTabIndex={datePickerOpen}
            onKey={(key) =>
              setAmountStr((prev) => applyDecimalAmountKey(prev, key))
            }
            onClear={() => setAmountStr('0')}
            onDone={() => setKeypadOpen(false)}
          />
        }
      >
        <div className="space-y-4 pt-2">
          {/* Card 1: Apple Reminders-style Pure-White Identity Card (64px Circle Emoji + Centered Bold Input) */}
          <InsetGroupedCard className="px-5 pt-6 pb-5">
            <div className="flex flex-col items-center">
              <button
                type="button"
                aria-expanded={emojiPickerOpen}
                aria-label="更换图标"
                onClick={() => {
                  blurActiveTextInput();
                  setKeypadOpen(false);
                  setEmojiPickerOpen((prev) => !prev);
                }}
                className="relative w-16 h-16 rounded-full bg-black/[0.045] dark:bg-white/[0.09] flex items-center justify-center active:scale-95 transition-transform focus:outline-none focus-visible:ring-2 focus-visible:ring-black/25 dark:focus-visible:ring-white/35"
              >
                <CategoryIcon name={emoji} className="text-[32px]" />
                <span
                  aria-hidden="true"
                  className="absolute -bottom-0.5 -right-0.5 w-6 h-6 rounded-full bg-white dark:bg-[#2C2C2E] ring-1 ring-black/[0.08] dark:ring-white/[0.14] shadow-sm flex items-center justify-center text-[var(--text-secondary)]"
                >
                  <Pencil className="w-3 h-3" strokeWidth={2.2} />
                </span>
              </button>

              {/* Inline Circular Monochrome Emoji Picker (disclosed cleanly on avatar tap) */}
              {emojiPickerOpen && (
                <div className="mt-4 w-full rounded-[18px] bg-[#F2F2F7] dark:bg-[#2C2C2E]/85 p-3 space-y-2.5">
                  <div className="grid grid-cols-6 gap-2 justify-items-center">
                    {Array.from(new Set(SAVINGS_CURATED_EMOJIS)).map((item) => {
                      const selected = emoji === item;
                      return (
                        <button
                          key={item}
                          type="button"
                          aria-label={`选择图标 ${item}`}
                          aria-pressed={selected}
                          onClick={() => {
                            setEmoji(item);
                            setEmojiPickerOpen(false);
                          }}
                          className={`w-10 h-10 rounded-full flex items-center justify-center transition-all active:scale-90 ${
                            selected
                              ? 'bg-[var(--accent-bg)] ring-1 ring-inset ring-black/10 dark:ring-white/20 shadow-sm'
                              : 'bg-white dark:bg-[#1C1C1E]'
                          }`}
                        >
                          <CategoryIcon name={item} className="text-[20px]" />
                        </button>
                      );
                    })}
                  </div>
                  <div className="flex items-center gap-2 pt-2 border-t border-black/[0.06] dark:border-white/[0.08]">
                    <span className="text-[12.5px] text-[var(--text-secondary)] shrink-0">
                      自定义
                    </span>
                    <input
                      type="text"
                      inputMode="text"
                      aria-label="输入自定义 Emoji"
                      placeholder="输入任意 Emoji"
                      value=""
                      onFocus={() => setKeypadOpen(false)}
                      onChange={(e) => {
                        const extracted = extractLatestEmoji(e.target.value);
                        if (extracted) {
                          setEmoji(extracted);
                          setEmojiPickerOpen(false);
                        }
                      }}
                      className="flex-1 min-w-0 h-9 px-3 rounded-xl bg-white dark:bg-[#1C1C1E] text-[16px] text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)] placeholder:text-[13px] focus:outline-none focus-visible:ring-2 focus-visible:ring-black/20 dark:focus-visible:ring-white/30"
                    />
                  </div>
                </div>
              )}

              {/* Centered Bold Frameless Name Input (strictly 16px to prevent iOS Safari zoom) */}
              <input
                ref={nameInputRef}
                type="text"
                maxLength={30}
                aria-label="储蓄名称"
                placeholder="储蓄名称"
                enterKeyHint="done"
                value={name}
                onFocus={() => {
                  setKeypadOpen(false);
                  setEmojiPickerOpen(false);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    nameInputRef.current?.blur();
                  }
                }}
                onChange={(e) => setName(e.target.value)}
                className="mt-4 w-full h-11 px-4 rounded-[14px] bg-[#F2F2F7] dark:bg-[#2C2C2E]/85 text-center text-[16px] font-semibold text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)] placeholder:font-medium caret-[var(--text-primary)] focus:outline-none focus-visible:ring-2 focus-visible:ring-black/20 dark:focus-visible:ring-white/30"
              />
            </div>
          </InsetGroupedCard>

          {/* Card 2: Pure-White Inset Grouped Card (strictly 2 rows: 目标金额 + 截止日期) */}
          <InsetGroupedCard>
            {/* Row 1: 目标金额 */}
            <button
              type="button"
              data-keep-keypad="true"
              aria-label={`目标金额 ¥${amountDisplayText}，点击输入`}
              onClick={() => {
                blurActiveTextInput();
                setEmojiPickerOpen(false);
                setKeypadOpen(true);
              }}
              className={`w-full min-h-[54px] px-4 py-3 flex items-center justify-between gap-3 text-left transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-black/20 dark:focus-visible:ring-white/30 ${
                keypadOpen
                  ? 'bg-black/[0.03] dark:bg-white/[0.06]'
                  : 'active:bg-black/[0.035] dark:active:bg-white/[0.05]'
              }`}
            >
              <span className="text-[15.5px] font-normal text-[var(--text-primary)] shrink-0">
                目标金额
              </span>
              <span
                className={`font-num text-[16px] tabular-nums tracking-[-0.01em] truncate ${
                  isZeroDisplay && !keypadOpen
                    ? 'font-medium text-[var(--text-tertiary)]'
                    : 'font-semibold text-[var(--text-primary)]'
                }`}
              >
                ¥{amountDisplayText}
              </span>
            </button>

            <InsetDivider />

            {/* Row 2: 截止日期 */}
            <div className="min-h-[54px] px-4 py-3 flex items-center justify-between gap-3">
              <button
                type="button"
                aria-label={
                  deadline
                    ? `截止日期 ${formatChineseFullDate(deadline)}，点击修改`
                    : '选择截止日期'
                }
                onClick={() => {
                  blurActiveTextInput();
                  setKeypadOpen(false);
                  setEmojiPickerOpen(false);
                  setDatePickerOpen(true);
                }}
                className="flex-1 min-w-0 min-h-[30px] -my-2 py-2 flex items-center justify-between gap-2 text-left active:opacity-70 transition-opacity focus:outline-none"
              >
                <span className="text-[15.5px] font-normal text-[var(--text-primary)] shrink-0">
                  截止日期
                </span>
                <span
                  className={`text-[15px] tabular-nums truncate ${
                    deadline
                      ? 'font-medium text-[var(--text-primary)]'
                      : 'font-normal text-[var(--text-tertiary)]'
                  }`}
                >
                  {deadline ? formatChineseFullDate(deadline) : '无'}
                </span>
              </button>

              {deadline ? (
                <button
                  type="button"
                  aria-label="清除截止日期"
                  onClick={() => setDeadline('')}
                  className="relative before:content-[''] before:absolute before:-inset-3 w-5 h-5 rounded-full bg-black/[0.09] dark:bg-white/[0.16] flex items-center justify-center text-[var(--text-secondary)] active:scale-90 transition-transform shrink-0"
                >
                  <X className="w-3 h-3" strokeWidth={2.4} aria-hidden="true" />
                </button>
              ) : (
                <ChevronRight
                  className="w-4 h-4 text-[var(--text-tertiary)] shrink-0 pointer-events-none"
                  strokeWidth={2}
                  aria-hidden="true"
                />
              )}
            </div>
          </InsetGroupedCard>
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
