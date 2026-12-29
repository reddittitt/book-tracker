import { todayISO } from "./dates.js";
import { nowISO, uid } from "./ids.js";
import { emptyYearGoals, normalizeBook, touch, yearGoals } from "./model.js";
import { currentPage } from "./stats.js";
import { validateBookInput, validateMinutes, validateProgress } from "./validate.js";

function stamp() {
  return nowISO();
}

export function addTombstone(state, type, id) {
  state.tombstones = (state.tombstones || []).filter((row) => !(row.type === type && row.id === id));
  state.tombstones.push({ type, id, deletedAt: stamp() });
}

export function saveMinutes(state, date, minutes) {
  const check = validateMinutes(minutes);
  if (!check.ok) return check;
  const value = Math.round(Number(minutes));
  const existing = state.dailyMinutes.find((row) => row.date === date);
  if (existing) {
    existing.minutes = value;
    existing.updatedAt = stamp();
  } else {
    state.dailyMinutes.push({ id: uid(), date, minutes: value, updatedAt: stamp() });
  }
  touch(state);
  return { ok: true, errors: [] };
}

export function addMinutes(state, date, delta) {
  const current = state.dailyMinutes.find((row) => row.date === date);
  const next = Math.max(0, Number(current?.minutes || 0) + Number(delta || 0));
  return saveMinutes(state, date, next);
}

export function saveProgress(state, date, bookId, page) {
  const book = state.books.find((item) => item.id === bookId);
  const check = validateProgress(book, page);
  if (!check.ok) return check;
  const value = Math.round(Number(page));
  const existing = state.progress.find((row) => row.bookId === bookId && row.date === date);
  if (existing) {
    existing.currentPage = value;
    existing.updatedAt = stamp();
  } else {
    state.progress.push({ id: uid(), date, bookId, currentPage: value, updatedAt: stamp() });
  }
  book.currentPage = value;
  book.updatedAt = stamp();
  if (book.status === "want") book.status = "reading";
  if (!book.startDate) book.startDate = date;
  touch(state);
  const reachedEnd = book.totalPages > 0 && value >= book.totalPages;
  return { ok: true, errors: [], reachedEnd };
}

export function addBook(state, input) {
  const check = validateBookInput(input);
  if (!check.ok) return check;
  const book = normalizeBook({
    ...input,
    id: uid(),
    currentPage: Number(input.currentPage || 0),
    createdAt: stamp(),
    updatedAt: stamp(),
  });
  if (book.status === "finished" && !book.completedDate) book.completedDate = todayISO();
  if (book.status === "reading" && !book.startDate) book.startDate = todayISO();
  state.books.push(book);
  touch(state);
  return { ok: true, errors: [], book };
}

export function updateBook(state, id, input) {
  const book = state.books.find((item) => item.id === id);
  if (!book) return { ok: false, errors: ["Book not found."] };
  const merged = { ...book, ...input };
  const check = validateBookInput(merged);
  if (!check.ok) return check;
  Object.assign(book, normalizeBook({ ...merged, id: book.id, createdAt: book.createdAt, updatedAt: stamp() }));
  if (book.totalPages > 0) book.currentPage = Math.min(book.currentPage, book.totalPages);
  touch(state);
  return { ok: true, errors: [], book };
}

export function setBookStatus(state, id, status, today = todayISO()) {
  const book = state.books.find((item) => item.id === id);
  if (!book) return { ok: false, errors: ["Book not found."] };
  book.status = status;
  book.updatedAt = stamp();
  if (status === "reading" && !book.startDate) book.startDate = today;
  if (status === "finished") {
    book.completedDate = book.completedDate || today;
    if (book.totalPages > 0) book.currentPage = book.totalPages;
  }
  if (status !== "finished") book.completedDate = "";
  touch(state);
  return { ok: true, errors: [], book };
}

