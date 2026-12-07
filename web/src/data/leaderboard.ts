/**
 * Leaderboard aggregation: a model x task matrix for one metric, with per-row ranks; for one dataset,
 * averaged over several datasets, or with each dataset's tasks pooled into one row.
 */
import { summarize, type Spread } from "./spread";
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

/** One dataset's (or task's) contribution to a cell: its newest result there. */
export interface Part {
  /** The dataset (task rows) or the task (dataset rows) this value comes from. */
  unit: string;
  value: number | null;
  row: ResultRow;
  /** All results for this model, row and unit, newest first. */
  all: ResultRow[];
}

export interface Cell {
  /** The mean over the parts with a value; null when none has one. */
  value: number | null;
  /** The newest result in the cell; the one a click opens when the cell holds a single result. */
  row: ResultRow;
  /** All results for this model and row, newest first. */
  all: ResultRow[];
  /** The newest result per unit, sorted by unit. */
  parts: Part[];
  /** Mean, SD and CI over the parts' values; undefined when no part has a value. */
  stats?: Spread;
  /** With matched units: the row's models share no unit with a value, so the cell has none. */
  unmatched?: boolean;
  /** 1 = best in this row; undefined when the value is null. */
  rank?: number;
  /** Value scaled to [0, 1] within its row (1 = best), for the heatmap color by rank. */
  scaled?: number;
  /** Value scaled to [0, 1] over the whole table's `range` (1 = best), for the heatmap color by value. */
  valueScaled?: number;
}

export interface Entry {
  key: string;
  model: string;
  source: SourceKind;
  askMeds: boolean;
  unregistered: boolean;
  /** Keyed by row (a task, or a dataset). */
  cells: Map<string, Cell>;
  meanRank?: number;
  /** Mean of the entry's cell values over the rows it has a value for (`summary.mean`). */
  meanValue?: number;
  /** Mean, SD and CI of the entry's cell values over its rows. */
  summary?: Spread;
  /** How many rows the entry has a value for. */
  tasksCovered: number;
}

/** What a leaderboard row is: a task, or a dataset. */
export type RowKind = "task" | "dataset";

export interface MatrixLayout {
  /** One row per task, or per dataset. */
  rows: RowKind;
  /** What a cell averages over: the other one. */
  over: RowKind;
  /**
   * Average each row only over the units (datasets, or tasks) that every model with a value in that
   * row has a value for, so a row's cells compare like with like.
   */
  matched?: boolean;
}

/** One row per task, averaged over datasets (a single dataset gives one value per cell). */
export const TASK_ROWS: MatrixLayout = { rows: "task", over: "dataset" };
/** One row per dataset, averaged over its tasks. */
export const DATASET_ROWS: MatrixLayout = { rows: "dataset", over: "task" };

export interface Matrix {
  rowKind: RowKind;
  /** Row keys (task or dataset names), sorted. */
  rowKeys: string[];
  entries: Entry[];
  /** Lowest and highest cell value in the table; undefined when no cell has a value. */
  range?: [number, number];
}

const newest = (a: ResultRow, b: ResultRow) => Date.parse(b.timestamp) - Date.parse(a.timestamp);
const keyOf = (r: ResultRow, kind: RowKind) => (kind === "task" ? r.task : r.dataset);

/**
 * Builds the matrix for `rows`. By default one row per task, with each cell averaging the model's
 * newest result per dataset (so for one dataset's rows, the newest result). With
 * `{ rows: "dataset", over: "task" }`, one row per dataset, averaging its tasks.
 *
 * Ranks are per row; ties share a rank (competition ranking: 1, 1, 3). Entries are sorted by mean
 * rank (missing = last place in that row), then by how many rows they cover.
 */
