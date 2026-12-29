import test from "node:test";
import assert from "node:assert/strict";
import { emptyState } from "../js/core/model.js";
import { addBook, saveMinutes, setBookStatus } from "../js/core/actions.js";
import { bookPaceStatus, finishedInYear, needsYearSetup, paceForecast, readingStreak, yearMetrics } from "../js/core/stats.js";
import { todayISO } from "../js/core/dates.js";

test("finished counts stay inside the selected year", () => {
  const state = emptyState(new Date("2026-12-29T12:00:00"));
  addBook(state, { title: "Old Finish", totalPages: 100, status: "finished", startDate: "2026-01-01", completedDate: "2026-06-01" });
  addBook(state, { title: "New Finish", totalPages: 120, status: "finished", startDate: "2027-01-02", completedDate: "2027-01-04" });
  assert.equal(finishedInYear(state, 2026).length, 1);
  assert.equal(finishedInYear(state, 2027).length, 1);
});

test("a year that has not started shows zero elapsed days", () => {
  const state = emptyState(new Date("2026-12-29T12:00:00"));
  state.years["2027"] = { booksGoal: 24, minutesGoal: 12000 };
  const metrics = yearMetrics(state, 2027, new Date("2026-12-29T12:00:00"));
  assert.equal(metrics.elapsed, 0);
  assert.equal(metrics.totalDays, 365);
  assert.match(metrics.status, /not started/);
});

test("year setup is offered when the calendar year has no goals", () => {
  const state = emptyState(new Date("2026-06-01T12:00:00"));
  assert.equal(needsYearSetup(state, new Date("2026-06-01T12:00:00")), false);
  assert.equal(needsYearSetup(state, new Date("2027-01-01T12:00:00")), true);
});

test("streak continues if yesterday was logged and today is still open", () => {
  const state = emptyState(new Date("2026-12-29T12:00:00"));
  saveMinutes(state, "2026-12-27", 30);
  saveMinutes(state, "2026-12-28", 40);
  assert.equal(readingStreak(state, "2026-12-29"), 2);
});

test("year pace considers both books and minutes", () => {
  const state = emptyState(new Date("2026-07-02T12:00:00"));
  state.years["2026"] = { booksGoal: 24, minutesGoal: 12000 };
  saveMinutes(state, "2026-07-01", 8000);
  const book = addBook(state, { title: "Halfway", totalPages: 100, status: "reading", startDate: "2026-01-01" }).book;
  setBookStatus(state, book.id, "finished", "2026-03-01");
  const metrics = yearMetrics(state, 2026, new Date("2026-07-02T12:00:00"));
  assert.equal(metrics.minutesOnTrack, true);
  assert.equal(metrics.booksOnTrack, false);
  assert.match(metrics.status, /Behind/);
});

test("a newly started book reads as just started", () => {
  const state = emptyState(new Date("2026-12-29T12:00:00"));
  const book = addBook(state, {
    title: "Fresh Start",
    totalPages: 300,
    status: "reading",
    startDate: "2026-12-28",
    finishDate: "2027-01-20",
  }).book;
  assert.equal(bookPaceStatus(state, book, "2026-12-29").key, "starting");
});

test("forecasts use the observed reading window when history starts mid-year", () => {
  const state = emptyState(new Date("2026-12-29T12:00:00"));
  state.years["2026"] = { booksGoal: 24, minutesGoal: 12000 };
  saveMinutes(state, "2026-12-20", 40);
  saveMinutes(state, "2026-12-21", 40);
  saveMinutes(state, "2026-12-28", 40);
  const forecast = paceForecast(state, 2026, new Date("2026-12-29T12:00:00"));
  assert.ok(forecast.historyDays < 20);
  assert.ok(forecast.projectedMinutes > 130);
});

test("todayISO uses the local calendar date", () => {
  const localEvening = new Date(2026, 11, 29, 23, 30, 0);
  assert.equal(todayISO(localEvening), "2026-12-29");
  assert.equal(todayISO(new Date(2026, 0, 1, 0, 15, 0)), "2026-01-01");
});
