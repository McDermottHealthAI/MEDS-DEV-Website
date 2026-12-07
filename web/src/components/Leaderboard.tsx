import { Fragment, useState, type MouseEvent } from "react";
import { higherIsBetter, type Cell, type Entry, type Matrix } from "../data/leaderboard";
import { categoryLabel } from "../data/overview";
import { viewHref } from "../queryState";
import type { Spread } from "../data/spread";
import { taskLabel } from "../data/tasks";
import type { ResultRow } from "../data/types";
import { AskMedsBadge, SourceBadge, fmt } from "./Badges";
import { ModelPill } from "./ModelPill";

/** Sequential ramp (one hue, light to dark); 9 steps. Colors live in CSS (`--seq-N`). */
const STEPS = 9;
const step = (scaled: number) => Math.min(STEPS - 1, Math.round(scaled * (STEPS - 1)));

/** How a cell that averages several values shows their spread. */
export type SpreadKind = "sd" | "ci";

/** Heatmap color: the value on one scale for the whole table, or the position within each row. */
export type ColorBy = "value" | "rank";

/** Parts listed in a cell's tooltip before "and N more". */
const TOOLTIP_PARTS = 12;

interface Hover {
  x: number;
  y: number;
  entry: Entry;
  rowKey: string;
  cell: Cell;
}

/** The spread of averaged values, as text: `±0.031` (SD) or `0.781–0.843` (95% CI); empty for one value. */
export function spreadText(s: Spread | undefined, kind: SpreadKind): string {
  if (s?.sd === undefined || !s.ci) return "";
  return kind === "sd" ? `±${fmt(s.sd)}` : `${fmt(s.ci[0])}–${fmt(s.ci[1])}`;
}

function SpreadLine({ stats, kind, unit }: { stats?: Spread; kind: SpreadKind; unit: string }) {
  if (!stats || stats.n < 2) return null;
  return (
    <span className="cell__spread" title={`${kind === "sd" ? "Standard deviation" : "95% confidence interval of the mean"} over ${stats.n} ${unit}`}>
      {spreadText(stats, kind)} <span className="cell__n">n={stats.n}</span>
    </span>
  );
}

