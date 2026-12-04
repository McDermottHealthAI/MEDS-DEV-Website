import { Fragment, useState } from "react";
import { higherIsBetter, type Cell, type Entry, type Matrix } from "../data/leaderboard";
import type { ResultRow } from "../data/types";
import { AskMedsBadge, SourceBadge, fmt } from "./Badges";
import { ModelPill } from "./ModelPill";

/** Sequential ramp (one hue, light to dark); 9 steps. Colors live in CSS (`--seq-N`). */
const STEPS = 9;
const step = (scaled: number) => Math.min(STEPS - 1, Math.round(scaled * (STEPS - 1)));

/** `abnormal_lab/cbc/anemia/first_24h` -> `cbc → anemia (first 24h)`, shown under its category. */
function taskLabel(task: string): string {
  const parts = task.split("/").slice(1);
  if (parts.length === 0) return task;
  if (parts.length === 1) return parts[0].replace(/_/g, " ");
  const last = parts.at(-1) as string;
  return `${parts.slice(0, -1).join(" → ")} (${last})`.replace(/_/g, " ");
}

interface Hover {
  x: number;
  y: number;
  entry: Entry;
  task: string;
  cell: Cell;
}

/**
 * Task x model heatmap for one dataset and metric, laid out like the MEDS website's benchmark table:
 * tasks as rows (grouped by category), models as columns, ranked left to right by mean rank. Color =
 * position within the task's row (darker = better on that task), since metric ranges differ a lot
 * between tasks; the value is always printed, so color is never the only carrier.
 */
export function Leaderboard({
  matrix,
  metric,
  weighting,
  colors,
  onSelect,
}: {
  matrix: Matrix;
  metric: string;
  weighting: string;
  colors: Map<string, string>;
  onSelect: (row: ResultRow) => void;
}) {
  const [hover, setHover] = useState<Hover | null>(null);
  const categories = [...new Set(matrix.tasks.map((t) => t.split("/")[0]))];
  const entries = matrix.entries;

  return (
    <section className="card">
      <div className="card-head">
        <h2>
          {metric} <span className="muted">· {higherIsBetter(metric) ? "higher is better" : "lower is better"} · {weighting}</span>
        </h2>
        <div className="legend" aria-hidden>
          <span>worse</span>
          {Array.from({ length: STEPS }, (_, i) => (
            <span key={i} className="legend-swatch" style={{ background: `var(--seq-${i})` }} />
          ))}
          <span>better, within each task</span>
        </div>
      </div>
      <div className="table-scroll">
        <table className="heatmap">
          <thead>
            <tr>
              <th className="sticky task-head">Task</th>
              {entries.map((e, i) => (
                <th key={e.key} className="model-head">
                  <div className="model-head__rank">#{e.meanRank === undefined ? "–" : i + 1}</div>
                  <ModelPill name={e.model} color={colors.get(e.model)} />
                  <div className="model-head__badges">
                    <SourceBadge source={e.source} />
                    {e.askMeds && <AskMedsBadge />}
                    {e.unregistered && (
                      <span className="badge unregistered" title="Model not registered in MEDS-DEV">
                        unregistered
                      </span>
                    )}
                  </div>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {categories.map((cat) => (
              <Fragment key={cat}>
                <tr className="group-row">
                  <th colSpan={entries.length + 1}>{cat.replace(/_/g, " ")}</th>
                </tr>
                {matrix.tasks
                  .filter((t) => t.split("/")[0] === cat)
                  .map((t) => (
                    <tr key={t}>
                      <th className="sticky task-name" scope="row" title={t}>
                        {taskLabel(t)}
                      </th>
                      {entries.map((e) => {
                        const c = e.cells.get(t);
                        if (!c) return <td key={e.key} className="cell empty" aria-label="no result">–</td>;
                        const s = c.scaled === undefined ? undefined : step(c.scaled);
                        return (
                          <td
                            key={e.key}
                            className={`cell${s === undefined ? " null" : ""}`}
                            style={s === undefined ? undefined : { background: `var(--seq-${s})`, color: `var(--seq-ink-${s})` }}
                            onMouseMove={(ev) => setHover({ x: ev.clientX, y: ev.clientY, entry: e, task: t, cell: c })}
                            onMouseLeave={() => setHover(null)}
                            onClick={() => onSelect(c.row)}
                            tabIndex={0}
                            onKeyDown={(ev) => ev.key === "Enter" && onSelect(c.row)}
                          >
                            {fmt(c.value)}
                            {c.rank === 1 && <span aria-label="best on this task"> ★</span>}
                            {c.all.length > 1 && <sup title={`${c.all.length} results; newest shown`}>×{c.all.length}</sup>}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
              </Fragment>
            ))}
          </tbody>
          <tfoot>
            <tr>
              <th className="sticky task-name" title="Mean of per-task ranks; a task without a value for this model counts as last place">
                Mean rank
              </th>
              {entries.map((e) => (
                <td key={e.key} className="summary">
                  {e.meanRank?.toFixed(2) ?? "–"}
                </td>
              ))}
            </tr>
            <tr>
              <th className="sticky task-name" title={`Mean ${metric} over the tasks this model has a value for`}>
                Mean {metric}
              </th>
              {entries.map((e) => (
                <td key={e.key} className="summary">
                  {fmt(e.meanValue)} <span className="muted">({e.tasksCovered}/{matrix.tasks.length})</span>
                </td>
              ))}
            </tr>
          </tfoot>
        </table>
      </div>
      {hover && (
        <div className="tooltip" style={{ left: hover.x + 14, top: hover.y + 14 }} role="tooltip">
          <div className="tt-title">
            {hover.entry.model} on {hover.task}
          </div>
          <div>
            {metric}: <strong>{fmt(hover.cell.value, 4)}</strong>
            {hover.cell.rank !== undefined && ` · rank ${hover.cell.rank}`}
          </div>
          <div className="muted">
            {hover.cell.row.source}
            {hover.cell.row.issue !== undefined && ` · issue #${hover.cell.row.issue}`} · {hover.cell.row.version}
          </div>
          {hover.cell.all.length > 1 && <div className="muted">{hover.cell.all.length} results; newest shown</div>}
          <div className="muted">Click for details</div>
        </div>
      )}
    </section>
  );
}
