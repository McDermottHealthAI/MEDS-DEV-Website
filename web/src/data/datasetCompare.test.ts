import { describe, expect, it } from "vitest";
import snapshot from "../fixtures/etl_summary_stats.snapshot.json";
import { codeTailPoints, datasetTitle, demoParents, etlDescription, formatShareDown, healthCheck, heatStep, orderEntries, vocabularyTable } from "./datasetCompare";
import type { EtlStats, EtlStatsEntry } from "./summaryStats/types";

const entries = snapshot.datasets as unknown as EtlStatsEntry[];
const byLabel = (label: string) => entries.find((e) => e.label === label)!;
const withStats = (e: EtlStatsEntry, patch: (s: EtlStats) => void): EtlStatsEntry => {
  const copy = structuredClone(e);
  patch(copy.stats!);
  return copy;
};

describe("orderEntries", () => {
  it("lists the full datasets by subjects, largest first, and each demo right after its full dataset when asked", () => {
    expect(orderEntries(entries).map((e) => e.label)).toEqual(["MIMIC-IV", "eICU", "INSPECT"]);
    expect(orderEntries(entries, { demos: true }).map((e) => e.label)).toEqual(["MIMIC-IV", "MIMIC-IV demo", "eICU", "INSPECT"]);
  });

  it("finds a demo's full dataset by the repository both files are in", () => {
    expect(demoParents(entries)).toEqual(new Map([["MIMIC-IV demo", "MIMIC-IV"]]));
  });
});

describe("codeTailPoints", () => {
  it("gives the share of events outside the N most frequent codes, from both kinds of concentration figure", () => {
    const m = byLabel("MIMIC-IV");
    expect(codeTailPoints(m.stats!.concentration!, 5000)).toEqual([
      { codes: 10, remaining: 0.7 },
      { codes: 50, remaining: 0.5 },
      { codes: 100, remaining: 0.4 },
      { codes: 900, remaining: 0.1 },
      { codes: 1000, remaining: 0.1 },
      { codes: 5000, remaining: 0.01 },
    ]);
  });

  it("drops points beyond the dataset's codes, unknown ones, and those that leave nothing outside", () => {
    const c = { top10: 0.5, top100: 1, top1000: null, codesFor50: 10, codesFor90: 60, codesFor99: 3000 };
    expect(codeTailPoints(c, 2000)).toEqual([
      { codes: 10, remaining: 0.5 },
      { codes: 10, remaining: 0.5 },
      { codes: 60, remaining: 0.1 },
    ]);
  });
});

describe("healthCheck", () => {
  it("passes the invariants a MEDS dataset should meet, and states the versions", () => {
    const h = healthCheck(byLabel("MIMIC-IV"));
    expect(h.ids).toEqual({ status: "pass", text: "None" });
    expect(h.missingCodes).toEqual({ status: "pass", text: "None" });
    expect(h.numeric).toEqual({ status: "pass", text: "None" });
    expect(h.descriptions).toEqual({ status: "pass", text: "98.0%" });
    expect(h.unusedCodes).toEqual({ status: "info", text: "100 codes" });
    expect(h.versions).toEqual({ status: "info", text: "MEDS 0.4.0 · SYNTHETIC_ETL 0.1.0" });
  });

  it("warns about what needs a look, and says what the file does not report", () => {
    const bad = withStats(byLabel("eICU"), (s) => {
      s.checks.nullCodes = 3;
      s.checks.nullSubjectIds = 1;
      s.checks.nanValues = null;
      s.codeMetadata!.dataCodesMissing = 20;
      s.codeMetadata!.withDescription = 1000;
    });
    const h = healthCheck(bad);
    expect(h.ids).toEqual({ status: "warn", text: "3 null codes, 1 null subject ID" });
    expect(h.numeric).toEqual({ status: "unknown", text: "Not reported" });
    expect(h.missingCodes).toEqual({ status: "warn", text: "1.0% (20 codes)" });
    expect(h.descriptions).toEqual({ status: "warn", text: "47.6%" });
    const noFile = withStats(byLabel("eICU"), (s) => {
      s.codeMetadata = { present: false, codes: null, withDescription: null, dataCodesMissing: null, metadataCodesUnused: null };
    });
    expect(healthCheck(noFile).missingCodes).toEqual({ status: "warn", text: "No codes.parquet" });
    expect(healthCheck(noFile).descriptions).toEqual({ status: "unknown", text: "No codes.parquet" });
  });
});

