import { Fragment, useMemo, useState } from "react";
import { newResultIssueUrl } from "../data/config";
import { buildOverview, formatCount, groupByCategory, type CoverageCell, type Overview } from "../data/overview";
import { useQueryState, writeParams } from "../queryState";
import type { Registry, ResultRow } from "../data/types";
import { ASK_MEDS } from "../content/links";
import { AskMedsLink } from "./AskMedsLink";
import { ModelPill } from "./ModelPill";
import { UpsetPlot } from "./UpsetPlot";

const prettyCategory = (c: string) => c.replace(/_/g, " ");
/** `abnormal_lab/cbc/anemia/first_24h` -> `cbc → anemia (first_24h)` within its category. */
function shortTask(name: string): string {
  const parts = name.split("/").slice(1);
  if (!parts.length) return name;
  const last = parts.at(-1) as string;
  const body = parts.length > 1 ? parts.slice(0, -1).join(" → ") : last;
  return parts.length > 1 ? `${body.replace(/_/g, " ")} (${last.replace(/_/g, " ")})` : body.replace(/_/g, " ");
}

function Stat({ value, label, sub }: { value: number | string; label: string; sub?: string }) {
  return (
    <div className="col stat">
      <div className="stat__value">{typeof value === "number" ? formatCount(value) : value}</div>
      <div className="stat__label">{label}</div>
      {sub && <div className="stat__sub">{sub}</div>}
    </div>
  );
}

interface Hover {
  x: number;
  y: number;
  task: string;
  dataset: string;
  cell: CoverageCell;
}

