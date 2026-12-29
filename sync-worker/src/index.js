import { DurableObject } from "cloudflare:workers";

const MAX_BODY_BYTES = 2_500_000;
const MAX_CIPHERTEXT_CHARS = 2_000_000;
const VAULT_ID_RE = /^[A-Za-z0-9_-]{16,64}$/;

const DEFAULT_ORIGINS = [
  "https://bookbumps.com",
  "https://www.bookbumps.com",
  "http://localhost:4173",
  "http://127.0.0.1:4173",
  "http://localhost:8787",
  "http://127.0.0.1:8787",
];

function allowedOrigins(env) {
  const extra = String(env.ALLOWED_ORIGINS || "")
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
  return new Set([...DEFAULT_ORIGINS, ...extra]);
}

function corsHeaders(request, env) {
  const origin = request.headers.get("Origin") || "";
  const headers = {
    "Access-Control-Allow-Methods": "GET,POST,PUT,DELETE,OPTIONS",
    "Access-Control-Allow-Headers": "Authorization,Content-Type",
    "Access-Control-Max-Age": "86400",
    Vary: "Origin",
  };
  if (origin && allowedOrigins(env).has(origin)) {
    headers["Access-Control-Allow-Origin"] = origin;
  }
  return headers;
}

function json(request, env, status, body) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      ...corsHeaders(request, env),
    },
  });
}

function originAllowed(request, env) {
  const origin = request.headers.get("Origin");
  if (!origin) return true;
  return allowedOrigins(env).has(origin);
}

async function sha256Hex(bytes) {
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

function b64UrlToBytes(value) {
  const padded = String(value || "").replace(/-/g, "+").replace(/_/g, "/") + "===".slice((String(value || "").length + 3) % 4);
  const binary = atob(padded);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) out[i] = binary.charCodeAt(i);
  return out;
}

function timingSafeEqual(a, b) {
  const left = String(a || "");
  const right = String(b || "");
  if (left.length !== right.length) return false;
  let diff = 0;
  for (let i = 0; i < left.length; i += 1) diff |= left.charCodeAt(i) ^ right.charCodeAt(i);
  return diff === 0;
}

async function authHashFromRequest(request) {
  const header = request.headers.get("Authorization") || "";
  const token = header.startsWith("Bearer ") ? header.slice(7).trim() : "";
  if (!token) return "";
  try {
    return sha256Hex(b64UrlToBytes(token));
  } catch {
    return "";
  }
}

async function readJson(request) {
  const length = Number(request.headers.get("Content-Length") || 0);
  if (length > MAX_BODY_BYTES) {
    const error = new Error("Payload too large.");
    error.status = 413;
    throw error;
  }
  const text = await request.text();
  if (text.length > MAX_BODY_BYTES) {
    const error = new Error("Payload too large.");
    error.status = 413;
    throw error;
  }
  if (!text) return {};
  try {
    return JSON.parse(text);
  } catch {
    const error = new Error("Invalid JSON.");
    error.status = 400;
    throw error;
  }
}

function validVaultId(id) {
  return VAULT_ID_RE.test(String(id || ""));
}

function validCipherPayload(body) {
  if (typeof body.iv !== "string" || typeof body.ciphertext !== "string") return false;
  if (body.iv.length < 8 || body.iv.length > 64) return false;
  if (body.ciphertext.length > MAX_CIPHERTEXT_CHARS) {
    const error = new Error("Payload too large.");
    error.status = 413;
    throw error;
  }
  if (body.ciphertext.length < 8) return false;
  return true;
}

