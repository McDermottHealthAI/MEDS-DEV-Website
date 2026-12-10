import { describe, expect, it } from "vitest";
import { buildMatrix, headToHead, rankModels, unitBreakdown, withBaseRanks } from "./leaderboard";
import { toRow } from "./normalize";

const ctx = { id: "t:1", source: "accepted" as const, sourceRef: "test" };
const rowIn = (dataset: string, model: string, task: string, auc: number | null, timestamp = "2025-10-17T17:49:30+00:00") =>
  toRow(
    {
      dataset,
      task,
      model,
      timestamp,
      version: "0.0.12",
      result: { w: { roc_auc_score: auc, calibration_error: auc } },
    },
    { ...ctx, id: `accepted:${dataset}:${model}:${task}:${timestamp}` },
  );

const values = (o: Record<string, Record<string, number>>) =>
  new Map(Object.entries(o).map(([k, us]) => [k, new Map(Object.entries(us))]));

describe("headToHead", () => {
  it("counts per-pair majorities over shared units (Copeland), not means", () => {
    // a wins 2 of 3 units against b by a hair and loses one by a lot: a's mean is lower, but a wins the pair.
    const h = headToHead(values({ a: { u1: 0.81, u2: 0.81, u3: 0.5 }, b: { u1: 0.8, u2: 0.8, u3: 0.9 } }), true);
    expect(h.get("a")).toMatchObject({ wins: 1, losses: 0, ties: 0, opponents: 1, unitWins: 2, unitLosses: 1, unitTies: 0, rank: 1 });
    expect(h.get("a")?.winRate).toBeCloseTo(2 / 3, 12);
    expect(h.get("b")).toMatchObject({ wins: 0, losses: 1, rank: 2 });
    expect(h.get("a")?.vs.get("b")).toEqual({ won: 2, lost: 1, tied: 0 });
  });

  it("only compares units both models have; a model with no shared unit is ranked last", () => {
    const h = headToHead(values({ a: { u1: 0.7 }, b: { u1: 0.6, u2: 0.99 }, c: { u3: 0.99 } }), true);
    expect(h.get("a")).toMatchObject({ wins: 1, opponents: 1, rank: 1 });
    expect(h.get("b")).toMatchObject({ losses: 1, unitWins: 0, unitLosses: 1, rank: 2 });
    expect(h.get("c")).toMatchObject({ opponents: 0, rank: 3 });
    expect(h.get("c")?.winRate).toBeUndefined();
  });

  it("breaks equal Copeland scores by the mean per-unit win rate, and ranks lower-is-better metrics ascending", () => {
    // A cycle over five units (lower is better): a beats b 4-1, b beats c 3-2, c beats a 3-2.
    const h = headToHead(
      values({
        a: { u1: 0.1, u2: 0.1, u3: 0.2, u4: 0.2, u5: 0.3 },
        b: { u1: 0.2, u2: 0.2, u3: 0.3, u4: 0.3, u5: 0.1 },
        c: { u1: 0.3, u2: 0.3, u3: 0.1, u4: 0.1, u5: 0.2 },
      }),
      false,
    );
    expect([...h].map(([k, x]) => [k, x.wins, x.losses])).toEqual([
      ["a", 1, 1],
      ["b", 1, 1],
      ["c", 1, 1],
    ]);
    // Win rates: a (4/5 + 2/5) / 2 = 0.6; b (1/5 + 3/5) / 2 = 0.4; c (2/5 + 3/5) / 2 = 0.5.
    expect(h.get("a")?.winRate).toBeCloseTo(0.6, 12);
    expect([h.get("a")?.rank, h.get("c")?.rank, h.get("b")?.rank]).toEqual([1, 2, 3]);
  });

  it("counts a tied unit as half a win and a tied pair as neither", () => {
    const h = headToHead(values({ a: { u1: 0.8, u2: 0.7 }, b: { u1: 0.8, u2: 0.7 } }), true);
    expect(h.get("a")).toMatchObject({ wins: 0, losses: 0, ties: 1, unitTies: 2, winRate: 0.5, rank: 1 });
    expect(h.get("b")?.rank).toBe(1);
  });
});

