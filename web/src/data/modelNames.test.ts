import { describe, expect, it } from "vitest";
import { buildLanes } from "./drift";
import { modelDisplayNames, modelLabeler } from "./modelNames";
import { buildOverview } from "./overview";
import { registryFrom } from "./sources";

const model = (metadata: Record<string, unknown>) => ({ data: { type: "model", entity: { metadata } } });

/** A models manifest as `_web/entities/models.json` publishes it: a category folder and four models. */
const manifest = {
  meds_tab: { name: "meds_tab", data: {}, children: ["meds_tab/tiny"] },
  "meds_tab/tiny": model({ description: "tiny", display_name: "MEDS-Tab (tiny)" }),
  cehrbert: model({ description: "no display name" }),
  blank: model({ description: "blank", display_name: "   " }),
  wrong: model({ description: "not a string", display_name: 3 }),
  padded: model({ description: "padded", display_name: "  RETAIN " }),
};

describe("modelDisplayNames", () => {
  it("reads metadata.display_name, trimmed, and skips models without a usable one", () => {
    expect(modelDisplayNames(manifest)).toEqual(
      new Map([
        ["meds_tab/tiny", "MEDS-Tab (tiny)"],
        ["padded", "RETAIN"],
      ]),
    );
  });

  it("is empty for a missing or malformed manifest", () => {
    expect(modelDisplayNames(undefined).size).toBe(0);
    expect(modelDisplayNames([1, 2]).size).toBe(0);
    expect(modelDisplayNames({ x: { data: { entity: "nope" } } }).size).toBe(0);
  });
});

describe("modelLabeler", () => {
  it("gives the display name, else the model's key", () => {
    const label = modelLabeler(manifest);
    expect(label("meds_tab/tiny")).toBe("MEDS-Tab (tiny)");
    expect(label("cehrbert")).toBe("cehrbert");
    expect(label("wrong")).toBe("wrong");
    // A model only seen in results (e.g. an Ask-MEDS submission) keeps its key.
    expect(label("not/registered")).toBe("not/registered");
  });

  it("gives every key back unchanged before the manifest has loaded", () => {
    expect(modelLabeler(undefined)("meds_tab/tiny")).toBe("meds_tab/tiny");
  });
});

describe("display names in the overview and the banner", () => {
  const registry = registryFrom({}, {}, manifest);

  it("carries the display name on each model, keyed and sorted by the key", () => {
    const models = buildOverview(registry, []).models;
    expect(models.map((m) => m.name)).toEqual(["blank", "cehrbert", "meds_tab/tiny", "padded", "wrong"]);
    expect(models.find((m) => m.name === "meds_tab/tiny")?.displayName).toBe("MEDS-Tab (tiny)");
    expect(models.find((m) => m.name === "cehrbert")?.displayName).toBeUndefined();
  });

  it("drifts the display name behind the banner, keeping the key as the item's name", () => {
    const models = buildOverview(registry, []).models;
    const items = buildLanes({ datasets: [], tasks: [], models }, { lanes: 2 }).flatMap((l) => l.items);
    expect(items.find((i) => i.name === "meds_tab/tiny")?.label).toBe("MEDS-Tab (tiny)");
    expect(items.find((i) => i.name === "cehrbert")?.label).toBe("cehrbert");
  });
});
