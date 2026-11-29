import { useEffect, useMemo, useState } from 'react';
import { Calendar, Delete, Trash2, X } from 'lucide-react';
import type { Category, Transaction, TransactionType } from '../types/ledger';
import { addDays, getTodayDateString, roundMoney } from '../core/budget';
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

export function QuickAddModal({
  open,
  categories,
  editingTransaction,
  onClose,
  onSave,
  onDelete,
}: QuickAddModalProps) {
  const [type, setType] = useState<TransactionType>('expense');
  const [amountStr, setAmountStr] = useState<string>('0');
  const [categoryId, setCategoryId] = useState<string>('');
  const [note, setNote] = useState<string>('');
  const [date, setDate] = useState<string>(getTodayDateString());
  const [errorTip, setErrorTip] = useState<string>('');
  const [confirmDelete, setConfirmDelete] = useState<boolean>(false);

  const filteredCategories = useMemo(
    () => categories.filter((c) => c.type === type),
    [categories, type],
  );

  useEffect(() => {
    if (!open) return;
    setErrorTip('');
    setConfirmDelete(false);
    if (editingTransaction) {
      setType(editingTransaction.type);
      setAmountStr(String(editingTransaction.amount));
      setCategoryId(editingTransaction.categoryId);
      setNote(editingTransaction.note);
      setDate(editingTransaction.date);
    } else {
      setType('expense');
      setAmountStr('0');
      const firstExpense = categories.find((c) => c.type === 'expense');
      setCategoryId(firstExpense?.id ?? '');
      setNote('');
      setDate(getTodayDateString());
    }
  }, [open, editingTransaction, categories]);

  useEffect(() => {
    if (!open) return;
    if (!filteredCategories.some((c) => c.id === categoryId)) {
      setCategoryId(filteredCategories[0]?.id ?? '');
    }
  }, [filteredCategories, categoryId, open]);

  if (!open) return null;

  const handleKeyPress = (key: string) => {
    setErrorTip('');
    if (key === 'clear') {
      setAmountStr('0');
      return;
    }
    if (key === 'backspace') {
      setAmountStr((prev) => {
        if (prev.length <= 1) return '0';
        return prev.slice(0, -1);
      });
      return;
    }
    if (key === '.') {
      setAmountStr((prev) => {
        if (prev.includes('.')) return prev;
        return `${prev}.`;
      });
      return;
    }

    // Digit 0-9
    setAmountStr((prev) => {
      if (prev === '0') return key;
      const dotIdx = prev.indexOf('.');
      if (dotIdx !== -1) {
        // Already have 2 decimal digits
        if (prev.length - dotIdx - 1 >= 2) return prev;
        return prev + key;
      }
      // Cap integer length at 7 digits (up to 9,999,999.99)
      if (prev.length >= 7) return prev;
      return prev + key;
    });
  };

  const handleSubmit = () => {
    const num = roundMoney(parseFloat(amountStr));
    if (!Number.isFinite(num) || num <= 0) {
      setErrorTip('请输入大于 0 的金额');
      return;
    }
    if (!categoryId) {
      setErrorTip('请选择一个分类');
      return;
    }
    onSave({
      id: editingTransaction?.id,
      type,
      amount: num,
      categoryId,
      note: note.trim(),
      date: date || getTodayDateString(),
    });
    onClose();
  };

  const today = getTodayDateString();
  const yesterday = addDays(today, -1);
  const dateLabel =
    date === today ? '今天' : date === yesterday ? '昨天' : date.slice(5);

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-[#111315]/35 backdrop-blur-[2px]"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={editingTransaction ? '编辑账单' : '记一笔'}
        className="w-full max-w-[480px] bg-[#E8EFF1]/95 backdrop-blur-2xl rounded-t-[32px] border-t border-white/80 shadow-2xl px-4 pt-3.5 pb-[calc(env(safe-area-inset-bottom)+14px)]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top bar: Type toggle + Close / Delete */}
        <div className="flex items-center justify-between">
          <div className="w-9 flex justify-start">
            {editingTransaction && onDelete && (
              <button
                type="button"
                aria-label="删除账单"
                onClick={() => {
                  if (confirmDelete) {
                    onDelete(editingTransaction.id);
                    onClose();
                  } else {
                    setConfirmDelete(true);
                  }
                }}
                className={`h-9 rounded-full flex items-center justify-center transition-all ${
                  confirmDelete
                    ? 'px-3 bg-[#C85A4A] text-white text-xs font-medium'
                    : 'w-9 bg-white/75 text-[#C85A4A]'
                }`}
              >
                {confirmDelete ? '确认删' : <Trash2 className="w-4 h-4" />}
              </button>
            )}
          </div>

          <div className="bg-white/75 p-1 rounded-full border border-white/60 inline-flex items-center">
            <button
              type="button"
              onClick={() => setType('expense')}
              className={`px-5 py-1.5 rounded-full text-[13px] font-medium transition-all ${
                type === 'expense'
                  ? 'bg-[#111315] text-white shadow-sm'
                  : 'text-[#5C6B73]'
              }`}
            >
              支出
            </button>
            <button
              type="button"
              onClick={() => setType('income')}
              className={`px-5 py-1.5 rounded-full text-[13px] font-medium transition-all ${
                type === 'income'
                  ? 'bg-[#111315] text-white shadow-sm'
                  : 'text-[#5C6B73]'
              }`}
            >
              收入
            </button>
          </div>

          <button
            type="button"
            aria-label="关闭"
            onClick={onClose}
            className="w-9 h-9 rounded-full bg-white/75 flex items-center justify-center text-[#111315] active:scale-95"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Amount Display */}
        <div className="mt-3 mb-2.5 px-2 flex items-baseline justify-between">
          <span className="text-[13px] font-medium text-[#5C6B73]">
            {type === 'expense' ? '支出金额' : '收入金额'}
          </span>
          <div
            className={`text-[34px] font-bold tracking-tight tabular-nums ${
              type === 'income' ? 'text-[#1E7E4E]' : 'text-[#111315]'
            }`}
          >
            <span className="text-[22px] mr-0.5">
              {type === 'income' ? '+¥' : '¥'}
            </span>
            {amountStr}
          </div>
        </div>

        {errorTip && (
          <p className="text-center text-[12px] text-[#C85A4A] mb-1.5">
            {errorTip}
          </p>
        )}

        {/* 4-column Category Grid */}
        <div className="grid grid-cols-4 gap-2 max-h-[152px] overflow-y-auto no-scrollbar py-1">
          {filteredCategories.map((cat) => {
            const selected = cat.id === categoryId;
            return (
              <button
                key={cat.id}
                type="button"
                onClick={() => setCategoryId(cat.id)}
                className={`flex flex-col items-center justify-center gap-1 py-2 rounded-2xl border transition-all active:scale-95 ${
                  selected
                    ? 'bg-[#111315] text-white border-[#111315] shadow-sm'
                    : 'bg-white/70 text-[#111315] border-white/60'
                }`}
              >
                <CategoryIcon name={cat.icon} className="w-[18px] h-[18px]" />
                <span
                  className={`text-[11px] truncate max-w-[64px] ${
                    selected ? 'text-white' : 'text-[#5C6B73]'
                  }`}
                >
                  {cat.name}
                </span>
              </button>
            );
          })}
        </div>

        {/* Single-row Note + Date Pill */}
        <div className="mt-2.5 flex items-center gap-2">
          <input
            type="text"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="写一句备注（选填）"
            maxLength={40}
            className="flex-1 min-w-0 h-10 px-3.5 rounded-full bg-white/80 border border-white/70 text-[13px] text-[#111315] placeholder:text-[#5C6B73]/70 focus:outline-none focus:ring-2 focus:ring-[#111315]/20"
          />

          <label className="relative h-10 px-3.5 rounded-full bg-white/80 border border-white/70 inline-flex items-center gap-1.5 text-[13px] font-medium text-[#111315] shrink-0 cursor-pointer active:scale-95">
            <Calendar className="w-3.5 h-3.5 text-[#5C6B73]" />
            <span className="tabular-nums">{dateLabel}</span>
            <input
              type="date"
              value={date}
              onChange={(e) => {
                if (e.target.value) setDate(e.target.value);
              }}
              aria-label="选择日期"
              className="absolute inset-0 opacity-0 w-full h-full cursor-pointer"
            />
          </label>
        </div>

        {/* Built-in Numeric Keypad */}
        <div className="mt-3 grid grid-cols-4 gap-2">
          {['1', '2', '3'].map((digit) => (
            <button
              key={digit}
              type="button"
              onClick={() => handleKeyPress(digit)}
              className="h-12 rounded-2xl bg-white/80 border border-white/70 text-[19px] font-semibold text-[#111315] tabular-nums active:scale-95 active:bg-white transition-transform"
            >
              {digit}
            </button>
          ))}
          <button
            type="button"
            aria-label="退格"
            onClick={() => handleKeyPress('backspace')}
            className="h-12 rounded-2xl bg-white/60 border border-white/60 flex items-center justify-center text-[#111315] active:scale-95"
          >
            <Delete className="w-5 h-5" />
          </button>

          {['4', '5', '6'].map((digit) => (
            <button
              key={digit}
              type="button"
              onClick={() => handleKeyPress(digit)}
              className="h-12 rounded-2xl bg-white/80 border border-white/70 text-[19px] font-semibold text-[#111315] tabular-nums active:scale-95 active:bg-white transition-transform"
            >
              {digit}
            </button>
          ))}
          <button
            type="button"
            onClick={() => handleKeyPress('clear')}
            className="h-12 rounded-2xl bg-white/60 border border-white/60 text-[13px] font-medium text-[#5C6B73] active:scale-95"
          >
            清空
          </button>

          {['7', '8', '9'].map((digit) => (
            <button
              key={digit}
              type="button"
              onClick={() => handleKeyPress(digit)}
              className="h-12 rounded-2xl bg-white/80 border border-white/70 text-[19px] font-semibold text-[#111315] tabular-nums active:scale-95 active:bg-white transition-transform"
            >
              {digit}
            </button>
          ))}
          <button
            type="button"
            onClick={() => handleKeyPress('.')}
            className="h-12 rounded-2xl bg-white/60 border border-white/60 text-[22px] font-bold text-[#111315] active:scale-95"
          >
            .
          </button>

          <button
            type="button"
            onClick={() => handleKeyPress('0')}
            className="col-span-2 h-12 rounded-2xl bg-white/80 border border-white/70 text-[19px] font-semibold text-[#111315] tabular-nums active:scale-95 active:bg-white transition-transform"
          >
            0
          </button>
          <button
            type="button"
            onClick={handleSubmit}
            className="col-span-2 h-12 rounded-full bg-[#111315] text-white text-[15px] font-semibold tracking-wide shadow-sm active:scale-[0.98] transition-transform"
          >
            完成
          </button>
        </div>
      </div>
    </div>
  );
}
