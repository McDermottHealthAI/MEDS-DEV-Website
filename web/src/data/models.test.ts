import { describe, expect, it } from "vitest";
import { modelFamily, modelResultSummary, modelSiblings } from "./models";
import { toRow } from "./normalize";
import type { ResultRow } from "./types";

const row = (dataset: string, task: string, auc: number | null, opts: { model?: string; source?: ResultRow["source"]; ts?: string } = {}) =>
  toRow(
    {
      dataset,
      task,
      model: opts.model ?? "m",
      timestamp: opts.ts ?? "2025-01-01T00:00:00+00:00",
      version: "0.0.12",
      result: { w: { roc_auc_score: auc } },
    },
    { id: `${dataset}:${task}:${opts.ts}:${opts.source}:${opts.model}`, source: opts.source ?? "accepted", sourceRef: "test" },
  );

describe("modelResultSummary", () => {
  it("summarizes a model's accepted results per dataset over its tasks (newest per task)", () => {
    const s = modelResultSummary(
      [
        row("A", "t1", 0.6, { ts: "2025-01-01T00:00:00Z" }),
        row("A", "t1", 0.7, { ts: "2025-06-01T00:00:00Z" }),
        row("A", "t2", 0.9),
        row("A", "t3", null),
        row("A", "t2", 0.95, { source: "pending" }),
        row("B", "t1", 0.8),
        row("A", "t1", 0.99, { model: "other" }),
      ],
      "m",
      "w",
      "roc_auc_score",
    );
    expect(s.map((d) => d.dataset)).toEqual(["A", "B"]);
    const a = s[0];
    expect([a.accepted, a.pending, a.local, a.tasks]).toEqual([4, 1, 0, 3]);
    expect(a.stats?.n).toBe(2);
    expect(a.stats?.mean).toBeCloseTo(0.8, 12);
    expect(a.best).toEqual({ task: "t2", value: 0.9 });
    expect(s[1].stats).toEqual({ n: 1, mean: 0.8 });
  });

  it("ranks lower-is-better metrics' best result by the smallest value", () => {
    const r = (task: string, v: number) =>
      toRow(
        { dataset: "A", task, model: "m", timestamp: "2025-01-01T00:00:00Z", version: "1", result: { w: { calibration_error: v } } },
        { id: task, source: "accepted", sourceRef: "t" },
      );
    expect(modelResultSummary([r("t1", 0.2), r("t2", 0.05)], "m", "w", "calibration_error")[0].best?.task).toBe("t2");
  });
});

describe("model families", () => {
  it("names a model's family folder, and its siblings", () => {
    expect(modelFamily("meds_tab/tiny")).toBe("meds_tab");
    expect(modelFamily("cehrbert")).toBeUndefined();
    expect(modelSiblings(["meds_tab", "meds_tab/tiny", "meds_tab/large", "cehrbert"], "meds_tab/tiny")).toEqual(["meds_tab", "meds_tab/large"]);
    expect(modelSiblings(["meds_tab", "meds_tab/tiny", "cehrbert"], "meds_tab")).toEqual(["meds_tab/tiny"]);
    expect(modelSiblings(["cehrbert", "genhpf"], "cehrbert")).toEqual([]);
  });
});

describe("modelResultSummary on equal timestamps", () => {
  it("uses the later submission (higher issue) of the same run", () => {
    const at = (issue: number, k: number | undefined, auc: number) =>
      toRow(
        { dataset: "A", task: "t", model: "m", timestamp: "2025-01-01T00:00:00Z", version: "0.0.12", result: { w: { roc_auc_score: auc } } },
        { id: `accepted:${issue}/${k}`, source: "accepted", sourceRef: "test", issue, batchEntry: k },
      );
    for (const rows of [[at(600, undefined, 0.8), at(547, 0, 0.6)], [at(547, 0, 0.6), at(600, undefined, 0.8)]])
      expect(modelResultSummary(rows, "m", "w", "roc_auc_score")[0].stats?.mean).toBe(0.8);
  });
});