export function deleteBook(state, id) {
  const book = state.books.find((item) => item.id === id);
  if (!book) return { ok: false, errors: ["Book not found."] };
  const progress = state.progress.filter((row) => row.bookId === id);
  state.books = state.books.filter((item) => item.id !== id);
  state.progress = state.progress.filter((row) => row.bookId !== id);
  addTombstone(state, "book", id);
  for (const row of progress) addTombstone(state, "progress", row.id);
  touch(state);
  return { ok: true, errors: [], snapshot: { book, progress } };
}

export function restoreBook(state, snapshot) {
  if (!snapshot?.book) return;
  state.books.push(snapshot.book);
  state.progress.push(...(snapshot.progress || []));
  state.tombstones = (state.tombstones || []).filter(
    (row) => !(row.type === "book" && row.id === snapshot.book.id) &&
      !(row.type === "progress" && snapshot.progress?.some((item) => item.id === row.id))
  );
  touch(state);
}

export function deleteMinutes(state, id) {
  const row = state.dailyMinutes.find((item) => item.id === id);
  if (!row) return { ok: false, errors: ["Log not found."] };
  state.dailyMinutes = state.dailyMinutes.filter((item) => item.id !== id);
  addTombstone(state, "minutes", id);
  touch(state);
  return { ok: true, errors: [], snapshot: row };
}

export function restoreMinutes(state, snapshot) {
  if (!snapshot) return;
  state.dailyMinutes.push(snapshot);
  state.tombstones = (state.tombstones || []).filter((row) => !(row.type === "minutes" && row.id === snapshot.id));
  touch(state);
}

export function deleteProgress(state, id) {
  const row = state.progress.find((item) => item.id === id);
  if (!row) return { ok: false, errors: ["Progress entry not found."] };
  state.progress = state.progress.filter((item) => item.id !== id);
  const book = state.books.find((item) => item.id === row.bookId);
  if (book) book.currentPage = currentPage(state, { ...book, currentPage: undefined });
  addTombstone(state, "progress", id);
  touch(state);
  return { ok: true, errors: [], snapshot: row };
}

export function restoreProgress(state, snapshot) {
  if (!snapshot) return;
  state.progress.push(snapshot);
  const book = state.books.find((item) => item.id === snapshot.bookId);
  if (book) book.currentPage = currentPage(state, book);
  state.tombstones = (state.tombstones || []).filter((row) => !(row.type === "progress" && row.id === snapshot.id));
  touch(state);
}

export function saveYearGoals(state, year, goals) {
  const current = yearGoals(state, year);
  current.booksGoal = Math.max(0, Number(goals.booksGoal || 0));
  current.minutesGoal = Math.max(0, Number(goals.minutesGoal || 0));
  state.settings.activeYear = Number(year);
  touch(state);
  return { ok: true, errors: [] };
}

export function setupYear(state, year, goals = {}) {
  state.years[String(year)] = emptyYearGoals(goals);
  state.settings.activeYear = Number(year);
  touch(state);
}

export function timerElapsedMs(timer, now = Date.now()) {
  const base = Number(timer?.accumulatedMs || 0);
  if (timer?.running && timer.startedAt) return base + Math.max(0, now - Number(timer.startedAt));
  return base;
}

export function startTimer(state, now = Date.now(), today = todayISO()) {
  if (state.timer.date !== today && !state.timer.running) {
    state.timer = { running: false, startedAt: null, accumulatedMs: 0, date: today };
  }
  if (!state.timer.running) {
    state.timer.running = true;
    state.timer.startedAt = now;
    state.timer.date = state.timer.date || today;
  }
  touch(state);
}

export function pauseTimer(state, now = Date.now()) {
  if (state.timer.running) {
    state.timer.accumulatedMs = timerElapsedMs(state.timer, now);
    state.timer.running = false;
    state.timer.startedAt = null;
  }
  touch(state);
}

export function commitTimer(state, now = Date.now()) {
  pauseTimer(state, now);
  const minutes = Math.round(timerElapsedMs(state.timer, now) / 60000);
  if (minutes > 0) addMinutes(state, state.timer.date || todayISO(), minutes);
  state.timer = { running: false, startedAt: null, accumulatedMs: 0, date: todayISO() };
  touch(state);
  return minutes;
}
