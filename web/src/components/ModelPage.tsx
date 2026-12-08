import { useEffect, useMemo, type MouseEvent, type ReactNode } from "react";
import { metricLabel, weightingLabel } from "../data/metrics";
import { DEFAULT_METRIC, DEFAULT_WEIGHTING, higherIsBetter } from "../data/leaderboard";
import { modelFamily, modelResultSummary, modelSiblings } from "../data/models";
import { ASK_MEDS_MODELS } from "../data/normalize";
import { entityReadme } from "../data/tasks";
import type { DataConfig } from "../data/config";
import type { Registry, ResultRow } from "../data/types";
import { viewHref } from "../queryState";
import { fmt } from "./Badges";
import { Description, Refs, modelPapers, sourceUrl, useEntities } from "./EntityPages";
import { ReadmeDetails } from "./Markdown";
import { ModelPill, useModelLabel } from "./ModelPill";
import { ResultsTable } from "./ResultsTable";
import { taskLabel } from "./TaskGroups";

/** A link to another page of this site that opens in place, and still works as a link (new tab, copy). */
function PageLink({ href, title, onOpen, children }: { href: string; title?: string; onOpen: () => void; children: ReactNode }) {
  return (
    <a
      href={href}
      title={title}
      onClick={(e: MouseEvent) => {
        if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
        e.preventDefault();
        onOpen();
      }}
    >
      {children}
    </a>
  );
}

/**
 * A model's own page (`?view=model&model=<name>`), from what MEDS-DEV publishes: its description, links,
 * references and READMEs from the model registry, and its results per dataset.
 */
