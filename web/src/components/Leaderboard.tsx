import { Fragment, useLayoutEffect, useMemo, useRef, useState, type MouseEvent, type ReactNode } from "react";
import { metricLabel, metricName, weightingLabel } from "../data/metrics";
import { higherIsBetter, unitBreakdown, type Cell, type Entry, type HeadToHead, type Matrix } from "../data/leaderboard";
import { categoryLabel } from "../data/overview";
import { viewHref } from "../queryState";
import type { Spread } from "../data/spread";
import { taskLabel } from "../data/tasks";
import type { ResultRow } from "../data/types";
import { AskMedsBadge, SourceBadge, fmt } from "./Badges";
import { ModelPill, useModelLabel } from "./ModelPill";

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

/** Decimal places the leaderboard shows by default; hovering a value shows one more. */
export const DEFAULT_DECIMALS = 2;

/** The spread of averaged values, as text: `±0.031` (SD) or `0.781–0.843` (95% CI); empty for one value. */
export function spreadText(s: Spread | undefined, kind: SpreadKind, digits = 3): string {
  if (s?.sd === undefined || !s.ci) return "";
  return kind === "sd" ? `±${fmt(s.sd, digits)}` : `${fmt(s.ci[0], digits)}–${fmt(s.ci[1], digits)}`;
}

export function SpreadLine({ stats, kind, unit, decimals = 3 }: { stats?: Spread; kind: SpreadKind; unit: string; decimals?: number }) {
  if (!stats || stats.n < 2) return null;
  return (
    <span
      className="cell__spread"
      title={`${kind === "sd" ? "Standard deviation" : "95% confidence interval of the mean"} ${spreadText(stats, kind, decimals + 1)} over ${stats.n} ${unit}`}
    >
      {spreadText(stats, kind, decimals)} <span className="cell__n">n={stats.n}</span>
    </span>
  );
}

/** "wins 5 of 6 head-to-heads", with draws and losses when there are any. */
export function h2hText(h: HeadToHead): string {
  if (h.opponents === 0) return "no head-to-head: no unit in common with another model";
  const rest = [h.ties ? `${h.ties} drawn` : "", h.losses ? `${h.losses} lost` : ""].filter(Boolean).join(", ");
  return `wins ${h.wins} of ${h.opponents} head-to-head${h.opponents === 1 ? "" : "s"}${rest ? ` (${rest})` : ""}`;
}

/**
 * A leaderboard table that flows with the page, without a box or a scroll area of its own, so its
 * header row can stick under the navbar. When the table is wider than the page (a narrow window, or
 * many models) it gets a scroll box at most one screen tall, with a horizontal scrollbar always shown:
 * the header row then sticks to the top of the box and the row names to its left edge.
 */
