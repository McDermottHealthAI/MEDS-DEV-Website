/**
 * The landing page's numbers: what MEDS-DEV registers (datasets, tasks, models), which task runs on
 * which dataset (a task's `metadata.supported_datasets`), and which models have results where.
 */
import { modelDisplayNames } from "./modelNames";
import type { Registry, ResultRow } from "./types";

export interface DatasetInfo {
  name: string;
  description?: string;
  accessPolicy?: string;
  registered: boolean;
  supportedTasks: number;
  results: number;
}

export interface TaskInfo {
  name: string;
  /** First path segment, e.g. `abnormal_lab`. */
  category: string;
  description?: string;
  supportedDatasets: string[];
  registered: boolean;
  results: number;
}

export interface ModelInfo {
  name: string;
  /** `metadata.display_name` in MEDS-DEV, if set: what is shown for the model (see modelNames.ts). */
  displayName?: string;
  description?: string;
  links: string[];
  registered: boolean;
  results: number;
}

export interface CoverageCell {
  /** The task lists this dataset in `supported_datasets`. */
  supported: boolean;
  /** Models with an accepted result here, sorted. */
  models: string[];
  accepted: number;
  /** Pending or local results here (not ranked; e.g. an Ask-MEDS result awaiting review). */
  unaccepted: number;
}

export interface Overview {
  datasets: DatasetInfo[];
  tasks: TaskInfo[];
  models: ModelInfo[];
  cell: (task: string, dataset: string) => CoverageCell;
  /** Result counts leave out demo datasets (`*-demo`), as the grid does. */
  totals: {
    accepted: number;
    /** Open submission issues on MEDS-DEV that the upload workflow has not accepted. */
    pending: number;
    /** Local files: on this machine only, not submitted. */
    local: number;
    /** Results submitted to MEDS-DEV: accepted plus pending. */
    submitted: number;
    supportedPairs: number;
    coveredPairs: number;
    /** Distinct model × task × dataset combinations with an accepted result. */
    coveredTriples: number;
    /** Supported task × dataset pairs times registered models: every combination a model could be run on. */
    supportedTriples: number;
  };
}

const rec = (x: unknown): Record<string, unknown> =>
  typeof x === "object" && x !== null && !Array.isArray(x) ? (x as Record<string, unknown>) : {};
const strList = (x: unknown) => (Array.isArray(x) ? x.filter((v): v is string => typeof v === "string") : []);

/** `{name: metadata}` for every registered entity (not category folders) in a manifest. */
function entities(manifest: unknown): Map<string, Record<string, unknown>> {
  const out = new Map<string, Record<string, unknown>>();
  for (const [name, node] of Object.entries(rec(manifest))) {
    const data = rec(rec(node).data);
    if ("entity" in data) out.set(name, rec(rec(data.entity).metadata));
  }
  return out;
}

const count = <T,>(xs: T[], key: (x: T) => string) => {
  const m = new Map<string, number>();
  for (const x of xs) m.set(key(x), (m.get(key(x)) ?? 0) + 1);
  return m;
};

/**
 * Registered entities plus any name that only appears in accepted results (flagged as
 * unregistered), so a result never silently disappears from the overview. Demo datasets
 * (`*-demo`) are left out of the grid: their results are listed on the leaderboard.
 */
