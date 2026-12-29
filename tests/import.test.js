import test from "node:test";
import assert from "node:assert/strict";
import { emptyState } from "../js/core/model.js";
import { importGoodreadsBooks, importWantList, parseGoodreadsCSV } from "../js/core/goodreads.js";

const HEADER = "Book Id,Title,Author,Author l-f,Additional Authors,ISBN,ISBN13,My Rating,Publisher,Binding,Number of Pages,Year Published,Original Publication Year,Date Read,Date Added,Bookshelves,Bookshelves with positions,Exclusive Shelf,My Review,Spoiler,Private Notes,Read Count,Owned Copies";

function csv(rows) {
  return [HEADER, ...rows].join("\n");
}

test("parses a synthetic Goodreads export and selected shelves", () => {
  const text = csv([
    '11,Lantern Street,A. Writer,"Writer, A.",,="1111111111",="1111111111111",4,Press,Paperback,240,2020,2020,2024/02/03,2024/01/01,read,read (#1),read,,, ,1,0',
    '12,Quiet Orchard,B. Writer,"Writer, B.",,="2222222222",="2222222222222",0,Press,Paperback,180,2021,2021,,2026/01/04,"tbr-2027, to-read","tbr-2027 (#1)",to-read,,,,0,0',
    '13,Copper Line,C. Writer,"Writer, C.",,="",="",0,Press,Kindle,300,2022,2022,,2026/02/01,currently-reading,currently-reading (#1),currently-reading,,,,0,0',
  ]);
  const parsed = parseGoodreadsCSV(text);
  assert.equal(parsed.ok, true);
  assert.equal(parsed.books.length, 3);
  assert.ok(parsed.shelves.some((shelf) => shelf.name === "tbr-2027"));

  const state = emptyState();
  const first = importGoodreadsBooks(state, parsed.books, ["tbr-2027"]);
  assert.equal(first.added, 1);
  assert.equal(state.books[0].title, "Quiet Orchard");
  assert.equal(state.books[0].status, "want");
  assert.equal(state.books[0].author, "B. Writer");
  assert.equal(state.books[0].totalPages, 180);

  const second = importGoodreadsBooks(state, parsed.books, ["tbr-2027", "read"]);
  assert.equal(second.added, 1);
  assert.equal(second.skipped, 1);
  assert.equal(state.books.length, 2);
  const finished = state.books.find((book) => book.title === "Lantern Street");
  assert.equal(finished.status, "finished");
  assert.equal(finished.completedDate, "2024-02-03");
  assert.equal(finished.isbn13, "1111111111111");
  assert.equal(finished.rating, 4);
});

test("paste list adds want-to-read books and skips duplicates", () => {
  const state = emptyState();
  const first = importWantList(state, "North Road by Dana Hill\nSouth Pier — Eli Moss");
  assert.equal(first.added, 2);
  const second = importWantList(state, "North Road by Dana Hill");
  assert.equal(second.added, 0);
  assert.equal(second.skipped, 1);
  assert.equal(state.books.every((book) => book.status === "want"), true);
});
