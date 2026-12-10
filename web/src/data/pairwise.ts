/**
 * Pairwise uncertainty: for every pair of models, the bootstrap distribution of the difference in mean
 * score, δ = row − column, on the (dataset, task) pairs both have a result for; the probability that the
 * higher-listed model is better by more than a margin d, practically equivalent (|δ| ≤ d), or worse; and
 * how each model's rank is distributed over its (dataset, task) pairs.
 *
 * Each bootstrap draw resamples the (dataset, task) pairs with replacement (task-level uncertainty:
 * which tasks happen to be in the benchmark). When results also carry patient-level bootstrap draws
 * (see `bootstrapDraws`), draw b also uses each result's b-th draw in place of its point estimate, so the
 * uncertainty includes which test patients happen to be in each task. Results without draws keep their
 * point estimate, so the view works, task-level only, when no result has any.
 */
import { entryKey, higherIsBetter, metricValue } from "./leaderboard";
import { isNewer } from "./recency";
import type { ResultRow, SourceKind } from "./types";

export const DEFAULT_MARGIN = 0.01;
export const MARGIN_OPTIONS = [0, 0.005, 0.01, 0.02, 0.05];
export const DEFAULT_DRAWS = 1000;
export const DRAW_OPTIONS = [200, 500, 1000, 2000];

/**
 * A result's patient-level bootstrap draws for one metric, if it has any: the result JSON's
 * `bootstrap[weighting][metric]`, a list of the metric on B resamples of the test subjects, beside the
 * point estimates in `result`. For δ to be paired, draw b must resample the same subjects for every
 * model on a task (e.g. a seed derived from the task and b), so every submitter gets the same draws.
 */
export function bootstrapDraws(row: ResultRow, weighting: string, metric: string): number[] | undefined {
  const raw = row.raw as { bootstrap?: Record<string, Record<string, unknown>> } | null | undefined;
  const d = raw?.bootstrap?.[weighting]?.[metric];
  if (!Array.isArray(d)) return undefined;
  const xs = d.filter((v): v is number => typeof v === "number" && Number.isFinite(v));
  return xs.length ? xs : undefined;
}

export interface PairwiseModel {
  key: string;
  model: string;
  source: SourceKind;
  /** (dataset, task) pairs with a value. */
  units: number;
  /** Mean of its values over its own pairs (for reference; models cover different pairs). */
  mean: number;
  /**
   * `rankCounts[r]`: the model's (dataset, task) pairs on which it ranked r + 1 among the shown models
   * with a result there (ties share the best rank; pairs where it is alone are not counted). Point
   * estimates, not bootstrap draws.
   */
  rankCounts: number[];
  /** Pairs counted in `rankCounts`: those where at least one other shown model has a result. */
  rankedUnits: number;
}

export interface PairCell {
  /** Row model (higher-listed) and column model (lower-listed), indexes into `models`. */
  i: number;
  j: number;
  /** (dataset, task) pairs both have a value for. */
  shared: number;
  /** δ on the point estimates: mean of (row − column) over the shared pairs, signed so that > 0 = row better. */
  observed?: number;
  /** δ in each draw that had at least one shared pair (signed as `observed`). */
  draws: Float64Array;
  /** P(row better by > d), P(|δ| ≤ d), P(column better by > d), over `draws`. */
  pBetter: number;
  pEqual: number;
  pWorse: number;
}

export interface Pairwise {
  /** In the given order (higher-listed first). */
  models: PairwiseModel[];
  /** `cells[i][j]` for i < j (row i listed above column j); undefined elsewhere. */
  cells: (PairCell | undefined)[][];
  /** Distinct (dataset, task) pairs resampled. */
  units: number;
  /** Bootstrap draws. */
  draws: number;
  margin: number;
  /** Results that carried patient-level draws (of `results` used). */
  withDraws: number;
  results: number;
  /** Largest |δ| over all draws. */
  maxAbs: number;
  /** The 0.5th and 99.5th percentiles of δ over all pairs and draws: the histograms' shared x-axis. */
  range: [number, number];
}

/** The q-th quantile (0..1) of sorted `xs`, by nearest rank. */
function quantile(xs: Float64Array, q: number): number {
  return xs.length ? xs[Math.min(xs.length - 1, Math.max(0, Math.round(q * (xs.length - 1))))] : 0;
}

/** Deterministic PRNG (mulberry32): the same data gives the same figure. */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Builds the figure's numbers for `rows` (already filtered to the view). `order` lists entry keys
 * (see `entryKey`) top to bottom; entries not in it follow, by mean. Only the `tasks` given are used,
 * when given.
 */