/** A link to one of this site's pages that opens in place (and still works as a link: new tab, copy). */
function PageLink({ href, title, onOpen, children }: { href: string; title?: string; onOpen: () => void; children: React.ReactNode }) {
  return (
    <a
      className="entity-link"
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
 * Model x row heatmap for one metric, laid out like the MEDS website's benchmark table: rows (tasks
 * grouped by category, or datasets), models as columns, ranked left to right by mean rank. A cell is
 * one result, or the mean of several (a task over several datasets, or a dataset's tasks), with the
 * spread under it. Color (darker = better) is the value on one scale for the whole table, or with
 * `colorBy="rank"` the position within the row, since metric ranges differ between tasks; the value is
 * always printed, so color is never the only carrier.
 */
export function Leaderboard({
  matrix,
  metric,
  weighting,
  colors,
  spread,
  colorBy,
  onSelect,
  onOpenTask,
  onOpenDataset,
}: {
  matrix: Matrix;
  metric: string;
  weighting: string;
  colors: Map<string, string>;
  spread: SpreadKind;
  colorBy: ColorBy;
  onSelect: (row: ResultRow) => void;
  onOpenTask: (task: string) => void;
  onOpenDataset: (dataset: string) => void;
}) {
  const [hover, setHover] = useState<Hover | null>(null);
  const byTask = matrix.rowKind === "task";
  /** What a cell averages over, and what the footer's mean is over. */
  const over = byTask ? "datasets" : "tasks";
  const rowNoun = byTask ? "tasks" : "datasets";
  const groups: [string, string[]][] = byTask
    ? [...new Set(matrix.rowKeys.map((t) => t.split("/")[0]))].map((cat) => [
        categoryLabel(cat),
        matrix.rowKeys.filter((t) => t.split("/")[0] === cat),
      ])
    : [["Datasets, each averaged over its tasks", matrix.rowKeys]];
  const entries = matrix.entries;

  const show = (x: number, y: number, entry: Entry, rowKey: string, cell: Cell) => setHover({ x, y, entry, rowKey, cell });

  return (
    <section className="card">
      <div className="card-head">
        <h2>
          {metric} <span className="muted">{higherIsBetter(metric) ? "higher is better" : "lower is better"}, {weighting.replace(/_/g, " ")}</span>
        </h2>
        <div className="legend" aria-hidden>
          <span>{colorBy === "value" && matrix.range ? fmt(higherIsBetter(metric) ? matrix.range[0] : matrix.range[1]) : "worse"}</span>
          {Array.from({ length: STEPS }, (_, i) => (
            <span key={i} className="legend-swatch" style={{ background: `var(--seq-${i})` }} />
          ))}
          <span>
            {colorBy === "value" && matrix.range
              ? `${fmt(higherIsBetter(metric) ? matrix.range[1] : matrix.range[0])}, one scale for the table`
              : `better, within each ${byTask ? "task" : "dataset"}`}
          </span>
        </div>
      </div>
      <div className="table-scroll">
        <table className="heatmap">
          <thead>
            <tr>
              <th className="sticky task-head">{byTask ? "Task" : "Dataset"}</th>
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
            {groups.map(([label, keys]) => (
              <Fragment key={label}>
                <tr className="group-row">
                  <th colSpan={entries.length + 1}>{label}</th>
                </tr>
                {keys.map((rk) => (
                  <tr key={rk}>
                    <th className="sticky task-name" scope="row">
                      {byTask ? (
                        <PageLink href={viewHref({ view: "task", task: rk })} title={`${rk}: open the task's page`} onOpen={() => onOpenTask(rk)}>
                          {taskLabel(rk)}
                        </PageLink>
                      ) : (
                        <PageLink href={viewHref({ view: "dataset", dataset: rk })} title={`Open ${rk}'s page`} onOpen={() => onOpenDataset(rk)}>
                          {rk}
                        </PageLink>
                      )}
                    </th>
                    {entries.map((e) => {
                      const c = e.cells.get(rk);
                      if (!c) return <td key={e.key} className="cell empty" aria-label="no result">–</td>;
                      const shade = colorBy === "value" ? c.valueScaled : c.scaled;
                      const s = shade === undefined ? undefined : step(shade);
                      // A cell with one result opens it; an average shows its parts in the tooltip.
                      const single = c.parts.length === 1;
                      const shown = c.parts[0].row; // with one part, the result the cell shows
                      const repeats = single && c.parts[0].all.length > 1;
                      return (
                        <td
                          key={e.key}
                          className={`cell${s === undefined ? " null" : ""}${single ? "" : " cell--mean"}`}
                          style={s === undefined ? undefined : { background: `var(--seq-${s})`, color: `var(--seq-ink-${s})` }}
                          onMouseMove={(ev) => show(ev.clientX, ev.clientY, e, rk, c)}
                          onMouseLeave={() => setHover(null)}
                          onFocus={(ev) => {
                            const r = ev.currentTarget.getBoundingClientRect();
                            show(r.right, r.bottom, e, rk, c);
                          }}
                          onBlur={() => setHover(null)}
                          onClick={single ? () => onSelect(shown) : undefined}
                          tabIndex={0}
                          onKeyDown={(ev) => single && ev.key === "Enter" && onSelect(shown)}
                        >
                          {c.unmatched ? <span title={`No ${over === "datasets" ? "dataset" : "task"} in common with the other models in this row`}>–</span> : fmt(c.value)}
                          {c.rank === 1 && <span aria-label={`best in this ${byTask ? "task" : "dataset"}`}> ★</span>}
                          {repeats && <sup title={`${c.parts[0].all.length} results; newest shown`}>×{c.parts[0].all.length}</sup>}
                          <SpreadLine stats={c.stats} kind={spread} unit={over} />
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
              <th
                className="sticky task-name"
                title={`Mean of per-${byTask ? "task" : "dataset"} ranks; a ${byTask ? "task" : "dataset"} without a value for this model counts as last place`}
              >
                Mean rank
              </th>
              {entries.map((e) => (
                <td key={e.key} className="summary">
                  {e.meanRank?.toFixed(2) ?? "–"}
                </td>
              ))}
            </tr>
            <tr>
              <th className="sticky task-name" title={`Mean ${metric} over the ${rowNoun} this model has a value for, with its spread over them`}>
                Mean {metric} over {rowNoun}
              </th>
              {entries.map((e) => (
                <td key={e.key} className="summary">
                  {fmt(e.meanValue)} <span className="muted">({e.tasksCovered}/{matrix.rowKeys.length})</span>
                  <SpreadLine stats={e.summary} kind={spread} unit={rowNoun} />
                </td>
              ))}
            </tr>
          </tfoot>
        </table>
      </div>
      {hover && <CellTooltip hover={hover} metric={metric} byTask={byTask} over={over} />}
    </section>
  );
}

function CellTooltip({ hover, metric, byTask, over }: { hover: Hover; metric: string; byTask: boolean; over: string }) {
  const { cell, entry, rowKey } = hover;
  const single = cell.parts.length === 1;
  const stats = cell.stats;
  const shown = cell.parts.slice(0, TOOLTIP_PARTS);
  return (
    <div className="tooltip" style={{ left: hover.x + 14, top: hover.y + 14 }} role="tooltip">
      <div className="tt-title">
        {entry.model} on {byTask ? rowKey : `${rowKey}, all tasks`}
      </div>
      <div>
        {single ? metric : `Mean ${metric}`}: <strong>{fmt(cell.value, 4)}</strong>
        {cell.rank !== undefined && `, rank ${cell.rank}`}
      </div>
      {cell.unmatched && (
        <div className="muted">
          Left out: no {over === "datasets" ? "dataset" : "task"} in common with the other models in this row. Its own values:
        </div>
      )}
      {stats && stats.n > 1 && stats.sd !== undefined && stats.ci && (
        <div>
          SD {fmt(stats.sd, 4)}, 95% CI {fmt(stats.ci[0], 4)}–{fmt(stats.ci[1], 4)} over {stats.n} {over}
        </div>
      )}
      {single ? (
        <>
          <div className="muted">
            {cell.parts[0].row.source}
            {cell.parts[0].row.issue !== undefined && `, issue #${cell.parts[0].row.issue}`}, {cell.parts[0].row.version}
          </div>
          {cell.parts[0].all.length > 1 && <div className="muted">{cell.parts[0].all.length} results; newest shown</div>}
        </>
      ) : (
        <ul className="tt-parts">
          {shown.map((p) => (
            <li key={p.unit}>
              <span>{byTask ? p.unit : taskLabel(p.unit)}</span> <strong>{fmt(p.value)}</strong>
              {p.all.length > 1 && <span className="muted"> (newest of {p.all.length})</span>}
            </li>
          ))}
          {cell.parts.length > shown.length && <li className="muted">and {cell.parts.length - shown.length} more</li>}
        </ul>
      )}
    </div>
  );
}
