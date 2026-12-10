import { describe, expect, it } from "vitest";
import { DEFAULT_MIN_COVERAGE, coverage, filterByCoverage, hasValue, modelsWithCoverage, parseMinCoverage } from "./coverage";

describe("coverage counts only results with a value", () => {
  // Like GenHPF on live data: 8 results, but AUROC failed (null) on 7 of them.
  const W = "w";
  const M = "roc_auc_score";
  const vrow = (task: string, model: string, auc: number | null) => ({ dataset: "D", task, model, metrics: { [W]: { [M]: auc } } });
  const rows = [
    ...Array.from({ length: 100 }, (_, k) => vrow(`t${k}`, "broad", 0.8)),
    ...Array.from({ length: 7 }, (_, k) => vrow(`t${k}`, "flaky", null)),
    vrow("t7", "flaky", 0.77),
  ];
  const counted = hasValue(W, M);

  it("does not count failed runs", () => {
    expect(coverage(rows).pairs.get("flaky")).toBe(8);
    expect(coverage(rows, counted).pairs.get("flaky")).toBe(1);
    expect(coverage(rows, counted).totalPairs).toBe(100);
  });

  it("hides a model whose only usable results are below the threshold", () => {
    expect(filterByCoverage(rows, 5).hidden).toEqual([]); // 8% with failed runs counted
    expect(filterByCoverage(rows, 5, counted).hidden).toEqual(["flaky"]); // 1%
    expect(filterByCoverage(rows, 2, counted).hidden).toEqual(["flaky"]);
    expect(filterByCoverage(rows, 1, counted).hidden).toEqual([]);
  });

  it("hides a model with no usable result at all, except at 0%", () => {
    const none = [...rows, vrow("t0", "broken", null)];
    expect(filterByCoverage(none, 1, counted).hidden).toEqual(["broken"]);
    expect(modelsWithCoverage(none, 0, counted).has("broken")).toBe(true);
  });
});

const row = (dataset: string, task: string, model: string) => ({ dataset, task, model });

// 20 (dataset, task) pairs: "broad" covers all of them, "half" 10, "one" a single pair (5%).
const ROWS = [
  ...Array.from({ length: 20 }, (_, i) => row(`D${i % 2}`, `t${Math.floor(i / 2)}`, "broad")),
  ...Array.from({ length: 10 }, (_, i) => row("D0", `t${i}`, "half")),
  row("D1", "t3", "one"),
  // A second result on the same pair does not count twice.
  row("D1", "t3", "one"),
];

describe("coverage", () => {
  it("counts distinct (dataset, task) pairs overall and per model", () => {
    const c = coverage(ROWS);
    expect(c.totalPairs).toBe(20);
    expect(Object.fromEntries(c.pairs)).toEqual({ broad: 20, half: 10, one: 1 });
  });

  it("keeps models at or above the threshold", () => {
    expect([...modelsWithCoverage(ROWS, 5)].sort()).toEqual(["broad", "half", "one"]);
    expect([...modelsWithCoverage(ROWS, 10)].sort()).toEqual(["broad", "half"]);
    expect([...modelsWithCoverage(ROWS, 50)].sort()).toEqual(["broad", "half"]);
    expect([...modelsWithCoverage(ROWS, 51)].sort()).toEqual(["broad"]);
    expect([...modelsWithCoverage(ROWS, 0)].sort()).toEqual(["broad", "half", "one"]);
  });

  it("filters rows and names the hidden models", () => {
    const r = filterByCoverage(ROWS, 10);
    expect(r.hidden).toEqual(["one"]);
    expect(r.rows.some((x) => x.model === "one")).toBe(false);
    expect(r.rows).toHaveLength(30);
    // Nothing hidden: the same array back.
    expect(filterByCoverage(ROWS, 5).rows).toBe(ROWS);
    expect(filterByCoverage([], 5)).toEqual({ rows: [], hidden: [] });
  });

  it("parses the URL value, falling back to the default", () => {
    expect(parseMinCoverage("10")).toBe(10);
    expect(parseMinCoverage("0")).toBe(0);
    expect(parseMinCoverage("2.5")).toBe(2.5);
    expect(parseMinCoverage("")).toBe(DEFAULT_MIN_COVERAGE);
    expect(parseMinCoverage("abc")).toBe(DEFAULT_MIN_COVERAGE);
    expect(parseMinCoverage("-1")).toBe(DEFAULT_MIN_COVERAGE);
    expect(parseMinCoverage("101")).toBe(DEFAULT_MIN_COVERAGE);
  });
});
