import { useMemo, useState, type ReactNode } from "react";
import {
  COST_AXES,
  COST_BASES,
  costTicks,
  costView,
  formatBytes,
  formatCost,
  formatDuration,
  niceStep,
  type Aggregate,
  type CostAxis,
  type CostBasis,
  type CostPoint,
  type CostTableRow,
} from "../data/cost";
import { higherIsBetter } from "../data/leaderboard";
import { placeLabels } from "../data/labelPlacement";
import { metricLabel, metricName, weightingLabel } from "../data/metrics";
import type { ResultRow } from "../data/types";
import { useQueryState } from "../queryState";
import { SourceBadge, fmt } from "./Badges";
import { TableFlow } from "./Leaderboard";
import { ModelPill, useModelLabel } from "./ModelPill";

const plural = (n: number, noun: string) => `${n} ${noun}${n === 1 ? "" : "s"}`;
const pick = <T extends string>(v: string, options: readonly T[], fallback: T): T => (options.includes(v as T) ? (v as T) : fallback);

interface Tip {
  x: number;
  y: number;
  body: ReactNode;
}

/**
 * Performance against cost, one point per model: its median (or mean) cost and metric over the results in view
 * that carry scheduler accounting. The Pareto frontier (nothing cheaper is better) is joined by a dashed step line.
 */
function ParetoPlot({
  points,
  axis,
  basis,
  agg,
  log,
  metric,
  colors,
}: {
  points: CostPoint[];
  axis: CostAxis;
  basis: CostBasis;
  agg: Aggregate;
  log: boolean;
  metric: string;
  colors: Map<string, string>;
}) {
  const [tip, setTip] = useState<Tip | null>(null);
  const label = useModelLabel();
  const name = (p: CostPoint) => `${label(p.model)}${p.source === "accepted" ? "" : ` [${p.source}]`}`;
  const hib = higherIsBetter(metric);
  const [W, H, L, B, T, R] = [900, 420, 64, 44, 24, 150];

  const costs = points.map((p) => p.cost);
  const positive = costs.filter((c) => c > 0);
  // A log scale cannot place 0: such a cost is drawn at the axis' left end.
  const floor = positive.length ? Math.min(...positive) : 1;
  const [x0, x1] = log
    ? [floor / 1.6, Math.max(floor * 2, Math.max(...costs) * 1.6)]
    : [0, Math.max(...costs) * 1.08 || 1];
  const perfs = points.map((p) => p.perf);
  const pad = Math.max((Math.max(...perfs) - Math.min(...perfs)) * 0.12, 0.01);
  const [y0, y1] = [Math.min(...perfs) - pad, Math.max(...perfs) + pad];
  const lx = (v: number) => Math.log10(Math.max(v, x0));
  const x = (v: number) => L + (log ? (lx(v) - lx(x0)) / (lx(x1) - lx(x0) || 1) : (v - x0) / (x1 - x0 || 1)) * (W - L - R);
  const y = (v: number) => H - B - ((v - y0) / (y1 - y0 || 1)) * (H - B - T);
  let xt = costTicks(x0, x1, axis, log);
  if (xt.length < 2) xt = [x0 * 1.2, x1 / 1.2];
  const ystep = niceStep((y1 - y0) / 5);
  const yt: number[] = [];
  for (let t = Math.ceil(y0 / ystep) * ystep; t <= y1 + 1e-9; t += ystep) yt.push(+t.toPrecision(6));

  const frontier = points.filter((p) => p.frontier).sort((a, b) => a.cost - b.cost);
  const step = frontier.map((p, i) => (i === 0 ? `M${x(p.cost)},${y(p.perf)}` : `H${x(p.cost)}V${y(p.perf)}`)).join("");
  const labels = placeLabels(
    points.map((p) => ({ id: p.key, x: x(p.cost), y: y(p.perf), r: p.frontier ? 7 : 6, text: name(p) })),
    { left: L, right: W },
  );
  const basisText = COST_BASES.find(([b]) => b === basis)?.[1].toLowerCase() ?? basis;
  const axisText = COST_AXES.find(([a]) => a === axis)?.[1] ?? axis;
  return (
    <div className="dist">
      <div className="table-scroll">
        <svg
          width={W}
          height={H}
          className="dist__svg"
          role="img"
          aria-label={`${metricLabel(metric)} against ${axisText.toLowerCase()}, one point per model, Pareto frontier dashed`}
        >
          {xt.map((t) => (
            <g key={`x${t}`}>
              <line x1={x(t)} x2={x(t)} y1={T} y2={H - B} style={{ stroke: "var(--chart-grid)" }} />
              <text x={x(t)} y={H - B + 16} textAnchor="middle" className="dist__tick">
                {formatCost(t, axis)}
              </text>
            </g>
          ))}
          {yt.map((t) => (
            <g key={`y${t}`}>
              <line x1={L} x2={W - R} y1={y(t)} y2={y(t)} style={{ stroke: "var(--chart-grid)" }} />
              <text x={L - 8} y={y(t)} dy="0.35em" textAnchor="end" className="dist__tick">
                {t.toFixed(ystep < 0.01 ? 3 : 2)}
              </text>
            </g>
          ))}
          <text x={W - R} y={H - 4} textAnchor="end" className="dist__tick">
            {agg} {axisText.toLowerCase()}, {basisText}
            {log ? " (log scale)" : ""} →
          </text>
          <text x={L} y={12} dx={-8} className="dist__tick">
            {hib ? "↑" : "↓"} {agg} {metricLabel(metric)} ({hib ? "higher" : "lower"} is better)
          </text>
          {frontier.length > 1 && <path d={step} className="cost-frontier" />}
          {[...points]
            .sort((a, b) => Number(a.frontier) - Number(b.frontier))
            .map((p) => (
              <g
                key={p.key}
                tabIndex={0}
                aria-label={`${name(p)}: ${formatCost(p.cost, axis)}, ${metricLabel(metric)} ${p.perf.toFixed(3)}${p.frontier ? ", on the Pareto frontier" : ""}`}
                onMouseMove={(ev) => setTip({ x: ev.clientX, y: ev.clientY, body: <PointTip p={p} name={name(p)} axis={axis} basisText={basisText} agg={agg} metric={metric} /> })}
                onMouseLeave={() => setTip(null)}
                onFocus={(ev) => {
                  const r = ev.currentTarget.getBoundingClientRect();
                  setTip({ x: r.right, y: r.bottom, body: <PointTip p={p} name={name(p)} axis={axis} basisText={basisText} agg={agg} metric={metric} /> });
                }}
                onBlur={() => setTip(null)}
              >
                <circle
                  cx={x(p.cost)}
                  cy={y(p.perf)}
                  r={p.frontier ? 7 : 6}
                  className={`cost-point${p.frontier ? " cost-point--frontier" : ""}`}
                  style={{ fill: colors.get(p.model) ?? "#8a8a8a" }}
                />
                <text {...labels.get(p.key)} dy="0.35em" className={`dist__label${p.frontier ? " dist__label--me" : ""}`}>
                  {name(p)}
                </text>
              </g>
            ))}
        </svg>
      </div>
      <p className="muted small">
        One point per model; further left is cheaper, {hib ? "higher" : "lower"} is better. Models on the Pareto frontier (bold, joined by the dashed
        line) are those no other model beats on both: nothing cheaper scores better.
      </p>
      {tip && (
        <div className="tooltip" style={{ left: tip.x + 14, top: tip.y + 14 }} role="tooltip">
          {tip.body}
        </div>
      )}
    </div>
  );
}

