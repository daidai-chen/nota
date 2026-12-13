import { useEffect, useRef, useState } from 'react';
import { ChevronRight, Minus, Pencil, Plus, X } from 'lucide-react';
import type { DebtDirection, DebtItem, DebtMode } from '../types/ledger';
import { formatMoney, isValidDateString, roundMoney } from '../core/budget';
import { CategoryIcon, extractLatestEmoji } from '../utils/icons';
import { DatePickerSheet } from './DatePickerSheet';
import {
  applyDecimalAmountKey,
  DEBT_CURATED_EMOJIS,
  formatChineseFullDate,
  formatLiveAmountDisplay,
  GlassFormSheet,
  InsetDivider,
  InsetGroupedCard,
  ModalSheetHeader,
  OnDemandKeypadDock,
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
  const [keypadOpen, setKeypadOpen] = useState(false);
  const [emojiPickerOpen, setEmojiPickerOpen] = useState(false);

  const nameInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open) {
      setDatePickerOpen(false);
      setKeypadOpen(false);
      setEmojiPickerOpen(false);
      setDueDayExpanded(false);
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
    setKeypadOpen(false);
    setEmojiPickerOpen(false);
  }, [open, editingDebt]);

  // Escape closes DatePickerSheet -> keypad -> emoji picker -> dueDay grid -> modal sheet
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
      } else if (dueDayExpanded) {
        setDueDayExpanded(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, datePickerOpen, keypadOpen, emojiPickerOpen, dueDayExpanded]);

  const blurActiveTextInput = () => {
    nameInputRef.current?.blur();
    const activeEl = document.activeElement as HTMLElement | null;
    if (activeEl && activeEl.tagName === 'INPUT') {
      activeEl.blur();
    }
  };

  const handleSelectDirection = (nextDir: DebtDirection) => {
    setDirection(nextDir);
    setKeypadOpen(false);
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
    blurActiveTextInput();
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

  const amountDisplayText = formatLiveAmountDisplay(amountStr, keypadOpen);
  const isZeroDisplay = parsedAmount === 0 && !amountStr.includes('.');

  return (
    <>
      <GlassFormSheet
        open={open}
        ariaLabel={isEditing ? '编辑债务' : '新债务'}
        onClose={onClose}
        surfaceVariant="grouped"
        disableEscape={
          datePickerOpen || keypadOpen || emojiPickerOpen || dueDayExpanded
        }
        onBodyBlankClick={() => {
          blurActiveTextInput();
          if (keypadOpen) setKeypadOpen(false);
        }}
        header={
          <ModalSheetHeader
            title={isEditing ? '编辑债务' : '新债务'}
            canSubmit={canSubmit}
            onClose={onClose}
            onSubmit={handleSubmit}
            confirmAriaLabel={isEditing ? '保存债务修改' : '保存新债务'}
          />
        }
        bottomOverlay={
          <OnDemandKeypadDock
            open={keypadOpen}
            label={direction === 'payable' ? '待还总额' : '待收总额'}
            disabledTabIndex={datePickerOpen}
            onKey={(key) =>
              setAmountStr((prev) => applyDecimalAmountKey(prev, key))
            }
            onClear={() => setAmountStr('0')}
            onDone={() => setKeypadOpen(false)}
          />
        }
      >
        <div className="space-y-3.5 pt-2">
          {/* Direction 2-Segment Control: ↗ 我欠别人 | ↙ 别人欠我 */}
          <div
            role="tablist"
            aria-label="选择债务方向"
            className="relative grid grid-cols-2 p-[3px] rounded-full bg-black/[0.06] dark:bg-white/[0.09]"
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
                  className={`relative before:content-[''] before:absolute before:-inset-y-1 before:inset-x-0 z-10 h-9 rounded-full text-[13.5px] leading-none flex items-center justify-center transition-colors duration-200 ${
                    active
                      ? 'text-[var(--accent-text)] font-semibold'
                      : 'text-[var(--text-secondary)] font-medium'
                  }`}
                >
                  {seg.label}
                </button>
              );
            })}
          </div>

          {/* Card 1: Pure-White Identity Card (56px Circular Emoji + Centered Bold Input) */}
          <InsetGroupedCard className="px-5 pt-5 pb-4">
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
                className="relative w-14 h-14 rounded-full bg-black/[0.045] dark:bg-white/[0.09] flex items-center justify-center active:scale-95 transition-transform focus:outline-none focus-visible:ring-2 focus-visible:ring-black/25 dark:focus-visible:ring-white/35"
              >
                <CategoryIcon name={emoji} className="text-[28px]" />
                <span
                  aria-hidden="true"
                  className="absolute -bottom-0.5 -right-0.5 w-5 h-5 rounded-full bg-white dark:bg-[#2C2C2E] ring-1 ring-black/[0.08] dark:ring-white/[0.14] shadow-sm flex items-center justify-center text-[var(--text-secondary)]"
                >
                  <Pencil className="w-2.5 h-2.5" strokeWidth={2.2} />
                </span>
              </button>

              {emojiPickerOpen && (
                <div className="mt-3.5 w-full rounded-[18px] bg-[#F2F2F7] dark:bg-[#2C2C2E]/85 p-3 space-y-2.5">
                  <div className="grid grid-cols-6 gap-2 justify-items-center">
                    {Array.from(new Set(DEBT_CURATED_EMOJIS)).map((item) => {
                      const selected = emoji === item;
                      return (
                        <button
                          key={item}
                          type="button"
                          aria-label={`选择图标 ${item}`}
                          aria-pressed={selected}
                          onClick={() => {
                            setEmoji(item);
                            setEmojiTouched(true);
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
                          setEmojiTouched(true);
                          setEmojiPickerOpen(false);
                        }
                      }}
                      className="flex-1 min-w-0 h-9 px-3 rounded-xl bg-white dark:bg-[#1C1C1E] text-[16px] text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)] placeholder:text-[13px] focus:outline-none focus-visible:ring-2 focus-visible:ring-black/20 dark:focus-visible:ring-white/30"
                    />
                  </div>
                </div>
              )}

              {/* Debt Name Input (strictly 16px prevents iOS Safari auto-zoom) */}
              <input
                ref={nameInputRef}
                type="text"
                maxLength={30}
                aria-label="债务名称"
                placeholder={direction === 'payable' ? '债务名称' : '对方姓名或事由'}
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
                className="mt-3.5 w-full h-11 px-4 rounded-[14px] bg-[#F2F2F7] dark:bg-[#2C2C2E]/85 text-center text-[16px] font-semibold text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)] placeholder:font-medium caret-[var(--text-primary)] focus:outline-none focus-visible:ring-2 focus-visible:ring-black/20 dark:focus-visible:ring-white/30"
              />
            </div>
          </InsetGroupedCard>

          {/* Card 2: Amount (on-demand keypad trigger) + Mode */}
          <InsetGroupedCard>
            <button
              type="button"
              data-keep-keypad="true"
              aria-label={`${direction === 'payable' ? '待还总额' : '待收总额'} ¥${amountDisplayText}，点击输入`}
              onClick={() => {
                blurActiveTextInput();
                setEmojiPickerOpen(false);
                setDueDayExpanded(false);
                setKeypadOpen(true);
              }}
              className={`w-full min-h-[54px] px-4 py-3 flex items-center justify-between gap-3 text-left transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-black/20 dark:focus-visible:ring-white/30 ${
                keypadOpen
                  ? 'bg-black/[0.03] dark:bg-white/[0.06]'
                  : 'active:bg-black/[0.035] dark:active:bg-white/[0.05]'
              }`}
            >
              <div className="min-w-0">
                <div className="text-[15.5px] font-normal text-[var(--text-primary)] leading-snug">
                  {direction === 'payable' ? '待还总额' : '待收总额'}
                </div>
                {mode === 'installment' && perInstallmentPreview > 0 && (
                  <div className="mt-0.5 text-[12px] font-num text-[var(--text-tertiary)] tabular-nums leading-none">
                    每期约 ¥{formatMoney(perInstallmentPreview)}
                  </div>
                )}
              </div>
              <span
                className={`font-num text-[16px] tabular-nums tracking-[-0.01em] shrink-0 ${
                  isZeroDisplay && !keypadOpen
                    ? 'font-medium text-[var(--text-tertiary)]'
                    : 'font-semibold text-[var(--text-primary)]'
                }`}
              >
                ¥{amountDisplayText}
              </span>
            </button>

            <InsetDivider />

            {/* Mode 2-Segment Row: 固定分期 | 灵活借还 */}
            <div className="min-h-[54px] px-4 py-2.5 flex items-center justify-between gap-3">
              <span className="text-[15.5px] font-normal text-[var(--text-primary)] shrink-0">
                {direction === 'payable' ? '还款方式' : '收款方式'}
              </span>

              <div
                role="tablist"
                aria-label="选择还款方式"
                className="nota-segmented-track relative grid grid-cols-2 p-[2.5px] rounded-full w-[176px] shrink-0"
              >
                <span
                  aria-hidden="true"
                  className="nota-segmented-thumb nota-reduced-transition pointer-events-none absolute top-[2.5px] bottom-[2.5px] left-[2.5px] w-[calc((100%-5px)/2)] rounded-full transition-transform duration-200 ease-out"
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
                      onClick={() => {
                        setKeypadOpen(false);
                        setMode(seg.value);
                      }}
                      className={`relative before:content-[''] before:absolute before:-inset-y-1.5 before:inset-x-0 z-10 h-8 rounded-full text-[12.5px] leading-none flex items-center justify-center transition-colors duration-200 ${
                        active
                          ? 'text-[var(--text-primary)] font-semibold'
                          : 'text-[var(--text-secondary)] font-medium'
                      }`}
                    >
                      {seg.label}
                    </button>
                  );
                })}
              </div>
            </div>
          </InsetGroupedCard>

          {/* Card 3: Mode-specific Inset Grouped Settings */}
          <InsetGroupedCard>
            {mode === 'installment' ? (
              <>
                {/* Row 1: Total Installments */}
                <div className="px-4 py-3 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[15.5px] font-normal text-[var(--text-primary)]">
                      总期数
                    </span>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        aria-label="减少一期"
                        disabled={totalInstallments <= 2}
                        onClick={() => {
                          setKeypadOpen(false);
                          handleChangeTotalInstallments(totalInstallments - 1);
                        }}
                        className="relative before:content-[''] before:absolute before:-inset-1.5 w-8 h-8 rounded-full bg-[#F2F2F7] dark:bg-[#2C2C2E] flex items-center justify-center text-[var(--text-primary)] disabled:opacity-35 active:scale-90 transition-transform"
                      >
                        <Minus className="w-3.5 h-3.5" strokeWidth={2.2} />
                      </button>
                      <span className="font-num min-w-[46px] text-center text-[15px] font-semibold text-[var(--text-primary)] tabular-nums">
                        {totalInstallments} 期
                      </span>
                      <button
                        type="button"
                        aria-label="增加一期"
                        disabled={totalInstallments >= 60}
                        onClick={() => {
                          setKeypadOpen(false);
                          handleChangeTotalInstallments(totalInstallments + 1);
                        }}
                        className="relative before:content-[''] before:absolute before:-inset-1.5 w-8 h-8 rounded-full bg-[#F2F2F7] dark:bg-[#2C2C2E] flex items-center justify-center text-[var(--text-primary)] disabled:opacity-35 active:scale-90 transition-transform"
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
                          onClick={() => {
                            setKeypadOpen(false);
                            handleChangeTotalInstallments(n);
                          }}
                          className={`h-8 rounded-xl text-[12.5px] tabular-nums transition-all active:scale-95 ${
                            selected
                              ? 'bg-[var(--accent-bg)] text-[var(--accent-text)] font-semibold'
                              : 'bg-[#F2F2F7] dark:bg-[#2C2C2E] text-[var(--text-secondary)] font-medium'
                          }`}
                        >
                          {n}期
                        </button>
                      );
                    })}
                  </div>
                </div>

                <InsetDivider />

                {/* Row 2: Initial Paid Installments Stepper */}
                <div className="min-h-[54px] px-4 py-3 flex items-center justify-between gap-2">
                  <span className="text-[15.5px] font-normal text-[var(--text-primary)]">
                    {direction === 'payable' ? '此前已还' : '此前已收'}
                  </span>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      aria-label="减少已核销期数"
                      disabled={initialPaidInstallments <= 0}
                      onClick={() => {
                        setKeypadOpen(false);
                        setInitialPaidInstallments((prev) =>
                          Math.max(0, prev - 1),
                        );
                      }}
                      className="relative before:content-[''] before:absolute before:-inset-1.5 w-8 h-8 rounded-full bg-[#F2F2F7] dark:bg-[#2C2C2E] flex items-center justify-center text-[var(--text-primary)] disabled:opacity-35 active:scale-90 transition-transform"
                    >
                      <Minus className="w-3.5 h-3.5" strokeWidth={2.2} />
                    </button>
                    <span className="font-num min-w-[46px] text-center text-[15px] font-semibold text-[var(--text-primary)] tabular-nums">
                      {initialPaidInstallments} 期
                    </span>
                    <button
                      type="button"
                      aria-label="增加已核销期数"
                      disabled={initialPaidInstallments >= totalInstallments - 1}
                      onClick={() => {
                        setKeypadOpen(false);
                        setInitialPaidInstallments((prev) =>
                          Math.min(totalInstallments - 1, prev + 1),
                        );
                      }}
                      className="relative before:content-[''] before:absolute before:-inset-1.5 w-8 h-8 rounded-full bg-[#F2F2F7] dark:bg-[#2C2C2E] flex items-center justify-center text-[var(--text-primary)] disabled:opacity-35 active:scale-90 transition-transform"
                    >
                      <Plus className="w-3.5 h-3.5" strokeWidth={2.2} />
                    </button>
                  </div>
                </div>

                <InsetDivider />

                {/* Row 3: Monthly Due Day (1–31, optional) */}
                <div>
                  <div className="min-h-[54px] px-4 py-3 flex items-center justify-between gap-3">
                    <button
                      type="button"
                      aria-expanded={dueDayExpanded}
                      onClick={() => {
                        blurActiveTextInput();
                        setKeypadOpen(false);
                        setDueDayExpanded((prev) => !prev);
                      }}
                      className="flex-1 min-w-0 min-h-[30px] -my-2 py-2 flex items-center justify-between gap-2 text-left active:opacity-70 transition-opacity focus:outline-none"
                    >
                      <span className="text-[15.5px] font-normal text-[var(--text-primary)] shrink-0">
                        {direction === 'payable' ? '每月还款日' : '每月收款日'}
                      </span>
                      <span
                        className={`text-[15px] tabular-nums ${
                          dueDay
                            ? 'font-medium text-[var(--text-primary)]'
                            : 'font-normal text-[var(--text-tertiary)]'
                        }`}
                      >
                        {dueDay ? `每月 ${dueDay} 日` : '无'}
                      </span>
                    </button>

                    {dueDay ? (
                      <button
                        type="button"
                        aria-label="清除固定还款日"
                        onClick={() => {
                          setDueDay(undefined);
                          setDueDayExpanded(false);
                        }}
                        className="relative before:content-[''] before:absolute before:-inset-3 w-5 h-5 rounded-full bg-black/[0.09] dark:bg-white/[0.16] flex items-center justify-center text-[var(--text-secondary)] active:scale-90 transition-transform shrink-0"
                      >
                        <X className="w-3 h-3" strokeWidth={2.4} aria-hidden="true" />
                      </button>
                    ) : (
                      <ChevronRight
                        className={`nota-reduced-transition w-4 h-4 text-[var(--text-tertiary)] shrink-0 pointer-events-none transition-transform duration-200 ${
                          dueDayExpanded ? 'rotate-90' : ''
                        }`}
                        strokeWidth={2}
                        aria-hidden="true"
                      />
                    )}
                  </div>

                  {dueDayExpanded && (
                    <div className="px-3 pb-3 pt-2 bg-black/[0.02] dark:bg-white/[0.025] border-t border-black/[0.05] dark:border-white/[0.06]">
                      <div className="grid grid-cols-7 gap-1.5">
                        {Array.from({ length: 31 }, (_, i) => i + 1).map(
                          (day) => {
                            const selected = dueDay === day;
                            return (
                              <button
                                key={day}
                                type="button"
                                onClick={() => {
                                  setDueDay(day);
                                  setDueDayExpanded(false);
                                }}
                                className={`h-8 rounded-xl text-[12.5px] tabular-nums transition-all active:scale-95 ${
                                  selected
                                    ? 'bg-[var(--accent-bg)] text-[var(--accent-text)] font-semibold'
                                    : 'bg-white dark:bg-[#2C2C2E] text-[var(--text-primary)] font-normal'
                                }`}
                              >
                                {day}
                              </button>
                            );
                          },
                        )}
                      </div>
                    </div>
                  )}
                </div>
              </>
            ) : (
              /* Flexible mode: optional agreed due date via DatePickerSheet */
              <div className="min-h-[54px] px-4 py-3 flex items-center justify-between gap-3">
                <button
                  type="button"
                  aria-label={
                    dueDate
                      ? `约定日期 ${formatChineseFullDate(dueDate)}，点击修改`
                      : '选择约定日期'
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
                    {direction === 'payable' ? '约定还款日' : '约定收款日'}
                  </span>
                  <span
                    className={`text-[15px] tabular-nums truncate ${
                      dueDate
                        ? 'font-medium text-[var(--text-primary)]'
                        : 'font-normal text-[var(--text-tertiary)]'
                    }`}
                  >
                    {dueDate ? formatChineseFullDate(dueDate) : '无'}
                  </span>
                </button>

                {dueDate ? (
                  <button
                    type="button"
                    aria-label="清除约定日期"
                    onClick={() => setDueDate('')}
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
            )}
          </InsetGroupedCard>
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
