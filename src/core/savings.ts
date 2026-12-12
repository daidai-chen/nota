import type { SavingsGoal, SavingsRecord } from '../types/ledger';
import { diffDays, isValidDateString, roundMoney } from './budget';

export interface SavingsGoalSnapshot {
  goal: SavingsGoal;
  savedAmount: number;
  targetAmount: number;
  remainingAmount: number;
  progressRatio: number; // clamped [0, 1]
  progressPercent: number; // 0..100 integer
  isAchieved: boolean;
  daysUntilDeadline: number | null;
  isDeadlinePassed: boolean;
  sortedRecords: SavingsRecord[];
}

export interface SavingsOverviewSummary {
  totalSaved: number;
  totalTarget: number;
  totalRemaining: number;
  overallProgressRatio: number; // clamped [0, 1]
  overallProgressPercent: number; // 0..100 integer
  goalCount: number;
  activeCount: number;
  achievedCount: number;
  activeSnapshots: SavingsGoalSnapshot[];
  achievedSnapshots: SavingsGoalSnapshot[];
}

/**
 * Compute saved balance from deposit/withdraw records:
 * roundMoney(sum(deposits) - sum(withdraws)), floored at 0.
 */
export function computeSavingsSavedAmount(records: SavingsRecord[]): number {
  let raw = 0;
  for (const record of records) {
    if (!Number.isFinite(record.amount) || record.amount <= 0) continue;
    if (record.type === 'deposit') {
      raw += record.amount;
    } else if (record.type === 'withdraw') {
      raw -= record.amount;
    }
  }
  return Math.max(0, roundMoney(raw));
}

export function sortSavingsRecordsDesc(
  records: SavingsRecord[],
): SavingsRecord[] {
  return [...records].sort((a, b) => {
    if (a.date !== b.date) return a.date < b.date ? 1 : -1;
    return b.createdAt - a.createdAt;
  });
}

export function getSavingsGoalSnapshot(
  goal: SavingsGoal,
  today?: string,
): SavingsGoalSnapshot {
  const savedAmount = computeSavingsSavedAmount(goal.records);
  const targetAmount = Math.max(0, roundMoney(goal.targetAmount));
  const remainingAmount = Math.max(0, roundMoney(targetAmount - savedAmount));
  const isAchieved = targetAmount > 0 && savedAmount >= targetAmount;
  const progressRatio =
    targetAmount > 0
      ? Math.min(1, Math.max(0, savedAmount / targetAmount))
      : 0;
  const progressPercent = isAchieved
    ? 100
    : Math.min(99, Math.round(progressRatio * 100));

  let daysUntilDeadline: number | null = null;
  if (
    today &&
    isValidDateString(today) &&
    goal.deadline &&
    isValidDateString(goal.deadline)
  ) {
    daysUntilDeadline = diffDays(today, goal.deadline);
  }

  const isDeadlinePassed =
    !isAchieved && daysUntilDeadline !== null && daysUntilDeadline < 0;

  return {
    goal,
    savedAmount,
    targetAmount,
    remainingAmount,
    progressRatio,
    progressPercent,
    isAchieved,
    daysUntilDeadline,
    isDeadlinePassed,
    sortedRecords: sortSavingsRecordsDesc(goal.records),
  };
}

export function getSavingsOverview(
  goals: SavingsGoal[],
  today?: string,
): SavingsOverviewSummary {
  const snapshots = goals.map((goal) => getSavingsGoalSnapshot(goal, today));

  const activeSnapshots = snapshots
    .filter((s) => !s.isAchieved)
    .sort((a, b) => b.goal.createdAt - a.goal.createdAt);

  const achievedSnapshots = snapshots
    .filter((s) => s.isAchieved)
    .sort((a, b) => b.goal.createdAt - a.goal.createdAt);

  let totalSavedRaw = 0;
  let totalTargetRaw = 0;
  for (const snap of snapshots) {
    totalSavedRaw += snap.savedAmount;
    totalTargetRaw += snap.targetAmount;
  }

  const totalSaved = roundMoney(totalSavedRaw);
  const totalTarget = roundMoney(totalTargetRaw);
  const totalRemaining = Math.max(0, roundMoney(totalTarget - totalSaved));
  const overallProgressRatio =
    totalTarget > 0 ? Math.min(1, Math.max(0, totalSaved / totalTarget)) : 0;
  const overallProgressPercent =
    totalTarget > 0 && totalSaved >= totalTarget
      ? 100
      : Math.min(99, Math.round(overallProgressRatio * 100));

  return {
    totalSaved,
    totalTarget,
    totalRemaining,
    overallProgressRatio,
    overallProgressPercent,
    goalCount: snapshots.length,
    activeCount: activeSnapshots.length,
    achievedCount: achievedSnapshots.length,
    activeSnapshots,
    achievedSnapshots,
  };
}
