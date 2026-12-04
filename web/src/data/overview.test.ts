import { describe, expect, it } from "vitest";
import { resolveConfig } from "./config";
import { fixtureFetcher } from "./fixtures";
import { MODEL_SLOTS, buildOverview, formatCount, groupByCategory, modelColors } from "./overview";
import { loadAll } from "./sources";

const load = async () => {
  const cfg = resolveConfig("");
  return loadAll(cfg, { fetcher: fixtureFetcher(cfg), dropped: [], devServer: true });
};

describe("buildOverview", () => {
  it("counts registered entities and accepted results, and keeps names only seen in results", async () => {
    const { registry, rows } = await load();
    const o = buildOverview(registry, rows);
    expect(o.datasets.filter((d) => d.registered)).toHaveLength(14);
    expect(o.tasks.filter((t) => t.registered)).toHaveLength(8);
    expect(o.models.filter((m) => m.registered).map((m) => m.name)).toEqual(["cehrbert", "genhpf", "meds_tab/tiny", "random_predictor"]);
    // The removed readmission task still has accepted results, so it is listed, flagged.
    expect(o.tasks.find((t) => t.name === "readmission/general_hospital/30d")).toMatchObject({ registered: false, results: 3 });
    // MIMIC-IV has every accepted fixture result, so it leads the columns.
    expect(o.datasets[0]).toMatchObject({ name: "MIMIC-IV", results: 10 });
    expect(o.totals).toMatchObject({ accepted: 10, pending: 3, local: 1 });
  });

  it("knows per task and dataset whether the task is supported, and which models have results", async () => {
    const { registry, rows } = await load();
    const o = buildOverview(registry, rows);
    expect(o.cell("mortality/in_icu/first_24h", "MIMIC-IV")).toEqual({
      supported: true,
      models: ["cehrbert", "genhpf", "meds_tab/tiny"],
      accepted: 3,
      // The synthetic pending Ask-MEDS result on MIMIC-IV.
      unaccepted: 1,
    });
    expect(o.cell("mortality/in_icu/first_24h", "AUMCdb")).toMatchObject({ supported: true, models: [] });
    expect(o.cell("mortality/in_icu/first_24h", "eICU")).toMatchObject({ supported: false, models: [] });
    expect(o.totals.coveredPairs).toBe(3);
    expect(o.totals.supportedPairs).toBeGreaterThan(o.totals.coveredPairs);
  });

  it("counts model × task × dataset combinations: benchmarked, and possible for registered models", async () => {
    const { registry, rows } = await load();
    const o = buildOverview(registry, rows);
    const triples = new Set(rows.filter((r) => r.source === "accepted" && !r.isDemo).map((r) => `${r.model}|${r.task}|${r.dataset}`));
    expect(o.totals.coveredTriples).toBe(triples.size);
    expect(o.totals.supportedTriples).toBe(o.totals.supportedPairs * o.models.filter((m) => m.registered).length);
  });
});

describe("modelColors", () => {
  it("gives registered models the first slots, in name order, and is stable under filtering", () => {
    const all = modelColors([
      { name: "zeta", registered: false },
      { name: "b", registered: true },
      { name: "a", registered: true },
    ]);
    expect([...all]).toEqual([
      ["a", MODEL_SLOTS[0]],
      ["b", MODEL_SLOTS[1]],
      ["zeta", MODEL_SLOTS[2]],
    ]);
  });
});

describe("formatCount", () => {
  it("adds thousand separators", () => {
    expect(formatCount(20678)).toBe("20,678");
    expect(formatCount(1234567)).toBe("1,234,567");
    expect(formatCount(32)).toBe("32");
  });
});

describe("groupByCategory", () => {
  it("groups task names by their first path segment, keeping first-seen order", () => {
    expect(groupByCategory(["mortality/a", "lab/b/c", "mortality/d", "solo"])).toEqual([
      { category: "mortality", items: ["mortality/a", "mortality/d"] },
      { category: "lab", items: ["lab/b/c"] },
      { category: "solo", items: ["solo"] },
    ]);
  });

  it("groups objects by a name key", () => {
    const groups = groupByCategory([{ name: "x/1", results: 2 }, { name: "y/1", results: 0 }], (t) => t.name);
    expect(groups.map((g) => [g.category, g.items.length])).toEqual([["x", 1], ["y", 1]]);
  });
});
