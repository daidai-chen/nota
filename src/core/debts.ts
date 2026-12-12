import type {
  Category,
  DebtDirection,
  DebtItem,
  DebtRecord,
} from '../types/ledger';
import {
  addMonths,
  diffDays,
  getDaysInMonth,
  getYearMonth,
  isValidDateString,
  roundMoney,
} from './budget';

export interface DebtItemSnapshot {
  item: DebtItem;
  totalAmount: number;
  initialPaidAmount: number;
  recordedPaidAmount: number;
  paidAmount: number;
  remainingAmount: number;
  progressRatio: number; // clamped [0, 1]
  progressPercent: number; // 0..100 integer
  isSettled: boolean;
  // Installment-specific fields
  totalInstallments: number | null;
  paidInstallments: number;
  currentInstallmentNumber: number | null;
  perInstallmentAmount: number | null;
  currentInstallmentAmount: number;
  hasPaidInCurrentMonth: boolean;
  // Due date & overdue status
  nextDueDate: string | null;
  daysUntilDue: number | null; // negative when overdue, 0 when due today, positive when upcoming
  isOverdue: boolean;
  overdueDays: number;
  dueThisMonthAmount: number;
  sortedRecords: DebtRecord[];
}

export interface DebtsOverviewSummary {
  totalPayableRemaining: number;
  dueThisMonthPayable: number;
  totalReceivableRemaining: number;
  settledReceivableTotal: number;
  activePayableCount: number;
  activeReceivableCount: number;
  settledCount: number;
  activePayables: DebtItemSnapshot[];
  activeReceivables: DebtItemSnapshot[];
  settledItems: DebtItemSnapshot[];
}

export function clampDayInYearMonth(yearMonth: string, day: number): string {
  const maxDay = getDaysInMonth(yearMonth);
  const clamped = Math.max(1, Math.min(maxDay, Math.floor(day)));
  return `${yearMonth}-${String(clamped).padStart(2, '0')}`;
}

export function sortDebtRecordsDesc(records: DebtRecord[]): DebtRecord[] {
  return [...records].sort((a, b) => {
    if (a.date !== b.date) return a.date < b.date ? 1 : -1;
    return b.createdAt - a.createdAt;
  });
}

