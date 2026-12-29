import test from "node:test";
import assert from "node:assert/strict";
import { loadAndMigrate, migrateToV3 } from "../js/core/migrate.js";
import { LEGACY_STORAGE_KEY, STORAGE_KEY } from "../js/core/model.js";

function memoryStorage(initial = {}) {
  const data = { ...initial };
  return {
    getItem: (key) => (key in data ? data[key] : null),
    setItem: (key, value) => {
      data[key] = String(value);
    },
  };
}

test("migrates legacy local data without dropping books, minutes, or progress", () => {
  const legacy = {
    settings: { year: 2026, booksGoal: 52, minutesGoal: 30000, pagesPerHour: 30 },
    books: [
      {
        id: "book-1",
        title: "Sample Harbor",
        totalPages: 200,
        startDate: "2026-01-02",
        finishDate: "2026-03-01",
        finished: true,
        currentlyReading: false,
      },
      {
        id: "book-2",
        title: "Sample Ridge",
        totalPages: 320,
        startDate: "2026-12-01",
        finishDate: "2027-01-10",
        finished: false,
        currentlyReading: true,
      },
    ],
    dailyMinutes: [{ id: "m1", date: "2026-12-27", minutes: 60 }],
    progress: [{ id: "p1", date: "2026-12-28", bookId: "book-2", currentPage: 40 }],
  };

  const migrated = migrateToV3(legacy, new Date("2026-12-29T12:00:00"));
  assert.equal(migrated.schemaVersion, 3);
  assert.equal(migrated.books.length, 2);
  assert.equal(migrated.books[0].status, "finished");
  assert.equal(migrated.books[0].completedDate, "2026-03-01");
  assert.equal(migrated.books[1].status, "reading");
  assert.equal(migrated.books[1].currentPage, 40);
  assert.equal(migrated.dailyMinutes[0].minutes, 60);
  assert.equal(migrated.progress[0].currentPage, 40);
  assert.equal(migrated.years["2026"].booksGoal, 52);
  assert.equal(migrated.years["2026"].minutesGoal, 30000);
});

test("opening the new app keeps existing browser data", () => {
  const storage = memoryStorage({
    [LEGACY_STORAGE_KEY]: JSON.stringify({
      settings: { year: 2026, booksGoal: 40, minutesGoal: 10000, pagesPerHour: 28 },
      books: [{ id: "b", title: "Kept Book", totalPages: 100, finished: false, currentlyReading: true }],
      dailyMinutes: [{ date: "2026-12-20", minutes: 25 }],
      progress: [],
    }),
  });
  const result = loadAndMigrate(storage, new Date("2026-12-29T12:00:00"));
  assert.equal(result.migrated, true);
  assert.equal(result.state.books[0].title, "Kept Book");
  assert.equal(result.state.dailyMinutes[0].minutes, 25);
  assert.ok(storage.getItem(STORAGE_KEY));
  assert.ok(storage.getItem("readingTrackerPremium.v2_1.backup"));
});
