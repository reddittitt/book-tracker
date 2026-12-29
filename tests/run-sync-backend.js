import { spawn } from "node:child_process";
import { setTimeout as delay } from "node:timers/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const workerDir = path.join(root, "sync-worker");
const port = 8787;
const baseUrl = `http://127.0.0.1:${port}`;

async function waitForHealth(timeoutMs = 30000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(`${baseUrl}/health`);
      if (res.ok) return;
    } catch {
      // still starting
    }
    await delay(300);
  }
  throw new Error("Local sync backend did not start.");
}

const child = spawn("npx", ["wrangler", "dev", "--port", String(port), "--ip", "127.0.0.1"], {
  cwd: workerDir,
  stdio: ["ignore", "pipe", "pipe"],
  env: { ...process.env, WRANGLER_SEND_METRICS: "false" },
});

let output = "";
child.stdout.on("data", (chunk) => {
  output += chunk.toString();
});
child.stderr.on("data", (chunk) => {
  output += chunk.toString();
});

try {
  await waitForHealth();
  const test = spawn(process.execPath, ["--test", "tests/sync-backend.test.js"], {
    cwd: root,
    stdio: "inherit",
    env: { ...process.env, BOOKBUMPS_SYNC_URL: baseUrl },
  });
  const code = await new Promise((resolve) => test.on("exit", resolve));
  child.kill("SIGTERM");
  process.exit(code ?? 1);
} catch (error) {
  console.error(output);
  console.error(error);
  child.kill("SIGTERM");
  process.exit(1);
}