export function buildOverview(registry: Registry, rows: ResultRow[]): Overview {
  const accepted = rows.filter((r) => r.source === "accepted" && !r.isDemo);
  const others = rows.filter((r) => r.source !== "accepted" && !r.isDemo);
  const dsMeta = entities(registry.raw?.datasets);
  const taskMeta = entities(registry.raw?.tasks);
  const modelMeta = entities(registry.raw?.models);
  const displayNames = modelDisplayNames(registry.raw?.models);

  const byDataset = count(accepted, (r) => r.dataset);
  const byTask = count(accepted, (r) => r.task);
  const byModel = count(accepted, (r) => r.model);

  const tasks: TaskInfo[] = [...new Set([...taskMeta.keys(), ...byTask.keys()])].sort().map((name) => {
    const md = taskMeta.get(name) ?? {};
    return {
      name,
      category: name.split("/")[0],
      description: typeof md.description === "string" ? md.description : undefined,
      supportedDatasets: strList(md.supported_datasets),
      registered: taskMeta.has(name),
      results: byTask.get(name) ?? 0,
    };
  });

  const supportedBy = new Map<string, number>();
  for (const t of tasks) for (const d of t.supportedDatasets) supportedBy.set(d, (supportedBy.get(d) ?? 0) + 1);

  const datasets: DatasetInfo[] = [...new Set([...dsMeta.keys(), ...byDataset.keys()])]
    .map((name) => {
      const md = dsMeta.get(name) ?? {};
      return {
        name,
        description: typeof md.description === "string" ? md.description : undefined,
        accessPolicy: typeof md.access_policy === "string" ? md.access_policy : undefined,
        registered: dsMeta.has(name),
        supportedTasks: supportedBy.get(name) ?? 0,
        results: byDataset.get(name) ?? 0,
      };
    })
    // Most results first, then most supported tasks, then name: the busiest columns lead.
    .sort((a, b) => b.results - a.results || b.supportedTasks - a.supportedTasks || a.name.localeCompare(b.name));

  const models: ModelInfo[] = [...new Set([...modelMeta.keys(), ...byModel.keys()])].sort().map((name) => {
    const md = modelMeta.get(name) ?? {};
    return {
      name,
      displayName: displayNames.get(name),
      description: typeof md.description === "string" ? md.description : undefined,
      links: strList(md.links),
      registered: modelMeta.has(name),
      results: byModel.get(name) ?? 0,
    };
  });

  const cells = new Map<string, CoverageCell>();
  const key = (t: string, d: string) => `${t}\u0000${d}`;
  const get = (t: string, d: string) => {
    let c = cells.get(key(t, d));
    if (!c) {
      const task = tasks.find((x) => x.name === t);
      c = { supported: task?.supportedDatasets.includes(d) ?? false, models: [], accepted: 0, unaccepted: 0 };
      cells.set(key(t, d), c);
    }
    return c;
  };
  for (const r of accepted) {
    const c = get(r.task, r.dataset);
    c.accepted++;
    if (!c.models.includes(r.model)) c.models = [...c.models, r.model].sort();
  }
  for (const r of others) get(r.task, r.dataset).unaccepted++;

  let supportedPairs = 0;
  let coveredPairs = 0;
  for (const t of tasks)
    for (const d of datasets) {
      const c = cells.get(key(t.name, d.name));
      const supported = t.supportedDatasets.includes(d.name);
      if (supported) supportedPairs++;
      if (c?.accepted) coveredPairs++;
    }

  return {
    datasets,
    tasks,
    models,
    cell: (t, d) => cells.get(key(t, d)) ?? get(t, d),
    totals: {
      accepted: accepted.length,
      pending: others.filter((r) => r.source === "pending").length,
      local: others.filter((r) => r.source === "local").length,
      submitted: accepted.length + others.filter((r) => r.source === "pending").length,
      supportedPairs,
      coveredPairs,
      coveredTriples: new Set(accepted.map((r) => `${r.model}\u0000${r.task}\u0000${r.dataset}`)).size,
      supportedTriples: supportedPairs * models.filter((m) => m.registered).length,
    },
  };
}

/** The sub-line under the submitted-results count: "25 accepted, 4 pending review", or "25 accepted". */
export const submittedNote = ({ accepted, pending }: { accepted: number; pending: number }) =>
  pending ? `${formatCount(accepted)} accepted, ${formatCount(pending)} pending review` : `${formatCount(accepted)} accepted`;

