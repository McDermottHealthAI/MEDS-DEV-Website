import { describe, expect, it } from "vitest";
import {
  NO_SELECTION,
  connected,
  decodeSet,
  edges,
  encodeSet,
  explorerColumns,
  filterRows,
  floatTiming,
  hasSelection,
  nodeId,
  taskMatches,
  toggleSelection,
  type ExplorerLayout,
  type Selection,
} from "./explorer";
import type { ResultRow } from "./types";

/** Only the fields the explorer reads. */
const row = (dataset: string, task: string, model: string, id = `${dataset}|${task}|${model}`) =>
  ({ id, dataset, task, model }) as ResultRow;

const ROWS = [
  row("MIMIC-IV", "mortality/in_icu/first_24h", "cehrbert"),
  row("MIMIC-IV", "mortality/in_icu/first_24h", "genhpf"),
  row("MIMIC-IV", "mortality/in_hospital/first_24h", "cehrbert"),
  row("MIMIC-IV", "readmission/30d", "genhpf"),
  row("eICU", "mortality/in_icu/first_24h", "cehrbert"),
  row("eICU", "mortality/in_icu/first_24h", "cehrbert", "eICU-second"),
];

const sel = (s: Partial<Selection>): Selection => ({ ...NO_SELECTION, ...s });
const OPEN: ExplorerLayout = { collapsed: new Set(), openCategories: new Set(["mortality", "readmission"]) };
const CLOSED: ExplorerLayout = { collapsed: new Set(), openCategories: new Set() };

describe("taskMatches", () => {
  it("matches a task by its name, or every task of a category by the category", () => {
    expect(taskMatches("mortality/in_icu/first_24h", "mortality/in_icu/first_24h")).toBe(true);
    expect(taskMatches("mortality/in_icu/first_24h", "mortality")).toBe(true);
    expect(taskMatches("mortality/in_icu/first_24h", "mortality/in_icu")).toBe(true);
    expect(taskMatches("mortality_x/a", "mortality")).toBe(false);
    expect(taskMatches("mortality/in_icu/first_24h", "")).toBe(true);
  });
});

describe("filterRows", () => {
  it("keeps the rows that match every selected column", () => {
    expect(filterRows(ROWS, NO_SELECTION)).toHaveLength(6);
    expect(filterRows(ROWS, sel({ dataset: "eICU" }))).toHaveLength(2);
    expect(filterRows(ROWS, sel({ dataset: "MIMIC-IV", model: "cehrbert" })).map((r) => r.task)).toEqual([
      "mortality/in_icu/first_24h",
      "mortality/in_hospital/first_24h",
    ]);
    expect(filterRows(ROWS, sel({ task: "mortality", model: "genhpf" }))).toHaveLength(1);
    expect(hasSelection(NO_SELECTION)).toBe(false);
    expect(hasSelection(sel({ model: "genhpf" }))).toBe(true);
  });
});

describe("explorerColumns", () => {
  it("lists datasets and models by result count and tasks grouped by category", () => {
    const c = explorerColumns(ROWS);
    expect(c.datasets).toEqual([
      { name: "MIMIC-IV", results: 4 },
      { name: "eICU", results: 2 },
    ]);
    expect(c.models).toEqual([
      { name: "cehrbert", results: 4 },
      { name: "genhpf", results: 2 },
    ]);
    expect(c.groups).toEqual([
      {
        category: "mortality",
        results: 5,
        tasks: [
          { name: "mortality/in_hospital/first_24h", results: 1 },
          { name: "mortality/in_icu/first_24h", results: 4 },
        ],
      },
      { category: "readmission", results: 1, tasks: [{ name: "readmission/30d", results: 1 }] },
    ]);
  });
});

describe("connected", () => {
  it("counts, per column, the results of each item under the other columns' selections", () => {
    const all = connected(ROWS, NO_SELECTION);
    expect([...all.dataset.keys()].sort()).toEqual(["MIMIC-IV", "eICU"]);
    const eicu = connected(ROWS, sel({ dataset: "eICU" }));
    // A column's own selection does not narrow it: the other datasets stay reachable.
    expect([...eicu.dataset.keys()].sort()).toEqual(["MIMIC-IV", "eICU"]);
    expect([...eicu.task.keys()]).toEqual(["mortality/in_icu/first_24h"]);
    expect([...eicu.model.keys()]).toEqual(["cehrbert"]);
    // With counts: eICU has two cehrbert results.
    expect(eicu.model.get("cehrbert")).toBe(2);
    expect(all.dataset.get("MIMIC-IV")).toBe(4);
    const genhpf = connected(ROWS, sel({ model: "genhpf" }));
    expect([...genhpf.dataset.keys()]).toEqual(["MIMIC-IV"]);
    expect([...genhpf.task.keys()].sort()).toEqual(["mortality/in_icu/first_24h", "readmission/30d"]);
    // Categories count as connected when one of their tasks is.
    expect([...genhpf.category.keys()].sort()).toEqual(["mortality", "readmission"]);
  });
});

