/**
 * Dataset statistics from `meds_summary_stats` files, as the MEDS website's Datasets page shows them
 * (https://medical-event-data-standard.github.io/datasets). The MEDS website collects the files that the ETL
 * repositories publish into a committed snapshot; this site loads that snapshot and then, like the MEDS website,
 * the current version of each ETL-hosted file from its repository's default branch. Everything here is aggregate
 * and already suppressed by `meds_summary_stats` (cells with fewer than `minCellSize` subjects are withheld).
 */
import { MEDS_LABEL_FOR_DATASET, STATS_FOR_DATASET } from "../content/datasetStats";
import { isEtlStatsData, normalizeStatsDocument } from "./summaryStats/normalize";
import type { EtlStats, EtlStatsEntry, RepoWithoutStats } from "./summaryStats/types";

export type { EtlStats, EtlStatsEntry, RepoWithoutStats };

export const MEDS_SITE_REPO = "Medical-Event-Data-Standard/medical-event-data-standard.github.io";
/** The MEDS website's page these stats come from, for comparisons across all datasets. */
export const MEDS_DATASETS_PAGE = "https://medical-event-data-standard.github.io/datasets";

/** Where the current version of a stats file is: its repository's default branch on raw.githubusercontent.com. */
export const liveStatsUrl = (e: Pick<EtlStatsEntry, "githubRepo" | "path">) =>
  `https://raw.githubusercontent.com/${e.githubRepo}/HEAD/${e.path}`;
/** The stats file on GitHub, for people. */
export const statsFileUrl = (e: Pick<EtlStatsEntry, "githubRepo" | "path">) => `https://github.com/${e.githubRepo}/blob/HEAD/${e.path}`;

export interface DatasetStatsData {
  /** When the MEDS website last collected the files (ISO 8601). */
  updatedAt: string | null;
  entries: EtlStatsEntry[];
  /** ETL repositories in the MEDS ecosystem that publish no stats file yet. */
  reposWithoutStats: RepoWithoutStats[];
  live: {
    /** False when only the snapshot was read (fixtures, or `?statslive=0`). */
    checked: boolean;
    /** Files loaded from their repositories. */
    loaded: number;
    /** Labels of the files that could not be loaded, which keep the snapshot's version. */
    failed: string[];
  };
}

/**
 * Loads the snapshot, then (with `live`) the current version of every ETL-hosted file, in parallel. A file that
 * can't be loaded keeps the snapshot's version; a snapshot that can't be read is an error.
 */
export async function loadDatasetStats({
  snapshotUrl,
  live,
  fetchJson,
}: {
  snapshotUrl: string;
  live: boolean;
  fetchJson: (url: string) => Promise<unknown>;
}): Promise<DatasetStatsData> {
  const snapshot = await fetchJson(snapshotUrl);
  if (!isEtlStatsData(snapshot)) throw new Error("The MEDS website's stats snapshot is not in the expected format.");
  const base = snapshot.datasets;
  const reposWithoutStats = snapshot.reposWithoutStats ?? [];
  if (!live) return { updatedAt: snapshot.updatedAt, entries: base, reposWithoutStats, live: { checked: false, loaded: 0, failed: [] } };
  const results = await Promise.all(
    base.map(async (entry) => {
      if (entry.host !== "etl") return { entry, status: "kept" as const };
      try {
        // The file's identity, label and variant come from the snapshot; its numbers from the current file.
        return { entry: { ...entry, ...normalizeStatsDocument(await fetchJson(liveStatsUrl(entry))) }, status: "loaded" as const };
      } catch {
        return { entry, status: "failed" as const };
      }
    }),
  );
  return {
    updatedAt: snapshot.updatedAt,
    entries: results.map((r) => r.entry),
    reposWithoutStats,
    live: {
      checked: true,
      loaded: results.filter((r) => r.status === "loaded").length,
      failed: results.filter((r) => r.status === "failed").map((r) => r.entry.label),
    },
  };
}

/** A dataset's `metadata.links` in MEDS-DEV's entity manifest (`entities/datasets.json`). */
export function datasetLinks(raw: unknown, name: string): string[] {
  const links = (raw as Record<string, { data?: { entity?: { metadata?: { links?: unknown } } } }> | undefined)?.[name]?.data?.entity?.metadata?.links;
  return Array.isArray(links) ? links.filter((l): l is string => typeof l === "string") : [];
}

const repoOf = (url: string) => url.match(/^https?:\/\/github\.com\/([^/]+\/[^/#?]+)/i)?.[1].replace(/\.git$/, "").toLowerCase();

/**
 * The stats files (full dataset and demo) of a MEDS-DEV dataset: an explicit entry in content/datasetStats.ts,
 * or else the files published in the ETL repository the dataset links to.
 */
export function statsForDataset(entries: EtlStatsEntry[], dataset: { name: string; links: string[] }): { full?: EtlStatsEntry; demo?: EtlStatsEntry } {
  const label = STATS_FOR_DATASET[dataset.name];
  if (label) return { full: entries.find((e) => e.label === label && e.variant === "full") };
  const repos = new Set(dataset.links.map(repoOf).filter(Boolean));
  const own = entries.filter((e) => e.host === "etl" && repos.has(e.githubRepo.toLowerCase()));
  const out: { full?: EtlStatsEntry; demo?: EtlStatsEntry } = {};
  const full = own.find((e) => e.variant === "full");
  const demo = own.find((e) => e.variant === "demo");
  if (full) out.full = full;
  if (demo) out.demo = demo;
  return out;
}

/**
 * The MEDS website's name (label) for a MEDS-DEV dataset, which its other files, such as the dataset locations, use:
 * that of the dataset's stats file, or else an explicit entry in content/datasetStats.ts. Null if neither has one.
 */
export function medsLabelForDataset(entries: EtlStatsEntry[], dataset: { name: string; links: string[] }): string | null {
  return statsForDataset(entries, dataset).full?.label ?? MEDS_LABEL_FOR_DATASET[dataset.name] ?? null;
}

/** The MEDS-DEV dataset that each full stats file describes, by the file's `id`; files of no MEDS-DEV dataset are left out. */
export function datasetsByEntry(entries: EtlStatsEntry[], datasets: { name: string; links: string[] }[]): Map<string, string> {
  const out = new Map<string, string>();
  for (const d of datasets) {
    const full = statsForDataset(entries, d).full;
    if (full && !out.has(full.id)) out.set(full.id, d.name);
  }
  return out;
}

/** Where `entry` ranks among the full datasets that have the number `value`, largest first (1 = largest). */
export function rankBy(entries: EtlStatsEntry[], entry: EtlStatsEntry, value: (e: EtlStatsEntry) => number | null): { rank: number; of: number } | null {
  const mine = value(entry);
  if (mine === null) return null;
  const others = entries.filter((e) => e.variant === "full" && value(e) !== null);
  return { rank: others.filter((e) => (value(e) as number) > mine).length + 1, of: others.length };
}
