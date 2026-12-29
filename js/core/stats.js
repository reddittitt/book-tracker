import { addDays, dayOfYear, daysBetween, daysInYear, monthKey, todayISO, yearOf } from "./dates.js";
import { yearGoals } from "./model.js";

export function minutesForDate(state, date) {
  const row = state.dailyMinutes.find((item) => item.date === date);
  return row ? Number(row.minutes || 0) : 0;
}

export function minutesForYear(state, year) {
  return state.dailyMinutes
    .filter((row) => yearOf(row.date) === Number(year))
    .reduce((sum, row) => sum + Number(row.minutes || 0), 0);
}

export function finishedInYear(state, year) {
  return state.books.filter((book) => book.status === "finished" && yearOf(book.completedDate) === Number(year));
}

export function readingStreak(state, today = todayISO()) {
  const dates = new Set(
    state.dailyMinutes.filter((row) => Number(row.minutes || 0) > 0).map((row) => row.date)
  );
  let cursor = dates.has(today) ? today : addDays(today, -1);
  let streak = 0;
  while (dates.has(cursor)) {
    streak += 1;
    cursor = addDays(cursor, -1);
  }
  return streak;
}

export function minutesThisWeek(state, today = todayISO()) {
  const start = addDays(today, -6);
  return state.dailyMinutes
    .filter((row) => row.date >= start && row.date <= today)
    .reduce((sum, row) => sum + Number(row.minutes || 0), 0);
}

export function latestProgress(state, bookId) {
  return state.progress
    .filter((row) => row.bookId === bookId)
    .slice()
    .sort((a, b) => String(b.date || "").localeCompare(String(a.date || "")) || String(b.updatedAt || "").localeCompare(String(a.updatedAt || "")))[0] || null;
}

export function currentPage(state, book) {
  if (!book) return 0;
  if (Number.isFinite(Number(book.currentPage))) return Number(book.currentPage);
  const latest = latestProgress(state, book.id);
  return latest ? Number(latest.currentPage || 0) : 0;
}

export function pagesLeft(state, book) {
  return Math.max(0, Number(book.totalPages || 0) - currentPage(state, book));
}

export function currentlyReading(state) {
  return state.books.filter((book) => book.status === "reading");
}

export function daysRemaining(finishDate, today = todayISO()) {
  if (!finishDate) return 0;
  return Math.max(1, daysBetween(today, finishDate));
}

export function estimatedMinutesLeft(state, book) {
  const speed = Math.max(1, Number(state.settings.pagesPerHour || 30));
  return Math.round((pagesLeft(state, book) / speed) * 60);
}

export function requiredMinutesPerDay(state, book, today = todayISO()) {
  if (!book || book.status === "finished" || book.status === "want") return 0;
  if (!book.finishDate) return 0;
  return Math.max(0, Math.round(estimatedMinutesLeft(state, book) / daysRemaining(book.finishDate, today)));
}

export function recentAverageMinutes(state, today = todayISO(), windowDays = 14) {
  const start = addDays(today, -(windowDays - 1));
  const rows = state.dailyMinutes.filter((row) => row.date >= start && row.date <= today);
  const total = rows.reduce((sum, row) => sum + Number(row.minutes || 0), 0);
  const observed = Math.max(1, daysBetween(start, today) + 1);
  return total / observed;
}

export function firstActivityDate(state, year) {
  const dates = [];
  for (const row of state.dailyMinutes) {
    if (yearOf(row.date) === Number(year) && Number(row.minutes) > 0) dates.push(row.date);
  }
  for (const book of state.books) {
    if (yearOf(book.startDate) === Number(year)) dates.push(book.startDate);
    if (yearOf(book.completedDate) === Number(year)) dates.push(book.completedDate);
  }
  return dates.sort()[0] || "";
}

export function observedPaceDays(state, year, today = todayISO()) {
  const first = firstActivityDate(state, year);
  if (!first) return 0;
  return Math.max(1, daysBetween(first, today) + 1);
}

export function bookPaceStatus(state, book, today = todayISO()) {
  if (!book) return { key: "unknown", label: "Unknown" };
  if (book.status === "finished") return { key: "finished", label: "Finished" };
  if (book.status === "want") return { key: "want", label: "Want to read" };
  if (book.status === "paused") return { key: "paused", label: "Paused" };

  const page = currentPage(state, book);
  if (book.totalPages > 0 && page >= book.totalPages) return { key: "done", label: "Ready to finish" };

  const startedRecently = book.startDate && daysBetween(book.startDate, today) <= 7;
  if (startedRecently) return { key: "starting", label: "Just started" };

  const required = requiredMinutesPerDay(state, book, today);
  if (!required) return { key: "reading", label: "Reading" };

  const readers = currentlyReading(state);
  const share = readers.length ? recentAverageMinutes(state, today) / readers.length : recentAverageMinutes(state, today);
  if (share <= 0) return { key: "reading", label: "Reading" };
  if (share + 0.5 >= required) return { key: "ontrack", label: "On track" };
  return { key: "behind", label: "Behind" };
}

