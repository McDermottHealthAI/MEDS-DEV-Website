import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { resolveConfig } from "./config";
import { fixtureFetcher } from "./fixtures";
import benchmarkTasks from "../fixtures/entities_tasks_benchmarks.json";
import {
  benchmarkMembers,
  benchmarkTags,
  bibLink,
  checkBenchmarkTags,
  checkCuratedNames,
  coverageCounts,
  entityPapers,
  parseBibtex,
  parseCurated,
  searchBenchmark,
  shortAuthors,
  textMatch,
} from "./papers";
import type { Registry } from "./types";
import { loadAll } from "./sources";

describe("parseBibtex", () => {
  it("reads nested braces, quoted values, bare numbers and several entries", () => {
    const entries = parseBibtex(`
@article{johnson2023mimic,
  title={{MIMIC-IV}, a freely accessible electronic health record dataset},
  author={Johnson, Alistair EW and Bulgarelli, Lucas and others},
  journal = "Scientific data",
  year=2023,
  doi = {10.1038/s41597-022-01899-x}
}
@comment{ignored,}
@misc{x, title = {Only a title}, eprint = {2307.02028}}`);
    expect(entries.map((e) => e.key)).toEqual(["johnson2023mimic", "x"]);
    expect(entries[0].fields).toMatchObject({
      title: "MIMIC-IV, a freely accessible electronic health record dataset",
      journal: "Scientific data",
      year: "2023",
    });
    expect(shortAuthors(entries[0].fields.author)).toBe("Johnson et al.");
    expect(bibLink(entries[0])).toBe("https://doi.org/10.1038/s41597-022-01899-x");
    expect(bibLink(entries[1])).toBe("https://arxiv.org/abs/2307.02028");
  });

  it("undoes LaTeX escapes", () => {
    const [e] = parseBibtex("@misc{a, title = {ALOTT\\_MEDS: R\\&D at 50\\%}, pages = {1--9}}");
    expect(e.fields).toEqual({ title: "ALOTT_MEDS: R&D at 50%", pages: "1–9" });
  });

  it("shortens author lists", () => {
    expect(shortAuthors("Pang, Chao")).toBe("Pang");
    expect(shortAuthors("Pang, Chao and Jiang, Xinzhuo")).toBe("Pang & Jiang");
    expect(shortAuthors("Chao Pang and Xinzhuo Jiang and Karthik Natarajan")).toBe("Pang et al.");
    expect(shortAuthors(undefined)).toBe("");
  });
});

const YAML = `
benchmarks:
  - id: demo
    name: DEMO
    title: A demo benchmark
    url: https://example.org
    meds_dev_datasets: [MIMIC-IV, NotADataset]
    tasks:
      - {name: Mortality, status: related, meds_dev_tasks: [mortality/in_icu/first_24h]}
      - {name: Anemia, status: equivalent}
      - {name: Lupus, status: in_development, meds_dev_tasks: [some/dev/task], link: https://github.com/o/r/pull/1}
      - {name: Early, status: in_development, meds_dev_tasks: [mortality/in_icu/first_24h]}
      - {name: Typo, status: done, meds_dev_tasks: [not/a/task]}
  - {id: broken, name: Broken}
task_sources:
  mortality/in_icu/first_24h:
    - {title: A paper, url: https://example.org/paper}
  not/a/task:
    - {title: Missing url}
`;

describe("parseCurated", () => {
  it("keeps what it can and reports the rest", () => {
    const { curated, problems } = parseCurated(YAML);
    expect(curated.benchmarks.map((b) => b.id)).toEqual(["demo"]);
    expect(curated.benchmarks[0].verified).toBe(false);
    expect(coverageCounts(curated.benchmarks[0])).toEqual({ equivalent: 1, related: 1, in_development: 2, missing: 1 });
    expect(problems).toEqual([
      'benchmarks[0] (demo), task "Anemia": status "equivalent" but no meds_dev_tasks',
      'benchmarks[0] (demo), task "Typo": status "done" is not one of equivalent, related, in_development, missing',
      "benchmarks[1] (broken): needs id, name, title and url",
      'task_sources["not/a/task"][0]: needs title and url',
    ]);
  });

  it("reports invalid YAML instead of throwing", () => {
    expect(parseCurated("benchmarks: [").problems[0]).toMatch(/not valid YAML/);
  });

  it("flags names MEDS-DEV does not register", async () => {
    const cfg = resolveConfig("");
    const { registry } = await loadAll(cfg, { fetcher: fixtureFetcher(cfg), dropped: [], devServer: false });
    const { curated } = parseCurated(YAML);
    expect(checkCuratedNames(curated, registry)).toEqual([
      'DEMO: dataset "NotADataset" is not registered in MEDS-DEV',
      'DEMO, task "Early": "mortality/in_icu/first_24h" is now released in MEDS-DEV; update its status to equivalent or related',
      'DEMO, task "Typo": MEDS-DEV task "not/a/task" is not registered',
      'task_sources: "not/a/task" is not a registered MEDS-DEV task',
    ]);
  });
});

