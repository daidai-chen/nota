import { useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  Download,
  FileSpreadsheet,
  ShoppingBag,
  Upload,
  Wallet,
} from 'lucide-react';
import type {
  Category,
  LedgerBackupData,
  TransactionType,
} from '../types/ledger';
import { getTodayDateString } from '../core/budget';
import { validateBackupData } from '../services/storage';

interface SettingsPageProps {
  categories: Category[];
  lastBackupAt?: string;
  onOpenCategoryManager: (type: TransactionType) => void;
  onExportBackup: () => Promise<LedgerBackupData>;
  onExportCsv: () => Promise<{ csv: string; count: number }>;
  onConfirmImportBackup: (data: LedgerBackupData) => Promise<void>;
}

export function SettingsPage({
  categories,
  lastBackupAt,
  onOpenCategoryManager,
  onExportBackup,
  onExportCsv,
  onConfirmImportBackup,
}: SettingsPageProps) {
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
                    <div>预算规则：{pendingBackup.budgets?.length ?? 0} 条</div>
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
