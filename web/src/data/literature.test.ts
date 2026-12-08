import { describe, expect, it } from "vitest";
import {
  applyMetadata,
  collectWorks,
  identify,
  lookupFor,
  overlapPairs,
  shortName,
  taskSources,
  parseCrossref,
  parseDataCite,
  parseEuropePmc,
  parseNcbi,
  resolveMetadata,
  type WorkMeta,
} from "./literature";
import type { Curated } from "./papers";

describe("identify", () => {
  it("reads arXiv abstract, PDF and HTML links, with version and the place cited", () => {
    expect(identify("https://arxiv.org/pdf/2604.18570v2#page=56")).toMatchObject({
      key: "arxiv:2604.18570",
      kind: "preprint",
      url: "https://arxiv.org/abs/2604.18570",
      location: "p. 56",
      version: "v2",
    });
    expect(identify("https://arxiv.org/abs/2505.16941")).toMatchObject({ key: "arxiv:2505.16941", location: undefined });
    expect(identify("https://arxiv.org/html/2603.07900v3#A3.T7").location).toBe("Appendix C, Table 7");
    expect(identify("https://arxiv.org/html/2505.16941v4#S4.SS2").location).toBe("Section 4.2");
    expect(identify("https://arxiv.org/html/2505.16941v4#A2.SS6").location).toBe("Appendix B.6");
  });

  it("reads DOIs, folding arXiv DOIs into the arXiv id and publisher pages into their DOI", () => {
    expect(identify("https://doi.org/10.13026/KPB9-MT58")).toMatchObject({ key: "doi:10.13026/kpb9-mt58", url: "https://doi.org/10.13026/kpb9-mt58" });
    expect(identify("https://doi.org/10.48550/arXiv.2311.10798").key).toBe("arxiv:2311.10798");
    expect(identify("https://www.nature.com/articles/s41746-018-0029-1#Sec13")).toMatchObject({
      key: "doi:10.1038/s41746-018-0029-1",
      location: "Section 13",
    });
  });

  it("reads PubMed Central, PubMed, PhysioNet, PMLR and NeurIPS links", () => {
    expect(identify("https://pmc.ncbi.nlm.nih.gov/articles/PMC8323381/#T1")).toMatchObject({ key: "pmc:PMC8323381", location: "Table 1", kind: "paper" });
    expect(identify("https://www.ncbi.nlm.nih.gov/pmc/articles/PMC3659212/").key).toBe("pmc:PMC3659212");
    expect(identify("https://pubmed.ncbi.nlm.nih.gov/37639620/").key).toBe("pmid:37639620");
    expect(identify("https://physionet.org/content/mimiciv/3.1/")).toMatchObject({ key: "physionet:mimiciv", kind: "dataset", version: "3.1" });
    expect(identify("http://proceedings.mlr.press/v56/Razavian16.pdf#page=8")).toMatchObject({ key: "pmlr:v56/Razavian16", kind: "paper", location: "p. 8" });
    expect(identify("https://proceedings.neurips.cc/paper_files/paper/2023/hash/abc123-Abstract-Conference.html").key).toBe("neurips:abc123");
  });

  it("groups code by repository and keeps the file and lines cited", () => {
    expect(identify("https://github.com/som-shahlab/ehrshot-benchmark/blob/main/ehrshot/labelers/ehrshot.py#L391")).toMatchObject({
      key: "github:som-shahlab/ehrshot-benchmark",
      kind: "code",
      url: "https://github.com/som-shahlab/ehrshot-benchmark",
      location: "ehrshot/labelers/ehrshot.py, line 391",
    });
    expect(identify("https://github.com/a/b/blob/123/q.sql#L137-L139").location).toBe("q.sql, lines 137–139");
    expect(identify("https://github.com/A/B").key).toBe("github:a/b");
    expect(identify("https://pypi.org/project/meds-tab/")).toMatchObject({ key: "pypi:meds-tab", kind: "package" });
    expect(identify("https://example.org/some/page")).toMatchObject({ key: "url:example.org/some/page", kind: "web" });
  });
});

