import { parseCSV, rowsToObjects } from "./csv.js";
import { normalizeBook } from "./model.js";
import { uid, nowISO } from "./ids.js";

export const GOODREADS_HEADERS = [
  "Book Id",
  "Title",
  "Author",
  "Author l-f",
  "Additional Authors",
  "ISBN",
  "ISBN13",
  "My Rating",
  "Publisher",
  "Binding",
  "Number of Pages",
  "Year Published",
  "Original Publication Year",
  "Date Read",
  "Date Added",
  "Bookshelves",
  "Bookshelves with positions",
  "Exclusive Shelf",
  "My Review",
  "Spoiler",
  "Private Notes",
  "Read Count",
  "Owned Copies",
];

export function cleanGoodreadsIsbn(value) {
  return String(value || "")
    .replace(/^="/, "")
    .replace(/"$/, "")
    .replace(/[^0-9Xx]/g, "");
}

export function parseGoodreadsDate(value) {
  const raw = String(value || "").trim();
  if (!raw) return "";
  const slash = raw.match(/^(\d{4})\/(\d{1,2})\/(\d{1,2})$/);
  if (slash) {
    return `${slash[1]}-${slash[2].padStart(2, "0")}-${slash[3].padStart(2, "0")}`;
  }
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) return raw;
  return "";
}

export function splitShelves(value) {
  return String(value || "")
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
}

export function parseGoodreadsCSV(text) {
  const rows = parseCSV(text);
  if (!rows.length) return { ok: false, errors: ["The file is empty."], books: [], shelves: [] };
  const headers = rows[0].map((header) => String(header || "").trim());
  if (!headers.includes("Title") || !headers.includes("Author") || !headers.includes("Exclusive Shelf")) {
    return { ok: false, errors: ["This does not look like a Goodreads library export."], books: [], shelves: [] };
  }
  const objects = rowsToObjects(rows);
  const shelfCounts = new Map();
  const books = objects.map((row) => {
    const exclusive = String(row["Exclusive Shelf"] || "").trim();
    const shelves = splitShelves(row.Bookshelves);
    const allShelves = Array.from(new Set([exclusive, ...shelves].filter(Boolean)));
    for (const shelf of allShelves) shelfCounts.set(shelf, (shelfCounts.get(shelf) || 0) + 1);
    const dateRead = parseGoodreadsDate(row["Date Read"]);
    const pages = Number(row["Number of Pages"] || 0);
    let status = "want";
    if (exclusive === "read" || dateRead) status = "finished";
    else if (exclusive === "currently-reading") status = "reading";
    return {
      goodreadsId: String(row["Book Id"] || "").trim(),
      title: String(row.Title || "").trim(),
      author: String(row.Author || "").trim(),
      isbn: cleanGoodreadsIsbn(row.ISBN),
      isbn13: cleanGoodreadsIsbn(row.ISBN13),
      totalPages: Number.isFinite(pages) ? pages : 0,
      rating: Number(row["My Rating"] || 0),
      completedDate: dateRead,
      shelves: allShelves,
      exclusiveShelf: exclusive,
      status,
      notes: String(row["Private Notes"] || "").trim(),
    };
  }).filter((book) => book.title);

  const shelves = Array.from(shelfCounts.entries())
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => a.name.localeCompare(b.name));

  return { ok: true, errors: [], books, shelves };
}

export function bookFingerprint(book) {
  const isbn = book.isbn13 || book.isbn;
  if (isbn) return `isbn:${isbn}`;
  if (book.goodreadsId) return `gr:${book.goodreadsId}`;
  return `ta:${String(book.title || "").trim().toLowerCase()}|${String(book.author || "").trim().toLowerCase()}`;
}

export function selectGoodreadsBooks(parsedBooks, selectedShelves) {
  const selected = new Set(selectedShelves);
  return parsedBooks.filter((book) => book.shelves.some((shelf) => selected.has(shelf)));
}

export function importGoodreadsBooks(state, parsedBooks, selectedShelves) {
  const chosen = selectGoodreadsBooks(parsedBooks, selectedShelves);
  const existing = new Set(state.books.map(bookFingerprint));
  let added = 0;
  let skipped = 0;
  for (const item of chosen) {
    const fingerprint = bookFingerprint(item);
    if (existing.has(fingerprint)) {
      skipped += 1;
      continue;
    }
    const book = normalizeBook({
      id: uid(),
      title: item.title,
      author: item.author,
      totalPages: item.totalPages,
      isbn: item.isbn,
      isbn13: item.isbn13,
      status: item.status,
      completedDate: item.status === "finished" ? item.completedDate : "",
      startDate: item.status === "reading" ? item.completedDate : "",
      currentPage: item.status === "finished" ? item.totalPages : 0,
      rating: item.rating,
      notes: item.notes,
      goodreadsId: item.goodreadsId,
      shelves: item.shelves,
      createdAt: nowISO(),
      updatedAt: nowISO(),
    });
    state.books.push(book);
    existing.add(fingerprint);
    added += 1;
  }
  return { added, skipped, considered: chosen.length };
}

export function parseTitleAuthorList(text) {
  return String(text || "")
    .split(/\n+/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const by = line.split(/\s+by\s+/i);
      if (by.length >= 2) return { title: by[0].trim(), author: by.slice(1).join(" by ").trim() };
      const dash = line.split(/\s+[—–-]\s+/);
      if (dash.length >= 2) return { title: dash[0].trim(), author: dash.slice(1).join(" - ").trim() };
      const comma = line.split(",");
      if (comma.length >= 2) return { title: comma[0].trim(), author: comma.slice(1).join(",").trim() };
      return { title: line, author: "" };
    });
}

export function importWantList(state, text) {
  const items = parseTitleAuthorList(text);
  const existing = new Set(state.books.map(bookFingerprint));
  let added = 0;
  let skipped = 0;
  for (const item of items) {
    const fingerprint = bookFingerprint(item);
    if (!item.title || existing.has(fingerprint)) {
      skipped += 1;
      continue;
    }
    state.books.push(normalizeBook({
      id: uid(),
      title: item.title,
      author: item.author,
      status: "want",
      totalPages: 0,
      createdAt: nowISO(),
      updatedAt: nowISO(),
    }));
    existing.add(fingerprint);
    added += 1;
  }
  return { added, skipped };
}
