import { describe, expect, it } from "vitest";
import { resolveConfig } from "./config";
import { fixtureFetcher } from "./fixtures";
import { MODEL_SLOTS, MODEL_SLOTS_DARK, OTHER_MODEL_COLOR, buildOverview, categoryLabel, plainText, shortDescription, formatCount, groupByCategory, modelColors, submittedNote } from "./overview";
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
    // The fixtures' other pending results (2) and the local one are on MIMIC-IV-demo, so not counted.
    expect(o.totals).toMatchObject({ accepted: 10, pending: 1, local: 0 });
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

  it("counts submitted results as accepted plus pending, without local files or demo datasets", async () => {
    const { registry, rows } = await load();
    const count = (source: string, demo: boolean) => rows.filter((r) => r.source === source && r.isDemo === demo).length;
    // The fixtures hold pending and local results on MIMIC-IV-demo; add an accepted one too.
    expect([count("pending", true), count("local", true)]).toEqual([2, 1]);
    const acceptedDemo = { ...rows.find((r) => r.source === "accepted")!, id: "accepted:demo", dataset: "MIMIC-IV-demo", isDemo: true };
    const o = buildOverview(registry, [...rows, acceptedDemo]);
    expect(o.totals).toMatchObject({ accepted: 10, pending: 1, local: 0, submitted: 11 });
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

  it("gives colors only to models with results, so unused models do not use up the palette", () => {
    const colors = modelColors([
      { name: "a", registered: true, results: 0 },
      { name: "b", registered: true, results: 3 },
      { name: "c", registered: false, results: 1 },
      { name: "d", registered: true, results: 2 },
    ]);
    expect([...colors]).toEqual([
      ["b", MODEL_SLOTS[0]],
      ["d", MODEL_SLOTS[1]],
      ["c", MODEL_SLOTS[2]],
      ["a", OTHER_MODEL_COLOR],
    ]);
  });

  it("uses the same slots stepped for a dark background in the dark scheme", () => {
    const models = [
      { name: "a", registered: true },
      { name: "b", registered: true, results: 0 },
    ];
    expect([...modelColors(models, { dark: true })]).toEqual([
      ["a", MODEL_SLOTS_DARK[0]],
      ["b", OTHER_MODEL_COLOR],
    ]);
    expect(MODEL_SLOTS_DARK).toHaveLength(MODEL_SLOTS.length);
  });
});

describe("submittedNote", () => {
  it("splits submitted results into accepted and pending review, leaving out pending when there is none", () => {
    expect(submittedNote({ accepted: 25, pending: 4 })).toBe("25 accepted, 4 pending review");
    expect(submittedNote({ accepted: 1234, pending: 1 })).toBe("1,234 accepted, 1 pending review");
    expect(submittedNote({ accepted: 25, pending: 0 })).toBe("25 accepted");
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

describe("categoryLabel", () => {
  it("writes a task category in sentence case", () => {
    expect(categoryLabel("abnormal_lab")).toBe("Abnormal lab");
    expect(categoryLabel("ICU_mortality")).toBe("ICU mortality");
    expect(categoryLabel("")).toBe("");
    expect(categoryLabel("icu_transfer")).toBe("ICU transfer");
    expect(categoryLabel("in_icu")).toBe("In ICU");
  });
});

describe("shortDescription", () => {
  it("keeps the first sentence, without Markdown, cut at a word when long", () => {
    expect(shortDescription("The CEHR-BERT model. More text.")).toBe("The CEHR-BERT model.");
    expect(shortDescription("Uses `meds_tab/large` features. Then more.")).toBe("Uses meds_tab/large features.");
    expect(shortDescription("MEDS-EIC-AR fine-tuned: upstream pretraining, then a linear head on the hidden state", 40)).toBe(
      "MEDS-EIC-AR fine-tuned: upstream…",
    );
    expect(shortDescription(undefined)).toBe("");
  });
});

describe("plainText", () => {
  it("drops Markdown emphasis and backticks, but keeps underscores inside names", () => {
    expect(plainText("built with the MIMIC_IV_MEDS ETL")).toBe("built with the MIMIC_IV_MEDS ETL");
    expect(plainText("a **bold** and _italic_ word, `code`")).toBe("a bold and italic word, code");
  });
});
