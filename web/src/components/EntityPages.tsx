import { EntityLiterature, useLiterature } from "./Literature";
import { TaskFilterBar, useTaskFilters } from "./TaskFilters";
import { NO_FILTERS, filtersActive, matchesFilters, taskTags } from "../data/taskFilters";
import { shortName, taskSources } from "../data/literature";
import { Fragment, useMemo, useState, type ReactNode } from "react";
import { ASK_MEDS } from "../content/links";
import { buildOverview, categoryLabel, formatCount, groupByCategory, plainText, type ModelInfo } from "../data/overview";
import { ASK_MEDS_MODELS } from "../data/normalize";
import { benchmarkMembers, bibLink, entityPapers, shortAuthors, type Curated, type EntityPapers } from "../data/papers";
import { entityReadme, newTaskUrl } from "../data/tasks";
import type { DataConfig } from "../data/config";
import { placeOf as placeOfLabel } from "../data/datasetPlaces";
import { datasetLinks, medsLabelForDataset, statsForDataset, type EtlStatsEntry } from "../data/datasetStats";
import { formatCompact } from "../data/statsFormat";
import type { Registry, ResultRow } from "../data/types";
import { DatasetComparison, PlaceLine } from "./DatasetCompare";
import { distribution, useDatasetPlaces, useDatasetStats } from "./DatasetStats";
import { AskMedsLink } from "./AskMedsLink";
import { DOCS } from "./Layout";
import { ReadmeDetails } from "./Markdown";
import { ModelPill } from "./ModelPill";
import { TaskGroups, taskLabel } from "./TaskGroups";
import { openView, useQueryState, viewHref } from "../queryState";

type Navigate = (page: "leaderboard", dataset?: string) => void;
/** Opens a task's own page (`?view=task&task=<name>`). */
export type OpenTask = (task: string) => void;

export { plainText as plain };

export function Description({ text }: { text?: string }) {
  const [open, setOpen] = useState(false);
  if (!text) return <p className="muted">No description in MEDS-DEV yet.</p>;
  const t = plainText(text);
  if (t.length <= 320) return <p>{t}</p>;
  return (
    <p>
      {open ? t : `${t.slice(0, 300).replace(/\s+\S*$/, "")}… `}
      <button className="link-button" onClick={() => setOpen(!open)}>
        {open ? "less" : "more"}
      </button>
    </p>
  );
}

/**
 * What an entity cites. With the site's literature (components/Literature.tsx) it lists each work once, with its
 * title, authors and the place cited; otherwise (before the registry loads) its raw refs.bib entries and links.
 */
export function Refs({ papers }: { papers?: EntityPapers }) {
  const literature = useLiterature();
  if (!papers || (!papers.refs.length && !papers.links.length)) return null;
  if (literature?.lit.byEntity.has(`${papers.kind}:${papers.name}`))
    return (
      <div className="entity-refs">
        <EntityLiterature kind={papers.kind} name={papers.name} />
      </div>
    );
  return (
    <div className="entity-refs">
      {papers.refs.length > 0 && (
        <ul>
          {papers.refs.map((e) => {
            const link = bibLink(e);
            const title = e.fields.title ?? e.key;
            return (
              <li key={e.key}>
                {shortAuthors(e.fields.author)}
                {e.fields.year && ` (${e.fields.year})`}.{" "}
                {link ? (
                  <a href={link} target="_blank" rel="noreferrer">
                    {title}
                  </a>
                ) : (
                  title
                )}
              </li>
            );
          })}
        </ul>
      )}
      {papers.links.length > 0 && (
        <div className="entity-links">
          {papers.links.map((l) => (
            <a key={l} href={l} target="_blank" rel="noreferrer">
              {l.replace(/^https?:\/\/(www\.)?/, "").replace(/\/$/, "")}
            </a>
          ))}
        </div>
      )}
    </div>
  );
}

