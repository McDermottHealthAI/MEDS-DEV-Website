/**
 * What the MEDS website's Datasets page works out from the stats files to compare the datasets: their order, the
 * demos' full datasets, the tail of codes, the health check, the ETL that wrote each dataset and the vocabulary
 * columns. These mirror functions of the MEDS website's `src/lib/etlSummaryStats/charts.ts` (named below), which
 * also builds its Plotly figures and so can't be shared as it is; they move to the shared package that the README
 * proposes, and this file goes then.
 */
import type { EtlStats, EtlStatsEntry, VocabularyCell } from "./summaryStats/types";

const count = new Intl.NumberFormat("en-US", { maximumFractionDigits: 1 });
const plural = (n: number, one: string, many: string) => `${count.format(n)} ${n === 1 ? one : many}`;

/** A share rounded down to one decimal, so that a share short of a threshold never reads as reaching it (charts.ts: `formatPercentNonZero`). */
export function formatShareDown(v: number): string {
  if (v >= 1) return "100%";
  if (v > 0 && v < 0.001) return "<0.1%";
  return `${(Math.floor(v * 1000) / 10).toFixed(1)}%`;
}

/** The full dataset each demo is a sample of, by label: the full dataset whose stats file is in the same ETL repository (charts.ts: `demoParents`). */
export function demoParents(entries: EtlStatsEntry[]): Map<string, string> {
  const parents = new Map<string, string>();
  for (const demo of entries) {
    if (demo.variant !== "demo" || demo.host === "site") continue;
    const full = entries.find((e) => e.variant === "full" && e.host !== "site" && e.githubRepo === demo.githubRepo);
    if (full) parents.set(demo.label, full.label);
  }
  return parents;
}

/**
 * The full datasets by number of subjects, largest first; with `demos`, each demo dataset right after its full
 * dataset (charts.ts: `orderDatasets`).
 */
export function orderEntries(entries: EtlStatsEntry[], { demos = false }: { demos?: boolean } = {}): EtlStatsEntry[] {
  const sorted = [...entries].sort((a, b) => (b.stats?.counts.subjects ?? -1) - (a.stats?.counts.subjects ?? -1) || a.label.localeCompare(b.label));
  if (!demos) return sorted.filter((e) => e.variant === "full");
  const parents = demoParents(sorted);
  const present = new Set(sorted.map((e) => e.label));
  const nested = (e: EtlStatsEntry) => present.has(parents.get(e.label) ?? "");
  return sorted.flatMap((e) => (nested(e) ? [] : [e, ...sorted.filter((d) => nested(d) && parents.get(d.label) === e.label)]));
}

/** The dataset name and version the file states, or that the MEDS website's configuration sets instead (charts.ts: `datasetName`). */
export function datasetTitle(entry: EtlStatsEntry): { text: string; overridden: boolean } {
  const file = entry.dataset ?? { name: null, version: null };
  const o = entry.datasetOverride ?? {};
  const name = o.name !== undefined ? o.name : file.name;
  const version = o.version !== undefined ? o.version : file.version;
  return { text: [name, version].filter(Boolean).join(" ") || "–", overridden: Object.keys(o).length > 0 };
}

/**
 * The ETL that wrote a dataset, with its version. An ETL built with MEDS-Extract records the framework that ran it
 * (`MEDS_transforms`) as its ETL and stamps its own version after the colon of the dataset version (`3.1:0.5.0`);
 * for those, its repository and that version, with the framework in brackets (charts.ts: `etlDescription`).
 */
export function etlDescription(entry: EtlStatsEntry): string {
  const d = entry.dataset;
  const framework = [d?.etlName, d?.etlVersion].filter(Boolean).join(" ");
  const parts = d?.etlName === "MEDS_transforms" && d.version ? d.version.split(":") : [];
  const version = entry.host === "etl" && parts.length === 2 && /^\d+(\.\d+)*\S*$/.test(parts[1]) ? parts[1] : null;
  return version === null ? framework : `${entry.githubRepo.split("/")[1]} ${version} (${framework})`;
}

