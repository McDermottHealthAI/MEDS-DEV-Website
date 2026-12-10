/**
 * Performance against cost: what each model scores and what it took to compute, from the optional `compute`
 * blocks of results (scheduler accounting, see `Compute` in types.ts).
 *
 * Each result has a `run` job (its labels and every per-task model step) and may have a `shared` job: a
 * dataset-level step such as pretraining, run once per (model, dataset) and reused by all that model's tasks
 * there, so its numbers repeat on each of those results. The cost basis decides how it counts:
 *
 * - `run`: the run job only;
 * - `total`: run + the whole shared job, as if each task paid for it;
 * - `amortized`: run + the shared job split evenly over the model's results on that dataset.
 *
 * Peak memory is a maximum, not a sum: with the shared job counted it is the larger of the two jobs' peaks, and
 * "amortized" is the same as "total" (memory is not spread over tasks). The table shows both jobs' peaks apart.
 *
 * `sharedBy` (amortized) counts the model's results on the dataset newest per task, with or without a metric
 * value: a run that ended unsupported or failed after the shared job still used it.
 */
import { entryKey, higherIsBetter, metricValue } from "./leaderboard";
import { isNewer } from "./recency";
import type { ComputeJob, ResultRow, SourceKind } from "./types";

export type CostAxis = "wall" | "memory";
export type CostBasis = "run" | "total" | "amortized";
export type Aggregate = "median" | "mean";

export const COST_AXES: [CostAxis, string][] = [
  ["wall", "Wall time"],
  ["memory", "Peak memory"],
];
export const COST_BASES: [CostBasis, string, string][] = [
  ["run", "Run job only", "The job that ran the task: its labels and every per-task model step"],
  ["amortized", "Run + shared, amortized", "Run job plus the shared (per-dataset) job divided evenly over the model's results on that dataset"],
  ["total", "Run + whole shared", "Run job plus the whole shared (per-dataset) job, as if every task paid for it"],
];

