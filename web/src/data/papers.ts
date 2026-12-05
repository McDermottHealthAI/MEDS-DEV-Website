/**
 * Papers and benchmarks for the "Benchmarks & papers" view.
 *
 * Two sources:
 * - automatic: the `refs` (a dataset's or model's `refs.bib`) and `metadata.links` that MEDS-DEV
 *   publishes in `_web/entities/*.json`;
 * - curated: `src/content/benchmarks.yaml` in this repo, mapping prior benchmark suites (and the papers
 *   MEDS-DEV tasks come from) to MEDS-DEV's tasks and datasets. It is checked against MEDS-DEV's registry
 *   so a renamed or removed task shows up as a problem instead of a dead link.
 *
 * Which MEDS-DEV tasks belong to a benchmark comes from MEDS-DEV itself: a task lists the ids of the
 * benchmarks whose task it implements in its `metadata.benchmarks` (e.g. `[ehrshot]`), and `benchmarkMembers`
 * collects them (falling back to the curated `equivalent` mapping while MEDS-DEV publishes no tags).
 * `checkBenchmarkTags` reports where the tags and the curated mapping disagree.
 */
import { parse as parseYaml } from "yaml";
import type { Registry } from "./types";

// ---------------------------------------------------------------------------------------------------
// BibTeX

export interface BibEntry {
  type: string;
  key: string;
  fields: Record<string, string>;
}

/** Reads a field value starting at `i`: `{...}` (nested), `"..."`, or a bare word. */
function readValue(s: string, i: number): [string, number] {
  if (s[i] === "{") {
    let depth = 0;
    let j = i;
    for (; j < s.length; j++) {
      if (s[j] === "{") depth++;
      else if (s[j] === "}" && --depth === 0) break;
    }
    return [s.slice(i + 1, j), j + 1];
  }
  if (s[i] === '"') {
    const j = s.indexOf('"', i + 1);
    return [s.slice(i + 1, j < 0 ? s.length : j), j < 0 ? s.length : j + 1];
  }
  const m = /^[^,}\s]+/.exec(s.slice(i));
  return [m ? m[0] : "", i + (m ? m[0].length : 0)];
}

