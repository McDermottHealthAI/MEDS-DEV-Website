/**
 * One way to read every literature and resource reference MEDS-DEV makes, for the "Benchmarks & papers" view
 * and the references on task, dataset and model pages.
 *
 * Sources, all read the same way:
 * - each task's, dataset's and model's `metadata.links` and `refs.bib` in MEDS-DEV's `_web/entities/*.json`;
 * - `task_sources` and the benchmark suites (paper, code) in `src/content/benchmarks.yaml`.
 *
 * `identify` turns any link into a work key (an arXiv id, DOI, PubMed Central or PubMed id, PhysioNet project,
 * PMLR or NeurIPS paper, GitHub repository, PyPI package, or else the page) plus the place it points at (a
 * page, table, section, or file and lines). `collectWorks` groups every citation by work, so a paper lists all
 * the tasks that come from it and where in it each is defined. A benchmark suite's code repository is filed
 * under its paper. `resolveMetadata` looks titles, authors, years and venues up where a free API allows it
 * from a browser (DataCite for arXiv and PhysioNet DOIs, Crossref for other DOIs, NCBI and then Europe PMC
 * for PubMed Central and PubMed), and `applyMetadata` merges works that turn out to be the same (a PMC article and its
 * DOI, a PhysioNet page and its DOI).
 */
import { parseBibtex, type BibEntry, type Curated } from "./papers";

export type WorkKind = "paper" | "preprint" | "dataset" | "code" | "package" | "web";

export interface Ident {
  /** Stable id of the work, e.g. `arxiv:2604.18570`, `doi:10.1038/x`, `github:owner/repo`. */
  key: string;
  kind: WorkKind;
  /** The work's canonical page. */
  url: string;
  /** Shown until the title is known. */
  label: string;
  /** Where in the work the link points: "p. 56", "Appendix C, Table 7", "labelers/ehrshot.py, line 391". */
  location?: string;
  /** "v2" for arXiv, "3.1" for PhysioNet. */
  version?: string;
}

const ARXIV_DOI = /^10\.48550\/arxiv\.(.+)$/i;
const doiIdent = (doi: string, location?: string): Ident => {
  const d = decodeURIComponent(doi).replace(/[.,;]+$/, "").toLowerCase();
  const arxiv = ARXIV_DOI.exec(d);
  if (arxiv) return arxivIdent(arxiv[1], undefined, location);
  return { key: `doi:${d}`, kind: "paper", url: `https://doi.org/${d}`, label: `doi:${d}`, location };
};
const arxivIdent = (id: string, version?: string, location?: string): Ident => ({
  key: `arxiv:${id}`,
  kind: "preprint",
  url: `https://arxiv.org/abs/${id}`,
  label: `arXiv:${id}`,
  location,
  version,
});

