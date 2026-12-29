import test from "node:test";
import assert from "node:assert/strict";
import { emptyState } from "../js/core/model.js";
import { addBook, saveMinutes, saveProgress } from "../js/core/actions.js";
import { bookPaceStatus, currentPage } from "../js/core/stats.js";
import { looksLikeBookbumpsExport, validateBookInput, validateProgress } from "../js/core/validate.js";

test("rejects pages beyond the book and finish dates before start dates", () => {
  const book = validateBookInput({
    title: "Too Far",
    totalPages: 100,
    status: "reading",
    startDate: "2026-05-10",
    finishDate: "2026-05-01",
    currentPage: 140,
  });
  assert.equal(book.ok, false);
  assert.ok(book.errors.some((error) => /before the start/.test(error)));
  assert.ok(book.errors.some((error) => /last page/.test(error)));
});

test("want-to-read books do not require dates or pages", () => {
  const result = validateBookInput({ title: "Later", status: "want" });
  assert.equal(result.ok, true);
});

test("a second progress update on the same day replaces the first", () => {
  const state = emptyState();
  const book = addBook(state, { title: "Daily", totalPages: 200, status: "reading", startDate: "2026-12-01" }).book;
  saveProgress(state, "2026-12-29", book.id, 20);
  saveProgress(state, "2026-12-29", book.id, 35);
  assert.equal(state.progress.length, 1);
  assert.equal(currentPage(state, book), 35);
});

test("finished books are not marked behind", () => {
  const state = emptyState();
  const book = addBook(state, {
    title: "Done Book",
    totalPages: 90,
    status: "finished",
    startDate: "2026-01-01",
    finishDate: "2026-02-01",
    completedDate: "2026-02-01",
    currentPage: 90,
  }).book;
  assert.equal(bookPaceStatus(state, book).key, "finished");
});

test("reaching the last page is reported so the book can be finished", () => {
  const state = emptyState();
  const book = addBook(state, { title: "Last Page", totalPages: 50, status: "reading", startDate: "2026-12-01" }).book;
  const result = saveProgress(state, "2026-12-29", book.id, 50);
  assert.equal(result.reachedEnd, true);
});

test("unrelated JSON is not treated as a backup", () => {
  assert.equal(looksLikeBookbumpsExport({ hello: "world" }), false);
  assert.equal(looksLikeBookbumpsExport({ books: [], dailyMinutes: [], settings: { year: 2026 } }), true);
});

test("saving minutes prefills by replacing the same date", () => {
  const state = emptyState();
  saveMinutes(state, "2026-12-29", 20);
  saveMinutes(state, "2026-12-29", 45);
  assert.equal(state.dailyMinutes.length, 1);
  assert.equal(state.dailyMinutes[0].minutes, 45);
});

test("progress validation blocks pages past the end", () => {
  const result = validateProgress({ totalPages: 10 }, 11);
  assert.equal(result.ok, false);
});