function PointTip({ p, name, axis, basisText, agg, metric }: { p: CostPoint; name: string; axis: CostAxis; basisText: string; agg: Aggregate; metric: string }) {
  return (
    <>
      <div className="tt-title">{name}</div>
      <div>
        {agg === "median" ? "Median" : "Mean"} {metricLabel(metric)}: <strong>{p.perf.toFixed(3)}</strong>
      </div>
      <div>
        {agg === "median" ? "Median" : "Mean"} {axis === "wall" ? "wall time" : "peak memory"} ({basisText}): <strong>{formatCost(p.cost, axis)}</strong>
      </div>
      {(p.runPeak !== undefined || p.sharedPeak !== undefined) && (
        <div>
          Peak memory: run {p.runPeak === undefined ? "–" : formatBytes(p.runPeak)}
          {p.sharedPeak !== undefined && <>, shared {formatBytes(p.sharedPeak)}</>}
        </div>
      )}
      <div className="muted">
        From {plural(p.used, "result")} on {plural(p.datasets, "dataset")}; {p.withCompute} of the model&rsquo;s {plural(p.results, "result")} here carry
        compute data.
      </div>
      {p.frontier && <div>On the Pareto frontier</div>}
    </>
  );
}

type Col = "model" | "metric" | "runWall" | "sharedWall" | "runPeakMemory" | "sharedPeakMemory" | "results" | "withCompute";

