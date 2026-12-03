import { describe, expect, it } from 'vitest';
import {
  DEFAULT_CATEGORIES,
  type Category,
  type Transaction,
} from '../types/ledger';
import {
  CATEGORY_ICON_MAP,
  SELECTABLE_ICON_NAMES,
  resolveCategoryIcon,
} from '../utils/icons';
import {
  buildTransactionsCsv,
  escapeCsvCell,
  migrateCategoriesFoodSoupFix,
  migrateCategoriesV534,
  migrateCategoriesV534OrderFix,
  reorderCategoriesByType,
} from './storage';

describe('CSV export serialization', () => {
  it('escapes commas, double quotes, and newlines per RFC 4180', () => {
    expect(escapeCsvCell('普通备注')).toBe('普通备注');
    expect(escapeCsvCell('黄焖鸡,加饭')).toBe('"黄焖鸡,加饭"');
    expect(escapeCsvCell('说"你好"')).toBe('"说""你好"""');
    expect(escapeCsvCell('第一行\n第二行')).toBe('"第一行\n第二行"');
  });

  it('prepends UTF-8 BOM, sorts by date desc & createdAt desc, signs expenses negative, and falls back deleted categories', () => {
    const txs: Transaction[] = [
      {
        id: 'tx_old',
        type: 'income',
        amount: 200,
        categoryId: 'cat_inc_parttime',
        note: '家教,2小时',
        date: '2026-11-20',
        createdAt: new Date(2026, 10, 20, 18, 5).getTime(),
      },
      {
        id: 'tx_mid',
        type: 'expense',
        amount: 25,
        categoryId: 'cat_exp_food',
        note: '午饭 "套餐"',
        date: '2026-12-02',
        createdAt: new Date(2026, 11, 2, 12, 30).getTime(),
      },
      {
        id: 'tx_latest',
        type: 'expense',
        amount: 18.5,
        categoryId: 'cat_deleted_id',
        note: '',
        date: '2026-12-02',
        createdAt: new Date(2026, 11, 2, 15, 8).getTime(),
      },
    ];

    const csv = buildTransactionsCsv(txs, DEFAULT_CATEGORIES);
    expect(csv.startsWith('\uFEFF')).toBe(true);

    const lines = csv.slice(1).split('\r\n');
    expect(lines).toEqual([
      '日期,时间,收支类型,分类,金额,备注',
      '2026-12-02,15:08,支出,未分类,-18.50,',
      '2026-12-02,12:30,支出,餐饮,-25.00,"午饭 ""套餐"""',
      '2026-11-20,18:05,收入,兼职副业,200.00,"家教,2小时"',
    ]);
  });
});

