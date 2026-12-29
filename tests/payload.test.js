import test from "node:test";
import assert from "node:assert/strict";
import { emptyState } from "../js/core/model.js";
import { addBook, saveMinutes, saveProgress } from "../js/core/actions.js";
import { createVaultKeys, encryptState } from "../js/core/crypto-sync.js";

test("a Goodreads-sized library plus years of logs fits the sync limit", async () => {
  const state = emptyState(new Date("2026-12-29T12:00:00"));
  for (let i = 0; i < 400; i += 1) {
    addBook(state, {
      title: `Sample Title ${i}`,
      author: `Author ${i}`,
      totalPages: 280,
      status: i < 8 ? "reading" : i < 40 ? "want" : "finished",
      startDate: "2024-01-01",
      finishDate: "2024-02-01",
      completedDate: i >= 40 ? "2024-02-01" : "",
      isbn13: `97800000${String(i).padStart(5, "0")}`,
    });
  }
  const start = new Date(2022, 0, 1);
  for (let i = 0; i < 365 * 4; i += 1) {
    const date = new Date(start);
    date.setDate(start.getDate() + i);
    const iso = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
    saveMinutes(state, iso, 30);
  }
  for (const book of state.books.slice(0, 8)) {
    saveProgress(state, "2026-12-28", book.id, 40);
  }
  const keys = await createVaultKeys();
  const encrypted = await encryptState(keys.encKey, state);
  const body = JSON.stringify({ expectedRevision: 1, empty: false, ...encrypted });
  assert.ok(encrypted.ciphertext.length < 2_000_000, `ciphertext ${encrypted.ciphertext.length}`);
  assert.ok(body.length < 2_500_000, `body ${body.length}`);
});