describe("buildMatrix with several units per cell", () => {
  it("does not star the highest mean when that model loses its head-to-heads", () => {
    // `easy` has the highest mean (only the easy dataset E), but on E it loses to `steady`.
    const m = buildMatrix(
      [
        rowIn("E", "easy", "t", 0.95),
        rowIn("E", "steady", "t", 0.97),
        rowIn("H1", "steady", "t", 0.7),
        rowIn("H2", "steady", "t", 0.72),
        rowIn("H1", "other", "t", 0.69),
        rowIn("H2", "other", "t", 0.71),
      ],
      "w",
      "roc_auc_score",
      { rows: "task", over: "dataset" },
    );
    const cell = (k: string) => m.entries.find((e) => e.key === k)?.cells.get("t");
    expect(cell("easy")?.value).toBeGreaterThan(cell("steady")?.value as number);
    expect(cell("steady")?.best).toBe(true);
    expect(cell("steady")?.rank).toBe(1);
    expect(cell("steady")?.h2h).toMatchObject({ wins: 2, losses: 0, opponents: 2, unitWins: 3, unitLosses: 0 });
    expect(cell("easy")?.best).toBe(false);
    expect(cell("easy")?.h2h).toMatchObject({ wins: 0, losses: 1 });
    expect(cell("other")?.best).toBe(false);
    expect(m.entries[0].key).toBe("steady");
  });

  it("keeps ranking single-unit rows by value", () => {
    const m = buildMatrix([rowIn("A", "a", "t", 0.7), rowIn("A", "b", "t", 0.8)], "w", "roc_auc_score", { rows: "task", over: "dataset" });
    const cell = (k: string) => m.entries.find((e) => e.key === k)?.cells.get("t");
    expect(cell("b")).toMatchObject({ rank: 1, best: true });
    expect(cell("b")?.h2h).toBeUndefined();
    expect(cell("a")).toMatchObject({ rank: 2, best: false });
  });

  it("gives no star when the models in a row share no unit", () => {
    const m = buildMatrix([rowIn("A", "a", "t", 0.7), rowIn("B", "b", "t", 0.8)], "w", "roc_auc_score", { rows: "task", over: "dataset" });
    expect(m.entries.map((e) => e.cells.get("t")?.best)).toEqual([false, false]);
  });
});

describe("unitBreakdown", () => {
  it("lists a row's units with each model's value and the best per unit", () => {
    const m = buildMatrix(
      [rowIn("A", "a", "t", 0.7), rowIn("B", "a", "t", 0.9), rowIn("A", "b", "t", 0.8), rowIn("C", "b", "t", null)],
      "w",
      "roc_auc_score",
      { rows: "task", over: "dataset" },
    );
    const units = unitBreakdown(m, "t", true);
    expect(units.map((u) => u.unit)).toEqual(["A", "B", "C"]);
    expect(units[0].parts.get("a")?.value).toBe(0.7);
    expect([...units[0].best]).toEqual(["b"]);
    expect([...units[1].best]).toEqual(["a"]);
    expect(units[2].best.size).toBe(0);
    expect(units[2].parts.has("a")).toBe(false);
  });
});

describe("rankModels", () => {
  it("ranks models over every (dataset, task) unit by head-to-head, with coverage and mean", () => {
    const rows = [
      rowIn("E", "easy", "t1", 0.99),
      rowIn("E", "steady", "t1", 0.995),
      rowIn("H", "steady", "t1", 0.7),
      rowIn("H", "steady", "t2", 0.6),
      rowIn("H", "other", "t1", 0.65),
      rowIn("H", "other", "t2", 0.62),
      rowIn("E", "other", "t1", 0.5, "2025-01-01T00:00:00Z"),
      rowIn("E", "other", "t1", 0.98, "2025-12-01T00:00:00Z"),
      rowIn("H", "nan", "t1", null),
    ];
    const r = rankModels(rows, "w", "roc_auc_score");
    // steady beats easy 1-0 and other 2-1; easy beats other 1-0 (on E/t1, the only unit they share).
    expect(r.map((m) => [m.key, m.rank])).toEqual([
      ["steady", 1],
      ["easy", 2],
      ["other", 3],
      ["nan", undefined],
    ]);
    const steady = r[0];
    expect(steady).toMatchObject({ units: 3, datasets: 2, tasks: 2, best: true });
    expect(steady.h2h).toMatchObject({ wins: 2, losses: 0, unitWins: 3, unitLosses: 1 });
    expect(steady.stats?.mean).toBeCloseTo((0.995 + 0.7 + 0.6) / 3, 12);
    // other's newest E/t1 result (0.98) counts, not the older 0.5.
    const other = r.find((m) => m.key === "other");
    expect(other?.h2h?.vs.get("easy")).toEqual({ won: 0, lost: 1, tied: 0 });
    expect(other?.stats?.n).toBe(3);
    expect(r[3]).toMatchObject({ units: 0, best: false });
    expect(r[3].h2h).toBeUndefined();
  });
});