describe("the shipped benchmarks.yaml", () => {
  it("parses without problems and only names registered MEDS-DEV datasets", async () => {
    const text = readFileSync(resolve(import.meta.dirname, "../content/benchmarks.yaml"), "utf8");
    const { curated, problems } = parseCurated(text);
    expect(problems).toEqual([]);
    const cfg = resolveConfig("");
    const { registry } = await loadAll(cfg, { fetcher: fixtureFetcher(cfg), dropped: [], devServer: false });
    const unknown = curated.benchmarks.flatMap((b) => b.meds_dev_datasets).filter((d) => !registry.datasets.has(d));
    expect(unknown).toEqual([]);
  });

  it("only names registered MEDS-DEV tasks, and agrees with MEDS-DEV's benchmark tags", async () => {
    // entities_tasks_benchmarks.json: every MEDS-DEV task this file names or that MEDS-DEV tags with a benchmark,
    // with its metadata.benchmarks, collated from MEDS-DEV (Medical-Event-Data-Standard/MEDS-DEV#421).
    const text = readFileSync(resolve(import.meta.dirname, "../content/benchmarks.yaml"), "utf8");
    const { curated } = parseCurated(text);
    const cfg = resolveConfig("");
    const { registry: base } = await loadAll(cfg, { fetcher: fixtureFetcher(cfg), dropped: [], devServer: false });
    const registry: Registry = {
      ...base,
      tasks: new Set([...base.tasks, ...Object.keys(benchmarkTasks)]),
      raw: { datasets: base.raw?.datasets, models: base.raw?.models, tasks: { ...(base.raw?.tasks as object), ...benchmarkTasks } },
    };
    expect(checkCuratedNames(curated, registry)).toEqual([]);
    expect(checkBenchmarkTags(curated, registry)).toEqual([]);
    const members = benchmarkMembers(curated, registry);
    expect(members.source).toBe("tags");
    expect(Object.fromEntries([...members.tasks].map(([id, tasks]) => [id, tasks.length]))).toEqual({ ehrshot: 24, inspect: 7, fomoh: 7 });
  });

  it("falls back to its equivalent tasks while MEDS-DEV publishes no tags", async () => {
    const text = readFileSync(resolve(import.meta.dirname, "../content/benchmarks.yaml"), "utf8");
    const { curated } = parseCurated(text);
    const cfg = resolveConfig("");
    const { registry } = await loadAll(cfg, { fetcher: fixtureFetcher(cfg), dropped: [], devServer: false });
    const members = benchmarkMembers(curated, registry);
    expect(members.source).toBe("curated");
    expect(members.tasks.get("inspect")).toContain("readmission/after_ctpa/30d");
    expect(members.tasks.get("fomoh")).not.toContain("mortality/in_hospital/first_48h");
    expect(checkBenchmarkTags(curated, registry)).toEqual([]);
  });
});

