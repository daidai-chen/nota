import { useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import {
  ChevronRight,
  Contrast,
  Download,
  FileSpreadsheet,
  Info,
  LayoutGrid,
  Upload,
  type LucideIcon,
} from 'lucide-react';
import type {
  Category,
  LedgerBackupData,
  TransactionType,
} from '../types/ledger';
import { getTodayDateString } from '../core/budget';
import type { ThemeMode } from '../core/theme';
import { validateBackupData } from '../services/storage';
import { SquircleSurface } from '../components/SquircleSurface';
import {
  ThemeSettingsView,
  getThemeModeLabel,
} from '../components/ThemeSettingsView';

const APP_VERSION = 'v5.6.5';
const FEEDBACK_DURATION_MS = 2800;

interface SettingsPageProps {
  themeMode: ThemeMode;
  onChangeThemeMode: (mode: ThemeMode) => void;
  categories: Category[];
  lastBackupAt?: string;
  onOpenCategoryManager: (type: TransactionType) => void;
  onExportBackup: () => Promise<LedgerBackupData>;
  onExportCsv: () => Promise<{ csv: string; count: number }>;
  onConfirmImportBackup: (data: LedgerBackupData) => Promise<void>;
}

interface SettingsRowProps {
  icon: LucideIcon;
  iconBgClass: string;
  label: string;
  value?: string;
  valueClassName?: string;
  onClick?: () => void;
  ariaLabel?: string;
  showDivider?: boolean;
}

function SettingsRow({
  icon: Icon,
  iconBgClass,
  label,
  value,
  valueClassName = 'text-[14.5px] font-normal text-[var(--text-secondary)]',
  onClick,
  ariaLabel,
  showDivider = false,
}: SettingsRowProps) {
  const interactive = typeof onClick === 'function';

  const innerContent = (
    <>
      <div className="flex items-center gap-3.5 min-w-0">
        <span
          aria-hidden="true"
          className={`settings-icon-squircle w-[30px] h-[30px] rounded-[8px] shrink-0 flex items-center justify-center ${iconBgClass}`}
        >
          <Icon className="w-[16px] h-[16px] text-white" strokeWidth={2} />
        </span>
        <span className="text-[15.5px] font-normal text-[var(--text-primary)] leading-snug truncate">
          {label}
        </span>
      </div>

      <div className="flex items-center gap-1.5 shrink-0">
        {value !== undefined && <span className={valueClassName}>{value}</span>}
        {interactive && (
          <ChevronRight
            className="w-4 h-4 text-[var(--text-tertiary)] shrink-0"
            strokeWidth={2}
            aria-hidden="true"
          />
        )}
      </div>
    </>
  );

  return (
    <div>
      {showDivider && (
        <div
          aria-hidden="true"
          className="settings-inset-divider ml-[58px] h-[0.5px] bg-black/[0.08] dark:bg-white/[0.08]"
        />
      )}
      {interactive ? (
        <button
          type="button"
          onClick={onClick}
          aria-label={ariaLabel}
          className="w-full min-h-[54px] px-4 py-2.5 flex items-center justify-between gap-3 text-left transition-colors duration-150 active:bg-black/[0.04] dark:active:bg-white/[0.06] focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-black/25 dark:focus-visible:ring-white/35"
        >
          {innerContent}
        </button>
      ) : (
        <div className="w-full min-h-[54px] px-4 py-2.5 flex items-center justify-between gap-3">
          {innerContent}
        </div>
      )}
    </div>
  );
}

export function SettingsPage({
  themeMode,
  onChangeThemeMode,
  categories,
  lastBackupAt,
  onOpenCategoryManager,
  onExportBackup,
  onExportCsv,
  onConfirmImportBackup,
}: SettingsPageProps) {
  const prefersReducedMotion = useReducedMotion();
  const [subView, setSubView] = useState<'root' | 'appearance'>('root');
  const [pendingBackup, setPendingBackup] = useState<LedgerBackupData | null>(
    null,
  );
  const [feedback, setFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const feedbackTimerRef = useRef<number | null>(null);

  const expenseCategoryCount = categories.filter(
    (c) => c.type === 'expense',
  ).length;
  const incomeCategoryCount = categories.filter(
    (c) => c.type === 'income',
  ).length;

  const clearFeedback = useCallback(() => {
    if (feedbackTimerRef.current !== null) {
      window.clearTimeout(feedbackTimerRef.current);
      feedbackTimerRef.current = null;
    }
    setFeedback(null);
  }, []);

  const showFeedback = useCallback(
    (next: { type: 'success' | 'error'; text: string }) => {
      if (feedbackTimerRef.current !== null) {
        window.clearTimeout(feedbackTimerRef.current);
      }
      setFeedback(next);
      feedbackTimerRef.current = window.setTimeout(() => {
        feedbackTimerRef.current = null;
        setFeedback(null);
      }, FEEDBACK_DURATION_MS);
    },
    [],
  );

  useEffect(() => {
    return () => {
      if (feedbackTimerRef.current !== null) {
        window.clearTimeout(feedbackTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (!pendingBackup) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setPendingBackup(null);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [pendingBackup]);

  const handleEnterAppearance = useCallback(() => {
    setSubView('appearance');
    window.scrollTo({ top: 0, behavior: 'instant' });
  }, []);

  const handleBackToRoot = useCallback(() => {
    setSubView('root');
    window.scrollTo({ top: 0, behavior: 'instant' });
  }, []);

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
      showFeedback({ type: 'success', text: '已导出 JSON 备份文件' });
    } catch (err) {
      showFeedback({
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
      showFeedback({
        type: 'success',
        text: `已导出全部 ${count} 笔账单（CSV）`,
      });
    } catch (err) {
      showFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : '导出 CSV 失败',
      });
    }
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    clearFeedback();

    try {
      const text = await file.text();
      const parsed: unknown = JSON.parse(text);
      const result = validateBackupData(parsed);
      if (!result.ok) {
        showFeedback({ type: 'error', text: result.error });
        setPendingBackup(null);
        return;
      }
      setPendingBackup(result.data);
    } catch {
      showFeedback({
        type: 'error',
        text: '无法解析文件，请确认是有效的 JSON 备份',
      });
      setPendingBackup(null);
    }
  };

  const handleApplyImport = async () => {
    if (!pendingBackup) return;
    try {
      await onConfirmImportBackup(pendingBackup);
      setPendingBackup(null);
      showFeedback({ type: 'success', text: '备份已恢复，所有数据已同步更新' });
    } catch (err) {
      showFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : '恢复失败',
      });
    }
  };

  const activeThemeLabel = getThemeModeLabel(themeMode);

  const viewTransition = prefersReducedMotion
    ? { duration: 0 }
    : { duration: 0.2, ease: [0.22, 1, 0.36, 1] as const };

  return (
    <main className="min-h-screen max-w-[480px] mx-auto px-4 pt-[calc(env(safe-area-inset-top)+18px)] pb-[calc(env(safe-area-inset-bottom)+116px)] overflow-x-clip font-num">
      <AnimatePresence mode="wait" initial={false}>
        {subView === 'appearance' ? (
          <motion.div
            key="settings-appearance"
            initial={prefersReducedMotion ? false : { opacity: 0, x: 20 }}
            animate={{ opacity: 1, x: 0 }}
            exit={prefersReducedMotion ? { opacity: 1 } : { opacity: 0, x: 20 }}
            transition={viewTransition}
          >
            <ThemeSettingsView
              themeMode={themeMode}
              onChangeThemeMode={onChangeThemeMode}
              onBack={handleBackToRoot}
            />
          </motion.div>
        ) : (
          <motion.div
            key="settings-root"
            initial={prefersReducedMotion ? false : { opacity: 0, x: -16 }}
            animate={{ opacity: 1, x: 0 }}
            exit={
              prefersReducedMotion ? { opacity: 1 } : { opacity: 0, x: -16 }
            }
            transition={viewTransition}
          >
            {/* Large Title Header aligned cleanly below Dynamic Island blur zone */}
            <header className="px-1 pt-3 pb-5">
              <h1 className="text-[28px] font-semibold tracking-tight leading-tight text-[var(--text-primary)]">
                设置
              </h1>
            </header>

            <div className="space-y-6">
              {/* Group 1: 外观 */}
              <section aria-labelledby="settings-group-appearance">
                <h2
                  id="settings-group-appearance"
                  className="px-4 pb-2 text-[13px] font-normal text-[var(--text-secondary)]"
                >
                  外观
                </h2>
                <SquircleSurface radius={26} clipContent>
                  <SettingsRow
                    icon={Contrast}
                    iconBgClass="bg-[#007AFF] dark:bg-[#0A84FF]"
                    label="主题"
                    value={activeThemeLabel}
                    ariaLabel={`主题，当前${activeThemeLabel}`}
                    onClick={handleEnterAppearance}
                  />
                </SquircleSurface>
              </section>

              {/* Group 2: 数据 */}
              <section aria-labelledby="settings-group-data">
                <h2
                  id="settings-group-data"
                  className="px-4 pb-2 text-[13px] font-normal text-[var(--text-secondary)]"
                >
                  数据
                </h2>
                <SquircleSurface radius={26} clipContent>
                  <SettingsRow
                    icon={LayoutGrid}
                    iconBgClass="bg-[#5856D6] dark:bg-[#5E5CE6]"
                    label="类别"
                    ariaLabel={`类别，支出 ${expenseCategoryCount} 项，收入 ${incomeCategoryCount} 项`}
                    onClick={() => onOpenCategoryManager('expense')}
                  />
                  <SettingsRow
                    showDivider
                    icon={Download}
                    iconBgClass="bg-[#34C759] dark:bg-[#30D158]"
                    label="导出 JSON 备份"
                    onClick={handleExport}
                  />
                  <SettingsRow
                    showDivider
                    icon={Upload}
                    iconBgClass="bg-[#32ADE6] dark:bg-[#5AC8FA]"
                    label="导入恢复数据"
                    onClick={() => fileInputRef.current?.click()}
                  />
                  <SettingsRow
                    showDivider
                    icon={FileSpreadsheet}
                    iconBgClass="bg-[#C05692] dark:bg-[#D66BA0]"
                    label="导出 CSV 表格"
                    onClick={handleExportCsv}
                  />
                </SquircleSurface>

                {lastBackupAt && (
                  <p className="px-4 pt-2 text-[12.5px] font-normal text-[var(--text-secondary)] tabular-nums">
                    上次备份：
                    {new Date(lastBackupAt).toLocaleString('zh-CN', {
                      hour12: false,
                    })}
                  </p>
                )}

                <input
                  ref={fileInputRef}
                  type="file"
                  accept="application/json,.json"
                  onChange={handleFileChange}
                  className="hidden"
                  aria-hidden="true"
                  tabIndex={-1}
                />
              </section>

              {/* Group 3: 其他 */}
              <section aria-labelledby="settings-group-other">
                <h2
                  id="settings-group-other"
                  className="px-4 pb-2 text-[13px] font-normal text-[var(--text-secondary)]"
                >
                  其他
                </h2>
                <SquircleSurface radius={26} clipContent>
                  <SettingsRow
                    icon={Info}
                    iconBgClass="bg-[#8E8E93] dark:bg-[#636366]"
                    label="关于 Nota"
                    value={APP_VERSION}
                    valueClassName="text-[14px] font-normal text-[var(--text-secondary)] tabular-nums"
                  />
                </SquircleSurface>
              </section>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Secondary Confirmation Modal for JSON Backup Restore */}
      {pendingBackup && (
        <div
          className="fixed inset-0 z-[75] flex items-center justify-center px-5"
          onClick={() => setPendingBackup(null)}
        >
          <div
            aria-hidden="true"
            className="absolute inset-0 bg-black/45 dark:bg-black/65 backdrop-blur-[2px]"
          />
          <div
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="nota-import-confirm-title"
            onClick={(e) => e.stopPropagation()}
            className="relative z-10 w-full max-w-[340px] rounded-[26px] surface-elevated p-5 space-y-4"
          >
            <div className="space-y-1">
              <h3
                id="nota-import-confirm-title"
                className="text-[17px] font-semibold text-[var(--text-primary)] tracking-tight"
              >
                确认覆盖恢复以下备份？
              </h3>
              <p className="text-[13px] font-normal text-[var(--text-secondary)]">
                当前本地账单、分类、预算、储蓄与债务将被此备份文件替换。
              </p>
            </div>

            <div className="rounded-[16px] bg-[var(--bg-subtle)] px-4 py-3 text-[13.5px] font-normal text-[var(--text-secondary)] space-y-1.5 tabular-nums">
              <div className="flex items-center justify-between gap-2">
                <span>周期数量</span>
                <span className="text-[var(--text-primary)]">
                  {pendingBackup.cycles.length} 个
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span>账单数量</span>
                <span className="text-[var(--text-primary)]">
                  {pendingBackup.transactions.length} 笔
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span>分类数量</span>
                <span className="text-[var(--text-primary)]">
                  {pendingBackup.categories.length} 个
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span>预算规则</span>
                <span className="text-[var(--text-primary)]">
                  {pendingBackup.budgets?.length ?? 0} 条
                </span>
              </div>
              {(pendingBackup.savingsGoals?.length ?? 0) > 0 && (
                <div className="flex items-center justify-between gap-2">
                  <span>储蓄目标</span>
                  <span className="text-[var(--text-primary)]">
                    {pendingBackup.savingsGoals?.length ?? 0} 个
                  </span>
                </div>
              )}
              {(pendingBackup.debtItems?.length ?? 0) > 0 && (
                <div className="flex items-center justify-between gap-2">
                  <span>债务记录</span>
                  <span className="text-[var(--text-primary)]">
                    {pendingBackup.debtItems?.length ?? 0} 笔
                  </span>
                </div>
              )}
              <div className="flex items-center justify-between gap-2 pt-1 border-t border-[var(--border-hairline)]">
                <span>导出时间</span>
                <span className="text-[var(--text-primary)] text-right">
                  {new Date(pendingBackup.exportedAt).toLocaleString('zh-CN', {
                    hour12: false,
                  })}
                </span>
              </div>
            </div>

            <div className="flex items-center gap-2.5 pt-0.5">
              <button
                type="button"
                onClick={() => setPendingBackup(null)}
                className="flex-1 h-11 rounded-full bg-[var(--bg-subtle)] text-[var(--text-primary)] text-[14.5px] font-medium active:scale-[0.98] transition-transform focus:outline-none focus-visible:ring-2 focus-visible:ring-black/25 dark:focus-visible:ring-white/35"
              >
                取消
              </button>
              <button
                type="button"
                onClick={handleApplyImport}
                className="flex-1 h-11 rounded-full bg-[var(--accent-bg)] text-[var(--accent-text)] text-[14.5px] font-medium shadow-sm active:scale-[0.98] transition-transform focus:outline-none focus-visible:ring-2 focus-visible:ring-black/25 dark:focus-visible:ring-white/35"
              >
                确认覆盖恢复
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Lightweight Feedback Toast above FloatingNav */}
      <div
        role={feedback?.type === 'error' ? 'alert' : 'status'}
        aria-live="polite"
        className="pointer-events-none fixed inset-x-0 bottom-[calc(env(safe-area-inset-bottom)+88px)] z-50 flex justify-center px-4"
      >
        <AnimatePresence>
          {feedback && (
            <motion.button
              key={feedback.text}
              type="button"
              onClick={clearFeedback}
              initial={prefersReducedMotion ? { opacity: 1 } : { opacity: 0, y: 8, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: 6, scale: 0.97 }}
              transition={prefersReducedMotion ? { duration: 0 } : { duration: 0.18 }}
              className={`pointer-events-auto px-4 py-2 rounded-full text-[13px] font-medium shadow-[0_8px_24px_rgba(0,0,0,0.18)] max-w-[340px] truncate ${
                feedback.type === 'success'
                  ? 'bg-[var(--accent-bg)] text-[var(--accent-text)]'
                  : 'bg-[var(--danger-bg)] text-white'
              }`}
            >
              {feedback.text}
            </motion.button>
          )}
        </AnimatePresence>
      </div>
    </main>
  );
}
