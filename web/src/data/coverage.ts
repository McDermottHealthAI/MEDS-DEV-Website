/**
 * Model coverage: the share of (dataset, task) pairs a model has a result for. The leaderboard and the
 * explorer hide models below a minimum coverage, so a model evaluated on one or two pairs does not
 * crowd out the ones evaluated broadly.
 */
import type { ResultRow } from "./types";

/** Default minimum coverage, in percent of the (dataset, task) pairs with any result. */
export const DEFAULT_MIN_COVERAGE = 5;
/** The thresholds offered in the picker, in percent. */
export const MIN_COVERAGE_OPTIONS = [0, 1, 5, 10, 25, 50];

type Pair = Pick<ResultRow, "model" | "dataset" | "task">;
const pairKey = (r: Pair) => `${r.dataset}\u0000${r.task}`;

export interface Coverage {
  /** Distinct (dataset, task) pairs with at least one result in `rows`. */
  totalPairs: number;
  /** Per model (all sources together): how many of those pairs it has a result for. */
  pairs: Map<string, number>;
}

/** Counts, over `rows`, the (dataset, task) pairs in all and per model. */
export function coverage(rows: readonly Pair[]): Coverage {
  const all = new Set<string>();
  const byModel = new Map<string, Set<string>>();
  for (const r of rows) {
    const k = pairKey(r);
    all.add(k);
    const s = byModel.get(r.model) ?? new Set<string>();
    s.add(k);
    byModel.set(r.model, s);
  }
  return { totalPairs: all.size, pairs: new Map([...byModel].map(([m, s]) => [m, s.size])) };
}

/** Parses the `mincov` URL value: a percent in [0, 100], else the default. */
export function parseMinCoverage(param: string): number {
  const n = Number(param);
  return param.trim() !== "" && Number.isFinite(n) && n >= 0 && n <= 100 ? n : DEFAULT_MIN_COVERAGE;
}

/**
 * The models in `rows` that cover at least `minPercent`% of its (dataset, task) pairs. At 0% every
 * model passes.
 */
export function modelsWithCoverage(rows: readonly Pair[], minPercent: number): Set<string> {
  const { totalPairs, pairs } = coverage(rows);
  const need = (minPercent / 100) * totalPairs;
  return new Set([...pairs].filter(([, n]) => minPercent <= 0 || n >= need - 1e-9).map(([m]) => m));
}

/** `rows` without the results of models below `minPercent`% coverage, and the models left out. */
export function filterByCoverage<R extends Pair>(rows: R[], minPercent: number): { rows: R[]; hidden: string[] } {
  if (minPercent <= 0) return { rows, hidden: [] };
  const keep = modelsWithCoverage(rows, minPercent);
  const hidden = [...new Set(rows.map((r) => r.model))].filter((m) => !keep.has(m)).sort();
  return { rows: hidden.length ? rows.filter((r) => keep.has(r.model)) : rows, hidden };
}