// ---- The tail of codes ------------------------------------------------------------------------------------------

export interface CodeTailPoint {
  /** The number of most frequent codes, N. */
  codes: number;
  /** The share of events whose code is not among the N most frequent. */
  remaining: number;
}

/**
 * A dataset's code-tail curve: the share of events left outside its N most frequent codes, from the shares its 10,
 * 100 and 1,000 most frequent codes cover and from how many codes cover 50%, 90% and 99% of events. Points beyond
 * its number of codes, and those that leave nothing outside (no place on a log axis), are dropped (charts.ts:
 * `codeTailPoints`).
 */
export function codeTailPoints(c: NonNullable<EtlStats["concentration"]>, uniqueCodes: number | null): CodeTailPoint[] {
  const complement = (share: number) => Number((1 - share).toPrecision(12));
  const candidates: [number | null, number | null][] = [
    [10, c.top10 === null ? null : complement(c.top10)],
    [100, c.top100 === null ? null : complement(c.top100)],
    [1000, c.top1000 === null ? null : complement(c.top1000)],
    [c.codesFor50, 0.5],
    [c.codesFor90, complement(0.9)],
    [c.codesFor99, complement(0.99)],
  ];
  return candidates
    .filter((p): p is [number, number] => p[0] !== null && p[1] !== null && p[0] > 0 && p[1] > 0 && (uniqueCodes === null || p[0] <= uniqueCodes))
    .map(([codes, remaining]) => ({ codes, remaining }))
    .sort((a, b) => a.codes - b.codes || b.remaining - a.remaining);
}

// ---- Health check ----------------------------------------------------------------------------------------------

/** `pass` and `warn` are checks; `info` a fact without a verdict; `unknown` a check the file can't answer. */
export type CheckStatus = "pass" | "warn" | "info" | "unknown";
export interface CheckCell {
  status: CheckStatus;
  text: string;
}
export type HealthCheckKey = "ids" | "missingCodes" | "numeric" | "descriptions" | "unusedCodes" | "versions";

/** Codes.parquet passes the description check when at least this share of its codes has a description. */
export const DESCRIPTION_THRESHOLD = 0.9;

/** The checks, as the MEDS website explains them (charts.ts: `HEALTH_CHECKS`). */
export const HEALTH_CHECKS: { key: HealthCheckKey; label: string; help: string }[] = [
  { key: "ids", label: "Empty or null codes and subject IDs", help: "MEDS requires a code and a subject_id on every row, so there should be none." },
  { key: "missingCodes", label: "Data codes missing from codes.parquet", help: "Codes in the data without a row in metadata/codes.parquet, as a share of the distinct codes in the data. MEDS requires every code to be listed there." },
  { key: "numeric", label: "Invalid numeric values", help: "NaN or infinite values; a missing value should be null instead." },
  { key: "descriptions", label: "Codes with a description", help: `The share of the codes in codes.parquet with a description; it passes at ${DESCRIPTION_THRESHOLD * 100}% or more.` },
  { key: "unusedCodes", label: "Listed codes not in the data", help: "Codes in codes.parquet that never occur in the data. MEDS allows this, e.g. for a whole vocabulary, so it is information, not a problem." },
  { key: "versions", label: "MEDS and ETL versions", help: "From the dataset's metadata/dataset.json; an ETL built with MEDS-Extract shows its repository and version, with the framework that ran it in brackets." },
];

const NOT_REPORTED: CheckCell = { status: "unknown", text: "Not reported" };
const NO_CODES_FILE = "No codes.parquet";

function zeroCheck(counts: [number | null, string, string][]): CheckCell {
  const found = counts.filter((c): c is [number, string, string] => c[0] !== null && c[0] > 0);
  if (found.length) return { status: "warn", text: found.map(([n, one, many]) => plural(n, one, many)).join(", ") };
  return counts.some(([n]) => n === null) ? NOT_REPORTED : { status: "pass", text: "None" };
}

