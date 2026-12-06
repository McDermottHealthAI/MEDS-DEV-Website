/**
 * Where the data comes from. Every URL can be overridden from the page's query string, which is the
 * main debugging lever: e.g. `?ref=my-branch`, `?results=http://localhost:8000/all_results.json`,
 * `?data=fixtures` (offline), `?pending=0` (skip the GitHub API), `?debug=1` (open the debug panel),
 * `?stats=<url>` (another dataset-stats snapshot), `?statslive=0` (only the snapshot, no per-file refresh), `?lit=0` (no paper metadata lookups),
 * `?locations=<url>` (another dataset_locations.yaml, e.g. a MEDS website branch's),
 * `?docs=<url>` and `?api=<url>` (another docs.json or api.json, e.g. one generated locally).
 */

export interface DataConfig {
  /** GitHub repository holding MEDS-DEV's `_web` and `_results` branches and the submission issues. */
  repo: string;
  /** Branch with the website artifacts (`results/all_results.json`, `entities/*.json`). */
  webRef: string;
  resultsUrl: string;
  entitiesUrls: { datasets: string; tasks: string; models: string };
  /** MEDS-DEV's docs pages and API reference (Docs and API views; loaded when the view opens). */
  docsUrl: string;
  apiUrl: string;
  /** Open submissions that MEDS-DEV's workflow has not (yet) accepted. */
  pendingUrl: string;
  /** Served by the Vite dev server from `web/local-results/` (see `localResultsPlugin.ts`). */
  localUrl: string;
  /** The MEDS website's snapshot of the datasets' `meds_summary_stats` files (dataset pages). */
  statsSnapshotUrl: string;
  /** Where the datasets come from (the MEDS website's dataset_locations.yaml), and the land of its world map. */
  locationsUrl: string;
  worldOutlineUrl: string;
  /** Also load the current version of each ETL's stats file (off with fixtures). */
  statsLive: boolean;
  /** Look titles and authors of cited papers up online (DataCite, Crossref, Europe PMC); off with fixtures or `?lit=0`. */
  literatureLive: boolean;
  /** Use the bundled fixtures in `src/fixtures/` instead of the network. */
  fixtures: boolean;
  pending: boolean;
  debug: boolean;
}

/** The query parameters that configure the data (not the view): links within the site keep them. */
export const CONFIG_PARAMS = ["data", "ref", "repo", "results", "issues", "pending", "debug", "stats", "statslive", "locations", "lit", "docs", "api"];

export const DEFAULT_REPO = "Medical-Event-Data-Standard/MEDS-DEV";
export const DEFAULT_WEB_REF = "_web";
export const SUBMISSION_LABEL = "result-submission";
/** MEDS-DEV's upload workflow only processes issues whose title starts with this. */
export const SUBMISSION_TITLE_PREFIX = "[Result Submission]";

const RAW = "https://raw.githubusercontent.com";
/** Kept here (not imported from datasetStats.ts) so the config has no dependencies. */
export const DEFAULT_STATS_SNAPSHOT_URL =
  "https://raw.githubusercontent.com/Medical-Event-Data-Standard/medical-event-data-standard.github.io/main/static/data/etl_summary_stats.snapshot.json";

const MEDS_SITE_RAW = "https://raw.githubusercontent.com/Medical-Event-Data-Standard/medical-event-data-standard.github.io/main";
export const DEFAULT_LOCATIONS_URL = `${MEDS_SITE_RAW}/static/data/dataset_locations.yaml`;
export const DEFAULT_WORLD_OUTLINE_URL = `${MEDS_SITE_RAW}/src/lib/worldMap/worldOutline.ts`;

/** Resolves the configuration from a query string such as `window.location.search`. */
export function resolveConfig(search: string, baseUrl = "/"): DataConfig {
  const q = new URLSearchParams(search);
  const flag = (name: string, dflt: boolean) => {
    const v = q.get(name);
    return v === null ? dflt : !["0", "false", "no", "off"].includes(v.toLowerCase());
  };
  const repo = q.get("repo") ?? DEFAULT_REPO;
  const webRef = q.get("ref") ?? DEFAULT_WEB_REF;
  const web = `${RAW}/${repo}/${webRef}`;
  return {
    repo,
    webRef,
    resultsUrl: q.get("results") ?? `${web}/results/all_results.json`,
    entitiesUrls: {
      datasets: `${web}/entities/datasets.json`,
      tasks: `${web}/entities/tasks.json`,
      models: `${web}/entities/models.json`,
    },
    docsUrl: q.get("docs") ?? `${web}/entities/docs.json`,
    apiUrl: q.get("api") ?? `${web}/entities/api.json`,
    pendingUrl:
      q.get("issues") ??
      `https://api.github.com/repos/${repo}/issues?labels=${SUBMISSION_LABEL}&state=open&per_page=100`,
    localUrl: `${baseUrl}__local-results.json`,
    statsSnapshotUrl: q.get("stats") ?? DEFAULT_STATS_SNAPSHOT_URL,
    locationsUrl: q.get("locations") ?? DEFAULT_LOCATIONS_URL,
    worldOutlineUrl: DEFAULT_WORLD_OUTLINE_URL,
    statsLive: q.get("data") !== "fixtures" && flag("statslive", true),
    literatureLive: q.get("data") !== "fixtures" && flag("lit", true),
    fixtures: q.get("data") === "fixtures",
    pending: flag("pending", true),
    debug: flag("debug", false),
  };
}

export const issueUrl = (repo: string, n: number) => `https://github.com/${repo}/issues/${n}`;
export const newResultIssueUrl = (repo: string) =>
  `https://github.com/${repo}/issues/new?template=benchmark-result.yml`;
