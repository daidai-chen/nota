import { describe, expect, it } from 'vitest';
import { DEFAULT_CATEGORIES, type DebtItem } from '../types/ledger';
import {
  clampDayInYearMonth,
  findDefaultDebtSyncCategory,
  getDebtItemSnapshot,
  getDebtsOverview,
} from './debts';

describe('debts core engine', () => {
  it('clamps dueDay cleanly for short months including leap years', () => {
    expect(clampDayInYearMonth('2026-02', 31)).toBe('2026-02-28');
    expect(clampDayInYearMonth('2028-02', 31)).toBe('2028-02-29');
    expect(clampDayInYearMonth('2026-04', 31)).toBe('2026-04-30');
    expect(clampDayInYearMonth('2026-12', 15)).toBe('2026-12-15');
  });

  it('computes fixed installment schedule, initial paid installments, rounding tail, and monthly due/overdue status', () => {
    const laptopInstallment: DebtItem = {
      id: 'd_laptop',
      direction: 'payable',
      mode: 'installment',
      name: 'MacBook 分期',
      emoji: '💻',
      totalAmount: 1000,
      totalInstallments: 3,
      initialPaidInstallments: 1,
      dueDay: 10,
      records: [],
      createdAt: 100,
    };

    // Today is Dec 12, dueDay is 10, no record in Dec -> overdue 2 days
    const snap1 = getDebtItemSnapshot(laptopInstallment, '2026-12-12');
    expect(snap1.perInstallmentAmount).toBe(333.33);
    expect(snap1.initialPaidAmount).toBe(333.33);
    expect(snap1.paidAmount).toBe(333.33);
    expect(snap1.remainingAmount).toBe(666.67);
    expect(snap1.paidInstallments).toBe(1);
    expect(snap1.currentInstallmentNumber).toBe(2);
    expect(snap1.currentInstallmentAmount).toBe(333.33);
    expect(snap1.isSettled).toBe(false);
    expect(snap1.isOverdue).toBe(true);
    expect(snap1.overdueDays).toBe(2);
    expect(snap1.dueThisMonthAmount).toBe(333.33);

    // After paying installment #2 in Dec -> next due moves to Jan 10, no longer overdue, final installment captures rounding tail 333.34
    const afterSecond: DebtItem = {
      ...laptopInstallment,
      records: [
        {
          id: 'dr_2',
          amount: 333.33,
          date: '2026-12-12',
          installmentNumber: 2,
          createdAt: 200,
        },
      ],
    };
    const snap2 = getDebtItemSnapshot(afterSecond, '2026-12-12');
    expect(snap2.paidInstallments).toBe(2);
    expect(snap2.currentInstallmentNumber).toBe(3);
    expect(snap2.currentInstallmentAmount).toBe(333.34);
    expect(snap2.remainingAmount).toBe(333.34);
    expect(snap2.hasPaidInCurrentMonth).toBe(true);
    expect(snap2.nextDueDate).toBe('2027-01-10');
    expect(snap2.isOverdue).toBe(false);
    expect(snap2.overdueDays).toBe(0);
    expect(snap2.dueThisMonthAmount).toBe(0);

    // After paying final installment #3 -> settled
    const settledDebt: DebtItem = {
      ...afterSecond,
      records: [
        ...afterSecond.records,
        {
          id: 'dr_3',
          amount: 333.34,
          date: '2027-01-10',
          installmentNumber: 3,
          createdAt: 300,
        },
      ],
    };
    const snap3 = getDebtItemSnapshot(settledDebt, '2027-01-10');
    expect(snap3.isSettled).toBe(true);
    expect(snap3.remainingAmount).toBe(0);
    expect(snap3.paidInstallments).toBe(3);
    expect(snap3.currentInstallmentNumber).toBeNull();
    expect(snap3.progressRatio).toBe(1);
    expect(snap3.progressPercent).toBe(100);
  });

  it('handles flexible loans, due dates, partial repayments, and settlement boundary', () => {
    const friendLoan: DebtItem = {
      id: 'd_friend',
      direction: 'receivable',
      mode: 'flexible',
      name: '借给小明',
      emoji: '🤝',
      totalAmount: 1200,
      dueDate: '2026-12-10',
      records: [
        { id: 'r1', amount: 500, date: '2026-12-01', createdAt: 10 },
      ],
      createdAt: 50,
    };

    const snap = getDebtItemSnapshot(friendLoan, '2026-12-12');
    expect(snap.paidAmount).toBe(500);
    expect(snap.remainingAmount).toBe(700);
    expect(snap.isSettled).toBe(false);
    expect(snap.isOverdue).toBe(true);
    expect(snap.overdueDays).toBe(2);
    expect(snap.daysUntilDue).toBe(-2);

    // Over-repayment clamps remaining to 0 and marks settled
    const paidAll: DebtItem = {
      ...friendLoan,
      records: [
        ...friendLoan.records,
        { id: 'r2', amount: 750, date: '2026-12-12', createdAt: 20 },
      ],
    };
    const settledSnap = getDebtItemSnapshot(paidAll, '2026-12-12');
    expect(settledSnap.isSettled).toBe(true);
    expect(settledSnap.remainingAmount).toBe(0);
    expect(settledSnap.paidAmount).toBe(1200);
    expect(settledSnap.isOverdue).toBe(false);
  });

  it('aggregates Hero summary metrics cleanly for payable, dueThisMonth, receivable, and zero-payable mode', () => {
    const items: DebtItem[] = [
      {
        id: 'p_inst',
        direction: 'payable',
        mode: 'installment',
        name: '花呗分期',
        emoji: '💳',
        totalAmount: 2400,
        totalInstallments: 12,
        initialPaidInstallments: 2,
        dueDay: 15,
        records: [],
        createdAt: 1,
      },
      {
        id: 'p_flex_this_month',
        direction: 'payable',
        mode: 'flexible',
        name: '室友垫付水电',
        emoji: '⚡',
        totalAmount: 300,
        dueDate: '2026-12-25',
        records: [],
        createdAt: 2,
      },
      {
        id: 'p_flex_next_month',
        direction: 'payable',
        mode: 'flexible',
        name: '明年归还借款',
        emoji: '📦',
        totalAmount: 1000,
        dueDate: '2027-02-01',
        records: [],
        createdAt: 3,
      },
      {
        id: 'r_active',
        direction: 'receivable',
        mode: 'flexible',
        name: '同事聚餐垫付',
        emoji: '🍻',
        totalAmount: 800,
        records: [{ id: 'rr1', amount: 200, date: '2026-12-05', createdAt: 10 }],
        createdAt: 4,
      },
      {
        id: 'r_done',
        direction: 'receivable',
        mode: 'flexible',
        name: '已结清押金',
        emoji: '🔑',
        totalAmount: 500,
        records: [{ id: 'rr2', amount: 500, date: '2026-11-28', createdAt: 11 }],
        createdAt: 5,
      },
    ];

    const overview = getDebtsOverview(items, '2026-12-12');
    // p_inst remaining = 2000 (due this month = 200)
    // p_flex_this_month remaining = 300 (due this month = 300)
    // p_flex_next_month remaining = 1000 (due this month = 0)
    expect(overview.totalPayableRemaining).toBe(3300);
    expect(overview.dueThisMonthPayable).toBe(500);
    expect(overview.totalReceivableRemaining).toBe(600);
    expect(overview.settledReceivableTotal).toBe(700); // 200 partial + 500 settled
    expect(overview.activePayableCount).toBe(3);
    expect(overview.activeReceivableCount).toBe(1);
    expect(overview.settledCount).toBe(1);
  });

  it('resolves default sync transaction categories for payable and receivable', () => {
    const payableCat = findDefaultDebtSyncCategory('payable', DEFAULT_CATEGORIES);
    expect(payableCat?.id).toBe('cat_exp_repay');
    expect(payableCat?.name).toBe('还款');

    const receivableCat = findDefaultDebtSyncCategory(
      'receivable',
      DEFAULT_CATEGORIES,
    );
    expect(receivableCat?.id).toBe('cat_inc_refund');
    expect(receivableCat?.name).toBe('退款报销');

    // Fallback to 其他收入 when 退款报销 is removed
    const withoutRefund = DEFAULT_CATEGORIES.filter(
      (c) => c.id !== 'cat_inc_refund',
    );
    const fallbackRec = findDefaultDebtSyncCategory('receivable', withoutRefund);
    expect(fallbackRec?.id).toBe('cat_inc_other');
  });
});
