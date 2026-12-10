/**
 * Which of several results for the same (dataset, task, model) is the newest. One rule for every view.
 *
 * The timestamp decides. A resubmission of the same run (e.g. to add its `compute` block) keeps the original
 * timestamp, so ties go to the later submission: the higher issue number, then the higher entry of a batch
 * (`all_results.json` keys `"<issue>"` and `"<issue>/<k>"`). Iteration order cannot be used for this, since
 * JavaScript lists integer-like keys (`"600"`) before others (`"547/0"`). Rows that still tie (local files)
 * go to the one that comes later.
 */
import type { ResultRow } from "./types";

type Dated = Pick<ResultRow, "timestamp" | "issue" | "batchEntry">;

const time = (r: Dated) => {
  const t = Date.parse(r.timestamp);
  return Number.isNaN(t) ? -Infinity : t;
};

/** > 0 when `a` is newer than `b`, < 0 when older, 0 when nothing tells them apart. */
export function compareRecency(a: Dated, b: Dated): number {
  const ta = time(a);
  const tb = time(b);
  if (ta !== tb) return ta > tb ? 1 : -1;
  const ia = a.issue ?? -1;
  const ib = b.issue ?? -1;
  if (ia !== ib) return ia - ib;
  return (a.batchEntry ?? 0) - (b.batchEntry ?? 0);
}

/** Whether `next`, met after `prev`, replaces it as the newest (ties go to `next`). */
export function isNewer(next: Dated, prev: Dated): boolean {
  return compareRecency(next, prev) >= 0;
}

/** The newest of `rows`, or undefined for none. */
export function newest<T extends Dated>(rows: readonly T[]): T | undefined {
  let best: T | undefined;
  for (const r of rows) if (!best || isNewer(r, best)) best = r;
  return best;
}

/** `rows`, newest first (a copy). */
export function newestFirst<T extends Dated>(rows: readonly T[]): T[] {
  return rows
    .map((r, i) => ({ r, i }))
    .sort((x, y) => compareRecency(y.r, x.r) || y.i - x.i)
    .map((x) => x.r);
}