const raw = {
  tasks: {
    "cat/a": { data: { entity: { metadata: { links: ["https://arxiv.org/pdf/2604.18570v2#page=56", "https://github.com/x/bench/blob/main/l.py#L3"] } } } },
    "cat/b": { data: { entity: { metadata: { links: ["https://arxiv.org/pdf/2604.18570v2#page=67"] } } } },
    other: { data: { entity: { metadata: { links: ["https://arxiv.org/abs/2604.18570"] } } } },
  },
  datasets: {
    D: {
      data: {
        entity: { metadata: { links: ["https://physionet.org/content/d/1.0/"] } },
        refs: "@article{x, title={The {D} paper}, author={Smith, Ann and Lee, Bo and others}, year={2020}, journal={J}, doi={10.1000/ABC}}",
      },
    },
  },
  models: {},
};
const curated: Curated = {
  benchmarks: [
    { id: "bench", name: "Bench", title: "Bench paper", url: "https://arxiv.org/abs/2604.18570", code: "https://github.com/x/bench", meds_dev_datasets: [], verified: true, tasks: [] },
  ],
  task_sources: { "cat/b": [{ title: "Extra", url: "https://pmc.ncbi.nlm.nih.gov/articles/PMC1/" }] },
};

describe("collectWorks", () => {
  const lit = collectWorks(raw, curated);
  const byKey = new Map(lit.works.map((w) => [w.key, w]));

  it("puts every link to the same paper under one work, with each place cited", () => {
    const w = byKey.get("arxiv:2604.18570")!;
    const tasks = w.citations.filter((c) => c.by.kind === "task").map((c) => `${c.by.name}@${c.location ?? ""}`);
    expect(tasks).toEqual(expect.arrayContaining(["cat/a@p. 56", "cat/b@p. 67", "other@"]));
  });

  it("files a benchmark's code under its paper, and names the suite", () => {
    expect(byKey.has("github:x/bench")).toBe(false);
    const w = byKey.get("arxiv:2604.18570")!;
    expect(w.suites).toEqual(["bench"]);
    expect(w.citations.find((c) => c.by.name === "cat/a" && c.via === "code")?.location).toBe("l.py, line 3");
    expect(w.resources.map((r) => r.key)).toContain("github:x/bench");
  });

  it("reads refs.bib entries as works, seeded with their title, authors, year and venue", () => {
    const w = byKey.get("doi:10.1000/abc")!;
    expect(w.meta).toMatchObject({ title: "The D paper", authors: ["Smith", "Lee"], moreAuthors: true, year: 2020, venue: "J", source: "bib" });
    expect(w.citations[0].by).toEqual({ kind: "dataset", name: "D" });
    expect(byKey.get("physionet:d")?.citations[0].by.name).toBe("D");
  });

  it("includes the curated task sources, and indexes citations by entity", () => {
    expect(byKey.get("pmc:PMC1")?.citations[0]).toMatchObject({ by: { kind: "task", name: "cat/b" }, via: "curated" });
    expect(lit.byEntity.get("task:cat/b")?.map((c) => c.key)).toEqual(expect.arrayContaining(["arxiv:2604.18570", "pmc:PMC1"]));
  });
});

