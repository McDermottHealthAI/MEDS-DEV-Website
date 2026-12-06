import { useState, type ReactNode } from "react";
import { categoryLabel, formatCount } from "../data/overview";
import { decodeFilters, encodeFilters, facetCounts, filtersActive, NO_FILTERS, type Facet, type TaskFilters, type TaskTags } from "../data/taskFilters";
import { useQueryState } from "../queryState";

const LIST_PARAMS = { cats: "t_cat", subs: "t_sub", datasets: "t_ds", sources: "t_src" } as const;
type ListFacet = keyof typeof LIST_PARAMS;

/** The Tasks page filters, kept in the URL (`t_cat`, `t_sub`, `t_ds`, `t_res`, `t_src`; see data/taskFilters.ts). */
export function useTaskFilters(): [TaskFilters, (f: TaskFilters) => void] {
  const state = {
    t_cat: useQueryState("t_cat", ""),
    t_sub: useQueryState("t_sub", ""),
    t_ds: useQueryState("t_ds", ""),
    t_res: useQueryState("t_res", ""),
    t_src: useQueryState("t_src", ""),
  };
  const filters = decodeFilters((k) => state[k as keyof typeof state]?.[0] || null);
  const set = (f: TaskFilters) => {
    for (const [k, v] of Object.entries(encodeFilters(f))) state[k as keyof typeof state][1](v ?? "");
  };
  return [filters, set];
}

const subLabel = (s: string) => s.replace(/_/g, " ");

/**
 * Tags to narrow the task list: category (then sub-category), supported datasets (all chosen), results, and
 * source. Each tag shows how many tasks it leads to under the other filters; chosen ones are listed above with
 * a remove button.
 */
