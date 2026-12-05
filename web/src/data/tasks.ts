/**
 * Everything a task's own page needs beyond the entity manifest: where its files live in MEDS-DEV
 * (to read, link and edit them on GitHub), where Taskviz's figures for it land on `_web`, and its
 * results summarized per dataset and model.
 *
 * - The ACES config is `src/MEDS_DEV/tasks/<task>.yaml` on `main`. The entity manifest embeds it parsed
 *   (comments and layout lost), so the page fetches the file itself and falls back to the embedded copy.
 * - READMEs belong to the task's folders (`mortality/README.md`, `mortality/in_icu/README.md`, ...); the
 *   manifest embeds them on its category nodes, so they need no fetch.
 * - MEDS-DEV's "Regenerate _web Entity Manifests and Task Figures" workflow renders each task with
 *   Taskviz (`src/MEDS_DEV/web/task_figures.py`) into `_web/task_figures/<task>/`: `figure.svg` (follows
 *   the system theme), `figure-light.svg`, `figure-dark.svg`, `windows.md` and `predicates.md`.
 */
import { stringify } from "yaml";
import type { DataConfig } from "./config";
import { DEFAULT_TIMEOUT_MS, withTimeout } from "./sources";
import type { ResultRow } from "./types";

export const TASKS_DIR = "src/MEDS_DEV/tasks";
export const TASK_FIGURES_SCRIPT = "src/MEDS_DEV/web/task_figures.py";
export const TASKVIZ_REPO = "https://github.com/rvandewater/Taskviz";
/** Task sources are read and edited on MEDS-DEV's default branch. */
export const SOURCE_REF = "main";

/** A task's name as words within its category: `abnormal_lab/cbc/anemia/first_24h` -> `cbc / anemia (first 24h)`. */
export function taskLabel(task: string): string {
  const parts = task.split("/").slice(1);
  if (parts.length === 0) return task.replace(/_/g, " ");
  if (parts.length === 1) return parts[0].replace(/_/g, " ");
  return `${parts.slice(0, -1).join(" / ")} (${parts.at(-1)})`.replace(/_/g, " ");
}

export interface RepoFile {
  /** Path in the repository. */
  path: string;
  raw: string;
  /** The file on GitHub. */
  blob: string;
  /** GitHub's web editor: commits to a branch or, without write access, forks and opens a pull request. */
  edit: string;
}

export function repoFile(repo: string, path: string, ref = SOURCE_REF): RepoFile {
  return {
    path,
    raw: `https://raw.githubusercontent.com/${repo}/${ref}/${path}`,
    blob: `https://github.com/${repo}/blob/${ref}/${path}`,
    edit: `https://github.com/${repo}/edit/${ref}/${path}`,
  };
}

/** The task's ACES configuration file. */
export const taskFiles = (repo: string, task: string): RepoFile => repoFile(repo, `${TASKS_DIR}/${task}.yaml`);

export interface TaskFigureUrls {
  /** Light-theme SVG (the site has no dark theme; an `<img>` cannot follow the page's theme anyway). */
  figure: string;
  /** Taskviz's windows and predicates tables, as Markdown. */
  windows: string;
  predicates: string;
  /** The script that renders them (from the task's YAML alone). */
  script: RepoFile;
}

export function taskFigureUrls(cfg: Pick<DataConfig, "repo" | "webRef">, task: string): TaskFigureUrls {
  const base = `https://raw.githubusercontent.com/${cfg.repo}/${cfg.webRef}/task_figures/${task}`;
  return {
    figure: `${base}/figure-light.svg`,
    windows: `${base}/windows.md`,
    predicates: `${base}/predicates.md`,
    script: repoFile(cfg.repo, TASK_FIGURES_SCRIPT),
  };
}

const rec = (x: unknown): Record<string, unknown> =>
  typeof x === "object" && x !== null && !Array.isArray(x) ? (x as Record<string, unknown>) : {};

export interface TaskReadme extends RepoFile {
  /** Folder under the tasks directory, e.g. `mortality/in_icu`. */
  folder: string;
  text: string;
}

/** READMEs of the task's folders, as embedded in the tasks manifest, nearest folder first. */
export function taskReadmes(manifest: unknown, repo: string, task: string): TaskReadme[] {
  const nodes = rec(manifest);
  if (!(task in nodes)) return [];
  const parts = task.split("/");
  const out: TaskReadme[] = [];
  for (let i = parts.length - 1; i >= 1; i--) {
    const folder = parts.slice(0, i).join("/");
    const text = rec(rec(nodes[folder]).data).readme;
    if (typeof text === "string") out.push({ folder, text, ...repoFile(repo, `${TASKS_DIR}/${folder}/README.md`) });
  }
  return out;
}

/**
 * The README a dataset or model manifest embeds for `key` (`data.readme`), with its file in MEDS-DEV; a
 * model's category folder (`meds_tab` for `meds_tab/tiny`) has its own.
 */
export function entityReadme(manifest: unknown, kind: "datasets" | "models", repo: string, key: string): TaskReadme | undefined {
  const text = rec(rec(rec(manifest)[key]).data).readme;
  if (typeof text !== "string" || !text.trim()) return undefined;
  return { folder: key, text, ...repoFile(repo, `src/MEDS_DEV/${kind}/${key}/README.md`) };
}

