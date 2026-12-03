import {
  useEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import {
  ChevronDown,
  ChevronRight,
  Download,
  FileSpreadsheet,
  Pencil,
  Plus,
  ShoppingBag,
  Upload,
  Wallet,
} from 'lucide-react';
import type {
  AppMode,
  BudgetCycle,
  Category,
  LedgerBackupData,
  TransactionType,
} from '../types/ledger';
import {
  diffDays,
  formatAmount,
  formatCycleRangeName,
  getTodayDateString,
} from '../core/budget';
import { validateBackupData } from '../services/storage';

interface SettingsPageProps {
  mode: AppMode | null;
  cycles: BudgetCycle[];
  activeCycle: BudgetCycle | null;
  categories: Category[];
  lastBackupAt?: string;
  onChangeMode: (mode: AppMode) => void;
  onEditCurrentCycle: () => void;
  onStartNewCycle: () => void;
  onSwitchActiveCycle: (cycleId: string) => void;
  onOpenCategoryManager: (type: TransactionType) => void;
  onExportBackup: () => Promise<LedgerBackupData>;
  onExportCsv: () => Promise<{ csv: string; count: number }>;
  onConfirmImportBackup: (data: LedgerBackupData) => Promise<void>;
}

const MODE_OPTIONS: { id: AppMode; label: string }[] = [
  { id: 'budget', label: '预算模式' },
  { id: 'simple', label: '纯记账' },
];

const TRACK_PADDING = 4;
const TRACK_BORDER = 1;
const DRAG_THRESHOLD_PX = 4;
const HOLD_MORPH_MS = 140;
const EDGE_RUBBER_DAMPING = 0.22;
const SPRING_CURVE = 'cubic-bezier(0.34, 1.4, 0.64, 1)';

function clampModeIndex(idx: number): number {
  return Math.max(0, Math.min(MODE_OPTIONS.length - 1, idx));
}

interface ModeLiquidSwitchProps {
  mode: AppMode | null;
  onChange: (mode: AppMode) => void;
}

function ModeLiquidSwitch({ mode, onChange }: ModeLiquidSwitchProps) {
  const activeIndex = MODE_OPTIONS.findIndex((item) => item.id === mode);
  const trackRef = useRef<HTMLDivElement | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [dragOffsetPx, setDragOffsetPx] = useState<number | null>(null);

  const gestureRef = useRef<{
    pointerId: number | null;
    startX: number;
    rectLeft: number;
    slotWidth: number;
    grabOffset: number;
    didDrag: boolean;
    holdTimer: number | null;
    suppressNextClick: boolean;
  }>({
    pointerId: null,
    startX: 0,
    rectLeft: 0,
    slotWidth: 160,
    grabOffset: 80,
    didDrag: false,
    holdTimer: null,
    suppressNextClick: false,
  });

  useEffect(() => {
    return () => {
      if (gestureRef.current.holdTimer !== null) {
        window.clearTimeout(gestureRef.current.holdTimer);
      }
    };
  }, []);

  const clearHoldTimer = () => {
    if (gestureRef.current.holdTimer !== null) {
      window.clearTimeout(gestureRef.current.holdTimer);
      gestureRef.current.holdTimer = null;
    }
  };

  const computeDampedOffset = (clientX: number) => {
    const g = gestureRef.current;
    const maxOffset = g.slotWidth * (MODE_OPTIONS.length - 1);
    const raw = clientX - g.rectLeft - TRACK_PADDING - g.grabOffset;
    if (raw < 0) {
      return raw * EDGE_RUBBER_DAMPING;
    }
    if (raw > maxOffset) {
      return maxOffset + (raw - maxOffset) * EDGE_RUBBER_DAMPING;
    }
    return raw;
  };

  const handlePointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    const el = trackRef.current;
    if (!el) return;

    const rect = el.getBoundingClientRect();
    const borderLeft = el.clientLeft || TRACK_BORDER;
    const innerWidth = el.clientWidth || rect.width - TRACK_BORDER * 2;
    const slotWidth = Math.max(
      1,
      (innerWidth - TRACK_PADDING * 2) / MODE_OPTIONS.length,
    );
    const localX = e.clientX - (rect.left + borderLeft) - TRACK_PADDING;
    const downIndex = clampModeIndex(Math.floor(localX / slotWidth));
    const startedOnActive = activeIndex >= 0 && downIndex === activeIndex;
    const activeStartX = Math.max(0, activeIndex) * slotWidth;
    const grabOffset = startedOnActive
      ? Math.max(
          slotWidth * 0.25,
          Math.min(slotWidth * 0.75, localX - activeStartX),
        )
      : slotWidth / 2;

    el.setPointerCapture(e.pointerId);
    clearHoldTimer();

    gestureRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      rectLeft: rect.left + borderLeft,
      slotWidth,
      grabOffset,
      didDrag: false,
      holdTimer: window.setTimeout(() => {
        if (gestureRef.current.pointerId !== e.pointerId) return;
        gestureRef.current.didDrag = true;
        const offset = computeDampedOffset(gestureRef.current.startX);
        setIsDragging(true);
        setDragOffsetPx(offset);
      }, HOLD_MORPH_MS),
      suppressNextClick: false,
    };
  };

  const handlePointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const g = gestureRef.current;
    if (g.pointerId !== e.pointerId) return;

    if (!g.didDrag && Math.abs(e.clientX - g.startX) >= DRAG_THRESHOLD_PX) {
      clearHoldTimer();
      g.didDrag = true;
      setIsDragging(true);
    }

    if (g.didDrag) {
      const offset = computeDampedOffset(e.clientX);
      setDragOffsetPx(offset);
    }
  };

  const finishGesture = (
    e: ReactPointerEvent<HTMLDivElement>,
    cancelled: boolean,
  ) => {
    const g = gestureRef.current;
    if (g.pointerId !== e.pointerId) return;

    clearHoldTimer();
    const el = trackRef.current;
    if (el && el.hasPointerCapture(e.pointerId)) {
      el.releasePointerCapture(e.pointerId);
    }

    let targetIndex = activeIndex;
    if (!cancelled) {
      if (g.didDrag) {
        const finalOffset = computeDampedOffset(e.clientX);
        targetIndex = clampModeIndex(Math.round(finalOffset / g.slotWidth));
      } else {
        const localX = e.clientX - g.rectLeft - TRACK_PADDING;
        targetIndex = clampModeIndex(Math.floor(localX / g.slotWidth));
      }
      g.suppressNextClick = true;
      window.setTimeout(() => {
        gestureRef.current.suppressNextClick = false;
      }, 80);
    }

    g.pointerId = null;
    g.didDrag = false;
    setIsDragging(false);
    setDragOffsetPx(null);

    if (!cancelled) {
      const nextMode = MODE_OPTIONS[targetIndex]?.id;
      if (nextMode && nextMode !== mode) {
        onChange(nextMode);
      }
    }
  };

  const showThumb = isDragging || activeIndex >= 0;

  const thumbTransform =
    isDragging && dragOffsetPx !== null
      ? `translate3d(${dragOffsetPx}px, 0, 0)`
      : `translate3d(${Math.max(0, activeIndex) * 100}%, 0, 0)`;

  return (
    <div
      ref={trackRef}
      role="tablist"
      aria-label="记账模式切换"
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={(e) => finishGesture(e, false)}
      onPointerCancel={(e) => finishGesture(e, true)}
      style={{ touchAction: 'none' }}
      className="relative w-full h-[46px] rounded-full p-[4px] bg-white/[0.14] backdrop-blur-2xl backdrop-saturate-150 border border-white/[0.22] shadow-[0_12px_32px_rgba(0,0,0,0.35),inset_0_1px_0_rgba(255,255,255,0.22)] grid grid-cols-2 select-none"
    >
      {/* Luminous translucent frosted-glass sliding droplet (concentric capsule, no overflow-hidden) */}
      {showThumb && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute top-[4px] bottom-[4px] left-[4px] w-[calc((100%-8px)/2)] will-change-transform"
          style={{
            transform: thumbTransform,
            transition: isDragging
              ? 'none'
              : `transform 380ms ${SPRING_CURVE}`,
          }}
        >
          <div
            className="w-full h-full rounded-full bg-white/[0.34] backdrop-blur-md border border-white/45 shadow-[0_0_12px_rgba(255,255,255,0.22),0_4px_12px_rgba(0,0,0,0.14),inset_0_1px_1px_rgba(255,255,255,0.65)] transition-transform duration-200"
            style={{
              transform: isDragging ? 'scale(1.06)' : 'scale(1)',
              transitionTimingFunction: SPRING_CURVE,
            }}
          />
        </div>
      )}

      {MODE_OPTIONS.map((opt) => {
        const isActive = mode === opt.id;

        return (
          <button
            key={opt.id}
            type="button"
            role="tab"
            aria-selected={isActive}
            onClick={() => {
              if (gestureRef.current.suppressNextClick) return;
              onChange(opt.id);
            }}
            className="relative z-10 h-full rounded-full flex items-center justify-center text-[13px] text-white font-semibold focus:outline-none touch-none"
          >
            {opt.label}
          </button>
        );
      })}
    </div>
  );
}