/** Items grouped by their task category (the first path segment of the name), in first-seen order. */
export function groupByCategory(names: string[]): { category: string; items: string[] }[];
export function groupByCategory<T>(items: T[], name: (x: T) => string): { category: string; items: T[] }[];
export function groupByCategory<T>(items: T[], name: (x: T) => string = (x) => String(x)) {
  const groups = new Map<string, T[]>();
  for (const x of items) {
    const c = name(x).split("/")[0];
    if (!groups.has(c)) groups.set(c, []);
    groups.get(c)!.push(x);
  }
  return [...groups].map(([category, xs]) => ({ category, items: xs }));
}

const ACRONYMS = new Set(["icu", "ed", "ehr", "los", "ccu", "nicu", "picu"]);

/** A task category in sentence case, acronyms kept: `abnormal_lab` -> `Abnormal lab`, `icu_transfer` -> `ICU transfer`. */
export const categoryLabel = (c: string) => {
  const s = c
    .split("_")
    .map((w) => (ACRONYMS.has(w.toLowerCase()) ? w.toUpperCase() : w))
    .join(" ");
  return s.charAt(0).toUpperCase() + s.slice(1);
};

/** A description's first sentence as plain text (no backticks or bold), cut at a word if longer than `max`. */
export function shortDescription(text: string | undefined, max = 110): string {
  if (!text) return "";
  const plainText = text.replace(/`/g, "").replace(/(\*\*|__)(.+?)\1/g, "$2").replace(/\s+/g, " ").trim();
  const first = plainText.split(/(?<=[.!?])\s+(?=[A-Z(])/)[0];
  if (first.length <= max) return first;
  return `${first.slice(0, max - 1).replace(/\s+\S*$/, "").replace(/[,;:]$/, "")}…`;
}

/**
 * Markdown emphasis (`**x**`, `_x_`) and backticks as plain text: descriptions come from MEDS-DEV YAML. An underscore
 * counts as emphasis only at a word boundary, so names such as `MIMIC_IV_MEDS` keep theirs.
 */
export const plainText = (s: string) =>
  s
    .replace(/`([^`]+)`/g, "$1")
    .replace(/(\*\*|__)(?=\S)(.+?)(?<=\S)\1/g, "$2")
    .replace(/(^|[^\w*])\*(?=\S)([^*]+?)(?<=\S)\*(?![\w*])/g, "$1$2")
    .replace(/(^|[^\w])_(?=\S)([^_]+?)(?<=\S)_(?!\w)/g, "$1$2")
    .trim();

/** A count with thousand separators, the same in every browser locale: 20678 -> "20,678". */
export const formatCount = (n: number) => n.toLocaleString("en-US");

/**
 * A fixed color slot per model (categorical palette, assigned in a stable order), so a model keeps its
 * color on every page and when filters change. Only models with results (`results` > 0, or `results`
 * not given) take a slot: a model without results is grey, so registered but unused models do not
 * use up the eight colors. Order: models with results, registered first, then by name.
 */
export const MODEL_SLOTS = ["#257de0", "#f47230", "#00b894", "#f2a600", "#ee7fac", "#008a17", "#6a4ce2", "#ec4647"];
/** The same eight hues, stepped for a dark background (the dark color scheme). */
export const MODEL_SLOTS_DARK = ["#338ced", "#e76624", "#00a888", "#d28e05", "#e24d8b", "#0aac23", "#9887ef", "#eb6263"];
export const OTHER_MODEL_COLOR = "#8a8a8a";

export function modelColors(
  models: { name: string; registered: boolean; results?: number }[],
  { dark = false }: { dark?: boolean } = {},
): Map<string, string> {
  const slots = dark ? MODEL_SLOTS_DARK : MODEL_SLOTS;
  const used = (m: { results?: number }) => m.results === undefined || m.results > 0;
  const ordered = [...models].sort(
    (a, b) => Number(used(b)) - Number(used(a)) || Number(b.registered) - Number(a.registered) || a.name.localeCompare(b.name),
  );
  let slot = 0;
  return new Map(ordered.map((m) => [m.name, used(m) ? (slots[slot++] ?? OTHER_MODEL_COLOR) : OTHER_MODEL_COLOR]));
}