export function TaskFilterBar({
  tags,
  filters,
  setFilters,
  sourceLabel,
  sourceGroups,
}: {
  tags: TaskTags[];
  filters: TaskFilters;
  setFilters: (f: TaskFilters) => void;
  /** A source's display name. */
  sourceLabel: (key: string) => string;
  /** Sources in groups ("Benchmark suites", "Papers", ...), each in display order. */
  sourceGroups: { label: string; keys: string[] }[];
}) {
  const [moreDatasets, setMoreDatasets] = useState(false);
  const counts = (facet: Facet) => facetCounts(tags, filters, facet);
  const toggle = (facet: ListFacet, v: string) => {
    const cur = filters[facet];
    const next = cur.includes(v) ? cur.filter((x) => x !== v) : [...cur, v];
    // Sub-categories belong to one category: picking categories again clears them.
    setFilters({ ...filters, [facet]: next, ...(facet === "cats" ? { subs: [] } : {}) });
  };

  const chip = (facet: ListFacet, v: string, label: ReactNode, n: number) => {
    const on = filters[facet].includes(v);
    return (
      <button key={v} className={`filter-chip${on ? " filter-chip--on" : ""}`} aria-pressed={on} disabled={!on && n === 0} onClick={() => toggle(facet, v)}>
        {label} <span className="filter-chip__n">{formatCount(n)}</span>
      </button>
    );
  };

  const catCounts = counts("cats");
  const cats = [...new Set(tags.map((t) => t.category))].sort((a, b) => categoryLabel(a).localeCompare(categoryLabel(b)));
  const oneCat = filters.cats.length === 1 ? filters.cats[0] : null;
  const subCounts = counts("subs");
  const subs = oneCat ? [...new Set(tags.filter((t) => t.category === oneCat && t.sub).map((t) => t.sub!))].sort() : [];
  const dsCounts = counts("datasets");
  const datasets = [...new Set(tags.flatMap((t) => t.datasets))].sort((a, b) => (dsCounts.get(b) ?? 0) - (dsCounts.get(a) ?? 0) || a.localeCompare(b));
  const DS_INLINE = 10;
  const shownDatasets = moreDatasets ? datasets : datasets.filter((d, i) => i < DS_INLINE || filters.datasets.includes(d));
  const resCounts = counts("results");
  const srcCounts = counts("sources");

  const active: { label: string; remove: () => void }[] = [
    ...filters.cats.map((c) => ({ label: categoryLabel(c), remove: () => toggle("cats", c) })),
    ...filters.subs.map((s) => ({ label: subLabel(s), remove: () => toggle("subs", s) })),
    ...filters.datasets.map((d) => ({ label: `on ${d}`, remove: () => toggle("datasets", d) })),
    ...(filters.results !== "any" ? [{ label: filters.results === "with" ? "with results" : "without results", remove: () => setFilters({ ...filters, results: "any" }) }] : []),
    ...filters.sources.map((s) => ({ label: `from ${sourceLabel(s)}`, remove: () => toggle("sources", s) })),
  ];

  return (
    <div className="task-filters">
      <div className="task-filters__row">
        <span className="task-filters__label">Category</span>
        <div className="task-filters__chips">{cats.map((c) => chip("cats", c, categoryLabel(c), catCounts.get(c) ?? 0))}</div>
      </div>
      {subs.length > 1 && (
        <div className="task-filters__row">
          <span className="task-filters__label">{categoryLabel(oneCat!)}</span>
          <div className="task-filters__chips">{subs.map((s) => chip("subs", s, subLabel(s), subCounts.get(s) ?? 0))}</div>
        </div>
      )}
      <div className="task-filters__row">
        <span className="task-filters__label" title="A task must support every dataset chosen">
          Supported on
        </span>
        <div className="task-filters__chips">
          {shownDatasets.map((d) => chip("datasets", d, d, dsCounts.get(d) ?? 0))}
          {datasets.length > DS_INLINE && (
            <button className="link-button small" onClick={() => setMoreDatasets(!moreDatasets)}>
              {moreDatasets ? "Fewer" : `${datasets.length - DS_INLINE} more`}
            </button>
          )}
        </div>
      </div>
      <div className="task-filters__row">
        <span className="task-filters__label">Results</span>
        <div className="task-filters__chips">
          {(["any", "with", "without"] as const).map((r) => {
            const on = filters.results === r;
            const n = r === "any" ? (resCounts.get("with") ?? 0) + (resCounts.get("without") ?? 0) : (resCounts.get(r) ?? 0);
            return (
              <button key={r} className={`filter-chip${on ? " filter-chip--on" : ""}`} aria-pressed={on} onClick={() => setFilters({ ...filters, results: r })}>
                {r === "any" ? "Any" : r === "with" ? "With results" : "Without results"} <span className="filter-chip__n">{formatCount(n)}</span>
              </button>
            );
          })}
        </div>
      </div>
      <div className="task-filters__row">
        <span className="task-filters__label">Source</span>
        <div className="task-filters__chips">
          <select
            className="task-filters__select"
            value=""
            onChange={(e) => e.target.value && toggle("sources", e.target.value)}
            aria-label="Add a source: a benchmark suite or a paper the task comes from"
          >
            <option value="">Benchmark suite or paper…</option>
            {sourceGroups.map((g) => (
              <optgroup key={g.label} label={g.label}>
                {g.keys
                  .filter((k) => !filters.sources.includes(k))
                  .map((k) => (
                    <option key={k} value={k} disabled={(srcCounts.get(k) ?? 0) === 0}>
                      {sourceLabel(k)} ({formatCount(srcCounts.get(k) ?? 0)})
                    </option>
                  ))}
              </optgroup>
            ))}
          </select>
          {filters.sources.map((s) => chip("sources", s, sourceLabel(s), srcCounts.get(s) ?? 0))}
        </div>
      </div>
      {filtersActive(filters) && (
        <div className="task-filters__active">
          {active.map((a) => (
            <button key={a.label} className="filter-tag" onClick={a.remove} aria-label={`Remove filter: ${a.label}`}>
              {a.label} <span aria-hidden="true">×</span>
            </button>
          ))}
          <button className="link-button small" onClick={() => setFilters(NO_FILTERS)}>
            Clear filters
          </button>
        </div>
      )}
    </div>
  );
}