/** Per model: median metric and costs, GPUs and how many results carry compute data. Sortable. */
function CostTable({ table, frontier, metric, colors }: { table: CostTableRow[]; frontier: Set<string>; metric: string; colors: Map<string, string> }) {
  const label = useModelLabel();
  const [sort, setSort] = useState<{ col: Col; desc: boolean }>({ col: "metric", desc: higherIsBetter(metric) });
  const rows = useMemo(() => {
    const key = (r: CostTableRow) => (sort.col === "model" ? label(r.model) : r[sort.col]);
    return [...table].sort((a, b) => {
      const [x, y] = [key(a), key(b)];
      // Rows without a value go last either way.
      if (x === undefined || y === undefined) return x === y ? 0 : x === undefined ? 1 : -1;
      const c = typeof x === "number" && typeof y === "number" ? x - y : String(x).localeCompare(String(y));
      return sort.desc ? -c : c;
    });
  }, [table, sort, label]);
  const H = ({ col, num = true, title, children }: { col: Col; num?: boolean; title?: string; children: ReactNode }) => (
    <th className={num ? "num" : undefined} title={title} aria-sort={sort.col === col ? (sort.desc ? "descending" : "ascending") : "none"}>
      <button className="th-btn" onClick={() => setSort({ col, desc: sort.col === col ? !sort.desc : col !== "model" })}>
        {children} {sort.col === col ? (sort.desc ? "▼" : "▲") : ""}
      </button>
    </th>
  );
  const dash = <span className="muted">–</span>;
  return (
    <TableFlow>
      <table className="ranking">
        <thead>
          <tr>
            <H col="model" num={false}>
              Model
            </H>
            <H col="metric" title={`Median ${metricLabel(metric)} over the model's results in view with a value`}>
              Median {metricLabel(metric)}
            </H>
            <H col="runWall" title="Median wall time of the run job: the task's labels and every per-task model step">
              Run wall time
            </H>
            <H col="sharedWall" title="Wall time of the shared job (e.g. pretraining), run once per dataset and reused by all the model's tasks there: median over datasets">
              Shared wall time
            </H>
            <H col="runPeakMemory" title="Median peak memory of the run job (the task's labels and every per-task model step)">
              Run peak memory
            </H>
            <H col="sharedPeakMemory" title="Peak memory of the shared job (e.g. pretraining), run once per dataset: median over datasets">
              Shared peak memory
            </H>
            <th title="GPUs allocated to each job, as the scheduler recorded them">GPUs</th>
            <H col="results" title="The model's results in view (newest per dataset and task)">
              Results
            </H>
            <H col="withCompute" title="Results that carry a compute block">
              With compute
            </H>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.key}>
              <td>
                <ModelPill name={r.model} color={colors.get(r.model)} />
                <SourceBadge source={r.source} />
                {frontier.has(r.key) && (
                  <span className="cost-mark" title="On the Pareto frontier">
                    {" "}
                    ◆
                  </span>
                )}
              </td>
              <td className="num">{r.metric === undefined ? dash : fmt(r.metric, 3)}</td>
              <td className="num">{r.runWall === undefined ? dash : formatDuration(r.runWall)}</td>
              <td className="num">{r.sharedWall === undefined ? dash : formatDuration(r.sharedWall)}</td>
              <td className="num">{r.runPeakMemory === undefined ? dash : formatBytes(r.runPeakMemory)}</td>
              <td className="num">{r.sharedPeakMemory === undefined ? dash : formatBytes(r.sharedPeakMemory)}</td>
              <td>{r.gpus.length ? r.gpus.join(", ") : dash}</td>
              <td className="num">{r.results}</td>
              <td className="num">{r.withCompute}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </TableFlow>
  );
}

/**
 * A leaderboard view of performance against what it cost to compute: a Pareto plot and a per-model table, from
 * the results in view that carry scheduler accounting (`compute`).
 */
