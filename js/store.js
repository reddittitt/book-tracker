import { STORAGE_KEY, SYNC_META_KEY } from "./core/model.js";
import { loadAndMigrate } from "./core/migrate.js";

export function loadState() {
  return loadAndMigrate(localStorage);
}

export function saveState(state) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
}

export function loadSyncMeta() {
  try {
    return JSON.parse(localStorage.getItem(SYNC_META_KEY) || "null");
  } catch {
    return null;
  }
}

export function saveSyncMeta(meta) {
  if (!meta) localStorage.removeItem(SYNC_META_KEY);
  else localStorage.setItem(SYNC_META_KEY, JSON.stringify(meta));
}
