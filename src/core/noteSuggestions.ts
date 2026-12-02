import type { Transaction, TransactionType } from '../types/ledger';
import { diffDays, getTodayDateString, isValidDateString } from './budget';

const BASE_FREQUENCY_SCORE = 1;
const RECENCY_BONUS_SCORE = 1.5;
const RECENCY_WINDOW_DAYS = 60;
const DEFAULT_MAX_SUGGESTIONS = 6;

export type HiddenNotesMap = Record<string, string[]>;

interface NoteAggregate {
  note: string;
  score: number;
  latestDate: string;
  latestCreatedAt: number;
}

/**
 * Storage grouping key for per-category hidden note suggestions: `${type}_${categoryId}`.
 */
export function getHiddenNotesKey(
  type: TransactionType,
  categoryId: string,
): string {
  return `${type}_${categoryId}`;
}

/**
 * Add a note text to the hidden suggestions list for `${type}_${categoryId}` without mutating input.
 */
export function hideNoteSuggestion(
  hiddenNotes: HiddenNotesMap,
  type: TransactionType,
  categoryId: string,
  noteToHide: string,
): HiddenNotesMap {
  const clean = noteToHide.trim();
  if (!clean || !categoryId) return hiddenNotes;

  const key = getHiddenNotesKey(type, categoryId);
  const existing = hiddenNotes[key] ?? [];
  if (existing.includes(clean)) return hiddenNotes;

  return {
    ...hiddenNotes,
    [key]: [...existing, clean],
  };
}

/**
 * Automatically restore any hidden note suggestions for `${type}_${categoryId}` that match
 * the newly saved note (either full trimmed text or whitespace-delimited tokens/phrases).
 * Returns the original map reference when nothing changed.
 */
export function unhideMatchingNotes(
  hiddenNotes: HiddenNotesMap,
  type: TransactionType,
  categoryId: string,
  savedNote: string,
): HiddenNotesMap {
  const trimmed = savedNote.trim();
  if (!trimmed || !categoryId) return hiddenNotes;

  const key = getHiddenNotesKey(type, categoryId);
  const existing = hiddenNotes[key];
  if (!existing || existing.length === 0) return hiddenNotes;

  const remaining = existing.filter(
    (entry) =>
      entry !== trimmed && !isNoteSuggestionActive(trimmed, entry),
  );

  if (remaining.length === existing.length) {
    return hiddenNotes;
  }

  const next: HiddenNotesMap = { ...hiddenNotes };
  if (remaining.length === 0) {
    delete next[key];
  } else {
    next[key] = remaining;
  }
  return next;
}

/**
 * Split a note string by whitespace into non-empty tokens.
 */
export function splitNoteTokens(note: string): string[] {
  const trimmed = note.trim();
  return trimmed ? trimmed.split(/\s+/) : [];
}

/**
 * Check whether a suggestion is currently selected in the note's whitespace-delimited tokens.
 * Single-word suggestions match directly against tokens; multi-word suggestions match as a
 * contiguous token subsequence.
 */
export function isNoteSuggestionActive(
  note: string,
  suggestion: string,
): boolean {
  const suggestionTokens = splitNoteTokens(suggestion);
  if (suggestionTokens.length === 0) return false;

  const noteTokens = splitNoteTokens(note);
  if (noteTokens.length < suggestionTokens.length) return false;

  if (suggestionTokens.length === 1) {
    return noteTokens.includes(suggestionTokens[0]);
  }

  for (let i = 0; i <= noteTokens.length - suggestionTokens.length; i++) {
    let allMatch = true;
    for (let j = 0; j < suggestionTokens.length; j++) {
      if (noteTokens[i + j] !== suggestionTokens[j]) {
        allMatch = false;
        break;
      }
    }
    if (allMatch) return true;
  }
  return false;
}