export function CostView({
  rows,
  weighting,
  metric,
  tasks,
  colors,
}: {
  rows: ResultRow[];
  weighting: string;
  metric: string;
  tasks?: ReadonlySet<string>;
  colors: Map<string, string>;
}) {
  const [axisParam, setAxis] = useQueryState("cost_axis", "wall");
  const [basisParam, setBasis] = useQueryState("cost_basis", "run");
  const [aggParam, setAgg] = useQueryState("cost_agg", "median");
  const [logParam, setLog] = useQueryState("cost_log", "1");
  const axis = pick(axisParam, COST_AXES.map(([a]) => a), "wall");
  const basis = pick(basisParam, COST_BASES.map(([b]) => b), "run");
  const agg = pick<Aggregate>(aggParam, ["median", "mean"], "median");
  const log = logParam !== "0";
  const v = useMemo(() => costView(rows, weighting, metric, { axis, basis, agg, tasks }), [rows, weighting, metric, axis, basis, agg, tasks]);
  const frontier = useMemo(() => new Set(v.points.filter((p) => p.frontier).map((p) => p.key)), [v]);

  return (
    <section className="lb-board cost">
      <div className="card-head">
        <h2>
          <span title={metricName(metric)}>{metricLabel(metric)}</span>{" "}
          <span className="muted">
            against cost, {weightingLabel(weighting).toLowerCase()}
          </span>
        </h2>
      </div>
      <p>
        What each model scores against what it took to compute, from the results that carry a <code>compute</code> block: the job scheduler&rsquo;s
        accounting (e.g. SLURM&rsquo;s <code>sacct</code>) of the jobs that made them. A result has a <strong>run</strong> job (the task&rsquo;s labels and
        every per-task model step) and may have a <strong>shared</strong> job: a dataset-level step such as pretraining, run{" "}
        <strong>once per model and dataset</strong> and reused by all that model&rsquo;s tasks there, so its numbers repeat on each of those results.
        &ldquo;Amortized&rdquo; adds the shared job&rsquo;s wall time divided by the model&rsquo;s results on that dataset (all its tasks there, shown or
        not, including runs that ended without a metric). Peak memory is a maximum, not a sum: on the plot, with the shared job counted, it is the
        larger of the two peaks (amortizing does not apply to memory); the table shows each job&rsquo;s peak apart.
      </p>
      <div className="filters pw__controls">
        <label className="field" title="What the x-axis measures">
          <span className="field__label">Cost</span>
          <select value={axis} onChange={(e) => setAxis(e.target.value)}>
            {COST_AXES.map(([a, text]) => (
              <option key={a} value={a}>
                {text}
              </option>
            ))}
          </select>
        </label>
        <label className="field" title="Which jobs count towards a result's cost">
          <span className="field__label">Cost basis</span>
          <select value={basis} onChange={(e) => setBasis(e.target.value)}>
            {COST_BASES.map(([b, text, help]) => (
              <option key={b} value={b} title={help}>
                {text}
              </option>
            ))}
          </select>
        </label>
        <label className="field field--narrow" title="How a model's results are summarized into one point">
          <span className="field__label">Summary</span>
          <select value={agg} onChange={(e) => setAgg(e.target.value)}>
            <option value="median">Median</option>
            <option value="mean">Mean</option>
          </select>
        </label>
        <div className="field field--narrow" title="Costs span orders of magnitude; a log scale spreads them out">
          <span className="field__label">Cost axis</span>
          <label className="lb-match">
            <input type="checkbox" checked={log} onChange={(e) => setLog(e.target.checked ? "1" : "0")} /> Log scale
          </label>
        </div>
      </div>

      {v.withCompute === 0 ? (
        <div className="alert alert--info" role="note">
          <strong>No result here carries compute data yet.</strong> Wall time, peak memory and GPUs come from the job scheduler&rsquo;s accounting of
          the jobs that made a result (a <code>compute</code> block, which MEDS-DEV accepts since its results schema added it); only newer
          submissions from runners that track their jobs record it. Once some do, this view plots each model&rsquo;s performance against its cost.
        </div>
      ) : (
        <>
          <p>
            {v.used} of the {plural(v.valued, "result")} with a {metricLabel(metric)} value here {v.used === 1 ? "has" : "have"} the{" "}
            {axis === "wall" ? "wall time" : "peak memory"} this cost basis needs and {v.used === 1 ? "is" : "are"} plotted;{" "}
            <strong>{v.leftOut} left out</strong> (no compute data, or not the numbers needed). {v.withCompute} carry a compute block.
          </p>
          {v.points.length ? (
            <ParetoPlot points={v.points} axis={axis} basis={basis} agg={agg} log={log} metric={metric} colors={colors} />
          ) : (
            <div className="alert alert--info">No result here has both a {metricLabel(metric)} value and this cost; try another cost or basis.</div>
          )}
          <h3>Per model</h3>
          <CostTable table={v.table} frontier={frontier} metric={metric} colors={colors} />
        </>
      )}
    </section>
  );
}