describe("etlDescription", () => {
  it("names an ETL built with MEDS-Extract by its repository and version, with the framework after it", () => {
    const e = { ...byLabel("MIMIC-IV"), dataset: { name: "MIMIC-IV", version: "3.1:0.5.0", etlName: "MEDS_transforms", etlVersion: "0.7.3", medsVersion: "0.4.0" } };
    expect(etlDescription(e)).toBe("MIMIC_IV_MEDS 0.5.0 (MEDS_transforms 0.7.3)");
    expect(etlDescription(byLabel("MIMIC-IV"))).toBe("SYNTHETIC_ETL 0.1.0");
    expect(etlDescription({ ...byLabel("MIMIC-IV"), dataset: null })).toBe("");
  });
});

describe("datasetTitle", () => {
  it("gives the dataset name and version the file states, or those the MEDS website sets instead", () => {
    expect(datasetTitle(byLabel("eICU"))).toEqual({ text: "eICU 1.0", overridden: false });
    expect(datasetTitle({ ...byLabel("INSPECT"), datasetOverride: { name: "INSPECT", version: "1.2" } })).toEqual({ text: "INSPECT 1.2", overridden: true });
    expect(datasetTitle({ ...byLabel("INSPECT"), dataset: null })).toEqual({ text: "–", overridden: false });
  });
});

describe("vocabularyTable", () => {
  const icd = withStats(byLabel("eICU"), (s) => {
    s.ontology = {
      eventsMapped: 0.6,
      codesWithParents: 0.5,
      vocabularies: [
        { name: "ICD9CM", events: 60000, recognized: true },
        { name: "ICD10CM", events: 30000, recognized: true },
        { name: "LOINC", events: 30000, recognized: true },
        { name: "Local", events: 3000, recognized: false },
      ],
      suppressed: null,
      codesInMultipleVocabularies: 0,
    };
  });

  it("has a column per vocabulary, the ICD ones as one, the most widely used first", () => {
    const t = vocabularyTable([byLabel("MIMIC-IV"), icd, byLabel("INSPECT")]);
    expect(t.columns.map((c) => [c.name, c.omop])).toEqual([
      ["LOINC", true],
      ["ICD", false],
      ["Local", false],
      ["RxNorm", true],
    ]);
    expect(t.icdVocabularies).toEqual(["ICD10CM", "ICD9CM"]);
    const row = t.rows.find((r) => r.entry.label === "eICU")!;
    // The ICD vocabularies' events add up exactly where no code maps into more than one vocabulary.
    expect(row.cells.get("ICD")).toEqual({ low: 0.3, high: 0.3 });
    expect(row.cells.get("LOINC")).toEqual({ low: 0.1, high: 0.1 });
    expect(row.cells.has("RxNorm")).toBe(false);
    expect(t.rows.find((r) => r.entry.label === "MIMIC-IV")!.suppressed).toBe(2);
    expect(t.rows.find((r) => r.entry.label === "INSPECT")!.note).toBe("No vocabulary mapping");
  });

  it("only bounds the ICD share where a code can map into several vocabularies", () => {
    const overlap = withStats(icd, (s) => {
      s.ontology!.codesInMultipleVocabularies = 4;
      s.ontology!.mappedEvents = 90000;
      s.ontology!.noVocabularyEvents = 0;
    });
    const cell = vocabularyTable([overlap]).rows[0].cells.get("ICD")!;
    // At least the larger ICD vocabulary and what the others leave of the mapped events; at most their sum.
    expect(cell.low).toBeCloseTo(0.2);
    expect(cell.high).toBeCloseTo(0.3);
  });
});

describe("heatStep and formatShareDown", () => {
  it("shades a share on a 9-step scale, linear or logarithmic", () => {
    expect([0, 0.5, 1].map((v) => heatStep(v))).toEqual([0, 4, 8]);
    expect(heatStep(null)).toBeNull();
    expect([0.0001, 0.01, 1].map((v) => heatStep(v, { log: true }))).toEqual([0, 4, 8]);
  });

  it("rounds a share down, so that a share short of a threshold never reads as reaching it", () => {
    expect(formatShareDown(0.8999)).toBe("89.9%");
    expect(formatShareDown(1)).toBe("100%");
    expect(formatShareDown(0.0001)).toBe("<0.1%");
    expect(formatShareDown(0)).toBe("0.0%");
  });
});
