import { describe, expect, it } from "vitest";
import { compareRecency, isNewer, newest, newestFirst } from "./recency";
import { rowsFromAllResults } from "./sources";
import { toRow } from "./normalize";
import type { DataConfig } from "./config";

const T = "2025-10-17T17:49:30+00:00";
const blob = (timestamp: string, note: string) => ({
  dataset: "D",
  task: "t",
  model: "m",
  timestamp,
  version: note,
  result: { w: { roc_auc_score: 0.7 } },
});
const cfg = { repo: "o/r", resultsUrl: "https://example.test/all_results.json" } as DataConfig;

describe("recency", () => {
  it("prefers the newer timestamp, whatever the issue number", () => {
    const rows = rowsFromAllResults({ "600": blob("2025-01-01T00:00:00+00:00", "old"), "547/0": blob(T, "new") }, cfg);
    expect(newest(rows)?.version).toBe("new");
    expect(newestFirst(rows).map((r) => r.version)).toEqual(["new", "old"]);
  });

  it("breaks timestamp ties by the later submission: a single result \"600\" beats a batch entry \"547/0\"", () => {
    // Object.entries puts the integer-like key "600" before "547/0", so iteration order would pick the wrong one.
    const rows = rowsFromAllResults({ "547/0": blob(T, "original"), "600": blob(T, "resubmitted") }, cfg);
    expect(rows.map((r) => r.version)).toEqual(["resubmitted", "original"]);
    expect(newest(rows)?.version).toBe("resubmitted");
    expect(newest([...rows].reverse())?.version).toBe("resubmitted");
  });

  it("then by the higher batch entry within one issue", () => {
    const rows = rowsFromAllResults({ "547/1": blob(T, "k1"), "547/0": blob(T, "k0"), "547/2": blob(T, "k2") }, cfg);
    expect(newestFirst(rows).map((r) => r.version)).toEqual(["k2", "k1", "k0"]);
  });

  it("gives full ties (local files, no issue) to the later row", () => {
    const a = toRow(blob(T, "a"), { id: "local:a", source: "local", sourceRef: "a" });
    const b = toRow(blob(T, "b"), { id: "local:b", source: "local", sourceRef: "b" });
    expect(compareRecency(a, b)).toBe(0);
    expect(newest([a, b])?.version).toBe("b");
    expect(newestFirst([a, b]).map((r) => r.version)).toEqual(["b", "a"]);
    expect(isNewer(b, a)).toBe(true);
  });

  it("ranks an unreadable timestamp as oldest", () => {
    const bad = toRow(blob("not a date", "bad"), { id: "local:x", source: "local", sourceRef: "x" });
    const good = toRow(blob(T, "good"), { id: "local:y", source: "local", sourceRef: "y" });
    expect(newest([good, bad])?.version).toBe("good");
    expect(newest([])).toBeUndefined();
  });
});
