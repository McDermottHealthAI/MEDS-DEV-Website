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

/**
 * Fetches and parses JSON. `note` receives messages worth showing next to the source: "warn" for
 * problems with the data (e.g. repaired NaN values), "info" for neutral facts (e.g. served from cache).
 */
export type Note = (msg: string, level?: "warn" | "info") => void;
export type Fetcher = (url: string, note?: Note) => Promise<unknown>;

/** Parses JSON text leniently (see `parseLenientJson`), reporting any repair through `note`. */
export function parseWithNote(text: string, note?: Note): unknown {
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

export interface CacheStore {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

/**
 * Wraps a fetcher so GitHub REST API responses are reused for `ttlMs` (default 5 minutes) from `store`
 * (sessionStorage in the browser). The unauthenticated API allows 60 requests per hour per IP, which
 * page reloads during development use up fast. `force` skips the cache (the "Reload data" button).
 */
/** Requests in flight, shared so two loads at once (React StrictMode in dev) cost one API call. */
const inflight = new Map<string, Promise<unknown>>();

export function withApiCache(fetcher: Fetcher, store: CacheStore, opts: { ttlMs?: number; force?: boolean; now?: () => number } = {}): Fetcher {
  const ttl = opts.ttlMs ?? 5 * 60_000;
  const now = opts.now ?? Date.now;
  return async (url, note) => {
    if (!url.startsWith("https://api.github.com")) return fetcher(url, note);
    const key = `meds-dev:api-cache:${url}`;
    const pending = inflight.get(url);
    if (pending) return pending;
    if (!opts.force) {
      try {
        const hit = JSON.parse(store.getItem(key) ?? "null") as { at: number; data: unknown } | null;
        if (hit && now() - hit.at < ttl) {
          note?.(`cached response from ${Math.round((now() - hit.at) / 1000)} s ago (GitHub API rate limit); "Reload data" refetches`, "info");
          return hit.data;
        }
      } catch {
        /* unreadable cache entry: refetch */
      }
    }
    const request = fetcher(url, note);
    inflight.set(url, request);
    let data: unknown;
    try {
      data = await request;
    } finally {
      inflight.delete(url);
    }
    try {
      store.setItem(key, JSON.stringify({ at: now(), data }));
    } catch {
      /* storage full or unavailable: fine, just not cached */
    }
    return data;
  };
}

const asRecord = (x: unknown): Record<string, unknown> =>
  typeof x === "object" && x !== null && !Array.isArray(x) ? (x as Record<string, unknown>) : {};

/**
 * Rows from `all_results.json`. A key is the result's folder on `_results`: `"<issue>"` for one result, or
 * `"<issue>/<k>"` for entry `k` of a batch submission (an issue whose JSON block is a list of results).
 */
export function rowsFromAllResults(data: unknown, cfg: DataConfig): ResultRow[] {
  return Object.entries(asRecord(data)).map(([key, blob]) => {
    const m = /^(\d+)(?:\/(\d+))?$/.exec(key);
    const n = m ? Number(m[1]) : undefined;
    return toRow(blob, {
      id: `accepted:${key}`,
      source: "accepted",
      issue: n,
      issueUrl: n === undefined ? undefined : issueUrl(cfg.repo, n),
      batchEntry: m?.[2] === undefined ? undefined : Number(m[2]),
      resultPath: `_results/${key}/result.json`,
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
    // A batch submission's JSON block is a list of results: one row per entry.
    const batch = Array.isArray(blob);
    const entries: unknown[] = batch ? (blob as unknown[]) : [blob];
    if (entries.length === 0) {
      reject("The ```json``` block is an empty list");
      continue;
    }
    entries.forEach((entry, k) =>
      rows.push({
        ...toRow(entry, {
          id: batch ? `pending:${issue.number}#${k}` : `pending:${issue.number}`,
          source: "pending",
          issue: issue.number,
          issueUrl: issue.html_url,
          batchEntry: batch ? k : undefined,
          sourceRef: issue.html_url,
        }),
        submitter: issue.user?.login,
      }),
    );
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
  return {
    loaded: true,
    datasets: leaves(datasets),
    tasks: leaves(tasks),
    models: leaves(models),
    raw: { datasets, tasks, models },
  };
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
  /** A source that has not answered after this long fails with a timeout (default 20 s). */
  timeoutMs?: number;
  /** Called with a snapshot of every source's status whenever one finishes, for a live loading screen. */
  onProgress?: (statuses: SourceStatus[]) => void;
}

export const DEFAULT_TIMEOUT_MS = 20_000;

/** `promise`, or a rejection once `ms` have passed without it settling. */
export function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`no answer after ${Math.round(ms / 1000)} s (timed out)`)), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

async function timed<T>(
  status: SourceStatus,
  fn: (note: Note) => Promise<T>,
  timeoutMs: number,
  done: () => void,
): Promise<T | undefined> {
  const t0 = performance.now();
  const note: Note = (msg, level = "warn") => {
    if (level === "info") {
      status.info = [...(status.info ?? []), msg];
      console.info(`[meds-dev] ${status.label}: ${msg}`);
    } else {
      status.warnings = [...(status.warnings ?? []), msg];
      console.warn(`[meds-dev] ${status.label}: ${msg}`);
    }
  };
  try {
    const out = await withTimeout(fn(note), timeoutMs);
    status.state = "ok";
    return out;
  } catch (e) {
    status.state = "error";
    status.error = (e as Error).message;
    console.error(`[meds-dev] loading ${status.label} from ${status.url} failed:`, e);
    return undefined;
  } finally {
    status.ms = Math.round(performance.now() - t0);
    done();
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
  const all = [sAccepted, sPending, sLocal, sEntities];
  if (!cfg.pending) sPending.state = "skipped";
  if (!opts.devServer) sLocal.state = "ok";
  const progress = () => opts.onProgress?.(all.map((x) => ({ ...x })));
  const ms = opts.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  progress();

  const [allResults, entities, issues, localFolder] = await Promise.all([
    timed(sAccepted, (note) => fetcher(cfg.resultsUrl, note), ms, progress),
    timed(sEntities, (note) =>
      Promise.all([
        fetcher(cfg.entitiesUrls.datasets, note),
        fetcher(cfg.entitiesUrls.tasks, note),
        fetcher(cfg.entitiesUrls.models, note),
      ]),
      ms,
      progress,
    ),
    cfg.pending ? timed(sPending, (note) => fetcher(cfg.pendingUrl, note), ms, progress) : Promise.resolve(undefined),
    opts.devServer ? timed(sLocal, (note) => fetcher(cfg.localUrl, note), ms, progress) : Promise.resolve(undefined),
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
    statuses: all,
    loadedAt: new Date().toISOString(),
  };
}
