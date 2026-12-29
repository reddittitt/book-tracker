import { nowISO } from "./ids.js";
import { normalizeV3 } from "./migrate.js";
import { isBlankState } from "./model.js";

function later(a, b) {
  return String(a || "") >= String(b || "");
}

function tombstoneMap(list) {
  const map = new Map();
  for (const row of list || []) {
    const key = `${row.type}:${row.id}`;
    const prev = map.get(key);
    if (!prev || later(row.deletedAt, prev.deletedAt)) map.set(key, row);
  }
  return map;
}

function mergeById(localRows, remoteRows, tombstones, type, compareFields) {
  const map = new Map();
  const conflicts = [];
  for (const row of [...(remoteRows || []), ...(localRows || [])]) {
    const prev = map.get(row.id);
    if (!prev) {
      map.set(row.id, row);
      continue;
    }
    if (later(row.updatedAt, prev.updatedAt)) {
      if (compareFields && compareFields(prev, row)) {
        conflicts.push({ type, id: row.id, kept: row, other: prev });
      }
      map.set(row.id, row);
    } else if (compareFields && compareFields(prev, row) && !later(prev.updatedAt, row.updatedAt) && prev.updatedAt === row.updatedAt) {
      conflicts.push({ type, id: row.id, kept: prev, other: row });
    } else if (compareFields && compareFields(prev, row) && later(prev.updatedAt, row.updatedAt)) {
      conflicts.push({ type, id: row.id, kept: prev, other: row });
    }
  }
  return {
    rows: Array.from(map.values()).filter((row) => {
      const stone = tombstones.get(`${type}:${row.id}`);
      return !stone || later(row.updatedAt, stone.deletedAt);
    }),
    conflicts,
  };
}

function minutesDiffer(a, b) {
  return Number(a.minutes) !== Number(b.minutes) || a.date !== b.date;
}

function progressDiffer(a, b) {
  return Number(a.currentPage) !== Number(b.currentPage) || a.date !== b.date || a.bookId !== b.bookId;
}

function booksDiffer(a, b) {
  return a.title !== b.title || a.status !== b.status || Number(a.currentPage) !== Number(b.currentPage) || a.completedDate !== b.completedDate;
}

export function mergeStates(localState, remoteState) {
  const local = normalizeV3(localState);
  const remote = normalizeV3(remoteState);

  if (isBlankState(local) && !isBlankState(remote)) {
    return { state: remote, conflicts: [], tookRemote: true, tookLocal: false };
  }
  if (!isBlankState(local) && isBlankState(remote)) {
    return { state: local, conflicts: [], tookRemote: false, tookLocal: true };
  }

  const tombstones = tombstoneMap([...(remote.tombstones || []), ...(local.tombstones || [])]);
  const books = mergeById(local.books, remote.books, tombstones, "book", booksDiffer);
  const minutes = mergeById(local.dailyMinutes, remote.dailyMinutes, tombstones, "minutes", minutesDiffer);
  const progress = mergeById(local.progress, remote.progress, tombstones, "progress", progressDiffer);

  const years = { ...remote.years, ...local.years };
  for (const [year, goals] of Object.entries(remote.years || {})) {
    if (!local.years?.[year]) years[year] = goals;
  }

  const merged = normalizeV3({
    ...local,
    settings: {
      ...remote.settings,
      ...local.settings,
      lastBackupAt: local.settings.lastBackupAt || remote.settings.lastBackupAt,
    },
    years,
    books: books.rows,
    dailyMinutes: minutes.rows,
    progress: progress.rows,
    tombstones: Array.from(tombstones.values()),
    conflicts: [...books.conflicts, ...minutes.conflicts, ...progress.conflicts].map((item) => ({
      ...item,
      detectedAt: nowISO(),
    })),
    timer: local.timer?.running ? local.timer : remote.timer?.running ? remote.timer : local.timer,
    meta: {
      ...remote.meta,
      ...local.meta,
      updatedAt: nowISO(),
    },
  });

  return {
    state: merged,
    conflicts: merged.conflicts,
    tookRemote: false,
    tookLocal: false,
  };
}

export function resolveConflict(state, conflictId, choice) {
  const conflict = (state.conflicts || []).find((item) => item.id === conflictId && item.type);
  if (!conflict) return state;
  const winner = choice === "other" ? conflict.other : conflict.kept;
  if (conflict.type === "book") {
    state.books = state.books.map((row) => (row.id === winner.id ? winner : row));
  } else if (conflict.type === "minutes") {
    state.dailyMinutes = state.dailyMinutes.map((row) => (row.id === winner.id ? winner : row));
  } else if (conflict.type === "progress") {
    state.progress = state.progress.map((row) => (row.id === winner.id ? winner : row));
  }
  state.conflicts = state.conflicts.filter((item) => item !== conflict);
  return state;
}
