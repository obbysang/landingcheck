import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));

/** Read DEMO_API_PORT from the repo-root .env so the Vite proxy follows it. */
function demoApiPort(): number {
  try {
    const env = readFileSync(resolve(HERE, "../../.env"), "utf8");
    const match = env.match(/^DEMO_API_PORT=(\d+)\s*$/m);
    if (match) return Number(match[1]);
  } catch {
    // .env is optional for the web build; default port is used.
  }
  return 8787;
}

export default defineConfig({
  plugins: [react()],
  define: {
    global: "globalThis",
  },
  server: {
    port: 5173,
    proxy: {
      "/api": {
        target: `http://127.0.0.1:${demoApiPort()}`,
        changeOrigin: true,
      },
    },
  },
  preview: {
    port: 4173,
  },
  build: {
    target: "es2022",
    sourcemap: true,
    chunkSizeWarningLimit: 3000,
  },
});
