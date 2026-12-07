import { describe, expect, it } from "vitest";
import { summarize, tQuantile975 } from "./spread";

describe("tQuantile975", () => {
  it("matches Student's t table values", () => {
    expect(tQuantile975(1)).toBeCloseTo(12.706, 3);
    expect(tQuantile975(2)).toBeCloseTo(4.303, 3);
    expect(tQuantile975(10)).toBeCloseTo(2.228, 3);
    expect(tQuantile975(30)).toBeCloseTo(2.042, 3);
    expect(tQuantile975(60)).toBeCloseTo(2.0, 2);
    expect(tQuantile975(1000)).toBeCloseTo(1.962, 3);
  });
});

describe("summarize", () => {
  it("returns nothing for no values and a bare mean for one", () => {
    expect(summarize([])).toBeUndefined();
    expect(summarize([0.8])).toEqual({ n: 1, mean: 0.8 });
  });

  it("gives the sample SD and a t-based 95% CI from two values on", () => {
    const s = summarize([0.7, 0.8, 0.9]);
    expect(s?.n).toBe(3);
    expect(s?.mean).toBeCloseTo(0.8, 12);
    expect(s?.sd).toBeCloseTo(0.1, 12);
    // 0.8 +- 4.303 * 0.1 / sqrt(3)
    expect(s?.ci?.[0]).toBeCloseTo(0.8 - 0.24843, 4);
    expect(s?.ci?.[1]).toBeCloseTo(0.8 + 0.24843, 4);
  });

  it("gives a zero-width interval for identical values", () => {
    expect(summarize([0.5, 0.5])).toEqual({ n: 2, mean: 0.5, sd: 0, ci: [0.5, 0.5] });
  });
});
