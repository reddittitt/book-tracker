import test from "node:test";
import assert from "node:assert/strict";
import { coverCacheKey, isbnCoverUrl, lookupCover } from "../js/core/covers.js";

test("cover cache keys prefer ISBN", () => {
  assert.equal(coverCacheKey({ title: "Dune", author: "Frank Herbert", isbn13: "9780441172719" }), "isbn:9780441172719");
});

test("ISBN cover URLs stay on the Open Library covers host", () => {
  assert.match(isbnCoverUrl("9780141439518"), /^https:\/\/covers\.openlibrary\.org\/b\/isbn\/9780141439518-M\.jpg/);
});

test("a well-known public book returns a real cover", async () => {
  const storage = {
    data: {},
    getItem(key) { return this.data[key] || null; },
    setItem(key, value) { this.data[key] = String(value); },
  };
  const found = await lookupCover({ title: "Pride and Prejudice", author: "Jane Austen" }, { storage });
  assert.ok(found.coverUrl, "expected a cover URL");
  const response = await fetch(found.coverUrl, { redirect: "follow" });
  assert.equal(response.ok, true);
  assert.match(response.headers.get("content-type") || "", /image/);
});
