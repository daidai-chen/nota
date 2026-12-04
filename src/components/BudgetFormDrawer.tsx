import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import { CalendarRange, Check, Delete, Target, X } from 'lucide-react';
import type {
  BudgetCycle,
  BudgetPeriod,
  BudgetRule,
  Category,
} from '../types/ledger';
import {
  diffDays,
  getDaysInMonth,
  getYearMonth,
  isValidDateString,
  roundMoney,
} from '../core/budget';
import {
  formatBudgetRangeLabel,
  hasValidCustomCycleDates,
  normalizeBudgetStartDay,
} from '../core/budgetRules';
import { CategoryIcon } from '../utils/icons';

export interface BudgetFormPreset {
  categoryId?: string | null;
  period?: BudgetPeriod;
  amount?: number;
  startDay?: number;
  rollover?: boolean;
  customStartDate?: string;
  customEndDate?: string;
  isLegacyEdit?: boolean;
}

export interface BudgetFormDrawerProps {
  open: boolean;
  today: string;
  editingRule?: BudgetRule | null;
  preset?: BudgetFormPreset | null;
  existingRules: BudgetRule[];
  categories: Category[];
  activeCycle: BudgetCycle | null;
  onClose: () => void;
  onSave: (payload: {
    id?: string;
    categoryId: string | null;
    period: BudgetPeriod;
    amount: number;
    startDay: number;
    rollover: boolean;
    customStartDate?: string;
    customEndDate?: string;
  }) => void;
}

type ActivePicker =
  | 'period'
  | 'dateRange'
  | 'category'
  | 'amount'
  | 'startDay'
  | 'rollover';

const SHEET_SPRING = 'cubic-bezier(0.22, 1, 0.36, 1)';
const SHEET_TRANSITION_MS = 380;
const FALLBACK_SHEET_HEIGHT = 600;
const DISMISS_HEIGHT_RATIO = 0.5;
const UPWARD_DAMPING = 0.18;

const WEEKDAY_NAMES = [
  '周一',
  '周二',
  '周三',
  '周四',
  '周五',
  '周六',
  '周日',
] as const;

const PERIOD_PILL_LABELS: Record<BudgetPeriod, string> = {
  cycle: '自定义周期',
  daily: '天',
  weekly: '周',
  monthly: '月',
  yearly: '年',
};

const PERIOD_MENU_OPTIONS: { value: BudgetPeriod; label: string }[] = [
  { value: 'daily', label: '每天' },
  { value: 'weekly', label: '每周' },
  { value: 'monthly', label: '每月' },
  { value: 'yearly', label: '每年' },
  { value: 'cycle', label: '自定义周期' },
];

function formatStartDayLabel(period: BudgetPeriod, startDay: number): string {
  const n = normalizeBudgetStartDay(period, startDay);
  if (period === 'weekly') return WEEKDAY_NAMES[n - 1] ?? '周一';
  if (period === 'monthly') return `第${n}日`;
  if (period === 'yearly') return `${n}月`;
  return '';
}

function getDefaultCustomDateRange(
  today: string,
  existingRules: BudgetRule[],
  activeCycle: BudgetCycle | null,
): { startDate: string; endDate: string } {
  const recentCustomRule = [...existingRules]
    .filter((r) => hasValidCustomCycleDates(r))
    .sort((a, b) => b.createdAt - a.createdAt)[0];

  if (recentCustomRule?.customStartDate && recentCustomRule.customEndDate) {
    return {
      startDate: recentCustomRule.customStartDate,
      endDate: recentCustomRule.customEndDate,
    };
  }

  if (
    activeCycle &&
    isValidDateString(activeCycle.startDate) &&
    isValidDateString(activeCycle.endDate) &&
    activeCycle.endDate >= activeCycle.startDate
  ) {
    return {
      startDate: activeCycle.startDate,
      endDate: activeCycle.endDate,
    };
  }

  const ym = getYearMonth(today);
  const lastDay = String(getDaysInMonth(ym)).padStart(2, '0');
  return {
    startDate: `${ym}-01`,
    endDate: `${ym}-${lastDay}`,
  };
}

