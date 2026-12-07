import { describe, expect, it } from "vitest";
import { resolveConfig } from "./config";
import { fixtureFetcher } from "./fixtures";
import { buildMatrix, datasetsOf, decodeDatasets, encodeDatasets, entryKey, higherIsBetter } from "./leaderboard";
import { extractJsonBlock, isAskMeds, parseLenientJson, toRow } from "./normalize";
import { loadAll, rowsFromAllResults, rowsFromIssues, rowsFromLocalFiles, withApiCache, withTimeout } from "./sources";
import type { ResultRow } from "./types";

const cfg = resolveConfig("");
const ctx = { id: "t:1", source: "local" as const, sourceRef: "test" };
const blob = (over: Record<string, unknown> = {}) => ({
  dataset: "MIMIC-IV",
  task: "mortality/in_icu/first_24h",
  model: "meds_tab/tiny",
  timestamp: "2025-01-01T00:00:00+00:00",
  version: "0.0.12",
  result: { samples_equally_weighted: { roc_auc_score: 0.8 } },
  ...over,
});

describe("extractJsonBlock", () => {
  it("reads an issue-form body with CRLF line endings", () => {
    const body = '### Result JSON\r\n\r\n```json\r\n{"a": 1}\r\n```\r\n\r\n### Description';
    expect(extractJsonBlock(body)).toEqual({ a: 1 });
  });
  it("explains a missing block", () => {
    expect(() => extractJsonBlock("_No response_")).toThrow(/No ```json``` fenced block/);
  });
  it("explains invalid JSON", () => {
    expect(() => extractJsonBlock("```json\n{oops\n```")).toThrow(/not valid JSON/);
  });
});

describe("parseLenientJson", () => {
  it("reads bare NaN/Infinity as null but leaves strings alone", () => {
    const { data, replaced } = parseLenientJson('{"a": NaN, "b": -Infinity, "c": "NaN Infinity", "d": [Infinity]}');
    expect(data).toEqual({ a: null, b: null, c: "NaN Infinity", d: [null] });
    expect(replaced).toBe(3);
  });
  it("is plain JSON.parse for valid JSON", () => {
    expect(parseLenientJson('{"a": 1}')).toEqual({ data: { a: 1 }, replaced: 0 });
  });
});

describe("toRow", () => {
  it("normalizes a valid result without problems", () => {
    const row = toRow(blob(), ctx);
    expect(row.problems).toEqual([]);
    expect(row.metrics.samples_equally_weighted.roc_auc_score).toBe(0.8);
    expect(row.askMeds).toBe(false);
  });
  it("flags Ask-MEDS results and demo datasets", () => {
    const row = toRow(blob({ dataset: "MIMIC-IV-demo", model: "meds_tab/medsboost", version: "unearth-ai-0.9" }), ctx);
    expect(row.askMeds).toBe(true);
    expect(row.isDemo).toBe(true);
    expect(isAskMeds("unearth-ai-1.0", "anything")).toBe(true);
  });
  it("collects problems instead of throwing", () => {
    const row = toRow({ dataset: 3, timestamp: "2999-01-01T00:00:00Z", result: { w: { auc: "x" } } }, ctx);
    expect(row.problems).toEqual(
      expect.arrayContaining([
        "`dataset` must be a non-empty string",
        "missing `task`",
        "timestamp 2999-01-01T00:00:00Z is in the future",
        'result.w.auc is not a number ("x")',
      ]),
    );
  });
  it("keeps null (NaN-sanitized) metrics and puts flat metrics under 'overall'", () => {
    const row = toRow(blob({ result: { roc_auc_score: null, accuracy: 0.5 } }), ctx);
    expect(row.metrics).toEqual({ overall: { roc_auc_score: null, accuracy: 0.5 } });
  });
});

