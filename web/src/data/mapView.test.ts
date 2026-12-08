import { describe, expect, it } from "vitest";
import { WHOLE, WORLD, centred, unitsPerPixel } from "./mapView";

describe("map view", () => {
  it("pans sideways even at the whole world, wrapping round at the date line", () => {
    const v = centred(WORLD.x + WORLD.width / 2 + 30, 0, 1);
    expect(v.x).toBeCloseTo(WORLD.x + 30, 9);
    // Far enough east comes back round from the west.
    expect(centred(WORLD.x + WORLD.width / 2 + 400, 0, 1).x).toBeCloseTo(WORLD.x + 40, 9);
    expect(centred(WORLD.x + WORLD.width / 2 - 30, 0, 1).x).toBeCloseTo(WORLD.x + WORLD.width - 30, 9);
  });
  it("keeps the view within the world from top to bottom", () => {
    expect(centred(0, 500, 1).y).toBe(WORLD.y);
    const z = centred(0, 500, 4);
    expect(z.y).toBeCloseTo(WORLD.y + WORLD.height - WORLD.height / 4, 9);
    expect(z.zoom).toBe(4);
    expect(centred(0, 0, 100).zoom).toBe(16);
    expect(centred(0, 0, 0.2)).toEqual({ ...WHOLE, x: WORLD.x });
  });
  it("converts pixels to map units on the axis that limits the drawing (letterboxed by a max height)", () => {
    // 720 px wide but capped at 142 px tall: the world (360 x 142 units) is drawn 360 px wide, 1 unit per px.
    expect(unitsPerPixel(360, 142, 720, 142)).toBe(1);
    expect(unitsPerPixel(360, 142, 720, 284)).toBe(0.5);
  });
});
