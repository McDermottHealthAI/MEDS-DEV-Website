/**
 * Offline data for `?data=fixtures` and the unit tests. `all_results.json` is a 10-result subset of
 * the real public MEDS-DEV aggregate; the issues and the local file are SYNTHETIC Ask-MEDS results.
 * The task page's files for `mortality/in_icu/first_24h` (config, Taskviz figure and tables) are SYNTHETIC,
 * and so are the dataset locations and the map's outline (`dataset_locations.yaml`, `world_outline.txt`),
 * and so are the docs and API reference (`docs.json`, `api.json`), which follow the `_web` schema.
 */
// Imported as text: like the live file, it contains bare NaN values that JSON.parse rejects.
import allResultsText from "../fixtures/all_results.json?raw";
import api from "../fixtures/api.json";
import docs from "../fixtures/docs.json";
import datasets from "../fixtures/entities_datasets.json";
import models from "../fixtures/entities_models.json";
import tasks from "../fixtures/entities_tasks.json";
import statsSnapshot from "../fixtures/etl_summary_stats.snapshot.json";
import datasetLocations from "../fixtures/dataset_locations.yaml?raw";
import issues from "../fixtures/issues.json";
import localResult from "../fixtures/local_result.json";
import taskConfig from "../fixtures/task_config.yaml?raw";
import taskFigure from "../fixtures/task_figure.svg?url";
import taskPredicates from "../fixtures/task_predicates.md?raw";
import taskWindows from "../fixtures/task_windows.md?raw";
import worldOutline from "../fixtures/world_outline.txt?raw";
import { resolveConfig, type DataConfig } from "./config";
import { parseWithNote, type Fetcher } from "./sources";
import { taskFigureUrls, taskFiles, type TextFetcher } from "./tasks";

/** A `Fetcher` answering the configured URLs from the fixtures, after a short fake delay. */
export function fixtureFetcher(cfg: DataConfig, delayMs = 0): Fetcher {
  const table: Record<string, unknown> = {
    [cfg.resultsUrl]: allResultsText,
    [cfg.entitiesUrls.datasets]: datasets,
    [cfg.entitiesUrls.tasks]: tasks,
    [cfg.entitiesUrls.models]: models,
    [cfg.pendingUrl]: issues,
    [cfg.localUrl]: { files: [{ name: "fixture_ask_meds_result.json", data: localResult }] },
    [cfg.statsSnapshotUrl]: statsSnapshot,
    [cfg.docsUrl]: docs,
    [cfg.apiUrl]: api,
  };
  return async (url, note) => {
    if (delayMs) await new Promise((r) => setTimeout(r, delayMs));
    if (!(url in table)) throw new Error(`No fixture for ${url}`);
    const v = table[url];
    return typeof v === "string" ? parseWithNote(v, note) : structuredClone(v);
  };
}

/** The one task whose page has its files in the fixtures. */
export const FIXTURE_TASK = "mortality/in_icu/first_24h";

/** A `TextFetcher` for the task page: the fixture task's config and Taskviz tables; anything else fails. */
export function fixtureTextFetcher(cfg: Pick<DataConfig, "repo" | "webRef"> = resolveConfig(""), delayMs = 0): TextFetcher {
  const fig = taskFigureUrls(cfg, FIXTURE_TASK);
  const table: Record<string, string> = {
    [taskFiles(cfg.repo, FIXTURE_TASK).raw]: taskConfig,
    [fig.windows]: taskWindows,
    [fig.predicates]: taskPredicates,
  };
  return async (url) => {
    if (delayMs) await new Promise((r) => setTimeout(r, delayMs));
    if (!(url in table)) throw new Error(`No fixture for ${url}`);
    return table[url];
  };
}

/** The bundled figure for the fixture task (other tasks: none, as before the figures workflow ran). */
export const fixtureFigureUrl = (task: string): string | undefined => (task === FIXTURE_TASK ? taskFigure : undefined);

/** A `TextFetcher` for where the datasets come from: the configured locations file and map outline, from the fixtures. */
export function fixturePlacesFetcher(cfg: Pick<DataConfig, "locationsUrl" | "worldOutlineUrl">, delayMs = 0): TextFetcher {
  const table: Record<string, string> = { [cfg.locationsUrl]: datasetLocations, [cfg.worldOutlineUrl]: worldOutline };
  return async (url) => {
    if (delayMs) await new Promise((r) => setTimeout(r, delayMs));
    if (!(url in table)) throw new Error(`No fixture for ${url}`);
    return table[url];
  };
}
