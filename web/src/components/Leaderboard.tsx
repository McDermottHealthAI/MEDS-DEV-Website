import { useState } from "react";
import { higherIsBetter, type Cell, type Entry, type Matrix } from "../data/leaderboard";
import type { ResultRow } from "../data/types";
import { AskMedsBadge, SourceBadge, fmt } from "./Badges";

/** Sequential ramp (one hue, light to dark); 9 steps. Colors live in CSS (`--seq-N`), per theme. */
const STEPS = 9;
const step = (scaled: number) => Math.min(STEPS - 1, Math.round(scaled * (STEPS - 1)));

interface Hover {
  x: number;
  y: number;
  entry: Entry;
  task: string;
  cell: Cell;
}

/**
 * Model x task heatmap for one dataset and metric. Color = position within the task's column
 * (darker = better on that task), since metric ranges differ a lot between tasks. The value and
 * the rank are always printed, so the color is never the only carrier.
 */
export function Leaderboard({
  matrix,
  metric,
  weighting,
  onSelect,
}: {
  matrix: Matrix;
  metric: string;
  weighting: string;
  onSelect: (row: ResultRow) => void;
}) {
  const [hover, setHover] = useState<Hover | null>(null);
  const shortTask = (t: string) => t.split("/").join(" / ");

  return (
    <section className="card">
      <div className="card-head">
        <h2>
          Leaderboard <span className="muted">· {metric} {higherIsBetter(metric) ? "(higher is better)" : "(lower is better)"} · {weighting}</span>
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
              <th className="sticky">#</th>
              <th className="sticky model-col">Model</th>
              <th title="Mean of per-task ranks; a task without a value for this model counts as last place">Mean rank</th>
              <th title={`Mean ${metric} over covered tasks`}>Mean</th>
              {matrix.tasks.map((t) => (
                <th key={t} className="task-col" title={t}>
                  {shortTask(t)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {matrix.entries.map((e, i) => (
              <tr key={e.key}>
                <td className="sticky rank">{e.meanRank === undefined ? "–" : i + 1}</td>
                <th className="sticky model-col" scope="row">
                  <code>{e.model}</code> <SourceBadge source={e.source} />
                  {e.askMeds && <AskMedsBadge />}
                  {e.unregistered && (
                    <span className="badge unregistered" title="Model not registered in MEDS-DEV">
                      unregistered
                    </span>
                  )}
                </th>
                <td className="num">{e.meanRank?.toFixed(2) ?? "–"}</td>
                <td className="num">
                  {fmt(e.meanValue)} <span className="muted">({e.tasksCovered}/{matrix.tasks.length})</span>
                </td>
                {matrix.tasks.map((t) => {
                  const c = e.cells.get(t);
                  if (!c) return <td key={t} className="cell empty" aria-label="no result" />;
                  const s = c.scaled === undefined ? undefined : step(c.scaled);
                  return (
                    <td
                      key={t}
                      className={`cell${s === undefined ? " null" : ""}`}
                      style={s === undefined ? undefined : { background: `var(--seq-${s})`, color: `var(--seq-ink-${s})` }}
                      onMouseMove={(ev) => setHover({ x: ev.clientX, y: ev.clientY, entry: e, task: t, cell: c })}
                      onMouseLeave={() => setHover(null)}
                      onClick={() => onSelect(c.row)}
                      tabIndex={0}
                      onKeyDown={(ev) => ev.key === "Enter" && onSelect(c.row)}
                    >
                      {fmt(c.value)}
                      {c.rank === 1 && <span className="best" aria-label="best on this task"> ★</span>}
                      {c.all.length > 1 && <sup title={`${c.all.length} results; newest shown`}>×{c.all.length}</sup>}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {hover && (
        <div className="tooltip" style={{ left: hover.x + 14, top: hover.y + 14 }} role="tooltip">
          <div className="tt-title">
            <code>{hover.entry.model}</code> on {hover.task}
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
