import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import { Calendar, Delete, Trash2, X } from 'lucide-react';
import type { Category, Transaction, TransactionType } from '../types/ledger';
import {
  formatSmartAmount,
  getTodayDateString,
  parseDateString,
  roundMoney,
} from '../core/budget';
import {
  applyCalcKey,
  evaluateCalcExpression,
  hasCalcOperator,
  type CalcKey,
} from '../core/calculator';
import { CategoryIcon } from '../utils/icons';

interface QuickAddModalProps {
  open: boolean;
  categories: Category[];
  editingTransaction?: Transaction | null;
  onClose: () => void;
  onSave: (payload: {
    id?: string;
    type: TransactionType;
    amount: number;
    categoryId: string;
    note: string;
    date: string;
  }) => void;
  onDelete?: (id: string) => void;
}

const SHEET_SPRING = 'cubic-bezier(0.22, 1, 0.36, 1)';
const SHEET_TRANSITION_MS = 380;
const FALLBACK_SHEET_HEIGHT = 560;
const DISMISS_HEIGHT_RATIO = 0.5;
const UPWARD_DAMPING = 0.18;

function formatCompactMonthDay(dateStr: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return dateStr;
  const { month, day } = parseDateString(dateStr);
  return `${month}月${day}日`;
}

export function QuickAddModal({
  open,
  categories,
  editingTransaction,
  onClose,
  onSave,
  onDelete,
}: QuickAddModalProps) {
  // Mount/unmount animation states for spring enter & exit
  const [rendered, setRendered] = useState(open);
  const [entered, setEntered] = useState(false);

  // Snapshot edit mode while closing so footer doesn't flicker during exit animation
  const [activeEditId, setActiveEditId] = useState<string | null>(null);
  const [type, setType] = useState<TransactionType>('expense');
  const [amountExpr, setAmountExpr] = useState<string>('0');
  const [categoryId, setCategoryId] = useState<string>('');
  const [note, setNote] = useState<string>('');
  const [date, setDate] = useState<string>(getTodayDateString());
  const [errorTip, setErrorTip] = useState<string>('');
  const [shakeCount, setShakeCount] = useState<number>(0);
  const [confirmDelete, setConfirmDelete] = useState<boolean>(false);

  // Continuous bookkeeping toast pill
  const [toastText, setToastText] = useState<string | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  // Vertical drag-to-dismiss state
  const sheetRef = useRef<HTMLDivElement | null>(null);
  const [dragY, setDragY] = useState<number>(0);
  const [isDragging, setIsDragging] = useState<boolean>(false);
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

  const isEditing = activeEditId !== null;

  const filteredCategories = useMemo(
    () => categories.filter((c) => c.type === type),
    [categories, type],
  );

  // Handle mount/enter/exit lifecycle
  useEffect(() => {
    if (open) {
      setRendered(true);
      setDragY(0);
      setIsDragging(false);
      setErrorTip('');
      setConfirmDelete(false);
      setToastText(null);
      if (toastTimerRef.current) {
        window.clearTimeout(toastTimerRef.current);
        toastTimerRef.current = null;
      }

      if (editingTransaction) {
        setActiveEditId(editingTransaction.id);
        setType(editingTransaction.type);
        setAmountExpr(formatSmartAmount(editingTransaction.amount));
        setCategoryId(editingTransaction.categoryId);
        setNote(editingTransaction.note);
        setDate(editingTransaction.date);
      } else {
        setActiveEditId(null);
        setType('expense');
        setAmountExpr('0');
        const firstExpense = categories.find((c) => c.type === 'expense');
        setCategoryId(firstExpense?.id ?? '');
        setNote('');
        setDate(getTodayDateString());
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
  }, [open, editingTransaction, categories]);

  // Keep selected category valid when switching expense/income
  useEffect(() => {
    if (!open) return;
    if (!filteredCategories.some((c) => c.id === categoryId)) {
      setCategoryId(filteredCategories[0]?.id ?? '');
    }
  }, [filteredCategories, categoryId, open]);

  // Cleanup toast timer on unmount
  useEffect(() => {
    return () => {
      if (toastTimerRef.current) {
        window.clearTimeout(toastTimerRef.current);
      }
    };
  }, []);

  const showToast = useCallback((message: string) => {
    setToastText(message);
    if (toastTimerRef.current) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => {
      setToastText(null);
      toastTimerRef.current = null;
    }, 2200);
  }, []);

  const triggerInvalidAmount = useCallback((tip: string) => {
    setErrorTip(tip);
    setShakeCount((c) => c + 1);
  }, []);

  const handleKeyPress = useCallback((key: CalcKey) => {
    setErrorTip('');
    setAmountExpr((prev) => applyCalcKey(prev, key));
  }, []);

  const validateAndSettleAmount = useCallback((): number | null => {
    const settled = evaluateCalcExpression(amountExpr);
    if (settled === null || !Number.isFinite(settled)) {
      triggerInvalidAmount('算式无效，请检查后重试');
      return null;
    }
    const finalNum = roundMoney(settled);
    if (finalNum <= 0) {
      if (hasCalcOperator(amountExpr)) {
        setAmountExpr(
          finalNum === 0 ? '0' : `-${formatSmartAmount(Math.abs(finalNum))}`,
        );
      }
      triggerInvalidAmount('请输入大于 0 的金额');
      return null;
    }
    return finalNum;
  }, [amountExpr, triggerInvalidAmount]);

  const handleSaveEntry = useCallback(
    (keepOpenForNext: boolean) => {
      const amount = validateAndSettleAmount();
      if (amount === null) return;
      if (!categoryId) {
        setErrorTip('请选择一个分类');
        return;
      }

      const finalDate = date || getTodayDateString();
      onSave({
        id: activeEditId ?? undefined,
        type,
        amount,
        categoryId,
        note: note.trim(),
        date: finalDate,
      });

      if (keepOpenForNext && !activeEditId) {
        const catName =
          categories.find((c) => c.id === categoryId)?.name ?? '账单';
        const prefix = type === 'income' ? '+¥' : '¥';
        showToast(`已记一笔 · ${catName} ${prefix}${formatSmartAmount(amount)}`);
        setAmountExpr('0');
        setNote('');
        setErrorTip('');
        return;
      }

      onClose();
    },
    [
      validateAndSettleAmount,
      categoryId,
      date,
      onSave,
      activeEditId,
      type,
      note,
      categories,
      showToast,
      onClose,
    ],
  );

  // Pointer drag handlers for top handle & upper non-scrolling area
  const handleDragPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    const target = e.target as HTMLElement | null;
    // Allow interactive controls inside the upper region to work without drag interference
    if (target && target.closest('button, input, label, a')) {
      return;
    }

    e.currentTarget.setPointerCapture(e.pointerId);
    const sheetHeight = sheetRef.current?.offsetHeight || FALLBACK_SHEET_HEIGHT;
    dragRef.current = {
      pointerId: e.pointerId,
      startY: e.clientY,
      sheetHeight,
      active: true,
    };
    setIsDragging(true);
  };

  const handleDragPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const state = dragRef.current;
    if (!state.active || state.pointerId !== e.pointerId) return;

    const dy = e.clientY - state.startY;
    if (dy >= 0) {
      setDragY(dy);
    } else {
      // Gentle rubber-band upward pull
      setDragY(dy * UPWARD_DAMPING);
    }
  };

  const finishDrag = (
    e: ReactPointerEvent<HTMLDivElement>,
    cancelled: boolean,
  ) => {
    const state = dragRef.current;
    if (!state.active || state.pointerId !== e.pointerId) return;

    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    state.active = false;
    state.pointerId = null;

    const sheetHeight =
      sheetRef.current?.offsetHeight || state.sheetHeight || FALLBACK_SHEET_HEIGHT;
    const dragOffset = e.clientY - state.startY;
    const shouldDismiss = !cancelled && dragOffset > sheetHeight * DISMISS_HEIGHT_RATIO;

    setIsDragging(false);
    if (shouldDismiss) {
      onClose();
    } else {
      setDragY(0);
    }
  };

  if (!rendered) return null;

  const hasOp = hasCalcOperator(amountExpr);
  const amountSizeClass =
    amountExpr.length > 15
      ? 'text-[22px]'
      : amountExpr.length > 10
        ? 'text-[27px]'
        : 'text-[34px]';

  const backdropBaseOpacity = entered ? 1 : 0;
  const dragOpacityFactor =
    dragY > 0 ? Math.max(0, 1 - dragY / dragRef.current.sheetHeight) : 1;
  const backdropOpacity = backdropBaseOpacity * dragOpacityFactor;

  const sheetTransform = entered
    ? `translate3d(0, ${dragY}px, 0)`
    : 'translate3d(0, 100%, 0)';

  const digitKeyClass =
    'h-[46px] rounded-[16px] bg-white/[0.08] border border-white/[0.06] text-[19px] font-semibold text-white tabular-nums active:scale-[0.96] active:bg-white/[0.18] transition-transform flex items-center justify-center';
  const funcKeyClass =
    'h-[46px] rounded-[16px] bg-white/[0.13] border border-white/[0.10] text-white active:scale-[0.96] active:bg-white/[0.22] transition-transform flex items-center justify-center';

  return (
    <div
      className="fixed inset-0 z-[60] flex items-end justify-center"
      onClick={onClose}
    >
      {/* Dimmed Backdrop with drag-synced opacity */}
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

      {/* Bottom Sheet */}
      <div
        ref={sheetRef}
        role="dialog"
        aria-modal="true"
        aria-label={isEditing ? '编辑账单' : '记一笔'}
        onClick={(e) => e.stopPropagation()}
        className="relative w-full max-w-[480px] bg-[#121524]/[0.92] backdrop-blur-2xl rounded-t-[32px] border-t border-white/[0.16] shadow-[0_-16px_48px_rgba(0,0,0,0.45)] text-white px-4 pt-2 pb-[calc(env(safe-area-inset-bottom)+14px)] will-change-transform"
        style={{
          transform: sheetTransform,
          transition: isDragging
            ? 'none'
            : `transform ${SHEET_TRANSITION_MS}ms ${SHEET_SPRING}`,
        }}
      >
        {/* Lightweight Continuous Entry Toast Pill */}
        <div
          aria-live="polite"
          className={`pointer-events-none absolute left-1/2 -translate-x-1/2 -top-11 z-20 transition-all duration-200 ease-out ${
            toastText
              ? 'opacity-100 translate-y-0 scale-100'
              : 'opacity-0 translate-y-2 scale-95'
          }`}
        >
          {toastText && (
            <div className="px-4 py-1.5 rounded-full bg-white/95 text-[var(--theme-ink)] border border-white/40 text-[12px] font-bold shadow-[0_8px_24px_rgba(0,0,0,0.4)] whitespace-nowrap tabular-nums backdrop-blur-xl">
              {toastText}
            </div>
          )}
        </div>

        {/* Draggable Upper Zone: Top Handle + Header Bar + Amount Display */}
        <div
          onPointerDown={handleDragPointerDown}
          onPointerMove={handleDragPointerMove}
          onPointerUp={(e) => finishDrag(e, false)}
          onPointerCancel={(e) => finishDrag(e, true)}
          style={{ touchAction: 'none' }}
          className="cursor-grab active:cursor-grabbing select-none"
        >
          {/* Centered Rounded Drag Handle Bar */}
          <div className="pt-1 pb-2.5 flex justify-center">
            <div
              aria-hidden="true"
              className="w-9 h-1 rounded-full bg-white/25"
            />
          </div>

          {/* Top Bar: Type Toggle + Close */}
          <div className="flex items-center justify-between">
            <div className="w-9" aria-hidden="true" />

            <div className="bg-white/[0.08] p-1 rounded-full border border-white/[0.12] inline-flex items-center">
              <button
                type="button"
                onClick={() => setType('expense')}
                className={`px-5 py-1.5 rounded-full text-[13px] transition-all ${
                  type === 'expense'
                    ? 'bg-white text-[var(--theme-ink)] font-bold shadow-sm'
                    : 'text-white/65 font-medium'
                }`}
              >
                支出
              </button>
              <button
                type="button"
                onClick={() => setType('income')}
                className={`px-5 py-1.5 rounded-full text-[13px] transition-all ${
                  type === 'income'
                    ? 'bg-white text-[var(--theme-ink)] font-bold shadow-sm'
                    : 'text-white/65 font-medium'
                }`}
              >
                收入
              </button>
            </div>

            <button
              type="button"
              aria-label="关闭"
              onClick={onClose}
              className="w-9 h-9 rounded-full bg-white/[0.10] border border-white/[0.12] flex items-center justify-center text-white/85 active:scale-95 transition-transform"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Amount / Expression Display */}
          <div className="mt-2.5 mb-2 px-2 flex items-baseline justify-between gap-2 min-h-[46px]">
            <span className="text-[13px] font-medium text-white/60 shrink-0">
              {type === 'expense' ? '支出金额' : '收入金额'}
            </span>
            <div
              key={shakeCount}
              className={`${amountSizeClass} font-extrabold tracking-tight tabular-nums leading-tight text-right truncate ${
                type === 'income' ? 'text-[#86EFAC]' : 'text-white'
              } ${shakeCount > 0 && errorTip ? 'nota-shake' : ''}`}
            >
              <span className="text-[20px] mr-0.5 font-bold opacity-75">
                {type === 'income' ? '+¥' : '¥'}
              </span>
              {amountExpr}
            </div>
          </div>
        </div>

        {errorTip && (
          <p className="text-center text-[12px] font-medium text-[#FDA4AF] mb-1.5">
            {errorTip}
          </p>
        )}

        {/* 4-column Category Grid */}
        <div className="grid grid-cols-4 gap-2 max-h-[144px] overflow-y-auto no-scrollbar py-1">
          {filteredCategories.map((cat) => {
            const selected = cat.id === categoryId;
            return (
              <button
                key={cat.id}
                type="button"
                onClick={() => setCategoryId(cat.id)}
                className={`flex flex-col items-center justify-center gap-1 py-2 rounded-[16px] border transition-all active:scale-95 ${
                  selected
                    ? 'bg-white text-[var(--theme-ink)] border-white shadow-sm'
                    : 'bg-white/[0.07] text-white/75 border-white/[0.08]'
                }`}
              >
                <CategoryIcon name={cat.icon} className="w-[18px] h-[18px]" />
                <span
                  className={`text-[11px] truncate max-w-[64px] ${
                    selected
                      ? 'text-[var(--theme-ink)] font-bold'
                      : 'text-white/70 font-medium'
                  }`}
                >
                  {cat.name}
                </span>
              </button>
            );
          })}
        </div>

        {/* Minimalist Single-row Note Input */}
        <div className="mt-2">
          <input
            type="text"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="写一句备注（选填）"
            maxLength={40}
            className="w-full h-10 px-3.5 rounded-full bg-white/[0.07] border border-white/10 text-[13px] text-white placeholder:text-white/35 focus:outline-none focus:ring-2 focus:ring-white/25"
          />
        </div>

        {/* 4x4 Calculator Keypad (with Date Picker Key in top-right cell) */}
        <div className="mt-2.5 grid grid-cols-4 gap-2">
          {/* Row 1: 7 8 9 [Date] */}
          {(['7', '8', '9'] as const).map((digit) => (
            <button
              key={digit}
              type="button"
              onClick={() => handleKeyPress(digit)}
              className={digitKeyClass}
            >
              {digit}
            </button>
          ))}
          <label className="relative h-[46px] rounded-[16px] bg-white/[0.13] border border-white/[0.10] text-white active:scale-[0.96] active:bg-white/[0.22] transition-transform flex flex-col items-center justify-center cursor-pointer px-1">
            <Calendar className="w-3.5 h-3.5 text-white/65 mb-0.5" strokeWidth={2} />
            <span className="text-[11px] font-semibold leading-none tabular-nums truncate max-w-full">
              {formatCompactMonthDay(date)}
            </span>
            <input
              type="date"
              value={date}
              onChange={(e) => {
                if (e.target.value) setDate(e.target.value);
              }}
              aria-label="选择日期"
              className="absolute inset-0 opacity-0 w-full h-full cursor-pointer [color-scheme:dark]"
            />
          </label>

          {/* Row 2: 4 5 6 - */}
          {(['4', '5', '6'] as const).map((digit) => (
            <button
              key={digit}
              type="button"
              onClick={() => handleKeyPress(digit)}
              className={digitKeyClass}
            >
              {digit}
            </button>
          ))}
          <button
            type="button"
            aria-label="减"
            onClick={() => handleKeyPress('-')}
            className={`${funcKeyClass} text-[22px] font-medium`}
          >
            −
          </button>

          {/* Row 3: 1 2 3 + */}
          {(['1', '2', '3'] as const).map((digit) => (
            <button
              key={digit}
              type="button"
              onClick={() => handleKeyPress(digit)}
              className={digitKeyClass}
            >
              {digit}
            </button>
          ))}
          <button
            type="button"
            aria-label="加"
            onClick={() => handleKeyPress('+')}
            className={`${funcKeyClass} text-[22px] font-medium`}
          >
            +
          </button>

          {/* Row 4: . 0 ⌫ = */}
          <button
            type="button"
            aria-label="小数点"
            onClick={() => handleKeyPress('.')}
            className={`${digitKeyClass} text-[22px] font-bold`}
          >
            .
          </button>
          <button
            type="button"
            onClick={() => handleKeyPress('0')}
            className={digitKeyClass}
          >
            0
          </button>
          <button
            type="button"
            aria-label="退格"
            onClick={() => handleKeyPress('backspace')}
            className={funcKeyClass}
          >
            <Delete className="w-[19px] h-[19px]" strokeWidth={1.9} />
          </button>
          <button
            type="button"
            aria-label="等于"
            onClick={() => handleKeyPress('=')}
            className={`h-[46px] rounded-[16px] text-[22px] font-medium active:scale-[0.96] transition-all flex items-center justify-center border ${
              hasOp
                ? 'bg-white/[0.24] border-white/25 text-white'
                : 'bg-white/[0.13] border-white/[0.10] text-white'
            }`}
          >
            =
          </button>
        </div>

        {/* Bottom Action Capsules */}
        {isEditing ? (
          <div className="mt-3 flex items-center gap-2.5">
            {onDelete && activeEditId && (
              <button
                type="button"
                aria-label="删除账单"
                onClick={() => {
                  if (confirmDelete) {
                    onDelete(activeEditId);
                    onClose();
                  } else {
                    setConfirmDelete(true);
                  }
                }}
                className={`h-12 rounded-full inline-flex items-center justify-center gap-1.5 text-[15px] transition-all active:scale-[0.98] shrink-0 ${
                  confirmDelete
                    ? 'px-5 bg-[#FDA4AF] text-[#2B0F17] font-bold shadow-sm'
                    : 'px-5 bg-[#FDA4AF]/15 text-[#FDA4AF] font-semibold'
                }`}
              >
                <Trash2 className="w-4 h-4" />
                <span>{confirmDelete ? '确认删除' : '删除'}</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => handleSaveEntry(false)}
              className="flex-1 h-12 rounded-full bg-white text-[var(--theme-ink)] text-[15px] font-bold tracking-wide shadow-[0_6px_20px_rgba(0,0,0,0.28)] active:scale-[0.98] transition-transform"
            >
              保存
            </button>
          </div>
        ) : (
          <div className="mt-3 grid grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={() => handleSaveEntry(true)}
              className="h-12 rounded-full bg-white/[0.12] border border-white/[0.12] text-white text-[15px] font-semibold tracking-wide active:scale-[0.98] active:bg-white/[0.20] transition-transform"
            >
              再记
            </button>
            <button
              type="button"
              onClick={() => handleSaveEntry(false)}
              className="h-12 rounded-full bg-white text-[var(--theme-ink)] text-[15px] font-bold tracking-wide shadow-[0_6px_20px_rgba(0,0,0,0.28)] active:scale-[0.98] transition-transform"
            >
              记一笔
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
