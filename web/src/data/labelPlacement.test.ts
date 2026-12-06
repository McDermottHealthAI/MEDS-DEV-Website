import { describe, expect, it } from "vitest";
import { placeLabels } from "./labelPlacement";

const box = (p: { x: number; y: number; textAnchor: "start" | "end" }, w: number) =>
  p.textAnchor === "start" ? [p.x, p.x + w] : [p.x - w, p.x];

describe("placeLabels", () => {
  it("keeps labels inside the plot area, not over the axis on the left", () => {
    const out = placeLabels([{ id: "a", x: 60, y: 100, r: 3, text: "K-MIMIC (synthetic)" }], { left: 56, right: 900 });
    const [x0] = box(out.get("a")!, 19 * 7);
    expect(x0).toBeGreaterThanOrEqual(56);
  });

  it("does not put a label over another bubble", () => {
    // A big bubble right of a small one: the small one's label goes elsewhere.
    const out = placeLabels(
      [
        { id: "big", x: 200, y: 100, r: 30, text: "Big" },
        { id: "small", x: 150, y: 100, r: 3, text: "Small label" },
      ],
      { left: 0, right: 900 },
    );
    const p = out.get("small")!;
    const [x0, x1] = box(p, 11 * 7);
    const overBig = x1 > 170 && x0 < 230 && Math.abs(p.y - 100) < 30 + 6;
    expect(overBig).toBe(false);
  });

  it("does not let two labels overlap", () => {
    const out = placeLabels(
      [
        { id: "a", x: 300, y: 200, r: 8, text: "SICdb" },
        { id: "b", x: 318, y: 198, r: 3, text: "ALOTT" },
      ],
      { left: 0, right: 900 },
    );
    const [a, b] = [out.get("a")!, out.get("b")!];
    const [a0, a1] = box(a, 5 * 7);
    const [b0, b1] = box(b, 5 * 7);
    const overlap = a0 < b1 && a1 > b0 && Math.abs(a.y - b.y) < 12;
    expect(overlap).toBe(false);
  });
});
