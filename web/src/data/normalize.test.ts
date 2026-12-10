import { describe, expect, it } from "vitest";
import { parseCompute, parseStatus, toRow } from "./normalize";

const ctx = { id: "accepted:1", source: "accepted" as const, sourceRef: "test" };
const blob = (extra: Record<string, unknown> = {}) => ({
  dataset: "MIMIC-IV",
  task: "mortality/in_icu/first_24h",
  model: "m",
  timestamp: "2025-10-17T17:49:30+00:00",
  version: "0.0.12",
  result: { w: { roc_auc_score: 0.8 } },
  ...extra,
});
// Synthetic numbers, in the shape of MEDS-DEV's `compute` block (src/MEDS_DEV/results/compute.py).
const RUN = { wall_seconds: 5400, peak_memory_bytes: 31744000000, cpu_seconds: 30000, cpus: 8, gpus: 1, gpu_type: "a100", source: "scheduler" };
const SHARED = { wall_seconds: 86000, source: "scheduler" };

describe("parseCompute", () => {
  it("reads both jobs, in camelCase", () => {
    const problems: string[] = [];
    expect(parseCompute({ jobs: { run: RUN, shared: SHARED } }, problems)).toEqual({
      run: { wallSeconds: 5400, peakMemoryBytes: 31744000000, cpuSeconds: 30000, cpus: 8, gpus: 1, gpuType: "a100", source: "scheduler" },
      shared: { wallSeconds: 86000, source: "scheduler" },
    });
    expect(problems).toEqual([]);
  });

  it("is undefined without a block, or with no job in it", () => {
    const problems: string[] = [];
    expect(parseCompute(undefined, problems)).toBeUndefined();
    expect(parseCompute(null, problems)).toBeUndefined();
    expect(parseCompute({ jobs: {} }, problems)).toBeUndefined();
    expect(parseCompute({}, problems)).toBeUndefined();
    expect(problems).toEqual([]);
  });

  it("keeps what it can of a partial or malformed block and reports the rest", () => {
    const problems: string[] = [];
    const c = parseCompute(
      { jobs: { run: { wall_seconds: 60, peak_memory_bytes: -1, gpus: "1", gpu_type: 7, source: "scheduler" }, pretrain: { wall_seconds: 1 } } },
      problems,
    );
    expect(c).toEqual({ run: { wallSeconds: 60, source: "scheduler" } });
    expect(problems).toEqual([
      "compute.jobs.run.peak_memory_bytes must be a non-negative number",
      "compute.jobs.run.gpus must be a non-negative number",
      "compute.jobs.run.gpu_type must be a string",
      "compute.jobs.pretrain: unknown job (known: run, shared)",
    ]);
    expect(parseCompute("lots", problems)).toBeUndefined();
    expect(problems.at(-1)).toBe("`compute` is not an object");
  });
});

describe("parseStatus", () => {
  it("reads the booleans and reports anything else", () => {
    const problems: string[] = [];
    expect(parseStatus({ converged: false }, problems)).toEqual({ converged: false });
    expect(parseStatus(undefined, problems)).toBeUndefined();
    expect(parseStatus({ failed: "yes", unsupported: true }, problems)).toEqual({ unsupported: true });
    expect(problems).toEqual(["status.failed must be true or false"]);
  });
});

describe("toRow with compute and status", () => {
  it("puts both on the row", () => {
    const row = toRow(blob({ compute: { jobs: { run: RUN } }, status: { converged: true } }), ctx);
    expect(row.compute?.run?.wallSeconds).toBe(5400);
    expect(row.compute?.shared).toBeUndefined();
    expect(row.status).toEqual({ converged: true });
    expect(row.problems).toEqual([]);
  });

  it("leaves both out of an ordinary result", () => {
    const row = toRow(blob(), ctx);
    expect(row.compute).toBeUndefined();
    expect(row.status).toBeUndefined();
  });

  it("does not flag a failed or unsupported result for having no metrics", () => {
    expect(toRow(blob({ result: {}, status: { failed: true } }), ctx).problems).toEqual([]);
    expect(toRow(blob({ result: {}, status: { unsupported: true } }), ctx).problems).toEqual([]);
    expect(toRow(blob({ result: {} }), ctx).problems).toEqual(["`result` holds no metrics"]);
  });
});