describe("metadata", () => {
  it("parses DataCite, Crossref and Europe PMC records", () => {
    expect(
      parseDataCite({
        data: {
          attributes: {
            doi: "10.13026/kpb9-mt58",
            titles: [{ title: "MIMIC-IV" }],
            creators: [{ familyName: "Johnson" }, { name: "Pollard, Tom" }],
            publicationYear: 2024,
            publisher: "PhysioNet",
            url: "https://physionet.org/content/mimiciv/3.1/",
            types: { resourceTypeGeneral: "Dataset" },
          },
        },
      }),
    ).toEqual({ title: "MIMIC-IV", authors: ["Johnson", "Pollard"], moreAuthors: false, year: 2024, venue: "PhysioNet", type: "Dataset", doi: "10.13026/kpb9-mt58", url: "https://physionet.org/content/mimiciv/3.1/", source: "DataCite" });
    expect(
      parseCrossref({
        message: { DOI: "10.1038/X", title: ["Deep learning"], "container-title": ["npj Digit Med"], issued: { "date-parts": [[2018, 5]] }, author: [{ family: "Rajkomar" }], type: "journal-article" },
      }),
    ).toMatchObject({ title: "Deep learning", authors: ["Rajkomar"], year: 2018, venue: "npj Digit Med", type: "Journal article", doi: "10.1038/x", source: "Crossref" });
    expect(
      parseEuropePmc({ resultList: { result: [{ title: "Self-supervised learning.", authorString: "Lemmon J, Guo LL, Steinberg E.", journalTitle: "JAMIA", pubYear: "2023", doi: "10.1093/jamia/ocad175" }] } }),
    ).toMatchObject({ title: "Self-supervised learning", authors: ["Lemmon", "Guo", "Steinberg"], year: 2023, venue: "JAMIA", doi: "10.1093/jamia/ocad175", source: "Europe PMC" });
    expect(parseEuropePmc({ resultList: { result: [] } })).toBeUndefined();
    expect(
      parseNcbi({
        result: {
          uids: ["8323381"],
          "8323381": {
            title: "Risk assessment models.",
            source: "BMJ Open",
            pubdate: "2021 Jul 29",
            authors: [{ name: "Pandor A" }, { name: "Tonkins M" }],
            articleids: [{ idtype: "pmid", value: "34326045" }, { idtype: "doi", value: "10.1136/BMJOPEN-2020-045672" }],
          },
        },
      }),
    ).toEqual({ title: "Risk assessment models", authors: ["Pandor", "Tonkins"], moreAuthors: false, year: 2021, venue: "BMJ Open", type: "Journal article", doi: "10.1136/bmjopen-2020-045672", source: "NCBI" });
    expect(parseNcbi({ result: { uids: [] } })).toBeUndefined();
  });

  it("knows where to look each work up, and skips what has no lookup", () => {
    expect(lookupFor("arxiv:2604.18570")).toEqual([{ url: "https://api.datacite.org/dois/10.48550/arxiv.2604.18570", parse: "datacite" }]);
    expect(lookupFor("doi:10.1038/x").map((l) => l.parse)).toEqual(["crossref", "datacite"]);
    expect(lookupFor("pmc:PMC1").map((l) => l.parse)).toEqual(["ncbi", "europepmc"]);
    expect(lookupFor("pmc:PMC1")[0].url).toBe("https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esummary.fcgi?db=pmc&id=1&retmode=json");
    expect(lookupFor("pmid:37639620")[0].url).toContain("db=pubmed&id=37639620");
    expect(lookupFor("github:a/b")).toEqual([]);
  });

  it("fetches each work once, falls back to the next source, caches, and keeps going after failures", async () => {
    const calls: string[] = [];
    const fetchJson = async (url: string) => {
      calls.push(url);
      if (url.includes("crossref")) throw new Error("HTTP 404");
      if (url.includes("2604")) throw new Error("offline");
      return { data: { attributes: { titles: [{ title: "Found" }], creators: [], publicationYear: 2021, types: { resourceTypeGeneral: "Text" } } } };
    };
    const cache = new Map<string, WorkMeta>();
    const out = await resolveMetadata(["doi:10.1/a", "arxiv:2604.18570", "github:a/b"], { fetchJson, cache });
    expect(out.get("doi:10.1/a")?.title).toBe("Found");
    expect(out.has("arxiv:2604.18570")).toBe(false);
    expect(cache.get("doi:10.1/a")?.title).toBe("Found");
    calls.length = 0;
    await resolveMetadata(["doi:10.1/a"], { fetchJson, cache });
    expect(calls).toEqual([]);
  });

  it("merges works that turn out to be the same, by DOI or by landing page", () => {
    const lit = collectWorks(
      {
        tasks: { t: { data: { entity: { metadata: { links: ["https://pmc.ncbi.nlm.nih.gov/articles/PMC1/", "https://doi.org/10.13026/x"] } } } } },
        datasets: { d: { data: { entity: { metadata: { links: ["https://doi.org/10.1093/j/1", "https://physionet.org/content/p/2.0/"] } } } } },
        models: {},
      },
      { benchmarks: [], task_sources: {} },
    );
    const merged = applyMetadata(
      lit,
      new Map<string, WorkMeta>([
        ["pmc:PMC1", { title: "Paper", doi: "10.1093/J/1", source: "Europe PMC" }],
        ["doi:10.13026/x", { title: "P dataset", url: "https://physionet.org/content/p/2.0/", source: "DataCite" }],
      ]),
    );
    const keys = merged.works.map((w) => w.key).sort();
    expect(keys).toEqual(["doi:10.1093/j/1", "doi:10.13026/x"]);
    const paper = merged.works.find((w) => w.key === "doi:10.1093/j/1")!;
    expect(paper.meta.title).toBe("Paper");
    expect(paper.citations.map((c) => c.by.name).sort()).toEqual(["d", "t"]);
    expect(merged.byEntity.get("dataset:d")?.map((c) => c.key).sort()).toEqual(["doi:10.1093/j/1", "doi:10.13026/x"]);
  });
});

