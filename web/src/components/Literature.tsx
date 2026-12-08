import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import {
  applyMetadata,
  authorLine,
  browserMetaCache,
  collectWorks,
  lookupFor,
  overlapPairs,
  resolveMetadata,
  shortName,
  taskSources,
  type Citation,
  type Literature,
  type Work,
  type WorkKind,
  type WorkMeta,
} from "../data/literature";
import { textMatch, type Curated } from "../data/papers";
import type { Registry } from "../data/types";
import { categoryLabel, formatCount, groupByCategory } from "../data/overview";
import { taskLabel } from "../data/tasks";
import { useModelLabel } from "./ModelPill";
import { TaskGroups } from "./TaskGroups";

export interface LiteratureState {
  lit: Literature;
  /** Works that can be looked up, and how many have been. */
  lookups: { total: number; found: number; state: "off" | "idle" | "loading" | "done" };
  /** Starts the lookups (once): called by the parts of the site that show references. */
  want: () => void;
}

const LiteratureContext = createContext<LiteratureState | null>(null);
/**
 * The site's literature. Showing it starts the title lookups, so visitors who never see a reference send no
 * request to DataCite, Crossref or Europe PMC.
 */
export function useLiterature() {
  const state = useContext(LiteratureContext);
  const want = state?.want;
  useEffect(() => want?.(), [want]);
  return state;
}

