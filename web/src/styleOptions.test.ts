import { describe, expect, it } from "vitest";
import { DEFAULT_STYLE, STYLE_OPTIONS, STYLE_PRESETS, parseStyle, resolveTheme } from "./styleOptions";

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

describe("resolveTheme", () => {
  it("is dark only for the dark scheme, or for 'system' when the system prefers dark", () => {
    expect(resolveTheme("light", true)).toBe("light");
    expect(resolveTheme("paper", true)).toBe("light");
    expect(resolveTheme("dark", false)).toBe("dark");
    expect(resolveTheme("system", true)).toBe("dark");
    expect(resolveTheme("system", false)).toBe("light");
  });

  it("keeps the MEDS website's light look as the default", () => {
    expect(resolveTheme(DEFAULT_STYLE.scheme, true)).toBe("light");
  });
});

describe("STYLE_PRESETS", () => {
  it("only set values the options offer", () => {
    for (const p of STYLE_PRESETS)
      for (const [k, v] of Object.entries(p.settings)) {
        const o = STYLE_OPTIONS.find((x) => x.key === k);
        expect(o, `${p.label}: ${k}`).toBeDefined();
        expect(o!.choices.map((c) => c.value as string)).toContain(v);
      }
  });
});
