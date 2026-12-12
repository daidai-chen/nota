import { describe, expect, it } from 'vitest';
import type { SavingsGoal } from '../types/ledger';
import {
  computeSavingsSavedAmount,
  getSavingsGoalSnapshot,
  getSavingsOverview,
} from './savings';

describe('savings core engine', () => {
  it('sums deposits minus withdraws with floating-point safety and floors at 0', () => {
    expect(
      computeSavingsSavedAmount([
        { id: 'r1', type: 'deposit', amount: 0.1, date: '2026-12-01', createdAt: 1 },
        { id: 'r2', type: 'deposit', amount: 0.2, date: '2026-12-02', createdAt: 2 },
      ]),
    ).toBe(0.3);

    expect(
      computeSavingsSavedAmount([
        { id: 'r1', type: 'deposit', amount: 500, date: '2026-12-01', createdAt: 1 },
        { id: 'r2', type: 'withdraw', amount: 180.5, date: '2026-12-02', createdAt: 2 },
      ]),
    ).toBe(319.5);

    // Floors at 0 when withdraws exceed deposits
    expect(
      computeSavingsSavedAmount([
        { id: 'r1', type: 'deposit', amount: 100, date: '2026-12-01', createdAt: 1 },
        { id: 'r2', type: 'withdraw', amount: 250, date: '2026-12-02', createdAt: 2 },
      ]),
    ).toBe(0);
  });

  it('computes single goal snapshot, progress ratio, deadline status, and achievement boundaries', () => {
    const partialGoal: SavingsGoal = {
      id: 'sg_1',
      name: '换新手机',
      emoji: '📱',
      targetAmount: 6000,
      deadline: '2026-12-20',
      records: [
        { id: 'r1', type: 'deposit', amount: 2000, date: '2026-12-01', createdAt: 10 },
        { id: 'r2', type: 'deposit', amount: 1500, date: '2026-12-05', createdAt: 20 },
        { id: 'r3', type: 'withdraw', amount: 300, date: '2026-12-06', createdAt: 30 },
      ],
      createdAt: 100,
    };

    const snap = getSavingsGoalSnapshot(partialGoal, '2026-12-12');
    expect(snap.savedAmount).toBe(3200);
    expect(snap.remainingAmount).toBe(2800);
    expect(snap.progressRatio).toBeCloseTo(3200 / 6000, 6);
    expect(snap.progressPercent).toBe(53);
    expect(snap.isAchieved).toBe(false);
    expect(snap.daysUntilDeadline).toBe(8);
    expect(snap.isDeadlinePassed).toBe(false);
    expect(snap.sortedRecords.map((r) => r.id)).toEqual(['r3', 'r2', 'r1']);

    // Exact boundary: savedAmount === targetAmount -> achieved
    const exactGoal: SavingsGoal = {
      ...partialGoal,
      id: 'sg_exact',
      targetAmount: 3200,
    };
    const exactSnap = getSavingsGoalSnapshot(exactGoal, '2026-12-25');
    expect(exactSnap.isAchieved).toBe(true);
    expect(exactSnap.remainingAmount).toBe(0);
    expect(exactSnap.progressRatio).toBe(1);
    expect(exactSnap.progressPercent).toBe(100);
    // Achieved goal is not flagged as deadline passed
    expect(exactSnap.isDeadlinePassed).toBe(false);

    // Over-saved goal clamps progressRatio to 1 and remaining to 0
    const overGoal: SavingsGoal = {
      ...partialGoal,
      id: 'sg_over',
      targetAmount: 3000,
    };
    const overSnap = getSavingsGoalSnapshot(overGoal, '2026-12-12');
    expect(overSnap.savedAmount).toBe(3200);
    expect(overSnap.remainingAmount).toBe(0);
    expect(overSnap.progressRatio).toBe(1);
    expect(overSnap.isAchieved).toBe(true);

    // Past deadline on unachieved goal
    const overdueSnap = getSavingsGoalSnapshot(partialGoal, '2026-12-25');
    expect(overdueSnap.daysUntilDeadline).toBe(-5);
    expect(overdueSnap.isDeadlinePassed).toBe(true);
  });

  it('aggregates global overview and splits active vs achieved goals', () => {
    const goals: SavingsGoal[] = [
      {
        id: 'g_active',
        name: '旅行基金',
        emoji: '✈️',
        targetAmount: 5000,
        records: [
          { id: 'r1', type: 'deposit', amount: 1500, date: '2026-12-01', createdAt: 1 },
        ],
        createdAt: 10,
      },
      {
        id: 'g_done',
        name: '耳机',
        emoji: '🎧',
        targetAmount: 1000,
        records: [
          { id: 'r2', type: 'deposit', amount: 1000, date: '2026-11-20', createdAt: 2 },
        ],
        createdAt: 20,
      },
    ];

    const overview = getSavingsOverview(goals, '2026-12-12');
    expect(overview.goalCount).toBe(2);
    expect(overview.activeCount).toBe(1);
    expect(overview.achievedCount).toBe(1);
    expect(overview.totalSaved).toBe(2500);
    expect(overview.totalTarget).toBe(6000);
    expect(overview.totalRemaining).toBe(3500);
    expect(overview.overallProgressRatio).toBeCloseTo(2500 / 6000, 6);
    expect(overview.activeSnapshots.map((s) => s.goal.id)).toEqual(['g_active']);
    expect(overview.achievedSnapshots.map((s) => s.goal.id)).toEqual(['g_done']);
  });
});
