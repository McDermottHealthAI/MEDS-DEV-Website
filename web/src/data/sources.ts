/**
 * Loading the three result sources and the entity registry.
 *
 * - accepted: MEDS-DEV's aggregated `_web/results/all_results.json` (keyed by issue number). Ask-MEDS
 *   results land here once MEDS-DEV's upload workflow has processed their issue.
 * - pending:  open `result-submission` issues on MEDS-DEV, read through the GitHub REST API. These are
 *   submissions the workflow has not accepted yet, or rejected (the issue then stays open).
 * - local:    JSON files in `web/local-results/` (dev server only) plus files dropped onto the page
 *   (kept in this browser's localStorage). For previewing an Ask-MEDS result before submitting it.
 *
 * All network access goes through a `Fetcher`, so tests (and `?data=fixtures`) swap in canned data.
 */
import { SUBMISSION_TITLE_PREFIX, issueUrl, type DataConfig } from "./config";
import { blobsInFile, extractJsonBlock, parseLenientJson, toRow, unregisteredNames } from "./normalize";
import type { RejectedItem, Registry, ResultRow, SourceStatus } from "./types";

/** Fetches and parses JSON; `note` receives warnings worth showing (e.g. repaired NaN values). */
export type Fetcher = (url: string, note?: (msg: string) => void) => Promise<unknown>;

/** Parses JSON text leniently (see `parseLenientJson`), reporting any repair through `note`. */
export function parseWithNote(text: string, note?: (msg: string) => void): unknown {
  const { data, replaced } = parseLenientJson(text);
  if (replaced) note?.(`${replaced} bare NaN/Infinity value(s) in the file read as null (not valid JSON)`);
  return data;
}

/** `fetch` + JSON, with errors that say what went wrong (HTTP status, GitHub rate limit). */
export const httpFetcher: Fetcher = async (url, note) => {
  const isApi = url.startsWith("https://api.github.com");
  const res = await fetch(url, {
    cache: "no-cache",
    headers: isApi ? { Accept: "application/vnd.github+json" } : undefined,
  });
  if (!res.ok) {
    let detail = "";
    if (isApi && res.headers.get("x-ratelimit-remaining") === "0") {
      const reset = Number(res.headers.get("x-ratelimit-reset")) * 1000;
      detail = ` - GitHub API rate limit reached (60/h without a token); resets ${new Date(reset).toLocaleTimeString()}`;
    }
    throw new Error(`HTTP ${res.status} ${res.statusText}${detail}`);
  }
  return parseWithNote(await res.text(), note);
};

const asRecord = (x: unknown): Record<string, unknown> =>
  typeof x === "object" && x !== null && !Array.isArray(x) ? (x as Record<string, unknown>) : {};

/** Rows from `all_results.json`: `{"<issue>": <result blob>, ...}`. */
export function rowsFromAllResults(data: unknown, cfg: DataConfig): ResultRow[] {
  return Object.entries(asRecord(data)).map(([key, blob]) => {
    const n = /^\d+$/.test(key) ? Number(key) : undefined;
    return toRow(blob, {
      id: `accepted:${key}`,
      source: "accepted",
      issue: n,
      issueUrl: n === undefined ? undefined : issueUrl(cfg.repo, n),
      sourceRef: `${cfg.resultsUrl} → "${key}"`,
    });
  });
}

interface GitHubIssue {
  number: number;
  title: string;
  body: string | null;
  html_url: string;
  user?: { login: string };
  pull_request?: unknown;
}

/** Rows from open submission issues, minus those already accepted and those that cannot be read. */
export function rowsFromIssues(
  data: unknown,
  accepted: Set<number>,
): { rows: ResultRow[]; rejected: RejectedItem[] } {
  const rows: ResultRow[] = [];
  const rejected: RejectedItem[] = [];
  const issues = (Array.isArray(data) ? data : []) as GitHubIssue[];
  for (const issue of issues) {
    if (issue.pull_request) continue;
    const ref = `#${issue.number} ${issue.title}`;
    const reject = (reason: string) => rejected.push({ source: "pending", ref, url: issue.html_url, reason });
    if (accepted.has(issue.number)) {
      reject("Already in all_results.json (issue left open); shown as accepted");
      continue;
    }
    if (!issue.title.startsWith(SUBMISSION_TITLE_PREFIX)) {
      reject(`Title does not start with "${SUBMISSION_TITLE_PREFIX}", so MEDS-DEV's workflow will not process it`);
      continue;
    }
    let blob: unknown;
    try {
      blob = extractJsonBlock(issue.body ?? "");
    } catch (e) {
      reject((e as Error).message);
      continue;
    }
    rows.push({
      ...toRow(blob, {
        id: `pending:${issue.number}`,
        source: "pending",
        issue: issue.number,
        issueUrl: issue.html_url,
        sourceRef: issue.html_url,
      }),
      submitter: issue.user?.login,
    });
  }
  return { rows, rejected };
}

export interface LocalFile {
  name: string;
  data?: unknown;
  error?: string;
}

/** Rows from local JSON files (dev folder or dropped). Each file may hold one or many results. */
export function rowsFromLocalFiles(files: LocalFile[]): { rows: ResultRow[]; rejected: RejectedItem[] } {
  const rows: ResultRow[] = [];
  const rejected: RejectedItem[] = [];
  for (const f of files) {
    if (f.error !== undefined) {
      rejected.push({ source: "local", ref: f.name, reason: f.error });
      continue;
    }
    blobsInFile(f.data).forEach((blob, i) =>
      rows.push(toRow(blob, { id: `local:${f.name}#${i}`, source: "local", sourceRef: f.name })),
    );
  }
  return { rows, rejected };
}

