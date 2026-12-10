/**
 * Turning raw JSON from any source into `ResultRow`s. Pure functions only: easy to unit-test and to
 * call from the browser console (`__MEDS_DEV__.normalize`).
 */
import type { Compute, ComputeJob, EntityKind, MetricTable, Registry, ResultRow, ResultStatus, SourceKind } from "./types";

/** Ask-MEDS (package `unearth-ai`) stamps its results with this version prefix and model name. */
export const ASK_MEDS_VERSION_PREFIX = "unearth-ai";
export const ASK_MEDS_MODELS = new Set(["meds_tab/medsboost"]);

/** Same pattern MEDS-DEV's `process_submission.py` uses to pull the result out of an issue body. */
const JSON_BLOCK_RE = /```json\s*\n([\s\S]*?)\n```/;

/**
 * The first fenced ```json block of a GitHub issue body, parsed.
 * Throws with a readable message if there is none or it is not valid JSON.
 */
export function extractJsonBlock(body: string): unknown {
  const match = JSON_BLOCK_RE.exec(body.replace(/\r\n/g, "\n"));
  if (!match) throw new Error("No ```json``` fenced block in the issue body (attached file only?)");
  try {
    return JSON.parse(match[1]);
  } catch (e) {
    throw new Error(`The issue's \`\`\`json\`\`\` block is not valid JSON: ${(e as Error).message}`);
  }
}

export function isAskMeds(version: string, model: string): boolean {
  return version.startsWith(ASK_MEDS_VERSION_PREFIX) || ASK_MEDS_MODELS.has(model);
}

export function isDemoDataset(dataset: string): boolean {
  return /-demo$/i.test(dataset);
}

/**
 * `JSON.parse`, but bare `NaN` / `Infinity` / `-Infinity` tokens (which Python's `json.dumps` writes
 * and browsers reject) become `null`, as MEDS-DEV's own `_sanitize_nan_inf` does. Returns how many
 * tokens were replaced so the caller can report it. Text inside strings is left alone.
 */
export function parseLenientJson(text: string): { data: unknown; replaced: number } {
  try {
    return { data: JSON.parse(text), replaced: 0 };
  } catch {
    let replaced = 0;
    const fixed = text.replace(/"(?:[^"\\]|\\.)*"|-?\bInfinity\b|\bNaN\b/g, (m) => {
      if (m.startsWith('"')) return m;
      replaced++;
      return "null";
    });
    return { data: JSON.parse(fixed), replaced };
  }
}

function isRecord(x: unknown): x is Record<string, unknown> {
  return typeof x === "object" && x !== null && !Array.isArray(x);
}

/**
 * `result` as `{weighting: {metric: number|null}}`. A flat `{metric: number}` result (allowed by
 * MEDS-DEV's schema) is put under the weighting `"overall"`. Non-numeric values are reported.
 */
export function parseMetrics(result: unknown, problems: string[]): MetricTable {
  const table: MetricTable = {};
  if (!isRecord(result)) {
    problems.push("`result` is not an object");
    return table;
  }
  for (const [key, value] of Object.entries(result)) {
    if (isRecord(value)) {
      const metrics: Record<string, number | null> = {};
      for (const [metric, v] of Object.entries(value)) {
        if (typeof v === "number" && Number.isFinite(v)) metrics[metric] = v;
        else if (v === null) metrics[metric] = null;
        else problems.push(`result.${key}.${metric} is not a number (${JSON.stringify(v)})`);
      }
      table[key] = metrics;
    } else if (typeof value === "number" || value === null) {
      (table.overall ??= {})[key] = typeof value === "number" && Number.isFinite(value) ? value : null;
    } else {
      problems.push(`result.${key} is neither a metric nor a group of metrics`);
    }
  }
  if (Object.keys(table).length === 0) problems.push("`result` holds no metrics");
  return table;
}

const COMPUTE_JOBS = ["run", "shared"] as const;
const JOB_NUMBERS: [raw: string, key: Exclude<keyof ComputeJob, "gpuType" | "source">][] = [
  ["wall_seconds", "wallSeconds"],
  ["peak_memory_bytes", "peakMemoryBytes"],
  ["cpu_seconds", "cpuSeconds"],
  ["cpus", "cpus"],
  ["gpus", "gpus"],
];

/**
 * A result's optional `compute` block (`{jobs: {run, shared}}`, see `Compute`), in camelCase. Tolerant:
 * a missing block, or one without any job, gives `undefined`; malformed fields are dropped and reported,
 * and the rest is kept.
 */
