import { describe, expect, it } from "vitest";
import { costTicks, costView, formatBytes, formatDuration, median, paretoFrontier, resultCost } from "./cost";
import { toRow } from "./normalize";
import type { ResultRow } from "./types";

// Synthetic numbers only.
const GB = 1024 ** 3;
let n = 0;
const row = (
  model: string,
  task: string,
  auc: number | null,
  compute?: { run?: Record<string, unknown>; shared?: Record<string, unknown> },
  opts: { dataset?: string; ts?: string; issue?: number; source?: ResultRow["source"] } = {},
) =>
  toRow(
    {
      dataset: opts.dataset ?? "D",
      task,
      model,
      timestamp: opts.ts ?? "2025-01-01T00:00:00Z",
      version: "0.0.12",
      result: { w: { roc_auc_score: auc, calibration_error: auc } },
      ...(compute && {
        compute: {
          jobs: Object.fromEntries(Object.entries(compute).map(([k, v]) => [k, { source: "scheduler", ...v }])),
        },
      }),
    },
    { id: `t:${n++}`, source: opts.source ?? "accepted", sourceRef: "test", issue: opts.issue },
  );

describe("median", () => {
  it("is the middle value, or the mean of the two middle ones", () => {
    expect(median([3, 1, 2])).toBe(2);
    expect(median([4, 1, 2, 3])).toBe(2.5);
    expect(median([])).toBeUndefined();
  });
});

describe("resultCost", () => {
  const r = row("m", "t", 0.8, { run: { wall_seconds: 100, peak_memory_bytes: 2 * GB }, shared: { wall_seconds: 1000, peak_memory_bytes: 8 * GB } });
  it("counts the run job only, run + shared, or run + an even share of shared", () => {
    expect(resultCost(r, "wall", "run", 4)).toBe(100);
    expect(resultCost(r, "wall", "total", 4)).toBe(1100);
    expect(resultCost(r, "wall", "amortized", 4)).toBe(350);
  });
  it("takes the larger peak for memory, which does not add up", () => {
    expect(resultCost(r, "memory", "run", 4)).toBe(2 * GB);
    expect(resultCost(r, "memory", "total", 4)).toBe(8 * GB);
    expect(resultCost(r, "memory", "amortized", 4)).toBe(8 * GB);
  });
  it("is the run's cost when there was no shared job, and undefined without the run's number", () => {
    const solo = row("m", "t", 0.8, { run: { wall_seconds: 100 } });
    expect(resultCost(solo, "wall", "total", 3)).toBe(100);
    expect(resultCost(solo, "memory", "run", 3)).toBeUndefined();
    expect(resultCost(row("m", "t", 0.8), "wall", "run", 1)).toBeUndefined();
    expect(resultCost(row("m", "t", 0.8, { shared: { wall_seconds: 5 } }), "wall", "total", 1)).toBeUndefined();
    // A shared job without the number asked for cannot be added in.
    expect(resultCost(row("m", "t", 0.8, { run: { wall_seconds: 5 }, shared: { cpus: 4 } }), "wall", "total", 1)).toBeUndefined();
  });
});

describe("paretoFrontier", () => {
  it("keeps the points no other point beats on both cost and performance", () => {
    const pts = [
      { key: "cheap", cost: 1, perf: 0.7 },
      { key: "mid", cost: 10, perf: 0.8 },
      { key: "dominated", cost: 20, perf: 0.75 },
      { key: "best", cost: 100, perf: 0.85 },
      { key: "tie-cost-worse", cost: 10, perf: 0.78 },
    ];
    expect([...paretoFrontier(pts, true)].sort()).toEqual(["best", "cheap", "mid"]);
  });
  it("flips for lower-is-better metrics", () => {
    const pts = [
      { key: "a", cost: 1, perf: 0.3 },
      { key: "b", cost: 2, perf: 0.1 },
      { key: "c", cost: 3, perf: 0.2 },
    ];
    expect([...paretoFrontier(pts, false)].sort()).toEqual(["a", "b"]);
  });
});

