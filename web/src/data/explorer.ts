/**
 * The explorer (`?view=explore`): datasets, tasks and models in three columns, joined by lines where
 * results exist. Selecting items filters the results; this module holds the logic, `Explorer.tsx` draws it.
 */
import type { ResultRow } from "./types";

export type Column = "dataset" | "task" | "model";
export const COLUMNS: Column[] = ["dataset", "task", "model"];

/**
 * One selected item per column; "" = none. A task selection is a task's name or a category (a prefix of
 * task names, e.g. `mortality`), which selects every task in it.
 */
export type Selection = Record<Column, string>;
export const NO_SELECTION: Selection = { dataset: "", task: "", model: "" };

export const hasSelection = (s: Selection) => COLUMNS.some((c) => s[c] !== "");

/** A task selection (a task, or a category or other prefix of task names) covers `task`; "" covers all. */
export const taskMatches = (task: string, selected: string) =>
  !selected || task === selected || task.startsWith(`${selected}/`);

/** The row matches every selected column, except `skip` (to ask what that column could still reach). */
function matches(r: ResultRow, s: Selection, skip?: Column): boolean {
  return (
    (skip === "dataset" || !s.dataset || r.dataset === s.dataset) &&
    (skip === "task" || taskMatches(r.task, s.task)) &&
    (skip === "model" || !s.model || r.model === s.model)
  );
}

export const filterRows = (rows: ResultRow[], s: Selection) => rows.filter((r) => matches(r, s));

export interface Item {
  name: string;
  results: number;
}
export interface TaskGroup {
  category: string;
  results: number;
  tasks: Item[];
}
export interface ExplorerColumns {
  datasets: Item[];
  groups: TaskGroup[];
  models: Item[];
}

const counted = (names: string[]): Item[] => {
  const n = new Map<string, number>();
  for (const x of names) n.set(x, (n.get(x) ?? 0) + 1);
  return [...n].map(([name, results]) => ({ name, results }));
};
const byResults = (a: { results: number; name?: string; category?: string }, b: typeof a) =>
  b.results - a.results || String(a.name ?? a.category).localeCompare(String(b.name ?? b.category));

/** Every dataset, task and model with a result; datasets, models and categories by result count, tasks by name. */
export function explorerColumns(rows: ResultRow[]): ExplorerColumns {
  const tasks = counted(rows.map((r) => r.task)).sort((a, b) => a.name.localeCompare(b.name));
  const groups = new Map<string, TaskGroup>();
  for (const t of tasks) {
    const category = t.name.split("/")[0];
    const g = groups.get(category) ?? { category, results: 0, tasks: [] };
    g.results += t.results;
    g.tasks.push(t);
    groups.set(category, g);
  }
  return {
    datasets: counted(rows.map((r) => r.dataset)).sort(byResults),
    groups: [...groups.values()].sort(byResults),
    models: counted(rows.map((r) => r.model)).sort(byResults),
  };
}

/** Result counts per item (only items with a result are present). */
export interface Reachable {
  dataset: Map<string, number>;
  task: Map<string, number>;
  category: Map<string, number>;
  model: Map<string, number>;
}

/**
 * Per column, how many results each item has under the other columns' selections: what clicking
 * could still narrow to. A column's own selection does not narrow it, so its other items stay reachable.
 */
export function connected(rows: ResultRow[], s: Selection): Reachable {
  const out: Reachable = { dataset: new Map(), task: new Map(), category: new Map(), model: new Map() };
  const add = (m: Map<string, number>, k: string) => m.set(k, (m.get(k) ?? 0) + 1);
  for (const r of rows) {
    if (matches(r, s, "dataset")) add(out.dataset, r.dataset);
    if (matches(r, s, "task")) {
      add(out.task, r.task);
      add(out.category, r.task.split("/")[0]);
    }
    if (matches(r, s, "model")) add(out.model, r.model);
  }
  return out;
}

/** What is shown: collapsed columns, and the task categories that are unfolded. */
export interface ExplorerLayout {
  collapsed: Set<Column>;
  openCategories: Set<string>;
}

const PREFIX: Record<Column, string> = { dataset: "d", task: "t", model: "m" };

/**
 * The node an item is drawn in, and lines end at: the item itself (`d:eICU`), its category when the
 * category is folded (`c:mortality`), or the whole column when the column is collapsed (`m:*`).
 */
export function nodeId(column: Column, name: string, layout: ExplorerLayout): string {
  if (layout.collapsed.has(column)) return `${PREFIX[column]}:*`;
  if (column === "task") {
    const category = name.split("/")[0];
    if (!layout.openCategories.has(category)) return `c:${category}`;
  }
  return `${PREFIX[column]}:${name}`;
}

/** A line between two nodes: how many results it stands for, and how many of those match the selection. */
export interface Edge {
  from: string;
  to: string;
  results: number;
  matching: number;
}

/** Lines from datasets to tasks (`left`) and from tasks to models (`right`), one per pair of nodes with results. */
export function edges(rows: ResultRow[], s: Selection, layout: ExplorerLayout): { left: Edge[]; right: Edge[] } {
  const left = new Map<string, Edge>();
  const right = new Map<string, Edge>();
  const add = (m: Map<string, Edge>, from: string, to: string, hit: boolean) => {
    const k = `${from}\u0000${to}`;
    const e = m.get(k) ?? { from, to, results: 0, matching: 0 };
    e.results += 1;
    if (hit) e.matching += 1;
    m.set(k, e);
  };
  for (const r of rows) {
    const t = nodeId("task", r.task, layout);
    const hit = matches(r, s);
    add(left, nodeId("dataset", r.dataset, layout), t, hit);
    add(right, t, nodeId("model", r.model, layout), hit);
  }
  return { left: [...left.values()], right: [...right.values()] };
}

/**
 * Clicking an item: selects it (alongside the other columns' selections), or clears it when it was
 * selected. An item without a result under the current selection starts over from that item, keeping
 * only the other selections that still have results with it, so a click never leads to an empty list.
 */
export function toggleSelection(rows: ResultRow[], s: Selection, column: Column, name: string): Selection {
  if (s[column] === name) return { ...s, [column]: "" };
  const next = { ...s, [column]: name };
  if (rows.some((r) => matches(r, next))) return next;
  let kept: Selection = { ...NO_SELECTION, [column]: name };
  for (const c of COLUMNS) {
    if (c === column || !s[c]) continue;
    const tried = { ...kept, [c]: s[c] };
    if (rows.some((r) => matches(r, tried))) kept = tried;
  }
  return kept;
}

/** A set of names in a URL parameter: a sorted comma list. */
export const encodeSet = (s: Set<string>) => [...s].sort().join(",");
export const decodeSet = (v: string) => new Set(v.split(",").filter(Boolean));

/**
 * The slow float of one column (or any named thing) in the home page's explorer: a period of 6 to 10 seconds and a
 * phase (a negative delay, so it starts mid-swing), both fixed by the name, so the columns drift out of step but
 * never jump on a re-render.
 */
export function floatTiming(id: string): { duration: number; delay: number } {
  let h = 2166136261;
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 16777619) >>> 0;
  const duration = 6 + ((h & 0xffff) / 0x10000) * 4;
  const delay = -((h >>> 16) / 0x10000) * duration;
  return { duration: Math.round(duration * 100) / 100, delay: Math.round(delay * 100) / 100 };
}