export function parseCompute(compute: unknown, problems: string[]): Compute | undefined {
  if (compute === undefined || compute === null) return undefined;
  if (!isRecord(compute)) {
    problems.push("`compute` is not an object");
    return undefined;
  }
  const jobs = isRecord(compute.jobs) ? compute.jobs : {};
  const out: Compute = {};
  for (const [name, record] of Object.entries(jobs)) {
    if (!(COMPUTE_JOBS as readonly string[]).includes(name)) {
      problems.push(`compute.jobs.${name}: unknown job (known: ${COMPUTE_JOBS.join(", ")})`);
      continue;
    }
    if (!isRecord(record)) {
      problems.push(`compute.jobs.${name} is not an object`);
      continue;
    }
    const job: ComputeJob = {};
    for (const [raw, key] of JOB_NUMBERS) {
      const v = record[raw];
      if (v === undefined || v === null) continue;
      if (typeof v === "number" && Number.isFinite(v) && v >= 0) job[key] = v;
      else problems.push(`compute.jobs.${name}.${raw} must be a non-negative number`);
    }
    for (const [raw, key] of [["gpu_type", "gpuType"], ["source", "source"]] as const) {
      const v = record[raw];
      if (v === undefined || v === null) continue;
      if (typeof v === "string") job[key] = v;
      else problems.push(`compute.jobs.${name}.${raw} must be a string`);
    }
    if (Object.keys(job).length) out[name as (typeof COMPUTE_JOBS)[number]] = job;
  }
  return out.run || out.shared ? out : undefined;
}

/** A result's optional `status` block (see `ResultStatus`); non-boolean values are dropped and reported. */
export function parseStatus(status: unknown, problems: string[]): ResultStatus | undefined {
  if (status === undefined || status === null) return undefined;
  if (!isRecord(status)) {
    problems.push("`status` is not an object");
    return undefined;
  }
  const out: ResultStatus = {};
  for (const key of ["unsupported", "failed", "converged"] as const) {
    const v = status[key];
    if (v === undefined) continue;
    if (typeof v === "boolean") out[key] = v;
    else problems.push(`status.${key} must be true or false`);
  }
  return Object.keys(out).length ? out : undefined;
}

export interface RowContext {
  id: string;
  source: SourceKind;
  sourceRef: string;
  issue?: number;
  issueUrl?: string;
  batchEntry?: number;
  resultPath?: string;
  now?: Date;
}

/**
 * One raw result blob as a `ResultRow`. Mirrors the checks of MEDS-DEV's `Result.__post_init__`
 * (string fields, past timestamp, object result) but never throws: problems are collected instead,
 * so a malformed local file still shows up, flagged, rather than disappearing.
 */
export function toRow(raw: unknown, ctx: RowContext): ResultRow {
  const problems: string[] = [];
  const obj = isRecord(raw) ? raw : {};
  if (!isRecord(raw)) problems.push("Result is not a JSON object");

  const str = (key: string): string => {
    const v = obj[key];
    if (typeof v === "string" && v.length > 0) return v;
    problems.push(v === undefined ? `missing \`${key}\`` : `\`${key}\` must be a non-empty string`);
    return typeof v === "string" ? v : "(missing)";
  };
  const dataset = str("dataset");
  const task = str("task");
  const model = str("model");
  const version = str("version");
  const timestamp = str("timestamp");

  const t = Date.parse(timestamp);
  if (Number.isNaN(t)) problems.push(`timestamp "${timestamp}" is not a date`);
  else if (t > (ctx.now ?? new Date()).getTime()) problems.push(`timestamp ${timestamp} is in the future`);

  const status = parseStatus(obj.status, problems);
  const metricProblems: string[] = [];
  const metrics = parseMetrics(obj.result, metricProblems);
  // A failed or unsupported run has no metrics by design (MEDS-DEV's `validate_status`).
  const noMetricsExpected = status?.failed || status?.unsupported;
  problems.push(...metricProblems.filter((p) => !(noMetricsExpected && p === "`result` holds no metrics")));
  const compute = parseCompute(obj.compute, problems);
  return {
    ...ctx,
    dataset,
    task,
    model,
    version,
    timestamp,
    metrics,
    ...(compute && { compute }),
    ...(status && { status }),
    askMeds: isAskMeds(version, model),
    isDemo: isDemoDataset(dataset),
    unregistered: [],
    problems,
    raw,
  };
}

/** Which of a row's names MEDS-DEV does not register. Empty until the registry has loaded. */
export function unregisteredNames(row: Pick<ResultRow, "dataset" | "task" | "model">, reg: Registry): EntityKind[] {
  if (!reg.loaded) return [];
  const out: EntityKind[] = [];
  if (!reg.datasets.has(row.dataset)) out.push("dataset");
  if (!reg.tasks.has(row.task)) out.push("task");
  if (!reg.models.has(row.model)) out.push("model");
  return out;
}

/**
 * The result blobs in a local JSON file, which may hold one result, a list of results, or an
 * `all_results.json`-style object keyed by issue number.
 */
export function blobsInFile(data: unknown): unknown[] {
  if (Array.isArray(data)) return data;
  if (isRecord(data) && "dataset" in data) return [data];
  if (isRecord(data)) return Object.values(data);
  return [data];
}