/**
 * Toggle a note suggestion capsule via space-separated concatenation:
 * - If the note is empty, returns the trimmed suggestion.
 * - If the suggestion already exists in the whitespace-delimited tokens, removes it cleanly.
 * - Otherwise appends it after a single space (trimming trailing whitespace on existing note).
 */
export function toggleNoteSuggestion(
  currentNote: string,
  suggestion: string,
): string {
  const cleanSuggestion = suggestion.trim();
  if (!cleanSuggestion) return currentNote;

  const trimmedCurrent = currentNote.trim();
  if (!trimmedCurrent) {
    return cleanSuggestion;
  }

  const suggestionTokens = splitNoteTokens(cleanSuggestion);
  const noteTokens = splitNoteTokens(trimmedCurrent);

  if (isNoteSuggestionActive(trimmedCurrent, cleanSuggestion)) {
    const remaining: string[] = [];
    for (let i = 0; i < noteTokens.length; ) {
      let allMatch = i <= noteTokens.length - suggestionTokens.length;
      if (allMatch) {
        for (let j = 0; j < suggestionTokens.length; j++) {
          if (noteTokens[i + j] !== suggestionTokens[j]) {
            allMatch = false;
            break;
          }
        }
      }
      if (allMatch) {
        i += suggestionTokens.length;
      } else {
        remaining.push(noteTokens[i]);
        i += 1;
      }
    }
    return remaining.join(' ');
  }

  return `${currentNote.trimEnd()} ${cleanSuggestion}`;
}

/**
 * Extract top frequent historical notes for a specific transaction type and category.
 *
 * Scoring rule per matching transaction with non-empty trimmed note:
 * - Base score: +1 per occurrence
 * - Recency bonus: +1.5 if the transaction date is within 60 days of referenceDate
 *
 * Results are deduplicated by trimmed note text, sorted by total score descending
 * (tie-broken by latest date descending, then latest createdAt descending),
 * and capped at `maxCount` (default 6). Returns an empty array when no notes exist.
 */
export function extractCategoryNoteSuggestions(
  transactions: Transaction[],
  type: TransactionType,
  categoryId: string,
  referenceDate: string = getTodayDateString(),
  maxCount: number = DEFAULT_MAX_SUGGESTIONS,
  hiddenNotes: readonly string[] = [],
): string[] {
  if (!categoryId || maxCount <= 0 || transactions.length === 0) {
    return [];
  }

  const hiddenSet = new Set(
    hiddenNotes.map((item) => item.trim()).filter(Boolean),
  );
  const hasValidReference = isValidDateString(referenceDate);
  const aggregates = new Map<string, NoteAggregate>();

  for (const tx of transactions) {
    if (tx.type !== type || tx.categoryId !== categoryId) continue;

    const trimmed = tx.note.trim();
    if (!trimmed || hiddenSet.has(trimmed)) continue;

    let increment = BASE_FREQUENCY_SCORE;
    if (hasValidReference && isValidDateString(tx.date)) {
      const ageDays = Math.abs(diffDays(tx.date, referenceDate));
      if (ageDays <= RECENCY_WINDOW_DAYS) {
        increment += RECENCY_BONUS_SCORE;
      }
    }

    const existing = aggregates.get(trimmed);
    if (existing) {
      existing.score += increment;
      if (tx.date > existing.latestDate) {
        existing.latestDate = tx.date;
      }
      if (tx.createdAt > existing.latestCreatedAt) {
        existing.latestCreatedAt = tx.createdAt;
      }
    } else {
      aggregates.set(trimmed, {
        note: trimmed,
        score: increment,
        latestDate: tx.date,
        latestCreatedAt: tx.createdAt,
      });
    }
  }

  if (aggregates.size === 0) {
    return [];
  }

  return Array.from(aggregates.values())
    .sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      if (b.latestDate !== a.latestDate) {
        return b.latestDate > a.latestDate ? 1 : -1;
      }
      return b.latestCreatedAt - a.latestCreatedAt;
    })
    .slice(0, maxCount)
    .map((item) => item.note);
}