/** A scorecard of the invariants every MEDS dataset should meet, from its stats file (charts.ts: `healthCheck`). */
export function healthCheck(entry: EtlStatsEntry): Record<HealthCheckKey, CheckCell> {
  const s = entry.stats;
  const cm = s?.codeMetadata ?? null;
  const meds = entry.dataset?.medsVersion;
  const etl = etlDescription(entry);
  const aboutCodes = (withoutFile: CheckCell, check: (c: NonNullable<EtlStats["codeMetadata"]>) => CheckCell): CheckCell =>
    !cm ? NOT_REPORTED : cm.present ? check(cm) : withoutFile;
  return {
    ids: s
      ? zeroCheck([
          [s.checks.emptyCodes, "empty code", "empty codes"],
          [s.checks.nullCodes, "null code", "null codes"],
          [s.checks.nullSubjectIds, "null subject ID", "null subject IDs"],
        ])
      : NOT_REPORTED,
    missingCodes: aboutCodes({ status: "warn", text: NO_CODES_FILE }, ({ dataCodesMissing: n }) => {
      if (n === null) return NOT_REPORTED;
      if (n === 0) return { status: "pass", text: "None" };
      const of = s?.counts.uniqueCodes;
      return { status: "warn", text: of ? `${formatShareDown(n / of)} (${plural(n, "code", "codes")})` : plural(n, "code", "codes") };
    }),
    numeric: s
      ? zeroCheck([
          [s.checks.nanValues, "NaN", "NaN"],
          [s.checks.infiniteValues, "infinite", "infinite"],
        ])
      : NOT_REPORTED,
    descriptions: aboutCodes({ status: "unknown", text: NO_CODES_FILE }, ({ codes, withDescription }) => {
      if (!codes || withDescription === null) return NOT_REPORTED;
      const share = withDescription / codes;
      return { status: share >= DESCRIPTION_THRESHOLD ? "pass" : "warn", text: formatShareDown(share) };
    }),
    unusedCodes: aboutCodes({ status: "unknown", text: NO_CODES_FILE }, ({ metadataCodesUnused: n }) =>
      n === null ? NOT_REPORTED : { status: "info", text: n === 0 ? "None" : plural(n, "code", "codes") },
    ),
    versions: meds || etl ? { status: "info", text: [meds ? `MEDS ${meds}` : "MEDS version not stated", etl || "ETL not stated"].join(" · ") } : { status: "unknown", text: "Not stated" },
  };
}

// ---- Vocabularies ----------------------------------------------------------------------------------------------

/** The column that groups every vocabulary whose name starts with ICD. */
export const ICD_GROUP = "ICD";
const isIcd = (name: string) => /^ICD/i.test(name);

/** Bounds on a share; equal when it is exact. */
export interface ShareBounds {
  low: number;
  high: number;
}

/**
 * The share of events whose code has a parent in at least one of `members`. Exact where no code maps into more than
 * one vocabulary; otherwise bounded by the largest member and what the other vocabularies leave of the mapped
 * events from below, and by the members' sum and the mapped events from above (charts.ts: `groupShare`).
 */
function groupShare(o: NonNullable<EtlStats["ontology"]>, members: VocabularyCell[], events: number | null): ShareBounds | null {
  const counts = members.map((m) => m.events);
  if (!events || !counts.length || counts.some((c) => c === null)) return null;
  const sum = (xs: number[]) => xs.reduce((a, x) => a + x, 0);
  const total = sum(counts as number[]);
  if (o.codesInMultipleVocabularies === 0) return { low: total / events, high: total / events };
  let low = Math.max(...(counts as number[]));
  let high = total;
  const mapped = o.mappedEvents ?? null;
  if (mapped !== null) {
    high = Math.min(high, mapped);
    const others = [...o.vocabularies.filter((v) => !members.includes(v)).map((v) => v.events), o.suppressed ? o.suppressed.events : 0, o.noVocabularyEvents ?? null];
    if (others.every((c) => c !== null)) low = Math.max(low, mapped - sum(others as number[]));
  }
  return { low: Math.min(low, high) / events, high: high / events };
}

