import { Fragment, useMemo, useState } from "react";
import { formatCount } from "../data/overview";
import {
  COVERAGE,
  benchmarkMembers,
  coverageCounts,
  searchBenchmark,
  type Benchmark,
  type BenchmarkMembers,
  type BenchmarkTask,
  type Coverage,
  type Curated,
} from "../data/papers";
import type { Registry, ResultRow } from "../data/types";
import { LiteratureSection, TaskPaperSection, useLiterature, workMatches } from "./Literature";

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
  onOpenTask,
  onOpenDataset,
}: {
  curated: Curated;
  registry: Registry;
  rows: ResultRow[];
  onOpenTask: (task: string) => void;
  onOpenDataset: (dataset: string) => void;
}) {
  const resultsByTask = useMemo(() => {
    const m = new Map<string, number>();
    for (const r of rows) if (r.source === "accepted") m.set(r.task, (m.get(r.task) ?? 0) + 1);
    return m;
  }, [rows]);
  const [query, setQuery] = useState("");
  const members = useMemo(() => benchmarkMembers(curated, registry), [curated, registry]);
  const literature = useLiterature();
  const suiteNames = useMemo(() => new Map(curated.benchmarks.map((b) => [b.id, b.name])), [curated]);
  const literatureMatches = (q: string) => literature?.lit.works.filter((w) => workMatches(w, q, suiteNames)).length ?? 0;
  const benchmarks = curated.benchmarks.map((b) => ({ b, ...searchBenchmark(b, query) })).filter((x) => x.show);
  const nothing = query && !benchmarks.length && !literatureMatches(query);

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
            {formatCount(benchmarks.length)} benchmark{benchmarks.length === 1 ? "" : "s"}, {formatCount(literatureMatches(query))} work
            {literatureMatches(query) === 1 ? "" : "s"}
          </span>
        )}
      </div>
      {nothing && <div className="alert alert--info margin-bottom--md">Nothing on this page matches “{query}”.</div>}
      <nav className="toc" aria-label="On this page">
        <a href="#benchmarks">Benchmark suites</a>
        <a href="#task-overlap">Tasks by paper</a>
        <a href="#literature">Literature and resources</a>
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

      <TaskPaperSection query={query} curated={curated} onOpenTask={onOpenTask} />
      <LiteratureSection query={query} curated={curated} onOpenTask={onOpenTask} onOpenDataset={onOpenDataset} />
    </div>
  );
}