function CoverageGrid({
  o,
  colors,
  onOpen,
}: {
  o: Overview;
  colors: Map<string, string>;
  onOpen: (dataset: string) => void;
}) {
  const [hover, setHover] = useState<Hover | null>(null);
  // Rows: only tasks with a result (default), or every task with its categories folded.
  const [rowsMode, setRowsMode] = useQueryState("grid", "results");
  const [openCats, setOpenCats] = useState<Set<string>>(new Set());
  const hasResults = (t: string) => o.datasets.some((d) => {
    const c = o.cell(t, d.name);
    return c.accepted > 0 || c.unaccepted > 0;
  });
  const withResults = o.tasks.filter((t) => hasResults(t.name));
  const all = rowsMode === "all";
  const groups = groupByCategory(all ? o.tasks : withResults, (t) => t.name);
  const folded = (c: string) => all && !openCats.has(c);
  const toggle = (c: string) =>
    setOpenCats((s) => {
      const n = new Set(s);
      if (n.has(c)) n.delete(c);
      else n.add(c);
      return n;
    });
  return (
    <div className="coverage">
      <div className="filters coverage__filters">
        <label className="field">
          <span className="field__label">Rows</span>
          <select value={all ? "all" : "results"} onChange={(e) => setRowsMode(e.target.value)}>
            <option value="results">Tasks with results ({formatCount(withResults.length)})</option>
            <option value="all">All tasks ({formatCount(o.tasks.length)}), by category</option>
          </select>
        </label>
        {all && (
          <span className="coverage__fold-actions">
            <button className="link-button" onClick={() => setOpenCats(new Set(groups.map((g) => g.category)))}>
              Expand all
            </button>
            {" · "}
            <button className="link-button" onClick={() => setOpenCats(new Set())}>
              Collapse all
            </button>
          </span>
        )}
      </div>
      {!all && withResults.length === 0 && <div className="alert alert--info">No task has results yet: choose "All tasks" to see what is supported.</div>}
      <div className="table-scroll">
        <table className="coverage__table">
          <thead>
            <tr>
              <th className="coverage__corner">Task \ Dataset</th>
              {o.datasets.map((d) => (
                <th key={d.name} className="coverage__dataset" title={d.description ?? d.name}>
                  <span>{d.name}</span>
                  {!d.registered && <span className="badge badge--unregistered">unregistered</span>}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {groups.map(({ category: cat, items }) => (
              <Fragment key={cat}>
                <tr className="group-row">
                  <th colSpan={o.datasets.length + 1}>
                    {all ? (
                      <button className="category-toggle category-toggle--small" aria-expanded={!folded(cat)} onClick={() => toggle(cat)}>
                        <span className="category-toggle__caret" aria-hidden="true">
                          {folded(cat) ? "▸" : "▾"}
                        </span>
                        {prettyCategory(cat)}
                        <span className="category-toggle__count">
                          {formatCount(items.length)} tasks
                          {items.some((t) => hasResults(t.name)) && ` · ${formatCount(items.filter((t) => hasResults(t.name)).length)} with results`}
                        </span>
                      </button>
                    ) : (
                      prettyCategory(cat)
                    )}
                  </th>
                </tr>
                {!folded(cat) && items
                  .map((t) => (
                    <tr key={t.name}>
                      <th className="coverage__task" scope="row" title={t.name}>
                        {shortTask(t.name)}
                        {!t.registered && (
                          <span className="badge badge--unregistered" title="Not in MEDS-DEV's current task registry">
                            removed
                          </span>
                        )}
                      </th>
                      {o.datasets.map((d) => {
                        const c = o.cell(t.name, d.name);
                        const state = c.accepted ? "covered" : c.supported ? "supported" : "none";
                        return (
                          <td
                            key={d.name}
                            className={`coverage__cell coverage__cell--${state}`}
                            onMouseMove={(e) => (state === "none" && !c.unaccepted ? setHover(null) : setHover({ x: e.clientX, y: e.clientY, task: t.name, dataset: d.name, cell: c }))}
                            onMouseLeave={() => setHover(null)}
                            onClick={() => (c.accepted || c.unaccepted) && onOpen(d.name)}
                          >
                            {c.models.map((m) => (
                              <span key={m} className="model-dot" style={{ background: colors.get(m) }} aria-label={m} />
                            ))}
                            {state === "supported" && <span className="coverage__open" aria-label="supported, no results yet" />}
                            {c.unaccepted > 0 && <span className="coverage__pending">+{c.unaccepted}</span>}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
              </Fragment>
            ))}
          </tbody>
        </table>
      </div>
      {hover && (
        <div className="tooltip" style={{ left: hover.x + 14, top: hover.y + 14 }} role="tooltip">
          <div className="tt-title">
            {hover.task} on {hover.dataset}
          </div>
          {hover.cell.models.length ? (
            <div>
              {hover.cell.accepted} accepted result{hover.cell.accepted === 1 ? "" : "s"}: {hover.cell.models.join(", ")}
            </div>
          ) : (
            <div>{hover.cell.supported ? "Supported, no results yet" : "Not a supported dataset for this task"}</div>
          )}
          {hover.cell.unaccepted > 0 && <div>{hover.cell.unaccepted} pending or local (not yet accepted)</div>}
          {(hover.cell.accepted > 0 || hover.cell.unaccepted > 0) && <div className="muted">Click to open the leaderboard</div>}
        </div>
      )}
    </div>
  );
}

/** The landing page: what MEDS-DEV covers, and what has been benchmarked so far. */
export function HomePage({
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
  onNavigate: (page: "leaderboard" | "papers" | "datasets" | "tasks" | "models", dataset?: string) => void;
}) {
  const o = useMemo(() => buildOverview(registry, rows), [registry, rows]);
  const registered = {
    datasets: o.datasets.filter((d) => d.registered).length,
    tasks: o.tasks.filter((t) => t.registered).length,
    models: o.models.filter((m) => m.registered).length,
  };
  const withResults = (xs: { results: number }[]) => xs.filter((x) => x.results > 0).length;
  const unaccepted = o.totals.pending + o.totals.local;

  return (
    <>
      <header className="hero hero--primary hero-banner">
        <div className="container">
          <h1 className="hero__title">MEDS-DEV</h1>
          <p className="hero__subtitle">
            A decentralized, extensible benchmark for reproducible and comparable machine learning on health data in MEDS
          </p>
          <div className="hero-buttons">
            <button className="button button--secondary button--lg" onClick={() => onNavigate("leaderboard")}>
              View the leaderboard
            </button>
            <a className="button button--secondary button--lg" href={newResultIssueUrl(repo)} target="_blank" rel="noreferrer">
              Submit a result
            </a>
          </div>
        </div>
      </header>

      <main>
        <section className="stats-band">
          <div className="container">
            <div className="row">
              <Stat value={registered.datasets} label="Datasets" sub={`${formatCount(withResults(o.datasets))} with results`} />
              <Stat value={registered.tasks} label="Tasks" sub={`${formatCount(withResults(o.tasks.filter((t) => t.registered)))} with results`} />
              <Stat value={registered.models} label="Models" sub={`${formatCount(withResults(o.models))} with results`} />
              <Stat
                value={o.totals.accepted}
                label="Accepted results"
                sub={unaccepted ? `+ ${formatCount(o.totals.pending)} pending, ${formatCount(o.totals.local)} local` : "from submitted issues"}
              />
              <Stat
                value={`${formatCount(o.totals.coveredPairs)}/${formatCount(o.totals.supportedPairs)}`}
                label="Task × dataset pairs"
                sub="benchmarked / supported"
              />
              <Stat
                value={`${formatCount(o.totals.coveredTriples)}/${formatCount(o.totals.supportedTriples)}`}
                label="Model × task × dataset"
                sub="benchmarked / possible"
              />
            </div>
          </div>
        </section>

        <section className="container margin-vert--xl">
          <div className="section-head">
            <div>
              <h2>Which combinations have results</h2>
              <p>
                An UpSet plot of every result. Each row is a set, for example a dataset. Each column is a combination of
                sets, marked by the dots below it, and its bar counts what has results in that combination, for example
                the task × model pairs run on exactly MIMIC-IV and eICU. The bars on the left give each set's total.
                Change what the rows and bars mean with the dropdowns.
              </p>
            </div>
          </div>
          <UpsetPlot rows={rows} colors={colors} onOpenDataset={(d) => onNavigate("leaderboard", d)} />
        </section>

        <section className="container margin-vert--xl">
          <div className="section-head">
            <div>
              <h2>What has been benchmarked</h2>
              <p>
                Every MEDS-DEV task (rows) on every dataset (columns). A dot is a model with an accepted result; an open
                circle means the task supports the dataset but nobody has submitted a result yet.
              </p>
            </div>
            <div className="coverage-legend">
              {o.models.map((m) => (
                <ModelPill key={m.name} name={m.name} color={colors.get(m.name)} />
              ))}
              <span className="legend-item">
                <span className="coverage__open" /> supported, no results
              </span>
              <span className="legend-item">
                <span className="coverage__pending">+1</span> pending or local
              </span>
            </div>
          </div>
          {registry.loaded ? (
            <CoverageGrid o={o} colors={colors} onOpen={(d) => onNavigate("leaderboard", d)} />
          ) : (
            <div className="alert alert--warning">MEDS-DEV's entity registry did not load; open the debug panel (d).</div>
          )}
        </section>

        <section className="container margin-vert--xl">
          <div className="row">
            <div className="col col--4">
              <h3>
                <button className="link-button heading-link" onClick={() => onNavigate("datasets")}>
                  Datasets →
                </button>
              </h3>
              <ul className="entity-list">
                {o.datasets
                  .filter((d) => d.registered)
                  .map((d) => (
                    <li key={d.name} title={d.description}>
                      <strong>{d.name}</strong>{" "}
                      <span className="muted">
                        · {d.supportedTasks} task{d.supportedTasks === 1 ? "" : "s"}
                        {d.results ? ` · ${d.results} results` : ""}
                      </span>
                      {d.accessPolicy && <span className="badge badge--policy">{d.accessPolicy.replace(/_/g, " ")}</span>}
                    </li>
                  ))}
              </ul>
            </div>
            <div className="col col--4">
              <h3>
                <button className="link-button heading-link" onClick={() => onNavigate("tasks")}>
                  Tasks →
                </button>
              </h3>
              <ul className="entity-list">
                {groupByCategory(o.tasks.filter((t) => t.registered), (t) => t.name).map(({ category: cat, items }) => {
                  const results = items.reduce((n, t) => n + t.results, 0);
                  return (
                    <li key={cat}>
                      <button
                        className="link-button"
                        onClick={() => {
                          writeParams({ cat });
                          onNavigate("tasks");
                        }}
                      >
                        <strong>{prettyCategory(cat)}</strong>
                      </button>{" "}
                      <span className="muted">
                        · {formatCount(items.length)} task{items.length === 1 ? "" : "s"}
                        {results ? ` · ${formatCount(results)} results` : ""}
                      </span>
                    </li>
                  );
                })}
              </ul>
              <p>
                <button className="button button--link padding-horiz--none" onClick={() => onNavigate("papers")}>
                  Which published benchmarks do these cover? →
                </button>
              </p>
            </div>
            <div className="col col--4">
              <h3>
                <button className="link-button heading-link" onClick={() => onNavigate("models")}>
                  Models →
                </button>
              </h3>
              <ul className="entity-list">
                {o.models.map((m) => (
                  <li key={m.name}>
                    <ModelPill name={m.name} color={colors.get(m.name)} />{" "}
                    <span className="muted">
                      {m.results} result{m.results === 1 ? "" : "s"}
                      {!m.registered && " · not registered in MEDS-DEV"}
                    </span>
                    {m.description && <div className="entity-desc">{m.description.split(/(?<=\.)\s/)[0]}</div>}
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </section>

        <section className="container margin-bottom--xl">
          <div className="featured">
            <div className="featured__eyebrow">From Ask-MEDS to the leaderboard</div>
            <h2>Submit a result in three steps</h2>
            <ol className="steps">
              <li>
                <strong>Run</strong> a MEDS-DEV task on your MEDS dataset, e.g. with Ask-MEDS's <em>Bring an ACES config</em>.
              </li>
              <li>
                <strong>Submit</strong> with <em>Submit to the MEDS-DEV leaderboard</em> (or the issue form): it opens a
                prefilled <em>Benchmark Result Submission</em> issue on MEDS-DEV.
              </li>
              <li>
                <strong>Appear here</strong> as <em>pending</em> right away, and as an accepted result once MEDS-DEV's
                workflow has validated it.
              </li>
            </ol>
            <div className="hero-buttons">
              <AskMedsLink href={ASK_MEDS.home} className="button button--primary button--lg">
                Open Ask-MEDS
              </AskMedsLink>
              <a className="button button--secondary button--lg" href={newResultIssueUrl(repo)} target="_blank" rel="noreferrer">
                Open the submission form
              </a>
            </div>
            <p className="margin-top--md margin-bottom--none">
              <AskMedsLink href={ASK_MEDS.submitGuide}>How Ask-MEDS submits a result</AskMedsLink>
            </p>
          </div>
        </section>
      </main>
    </>
  );
}
