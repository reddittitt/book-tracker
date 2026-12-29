import test from "node:test";
import assert from "node:assert/strict";
import { emptyState } from "../js/core/model.js";
import { addBook, saveMinutes } from "../js/core/actions.js";
import { mergeStates } from "../js/core/merge.js";
import { createVaultKeys, decryptState, encodePairingCode, decodePairingCode, encryptState } from "../js/core/crypto-sync.js";

test("a blank device keeps remote data instead of uploading emptiness", () => {
  const remote = emptyState();
  addBook(remote, { title: "Remote Book", totalPages: 100, status: "reading", startDate: "2026-12-01" });
  saveMinutes(remote, "2026-12-28", 40);
  const blank = emptyState();
  const merged = mergeStates(blank, remote);
  assert.equal(merged.state.books.length, 1);
  assert.equal(merged.state.dailyMinutes[0].minutes, 40);
  assert.equal(merged.tookRemote, true);
});

test("merge keeps unique minute logs from both devices", () => {
  const local = emptyState();
  const remote = emptyState();
  saveMinutes(local, "2026-12-27", 20);
  saveMinutes(remote, "2026-12-28", 35);
  const merged = mergeStates(local, remote);
  assert.equal(merged.state.dailyMinutes.length, 2);
});

test("pairing codes round-trip and encrypted payloads stay unreadable without the key", async () => {
  const keys = await createVaultKeys();
  const code = encodePairingCode(keys.vaultId, keys.masterKey);
  const decoded = decodePairingCode(code);
  assert.equal(decoded.vaultId, keys.vaultId);
  const state = emptyState();
  saveMinutes(state, "2026-12-29", 15);
  const encrypted = await encryptState(keys.encKey, state);
  assert.equal(encrypted.ciphertext.includes("2026-12-29"), false);
  const restored = await decryptState(keys.encKey, encrypted);
  assert.equal(restored.dailyMinutes[0].minutes, 15);
});
