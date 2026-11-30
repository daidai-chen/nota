export type TransactionType = 'expense' | 'income';

export type AppMode = 'budget' | 'simple';

export interface Category {
  id: string;
  name: string;
  type: TransactionType;
  icon: string; // lucide-react icon name, e.g. 'Utensils', 'Coffee', 'Bus'
  isDefault?: boolean;
}

export interface Transaction {
  id: string; // e.g. "tx_1732800000_abc"
  type: TransactionType;
  amount: number; // positive number, max 2 decimal places
  categoryId: string;
  note: string; // optional note, can be empty
  date: string; // local date string "YYYY-MM-DD"
  createdAt: number; // creation timestamp (ms)
}

export interface BudgetCycle {
  id: string;
  name: string; // optional name, default auto-generated like "11.28 - 12.27"
  startDate: string; // "YYYY-MM-DD"
  endDate: string; // "YYYY-MM-DD" (>= startDate)
  initialBudget: number; // initial living budget for this cycle
  createdAt: number;
}

export interface LedgerBackupData {
  schemaVersion: 1;
  exportedAt: string;
  lastBackupAt?: string;
  mode?: AppMode;
  activeCycleId: string | null;
  cycles: BudgetCycle[];
  categories: Category[];
  transactions: Transaction[];
}

export interface LedgerState {
  mode: AppMode | null;
  activeCycleId: string | null;
  cycles: BudgetCycle[];
  categories: Category[];
  transactions: Transaction[];
  lastBackupAt?: string;
}

export const DEFAULT_CATEGORIES: Category[] = [
  // Expense categories
  { id: 'cat_exp_food', name: '餐饮', type: 'expense', icon: 'Utensils', isDefault: true },
  { id: 'cat_exp_drink', name: '零食饮料', type: 'expense', icon: 'Coffee', isDefault: true },
  { id: 'cat_exp_transport', name: '交通', type: 'expense', icon: 'Bus', isDefault: true },
  { id: 'cat_exp_shopping', name: '购物', type: 'expense', icon: 'ShoppingBag', isDefault: true },
  { id: 'cat_exp_daily', name: '日用', type: 'expense', icon: 'Home', isDefault: true },
  { id: 'cat_exp_fun', name: '娱乐', type: 'expense', icon: 'Gamepad2', isDefault: true },
  { id: 'cat_exp_study', name: '学习', type: 'expense', icon: 'BookOpen', isDefault: true },
  { id: 'cat_exp_other', name: '其他', type: 'expense', icon: 'CircleEllipsis', isDefault: true },

  // Income categories
  { id: 'cat_inc_allowance', name: '生活费补充', type: 'income', icon: 'Wallet', isDefault: true },
  { id: 'cat_inc_parttime', name: '兼职', type: 'income', icon: 'Briefcase', isDefault: true },
  { id: 'cat_inc_redpacket', name: '红包', type: 'income', icon: 'Gift', isDefault: true },
  { id: 'cat_inc_refund', name: '退款', type: 'income', icon: 'RotateCcw', isDefault: true },
  { id: 'cat_inc_other', name: '其他收入', type: 'income', icon: 'PlusCircle', isDefault: true },
];