/** The median of `xs` (the mean of the two middle values for an even count); undefined for none. */
export function median(xs: readonly number[]): number | undefined {
  if (!xs.length) return undefined;
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

const mean = (xs: readonly number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : undefined);
export const aggregate = (xs: readonly number[], agg: Aggregate) => (agg === "mean" ? mean(xs) : median(xs));

const jobValue = (job: ComputeJob | undefined, axis: CostAxis) => (axis === "wall" ? job?.wallSeconds : job?.peakMemoryBytes);

/**
 * One result's cost on `axis` under `basis`; `sharedBy` is how many of the model's results on the dataset the
 * shared job is split over (`amortized`). Undefined when the numbers needed are missing; a result without a
 * shared job just costs its run.
 */
export function resultCost(row: Pick<ResultRow, "compute">, axis: CostAxis, basis: CostBasis, sharedBy: number): number | undefined {
  const run = jobValue(row.compute?.run, axis);
  if (run === undefined) return undefined;
  const sharedJob = row.compute?.shared;
  if (basis === "run" || !sharedJob) return run;
  const shared = jobValue(sharedJob, axis);
  if (shared === undefined) return undefined;
  if (axis === "memory") return Math.max(run, shared);
  return run + (basis === "amortized" ? shared / Math.max(1, sharedBy) : shared);
}

/**
 * The keys of the points no other point beats: none is at most as costly and at least as good, and strictly
 * better on one of the two. Of exact duplicates, one is kept.
 */
export function paretoFrontier(points: readonly { key: string; cost: number; perf: number }[], hib: boolean): Set<string> {
  const sign = hib ? 1 : -1;
  const sorted = [...points].sort((a, b) => a.cost - b.cost || sign * (b.perf - a.perf));
  const out = new Set<string>();
  let best = -Infinity;
  for (const p of sorted) {
    if (sign * p.perf > best) {
      out.add(p.key);
      best = sign * p.perf;
    }
  }
  return out;
}

export interface CostPoint {
  /** Entry key (see `entryKey`): pending and local results are separate points. */
  key: string;
  model: string;
  source: SourceKind;
  cost: number;
  perf: number;
  /** Results behind the point: with a metric value and a cost. */
  used: number;
  /** The model's results in view (newest per dataset and task). */
  results: number;
  /** Of those, how many carry a `compute` block. */
  withCompute: number;
  datasets: number;
  /** Median peak memory of the run job, and of the shared job (one value per dataset, then their median). */
  runPeak?: number;
  sharedPeak?: number;
  frontier: boolean;
}

export interface CostTableRow {
  key: string;
  model: string;
  source: SourceKind;
  /** Median metric over the model's results in view with a value. */
  metric?: number;
  runWall?: number;
  /** Median over datasets of the shared job's wall time (it repeats on every result of a dataset). */
  sharedWall?: number;
  /** Median over results of the run job's peak memory. */
  runPeakMemory?: number;
  /** Median over datasets of the shared job's peak memory (it repeats on every result of a dataset). */
  sharedPeakMemory?: number;
  /** GPUs allocated, e.g. `1 × a100 (run)`, `none (run)`. */
  gpus: string[];
  results: number;
  withCompute: number;
}

export interface CostView {
  points: CostPoint[];
  table: CostTableRow[];
  /** Results in view with a value for the metric. */
  valued: number;
  /** Results in view with a `compute` block. */
  withCompute: number;
  /** Results behind the points. */
  used: number;
  /** Results with a value but no cost on this axis and basis: left out of the plot. */
  leftOut: number;
}

/**
 * A shared job's value repeats on every result of its dataset: take one value per dataset (the median of its
 * results', in case they differ), then the median over datasets. Undefined when no result has it.
 */
function perDatasetMedian(rows: readonly ResultRow[], value: (r: ResultRow) => number | undefined): number | undefined {
  const byDataset = new Map<string, number[]>();
  for (const r of rows) {
    const v = value(r);
    if (v !== undefined) byDataset.set(r.dataset, [...(byDataset.get(r.dataset) ?? []), v]);
  }
  return median([...byDataset.values()].map((xs) => median(xs) as number));
}

function gpuText(job: ComputeJob | undefined, name: string): string | undefined {
  if (job?.gpus === undefined) return job?.gpuType ? `${job.gpuType} (${name})` : undefined;
  if (job.gpus === 0) return `none (${name})`;
  return `${job.gpus} × ${job.gpuType ?? "GPU"} (${name})`;
}

/**
 * The plot's points and the table's rows for `rows` (already filtered to the datasets in view), over the
 * newest result per model, dataset and task (`tasks`, when given, keeps only those tasks; the shared job is
 * still amortized over all the model's results on a dataset).
 */
export function costView(
  rows: ResultRow[],
  weighting: string,
  metric: string,
  opts: { axis: CostAxis; basis: CostBasis; agg: Aggregate; tasks?: ReadonlySet<string> },
): CostView {
  const units = new Map<string, Map<string, ResultRow>>();
  for (const r of rows) {
    const k = entryKey(r);
    const byUnit = units.get(k) ?? new Map<string, ResultRow>();
    const u = `${r.dataset}\u0000${r.task}`;
    const prev = byUnit.get(u);
    if (!prev || isNewer(r, prev)) byUnit.set(u, r);
    units.set(k, byUnit);
  }

  const points: Omit<CostPoint, "frontier">[] = [];
  const table: CostTableRow[] = [];
  let valued = 0;
  let withCompute = 0;
  let used = 0;
  for (const [key, byUnit] of units) {
    const all = [...byUnit.values()];
    const perDataset = new Map<string, number>();
    for (const r of all) perDataset.set(r.dataset, (perDataset.get(r.dataset) ?? 0) + 1);
    const shown = opts.tasks ? all.filter((r) => opts.tasks?.has(r.task)) : all;
    if (!shown.length) continue;

    const costs: number[] = [];
    const perfs: number[] = [];
    const values: number[] = [];
    const datasets = new Set<string>();
    for (const r of shown) {
      const v = metricValue(r, weighting, metric);
      if (typeof v !== "number") continue;
      values.push(v);
      const c = resultCost(r, opts.axis, opts.basis, perDataset.get(r.dataset) ?? 1);
      if (c === undefined) continue;
      costs.push(c);
      perfs.push(v);
      datasets.add(r.dataset);
    }
    const computed = shown.filter((r) => r.compute).length;
    const runPeak = median(shown.flatMap((r) => (r.compute?.run?.peakMemoryBytes === undefined ? [] : [r.compute.run.peakMemoryBytes])));
    const sharedPeak = perDatasetMedian(shown, (r) => r.compute?.shared?.peakMemoryBytes);
    valued += values.length;
    withCompute += computed;
    used += costs.length;
    const { model, source } = shown[0];
    if (costs.length)
      points.push({
        key,
        model,
        source,
        cost: aggregate(costs, opts.agg) as number,
        perf: aggregate(perfs, opts.agg) as number,
        used: costs.length,
        results: shown.length,
        withCompute: computed,
        datasets: datasets.size,
        runPeak,
        sharedPeak,
      });

    const gpus = new Set<string>();
    for (const r of shown)
      for (const [job, name] of [
        [r.compute?.run, "run"],
        [r.compute?.shared, "shared"],
      ] as const) {
        const g = gpuText(job, name);
        if (g) gpus.add(g);
      }
    table.push({
      key,
      model,
      source,
      metric: median(values),
      runWall: median(shown.flatMap((r) => (r.compute?.run?.wallSeconds === undefined ? [] : [r.compute.run.wallSeconds]))),
      sharedWall: perDatasetMedian(shown, (r) => r.compute?.shared?.wallSeconds),
      runPeakMemory: runPeak,
      sharedPeakMemory: sharedPeak,
      gpus: [...gpus].sort((a, b) => Number(a.endsWith("(shared)")) - Number(b.endsWith("(shared)")) || a.localeCompare(b)),
      results: shown.length,
      withCompute: computed,
    });
  }
  const frontier = paretoFrontier(points, higherIsBetter(metric));
  return {
    points: points.map((p) => ({ ...p, frontier: frontier.has(p.key) })),
    table,
    valued,
    withCompute,
    used,
    leftOut: valued - used,
  };
}

const sig3 = new Intl.NumberFormat("en-US", { maximumSignificantDigits: 3 });

/** Seconds for people: 42 s, 2.5 min, 1.5 h, 3 d. */
export function formatDuration(s: number): string {
  if (s < 60) return `${sig3.format(s)} s`;
  if (s < 3600) return `${sig3.format(s / 60)} min`;
  if (s < 86400) return `${sig3.format(s / 3600)} h`;
  return `${sig3.format(s / 86400)} d`;
}

const BYTE_UNITS = ["B", "KiB", "MiB", "GiB", "TiB", "PiB"];

/** Bytes in binary units: 512 MiB, 29.6 GiB. */
export function formatBytes(b: number): string {
  let i = 0;
  while (b >= 1024 && i < BYTE_UNITS.length - 1) {
    b /= 1024;
    i++;
  }
  return `${sig3.format(b)} ${BYTE_UNITS[i]}`;
}

export const formatCost = (v: number, axis: CostAxis) => (axis === "wall" ? formatDuration(v) : formatBytes(v));

const WALL_TICKS = [1, 10, 60, 600, 3600, 36000, 86400, 864000, 8640000];
const MEMORY_TICKS = [1, 2, 3, 4, 5].flatMap((p) => [1, 10, 100].map((m) => m * 1024 ** p));

/** A round step at or above `v`: 1, 2, 5, 10, 20, ... times a power of ten. */
export function niceStep(v: number): number {
  if (!(v > 0)) return 1;
  const e = 10 ** Math.floor(Math.log10(v));
  return ([1, 2, 5, 10].find((m) => m * e >= v - 1e-12) as number) * e;
}

/**
 * Axis ticks for a cost range: on a log scale, round times (10 s, 1 min, 10 min, 1 h, ...) or sizes (1, 10,
 * 100 MiB, 1 GiB, ...) inside [lo, hi]; on a linear one, about five round steps from 0.
 */
export function costTicks(lo: number, hi: number, axis: CostAxis, log: boolean): number[] {
  if (log) return (axis === "wall" ? WALL_TICKS : MEMORY_TICKS).filter((t) => t >= lo && t <= hi);
  const step = niceStep((hi - Math.min(0, lo)) / 5);
  const out: number[] = [];
  for (let t = Math.floor(Math.min(0, lo) / step) * step; t <= hi + 1e-9; t += step) out.push(t);
  return out;
}
