/**
 * Offline data for `?data=fixtures` and the unit tests. `all_results.json` is a 10-result subset of
 * the real public MEDS-DEV aggregate; the issues and the local file are SYNTHETIC Ask-MEDS results.
 */
// Imported as text: like the live file, it contains bare NaN values that JSON.parse rejects.
import allResultsText from "../fixtures/all_results.json?raw";
import datasets from "../fixtures/entities_datasets.json";
import models from "../fixtures/entities_models.json";
import tasks from "../fixtures/entities_tasks.json";
import issues from "../fixtures/issues.json";
import localResult from "../fixtures/local_result.json";
import type { DataConfig } from "./config";
import { parseWithNote, type Fetcher } from "./sources";

/** A `Fetcher` answering the configured URLs from the fixtures, after a short fake delay. */
export function fixtureFetcher(cfg: DataConfig, delayMs = 0): Fetcher {
  const table: Record<string, unknown> = {
    [cfg.resultsUrl]: allResultsText,
    [cfg.entitiesUrls.datasets]: datasets,
    [cfg.entitiesUrls.tasks]: tasks,
    [cfg.entitiesUrls.models]: models,
    [cfg.pendingUrl]: issues,
    [cfg.localUrl]: { files: [{ name: "fixture_ask_meds_result.json", data: localResult }] },
  };
  return async (url, note) => {
    if (delayMs) await new Promise((r) => setTimeout(r, delayMs));
    if (!(url in table)) throw new Error(`No fixture for ${url}`);
    const v = table[url];
    return typeof v === "string" ? parseWithNote(v, note) : structuredClone(v);
  };
}
