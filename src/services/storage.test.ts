import { describe, expect, it } from 'vitest';
import { DEFAULT_CATEGORIES, type Transaction } from '../types/ledger';
import { buildTransactionsCsv, escapeCsvCell } from './storage';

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
      '2026-11-20,18:05,收入,兼职,200.00,"家教,2小时"',
    ]);
  });
});
