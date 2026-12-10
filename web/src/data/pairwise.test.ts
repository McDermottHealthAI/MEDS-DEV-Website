import { describe, expect, it } from "vitest";
import { bootstrapDraws, boxStats, histogram, pairwise, rng, verdictColor, VERDICT_COLORS } from "./pairwise";
import type { ResultRow } from "./types";

const W = "subjects_equally_weighted";
const M = "roc_auc_score";

let n = 0;
const row = (model: string, task: string, auc: number, extra: { dataset?: string; draws?: number[]; source?: ResultRow["source"]; ts?: string } = {}): ResultRow => {
  const raw: Record<string, unknown> = { result: { [W]: { [M]: auc } } };
  if (extra.draws) raw.bootstrap = { [W]: { [M]: extra.draws } };
  return {
    id: `t:${n++}`,
    source: extra.source ?? "accepted",
    sourceRef: "",
    dataset: extra.dataset ?? "D",
    task,
    model,
    timestamp: extra.ts ?? "2026-01-01T00:00:00Z",
    version: "",
    metrics: { [W]: { [M]: auc } },
    askMeds: false,
    isDemo: false,
    unregistered: [],
    problems: [],
    raw,
  };
};

const tasks = Array.from({ length: 10 }, (_, k) => `t${k}`);

describe("pairwise", () => {
  it("is certain when one model beats the other on every task by more than the margin", () => {
    const rows = tasks.flatMap((t, k) => [row("a", t, 0.8 + k * 0.01), row("b", t, 0.7 + k * 0.01)]);
    const p = pairwise(rows, W, M, { draws: 200 });
    expect(p.models.map((m) => m.key)).toEqual(["a", "b"]);
    const c = p.cells[0][1]!;
    expect(c.shared).toBe(10);
    expect(c.observed).toBeCloseTo(0.1);
    expect(c.draws.length).toBe(200);
    expect([c.pBetter, c.pEqual, c.pWorse]).toEqual([1, 0, 0]);
    // a is first on all 10 tasks, b second.
    expect(p.models[0].rankCounts).toEqual([10, 0]);
    expect(p.models[1].rankCounts).toEqual([0, 10]);
    expect(p.models[0].rankedUnits).toBe(10);
    expect(p.withDraws).toBe(0);
    expect(p.results).toBe(20);
  });

  it("calls tiny differences equivalent, and splits a pair that goes either way", () => {
    const eq = pairwise(
      tasks.flatMap((t) => [row("a", t, 0.8), row("b", t, 0.799)]),
      W,
      M,
      { draws: 100 },
    ).cells[0][1]!;
    expect(eq.pEqual).toBe(1);
    // a wins half the tasks by 0.2 and loses the other half by 0.2: a coin flip.
    const mixed = pairwise(
      tasks.flatMap((t, k) => [row("a", t, k % 2 ? 0.9 : 0.5), row("b", t, k % 2 ? 0.7 : 0.7)]),
      W,
      M,
      { draws: 2000 },
    ).cells[0][1]!;
    expect(mixed.pBetter).toBeGreaterThan(0.25);
    expect(mixed.pWorse).toBeGreaterThan(0.25);
    expect(mixed.pBetter + mixed.pEqual + mixed.pWorse).toBeCloseTo(1);
  });

  it("compares a pair only on the tasks both have, and follows the given order", () => {
    const rows = [row("a", "t0", 0.9), row("a", "t1", 0.9), row("b", "t1", 0.6), row("b", "t2", 0.6), row("c", "t2", 0.5)];
    const p = pairwise(rows, W, M, { order: ["c", "b", "a"], draws: 50 });
    expect(p.models.map((m) => m.key)).toEqual(["c", "b", "a"]);
    expect(p.cells[0][1]!.shared).toBe(1); // c vs b on t2
    expect(p.cells[0][1]!.observed).toBeCloseTo(-0.1);
    expect(p.cells[0][2]!.shared).toBe(0); // c and a share nothing
    expect(p.cells[0][2]!.draws.length).toBe(0);
    expect(p.cells[1][2]!.observed).toBeCloseTo(-0.3);
    expect(p.units).toBe(3);
  });

  it("uses the newest result, keeps pending entries apart, and flips the sign when lower is better", () => {
    const rows = [
      row("a", "t0", 0.5, { ts: "2025-01-01T00:00:00Z" }),
      row("a", "t0", 0.9, { ts: "2026-01-01T00:00:00Z" }),
      row("a", "t0", 0.1, { source: "pending" }),
      row("b", "t0", 0.7),
    ];
    const p = pairwise(rows, W, M, { order: ["a", "b"], draws: 10 });
    expect(p.models.map((m) => m.key)).toEqual(["a", "b", "a [pending]"]);
    expect(p.cells[0][1]!.observed).toBeCloseTo(0.2);
    const err = rows.map((r) => ({ ...r, metrics: { [W]: { calibration_error: r.metrics[W][M] } } }));
    expect(pairwise(err, W, "calibration_error", { order: ["a", "b"], draws: 10 }).cells[0][1]!.observed).toBeCloseTo(-0.2);
  });

  it("adds patient-level spread from bootstrap draws in the result files", () => {
    // Same point estimates on one task: task resampling alone sees no spread; the draws do.
    const flat = pairwise([row("a", "t0", 0.8), row("b", "t0", 0.78)], W, M, { draws: 100 }).cells[0][1]!;
    expect(new Set(flat.draws).size).toBe(1);
    const rows = [row("a", "t0", 0.8, { draws: [0.75, 0.85, 0.8, 0.82] }), row("b", "t0", 0.78, { draws: [0.8, 0.76, 0.78, 0.74] })];
    const p = pairwise(rows, W, M, { draws: 100 });
    expect(p.withDraws).toBe(2);
    expect([...new Set(p.cells[0][1]!.draws)].sort()).toHaveLength(4);
    expect(p.cells[0][1]!.pWorse).toBeGreaterThan(0);
    expect(bootstrapDraws(rows[0], W, "nope")).toBeUndefined();
  });

  it("is deterministic", () => {
    const rows = tasks.flatMap((t, k) => [row("a", t, 0.8 + (k % 3) * 0.02), row("b", t, 0.79 + (k % 4) * 0.01)]);
    expect([...pairwise(rows, W, M, { draws: 50 }).cells[0][1]!.draws]).toEqual([...pairwise(rows, W, M, { draws: 50 }).cells[0][1]!.draws]);
    const r = rng(1);
    expect(r()).not.toBe(r());
  });
});

