import {
  DEFAULT_CATEGORIES,
  type AppMode,
  type BudgetCycle,
  type BudgetPeriod,
  type BudgetRule,
  type Category,
  type DebtDirection,
  type DebtItem,
  type DebtMode,
  type DebtRecord,
  type LedgerBackupData,
  type LedgerState,
  type SavingsGoal,
  type SavingsRecord,
  type Transaction,
  type TransactionType,
} from '../types/ledger';
import { formatAmount, isValidDateString, roundMoney } from '../core/budget';
import type { HiddenNotesMap } from '../core/noteSuggestions';
import { sortTransactionsDesc } from '../core/search';
import {
  extractLatestEmoji,
  isEmojiString,
  resolveCategoryEmoji,
} from '../utils/icons';

const PREFIX = 'minimal_ledger_v1_';

const KEYS = {
  cycles: `${PREFIX}cycles`,
  categories: `${PREFIX}categories`,
  transactions: `${PREFIX}transactions`,
  budgets: `${PREFIX}budgets`,
  savings: `${PREFIX}savings`,
  debts: `${PREFIX}debts`,
  activeCycleId: `${PREFIX}active_cycle_id`,
  lastBackupAt: `${PREFIX}last_backup_at`,
  hiddenNotes: `${PREFIX}hidden_notes`,
  catV534Migrated: `${PREFIX}cat_v534_migrated`,
  catV534OrderFix: `${PREFIX}cat_v534_order_fix`,
  catFoodSoupFix: `${PREFIX}cat_food_soup_fix`,
  catEmojiMigrated: `${PREFIX}cat_emoji_migrated`,
} as const;

const VALID_BUDGET_PERIODS = new Set<BudgetPeriod>([
  'cycle',
  'daily',
  'weekly',
  'monthly',
  'yearly',
]);

function normalizeStartDay(period: BudgetPeriod, raw: unknown): number {
  const num = typeof raw === 'number' && Number.isFinite(raw) ? Math.floor(raw) : 1;
  if (period === 'weekly') return Math.max(1, Math.min(7, num));
  if (period === 'monthly') return Math.max(1, Math.min(28, num));
  if (period === 'yearly') return Math.max(1, Math.min(12, num));
  return 1;
}

function parseBudgetRule(raw: unknown): BudgetRule | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.id !== 'string' || !r.id.trim()) return null;
  if (r.categoryId !== null && typeof r.categoryId !== 'string') return null;
  if (
    typeof r.period !== 'string' ||
    !VALID_BUDGET_PERIODS.has(r.period as BudgetPeriod)
  ) {
    return null;
  }
  if (typeof r.amount !== 'number' || !Number.isFinite(r.amount) || r.amount <= 0) {
    return null;
  }
  const period = r.period as BudgetPeriod;

  let customStartDate: string | undefined;
  let customEndDate: string | undefined;
  const hasStart = r.customStartDate !== undefined && r.customStartDate !== null;
  const hasEnd = r.customEndDate !== undefined && r.customEndDate !== null;
  if (period === 'cycle' && (hasStart || hasEnd)) {
    if (
      typeof r.customStartDate !== 'string' ||
      typeof r.customEndDate !== 'string' ||
      !isValidDateString(r.customStartDate) ||
      !isValidDateString(r.customEndDate) ||
      r.customEndDate < r.customStartDate
    ) {
      return null;
    }
    customStartDate = r.customStartDate;
    customEndDate = r.customEndDate;
  }

  const incomeBaselineAt =
    typeof r.incomeBaselineAt === 'number' &&
    Number.isFinite(r.incomeBaselineAt) &&
    r.incomeBaselineAt >= 0
      ? r.incomeBaselineAt
      : undefined;

  return {
    id: r.id,
    categoryId: r.categoryId,
    period,
    amount: roundMoney(r.amount),
    startDay: normalizeStartDay(period, r.startDay),
    rollover: Boolean(r.rollover),
    ...(customStartDate && customEndDate
      ? { customStartDate, customEndDate }
      : {}),
    ...(incomeBaselineAt !== undefined ? { incomeBaselineAt } : {}),
    createdAt:
      typeof r.createdAt === 'number' && Number.isFinite(r.createdAt)
        ? r.createdAt
        : Date.now(),
  };
}

function parseSavingsRecord(raw: unknown): SavingsRecord | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.id !== 'string' || !r.id.trim()) return null;
  if (r.type !== 'deposit' && r.type !== 'withdraw') return null;
  if (
    typeof r.amount !== 'number' ||
    !Number.isFinite(r.amount) ||
    r.amount <= 0
  ) {
    return null;
  }
  if (typeof r.date !== 'string' || !isValidDateString(r.date)) return null;

  const note =
    typeof r.note === 'string' && r.note.trim().length > 0
      ? r.note.trim()
      : undefined;

  return {
    id: r.id,
    type: r.type,
    amount: roundMoney(r.amount),
    date: r.date,
    ...(note ? { note } : {}),
    createdAt:
      typeof r.createdAt === 'number' && Number.isFinite(r.createdAt)
        ? r.createdAt
        : Date.now(),
  };
}