/** The config as the manifest embeds it (parsed, so without comments), back as YAML. */
export function embeddedConfigYaml(manifest: unknown, task: string): string | undefined {
  const data = rec(rec(rec(manifest)[task]).data);
  if (!("entity" in data)) return undefined;
  return stringify(data.entity, { lineWidth: 0 });
}

export interface Contact {
  name?: string;
  github_username?: string;
}

/** `metadata.contacts` of the task's config in the manifest. */
export function taskContacts(manifest: unknown, task: string): Contact[] {
  const contacts = rec(rec(rec(rec(rec(manifest)[task]).data).entity).metadata).contacts;
  return (Array.isArray(contacts) ? contacts : [])
    .map(rec)
    .map((c) => ({
      name: typeof c.name === "string" ? c.name : undefined,
      github_username: typeof c.github_username === "string" ? c.github_username : undefined,
    }))
    .filter((c) => c.name || c.github_username);
}

/** A starting point for a new task, following MEDS-DEV's task layout. */
export const NEW_TASK_TEMPLATE = `metadata:
  description: >-
    What this task predicts, for whom, and from which data.
  links: []
  contacts:
    - name: "Your Name"
      github_username: "your-github-username"
  supported_datasets: []

predicates:
  admission: ???
  death:
    code: { regex: "MEDS_DEATH.*" }

trigger: admission

windows:
  input:
    start: null
    end: trigger + 24h
    start_inclusive: True
    end_inclusive: True
    index_timestamp: end
  target:
    start: input.end
    end: start + 30d
    start_inclusive: False
    end_inclusive: True
    label: death
`;

/** GitHub's new-file page in the tasks folder, prefilled with `NEW_TASK_TEMPLATE`. */
export function newTaskUrl(repo: string, category?: string): string {
  const q = new URLSearchParams({ filename: `${category ?? "my_category"}/my_new_task.yaml`, value: NEW_TASK_TEMPLATE });
  return `https://github.com/${repo}/new/${SOURCE_REF}/${TASKS_DIR}?${q}`;
}

export interface MarkdownTable {
  header: string[];
  rows: string[][];
}

const cells = (line: string) =>
  line
    .trim()
    .replace(/^\|/, "")
    .replace(/(?<!\\)\|$/, "")
    .split(/(?<!\\)\|/)
    // Markdown backslash escapes (`\|` from Taskviz; `\]`, `\*` and so on from formatters) as the plain character.
    .map((c) => c.trim().replace(/\\([!-/:-@[-`{-~])/g, "$1"));

/** The first pipe table in Markdown text (as Taskviz writes `windows.md` and `predicates.md`), cells as plain text. */
export function parseMarkdownTable(md: string): MarkdownTable | undefined {
  const lines = md.split(/\r?\n/);
  const sep = /^\s*\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)*\|?\s*$/;
  const i = lines.findIndex((l, k) => l.trim().startsWith("|") && sep.test(lines[k + 1] ?? ""));
  if (i < 0) return undefined;
  const rows: string[][] = [];
  for (const l of lines.slice(i + 2)) {
    if (!l.trim().startsWith("|")) break;
    rows.push(cells(l));
  }
  return { header: cells(lines[i]), rows };
}

export interface DatasetResults {
  dataset: string;
  accepted: number;
  pending: number;
  local: number;
  /** Results per model (all sources), most first. */
  models: { model: string; n: number }[];
}

/** The task's results per dataset (most accepted first) and, within each, per model. */
export function taskResultSummary(rows: ResultRow[], task: string): DatasetResults[] {
  const by = new Map<string, DatasetResults & { m: Map<string, number> }>();
  for (const r of rows) {
    if (r.task !== task) continue;
    let d = by.get(r.dataset);
    if (!d) by.set(r.dataset, (d = { dataset: r.dataset, accepted: 0, pending: 0, local: 0, models: [], m: new Map() }));
    d[r.source]++;
    d.m.set(r.model, (d.m.get(r.model) ?? 0) + 1);
  }
  return [...by.values()]
    .map(({ m, ...d }) => ({ ...d, models: [...m].map(([model, n]) => ({ model, n })).sort((a, b) => b.n - a.n || a.model.localeCompare(b.model)) }))
    .sort((a, b) => b.accepted - a.accepted || a.dataset.localeCompare(b.dataset));
}

export type TextFetcher = (url: string) => Promise<string>;

/** `fetch` as text, with the loader's timeout and an error that says what failed. */
export async function fetchText(
  url: string,
  opts: { fetch?: (url: string) => Promise<Response>; timeoutMs?: number } = {},
): Promise<string> {
  const f = opts.fetch ?? ((u: string) => fetch(u, { cache: "no-cache" }));
  return withTimeout(
    f(url).then((res) => {
      if (!res.ok) throw new Error(`HTTP ${res.status} ${res.statusText}`.trim());
      return res.text();
    }),
    opts.timeoutMs ?? DEFAULT_TIMEOUT_MS,
  );
}

export const httpTextFetcher: TextFetcher = (url) => fetchText(url);
