import { addDays, parseDateString } from './budget';

export interface CalendarDayCell {
  /** YYYY-MM-DD */
  date: string;
  year: number;
  month: number;
  day: number;
  /** Short month label displayed above the 1st of each month (e.g. "12月" or "27年1月") */
  monthLabel: string | null;
}

export interface CalendarWeekRow {
  /** YYYY-MM-DD of the Sunday starting this week */
  key: string;
  days: CalendarDayCell[];
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function formatUtcDate(d: Date): string {
  return `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())}`;
}

function getUtcWeekday(dateStr: string): number {
  const { year, month, day } = parseDateString(dateStr);
  return new Date(Date.UTC(year, month - 1, day)).getUTCDay();
}

function shiftMonthsFirstDay(dateStr: string, deltaMonths: number): string {
  const { year, month } = parseDateString(dateStr);
  const dt = new Date(Date.UTC(year, month - 1 + deltaMonths, 1));
  return formatUtcDate(dt);
}

function shiftMonthsLastDay(dateStr: string, deltaMonths: number): string {
  const { year, month } = parseDateString(dateStr);
  const dt = new Date(Date.UTC(year, month + deltaMonths, 0));
  return formatUtcDate(dt);
}

/**
 * Build a continuous Sunday-to-Saturday grid of weeks covering at least
 * `monthsBefore` months before the earliest anchor and `monthsAfter` months
 * after the latest anchor, with zero gap rows between adjacent months.
 */
export function buildContinuousCalendarWeeks(
  today: string,
  selectedDate: string,
  monthsBefore = 12,
  monthsAfter = 4,
): CalendarWeekRow[] {
  const referenceYear = parseDateString(today).year;
  const earliestAnchor = selectedDate < today ? selectedDate : today;
  const latestAnchor = selectedDate > today ? selectedDate : today;

  const rangeStartFirst = shiftMonthsFirstDay(earliestAnchor, -monthsBefore);
  const rangeEndLast = shiftMonthsLastDay(latestAnchor, monthsAfter);

  const startWeekday = getUtcWeekday(rangeStartFirst);
  const gridStart = addDays(rangeStartFirst, -startWeekday);

  const endWeekday = getUtcWeekday(rangeEndLast);
  const gridEnd = addDays(rangeEndLast, 6 - endWeekday);

  const weeks: CalendarWeekRow[] = [];
  let cursor = gridStart;

  while (cursor <= gridEnd) {
    const weekStart = cursor;
    const days: CalendarDayCell[] = [];

    for (let i = 0; i < 7; i++) {
      const { year, month, day } = parseDateString(cursor);
      let monthLabel: string | null = null;
      if (day === 1) {
        if (month === 1 && year !== referenceYear) {
          monthLabel = `${String(year).slice(-2)}年1月`;
        } else {
          monthLabel = `${month}月`;
        }
      }

      days.push({
        date: cursor,
        year,
        month,
        day,
        monthLabel,
      });

      cursor = addDays(cursor, 1);
    }

    weeks.push({
      key: weekStart,
      days,
    });
  }

  return weeks;
}

/**
 * Find the week row index containing `targetDate`, or -1 if not present.
 */
export function findWeekIndexForDate(
  weeks: CalendarWeekRow[],
  targetDate: string,
): number {
  for (let i = 0; i < weeks.length; i++) {
    const row = weeks[i];
    if (
      row.days.length === 7 &&
      targetDate >= row.days[0].date &&
      targetDate <= row.days[6].date
    ) {
      return i;
    }
  }
  return -1;
}