describe("rank distribution over tasks", () => {
  it("ranks each model on each pair among the models there, ties sharing the best rank", () => {
    const rows = [
      row("a", "t0", 0.9), row("b", "t0", 0.8), row("c", "t0", 0.7),
      row("a", "t1", 0.6), row("b", "t1", 0.8),
      row("b", "t2", 0.7), row("c", "t2", 0.7),
      row("c", "t3", 0.9), // c alone: not counted
    ];
    const p = pairwise(rows, W, M, { order: ["a", "b", "c"], draws: 10 });
    const counts = Object.fromEntries(p.models.map((m) => [m.key, [m.rankCounts, m.rankedUnits]]));
    expect(counts).toEqual({ a: [[1, 1, 0], 2], b: [[2, 1, 0], 3], c: [[1, 0, 1], 2] });
    // Lower is better: the order flips.
    const err = rows.map((r) => ({ ...r, metrics: { [W]: { calibration_error: r.metrics[W][M] } } }));
    expect(pairwise(err, W, "calibration_error", { order: ["a", "b", "c"], draws: 10 }).models[0].rankCounts).toEqual([1, 0, 1]);
  });
});

describe("helpers", () => {
  it("bins with clamping", () => {
    expect(histogram([-1, 0, 0.1, 0.49, 0.5, 2], 0, 1, 2)).toEqual([4, 2]);
  });
  it("gives a box plot's 2.5/25/50/75/97.5th percentiles", () => {
    const xs = Array.from({ length: 401 }, (_, k) => k / 400); // 0, 0.0025, ..., 1
    expect(boxStats(xs)).toEqual({ lo: 0.025, q1: 0.25, median: 0.5, q3: 0.75, hi: 0.975 });
    expect(boxStats([3, 1, 2])?.median).toBe(2);
    expect(boxStats([])).toBeUndefined();
  });
  it("mixes the verdict colours", () => {
    expect(verdictColor({ pBetter: 1, pEqual: 0, pWorse: 0 })).toBe(VERDICT_COLORS.light.better);
    expect(verdictColor({ pBetter: 0, pEqual: 1, pWorse: 0 }, true)).toBe(VERDICT_COLORS.dark.equal);
  });
});

describe("pairwise on equal timestamps", () => {
  it("keeps the later submission (higher issue, then batch entry) of the same run", () => {
    const base = tasks.flatMap((t) => [row("b", t, 0.7)]);
    // a's original batch entry 547/0 scores 0.6 everywhere; its resubmission #600 (same timestamp) 0.8.
    const orig = tasks.map((t) => ({ ...row("a", t, 0.6), issue: 547, batchEntry: 0 }));
    const resub = tasks.map((t) => ({ ...row("a", t, 0.8), issue: 600 }));
    for (const rows of [[...resub, ...orig, ...base], [...orig, ...resub, ...base]]) {
      const p = pairwise(rows, W, M, { draws: 50, order: ["a", "b"] });
      expect(p.cells[0][1]?.observed).toBeCloseTo(0.1);
    }
  });
});
