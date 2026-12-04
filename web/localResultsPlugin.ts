/**
 * Dev-server-only endpoint `/__local-results.json` listing the JSON files in `web/local-results/`.
 *
 * Drop an Ask-MEDS result there (e.g. the JSON its "Submit to the MEDS-DEV leaderboard" button
 * shows) to preview it on the leaderboard before you submit it. The file is re-read on every page
 * load, and saving a file there reloads the page. Not part of the production build.
 */
import { readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { Plugin } from "vite";

export function localResultsPlugin(dir = resolve(import.meta.dirname, "local-results")): Plugin {
  const list = () =>
    readdirSync(dir)
      .filter((f) => f.endsWith(".json"))
      .sort()
      .map((name) => {
        try {
          return { name, data: JSON.parse(readFileSync(resolve(dir, name), "utf8")) };
        } catch (e) {
          return { name, error: `Could not parse: ${(e as Error).message}` };
        }
      });
  return {
    name: "meds-dev-local-results",
    apply: "serve",
    configureServer(server) {
      server.watcher.add(dir);
      server.watcher.on("all", (_event, file) => {
        if (file.startsWith(dir) && file.endsWith(".json")) server.ws.send({ type: "full-reload" });
      });
      server.middlewares.use((req, res, next) => {
        if (!req.url?.split("?")[0].endsWith("/__local-results.json")) return next();
        res.setHeader("Content-Type", "application/json");
        res.end(JSON.stringify({ dir, files: list() }));
      });
    },
  };
}