describe("config", () => {
  it("looks metadata up online unless fixtures are used or ?lit=0", async () => {
    const { resolveConfig } = await import("./config");
    expect(resolveConfig("").literatureLive).toBe(true);
    expect(resolveConfig("?lit=0").literatureLive).toBe(false);
    expect(resolveConfig("?data=fixtures").literatureLive).toBe(false);
  });
});

describe("overlap", () => {
  const lit = collectWorks(
    {
      tasks: {
        "a/1": { data: { entity: { metadata: { links: ["https://arxiv.org/abs/2401.00001", "https://github.com/o/r"] } } } },
        "a/2": { data: { entity: { metadata: { links: ["https://arxiv.org/abs/2401.00001#page=3", "https://github.com/o/r/blob/x/f.py#L1", "https://doi.org/10.1/z"] } } } },
        "b/1": { data: { entity: { metadata: { links: ["https://doi.org/10.1/z"] } } } },
      },
      datasets: {},
      models: {},
    },
    { benchmarks: [], task_sources: {} },
  );

  it("lists each task's works", () => {
    expect(Object.fromEntries([...taskSources(lit)].map(([t, ws]) => [t, ws.sort()]))).toEqual({
      "a/1": ["arxiv:2401.00001", "github:o/r"],
      "a/2": ["arxiv:2401.00001", "doi:10.1/z", "github:o/r"],
      "b/1": ["doi:10.1/z"],
    });
  });

  it("ranks pairs of works by the tasks they share", () => {
    const pairs = overlapPairs(lit);
    expect(pairs[0]).toEqual({ a: "arxiv:2401.00001", b: "github:o/r", tasks: ["a/1", "a/2"] });
    expect(pairs.map((p) => p.tasks.length)).toEqual([2, 1, 1]);
  });

  it("names works briefly: suite, first author and year, or the label", () => {
    const w = (over: object) => ({ key: "arxiv:1", kind: "preprint", url: "", label: "arXiv:1", meta: { source: "url" }, citations: [], suites: [], resources: [], aliases: [], ...over }) as never;
    expect(shortName(w({ suites: ["ehrshot"] }), new Map([["ehrshot", "EHRSHOT"]]))).toBe("EHRSHOT");
    expect(shortName(w({ meta: { authors: ["Zhang", "Li"], moreAuthors: true, year: 2026, source: "DataCite" } }), new Map())).toBe("Zhang et al. 2026");
    expect(shortName(w({ key: "github:o/r", label: "owner/some-repo" }), new Map())).toBe("some-repo");
    expect(shortName(w({}), new Map())).toBe("arXiv:1");
  });
});

describe("batched NCBI lookups", () => {
  it("asks NCBI once for all PubMed Central ids, and falls back per work for the rest", async () => {
    const calls: string[] = [];
    const fetchJson = async (url: string) => {
      calls.push(url);
      if (url.includes("esummary") && url.includes("db=pmc"))
        return { result: { uids: ["1", "2"], "1": { title: "One", pubdate: "2020" }, "2": { title: "" } } };
      if (url.includes("europepmc")) return { resultList: { result: [{ title: "Two", pubYear: "2021" }] } };
      throw new Error("unexpected");
    };
    const out = await resolveMetadata(["pmc:PMC1", "pmc:PMC2"], { fetchJson, cache: new Map() });
    expect(out.get("pmc:PMC1")?.title).toBe("One");
    expect(out.get("pmc:PMC2")?.title).toBe("Two");
    expect(calls.filter((c) => c.includes("esummary"))).toEqual(["https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esummary.fcgi?db=pmc&id=1,2&retmode=json"]);
  });
});

