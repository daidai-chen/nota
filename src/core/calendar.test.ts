import { describe, expect, it } from 'vitest';
import {
  buildContinuousCalendarWeeks,
  findWeekIndexForDate,
} from './calendar';

describe('buildContinuousCalendarWeeks', () => {
  it('builds continuous Sunday-to-Saturday weeks with no gaps across month boundaries', () => {
    const weeks = buildContinuousCalendarWeeks('2026-12-07', '2026-12-07', 2, 2);
    expect(weeks.length).toBeGreaterThan(15);

    // Every week has 7 consecutive days starting on Sunday and ending on Saturday
    for (const week of weeks) {
      expect(week.days).toHaveLength(7);
      const first = new Date(`${week.days[0].date}T00:00:00Z`).getUTCDay();
      const last = new Date(`${week.days[6].date}T00:00:00Z`).getUTCDay();
      expect(first).toBe(0);
      expect(last).toBe(6);
    }

    // 2026-11-30 (Mon) is followed immediately by 2026-12-01 (Tue) in the same week
    const dec1WeekIdx = findWeekIndexForDate(weeks, '2026-12-01');
    expect(dec1WeekIdx).toBeGreaterThanOrEqual(0);
    const dec1Week = weeks[dec1WeekIdx];
    expect(dec1Week.days.map((d) => d.date)).toEqual([
      '2026-11-29',
      '2026-11-30',
      '2026-12-01',
      '2026-12-02',
      '2026-12-03',
      '2026-12-04',
      '2026-12-05',
    ]);
    expect(dec1Week.days[2].monthLabel).toBe('12月');
    expect(dec1Week.days[1].monthLabel).toBeNull();
  });

  it('annotates cross-year January with short year prefix and expands range for older selected dates', () => {
    const weeks = buildContinuousCalendarWeeks('2026-12-07', '2024-06-15', 12, 4);
    const selectedIdx = findWeekIndexForDate(weeks, '2024-06-15');
    const todayIdx = findWeekIndexForDate(weeks, '2026-12-07');
    const jan2027Idx = findWeekIndexForDate(weeks, '2027-01-01');

    expect(selectedIdx).toBeGreaterThanOrEqual(0);
    expect(todayIdx).toBeGreaterThan(selectedIdx);
    expect(jan2027Idx).toBeGreaterThan(todayIdx);

    const jan2027Cell = weeks[jan2027Idx].days.find(
      (d) => d.date === '2027-01-01',
    );
    expect(jan2027Cell?.monthLabel).toBe('27年1月');

    // Same-year January shows plain "1月"
    const jan2026Idx = findWeekIndexForDate(weeks, '2026-01-01');
    const jan2026Cell = weeks[jan2026Idx].days.find(
      (d) => d.date === '2026-01-01',
    );
    expect(jan2026Cell?.monthLabel).toBe('1月');
  });
});
