import { describe, expect, it } from "vitest";
import { COUNT_OPTIONS, DEFAULT_UPSET, computeUpset, type UpsetOptions, type UpsetRow } from "./upset";

const row = (dataset: string, task: string, model: string, extra: Partial<UpsetRow> = {}): UpsetRow => ({
  dataset,
  task,
  model,
  source: "accepted",
  isDemo: false,
  ...extra,
});

const ROWS: UpsetRow[] = [
  row("D1", "mortality/a", "m1"),
  row("D1", "mortality/b", "m1"),
  row("D1", "mortality/b", "m2"),
  row("D2", "mortality/b", "m1"),
  row("D2", "lab/c", "m2"),
  row("D3", "lab/c", "m1", { source: "pending" }),
  row("D1-demo", "lab/c", "m3", { isDemo: true }),
];

const opts = (o: Partial<UpsetOptions>): UpsetOptions => ({ ...DEFAULT_UPSET, sources: ["accepted"], ...o });
const summary = (r: ReturnType<typeof computeUpset>) =>
  Object.fromEntries(r.intersections.map((i) => [i.sets.join("&"), i.elements.map((e) => e.join(" · "))]));

describe("computeUpset", () => {
  it("groups elements by exactly the sets they belong to", () => {
    const r = computeUpset(ROWS, opts({ sets: "dataset", count: ["task"] }));
    expect(r.sets).toEqual([
      { name: "D1", size: 2 },
      { name: "D2", size: 2 },
    ]);
    expect(summary(r)).toEqual({ D1: ["mortality/a"], D2: ["lab/c"], "D1&D2": ["mortality/b"] });
    expect(r.elements).toBe(3);
    expect(r.rows).toBe(5);
  });

  it("counts pairs of the other two dimensions", () => {
    const r = computeUpset(ROWS, opts({ sets: "dataset", count: ["task", "model"] }));
    expect(summary(r)).toEqual({
      D1: ["mortality/a · m1", "mortality/b · m2"],
      D2: ["lab/c · m2"],
      "D1&D2": ["mortality/b · m1"],
    });
  });

  it("includes pending, local and demo results only when asked", () => {
    expect(computeUpset(ROWS, opts({ sets: "dataset", count: ["task"], sources: ["accepted", "pending"] })).sets.map((s) => s.name)).toEqual([
      "D1",
      "D2",
      "D3",
    ]);
    const withDemo = computeUpset(ROWS, opts({ sets: "dataset", count: ["task"], includeDemo: true }));
    expect(withDemo.sets.map((s) => s.name)).toContain("D1-demo");
  });

  it("filters by task category, and can use categories as sets", () => {
    expect(summary(computeUpset(ROWS, opts({ sets: "dataset", count: ["task"], category: "lab" })))).toEqual({ D2: ["lab/c"] });
    expect(summary(computeUpset(ROWS, opts({ sets: "category", count: ["dataset"] })))).toEqual({
      mortality: ["D1"],
      "mortality&lab": ["D2"],
    });
  });

  it("in inclusive mode counts every element that is in at least those sets", () => {
    const r = computeUpset(ROWS, opts({ sets: "dataset", count: ["task"], mode: "inclusive" }));
    expect(summary(r)).toEqual({ D1: ["mortality/a", "mortality/b"], D2: ["lab/c", "mortality/b"], "D1&D2": ["mortality/b"] });
  });

  it("sorts by size, by degree or by set order", () => {
    const keys = (sort: UpsetOptions["sort"]) =>
      computeUpset(ROWS, opts({ sets: "model", count: ["task", "dataset"], sort })).intersections.map((i) => `${i.sets.join("&")}=${i.size}`);
    // m1: a·D1, b·D1, b·D2 ; m2: b·D1, c·D2 -> m1 only {a·D1, b·D2}, m2 only {c·D2}, both {b·D1}.
    expect(keys("size")).toEqual(["m1=2", "m2=1", "m1&m2=1"]);
    expect(keys("degree")).toEqual(["m1=2", "m2=1", "m1&m2=1"]);
    expect(keys("sets")).toEqual(["m1=2", "m1&m2=1", "m2=1"]);
  });

  it("caps the sets and intersections shown, and says how many it hid", () => {
    const r = computeUpset(ROWS, opts({ sets: "task", count: ["dataset"], maxSets: 2, maxIntersections: 1 }));
    // mortality/b (D1, D2) and lab/c (D2) are the two largest; mortality/a (D1) is hidden.
    expect(r.sets.map((s) => s.name)).toEqual(["mortality/b", "lab/c"]);
    expect(r.hiddenSets).toBe(1);
    expect(r.intersections).toHaveLength(1);
    expect(r.hiddenIntersections).toBe(1);
  });

  it("returns nothing, without failing, when no result matches", () => {
    const r = computeUpset(ROWS, opts({ sets: "dataset", count: ["task"], category: "nope" }));
    expect(r).toMatchObject({ sets: [], intersections: [], elements: 0, rows: 0 });
  });
});

describe("COUNT_OPTIONS", () => {
  it("never counts the dimension that forms the sets", () => {
    for (const [sets, options] of Object.entries(COUNT_OPTIONS)) {
      expect(options.length).toBeGreaterThan(0);
      for (const o of options) expect(o.dims).not.toContain(sets);
    }
  });
});