describe("merging by title", () => {
  it("merges works with the same full title (a refs.bib entry without an id and the DOI it describes)", () => {
    const lit = collectWorks(
      {
        tasks: {},
        datasets: {
          d: {
            data: {
              entity: { metadata: { links: ["https://doi.org/10.1038/s41597-022-01899-x"] } },
              refs: "@article{j, title={{MIMIC-IV}, a freely accessible electronic health record dataset}, author={Johnson, A}, year={2023}}",
            },
          },
        },
        models: {},
      },
      { benchmarks: [], task_sources: {} },
    );
    expect(lit.works).toHaveLength(2);
    const merged = applyMetadata(lit, new Map([["doi:10.1038/s41597-022-01899-x", { title: "MIMIC-IV, a freely accessible electronic health record dataset.", source: "Crossref" }]]));
    expect(merged.works.map((w) => w.key)).toEqual(["doi:10.1038/s41597-022-01899-x"]);
  });

  it("does not merge short titles", () => {
    const lit = collectWorks(
      { tasks: {}, datasets: { d: { data: { refs: "@misc{a, title={MIMIC-IV}}", entity: { metadata: { links: ["https://doi.org/10.13026/x"] } } } } }, models: {} },
      { benchmarks: [], task_sources: {} },
    );
    expect(applyMetadata(lit, new Map([["doi:10.13026/x", { title: "MIMIC-IV", source: "DataCite" }]])).works).toHaveLength(2);
  });
});

describe("refs.bib entries without a link", () => {
  const model = (refs: string, links: string[]) => ({ data: { refs, entity: { metadata: { links } } } });
  const lit = collectWorks(
    {
      tasks: {},
      datasets: {},
      models: {
        cehrbert: model(
          "@inproceedings{pang2021cehr, title={CEHR-BERT: Incorporating temporal information}, author={Pang, Chao and Jiang, Xinzhuo}, booktitle={Machine Learning for Health}, year={2021}, organization={PMLR}}",
          ["https://proceedings.mlr.press/v158/pang21a.html"],
        ),
        retain: model(
          "@inproceedings{choi2016retain, title={RETAIN: An Interpretable Predictive Model}, author={Choi, Edward}, booktitle={Advances in Neural Information Processing Systems}, year={2016}}",
          ["https://proceedings.neurips.cc/paper/2016/hash/231141b34c82aa95e48810a9d1b33a79-Abstract.html", "https://github.com/mp2893/retain"],
        ),
        other: model("@article{x, title={A paper nobody links}, author={Doe, J}, year={2020}}", ["https://proceedings.mlr.press/v1/smith19a.html"]),
      },
    },
    { benchmarks: [], task_sources: {} } as unknown as Curated,
  );
  const of = (name: string) => lit.works.filter((w) => w.citations.some((c) => c.by.name === name));

  it("are the same work as the entity's proceedings link they describe (PMLR: first author and year)", () => {
    const ws = of("cehrbert");
    expect(ws).toHaveLength(1);
    expect(ws[0].url).toBe("https://proceedings.mlr.press/v158/pang21a.html");
    expect(ws[0].meta).toMatchObject({ title: "CEHR-BERT: Incorporating temporal information", year: 2021, source: "bib" });
  });

  it("match a NeurIPS proceedings link by year and venue", () => {
    const ws = of("retain").filter((w) => w.kind === "paper");
    expect(ws).toHaveLength(1);
    expect(ws[0].url).toContain("proceedings.neurips.cc");
    expect(ws[0].meta.title).toBe("RETAIN: An Interpretable Predictive Model");
  });

  it("otherwise link to a search for their title, so they are still clickable", () => {
    const w = of("other").find((x) => x.meta.title === "A paper nobody links")!;
    expect(w.url).toBe("https://scholar.google.com/scholar?q=%22A%20paper%20nobody%20links%22");
    expect(of("other")).toHaveLength(2);
  });
});