function EntityCard({
  title,
  subtitle,
  badges,
  children,
  footer,
  anchors = [],
}: {
  title: ReactNode;
  subtitle?: ReactNode;
  badges?: ReactNode;
  children: ReactNode;
  footer: ReactNode;
  /** Ids that links to this card can use (`?view=models#model-<name>`). */
  anchors?: string[];
}) {
  return (
    <div className="col col--6 margin-bottom--lg">
      {anchors.map((a) => (
        <span key={a} id={a} className="anchor-target" />
      ))}
      <div className="card entity-card">
        <div className="card__header">
          <h3>
            {title} {badges}
          </h3>
          {subtitle}
        </div>
        <div className="card__body">{children}</div>
        <div className="card__footer entity-card__footer">{footer}</div>
      </div>
    </div>
  );
}

function PageHeader({ title, intro, docs, query, setQuery, count }: { title: string; intro: ReactNode; docs: string; query: string; setQuery: (q: string) => void; count: number }) {
  return (
    <>
      <h1>{title}</h1>
      <p>
        {intro}{" "}
        <a href={docs} target="_blank" rel="noreferrer">
          More in the MEDS-DEV docs
        </a>
        .
      </p>
      <div className="entity-search">
        <input className="search" type="search" placeholder={`Search ${count} ${title.toLowerCase()}`} value={query} onChange={(e) => setQuery(e.target.value)} aria-label={`Search ${title.toLowerCase()}`} />
      </div>
    </>
  );
}

export { taskLabel };

const matches = (q: string, ...xs: (string | undefined)[]) => !q || xs.some((x) => x?.toLowerCase().includes(q.toLowerCase()));
export const sourceUrl = (repo: string, kind: string, name: string) => `https://github.com/${repo}/tree/main/src/MEDS_DEV/${kind}s/${name}`;

export function useEntities(registry: Registry, rows: ResultRow[], repo: string) {
  return useMemo(() => {
    const o = buildOverview(registry, rows);
    const papers = new Map(entityPapers(registry.raw, repo).map((p) => [`${p.kind}:${p.name}`, p]));
    return { o, papers };
  }, [registry, rows, repo]);
}

