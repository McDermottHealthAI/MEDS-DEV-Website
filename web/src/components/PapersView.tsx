import { Fragment, useMemo } from "react";
import {
  COVERAGE,
  bibLink,
  coverageCounts,
  entityPapers,
  shortAuthors,
  type Benchmark,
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

function ExtLink({ href, children }: { href: string; children?: React.ReactNode }) {
  return (
    <a href={href} target="_blank" rel="noreferrer">
      {children ?? href.replace(/^https?:\/\//, "")}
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

function BenchmarkCard({ b, registry, resultsByTask }: { b: Benchmark; registry: Registry; resultsByTask: Map<string, number> }) {
  const counts = coverageCounts(b);
  const categories = [...new Set(b.tasks.map((t) => t.category ?? ""))];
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
            {" · "}
            <ExtLink href={b.code}>code</ExtLink>
          </>
        )}
        {b.website && (
          <>
            {" · "}
            <ExtLink href={b.website}>website</ExtLink>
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
                {b.tasks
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
                              <span className="muted"> · {resultsByTask.get(mt) ?? 0} results</span>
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
  const tasks = [...registry.tasks].sort();
  const taskLinks = new Map(papers.filter((p) => p.kind === "task").map((p) => [p.name, p.links]));

  return (
    <div className="papers">
      <nav className="toc" aria-label="On this page">
        <a href="#benchmarks">Benchmark suites</a> · <a href="#task-sources">Task source papers</a> ·{" "}
        <a href="#entity-papers">Model and dataset papers</a>
      </nav>

      <section id="benchmarks">
        <h2 className="section-title">Benchmark suites covered by MEDS-DEV</h2>
        <p className="muted">
          Published benchmarks, their tasks, and how each maps to MEDS-DEV's released tasks:{" "}
          {(Object.keys(COVERAGE) as Coverage[]).map((c) => `${MARK[c]} ${LABEL[c]}: ${COVERAGE[c]}`).join("; ")}. Curated in{" "}
          <code>web/src/content/benchmarks.yaml</code>.
        </p>
        {curated.benchmarks.length ? (
          curated.benchmarks.map((b) => <BenchmarkCard key={b.id} b={b} registry={registry} resultsByTask={resultsByTask} />)
        ) : (
          <p className="empty">No benchmarks listed yet.</p>
        )}
      </section>

      <section id="task-sources" className="card">
        <div className="card-head">
          <h2>Task source papers</h2>
        </div>
        <p className="muted">
          Every task MEDS-DEV registers, with the papers its definition comes from: the task's own <code>metadata.links</code>{" "}
          in MEDS-DEV, plus <code>task_sources</code> in <code>benchmarks.yaml</code>.
        </p>
        {!registry.loaded ? (
          <p className="empty">The entity registry has not loaded; see the status bar.</p>
        ) : (
          <table className="results">
            <thead>
              <tr>
                <th>MEDS-DEV task</th>
                <th>Accepted results</th>
                <th>Source papers</th>
                <th>Benchmarks with a related task</th>
              </tr>
            </thead>
            <tbody>
              {tasks.map((t) => {
                const links = taskLinks.get(t) ?? [];
                const curatedSources = curated.task_sources[t] ?? [];
                const benches = curated.benchmarks.filter((b) => b.tasks.some((bt) => bt.meds_dev_tasks.includes(t)));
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
                          {s.note && <span className="muted"> · {s.note}</span>}
                        </div>
                      ))}
                    </td>
                    <td>
                      {benches.map((b) => (
                        <a key={b.id} href={`#benchmark-${b.id}`} className="bench-ref">
                          {b.name}
                        </a>
                      ))}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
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
              {papers
                .filter((p) => p.kind === kind)
                .map((p) => (
                  <div key={p.name} className="entity-paper">
                    <div>
                      <a href={p.sourceUrl} target="_blank" rel="noreferrer">
                        <code>{p.name}</code>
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
                  </div>
                ))}
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
