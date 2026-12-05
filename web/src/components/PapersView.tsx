import { Fragment, useMemo, useState } from "react";
import { categoryLabel, formatCount, groupByCategory } from "../data/overview";
import {
  COVERAGE,
  benchmarkMembers,
  bibLink,
  coverageCounts,
  entityPapers,
  searchBenchmark,
  shortAuthors,
  textMatch,
  type Benchmark,
  type BenchmarkMembers,
  type BenchmarkTask,
  type BibEntry,
  type Coverage,
  type Curated,
} from "../data/papers";
import type { Registry, ResultRow } from "../data/types";

const MARK: Record<Coverage, string> = { equivalent: "●", related: "◐", in_development: "◔", missing: "○" };
const LABEL: Record<Coverage, string> = { equivalent: "equivalent", related: "related", in_development: "in development", missing: "missing" };

function CoverageChip({ status }: { status: Coverage }) {
  return (
    <span className={`badge cov-${status}`} title={COVERAGE[status]}>
      {MARK[status]} {LABEL[status]}
    </span>
  );
}

/** `https://github.com/org/repo/blob/main/a/b/file.py#L3` -> `github.com/org/…/file.py#L3` (long URLs only). */
function shortUrl(href: string) {
  const bare = href.replace(/^https?:\/\//, "");
  if (bare.length <= 48) return bare;
  const parts = bare.split("/");
  return parts.length > 3 ? `${parts.slice(0, 2).join("/")}/…/${parts.at(-1)}` : bare;
}

function ExtLink({ href, children }: { href: string; children?: React.ReactNode }) {
  return (
    <a href={href} target="_blank" rel="noreferrer" title={href}>
      {children ?? shortUrl(href)}
    </a>
  );
}

function Citation({ e }: { e: BibEntry }) {
  const f = e.fields;
  const venue = f.journal ?? f.booktitle ?? f.howpublished ?? f.publisher;
  const link = bibLink(e);
  return (
    <li>
      {shortAuthors(f.author)}
      {f.year && ` (${f.year})`}. {link ? <ExtLink href={link}>{f.title ?? e.key}</ExtLink> : (f.title ?? e.key)}
      {venue && <span className="muted">. {venue}</span>}
    </li>
  );
}

function BenchmarkCard({
  b,
  tasks,
  members,
  membersSource,
  query,
  registry,
  resultsByTask,
}: {
  b: Benchmark;
  /** The tasks to list: all of them, or those matching the search. */
  tasks: BenchmarkTask[];
  /** The benchmark's MEDS-DEV tasks (from MEDS-DEV's tags, or the curated fallback). */
  members: string[];
  membersSource: BenchmarkMembers["source"];
  query: string;
  registry: Registry;
  resultsByTask: Map<string, number>;
}) {
  const counts = coverageCounts(b);
  const categories = [...new Set(tasks.map((t) => t.category ?? ""))];
  const filtered = tasks.length < b.tasks.length;
  return (
    <article className="card" id={`benchmark-${b.id}`}>
      <div className="card-head">
        <h2>
          {b.name}{" "}
          {!b.verified && (
            <span className="badge problem" title="The task mapping below has not been checked by a maintainer yet (verified: false)">
              mapping unverified
            </span>
          )}
        </h2>
        <div className="coverage-summary" aria-label="Coverage">
          {(Object.keys(COVERAGE) as Coverage[]).map((s) => (
            <span key={s} title={COVERAGE[s]}>
              {MARK[s]} {counts[s]} {LABEL[s]}
            </span>
          ))}
          <span className="muted">of {b.tasks.length} tasks</span>
        </div>
      </div>
      <p className="citation">
        {b.authors && `${b.authors} `}
        {b.year && `(${b.year}). `}
        <ExtLink href={b.url}>{b.title}</ExtLink>
        {b.venue && <span className="muted">. {b.venue}</span>}
        {b.code && (
          <>
            {". "}
            <ExtLink href={b.code}>Code</ExtLink>
          </>
        )}
        {b.website && (
          <>
            {". "}
            <ExtLink href={b.website}>Website</ExtLink>
          </>
        )}
      </p>
      {b.summary && <p>{b.summary}</p>}
      <p>
        MEDS-DEV dataset:{" "}
        {b.meds_dev_datasets.length
          ? b.meds_dev_datasets.map((d) => (
              <Fragment key={d}>
                <code>{d}</code>
                {registry.loaded && !registry.datasets.has(d) && <span className="badge unregistered">unregistered</span>}{" "}
              </Fragment>
            ))
          : <span className="muted">none yet</span>}
      </p>
      {membersSource !== "none" && (
        <p>
          MEDS-DEV tasks in this suite{" "}
          {membersSource === "tags" ? (
            <span className="muted">
              (tagged <code>{b.id}</code> in MEDS-DEV)
            </span>
          ) : (
            <span className="muted" title="MEDS-DEV's published entities carry no metadata.benchmarks tags yet">
              (the tasks listed as equivalent below; MEDS-DEV publishes no benchmark tags yet)
            </span>
          )}
          :{" "}
          {members.length
            ? members.map((t) => (
                <Fragment key={t}>
                  <code>{t}</code>
                  <span className="muted"> ({formatCount(resultsByTask.get(t) ?? 0)} results)</span>{" "}
                </Fragment>
              ))
            : <span className="muted">none yet</span>}
        </p>
      )}
      {/* Folded by default; a search opens it on the matching tasks. Remounts when the search starts or ends. */}
      <details className="fold" key={query ? "search" : "browse"} open={Boolean(query)}>
        <summary>
          {filtered
            ? `${formatCount(tasks.length)} of ${formatCount(b.tasks.length)} tasks match`
            : `Show the ${formatCount(b.tasks.length)} tasks and how each maps to MEDS-DEV`}
        </summary>
      <div className="table-scroll">
        <table className="results bench-tasks">
          <thead>
            <tr>
              <th>Task</th>
              <th>Definition (from the paper)</th>
              <th>In MEDS-DEV</th>
            </tr>
          </thead>
          <tbody>
            {categories.map((cat) => (
              <Fragment key={cat}>
                {cat && (
                  <tr className="group-row">
                    <th colSpan={3}>{cat}</th>
                  </tr>
                )}
                {tasks
                  .filter((t) => (t.category ?? "") === cat)
                  .map((t) => (
                    <tr key={t.name}>
                      <td className="nowrap">{t.name}</td>
                      <td>{t.definition ?? <span className="muted">–</span>}</td>
                      <td>
                        <CoverageChip status={t.status} />
                        {t.meds_dev_tasks.map((mt) =>
                          t.status === "in_development" ? (
                            <div key={mt}>
                              <code>{mt}</code>
                            </div>
                          ) : (
                            <div key={mt}>
                              <code>{mt}</code>
                              {registry.loaded && !registry.tasks.has(mt) && <span className="badge unregistered">unregistered</span>}
                              <span className="muted"> {formatCount(resultsByTask.get(mt) ?? 0)} results</span>
                            </div>
                          ),
                        )}
                        {t.link && (
                          <div className="small">
                            <ExtLink href={t.link}>{t.link.includes("/pull/") ? `pull request #${t.link.split("/pull/")[1]}` : "on the dev branch"}</ExtLink>
                          </div>
                        )}
                        {t.note && <div className="muted small">{t.note}</div>}
                      </td>
                    </tr>
                  ))}
              </Fragment>
            ))}
          </tbody>
        </table>
      </div>
      </details>
    </article>
  );
}

/**
 * Prior benchmark suites MEDS-DEV covers (curated, `src/content/benchmarks.yaml`), the papers MEDS-DEV
 * tasks come from, and the papers behind its models and datasets (from MEDS-DEV's own refs.bib files).
 */
export function PapersView({
  curated,
  registry,
  rows,
  repo,
}: {
  curated: Curated;
  registry: Registry;
  rows: ResultRow[];
  repo: string;
}) {
  const papers = useMemo(() => entityPapers(registry.raw, repo), [registry, repo]);
  const resultsByTask = useMemo(() => {
    const m = new Map<string, number>();
    for (const r of rows) if (r.source === "accepted") m.set(r.task, (m.get(r.task) ?? 0) + 1);
    return m;
  }, [rows]);
  const [query, setQuery] = useState("");
  const [openCats, setOpenCats] = useState<Set<string>>(new Set());
  const taskLinks = new Map(papers.filter((p) => p.kind === "task").map((p) => [p.name, p.links]));
  const members = useMemo(() => benchmarkMembers(curated, registry), [curated, registry]);
  /** The suites a MEDS-DEV task belongs to, and those that only list it as related. */
  const benchesFor = (t: string) => curated.benchmarks.filter((b) => members.tasks.get(b.id)?.includes(t));
  const relatedFor = (t: string) =>
    curated.benchmarks.filter((b) => !members.tasks.get(b.id)?.includes(t) && b.tasks.some((bt) => bt.meds_dev_tasks.includes(t)));
  const sourcesOf = (t: string) => ({ links: taskLinks.get(t) ?? [], curatedSources: curated.task_sources[t] ?? [] });
  const hasSource = (t: string) => {
    const { links, curatedSources } = sourcesOf(t);
    return links.length + curatedSources.length > 0;
  };

  const benchmarks = curated.benchmarks.map((b) => ({ b, ...searchBenchmark(b, query) })).filter((x) => x.show);
  const tasks = [...registry.tasks].sort().filter((t) => {
    const { links, curatedSources } = sourcesOf(t);
    return textMatch(query, t, ...links, ...curatedSources.flatMap((s) => [s.title, s.url, s.note]), ...[...benchesFor(t), ...relatedFor(t)].map((b) => b.name));
  });
  const taskGroups = groupByCategory(tasks);
  const catOpen = (c: string) => Boolean(query) || openCats.has(c);
  const toggleCat = (c: string) =>
    setOpenCats((s) => {
      const n = new Set(s);
      if (n.has(c)) n.delete(c);
      else n.add(c);
      return n;
    });
  const entityShown = papers.filter(
    (p) =>
      p.kind !== "task" &&
      textMatch(query, p.name, ...p.links, ...p.refs.flatMap((e) => [e.fields.title, e.fields.author, e.fields.journal, e.fields.booktitle])),
  );
  const nothing = query && !benchmarks.length && !tasks.length && !entityShown.length;

  return (
    <div className="papers">
      <div className="papers__search">
        <input
          className="search"
          type="search"
          placeholder="Search benchmarks, tasks, papers and authors"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          aria-label="Search this page"
        />
        {query && (
          <span className="muted small">
            {formatCount(benchmarks.length)} benchmark{benchmarks.length === 1 ? "" : "s"}, {formatCount(tasks.length)} task
            {tasks.length === 1 ? "" : "s"}, {formatCount(entityShown.length)} models and datasets
          </span>
        )}
      </div>
      {nothing && <div className="alert alert--info margin-bottom--md">Nothing on this page matches “{query}”.</div>}
      <nav className="toc" aria-label="On this page">
        <a href="#benchmarks">Benchmark suites</a>
        <a href="#task-sources">Task source papers</a>
        <a href="#entity-papers">Model and dataset papers</a>
      </nav>

      <section id="benchmarks">
        <h2 className="section-title">Benchmark suites covered by MEDS-DEV</h2>
        <p className="muted">
          Published benchmarks, their tasks, and how each maps to MEDS-DEV's released tasks:{" "}
          {(Object.keys(COVERAGE) as Coverage[]).map((c) => `${MARK[c]} ${LABEL[c]}: ${COVERAGE[c]}`).join("; ")}. Curated in{" "}
          <code>web/src/content/benchmarks.yaml</code>. A suite's MEDS-DEV tasks are those MEDS-DEV tags with its id in their{" "}
          <code>metadata.benchmarks</code>.
        </p>
        {benchmarks.length ? (
          benchmarks.map(({ b, tasks: shownTasks }) => (
            <BenchmarkCard
              key={b.id}
              b={b}
              tasks={shownTasks}
              members={members.tasks.get(b.id) ?? []}
              membersSource={members.source}
              query={query}
              registry={registry}
              resultsByTask={resultsByTask}
            />
          ))
        ) : (
          <p className="empty">{query ? "No benchmark matches the search." : "No benchmarks listed yet."}</p>
        )}
      </section>

      <section id="task-sources" className="card">
        <div className="card-head">
          <h2>Task source papers</h2>
        </div>
        <p className="muted">
          Every task MEDS-DEV registers, with the papers its definition comes from: the task's own <code>metadata.links</code>{" "}
          in MEDS-DEV, plus <code>task_sources</code> in <code>benchmarks.yaml</code>.{" "}
          {registry.loaded && (
            <>
              {formatCount([...registry.tasks].filter(hasSource).length)} of {formatCount(registry.tasks.size)} tasks have one recorded.
            </>
          )}
        </p>
        {!query && registry.loaded && (
          <p className="category-actions">
            <button className="link-button" onClick={() => setOpenCats(new Set(taskGroups.map((g) => g.category)))}>
              Expand all
            </button>
            <button className="link-button" onClick={() => setOpenCats(new Set())}>
              Collapse all
            </button>
          </p>
        )}
        {!registry.loaded ? (
          <p className="empty">The entity registry has not loaded; see the status bar.</p>
        ) : (
          <div className="table-scroll">
          <table className="results">
            <thead>
              <tr>
                <th>MEDS-DEV task</th>
                <th>Accepted results</th>
                <th>Source papers</th>
                <th>Benchmark suites</th>
              </tr>
            </thead>
            {taskGroups.map(({ category, items }) => (
            <tbody key={category}>
              <tr className="group-row">
                <th colSpan={4}>
                  <button className="category-toggle category-toggle--small" aria-expanded={catOpen(category)} onClick={() => toggleCat(category)} disabled={Boolean(query)}>
                    <span className="category-toggle__caret" aria-hidden="true">
                      {catOpen(category) ? "▾" : "▸"}
                    </span>
                    {categoryLabel(category)}
                    <span className="category-toggle__count">
                      {formatCount(items.length)} task{items.length === 1 ? "" : "s"}, {formatCount(items.filter(hasSource).length)} with a source paper
                    </span>
                  </button>
                </th>
              </tr>
              {catOpen(category) && items.map((t) => {
                const { links, curatedSources } = sourcesOf(t);
                const benches = benchesFor(t);
                const related = relatedFor(t);
                return (
                  <tr key={t}>
                    <td>
                      <code>{t}</code>
                    </td>
                    <td className="num">{resultsByTask.get(t) ?? 0}</td>
                    <td>
                      {links.length + curatedSources.length === 0 && <span className="muted">none recorded</span>}
                      {links.map((l) => (
                        <div key={l}>
                          <ExtLink href={l} />
                        </div>
                      ))}
                      {curatedSources.map((s) => (
                        <div key={s.url}>
                          <ExtLink href={s.url}>{s.title}</ExtLink>
                          {s.note && <span className="muted"> ({s.note})</span>}
                        </div>
                      ))}
                    </td>
                    <td>
                      {benches.map((b) => (
                        <a key={b.id} href={`#benchmark-${b.id}`} className="bench-ref">
                          {b.name}
                        </a>
                      ))}
                      {related.map((b) => (
                        <a key={b.id} href={`#benchmark-${b.id}`} className="bench-ref muted" title={`Related to a ${b.name} task, not part of the suite`}>
                          related: {b.name}
                        </a>
                      ))}
                    </td>
                  </tr>
                );
              })}
            </tbody>
            ))}
          </table>
          </div>
        )}
      </section>

      <section id="entity-papers" className="card">
        <div className="card-head">
          <h2>Papers behind MEDS-DEV models and datasets</h2>
        </div>
        <p className="muted">
          From each entity's <code>refs.bib</code> and <code>metadata.links</code> in MEDS-DEV, so this list updates itself.
        </p>
        <div className="entity-papers">
          {(["model", "dataset"] as const).map((kind) => (
            <div key={kind}>
              <h3>{kind}s</h3>
              {entityShown.filter((p) => p.kind === kind).length === 0 && <p className="muted small">No {kind} matches.</p>}
              {entityShown
                .filter((p) => p.kind === kind)
                .map((p) => (
                  <details key={`${p.name}:${query ? "search" : "browse"}`} className="entity-paper fold" open={Boolean(query)}>
                    <summary>
                      <code>{p.name}</code>{" "}
                      <span className="muted small">
                        {formatCount(p.refs.length)} paper{p.refs.length === 1 ? "" : "s"}
                        {p.links.length > 0 && `, ${formatCount(p.links.length)} link${p.links.length === 1 ? "" : "s"}`}
                      </span>
                    </summary>
                    <div className="small">
                      <a href={p.sourceUrl} target="_blank" rel="noreferrer">
                        MEDS-DEV source
                      </a>
                    </div>
                    {p.refs.length > 0 && (
                      <ul>
                        {p.refs.map((e) => (
                          <Citation key={e.key} e={e} />
                        ))}
                      </ul>
                    )}
                    {p.links.length > 0 && (
                      <div className="links muted small">
                        {p.links.map((l) => (
                          <Fragment key={l}>
                            <ExtLink href={l} />{" "}
                          </Fragment>
                        ))}
                      </div>
                    )}
                  </details>
                ))}
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