async function fetchJson(url: string): Promise<unknown> {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 12_000);
  try {
    const res = await fetch(url, { signal: ctl.signal, headers: { Accept: "application/json" } });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Collects every work MEDS-DEV cites (data/literature.ts) once, for all pages, and looks up titles and authors
 * in the background (cached in the browser for two weeks). Pages show what is known and fill in as it arrives.
 */
export function LiteratureProvider({ registry, curated, live, children }: { registry?: Registry; curated: Curated; live: boolean; children: ReactNode }) {
  const base = useMemo(() => collectWorks(registry?.raw, curated), [registry, curated]);
  const keys = useMemo(() => base.works.flatMap((w) => [w.key, ...w.aliases]).filter((k) => lookupFor(k).length > 0), [base]);
  const [metas, setMetas] = useState<Map<string, WorkMeta>>(new Map());
  const [state, setState] = useState<LiteratureState["lookups"]["state"]>(live ? "idle" : "off");
  const [wanted, setWanted] = useState(false);
  const want = useCallback(() => setWanted(true), []);
  useEffect(() => {
    if (!live) return setState("off");
    if (!wanted || !registry?.loaded) return;
    if (!keys.length) return setState("done");
    let cancelled = false;
    const cache = browserMetaCache();
    setMetas(new Map(keys.flatMap((k) => (cache.get(k) ? [[k, cache.get(k)!] as const] : []))));
    setState("loading");
    resolveMetadata(keys, { fetchJson, cache }).then((found) => {
      cache.save();
      if (cancelled) return;
      setMetas(found);
      setState("done");
    });
    return () => {
      cancelled = true;
    };
  }, [keys, live, registry, wanted]);
  const value = useMemo<LiteratureState>(
    () => ({ lit: applyMetadata(base, metas), lookups: { total: keys.length, found: metas.size, state }, want }),
    [base, metas, keys, state, want],
  );
  return <LiteratureContext.Provider value={value}>{children}</LiteratureContext.Provider>;
}

const KIND_LABEL: Record<WorkKind, string> = {
  paper: "Paper",
  preprint: "Preprint",
  dataset: "Dataset",
  code: "Code",
  package: "Package",
  web: "Web page",
};

/** "Journal article", "Preprint · arXiv", "Dataset · PhysioNet", "Code · GitHub". */
function typeLabel(w: Work): string {
  const scheme = w.key.split(":")[0];
  const where = { arxiv: "arXiv", github: "GitHub", physionet: "PhysioNet", pypi: "PyPI", pmlr: "PMLR", neurips: "NeurIPS" }[scheme];
  const type = w.meta.type ?? KIND_LABEL[w.kind];
  return where && !type.includes(where) ? `${type} · ${where}` : type;
}

/** One work as a citation: type, title (linked), authors, year, venue. */
export function WorkLine({ work, locations }: { work: Work; locations?: string[] }) {
  const m = work.meta;
  const by = authorLine(m);
  const venue = m.venue && !typeLabel(work).includes(m.venue) ? m.venue : undefined;
  return (
    <span className="work-line">
      <span className={`badge work-type work-type--${work.kind}`}>{typeLabel(work)}</span>{" "}
      <a
        href={work.url || undefined}
        target="_blank"
        rel="noreferrer"
        className="work-line__title"
        title={work.key.startsWith("bib:") && work.url ? "No DOI or link in refs.bib: searches Google Scholar for this title" : undefined}
      >
        {m.title ?? work.label}
      </a>
      {(by || m.year || venue) && (
        <span className="muted">
          {" "}
          {[by, m.year, venue].filter(Boolean).join(" · ")}
        </span>
      )}
      {locations && locations.length > 0 && <span className="work-line__where"> {locations.join("; ")}</span>}
    </span>
  );
}

/** The works one task, dataset or model cites, with where in each. Null when it cites nothing. */
export function EntityLiterature({ kind, name }: { kind: Citation["by"]["kind"]; name: string }) {
  const state = useLiterature();
  const cites = state?.lit.byEntity.get(`${kind}:${name}`) ?? [];
  if (!state || !cites.length) return null;
  const works = new Map(state.lit.works.map((w) => [w.key, w]));
  const byWork = new Map<string, Citation[]>();
  for (const c of cites) byWork.set(c.key, [...(byWork.get(c.key) ?? []), c]);
  return (
    <ul className="entity-literature">
      {[...byWork].map(([key, cs]) => {
        const w = works.get(key);
        if (!w) return null;
        const where = [...new Set(cs.map((c) => (c.via === "code" ? `code: ${c.location ?? "repository"}` : c.location)).filter((x): x is string => Boolean(x)))];
        return (
          <li key={key}>
            <WorkLine work={w} locations={where} />
          </li>
        );
      })}
    </ul>
  );
}

// ---------------------------------------------------------------------------------------------------
// The Papers tab's list

const FILTERS = {
  all: { label: "All", kinds: null },
  papers: { label: "Papers and preprints", kinds: ["paper", "preprint"] },
  datasets: { label: "Datasets", kinds: ["dataset"] },
  other: { label: "Code and other", kinds: ["code", "package", "web"] },
} as const;
type Filter = keyof typeof FILTERS;
const SORTS = { tasks: "Most tasks", year: "Newest", title: "Title" } as const;
type Sort = keyof typeof SORTS;

/** Whether a work matches a search: its title, authors, venue, ids, suites, and who cites it where. */
export const workMatches = (w: Work, query: string, suites: Map<string, string>) =>
  textMatch(
    query,
    w.meta.title,
    w.label,
    w.key,
    w.meta.venue,
    ...(w.meta.authors ?? []),
    ...w.suites.map((s) => suites.get(s)),
    ...w.citations.flatMap((c) => [c.by.name, c.location]),
  );

const citers = (w: Work, kind: Citation["by"]["kind"]) => [...new Set(w.citations.filter((c) => c.by.kind === kind).map((c) => c.by.name))].sort();
const plural = (n: number, one: string) => `${formatCount(n)} ${one}${n === 1 ? "" : "s"}`;

function WorkCard({
  work,
  open,
  suites,
  onOpenTask,
  onOpenDataset,
}: {
  work: Work;
  open: boolean;
  suites: Map<string, string>;
  onOpenTask: (t: string) => void;
  onOpenDataset: (d: string) => void;
}) {
  const tasks = citers(work, "task");
  const datasets = citers(work, "dataset");
  const models = citers(work, "model");
  const modelLabel = useModelLabel();
  // Tasks by the place they are defined: "p. 56", "code: labelers/ehrshot.py, line 391", or the work as a whole.
  const places = new Map<string, Set<string>>();
  for (const c of work.citations.filter((c) => c.by.kind === "task")) {
    const where = c.via === "code" ? `Code: ${c.location ?? "the repository"}` : (c.location ?? "The work as a whole");
    places.set(where, (places.get(where) ?? new Set()).add(c.by.name));
  }
  const counts = [tasks.length && plural(tasks.length, "task"), datasets.length && plural(datasets.length, "dataset"), models.length && plural(models.length, "model")].filter(Boolean);
  const other = work.meta.doi && !work.key.startsWith("doi:") ? `https://doi.org/${work.meta.doi}` : undefined;
  return (
    <details className="work-card" open={open} id={workAnchor(work.key)}>
      <summary>
        <span className="work-card__caret" aria-hidden="true" />
        <WorkLine work={work} />
        <span className="work-card__counts">{counts.length ? counts.join(" · ") : "cited by a benchmark suite"}</span>
      </summary>
      <div className="work-card__body">
        <div className="work-card__links small">
          <a href={work.url} target="_blank" rel="noreferrer">
            {work.label}
          </a>
          {other && (
            <a href={other} target="_blank" rel="noreferrer">
              doi:{work.meta.doi}
            </a>
          )}
          {work.resources.map((r) => (
            <a key={r.key} href={r.url} target="_blank" rel="noreferrer">
              {r.key.startsWith("github:") ? `Code: ${r.label}` : r.label}
            </a>
          ))}
          {work.suites.map((id) => (
            <a key={id} href={`#benchmark-${id}`}>
              Benchmark suite: {suites.get(id) ?? id}
            </a>
          ))}
          <span className="muted">Details: {work.meta.source === "url" ? "from the link only" : work.meta.source === "bib" ? "refs.bib" : work.meta.source === "curated" ? "benchmarks.yaml" : work.meta.source}</span>
        </div>
        {places.size > 0 && (
          <table className="work-card__places">
            <tbody>
              {[...places]
                .sort(([a, x], [b, y]) => y.size - x.size || a.localeCompare(b, undefined, { numeric: true }))
                .map(([where, ts]) => (
                <tr key={where}>
                  <th>{where}</th>
                  <td>
                    <TaskGroups tasks={[...ts].sort()} onOpenTask={onOpenTask} inline={6} />
                  </td>
                </tr>
                ))}
            </tbody>
          </table>
        )}
        {(datasets.length > 0 || models.length > 0) && (
          <p className="small work-card__entities">
            {datasets.length > 0 && (
              <>
                Datasets:{" "}
                {datasets.map((d) => (
                  <button key={d} className="chip chip--link" onClick={() => onOpenDataset(d)}>
                    {d}
                  </button>
                ))}
              </>
            )}
            {models.length > 0 && (
              <>
                {" "}
                Models:{" "}
                {models.map((m) => (
                  <span key={m} className="chip" title={modelLabel(m) === m ? undefined : m}>
                    {modelLabel(m)}
                  </span>
                ))}
              </>
            )}
          </p>
        )}
      </div>
    </details>
  );
}

/**
 * Every work MEDS-DEV cites, most-used first, each with the tasks (by the place they are defined), datasets and
 * models citing it. Searchable with the page's search box.
 */
export function LiteratureSection({
  query,
  curated,
  onOpenTask,
  onOpenDataset,
}: {
  query: string;
  curated: Curated;
  onOpenTask: (t: string) => void;
  onOpenDataset: (d: string) => void;
}) {
  const state = useLiterature();
  const [filter, setFilter] = useState<Filter>("all");
  const [sort, setSort] = useState<Sort>("tasks");
  const suites = useMemo(() => new Map(curated.benchmarks.map((b) => [b.id, b.name])), [curated]);
  if (!state) return null;
  const { lit, lookups } = state;
  const kinds = FILTERS[filter].kinds as readonly WorkKind[] | null;
  const matches = (w: Work) => workMatches(w, query, suites);
  const shown = lit.works
    .filter((w) => (!kinds || kinds.includes(w.kind)) && matches(w))
    .sort((a, b) => {
      if (sort === "year") return (b.meta.year ?? 0) - (a.meta.year ?? 0) || (a.meta.title ?? a.label).localeCompare(b.meta.title ?? b.label);
      if (sort === "title") return (a.meta.title ?? a.label).localeCompare(b.meta.title ?? b.label);
      return citers(b, "task").length - citers(a, "task").length || b.citations.length - a.citations.length || (a.meta.title ?? a.label).localeCompare(b.meta.title ?? b.label);
    });
  const count = (f: Filter) => lit.works.filter((w) => !FILTERS[f].kinds || (FILTERS[f].kinds as readonly WorkKind[]).includes(w.kind)).length;
  const withTasks = lit.works.filter((w) => citers(w, "task").length > 0).length;

  return (
    <section id="literature" className="card">
      <div className="card-head">
        <h2>Literature and resources</h2>
      </div>
      <p className="muted">
        Every paper, dataset and code repository MEDS-DEV cites, with the tasks defined from it (and where in it), and the datasets and
        models that cite it. Read from each task's, dataset's and model's <code>metadata.links</code> and <code>refs.bib</code> in MEDS-DEV,
        and from <code>benchmarks.yaml</code>; a suite's code repository counts toward its paper. {formatCount(withTasks)} of{" "}
        {formatCount(lit.works.length)} works define at least one task.{" "}
        {lookups.state === "loading" && `Looking up titles and authors (${formatCount(lookups.found)} of ${formatCount(lookups.total)} so far)…`}
        {lookups.state === "done" &&
          `Titles and authors from DataCite, Crossref, NCBI and Europe PMC for ${formatCount(lookups.found)} of ${formatCount(lookups.total)} works with a DOI, arXiv or PubMed id.`}
      </p>
      <div className="literature-controls">
        <div className="pills literature-filter" role="group" aria-label="Kind">
          {(Object.keys(FILTERS) as Filter[]).map((f) => (
            <button key={f} className={`pills__item${f === filter ? " pills__item--active" : ""}`} aria-pressed={f === filter} onClick={() => setFilter(f)}>
              {FILTERS[f].label} <span className="muted">{formatCount(count(f))}</span>
            </button>
          ))}
        </div>
        <label className="field literature-sort">
          <span className="field__label">Sort</span>
          <select value={sort} onChange={(e) => setSort(e.target.value as Sort)}>
            {(Object.keys(SORTS) as Sort[]).map((s) => (
              <option key={s} value={s}>
                {SORTS[s]}
              </option>
            ))}
          </select>
        </label>
      </div>
      {shown.length === 0 ? (
        <p className="empty">{query ? "No work matches the search." : "No works recorded."}</p>
      ) : (
        shown.map((w) => (
          <WorkCard key={`${w.key}:${query ? "q" : ""}`} work={w} open={Boolean(query)} suites={suites} onOpenTask={onOpenTask} onOpenDataset={onOpenDataset} />
        ))
      )}
    </section>
  );
}

// ---------------------------------------------------------------------------------------------------
// Tasks by paper: a task × work grid, and the pairs of works that share tasks

/** The id of a work's card in the list, for links from the grid. */
export const workAnchor = (key: string) => `work-${key.replace(/[^a-z0-9]+/gi, "-")}`;

function openWork(key: string) {
  const el = document.getElementById(workAnchor(key));
  if (el instanceof HTMLDetailsElement) el.open = true;
  el?.scrollIntoView({ behavior: "smooth", block: "start" });
}

/**
 * Tasks grouped by the works that define them: one column per work (most tasks first), task categories as
 * rows that unfold to their tasks. A task from two or more works is where works overlap; "Shared only"
 * keeps just those. Below, the pairs of works that share tasks.
 */
export function TaskPaperSection({ query, curated, onOpenTask }: { query: string; curated: Curated; onOpenTask: (t: string) => void }) {
  const state = useLiterature();
  const [sharedOnly, setSharedOnly] = useState(false);
  const [open, setOpen] = useState<Set<string>>(new Set());
  const suiteNames = useMemo(() => new Map(curated.benchmarks.map((b) => [b.id, b.name])), [curated]);
  const data = useMemo(() => {
    if (!state) return null;
    const sources = taskSources(state.lit);
    const works = state.lit.works.filter((w) => w.citations.some((c) => c.by.kind === "task"));
    const nTasks = new Map(works.map((w) => [w.key, citers(w, "task").length]));
    works.sort((a, b) => nTasks.get(b.key)! - nTasks.get(a.key)! || shortName(a, suiteNames).localeCompare(shortName(b, suiteNames)));
    const where = new Map<string, string[]>(); // `${work}|${task}` -> places
    for (const w of works)
      for (const c of w.citations)
        if (c.by.kind === "task") {
          const id = `${w.key}|${c.by.name}`;
          const place = c.via === "code" ? `code: ${c.location ?? "repository"}` : (c.location ?? "the work as a whole");
          where.set(id, [...new Set([...(where.get(id) ?? []), place])]);
        }
    return { sources, works, nTasks, where, pairs: overlapPairs(state.lit) };
  }, [state, suiteNames]);
  if (!state || !data) return null;
  const { sources, where, pairs } = data;
  const byKey = new Map(state.lit.works.map((w) => [w.key, w]));
  const name = (k: string) => (byKey.get(k) ? shortName(byKey.get(k)!, suiteNames) : k);

  const shared = (t: string) => (sources.get(t)?.length ?? 0) > 1;
  const tasks = [...sources.keys()]
    .filter((t) => !sharedOnly || shared(t))
    .filter((t) => textMatch(query, t, ...(sources.get(t) ?? []).map(name)))
    .sort();
  const shownKeys = new Set(tasks.flatMap((t) => sources.get(t) ?? []));
  const works = data.works.filter((w) => shownKeys.has(w.key));
  const groups = groupByCategory(tasks);
  const isOpen = (c: string) => sharedOnly || Boolean(query) || open.has(c);
  const toggle = (c: string) =>
    setOpen((s) => {
      const n = new Set(s);
      if (n.has(c)) n.delete(c);
      else n.add(c);
      return n;
    });
  const max = Math.max(1, ...groups.flatMap((g) => works.map((w) => g.items.filter((t) => sources.get(t)!.includes(w.key)).length)));
  const shade = (n: number) => (n ? { background: `color-mix(in srgb, var(--chart-hi) ${Math.round(12 + 43 * (Math.log1p(n) / Math.log1p(max)))}%, transparent)` } : undefined);
  const nShared = [...sources.keys()].filter(shared).length;
  const shownPairs = pairs.filter((p) => textMatch(query, name(p.a), name(p.b), ...p.tasks));

  return (
    <section id="task-overlap" className="card">
      <div className="card-head">
        <h2>Tasks by paper</h2>
      </div>
      <p className="muted">
        Which works each MEDS-DEV task comes from: one column per paper, dataset or code repository that defines tasks, most tasks first. A
        task cited by two or more works is where they overlap: {formatCount(nShared)} of {formatCount(sources.size)} tasks with a source have
        more than one. Click a column to see the work below.
      </p>
      <div className="literature-controls">
        <div className="pills" role="group" aria-label="Tasks">
          <button className={`pills__item${!sharedOnly ? " pills__item--active" : ""}`} aria-pressed={!sharedOnly} onClick={() => setSharedOnly(false)}>
            All tasks <span className="muted">{formatCount(sources.size)}</span>
          </button>
          <button className={`pills__item${sharedOnly ? " pills__item--active" : ""}`} aria-pressed={sharedOnly} onClick={() => setSharedOnly(true)}>
            Shared by 2+ works <span className="muted">{formatCount(nShared)}</span>
          </button>
        </div>
        {!sharedOnly && !query && (
          <p className="coverage__fold-actions">
            <button className="link-button" onClick={() => setOpen(new Set(groups.map((g) => g.category)))}>
              Expand all
            </button>{" "}
            <button className="link-button" onClick={() => setOpen(new Set())}>
              Collapse all
            </button>
          </p>
        )}
      </div>
      {tasks.length === 0 ? (
        <p className="empty">No task matches.</p>
      ) : (
        <div className="table-scroll">
          <table className="coverage__table paper-matrix">
            <thead>
              <tr>
                <th className="coverage__corner">Task</th>
                {works.map((w) => (
                  <th key={w.key} className="paper-matrix__work" title={`${w.meta.title ?? w.label} (${plural(data.nTasks.get(w.key)!, "task")})`}>
                    <button className="paper-matrix__name" onClick={() => openWork(w.key)}>
                      {shortName(w, suiteNames)}
                    </button>
                  </th>
                ))}
                <th className="paper-matrix__work">
                  <span className="paper-matrix__name">Works</span>
                </th>
              </tr>
            </thead>
            {groups.map(({ category, items }) => (
              <tbody key={category}>
                <tr className="paper-matrix__group">
                  <th className="coverage__task">
                    <button className="category-toggle category-toggle--small" aria-expanded={isOpen(category)} onClick={() => toggle(category)} disabled={sharedOnly || Boolean(query)}>
                      <span className="category-toggle__caret" aria-hidden="true">
                        {isOpen(category) ? "▾" : "▸"}
                      </span>
                      {categoryLabel(category)}
                      <span className="category-toggle__count">{plural(items.length, "task")}</span>
                    </button>
                  </th>
                  {works.map((w) => {
                    const n = items.filter((t) => sources.get(t)!.includes(w.key)).length;
                    return (
                      <td key={w.key} className="paper-matrix__cell" style={shade(n)} title={n ? `${plural(n, "task")} in ${categoryLabel(category)} from ${shortName(w, suiteNames)}` : undefined}>
                        {n || ""}
                      </td>
                    );
                  })}
                  <td className="paper-matrix__cell muted">{items.filter(shared).length ? `${items.filter(shared).length} shared` : ""}</td>
                </tr>
                {isOpen(category) &&
                  items.map((t) => (
                    <tr key={t} className={shared(t) ? "paper-matrix__task--shared" : undefined}>
                      <td className="coverage__task">
                        <button className="link-button paper-matrix__task" title={t} onClick={() => onOpenTask(t)}>
                          {taskLabel(t)}
                        </button>
                      </td>
                      {works.map((w) => {
                        const places = where.get(`${w.key}|${t}`);
                        return (
                          <td key={w.key} className="paper-matrix__cell" title={places ? `${shortName(w, suiteNames)}: ${places.join("; ")}` : undefined}>
                            {places ? <span className="paper-matrix__dot" aria-label={`from ${shortName(w, suiteNames)}`} /> : ""}
                          </td>
                        );
                      })}
                      <td className="paper-matrix__cell">{shared(t) ? <strong>{sources.get(t)!.length}</strong> : <span className="muted">1</span>}</td>
                    </tr>
                  ))}
              </tbody>
            ))}
          </table>
        </div>
      )}

      <h3 className="paper-pairs__title">Works that share tasks</h3>
      {shownPairs.length === 0 ? (
        <p className="empty">{query ? "No pair matches the search." : "No two works define the same task."}</p>
      ) : (
        <ul className="paper-pairs">
          {shownPairs.map((p) => (
            <li key={`${p.a}|${p.b}`}>
              <span className="paper-pairs__n">{plural(p.tasks.length, "task")}</span>{" "}
              <button className="link-button" onClick={() => openWork(p.a)}>
                {name(p.a)}
              </button>{" "}
              &amp;{" "}
              <button className="link-button" onClick={() => openWork(p.b)}>
                {name(p.b)}
              </button>
              <TaskGroups tasks={p.tasks} onOpenTask={onOpenTask} inline={6} />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
