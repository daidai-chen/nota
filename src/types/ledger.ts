export type TransactionType = 'expense' | 'income';

export type AppMode = 'budget' | 'simple';

export interface Category {
  id: string;
  name: string;
  type: TransactionType;
  icon: string; // Native Emoji (legacy lucide-react names resolved automatically)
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

export type BudgetPeriod = 'cycle' | 'daily' | 'weekly' | 'monthly' | 'yearly';

export interface BudgetRule {
  id: string;
  categoryId: string | null; // null 表示「总预算」，非空表示对应支出分类的 category.id
  period: BudgetPeriod; // 'cycle' 表示自定义生活费周期
  amount: number; // 单期预算上限（元，正数）
  startDay: number; // 起始日：weekly 为 1~7(周一~周日)；monthly 为 1~28；yearly 为 1~12(月)；daily/cycle 忽略
  rollover: boolean; // 是否开启结转（将上期结余或超支顺延计入本期可用额度）
  customStartDate?: string; // 自定义周期开始日期 "YYYY-MM-DD"（period === 'cycle' 时优先使用）
  customEndDate?: string; // 自定义周期结束日期 "YYYY-MM-DD"（period === 'cycle' 时优先使用）
  incomeBaselineAt?: number; // 毫秒级时间戳，仅用于总预算规则追踪新增待分配收入
  createdAt: number;
}

export interface SavingsRecord {
  id: string;
  type: 'deposit' | 'withdraw';
  amount: number;
  date: string; // "YYYY-MM-DD"
  note?: string;
  createdAt: number;
}

export interface SavingsGoal {
  id: string;
  name: string;
  emoji: string;
  targetAmount: number;
  deadline?: string; // optional "YYYY-MM-DD"
  records: SavingsRecord[];
  createdAt: number;
}

export type DebtDirection = 'payable' | 'receivable';

export type DebtMode = 'installment' | 'flexible';

export interface DebtRecord {
  id: string;
  amount: number;
  date: string; // "YYYY-MM-DD"
  installmentNumber?: number;
  note?: string;
  linkedTransactionId?: string;
  createdAt: number;
}

export interface DebtItem {
  id: string;
  direction: DebtDirection;
  mode: DebtMode;
  name: string;
  emoji: string;
  totalAmount: number;
  totalInstallments?: number;
  initialPaidInstallments?: number;
  dueDay?: number; // 1~31
  dueDate?: string; // optional "YYYY-MM-DD"
  records: DebtRecord[];
  createdAt: number;
}

export interface LedgerBackupData {
  schemaVersion: 1;
  exportedAt: string;
  lastBackupAt?: string;
  mode?: AppMode; // V5.4 及以前遗留字段，导入时向下兼容安全忽略
  activeCycleId: string | null;
  cycles: BudgetCycle[];
  categories: Category[];
  transactions: Transaction[];
  budgets?: BudgetRule[];
  savingsGoals?: SavingsGoal[];
  debtItems?: DebtItem[];
}

export interface LedgerState {
  activeCycleId: string | null;
  cycles: BudgetCycle[];
  categories: Category[];
  transactions: Transaction[];
  budgets: BudgetRule[];
  savingsGoals: SavingsGoal[];
  debtItems: DebtItem[];
  lastBackupAt?: string;
}

export const DEFAULT_CATEGORIES: Category[] = [
  // Default expense categories (24)
  { id: 'cat_exp_food', name: '餐饮', type: 'expense', icon: '🍴', isDefault: true },
  { id: 'cat_exp_beverage', name: '饮料', type: 'expense', icon: '🥤', isDefault: true },
  { id: 'cat_exp_drink', name: '奶茶咖啡', type: 'expense', icon: '☕', isDefault: true },
  { id: 'cat_exp_snack', name: '零食', type: 'expense', icon: '🍪', isDefault: true },
  { id: 'cat_exp_fruit', name: '水果', type: 'expense', icon: '🥑', isDefault: true },
  { id: 'cat_exp_social', name: '社交聚会', type: 'expense', icon: '🍻', isDefault: true },
  { id: 'cat_exp_fun', name: '娱乐', type: 'expense', icon: '🎟️', isDefault: true },
  { id: 'cat_exp_transport', name: '交通', type: 'expense', icon: '🚄', isDefault: true },
  { id: 'cat_exp_telecom', name: '话费', type: 'expense', icon: '📱', isDefault: true },
  { id: 'cat_exp_subscription', name: '订阅', type: 'expense', icon: '🔗', isDefault: true },
  { id: 'cat_exp_utilities', name: '水电燃气', type: 'expense', icon: '⚡', isDefault: true },
  { id: 'cat_exp_haircut', name: '个人护理', type: 'expense', icon: '✂️', isDefault: true },
  { id: 'cat_exp_medical', name: '医疗保健', type: 'expense', icon: '💊', isDefault: true },
  { id: 'cat_exp_daily', name: '日用杂货', type: 'expense', icon: '🧻', isDefault: true },
  { id: 'cat_exp_shopping', name: '购物', type: 'expense', icon: '🛍️', isDefault: true },
  { id: 'cat_exp_clothes', name: '服装', type: 'expense', icon: '👕', isDefault: true },
  { id: 'cat_exp_beauty', name: '美妆', type: 'expense', icon: '💄', isDefault: true },
  { id: 'cat_exp_repay', name: '还款', type: 'expense', icon: '💰', isDefault: true },
  { id: 'cat_exp_housing', name: '房租', type: 'expense', icon: '🔑', isDefault: true },
  { id: 'cat_exp_gift', name: '礼物', type: 'expense', icon: '🎁', isDefault: true },
  { id: 'cat_exp_grocery', name: '食材采购', type: 'expense', icon: '🌽', isDefault: true },
  { id: 'cat_exp_fitness', name: '健身', type: 'expense', icon: '🏋️', isDefault: true },
  { id: 'cat_exp_travel', name: '旅行', type: 'expense', icon: '✈️', isDefault: true },
  { id: 'cat_exp_other', name: '其他', type: 'expense', icon: '📦', isDefault: true },

  // Default income categories (8)
  { id: 'cat_inc_salary', name: '工资', type: 'income', icon: '💼', isDefault: true },
  { id: 'cat_inc_allowance', name: '生活费', type: 'income', icon: '💳', isDefault: true },
  { id: 'cat_inc_parttime', name: '兼职副业', type: 'income', icon: '🛠️', isDefault: true },
  { id: 'cat_inc_bonus', name: '奖金', type: 'income', icon: '🏆', isDefault: true },
  { id: 'cat_inc_redpacket', name: '红包', type: 'income', icon: '🧧', isDefault: true },
  { id: 'cat_inc_invest', name: '理财收益', type: 'income', icon: '📈', isDefault: true },
  { id: 'cat_inc_refund', name: '退款报销', type: 'income', icon: '🔄', isDefault: true },
  { id: 'cat_inc_other', name: '其他收入', type: 'income', icon: '🪙', isDefault: true },
];