export function getDebtItemSnapshot(
  item: DebtItem,
  today: string,
): DebtItemSnapshot {
  const totalAmount = Math.max(0, roundMoney(item.totalAmount));
  const sortedRecords = sortDebtRecordsDesc(item.records);

  let recordedRaw = 0;
  for (const rec of item.records) {
    if (Number.isFinite(rec.amount) && rec.amount > 0) {
      recordedRaw += rec.amount;
    }
  }
  const recordedPaidAmount = roundMoney(recordedRaw);

  const isInstallment =
    item.mode === 'installment' &&
    typeof item.totalInstallments === 'number' &&
    item.totalInstallments >= 1;

  const totalInstallments = isInstallment
    ? Math.floor(item.totalInstallments!)
    : null;

  const perInstallmentAmount =
    isInstallment && totalInstallments
      ? roundMoney(totalAmount / totalInstallments)
      : null;

  const rawInitialPaidCount =
    isInstallment && typeof item.initialPaidInstallments === 'number'
      ? Math.max(
          0,
          Math.min(totalInstallments!, Math.floor(item.initialPaidInstallments)),
        )
      : 0;

  const initialPaidAmount =
    isInstallment && totalInstallments && perInstallmentAmount !== null
      ? rawInitialPaidCount >= totalInstallments
        ? totalAmount
        : roundMoney(perInstallmentAmount * rawInitialPaidCount)
      : 0;

  const paidAmount = Math.min(
    totalAmount,
    roundMoney(initialPaidAmount + recordedPaidAmount),
  );
  const remainingAmount = Math.max(0, roundMoney(totalAmount - paidAmount));
  const isSettled = remainingAmount <= 0;

  const progressRatio =
    totalAmount > 0 ? Math.min(1, Math.max(0, paidAmount / totalAmount)) : 0;
  const progressPercent = isSettled
    ? 100
    : Math.min(99, Math.round(progressRatio * 100));

  let paidInstallments = 0;
  let currentInstallmentNumber: number | null = null;
  let currentInstallmentAmount = remainingAmount;

  if (isInstallment && totalInstallments && perInstallmentAmount !== null) {
    if (isSettled) {
      paidInstallments = totalInstallments;
      currentInstallmentNumber = null;
      currentInstallmentAmount = 0;
    } else {
      const completedByAmount =
        perInstallmentAmount > 0
          ? Math.floor((paidAmount + 0.005) / perInstallmentAmount)
          : 0;
      paidInstallments = Math.min(
        totalInstallments - 1,
        Math.max(rawInitialPaidCount, completedByAmount),
      );
      currentInstallmentNumber = paidInstallments + 1;
      currentInstallmentAmount =
        currentInstallmentNumber === totalInstallments
          ? remainingAmount
          : Math.min(perInstallmentAmount, remainingAmount);
    }
  }

  const validToday = isValidDateString(today);
  const currentYearMonth = validToday ? getYearMonth(today) : '';
  const hasPaidInCurrentMonth =
    validToday &&
    item.records.some((r) => r.date.slice(0, 7) === currentYearMonth);

  let nextDueDate: string | null = null;
  let daysUntilDue: number | null = null;
  let isOverdue = false;
  let overdueDays = 0;
  let dueThisMonthAmount = 0;

  if (!isSettled && validToday) {
    if (isInstallment) {
      if (
        typeof item.dueDay === 'number' &&
        Number.isFinite(item.dueDay) &&
        item.dueDay >= 1 &&
        item.dueDay <= 31
      ) {
        if (hasPaidInCurrentMonth) {
          const nextYm = addMonths(currentYearMonth, 1);
          nextDueDate = clampDayInYearMonth(nextYm, item.dueDay);
          daysUntilDue = diffDays(today, nextDueDate);
          isOverdue = false;
          overdueDays = 0;
          dueThisMonthAmount = 0;
        } else {
          const thisMonthDue = clampDayInYearMonth(
            currentYearMonth,
            item.dueDay,
          );
          nextDueDate = thisMonthDue;
          daysUntilDue = diffDays(today, thisMonthDue);
          isOverdue = daysUntilDue < 0;
          overdueDays = isOverdue ? Math.abs(daysUntilDue) : 0;
          dueThisMonthAmount = currentInstallmentAmount;
        }
      } else {
        // Installment without explicit dueDay: still counts one installment for this month if not yet paid this month
        dueThisMonthAmount = hasPaidInCurrentMonth
          ? 0
          : currentInstallmentAmount;
      }
    } else if (item.dueDate && isValidDateString(item.dueDate)) {
      nextDueDate = item.dueDate;
      daysUntilDue = diffDays(today, item.dueDate);
      isOverdue = daysUntilDue < 0;
      overdueDays = isOverdue ? Math.abs(daysUntilDue) : 0;
      const monthEnd = clampDayInYearMonth(currentYearMonth, 31);
      if (item.dueDate <= monthEnd) {
        dueThisMonthAmount = remainingAmount;
      }
    }
  }

  return {
    item,
    totalAmount,
    initialPaidAmount,
    recordedPaidAmount,
    paidAmount,
    remainingAmount,
    progressRatio,
    progressPercent,
    isSettled,
    totalInstallments,
    paidInstallments,
    currentInstallmentNumber,
    perInstallmentAmount,
    currentInstallmentAmount: roundMoney(currentInstallmentAmount),
    hasPaidInCurrentMonth,
    nextDueDate,
    daysUntilDue,
    isOverdue,
    overdueDays,
    dueThisMonthAmount: roundMoney(dueThisMonthAmount),
    sortedRecords,
  };
}