export interface VocabularyTable {
  /** Every vocabulary the datasets use, the ICD ones as one column, the most widely used first; `omop` marks a standard OMOP vocabulary. */
  columns: { name: string; omop: boolean }[];
  /** The ICD vocabularies the ICD column groups. */
  icdVocabularies: string[];
  rows: {
    entry: EtlStatsEntry;
    /** Share of events whose code has a parent in each vocabulary it uses. */
    cells: Map<string, ShareBounds | null>;
    /** In place of cells, when it has none. */
    note?: string;
    /** How many more vocabularies are withheld (too few subjects each). */
    suppressed?: number | null;
  }[];
}

/** The datasets' mapping to vocabularies, as the MEDS website's heatmap shows it (charts.ts: `vocabularyChart`). */
export function vocabularyTable(entries: EtlStatsEntry[]): VocabularyTable {
  const drawn = entries.filter((e) => e.stats?.codeMetadata);
  const columnOf = (name: string) => (isIcd(name) ? ICD_GROUP : name);
  const used = new Map<string, { datasets: number; omop: boolean }>();
  const icd = new Set<string>();
  for (const e of drawn) {
    const cols = new Map<string, boolean>();
    for (const v of e.stats!.ontology?.vocabularies ?? []) {
      const col = columnOf(v.name);
      if (col === ICD_GROUP) icd.add(v.name);
      cols.set(col, !!cols.get(col) || (col !== ICD_GROUP && v.recognized === true));
    }
    for (const [name, omop] of cols) {
      const seen = used.get(name) ?? { datasets: 0, omop: false };
      used.set(name, { datasets: seen.datasets + 1, omop: seen.omop || omop });
    }
  }
  const columns = [...used].sort(([a, x], [b, y]) => y.datasets - x.datasets || a.localeCompare(b)).map(([name, { omop }]) => ({ name, omop }));
  const rows = drawn.map((entry) => {
    const s = entry.stats!;
    const o = s.ontology;
    if (!o) return { entry, cells: new Map(), note: "No vocabulary mapping" };
    const cells = new Map<string, ShareBounds | null>();
    const icdMembers = o.vocabularies.filter((v) => isIcd(v.name));
    if (icdMembers.length) cells.set(ICD_GROUP, groupShare(o, icdMembers, s.counts.events));
    for (const v of o.vocabularies) {
      if (isIcd(v.name)) continue;
      const share = v.events === null || !s.counts.events ? null : v.events / s.counts.events;
      cells.set(v.name, share === null ? null : { low: share, high: share });
    }
    const note = o.vocabularies.length ? undefined : o.suppressed ? "Vocabularies suppressed" : "No named vocabulary";
    return { entry, cells, ...(note ? { note } : {}), ...(o.suppressed ? { suppressed: o.suppressed.cells } : {}) };
  });
  return { columns, icdVocabularies: [...icd].sort(), rows };
}

/**
 * Which of 9 shades (0 to 8, the `--seq-*` colors in styles.css) a share gets: linear, or on a log scale from 0.01%
 * to 100% so that small shares still show (as the MEDS website's vocabulary heatmap shades them).
 */
export function heatStep(v: number | null, { log = false }: { log?: boolean } = {}): number | null {
  if (v === null || !Number.isFinite(v)) return null;
  const t = log ? (v <= 0 ? 0 : (Math.log10(v) + 4) / 4) : v;
  return Math.max(0, Math.min(8, Math.floor(Math.max(0, t) * 9)));
}
