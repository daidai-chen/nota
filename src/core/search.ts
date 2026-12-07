import type { Category, Transaction } from '../types/ledger';
import { parseDateString, roundMoney } from './budget';

const WEEKDAY_NAMES = ['日', '一', '二', '三', '四', '五', '六'] as const;

export interface SearchTransactionsResult {
  items: Transaction[];
  totalExpense: number;
  totalIncome: number;
}

export interface HighlightSegment {
  text: string;
  highlight: boolean;
}

/**
 * Sort transactions by date (YYYY-MM-DD) descending, then createdAt descending.
 */
export function sortTransactionsDesc(transactions: Transaction[]): Transaction[] {
  return [...transactions].sort((a, b) => {
    if (a.date !== b.date) {
      return a.date < b.date ? 1 : -1;
    }
    return b.createdAt - a.createdAt;
  });
}

/**
 * Case-insensitive fuzzy substring search across all historical transactions
 * matching either the note content or the associated category name.
 */
export function searchTransactions(
  transactions: Transaction[],
  categories: Category[],
  query: string,
): SearchTransactionsResult {
  const keyword = query.trim().toLowerCase();
  if (!keyword) {
    return { items: [], totalExpense: 0, totalIncome: 0 };
  }

  const categoryMap = new Map(categories.map((c) => [c.id, c.name]));
  const matched: Transaction[] = [];
  let expenseRaw = 0;
  let incomeRaw = 0;

  for (const tx of transactions) {
    const catName = (categoryMap.get(tx.categoryId) ?? '未分类').toLowerCase();
    const noteText = tx.note.toLowerCase();
    if (noteText.includes(keyword) || catName.includes(keyword)) {
      matched.push(tx);
      if (tx.type === 'expense') {
        expenseRaw += tx.amount;
      } else {
        incomeRaw += tx.amount;
      }
    }
  }

  return {
    items: sortTransactionsDesc(matched),
    totalExpense: roundMoney(expenseRaw),
    totalIncome: roundMoney(incomeRaw),
  };
}

/**
 * Extract 4-6 quick-search pills from historical transactions:
 * mixes the most frequent category names and high-frequency notes,
 * falling back to default category names when history is sparse.
 */
export function extractQuickSearchTags(
  transactions: Transaction[],
  categories: Category[],
  maxCount = 6,
): string[] {
  const categoryMap = new Map(categories.map((c) => [c.id, c.name]));

  const catCounts = new Map<string, { label: string; count: number; latest: number }>();
  const noteCounts = new Map<string, { label: string; count: number; latest: number }>();

  for (const tx of transactions) {
    const catName = categoryMap.get(tx.categoryId)?.trim();
    if (catName) {
      const key = catName.toLowerCase();
      const prev = catCounts.get(key);
      catCounts.set(key, {
        label: catName,
        count: (prev?.count ?? 0) + 1,
        latest: Math.max(prev?.latest ?? 0, tx.createdAt),
      });
    }

    const noteTrimmed = tx.note.trim();
    if (noteTrimmed.length > 0 && noteTrimmed.length <= 16) {
      const key = noteTrimmed.toLowerCase();
      const prev = noteCounts.get(key);
      noteCounts.set(key, {
        label: prev && prev.latest > tx.createdAt ? prev.label : noteTrimmed,
        count: (prev?.count ?? 0) + 1,
        latest: Math.max(prev?.latest ?? 0, tx.createdAt),
      });
    }
  }

  const sortByFreq = (
    a: { count: number; latest: number },
    b: { count: number; latest: number },
  ) => (b.count !== a.count ? b.count - a.count : b.latest - a.latest);

  const sortedCats = Array.from(catCounts.values()).sort(sortByFreq);
  const sortedNotes = Array.from(noteCounts.values()).sort(sortByFreq);

  const result: string[] = [];
  const seen = new Set<string>();

  const pushUnique = (label: string) => {
    const key = label.trim().toLowerCase();
    if (!key || seen.has(key) || result.length >= maxCount) return false;
    seen.add(key);
    result.push(label.trim());
    return true;
  };

  // Pick up to half from top categories, up to half from top notes
  const catQuota = Math.ceil(maxCount / 2);
  let addedCats = 0;
  for (const item of sortedCats) {
    if (addedCats >= catQuota) break;
    if (pushUnique(item.label)) addedCats += 1;
  }

  for (const item of sortedNotes) {
    if (result.length >= maxCount) break;
    pushUnique(item.label);
  }

  // Fill remaining slots from remaining frequent categories
  for (const item of sortedCats) {
    if (result.length >= maxCount) break;
    pushUnique(item.label);
  }

  // Fallback to available categories when history is empty or sparse (target at least 4 pills)
  const minTarget = Math.min(maxCount, 4);
  if (result.length < minTarget) {
    for (const cat of categories) {
      if (result.length >= minTarget) break;
      pushUnique(cat.name);
    }
  }

  return result;
}

export function formatTransactionTime(timestamp: number): string {
  const dt = new Date(timestamp);
  const hh = String(dt.getHours()).padStart(2, '0');
  const mm = String(dt.getMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
}

/**
 * Format transaction date only (strictly without HH:mm time):
 * - Same year (or no referenceYear): "12月1日"
 * - Cross year: "2025.11.20"
 */
export function formatTransactionDate(
  dateStr: string,
  referenceYear?: number,
): string {
  const { year, month, day } = parseDateString(dateStr);
  if (referenceYear !== undefined && year !== referenceYear) {
    const mm = String(month).padStart(2, '0');
    const dd = String(day).padStart(2, '0');
    return `${year}.${mm}.${dd}`;
  }
  return `${month}月${day}日`;
}

/**
 * Format transaction date + time:
 * - Same year (or no referenceYear): "12月1日 21:40"
 * - Cross year: "2025.11.20 14:30"
 */
export function formatTransactionDateTime(
  tx: Pick<Transaction, 'date' | 'createdAt'>,
  referenceYear?: number,
): string {
  const dateText = formatTransactionDate(tx.date, referenceYear);
  const timeText = formatTransactionTime(tx.createdAt);
  return `${dateText} ${timeText}`;
}

/**
 * Format "YYYY-MM-DD" as "M月D日 周X", e.g. "12月1日 周二".
 */
export function formatDayHeadingWithWeekday(dateStr: string): string {
  const { year, month, day } = parseDateString(dateStr);
  const weekday = new Date(Date.UTC(year, month - 1, day)).getUTCDay();
  return `${month}月${day}日 周${WEEKDAY_NAMES[weekday]}`;
}

/**
 * Split text into highlighted and non-highlighted segments for case-insensitive keyword matching.
 */
export function splitHighlightSegments(
  text: string,
  query: string,
): HighlightSegment[] {
  const kw = query.trim();
  if (!kw || !text) {
    return text ? [{ text, highlight: false }] : [];
  }

  const lowerText = text.toLowerCase();
  const lowerKw = kw.toLowerCase();
  const segments: HighlightSegment[] = [];
  let cursor = 0;

  while (cursor < text.length) {
    const idx = lowerText.indexOf(lowerKw, cursor);
    if (idx === -1) {
      segments.push({ text: text.slice(cursor), highlight: false });
      break;
    }
    if (idx > cursor) {
      segments.push({ text: text.slice(cursor, idx), highlight: false });
    }
    segments.push({
      text: text.slice(idx, idx + kw.length),
      highlight: true,
    });
    cursor = idx + kw.length;
  }

  return segments;
}
