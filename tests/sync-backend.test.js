import test from "node:test";
import assert from "node:assert/strict";
import { emptyState } from "../js/core/model.js";
import { addBook, saveMinutes } from "../js/core/actions.js";
import { createVaultKeys, encryptState } from "../js/core/crypto-sync.js";
import { createRemoteVault, fetchRemoteVault, putRemoteVault, syncOnce, deleteRemoteVault } from "../js/core/sync-client.js";

const baseUrl = process.env.BOOKBUMPS_SYNC_URL || "http://127.0.0.1:8787";

test("sync backend stores ciphertext and rejects blank overwrites", async () => {
  const keys = await createVaultKeys();
  const local = emptyState();
  addBook(local, { title: "Sync Sample", totalPages: 140, status: "reading", startDate: "2026-12-01" });
  saveMinutes(local, "2026-12-28", 50);

  const first = await syncOnce({ baseUrl, material: keys, localState: local });
  assert.equal(first.uploaded, true);

  const remote = await fetchRemoteVault(baseUrl, keys);
  assert.equal(remote.empty, false);
  assert.equal(String(remote.ciphertext).includes("Sync Sample"), false);

  const blank = emptyState();
  const pulled = await syncOnce({ baseUrl, material: keys, localState: blank });
  assert.equal(pulled.downloaded, true);
  assert.equal(pulled.state.books[0].title, "Sync Sample");
  assert.equal(pulled.state.dailyMinutes[0].minutes, 50);

  const encryptedBlank = await encryptState(keys.encKey, blank);
  await assert.rejects(
    () => putRemoteVault(baseUrl, keys, encryptedBlank, { expectedRevision: pulled.revision, empty: true }),
    /blank device|409|overwrite/i
  );
});

test("conflicting revisions do not silently drop the newer remote copy", async () => {
  const keys = await createVaultKeys();
  const deviceA = emptyState();
  saveMinutes(deviceA, "2026-12-20", 10);
  const created = await syncOnce({ baseUrl, material: keys, localState: deviceA });

  const deviceB = emptyState();
  saveMinutes(deviceB, "2026-12-21", 22);
  const merged = await syncOnce({ baseUrl, material: keys, localState: deviceB });
  assert.equal(merged.state.dailyMinutes.length, 2);

  const stale = await encryptState(keys.encKey, deviceA);
  await assert.rejects(
    () => putRemoteVault(baseUrl, keys, stale, { expectedRevision: created.revision, empty: false }),
    /conflict|409/i
  );
});

test("synced copy can be deleted", async () => {
  const keys = await createVaultKeys();
  const state = emptyState();
  saveMinutes(state, "2026-12-22", 12);
  await syncOnce({ baseUrl, material: keys, localState: state });
  await deleteRemoteVault(baseUrl, keys);
  await assert.rejects(() => fetchRemoteVault(baseUrl, keys), /not found|404/i);
});

test("origin checks and payload limits are enforced", async () => {
  const denied = await fetch(`${baseUrl}/health`, { headers: { Origin: "https://evil.example" } });
  assert.equal(denied.status, 403);

  const keys = await createVaultKeys();
  const huge = "a".repeat(2_100_000);
  const response = await fetch(`${baseUrl}/v1/vaults`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      authorization: `Bearer ${keys.authToken}`,
      Origin: "http://127.0.0.1:4173",
    },
    body: JSON.stringify({
      vaultId: keys.vaultId,
      authHash: keys.authHash,
      iv: "abcdabcdabcdabcd",
      ciphertext: huge,
      empty: false,
    }),
  });
  assert.equal(response.status, 413);
});
