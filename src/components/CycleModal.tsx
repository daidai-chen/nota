import { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import type { BudgetCycle } from '../types/ledger';
import {
  addDays,
  diffDays,
  formatCycleRangeName,
  getTodayDateString,
  roundMoney,
} from '../core/budget';

interface CycleModalProps {
  open: boolean;
  mode: 'create' | 'edit';
  initialCycle?: BudgetCycle | null;
  onClose: () => void;
  onSave: (payload: {
    id?: string;
    name: string;
    startDate: string;
    endDate: string;
    initialBudget: number;
  }) => void;
}

export function CycleModal({
  open,
  mode,
  initialCycle,
  onClose,
  onSave,
}: CycleModalProps) {
  const [startDate, setStartDate] = useState(getTodayDateString());
  const [endDate, setEndDate] = useState(addDays(getTodayDateString(), 29));
  const [budgetStr, setBudgetStr] = useState('1500');
  const [name, setName] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open) return;
    setError('');
    if (mode === 'edit' && initialCycle) {
      setStartDate(initialCycle.startDate);
      setEndDate(initialCycle.endDate);
      setBudgetStr(String(initialCycle.initialBudget));
      setName(initialCycle.name);
    } else {
      const today = getTodayDateString();
      setStartDate(today);
      setEndDate(addDays(today, 29));
      setBudgetStr(
        initialCycle ? String(initialCycle.initialBudget) : '1500',
      );
      setName('');
    }
  }, [open, mode, initialCycle]);

  if (!open) return null;

  const daysCount =
    startDate && endDate && endDate >= startDate
      ? diffDays(startDate, endDate) + 1
      : 0;
  const parsedBudget = parseFloat(budgetStr);
  const previewDaily =
    daysCount > 0 && Number.isFinite(parsedBudget) && parsedBudget >= 0
      ? roundMoney(parsedBudget / daysCount)
      : 0;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!startDate || !endDate) {
      setError('请选择完整的开始与结束日期');
      return;
    }
    if (endDate < startDate) {
      setError('结束日期不能早于开始日期');
      return;
    }
    if (!Number.isFinite(parsedBudget) || parsedBudget < 0) {
      setError('请输入有效的本期预算金额');
      return;
    }
    const finalName = name.trim() || formatCycleRangeName(startDate, endDate);
    onSave({
      id: mode === 'edit' ? initialCycle?.id : undefined,
      name: finalName,
      startDate,
      endDate,
      initialBudget: roundMoney(parsedBudget),
    });
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-[#111315]/35 backdrop-blur-[2px] p-0 sm:p-4"
      onClick={onClose}
    >
      <form
        onSubmit={handleSubmit}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-[440px] bg-[#E8EFF1]/95 backdrop-blur-2xl rounded-t-[32px] sm:rounded-[32px] border border-white/80 shadow-2xl p-5 pb-[calc(env(safe-area-inset-bottom)+20px)] sm:pb-6"
      >
        <div className="flex items-center justify-between mb-4">
          <h3 className="text-[17px] font-semibold text-[#111315]">
            {mode === 'edit' ? '编辑当前周期' : '开启新记账周期'}
          </h3>
          <button
            type="button"
            aria-label="关闭"
            onClick={onClose}
            className="w-8 h-8 rounded-full bg-white/75 flex items-center justify-center text-[#111315]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="space-y-3.5">
          {/* Quick duration presets */}
          <div className="flex items-center gap-2">
            {[
              { label: '30 天', days: 29 },
              { label: '14 天', days: 13 },
              { label: '7 天', days: 6 },
            ].map((preset) => (
              <button
                key={preset.label}
                type="button"
                onClick={() => setEndDate(addDays(startDate, preset.days))}
                className="px-3 py-1 rounded-full bg-white/70 border border-white/60 text-[12px] font-medium text-[#5C6B73] active:bg-[#111315] active:text-white"
              >
                {preset.label}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-2 gap-3">
            <label className="block">
              <span className="text-[12px] font-medium text-[#5C6B73]">
                开始日期
              </span>
              <input
                type="date"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                className="mt-1 w-full h-11 px-3 rounded-2xl bg-white/80 border border-white/70 text-[14px] text-[#111315] focus:outline-none focus:ring-2 focus:ring-[#111315]/20"
                required
              />
            </label>

            <label className="block">
              <span className="text-[12px] font-medium text-[#5C6B73]">
                结束日期
              </span>
              <input
                type="date"
                value={endDate}
                min={startDate}
                onChange={(e) => setEndDate(e.target.value)}
                className="mt-1 w-full h-11 px-3 rounded-2xl bg-white/80 border border-white/70 text-[14px] text-[#111315] focus:outline-none focus:ring-2 focus:ring-[#111315]/20"
                required
              />
            </label>
          </div>

          <label className="block">
            <span className="text-[12px] font-medium text-[#5C6B73]">
              本期初始预算（元）
            </span>
            <input
              type="number"
              inputMode="decimal"
              step="0.01"
              min="0"
              value={budgetStr}
              onChange={(e) => setBudgetStr(e.target.value)}
              placeholder="例如 1500"
              className="mt-1 w-full h-12 px-4 rounded-2xl bg-white/80 border border-white/70 text-[18px] font-semibold text-[#111315] tabular-nums focus:outline-none focus:ring-2 focus:ring-[#111315]/20"
              required
            />
          </label>

          <label className="block">
            <span className="text-[12px] font-medium text-[#5C6B73]">
              周期名称（选填）
            </span>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={
                startDate && endDate
                  ? `默认 ${formatCycleRangeName(startDate, endDate)}`
                  : '如 11.28 - 12.27'
              }
              maxLength={24}
              className="mt-1 w-full h-11 px-3.5 rounded-2xl bg-white/80 border border-white/70 text-[14px] text-[#111315] placeholder:text-[#5C6B73]/60 focus:outline-none focus:ring-2 focus:ring-[#111315]/20"
            />
          </label>

          {daysCount > 0 && (
            <div className="rounded-2xl bg-white/55 px-3.5 py-2.5 flex items-center justify-between text-[13px]">
              <span className="text-[#5C6B73]">共 {daysCount} 天 · 初始日均</span>
              <span className="font-semibold text-[#111315] tabular-nums">
                ¥{previewDaily.toFixed(2)} / 天
              </span>
            </div>
          )}

          {error && (
            <p className="text-[12px] text-[#C85A4A] text-center">{error}</p>
          )}
        </div>

        <button
          type="submit"
          className="mt-5 w-full h-12 rounded-full bg-[#111315] text-white text-[15px] font-semibold shadow-sm active:scale-[0.98] transition-transform"
        >
          {mode === 'edit' ? '保存修改' : '确认开启'}
        </button>
      </form>
    </div>
  );
}
