import { todayISO } from "./dates.js";
import { nowISO, uid } from "./ids.js";

export const SCHEMA_VERSION = 3;
export const STORAGE_KEY = "bookbumps.v3";
export const LEGACY_STORAGE_KEY = "readingTrackerPremium.v2_1";
export const LEGACY_BACKUP_KEY = "readingTrackerPremium.v2_1.backup";
export const SYNC_META_KEY = "bookbumps.sync.v1";

export const BOOK_STATUSES = ["want", "reading", "paused", "finished"];

export const DEFAULT_BOOKS_GOAL = 24;
export const DEFAULT_MINUTES_GOAL = 12000;
export const DEFAULT_PAGES_PER_HOUR = 30;

export function emptyYearGoals(overrides = {}) {
  return {
    booksGoal: Number.isFinite(overrides.booksGoal) ? overrides.booksGoal : DEFAULT_BOOKS_GOAL,
    minutesGoal: Number.isFinite(overrides.minutesGoal) ? overrides.minutesGoal : DEFAULT_MINUTES_GOAL,
  };
}

export function emptyState(now = new Date()) {
  const year = now.getFullYear();
  return {
    schemaVersion: SCHEMA_VERSION,
    settings: {
      activeYear: year,
      pagesPerHour: DEFAULT_PAGES_PER_HOUR,
      coverSearchEnabled: true,
      lastBackupAt: null,
      backupReminderSnoozedUntil: null,
      shareRecapBookIds: [],
    },
    years: {
      [String(year)]: emptyYearGoals(),
    },
    books: [],
    dailyMinutes: [],
    progress: [],
    tombstones: [],
    conflicts: [],
    timer: {
      running: false,
      startedAt: null,
      accumulatedMs: 0,
      date: todayISO(now),
    },
    meta: {
      createdAt: nowISO(),
      updatedAt: nowISO(),
      deviceId: uid(),
    },
  };
}

export function touch(state) {
  state.meta ||= {};
  state.meta.updatedAt = nowISO();
  return state;
}

export function yearGoals(state, year) {
  const key = String(year);
  if (!state.years[key]) state.years[key] = emptyYearGoals();
  return state.years[key];
}

export function isBlankState(state) {
  if (!state) return true;
  const books = state.books?.length || 0;
  const minutes = (state.dailyMinutes || []).some((row) => Number(row.minutes) > 0);
  const progress = state.progress?.length || 0;
  return books === 0 && !minutes && progress === 0;
}

export function normalizeBook(book) {
  const status = BOOK_STATUSES.includes(book.status)
    ? book.status
    : book.finished
      ? "finished"
      : book.currentlyReading === false
        ? "paused"
        : "reading";
  return {
    id: book.id || uid(),
    title: String(book.title || "").trim(),
    author: String(book.author || "").trim(),
    totalPages: Number(book.totalPages) > 0 ? Number(book.totalPages) : 0,
    isbn: String(book.isbn || "").replace(/[^0-9Xx]/g, ""),
    isbn13: String(book.isbn13 || "").replace(/[^0-9Xx]/g, ""),
    coverUrl: book.coverUrl || "",
    coverId: book.coverId || "",
    status,
    startDate: book.startDate || "",
    finishDate: book.finishDate || "",
    completedDate: book.completedDate || "",
    currentPage: Math.max(0, Number(book.currentPage || 0)),
    rating: Number(book.rating || 0),
    notes: String(book.notes || ""),
    goodreadsId: String(book.goodreadsId || ""),
    shelves: Array.isArray(book.shelves) ? book.shelves.map(String) : [],
    createdAt: book.createdAt || nowISO(),
    updatedAt: book.updatedAt || nowISO(),
  };
}
