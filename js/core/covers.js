export function coverFallbackLabel(title) {
  const words = String(title || "Book").trim().split(/\s+/).slice(0, 2);
  return words.map((word) => word[0]?.toUpperCase() || "").join("") || "B";
}

export function openLibraryCoverUrl(coverId, size = "M") {
  if (!coverId) return "";
  return `https://covers.openlibrary.org/b/id/${encodeURIComponent(coverId)}-${size}.jpg`;
}

export async function searchOpenLibrary(query, { signal } = {}) {
  const q = String(query || "").trim();
  if (q.length < 2) return [];
  const url = new URL("https://openlibrary.org/search.json");
  url.searchParams.set("q", q);
  url.searchParams.set("limit", "8");
  url.searchParams.set("fields", "key,title,author_name,number_of_pages_median,cover_i,isbn,first_publish_year");
  const response = await fetch(url, { signal });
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
