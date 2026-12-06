import { describe, expect, it } from "vitest";
import { NO_FILTERS, decodeFilters, encodeFilters, facetCounts, filtersActive, matchesFilters, taskTags, type TaskFilters } from "./taskFilters";

const task = (name: string, supportedDatasets: string[], results = 0) => ({ name, category: name.split("/")[0], supportedDatasets, registered: true, results });
const sources: Record<string, string[]> = {
  "mortality/in_icu/first_24h": ["suite:ehrshot", "arxiv:1"],
  "readmission/hospital/30d": ["arxiv:1"],
};
const tags = [
  task("mortality/in_icu/first_24h", ["MIMIC-IV", "eICU"], 3),
  task("mortality/in_hospital/first_24h", ["MIMIC-IV"]),
  task("readmission/hospital/30d", ["MIMIC-IV", "eICU"], 1),
  task("icu_transfer/first_24h", ["eICU"]),
].map((t) => taskTags(t, (n) => sources[n] ?? []));
const f = (over: Partial<TaskFilters>): TaskFilters => ({ ...NO_FILTERS, ...over });
const names = (filters: TaskFilters) => tags.filter((t) => matchesFilters(t, filters)).map((t) => t.name);

describe("taskTags", () => {
  it("reads the category, the sub-category (second part of a longer name), datasets, results and sources", () => {
    expect(tags[0]).toEqual({ name: "mortality/in_icu/first_24h", category: "mortality", sub: "in_icu", datasets: ["MIMIC-IV", "eICU"], hasResults: true, sources: ["suite:ehrshot", "arxiv:1"] });
    expect(tags[3].sub).toBeUndefined();
  });
});

describe("matchesFilters", () => {
  it("matches everything with no filters", () => {
    expect(names(NO_FILTERS)).toHaveLength(4);
    expect(filtersActive(NO_FILTERS)).toBe(false);
  });

  it("takes any of the chosen categories, sub-categories and sources", () => {
    expect(names(f({ cats: ["mortality", "icu_transfer"] }))).toEqual(["mortality/in_icu/first_24h", "mortality/in_hospital/first_24h", "icu_transfer/first_24h"]);
    expect(names(f({ cats: ["mortality"], subs: ["in_icu"] }))).toEqual(["mortality/in_icu/first_24h"]);
    expect(names(f({ sources: ["suite:ehrshot", "arxiv:1"] }))).toEqual(["mortality/in_icu/first_24h", "readmission/hospital/30d"]);
  });

  it("needs every chosen dataset, so it finds tasks that run on all of them", () => {
    expect(names(f({ datasets: ["MIMIC-IV", "eICU"] }))).toEqual(["mortality/in_icu/first_24h", "readmission/hospital/30d"]);
  });

  it("filters by results", () => {
    expect(names(f({ results: "with" }))).toEqual(["mortality/in_icu/first_24h", "readmission/hospital/30d"]);
    expect(names(f({ results: "without" }))).toEqual(["mortality/in_hospital/first_24h", "icu_transfer/first_24h"]);
  });
});

describe("facetCounts", () => {
  it("counts each value under the other filters (for categories, results and sources ignoring the facet's own choice)", () => {
    const filters = f({ cats: ["mortality"], datasets: ["eICU"] });
    expect(Object.fromEntries(facetCounts(tags, filters, "cats"))).toEqual({ mortality: 1, readmission: 1, icu_transfer: 1 });
    // Every chosen dataset must be supported, so a dataset's count is what the list shows with it chosen too.
    expect(Object.fromEntries(facetCounts(tags, filters, "datasets"))).toEqual({ "MIMIC-IV": 1, eICU: 1 });
    expect(Object.fromEntries(facetCounts(tags, filters, "results"))).toEqual({ with: 1, without: 0 });
  });
});

describe("URL form", () => {
  it("round-trips, escaping commas inside values", () => {
    const filters = f({ cats: ["mortality"], datasets: ["A,B", "C"], results: "with", sources: ["doi:10.1/x,y"] });
    const params = encodeFilters(filters);
    expect(params.t_res).toBe("with");
    expect(params.t_sub).toBeNull();
    expect(decodeFilters((k) => params[k] ?? null)).toEqual(filters);
    expect(decodeFilters(() => null)).toEqual(NO_FILTERS);
    expect(decodeFilters((k) => (k === "t_res" ? "nonsense" : null)).results).toBe("any");
  });
});