export function SettingsPage({
  mode,
  cycles,
  activeCycle,
  categories,
  lastBackupAt,
  onChangeMode,
  onEditCurrentCycle,
  onStartNewCycle,
  onSwitchActiveCycle,
  onOpenCategoryManager,
  onExportBackup,
  onExportCsv,
  onConfirmImportBackup,
}: SettingsPageProps) {
  const [isCycleExpanded, setIsCycleExpanded] = useState(false);
  const [isBackupExpanded, setIsBackupExpanded] = useState(false);
  const [pendingBackup, setPendingBackup] = useState<LedgerBackupData | null>(
    null,
  );
  const [feedback, setFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const expenseCategoryCount = categories.filter(
    (c) => c.type === 'expense',
  ).length;
  const incomeCategoryCount = categories.filter(
    (c) => c.type === 'income',
  ).length;

  const handleExport = async () => {
    try {
      const data = await onExportBackup();
      const blob = new Blob([JSON.stringify(data, null, 2)], {
        type: 'application/json',
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `ledger-backup-${getTodayDateString()}.json`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      setFeedback({ type: 'success', text: '已导出 JSON 备份文件' });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : '导出失败',
      });
    }
  };

  const handleExportCsv = async () => {
    try {
      const { csv, count } = await onExportCsv();
      const blob = new Blob([csv], {
        type: 'text/csv;charset=utf-8;',
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `nota-transactions-${getTodayDateString()}.csv`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      setFeedback({
        type: 'success',
        text: `已导出全部 ${count} 笔账单（CSV）`,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : '导出 CSV 失败',
      });
    }
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setFeedback(null);

    try {
      const text = await file.text();
      const parsed: unknown = JSON.parse(text);
      const result = validateBackupData(parsed);
      if (!result.ok) {
        setFeedback({ type: 'error', text: result.error });
        setPendingBackup(null);
        return;
      }
      setPendingBackup(result.data);
    } catch {
      setFeedback({ type: 'error', text: '无法解析文件，请确认是有效的 JSON 备份' });
      setPendingBackup(null);
    }
  };

  const handleApplyImport = async () => {
    if (!pendingBackup) return;
    try {
      await onConfirmImportBackup(pendingBackup);
      setPendingBackup(null);
      setFeedback({ type: 'success', text: '备份已恢复，所有数据已同步更新' });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : '恢复失败',
      });
    }
  };

  return (
    <main className="min-h-screen max-w-[480px] mx-auto px-4 pt-[calc(env(safe-area-inset-top)+28px)] pb-[calc(env(safe-area-inset-bottom)+96px)] space-y-4">
      {/* App Mode Switcher (Minimalist dark glass card + Liquid Spring Capsule) */}
      <section className="rounded-[28px] bg-white/[0.045] backdrop-blur-xl border border-white/[0.09] shadow-[inset_0_1px_0_rgba(255,255,255,0.08)] p-5 space-y-3.5">
        <h2 className="text-[15px] font-bold text-white">记账模式</h2>
        <ModeLiquidSwitch mode={mode} onChange={onChangeMode} />
      </section>

      {/* Cycle & Budget Management (shown in budget mode, collapsed by default) */}
      {mode === 'budget' && (
        <section className="rounded-[28px] bg-white/[0.045] backdrop-blur-xl border border-white/[0.09] shadow-[inset_0_1px_0_rgba(255,255,255,0.08)] p-5">
          <button
            type="button"
            aria-expanded={isCycleExpanded}
            onClick={() => setIsCycleExpanded((prev) => !prev)}
            className="w-full flex items-center justify-between gap-3 text-left active:opacity-80 transition-opacity"
          >
            <div className="min-w-0">
              <h2 className="text-[15px] font-bold text-white">
                周期与预算管理
              </h2>
              <p className="text-[12px] text-white/55 mt-0.5 tabular-nums truncate">
                {activeCycle
                  ? formatCycleRangeName(
                      activeCycle.startDate,
                      activeCycle.endDate,
                    )
                  : '暂未开启周期'}
              </p>
            </div>
            <ChevronDown
              className={`w-4 h-4 text-white/45 shrink-0 transition-transform duration-300 ${
                isCycleExpanded ? 'rotate-180' : ''
              }`}
            />
          </button>

          <div
            aria-hidden={!isCycleExpanded}
            className={`grid transition-[grid-template-rows,opacity] duration-300 ease-out ${
              isCycleExpanded
                ? 'grid-rows-[1fr] opacity-100'
                : 'grid-rows-[0fr] opacity-0 pointer-events-none'
            }`}
          >
            <div className="overflow-hidden">
              <div className="pt-4 space-y-3.5">
                <div className="flex items-center justify-between px-1">
                  <span className="text-[12px] font-medium text-white/55">
                    {activeCycle ? '当前周期' : '周期状态'}
                  </span>
                  <button
                    type="button"
                    onClick={onStartNewCycle}
                    className="inline-flex items-center gap-1 px-3.5 py-1.5 rounded-full bg-white text-[var(--theme-ink)] text-[12px] font-bold shadow-sm active:scale-95 transition-transform"
                  >
                    <Plus className="w-3.5 h-3.5" strokeWidth={2.5} />
                    <span>开启新周期</span>
                  </button>
                </div>

                {activeCycle ? (
                  <div className="rounded-[24px] bg-white/[0.085] border border-white/[0.14] shadow-[inset_0_1px_0_rgba(255,255,255,0.12)] px-4 py-3.5 space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[14px] font-bold text-white truncate">
                        {activeCycle.name ||
                          formatCycleRangeName(
                            activeCycle.startDate,
                            activeCycle.endDate,
                          )}
                      </span>
                      <button
                        type="button"
                        onClick={onEditCurrentCycle}
                        className="inline-flex items-center gap-1 px-3 py-1 rounded-full bg-white/[0.12] border border-white/[0.16] text-[12px] font-semibold text-white hover:bg-white/[0.18] active:scale-95 transition-all shrink-0"
                      >
                        <Pencil className="w-3 h-3" />
                        <span>修改</span>
                      </button>
                    </div>
                    <div className="text-[12px] text-white/55 tabular-nums">
                      {activeCycle.startDate} ~ {activeCycle.endDate}（共{' '}
                      {diffDays(activeCycle.startDate, activeCycle.endDate) + 1}{' '}
                      天）
                    </div>
                    <div className="text-[13px] font-semibold text-white/90 tabular-nums">
                      初始预算：¥{formatAmount(activeCycle.initialBudget)}
                    </div>
                  </div>
                ) : (
                  <div className="rounded-[24px] bg-white/[0.085] border border-white/[0.14] shadow-[inset_0_1px_0_rgba(255,255,255,0.12)] p-4 text-center space-y-2.5">
                    <p className="text-[13px] text-white/60">
                      尚未创建预算周期，开启周期后即可追踪日均可花与昨日省钱。
                    </p>
                    <button
                      type="button"
                      onClick={onStartNewCycle}
                      className="inline-flex items-center justify-center gap-1 px-4 h-9 rounded-full bg-white text-[var(--theme-ink)] text-[12px] font-bold shadow-sm active:scale-95 transition-transform"
                    >
                      <Plus className="w-3.5 h-3.5" strokeWidth={2.5} />
                      <span>立即创建周期</span>
                    </button>
                  </div>
                )}

                {cycles.length > 1 && (
                  <div className="space-y-2 pt-1">
                    <div className="text-[12px] font-medium text-white/55 px-1">
                      全部周期（点击切换当前激活周期）
                    </div>
                    <div className="space-y-2 max-h-[156px] overflow-y-auto no-scrollbar">
                      {cycles.map((c) => {
                        const isActive = c.id === activeCycle?.id;
                        return (
                          <button
                            key={c.id}
                            type="button"
                            onClick={() => onSwitchActiveCycle(c.id)}
                            className={`w-full text-left px-4 py-2.5 rounded-full flex items-center justify-between gap-2 text-[12px] transition-colors ${
                              isActive
                                ? 'bg-white text-[var(--theme-ink)] font-bold shadow-sm'
                                : 'bg-white/[0.085] border border-white/[0.14] shadow-[inset_0_1px_0_rgba(255,255,255,0.12)] text-white/85 hover:bg-white/[0.11] active:bg-white/[0.13]'
                            }`}
                          >
                            <span className="truncate">
                              {c.name ||
                                formatCycleRangeName(c.startDate, c.endDate)}
                            </span>
                            <span
                              className={`tabular-nums shrink-0 ${
                                isActive
                                  ? 'text-[var(--theme-ink)]/75'
                                  : 'text-white/55'
                              }`}
                            >
                              ¥{formatAmount(c.initialBudget)}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>
        </section>
      )}

      {/* Category Management (Minimalist 2-capsule entry into CategoryManageDrawer) */}
      <section className="rounded-[28px] bg-white/[0.045] backdrop-blur-xl border border-white/[0.09] shadow-[inset_0_1px_0_rgba(255,255,255,0.08)] p-5 space-y-3.5">
        <h2 className="text-[15px] font-bold text-white">分类管理</h2>

        <div className="space-y-2">
          <button
            type="button"
            onClick={() => onOpenCategoryManager('expense')}
            className="w-full flex items-center justify-between gap-3 rounded-full bg-white/[0.085] border border-white/[0.14] shadow-[inset_0_1px_0_rgba(255,255,255,0.12)] px-4 py-3.5 hover:bg-white/[0.11] active:bg-white/[0.14] active:scale-[0.99] transition-all"
          >
            <div className="flex items-center gap-3 min-w-0">
              <ShoppingBag
                className="w-5 h-5 text-white/90 shrink-0"
                strokeWidth={2}
              />
              <span className="text-[14px] font-semibold text-white truncate">
                支出分类
              </span>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <span className="text-[12px] text-white/55 tabular-nums">
                共 {expenseCategoryCount} 项
              </span>
              <ChevronRight className="w-4 h-4 text-white/40" />
            </div>
          </button>

          <button
            type="button"
            onClick={() => onOpenCategoryManager('income')}
            className="w-full flex items-center justify-between gap-3 rounded-full bg-white/[0.085] border border-white/[0.14] shadow-[inset_0_1px_0_rgba(255,255,255,0.12)] px-4 py-3.5 hover:bg-white/[0.11] active:bg-white/[0.14] active:scale-[0.99] transition-all"
          >
            <div className="flex items-center gap-3 min-w-0">
              <Wallet
                className="w-5 h-5 text-white/90 shrink-0"
                strokeWidth={2}
              />
              <span className="text-[14px] font-semibold text-white truncate">
                收入分类
              </span>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <span className="text-[12px] text-white/55 tabular-nums">
                共 {incomeCategoryCount} 项
              </span>
              <ChevronRight className="w-4 h-4 text-white/40" />
            </div>
          </button>
        </div>
      </section>

      {/* JSON Backup & Restore (collapsed by default) */}
      <section className="rounded-[28px] bg-white/[0.045] backdrop-blur-xl border border-white/[0.09] shadow-[inset_0_1px_0_rgba(255,255,255,0.08)] p-5">
        <button
          type="button"
          aria-expanded={isBackupExpanded}
          onClick={() => setIsBackupExpanded((prev) => !prev)}
          className="w-full flex items-center justify-between gap-3 text-left active:opacity-80 transition-opacity"
        >
          <div className="min-w-0">
            <h2 className="text-[15px] font-bold text-white">数据备份与恢复</h2>
            <p className="text-[12px] text-white/55 mt-0.5 tabular-nums truncate">
              {lastBackupAt
                ? `上次备份：${new Date(lastBackupAt).toLocaleString('zh-CN', {
                    hour12: false,
                  })}`
                : '尚未备份'}
            </p>
          </div>
          <ChevronDown
            className={`w-4 h-4 text-white/45 shrink-0 transition-transform duration-300 ${
              isBackupExpanded ? 'rotate-180' : ''
            }`}
          />
        </button>

        <div
          aria-hidden={!isBackupExpanded}
          className={`grid transition-[grid-template-rows,opacity] duration-300 ease-out ${
            isBackupExpanded
              ? 'grid-rows-[1fr] opacity-100'
              : 'grid-rows-[0fr] opacity-0 pointer-events-none'
          }`}
        >
          <div className="overflow-hidden">
            <div className="pt-4 space-y-3.5">
              <div className="space-y-2.5">
                <div className="grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={handleExport}
                    className="h-11 rounded-full bg-white text-[var(--theme-ink)] text-[13px] font-bold shadow-[0_6px_18px_rgba(0,0,0,0.22)] inline-flex items-center justify-center gap-1.5 active:scale-95 transition-transform"
                  >
                    <Download className="w-4 h-4" />
                    <span>导出 JSON</span>
                  </button>

                  <button
                    type="button"
                    onClick={handleExportCsv}
                    className="h-11 rounded-full bg-white/[0.085] border border-white/[0.14] shadow-[inset_0_1px_0_rgba(255,255,255,0.12)] text-white text-[13px] font-semibold inline-flex items-center justify-center gap-1.5 hover:bg-white/[0.12] active:bg-white/[0.15] active:scale-95 transition-all"
                  >
                    <FileSpreadsheet className="w-4 h-4" />
                    <span>导出 CSV</span>
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="w-full h-11 rounded-full bg-white/[0.085] border border-white/[0.14] shadow-[inset_0_1px_0_rgba(255,255,255,0.12)] text-white/90 text-[13px] font-semibold inline-flex items-center justify-center gap-1.5 hover:bg-white/[0.12] active:bg-white/[0.15] active:scale-95 transition-all"
                >
                  <Upload className="w-4 h-4" />
                  <span>导入 JSON 恢复</span>
                </button>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="application/json,.json"
                  onChange={handleFileChange}
                  className="hidden"
                />
              </div>

              {/* Import preview & secondary confirmation */}
              {pendingBackup && (
                <div className="rounded-[24px] bg-white/[0.085] border border-white/[0.16] shadow-[inset_0_1px_0_rgba(255,255,255,0.12)] p-4 space-y-2.5">
                  <div className="text-[13px] font-bold text-white">
                    确认覆盖恢复以下备份？
                  </div>
                  <div className="text-[12px] text-white/65 space-y-1 tabular-nums">
                    <div>周期数量：{pendingBackup.cycles.length} 个</div>
                    <div>账单数量：{pendingBackup.transactions.length} 笔</div>
                    <div>分类数量：{pendingBackup.categories.length} 个</div>
                    <div>
                      导出时间：
                      {new Date(pendingBackup.exportedAt).toLocaleString(
                        'zh-CN',
                        {
                          hour12: false,
                        },
                      )}
                    </div>
                  </div>
                  <div className="flex items-center gap-2 pt-1">
                    <button
                      type="button"
                      onClick={handleApplyImport}
                      className="flex-1 h-9 rounded-full bg-white text-[var(--theme-ink)] text-[12px] font-bold shadow-sm active:scale-[0.98] transition-transform"
                    >
                      确认覆盖恢复
                    </button>
                    <button
                      type="button"
                      onClick={() => setPendingBackup(null)}
                      className="px-4 h-9 rounded-full bg-white/[0.10] border border-white/[0.14] text-white/80 text-[12px] font-medium hover:bg-white/[0.15] transition-colors"
                    >
                      取消
                    </button>
                  </div>
                </div>
              )}

              {feedback && (
                <p
                  className={`text-[12px] font-semibold text-center ${
                    feedback.type === 'success'
                      ? 'text-white/90'
                      : 'text-white/70'
                  }`}
                >
                  {feedback.text}
                </p>
              )}
            </div>
          </div>
        </div>
      </section>
    </main>
  );
}
