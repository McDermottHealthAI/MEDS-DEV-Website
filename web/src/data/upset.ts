/**
 * UpSet plot data: which combinations of datasets, models, tasks or task categories have results
 * in common. One dimension forms the sets (the matrix rows); the elements counted are values (or
 * pairs of values) of the other dimensions, and an element belongs to a set when some result has
 * both. E.g. sets = datasets, elements = tasks: "how many tasks have results on exactly MIMIC-IV
 * and eICU".
 */
import type { ResultRow, SourceKind } from "./types";

export type Dim = "dataset" | "model" | "task" | "category";
export type UpsetRow = Pick<ResultRow, "dataset" | "task" | "model" | "source" | "isDemo">;

export const DIM_LABEL: Record<Dim, { one: string; many: string }> = {
  dataset: { one: "dataset", many: "Datasets" },
  model: { one: "model", many: "Models" },
  task: { one: "task", many: "Tasks" },
  category: { one: "task category", many: "Task categories" },
};

/** What an intersection can count, per set dimension (never the set dimension itself). */
export const COUNT_OPTIONS: Record<Dim, { label: string; dims: Dim[] }[]> = {
  dataset: [
    { label: "Tasks", dims: ["task"] },
    { label: "Models", dims: ["model"] },
    { label: "Task × model pairs", dims: ["task", "model"] },
    { label: "Task categories", dims: ["category"] },
  ],
  model: [
    { label: "Tasks", dims: ["task"] },
    { label: "Datasets", dims: ["dataset"] },
    { label: "Task × dataset pairs", dims: ["task", "dataset"] },
    { label: "Task categories", dims: ["category"] },
  ],
  task: [
    { label: "Datasets", dims: ["dataset"] },
    { label: "Models", dims: ["model"] },
    { label: "Dataset × model pairs", dims: ["dataset", "model"] },
  ],
  category: [
    { label: "Datasets", dims: ["dataset"] },
    { label: "Models", dims: ["model"] },
    { label: "Dataset × model pairs", dims: ["dataset", "model"] },
  ],
};

export interface UpsetOptions {
  sets: Dim;
  count: Dim[];
  sources: SourceKind[];
  /** Only tasks in this category; "" for all. */
  category: string;
  includeDemo: boolean;
  /** exclusive: elements in exactly these sets (classic UpSet); inclusive: in at least these sets. */
  mode: "exclusive" | "inclusive";
  sort: "size" | "degree" | "sets";
  maxSets: number;
  maxIntersections: number;
}

export const DEFAULT_UPSET: UpsetOptions = {
  sets: "model",
  count: ["task", "dataset"],
  sources: ["accepted"],
  category: "",
  includeDemo: false,
  mode: "exclusive",
  sort: "size",
  maxSets: 15,
  maxIntersections: 30,
};

export interface UpsetSet {
  name: string;
  /** Distinct elements in the set. */
  size: number;
}

export interface Intersection {
  /** Set names, in set order. */
  sets: string[];
  size: number;
  /** Sorted; each element is one value per counted dimension. */
  elements: string[][];
}

export interface UpsetResult {
  /** Largest first; capped at `maxSets`. */
  sets: UpsetSet[];
  hiddenSets: number;
  intersections: Intersection[];
  hiddenIntersections: number;
  /** Distinct elements over the shown sets. */
  elements: number;
  /** Results that passed the filters. */
  rows: number;
}

export const categoryOf = (task: string) => task.split("/")[0];
const value = (r: UpsetRow, d: Dim) => (d === "category" ? categoryOf(r.task) : r[d]);
const SEP = "\u0000";

export function computeUpset(rows: UpsetRow[], o: UpsetOptions): UpsetResult {
  const kept = rows.filter(
    (r) =>
      o.sources.includes(r.source) &&
      (o.includeDemo || !r.isDemo) &&
      (!o.category || categoryOf(r.task) === o.category),
  );

  // set name -> element keys
  const members = new Map<string, Set<string>>();
  for (const r of kept) {
    const s = value(r, o.sets);
    if (!members.has(s)) members.set(s, new Set());
    members.get(s)!.add(o.count.map((d) => value(r, d)).join(SEP));
  }
  const allSets = [...members].map(([name, els]) => ({ name, size: els.size }));
  allSets.sort((a, b) => b.size - a.size || a.name.localeCompare(b.name));
  const sets = allSets.slice(0, o.maxSets);
  const index = new Map(sets.map((s, i) => [s.name, i]));

  // element -> indices of the shown sets it belongs to
  const membership = new Map<string, number[]>();
  for (const s of sets)
    for (const e of members.get(s.name)!) {
      if (!membership.has(e)) membership.set(e, []);
      membership.get(e)!.push(index.get(s.name)!);
    }

  // Exclusive groups: elements by their exact membership.
  const groups = new Map<string, { idx: number[]; elements: string[] }>();
  for (const [e, idx] of membership) {
    idx.sort((a, b) => a - b);
    const key = idx.join(",");
    if (!groups.has(key)) groups.set(key, { idx, elements: [] });
    groups.get(key)!.elements.push(e);
  }

  // Inclusive: the same combinations, each counting every element in at least those sets.
  if (o.mode === "inclusive") {
    const entries = [...membership].map(([e, idx]) => ({ e, has: new Set(idx) }));
    for (const g of groups.values()) g.elements = entries.filter((x) => g.idx.every((i) => x.has.has(i))).map((x) => x.e);
  }

  const cmpSets = (a: number[], b: number[]) => {
    for (let i = 0; i < Math.min(a.length, b.length); i++) if (a[i] !== b[i]) return a[i] - b[i];
    return a.length - b.length;
  };
  const all = [...groups.values()].map((g) => ({ ...g, size: g.elements.length }));
  all.sort((a, b) => {
    if (o.sort === "sets") return cmpSets(a.idx, b.idx);
    if (o.sort === "degree") return a.idx.length - b.idx.length || b.size - a.size || cmpSets(a.idx, b.idx);
    return b.size - a.size || a.idx.length - b.idx.length || cmpSets(a.idx, b.idx);
  });
  const shown = all.slice(0, o.maxIntersections);

  return {
    sets,
    hiddenSets: allSets.length - sets.length,
    intersections: shown.map((g) => ({
      sets: g.idx.map((i) => sets[i].name),
      size: g.size,
      elements: g.elements.sort().map((e) => e.split(SEP)),
    })),
    hiddenIntersections: all.length - shown.length,
    elements: membership.size,
    rows: kept.length,
  };
}