export function pairwise(
  rows: ResultRow[],
  weighting: string,
  metric: string,
  opts: { order?: string[]; margin?: number; draws?: number; seed?: number; tasks?: ReadonlySet<string> } = {},
): Pairwise {
  const margin = opts.margin ?? DEFAULT_MARGIN;
  const B = Math.max(1, Math.round(opts.draws ?? DEFAULT_DRAWS));
  const sign = higherIsBetter(metric) ? 1 : -1;

  // Newest result per entry and (dataset, task) pair.
  const newest = new Map<string, Map<string, ResultRow>>();
  for (const r of rows) {
    if (opts.tasks && !opts.tasks.has(r.task)) continue;
    const u = `${r.dataset}\u0000${r.task}`;
    const byUnit = newest.get(entryKey(r)) ?? new Map<string, ResultRow>();
    const prev = byUnit.get(u);
    if (!prev || isNewer(r, prev)) byUnit.set(u, r);
    newest.set(entryKey(r), byUnit);
  }
  const unitKeys = [...new Set([...newest.values()].flatMap((m) => [...m.keys()]))].sort();
  const U = unitKeys.length;
  const unitIndex = new Map(unitKeys.map((u, k) => [u, k]));

  interface Raw {
    key: string;
    model: string;
    source: SourceKind;
    /** Point estimate per unit (NaN = none). */
    values: Float64Array;
    /** Patient-level draws per unit, when the result has them. */
    draws: (number[] | undefined)[];
    units: number;
    mean: number;
  }
  let withDraws = 0;
  let results = 0;
  const raws: Raw[] = [];
  for (const [key, byUnit] of newest) {
    const values = new Float64Array(U).fill(NaN);
    const draws: (number[] | undefined)[] = new Array(U);
    let first: ResultRow | undefined;
    for (const [u, r] of byUnit) {
      const v = metricValue(r, weighting, metric);
      if (typeof v !== "number" || !Number.isFinite(v)) continue;
      const k = unitIndex.get(u) as number;
      values[k] = v;
      draws[k] = bootstrapDraws(r, weighting, metric);
      results++;
      if (draws[k]) withDraws++;
      first ??= r;
    }
    if (!first) continue;
    const vs = [...values].filter((v) => !Number.isNaN(v));
    raws.push({ key, model: first.model, source: first.source, values, draws, units: vs.length, mean: vs.reduce((a, b) => a + b, 0) / vs.length });
  }
  const pos = new Map((opts.order ?? []).map((k, n) => [k, n]));
  raws.sort((a, b) => (pos.get(a.key) ?? Infinity) - (pos.get(b.key) ?? Infinity) || sign * (b.mean - a.mean) || a.key.localeCompare(b.key));
  const M = raws.length;

  // Observed δ and shared counts.
  const cells: (PairCell | undefined)[][] = raws.map(() => new Array(M).fill(undefined));
  const pairDraws: number[][][] = raws.map(() => raws.map(() => []));
  for (let i = 0; i < M; i++)
    for (let j = i + 1; j < M; j++) {
      let shared = 0;
      let sum = 0;
      for (let k = 0; k < U; k++) {
        const a = raws[i].values[k];
        const b = raws[j].values[k];
        if (Number.isNaN(a) || Number.isNaN(b)) continue;
        shared++;
        sum += a - b;
      }
      cells[i][j] = {
        i,
        j,
        shared,
        observed: shared ? (sign * sum) / shared : undefined,
        draws: new Float64Array(0),
        pBetter: 0,
        pEqual: 0,
        pWorse: 0,
      };
    }

  // Bootstrap: resample the pairs; per draw, each value is the result's b-th patient-level draw if any.
  const rand = rng(opts.seed ?? 20261209);
  const weight = new Float64Array(U);
  const value = raws.map(() => new Float64Array(U));
  for (let b = 0; b < B && U > 0; b++) {
    weight.fill(0);
    for (let n = 0; n < U; n++) weight[Math.floor(rand() * U)]++;
    for (let m = 0; m < M; m++)
      for (let k = 0; k < U; k++) {
        const d = raws[m].draws[k];
        value[m][k] = d ? d[b % d.length] : raws[m].values[k];
      }
    for (let i = 0; i < M; i++)
      for (let j = i + 1; j < M; j++) {
        let w = 0;
        let sum = 0;
        for (let k = 0; k < U; k++) {
          if (!weight[k]) continue;
          const a = value[i][k];
          const c = value[j][k];
          if (Number.isNaN(a) || Number.isNaN(c)) continue;
          w += weight[k];
          sum += weight[k] * (a - c);
        }
        if (!w) continue;
        const delta = (sign * sum) / w;
        pairDraws[i][j].push(delta);
      }
  }

  // The diagonal: each model's rank on each of its pairs, among the shown models with a result there
  // (competition ranking on the point estimates: 1 + models strictly better).
  const rankCounts = raws.map(() => new Array<number>(M).fill(0));
  const rankedUnits = new Array<number>(M).fill(0);
  for (let k = 0; k < U; k++) {
    const present = raws.flatMap((r, m) => (Number.isNaN(r.values[k]) ? [] : [m]));
    if (present.length < 2) continue;
    for (const m of present) {
      const v = sign * raws[m].values[k];
      const r = present.filter((o) => sign * raws[o].values[k] > v).length;
      rankCounts[m][r]++;
      rankedUnits[m]++;
    }
  }

  let maxAbs = 0;
  for (let i = 0; i < M; i++)
    for (let j = i + 1; j < M; j++) {
      const c = cells[i][j] as PairCell;
      c.draws = Float64Array.from(pairDraws[i][j]);
      const n = c.draws.length;
      let better = 0;
      let worse = 0;
      for (const d of c.draws) {
        if (d > margin) better++;
        else if (d < -margin) worse++;
        maxAbs = Math.max(maxAbs, Math.abs(d));
      }
      if (n) {
        c.pBetter = better / n;
        c.pWorse = worse / n;
        c.pEqual = 1 - c.pBetter - c.pWorse;
      }
    }

  const all = Float64Array.from(cells.flatMap((row) => row.flatMap((c) => (c ? [...c.draws] : [])))).sort();
  return {
    range: [quantile(all, 0.005), quantile(all, 0.995)],
    models: raws.map((r, m) => ({ key: r.key, model: r.model, source: r.source, units: r.units, mean: r.mean, rankCounts: rankCounts[m], rankedUnits: rankedUnits[m] })),
    cells,
    units: U,
    draws: U ? B : 0,
    margin,
    withDraws,
    results,
    maxAbs,
  };
}

