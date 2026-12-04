/**
 * Leaderboard aggregation: a model x task matrix for one dataset and one metric, with per-task ranks.
 */
import type { ResultRow, SourceKind } from "./types";

export const DEFAULT_WEIGHTING = "samples_equally_weighted";
export const DEFAULT_METRIC = "roc_auc_score";

/** Metrics where lower is better (e.g. `calibration_error`). Everything else: higher is better. */
export function higherIsBetter(metric: string): boolean {
  return !/error|loss|brier/i.test(metric);
}

export function metricValue(row: ResultRow, weighting: string, metric: string): number | null | undefined {
  return row.metrics[weighting]?.[metric];
}

/** All weightings, and the metrics seen under each, across `rows`. */
export function metricCatalog(rows: ResultRow[]): Map<string, string[]> {
  const cat = new Map<string, Set<string>>();
  for (const r of rows)
    for (const [w, ms] of Object.entries(r.metrics)) {
      const set = cat.get(w) ?? new Set<string>();
      Object.keys(ms).forEach((m) => set.add(m));
      cat.set(w, set);
    }
  return new Map([...cat].map(([w, s]) => [w, [...s].sort()]));
}

/**
 * The leaderboard row key: pending and local results get their own rows, so a not-yet-accepted
 * result is never mixed into (or mistaken for) an accepted model's score.
 */
export function entryKey(row: Pick<ResultRow, "model" | "source">): string {
  return row.source === "accepted" ? row.model : `${row.model} [${row.source}]`;
}

export interface Cell {
  value: number | null;
  /** The result shown (the most recent one when there are several). */
  row: ResultRow;
  /** All results for this model and task, newest first. */
  all: ResultRow[];
  /** 1 = best on this task; undefined when the value is null. */
  rank?: number;
  /** Value scaled to [0, 1] within its task column (1 = best), for the heatmap color. */
  scaled?: number;
}

export interface Entry {
  key: string;
  model: string;
  source: SourceKind;
  askMeds: boolean;
  unregistered: boolean;
  cells: Map<string, Cell>;
  meanRank?: number;
  meanValue?: number;
  tasksCovered: number;
}

export interface Matrix {
  tasks: string[];
  entries: Entry[];
}

const newest = (a: ResultRow, b: ResultRow) => Date.parse(b.timestamp) - Date.parse(a.timestamp);

/**
 * Builds the matrix for `rows` (already filtered to one dataset). Ties share a rank (competition
 * ranking: 1, 1, 3). Entries are sorted by mean rank (missing = last place on that task), then by
 * how many tasks they cover.
 */
export function buildMatrix(rows: ResultRow[], weighting: string, metric: string): Matrix {
  const hib = higherIsBetter(metric);
  const groups = new Map<string, Map<string, ResultRow[]>>();
  for (const r of rows) {
    const k = entryKey(r);
    const byTask = groups.get(k) ?? new Map<string, ResultRow[]>();
    byTask.set(r.task, [...(byTask.get(r.task) ?? []), r]);
    groups.set(k, byTask);
  }

  const entries: Entry[] = [...groups].map(([key, byTask]) => {
    const any = [...byTask.values()][0][0];
    const cells = new Map<string, Cell>();
    for (const [task, rs] of byTask) {
      const all = [...rs].sort(newest);
      const v = metricValue(all[0], weighting, metric);
      cells.set(task, { value: v ?? null, row: all[0], all });
    }
    const allRows = [...byTask.values()].flat();
    return {
      key,
      model: any.model,
      source: any.source,
      askMeds: allRows.some((r) => r.askMeds),
      unregistered: allRows.some((r) => r.unregistered.includes("model")),
      cells,
      tasksCovered: 0,
    };
  });

  const tasks = [...new Set(rows.map((r) => r.task))].sort();
  for (const task of tasks) {
    const cells = entries.flatMap((e) => {
      const c = e.cells.get(task);
      return c && c.value !== null ? [c] : [];
    });
    const values = cells.map((c) => c.value as number);
    const lo = Math.min(...values);
    const hi = Math.max(...values);
    for (const c of cells) {
      const v = c.value as number;
      c.rank = 1 + values.filter((o) => (hib ? o > v : o < v)).length;
      const t = hi === lo ? 1 : (v - lo) / (hi - lo);
      c.scaled = hib ? t : 1 - t;
    }
  }

  // Mean rank over every task that has at least one value. A model without a (non-NaN) value on a
  // task counts as last there: one below the number of models that have a value. Otherwise a model
  // with a single good result would top a model that was evaluated everywhere.
  const scoredPerTask = new Map(
    tasks.map((t) => [t, entries.filter((e) => e.cells.get(t)?.rank !== undefined).length] as const),
  );
  const rankedTasks = tasks.filter((t) => (scoredPerTask.get(t) ?? 0) > 0);
  for (const e of entries) {
    const scored = [...e.cells.values()].filter((c) => c.rank !== undefined);
    e.tasksCovered = scored.length;
    if (scored.length) {
      const ranks = rankedTasks.map((t) => e.cells.get(t)?.rank ?? (scoredPerTask.get(t) as number) + 1);
      e.meanRank = ranks.reduce((s, r) => s + r, 0) / ranks.length;
      e.meanValue = scored.reduce((s, c) => s + (c.value as number), 0) / scored.length;
    }
  }
  entries.sort(
    (a, b) =>
      (a.meanRank ?? Infinity) - (b.meanRank ?? Infinity) || b.tasksCovered - a.tasksCovered || a.key.localeCompare(b.key),
  );
  return { tasks, entries };
}

/** Datasets with results, full datasets first, then demos; each group alphabetical. */
export function datasetsOf(rows: ResultRow[]): string[] {
  const ds = [...new Set(rows.map((r) => r.dataset))];
  const demo = (d: string) => (/-demo$/i.test(d) ? 1 : 0);
  return ds.sort((a, b) => demo(a) - demo(b) || a.localeCompare(b));
}
