import { isISODate } from "./dates.js";
import { BOOK_STATUSES } from "./model.js";

export function validateBookInput(input, { partial = false } = {}) {
  const errors = [];
  const title = String(input.title || "").trim();
  if (!partial || input.title !== undefined) {
    if (!title) errors.push("Title is required.");
  }

  const status = input.status || "reading";
  if (!BOOK_STATUSES.includes(status)) errors.push("Choose a valid reading status.");

  const pages = input.totalPages === "" || input.totalPages == null ? 0 : Number(input.totalPages);
  if (status !== "want") {
    if (!Number.isFinite(pages) || pages < 1) errors.push("Page count must be at least 1.");
  } else if (input.totalPages !== "" && input.totalPages != null && (!Number.isFinite(pages) || pages < 0)) {
    errors.push("Page count cannot be negative.");
  }

  const startDate = input.startDate || "";
  const finishDate = input.finishDate || "";
  const completedDate = input.completedDate || "";

  if (status === "want") {
    if (startDate && !isISODate(startDate)) errors.push("Start date is invalid.");
    if (finishDate && !isISODate(finishDate)) errors.push("Finish date is invalid.");
  } else {
    if (startDate && !isISODate(startDate)) errors.push("Start date is invalid.");
    if (finishDate && !isISODate(finishDate)) errors.push("Target finish date is invalid.");
    if (startDate && finishDate && finishDate < startDate) {
      errors.push("Finish date cannot be before the start date.");
    }
  }

  if (completedDate && !isISODate(completedDate)) errors.push("Completion date is invalid.");
  if (completedDate && startDate && completedDate < startDate) {
    errors.push("Completion date cannot be before the start date.");
  }

  if (input.currentPage != null && input.currentPage !== "") {
    const page = Number(input.currentPage);
    if (!Number.isFinite(page) || page < 0) errors.push("Current page cannot be negative.");
    if (pages > 0 && page > pages) errors.push("Current page cannot be past the last page.");
  }

  return { ok: errors.length === 0, errors };
}

export function validateProgress(book, page) {
  const errors = [];
  if (!book) errors.push("Choose a book.");
  const value = Number(page);
  if (!Number.isFinite(value) || value < 0) errors.push("Current page cannot be negative.");
  if (book && Number(book.totalPages) > 0 && value > Number(book.totalPages)) {
    errors.push("Current page cannot be past the last page.");
  }
  return { ok: errors.length === 0, errors };
}

export function validateMinutes(minutes) {
  const value = Number(minutes);
  if (!Number.isFinite(value) || value < 0) {
    return { ok: false, errors: ["Minutes must be zero or more."] };
  }
  return { ok: true, errors: [] };
}

export function looksLikeBookbumpsExport(data) {
  if (!data || typeof data !== "object" || Array.isArray(data)) return false;
  const hasBooks = Array.isArray(data.books);
  const hasMinutes = Array.isArray(data.dailyMinutes) || Array.isArray(data.logs);
  const hasSettings = data.settings && typeof data.settings === "object";
  const hasYears = data.years && typeof data.years === "object";
  if (data.schemaVersion >= 3) return hasBooks && Array.isArray(data.dailyMinutes);
  return hasBooks && (hasMinutes || hasSettings || hasYears);
}
