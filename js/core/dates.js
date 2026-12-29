export function todayISO(now = new Date()) {
  const off = now.getTimezoneOffset();
  const local = new Date(now.getTime() - off * 60 * 1000);
  return local.toISOString().slice(0, 10);
}

export function parseISO(value) {
  const [y, m, d] = String(value || "").split("-").map(Number);
  if (!y || !m || !d) return null;
  return new Date(y, m - 1, d);
}

export function isISODate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(value || ""))) return false;
  const date = parseISO(value);
  if (!date) return false;
  return (
    date.getFullYear() === Number(value.slice(0, 4)) &&
    date.getMonth() === Number(value.slice(5, 7)) - 1 &&
    date.getDate() === Number(value.slice(8, 10))
  );
}

export function addDays(iso, days) {
  const date = parseISO(iso);
  if (!date) return "";
  date.setDate(date.getDate() + days);
  return todayISO(date);
}

export function daysInYear(year) {
  const start = new Date(year, 0, 1);
  const end = new Date(year + 1, 0, 1);
  return Math.round((end - start) / 86400000);
}

export function dayOfYear(year, now = new Date()) {
  const start = new Date(year, 0, 1);
  const local = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  if (local < start) return 0;
  if (local.getFullYear() > year) return daysInYear(year);
  return Math.floor((local - start) / 86400000) + 1;
}

export function daysBetween(fromISO, toISO) {
  const from = parseISO(fromISO);
  const to = parseISO(toISO);
  if (!from || !to) return 0;
  return Math.round((to - from) / 86400000);
}

export function yearOf(iso) {
  return Number(String(iso || "").slice(0, 4)) || 0;
}

export function monthKey(iso) {
  return String(iso || "").slice(0, 7);
}

export function clamp(n, min, max) {
  return Math.max(min, Math.min(max, n));
}