/** Registered names: the entity-manifest keys that are entities, not category folders. */
export function registryFrom(datasets: unknown, tasks: unknown, models: unknown): Registry {
  const leaves = (m: unknown) =>
    new Set(Object.entries(asRecord(m)).filter(([, v]) => "entity" in asRecord(asRecord(v).data)).map(([k]) => k));
  return { loaded: true, datasets: leaves(datasets), tasks: leaves(tasks), models: leaves(models) };
}

export interface LoadResult {
  rows: ResultRow[];
  rejected: RejectedItem[];
  registry: Registry;
  statuses: SourceStatus[];
  loadedAt: string;
}

export interface LoadOptions {
  fetcher: Fetcher;
  /** Files dropped onto the page (from localStorage). */
  dropped: LocalFile[];
  /** Whether the dev-server folder endpoint exists (false in a production build). */
  devServer: boolean;
}

async function timed<T>(
  status: SourceStatus,
  fn: (note: (msg: string) => void) => Promise<T>,
): Promise<T | undefined> {
  const t0 = performance.now();
  const note = (msg: string) => {
    status.warnings = [...(status.warnings ?? []), msg];
    console.warn(`[meds-dev] ${status.label}: ${msg}`);
  };
  try {
    const out = await fn(note);
    status.state = "ok";
    return out;
  } catch (e) {
    status.state = "error";
    status.error = (e as Error).message;
    console.error(`[meds-dev] loading ${status.label} from ${status.url} failed:`, e);
    return undefined;
  } finally {
    status.ms = Math.round(performance.now() - t0);
  }
}

/** Loads every source in parallel. One failing source never blocks the others. */
export async function loadAll(cfg: DataConfig, opts: LoadOptions): Promise<LoadResult> {
  const { fetcher } = opts;
  const st = (key: SourceStatus["key"], label: string, url: string): SourceStatus => ({
    key,
    label,
    url,
    state: "loading",
  });
  const sAccepted = st("accepted", "Accepted results", cfg.resultsUrl);
  const sEntities = st("entities", "Entity registry", cfg.entitiesUrls.models.replace(/models\.json$/, "{datasets,tasks,models}.json"));
  const sPending = st("pending", "Pending submissions", cfg.pendingUrl);
  const sLocal = st("local", "Local results", opts.devServer ? cfg.localUrl : "(this browser's dropped files)");

  const [allResults, entities, issues, localFolder] = await Promise.all([
    timed(sAccepted, (note) => fetcher(cfg.resultsUrl, note)),
    timed(sEntities, (note) =>
      Promise.all([
        fetcher(cfg.entitiesUrls.datasets, note),
        fetcher(cfg.entitiesUrls.tasks, note),
        fetcher(cfg.entitiesUrls.models, note),
      ]),
    ),
    cfg.pending ? timed(sPending, (note) => fetcher(cfg.pendingUrl, note)) : Promise.resolve(undefined),
    opts.devServer ? timed(sLocal, (note) => fetcher(cfg.localUrl, note)) : Promise.resolve(undefined),
  ]);

  const accepted = allResults === undefined ? [] : rowsFromAllResults(allResults, cfg);
  sAccepted.count = accepted.length;

  const acceptedIssues = new Set(accepted.flatMap((r) => (r.issue === undefined ? [] : [r.issue])));
  const pending = rowsFromIssues(issues ?? [], acceptedIssues);
  if (!cfg.pending) {
    sPending.state = "skipped";
    sPending.note = "disabled with ?pending=0";
  }
  sPending.count = pending.rows.length;
  if (pending.rejected.length) sPending.note = `${pending.rejected.length} issue(s) not readable; see debug panel`;

  const folderFiles = ((asRecord(localFolder).files as LocalFile[] | undefined) ?? []).map((f) => ({
    ...f,
    name: `local-results/${f.name}`,
  }));
  const local = rowsFromLocalFiles([...folderFiles, ...opts.dropped.map((f) => ({ ...f, name: `dropped/${f.name}` }))]);
  if (!opts.devServer) sLocal.state = "ok";
  sLocal.count = local.rows.length;
  sLocal.note = opts.devServer
    ? `${folderFiles.length} file(s) in web/local-results/, ${opts.dropped.length} dropped`
    : `${opts.dropped.length} dropped file(s); the local-results/ folder is read by the dev server only`;

  const registry: Registry = entities === undefined ? { loaded: false, datasets: new Set(), tasks: new Set(), models: new Set() } : registryFrom(...entities);
  if (registry.loaded) sEntities.count = registry.datasets.size + registry.tasks.size + registry.models.size;
  else sEntities.note = "Unregistered-name badges are off until this loads";

  const rows = [...accepted, ...pending.rows, ...local.rows].map((r) => ({
    ...r,
    unregistered: unregisteredNames(r, registry),
  }));

  return {
    rows,
    rejected: [...pending.rejected, ...local.rejected],
    registry,
    statuses: [sAccepted, sPending, sLocal, sEntities],
    loadedAt: new Date().toISOString(),
  };
}
