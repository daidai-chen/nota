import {
  DEFAULT_CATEGORIES,
  type AppMode,
  type BudgetCycle,
  type Category,
  type LedgerBackupData,
  type LedgerState,
  type Transaction,
} from '../types/ledger';
import { isValidDateString, roundMoney } from '../core/budget';

const PREFIX = 'minimal_ledger_v1_';

const KEYS = {
  mode: `${PREFIX}mode`,
  cycles: `${PREFIX}cycles`,
  categories: `${PREFIX}categories`,
  transactions: `${PREFIX}transactions`,
  activeCycleId: `${PREFIX}active_cycle_id`,
  lastBackupAt: `${PREFIX}last_backup_at`,
} as const;

export interface StorageAdapter {
  loadState(): Promise<LedgerState>;
  saveMode(mode: AppMode | null): Promise<void>;
  saveCycles(cycles: BudgetCycle[]): Promise<void>;
  saveCategories(categories: Category[]): Promise<void>;
  saveTransactions(transactions: Transaction[]): Promise<void>;
  saveActiveCycleId(activeCycleId: string | null): Promise<void>;
  saveLastBackupAt(isoDate: string): Promise<void>;
  exportBackup(): Promise<LedgerBackupData>;
  importBackup(backup: LedgerBackupData): Promise<LedgerState>;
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

  let mode: AppMode | undefined;
  if (obj.mode === 'budget' || obj.mode === 'simple') {
    mode = obj.mode;
  } else if (obj.mode !== undefined && obj.mode !== null) {
    return { ok: false, error: '备份文件的 mode 字段格式无效' };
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
    },
  };
}

function parseAppMode(raw: unknown): AppMode | null {
  return raw === 'budget' || raw === 'simple' ? raw : null;
}

export class LocalStorageAdapter implements StorageAdapter {
  async loadState(): Promise<LedgerState> {
    const cycles = safeReadJSON<BudgetCycle[]>(KEYS.cycles, []);
    const storedMode = parseAppMode(safeReadJSON<unknown>(KEYS.mode, null));
    // Legacy user compatibility: no stored mode but has cycles => default to 'budget'
    const mode: AppMode | null =
      storedMode ?? (cycles.length > 0 ? 'budget' : null);

    const storedCategories = safeReadJSON<Category[] | null>(
      KEYS.categories,
      null,
    );
    const categories =
      Array.isArray(storedCategories) && storedCategories.length > 0
        ? storedCategories
        : [...DEFAULT_CATEGORIES];

    if (!storedCategories || storedCategories.length === 0) {
      try {
        safeWriteJSON(KEYS.categories, categories);
      } catch {
        // Ignore storage write failure during bootstrap
      }
    }

    const transactions = safeReadJSON<Transaction[]>(KEYS.transactions, []);
    const storedActiveId = safeReadJSON<string | null>(KEYS.activeCycleId, null);
    const activeCycleId =
      storedActiveId && cycles.some((c) => c.id === storedActiveId)
        ? storedActiveId
        : cycles[0]?.id ?? null;

    const lastBackupAt =
      safeReadJSON<string | null>(KEYS.lastBackupAt, null) ?? undefined;

    return {
      mode,
      activeCycleId,
      cycles,
      categories,
      transactions,
      lastBackupAt,
    };
  }

  async saveMode(mode: AppMode | null): Promise<void> {
    if (mode === null) {
      try {
        window.localStorage.removeItem(KEYS.mode);
      } catch {
        // Ignore removal errors
      }
      return;
    }
    safeWriteJSON(KEYS.mode, mode);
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

  async saveActiveCycleId(activeCycleId: string | null): Promise<void> {
    safeWriteJSON(KEYS.activeCycleId, activeCycleId);
  }

  async saveLastBackupAt(isoDate: string): Promise<void> {
    safeWriteJSON(KEYS.lastBackupAt, isoDate);
  }

  async exportBackup(): Promise<LedgerBackupData> {
    const state = await this.loadState();
    const nowIso = new Date().toISOString();
    await this.saveLastBackupAt(nowIso);
    return {
      schemaVersion: 1,
      exportedAt: nowIso,
      lastBackupAt: nowIso,
      ...(state.mode ? { mode: state.mode } : {}),
      activeCycleId: state.activeCycleId,
      cycles: state.cycles,
      categories: state.categories,
      transactions: state.transactions,
    };
  }

  async importBackup(backup: LedgerBackupData): Promise<LedgerState> {
    const validation = validateBackupData(backup);
    if (!validation.ok) {
      throw new Error(validation.error);
    }
    const clean = validation.data;
    const backupTimestamp = clean.lastBackupAt ?? new Date().toISOString();
    const existingMode = parseAppMode(safeReadJSON<unknown>(KEYS.mode, null));
    const resolvedMode: AppMode | null =
      clean.mode ?? (clean.cycles.length > 0 ? 'budget' : existingMode);

    await this.saveMode(resolvedMode);
    await this.saveCycles(clean.cycles);
    await this.saveCategories(clean.categories);
    await this.saveTransactions(clean.transactions);
    await this.saveActiveCycleId(clean.activeCycleId);
    await this.saveLastBackupAt(backupTimestamp);

    return {
      mode: resolvedMode,
      activeCycleId: clean.activeCycleId,
      cycles: clean.cycles,
      categories: clean.categories,
      transactions: clean.transactions,
      lastBackupAt: backupTimestamp,
    };
  }
}

export const ledgerStorage: StorageAdapter = new LocalStorageAdapter();

export function generateId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return `${prefix}_${Date.now()}_${rand}`;
}
