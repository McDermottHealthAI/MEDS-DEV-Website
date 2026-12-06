import { describe, expect, it } from "vitest";
import { buildLanes, repel, wrap } from "./drift";

const named = (prefix: string, n: number, results = (_i: number) => 0) =>
  Array.from({ length: n }, (_, i) => ({ name: `${prefix}${i}`, results: results(i) }));

const source = {
  datasets: named("d", 10),
  tasks: named("cat/t", 40, (i) => (i >= 35 ? 2 : 0)),
  models: named("m", 6),
};

describe("buildLanes", () => {
  it("puts every chosen name in exactly one lane, and is the same for the same seed", () => {
    const lanes = buildLanes(source, { lanes: 5, maxTasks: 12, seed: 3 });
    const names = lanes.flatMap((l) => l.items.map((i) => i.name));
    expect(new Set(names).size).toBe(names.length);
    expect(names.filter((n) => n.startsWith("d"))).toHaveLength(10);
    expect(names.filter((n) => n.startsWith("m"))).toHaveLength(6);
    expect(names.filter((n) => n.startsWith("cat/"))).toHaveLength(12);
    expect(buildLanes(source, { lanes: 5, maxTasks: 12, seed: 3 })).toEqual(lanes);
  });

  it("prefers tasks with results when there are more tasks than room", () => {
    const tasks = buildLanes(source, { lanes: 4, maxTasks: 8, seed: 1 })
      .flatMap((l) => l.items)
      .filter((i) => i.kind === "task")
      .map((i) => i.name);
    for (const i of [35, 36, 37, 38, 39]) expect(tasks).toContain(`cat/t${i}`);
  });

  it("mixes datasets, tasks and models in each lane", () => {
    for (const lane of buildLanes(source, { lanes: 5, maxTasks: 12, seed: 7 }))
      expect(new Set(lane.items.map((i) => i.kind)).size).toBeGreaterThanOrEqual(2);
  });

  it("spreads lanes down the banner, and moves nearer lanes faster (parallax)", () => {
    const lanes = buildLanes(source, { lanes: 6, maxTasks: 12, seed: 2 });
    const ys = lanes.map((l) => l.y);
    expect([...ys].sort((a, b) => a - b)).toEqual(ys);
    expect(ys[0]).toBeGreaterThan(0);
    expect(ys.at(-1)!).toBeLessThan(1);
    for (const l of lanes) {
      expect(l.depth).toBeGreaterThanOrEqual(0.35);
      expect(l.depth).toBeLessThanOrEqual(1);
    }
    const byDepth = [...lanes].sort((a, b) => a.depth - b.depth);
    for (let i = 1; i < byDepth.length; i++) expect(byDepth[i].speed).toBeGreaterThanOrEqual(byDepth[i - 1].speed);
  });

  it("labels tasks readably and copes with nothing to show", () => {
    const item = buildLanes({ datasets: [], tasks: [{ name: "mortality/in_icu/first_24h", results: 1 }], models: [] }, { lanes: 3 })
      .flatMap((l) => l.items)
      .find((i) => i.kind === "task");
    expect(item?.label).toBe("in icu (first 24h)");
    expect(buildLanes({ datasets: [], tasks: [], models: [] }).every((l) => l.items.length === 0)).toBe(true);
  });
});

describe("wrap", () => {
  it("brings any position into [0, span)", () => {
    expect(wrap(5, 10)).toBe(5);
    expect(wrap(12, 10)).toBe(2);
    expect(wrap(-3, 10)).toBe(7);
    expect(wrap(0, 0)).toBe(0);
  });
});

describe("repel", () => {
  it("pushes away from the pointer inside the radius, most at the center, and not at all outside", () => {
    expect(repel(200, 0, 100, 10)).toEqual([0, 0]);
    const [x, y] = repel(30, 40, 100, 10);
    expect(x).toBeGreaterThan(0);
    expect(y).toBeGreaterThan(0);
    expect(Math.hypot(x, y)).toBeLessThanOrEqual(10);
    expect(Math.hypot(...repel(10, 0, 100, 10))).toBeGreaterThan(Math.hypot(...repel(80, 0, 100, 10)));
    const [cx, cy] = repel(0, 0, 100, 10);
    expect(Number.isFinite(cx) && Number.isFinite(cy)).toBe(true);
  });
});
