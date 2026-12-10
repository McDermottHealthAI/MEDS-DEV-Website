/**
 * Shared types for the leaderboard's data layer.
 *
 * A MEDS-DEV result blob (see `MEDS_DEV.results.Result` in the MEDS-DEV repo) looks like:
 *
 *   {
 *     "dataset": "MIMIC-IV",
 *     "task": "mortality/in_icu/first_24h",
 *     "model": "meds_tab/tiny",
 *     "timestamp": "2025-10-17T17:49:30+00:00",
 *     "version": "0.0.12",
 *     "result": {
 *       "samples_equally_weighted": {"roc_auc_score": 0.81, ...},
 *       "subjects_equally_weighted": {"roc_auc_score": 0.80, ...}
 *     }
 *   }
 *
 * Every source (accepted results, pending GitHub issues, local files) is normalized into a `ResultRow`.
 */

/** Where a result row came from. */
export type SourceKind = "accepted" | "pending" | "local";

/** `result[weighting][metric]`; NaN/Inf are stored as `null` by MEDS-DEV. */
export type MetricTable = Record<string, Record<string, number | null>>;

export type EntityKind = "dataset" | "task" | "model";

/**
 * One job of a result's `compute` block, as the job scheduler accounted it (MEDS-DEV's
 * `src/MEDS_DEV/results/compute.py`). Every field is optional: a runner records what it knows.
 */
export interface ComputeJob {
  wallSeconds?: number;
  /** Peak resident memory (SLURM's MaxRSS). */
  peakMemoryBytes?: number;
  cpuSeconds?: number;
  cpus?: number;
  gpus?: number;
  /** E.g. `a100`, when the cluster names its GPU types. */
  gpuType?: string;
  /** Where the numbers come from: `"scheduler"`. */
  source?: string;
}

/**
 * What a result cost to compute. `run`: the job that made the task's labels and ran every per-task model
 * step. `shared`: a dataset-level job (e.g. pretraining) run once per (model, dataset) and reused by all
 * that model's tasks there, so the same numbers repeat across those results.
 */
export interface Compute {
  run?: ComputeJob;
  shared?: ComputeJob;
}

/** How a run ended when it did not simply succeed (MEDS-DEV's `src/MEDS_DEV/results/status.py`). */
export interface ResultStatus {
  /** The model does not support this task or dataset; not run, no metrics. */
  unsupported?: boolean;
  /** The run broke (bug, crash, out of time or memory); no metrics. */
  failed?: boolean;
  /** Whether training converged; `false` with metrics is a result to read with care. */
  converged?: boolean;
}

export interface ResultRow {
  /** Stable, unique id, e.g. `accepted:199`, `pending:301`, `local:my_run.json#0`. */
  id: string;
  source: SourceKind;
  /** GitHub issue number (accepted and pending results). */
  issue?: number;
  issueUrl?: string;
  /** Position in a batch submission (an issue whose JSON block is a list of results), from 0. */
  batchEntry?: number;
  /** Path of the stored file on MEDS-DEV's `_results` branch (accepted results only). */
  resultPath?: string;
  /** GitHub login of the issue's author (pending results only). */
  submitter?: string;
  /** URL or file name the row was loaded from: open it to see the original data. */
  sourceRef: string;

  dataset: string;
  task: string;
  model: string;
  timestamp: string;
  version: string;
  metrics: MetricTable;
  /** Scheduler-accounted cost of the run, when the result carries a `compute` block. */
  compute?: Compute;
  /** How the run ended, when the result carries a `status` block. */
  status?: ResultStatus;

  /** Submitted by Ask-MEDS (version `unearth-ai-*` or model `meds_tab/medsboost`). */
  askMeds: boolean;
  /** Result on a demo dataset (e.g. `MIMIC-IV-demo`); never ranked against the full dataset. */
  isDemo: boolean;
  /** Names that MEDS-DEV does not register (only known once entities have loaded). */
  unregistered: EntityKind[];
  /** Human-readable validation problems; a row with problems is still shown, flagged. */
  problems: string[];

  /** The original JSON, untouched, for the debug drawer. */
  raw: unknown;
}

/** A pending issue whose JSON could not be read: shown only in the debug panel. */
export interface RejectedItem {
  source: SourceKind;
  ref: string;
  url?: string;
  reason: string;
}

export type LoadState = "idle" | "loading" | "ok" | "error" | "skipped";

/** What happened when one source was loaded; rendered in the status bar and debug panel. */
export interface SourceStatus {
  key: "accepted" | "pending" | "local" | "entities";
  label: string;
  url: string;
  state: LoadState;
  count?: number;
  ms?: number;
  error?: string;
  /** Neutral information, e.g. how many files were read. */
  note?: string;
  /** Neutral facts from loading, e.g. "served from cache". */
  info?: string[];
  /** Loaded, but something was off (e.g. repaired NaN values); shown with a warning marker. */
  warnings?: string[];
}

/** Names MEDS-DEV registers, from `_web/entities/{datasets,tasks,models}.json`. */
export interface Registry {
  loaded: boolean;
  datasets: Set<string>;
  tasks: Set<string>;
  models: Set<string>;
  /** The entity manifests as published (for references, links and descriptions). */
  raw?: { datasets: unknown; tasks: unknown; models: unknown };
}

export const EMPTY_REGISTRY: Registry = {
  loaded: false,
  datasets: new Set(),
  tasks: new Set(),
  models: new Set(),
};
