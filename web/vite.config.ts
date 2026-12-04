import { execSync } from "node:child_process";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import { localResultsPlugin } from "./localResultsPlugin.ts";

/** Which commit the page was built from: shown in the footer and debug panel. */
function gitSha(): string {
  if (process.env.GITHUB_SHA) return process.env.GITHUB_SHA;
  try {
    return execSync("git rev-parse HEAD", { stdio: ["ignore", "pipe", "ignore"] }).toString().trim();
  } catch {
    return "unknown";
  }
}

// BASE_PATH is set by the Pages workflow to "/<repo-name>/"; locally the site is served from "/".
export default defineConfig({
  base: process.env.BASE_PATH ?? "/",
  plugins: [react(), localResultsPlugin()],
  define: {
    __BUILD_INFO__: JSON.stringify({ sha: gitSha(), builtAt: new Date().toISOString() }),
  },
  build: { sourcemap: true },
});