export function buildMatrix(rows: ResultRow[], weighting: string, metric: string, layout: MatrixLayout = TASK_ROWS): Matrix {
  const hib = higherIsBetter(metric);
  const groups = new Map<string, Map<string, Map<string, ResultRow[]>>>();
  for (const r of rows) {
    const k = entryKey(r);
    const byRow = groups.get(k) ?? new Map<string, Map<string, ResultRow[]>>();
    const rk = keyOf(r, layout.rows);
    const byUnit = byRow.get(rk) ?? new Map<string, ResultRow[]>();
    const u = keyOf(r, layout.over);
    byUnit.set(u, [...(byUnit.get(u) ?? []), r]);
    byRow.set(rk, byUnit);
    groups.set(k, byRow);
  }

  const entries: Entry[] = [...groups].map(([key, byRow]) => {
    const allRows = [...byRow.values()].flatMap((byUnit) => [...byUnit.values()].flat());
    const cells = new Map<string, Cell>();
    for (const [rk, byUnit] of byRow) {
      const parts: Part[] = [...byUnit]
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([unit, rs]) => {
          const all = [...rs].sort(newest);
          return { unit, value: metricValue(all[0], weighting, metric) ?? null, row: all[0], all };
        });
      const all = parts.flatMap((p) => p.all).sort(newest);
      const stats = summarize(parts.flatMap((p) => (p.value === null ? [] : [p.value])));
      cells.set(rk, { value: stats?.mean ?? null, row: all[0], all, parts, stats });
    }
    return {
      key,
      model: allRows[0].model,
      source: allRows[0].source,
      askMeds: allRows.some((r) => r.askMeds),
      unregistered: allRows.some((r) => r.unregistered.includes("model")),
      cells,
      tasksCovered: 0,
    };
  });

  // Tasks in code-unit order (as before: categories stay together); datasets alphabetically, ignoring case.
  if (layout.matched) matchUnits(entries);

  const rowKeys = [...new Set(rows.map((r) => keyOf(r, layout.rows)))].sort(
    layout.rows === "dataset" ? (a, b) => a.localeCompare(b) : undefined,
  );
  for (const rk of rowKeys) {
    const cells = entries.flatMap((e) => {
      const c = e.cells.get(rk);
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

  // One scale for the whole table: the same value gets the same color in every row.
  const valued = entries.flatMap((e) => [...e.cells.values()].filter((c) => c.value !== null));
  const range: [number, number] | undefined = valued.length
    ? [Math.min(...valued.map((c) => c.value as number)), Math.max(...valued.map((c) => c.value as number))]
    : undefined;
  if (range)
    for (const c of valued) {
      const t = range[1] === range[0] ? 1 : ((c.value as number) - range[0]) / (range[1] - range[0]);
      c.valueScaled = hib ? t : 1 - t;
    }

  // Mean rank over every row that has at least one value. A model without a (non-NaN) value in a
  // row counts as last there: one below the number of models that have a value. Otherwise a model
  // with a single good result would top a model that was evaluated everywhere.
  const scoredPerRow = new Map(
    rowKeys.map((t) => [t, entries.filter((e) => e.cells.get(t)?.rank !== undefined).length] as const),
  );
  const rankedRows = rowKeys.filter((t) => (scoredPerRow.get(t) ?? 0) > 0);
  for (const e of entries) {
    const scored = rowKeys.flatMap((t) => {
      const c = e.cells.get(t);
      return c?.rank !== undefined ? [c] : [];
    });
    e.tasksCovered = scored.length;
    if (scored.length) {
      const ranks = rankedRows.map((t) => e.cells.get(t)?.rank ?? (scoredPerRow.get(t) as number) + 1);
      e.meanRank = ranks.reduce((s, r) => s + r, 0) / ranks.length;
      e.summary = summarize(scored.map((c) => c.value as number));
      e.meanValue = e.summary?.mean;
    }
  }
  entries.sort(
    (a, b) =>
      (a.meanRank ?? Infinity) - (b.meanRank ?? Infinity) || b.tasksCovered - a.tasksCovered || a.key.localeCompare(b.key),
  );
  return { rowKind: layout.rows, rowKeys, entries, range };
}

/** Restricts every row's cells to the units all its valued cells share (see `MatrixLayout.matched`). */
function matchUnits(entries: Entry[]) {
  const byRow = new Map<string, Cell[]>();
  for (const e of entries)
    for (const [rk, c] of e.cells) if (c.parts.some((p) => p.value !== null)) byRow.set(rk, [...(byRow.get(rk) ?? []), c]);
  for (const cells of byRow.values()) {
    const valued = (c: Cell) => new Set(c.parts.flatMap((p) => (p.value === null ? [] : [p.unit])));
    const common = cells.map(valued).reduce((a, b) => new Set([...a].filter((u) => b.has(u))));
    for (const c of cells) {
      if (common.size === 0) {
        Object.assign(c, { value: null, stats: undefined, unmatched: true });
        continue;
      }
      c.parts = c.parts.filter((p) => common.has(p.unit));
      c.stats = summarize(c.parts.map((p) => p.value as number));
      c.value = c.stats?.mean ?? null;
    }
  }
}

/** Datasets with results, full datasets first, then demos; each group alphabetical. */
export function datasetsOf(rows: ResultRow[]): string[] {
  const ds = [...new Set(rows.map((r) => r.dataset))];
  const demo = (d: string) => (/-demo$/i.test(d) ? 1 : 0);
  return ds.sort((a, b) => demo(a) - demo(b) || a.localeCompare(b));
}

/**
 * The datasets chosen for a cross-dataset view, from the `datasets` URL parameter: absent means all
 * of `available`, `-` none, otherwise a comma-separated list (names not in `available` are dropped).
 */
export function decodeDatasets(param: string, available: string[]): string[] {
  if (param === "") return available;
  const picked = new Set(param.split(","));
  return available.filter((d) => picked.has(d));
}

/** The inverse of `decodeDatasets`, in `available`'s order. */
export function encodeDatasets(chosen: string[], available: string[]): string {
  const picked = new Set(chosen);
  const list = available.filter((d) => picked.has(d));
  return list.length === available.length ? "" : list.length === 0 ? "-" : list.join(",");
}
