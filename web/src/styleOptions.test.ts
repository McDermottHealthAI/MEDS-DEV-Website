import { describe, expect, it } from "vitest";
import { DEFAULT_STYLE, STYLE_OPTIONS, parseStyle } from "./styleOptions";

describe("parseStyle", () => {
  it("falls back to the defaults for missing or broken stored settings", () => {
    expect(parseStyle(null)).toEqual(DEFAULT_STYLE);
    expect(parseStyle("not json")).toEqual(DEFAULT_STYLE);
  });

  it("keeps known values and drops unknown keys and values", () => {
    expect(parseStyle(JSON.stringify({ font: "plex", pills: "nonsense", extra: 1 }))).toEqual({ ...DEFAULT_STYLE, font: "plex" });
  });

  it("defaults to a value each option offers", () => {
    for (const o of STYLE_OPTIONS) expect(o.choices.map((c) => c.value)).toContain(DEFAULT_STYLE[o.key]);
  });
});