describe("rowsFromIssues", () => {
  const issue = (number: number, title: string, body: string) => ({ number, title, body, html_url: `u/${number}` });
  it("skips accepted issues, wrong titles, and unreadable bodies, saying why", () => {
    const ok = "```json\n" + JSON.stringify(blob()) + "\n```";
    const { rows, rejected } = rowsFromIssues(
      [
        issue(1, "[Result Submission] a", ok),
        issue(2, "[Result Submission] b", ok),
        issue(3, "My result", ok),
        issue(4, "[Result Submission] d", "no json"),
      ],
      new Set([2]),
    );
    expect(rows.map((r) => r.id)).toEqual(["pending:1"]);
    expect(rejected.map((r) => r.ref.split(" ")[0])).toEqual(["#2", "#3", "#4"]);
  });
  it("gives a batch issue (a JSON list) one row per entry and rejects an empty list", () => {
    const list = (xs: unknown[]) => "```json\n" + JSON.stringify(xs) + "\n```";
    const { rows, rejected } = rowsFromIssues(
      [issue(5, "[Result Submission] grid", list([blob(), blob({ model: "random_predictor" })])), issue(6, "[Result Submission] e", list([]))],
      new Set(),
    );
    expect(rows.map((r) => [r.id, r.issue, r.batchEntry, r.model])).toEqual([
      ["pending:5#0", 5, 0, "meds_tab/tiny"],
      ["pending:5#1", 5, 1, "random_predictor"],
    ]);
    expect(rows.every((r) => r.problems.length === 0)).toBe(true);
    expect(rejected.map((r) => r.ref.split(" ")[0])).toEqual(["#6"]);
  });
});

describe("rowsFromAllResults", () => {
  it("reads single-result keys and batch-entry keys (`<issue>/<k>`)", () => {
    const rows = rowsFromAllResults({ "41": blob(), "42/0": blob(), "42/1": blob(), other: blob() }, cfg);
    expect(rows.map((r) => [r.id, r.issue, r.batchEntry, r.resultPath])).toEqual([
      ["accepted:41", 41, undefined, "_results/41/result.json"],
      ["accepted:42/0", 42, 0, "_results/42/0/result.json"],
      ["accepted:42/1", 42, 1, "_results/42/1/result.json"],
      ["accepted:other", undefined, undefined, "_results/other/result.json"],
    ]);
    expect(rows[1].issueUrl).toBe(rows[2].issueUrl);
    expect(rows[1].issueUrl).toMatch(/\/issues\/42$/);
  });
});

describe("rowsFromLocalFiles", () => {
  it("accepts one result, a list, or an all_results-style map", () => {
    const { rows } = rowsFromLocalFiles([
      { name: "one.json", data: blob() },
      { name: "list.json", data: [blob(), blob()] },
      { name: "map.json", data: { "1": blob(), "2": blob() } },
    ]);
    expect(rows).toHaveLength(5);
    expect(new Set(rows.map((r) => r.id)).size).toBe(5);
  });
});