/** A URL fragment as a place in a document. */
function fragmentLocation(fragment: string): string | undefined {
  const f = decodeURIComponent(fragment.replace(/^#/, ""));
  if (!f) return undefined;
  const page = /(?:^|&)page=(\d+)/.exec(f);
  if (page) return `p. ${page[1]}`;
  // arXiv HTML (LaTeXML) anchors: S4.SS2, A3.T7, A2.SS6, T1, F2.
  if (/^(?:[ASTF]\d+|SS\d+)(?:\.(?:SS|SSS|T|F|S)\d+)*$/.test(f)) {
    const parts: string[] = [];
    for (const tok of f.split(".")) {
      const m = /^(A|S|SS|SSS|T|F)(\d+)$/.exec(tok)!;
      const n = Number(m[2]);
      if (m[1] === "A") parts.push(`Appendix ${String.fromCharCode(64 + n)}`);
      else if (m[1] === "S") parts.push(`Section ${n}`);
      else if (m[1] === "SS" || m[1] === "SSS") parts[parts.length - 1] = parts.length ? `${parts.at(-1)}.${n}` : `Section ${n}`;
      else parts.push(`${m[1] === "T" ? "Table" : "Figure"} ${n}`);
    }
    return parts.join(", ");
  }
  const sec = /^Sec(\d+)$/i.exec(f);
  if (sec) return `Section ${sec[1]}`;
  return `#${f}`;
}

/** Any link as a work and the place in it. Never throws: unknown links are their own work. */
export function identify(href: string): Ident {
  let u: URL;
  try {
    u = new URL(href.trim());
  } catch {
    return { key: `url:${href}`, kind: "web", url: href, label: href };
  }
  const host = u.hostname.replace(/^www\./, "").toLowerCase();
  const path = u.pathname;
  const loc = fragmentLocation(u.hash);
  let m: RegExpExecArray | null;

  if (host === "arxiv.org" || host === "export.arxiv.org") {
    m = /^\/(?:abs|pdf|html)\/(\d{4}\.\d{4,5}|[a-z-]+(?:\.[A-Z]{2})?\/\d{7})(v\d+)?/i.exec(path);
    if (m) return arxivIdent(m[1], m[2], loc);
  }
  if (host === "doi.org" || host === "dx.doi.org") return doiIdent(path.slice(1), loc);
  if ((m = /\/doi\/(?:abs\/|full\/|pdf\/)?(10\.\d{4,9}\/[^?#]+)/.exec(path))) return doiIdent(m[1], loc);
  if (host === "nature.com" && (m = /^\/articles\/([^/?#]+)/.exec(path))) return doiIdent(`10.1038/${m[1]}`, loc);
  if ((host === "pmc.ncbi.nlm.nih.gov" && (m = /^\/articles\/(PMC\d+)/i.exec(path))) || (host === "ncbi.nlm.nih.gov" && (m = /^\/pmc\/articles\/(PMC\d+)/i.exec(path)))) {
    const id = m[1].toUpperCase();
    return { key: `pmc:${id}`, kind: "paper", url: `https://pmc.ncbi.nlm.nih.gov/articles/${id}/`, label: id, location: loc };
  }
  if (host === "pubmed.ncbi.nlm.nih.gov" && (m = /^\/(\d+)/.exec(path)))
    return { key: `pmid:${m[1]}`, kind: "paper", url: `https://pubmed.ncbi.nlm.nih.gov/${m[1]}/`, label: `PMID ${m[1]}`, location: loc };
  if (host === "physionet.org" && (m = /^\/content\/([^/]+)(?:\/([^/]+))?/.exec(path)))
    return { key: `physionet:${m[1]}`, kind: "dataset", url: `https://physionet.org/content/${m[1]}/`, label: `PhysioNet: ${m[1]}`, version: m[2], location: loc };
  if (host === "proceedings.mlr.press" && (m = /^\/(v\d+)\/([^/.]+)/.exec(path)))
    return { key: `pmlr:${m[1]}/${m[2]}`, kind: "paper", url: `https://proceedings.mlr.press/${m[1]}/${m[2]}.html`, label: `PMLR ${m[1]}: ${m[2]}`, location: loc };
  if (host === "proceedings.neurips.cc" && (m = /\/hash\/([0-9a-f]+)-/i.exec(path)))
    return { key: `neurips:${m[1]}`, kind: "paper", url: href.split("#")[0], label: "NeurIPS paper", location: loc };
  if (host === "github.com" && (m = /^\/([^/]+)\/([^/]+)(?:\/(?:blob|tree)\/[^/]+\/(.+))?/.exec(path))) {
    const repo = `${m[1]}/${m[2].replace(/\.git$/, "")}`;
    let location = m[3] ? decodeURIComponent(m[3]) : undefined;
    const lines = /^#L(\d+)(?:-L(\d+))?$/.exec(u.hash);
    if (location && lines) location += lines[2] ? `, lines ${lines[1]}–${lines[2]}` : `, line ${lines[1]}`;
    else if (!location && u.hash) location = loc;
    return { key: `github:${repo.toLowerCase()}`, kind: "code", url: `https://github.com/${repo}`, label: repo, location };
  }
  if (host === "pypi.org" && (m = /^\/project\/([^/]+)/.exec(path)))
    return { key: `pypi:${m[1].toLowerCase()}`, kind: "package", url: `https://pypi.org/project/${m[1]}/`, label: `${m[1]} (PyPI)` };
  const page = `${host}${path.replace(/\/$/, "")}`;
  return { key: `url:${page}`, kind: "web", url: href.split("#")[0], label: page, location: loc };
}

// ---------------------------------------------------------------------------------------------------
// Works and who cites them

export interface WorkMeta {
  title?: string;
  /** Family names, at most three. */
  authors?: string[];
  /** More authors than listed. */
  moreAuthors?: boolean;
  year?: number;
  venue?: string;
  /** "Journal article", "Preprint", "Dataset", "Conference paper", ... */
  type?: string;
  doi?: string;
  /** The landing page the metadata names (a DOI's target). */
  url?: string;
  /** Where the metadata comes from: "bib", "curated", "DataCite", "Crossref", "Europe PMC". */
  source: string;
}

export interface Citer {
  kind: "task" | "dataset" | "model";
  name: string;
}

export interface Citation {
  /** The work cited (after merging). */
  key: string;
  /** The link as written. */
  href: string;
  location?: string;
  version?: string;
  by: Citer;
  /** `link`: metadata.links; `bib`: refs.bib; `curated`: benchmarks.yaml task_sources; `code`: through the paper's code. */
  via: "link" | "bib" | "curated" | "code";
}

export interface Resource {
  key: string;
  url: string;
  label: string;
}

export interface Work {
  key: string;
  kind: WorkKind;
  url: string;
  label: string;
  meta: WorkMeta;
  citations: Citation[];
  /** Ids of the benchmark suites (benchmarks.yaml) this is the paper of. */
  suites: string[];
  /** Companion resources: the suite's code repository. */
  resources: Resource[];
  /** Other keys this work was found under. */
  aliases: string[];
}

export interface Literature {
  works: Work[];
  /** Citations by `kind:name` of the citing entity. */
  byEntity: Map<string, Citation[]>;
}

const rec = (x: unknown): Record<string, unknown> =>
  typeof x === "object" && x !== null && !Array.isArray(x) ? (x as Record<string, unknown>) : {};

function familyNames(names: string[]): Pick<WorkMeta, "authors" | "moreAuthors"> {
  const real = names.map((n) => n.trim()).filter((n) => n && n.toLowerCase() !== "others");
  const more = real.length > 3 || real.length < names.length;
  return { authors: real.slice(0, 3), moreAuthors: more };
}

/** "Smith, Ann" -> "Smith"; "Ann Smith" -> "Smith". */
const bibFamily = (a: string) => (a.includes(",") ? a.split(",")[0] : (a.trim().split(/\s+/).at(-1) ?? a)).trim();

function bibIdent(e: BibEntry): Ident {
  const { doi, eprint, url, title } = e.fields;
  if (doi) return doiIdent(doi.replace(/^https?:\/\/(dx\.)?doi\.org\//, ""));
  if (eprint && /^\d{4}\.\d{4,5}/.test(eprint)) return arxivIdent(eprint.replace(/v\d+$/, ""));
  if (url) return identify(url);
  const slug = (title ?? e.key).toLowerCase().replace(/[^a-z0-9]+/g, "-");
  // Nothing to link to: a search for the title, so the entry is still clickable.
  const search = title ? `https://scholar.google.com/scholar?q=${encodeURIComponent(`"${title}"`)}` : "";
  return { key: `bib:${slug}`, kind: "paper", url: search, label: title ?? e.key };
}

/**
 * Whether `link` (one of an entity's metadata.links) is the proceedings page of bib entry `e`, which has no DOI,
 * eprint or URL of its own: a PMLR page whose id is the first author's family name and the year
 * (proceedings.mlr.press/v158/pang21a.html), or a NeurIPS page of the entry's year for a NeurIPS entry.
 */
export function bibMatchesLink(e: BibEntry, link: string): boolean {
  const year = Number(e.fields.year);
  if (!year) return false;
  const first = bibFamily((e.fields.author ?? "").split(/\s+and\s+/)[0] ?? "")
    .normalize("NFD")
    .replace(/[^a-zA-Z]/g, "")
    .toLowerCase();
  const pmlr = /proceedings\.mlr\.press\/v\d+\/([a-z]+)(\d{2})[a-z]*\.html/i.exec(link);
  if (pmlr) return !!first && pmlr[1].toLowerCase() === first && Number(pmlr[2]) === year % 100;
  const neurips = /(?:proceedings|papers)\.(?:neurips|nips)\.cc\/paper(?:_files)?\/(?:paper\/)?(\d{4})\//i.exec(link);
  const venue = `${e.fields.booktitle ?? ""} ${e.fields.journal ?? ""}`;
  if (neurips) return Number(neurips[1]) === year && /neural information processing|neurips|nips/i.test(venue);
  return false;
}

function bibMeta(e: BibEntry): WorkMeta {
  const f = e.fields;
  return {
    title: f.title,
    ...familyNames((f.author ?? "").split(/\s+and\s+/).filter(Boolean).map(bibFamily)),
    year: f.year ? Number(f.year) || undefined : undefined,
    venue: f.journal ?? f.booktitle ?? f.publisher ?? f.howpublished,
    doi: f.doi?.toLowerCase(),
    source: "bib",
  };
}

/** Every work MEDS-DEV's entities and benchmarks.yaml cite, with who cites it and where. */
export function collectWorks(raw: { datasets: unknown; tasks: unknown; models: unknown } | undefined, curated: Curated): Literature {
  const works = new Map<string, Work>();
  const work = (id: Ident): Work => {
    let w = works.get(id.key);
    if (!w) works.set(id.key, (w = { key: id.key, kind: id.kind, url: id.url, label: id.label, meta: { source: "url" }, citations: [], suites: [], resources: [], aliases: [] }));
    return w;
  };
  const seed = (w: Work, meta: WorkMeta) => {
    if (w.meta.source === "url" || (meta.source === "curated" && w.meta.source === "bib")) w.meta = { ...w.meta, ...meta };
  };
  const cite = (id: Ident, href: string, by: Citer, via: Citation["via"]) =>
    work(id).citations.push({ key: id.key, href, location: id.location, version: id.version, by, via });

  const kinds: [Citer["kind"], unknown][] = [
    ["task", raw?.tasks],
    ["dataset", raw?.datasets],
    ["model", raw?.models],
  ];
  for (const [kind, manifest] of kinds)
    for (const [name, node] of Object.entries(rec(manifest)).sort(([a], [b]) => a.localeCompare(b))) {
      const data = rec(rec(node).data);
      const metadata = rec(rec(data.entity).metadata);
      for (const l of Array.isArray(metadata.links) ? metadata.links : [])
        if (typeof l === "string" && l.trim()) cite(identify(l), l, { kind, name }, "link");
      const links = (Array.isArray(metadata.links) ? metadata.links : []).filter((l): l is string => typeof l === "string");
      if (typeof data.refs === "string")
        for (const parsed of parseBibtex(data.refs)) {
          // An entry without a link of its own is the same work as the proceedings page the entity links, if any.
          const { doi, eprint, url } = parsed.fields;
          const page = doi || eprint || url ? undefined : links.find((l) => bibMatchesLink(parsed, l));
          const e = page ? { ...parsed, fields: { ...parsed.fields, url: page } } : parsed;
          const id = bibIdent(e);
          seed(work(id), bibMeta(e));
          cite(id, id.url, { kind, name }, "bib");
        }
    }
  for (const [task, sources] of Object.entries(curated.task_sources))
    for (const s of sources) {
      const id = identify(s.url);
      seed(work(id), { title: s.title, source: "curated" });
      cite(id, s.url, { kind: "task", name: task }, "curated");
    }

  // A benchmark suite: its paper carries the suite, and its code repository is filed under the paper.
  for (const b of curated.benchmarks) {
    const paper = work(identify(b.url));
    paper.suites.push(b.id);
    seed(paper, {
      title: b.title,
      ...(b.authors ? familyNames(b.authors.split(/\s*,\s*|\s+and\s+/).map((a) => a.replace(/\s+et al\.?$/, "")).map(bibFamily)) : {}),
      ...(b.authors && /et al/.test(b.authors) ? { moreAuthors: true } : {}),
      year: b.year,
      venue: b.venue,
      source: "curated",
    });
    for (const href of [b.code, b.website]) {
      if (!href) continue;
      const id = identify(href);
      if (id.key === paper.key || paper.resources.some((r) => r.key === id.key)) continue;
      paper.resources.push({ key: id.key, url: id.url, label: id.label });
      const companion = works.get(id.key);
      if (companion) {
        for (const c of companion.citations) paper.citations.push({ ...c, key: paper.key, via: "code" });
        paper.aliases.push(id.key);
        works.delete(id.key);
      }
    }
  }
  return finish([...works.values()]);
}

function finish(works: Work[]): Literature {
  const byEntity = new Map<string, Citation[]>();
  for (const w of works) for (const c of w.citations) byEntity.set(`${c.by.kind}:${c.by.name}`, [...(byEntity.get(`${c.by.kind}:${c.by.name}`) ?? []), c]);
  return { works, byEntity };
}

// ---------------------------------------------------------------------------------------------------
// Metadata lookups

export type Parser = "datacite" | "crossref" | "europepmc" | "ncbi";
export interface Lookup {
  url: string;
  parse: Parser;
}

/** DOI prefixes registered with DataCite (not Crossref): arXiv, PhysioNet, Zenodo, Dryad, Figshare, OSF. */
const DATACITE_PREFIXES = ["10.48550", "10.13026", "10.5281", "10.5061", "10.6084", "10.17605"];

/** Where to look a work up from a browser (all of these allow cross-origin requests). */
export function lookupFor(key: string): Lookup[] {
  const [scheme, ...rest] = key.split(":");
  const id = rest.join(":");
  const datacite = (doi: string): Lookup => ({ url: `https://api.datacite.org/dois/${encodeURI(doi)}`, parse: "datacite" });
  const crossref = (doi: string): Lookup => ({ url: `https://api.crossref.org/works/${encodeURI(doi)}`, parse: "crossref" });
  const epmc = (q: string): Lookup => ({
    url: `https://www.ebi.ac.uk/europepmc/webservices/rest/search?query=${encodeURIComponent(q)}&format=json&resultType=lite`,
    parse: "europepmc",
  });
  if (scheme === "arxiv") return [datacite(`10.48550/arxiv.${id}`)];
  if (scheme === "doi") return DATACITE_PREFIXES.some((p) => id.startsWith(`${p}/`)) ? [datacite(id), crossref(id)] : [crossref(id), datacite(id)];
  const ncbi = (db: string, n: string): Lookup => ({ url: `https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esummary.fcgi?db=${db}&id=${n}&retmode=json`, parse: "ncbi" });
  if (scheme === "pmc") return [ncbi("pmc", id.replace(/^PMC/i, "")), epmc(`PMCID:${id}`)];
  if (scheme === "pmid") return [ncbi("pubmed", id), epmc(`EXT_ID:${id} AND SRC:MED`)];
  return [];
}

const camelWords = (s: string) => s.replace(/([a-z])([A-Z])/g, "$1 $2").replace(/^./, (c) => c.toUpperCase()).replace(/ ([A-Z])/g, (_, c: string) => ` ${c.toLowerCase()}`);
const num = (x: unknown) => (typeof x === "number" ? x : typeof x === "string" && /^\d{4}$/.test(x) ? Number(x) : undefined);
const s = (x: unknown) => (typeof x === "string" && x.trim() ? x.trim() : undefined);

export function parseDataCite(json: unknown): WorkMeta | undefined {
  const a = rec(rec(rec(json).data).attributes);
  const title = s(rec((a.titles as unknown[] | undefined)?.[0]).title);
  if (!title) return undefined;
  const creators = (Array.isArray(a.creators) ? a.creators : []).map((c) => s(rec(c).familyName) ?? bibFamily(s(rec(c).name) ?? "")).filter(Boolean);
  const type = s(rec(a.types).resourceTypeGeneral);
  return {
    title,
    ...familyNames(creators),
    year: num(a.publicationYear),
    venue: s(a.publisher),
    type: type && type !== "Text" ? camelWords(type) : undefined,
    doi: s(a.doi)?.toLowerCase(),
    url: s(a.url),
    source: "DataCite",
  };
}

const CROSSREF_TYPES: Record<string, string> = {
  "journal-article": "Journal article",
  "proceedings-article": "Conference paper",
  "posted-content": "Preprint",
  "book-chapter": "Book chapter",
};

export function parseCrossref(json: unknown): WorkMeta | undefined {
  const m = rec(rec(json).message);
  const title = s((m.title as unknown[] | undefined)?.[0]);
  if (!title) return undefined;
  const date = rec(m.issued)["date-parts"] as unknown[][] | undefined;
  const type = s(m.type);
  return {
    title,
    ...familyNames((Array.isArray(m.author) ? m.author : []).map((x) => s(rec(x).family) ?? s(rec(x).name) ?? "")),
    year: num(date?.[0]?.[0]),
    venue: s((m["container-title"] as unknown[] | undefined)?.[0]) ?? s(m.publisher),
    type: type ? (CROSSREF_TYPES[type] ?? camelWords(type.replace(/-(\w)/g, (_, c: string) => c.toUpperCase()))) : undefined,
    doi: s(m.DOI)?.toLowerCase(),
    url: s(m.URL),
    source: "Crossref",
  };
}

export function parseEuropePmc(json: unknown): WorkMeta | undefined {
  const r = rec((rec(rec(json).resultList).result as unknown[] | undefined)?.[0]);
  const title = s(r.title)?.replace(/\.$/, "");
  if (!title) return undefined;
  const authors = (s(r.authorString) ?? "").replace(/\.$/, "").split(/,\s*/).map((a) => a.replace(/\s+[A-Z]{1,3}$/, ""));
  return {
    title,
    ...familyNames(authors.filter(Boolean)),
    year: num(r.pubYear),
    venue: s(r.journalTitle),
    type: "Journal article",
    doi: s(r.doi)?.toLowerCase(),
    source: "Europe PMC",
  };
}

/** NCBI E-utilities esummary (PubMed Central or PubMed): the first record. */
export function parseNcbi(json: unknown): WorkMeta | undefined {
  const result = rec(rec(json).result);
  const uid = (Array.isArray(result.uids) ? result.uids : [])[0];
  return typeof uid === "string" ? ncbiRecord(result[uid]) : undefined;
}

/** Every record of an esummary answer, by id. */
function parseNcbiAll(json: unknown): Map<string, WorkMeta> {
  const result = rec(rec(json).result);
  const out = new Map<string, WorkMeta>();
  for (const uid of Array.isArray(result.uids) ? result.uids : []) {
    const m = typeof uid === "string" ? ncbiRecord(result[uid]) : undefined;
    if (m) out.set(uid as string, m);
  }
  return out;
}

function ncbiRecord(x: unknown): WorkMeta | undefined {
  const r = rec(x);
  const title = s(r.title)?.replace(/\.$/, "");
  if (!title) return undefined;
  const ids = Array.isArray(r.articleids) ? r.articleids.map(rec) : [];
  return {
    title,
    ...familyNames((Array.isArray(r.authors) ? r.authors : []).map((a) => (s(rec(a).name) ?? "").replace(/\s+[A-Z]{1,3}$/, "")).filter(Boolean)),
    year: num(s(r.pubdate)?.slice(0, 4)),
    venue: s(r.source),
    type: "Journal article",
    doi: s(ids.find((i) => i.idtype === "doi")?.value)?.toLowerCase(),
    source: "NCBI",
  };
}

const PARSERS: Record<Parser, (json: unknown) => WorkMeta | undefined> = {
  datacite: parseDataCite,
  crossref: parseCrossref,
  europepmc: parseEuropePmc,
  ncbi: parseNcbi,
};

export interface MetaCache {
  get(key: string): WorkMeta | undefined;
  set(key: string, meta: WorkMeta): unknown;
}

/**
 * Looks up `keys` (those with a lookup and not cached), at most `concurrency` at a time, trying each source in
 * turn. A work no source knows is left out; nothing throws.
 */
export async function resolveMetadata(
  keys: string[],
  { fetchJson, cache, concurrency = 4 }: { fetchJson: (url: string) => Promise<unknown>; cache: MetaCache; concurrency?: number },
): Promise<Map<string, WorkMeta>> {
  const out = new Map<string, WorkMeta>();
  const todo: string[] = [];
  for (const k of new Set(keys)) {
    const hit = cache.get(k);
    if (hit) out.set(k, hit);
    else if (lookupFor(k).length) todo.push(k);
  }
  // NCBI takes many ids in one request (and allows three requests a second without a key): one per database.
  for (const [scheme, db] of [
    ["pmc", "pmc"],
    ["pmid", "pubmed"],
  ] as const) {
    const batch = todo.filter((k) => k.startsWith(`${scheme}:`));
    if (!batch.length) continue;
    const ids = batch.map((k) => k.slice(scheme.length + 1).replace(/^PMC/i, ""));
    try {
      const found = parseNcbiAll(await fetchJson(`https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esummary.fcgi?db=${db}&id=${ids.join(",")}&retmode=json`));
      batch.forEach((k, i) => {
        const meta = found.get(ids[i]);
        if (!meta) return;
        out.set(k, meta);
        cache.set(k, meta);
        todo.splice(todo.indexOf(k), 1);
      });
    } catch {
      // Fall back to one lookup per work below.
    }
  }
  const worker = async () => {
    for (let k = todo.shift(); k !== undefined; k = todo.shift()) {
      for (const l of lookupFor(k).filter((x) => x.parse !== "ncbi")) {
        try {
          const meta = PARSERS[l.parse](await fetchJson(l.url));
          if (meta) {
            out.set(k, meta);
            cache.set(k, meta);
            break;
          }
        } catch {
          // Not found there, or offline: try the next source.
        }
      }
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, concurrency) }, worker));
  return out;
}

const normTitle = (t?: string) => (t ?? "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

const RANK = ["doi", "arxiv", "pmc", "pmid", "pmlr", "neurips", "physionet", "pypi", "github", "url", "bib"];
const rank = (key: string) => {
  const i = RANK.indexOf(key.split(":")[0]);
  return i < 0 ? RANK.length : i;
};
const KIND_OF_TYPE: Record<string, WorkKind> = { Dataset: "dataset", Preprint: "preprint", Software: "code" };

/**
 * Adds looked-up metadata, and merges works the metadata shows are one (a PubMed Central article and its DOI,
 * a DOI and the PhysioNet page it resolves to). The merged work keeps the most canonical key (DOI first).
 */
export function applyMetadata(lit: Literature, metas: Map<string, WorkMeta>): Literature {
  const parent = new Map<string, string>();
  const find = (k: string): string => {
    const p = parent.get(k);
    if (!p || p === k) return k;
    const r = find(p);
    parent.set(k, r);
    return r;
  };
  const union = (a: string, b: string) => {
    const [ra, rb] = [find(a), find(b)];
    if (ra !== rb) parent.set(rank(ra) <= rank(rb) ? rb : ra, rank(ra) <= rank(rb) ? ra : rb);
  };
  const keys = new Set(lit.works.map((w) => w.key));
  for (const [k, m] of metas) {
    if (!keys.has(k)) continue;
    for (const alias of [m.doi && doiIdent(m.doi).key, m.url && identify(m.url).key]) if (alias && keys.has(alias)) union(k, alias);
  }
  // The same full title is the same work (e.g. a refs.bib entry without an id, and the DOI it describes).
  const byTitle = new Map<string, string>();
  for (const w of lit.works) {
    const t = normTitle(metas.get(w.key)?.title ?? w.meta.title);
    if (t.length < 24) continue;
    const other = byTitle.get(t);
    if (other) union(other, w.key);
    else byTitle.set(t, w.key);
  }
  const groups = new Map<string, Work[]>();
  for (const w of lit.works) groups.set(find(w.key), [...(groups.get(find(w.key)) ?? []), w]);

  const works = [...groups.entries()].map(([root, ws]) => {
    const primary = ws.find((w) => w.key === root)!;
    const fetched = [root, ...ws.map((w) => w.key)].map((k) => metas.get(k)).find(Boolean);
    const seeded = ws.map((w) => w.meta).find((m) => m.source === "curated") ?? ws.map((w) => w.meta).find((m) => m.source === "bib") ?? primary.meta;
    const defined = Object.fromEntries(Object.entries(fetched ?? {}).filter(([, v]) => v !== undefined));
    const meta: WorkMeta = { ...seeded, ...defined, title: (seeded.source === "curated" ? seeded.title : undefined) ?? fetched?.title ?? seeded.title };
    const kind: WorkKind = (meta.type ? KIND_OF_TYPE[meta.type] : undefined) ?? (meta.type === "Journal article" || meta.type === "Conference paper" ? "paper" : primary.kind);
    return {
      ...primary,
      kind,
      meta,
      citations: ws.flatMap((w) => w.citations.map((c) => ({ ...c, key: root }))),
      suites: [...new Set(ws.flatMap((w) => w.suites))],
      resources: ws.flatMap((w) => w.resources),
      aliases: [...new Set([...ws.flatMap((w) => w.aliases), ...ws.map((w) => w.key).filter((k) => k !== root)])],
    };
  });
  return finish(works);
}

/** "Smith", "Smith & Lee", "Smith et al." */
export function authorLine(m: WorkMeta): string {
  const a = m.authors ?? [];
  if (!a.length) return "";
  if (a.length === 1 && !m.moreAuthors) return a[0];
  if (a.length === 2 && !m.moreAuthors) return `${a[0]} & ${a[1]}`;
  return `${a[0]} et al.`;
}

// ---------------------------------------------------------------------------------------------------
// A small persistent cache (localStorage), so each work is looked up about once a fortnight per browser.

const CACHE_KEY = "meds-dev-literature-v1";
const TTL_MS = 14 * 24 * 3600 * 1000;

export function browserMetaCache(now = Date.now()): MetaCache & { save(): void } {
  let stored: Record<string, { at: number; meta: WorkMeta }> = {};
  try {
    stored = JSON.parse(localStorage.getItem(CACHE_KEY) ?? "{}");
  } catch {
    stored = {};
  }
  return {
    get: (k) => (stored[k] && now - stored[k].at < TTL_MS ? stored[k].meta : undefined),
    set: (k, meta) => (stored[k] = { at: now, meta }),
    save: () => {
      try {
        localStorage.setItem(CACHE_KEY, JSON.stringify(stored));
      } catch {
        // Storage full or private mode: look things up again next time.
      }
    },
  };
}

// ---------------------------------------------------------------------------------------------------
// Tasks by work, and where works overlap

/** Each task's works (keys), for tasks citing at least one. */
export function taskSources(lit: Literature): Map<string, string[]> {
  const out = new Map<string, Set<string>>();
  for (const w of lit.works) for (const c of w.citations) if (c.by.kind === "task") out.set(c.by.name, (out.get(c.by.name) ?? new Set()).add(w.key));
  return new Map([...out].map(([t, ws]) => [t, [...ws]]));
}

/** Pairs of works with the tasks both define, most shared first. */
export function overlapPairs(lit: Literature): { a: string; b: string; tasks: string[] }[] {
  const pairs = new Map<string, { a: string; b: string; tasks: string[] }>();
  for (const [task, ws] of [...taskSources(lit)].sort(([x], [y]) => x.localeCompare(y))) {
    const keys = [...ws].sort();
    for (let i = 0; i < keys.length; i++)
      for (let j = i + 1; j < keys.length; j++) {
        const id = `${keys[i]}|${keys[j]}`;
        const p = pairs.get(id) ?? { a: keys[i], b: keys[j], tasks: [] };
        p.tasks.push(task);
        pairs.set(id, p);
      }
  }
  return [...pairs.values()].sort((p, q) => q.tasks.length - p.tasks.length || p.a.localeCompare(q.a) || p.b.localeCompare(q.b));
}

/** A short column name: the benchmark suite's name, "Zhang et al. 2026", a repository's name, or the label. */
export function shortName(w: Work, suiteNames: Map<string, string>): string {
  const suite = w.suites.map((s) => suiteNames.get(s)).find(Boolean);
  if (suite) return suite;
  const by = authorLine(w.meta);
  if (by && w.meta.year) return `${by} ${w.meta.year}`;
  if (w.key.startsWith("github:")) return w.label.split("/").at(-1) ?? w.label;
  return by || w.label;
}