/** Drops grouping braces and undoes common LaTeX escapes (\_, \&, \%, --). */
const clean = (v: string) =>
  v
    .replace(/[{}]/g, "")
    .replace(/\\([_&%$#])/g, "$1")
    .replace(/---?/g, "–")
    .replace(/\s+/g, " ")
    .trim();

/**
 * A minimal, forgiving BibTeX reader: enough for titles, authors, years, venues, DOIs and URLs.
 * Entries it cannot read are skipped rather than throwing.
 */
export function parseBibtex(text: string): BibEntry[] {
  const out: BibEntry[] = [];
  const head = /@(\w+)\s*\{\s*([^,\s]*)\s*,/g;
  let m: RegExpExecArray | null;
  while ((m = head.exec(text))) {
    const fields: Record<string, string> = {};
    let i = head.lastIndex;
    while (i < text.length) {
      const f = /^\s*,?\s*([\w-]+)\s*=\s*/.exec(text.slice(i));
      if (!f) break;
      i += f[0].length;
      const [value, next] = readValue(text, i);
      fields[f[1].toLowerCase()] = clean(value);
      i = next;
    }
    head.lastIndex = Math.max(head.lastIndex, i);
    if (m[1].toLowerCase() !== "comment") out.push({ type: m[1].toLowerCase(), key: m[2], fields });
  }
  return out;
}

/** "Johnson, Alistair and Pollard, Tom and others" -> "Johnson et al."; one or two authors in full. */
export function shortAuthors(authors: string | undefined): string {
  if (!authors) return "";
  const names = authors.split(/\s+and\s+/).map((a) => (a.includes(",") ? a.split(",")[0] : a.split(" ").at(-1) ?? a).trim());
  const real = names.filter((n) => n.toLowerCase() !== "others");
  if (real.length === 0) return "";
  if (real.length === 1 && names.length === 1) return real[0];
  if (real.length === 2 && names.length === 2) return `${real[0]} & ${real[1]}`;
  return `${real[0]} et al.`;
}

/** The best link for an entry: DOI, then URL, then eprint (arXiv). */
export function bibLink(e: BibEntry): string | undefined {
  const { doi, url, eprint } = e.fields;
  if (doi) return doi.startsWith("http") ? doi : `https://doi.org/${doi}`;
  if (url) return url;
  if (eprint && /^\d{4}\.\d{4,5}/.test(eprint)) return `https://arxiv.org/abs/${eprint}`;
  return undefined;
}

// ---------------------------------------------------------------------------------------------------
// Papers from MEDS-DEV's entity manifests

export type PaperEntityKind = "dataset" | "model" | "task";

export interface EntityPapers {
  kind: PaperEntityKind;
  name: string;
  description?: string;
  refs: BibEntry[];
  links: string[];
  /** The entity's folder in the MEDS-DEV repository. */
  sourceUrl: string;
}

const rec = (x: unknown): Record<string, unknown> =>
  typeof x === "object" && x !== null && !Array.isArray(x) ? (x as Record<string, unknown>) : {};

/** Every entity (or category) with a `refs.bib` or links, per kind, sorted by name. */
export function entityPapers(raw: Registry["raw"], repo: string): EntityPapers[] {
  if (!raw) return [];
  const kinds: [PaperEntityKind, unknown][] = [
    ["dataset", raw.datasets],
    ["model", raw.models],
    ["task", raw.tasks],
  ];
  const out: EntityPapers[] = [];
  for (const [kind, manifest] of kinds) {
    for (const [name, node] of Object.entries(rec(manifest)).sort(([a], [b]) => a.localeCompare(b))) {
      const data = rec(rec(node).data);
      const metadata = rec(rec(data.entity).metadata);
      const refs = typeof data.refs === "string" ? parseBibtex(data.refs) : [];
      const links = (Array.isArray(metadata.links) ? metadata.links : []).filter((l): l is string => typeof l === "string");
      if (!refs.length && !links.length) continue;
      out.push({
        kind,
        name,
        description: typeof metadata.description === "string" ? metadata.description : undefined,
        refs,
        links,
        sourceUrl: `https://github.com/${repo}/tree/main/src/MEDS_DEV/${kind}s/${name}`,
      });
    }
  }
  return out;
}

// ---------------------------------------------------------------------------------------------------
// The curated file

/** How a benchmark task relates to MEDS-DEV. */
export const COVERAGE = {
  equivalent: "A MEDS-DEV task implements this task's definition",
  related: "A MEDS-DEV task predicts the same outcome, with a different cohort, prediction time or window",
  in_development: "A task exists on MEDS-DEV's dev branch or in an open pull request, but is not released yet",
  missing: "No MEDS-DEV task yet",
} as const;
export type Coverage = keyof typeof COVERAGE;

export interface BenchmarkTask {
  name: string;
  category?: string;
  definition?: string;
  status: Coverage;
  meds_dev_tasks: string[];
  note?: string;
  /** Where an unreleased task lives (a pull request or a file on the dev branch). */
  link?: string;
}

export interface Benchmark {
  id: string;
  name: string;
  title: string;
  authors?: string;
  year?: number;
  venue?: string;
  url: string;
  code?: string;
  website?: string;
  summary?: string;
  meds_dev_datasets: string[];
  /** False until a maintainer has checked the task mapping; the page says so. */
  verified: boolean;
  tasks: BenchmarkTask[];
}

export interface TaskSource {
  title: string;
  url: string;
  note?: string;
}

export interface Curated {
  benchmarks: Benchmark[];
  task_sources: Record<string, TaskSource[]>;
}

const str = (x: unknown): string | undefined => (typeof x === "string" && x.trim() ? x.trim() : undefined);
const strList = (x: unknown): string[] => (Array.isArray(x) ? x.filter((v): v is string => typeof v === "string") : []);

/**
 * Parses `benchmarks.yaml`. Never throws: anything malformed becomes a message in `problems`, which
 * the debug panel lists, and the rest of the file is still shown.
 */
export function parseCurated(text: string): { curated: Curated; problems: string[] } {
  const problems: string[] = [];
  let doc: unknown;
  try {
    doc = parseYaml(text);
  } catch (e) {
    return { curated: { benchmarks: [], task_sources: {} }, problems: [`benchmarks.yaml is not valid YAML: ${(e as Error).message}`] };
  }
  const root = rec(doc);
  const benchmarks: Benchmark[] = [];
  (Array.isArray(root.benchmarks) ? root.benchmarks : []).forEach((b: unknown, i: number) => {
    const o = rec(b);
    const where = `benchmarks[${i}]${str(o.id) ? ` (${o.id})` : ""}`;
    const id = str(o.id);
    const name = str(o.name);
    const title = str(o.title);
    const url = str(o.url);
    if (!id || !name || !title || !url) {
      problems.push(`${where}: needs id, name, title and url`);
      return;
    }
    const tasks: BenchmarkTask[] = [];
    (Array.isArray(o.tasks) ? o.tasks : []).forEach((t: unknown, j: number) => {
      const to = rec(t);
      const tname = str(to.name);
      const status = str(to.status) ?? "missing";
      if (!tname) {
        problems.push(`${where}.tasks[${j}]: needs a name`);
        return;
      }
      if (!(status in COVERAGE)) problems.push(`${where}, task "${tname}": status "${status}" is not one of ${Object.keys(COVERAGE).join(", ")}`);
      const meds = strList(to.meds_dev_tasks);
      if (status !== "missing" && status in COVERAGE && !meds.length)
        problems.push(`${where}, task "${tname}": status "${status}" but no meds_dev_tasks`);
      tasks.push({
        name: tname,
        category: str(to.category),
        definition: str(to.definition),
        status: (status in COVERAGE ? status : "missing") as Coverage,
        meds_dev_tasks: meds,
        note: str(to.note),
        link: str(to.link),
      });
    });
    benchmarks.push({
      id,
      name,
      title,
      url,
      authors: str(o.authors),
      year: typeof o.year === "number" ? o.year : undefined,
      venue: str(o.venue),
      code: str(o.code),
      website: str(o.website),
      summary: str(o.summary),
      meds_dev_datasets: strList(o.meds_dev_datasets),
      verified: o.verified === true,
      tasks,
    });
  });

  const task_sources: Record<string, TaskSource[]> = {};
  for (const [task, list] of Object.entries(rec(root.task_sources))) {
    task_sources[task] = (Array.isArray(list) ? list : []).flatMap((s: unknown, i: number) => {
      const so = rec(s);
      const title = str(so.title);
      const url = str(so.url);
      if (!title || !url) {
        problems.push(`task_sources["${task}"][${i}]: needs title and url`);
        return [];
      }
      return [{ title, url, note: str(so.note) }];
    });
  }
  return { curated: { benchmarks, task_sources }, problems };
}

/** Names in the curated file that MEDS-DEV's registry does not know (empty until the registry loads). */
export function checkCuratedNames(c: Curated, reg: Registry): string[] {
  if (!reg.loaded) return [];
  const problems: string[] = [];
  for (const b of c.benchmarks) {
    for (const d of b.meds_dev_datasets)
      if (!reg.datasets.has(d)) problems.push(`${b.name}: dataset "${d}" is not registered in MEDS-DEV`);
    for (const t of b.tasks)
      for (const mt of t.meds_dev_tasks) {
        const released = reg.tasks.has(mt);
        if (t.status === "in_development" && released)
          problems.push(`${b.name}, task "${t.name}": "${mt}" is now released in MEDS-DEV; update its status to equivalent or related`);
        if (t.status !== "in_development" && !released)
          problems.push(`${b.name}, task "${t.name}": MEDS-DEV task "${mt}" is not registered`);
      }
  }
  for (const task of Object.keys(c.task_sources))
    if (!reg.tasks.has(task)) problems.push(`task_sources: "${task}" is not a registered MEDS-DEV task`);
  return problems;
}

export function coverageCounts(b: Benchmark): Record<Coverage, number> {
  const out: Record<Coverage, number> = { equivalent: 0, related: 0, in_development: 0, missing: 0 };
  for (const t of b.tasks) out[t.status]++;
  return out;
}

/** Case-insensitive substring search over any of `texts`; an empty query matches everything. */
export const textMatch = (q: string, ...texts: (string | undefined)[]) =>
  !q.trim() || texts.some((t) => t?.toLowerCase().includes(q.trim().toLowerCase()));

/**
 * What to show of a benchmark for a search: every task when the query is empty or matches the
 * benchmark itself (name, title, authors, summary, datasets), otherwise only its matching tasks.
 */
export function searchBenchmark(b: Benchmark, q: string): { show: boolean; tasks: BenchmarkTask[] } {
  if (textMatch(q, b.name, b.title, b.authors, b.summary, b.venue, ...b.meds_dev_datasets)) return { show: true, tasks: b.tasks };
  const tasks = b.tasks.filter((t) => textMatch(q, t.name, t.category, t.definition, t.note, ...t.meds_dev_tasks));
  return { show: tasks.length > 0, tasks };
}

// ---------------------------------------------------------------------------------------------------
// Benchmark membership: MEDS-DEV's tags

/**
 * The MEDS-DEV tasks tagged with each benchmark, by benchmark id: every task whose `metadata.benchmarks` lists
 * the id, sorted by name.
 */
export function benchmarkTags(raw: Registry["raw"]): Map<string, string[]> {
  const out = new Map<string, string[]>();
  for (const [name, node] of Object.entries(rec(raw?.tasks)).sort(([a], [b]) => a.localeCompare(b))) {
    const metadata = rec(rec(rec(rec(node).data).entity).metadata);
    for (const id of new Set(strList(metadata.benchmarks))) out.set(id, [...(out.get(id) ?? []), name]);
  }
  return out;
}

/** The MEDS-DEV tasks of each benchmark, and where that list comes from. */
export interface BenchmarkMembers {
  /**
   * - `tags`: MEDS-DEV's `metadata.benchmarks` tags;
   * - `curated`: MEDS-DEV publishes no tags yet (its entities predate them), so the tasks `benchmarks.yaml` lists
   *   as `equivalent`;
   * - `none`: the registry has not loaded.
   */
  source: "tags" | "curated" | "none";
  /** Benchmark id -> MEDS-DEV task names, sorted. */
  tasks: Map<string, string[]>;
}

/** Each benchmark's MEDS-DEV tasks: from MEDS-DEV's tags, or from `benchmarks.yaml` while no task is tagged. */
export function benchmarkMembers(c: Curated, reg: Registry): BenchmarkMembers {
  if (!reg.loaded) return { source: "none", tasks: new Map() };
  const tags = benchmarkTags(reg.raw);
  if (tags.size) return { source: "tags", tasks: tags };
  const tasks = new Map(
    c.benchmarks.map((b) => [b.id, [...new Set(b.tasks.filter((t) => t.status === "equivalent").flatMap((t) => t.meds_dev_tasks))].sort()]),
  );
  return { source: "curated", tasks };
}

/**
 * Where MEDS-DEV's benchmark tags and `benchmarks.yaml` disagree: a tag naming a benchmark the file does not
 * describe, a tagged task that no paper task lists as `equivalent`, and a registered task listed as `equivalent`
 * but not tagged. Empty until the registry loads, and while MEDS-DEV publishes no tags at all.
 */
export function checkBenchmarkTags(c: Curated, reg: Registry): string[] {
  if (!reg.loaded) return [];
  const tags = benchmarkTags(reg.raw);
  if (!tags.size) return [];
  const problems: string[] = [];
  const ids = new Set(c.benchmarks.map((b) => b.id));
  for (const [id, tasks] of tags)
    if (!ids.has(id))
      problems.push(`MEDS-DEV tags ${tasks.map((t) => `"${t}"`).join(", ")} with benchmark "${id}", which benchmarks.yaml does not describe`);
  for (const b of c.benchmarks) {
    const tagged = new Set(tags.get(b.id) ?? []);
    const equivalent = new Set(b.tasks.filter((t) => t.status === "equivalent").flatMap((t) => t.meds_dev_tasks));
    for (const t of tagged)
      if (!equivalent.has(t)) problems.push(`${b.name}: MEDS-DEV tags "${t}" with "${b.id}", but no paper task lists it as equivalent`);
    for (const t of equivalent)
      if (reg.tasks.has(t) && !tagged.has(t))
        problems.push(`${b.name}: "${t}" is listed as equivalent, but MEDS-DEV does not tag it with "${b.id}" (metadata.benchmarks)`);
  }
  return problems;
}