describe("buildMatrix", () => {
  const row = (model: string, task: string, auc: number | null, source: ResultRow["source"] = "accepted") =>
    toRow(blob({ model, task, result: { w: { roc_auc_score: auc, calibration_error: auc } } }), {
      ...ctx,
      source,
      id: `${source}:${model}:${task}`,
    });

  it("ranks per task with ties, and orders entries by mean rank with missing = last", () => {
    const m = buildMatrix(
      [row("a", "t1", 0.9), row("b", "t1", 0.9), row("c", "t1", 0.7), row("c", "t2", 0.8), row("a", "t2", 0.6)],
      "w",
      "roc_auc_score",
    );
    expect(m.rowKeys).toEqual(["t1", "t2"]);
    const ranks = Object.fromEntries(m.entries.map((e) => [e.key, [...e.cells.values()].map((c) => c.rank)]));
    expect(ranks).toEqual({ a: [1, 2], b: [1], c: [3, 1] });
    // a: (1 + 2) / 2; c: (3 + 1) / 2; b: (1 + 3, missing on t2) / 2. c and b tie; c covers more tasks.
    expect(m.entries.map((e) => [e.key, e.meanRank])).toEqual([
      ["a", 1.5],
      ["c", 2],
      ["b", 2],
    ]);
  });

  it("ranks lower-is-better metrics ascending", () => {
    expect(higherIsBetter("calibration_error")).toBe(false);
    const m = buildMatrix([row("a", "t", 0.1), row("b", "t", 0.2)], "w", "calibration_error");
    expect(m.entries[0].key).toBe("a");
    expect(m.entries[0].cells.get("t")?.scaled).toBe(1);
  });

  const rowIn = (dataset: string, model: string, task: string, auc: number | null, timestamp = "2025-10-17T17:49:30+00:00") =>
    toRow(blob({ dataset, model, task, timestamp, result: { w: { roc_auc_score: auc } } }), {
      ...ctx,
      source: "accepted",
      id: `accepted:${dataset}:${model}:${task}:${timestamp}`,
    });

  it("averages each task over datasets, with SD and CI from two datasets on", () => {
    const m = buildMatrix(
      [
        rowIn("A", "a", "t1", 0.7),
        rowIn("B", "a", "t1", 0.9),
        rowIn("A", "b", "t1", 0.75),
        rowIn("B", "b", "t2", 0.6),
        rowIn("C", "b", "t2", null),
      ],
      "w",
      "roc_auc_score",
      { rows: "task", over: "dataset" },
    );
    expect(m.rowKind).toBe("task");
    expect(m.rowKeys).toEqual(["t1", "t2"]);
    const a = m.entries.find((e) => e.key === "a")?.cells.get("t1");
    expect(a?.value).toBeCloseTo(0.8, 12);
    expect(a?.stats?.n).toBe(2);
    expect(a?.stats?.sd).toBeCloseTo(Math.SQRT2 * 0.1, 12);
    expect(a?.parts.map((p) => [p.unit, p.value])).toEqual([
      ["A", 0.7],
      ["B", 0.9],
    ]);
    // Ranked head to head, not by mean: on A, the dataset both have, b (0.75) beats a (0.7).
    expect(a?.rank).toBe(2);
    expect(m.entries.find((e) => e.key === "b")?.cells.get("t1")?.best).toBe(true);
    // A null value (C) is listed but not averaged.
    const b2 = m.entries.find((e) => e.key === "b")?.cells.get("t2");
    expect(b2?.value).toBe(0.6);
    expect(b2?.stats).toEqual({ n: 1, mean: 0.6 });
    expect(b2?.parts.map((p) => p.unit)).toEqual(["B", "C"]);
  });

  it("with matched units, averages each row only over the datasets every model in it has", () => {
    const rows = [
      rowIn("A", "a", "t", 0.9),
      rowIn("B", "a", "t", 0.7),
      rowIn("C", "a", "t", 0.5),
      rowIn("A", "b", "t", 0.8),
      rowIn("B", "b", "t", 0.6),
      rowIn("C", "b", "t", null),
      rowIn("A", "c", "u", 0.6),
      rowIn("B", "d", "u", 0.7),
    ];
    const m = buildMatrix(rows, "w", "roc_auc_score", { rows: "task", over: "dataset", matched: true });
    const cell = (k: string, t: string) => m.entries.find((e) => e.key === k)?.cells.get(t);
    // t: a has A, B, C; b has A, B (C is null), so both average over A and B only.
    expect(cell("a", "t")?.value).toBeCloseTo(0.8, 12);
    expect(cell("a", "t")?.stats?.n).toBe(2);
    expect(cell("a", "t")?.parts.map((p) => p.unit)).toEqual(["A", "B"]);
    expect(cell("b", "t")?.value).toBeCloseTo(0.7, 12);
    expect(cell("a", "t")?.rank).toBe(1);
    // u: c and d share no dataset: both cells stay, without a value, and are marked.
    expect(cell("c", "u")?.value).toBeNull();
    expect(cell("c", "u")?.unmatched).toBe(true);
    expect(cell("c", "u")?.rank).toBeUndefined();
    // Without matching, every dataset with a value counts.
    expect(buildMatrix(rows, "w", "roc_auc_score", { rows: "task", over: "dataset" }).entries.find((e) => e.key === "a")?.cells.get("t")?.stats?.n).toBe(3);
  });

  it("uses the newest result per dataset before averaging", () => {
    const m = buildMatrix(
      [rowIn("A", "a", "t", 0.5, "2025-01-01T00:00:00Z"), rowIn("A", "a", "t", 0.7, "2025-06-01T00:00:00Z"), rowIn("B", "a", "t", 0.9)],
      "w",
      "roc_auc_score",
      { rows: "task", over: "dataset" },
    );
    const c = m.entries[0].cells.get("t");
    expect(c?.value).toBeCloseTo(0.8, 12);
    expect(c?.parts.find((p) => p.unit === "A")?.all).toHaveLength(2);
  });

  it("pools all tasks of each dataset into one row per dataset", () => {
    const m = buildMatrix(
      [rowIn("A", "a", "t1", 0.6), rowIn("A", "a", "t2", 0.8), rowIn("B", "a", "t1", 0.9), rowIn("A", "b", "t1", 0.65), rowIn("aa", "b", "t1", 0.5)],
      "w",
      "roc_auc_score",
      { rows: "dataset", over: "task" },
    );
    expect(m.rowKind).toBe("dataset");
    // Alphabetical regardless of case, like the dataset chips.
    expect(m.rowKeys).toEqual(["A", "aa", "B"]);
    const a = m.entries.find((e) => e.key === "a");
    expect(a?.cells.get("A")?.value).toBeCloseTo(0.7, 12);
    expect(a?.cells.get("A")?.stats?.n).toBe(2);
    expect(a?.cells.get("B")?.value).toBe(0.9);
    // The entry's summary is over its rows (datasets): mean of 0.7 and 0.9.
    expect(a?.summary?.mean).toBeCloseTo(0.8, 12);
    expect(a?.summary?.n).toBe(2);
    expect(a?.tasksCovered).toBe(2);
  });

  it("summarizes an entry over its tasks in the one-dataset view", () => {
    const m = buildMatrix([row("a", "t1", 0.7), row("a", "t2", 0.9)], "w", "roc_auc_score");
    expect(m.entries[0].summary?.mean).toBeCloseTo(0.8, 12);
    expect(m.entries[0].summary?.sd).toBeCloseTo(Math.SQRT2 * 0.1, 12);
    expect(m.entries[0].meanValue).toBeCloseTo(0.8, 12);
  });

  it("also scales values on one scale for the whole table, worst to best", () => {
    const m = buildMatrix([row("a", "t1", 0.9), row("b", "t1", 0.7), row("a", "t2", 0.6)], "w", "roc_auc_score");
    expect(m.range).toEqual([0.6, 0.9]);
    const v = (k: string, t: string) => m.entries.find((e) => e.key === k)?.cells.get(t)?.valueScaled;
    expect(v("a", "t1")).toBe(1);
    expect(v("b", "t1")).toBeCloseTo(1 / 3, 12);
    // Alone in its row, t2 is best within the row but worst on the table's scale.
    expect(m.entries.find((e) => e.key === "a")?.cells.get("t2")?.scaled).toBe(1);
    expect(v("a", "t2")).toBe(0);
    // Lower is better: the smallest value is the best end of the scale.
    const e = buildMatrix([row("a", "t", 0.1), row("b", "t", 0.3)], "w", "calibration_error");
    expect(e.entries.map((x) => x.cells.get("t")?.valueScaled)).toEqual([1, 0]);
  });

  it("keeps pending and local results on their own rows and leaves null values unranked", () => {
    expect(entryKey({ model: "m", source: "pending" })).toBe("m [pending]");
    const m = buildMatrix([row("a", "t", 0.9), row("a", "t", 0.95, "pending"), row("b", "t", null)], "w", "roc_auc_score");
    expect(m.entries.map((e) => [e.key, e.cells.get("t")?.rank])).toEqual([
      ["a [pending]", 1],
      ["a", 2],
      ["b", undefined],
    ]);
  });
});