/** A box plot's five numbers: 2.5th, 25th, 50th, 75th and 97.5th percentiles. */
export interface BoxStats {
  lo: number;
  q1: number;
  median: number;
  q3: number;
  hi: number;
}

/** The box plot of `xs` (whiskers at the 95% interval); undefined when empty. */
export function boxStats(xs: ArrayLike<number>): BoxStats | undefined {
  if (!xs.length) return undefined;
  const s = Float64Array.from(xs).sort();
  return { lo: quantile(s, 0.025), q1: quantile(s, 0.25), median: quantile(s, 0.5), q3: quantile(s, 0.75), hi: quantile(s, 0.975) };
}

/** Bins `xs` into `bins` equal bins over [lo, hi]; values outside are clamped to the end bins. */
export function histogram(xs: ArrayLike<number>, lo: number, hi: number, bins: number): number[] {
  const out = new Array<number>(bins).fill(0);
  const w = (hi - lo) / bins || 1;
  for (let n = 0; n < xs.length; n++) out[Math.min(bins - 1, Math.max(0, Math.floor((xs[n] - lo) / w)))]++;
  return out;
}

type RGB = [number, number, number];
const hex = (c: string): RGB => [1, 3, 5].map((k) => parseInt(c.slice(k, k + 2), 16)) as RGB;

/** Blue (higher-listed better), brown (lower-listed better) and the "practically equivalent" colour. */
export const VERDICT_COLORS = {
  light: { better: "#3b7dd8", worse: "#c8663a", equal: "#f4f2ee" },
  dark: { better: "#4f8fe6", worse: "#d27a4e", equal: "#3a3a3e" },
};

/**
 * The cell colour: the three verdict colours mixed by their probabilities. A pair that could go either
 * way mixes blue and brown into grey.
 */
export function verdictColor(p: { pBetter: number; pEqual: number; pWorse: number }, dark = false): string {
  const c = dark ? VERDICT_COLORS.dark : VERDICT_COLORS.light;
  const [a, b, e] = [hex(c.better), hex(c.worse), hex(c.equal)];
  const mix = [0, 1, 2].map((k) => Math.round(p.pBetter * a[k] + p.pWorse * b[k] + p.pEqual * e[k]));
  return `#${mix.map((v) => Math.max(0, Math.min(255, v)).toString(16).padStart(2, "0")).join("")}`;
}