export function yearMetrics(state, year, now = new Date()) {
  const goals = yearGoals(state, year);
  const elapsed = dayOfYear(year, now);
  const totalDays = daysInYear(year);
  const finished = finishedInYear(state, year).length;
  const minutesDone = minutesForYear(state, year);
  const booksGoal = Number(goals.booksGoal || 0);
  const minutesGoal = Number(goals.minutesGoal || 0);
  const paceDays = Math.max(elapsed, 0);
  const observed = observedPaceDays(state, year, todayISO(now));
  const historyDays = observed > 0 && observed < paceDays ? observed : paceDays;
  const avgMinDay = historyDays > 0 ? minutesDone / historyDays : 0;
  const minutesTarget = minutesGoal > 0 && totalDays > 0 ? minutesGoal / totalDays : 0;
  const booksTarget = booksGoal > 0 && totalDays > 0 ? (booksGoal / totalDays) * paceDays : 0;

  const minutesOnTrack = minutesGoal <= 0 || paceDays === 0 || avgMinDay + 0.01 >= minutesTarget;
  const booksOnTrack = booksGoal <= 0 || paceDays === 0 || finished + 0.01 >= booksTarget;
  let status = "Set goals to track pace.";
  if (paceDays === 0) status = "This year has not started yet.";
  else if (minutesGoal > 0 || booksGoal > 0) {
    status = minutesOnTrack && booksOnTrack ? "On track for this year's goals." : "Behind this year's goals.";
  }

  return {
    year: Number(year),
    elapsed,
    totalDays,
    finished,
    minutesDone,
    booksGoal,
    minutesGoal,
    avgMinDay: Math.round(avgMinDay),
    historyDays,
    minutesTarget: Math.round(minutesTarget),
    booksTarget,
    minutesOnTrack,
    booksOnTrack,
    status,
    booksPct: booksGoal > 0 ? Math.min(1, finished / booksGoal) : 0,
    minutesPct: minutesGoal > 0 ? Math.min(1, minutesDone / minutesGoal) : 0,
  };
}

export function monthlyMinutes(state, year) {
  const months = Array.from({ length: 12 }, (_, i) => ({
    month: i + 1,
    key: `${year}-${String(i + 1).padStart(2, "0")}`,
    minutes: 0,
    books: 0,
  }));
  for (const row of state.dailyMinutes) {
    if (yearOf(row.date) !== Number(year)) continue;
    const idx = Number(row.date.slice(5, 7)) - 1;
    if (months[idx]) months[idx].minutes += Number(row.minutes || 0);
  }
  for (const book of finishedInYear(state, year)) {
    const idx = Number(String(book.completedDate).slice(5, 7)) - 1;
    if (months[idx]) months[idx].books += 1;
  }
  return months;
}

export function heatmap(state, year) {
  const map = new Map();
  for (const row of state.dailyMinutes) {
    if (yearOf(row.date) === Number(year)) map.set(row.date, Number(row.minutes || 0));
  }
  return map;
}

export function paceForecast(state, year, now = new Date()) {
  const metrics = yearMetrics(state, year, now);
  const remainingDays = Math.max(0, metrics.totalDays - metrics.elapsed);
  const booksLeft = Math.max(0, metrics.booksGoal - metrics.finished);
  const minutesLeft = Math.max(0, metrics.minutesGoal - metrics.minutesDone);
  const paceDays = metrics.historyDays || metrics.elapsed;
  const booksPerDay = paceDays > 0 ? metrics.finished / paceDays : 0;
  const minutesPerDay = paceDays > 0 ? metrics.minutesDone / paceDays : 0;
  const projectedBooks = metrics.finished + booksPerDay * remainingDays;
  const projectedMinutes = metrics.minutesDone + minutesPerDay * remainingDays;
  return {
    ...metrics,
    remainingDays,
    booksLeft,
    minutesLeft,
    booksPerDayNeeded: remainingDays > 0 ? booksLeft / remainingDays : booksLeft,
    minutesPerDayNeeded: remainingDays > 0 ? Math.ceil(minutesLeft / remainingDays) : minutesLeft,
    booksPerWeekNeeded: remainingDays > 0 ? (booksLeft / remainingDays) * 7 : booksLeft,
    minutesPerWeekNeeded: remainingDays > 0 ? Math.ceil((minutesLeft / remainingDays) * 7) : minutesLeft,
    projectedBooks: Math.round(projectedBooks * 10) / 10,
    projectedMinutes: Math.round(projectedMinutes),
    booksGoalReachable: projectedBooks + 0.05 >= metrics.booksGoal || metrics.booksGoal === 0,
    minutesGoalReachable: projectedMinutes + 0.5 >= metrics.minutesGoal || metrics.minutesGoal === 0,
  };
}

export function yearRecap(state, year) {
  const finished = finishedInYear(state, year);
  const minutes = minutesForYear(state, year);
  const daysRead = state.dailyMinutes.filter((row) => yearOf(row.date) === Number(year) && Number(row.minutes) > 0).length;
  const pages = finished.reduce((sum, book) => sum + Number(book.totalPages || 0), 0);
  const topMonth = monthlyMinutes(state, year).slice().sort((a, b) => b.minutes - a.minutes)[0];
  return {
    year: Number(year),
    finished,
    minutes,
    daysRead,
    pages,
    topMonth,
    streak: readingStreak(state, `${year}-12-31`),
  };
}

export function previousYears(state) {
  const years = new Set(Object.keys(state.years || {}).map(Number));
  for (const row of state.dailyMinutes) years.add(yearOf(row.date));
  for (const book of state.books) {
    if (book.completedDate) years.add(yearOf(book.completedDate));
  }
  return Array.from(years).filter(Boolean).sort((a, b) => b - a);
}

export function needsYearSetup(state, now = new Date()) {
  const calendarYear = now.getFullYear();
  return !state.years[String(calendarYear)];
}

export { monthKey };
