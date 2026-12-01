import { useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  Download,
  Pencil,
  Plus,
  Trash2,
  Upload,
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
import { CategoryIcon, SELECTABLE_ICON_NAMES } from '../utils/icons';

interface SettingsPageProps {
  mode: AppMode | null;
  cycles: BudgetCycle[];
  activeCycle: BudgetCycle | null;
  categories: Category[];
  transactionCount: number;
  lastBackupAt?: string;
  onChangeMode: (mode: AppMode) => void;
  onEditCurrentCycle: () => void;
  onStartNewCycle: () => void;
  onSwitchActiveCycle: (cycleId: string) => void;
  onAddCategory: (name: string, type: TransactionType, icon: string) => void;
  onRenameCategory: (id: string, newName: string) => void;
  onDeleteCategory: (id: string) => void;
  onExportBackup: () => Promise<LedgerBackupData>;
  onConfirmImportBackup: (data: LedgerBackupData) => Promise<void>;
}

const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000;

export function SettingsPage({
  mode,
  cycles,
  activeCycle,
  categories,
  transactionCount,
  lastBackupAt,
  onChangeMode,
  onEditCurrentCycle,
  onStartNewCycle,
  onSwitchActiveCycle,
  onAddCategory,
  onRenameCategory,
  onDeleteCategory,
  onExportBackup,
  onConfirmImportBackup,
}: SettingsPageProps) {
  const [catTab, setCatTab] = useState<TransactionType>('expense');
  const [newCatName, setNewCatName] = useState('');
  const [newCatIcon, setNewCatIcon] = useState('Tag');
  const [showAddCat, setShowAddCat] = useState(false);

  const [editingCatId, setEditingCatId] = useState<string | null>(null);
  const [editingCatName, setEditingCatName] = useState('');

  const [pendingBackup, setPendingBackup] = useState<LedgerBackupData | null>(
    null,
  );
  const [feedback, setFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const needsBackupReminder = (() => {
    if (cycles.length === 0 && transactionCount === 0) return false;
    if (!lastBackupAt) return true;
    const elapsed = Date.now() - new Date(lastBackupAt).getTime();
    return Number.isNaN(elapsed) || elapsed > SEVEN_DAYS_MS;
  })();

  const filteredCats = categories.filter((c) => c.type === catTab);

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

  const handleCreateCategory = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newCatName.trim();
    if (!trimmed) return;
    onAddCategory(trimmed, catTab, newCatIcon);
    setNewCatName('');
    setNewCatIcon('Tag');
    setShowAddCat(false);
  };

  const isSimpleMode = mode === 'simple';

  return (
    <main className="min-h-screen max-w-[480px] mx-auto px-4 pt-[calc(env(safe-area-inset-top)+28px)] pb-[calc(env(safe-area-inset-bottom)+84px)] space-y-4">
      <header className="px-1">
        <h1 className="text-[24px] font-extrabold tracking-tight text-white leading-tight">
          设置
        </h1>
        <p className="text-[12.5px] font-semibold text-white/60 mt-0.5">
          {isSimpleMode
            ? '记账模式 · 自定义分类 · 本地备份'
            : '记账模式 · 周期管理 · 自定义分类 · 本地备份'}
        </p>
      </header>

      {/* Gentle 7-day backup reminder */}
      {needsBackupReminder && (
        <div className="bg-white/[0.08] backdrop-blur-xl border border-white/[0.14] shadow-[inset_0_1px_0_rgba(255,255,255,0.12)] rounded-[22px] px-4 py-3 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <AlertCircle className="w-4 h-4 text-white/75 shrink-0" />
            <p className="text-[12px] text-white/85 leading-snug">
              {lastBackupAt
                ? '距离上次备份已超过 7 天，建议导出一份 JSON 备份'
                : '数据仅保存在本机浏览器，建议定期导出 JSON 备份'}
            </p>
          </div>
          <button
            type="button"
            onClick={handleExport}
            className="px-3 py-1 rounded-full bg-white text-[var(--theme-ink)] text-[11px] font-bold shrink-0 shadow-sm active:scale-95 transition-transform"
          >
            去备份
          </button>
        </div>
      )}

      {/* App Mode Switcher */}
      <section className="glass-card p-5 space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-[15px] font-bold text-white">记账模式</h2>
          <span className="text-[12px] text-white/55">账单与分类完全共用</span>
        </div>

        <div
          role="tablist"
          aria-label="记账模式切换"
          className="bg-white/[0.08] p-1 rounded-full border border-white/[0.12] grid grid-cols-2 gap-1"
        >
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'budget'}
            onClick={() => onChangeMode('budget')}
            className={`h-9 rounded-full text-[13px] transition-all ${
              mode === 'budget'
                ? 'bg-white text-[var(--theme-ink)] font-bold shadow-sm'
                : 'text-white/65 font-semibold'
            }`}
          >
            预算模式
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'simple'}
            onClick={() => onChangeMode('simple')}
            className={`h-9 rounded-full text-[13px] transition-all ${
              mode === 'simple'
                ? 'bg-white text-[var(--theme-ink)] font-bold shadow-sm'
                : 'text-white/65 font-semibold'
            }`}
          >
            纯记账
          </button>
        </div>

        <p className="text-[12px] text-white/60 leading-relaxed">
          {mode === 'simple'
            ? '当前为纯记账模式，按自然月统计每日收支与月度日均，无需设置预算。'
            : mode === 'budget'
              ? '当前为预算模式，按自定义生活费周期追踪日均可花、总剩余与昨日省钱。'
              : '请选择适合你的记账模式，随时可自由切换，历史账单与分类完全互通。'}
        </p>
      </section>

      {/* Cycle & Budget Management (shown in budget mode) */}
      {mode === 'budget' && (
        <section className="glass-card p-5 space-y-3.5">
          <div className="flex items-center justify-between">
            <h2 className="text-[15px] font-bold text-white">周期与预算管理</h2>
            <button
              type="button"
              onClick={onStartNewCycle}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-white text-[var(--theme-ink)] text-[12px] font-bold shadow-sm active:scale-95 transition-transform"
            >
              <Plus className="w-3.5 h-3.5" strokeWidth={2.5} />
              <span>开启新周期</span>
            </button>
          </div>

          {activeCycle ? (
            <div className="rounded-2xl bg-white/[0.06] border border-white/[0.10] p-3.5 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-[14px] font-bold text-white">
                  {activeCycle.name ||
                    formatCycleRangeName(
                      activeCycle.startDate,
                      activeCycle.endDate,
                    )}
                </span>
                <button
                  type="button"
                  onClick={onEditCurrentCycle}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-white/[0.12] border border-white/[0.14] text-[12px] font-semibold text-white active:scale-95 transition-transform"
                >
                  <Pencil className="w-3 h-3" />
                  <span>修改</span>
                </button>
              </div>
              <div className="text-[12px] text-white/55 tabular-nums">
                {activeCycle.startDate} ~ {activeCycle.endDate}（共{' '}
                {diffDays(activeCycle.startDate, activeCycle.endDate) + 1} 天）
              </div>
              <div className="text-[13px] font-semibold text-white/90 tabular-nums">
                初始预算：¥{formatAmount(activeCycle.initialBudget)}
              </div>
            </div>
          ) : (
            <div className="rounded-2xl bg-white/[0.06] border border-white/[0.10] p-4 text-center space-y-2.5">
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
            <div className="space-y-1.5 pt-1">
              <div className="text-[12px] font-medium text-white/55">
                全部周期（点击切换当前激活周期）
              </div>
              <div className="space-y-1.5 max-h-[140px] overflow-y-auto no-scrollbar">
                {cycles.map((c) => {
                  const isActive = c.id === activeCycle?.id;
                  return (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => onSwitchActiveCycle(c.id)}
                      className={`w-full text-left px-3 py-2 rounded-xl flex items-center justify-between text-[12px] transition-colors ${
                        isActive
                          ? 'bg-white text-[var(--theme-ink)] font-bold shadow-sm'
                          : 'bg-white/[0.06] border border-white/[0.08] text-white/85'
                      }`}
                    >
                      <span className="truncate">
                        {c.name || formatCycleRangeName(c.startDate, c.endDate)}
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
        </section>
      )}

      {/* Category Management */}
      <section className="glass-card p-5 space-y-3.5">
        <div className="flex items-center justify-between">
          <h2 className="text-[15px] font-bold text-white">分类管理</h2>
          <div className="bg-white/[0.08] p-0.5 rounded-full border border-white/[0.12] inline-flex">
            <button
              type="button"
              onClick={() => {
                setCatTab('expense');
                setEditingCatId(null);
              }}
              className={`px-3 py-1 rounded-full text-[12px] transition-all ${
                catTab === 'expense'
                  ? 'bg-white text-[var(--theme-ink)] font-bold'
                  : 'text-white/65 font-medium'
              }`}
            >
              支出
            </button>
            <button
              type="button"
              onClick={() => {
                setCatTab('income');
                setEditingCatId(null);
              }}
              className={`px-3 py-1 rounded-full text-[12px] transition-all ${
                catTab === 'income'
                  ? 'bg-white text-[var(--theme-ink)] font-bold'
                  : 'text-white/65 font-medium'
              }`}
            >
              收入
            </button>
          </div>
        </div>

        <div className="space-y-1.5">
          {filteredCats.map((cat) => {
            const isEditing = editingCatId === cat.id;
            return (
              <div
                key={cat.id}
                className="flex items-center justify-between gap-2 px-3 py-2 rounded-2xl bg-white/[0.06] border border-white/[0.08]"
              >
                <div className="flex items-center gap-2.5 min-w-0 flex-1">
                  <span className="w-8 h-8 rounded-xl bg-white/[0.10] border border-white/[0.08] flex items-center justify-center text-white shrink-0">
                    <CategoryIcon name={cat.icon} className="w-4 h-4" />
                  </span>
                  {isEditing ? (
                    <input
                      type="text"
                      value={editingCatName}
                      onChange={(e) => setEditingCatName(e.target.value)}
                      maxLength={12}
                      autoFocus
                      className="flex-1 min-w-0 h-8 px-2.5 rounded-lg bg-white/[0.12] text-[13px] text-white focus:outline-none ring-1 ring-white/30"
                    />
                  ) : (
                    <span className="text-[14px] font-semibold text-white truncate">
                      {cat.name}
                    </span>
                  )}
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  {isEditing ? (
                    <button
                      type="button"
                      aria-label="保存分类名称"
                      onClick={() => {
                        const trimmed = editingCatName.trim();
                        if (trimmed) onRenameCategory(cat.id, trimmed);
                        setEditingCatId(null);
                      }}
                      className="w-7 h-7 rounded-full bg-white text-[var(--theme-ink)] flex items-center justify-center shadow-sm"
                    >
                      <Check className="w-3.5 h-3.5" strokeWidth={2.5} />
                    </button>
                  ) : (
                    <button
                      type="button"
                      aria-label={`重命名${cat.name}`}
                      onClick={() => {
                        setEditingCatId(cat.id);
                        setEditingCatName(cat.name);
                      }}
                      className="w-7 h-7 rounded-full bg-white/[0.10] text-white/75 flex items-center justify-center active:bg-white/[0.18]"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                    </button>
                  )}

                  {filteredCats.length > 1 && (
                    <button
                      type="button"
                      aria-label={`删除${cat.name}`}
                      onClick={() => onDeleteCategory(cat.id)}
                      className="w-7 h-7 rounded-full bg-[#FDA4AF]/15 text-[#FDA4AF] flex items-center justify-center active:bg-[#FDA4AF]/25"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>

        {showAddCat ? (
          <form
            onSubmit={handleCreateCategory}
            className="rounded-2xl bg-white/[0.07] p-3 space-y-2.5 border border-white/[0.12]"
          >
            <input
              type="text"
              value={newCatName}
              onChange={(e) => setNewCatName(e.target.value)}
              placeholder={`输入新${catTab === 'expense' ? '支出' : '收入'}分类名称`}
              maxLength={12}
              className="w-full h-9 px-3 rounded-xl bg-white/[0.08] border border-white/[0.12] text-[13px] text-white placeholder:text-white/40 focus:outline-none focus:ring-2 focus:ring-white/25"
              required
            />
            <div className="flex flex-wrap gap-1.5">
              {SELECTABLE_ICON_NAMES.slice(0, 16).map((iconName) => (
                <button
                  key={iconName}
                  type="button"
                  onClick={() => setNewCatIcon(iconName)}
                  className={`w-8 h-8 rounded-xl flex items-center justify-center transition-all ${
                    newCatIcon === iconName
                      ? 'bg-white text-[var(--theme-ink)] shadow-sm'
                      : 'bg-white/[0.08] text-white/70'
                  }`}
                >
                  <CategoryIcon name={iconName} className="w-4 h-4" />
                </button>
              ))}
            </div>
            <div className="flex items-center gap-2 pt-1">
              <button
                type="submit"
                className="flex-1 h-9 rounded-full bg-white text-[var(--theme-ink)] text-[13px] font-bold shadow-sm active:scale-[0.98] transition-transform"
              >
                添加分类
              </button>
              <button
                type="button"
                onClick={() => setShowAddCat(false)}
                className="px-4 h-9 rounded-full bg-white/[0.10] border border-white/[0.12] text-white/75 text-[13px] font-medium"
              >
                取消
              </button>
            </div>
          </form>
        ) : (
          <button
            type="button"
            onClick={() => setShowAddCat(true)}
            className="w-full h-10 rounded-full bg-white/[0.08] border border-white/[0.12] text-[13px] font-semibold text-white inline-flex items-center justify-center gap-1.5 active:scale-[0.99] transition-transform"
          >
            <Plus className="w-4 h-4" />
            <span>新增{catTab === 'expense' ? '支出' : '收入'}分类</span>
          </button>
        )}
      </section>

      {/* JSON Backup & Restore */}
      <section className="glass-card p-5 space-y-3.5">
        <div>
          <h2 className="text-[15px] font-bold text-white">数据备份与恢复</h2>
          <p className="text-[12px] text-white/55 mt-0.5 tabular-nums">
            {lastBackupAt
              ? `上次备份：${new Date(lastBackupAt).toLocaleString('zh-CN', {
                  hour12: false,
                })}`
              : '尚未导出过备份文件'}
          </p>
        </div>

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
            onClick={() => fileInputRef.current?.click()}
            className="h-11 rounded-full bg-white/[0.10] border border-white/[0.16] text-white text-[13px] font-semibold inline-flex items-center justify-center gap-1.5 active:scale-95 transition-transform"
          >
            <Upload className="w-4 h-4" />
            <span>导入恢复</span>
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
          <div className="rounded-2xl bg-white/[0.09] border border-white/[0.18] p-3.5 space-y-2.5">
            <div className="text-[13px] font-bold text-white">
              确认覆盖恢复以下备份？
            </div>
            <div className="text-[12px] text-white/65 space-y-1 tabular-nums">
              <div>周期数量：{pendingBackup.cycles.length} 个</div>
              <div>账单数量：{pendingBackup.transactions.length} 笔</div>
              <div>分类数量：{pendingBackup.categories.length} 个</div>
              <div>
                导出时间：
                {new Date(pendingBackup.exportedAt).toLocaleString('zh-CN', {
                  hour12: false,
                })}
              </div>
            </div>
            <div className="flex items-center gap-2 pt-1">
              <button
                type="button"
                onClick={handleApplyImport}
                className="flex-1 h-9 rounded-full bg-white text-[var(--theme-ink)] text-[12px] font-bold shadow-sm"
              >
                确认覆盖恢复
              </button>
              <button
                type="button"
                onClick={() => setPendingBackup(null)}
                className="px-4 h-9 rounded-full bg-white/[0.10] border border-white/[0.12] text-white/75 text-[12px] font-medium"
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
                ? 'text-[#86EFAC]'
                : 'text-[#FDA4AF]'
            }`}
          >
            {feedback.text}
          </p>
        )}
      </section>
    </main>
  );
}
