const te = new TextEncoder();
const td = new TextDecoder();

function bytesToB64(bytes) {
  let binary = "";
  const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  for (const b of arr) binary += String.fromCharCode(b);
  return btoa(binary);
}

function b64ToBytes(value) {
  const binary = atob(value);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) out[i] = binary.charCodeAt(i);
  return out;
}

function bytesToB64Url(bytes) {
  return bytesToB64(bytes).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function b64UrlToBytes(value) {
  const padded = value.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((value.length + 3) % 4);
  return b64ToBytes(padded);
}

export function randomBytes(length) {
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);
  return bytes;
}

export async function sha256Hex(bytes) {
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

async function hkdf(masterKey, info) {
  const key = await crypto.subtle.importKey("raw", masterKey, "HKDF", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits(
    {
      name: "HKDF",
      hash: "SHA-256",
      salt: te.encode("bookbumps-sync-v1"),
      info: te.encode(info),
    },
    key,
    256
  );
  return new Uint8Array(bits);
}

export async function createVaultKeys() {
  const vaultId = bytesToB64Url(randomBytes(16));
  const masterKey = randomBytes(32);
  return deriveVaultMaterial(vaultId, masterKey);
}

export async function deriveVaultMaterial(vaultId, masterKey) {
  const encRaw = await hkdf(masterKey, "enc");
  const authRaw = await hkdf(masterKey, "auth");
  const encKey = await crypto.subtle.importKey("raw", encRaw, "AES-GCM", false, ["encrypt", "decrypt"]);
  return {
    vaultId,
    masterKey,
    encKey,
    authToken: bytesToB64Url(authRaw),
    authHash: await sha256Hex(authRaw),
  };
}

export function encodePairingCode(vaultId, masterKey) {
  const payload = bytesToB64Url(concatBytes(b64UrlToBytes(vaultId), masterKey));
  return `BB1-${payload}`;
}

export function decodePairingCode(code) {
  const raw = String(code || "").trim().replace(/\s+/g, "");
  if (!raw.startsWith("BB1-")) throw new Error("That pairing code is not valid.");
  const bytes = b64UrlToBytes(raw.slice(4));
  if (bytes.length !== 48) throw new Error("That pairing code is not valid.");
  return {
    vaultId: bytesToB64Url(bytes.slice(0, 16)),
    masterKey: bytes.slice(16),
  };
}

function concatBytes(a, b) {
  const out = new Uint8Array(a.length + b.length);
  out.set(a, 0);
  out.set(b, a.length);
  return out;
}

export async function encryptState(encKey, state) {
  const iv = randomBytes(12);
  const plaintext = te.encode(JSON.stringify(state));
  const cipher = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, encKey, plaintext);
  return {
    iv: bytesToB64(iv),
    ciphertext: bytesToB64(new Uint8Array(cipher)),
  };
}

export async function decryptState(encKey, payload) {
  const iv = b64ToBytes(payload.iv);
  const cipher = b64ToBytes(payload.ciphertext);
  const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv }, encKey, cipher);
  return JSON.parse(td.decode(plain));
}

export function serializeMasterKey(masterKey) {
  return bytesToB64Url(masterKey);
}

export function parseMasterKey(value) {
  return b64UrlToBytes(value);
}

export { bytesToB64, b64ToBytes, bytesToB64Url };