describe("rankModels over a set of tasks", () => {
  const rows = [
    rowIn("E", "easy", "t1", 0.99),
    rowIn("E", "steady", "t1", 0.995),
    rowIn("H", "steady", "t1", 0.7),
    rowIn("H", "steady", "t2", 0.6),
    rowIn("H", "other", "t1", 0.65),
    rowIn("H", "other", "t2", 0.62),
    rowIn("F", "other", "t2", 0.7),
    rowIn("F", "steady", "t2", 0.66),
    // On t1, steady beats other on E, H and F, and easy beats other on E.
    rowIn("E", "other", "t1", 0.9),
    rowIn("F", "steady", "t1", 0.8),
    rowIn("F", "other", "t1", 0.7),
  ];
  it("ranks only on the chosen tasks, across every dataset that has them", () => {
    const r = rankModels(rows, "w", "roc_auc_score", new Set(["t2"]));
    // On t2, other beats steady on H and F; easy has no t2 result.
    expect(r.map((m) => [m.key, m.rank])).toEqual([
      ["other", 1],
      ["steady", 2],
    ]);
    expect(r[0]).toMatchObject({ units: 2, datasets: 2, tasks: 1, best: true });
    expect(r[0].h2h?.winRate).toBe(1);
  });
  it("marks each model's rank over all tasks, so the change can be shown", () => {
    const all = rankModels(rows, "w", "roc_auc_score");
    const sub = withBaseRanks(rankModels(rows, "w", "roc_auc_score", new Set(["t2"])), all);
    expect(all.map((m) => [m.key, m.rank])).toEqual([
      ["steady", 1],
      ["easy", 2],
      ["other", 3],
    ]);
    expect(sub.map((m) => [m.key, m.rank, m.baseRank])).toEqual([
      ["other", 1, 3],
      ["steady", 2, 1],
    ]);
  });
});

describe("newest result on equal timestamps", () => {
  // A resubmission of the same run (to add compute) keeps its timestamp: the later issue must win,
  // even though Object.entries lists the integer-like key "600" before "547/0".
  const sub = (key: string, auc: number) => {
    const [issue, k] = key.split("/");
    return toRow(
      { dataset: "D", task: "t", model: "m", timestamp: "2025-10-17T17:49:30+00:00", version: "0.0.12", result: { w: { roc_auc_score: auc } } },
      { id: `accepted:${key}`, source: "accepted", sourceRef: "test", issue: Number(issue), batchEntry: k === undefined ? undefined : Number(k) },
    );
  };
  const rows = [sub("600", 0.8), sub("547/0", 0.6)];

  it("buildMatrix shows the later submission", () => {
    for (const rs of [rows, [...rows].reverse()]) {
      const cell = buildMatrix(rs, "w", "roc_auc_score").entries[0].cells.get("t");
      expect(cell?.value).toBe(0.8);
      expect(cell?.all.map((r) => r.id)).toEqual(["accepted:600", "accepted:547/0"]);
    }
  });

  it("rankModels counts the later submission", () => {
    expect(rankModels(rows, "w", "roc_auc_score")[0].stats?.mean).toBe(0.8);
    expect(rankModels([...rows].reverse(), "w", "roc_auc_score")[0].stats?.mean).toBe(0.8);
  });
});
