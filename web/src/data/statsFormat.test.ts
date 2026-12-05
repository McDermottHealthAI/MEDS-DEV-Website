import { describe, expect, it } from "vitest";
import { formatCompact, formatShare, logTicks, symlog } from "./statsFormat";

describe("symlog", () => {
  it("maps 0 to 0 and is a log scale above it, so distributions with zeros can be drawn", () => {
    expect(symlog(0)).toBe(0);
    expect(symlog(9)).toBeCloseTo(1);
    expect(symlog(99)).toBeCloseTo(2);
  });
});

describe("logTicks", () => {
  it("gives 0 and the powers of ten up to the maximum", () => {
    expect(logTicks(0, 1500)).toEqual([0, 1, 10, 100, 1000, 10000]);
    expect(logTicks(3, 40)).toEqual([1, 10, 100]);
  });
});

describe("formatCompact", () => {
  it("keeps small numbers whole and shortens large ones", () => {
    expect(formatCompact(364627)).toBe("364,627");
    expect(formatCompact(884254435)).toBe("884M");
    expect(formatCompact(1234567890)).toBe("1.2B");
    expect(formatCompact(4.734)).toBe("4.73");
    expect(formatCompact(49.8)).toBe("49.8");
  });
});

describe("formatShare", () => {
  it("shows a fraction as a percentage, keeping small and near-complete shares visible", () => {
    expect(formatShare(0.5)).toBe("50%");
    expect(formatShare(0.998)).toBe("99.8%");
    expect(formatShare(0.0004)).toBe("<0.1%");
    expect(formatShare(1)).toBe("100%");
    expect(formatShare(null)).toBe("–");
  });
});