function parseSavingsGoal(raw: unknown): SavingsGoal | null {
  if (!raw || typeof raw !== 'object') return null;
  const g = raw as Record<string, unknown>;
  if (typeof g.id !== 'string' || !g.id.trim()) return null;
  if (typeof g.name !== 'string' || !g.name.trim()) return null;
  if (
    typeof g.targetAmount !== 'number' ||
    !Number.isFinite(g.targetAmount) ||
    g.targetAmount <= 0
  ) {
    return null;
  }
  if (!Array.isArray(g.records)) return null;

  const records: SavingsRecord[] = [];
  for (const rec of g.records) {
    const parsed = parseSavingsRecord(rec);
    if (!parsed) return null;
    records.push(parsed);
  }

  let deadline: string | undefined;
  if (g.deadline !== undefined && g.deadline !== null && g.deadline !== '') {
    if (typeof g.deadline !== 'string' || !isValidDateString(g.deadline)) {
      return null;
    }
    deadline = g.deadline;
  }

  const rawEmoji = typeof g.emoji === 'string' ? g.emoji.trim() : '';
  const emoji = rawEmoji
    ? (extractLatestEmoji(rawEmoji) ?? '🎯')
    : '🎯';

  return {
    id: g.id,
    name: g.name.trim(),
    emoji,
    targetAmount: roundMoney(g.targetAmount),
    ...(deadline ? { deadline } : {}),
    records,
    createdAt:
      typeof g.createdAt === 'number' && Number.isFinite(g.createdAt)
        ? g.createdAt
        : Date.now(),
  };
}

function parseDebtRecord(raw: unknown): DebtRecord | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.id !== 'string' || !r.id.trim()) return null;
  if (
    typeof r.amount !== 'number' ||
    !Number.isFinite(r.amount) ||
    r.amount <= 0
  ) {
    return null;
  }
  if (typeof r.date !== 'string' || !isValidDateString(r.date)) return null;

  let installmentNumber: number | undefined;
  if (r.installmentNumber !== undefined && r.installmentNumber !== null) {
    if (
      typeof r.installmentNumber !== 'number' ||
      !Number.isFinite(r.installmentNumber) ||
      r.installmentNumber < 1
    ) {
      return null;
    }
    installmentNumber = Math.floor(r.installmentNumber);
  }

  const note =
    typeof r.note === 'string' && r.note.trim().length > 0
      ? r.note.trim()
      : undefined;
  const linkedTransactionId =
    typeof r.linkedTransactionId === 'string' &&
    r.linkedTransactionId.trim().length > 0
      ? r.linkedTransactionId.trim()
      : undefined;

  return {
    id: r.id,
    amount: roundMoney(r.amount),
    date: r.date,
    ...(installmentNumber !== undefined ? { installmentNumber } : {}),
    ...(note ? { note } : {}),
    ...(linkedTransactionId ? { linkedTransactionId } : {}),
    createdAt:
      typeof r.createdAt === 'number' && Number.isFinite(r.createdAt)
        ? r.createdAt
        : Date.now(),
  };
}

function parseDebtItem(raw: unknown): DebtItem | null {
  if (!raw || typeof raw !== 'object') return null;
  const d = raw as Record<string, unknown>;
  if (typeof d.id !== 'string' || !d.id.trim()) return null;
  if (d.direction !== 'payable' && d.direction !== 'receivable') return null;
  if (d.mode !== 'installment' && d.mode !== 'flexible') return null;
  if (typeof d.name !== 'string' || !d.name.trim()) return null;
  if (
    typeof d.totalAmount !== 'number' ||
    !Number.isFinite(d.totalAmount) ||
    d.totalAmount <= 0
  ) {
    return null;
  }
  if (!Array.isArray(d.records)) return null;

  const records: DebtRecord[] = [];
  for (const rec of d.records) {
    const parsed = parseDebtRecord(rec);
    if (!parsed) return null;
    records.push(parsed);
  }

  const direction: DebtDirection = d.direction;
  const mode: DebtMode = d.mode;

  let totalInstallments: number | undefined;
  if (d.totalInstallments !== undefined && d.totalInstallments !== null) {
    if (
      typeof d.totalInstallments !== 'number' ||
      !Number.isFinite(d.totalInstallments) ||
      d.totalInstallments < 1
    ) {
      return null;
    }
    totalInstallments = Math.floor(d.totalInstallments);
  }
  if (mode === 'installment' && totalInstallments === undefined) {
    return null;
  }

  let initialPaidInstallments: number | undefined;
  if (
    d.initialPaidInstallments !== undefined &&
    d.initialPaidInstallments !== null
  ) {
    if (
      typeof d.initialPaidInstallments !== 'number' ||
      !Number.isFinite(d.initialPaidInstallments) ||
      d.initialPaidInstallments < 0
    ) {
      return null;
    }
    const floored = Math.floor(d.initialPaidInstallments);
    initialPaidInstallments =
      totalInstallments !== undefined
        ? Math.min(floored, totalInstallments)
        : floored;
  }

  let dueDay: number | undefined;
  if (d.dueDay !== undefined && d.dueDay !== null) {
    if (
      typeof d.dueDay !== 'number' ||
      !Number.isFinite(d.dueDay) ||
      d.dueDay < 1 ||
      d.dueDay > 31
    ) {
      return null;
    }
    dueDay = Math.floor(d.dueDay);
  }

  let dueDate: string | undefined;
  if (d.dueDate !== undefined && d.dueDate !== null && d.dueDate !== '') {
    if (typeof d.dueDate !== 'string' || !isValidDateString(d.dueDate)) {
      return null;
    }
    dueDate = d.dueDate;
  }

  const fallbackEmoji = direction === 'payable' ? '💳' : '🤝';
  const rawEmoji = typeof d.emoji === 'string' ? d.emoji.trim() : '';
  const emoji = rawEmoji
    ? (extractLatestEmoji(rawEmoji) ?? fallbackEmoji)
    : fallbackEmoji;

  return {
    id: d.id,
    direction,
    mode,
    name: d.name.trim(),
    emoji,
    totalAmount: roundMoney(d.totalAmount),
    ...(totalInstallments !== undefined ? { totalInstallments } : {}),
    ...(initialPaidInstallments !== undefined
      ? { initialPaidInstallments }
      : {}),
    ...(dueDay !== undefined ? { dueDay } : {}),
    ...(dueDate ? { dueDate } : {}),
    records,
    createdAt:
      typeof d.createdAt === 'number' && Number.isFinite(d.createdAt)
        ? d.createdAt
        : Date.now(),
  };
}