/** The datasets side by side: size from their summary statistics, and what MEDS-DEV has on them. */
function DatasetSizes({
  datasets,
  registry,
  cfg,
  onOpenDataset,
}: {
  datasets: { name: string; supportedTasks: number; results: number }[];
  registry: Registry;
  cfg: DataConfig;
  onOpenDataset: (name: string) => void;
}) {
  const stats = useDatasetStats(cfg);
  const entries = stats.state === "ok" ? stats.data.entries : [];
  const rows = datasets.map((d) => {
    const full: EtlStatsEntry | undefined = statsForDataset(entries, { name: d.name, links: datasetLinks(registry.raw?.datasets, d.name) }).full;
    const e = distribution(full ?? ({} as EtlStatsEntry), "events");
    return { d, c: full?.stats?.counts, median: e && !e.suppressed ? e.p50 : null };
  });
  rows.sort((a, b) => (b.c?.events ?? -1) - (a.c?.events ?? -1) || a.d.name.localeCompare(b.d.name));
  const n = (v: number | null | undefined) => (v === null || v === undefined ? <span className="muted">–</span> : formatCompact(v));
  return (
    <section className="card dataset-sizes">
      <div className="card-head">
        <h2>Size</h2>
        {stats.state === "loading" && <span className="muted small">Loading summary statistics…</span>}
        {stats.state === "error" && <span className="muted small">Summary statistics did not load: {stats.error}</span>}
      </div>
      <div className="table-scroll">
        <table className="stats-table">
          <thead>
            <tr>
              <th>Dataset</th>
              <th className="num">Subjects</th>
              <th className="num">Events</th>
              <th className="num">Unique codes</th>
              <th className="num">Events per subject</th>
              <th className="num">Tasks</th>
              <th className="num">Results</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(({ d, c, median }) => (
              <tr key={d.name}>
                <td>
                  <a
                    href={`?view=dataset&dataset=${encodeURIComponent(d.name)}`}
                    onClick={(e) => {
                      e.preventDefault();
                      onOpenDataset(d.name);
                    }}
                  >
                    {d.name}
                  </a>
                </td>
                <td className="num">{n(c?.subjects)}</td>
                <td className="num">{n(c?.events)}</td>
                <td className="num">{n(c?.uniqueCodes)}</td>
                <td className="num">{n(median)}</td>
                <td className="num">{formatCount(d.supportedTasks)}</td>
                <td className="num">{d.results ? formatCount(d.results) : <span className="muted">–</span>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {stats.state === "ok" && (
        <p className="muted small margin-bottom--none">
          Events per subject is the median. From the datasets&rsquo; <code>meds_summary_stats</code> files; a dash means
          none is published.
        </p>
      )}
    </section>
  );
}

export function DatasetsPage({
  registry,
  rows,
  cfg,
  onNavigate,
  onOpenTask,
  onOpenDataset,
}: {
  registry: Registry;
  rows: ResultRow[];
  cfg: DataConfig;
  onNavigate: Navigate;
  onOpenTask: OpenTask;
  onOpenDataset: (name: string) => void;
}) {
  const { repo } = cfg;
  const { o, papers } = useEntities(registry, rows, repo);
  const [q, setQ] = useState("");
  const tasksFor = (d: string) => o.tasks.filter((t) => t.supportedDatasets.includes(d)).map((t) => t.name);
  const shown = o.datasets.filter((d) => matches(q, d.name, d.description, d.accessPolicy));
  const stats = useDatasetStats(cfg);
  const places = useDatasetPlaces(cfg);
  const statsEntries = stats.state === "ok" ? stats.data.entries : [];
  const medsLabel = (name: string) => medsLabelForDataset(statsEntries, { name, links: datasetLinks(registry.raw?.datasets, name) });
  return (
    <main className="container margin-vert--lg">
      <PageHeader
        title="Datasets"
        intro="MEDS datasets registered in MEDS-DEV, with the tasks defined on them and the results so far."
        docs={`${DOCS}/datasets`}
        query={q}
        setQuery={setQ}
        count={o.datasets.length}
      />
      <DatasetSizes datasets={shown} registry={registry} cfg={cfg} onOpenDataset={onOpenDataset} />
      <DatasetComparison registry={registry} cfg={cfg} datasetNames={o.datasets.map((d) => d.name)} onOpenDataset={onOpenDataset} />
      <div className="row">
        {shown.map((d) => (
          <EntityCard
            key={d.name}
            title={
              <a
                className="heading-link"
                href={`?view=dataset&dataset=${encodeURIComponent(d.name)}`}
                onClick={(e) => {
                  e.preventDefault();
                  onOpenDataset(d.name);
                }}
              >
                {d.name}
              </a>
            }
            badges={
              <>
                {d.accessPolicy && <span className="badge badge--policy">{d.accessPolicy.replace(/_/g, " ")}</span>}
                {!d.registered && <span className="badge badge--unregistered">not registered</span>}
              </>
            }
            subtitle={
              places?.locations && placeOfLabel(places.locations, medsLabel(d.name)) ? (
                <div className="entity-place small muted">
                  <PlaceLine locations={places.locations} label={medsLabel(d.name)} />
                </div>
              ) : undefined
            }
            footer={
              <>
                <button className="button button--sm button--primary" onClick={() => onOpenDataset(d.name)}>
                  Open dataset
                </button>
                {d.results > 0 && (
                  <button className="button button--sm button--secondary" onClick={() => onNavigate("leaderboard", d.name)}>
                    {d.results} results on the leaderboard
                  </button>
                )}
                {d.registered && (
                  <a className="button button--sm button--outline button--secondary" href={sourceUrl(repo, "dataset", d.name)} target="_blank" rel="noreferrer">
                    MEDS-DEV source
                  </a>
                )}
                <AskMedsLink href={ASK_MEDS.openDataset(d.name)} className="button button--sm button--outline button--secondary">
                  Open in Ask-MEDS
                </AskMedsLink>
              </>
            }
          >
            <Description text={d.description} />
            <div className="entity-meta">
              <strong>{formatCount(d.supportedTasks)}</strong> task{d.supportedTasks === 1 ? "" : "s"}
              {tasksFor(d.name).length > 0 && <TaskGroups tasks={tasksFor(d.name)} onOpenTask={onOpenTask} />}
            </div>
            <Refs papers={papers.get(`dataset:${d.name}`)} />
          </EntityCard>
        ))}
      </div>
    </main>
  );
}

export function TasksPage({
  registry,
  rows,
  repo,
  curated,
  onNavigate,
  onOpenTask,
}: {
  registry: Registry;
  rows: ResultRow[];
  repo: string;
  curated: Curated;
  onNavigate: Navigate;
  onOpenTask: OpenTask;
}) {
  const { o, papers } = useEntities(registry, rows, repo);
  const [q, setQ] = useState("");
  // Sources: the benchmark suites a task belongs to (MEDS-DEV's tags), and the works it cites.
  const literature = useLiterature();
  const members = useMemo(() => benchmarkMembers(curated, registry), [curated, registry]);
  const suiteNames = useMemo(() => new Map(curated.benchmarks.map((b) => [b.id, b.name])), [curated]);
  const works = useMemo(() => new Map((literature?.lit.works ?? []).map((w) => [w.key, w])), [literature]);
  const tags = useMemo(() => {
    const fromWorks = literature ? taskSources(literature.lit) : new Map<string, string[]>();
    const suitesOf = (t: string) => curated.benchmarks.filter((b) => members.tasks.get(b.id)?.includes(t)).map((b) => `suite:${b.id}`);
    return o.tasks.map((t) => taskTags(t, (n) => [...suitesOf(n), ...(fromWorks.get(n) ?? [])]));
  }, [o, literature, curated, members]);
  const sourceLabel = (k: string) => {
    if (k.startsWith("suite:")) return `${suiteNames.get(k.slice(6)) ?? k.slice(6)} suite`;
    const w = works.get(k);
    return w ? `${shortName(w, suiteNames)}${w.suites.length ? " paper" : ""}` : k;
  };
  const sourceGroups = useMemo(() => {
    const used = new Map<string, number>();
    for (const t of tags) for (const s of t.sources) used.set(s, (used.get(s) ?? 0) + 1);
    const byUse = (keys: string[]) => keys.filter((k) => used.has(k)).sort((a, b) => used.get(b)! - used.get(a)! || a.localeCompare(b));
    const workKeys = [...works.values()];
    return [
      { label: "Benchmark suites", keys: byUse(curated.benchmarks.map((b) => `suite:${b.id}`)) },
      { label: "Papers and preprints", keys: byUse(workKeys.filter((w) => w.kind === "paper" || w.kind === "preprint").map((w) => w.key)) },
      { label: "Code and other", keys: byUse(workKeys.filter((w) => w.kind !== "paper" && w.kind !== "preprint").map((w) => w.key)) },
    ].filter((g) => g.keys.length);
  }, [tags, works, curated]);
  const [filters, setFilters] = useTaskFilters();
  const passing = new Set(tags.filter((t) => matchesFilters(t, filters)).map((t) => t.name));
  const filtering = filtersActive(filters);
  const shown = o.tasks.filter((t) => passing.has(t.name) && matches(q, t.name, t.description, ...t.supportedDatasets));
  const groups = groupByCategory(shown, (t) => t.name);
  // Open categories live in `?cat=a,b`; while searching, every category with a match is open.
  const [catParam, setCatParam] = useQueryState("cat", "");
  const openCats = new Set(catParam.split(",").filter(Boolean));
  const isOpen = (c: string) => Boolean(q) || filtering || openCats.has(c);
  const setOpen = (cats: Set<string>) => setCatParam([...cats].join(","));
  const toggle = (c: string) => {
    const n = new Set(openCats);
    if (n.has(c)) n.delete(c);
    else n.add(c);
    setOpen(n);
  };
  const firstDatasetWithResults = (task: string) =>
    o.datasets.find((d) => o.cell(task, d.name).accepted > 0)?.name;
  return (
    <main className="container margin-vert--lg">
      <PageHeader
        title="Tasks"
        intro="Prediction tasks defined in ACES, independent of any dataset. Each dataset supplies its own predicates."
        docs={`${DOCS}/tasks`}
        query={q}
        setQuery={setQ}
        count={o.tasks.length}
      />
      <TaskFilterBar tags={tags} filters={filters} setFilters={setFilters} sourceLabel={sourceLabel} sourceGroups={sourceGroups} />
      {(q || filtering) && (
        <p className="task-filters__summary">
          {formatCount(shown.length)} of {formatCount(o.tasks.length)} tasks match.
        </p>
      )}
      {shown.length === 0 && (q || filtering) && (
        <div className="alert alert--info margin-bottom--md">
          No task matches.{" "}
          {filtering && (
            <button className="link-button" onClick={() => setFilters(NO_FILTERS)}>
              Clear the filters
            </button>
          )}
        </div>
      )}
      <div className="tasks-propose">
        {!q && !filtering && (
          <span className="category-actions">
            <button className="link-button" onClick={() => setOpen(new Set(groups.map((g) => g.category)))}>
              Expand all
            </button>
            <button className="link-button" onClick={() => setOpen(new Set())}>
              Collapse all
            </button>
          </span>
        )}
        <a className="button button--sm button--outline button--primary" href={newTaskUrl(repo)} target="_blank" rel="noreferrer">
          Propose a task
        </a>
      </div>
      {groups.map(({ category: cat, items }) => (
        <Fragment key={cat}>
          <h2 className="category-title" id={`category-${cat}`}>
            <button className="category-toggle" aria-expanded={isOpen(cat)} onClick={() => toggle(cat)} disabled={Boolean(q) || filtering}>
              <span className="category-toggle__caret" aria-hidden="true">
                {isOpen(cat) ? "▾" : "▸"}
              </span>
              {categoryLabel(cat)}
              <span className="category-toggle__count">
                {formatCount(items.length)} task{items.length === 1 ? "" : "s"}
                {items.some((t) => t.results > 0) && `, ${formatCount(items.filter((t) => t.results > 0).length)} with results`}
              </span>
            </button>
          </h2>
          {isOpen(cat) && (
          <div className="row">
            {items
              .map((t) => {
                const ds = firstDatasetWithResults(t.name);
                return (
                  <EntityCard
                    key={t.name}
                    title={
                      <a
                        className="heading-link"
                        href={`?view=task&task=${encodeURIComponent(t.name)}`}
                        onClick={(e) => {
                          e.preventDefault();
                          onOpenTask(t.name);
                        }}
                      >
                        {taskLabel(t.name)}
                      </a>
                    }
                    subtitle={<code className="entity-path">{t.name}</code>}
                    badges={!t.registered && <span className="badge badge--unregistered">removed from MEDS-DEV</span>}
                    footer={
                      <>
                        <button className="button button--sm button--primary" onClick={() => onOpenTask(t.name)}>
                          Open task
                        </button>
                        {ds && (
                          <button className="button button--sm button--secondary" onClick={() => onNavigate("leaderboard", ds)}>
                            {t.results} results on the leaderboard
                          </button>
                        )}
                        <AskMedsLink href={ASK_MEDS.runTask(t.name)} className="button button--sm button--outline button--secondary">
                          Run in Ask-MEDS
                        </AskMedsLink>
                      </>
                    }
                  >
                    <Description text={t.description} />
                    <div className="entity-meta">
                      <strong>{t.supportedDatasets.length}</strong> supported dataset{t.supportedDatasets.length === 1 ? "" : "s"}
                      <span className="chips">
                        {t.supportedDatasets.map((d) => (
                          <span key={d} className="chip">
                            {d}
                          </span>
                        ))}
                      </span>
                    </div>
                    <Refs papers={papers.get(`task:${t.name}`)} />
                  </EntityCard>
                );
              })}
          </div>
          )}
        </Fragment>
      ))}
    </main>
  );
}

/** What a model cites: a model's folder may be a category (meds_tab) with the refs, and the model a child (meds_tab/tiny). */
export function modelPapers(papers: Map<string, EntityPapers>, name: string): EntityPapers | undefined {
  const own = papers.get(`model:${name}`);
  const parent = name.includes("/") ? papers.get(`model:${name.split("/")[0]}`) : undefined;
  if (!own || !parent) return own ?? parent;
  return { ...own, refs: [...parent.refs, ...own.refs], links: [...new Set([...parent.links, ...own.links])] };
}

export function ModelsPage({
  registry,
  rows,
  repo,
  colors,
  onNavigate,
}: {
  registry: Registry;
  rows: ResultRow[];
  repo: string;
  colors: Map<string, string>;
  onNavigate: Navigate;
}) {
  const { o, papers } = useEntities(registry, rows, repo);
  const [q, setQ] = useState("");
  // Models with only pending or local results (e.g. Ask-MEDS's meds_tab/medsboost) are listed too.
  const unaccepted = [...new Set(rows.filter((r) => r.source !== "accepted").map((r) => r.model))]
    .filter((name) => !o.models.some((m) => m.name === name))
    .map((name): ModelInfo => ({ name, description: undefined, links: [], registered: false, results: 0 }));
  const shown = [...o.models, ...unaccepted].filter((m) => matches(q, m.name, m.displayName, m.description));
  const sourcesOf = (model: string) => [...new Set(rows.filter((r) => r.model === model && r.source !== "accepted").map((r) => r.source))];
  const byDataset = (model: string) => {
    const m = new Map<string, number>();
    for (const r of rows) if (r.source === "accepted" && r.model === model) m.set(r.dataset, (m.get(r.dataset) ?? 0) + 1);
    return [...m].sort((a, b) => b[1] - a[1]);
  };
  const papersFor = (name: string) => modelPapers(papers, name);
  // Links to a model or its category folder (from READMEs) land on its card; a category on its first card.
  const familyOf = (name: string) => (name.includes("/") ? name.split("/")[0] : undefined);
  const firstOfFamily = new Set<string>();
  const anchorsFor = (name: string) => {
    const fam = familyOf(name);
    const out = [`model-${name}`];
    if (fam && !firstOfFamily.has(fam)) {
      firstOfFamily.add(fam);
      out.unshift(`model-${fam}`);
    }
    return out;
  };
  const manifest = registry.raw?.models;
  return (
    <main className="container margin-vert--lg">
      <PageHeader
        title="Models"
        intro="Training recipes registered in MEDS-DEV, not pretrained weights. Each runs on any MEDS dataset and task."
        docs={`${DOCS}/models`}
        query={q}
        setQuery={setQ}
        count={o.models.length}
      />
      <div className="row">
        {shown.map((m) => {
          const ds = byDataset(m.name);
          const own = entityReadme(manifest, "models", repo, m.name);
          const fam = familyOf(m.name);
          const family = fam ? entityReadme(manifest, "models", repo, fam) : undefined;
          return (
            <EntityCard
              key={m.name}
              anchors={anchorsFor(m.name)}
              title={<ModelPill name={m.name} color={colors.get(m.name)} />}
              // The key, which MEDS-DEV's commands take, under a display name.
              subtitle={m.displayName && <code className="entity-path">{m.name}</code>}
              badges={
                <>
                  {ASK_MEDS_MODELS.has(m.name) && <span className="badge askmeds">Ask-MEDS</span>}
                  {!m.registered && <span className="badge badge--unregistered">not registered</span>}
                </>
              }
              footer={
                <>
                  {ds.length > 0 && (
                    <button className="button button--sm button--primary" onClick={() => onNavigate("leaderboard", ds[0][0])}>
                      {m.results} results on the leaderboard
                    </button>
                  )}
                  <a
                    className="button button--sm button--secondary"
                    href={viewHref({ view: "model", model: m.name })}
                    onClick={(e) => {
                      if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
                      e.preventDefault();
                      openView({ view: "model", model: m.name });
                    }}
                  >
                    Model page
                  </a>
                  {m.registered && (
                    <a className="button button--sm button--secondary" href={sourceUrl(repo, "model", m.name)} target="_blank" rel="noreferrer">
                      MEDS-DEV source
                    </a>
                  )}
                </>
              }
            >
              <Description text={m.description} />
              <div className="entity-meta">
                {ds.length ? (
                  <>
                    Results on{" "}
                    {ds.map(([d, n]) => (
                      <span key={d} className="chip">
                        {d} ({n})
                      </span>
                    ))}
                  </>
                ) : (
                  <span className="muted">
                    No accepted results yet
                    {sourcesOf(m.name).length > 0 && ` (${sourcesOf(m.name).join(" and ")} results on the leaderboard)`}.
                  </span>
                )}
              </div>
              <Refs papers={papersFor(m.name)} />
              {own && <ReadmeDetails file={own} text={own.text} />}
              {family && <ReadmeDetails file={family} text={family.text} label={`${fam} README`} />}
            </EntityCard>
          );
        })}
      </div>
    </main>
  );
}
