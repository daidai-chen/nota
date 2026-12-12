import { describe, expect, it } from 'vitest';
import {
  DEFAULT_CATEGORIES,
  type Category,
  type Transaction,
} from '../types/ledger';
import {
  CURATED_EMOJIS,
  DEFAULT_FALLBACK_EMOJI,
  LEGACY_ICON_TO_EMOJI,
  extractLatestEmoji,
  resolveCategoryEmoji,
} from '../utils/icons';
import {
  buildTransactionsCsv,
  escapeCsvCell,
  migrateCategoriesToEmoji,
  reorderCategoriesByType,
  validateBackupData,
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

describe('Emoji category defaults, icon compatibility, migration, and reordering', () => {
  it('provides exact 24 default expense categories and 8 default income categories in exact order with native Emojis', () => {
    const expenses = DEFAULT_CATEGORIES.filter((c) => c.type === 'expense');
    const incomes = DEFAULT_CATEGORIES.filter((c) => c.type === 'income');

    expect(expenses).toHaveLength(24);
    expect(incomes).toHaveLength(8);

    expect(expenses.map((c) => [c.name, c.icon])).toEqual([
      ['餐饮', '🍴'],
      ['饮料', '🥤'],
      ['奶茶咖啡', '☕'],
      ['零食', '🍪'],
      ['水果', '🥑'],
      ['社交聚会', '🍻'],
      ['娱乐', '🎟️'],
      ['交通', '🚄'],
      ['话费', '📱'],
      ['订阅', '🔗'],
      ['水电燃气', '⚡'],
      ['个人护理', '✂️'],
      ['医疗保健', '💊'],
      ['日用杂货', '🧻'],
      ['购物', '🛍️'],
      ['服装', '👕'],
      ['美妆', '💄'],
      ['还款', '💰'],
      ['房租', '🔑'],
      ['礼物', '🎁'],
      ['食材采购', '🌽'],
      ['健身', '🏋️'],
      ['旅行', '✈️'],
      ['其他', '📦'],
    ]);

    expect(incomes.map((c) => [c.name, c.icon])).toEqual([
      ['工资', '💼'],
      ['生活费', '💳'],
      ['兼职副业', '🛠️'],
      ['奖金', '🏆'],
      ['红包', '🧧'],
      ['理财收益', '📈'],
      ['退款报销', '🔄'],
      ['其他收入', '🪙'],
    ]);

    // Curated Emoji grid: 64~80 unique Emojis covering all 24+8 defaults
    expect(CURATED_EMOJIS.length).toBeGreaterThanOrEqual(64);
    expect(CURATED_EMOJIS.length).toBeLessThanOrEqual(80);
    expect(new Set(CURATED_EMOJIS).size).toBe(CURATED_EMOJIS.length);
    for (const cat of DEFAULT_CATEGORIES) {
      expect(CURATED_EMOJIS).toContain(cat.icon);
    }
  });

  it('resolves native Emojis, maps legacy lucide-react icon names, extracts single graphemes, and falls back to 📦', () => {
    // Native Emojis (including VS16, ZWJ, and flags)
    expect(resolveCategoryEmoji('🥑')).toBe('🥑');
    expect(resolveCategoryEmoji('🛍️')).toBe('🛍️');
    expect(resolveCategoryEmoji('🏋️')).toBe('🏋️');
    expect(resolveCategoryEmoji('🎟️')).toBe('🎟️');
    expect(resolveCategoryEmoji('👨‍👩‍👧‍👦')).toBe('👨‍👩‍👧‍👦');
    expect(resolveCategoryEmoji('🇨🇳')).toBe('🇨🇳');

    // Legacy lucide-react icon names
    expect(resolveCategoryEmoji('Soup')).toBe('🍴');
    expect(resolveCategoryEmoji('Utensils')).toBe('🍴');
    expect(resolveCategoryEmoji('Coffee')).toBe('☕');
    expect(resolveCategoryEmoji('CupSoda')).toBe('🥤');
    expect(resolveCategoryEmoji('Cookie')).toBe('🍪');
    expect(resolveCategoryEmoji('Apple')).toBe('🥑');
    expect(resolveCategoryEmoji('Wine')).toBe('🍻');
    expect(resolveCategoryEmoji('Popcorn')).toBe('🎟️');
    expect(resolveCategoryEmoji('Gamepad2')).toBe('🎟️');
    expect(resolveCategoryEmoji('Car')).toBe('🚄');
    expect(resolveCategoryEmoji('TrainFront')).toBe('🚄');
    expect(resolveCategoryEmoji('Smartphone')).toBe('📱');
    expect(resolveCategoryEmoji('Layers')).toBe('🔗');
    expect(resolveCategoryEmoji('Zap')).toBe('⚡');
    expect(resolveCategoryEmoji('Scissors')).toBe('✂️');
    expect(resolveCategoryEmoji('HeartPulse')).toBe('💊');
    expect(resolveCategoryEmoji('Pill')).toBe('💊');
    expect(resolveCategoryEmoji('ShoppingBasket')).toBe('🧻');
    expect(resolveCategoryEmoji('ShoppingBag')).toBe('🛍️');
    expect(resolveCategoryEmoji('Shirt')).toBe('👕');
    expect(resolveCategoryEmoji('Sparkles')).toBe('💄');
    expect(resolveCategoryEmoji('Home')).toBe('🔑');
    expect(resolveCategoryEmoji('Gift')).toBe('🎁');
    expect(resolveCategoryEmoji('Dumbbell')).toBe('🏋️');
    expect(resolveCategoryEmoji('Plane')).toBe('✈️');
    expect(resolveCategoryEmoji('Wallet')).toBe('💼');
    expect(resolveCategoryEmoji('Banknote')).toBe('💳');
    expect(resolveCategoryEmoji('Briefcase')).toBe('🛠️');
    expect(resolveCategoryEmoji('Award')).toBe('🏆');
    expect(resolveCategoryEmoji('TrendingUp')).toBe('📈');
    expect(resolveCategoryEmoji('RotateCcw')).toBe('🔄');
    expect(resolveCategoryEmoji('Coins')).toBe('🪙');
    expect(resolveCategoryEmoji('MoreHorizontal')).toBe('📦');
    expect(resolveCategoryEmoji('Package')).toBe('📦');
    expect(resolveCategoryEmoji('Tag')).toBe('📦');

    // Every entry in LEGACY_ICON_TO_EMOJI resolves cleanly
    for (const [legacyName, expectedEmoji] of Object.entries(
      LEGACY_ICON_TO_EMOJI,
    )) {
      expect(resolveCategoryEmoji(legacyName)).toBe(expectedEmoji);
    }

    // Empty / invalid / unknown strings safely fall back to DEFAULT_FALLBACK_EMOJI ('📦')
    expect(resolveCategoryEmoji('')).toBe(DEFAULT_FALLBACK_EMOJI);
    expect(resolveCategoryEmoji('   ')).toBe(DEFAULT_FALLBACK_EMOJI);
    expect(resolveCategoryEmoji(null)).toBe(DEFAULT_FALLBACK_EMOJI);
    expect(resolveCategoryEmoji(undefined)).toBe(DEFAULT_FALLBACK_EMOJI);
    expect(resolveCategoryEmoji('NonExistentLegacyIcon')).toBe(
      DEFAULT_FALLBACK_EMOJI,
    );
    expect(resolveCategoryEmoji('plain text 123')).toBe(DEFAULT_FALLBACK_EMOJI);

    // Single Emoji grapheme extraction from user keyboard input
    expect(extractLatestEmoji('🍜')).toBe('🍜');
    expect(extractLatestEmoji('🍜🍕')).toBe('🍕');
    expect(extractLatestEmoji('abc 🛍️ def')).toBe('🛍️');
    expect(extractLatestEmoji('🍕🏋️')).toBe('🏋️');
    expect(extractLatestEmoji('🎟️')).toBe('🎟️');
    expect(extractLatestEmoji('hello 123')).toBeNull();
    expect(extractLatestEmoji('')).toBeNull();
  });

  it('migrates legacy categories to Emoji losslessly: preserves all IDs, aligns renamed defaults, backfills missing defaults deduplicated by name, and keeps 其他 last', () => {
    const legacyStored: Category[] = [
      { id: 'cat_exp_food', name: '餐饮', type: 'expense', icon: 'Soup', isDefault: true },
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
      { id: 'cat_exp_fun', name: '娱乐', type: 'expense', icon: 'Popcorn', isDefault: true },
      { id: 'cat_exp_game', name: '游戏', type: 'expense', icon: 'Gamepad2', isDefault: true },
      { id: 'cat_exp_social', name: '社交聚会', type: 'expense', icon: 'Wine', isDefault: true },
      { id: 'cat_exp_fitness', name: '运动健身', type: 'expense', icon: 'Dumbbell', isDefault: true },
      { id: 'cat_exp_medical', name: '医疗健康', type: 'expense', icon: 'HeartPulse', isDefault: true },
      { id: 'cat_exp_telecom', name: '话费', type: 'expense', icon: 'Smartphone', isDefault: true },
      { id: 'cat_exp_subscription', name: '订阅', type: 'expense', icon: 'Layers', isDefault: true },
      { id: 'cat_exp_study', name: '学习书籍', type: 'expense', icon: 'BookOpen', isDefault: true },
      { id: 'cat_exp_digital', name: '数码产品', type: 'expense', icon: 'Laptop', isDefault: true },
      { id: 'cat_exp_gift', name: '礼物红包', type: 'expense', icon: 'Gift', isDefault: true },
      { id: 'cat_exp_travel', name: '旅行', type: 'expense', icon: 'Plane', isDefault: true },
      { id: 'cat_exp_pet', name: '宠物', type: 'expense', icon: 'PawPrint', isDefault: true },
      { id: 'cat_exp_other', name: '其他', type: 'expense', icon: 'MoreHorizontal', isDefault: true },
      // User already created a custom '饮料' category and a custom '猫粮' category
      { id: 'cat_custom_bev', name: '饮料', type: 'expense', icon: 'CupSoda' },
      { id: 'cat_custom_catfood', name: '猫粮', type: 'expense', icon: 'UnknownIconName' },
      // Legacy income categories
      { id: 'cat_inc_salary', name: '工资', type: 'income', icon: 'Wallet', isDefault: true },
      { id: 'cat_inc_allowance', name: '生活费', type: 'income', icon: 'Banknote', isDefault: true },
      { id: 'cat_inc_parttime', name: '兼职副业', type: 'income', icon: 'Briefcase', isDefault: true },
      { id: 'cat_inc_bonus', name: '奖金', type: 'income', icon: 'Award', isDefault: true },
      { id: 'cat_inc_redpacket', name: '红包', type: 'income', icon: 'Gift', isDefault: true },
      { id: 'cat_inc_invest', name: '理财收益', type: 'income', icon: 'TrendingUp', isDefault: true },
      { id: 'cat_inc_refund', name: '退款报销', type: 'income', icon: 'RotateCcw', isDefault: true },
      { id: 'cat_inc_other', name: '其他收入', type: 'income', icon: 'Coins', isDefault: true },
    ];

    const migrated = migrateCategoriesToEmoji(legacyStored);
    const byId = new Map(migrated.map((c) => [c.id, c]));

    // Every original category ID is strictly preserved (100% tx & budget compatibility)
    for (const orig of legacyStored) {
      expect(byId.has(orig.id)).toBe(true);
    }

    // Legacy renamed defaults keep their original IDs and get aligned names & Emojis
    expect(byId.get('cat_exp_drink')).toMatchObject({ name: '奶茶咖啡', icon: '☕' });
    expect(byId.get('cat_exp_daily')).toMatchObject({ name: '日用杂货', icon: '🧻' });
    expect(byId.get('cat_exp_clothes')).toMatchObject({ name: '服装', icon: '👕' });
    expect(byId.get('cat_exp_haircut')).toMatchObject({ name: '个人护理', icon: '✂️' });
    expect(byId.get('cat_exp_medical')).toMatchObject({ name: '医疗保健', icon: '💊' });
    expect(byId.get('cat_exp_beauty')).toMatchObject({ name: '美妆', icon: '💄' });
    expect(byId.get('cat_exp_housing')).toMatchObject({ name: '房租', icon: '🔑' });
    expect(byId.get('cat_exp_gift')).toMatchObject({ name: '礼物', icon: '🎁' });
    expect(byId.get('cat_exp_fitness')).toMatchObject({ name: '健身', icon: '🏋️' });

    // Income 红包 upgraded from legacy 'Gift' to '🧧'
    expect(byId.get('cat_inc_redpacket')).toMatchObject({ name: '红包', icon: '🧧' });

    // Custom '饮料' deduplicated (reused original ID, no duplicate added)
    const bevCats = migrated.filter((c) => c.type === 'expense' && c.name === '饮料');
    expect(bevCats).toHaveLength(1);
    expect(bevCats[0].id).toBe('cat_custom_bev');
    expect(bevCats[0].icon).toBe('🥤');

    // Missing new defaults backfilled ('还款', '食材采购')
    expect(migrated.some((c) => c.name === '还款' && c.icon === '💰')).toBe(true);
    expect(migrated.some((c) => c.name === '食材采购' && c.icon === '🌽')).toBe(true);

    // Retired defaults & custom categories preserved with converted/fallback Emojis before '其他'
    expect(byId.get('cat_exp_game')?.icon).toBe('🎟️');
    expect(byId.get('cat_exp_study')?.icon).toBe('📚');
    expect(byId.get('cat_exp_digital')?.icon).toBe('💻');
    expect(byId.get('cat_exp_pet')?.icon).toBe('🐾');
    expect(byId.get('cat_custom_catfood')?.icon).toBe('📦');

    const migratedExpenses = migrated.filter((c) => c.type === 'expense');
    // '其他' remains strictly last in expenses
    expect(migratedExpenses[migratedExpenses.length - 1].id).toBe('cat_exp_other');
    // First 23 items follow the new default order (before retired/custom + 其他)
    expect(migratedExpenses.slice(0, 23).map((c) => c.name)).toEqual(
      DEFAULT_CATEGORIES.filter((c) => c.type === 'expense')
        .slice(0, 23)
        .map((c) => c.name),
    );

    const migratedIncomes = migrated.filter((c) => c.type === 'income');
    expect(migratedIncomes.map((c) => [c.name, c.icon])).toEqual(
      DEFAULT_CATEGORIES.filter((c) => c.type === 'income').map((c) => [
        c.name,
        c.icon,
      ]),
    );

    // Idempotent if invoked again
    expect(migrateCategoriesToEmoji(migrated)).toEqual(migrated);
  });

  it('validates legacy JSON backups containing lucide-react icon names losslessly', () => {
    const legacyBackup = {
      schemaVersion: 1,
      exportedAt: '2026-10-01T10:00:00.000Z',
      activeCycleId: null,
      cycles: [],
      categories: [
        { id: 'cat_exp_food', name: '餐饮', type: 'expense', icon: 'Utensils', isDefault: true },
        { id: 'cat_exp_other', name: '其他', type: 'expense', icon: 'CircleEllipsis', isDefault: true },
      ],
      transactions: [
        {
          id: 'tx_legacy_1',
          type: 'expense',
          amount: 28,
          categoryId: 'cat_exp_food',
          note: '拉面',
          date: '2026-10-01',
          createdAt: 1_700_000_000_000,
        },
      ],
    };

    const result = validateBackupData(legacyBackup);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(resolveCategoryEmoji(result.data.categories[0].icon)).toBe('🍴');
      expect(resolveCategoryEmoji(result.data.categories[1].icon)).toBe('📦');
    }
  });

  it('reorders categories of one transaction type without altering the other type', () => {
    const sample: Category[] = [
      { id: 'e1', name: '餐饮', type: 'expense', icon: '🍴' },
      { id: 'e2', name: '交通', type: 'expense', icon: '🚄' },
      { id: 'i1', name: '工资', type: 'income', icon: '💼' },
      { id: 'e3', name: '购物', type: 'expense', icon: '🛍️' },
      { id: 'i2', name: '奖金', type: 'income', icon: '🏆' },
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

  it('ignores legacy excludeFromPace fields cleanly while remaining 100% compatible with old backups', () => {
    const backup = {
      schemaVersion: 1,
      exportedAt: '2026-12-11T10:00:00.000Z',
      activeCycleId: null,
      cycles: [],
      categories: DEFAULT_CATEGORIES,
      transactions: [],
      budgets: [
        {
          id: 'b_total_legacy',
          categoryId: null,
          period: 'monthly',
          amount: 3000,
          startDay: 1,
          rollover: false,
          excludeFromPace: true,
          createdAt: 1_700_000_000_000,
        },
        {
          id: 'b_rent_fixed',
          categoryId: 'cat_exp_housing',
          period: 'monthly',
          amount: 1500,
          startDay: 1,
          rollover: false,
          excludeFromPace: true,
          createdAt: 1_700_000_000_001,
        },
        {
          id: 'b_food_legacy',
          categoryId: 'cat_exp_food',
          period: 'monthly',
          amount: 800,
          startDay: 1,
          rollover: true,
          createdAt: 1_700_000_000_002,
        },
      ],
    };

    const result = validateBackupData(backup);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.data.budgets).toHaveLength(3);
      expect(result.data.budgets?.[1].amount).toBe(1500);
      expect('excludeFromPace' in (result.data.budgets?.[0] ?? {})).toBe(false);
      expect('excludeFromPace' in (result.data.budgets?.[1] ?? {})).toBe(false);
      // Old backups without savingsGoals / debtItems default cleanly to empty arrays
      expect(result.data.savingsGoals).toEqual([]);
      expect(result.data.debtItems).toEqual([]);
    }
  });

  it('validates backups containing savingsGoals and debtItems and rejects malformed entries', () => {
    const validBackup = {
      schemaVersion: 1,
      exportedAt: '2026-12-12T10:00:00.000Z',
      activeCycleId: null,
      cycles: [],
      categories: DEFAULT_CATEGORIES,
      transactions: [],
      budgets: [],
      savingsGoals: [
        {
          id: 'sg_1',
          name: '换新手机',
          emoji: '📱',
          targetAmount: 6000,
          deadline: '2027-06-01',
          records: [
            {
              id: 'sr_1',
              type: 'deposit',
              amount: 1200.5,
              date: '2026-12-10',
              note: '工资存一笔',
              createdAt: 1_700_000_000_000,
            },
          ],
          createdAt: 1_700_000_000_000,
        },
      ],
      debtItems: [
        {
          id: 'd_1',
          direction: 'payable',
          mode: 'installment',
          name: '电脑分期',
          emoji: '💻',
          totalAmount: 6000,
          totalInstallments: 6,
          initialPaidInstallments: 1,
          dueDay: 15,
          records: [
            {
              id: 'dr_1',
              amount: 1000,
              date: '2026-12-12',
              installmentNumber: 2,
              createdAt: 1_700_000_000_001,
            },
          ],
          createdAt: 1_700_000_000_000,
        },
      ],
    };

    const okResult = validateBackupData(validBackup);
    expect(okResult.ok).toBe(true);
    if (okResult.ok) {
      expect(okResult.data.savingsGoals).toHaveLength(1);
      expect(okResult.data.savingsGoals?.[0].records[0].amount).toBe(1200.5);
      expect(okResult.data.debtItems).toHaveLength(1);
      expect(okResult.data.debtItems?.[0].totalInstallments).toBe(6);
    }

    const badSavings = validateBackupData({
      ...validBackup,
      savingsGoals: [{ id: 'bad', name: 'Bad', emoji: '🎯', targetAmount: -10, records: [] }],
    });
    expect(badSavings.ok).toBe(false);

    const badDebt = validateBackupData({
      ...validBackup,
      debtItems: [
        {
          id: 'bad_d',
          direction: 'payable',
          mode: 'installment',
          name: '缺少期数',
          emoji: '💳',
          totalAmount: 1000,
          records: [],
        },
      ],
    });
    expect(badDebt.ok).toBe(false);
  });
});