export class Vault extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.ctx.blockConcurrencyWhile(async () => {
      this.ctx.storage.sql.exec(`
        CREATE TABLE IF NOT EXISTS vault (
          id INTEGER PRIMARY KEY CHECK (id = 1),
          auth_hash TEXT NOT NULL,
          revision INTEGER NOT NULL,
          empty INTEGER NOT NULL,
          iv TEXT NOT NULL,
          ciphertext TEXT NOT NULL,
          updated_at TEXT NOT NULL
        )
      `);
    });
  }

  read() {
    const rows = this.ctx.storage.sql.exec("SELECT auth_hash, revision, empty, iv, ciphertext, updated_at FROM vault WHERE id = 1").toArray();
    return rows[0] || null;
  }

  async create(authHash, payload) {
    const existing = this.read();
    if (existing) return { status: 409, body: { error: "Vault already exists.", revision: existing.revision } };
    this.ctx.storage.sql.exec(
      "INSERT INTO vault (id, auth_hash, revision, empty, iv, ciphertext, updated_at) VALUES (1, ?, 1, ?, ?, ?, ?)",
      authHash,
      payload.empty ? 1 : 0,
      payload.iv,
      payload.ciphertext,
      new Date().toISOString()
    );
    return { status: 201, body: { revision: 1, empty: !!payload.empty } };
  }

  async get(authHash) {
    const existing = this.read();
    if (!existing) return { status: 404, body: { error: "Vault not found." } };
    if (!timingSafeEqual(existing.auth_hash, authHash)) return { status: 401, body: { error: "Unauthorized." } };
    return {
      status: 200,
      body: {
        revision: existing.revision,
        empty: !!existing.empty,
        iv: existing.iv,
        ciphertext: existing.ciphertext,
        updatedAt: existing.updated_at,
      },
    };
  }

  async put(authHash, payload) {
    const existing = this.read();
    if (!existing) return { status: 404, body: { error: "Vault not found." } };
    if (!timingSafeEqual(existing.auth_hash, authHash)) return { status: 401, body: { error: "Unauthorized." } };
    if (Number(payload.expectedRevision) !== Number(existing.revision)) {
      return {
        status: 409,
        body: {
          error: "Revision conflict.",
          revision: existing.revision,
          empty: !!existing.empty,
          iv: existing.iv,
          ciphertext: existing.ciphertext,
          updatedAt: existing.updated_at,
        },
      };
    }
    if (payload.empty && !existing.empty) {
      return { status: 409, body: { error: "A blank device cannot overwrite synced data.", revision: existing.revision } };
    }
    const revision = Number(existing.revision) + 1;
    this.ctx.storage.sql.exec(
      "UPDATE vault SET revision = ?, empty = ?, iv = ?, ciphertext = ?, updated_at = ? WHERE id = 1",
      revision,
      payload.empty ? 1 : 0,
      payload.iv,
      payload.ciphertext,
      new Date().toISOString()
    );
    return { status: 200, body: { revision, empty: !!payload.empty } };
  }

  async remove(authHash) {
    const existing = this.read();
    if (!existing) return { status: 404, body: { error: "Vault not found." } };
    if (!timingSafeEqual(existing.auth_hash, authHash)) return { status: 401, body: { error: "Unauthorized." } };
    this.ctx.storage.sql.exec("DELETE FROM vault WHERE id = 1");
    return { status: 200, body: { deleted: true } };
  }
}

export default {
  async fetch(request, env) {
    if (request.method === "OPTIONS") {
      if (!originAllowed(request, env)) return json(request, env, 403, { error: "Origin not allowed." });
      return new Response(null, { status: 204, headers: corsHeaders(request, env) });
    }

    if (!originAllowed(request, env)) return json(request, env, 403, { error: "Origin not allowed." });

    const ip = request.headers.get("CF-Connecting-IP") || "local";
    if (env.SYNC_RATE_LIMITER) {
      const { success } = await env.SYNC_RATE_LIMITER.limit({ key: ip });
      if (!success) return json(request, env, 429, { error: "Too many requests." });
    }

    const url = new URL(request.url);
    if (url.pathname === "/health") return json(request, env, 200, { ok: true });

    try {
      if (url.pathname === "/v1/vaults" && request.method === "POST") {
        const body = await readJson(request);
        if (!validVaultId(body.vaultId) || !/^[a-f0-9]{64}$/.test(String(body.authHash || "")) || !validCipherPayload(body)) {
          return json(request, env, 400, { error: "Invalid vault payload." });
        }
        const authHash = await authHashFromRequest(request);
        if (!timingSafeEqual(authHash, body.authHash)) return json(request, env, 401, { error: "Unauthorized." });
        const stub = env.VAULTS.getByName(body.vaultId);
        const result = await stub.create(body.authHash, body);
        return json(request, env, result.status, result.body);
      }

      const match = url.pathname.match(/^\/v1\/vaults\/([^/]+)$/);
      if (!match) return json(request, env, 404, { error: "Not found." });
      const vaultId = decodeURIComponent(match[1]);
      if (!validVaultId(vaultId)) return json(request, env, 400, { error: "Invalid vault id." });
      const authHash = await authHashFromRequest(request);
      if (!authHash) return json(request, env, 401, { error: "Unauthorized." });
      const stub = env.VAULTS.getByName(vaultId);

      if (request.method === "GET") {
        const result = await stub.get(authHash);
        return json(request, env, result.status, result.body);
      }
      if (request.method === "PUT") {
        const body = await readJson(request);
        if (!validCipherPayload(body) || !Number.isFinite(Number(body.expectedRevision))) {
          return json(request, env, 400, { error: "Invalid vault payload." });
        }
        const result = await stub.put(authHash, body);
        return json(request, env, result.status, result.body);
      }
      if (request.method === "DELETE") {
        const result = await stub.remove(authHash);
        return json(request, env, result.status, result.body);
      }
      return json(request, env, 405, { error: "Method not allowed." });
    } catch (error) {
      const status = error.status || 500;
      return json(request, env, status, { error: status === 500 ? "Server error." : error.message });
    }
  },
};