describe("benchmark tags (a task's metadata.benchmarks in MEDS-DEV)", () => {
  const task = (benchmarks?: unknown) => ({ data: { type: "task", entity: { metadata: { description: "d", benchmarks } } } });
  const tasks = {
    "lab/b": task(["ehrshot"]),
    "lab/a": task(["ehrshot", "fomoh", "ehrshot"]),
    "los/x": task(["nope"]),
    "los/y": task("ehrshot"),
    "los/z": task(),
    mortality: { data: { type: "task" }, children: ["los/z"] },
  };
  const registry: Registry = {
    loaded: true,
    datasets: new Set(),
    tasks: new Set(["lab/a", "lab/b", "los/x", "los/y", "los/z"]),
    models: new Set(),
    raw: { datasets: {}, tasks, models: {} },
  };

  it("collects each benchmark's tasks from the tags", () => {
    expect(benchmarkTags(registry.raw)).toEqual(
      new Map([
        ["ehrshot", ["lab/a", "lab/b"]],
        ["fomoh", ["lab/a"]],
        ["nope", ["los/x"]],
      ]),
    );
    expect(benchmarkTags(undefined)).toEqual(new Map());
  });

  const curatedYaml = `
benchmarks:
  - id: ehrshot
    name: EHRSHOT
    title: t
    url: https://example.org
    tasks:
      - {name: A, status: equivalent, meds_dev_tasks: [lab/a]}
      - {name: B, status: related, meds_dev_tasks: [lab/b]}
      - {name: Z, status: equivalent, meds_dev_tasks: [los/z]}
      - {name: Gone, status: equivalent, meds_dev_tasks: [not/registered]}
  - {id: fomoh, name: FoMoH, title: t, url: https://example.org, tasks: [{name: A, status: equivalent, meds_dev_tasks: [lab/a]}]}
`;

  it("reports where the tags and benchmarks.yaml disagree", () => {
    const { curated } = parseCurated(curatedYaml);
    expect(checkBenchmarkTags(curated, registry)).toEqual([
      'MEDS-DEV tags "los/x" with benchmark "nope", which benchmarks.yaml does not describe',
      'EHRSHOT: MEDS-DEV tags "lab/b" with "ehrshot", but no paper task lists it as equivalent',
      'EHRSHOT: "los/z" is listed as equivalent, but MEDS-DEV does not tag it with "ehrshot" (metadata.benchmarks)',
    ]);
    expect(checkBenchmarkTags(curated, { ...registry, loaded: false })).toEqual([]);
  });

  it("takes each suite's tasks from the tags, from the equivalent mapping while nothing is tagged", () => {
    const { curated } = parseCurated(curatedYaml);
    expect(benchmarkMembers(curated, registry)).toEqual({ source: "tags", tasks: benchmarkTags(registry.raw) });
    const untagged: Registry = { ...registry, raw: { datasets: {}, tasks: { "los/z": task() }, models: {} } };
    expect(benchmarkMembers(curated, untagged)).toEqual({
      source: "curated",
      tasks: new Map([
        ["ehrshot", ["lab/a", "los/z", "not/registered"]],
        ["fomoh", ["lab/a"]],
      ]),
    });
    expect(checkBenchmarkTags(curated, untagged)).toEqual([]);
    expect(benchmarkMembers(curated, { ...registry, loaded: false })).toEqual({ source: "none", tasks: new Map() });
  });
});

describe("entityPapers", () => {
  it("collects refs.bib and links per entity from the manifests", async () => {
    const cfg = resolveConfig("");
    const { registry } = await loadAll(cfg, { fetcher: fixtureFetcher(cfg), dropped: [], devServer: false });
    const papers = entityPapers(registry.raw, cfg.repo);
    const byName = Object.fromEntries(papers.map((p) => [`${p.kind}:${p.name}`, p]));
    expect(byName["dataset:MIMIC-IV"].refs.length).toBeGreaterThan(0);
    expect(byName["model:cehrbert"].refs.length).toBeGreaterThan(0);
    expect(byName["model:meds_tab/tiny"].links).toEqual(["https://arxiv.org/abs/2411.00200"]);
    expect(byName["dataset:MIMIC-IV"].sourceUrl).toBe(
      "https://github.com/Medical-Event-Data-Standard/MEDS-DEV/tree/main/src/MEDS_DEV/datasets/MIMIC-IV",
    );
  });
});

describe("searching the Benchmarks & papers page", () => {
  const b = parseCurated(`
benchmarks:
  - id: x
    name: EHRSHOT
    title: A few-shot benchmark
    url: https://example.org/x
    tasks:
      - name: Anemia
        definition: low hemoglobin
        status: related
        meds_dev_tasks: [abnormal_lab/cbc/anemia/first_24h]
      - name: Long LOS
        status: missing
`).curated.benchmarks[0];

  it("matches case-insensitively in any of the given texts", () => {
    expect(textMatch("HEMO", undefined, "low hemoglobin")).toBe(true);
    expect(textMatch("", "anything")).toBe(true);
    expect(textMatch("zzz", "a", undefined)).toBe(false);
  });

  it("keeps a benchmark's matching tasks, or all of them when the benchmark itself matches", () => {
    expect(searchBenchmark(b, "")).toEqual({ show: true, tasks: b.tasks });
    expect(searchBenchmark(b, "hemoglobin").tasks.map((t) => t.name)).toEqual(["Anemia"]);
    expect(searchBenchmark(b, "cbc/anemia").tasks.map((t) => t.name)).toEqual(["Anemia"]);
    expect(searchBenchmark(b, "few-shot")).toEqual({ show: true, tasks: b.tasks });
    expect(searchBenchmark(b, "nothing here")).toEqual({ show: false, tasks: [] });
  });
});
