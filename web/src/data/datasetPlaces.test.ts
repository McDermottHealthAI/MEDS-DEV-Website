import { describe, expect, it } from "vitest";
import { parse } from "yaml";
import locationsYaml from "../fixtures/dataset_locations.yaml?raw";
import outlineText from "../fixtures/world_outline.txt?raw";
import { resolveConfig } from "./config";
import { fixturePlacesFetcher } from "./fixtures";
import { DEFAULT_LOCATIONS_URL, DEFAULT_WORLD_OUTLINE_URL, countryName, loadDatasetPlaces, mapPins, parseDatasetLocations, parseWorldOutline, placeOf } from "./datasetPlaces";

const locations = parseDatasetLocations(parse(locationsYaml));

describe("parseDatasetLocations", () => {
  it("reads the MEDS website's dataset_locations.yaml into its own (camelCase) shape", () => {
    expect(locations.locations.map((l) => l.institution)).toEqual(["Beth Israel Deaconess Medical Center", "208 hospitals throughout the US"]);
    const [bidmc, eicu] = locations.locations;
    expect(bidmc).toMatchObject({ openalexId: "I1316535847", coordinatesSource: null, city: "Boston", country: "US", latitude: 42.34, caveat: null });
    expect(bidmc.datasets).toEqual([
      { label: "MIMIC-IV", source: "https://physionet.org/content/mimiciv/3.1/", caveat: null },
      { label: "MIMIC-IV demo", source: "https://physionet.org/content/mimic-iv-demo/2.2/", caveat: null },
    ]);
    expect(eicu).toMatchObject({ openalexId: null, coordinatesSource: "https://en.wikipedia.org/wiki/Geographic_center_of_the_United_States" });
    expect(eicu.datasets[0].caveat).toBe("Synthetic caveat for a dataset.");
    expect(locations.unplaced).toEqual([{ datasets: ["INSPECT"], reason: "Synthetic reason for leaving it off the map.", source: "https://example.org/inspect" }]);
  });

  it("leaves out entries it cannot place rather than failing (the MEDS website validates the file when it builds)", () => {
    expect(locations.locations.some((l) => l.institution.includes("without"))).toBe(false);
    expect(parseDatasetLocations(null)).toEqual({ locations: [], unplaced: [] });
    expect(parseDatasetLocations({ locations: "nope", unplaced: [{ datasets: [] }] })).toEqual({ locations: [], unplaced: [] });
  });
});

describe("placeOf", () => {
  it("finds where a dataset (by its label on the MEDS website) comes from, or why it is off the map", () => {
    expect(placeOf(locations, "MIMIC-IV demo")).toMatchObject({ kind: "located", location: { city: "Boston" }, dataset: { label: "MIMIC-IV demo" } });
    expect(placeOf(locations, "INSPECT")).toMatchObject({ kind: "unplaced", reason: "Synthetic reason for leaving it off the map." });
    expect(placeOf(locations, "HiRID")).toBeNull();
    expect(placeOf(locations, null)).toBeNull();
  });
});

describe("mapPins", () => {
  it("puts one pin per place, listing only the datasets asked for, and drops places without any", () => {
    const pins = mapPins(locations, ["MIMIC-IV", "eICU"]);
    expect(pins.map((p) => [p.institutions.map((i) => i.institution), p.institutions.flatMap((i) => i.datasets)])).toEqual([
      [["Beth Israel Deaconess Medical Center"], ["MIMIC-IV"]],
      [["208 hospitals throughout the US"], ["eICU"]],
    ]);
    expect(mapPins(locations, ["eICU"])).toHaveLength(1);
  });

  it("shares a pin between institutions at the same coordinates", () => {
    const at = (institution: string, label: string) => ({
      institution,
      openalexId: "I1",
      coordinatesSource: null,
      city: "Stanford",
      country: "US",
      latitude: 37.42,
      longitude: -122.17,
      caveat: null,
      datasets: [{ label, source: "https://example.org/", caveat: null }],
    });
    const pins = mapPins({ locations: [at("Stanford Health Care", "MC-MED"), at("Stanford Medicine", "EHRSHOT")], unplaced: [] }, ["MC-MED", "EHRSHOT"]);
    expect(pins).toHaveLength(1);
    expect(pins[0].institutions.map((i) => i.institution)).toEqual(["Stanford Health Care", "Stanford Medicine"]);
  });
});

describe("parseWorldOutline", () => {
  it("takes the land's SVG path out of the MEDS website's worldOutline.ts", () => {
    expect(parseWorldOutline(outlineText)).toBe("M-125 -50l60 0 0 25 -60 0zM-10 -60l40 0 0 25 -40 0z");
    expect(parseWorldOutline("export const SOMETHING_ELSE = 'M0 0';")).toBeNull();
  });
});

describe("loadDatasetPlaces", () => {
  it("loads the locations and the map's outline, each on its own: one failing leaves the other", async () => {
    const urls = { locationsUrl: "https://example.test/locations.yaml", outlineUrl: "https://example.test/outline.ts" };
    const ok = await loadDatasetPlaces({ ...urls, fetchText: async (u) => (u === urls.locationsUrl ? locationsYaml : outlineText) });
    expect(ok.locations?.locations).toHaveLength(2);
    expect(ok.outline).toMatch(/^M-125/);
    const noOutline = await loadDatasetPlaces({
      ...urls,
      fetchText: async (u) => {
        if (u === urls.locationsUrl) return locationsYaml;
        throw new Error("HTTP 404");
      },
    });
    expect(noOutline.locations?.locations).toHaveLength(2);
    expect(noOutline.outline).toBeNull();
    const none = await loadDatasetPlaces({ ...urls, fetchText: async () => "::: not yaml" });
    expect(none.locations).toBeNull();
  });
});

describe("countryName", () => {
  it("names a country from its ISO code, and keeps a code it does not know", () => {
    expect(countryName("US")).toBe("United States");
    expect(countryName("NL")).toBe("Netherlands");
    expect(countryName("not a code")).toBe("not a code");
  });
});

describe("configuration", () => {
  it("reads the MEDS website's files by default, another locations file with ?locations=, and the fixtures offline", async () => {
    const cfg = resolveConfig("");
    expect([cfg.locationsUrl, cfg.worldOutlineUrl]).toEqual([DEFAULT_LOCATIONS_URL, DEFAULT_WORLD_OUTLINE_URL]);
    expect(resolveConfig("?locations=http://localhost:3000/data/dataset_locations.yaml").locationsUrl).toBe("http://localhost:3000/data/dataset_locations.yaml");
    const fx = resolveConfig("?data=fixtures");
    const places = await loadDatasetPlaces({ locationsUrl: fx.locationsUrl, outlineUrl: fx.worldOutlineUrl, fetchText: fixturePlacesFetcher(fx) });
    expect(places.locations?.locations.map((l) => l.city)).toEqual(["Boston", "Centre of the contiguous US"]);
    expect(places.outline).toMatch(/^M/);
  });
});