describe("nodeId", () => {
  it("names the node an item is drawn in: itself, its category when folded, or its column when collapsed", () => {
    expect(nodeId("dataset", "eICU", OPEN)).toBe("d:eICU");
    expect(nodeId("task", "mortality/in_icu/first_24h", OPEN)).toBe("t:mortality/in_icu/first_24h");
    expect(nodeId("task", "mortality/in_icu/first_24h", CLOSED)).toBe("c:mortality");
    expect(nodeId("model", "genhpf", { collapsed: new Set(["model"]), openCategories: new Set() })).toBe("m:*");
    expect(nodeId("task", "readmission/30d", { collapsed: new Set(["task"]), openCategories: new Set(["readmission"]) })).toBe("t:*");
  });
});

describe("edges", () => {
  it("joins datasets to tasks and tasks to models that share results, counting results and matches", () => {
    const e = edges(ROWS, NO_SELECTION, OPEN);
    expect(e.left).toContainEqual({ from: "d:eICU", to: "t:mortality/in_icu/first_24h", results: 2, matching: 2 });
    expect(e.left).toHaveLength(4);
    expect(e.right).toContainEqual({ from: "t:mortality/in_icu/first_24h", to: "m:cehrbert", results: 3, matching: 3 });
    expect(e.right).toHaveLength(4);
  });

  it("counts how many of an edge's results match the selection", () => {
    const e = edges(ROWS, sel({ model: "genhpf" }), OPEN);
    expect(e.left.find((x) => x.from === "d:eICU")).toMatchObject({ results: 2, matching: 0 });
    expect(e.left.find((x) => x.from === "d:MIMIC-IV" && x.to === "t:readmission/30d")).toMatchObject({ results: 1, matching: 1 });
  });

  it("draws one line per category when it is folded, and per column when collapsed", () => {
    const folded = edges(ROWS, NO_SELECTION, CLOSED);
    expect(folded.left).toEqual(
      expect.arrayContaining([
        { from: "d:MIMIC-IV", to: "c:mortality", results: 3, matching: 3 },
        { from: "d:MIMIC-IV", to: "c:readmission", results: 1, matching: 1 },
        { from: "d:eICU", to: "c:mortality", results: 2, matching: 2 },
      ]),
    );
    expect(folded.left).toHaveLength(3);
    const noModels = edges(ROWS, NO_SELECTION, { collapsed: new Set(["model"]), openCategories: new Set() });
    expect(noModels.right).toEqual([
      { from: "c:mortality", to: "m:*", results: 5, matching: 5 },
      { from: "c:readmission", to: "m:*", results: 1, matching: 1 },
    ]);
  });
});

describe("toggleSelection", () => {
  it("selects an item, and clicking it again clears it", () => {
    const a = toggleSelection(ROWS, NO_SELECTION, "dataset", "MIMIC-IV");
    expect(a).toEqual(sel({ dataset: "MIMIC-IV" }));
    expect(toggleSelection(ROWS, a, "dataset", "MIMIC-IV")).toEqual(NO_SELECTION);
  });

  it("combines selections in different columns, and replaces one in the same column", () => {
    const a = sel({ dataset: "MIMIC-IV" });
    expect(toggleSelection(ROWS, a, "model", "genhpf")).toEqual(sel({ dataset: "MIMIC-IV", model: "genhpf" }));
    expect(toggleSelection(ROWS, a, "dataset", "eICU")).toEqual(sel({ dataset: "eICU" }));
  });

  it("starts over from an item that has no result with the current selection", () => {
    // genhpf has no result on eICU: choosing it drops eICU instead of showing nothing.
    expect(toggleSelection(ROWS, sel({ dataset: "eICU" }), "model", "genhpf")).toEqual(sel({ model: "genhpf" }));
    // ...but only the columns that conflict: cehrbert + eICU + a mortality task is fine.
    expect(toggleSelection(ROWS, sel({ dataset: "eICU", model: "cehrbert" }), "task", "mortality")).toEqual(
      sel({ dataset: "eICU", model: "cehrbert", task: "mortality" }),
    );
  });
});

describe("encodeSet / decodeSet", () => {
  it("stores a set in a URL parameter as a sorted comma list", () => {
    expect(encodeSet(new Set(["b", "a"]))).toBe("a,b");
    expect([...decodeSet("a,b")]).toEqual(["a", "b"]);
    expect(decodeSet("").size).toBe(0);
  });
});

describe("floatTiming", () => {
  it("gives each node its own slow period and phase, the same on every render", () => {
    const ids = ["d:MIMIC-IV", "d:eICU", "t:mortality/in_icu/first_24h", "g:readmission", "m:meds_tab/large"];
    const timings = ids.map(floatTiming);
    for (const t of timings) {
      expect(t.duration).toBeGreaterThanOrEqual(6);
      expect(t.duration).toBeLessThan(10);
      expect(t.delay).toBeLessThanOrEqual(0);
      expect(t.delay).toBeGreaterThan(-t.duration);
    }
    expect(ids.map(floatTiming)).toEqual(timings);
    expect(new Set(timings.map((t) => t.delay)).size).toBe(ids.length);
  });
});
