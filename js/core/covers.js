const CACHE_KEY = "bookbumps.covers.v1";
const MIN_GAP_MS = 350;

let lastRequestAt = 0;
let queue = Promise.resolve();

export function coverFallbackLabel(title) {
  const words = String(title || "Book").trim().split(/\s+/).slice(0, 2);
  return words.map((word) => word[0]?.toUpperCase() || "").join("") || "B";
}

export function openLibraryCoverUrl(coverId, size = "M") {
  if (!coverId) return "";
  return `https://covers.openlibrary.org/b/id/${encodeURIComponent(coverId)}-${size}.jpg`;
}

export function isbnCoverUrl(isbn, size = "M") {
  const clean = String(isbn || "").replace(/[^0-9Xx]/g, "");
  if (!clean) return "";
  return `https://covers.openlibrary.org/b/isbn/${encodeURIComponent(clean)}-${size}.jpg?default=false`;
}

function readCache(storage = globalThis.localStorage) {
  try {
    return JSON.parse(storage?.getItem(CACHE_KEY) || "{}");
  } catch {
    return {};
  }
}

function writeCache(cache, storage = globalThis.localStorage) {
  try {
    storage?.setItem(CACHE_KEY, JSON.stringify(cache));
  } catch {
    // Cache is best-effort.
  }
}

export function coverCacheKey(book) {
  const isbn = String(book.isbn13 || book.isbn || "").replace(/[^0-9Xx]/g, "");
  if (isbn) return `isbn:${isbn}`;
  return `ta:${String(book.title || "").trim().toLowerCase()}|${String(book.author || "").trim().toLowerCase()}`;
}

async function politeFetch(url, options) {
  const run = queue.then(async () => {
    const wait = Math.max(0, MIN_GAP_MS - (Date.now() - lastRequestAt));
    if (wait) await new Promise((resolve) => setTimeout(resolve, wait));
    lastRequestAt = Date.now();
    return fetch(url, options);
  });
  queue = run.catch(() => {});
  return run;
}

export async function searchOpenLibrary(query, { signal } = {}) {
  const q = String(query || "").trim();
  if (q.length < 2) return [];
  const url = new URL("https://openlibrary.org/search.json");
  url.searchParams.set("q", q);
  url.searchParams.set("limit", "8");
  url.searchParams.set("fields", "key,title,author_name,number_of_pages_median,cover_i,isbn,first_publish_year");
  const response = await politeFetch(url, { signal });
  if (!response.ok) throw new Error("Book search is unavailable right now.");
  const data = await response.json();
  return (data.docs || []).map((doc) => ({
    title: doc.title || "",
    author: Array.isArray(doc.author_name) ? doc.author_name[0] : "",
    totalPages: Number(doc.number_of_pages_median || 0),
    coverId: doc.cover_i || "",
    coverUrl: doc.cover_i ? openLibraryCoverUrl(doc.cover_i, "M") : "",
    isbn: Array.isArray(doc.isbn) ? String(doc.isbn.find((item) => String(item).length === 13) || doc.isbn[0] || "") : "",
    year: doc.first_publish_year || "",
    source: "Open Library",
  }));
}

export async function lookupCover(book, { storage } = {}) {
  const key = coverCacheKey(book);
  const cache = readCache(storage);
  if (cache[key]) return cache[key];

  let result = { coverUrl: "", coverId: "", isbn: book.isbn13 || book.isbn || "" };
  const isbn = String(book.isbn13 || book.isbn || "").replace(/[^0-9Xx]/g, "");
  if (isbn) {
    result.coverUrl = isbnCoverUrl(isbn, "M");
  }

  if (!result.coverUrl) {
    const query = [book.title, book.author].filter(Boolean).join(" ");
    const hits = await searchOpenLibrary(query);
    const hit = hits[0];
    if (hit) {
      result = {
        coverUrl: hit.coverUrl,
        coverId: hit.coverId,
        isbn: hit.isbn || result.isbn,
        totalPages: hit.totalPages,
      };
    }
  }

  cache[key] = result;
  writeCache(cache, storage);
  return result;
}

export async function enrichBookCovers(books, { enabled = true, storage, onBook } = {}) {
  if (!enabled) return { updated: 0 };
  let updated = 0;
  for (const book of books) {
    if (book.coverUrl) continue;
    try {
      const found = await lookupCover(book, { storage });
      if (found.coverUrl) {
        book.coverUrl = found.coverUrl;
        book.coverId = found.coverId || book.coverId;
        if (!book.isbn && found.isbn) book.isbn = found.isbn;
        if (!book.totalPages && found.totalPages) book.totalPages = found.totalPages;
        updated += 1;
        onBook?.(book);
      }
    } catch {
      // Keep going; a missing cover should not fail the import.
    }
  }
  return { updated };
}