describe("loadAll with fixtures", () => {
  it("combines all sources, flags unregistered names, and reports per-source status", async () => {
    const res = await loadAll(cfg, { fetcher: fixtureFetcher(cfg), dropped: [], devServer: true });
    const bySource = (s: string) => res.rows.filter((r) => r.source === s).length;
    expect([bySource("accepted"), bySource("pending"), bySource("local")]).toEqual([10, 3, 1]);
    expect(res.statuses.every((s) => s.state === "ok")).toBe(true);
    // The fixture, like the live file, has bare NaN values: they are repaired and reported.
    expect(res.statuses[0].warnings?.[0]).toMatch(/NaN\/Infinity value\(s\) .* read as null/);
    expect(res.rejected.map((r) => r.ref.split(" ")[0])).toEqual(["#9004"]);

    const askMeds = res.rows.filter((r) => r.askMeds);
    expect(askMeds).toHaveLength(4);
    expect(askMeds.every((r) => r.unregistered.includes("model"))).toBe(true);
    // As on the live site: accepted results for a task MEDS-DEV has since removed are flagged, not hidden.
    const flagged = res.rows.filter((r) => r.source === "accepted" && r.unregistered.length);
    expect(new Set(flagged.map((r) => `${r.task} ${r.unregistered}`))).toEqual(
      new Set(["readmission/general_hospital/30d task"]),
    );
    expect(datasetsOf(res.rows)).toEqual(["MIMIC-IV", "MIMIC-IV-demo"]);
  });

  it("survives a failing source", async () => {
    const fx = fixtureFetcher(cfg);
    const fetcher = (url: string) => (url === cfg.pendingUrl ? Promise.reject(new Error("HTTP 403")) : fx(url));
    const res = await loadAll(cfg, { fetcher, dropped: [], devServer: false });
    const pending = res.statuses.find((s) => s.key === "pending");
    expect(pending?.state).toBe("error");
    expect(pending?.error).toBe("HTTP 403");
    expect(res.rows.length).toBe(10);
  });
});

