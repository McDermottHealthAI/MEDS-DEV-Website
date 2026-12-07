/**
 * What a model's own page shows about its results: per dataset, how many results it has and its
 * mean over the tasks (newest accepted result per task), with the spread and its best task.
 */
import { higherIsBetter, metricValue } from "./leaderboard";
import { summarize, type Spread } from "./spread";
import type { ResultRow } from "./types";

export interface ModelDatasetSummary {
  dataset: string;
  accepted: number;
  pending: number;
  local: number;
  /** Tasks with an accepted result. */
  tasks: number;
  /** Mean, SD and CI over the tasks' newest accepted values (tasks without a value are left out). */
  stats?: Spread;
  /** The task with the best newest accepted value. */
  best?: { task: string; value: number };
}

const newest = (a: ResultRow, b: ResultRow) => Date.parse(b.timestamp) - Date.parse(a.timestamp);

export function modelResultSummary(rows: ResultRow[], model: string, weighting: string, metric: string): ModelDatasetSummary[] {
  const hib = higherIsBetter(metric);
  const by = new Map<string, { s: ModelDatasetSummary; tasks: Map<string, ResultRow[]> }>();
  for (const r of rows) {
    if (r.model !== model) continue;
    let d = by.get(r.dataset);
    if (!d) by.set(r.dataset, (d = { s: { dataset: r.dataset, accepted: 0, pending: 0, local: 0, tasks: 0 }, tasks: new Map() }));
    d.s[r.source]++;
    if (r.source === "accepted") d.tasks.set(r.task, [...(d.tasks.get(r.task) ?? []), r]);
  }
  return [...by.values()]
    .map(({ s, tasks }) => {
      const values = [...tasks].flatMap(([task, rs]) => {
        const v = metricValue([...rs].sort(newest)[0], weighting, metric);
        return v === null || v === undefined ? [] : [{ task, value: v }];
      });
      const best = values.reduce<{ task: string; value: number } | undefined>(
        (b, x) => (!b || (hib ? x.value > b.value : x.value < b.value) ? x : b),
        undefined,
      );
      return { ...s, tasks: tasks.size, stats: summarize(values.map((x) => x.value)), best };
    })
    .sort((a, b) => b.accepted - a.accepted || a.dataset.localeCompare(b.dataset));
}

/** The folder a model belongs to (`meds_tab` for `meds_tab/tiny`), if any. */
export function modelFamily(name: string): string | undefined {
  return name.includes("/") ? name.split("/")[0] : undefined;
}

/** The other models of `name`'s family: the family folder and its members, without `name`. */
export function modelSiblings(names: string[], name: string): string[] {
  const fam = modelFamily(name) ?? name;
  return names.filter((n) => n !== name && (n === fam || modelFamily(n) === fam));
}