export function ModelPage({
  model,
  registry,
  rows,
  cfg,
  colors,
  onBack,
  onLeaderboard,
  onOpenDataset,
  onOpenTask,
  onSelect,
}: {
  model: string;
  registry: Registry;
  rows: ResultRow[];
  cfg: DataConfig;
  colors: Map<string, string>;
  onBack: () => void;
  onLeaderboard: (dataset: string) => void;
  onOpenDataset: (dataset: string) => void;
  onOpenTask: (task: string) => void;
  onSelect: (row: ResultRow) => void;
}) {
  const { repo } = cfg;
  const { o, papers } = useEntities(registry, rows, repo);
  const info = o.models.find((m) => m.name === model);
  const label = useModelLabel()(model);
  const own = useMemo(() => rows.filter((r) => r.model === model), [rows, model]);
  const summary = useMemo(() => modelResultSummary(rows, model, DEFAULT_WEIGHTING, DEFAULT_METRIC), [rows, model]);
  const manifest = registry.raw?.models;
  const readme = entityReadme(manifest, "models", repo, model);
  const fam = modelFamily(model);
  const familyReadme = fam ? entityReadme(manifest, "models", repo, fam) : undefined;
  const siblings = modelSiblings(
    [...new Set([...o.models.map((m) => m.name), ...rows.map((r) => r.model)])].sort(),
    model,
  );

  useEffect(() => {
    document.title = `${label} · MEDS-DEV models`;
    return () => {
      document.title = "MEDS-DEV";
    };
  }, [label]);

  const back = (
    <PageLink href={viewHref({ view: "models" })} onOpen={onBack}>
      ← All models
    </PageLink>
  );

  if (!info && own.length === 0)
    return (
      <main className="container margin-vert--lg">
        <span className="task-back">{back}</span>
        <h1>Unknown model</h1>
        <div className="alert alert--warning">
          MEDS-DEV has no model <code>{model}</code> and no results name it.
        </div>
      </main>
    );

  const registered = info?.registered ?? false;
  const accepted = own.filter((r) => r.source === "accepted");
  const datasets = new Set(accepted.map((r) => r.dataset)).size;
  const tasks = new Set(accepted.map((r) => r.task)).size;
  const unranked = own.length - accepted.length;

  return (
    <main className="container margin-vert--lg task-page">
      <span className="task-back">{back}</span>
      <p className="task-eyebrow">Model{fam ? `, ${fam} family` : ""}</p>
      <h1 className="task-title model-title">
        <span className="model-title__dot" style={{ background: colors.get(model) ?? "#8a8a8a" }} aria-hidden />
        {label}
      </h1>
      <p className="task-subtitle">
        {/* The key, which MEDS-DEV's commands take; the heading shows it already when there is no display name. */}
        {label !== model && <code title="The model's name in MEDS-DEV (model=...)">{model}</code>}
        {ASK_MEDS_MODELS.has(model) && <span className="badge askmeds">Ask-MEDS</span>}
        {!registered && <span className="badge badge--unregistered">not registered in MEDS-DEV</span>}
      </p>

      <Description text={info?.description} />
      <Refs papers={modelPapers(papers, model)} />

      <div className="model-stats">
        <div>
          <strong>{accepted.length}</strong>
          <span>accepted results</span>
        </div>
        <div>
          <strong>{datasets}</strong>
          <span>datasets</span>
        </div>
        <div>
          <strong>{tasks}</strong>
          <span>tasks</span>
        </div>
        {unranked > 0 && (
          <div>
            <strong>{unranked}</strong>
            <span>pending or local</span>
          </div>
        )}
      </div>

      <div className="file-actions margin-vert--md">
        {registered && (
          <a className="button button--sm button--secondary" href={sourceUrl(repo, "model", model)} target="_blank" rel="noreferrer">
            MEDS-DEV source
          </a>
        )}
      </div>

      {siblings.length > 0 && (
        <div className="entity-meta">
          Same family:{" "}
          <span className="chips">
            {siblings.map((m) => (
              <ModelPill key={m} name={m} color={colors.get(m)} />
            ))}
          </span>
        </div>
      )}

      <section className="task-section">
        <h2>Results by dataset</h2>
        {summary.length === 0 ? (
          <p className="muted">No results for this model yet.</p>
        ) : (
          <div className="table-scroll">
            <table className="task-results">
              <thead>
                <tr>
                  <th>Dataset</th>
                  <th className="num">Accepted</th>
                  <th className="num" title="Open submissions and local files, not ranked">
                    Pending / local
                  </th>
                  <th className="num">Tasks</th>
                  <th className="num" title={`${metricLabel(DEFAULT_METRIC)}, ${weightingLabel(DEFAULT_WEIGHTING).toLowerCase()}: mean over the tasks (newest accepted result per task), ± SD`}>
                    Mean {metricLabel(DEFAULT_METRIC)} {higherIsBetter(DEFAULT_METRIC) ? "↑" : "↓"}
                  </th>
                  <th>Best task</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {summary.map((d) => (
                  <tr key={d.dataset}>
                    <td>
                      <PageLink href={viewHref({ view: "dataset", dataset: d.dataset })} onOpen={() => onOpenDataset(d.dataset)}>
                        <strong>{d.dataset}</strong>
                      </PageLink>
                    </td>
                    <td className="num">{d.accepted}</td>
                    <td className="num">{d.pending + d.local || ""}</td>
                    <td className="num">{d.tasks || ""}</td>
                    <td className="num">
                      {d.stats ? (
                        <>
                          {fmt(d.stats.mean)}
                          {d.stats.sd !== undefined && <span className="muted small"> ±{fmt(d.stats.sd)} (n={d.stats.n})</span>}
                        </>
                      ) : (
                        <span className="muted">–</span>
                      )}
                    </td>
                    <td>
                      {d.best ? (
                        <>
                          <PageLink href={viewHref({ view: "task", task: d.best.task })} title={d.best.task} onOpen={() => onOpenTask(d.best!.task)}>
                            {taskLabel(d.best.task)}
                          </PageLink>{" "}
                          <span className="muted small">{fmt(d.best.value)}</span>
                        </>
                      ) : (
                        <span className="muted">–</span>
                      )}
                    </td>
                    <td>
                      <button className="button button--sm button--primary" onClick={() => onLeaderboard(d.dataset)}>
                        Leaderboard
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {own.length > 0 && (
        <section className="task-section">
          <ResultsTable rows={own} weighting={DEFAULT_WEIGHTING} metric={DEFAULT_METRIC} colors={colors} showDataset onSelect={onSelect} />
        </section>
      )}

      {(readme || familyReadme) && (
        <section className="task-section">
          <h2>Documentation</h2>
          <p className="muted small">The model&rsquo;s README{familyReadme && readme ? "s" : ""} in MEDS-DEV.</p>
          {readme && <ReadmeDetails file={readme} text={readme.text} />}
          {familyReadme && <ReadmeDetails file={familyReadme} text={familyReadme.text} label={`${fam} README`} />}
        </section>
      )}
    </main>
  );
}