export interface StorageAdapter {
  loadState(): Promise<LedgerState>;
  saveCycles(cycles: BudgetCycle[]): Promise<void>;
  saveCategories(categories: Category[]): Promise<void>;
  saveTransactions(transactions: Transaction[]): Promise<void>;
  loadBudgets(): Promise<BudgetRule[]>;
  saveBudgets(budgets: BudgetRule[]): Promise<void>;
  loadSavingsGoals(): Promise<SavingsGoal[]>;
  saveSavingsGoals(goals: SavingsGoal[]): Promise<void>;
  loadDebtItems(): Promise<DebtItem[]>;
  saveDebtItems(items: DebtItem[]): Promise<void>;
  saveActiveCycleId(activeCycleId: string | null): Promise<void>;
  saveLastBackupAt(isoDate: string): Promise<void>;
  loadHiddenNotes(): Promise<HiddenNotesMap>;
  saveHiddenNotes(hiddenNotes: HiddenNotesMap): Promise<void>;
  exportBackup(): Promise<LedgerBackupData>;
  exportTransactionsCsv(): Promise<{ csv: string; count: number }>;
  importBackup(backup: LedgerBackupData): Promise<LedgerState>;
}

const CSV_UTF8_BOM = '\uFEFF';
const CSV_HEADER = '日期,时间,收支类型,分类,金额,备注';

