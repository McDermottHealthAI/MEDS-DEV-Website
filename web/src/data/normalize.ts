/**
 * Turning raw JSON from any source into `ResultRow`s. Pure functions only: easy to unit-test and to
 * call from the browser console (`__MEDS_DEV__.normalize`).
 */
import type { EntityKind, MetricTable, Registry, ResultRow, SourceKind } from "./types";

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

  const metrics = parseMetrics(obj.result, problems);
  return {
    ...ctx,
    dataset,
    task,
    model,
    version,
    timestamp,
    metrics,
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
