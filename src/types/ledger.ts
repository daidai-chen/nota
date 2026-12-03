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
  // Default expense categories (25)
  { id: 'cat_exp_food', name: '餐饮', type: 'expense', icon: 'Utensils', isDefault: true },
  { id: 'cat_exp_drink', name: '饮品咖啡', type: 'expense', icon: 'Coffee', isDefault: true },
  { id: 'cat_exp_snack', name: '零食', type: 'expense', icon: 'Cookie', isDefault: true },
  { id: 'cat_exp_fruit', name: '水果', type: 'expense', icon: 'Apple', isDefault: true },
  { id: 'cat_exp_transport', name: '交通', type: 'expense', icon: 'Car', isDefault: true },
  { id: 'cat_exp_daily', name: '日用品', type: 'expense', icon: 'ShoppingBasket', isDefault: true },
  { id: 'cat_exp_shopping', name: '购物', type: 'expense', icon: 'ShoppingBag', isDefault: true },
  { id: 'cat_exp_clothes', name: '服饰', type: 'expense', icon: 'Shirt', isDefault: true },
  { id: 'cat_exp_haircut', name: '理发', type: 'expense', icon: 'Scissors', isDefault: true },
  { id: 'cat_exp_beauty', name: '美容护肤', type: 'expense', icon: 'Sparkles', isDefault: true },
  { id: 'cat_exp_housing', name: '住房', type: 'expense', icon: 'Home', isDefault: true },
  { id: 'cat_exp_utilities', name: '水电燃气', type: 'expense', icon: 'Zap', isDefault: true },
  { id: 'cat_exp_telecom', name: '话费网络', type: 'expense', icon: 'Smartphone', isDefault: true },
  { id: 'cat_exp_subscription', name: 'App 订阅', type: 'expense', icon: 'Layers', isDefault: true },
  { id: 'cat_exp_fun', name: '娱乐', type: 'expense', icon: 'Popcorn', isDefault: true },
  { id: 'cat_exp_game', name: '游戏', type: 'expense', icon: 'Gamepad2', isDefault: true },
  { id: 'cat_exp_social', name: '社交聚会', type: 'expense', icon: 'Wine', isDefault: true },
  { id: 'cat_exp_fitness', name: '运动健身', type: 'expense', icon: 'Dumbbell', isDefault: true },
  { id: 'cat_exp_medical', name: '医疗健康', type: 'expense', icon: 'HeartPulse', isDefault: true },
  { id: 'cat_exp_study', name: '学习书籍', type: 'expense', icon: 'BookOpen', isDefault: true },
  { id: 'cat_exp_digital', name: '数码产品', type: 'expense', icon: 'Laptop', isDefault: true },
  { id: 'cat_exp_gift', name: '礼物红包', type: 'expense', icon: 'Gift', isDefault: true },
  { id: 'cat_exp_travel', name: '旅行', type: 'expense', icon: 'Plane', isDefault: true },
  { id: 'cat_exp_pet', name: '宠物', type: 'expense', icon: 'PawPrint', isDefault: true },
  { id: 'cat_exp_other', name: '其他', type: 'expense', icon: 'MoreHorizontal', isDefault: true },

  // Default income categories (8)
  { id: 'cat_inc_salary', name: '工资', type: 'income', icon: 'Wallet', isDefault: true },
  { id: 'cat_inc_allowance', name: '生活费', type: 'income', icon: 'Banknote', isDefault: true },
  { id: 'cat_inc_parttime', name: '兼职副业', type: 'income', icon: 'Briefcase', isDefault: true },
  { id: 'cat_inc_bonus', name: '奖金', type: 'income', icon: 'Award', isDefault: true },
  { id: 'cat_inc_redpacket', name: '红包', type: 'income', icon: 'Gift', isDefault: true },
  { id: 'cat_inc_invest', name: '理财收益', type: 'income', icon: 'TrendingUp', isDefault: true },
  { id: 'cat_inc_refund', name: '退款报销', type: 'income', icon: 'RotateCcw', isDefault: true },
  { id: 'cat_inc_other', name: '其他收入', type: 'income', icon: 'Coins', isDefault: true },
];