function applyAmountKey(current: string, key: string): string {
  if (key === 'backspace') {
    if (current.length <= 1) return '0';
    const next = current.slice(0, -1);
    return next === '' || next === '-' ? '0' : next;
  }

  if (key === '.') {
    if (current.includes('.')) return current;
    return `${current}.`;
  }

  // Digit 0..9
  if (current === '0') {
    return key;
  }

  const dotIdx = current.indexOf('.');
  if (dotIdx !== -1) {
    // Max 2 decimal digits
    if (current.length - dotIdx - 1 >= 2) return current;
    return `${current}${key}`;
  }

  // Max 8 integer digits (up to 99,999,999)
  if (current.length >= 8) return current;
  return `${current}${key}`;
}

export function BudgetFormDrawer({
  open,
  today,
  editingRule = null,
  preset = null,
  existingRules,
  categories,
  activeCycle,
  onClose,
  onSave,
}: BudgetFormDrawerProps) {
  const [rendered, setRendered] = useState(open);
  const [entered, setEntered] = useState(false);

  const [activeEditId, setActiveEditId] = useState<string | null>(null);
  const [isLegacyEdit, setIsLegacyEdit] = useState(false);
  const [period, setPeriod] = useState<BudgetPeriod>('monthly');
  const [customStartDate, setCustomStartDate] = useState('');
  const [customEndDate, setCustomEndDate] = useState('');
  const [categorySelected, setCategorySelected] = useState(false);
  const [categoryId, setCategoryId] = useState<string | null>(null);
  const [amountStr, setAmountStr] = useState('0');
  const [startDay, setStartDay] = useState(1);
  const [rollover, setRollover] = useState(false);
  const [activePicker, setActivePicker] = useState<ActivePicker>('amount');

  // Vertical pull-down drag-to-dismiss state
  const sheetRef = useRef<HTMLDivElement | null>(null);
  const [dragY, setDragY] = useState(0);
  const [isDragging, setIsDragging] = useState(false);
  const dragRef = useRef<{
    pointerId: number | null;
    startY: number;
    sheetHeight: number;
    active: boolean;
  }>({
    pointerId: null,
    startY: 0,
    sheetHeight: FALLBACK_SHEET_HEIGHT,
    active: false,
  });

  const expenseCategories = useMemo(
    () => categories.filter((c) => c.type === 'expense'),
    [categories],
  );

  const occupiedKeys = useMemo(() => {
    const set = new Set<string>();
    for (const r of existingRules) {
      if (activeEditId && r.id === activeEditId) continue;
      set.add(r.categoryId === null ? '__TOTAL__' : r.categoryId);
    }
    return set;
  }, [existingRules, activeEditId]);

  // Lifecycle & state initialization
  useEffect(() => {
    if (open) {
      setRendered(true);
      setDragY(0);
      setIsDragging(false);

      const fallbackDates = getDefaultCustomDateRange(
        today,
        existingRules,
        activeCycle,
      );

      if (editingRule) {
        setActiveEditId(editingRule.id);
        setIsLegacyEdit(false);
        setPeriod(editingRule.period);
        setCustomStartDate(
          hasValidCustomCycleDates(editingRule)
            ? editingRule.customStartDate!
            : fallbackDates.startDate,
        );
        setCustomEndDate(
          hasValidCustomCycleDates(editingRule)
            ? editingRule.customEndDate!
            : fallbackDates.endDate,
        );
        setCategorySelected(true);
        setCategoryId(editingRule.categoryId);
        setAmountStr(String(roundMoney(editingRule.amount)));
        setStartDay(
          normalizeBudgetStartDay(editingRule.period, editingRule.startDay),
        );
        setRollover(editingRule.rollover);
        setActivePicker('amount');
      } else {
        setActiveEditId(null);
        setIsLegacyEdit(Boolean(preset?.isLegacyEdit));
        const initialPeriod: BudgetPeriod = preset?.period ?? 'monthly';
        setPeriod(initialPeriod);
        const presetDatesValid =
          typeof preset?.customStartDate === 'string' &&
          typeof preset?.customEndDate === 'string' &&
          isValidDateString(preset.customStartDate) &&
          isValidDateString(preset.customEndDate) &&
          preset.customEndDate >= preset.customStartDate;
        setCustomStartDate(
          presetDatesValid ? preset!.customStartDate! : fallbackDates.startDate,
        );
        setCustomEndDate(
          presetDatesValid ? preset!.customEndDate! : fallbackDates.endDate,
        );
        if (preset && 'categoryId' in preset) {
          setCategorySelected(true);
          setCategoryId(preset.categoryId ?? null);
          setActivePicker(initialPeriod === 'cycle' ? 'dateRange' : 'amount');
        } else {
          setCategorySelected(false);
          setCategoryId(null);
          setActivePicker('category');
        }
        setAmountStr(
          preset?.amount && preset.amount > 0
            ? String(roundMoney(preset.amount))
            : '0',
        );
        setStartDay(
          normalizeBudgetStartDay(initialPeriod, preset?.startDay ?? 1),
        );
        setRollover(Boolean(preset?.rollover));
      }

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
  }, [open, editingRule, preset, activeCycle, today, existingRules]);

  const handleDragPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    const target = e.target as HTMLElement | null;
    if (target && target.closest('button, input, label, a, textarea, select')) {
      return;
    }
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = {
      pointerId: e.pointerId,
      startY: e.clientY,
      sheetHeight: sheetRef.current?.offsetHeight || FALLBACK_SHEET_HEIGHT,
      active: true,
    };
    setIsDragging(true);
  };

  const handleDragPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const s = dragRef.current;
    if (!s.active || s.pointerId !== e.pointerId) return;
    const dy = e.clientY - s.startY;
    setDragY(dy >= 0 ? dy : dy * UPWARD_DAMPING);
  };

  const finishDrag = (
    e: ReactPointerEvent<HTMLDivElement>,
    cancelled: boolean,
  ) => {
    const s = dragRef.current;
    if (!s.active || s.pointerId !== e.pointerId) return;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    s.active = false;
    s.pointerId = null;
    const sheetHeight =
      sheetRef.current?.offsetHeight || s.sheetHeight || FALLBACK_SHEET_HEIGHT;
    const dragOffset = e.clientY - s.startY;
    setIsDragging(false);
    if (!cancelled && dragOffset > sheetHeight * DISMISS_HEIGHT_RATIO) {
      onClose();
    } else {
      setDragY(0);
    }
  };

  if (!rendered) return null;

  const isEditing = activeEditId !== null || isLegacyEdit;
  const parsedAmount = roundMoney(parseFloat(amountStr) || 0);
  const isDateRangeValid =
    period !== 'cycle' ||
    (isValidDateString(customStartDate) &&
      isValidDateString(customEndDate) &&
      customEndDate >= customStartDate);
  const customDaysCount =
    period === 'cycle' && isDateRangeValid
      ? diffDays(customStartDate, customEndDate) + 1
      : 0;
  const canSubmit = categorySelected && parsedAmount > 0 && isDateRangeValid;

  const selectedCategoryObj =
    categorySelected && categoryId !== null
      ? categories.find((c) => c.id === categoryId) ?? null
      : null;

  const categoryPillLabel = !categorySelected
    ? '一个类别'
    : categoryId === null
      ? '总预算'
      : selectedCategoryObj?.name ?? '未分类';

  const customRangePillLabel =
    isValidDateString(customStartDate) &&
    isValidDateString(customEndDate) &&
    customEndDate >= customStartDate
      ? formatBudgetRangeLabel(
          customStartDate,
          customEndDate,
          today,
          'cycle',
          1,
        )
      : '选择起止日期';

  const showStartDayPill = period !== 'cycle' && period !== 'daily';

  const pillClass = (picker: ActivePicker, isPlaceholder = false) =>
    `inline-flex items-center gap-1.5 px-3.5 py-1 mx-1 my-1 rounded-full border align-baseline text-[18px] leading-snug font-semibold transition-all active:scale-95 ${
      activePicker === picker
        ? 'bg-white/[0.18] border-white/60 text-white shadow-[0_0_12px_rgba(255,255,255,0.16)]'
        : isPlaceholder
          ? 'bg-white/[0.10] border-white/[0.18] text-white/60 hover:bg-white/[0.15]'
          : 'bg-white/[0.12] border-white/[0.18] text-white hover:bg-white/[0.16]'
    }`;

  const handleSelectPeriod = (nextPeriod: BudgetPeriod) => {
    setPeriod(nextPeriod);
    setStartDay(1);
    if (nextPeriod === 'cycle') {
      if (
        !isValidDateString(customStartDate) ||
        !isValidDateString(customEndDate) ||
        customEndDate < customStartDate
      ) {
        const defaults = getDefaultCustomDateRange(
          today,
          existingRules,
          activeCycle,
        );
        setCustomStartDate(defaults.startDate);
        setCustomEndDate(defaults.endDate);
      }
      setActivePicker('dateRange');
    } else {
      setActivePicker('amount');
    }
  };

  const handleSelectCategory = (nextCatId: string | null) => {
    const key = nextCatId === null ? '__TOTAL__' : nextCatId;
    if (occupiedKeys.has(key)) return;
    setCategoryId(nextCatId);
    setCategorySelected(true);
    setActivePicker('amount');
  };

  const handleSubmit = () => {
    if (!canSubmit) return;
    onSave({
      ...(activeEditId ? { id: activeEditId } : {}),
      categoryId,
      period,
      amount: parsedAmount,
      startDay: normalizeBudgetStartDay(period, startDay),
      rollover,
      ...(period === 'cycle'
        ? { customStartDate, customEndDate }
        : {}),
    });
    onClose();
  };

  const backdropBaseOpacity = entered ? 1 : 0;
  const dragOpacityFactor =
    dragY > 0 ? Math.max(0, 1 - dragY / dragRef.current.sheetHeight) : 1;
  const backdropOpacity = backdropBaseOpacity * dragOpacityFactor;
  const sheetTransform = entered
    ? `translate3d(0, ${dragY}px, 0)`
    : 'translate3d(0, 100%, 0)';

  const digitKeyClass =
    'h-[46px] rounded-[16px] bg-white/[0.08] border border-white/[0.09] text-[20px] font-semibold text-white tabular-nums active:scale-[0.96] active:bg-white/[0.18] transition-transform flex items-center justify-center';

  return (
    <div
      className="fixed inset-0 z-[60] flex items-end justify-center"
      onClick={onClose}
    >
      {/* Dimmed Backdrop */}
      <div
        aria-hidden="true"
        className="absolute inset-0 bg-black/55 backdrop-blur-sm"
        style={{
          opacity: backdropOpacity,
          transition: isDragging
            ? 'none'
            : `opacity ${SHEET_TRANSITION_MS}ms ${SHEET_SPRING}`,
        }}
      />

      {/* iOS Page Sheet Dark Smoked Glass Drawer */}
      <div
        ref={sheetRef}
        role="dialog"
        aria-modal="true"
        aria-label={isEditing ? '编辑预算' : '新建预算'}
        onClick={(e) => e.stopPropagation()}
        className="relative w-full max-w-[480px] max-h-[90vh] flex flex-col bg-[#121324]/92 backdrop-blur-2xl rounded-t-[36px] border-t border-white/20 shadow-[0_-20px_50px_rgba(0,0,0,0.48)] text-white will-change-transform"
        style={{
          transform: sheetTransform,
          transition: isDragging
            ? 'none'
            : `transform ${SHEET_TRANSITION_MS}ms ${SHEET_SPRING}`,
        }}
      >
        {/* Draggable Top Handle + Header */}
        <div
          onPointerDown={handleDragPointerDown}
          onPointerMove={handleDragPointerMove}
          onPointerUp={(e) => finishDrag(e, false)}
          onPointerCancel={(e) => finishDrag(e, true)}
          style={{ touchAction: 'none' }}
          className="shrink-0 cursor-grab active:cursor-grabbing select-none px-4 pt-2.5 pb-2"
        >
          <div className="pb-2.5 flex justify-center">
            <div
              aria-hidden="true"
              className="w-9 h-1 rounded-full bg-white/25"
            />
          </div>

          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              aria-label="关闭"
              onClick={onClose}
              className="w-9 h-9 rounded-full bg-white/[0.10] border border-white/[0.12] flex items-center justify-center text-white/85 active:scale-95 transition-transform shrink-0"
            >
              <X className="w-4 h-4" strokeWidth={2.2} />
            </button>

            <h2 className="text-[15px] font-extrabold text-white tracking-tight">
              {isEditing ? '编辑预算' : '新建预算'}
            </h2>

            <div className="w-9 h-9 shrink-0" aria-hidden="true" />
          </div>
        </div>

        {/* Natural-Language Fill-in-the-Blank Sentence */}
        <div className="shrink-0 px-5 pt-2 pb-3">
          <p className="text-[20px] leading-[2.15] font-bold text-white/85 tracking-tight">
            {period === 'cycle' ? (
              <>
                <span>在</span>
                <button
                  type="button"
                  onClick={() => setActivePicker('dateRange')}
                  className={`${pillClass('dateRange')} tabular-nums`}
                >
                  <CalendarRange
                    className="w-4 h-4 text-white/85 shrink-0"
                    strokeWidth={2}
                  />
                  <span>{customRangePillLabel}</span>
                </button>
                <span>期间，</span>
                <button
                  type="button"
                  onClick={() => setActivePicker('category')}
                  className={pillClass('category', !categorySelected)}
                >
                  {categorySelected &&
                    (categoryId === null ? (
                      <Target
                        className="w-4 h-4 text-white/90 shrink-0"
                        strokeWidth={2}
                      />
                    ) : (
                      <CategoryIcon
                        name={selectedCategoryObj?.icon ?? 'Tag'}
                        className="w-4 h-4 text-white/90 shrink-0"
                        strokeWidth={2}
                      />
                    ))}
                  <span>{categoryPillLabel}</span>
                </button>
                <span>最多花费</span>
                <button
                  type="button"
                  onClick={() => setActivePicker('amount')}
                  className={`${pillClass('amount')} tabular-nums`}
                >
                  ¥{amountStr}
                </button>
                <span>，</span>
                <button
                  type="button"
                  onClick={() => setActivePicker('rollover')}
                  className={pillClass('rollover')}
                >
                  {rollover ? '自动结转' : '不结转'}
                </button>
                <span>。</span>
              </>
            ) : (
              <>
                <span>每</span>
                <button
                  type="button"
                  onClick={() => setActivePicker('period')}
                  className={pillClass('period')}
                >
                  {PERIOD_PILL_LABELS[period]}
                </button>
                <span>在</span>
                <button
                  type="button"
                  onClick={() => setActivePicker('category')}
                  className={pillClass('category', !categorySelected)}
                >
                  {categorySelected &&
                    (categoryId === null ? (
                      <Target
                        className="w-4 h-4 text-white/90 shrink-0"
                        strokeWidth={2}
                      />
                    ) : (
                      <CategoryIcon
                        name={selectedCategoryObj?.icon ?? 'Tag'}
                        className="w-4 h-4 text-white/90 shrink-0"
                        strokeWidth={2}
                      />
                    ))}
                  <span>{categoryPillLabel}</span>
                </button>
                <span>上最多花费</span>
                <button
                  type="button"
                  onClick={() => setActivePicker('amount')}
                  className={`${pillClass('amount')} tabular-nums`}
                >
                  ¥{amountStr}
                </button>
                <span>，</span>
                {showStartDayPill && (
                  <>
                    <button
                      type="button"
                      onClick={() => setActivePicker('startDay')}
                      className={pillClass('startDay')}
                    >
                      {formatStartDayLabel(period, startDay)}
                    </button>
                    <span>起，</span>
                  </>
                )}
                <button
                  type="button"
                  onClick={() => setActivePicker('rollover')}
                  className={pillClass('rollover')}
                >
                  {rollover ? '自动结转' : '不结转'}
                </button>
                <span>。</span>
              </>
            )}
          </p>
        </div>

        {/* Dynamic Smoked Glass Picker Panel */}
        <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain no-scrollbar px-4 pb-2">
          {activePicker === 'period' && (
            <div className="rounded-[24px] bg-white/[0.06] border border-white/[0.12] p-2 space-y-1">
              {PERIOD_MENU_OPTIONS.map((opt) => {
                const selected = period === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => handleSelectPeriod(opt.value)}
                    className={`w-full px-4 py-3 rounded-[18px] flex items-center justify-between text-[14px] transition-colors ${
                      selected
                        ? 'bg-white/[0.14] text-white font-bold'
                        : 'text-white/80 font-medium hover:bg-white/[0.08]'
                    }`}
                  >
                    <span>{opt.label}</span>
                    {selected && (
                      <Check
                        className="w-4 h-4 text-white shrink-0"
                        strokeWidth={2.5}
                      />
                    )}
                  </button>
                );
              })}
            </div>
          )}

          {activePicker === 'dateRange' && period === 'cycle' && (
            <div className="rounded-[24px] bg-white/[0.06] border border-white/[0.12] p-4 space-y-3.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="text-[13px] font-bold text-white truncate">
                    自定义周期日期
                  </span>
                  {customDaysCount > 0 && (
                    <span className="text-[11.5px] font-medium text-white/55 tabular-nums shrink-0">
                      共 {customDaysCount} 天
                    </span>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => setActivePicker('period')}
                  className="px-3 py-1 rounded-full bg-white/[0.10] border border-white/[0.14] text-[11.5px] font-semibold text-white/85 hover:bg-white/[0.16] active:scale-95 transition-all shrink-0"
                >
                  切换周期
                </button>
              </div>

              {/* Dual-column native date inputs following iOS Safari overflow/overlap safeguards */}
              <div className="grid grid-cols-2 gap-3">
                <label className="block min-w-0 w-full overflow-hidden">
                  <span className="block text-[12px] font-medium text-white/65">
                    开始日期
                  </span>
                  <input
                    type="date"
                    value={customStartDate}
                    onChange={(e) => {
                      const nextStart = e.target.value;
                      setCustomStartDate(nextStart);
                      if (
                        nextStart &&
                        customEndDate &&
                        nextStart > customEndDate
                      ) {
                        setCustomEndDate(nextStart);
                      }
                    }}
                    className="mt-1.5 flex items-center w-full min-w-0 max-w-full box-border appearance-none h-11 px-3 rounded-2xl bg-white/[0.08] border border-white/[0.14] text-[14px] text-white [color-scheme:dark] focus:outline-none focus:ring-2 focus:ring-white/25"
                    required
                  />
                </label>

                <label className="block min-w-0 w-full overflow-hidden">
                  <span className="block text-[12px] font-medium text-white/65">
                    结束日期
                  </span>
                  <input
                    type="date"
                    value={customEndDate}
                    min={customStartDate || undefined}
                    onChange={(e) => setCustomEndDate(e.target.value)}
                    className="mt-1.5 flex items-center w-full min-w-0 max-w-full box-border appearance-none h-11 px-3 rounded-2xl bg-white/[0.08] border border-white/[0.14] text-[14px] text-white [color-scheme:dark] focus:outline-none focus:ring-2 focus:ring-white/25"
                    required
                  />
                </label>
              </div>

              {!isDateRangeValid && (
                <p className="text-[12px] font-medium text-white/70 text-center">
                  请选择有效的开始与结束日期（结束日期不能早于开始日期）
                </p>
              )}

              <button
                type="button"
                disabled={!isDateRangeValid}
                onClick={() =>
                  setActivePicker(categorySelected ? 'amount' : 'category')
                }
                className={`w-full h-10 rounded-full bg-white/[0.14] border border-white/[0.18] text-[13px] font-semibold text-white transition-all ${
                  isDateRangeValid
                    ? 'hover:bg-white/[0.20] active:scale-[0.98]'
                    : 'opacity-40 cursor-not-allowed'
                }`}
              >
                完成日期选择
              </button>
            </div>
          )}

          {activePicker === 'category' && (
            <div className="rounded-[24px] bg-white/[0.06] border border-white/[0.12] p-3 space-y-2.5">
              {/* Total Budget Option */}
              {(() => {
                const totalOccupied = occupiedKeys.has('__TOTAL__');
                const totalSelected = categorySelected && categoryId === null;
                return (
                  <button
                    type="button"
                    disabled={totalOccupied}
                    onClick={() => handleSelectCategory(null)}
                    className={`w-full px-4 py-3 rounded-[18px] border flex items-center justify-between transition-all ${
                      totalSelected
                        ? 'bg-white text-[var(--theme-ink)] border-white font-bold'
                        : totalOccupied
                          ? 'bg-white/[0.03] border-white/[0.06] text-white/35 cursor-not-allowed'
                          : 'bg-white/[0.08] border-white/[0.12] text-white font-semibold hover:bg-white/[0.12] active:scale-[0.99]'
                    }`}
                  >
                    <div className="flex items-center gap-2.5">
                      <Target className="w-5 h-5 shrink-0" strokeWidth={2} />
                      <span className="text-[14px]">总预算</span>
                    </div>
                    {totalOccupied ? (
                      <span className="text-[11px] font-medium text-white/40">
                        已设
                      </span>
                    ) : totalSelected ? (
                      <Check className="w-4 h-4 shrink-0" strokeWidth={2.5} />
                    ) : null}
                  </button>
                );
              })()}

              {/* Expense Category Grid */}
              <div className="grid grid-cols-4 gap-2 max-h-[220px] overflow-y-auto overscroll-contain no-scrollbar pt-0.5">
                {expenseCategories.map((cat) => {
                  const occupied = occupiedKeys.has(cat.id);
                  const selected = categorySelected && categoryId === cat.id;
                  return (
                    <button
                      key={cat.id}
                      type="button"
                      disabled={occupied}
                      onClick={() => handleSelectCategory(cat.id)}
                      className={`relative rounded-[18px] border px-2 py-2.5 flex flex-col items-center justify-center gap-1.5 transition-all ${
                        selected
                          ? 'bg-white text-[var(--theme-ink)] border-white'
                          : occupied
                            ? 'bg-white/[0.03] border-white/[0.06] text-white/30 cursor-not-allowed'
                            : 'bg-white/[0.06] border-white/[0.10] text-white/90 hover:bg-white/[0.12] active:scale-95'
                      }`}
                    >
                      <CategoryIcon
                        name={cat.icon}
                        className="w-5 h-5 shrink-0"
                        strokeWidth={1.9}
                      />
                      <span className="text-[11px] font-semibold truncate max-w-full leading-tight">
                        {cat.name}
                      </span>
                      {occupied && (
                        <span className="text-[9px] font-medium text-white/40 leading-none">
                          已设
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {activePicker === 'startDay' && showStartDayPill && (
            <div className="rounded-[24px] bg-white/[0.06] border border-white/[0.12] p-3">
              {period === 'weekly' && (
                <div className="grid grid-cols-4 gap-2">
                  {WEEKDAY_NAMES.map((name, idx) => {
                    const dayNum = idx + 1;
                    const selected = startDay === dayNum;
                    return (
                      <button
                        key={name}
                        type="button"
                        onClick={() => {
                          setStartDay(dayNum);
                          setActivePicker('amount');
                        }}
                        className={`h-10 rounded-full text-[13px] transition-all active:scale-95 ${
                          selected
                            ? 'bg-white text-[var(--theme-ink)] font-bold'
                            : 'bg-white/[0.08] border border-white/[0.10] text-white/85 font-semibold'
                        }`}
                      >
                        {name}
                      </button>
                    );
                  })}
                </div>
              )}

              {period === 'monthly' && (
                <div className="grid grid-cols-7 gap-1.5">
                  {Array.from({ length: 28 }, (_, i) => i + 1).map((dayNum) => {
                    const selected = startDay === dayNum;
                    return (
                      <button
                        key={dayNum}
                        type="button"
                        onClick={() => {
                          setStartDay(dayNum);
                          setActivePicker('amount');
                        }}
                        className={`h-9 rounded-full text-[13px] tabular-nums transition-all active:scale-95 ${
                          selected
                            ? 'bg-white text-[var(--theme-ink)] font-bold'
                            : 'bg-white/[0.08] border border-white/[0.10] text-white/85 font-medium'
                        }`}
                      >
                        {dayNum}
                      </button>
                    );
                  })}
                </div>
              )}

              {period === 'yearly' && (
                <div className="grid grid-cols-4 gap-2">
                  {Array.from({ length: 12 }, (_, i) => i + 1).map(
                    (monthNum) => {
                      const selected = startDay === monthNum;
                      return (
                        <button
                          key={monthNum}
                          type="button"
                          onClick={() => {
                            setStartDay(monthNum);
                            setActivePicker('amount');
                          }}
                          className={`h-10 rounded-full text-[13px] tabular-nums transition-all active:scale-95 ${
                            selected
                              ? 'bg-white text-[var(--theme-ink)] font-bold'
                              : 'bg-white/[0.08] border border-white/[0.10] text-white/85 font-semibold'
                          }`}
                        >
                          {monthNum}月
                        </button>
                      );
                    },
                  )}
                </div>
              )}
            </div>
          )}

          {activePicker === 'rollover' && (
            <div className="rounded-[24px] bg-white/[0.06] border border-white/[0.12] p-2.5 space-y-1.5">
              {(
                [
                  {
                    value: false,
                    title: '不结转',
                    desc: '每期重新按设定上限计算，互不影响',
                  },
                  {
                    value: true,
                    title: '自动结转',
                    desc: '上期结余或超支顺延至下期',
                  },
                ] as const
              ).map((opt) => {
                const selected = rollover === opt.value;
                return (
                  <button
                    key={opt.title}
                    type="button"
                    onClick={() => {
                      setRollover(opt.value);
                      setActivePicker('amount');
                    }}
                    className={`w-full px-4 py-3 rounded-[18px] flex items-center justify-between gap-3 text-left transition-colors ${
                      selected
                        ? 'bg-white/[0.14] text-white'
                        : 'text-white/80 hover:bg-white/[0.08]'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="text-[14px] font-bold">{opt.title}</div>
                      <div className="text-[11.5px] text-white/55 mt-0.5">
                        {opt.desc}
                      </div>
                    </div>
                    {selected && (
                      <Check
                        className="w-4 h-4 text-white shrink-0"
                        strokeWidth={2.5}
                      />
                    )}
                  </button>
                );
              })}
            </div>
          )}

          {activePicker === 'amount' && (
            <div
              className="grid grid-cols-3 gap-2 pt-1"
              aria-label="预算金额数字键盘"
            >
              {(['1', '2', '3', '4', '5', '6', '7', '8', '9'] as const).map(
                (digit) => (
                  <button
                    key={digit}
                    type="button"
                    onClick={() =>
                      setAmountStr((prev) => applyAmountKey(prev, digit))
                    }
                    className={digitKeyClass}
                  >
                    {digit}
                  </button>
                ),
              )}
              <button
                type="button"
                aria-label="小数点"
                onClick={() => setAmountStr((prev) => applyAmountKey(prev, '.'))}
                className={`${digitKeyClass} text-[22px] font-bold`}
              >
                .
              </button>
              <button
                type="button"
                onClick={() => setAmountStr((prev) => applyAmountKey(prev, '0'))}
                className={digitKeyClass}
              >
                0
              </button>
              <button
                type="button"
                aria-label="退格"
                onClick={() =>
                  setAmountStr((prev) => applyAmountKey(prev, 'backspace'))
                }
                className="h-[46px] rounded-[16px] bg-white/[0.12] border border-white/[0.10] text-white active:scale-[0.96] active:bg-white/[0.22] transition-transform flex items-center justify-center"
              >
                <Delete className="w-[19px] h-[19px]" strokeWidth={1.9} />
              </button>
            </div>
          )}
        </div>

        {/* Fixed Bottom Pure White Pearl CTA Button */}
        <div className="shrink-0 px-4 pt-3 pb-[calc(env(safe-area-inset-bottom)+18px)]">
          <button
            type="button"
            disabled={!canSubmit}
            onClick={handleSubmit}
            className={`w-full h-12 rounded-full bg-white text-[var(--theme-ink)] text-[15px] font-bold tracking-wide shadow-[0_6px_20px_rgba(0,0,0,0.28)] transition-all ${
              canSubmit
                ? 'active:scale-[0.98]'
                : 'opacity-35 pointer-events-none'
            }`}
          >
            {isEditing ? '保存修改' : '创建预算'}
          </button>
        </div>
      </div>
    </div>
  );
}
