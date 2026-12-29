import { todayISO } from "./dates.js";
import { nowISO, uid } from "./ids.js";
import {
  DEFAULT_PAGES_PER_HOUR,
  LEGACY_STORAGE_KEY,
  SCHEMA_VERSION,
  STORAGE_KEY,
  emptyState,
  emptyYearGoals,
  normalizeBook,
} from "./model.js";

function asArray(value) {
  return Array.isArray(value) ? value : [];
}

function inferCompletedDate(book, progress) {
  if (book.completedDate) return book.completedDate;
  const entries = progress
    .filter((row) => row.bookId === book.id)
    .slice()
    .sort((a, b) => String(b.date || "").localeCompare(String(a.date || "")));
  const last = entries[0];
  if (last?.date && Number(book.totalPages) > 0 && Number(last.currentPage) >= Number(book.totalPages)) {
    return last.date;
  }
  if (book.finishDate) return book.finishDate;
  if (last?.date) return last.date;
  return "";
}

function latestPage(bookId, progress, fallback = 0) {
  const entries = progress
    .filter((row) => row.bookId === bookId)
    .slice()
    .sort((a, b) => String(b.date || "").localeCompare(String(a.date || "")));
  if (!entries.length) return fallback;
  return Math.max(0, Number(entries[0].currentPage || 0));
}

export function migrateToV3(raw, now = new Date()) {
  if (!raw || typeof raw !== "object") return emptyState(now);

  if (Number(raw.schemaVersion) >= SCHEMA_VERSION && Array.isArray(raw.books) && Array.isArray(raw.dailyMinutes)) {
    return normalizeV3(raw, now);
  }

  const state = emptyState(now);
  const settings = raw.settings || {};
  const year = Number(settings.year) || now.getFullYear();
  state.settings.activeYear = year;
  state.settings.pagesPerHour = Number(settings.pagesPerHour) || DEFAULT_PAGES_PER_HOUR;
  state.years = {
    [String(year)]: emptyYearGoals({
      booksGoal: Number(settings.booksGoal) || emptyYearGoals().booksGoal,
      minutesGoal: Number(settings.minutesGoal) || emptyYearGoals().minutesGoal,
    }),
  };

  const progress = asArray(raw.progress).map((row) => ({
    id: row.id || uid(),
    date: row.date || "",
    bookId: row.bookId,
    currentPage: Math.max(0, Number(row.currentPage || 0)),
    updatedAt: row.updatedAt || nowISO(),
  }));

  state.books = asArray(raw.books).map((book) => {
    const finished = !!book.finished || book.status === "finished";
    const currentlyReading = book.currentlyReading !== false && !finished;
    const status = finished ? "finished" : currentlyReading ? "reading" : book.status || "paused";
    const normalized = normalizeBook({
      ...book,
      status,
      currentPage: book.currentPage ?? latestPage(book.id, progress, 0),
      completedDate: finished ? inferCompletedDate(book, progress) : "",
    });
    if (normalized.totalPages > 0) {
      normalized.currentPage = Math.min(normalized.currentPage, normalized.totalPages);
    }
    return normalized;
  });

  const minutesSource = asArray(raw.dailyMinutes).length ? raw.dailyMinutes : asArray(raw.logs);
  state.dailyMinutes = minutesSource.map((row) => ({
    id: row.id || uid(),
    date: row.date || "",
    minutes: Math.max(0, Number(row.minutes || 0)),
    updatedAt: row.updatedAt || nowISO(),
  }));
  state.progress = progress;
  state.timer.date = todayISO(now);
  state.meta.migratedFrom = raw.schemaVersion ? `v${raw.schemaVersion}` : "v2";
  state.meta.migratedAt = nowISO();
  return state;
}

export function normalizeV3(raw, now = new Date()) {
  const state = emptyState(now);
  const incoming = raw || {};
  state.settings = {
    ...state.settings,
    ...(incoming.settings || {}),
  };
  state.settings.activeYear = Number(state.settings.activeYear) || now.getFullYear();
  state.settings.pagesPerHour = Number(state.settings.pagesPerHour) || DEFAULT_PAGES_PER_HOUR;
  state.years = { ...(incoming.years || {}) };
  if (!state.years[String(state.settings.activeYear)]) {
    state.years[String(state.settings.activeYear)] = emptyYearGoals();
  }
  state.books = asArray(incoming.books).map((book) => normalizeBook(book));
  state.dailyMinutes = asArray(incoming.dailyMinutes).map((row) => ({
    id: row.id || uid(),
    date: row.date || "",
    minutes: Math.max(0, Number(row.minutes || 0)),
    updatedAt: row.updatedAt || nowISO(),
  }));
  state.progress = asArray(incoming.progress).map((row) => ({
    id: row.id || uid(),
    date: row.date || "",
    bookId: row.bookId,
    currentPage: Math.max(0, Number(row.currentPage || 0)),
    updatedAt: row.updatedAt || nowISO(),
  }));
  state.tombstones = asArray(incoming.tombstones);
  state.conflicts = asArray(incoming.conflicts);
  state.timer = {
    running: !!incoming.timer?.running,
    startedAt: incoming.timer?.startedAt || null,
    accumulatedMs: Number(incoming.timer?.accumulatedMs || 0),
    date: incoming.timer?.date || todayISO(now),
  };
  state.meta = {
    ...state.meta,
    ...(incoming.meta || {}),
    deviceId: incoming.meta?.deviceId || state.meta.deviceId,
  };
  state.schemaVersion = SCHEMA_VERSION;
  return state;
}

export function loadAndMigrate(storage, now = new Date()) {
  const currentRaw = storage.getItem(STORAGE_KEY);
  if (currentRaw) {
    try {
      return { state: migrateToV3(JSON.parse(currentRaw), now), migrated: false, source: "v3" };
    } catch {
      // Fall through to legacy recovery.
    }
  }

  const legacyRaw = storage.getItem(LEGACY_STORAGE_KEY);
  if (legacyRaw) {
    try {
      const migrated = migrateToV3(JSON.parse(legacyRaw), now);
      storage.setItem(STORAGE_KEY, JSON.stringify(migrated));
      if (!storage.getItem("readingTrackerPremium.v2_1.backup")) {
        storage.setItem("readingTrackerPremium.v2_1.backup", legacyRaw);
      }
      return { state: migrated, migrated: true, source: "legacy" };
    } catch {
      return { state: emptyState(now), migrated: false, source: "empty", error: "legacy-unreadable" };
    }
  }

  return { state: emptyState(now), migrated: false, source: "empty" };
}