function compareActiveDebts(a: DebtItemSnapshot, b: DebtItemSnapshot): number {
  // Overdue items first (most overdue first)
  if (a.isOverdue !== b.isOverdue) return a.isOverdue ? -1 : 1;
  if (a.isOverdue && b.isOverdue && a.overdueDays !== b.overdueDays) {
    return b.overdueDays - a.overdueDays;
  }
  // Upcoming due dates next (soonest first)
  if (a.daysUntilDue !== null && b.daysUntilDue !== null) {
    if (a.daysUntilDue !== b.daysUntilDue) return a.daysUntilDue - b.daysUntilDue;
  } else if (a.daysUntilDue !== null) {
    return -1;
  } else if (b.daysUntilDue !== null) {
    return 1;
  }
  return b.item.createdAt - a.item.createdAt;
}

export function getDebtsOverview(
  items: DebtItem[],
  today: string,
): DebtsOverviewSummary {
  const snapshots = items.map((item) => getDebtItemSnapshot(item, today));

  const activePayables = snapshots
    .filter((s) => s.item.direction === 'payable' && !s.isSettled)
    .sort(compareActiveDebts);

  const activeReceivables = snapshots
    .filter((s) => s.item.direction === 'receivable' && !s.isSettled)
    .sort(compareActiveDebts);

  const settledItems = snapshots
    .filter((s) => s.isSettled)
    .sort((a, b) => b.item.createdAt - a.item.createdAt);

  let totalPayableRemainingRaw = 0;
  let dueThisMonthPayableRaw = 0;
  let totalReceivableRemainingRaw = 0;
  let settledReceivableTotalRaw = 0;

  for (const snap of snapshots) {
    if (snap.item.direction === 'payable') {
      if (!snap.isSettled) {
        totalPayableRemainingRaw += snap.remainingAmount;
        dueThisMonthPayableRaw += snap.dueThisMonthAmount;
      }
    } else {
      totalReceivableRemainingRaw += snap.remainingAmount;
      settledReceivableTotalRaw += snap.paidAmount;
    }
  }

  return {
    totalPayableRemaining: roundMoney(totalPayableRemainingRaw),
    dueThisMonthPayable: roundMoney(dueThisMonthPayableRaw),
    totalReceivableRemaining: roundMoney(totalReceivableRemainingRaw),
    settledReceivableTotal: roundMoney(settledReceivableTotalRaw),
    activePayableCount: activePayables.length,
    activeReceivableCount: activeReceivables.length,
    settledCount: settledItems.length,
    activePayables,
    activeReceivables,
    settledItems,
  };
}

/**
 * Find the default transaction category when syncing a debt settlement record to daily transactions:
 * - payable -> expense category '💰 还款' (cat_exp_repay or name === '还款'), fallback 'cat_exp_other' / first expense
 * - receivable -> income category '🔄 退款报销' (cat_inc_refund or name === '退款报销'), else '🪙 其他收入' (cat_inc_other), fallback first income
 */
export function findDefaultDebtSyncCategory(
  direction: DebtDirection,
  categories: Category[],
): Category | null {
  if (direction === 'payable') {
    const expenses = categories.filter((c) => c.type === 'expense');
    return (
      expenses.find((c) => c.id === 'cat_exp_repay') ??
      expenses.find((c) => c.name.trim() === '还款') ??
      expenses.find((c) => c.id === 'cat_exp_other') ??
      expenses[0] ??
      null
    );
  }

  const incomes = categories.filter((c) => c.type === 'income');
  return (
    incomes.find((c) => c.id === 'cat_inc_refund') ??
    incomes.find((c) => c.name.trim() === '退款报销') ??
    incomes.find((c) => c.id === 'cat_inc_other') ??
    incomes.find((c) => c.name.trim() === '其他收入') ??
    incomes[0] ??
    null
  );
}