export function TableFlow({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [scroll, setScroll] = useState(false);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const check = () => {
      const table = el.firstElementChild as HTMLElement | null;
      setScroll(!!table && table.scrollWidth > el.clientWidth + 1);
    };
    check();
    const ro = new ResizeObserver(check);
    ro.observe(el);
    if (el.firstElementChild) ro.observe(el.firstElementChild);
    return () => ro.disconnect();
  }, []);
  return (
    <div ref={ref} className={`lb-table${scroll ? " lb-table--scroll" : ""}`}>
      {children}
    </div>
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
 * always printed, so color is never the only carrier. The ★ marks a row's best model: by value for single
 * results, by head-to-head comparisons on shared units where a row averages several (see `headToHead`);
 * such a row opens (▸) into one line per unit.
 */
export function Leaderboard({
  matrix,
  metric,
  weighting,
  colors,
  spread,
  colorBy,
  decimals = DEFAULT_DECIMALS,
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
  /** Decimal places shown; hovering shows one more. */
  decimals?: number;
  onSelect: (row: ResultRow) => void;
  onOpenTask: (task: string) => void;
  onOpenDataset: (dataset: string) => void;
}) {
  const [hover, setHover] = useState<Hover | null>(null);
  const modelLabel = useModelLabel();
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
  const hib = higherIsBetter(metric);
  // Rows that average several units (datasets or tasks) open into one line per unit.
  const unitCount = useMemo(
    () => new Map(matrix.rowKeys.map((rk) => [rk, new Set(matrix.entries.flatMap((e) => e.cells.get(rk)?.parts.map((p) => p.unit) ?? [])).size])),
    [matrix],
  );
  const openable = matrix.rowKeys.filter((rk) => (unitCount.get(rk) ?? 0) > 1);
  const [open, setOpen] = useState<Set<string>>(new Set());
  const toggle = (rk: string) =>
    setOpen((o) => {
      const next = new Set(o);
      if (next.has(rk)) next.delete(rk);
      else next.add(rk);
      return next;
    });
  const unitNoun = byTask ? "dataset" : "task";
  const fmtD = (v: number | null | undefined) => fmt(v, decimals);
  const fmtHover = (v: number | null | undefined) => fmt(v, decimals + 1);

  return (
    <section className="lb-board">
      <div className="card-head">
        <h2>
          <span title={metricName(metric)}>{metricLabel(metric)}</span>{" "}
          <span className="muted">
            {higherIsBetter(metric) ? "higher is better" : "lower is better"}, {weightingLabel(weighting).toLowerCase()}
          </span>
        </h2>
        <div className="legend" aria-hidden>
          <span>{colorBy === "value" && matrix.range ? fmtD(hib ? matrix.range[0] : matrix.range[1]) : "worse"}</span>
          {Array.from({ length: STEPS }, (_, i) => (
            <span key={i} className="legend-swatch" style={{ background: `var(--seq-${i})` }} />
          ))}
          <span>
            {colorBy === "value" && matrix.range
              ? `${fmtD(hib ? matrix.range[1] : matrix.range[0])}, one scale for the table`
              : `better, within each ${byTask ? "task" : "dataset"}`}
          </span>
        </div>
        {openable.length > 0 && (
          <button
            className="button button--sm button--secondary"
            onClick={() => setOpen(open.size ? new Set() : new Set(openable))}
            title={`Show (or hide) each ${unitNoun} of every row as its own line`}
          >
            {open.size ? "Collapse all" : `Show every ${unitNoun}`}
          </button>
        )}
      </div>
      <TableFlow>
        <table className="heatmap">
          <thead>
            <tr>
              <th className="sticky task-head">{byTask ? "Task" : "Dataset"}</th>
              {entries.map((e, i) => (
                <th key={e.key} className="model-head">
                  {/* Written bottom to top, so a column is as wide as its numbers, not its model's name. */}
                  <div className="model-head__name">
                    <ModelPill name={e.model} color={colors.get(e.model)} />
                    <SourceBadge source={e.source} />
                    {e.askMeds && <AskMedsBadge />}
                    {e.unregistered && (
                      <span className="badge unregistered" title="Model not registered in MEDS-DEV">
                        unregistered
                      </span>
                    )}
                  </div>
                  {/* Under the name, so every rank sits on one line whatever the names' lengths. */}
                  <div className="model-head__rank">#{e.meanRank === undefined ? "–" : i + 1}</div>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {groups.map(([label, keys]) => (
              <Fragment key={label}>
                <tr className="group-row">
                  {/* The label sticks to the left edge on its own: the cell spans the whole table. */}
                  <th colSpan={entries.length + 1}>
                    <span className="group-row__label">{label}</span>
                  </th>
                </tr>
                {keys.map((rk) => (
                  <Fragment key={rk}>
                  <tr className={open.has(rk) ? "row--open" : undefined}>
                    <th className="sticky task-name" scope="row">
                      {(unitCount.get(rk) ?? 0) > 1 ? (
                        <button
                          className="row-toggle"
                          aria-expanded={open.has(rk)}
                          onClick={() => toggle(rk)}
                          title={`${open.has(rk) ? "Hide" : "Show"} the ${unitCount.get(rk)} ${over} behind this row`}
                          aria-label={`${open.has(rk) ? "Hide" : "Show"} the ${over} behind ${rk}`}
                        >
                          {open.has(rk) ? "▾" : "▸"}
                        </button>
                      ) : (
                        <span className="row-toggle row-toggle--none" aria-hidden />
                      )}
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
                          {c.unmatched ? <span title={`No ${unitNoun} in common with the other models in this row`}>–</span> : fmtD(c.value)}
                          {c.best && (
                            <span aria-label={`best in this ${byTask ? "task" : "dataset"}${c.h2h ? `, ${h2hText(c.h2h)}` : ""}`}> ★</span>
                          )}
                          {repeats && <sup title={`${c.parts[0].all.length} results; newest shown`}>×{c.parts[0].all.length}</sup>}
                          <SpreadLine stats={c.stats} kind={spread} unit={over} decimals={decimals} />
                        </td>
                      );
                    })}
                  </tr>
                  {open.has(rk) &&
                    unitBreakdown(matrix, rk, hib).map((line) => (
                      <tr key={`${rk}\u0000${line.unit}`} className="unit-row">
                        <th className="sticky task-name" scope="row">
                          {byTask ? (
                            <PageLink href={viewHref({ view: "dataset", dataset: line.unit })} title={`Open ${line.unit}'s page`} onOpen={() => onOpenDataset(line.unit)}>
                              {line.unit}
                            </PageLink>
                          ) : (
                            <PageLink href={viewHref({ view: "task", task: line.unit })} title={`${line.unit}: open the task's page`} onOpen={() => onOpenTask(line.unit)}>
                              {taskLabel(line.unit)}
                            </PageLink>
                          )}
                        </th>
                        {entries.map((e) => {
                          const p = line.parts.get(e.key);
                          if (!p) return <td key={e.key} className="cell unit-cell empty" aria-label="no result">–</td>;
                          const best = line.best.has(e.key) && line.parts.size > 1;
                          const left = e.cells.get(rk)?.parts.every((q) => q.unit !== p.unit);
                          return (
                            <td
                              key={e.key}
                              className={`cell unit-cell${best ? " unit-cell--best" : ""}${left ? " unit-cell--left" : ""}`}
                              title={`${modelLabel(e.model)} on ${byTask ? `${rk}, ${p.unit}` : `${p.unit}, ${rk}`}: ${fmtHover(p.value)}${
                                p.all.length > 1 ? ` (newest of ${p.all.length})` : ""
                              }${best ? `; best on this ${unitNoun}` : ""}${left ? "; left out of the row's mean (not shared by every model)" : ""}. Click to open the result.`}
                              onClick={() => onSelect(p.row)}
                              tabIndex={0}
                              onKeyDown={(ev) => ev.key === "Enter" && onSelect(p.row)}
                            >
                              {fmtD(p.value)}
                              {best && <span aria-label={`best on this ${unitNoun}`}> ▲</span>}
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </Fragment>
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
              <th className="sticky task-name" title={`Mean ${metricLabel(metric)} over the ${rowNoun} this model has a value for, with its spread over them`}>
                Mean {metricLabel(metric)} over {rowNoun}
              </th>
              {entries.map((e) => (
                <td key={e.key} className="summary">
                  <span title={fmtHover(e.meanValue)}>{fmtD(e.meanValue)}</span> <span className="muted">({e.tasksCovered}/{matrix.rowKeys.length})</span>
                  <SpreadLine stats={e.summary} kind={spread} unit={rowNoun} decimals={decimals} />
                </td>
              ))}
            </tr>
          </tfoot>
        </table>
      </TableFlow>
      {hover && <CellTooltip hover={hover} metric={metric} byTask={byTask} over={over} digits={decimals + 1} />}
    </section>
  );
}

function CellTooltip({ hover, metric, byTask, over, digits }: { hover: Hover; metric: string; byTask: boolean; over: string; digits: number }) {
  const { cell, entry, rowKey } = hover;
  const modelLabel = useModelLabel();
  const single = cell.parts.length === 1;
  const stats = cell.stats;
  const shown = cell.parts.slice(0, TOOLTIP_PARTS);
  return (
    <div className="tooltip" style={{ left: hover.x + 14, top: hover.y + 14 }} role="tooltip">
      <div className="tt-title">
        {modelLabel(entry.model)} on {byTask ? rowKey : `${rowKey}, all tasks`}
      </div>
      <div>
        {single ? metricLabel(metric) : `Mean ${metricLabel(metric)}`}: <strong>{fmt(cell.value, digits)}</strong>
        {cell.rank !== undefined && `, rank ${cell.rank}${cell.h2h ? " by head-to-heads" : ""}`}
        {cell.best && " ★"}
      </div>
      {cell.h2h && (
        <div>
          {h2hText(cell.h2h)} in this row; won {cell.h2h.unitWins} of {cell.h2h.unitWins + cell.h2h.unitLosses + cell.h2h.unitTies} comparisons
          on a shared {over === "datasets" ? "dataset" : "task"}
        </div>
      )}
      {cell.unmatched && (
        <div className="muted">
          Left out: no {over === "datasets" ? "dataset" : "task"} in common with the other models in this row. Its own values:
        </div>
      )}
      {stats && stats.n > 1 && stats.sd !== undefined && stats.ci && (
        <div>
          SD {fmt(stats.sd, digits)}, 95% CI {fmt(stats.ci[0], digits)}–{fmt(stats.ci[1], digits)} over {stats.n} {over}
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
              <span>{byTask ? p.unit : taskLabel(p.unit)}</span> <strong>{fmt(p.value, digits)}</strong>
              {p.all.length > 1 && <span className="muted"> (newest of {p.all.length})</span>}
            </li>
          ))}
          {cell.parts.length > shown.length && <li className="muted">and {cell.parts.length - shown.length} more</li>}
        </ul>
      )}
    </div>
  );
}
