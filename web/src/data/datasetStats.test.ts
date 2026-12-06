import { describe, expect, it } from "vitest";
import snapshot from "../fixtures/etl_summary_stats.snapshot.json";
import doc from "../fixtures/summary_stats_doc.json";
import { datasetLinks, datasetsByEntry, liveStatsUrl, loadDatasetStats, medsLabelForDataset, rankBy, statsForDataset } from "./datasetStats";
import { normalizeStatsDocument } from "./summaryStats/normalize";
import type { EtlStatsEntry } from "./summaryStats/types";

const SNAPSHOT_URL = "https://example.test/snapshot.json";
const entries = snapshot.datasets as unknown as EtlStatsEntry[];
const byLabel = (xs: EtlStatsEntry[], label: string) => xs.find((e) => e.label === label)!;

describe("normalizeStatsDocument (ported from the MEDS website)", () => {
  it("reads a schema 3 document, keeping suppressed distributions suppressed", () => {
    const n = normalizeStatsDocument(doc);
    expect(n.schemaVersion).toBe(3);
    expect(n.stats?.counts.subjects).toBe(12000);
    expect(n.stats?.perSubject.events).toMatchObject({ suppressed: false, p50: 110 });
    expect(n.stats?.perSubject.ageYears).toEqual({ suppressed: true, n: 11000 });
    expect(n.stats?.ontology?.vocabularies.map((v) => v.name)).toEqual(["LOINC"]);
  });
});

describe("loadDatasetStats", () => {
  it("loads the snapshot, and without live refresh fetches nothing else", async () => {
    const urls: string[] = [];
    const res = await loadDatasetStats({
      snapshotUrl: SNAPSHOT_URL,
      live: false,
      fetchJson: async (url) => (urls.push(url), structuredClone(snapshot)),
    });
    expect(urls).toEqual([SNAPSHOT_URL]);
    expect(res.updatedAt).toBe("2026-01-02T00:00:00.000Z");
    expect(res.entries).toHaveLength(4);
    expect(res.live.checked).toBe(false);
  });

  it("replaces each ETL-hosted file with its current version, and keeps the snapshot's where that fails", async () => {
    const mimic = byLabel(entries, "MIMIC-IV");
    const urls: string[] = [];
    const res = await loadDatasetStats({
      snapshotUrl: SNAPSHOT_URL,
      live: true,
      fetchJson: async (url) => {
        urls.push(url);
        if (url === SNAPSHOT_URL) return structuredClone(snapshot);
        if (url === liveStatsUrl(mimic)) return structuredClone(doc);
        throw new Error("HTTP 404");
      },
    });
    const live = byLabel(res.entries, "MIMIC-IV");
    expect(live.stats?.counts.subjects).toBe(12000);
    expect(live.extractedAt).toBe("2026-02-01");
    expect(live.label).toBe("MIMIC-IV");
    expect(byLabel(res.entries, "eICU").stats?.counts.subjects).toBe(2000);
    expect(res.live).toMatchObject({ checked: true, loaded: 1, failed: ["MIMIC-IV demo", "eICU"] });
    // Files committed to the MEDS website's repository are part of its snapshot: not refetched.
    expect(urls.some((u) => u.includes("inspect_full_summary_stats"))).toBe(false);
  });

  it("keeps the snapshot's list of ETL repositories without a stats file", async () => {
    const withMissing = { ...structuredClone(snapshot), reposWithoutStats: [{ githubRepo: "a/b", name: "AB" }] };
    const res = await loadDatasetStats({ snapshotUrl: SNAPSHOT_URL, live: false, fetchJson: async () => withMissing });
    expect(res.reposWithoutStats).toEqual([{ githubRepo: "a/b", name: "AB" }]);
  });

  it("fails when the snapshot cannot be read", async () => {
    await expect(loadDatasetStats({ snapshotUrl: SNAPSHOT_URL, live: false, fetchJson: async () => ({ nope: 1 }) })).rejects.toThrow(/snapshot/);
  });
});

describe("statsForDataset", () => {
  it("finds a dataset's stats files through the ETL repository it links to", () => {
    const m = statsForDataset(entries, { name: "MIMIC-IV", links: ["https://github.com/Medical-Event-Data-Standard/MIMIC_IV_MEDS/", "https://physionet.org/x"] });
    expect(m.full?.label).toBe("MIMIC-IV");
    expect(m.demo?.label).toBe("MIMIC-IV demo");
  });

  it("uses the explicit mapping where the stats come from a shared ETL, and finds nothing otherwise", () => {
    expect(statsForDataset(entries, { name: "INSPECT-OMOP", links: ["https://github.com/rvandewater/OMOP_MEDS"] }).full?.label).toBe("INSPECT");
    expect(statsForDataset(entries, { name: "Synthetic-SNUH", links: ["https://github.com/rvandewater/OMOP_MEDS"] })).toEqual({});
  });
});

describe("medsLabelForDataset", () => {
  it("names a MEDS-DEV dataset as the MEDS website does: by its stats file, or else by the explicit mapping", () => {
    expect(medsLabelForDataset(entries, { name: "MIMIC-IV", links: ["https://github.com/Medical-Event-Data-Standard/MIMIC_IV_MEDS"] })).toBe("MIMIC-IV");
    // MEDS-DEV's EHRShot (built with meds_etl) has no stats file of its own, but is the dataset the MEDS website calls EHRSHOT.
    expect(medsLabelForDataset(entries, { name: "EHRShot", links: [] })).toBe("EHRSHOT");
    expect(medsLabelForDataset(entries, { name: "Synthetic-SNUH", links: ["https://github.com/rvandewater/OMOP_MEDS"] })).toBeNull();
  });
});

describe("datasetsByEntry", () => {
  it("links each full stats file to the MEDS-DEV dataset it describes, and leaves the rest unlinked", () => {
    const m = datasetsByEntry(entries, [
      { name: "MIMIC-IV", links: ["https://github.com/Medical-Event-Data-Standard/MIMIC_IV_MEDS"] },
      { name: "INSPECT-OMOP", links: ["https://github.com/rvandewater/OMOP_MEDS"] },
      { name: "Synthetic-SNUH", links: [] },
    ]);
    expect(Object.fromEntries([...m].map(([id, name]) => [byLabel(entries, entries.find((e) => e.id === id)!.label).label, name]))).toEqual({
      "MIMIC-IV": "MIMIC-IV",
      INSPECT: "INSPECT-OMOP",
    });
  });
});

describe("rankBy", () => {
  it("ranks a dataset among the full datasets with that number, largest first", () => {
    const subjects = (e: EtlStatsEntry) => e.stats?.counts.subjects ?? null;
    expect(rankBy(entries, byLabel(entries, "MIMIC-IV"), subjects)).toEqual({ rank: 1, of: 3 });
    expect(rankBy(entries, byLabel(entries, "INSPECT"), subjects)).toEqual({ rank: 3, of: 3 });
  });
});

describe("datasetLinks", () => {
  it("reads a dataset's metadata links from MEDS-DEV's entity manifest", () => {
    const raw = { "MIMIC-IV": { name: "MIMIC-IV", data: { entity: { metadata: { links: ["https://a", 3] } } } } };
    expect(datasetLinks(raw, "MIMIC-IV")).toEqual(["https://a"]);
    expect(datasetLinks(raw, "eICU")).toEqual([]);
  });
});
