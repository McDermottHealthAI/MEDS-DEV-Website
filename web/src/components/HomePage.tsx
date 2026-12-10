import { Fragment, useMemo, useState } from "react";
import { newResultIssueUrl } from "../data/config";
import { taskLabel } from "../data/tasks";
import { buildOverview, categoryLabel, formatCount, shortDescription, groupByCategory, submittedNote, type CoverageCell, type Overview } from "../data/overview";
import { useQueryState, writeParams } from "../queryState";
import type { Registry, ResultRow } from "../data/types";
import { ASK_MEDS } from "../content/links";
import { AskMedsLink } from "./AskMedsLink";
import { ModelPill, useModelLabel } from "./ModelPill";
import { UpsetPlot } from "./UpsetPlot";
import { HeroDrift } from "./HeroDrift";
import { Explorer } from "./Explorer";
import { useMinCoverage } from "./MinCoverage";
import { filterByCoverage, hasValue } from "../data/coverage";
import { DEFAULT_METRIC, DEFAULT_WEIGHTING } from "../data/leaderboard";
import { buildLanes } from "../data/drift";
import { useStyle } from "../styleOptions";

const plural = (n: number, one: string, many = `${one}s`) => `${formatCount(n)} ${n === 1 ? one : many}`;

/** A headline number; with `of`, set as "9 of 1,477". */
function Stat({ value, of, label, sub }: { value: number; of?: number; label: string; sub?: string }) {
  return (
    <div className="stat">
      <div className="stat__value">
        {formatCount(value)}
        {of !== undefined && <span className="stat__of"> of {formatCount(of)}</span>}
      </div>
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
  const modelLabel = useModelLabel();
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
            <button className="link-button" onClick={() => setOpenCats(new Set())}>
              Collapse all
            </button>
          </span>
        )}
      </div>
      {!all && withResults.length === 0 && <div className="alert alert--info">No task has results yet. Choose "All tasks" to see what is supported.</div>}
      <div className="table-scroll">
        <table className="coverage__table">
          <thead>
            <tr>
              <th className="coverage__corner">Task</th>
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
                        {categoryLabel(cat)}
                        <span className="category-toggle__count">
                          {plural(items.length, "task")}
                          {items.some((t) => hasResults(t.name)) && `, ${formatCount(items.filter((t) => hasResults(t.name)).length)} with results`}
                        </span>
                      </button>
                    ) : (
                      categoryLabel(cat)
                    )}
                  </th>
                </tr>
                {!folded(cat) && items
                  .map((t) => (
                    <tr key={t.name}>
                      <th className="coverage__task" scope="row" title={t.name}>
                        {taskLabel(t.name)}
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
                              <span key={m} className="model-dot" style={{ background: colors.get(m) }} aria-label={modelLabel(m)} />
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
              {hover.cell.accepted} accepted result{hover.cell.accepted === 1 ? "" : "s"}: {hover.cell.models.map(modelLabel).join(", ")}
            </div>
          ) : (
            <div>{hover.cell.supported ? "Supported, no results yet" : "Not a supported dataset for this task"}</div>
          )}
          {hover.cell.unaccepted > 0 && <div>{hover.cell.unaccepted} pending or local</div>}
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
  onOpenDataset,
  onSelect,
}: {
  registry: Registry;
  rows: ResultRow[];
  repo: string;
  colors: Map<string, string>;
  onNavigate: (page: "leaderboard" | "papers" | "datasets" | "tasks" | "models", dataset?: string) => void;
  onOpenDataset: (name: string) => void;
  /** Opens a result in the drawer (from the explorer's results list). */
  onSelect: (row: ResultRow) => void;
}) {
  const o = useMemo(() => buildOverview(registry, rows), [registry, rows]);
  const registered = {
    datasets: o.datasets.filter((d) => d.registered).length,
    tasks: o.tasks.filter((t) => t.registered).length,
    models: o.models.filter((m) => m.registered).length,
  };
  const withResults = (xs: { results: number }[]) => xs.filter((x) => x.results > 0).length;
  const { settings } = useStyle();
  // The explorer hides models below the minimum coverage, as on the leaderboard and the Explore page.
  const [minCov] = useMinCoverage();
  const explorerRows = useMemo(() => filterByCoverage(rows, minCov, hasValue(DEFAULT_WEIGHTING, DEFAULT_METRIC)).rows, [rows, minCov]);
  const lanes = useMemo(
    () =>
      buildLanes({
        datasets: o.datasets.filter((d) => d.registered),
        tasks: o.tasks.filter((t) => t.registered),
        models: o.models.filter((m) => m.registered),
      }),
    [o],
  );

  return (
    <>
      <Explorer
        variant="hero"
        rows={explorerRows}
        weighting={DEFAULT_WEIGHTING}
        metric={DEFAULT_METRIC}
        colors={colors}
        onSelect={onSelect}
        animate={settings.motion === "on"}
        hero={{
          background: settings.motion === "on" && <HeroDrift lanes={lanes} colors={colors} />,
          title: <h1 className="hero__title">MEDS-DEV</h1>,
          intro: (
            <>
            <p className="hero__subtitle">
              A Decentralized, Extensible Validation for machine learning research on health data.
            </p>
            <div className="hero-buttons">
              <button className="button button--secondary button--lg" onClick={() => onNavigate("leaderboard")}>
                View the leaderboard
              </button>
              <a className="button button--secondary button--lg" href={newResultIssueUrl(repo)} target="_blank" rel="noreferrer">
                Submit a result
              </a>
            </div>
            </>
          ),
        }}
      />

      <main>
        <section className="stats-band">
          <div className="container">
            {/* Row 1: what MEDS-DEV registers. Row 2: the combinations with results, and results submitted
                (accepted plus pending review; local files are not submitted). A non-breaking space keeps
                each "×" with the word after it if a label wraps. */}
            <div className="stats-grid">
              <Stat value={registered.datasets} label="Datasets" sub={`${formatCount(withResults(o.datasets))} with results`} />
              <Stat value={registered.tasks} label="Tasks" sub={`${formatCount(withResults(o.tasks.filter((t) => t.registered)))} with results`} />
              <Stat value={registered.models} label="Models" sub={`${formatCount(withResults(o.models))} with results`} />
              <Stat value={o.totals.coveredPairs} of={o.totals.supportedPairs} label={"Datasets\u00a0× tasks"} sub="with results" />
              <Stat
                value={o.totals.coveredTriples}
                of={o.totals.supportedTriples}
                label={"Datasets\u00a0× tasks\u00a0× models"}
                sub="with results"
              />
              <Stat value={o.totals.submitted} label="Submitted results" sub={submittedNote(o.totals)} />
            </div>
          </div>
        </section>

        <section className="container margin-top--xl">
          <div className="featured">
            <h2>Submit a result</h2>
            <ol className="steps">
              <li>Run a MEDS-DEV task on your MEDS dataset.</li>
              <li>Submit the result from Ask-MEDS or with the GitHub issue form.</li>
              <li>It appears here as pending at once, and as accepted when MEDS-DEV has validated it.</li>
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

        <section className="container margin-vert--xl">
          <div className="section-head">
            <div>
              <h2>Shared coverage</h2>
              <p>Which models, datasets and tasks have results in common.</p>
            </div>
          </div>
          <UpsetPlot rows={rows} colors={colors} onOpenDataset={(d) => onNavigate("leaderboard", d)} />
        </section>

        <details className="container margin-vert--xl home-fold" open>
          <summary className="section-head">
            <div>
              <h2>Results by task and dataset</h2>
              <p>Each dot is a model with an accepted result. Click the heading to fold the grid away.</p>
            </div>
            <div className="coverage-legend">
              {o.models
                .filter((m) => m.results > 0)
                .map((m) => (
                  <ModelPill key={m.name} name={m.name} color={colors.get(m.name)} />
                ))}
              <span className="legend-item">
                <span className="coverage__open" /> Supported, no results yet
              </span>
              <span className="legend-item">
                <span className="coverage__pending">+1</span> Pending or local
              </span>
            </div>
          </summary>
          {registry.loaded ? (
            <CoverageGrid o={o} colors={colors} onOpen={(d) => onNavigate("leaderboard", d)} />
          ) : (
            <div className="alert alert--warning">MEDS-DEV's entity registry did not load. The debug panel (press d) has details.</div>
          )}
        </details>

        <section className="container margin-vert--xl">
          <div className="row">
            <div className="col col--4">
              <h3>
                <button className="link-button heading-link" onClick={() => onNavigate("datasets")}>
                  Datasets
                </button>
              </h3>
              <ul className="entity-list">
                {o.datasets
                  .filter((d) => d.registered)
                  .map((d) => (
                    <li key={d.name} title={d.description}>
                      <button className="link-button entity-link" onClick={() => onOpenDataset(d.name)}>
                        <strong>{d.name}</strong>
                      </button>{" "}
                      <span className="muted">
                        {plural(d.supportedTasks, "task")}
                        {d.results ? `, ${plural(d.results, "result")}` : ""}
                      </span>
                      {d.accessPolicy && <span className="badge badge--policy">{d.accessPolicy.replace(/_/g, " ")}</span>}
                    </li>
                  ))}
              </ul>
            </div>
            <div className="col col--4">
              <h3>
                <button className="link-button heading-link" onClick={() => onNavigate("tasks")}>
                  Tasks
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
                        <strong>{categoryLabel(cat)}</strong>
                      </button>{" "}
                      <span className="muted">
                        {plural(items.length, "task")}
                        {results ? `, ${plural(results, "result")}` : ""}
                      </span>
                    </li>
                  );
                })}
              </ul>
              <p>
                <button className="button button--link padding-horiz--none" onClick={() => onNavigate("papers")}>
                  Published benchmarks these tasks cover
                </button>
              </p>
            </div>
            <div className="col col--4">
              <h3>
                <button className="link-button heading-link" onClick={() => onNavigate("models")}>
                  Models
                </button>
              </h3>
              <ul className="entity-list">
                {o.models.map((m) => (
                  <li key={m.name}>
                    <ModelPill name={m.name} color={colors.get(m.name)} />{" "}
                    <span className="muted">
                      {plural(m.results, "result")}
                      {!m.registered && ", not registered in MEDS-DEV"}
                    </span>
                    {m.description && <div className="entity-desc">{shortDescription(m.description)}</div>}
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </section>
      </main>
    </>
  );
}