describe("resolveConfig", () => {
  it("lets the query string override sources", () => {
    const c = resolveConfig("?ref=dev&pending=0&debug=1&data=fixtures");
    expect(c.resultsUrl).toBe("https://raw.githubusercontent.com/Medical-Event-Data-Standard/MEDS-DEV/dev/results/all_results.json");
    expect([c.pending, c.debug, c.fixtures]).toEqual([false, true, true]);
  });
});

describe("withApiCache", () => {
  const API = "https://api.github.com/repos/x/y/issues";
  const memory = () => {
    const m = new Map<string, string>();
    return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) };
  };

  it("reuses a GitHub API response within the TTL, shares concurrent requests, and refetches when forced", async () => {
    let calls = 0;
    const base = async () => ({ n: ++calls });
    const store = memory();
    let t = 0;
    const notes: [string, string | undefined][] = [];
    const cached = withApiCache(base, store, { now: () => t });

    expect(await Promise.all([cached(API), cached(API)])).toEqual([{ n: 1 }, { n: 1 }]);
    t = 60_000;
    expect(await cached(API, (m, l) => notes.push([m, l]))).toEqual({ n: 1 });
    expect(notes[0]).toEqual([expect.stringMatching(/^cached response from 60 s ago/), "info"]);
    t = 6 * 60_000;
    expect(await cached(API)).toEqual({ n: 2 });
    expect(await withApiCache(base, store, { now: () => t, force: true })(API)).toEqual({ n: 3 });
    expect(calls).toBe(3);
  });

  it("never caches other URLs", async () => {
    let calls = 0;
    const cached = withApiCache(async () => ++calls, memory());
    await cached("https://raw.githubusercontent.com/a");
    await cached("https://raw.githubusercontent.com/a");
    expect(calls).toBe(2);
  });
});

describe("timeouts and progress", () => {
  it("fails a source that never answers, keeps the others, and reports progress as sources finish", async () => {
    const fx = fixtureFetcher(cfg);
    const hang = new Promise<never>(() => {});
    const fetcher = (url: string) => (url === cfg.pendingUrl ? hang : fx(url));
    const snapshots: string[] = [];
    const res = await loadAll(cfg, {
      fetcher,
      dropped: [],
      devServer: true,
      timeoutMs: 50,
      onProgress: (st) => snapshots.push(st.map((s) => `${s.key}:${s.state}`).join(" ")),
    });
    const pending = res.statuses.find((s) => s.key === "pending");
    expect(pending?.state).toBe("error");
    expect(pending?.error).toMatch(/timed out/);
    expect(res.rows.filter((r) => r.source === "accepted")).toHaveLength(10);
    expect(snapshots[0]).toBe("accepted:loading pending:loading local:loading entities:loading");
    expect(snapshots.at(-1)).toBe("accepted:ok pending:error local:ok entities:ok");
  });

  it("withTimeout passes a settled promise through", async () => {
    await expect(withTimeout(Promise.resolve(1), 50)).resolves.toBe(1);
    await expect(withTimeout(Promise.reject(new Error("x")), 50)).rejects.toThrow("x");
  });
});

describe("dataset selection in the URL", () => {
  const full = ["A", "B", "C"];
  it("reads an absent parameter as every dataset, '-' as none, and drops unknown names", () => {
    expect(decodeDatasets("", full)).toEqual(full);
    expect(decodeDatasets("-", full)).toEqual([]);
    expect(decodeDatasets("C,X,A", full)).toEqual(["A", "C"]);
  });
  it("writes every dataset as absent and none as '-', in the datasets' order", () => {
    expect(encodeDatasets(["B", "A", "C"], full)).toBe("");
    expect(encodeDatasets([], full)).toBe("-");
    expect(encodeDatasets(["C", "A"], full)).toBe("A,C");
  });
});