describe('V5.3.4 category defaults, icon compatibility, migration, and reordering', () => {
  it('provides 25 default expense categories and 8 default income categories with valid icons', () => {
    const expenses = DEFAULT_CATEGORIES.filter((c) => c.type === 'expense');
    const incomes = DEFAULT_CATEGORIES.filter((c) => c.type === 'income');

    expect(expenses).toHaveLength(25);
    expect(incomes).toHaveLength(8);
    expect(SELECTABLE_ICON_NAMES.length).toBeGreaterThanOrEqual(40);
    expect(SELECTABLE_ICON_NAMES[0]).toBe('Soup');
    expect(expenses.find((c) => c.id === 'cat_exp_food')?.icon).toBe('Soup');
    expect(resolveCategoryIcon('Utensils')).toBe(CATEGORY_ICON_MAP.Utensils);
    expect(resolveCategoryIcon('Soup')).toBe(CATEGORY_ICON_MAP.Soup);

    // V5.3.4 order & naming invariants: 话费 -> 订阅 -> 学习书籍, 其他 last
    const expenseNames = expenses.map((c) => c.name);
    const telecomIdx = expenseNames.indexOf('话费');
    const subIdx = expenseNames.indexOf('订阅');
    const studyIdx = expenseNames.indexOf('学习书籍');
    expect(telecomIdx).toBeGreaterThan(-1);
    expect(subIdx).toBe(telecomIdx + 1);
    expect(studyIdx).toBe(subIdx + 1);
    expect(expenseNames[expenseNames.length - 1]).toBe('其他');
    expect(expenseNames).not.toContain('话费网络');
    expect(expenseNames).not.toContain('App 订阅');

    for (const cat of DEFAULT_CATEGORIES) {
      expect(CATEGORY_ICON_MAP[cat.icon]).toBeDefined();
    }

    // Legacy icon names remain resolvable, and unknown names fall back safely to Tag
    expect(resolveCategoryIcon('CircleEllipsis')).toBe(
      CATEGORY_ICON_MAP.CircleEllipsis,
    );
    expect(resolveCategoryIcon('PlusCircle')).toBe(
      CATEGORY_ICON_MAP.PlusCircle,
    );
    expect(resolveCategoryIcon('NonExistentLegacyIcon')).toBe(
      CATEGORY_ICON_MAP.Tag,
    );
  });

  it('migrates legacy categories losslessly: preserves IDs & custom names, upgrades legacy icons, and appends missing defaults deduplicated by id and name', () => {
    const legacyStored: Category[] = [
      { id: 'cat_exp_food', name: '餐饮', type: 'expense', icon: 'Utensils', isDefault: true },
      { id: 'cat_exp_drink', name: '零食饮料', type: 'expense', icon: 'Coffee', isDefault: true },
      { id: 'cat_exp_transport', name: '交通', type: 'expense', icon: 'Bus', isDefault: true },
      { id: 'cat_exp_shopping', name: '购物', type: 'expense', icon: 'ShoppingBag', isDefault: true },
      { id: 'cat_exp_daily', name: '日用', type: 'expense', icon: 'Home', isDefault: true },
      { id: 'cat_exp_fun', name: '娱乐', type: 'expense', icon: 'Gamepad2', isDefault: true },
      { id: 'cat_exp_study', name: '学习', type: 'expense', icon: 'BookOpen', isDefault: true },
      { id: 'cat_exp_other', name: '其他', type: 'expense', icon: 'CircleEllipsis', isDefault: true },
      // User already created a custom category with the same name as a new V5.3.4 default
      { id: 'cat_custom_pet', name: '宠物', type: 'expense', icon: 'Heart' },
      { id: 'cat_inc_allowance', name: '生活费补充', type: 'income', icon: 'Wallet', isDefault: true },
      { id: 'cat_inc_parttime', name: '兼职', type: 'income', icon: 'Briefcase', isDefault: true },
      { id: 'cat_inc_redpacket', name: '红包', type: 'income', icon: 'Gift', isDefault: true },
      { id: 'cat_inc_refund', name: '退款', type: 'income', icon: 'RotateCcw', isDefault: true },
      { id: 'cat_inc_other', name: '其他收入', type: 'income', icon: 'PlusCircle', isDefault: true },
    ];

    const migrated = migrateCategoriesV534(legacyStored);
    const byId = new Map(migrated.map((c) => [c.id, c]));

    // Existing IDs & user-visible names preserved
    expect(byId.get('cat_exp_drink')?.name).toBe('零食饮料');
    expect(byId.get('cat_custom_pet')?.icon).toBe('Heart');

    // Legacy default icons upgraded to V5.3.4 high-recognition icons
    expect(byId.get('cat_exp_food')?.icon).toBe('Soup');
    expect(byId.get('cat_exp_transport')?.icon).toBe('Car');
    expect(byId.get('cat_exp_daily')?.icon).toBe('ShoppingBasket');
    expect(byId.get('cat_exp_fun')?.icon).toBe('Popcorn');
    expect(byId.get('cat_exp_other')?.icon).toBe('MoreHorizontal');
    expect(byId.get('cat_inc_allowance')?.icon).toBe('Banknote');
    expect(byId.get('cat_inc_other')?.icon).toBe('Coins');

    // No duplicate '宠物' category added (deduplicated by type + name)
    const petCats = migrated.filter(
      (c) => c.type === 'expense' && c.name === '宠物',
    );
    expect(petCats).toHaveLength(1);
    expect(petCats[0].id).toBe('cat_custom_pet');

    // Missing new defaults appended (e.g. 水电燃气, 工资, 理财收益)
    expect(migrated.some((c) => c.id === 'cat_exp_utilities')).toBe(true);
    expect(migrated.some((c) => c.id === 'cat_inc_salary')).toBe(true);
    expect(migrated.some((c) => c.id === 'cat_inc_invest')).toBe(true);

    // Total counts: 25 expense + 8 income (with custom '宠物' taking the slot of default '宠物')
    expect(migrated.filter((c) => c.type === 'expense')).toHaveLength(25);
    expect(migrated.filter((c) => c.type === 'income')).toHaveLength(8);

    // Idempotent if invoked again
    expect(migrateCategoriesV534(migrated)).toEqual(migrated);
  });

  it('reorders categories of one transaction type without altering the other type', () => {
    const sample: Category[] = [
      { id: 'e1', name: '餐饮', type: 'expense', icon: 'Utensils' },
      { id: 'e2', name: '交通', type: 'expense', icon: 'Car' },
      { id: 'i1', name: '工资', type: 'income', icon: 'Wallet' },
      { id: 'e3', name: '购物', type: 'expense', icon: 'ShoppingBag' },
      { id: 'i2', name: '奖金', type: 'income', icon: 'Award' },
    ];

    const reordered = reorderCategoriesByType(sample, 'expense', [
      'e3',
      'e1',
      'e2',
    ]);

    expect(
      reordered.filter((c) => c.type === 'expense').map((c) => c.id),
    ).toEqual(['e3', 'e1', 'e2']);
    expect(
      reordered.filter((c) => c.type === 'income').map((c) => c.id),
    ).toEqual(['i1', 'i2']);
  });

  it('applies one-time V5.3.4 order fix losslessly: renames 话费网络/App订阅, places 话费->订阅 before 学习/学习书籍, and moves 其他 last while preserving IDs', () => {
    const stored: Category[] = [
      { id: 'cat_exp_food', name: '餐饮', type: 'expense', icon: 'Utensils', isDefault: true },
      { id: 'cat_exp_other', name: '其他', type: 'expense', icon: 'MoreHorizontal', isDefault: true },
      { id: 'cat_exp_study', name: '学习', type: 'expense', icon: 'BookOpen', isDefault: true },
      { id: 'cat_inc_salary', name: '工资', type: 'income', icon: 'Wallet', isDefault: true },
      { id: 'cat_exp_telecom', name: '话费网络', type: 'expense', icon: 'Smartphone', isDefault: true },
      { id: 'cat_exp_subscription', name: 'App 订阅', type: 'expense', icon: 'Layers', isDefault: true },
      { id: 'cat_exp_pet', name: '宠物', type: 'expense', icon: 'PawPrint', isDefault: true },
      { id: 'cat_inc_other', name: '其他收入', type: 'income', icon: 'Coins', isDefault: true },
    ];

    const fixed = migrateCategoriesV534OrderFix(stored);
    const fixedExpenses = fixed.filter((c) => c.type === 'expense');
    const fixedIncomes = fixed.filter((c) => c.type === 'income');

    // Original IDs strictly preserved
    expect(fixedExpenses.map((c) => ({ id: c.id, name: c.name }))).toEqual([
      { id: 'cat_exp_food', name: '餐饮' },
      { id: 'cat_exp_telecom', name: '话费' },
      { id: 'cat_exp_subscription', name: '订阅' },
      { id: 'cat_exp_study', name: '学习' },
      { id: 'cat_exp_pet', name: '宠物' },
      { id: 'cat_exp_other', name: '其他' },
    ]);

    // Income categories untouched and preserved in place
    expect(fixedIncomes).toEqual([
      { id: 'cat_inc_salary', name: '工资', type: 'income', icon: 'Wallet', isDefault: true },
      { id: 'cat_inc_other', name: '其他收入', type: 'income', icon: 'Coins', isDefault: true },
    ]);
    expect(fixed[3].id).toBe('cat_inc_salary');
    expect(fixed[7].id).toBe('cat_inc_other');

    // Also supports 'App订阅' (no space) and '学习书籍'
    const variant: Category[] = [
      { id: 'c1', name: 'App订阅', type: 'expense', icon: 'Layers' },
      { id: 'c2', name: '其他', type: 'expense', icon: 'MoreHorizontal' },
      { id: 'c3', name: '话费网络', type: 'expense', icon: 'Smartphone' },
      { id: 'c4', name: '学习书籍', type: 'expense', icon: 'BookOpen' },
    ];
    expect(
      migrateCategoriesV534OrderFix(variant).map((c) => ({
        id: c.id,
        name: c.name,
      })),
    ).toEqual([
      { id: 'c3', name: '话费' },
      { id: 'c1', name: '订阅' },
      { id: 'c4', name: '学习书籍' },
      { id: 'c2', name: '其他' },
    ]);

    // Idempotent
    expect(migrateCategoriesV534OrderFix(fixed)).toEqual(fixed);
  });

  it('migrates expense category 餐饮 from Utensils to Soup losslessly while preserving original IDs and custom icons', () => {
    const stored: Category[] = [
      { id: 'cat_exp_food', name: '餐饮', type: 'expense', icon: 'Utensils', isDefault: true },
      { id: 'cat_custom_food', name: '餐饮', type: 'expense', icon: 'Coffee' },
      { id: 'cat_exp_other', name: '其他', type: 'expense', icon: 'MoreHorizontal', isDefault: true },
      { id: 'cat_inc_food', name: '餐饮', type: 'income', icon: 'Utensils' },
    ];

    const fixed = migrateCategoriesFoodSoupFix(stored);

    expect(fixed).toEqual([
      { id: 'cat_exp_food', name: '餐饮', type: 'expense', icon: 'Soup', isDefault: true },
      { id: 'cat_custom_food', name: '餐饮', type: 'expense', icon: 'Coffee' },
      { id: 'cat_exp_other', name: '其他', type: 'expense', icon: 'MoreHorizontal', isDefault: true },
      { id: 'cat_inc_food', name: '餐饮', type: 'income', icon: 'Utensils' },
    ]);

    // Idempotent
    expect(migrateCategoriesFoodSoupFix(fixed)).toBe(fixed);
  });
});
