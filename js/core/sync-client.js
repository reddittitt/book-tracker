import { decryptState, encryptState } from "./crypto-sync.js";
import { isBlankState } from "./model.js";
import { mergeStates } from "./merge.js";
import { normalizeV3 } from "./migrate.js";

export class SyncError extends Error {
  constructor(message, status) {
    super(message);
    this.status = status;
  }
}

async function request(baseUrl, path, { method = "GET", token, body } = {}) {
  const response = await fetch(`${baseUrl.replace(/\/$/, "")}${path}`, {
    method,
    headers: {
      "content-type": "application/json",
      authorization: token ? `Bearer ${token}` : "",
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await response.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = { error: text };
  }
  if (!response.ok) {
    const error = new SyncError(data?.error || `Sync failed (${response.status})`, response.status);
    error.payload = data;
    throw error;
  }
  return data;
}

export async function createRemoteVault(baseUrl, material, encrypted, { empty }) {
  return request(baseUrl, "/v1/vaults", {
    method: "POST",
    token: material.authToken,
    body: {
      vaultId: material.vaultId,
      authHash: material.authHash,
      revision: 1,
      empty: !!empty,
      ...encrypted,
    },
  });
}

export async function fetchRemoteVault(baseUrl, material) {
  return request(baseUrl, `/v1/vaults/${encodeURIComponent(material.vaultId)}`, {
    token: material.authToken,
  });
}

export async function putRemoteVault(baseUrl, material, encrypted, { expectedRevision, empty }) {
  return request(baseUrl, `/v1/vaults/${encodeURIComponent(material.vaultId)}`, {
    method: "PUT",
    token: material.authToken,
    body: {
      expectedRevision,
      empty: !!empty,
      ...encrypted,
    },
  });
}

export async function deleteRemoteVault(baseUrl, material) {
  return request(baseUrl, `/v1/vaults/${encodeURIComponent(material.vaultId)}`, {
    method: "DELETE",
    token: material.authToken,
  });
}

export async function syncOnce({ baseUrl, material, localState, lastRevision = 0 }) {
  let remote;
  try {
    remote = await fetchRemoteVault(baseUrl, material);
  } catch (error) {
    if (error.status !== 404) throw error;
    if (isBlankState(localState)) {
      const encrypted = await encryptState(material.encKey, localState);
      const created = await createRemoteVault(baseUrl, material, encrypted, { empty: true });
      return { state: localState, revision: created.revision, uploaded: true, downloaded: false, conflicts: [] };
    }
    const encrypted = await encryptState(material.encKey, localState);
    const created = await createRemoteVault(baseUrl, material, encrypted, { empty: false });
    return { state: localState, revision: created.revision, uploaded: true, downloaded: false, conflicts: [] };
  }

  const remoteState = remote.empty ? normalizeV3({ schemaVersion: 3, books: [], dailyMinutes: [], progress: [] }) : await decryptState(material.encKey, remote);

  if (isBlankState(localState) && !remote.empty) {
    return { state: remoteState, revision: remote.revision, uploaded: false, downloaded: true, conflicts: [] };
  }

  if (!isBlankState(localState) && remote.empty) {
    const encrypted = await encryptState(material.encKey, localState);
    const saved = await putRemoteVault(baseUrl, material, encrypted, {
      expectedRevision: remote.revision,
      empty: false,
    });
    return { state: localState, revision: saved.revision, uploaded: true, downloaded: false, conflicts: [] };
  }

  const merged = mergeStates(localState, remoteState);
  if (isBlankState(merged.state) && !remote.empty) {
    return { state: remoteState, revision: remote.revision, uploaded: false, downloaded: true, conflicts: [] };
  }

  const encrypted = await encryptState(material.encKey, merged.state);
  try {
    const saved = await putRemoteVault(baseUrl, material, encrypted, {
      expectedRevision: remote.revision,
      empty: isBlankState(merged.state),
    });
    return {
      state: merged.state,
      revision: saved.revision,
      uploaded: true,
      downloaded: true,
      conflicts: merged.conflicts,
    };
  } catch (error) {
    if (error.status !== 409) throw error;
    const latest = error.payload;
    const latestState = latest.empty ? remoteState : await decryptState(material.encKey, latest);
    const retry = mergeStates(merged.state, latestState);
    const retryEncrypted = await encryptState(material.encKey, retry.state);
    const saved = await putRemoteVault(baseUrl, material, retryEncrypted, {
      expectedRevision: latest.revision,
      empty: isBlankState(retry.state),
    });
    return {
      state: retry.state,
      revision: saved.revision,
      uploaded: true,
      downloaded: true,
      conflicts: [...merged.conflicts, ...retry.conflicts],
    };
  }
}
