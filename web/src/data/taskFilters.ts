/**
 * Filters for the Tasks page: category and sub-category, supported datasets, results, and source (a benchmark
 * suite or a paper the task comes from). Kept in the URL (`t_cat`, `t_sub`, `t_ds`, `t_res`, `t_src`) so a
 * filtered list can be shared.
 */
import type { TaskInfo } from "./overview";

export type ResultsFilter = "any" | "with" | "without";

export interface TaskFilters {
  /** Any of these categories (first part of the name). */
  cats: string[];
  /** Any of these sub-categories (second part of a longer name). */
  subs: string[];
  /** Supported on every one of these datasets. */
  datasets: string[];
  results: ResultsFilter;
  /** From any of these: `suite:<id>` for a benchmark suite, or a work key from data/literature.ts. */
  sources: string[];
}

export const NO_FILTERS: TaskFilters = { cats: [], subs: [], datasets: [], results: "any", sources: [] };

export interface TaskTags {
  name: string;
  category: string;
  sub?: string;
  datasets: string[];
  hasResults: boolean;
  sources: string[];
}

export function taskTags(t: Pick<TaskInfo, "name" | "category" | "supportedDatasets" | "results">, sourcesOf: (task: string) => string[]): TaskTags {
  const parts = t.name.split("/");
  return {
    name: t.name,
    category: t.category,
    sub: parts.length >= 3 ? parts[1] : undefined,
    datasets: t.supportedDatasets,
    hasResults: t.results > 0,
    sources: sourcesOf(t.name),
  };
}

export type Facet = "cats" | "subs" | "datasets" | "results" | "sources";

/** Whether a task passes the filters, leaving out one facet (to count that facet's values). */
export function matchesFilters(t: TaskTags, f: TaskFilters, except?: Facet): boolean {
  if (except !== "cats" && f.cats.length && !f.cats.includes(t.category)) return false;
  if (except !== "subs" && f.subs.length && !(t.sub && f.subs.includes(t.sub))) return false;
  if (except !== "datasets" && !f.datasets.every((d) => t.datasets.includes(d))) return false;
  if (except !== "results" && f.results !== "any" && t.hasResults !== (f.results === "with")) return false;
  if (except !== "sources" && f.sources.length && !f.sources.some((s) => t.sources.includes(s))) return false;
  return true;
}

export const filtersActive = (f: TaskFilters) =>
  f.cats.length + f.subs.length + f.datasets.length + f.sources.length > 0 || f.results !== "any";

/**
 * How many tasks each value of `facet` would show, under all the other filters. For datasets (where every
 * chosen dataset must be supported) the count also keeps the datasets already chosen.
 */
export function facetCounts(all: TaskTags[], f: TaskFilters, facet: Facet): Map<string, number> {
  const out = new Map<string, number>();
  const add = (v: string | undefined, n = 1) => v !== undefined && out.set(v, (out.get(v) ?? 0) + n);
  if (facet === "results") {
    out.set("with", 0);
    out.set("without", 0);
  }
  for (const t of all) {
    // Datasets narrow the list (every chosen one must be supported): count with the current choice kept.
    if (!matchesFilters(t, f, facet === "datasets" ? undefined : facet)) continue;
    if (facet === "cats") add(t.category);
    else if (facet === "subs") add(t.sub);
    else if (facet === "results") add(t.hasResults ? "with" : "without");
    else if (facet === "sources") t.sources.forEach((s) => add(s));
    else t.datasets.forEach((d) => add(d));
  }
  return out;
}

const list = (xs: string[]) => (xs.length ? xs.map(encodeURIComponent).join(",") : null);
const unlist = (s: string | null) => (s ? s.split(",").filter(Boolean).map(decodeURIComponent) : []);

export function encodeFilters(f: TaskFilters): Record<string, string | null> {
  return { t_cat: list(f.cats), t_sub: list(f.subs), t_ds: list(f.datasets), t_res: f.results === "any" ? null : f.results, t_src: list(f.sources) };
}

export function decodeFilters(get: (param: string) => string | null): TaskFilters {
  const res = get("t_res");
  return {
    cats: unlist(get("t_cat")),
    subs: unlist(get("t_sub")),
    datasets: unlist(get("t_ds")),
    results: res === "with" || res === "without" ? res : "any",
    sources: unlist(get("t_src")),
  };
}

export const FILTER_PARAMS = ["t_cat", "t_sub", "t_ds", "t_res", "t_src"];