describe("costView", () => {
  const rows = [
    // a: pretrains once per dataset (shared 1000 s), cheap per task.
    row("a", "t1", 0.8, { run: { wall_seconds: 10, peak_memory_bytes: 1 * GB, gpus: 1, gpu_type: "a100" }, shared: { wall_seconds: 1000, gpus: 4, gpu_type: "a100" } }),
    row("a", "t2", 0.9, { run: { wall_seconds: 30, peak_memory_bytes: 3 * GB, gpus: 1, gpu_type: "a100" }, shared: { wall_seconds: 1000, gpus: 4, gpu_type: "a100" } }),
    // b: no shared job, slower per task, worse.
    row("b", "t1", 0.7, { run: { wall_seconds: 100, peak_memory_bytes: 2 * GB, gpus: 0 } }),
    row("b", "t2", 0.6, { run: { wall_seconds: 300, peak_memory_bytes: 2 * GB, gpus: 0 } }),
    // c: one result without compute, one with.
    row("c", "t1", 0.75),
    row("c", "t2", 0.95, { run: { wall_seconds: 5 } }),
    // d: no compute at all.
    row("d", "t1", 0.5),
  ];

  it("plots one point per model from its results with compute, and counts those left out", () => {
    const v = costView(rows, "w", "roc_auc_score", { axis: "wall", basis: "run", agg: "median" });
    const p = (k: string) => v.points.find((x) => x.key === k);
    expect(v.points.map((x) => x.key).sort()).toEqual(["a", "b", "c"]);
    expect(p("a")).toMatchObject({ cost: 20, used: 2, results: 2 });
    expect(p("a")?.perf).toBeCloseTo(0.85, 12);
    expect(p("b")).toMatchObject({ cost: 200, used: 2 });
    expect(p("b")?.perf).toBeCloseTo(0.65, 12);
    expect(p("c")).toMatchObject({ cost: 5, perf: 0.95, used: 1, results: 2 });
    expect(v).toMatchObject({ valued: 7, withCompute: 5, used: 5, leftOut: 2 });
    // c is cheapest and best: alone on the frontier.
    expect(v.points.filter((x) => x.frontier).map((x) => x.key)).toEqual(["c"]);
  });

  it("amortizes the shared job over the model's results on the dataset, including tasks not shown", () => {
    const v = costView(rows, "w", "roc_auc_score", { axis: "wall", basis: "amortized", agg: "median", tasks: new Set(["t1"]) });
    // a on t1: 10 + 1000 / 2 results on D.
    expect(v.points.find((x) => x.key === "a")?.cost).toBe(510);
    const total = costView(rows, "w", "roc_auc_score", { axis: "wall", basis: "total", agg: "mean" });
    expect(total.points.find((x) => x.key === "a")?.cost).toBe(1020);
  });

  it("counts results without a metric (unsupported or failed runs) among those the shared job is split over", () => {
    const shared = { wall_seconds: 900 };
    const v = costView(
      [row("a", "t1", 0.8, { run: { wall_seconds: 10 }, shared }), row("a", "t2", null, { run: { wall_seconds: 1 }, shared }), row("a", "t3", null, { run: { wall_seconds: 1 }, shared })],
      "w",
      "roc_auc_score",
      { axis: "wall", basis: "amortized", agg: "median" },
    );
    // Only t1 has a value, but the shared job is split over the three results: 10 + 900 / 3.
    expect(v.points[0]).toMatchObject({ cost: 310, used: 1, results: 3 });
  });

  it("keeps the run and shared jobs' peak memory apart", () => {
    const job = (run: number, shared: number) => ({ run: { wall_seconds: 1, peak_memory_bytes: run * GB }, shared: { wall_seconds: 1, peak_memory_bytes: shared * GB } });
    const v = costView(
      [row("a", "t1", 0.8, job(2, 100), { dataset: "D" }), row("a", "t2", 0.8, job(4, 100), { dataset: "D" }), row("a", "t1", 0.8, job(6, 40), { dataset: "E" })],
      "w",
      "roc_auc_score",
      { axis: "memory", basis: "total", agg: "median" },
    );
    // Run: median of 2, 4, 6. Shared: one value per dataset (100 on D, 40 on E), then their median.
    expect(v.table[0]).toMatchObject({ runPeakMemory: 4 * GB, sharedPeakMemory: 70 * GB });
    expect(v.points[0]).toMatchObject({ runPeak: 4 * GB, sharedPeak: 70 * GB, cost: 100 * GB });
  });

  it("uses the newest result per (dataset, task), the later submission on a tie", () => {
    const resub = [
      row("e", "t1", 0.7, undefined, { issue: 547 }),
      row("e", "t1", 0.7, { run: { wall_seconds: 42 } }, { issue: 600 }),
    ];
    const v = costView(resub, "w", "roc_auc_score", { axis: "wall", basis: "run", agg: "median" });
    expect(v.points[0]).toMatchObject({ key: "e", cost: 42, results: 1 });
  });

  it("summarizes each model in a table", () => {
    const v = costView([...rows, row("a", "t1", 0.82, { run: { wall_seconds: 12 }, shared: { wall_seconds: 2000 } }, { dataset: "E" })], "w", "roc_auc_score", {
      axis: "wall",
      basis: "run",
      agg: "median",
    });
    const t = (k: string) => v.table.find((x) => x.key === k);
    // Shared wall time: one value per dataset (1000 on D, 2000 on E), then their median.
    expect(t("a")).toMatchObject({
      results: 3,
      withCompute: 3,
      runWall: 12,
      sharedWall: 1500,
      runPeakMemory: 2 * GB,
      sharedPeakMemory: undefined,
      gpus: ["1 × a100 (run)", "4 × a100 (shared)"],
    });
    expect(t("a")?.metric).toBeCloseTo(0.82, 12);
    expect(t("b")).toMatchObject({ results: 2, withCompute: 2, runWall: 200, sharedWall: undefined, gpus: ["none (run)"] });
    expect(t("d")).toMatchObject({ results: 1, withCompute: 0, metric: 0.5, runWall: undefined, gpus: [] });
  });

  it("is empty but counted when no result has compute", () => {
    const v = costView([row("d", "t1", 0.5)], "w", "roc_auc_score", { axis: "memory", basis: "run", agg: "median" });
    expect(v).toMatchObject({ points: [], valued: 1, withCompute: 0, used: 0, leftOut: 1 });
  });
});

describe("formatting", () => {
  it("writes durations and sizes for people", () => {
    expect(formatDuration(42)).toBe("42 s");
    expect(formatDuration(150)).toBe("2.5 min");
    expect(formatDuration(5400)).toBe("1.5 h");
    expect(formatDuration(3 * 86400)).toBe("3 d");
    expect(formatBytes(512 * 1024 ** 2)).toBe("512 MiB");
    expect(formatBytes(31744000000)).toBe("29.6 GiB");
    expect(formatBytes(2 * 1024 ** 4)).toBe("2 TiB");
  });
  it("puts log ticks at round times and sizes inside the range", () => {
    expect(costTicks(5, 5000, "wall", true)).toEqual([10, 60, 600, 3600]);
    expect(costTicks(GB, 40 * GB, "memory", true)).toEqual([GB, 10 * GB]);
    expect(costTicks(0, 950, "wall", false)).toEqual([0, 200, 400, 600, 800]);
  });
});
