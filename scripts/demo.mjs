#!/usr/bin/env node
/**
 * One-command LandingCheck demo: starts the local demo signer API and the
 * Vite web console. Testnet only. Press Ctrl+C to stop both.
 */
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const ENV_PATH = resolve(ROOT, ".env");

if (!existsSync(ENV_PATH)) {
  console.error("Missing .env. Run `pnpm keys` first (testnet-only keys; .env is gitignored).");
  process.exit(1);
}

const children = [];
let shuttingDown = false;

function start(label, args) {
  const child = spawn("pnpm", args, {
    cwd: ROOT,
    stdio: "inherit",
    shell: process.platform === "win32",
    env: { ...process.env, FORCE_COLOR: "1" },
  });
  child.on("exit", (code, signal) => {
    if (shuttingDown) return;
    console.error(`[demo] ${label} exited (${code ?? signal}); stopping the other process.`);
    shutdown(code && code !== 0 ? code : 0);
  });
  child.on("error", (error) => {
    console.error(`[demo] Failed to start ${label}: ${error.message}`);
    shutdown(1);
  });
  children.push(child);
  return child;
}

function shutdown(code = 0) {
  if (shuttingDown) return;
  shuttingDown = true;
  for (const child of children) {
    if (!child.killed) {
      try {
        child.kill("SIGTERM");
      } catch {
        // already gone
      }
    }
  }
  setTimeout(() => process.exit(code), 800);
}

process.on("SIGINT", () => shutdown(0));
process.on("SIGTERM", () => shutdown(0));

console.log("[demo] Starting LandingCheck (testnet only): demo signer API + web console");
console.log("[demo] Web console: http://localhost:5173  (Vite proxies /api to the demo signer API)");
start("demo-api", ["--filter", "@landingcheck/demo-api", "dev"]);
start("web", ["--filter", "@landingcheck/web", "dev"]);