export function escapeCsvCell(value: string): string {
  if (/[",\r\n]/.test(value)) {
    return `"${value.replace(/"/g, '""')}"`;
  }
  return value;
}

function formatCsvTime(timestamp: number): string {
  const dt = new Date(timestamp);
  if (!Number.isFinite(dt.getTime())) return '00:00';
  const hh = String(dt.getHours()).padStart(2, '0');
  const mm = String(dt.getMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
}

/**
 * Serialize full historical transactions to UTF-8 BOM CSV sorted by date desc, createdAt desc.
 */
export function buildTransactionsCsv(
  transactions: Transaction[],
  categories: Category[],
): string {
  const categoryMap = new Map(categories.map((c) => [c.id, c.name]));
  const sorted = sortTransactionsDesc(transactions);

  const lines: string[] = [CSV_HEADER];
  for (const tx of sorted) {
    const dateCol = escapeCsvCell(tx.date);
    const timeCol = escapeCsvCell(formatCsvTime(tx.createdAt));
    const typeCol = tx.type === 'income' ? '收入' : '支出';
    const categoryCol = escapeCsvCell(categoryMap.get(tx.categoryId) ?? '未分类');
    const amountCol =
      tx.type === 'expense'
        ? `-${formatAmount(tx.amount)}`
        : formatAmount(tx.amount);
    const noteCol = escapeCsvCell(tx.note);

    lines.push(
      `${dateCol},${timeCol},${typeCol},${categoryCol},${amountCol},${noteCol}`,
    );
  }

  return `${CSV_UTF8_BOM}${lines.join('\r\n')}`;
}

function safeReadJSON<T>(key: string, fallback: T): T {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function safeWriteJSON(key: string, value: unknown): void {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch (err) {
    console.error(`[Storage] Failed to write key "${key}":`, err);
    throw new Error('本地存储空间不足或不可用，请检查浏览器权限');
  }
}

export type BackupValidationResult =
  | { ok: true; data: LedgerBackupData }
  | { ok: false; error: string };

export function validateBackupData(raw: unknown): BackupValidationResult {
  if (!raw || typeof raw !== 'object') {
    return { ok: false, error: '备份文件格式无效：根节点必须是 JSON 对象' };
  }

  const obj = raw as Record<string, unknown>;
  if (obj.schemaVersion !== 1) {
    return {
      ok: false,
      error: `不支持的备份版本（schemaVersion=${String(obj.schemaVersion)}）`,
    };
  }

  if (!Array.isArray(obj.cycles)) {
    return { ok: false, error: '备份文件缺少有效的 cycles 数组' };
  }
  if (!Array.isArray(obj.categories)) {
    return { ok: false, error: '备份文件缺少有效的 categories 数组' };
  }
  if (!Array.isArray(obj.transactions)) {
    return { ok: false, error: '备份文件缺少有效的 transactions 数组' };
  }

  const cycles: BudgetCycle[] = [];
  for (let i = 0; i < obj.cycles.length; i++) {
    const c = obj.cycles[i] as Record<string, unknown>;
    if (
      !c ||
      typeof c.id !== 'string' ||
      typeof c.name !== 'string' ||
      typeof c.startDate !== 'string' ||
      typeof c.endDate !== 'string' ||
      !isValidDateString(c.startDate) ||
      !isValidDateString(c.endDate) ||
      c.endDate < c.startDate ||
      typeof c.initialBudget !== 'number' ||
      !Number.isFinite(c.initialBudget) ||
      c.initialBudget < 0
    ) {
      return { ok: false, error: `第 ${i + 1} 条周期数据格式无效` };
    }
    cycles.push({
      id: c.id,
      name: c.name,
      startDate: c.startDate,
      endDate: c.endDate,
      initialBudget: roundMoney(c.initialBudget),
      createdAt: typeof c.createdAt === 'number' ? c.createdAt : Date.now(),
    });
  }

  const categories: Category[] = [];
  for (let i = 0; i < obj.categories.length; i++) {
    const cat = obj.categories[i] as Record<string, unknown>;
    if (
      !cat ||
      typeof cat.id !== 'string' ||
      typeof cat.name !== 'string' ||
      (cat.type !== 'expense' && cat.type !== 'income') ||
      typeof cat.icon !== 'string'
    ) {
      return { ok: false, error: `第 ${i + 1} 条分类数据格式无效` };
    }
    categories.push({
      id: cat.id,
      name: cat.name,
      type: cat.type,
      icon: cat.icon,
      isDefault: Boolean(cat.isDefault),
    });
  }

  const transactions: Transaction[] = [];
  for (let i = 0; i < obj.transactions.length; i++) {
    const tx = obj.transactions[i] as Record<string, unknown>;
    if (
      !tx ||
      typeof tx.id !== 'string' ||
      (tx.type !== 'expense' && tx.type !== 'income') ||
      typeof tx.amount !== 'number' ||
      !Number.isFinite(tx.amount) ||
      tx.amount <= 0 ||
      typeof tx.categoryId !== 'string' ||
      typeof tx.date !== 'string' ||
      !isValidDateString(tx.date)
    ) {
      return { ok: false, error: `第 ${i + 1} 条账单数据格式无效` };
    }
    transactions.push({
      id: tx.id,
      type: tx.type,
      amount: roundMoney(tx.amount),
      categoryId: tx.categoryId,
      note: typeof tx.note === 'string' ? tx.note : '',
      date: tx.date,
      createdAt: typeof tx.createdAt === 'number' ? tx.createdAt : Date.now(),
    });
  }

  let activeCycleId: string | null = null;
  if (typeof obj.activeCycleId === 'string') {
    activeCycleId = cycles.some((c) => c.id === obj.activeCycleId)
      ? obj.activeCycleId
      : cycles[0]?.id ?? null;
  } else if (obj.activeCycleId === null) {
    activeCycleId = cycles[0]?.id ?? null;
  }

  // Legacy `mode` field is tolerated and safely ignored during import
  const mode: AppMode | undefined =
    obj.mode === 'budget' || obj.mode === 'simple' ? obj.mode : undefined;

  const budgets: BudgetRule[] = [];
  if (obj.budgets !== undefined && obj.budgets !== null) {
    if (!Array.isArray(obj.budgets)) {
      return { ok: false, error: '备份文件的 budgets 字段必须是数组' };
    }
    for (let i = 0; i < obj.budgets.length; i++) {
      const parsedRule = parseBudgetRule(obj.budgets[i]);
      if (!parsedRule) {
        return { ok: false, error: `第 ${i + 1} 条预算规则数据格式无效` };
      }
      budgets.push(parsedRule);
    }
  }

  const savingsGoals: SavingsGoal[] = [];
  if (obj.savingsGoals !== undefined && obj.savingsGoals !== null) {
    if (!Array.isArray(obj.savingsGoals)) {
      return { ok: false, error: '备份文件的 savingsGoals 字段必须是数组' };
    }
    for (let i = 0; i < obj.savingsGoals.length; i++) {
      const parsedGoal = parseSavingsGoal(obj.savingsGoals[i]);
      if (!parsedGoal) {
        return { ok: false, error: `第 ${i + 1} 条储蓄目标数据格式无效` };
      }
      savingsGoals.push(parsedGoal);
    }
  }

  const debtItems: DebtItem[] = [];
  if (obj.debtItems !== undefined && obj.debtItems !== null) {
    if (!Array.isArray(obj.debtItems)) {
      return { ok: false, error: '备份文件的 debtItems 字段必须是数组' };
    }
    for (let i = 0; i < obj.debtItems.length; i++) {
      const parsedDebt = parseDebtItem(obj.debtItems[i]);
      if (!parsedDebt) {
        return { ok: false, error: `第 ${i + 1} 条债务数据格式无效` };
      }
      debtItems.push(parsedDebt);
    }
  }

  return {
    ok: true,
    data: {
      schemaVersion: 1,
      exportedAt:
        typeof obj.exportedAt === 'string'
          ? obj.exportedAt
          : new Date().toISOString(),
      lastBackupAt:
        typeof obj.lastBackupAt === 'string' ? obj.lastBackupAt : undefined,
      ...(mode ? { mode } : {}),
      activeCycleId,
      cycles,
      categories: categories.length > 0 ? categories : [...DEFAULT_CATEGORIES],
      transactions,
      budgets,
      savingsGoals,
      debtItems,
    },
  };
}

/**
 * Lossless one-time V5.3.4 category migration:
 * - Preserves all existing category IDs & user names (100% historical transaction compatibility)
 * - Upgrades legacy default category icons to the new V5.3.4 high-recognition icons
 * - Appends any missing categories from the 25 expense + 8 income default set (deduplicated by id & type+name)
 */
export function migrateCategoriesV534(existing: Category[]): Category[] {
  const defaultById = new Map(DEFAULT_CATEGORIES.map((c) => [c.id, c]));

  const upgraded = existing.map((cat) => {
    const def = defaultById.get(cat.id);
    if (def && def.type === cat.type && cat.icon !== def.icon) {
      return { ...cat, icon: def.icon };
    }
    return cat;
  });

  const existingIds = new Set(upgraded.map((c) => c.id));
  const existingTypeNames = new Set(
    upgraded.map((c) => `${c.type}:${c.name.trim().toLowerCase()}`),
  );

  const appended: Category[] = [];
  for (const def of DEFAULT_CATEGORIES) {
    const typeNameKey = `${def.type}:${def.name.trim().toLowerCase()}`;
    if (existingIds.has(def.id) || existingTypeNames.has(typeNameKey)) {
      continue;
    }
    existingIds.add(def.id);
    existingTypeNames.add(typeNameKey);
    appended.push({ ...def });
  }

  return [...upgraded, ...appended];
}

/**
 * One-time lossless V5.3.4 expense category rename & order fix:
 * - Strictly preserves every category's original `id` (100% historical transaction compatibility)
 * - Renames expense category '话费网络' -> '话费' and 'App 订阅' / 'App订阅' -> '订阅'
 * - Places '话费' then '订阅' immediately before '学习' / '学习书籍'
 * - Moves expense category '其他' to the very end of the expense list
 * - Leaves all income categories untouched in place
 */
export function migrateCategoriesV534OrderFix(
  existing: Category[],
): Category[] {
  const renamedExpenses = existing
    .filter((c) => c.type === 'expense')
    .map((cat) => {
      const trimmed = cat.name.trim();
      if (trimmed === '话费网络') {
        return { ...cat, name: '话费' };
      }
      const lower = trimmed.toLowerCase();
      if (lower === 'app 订阅' || lower === 'app订阅') {
        return { ...cat, name: '订阅' };
      }
      return cat;
    });

  const isTelecom = (cat: Category) => cat.name.trim() === '话费';
  const isSubscription = (cat: Category) => cat.name.trim() === '订阅';
  const isStudy = (cat: Category) => {
    const trimmed = cat.name.trim();
    return trimmed === '学习' || trimmed === '学习书籍';
  };

  let orderedExpenses = renamedExpenses;
  if (renamedExpenses.some(isStudy)) {
    const telecomItems = renamedExpenses.filter(isTelecom);
    const subscriptionItems = renamedExpenses.filter(isSubscription);
    if (telecomItems.length > 0 || subscriptionItems.length > 0) {
      const withoutTarget = renamedExpenses.filter(
        (c) => !isTelecom(c) && !isSubscription(c),
      );
      const studyIndex = withoutTarget.findIndex(isStudy);
      if (studyIndex !== -1) {
        orderedExpenses = [
          ...withoutTarget.slice(0, studyIndex),
          ...telecomItems,
          ...subscriptionItems,
          ...withoutTarget.slice(studyIndex),
        ];
      }
    }
  }

  const isOther = (cat: Category) => cat.name.trim() === '其他';
  const finalExpenses = [
    ...orderedExpenses.filter((c) => !isOther(c)),
    ...orderedExpenses.filter(isOther),
  ];

  let cursor = 0;
  return existing.map((cat) =>
    cat.type === 'expense' ? finalExpenses[cursor++] : cat,
  );
}

/**
 * One-time lossless migration for the '餐饮' expense category icon:
 * - Strictly preserves every category's original `id`
 * - Updates expense category named '餐饮' whose icon is still 'Utensils' to 'Soup'
 */
export function migrateCategoriesFoodSoupFix(
  existing: Category[],
): Category[] {
  let changed = false;
  const next = existing.map((cat) => {
    if (
      cat.type === 'expense' &&
      cat.name.trim() === '餐饮' &&
      cat.icon === 'Utensils'
    ) {
      changed = true;
      return { ...cat, icon: 'Soup' };
    }
    return cat;
  });
  return changed ? next : existing;
}

const LEGACY_EXPENSE_NAME_TO_DEFAULT_ID: Record<string, string> = {
  饮品咖啡: 'cat_exp_drink',
  日用品: 'cat_exp_daily',
  日用: 'cat_exp_daily',
  服饰: 'cat_exp_clothes',
  理发: 'cat_exp_haircut',
  医疗健康: 'cat_exp_medical',
  美容护肤: 'cat_exp_beauty',
  住房: 'cat_exp_housing',
  礼物红包: 'cat_exp_gift',
  运动健身: 'cat_exp_fitness',
  话费网络: 'cat_exp_telecom',
  'app 订阅': 'cat_exp_subscription',
  app订阅: 'cat_exp_subscription',
};

const LEGACY_INCOME_NAME_TO_DEFAULT_ID: Record<string, string> = {
  兼职: 'cat_inc_parttime',
  退款: 'cat_inc_refund',
};

function migrateCategoryGroupToEmoji(
  existingGroup: Category[],
  defaultGroup: Category[],
  legacyNameMap: Record<string, string>,
  tailDefaultId: string,
): Category[] {
  const matchedExistingIndices = new Set<number>();
  const defToExistingIndex = new Map<string, number>();

  // Pass 1: exact id match
  for (const def of defaultGroup) {
    const idx = existingGroup.findIndex(
      (cat, i) => !matchedExistingIndices.has(i) && cat.id === def.id,
    );
    if (idx !== -1) {
      matchedExistingIndices.add(idx);
      defToExistingIndex.set(def.id, idx);
    }
  }

  // Pass 2: exact name match (case-insensitive)
  for (const def of defaultGroup) {
    if (defToExistingIndex.has(def.id)) continue;
    const defKey = def.name.trim().toLowerCase();
    const idx = existingGroup.findIndex(
      (cat, i) =>
        !matchedExistingIndices.has(i) &&
        cat.name.trim().toLowerCase() === defKey,
    );
    if (idx !== -1) {
      matchedExistingIndices.add(idx);
      defToExistingIndex.set(def.id, idx);
    }
  }

  // Pass 3: legacy default name alias match
  for (const def of defaultGroup) {
    if (defToExistingIndex.has(def.id)) continue;
    const idx = existingGroup.findIndex((cat, i) => {
      if (matchedExistingIndices.has(i)) return false;
      const mappedId = legacyNameMap[cat.name.trim().toLowerCase()];
      return mappedId === def.id;
    });
    if (idx !== -1) {
      matchedExistingIndices.add(idx);
      defToExistingIndex.set(def.id, idx);
    }
  }

  const existingNamesByIdx = existingGroup.map((c) =>
    c.name.trim().toLowerCase(),
  );

  const orderedDefaults: Category[] = [];
  let tailCategory: Category | null = null;

  for (const def of defaultGroup) {
    const existingIdx = defToExistingIndex.get(def.id);
    let aligned: Category;

    if (existingIdx !== undefined) {
      const cat = existingGroup[existingIdx];
      const normalizedName = cat.name.trim().toLowerCase();
      const targetNameKey = def.name.trim().toLowerCase();
      const isLegacyAlias = legacyNameMap[normalizedName] === def.id;
      const hasNameCollision = existingNamesByIdx.some(
        (nameKey, i) => i !== existingIdx && nameKey === targetNameKey,
      );

      const nextName =
        isLegacyAlias && !hasNameCollision ? def.name : cat.name;
      const nextIcon = isEmojiString(cat.icon)
        ? (extractLatestEmoji(cat.icon) ?? def.icon)
        : def.icon;

      aligned = {
        ...cat,
        name: nextName,
        icon: nextIcon,
      };
    } else {
      aligned = { ...def };
    }

    if (def.id === tailDefaultId) {
      tailCategory = aligned;
    } else {
      orderedDefaults.push(aligned);
    }
  }

  const remainingCustom: Category[] = [];
  for (let i = 0; i < existingGroup.length; i++) {
    if (matchedExistingIndices.has(i)) continue;
    const cat = existingGroup[i];
    remainingCustom.push({
      ...cat,
      icon: resolveCategoryEmoji(cat.icon),
    });
  }

  return [
    ...orderedDefaults,
    ...remainingCustom,
    ...(tailCategory ? [tailCategory] : []),
  ];
}

/**
 * One-time lossless category Emoji migration:
 * - Strictly preserves every existing category's original `id` (100% historical tx & budget compatibility)
 * - Converts all legacy lucide-react icon names into native Emoji (falling back to '📦')
 * - Smoothly aligns legacy default category names & icons while deduplicating and backfilling missing defaults
 * - Orders defaults per the new 24 expense + 8 income list, keeping custom categories before '其他'/'其他收入'
 */
export function migrateCategoriesToEmoji(existing: Category[]): Category[] {
  const existingExpenses = existing.filter((c) => c.type === 'expense');
  const existingIncomes = existing.filter((c) => c.type === 'income');

  const defaultExpenses = DEFAULT_CATEGORIES.filter(
    (c) => c.type === 'expense',
  );
  const defaultIncomes = DEFAULT_CATEGORIES.filter((c) => c.type === 'income');

  const migratedExpenses = migrateCategoryGroupToEmoji(
    existingExpenses,
    defaultExpenses,
    LEGACY_EXPENSE_NAME_TO_DEFAULT_ID,
    'cat_exp_other',
  );
  const migratedIncomes = migrateCategoryGroupToEmoji(
    existingIncomes,
    defaultIncomes,
    LEGACY_INCOME_NAME_TO_DEFAULT_ID,
    'cat_inc_other',
  );

  return [...migratedExpenses, ...migratedIncomes];
}

/**
 * One-time compatibility backfill on load/import:
 * Assigns `incomeBaselineAt = now` to legacy total budget rules (`categoryId === null`)
 * that lack a baseline timestamp, so historical incomes never resurface while any new
 * income recorded after upgrade immediately triggers the pending-income micro-pill.
 */
export function backfillTotalBudgetIncomeBaseline(
  budgets: BudgetRule[],
  now = Date.now(),
): { budgets: BudgetRule[]; changed: boolean } {
  let changed = false;
  const next = budgets.map((rule) => {
    if (rule.categoryId === null && rule.incomeBaselineAt === undefined) {
      changed = true;
      return { ...rule, incomeBaselineAt: now };
    }
    return rule;
  });
  return { budgets: changed ? next : budgets, changed };
}

export class LocalStorageAdapter implements StorageAdapter {
  async loadState(): Promise<LedgerState> {
    const cycles = safeReadJSON<BudgetCycle[]>(KEYS.cycles, []);

    const storedCategories = safeReadJSON<Category[] | null>(
      KEYS.categories,
      null,
    );
    const hasEmojiMigrated = Boolean(
      safeReadJSON<unknown>(KEYS.catEmojiMigrated, false),
    );

    let categories: Category[];
    if (!Array.isArray(storedCategories) || storedCategories.length === 0) {
      categories = DEFAULT_CATEGORIES.map((c) => ({ ...c }));
      try {
        safeWriteJSON(KEYS.categories, categories);
        safeWriteJSON(KEYS.catV534Migrated, true);
        safeWriteJSON(KEYS.catV534OrderFix, true);
        safeWriteJSON(KEYS.catFoodSoupFix, true);
        safeWriteJSON(KEYS.catEmojiMigrated, true);
      } catch {
        // Ignore storage write failure during bootstrap
      }
    } else {
      categories = storedCategories;

      if (!hasEmojiMigrated) {
        categories = migrateCategoriesToEmoji(categories);
        try {
          safeWriteJSON(KEYS.categories, categories);
          safeWriteJSON(KEYS.catV534Migrated, true);
          safeWriteJSON(KEYS.catV534OrderFix, true);
          safeWriteJSON(KEYS.catFoodSoupFix, true);
          safeWriteJSON(KEYS.catEmojiMigrated, true);
        } catch {
          // Ignore storage write failure during migration
        }
      }
    }

    const transactions = safeReadJSON<Transaction[]>(KEYS.transactions, []);
    const budgets = await this.loadBudgets();
    const savingsGoals = await this.loadSavingsGoals();
    const debtItems = await this.loadDebtItems();
    const storedActiveId = safeReadJSON<string | null>(KEYS.activeCycleId, null);
    const activeCycleId =
      storedActiveId && cycles.some((c) => c.id === storedActiveId)
        ? storedActiveId
        : cycles[0]?.id ?? null;

    const lastBackupAt =
      safeReadJSON<string | null>(KEYS.lastBackupAt, null) ?? undefined;

    return {
      activeCycleId,
      cycles,
      categories,
      transactions,
      budgets,
      savingsGoals,
      debtItems,
      lastBackupAt,
    };
  }

  async saveCycles(cycles: BudgetCycle[]): Promise<void> {
    safeWriteJSON(KEYS.cycles, cycles);
  }

  async saveCategories(categories: Category[]): Promise<void> {
    safeWriteJSON(KEYS.categories, categories);
  }

  async saveTransactions(transactions: Transaction[]): Promise<void> {
    safeWriteJSON(KEYS.transactions, transactions);
  }

  async loadBudgets(): Promise<BudgetRule[]> {
    const raw = safeReadJSON<unknown>(KEYS.budgets, []);
    if (!Array.isArray(raw)) return [];
    const list: BudgetRule[] = [];
    for (const item of raw) {
      const parsed = parseBudgetRule(item);
      if (parsed) list.push(parsed);
    }
    const { budgets, changed } = backfillTotalBudgetIncomeBaseline(list);
    if (changed) {
      try {
        safeWriteJSON(KEYS.budgets, budgets);
      } catch {
        // Ignore storage write failure during baseline backfill
      }
    }
    return budgets;
  }

  async saveBudgets(budgets: BudgetRule[]): Promise<void> {
    safeWriteJSON(KEYS.budgets, budgets);
  }

  async loadSavingsGoals(): Promise<SavingsGoal[]> {
    const raw = safeReadJSON<unknown>(KEYS.savings, []);
    if (!Array.isArray(raw)) return [];
    const list: SavingsGoal[] = [];
    for (const item of raw) {
      const parsed = parseSavingsGoal(item);
      if (parsed) list.push(parsed);
    }
    return list;
  }

  async saveSavingsGoals(goals: SavingsGoal[]): Promise<void> {
    safeWriteJSON(KEYS.savings, goals);
  }

  async loadDebtItems(): Promise<DebtItem[]> {
    const raw = safeReadJSON<unknown>(KEYS.debts, []);
    if (!Array.isArray(raw)) return [];
    const list: DebtItem[] = [];
    for (const item of raw) {
      const parsed = parseDebtItem(item);
      if (parsed) list.push(parsed);
    }
    return list;
  }

  async saveDebtItems(items: DebtItem[]): Promise<void> {
    safeWriteJSON(KEYS.debts, items);
  }

  async saveActiveCycleId(activeCycleId: string | null): Promise<void> {
    safeWriteJSON(KEYS.activeCycleId, activeCycleId);
  }

  async saveLastBackupAt(isoDate: string): Promise<void> {
    safeWriteJSON(KEYS.lastBackupAt, isoDate);
  }

  async loadHiddenNotes(): Promise<HiddenNotesMap> {
    const raw = safeReadJSON<unknown>(KEYS.hiddenNotes, {});
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      return {};
    }
    const clean: HiddenNotesMap = {};
    for (const [key, list] of Object.entries(raw as Record<string, unknown>)) {
      if (!Array.isArray(list)) continue;
      const validItems = Array.from(
        new Set(
          list
            .filter((item): item is string => typeof item === 'string')
            .map((item) => item.trim())
            .filter(Boolean),
        ),
      );
      if (validItems.length > 0) {
        clean[key] = validItems;
      }
    }
    return clean;
  }

  async saveHiddenNotes(hiddenNotes: HiddenNotesMap): Promise<void> {
    safeWriteJSON(KEYS.hiddenNotes, hiddenNotes);
  }

  async exportBackup(): Promise<LedgerBackupData> {
    const state = await this.loadState();
    const nowIso = new Date().toISOString();
    await this.saveLastBackupAt(nowIso);
    return {
      schemaVersion: 1,
      exportedAt: nowIso,
      lastBackupAt: nowIso,
      activeCycleId: state.activeCycleId,
      cycles: state.cycles,
      categories: state.categories,
      transactions: state.transactions,
      budgets: state.budgets,
      savingsGoals: state.savingsGoals,
      debtItems: state.debtItems,
    };
  }

  async exportTransactionsCsv(): Promise<{ csv: string; count: number }> {
    const state = await this.loadState();
    return {
      csv: buildTransactionsCsv(state.transactions, state.categories),
      count: state.transactions.length,
    };
  }

  async importBackup(backup: LedgerBackupData): Promise<LedgerState> {
    const validation = validateBackupData(backup);
    if (!validation.ok) {
      throw new Error(validation.error);
    }
    const clean = validation.data;
    const { budgets: cleanBudgets } = backfillTotalBudgetIncomeBaseline(
      clean.budgets ?? [],
    );
    const cleanSavingsGoals = clean.savingsGoals ?? [];
    const cleanDebtItems = clean.debtItems ?? [];
    const backupTimestamp = clean.lastBackupAt ?? new Date().toISOString();

    await this.saveCycles(clean.cycles);
    await this.saveCategories(clean.categories);
    await this.saveTransactions(clean.transactions);
    await this.saveBudgets(cleanBudgets);
    await this.saveSavingsGoals(cleanSavingsGoals);
    await this.saveDebtItems(cleanDebtItems);
    await this.saveActiveCycleId(clean.activeCycleId);
    await this.saveLastBackupAt(backupTimestamp);

    return {
      activeCycleId: clean.activeCycleId,
      cycles: clean.cycles,
      categories: clean.categories,
      transactions: clean.transactions,
      budgets: cleanBudgets,
      savingsGoals: cleanSavingsGoals,
      debtItems: cleanDebtItems,
      lastBackupAt: backupTimestamp,
    };
  }
}

export const ledgerStorage: StorageAdapter = new LocalStorageAdapter();

export function loadBudgets(): Promise<BudgetRule[]> {
  return ledgerStorage.loadBudgets();
}

export function saveBudgets(budgets: BudgetRule[]): Promise<void> {
  return ledgerStorage.saveBudgets(budgets);
}

export function loadSavingsGoals(): Promise<SavingsGoal[]> {
  return ledgerStorage.loadSavingsGoals();
}

export function saveSavingsGoals(goals: SavingsGoal[]): Promise<void> {
  return ledgerStorage.saveSavingsGoals(goals);
}

export function loadDebtItems(): Promise<DebtItem[]> {
  return ledgerStorage.loadDebtItems();
}

export function saveDebtItems(items: DebtItem[]): Promise<void> {
  return ledgerStorage.saveDebtItems(items);
}

export function generateId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return `${prefix}_${Date.now()}_${rand}`;
}

/**
 * Reorder categories of a specific transaction type according to `orderedIds`
 * while preserving all categories of the other type in place.
 */
export function reorderCategoriesByType(
  categories: Category[],
  type: TransactionType,
  orderedIds: string[],
): Category[] {
  const byId = new Map(categories.map((c) => [c.id, c]));
  const reorderedSubset: Category[] = [];
  const used = new Set<string>();

  for (const id of orderedIds) {
    const cat = byId.get(id);
    if (cat && cat.type === type && !used.has(id)) {
      reorderedSubset.push(cat);
      used.add(id);
    }
  }

  for (const cat of categories) {
    if (cat.type === type && !used.has(cat.id)) {
      reorderedSubset.push(cat);
      used.add(cat.id);
    }
  }

  let cursor = 0;
  return categories.map((cat) =>
    cat.type === type ? reorderedSubset[cursor++] : cat,
  );
}
