import { useMemo, type CSSProperties } from "react";
import { metricLabel, metricName, weightingLabel } from "../data/metrics";
import { higherIsBetter } from "../data/leaderboard";
import {
  DEFAULT_DRAWS,
  DEFAULT_MARGIN,
  DRAW_OPTIONS,
  MARGIN_OPTIONS,
  VERDICT_COLORS,
  boxStats,
  histogram,
  pairwise,
  verdictColor,
  type PairCell,
  type PairwiseModel,
} from "../data/pairwise";
import type { ResultRow } from "../data/types";
import { useQueryState } from "../queryState";
import { useStyle } from "../styleOptions";
import { SourceBadge } from "./Badges";
import { ModelPill, inkOn, useModelLabel } from "./ModelPill";

const BINS = 30;
/**
 * Below this many shared (dataset, task) pairs, resampling tasks says little about a comparison (one
 * shared pair gives the same δ in every draw): such cells are hatched.
 */
export const FEW_SHARED = 5;
const HIST_W = 100;
const HIST_H = 60;
/** The 2D box plot's square plot area, in SVG units. */
const BOX_SIZE = 100;
const sgn = (v: number, d = 3) => `${v > 0 ? "+" : v < 0 ? "−" : "±"}${Math.abs(v).toFixed(d)}`;
const p2 = (v: number) => v.toFixed(2);

/** A round axis limit at or above `v`: 0.01, 0.02, 0.05, 0.1, 0.2, 0.5, ... */
function niceLimit(v: number): number {
  if (!(v > 0)) return 0.01;
  const e = 10 ** Math.floor(Math.log10(v));
  return ([1, 2, 5, 10].find((m) => m * e >= v - 1e-12) as number) * e;
}

/** Round tick values inside [lo, hi] (always 0), for faint guides shared by every cell. */
function ticks([lo, hi]: [number, number]): number[] {
  const step = niceLimit((hi - lo) / 5);
  const out: number[] = [];
  for (let t = Math.ceil(lo / step) * step; t <= hi + 1e-12; t += step) out.push(Math.abs(t) < 1e-12 ? 0 : t);
  return out;
}

/** The cell's header: observed δ and the number of shared pairs. */
function DeltaHead({ cell }: { cell: PairCell }) {
  return (
    <span className="pw-cell__delta">
      {cell.observed === undefined ? (
        "no shared pair"
      ) : (
        <>
          {sgn(cell.observed)} <span className="pw-cell__n">n={cell.shared}</span>
        </>
      )}
    </span>
  );
}

/**
 * Upper triangle, default: a 2D box plot of δ = row − column over the draws. δ is on both axes (right
 * and up = row better), so the box sits on the cell's diagonal: whiskers at the 95% interval in both
 * directions, box from the 25th to 75th percentile, crosshair at the median and a dot at the observed δ.
 * Every cell shares the axes, the faint grid and the ±d band, so sweeping along a row shows the box move
 * sideways and sweeping down a column shows it move up and down as the opponent changes.
 */
function DeltaBox({ cell, axis: [lo, hi], margin, dark, label }: { cell: PairCell; axis: [number, number]; margin: number; dark: boolean; label: string }) {
  const b = boxStats(cell.draws);
  const S = BOX_SIZE;
  const x = (v: number) => Math.max(0, Math.min(S, ((v - lo) / (hi - lo)) * S));
  const y = (v: number) => S - x(v);
  const fill = verdictColor(cell, dark);
  const cap = 4;
  // A box narrower than this would vanish; it is drawn at least this size, centred on the median.
  const minBox = 3;
  const bx0 = Math.min(x(b?.q1 ?? 0), x(b?.median ?? 0) - minBox / 2);
  const bx1 = Math.max(x(b?.q3 ?? 0), x(b?.median ?? 0) + minBox / 2);
  return (
    <div className={`pw-cell pw-cell--hist pw-cell--box${cell.shared && cell.shared < FEW_SHARED ? " pw-cell--few" : ""}`} title={label}>
      <DeltaHead cell={cell} />
      {b && (
        <svg viewBox={`0 0 ${S} ${S}`} aria-hidden>
          <rect className="pw-band" x={x(-margin)} y={0} width={Math.max(0.5, x(margin) - x(-margin))} height={S} />
          <rect className="pw-band" x={0} y={y(margin)} width={S} height={Math.max(0.5, y(-margin) - y(margin))} />
          {ticks([lo, hi]).map((t) =>
            t === 0 ? null : (
              <g key={t}>
                <line className="pw-tick" x1={x(t)} x2={x(t)} y1={0} y2={S} />
                <line className="pw-tick" x1={0} x2={S} y1={y(t)} y2={y(t)} />
              </g>
            ),
          )}
          <line className="pw-zero" x1={x(0)} x2={x(0)} y1={0} y2={S} />
          <line className="pw-zero" x1={0} x2={S} y1={y(0)} y2={y(0)} />
          {/* Whiskers, both directions, through the median. */}
          <line className="pw-whisker" x1={x(b.lo)} x2={x(b.hi)} y1={y(b.median)} y2={y(b.median)} />
          <line className="pw-whisker" x1={x(b.median)} x2={x(b.median)} y1={y(b.hi)} y2={y(b.lo)} />
          <line className="pw-whisker" x1={x(b.lo)} x2={x(b.lo)} y1={y(b.median) - cap} y2={y(b.median) + cap} />
          <line className="pw-whisker" x1={x(b.hi)} x2={x(b.hi)} y1={y(b.median) - cap} y2={y(b.median) + cap} />
          <line className="pw-whisker" x1={x(b.median) - cap} x2={x(b.median) + cap} y1={y(b.lo)} y2={y(b.lo)} />
          <line className="pw-whisker" x1={x(b.median) - cap} x2={x(b.median) + cap} y1={y(b.hi)} y2={y(b.hi)} />
          <rect className="pw-box" x={bx0} y={S - bx1} width={bx1 - bx0} height={bx1 - bx0} fill={fill} />
          <line className="pw-median" x1={bx0} x2={bx1} y1={y(b.median)} y2={y(b.median)} />
          <line className="pw-median" x1={x(b.median)} x2={x(b.median)} y1={S - bx1} y2={S - bx0} />
          {cell.observed !== undefined && <circle className="pw-observed" cx={x(cell.observed)} cy={y(cell.observed)} r={2.6} />}
          <line className="pw-axis" x1={0} x2={S} y1={S - 0.5} y2={S - 0.5} />
          <line className="pw-axis" x1={0.5} x2={0.5} y1={0} y2={S} />
        </svg>
      )}
    </div>
  );
}

/** Upper triangle, alternative: the histogram of δ = row − column over the draws, on the shared x-axis. */
function DeltaHistogram({ cell, axis: [lo, hi], margin, dark, label }: { cell: PairCell; axis: [number, number]; margin: number; dark: boolean; label: string }) {
  const c = dark ? VERDICT_COLORS.dark : VERDICT_COLORS.light;
  const counts = histogram(cell.draws, lo, hi, BINS);
  const max = Math.max(1, ...counts);
  const x = (v: number) => ((v - lo) / (hi - lo)) * HIST_W;
  const bw = HIST_W / BINS;
  return (
    <div className={`pw-cell pw-cell--hist${cell.shared && cell.shared < FEW_SHARED ? " pw-cell--few" : ""}`} title={label}>
      <DeltaHead cell={cell} />
      {cell.draws.length > 0 && (
        <svg viewBox={`0 0 ${HIST_W} ${HIST_H}`} preserveAspectRatio="none" aria-hidden>
          <rect className="pw-band" x={x(-margin)} y={0} width={Math.max(0.5, x(margin) - x(-margin))} height={HIST_H} />
          {counts.map((n, k) => {
            if (!n) return null;
            const mid = lo + (k + 0.5) * ((hi - lo) / BINS);
            const fill = mid > margin ? c.better : mid < -margin ? c.worse : "var(--pw-neutral)";
            const h = (n / max) * (HIST_H - 2);
            return <rect key={k} x={k * bw + 0.15} y={HIST_H - h} width={bw - 0.3} height={h} fill={fill} />;
          })}
          <line className="pw-zero" x1={x(0)} x2={x(0)} y1={0} y2={HIST_H} />
          <line className="pw-axis" x1={0} x2={HIST_W} y1={HIST_H - 0.5} y2={HIST_H - 0.5} />
        </svg>
      )}
    </div>
  );
}

/** Lower triangle: P(higher-listed better by > d) / P(|δ| ≤ d) / P(lower-listed better by > d). */
function VerdictCell({ cell, dark, label }: { cell: PairCell; dark: boolean; label: string }) {
  if (!cell.draws.length)
    return (
      <div className="pw-cell pw-cell--empty" title={label}>
        –
      </div>
    );
  const bg = verdictColor(cell, dark);
  return (
    <div
      className={`pw-cell pw-cell--verdict${cell.shared < FEW_SHARED ? " pw-cell--few" : ""}`}
      style={{ background: bg, color: inkOn(bg) }}
      title={label}
    >
      <span>{p2(cell.pBetter)}</span>
      <span>{p2(cell.pEqual)}</span>
      <span>{p2(cell.pWorse)}</span>
    </div>
  );
}

/**
 * Diagonal: the model, and how its rank is distributed over its (dataset, task) pairs (rank 1 at the
 * top), each pair ranking the shown models that have a result there.
 */
function RankCell({ model, name }: { model: PairwiseModel; name: string }) {
  const M = model.rankCounts.length;
  const h = HIST_H / M;
  const total = model.rankedUnits;
  const share = model.rankCounts.map((n) => (total ? n / total : 0));
  const top = share.reduce((best, s, r) => (s > share[best] ? r : best), 0);
  return (
    <div
      className="pw-cell pw-cell--rank"
      title={
        total
          ? `${name}, rank over its ${total} (dataset, task) pair${total === 1 ? "" : "s"} shared with another shown model: ${model.rankCounts
              .map((n, r) => (n ? `${r + 1}${r === 0 ? "st" : r === 1 ? "nd" : r === 2 ? "rd" : "th"} on ${n} (${Math.round((n / total) * 100)}%)` : "")) // codespell:ignore nd
              .filter(Boolean)
              .join(", ")}`
          : `${name}: no (dataset, task) pair shared with another shown model`
      }
    >
      <strong className="pw-cell__name">{name}</strong>
      <svg viewBox={`0 0 ${HIST_W} ${HIST_H}`} preserveAspectRatio="none" aria-hidden>
        {share.map((s, r) => (s > 0 ? <rect key={r} className={r === top ? "pw-rank pw-rank--top" : "pw-rank"} x={0} y={r * h + h * 0.1} width={s * HIST_W} height={h * 0.8} /> : null))}
        <line className="pw-axis" x1={0.5} x2={0.5} y1={0} y2={HIST_H} />
      </svg>
    </div>
  );
}

/** The colour key: the three verdicts at the corners of a triangle, mixed inside it. */
function VerdictKey({ dark }: { dark: boolean }) {
  const N = 12;
  const W = 160;
  const H = (W * Math.sqrt(3)) / 2;
  // Corners: top = higher-listed better, bottom left = equivalent, bottom right = lower-listed better.
  const at = (i: number, j: number): [number, number] => {
    // i steps down from the top corner, j steps right along that row.
    const y = (i / N) * H;
    const x = W / 2 - (i / N) * (W / 2) + (j / N) * W;
    return [x, y];
  };
  const tris: { pts: [number, number][]; c: string }[] = [];
  for (let i = 0; i < N; i++)
    for (let j = 0; j <= i; j++) {
      const up: [number, number][] = [at(i, j), at(i + 1, j), at(i + 1, j + 1)];
      tris.push({ pts: up, c: colorAt(up) });
      if (j < i) {
        const down: [number, number][] = [at(i, j), at(i, j + 1), at(i + 1, j + 1)];
        tris.push({ pts: down, c: colorAt(down) });
      }
    }
  function colorAt(pts: [number, number][]): string {
    const cx = pts.reduce((s, p) => s + p[0], 0) / 3;
    const cy = pts.reduce((s, p) => s + p[1], 0) / 3;
    // Barycentric weights against the corners top (better), bottom-left (equal), bottom-right (worse).
    const pBetter = 1 - cy / H;
    const pWorse = Math.max(0, cx / W - pBetter / 2);
    return verdictColor({ pBetter, pEqual: Math.max(0, 1 - pBetter - pWorse), pWorse }, dark);
  }
  return (
    <figure className="pw-key">
      <svg viewBox={`-60 -18 ${W + 120} ${H + 40}`} width={W + 120} height={H + 40} role="img" aria-label="Colour key">
        {tris.map((t, k) => (
          <polygon key={k} points={t.pts.map((p) => p.join(",")).join(" ")} fill={t.c} stroke={t.c} strokeWidth={0.5} />
        ))}
        <text x={W / 2} y={-6} textAnchor="middle">
          higher-listed better
        </text>
        <text x={0} y={H + 14} textAnchor="middle">
          equivalent
        </text>
        <text x={W} y={H + 14} textAnchor="middle">
          lower-listed better
        </text>
      </svg>
      <figcaption className="muted">Both triangles mix the three probabilities into one colour; grey = could go either way.</figcaption>
    </figure>
  );
}

/**
 * A leaderboard view of the uncertainty in every pairwise comparison (see data/pairwise.ts): δ
 * histograms above the diagonal, each model's rank distribution over its tasks on it, and P(better / equivalent / worse) below.
 */
export function PairwiseView({
  rows,
  weighting,
  metric,
  order,
  tasks,
  colors,
}: {
  rows: ResultRow[];
  weighting: string;
  metric: string;
  /** Entry keys, top first (the overall ranking's order). */
  order: string[];
  tasks?: ReadonlySet<string>;
  colors: Map<string, string>;
}) {
  const [marginParam, setMargin] = useQueryState("pw_d", String(DEFAULT_MARGIN));
  const [drawsParam, setDraws] = useQueryState("pw_b", String(DEFAULT_DRAWS));
  // Upper cells as box plots (default: easy to compare along a row or column) or histograms.
  const [plotParam, setPlot] = useQueryState("pw_plot", "box");
  const plot = plotParam === "hist" ? "hist" : "box";
  const margin = MARGIN_OPTIONS.includes(Number(marginParam)) ? Number(marginParam) : DEFAULT_MARGIN;
  const draws = DRAW_OPTIONS.includes(Number(drawsParam)) ? Number(drawsParam) : DEFAULT_DRAWS;
  const { dark } = useStyle();
  const label = useModelLabel();
  const pw = useMemo(() => pairwise(rows, weighting, metric, { order, margin, draws, tasks }), [rows, weighting, metric, order, margin, draws, tasks]);
  // The shared x-axis: round limits around the bulk of all draws (0.5th to 99.5th percentile; anything
  // beyond lands in the end bins), always showing 0 and the ±d band.
  const axis = useMemo((): [number, number] => {
    // Rounded out to a whole number of grid steps, so the axis is not much wider than the draws.
    const lo = Math.min(pw.range[0], -2 * margin);
    const hi = Math.max(pw.range[1], 2 * margin);
    const step = niceLimit((hi - lo) / 5);
    return [Math.floor(lo / step - 1e-9) * step, Math.ceil(hi / step - 1e-9) * step];
  }, [pw, margin]);
  const tickStep = (() => {
    const t = ticks(axis);
    return t.length > 1 ? +(t[1] - t[0]).toPrecision(6) : undefined;
  })();
  const M = pw.models.length;
  const name = (m: PairwiseModel) => `${label(m.model)}${m.source === "accepted" ? "" : ` [${m.source}]`}`;
  const metricText = metricLabel(metric);

  const pairLabel = (c: PairCell) => {
    const a = name(pw.models[c.i]);
    const b = name(pw.models[c.j]);
    if (!c.shared) return `${a} vs ${b}: no (dataset, task) pair with results for both`;
    return [
      ...(c.shared < FEW_SHARED
        ? [`Only ${c.shared} shared pair${c.shared === 1 ? "" : "s"}: resampling tasks cannot show how uncertain this is.`]
        : []),
      `${a} vs ${b}: δ = ${sgn(c.observed as number, 4)} ${metricText} (${higherIsBetter(metric) ? "" : "sign flipped so > 0 = better; "}mean over ${c.shared} shared pair${c.shared === 1 ? "" : "s"})`,
      ...(() => {
        const b = boxStats(c.draws);
        return b ? [`Bootstrap δ: median ${sgn(b.median, 4)}, 50% in [${sgn(b.q1, 4)}, ${sgn(b.q3, 4)}], 95% in [${sgn(b.lo, 4)}, ${sgn(b.hi, 4)}]`] : [];
      })(),
      `P(${a} better by > ${margin}) = ${p2(c.pBetter)}`,
      `P(|δ| ≤ ${margin}) = ${p2(c.pEqual)}`,
      `P(${b} better by > ${margin}) = ${p2(c.pWorse)}`,
    ].join("\n");
  };

  return (
    <section className="lb-board pw">
      <div className="card-head">
        <h2>
          <span title={metricName(metric)}>{metricText}</span>{" "}
          <span className="muted">
            pairwise differences, {weightingLabel(weighting).toLowerCase()}, margin d = {margin}
          </span>
        </h2>
      </div>
      <p className="pw__intro">
        Above the diagonal: the distribution of δ = row − column (mean {metricText} difference on the pairs both have{higherIsBetter(metric) ? "" : ", sign flipped so > 0 means the row is better"}) over {pw.draws} bootstrap draws,{" "}
        {plot === "box"
          ? "as a 2D box plot with δ on both axes (right and up = row better), so it sits on the cell's diagonal: whiskers span 95% of draws in both directions, the box the middle 50%, with a crosshair at the median and a dot at the observed δ. "
          : "as a histogram. "}
        All cells share the axis, from {sgn(axis[0], 2)} to {sgn(axis[1], 2)}
        {tickStep ? `, with faint lines every ${tickStep}` : ""} (values beyond it are drawn at its ends), so sweeping along a row shows the difference move sideways and down a column, up and down; the dashed lines are 0, the grey band ±d. On the diagonal: how each model's rank is distributed over its (dataset, task) pairs: on each pair, the shown models with a result there are ranked by their score (1 at the top; a pair only it has is left out). The models present differ from pair to pair, so a rank on one pair is not out of the same field as on another; hover for the counts. Below: P(higher-listed better by &gt; d) / P(|δ| ≤ d) / P(lower-listed better by &gt; d). Models are in the overall ranking's order; n is the number of pairs a comparison is on, and hatched cells (n &lt; {FEW_SHARED}) are too few for task resampling to show their uncertainty; a dashed empty cell means the two models share no pair.{" "}
        <strong>
          {pw.withDraws === 0
            ? `Uncertainty from resampling the ${pw.units} (dataset, task) pairs only: no result carries patient-level bootstrap draws yet.`
            : `Uncertainty from resampling the ${pw.units} (dataset, task) pairs, and from patient-level bootstrap draws for ${pw.withDraws} of ${pw.results} results.`}
        </strong>
      </p>
      <div className="filters pw__controls">
        <label className="field field--narrow" title="Differences within ±d count as practically equivalent">
          <span className="field__label">Margin d</span>
          <select value={margin} onChange={(e) => setMargin(e.target.value)}>
            {MARGIN_OPTIONS.map((d) => (
              <option key={d} value={d}>
                {d}
              </option>
            ))}
          </select>
        </label>
        <label className="field field--narrow" title="How the cells above the diagonal show the bootstrap distribution of δ">
          <span className="field__label">Plot</span>
          <select value={plot} onChange={(e) => setPlot(e.target.value)}>
            <option value="box">Box plots</option>
            <option value="hist">Histograms</option>
          </select>
        </label>
        <label className="field field--narrow" title="Bootstrap draws">
          <span className="field__label">Draws</span>
          <select value={draws} onChange={(e) => setDraws(e.target.value)}>
            {DRAW_OPTIONS.map((b) => (
              <option key={b} value={b}>
                {b}
              </option>
            ))}
          </select>
        </label>
      </div>

      {M < 2 ? (
        <div className="alert alert--info">Pairwise comparisons need at least two models with results here.</div>
      ) : (
        <div className="pw__scroll">
          <div className="pw__grid" style={{ "--pw-n": M } as CSSProperties} role="table" aria-label="Pairwise comparisons">
            <div className="pw__corner" />
            {pw.models.map((m) => (
              <div key={m.key} className="pw__col" role="columnheader">
                <span>{name(m)}</span>
              </div>
            ))}
            {pw.models.map((m, i) => (
              <div key={m.key} className="pw__row" role="row">
                <div className="pw__rowhead" role="rowheader">
                  <ModelPill name={m.model} color={colors.get(m.model)} />
                  <SourceBadge source={m.source} />
                </div>
                {pw.models.map((o, j) =>
                  i === j ? (
                    <RankCell key={o.key} model={m} name={name(m)} />
                  ) : i < j ? (
                    plot === "box" ? (
                      <DeltaBox key={o.key} cell={pw.cells[i][j] as PairCell} axis={axis} margin={margin} dark={dark} label={pairLabel(pw.cells[i][j] as PairCell)} />
                    ) : (
                      <DeltaHistogram key={o.key} cell={pw.cells[i][j] as PairCell} axis={axis} margin={margin} dark={dark} label={pairLabel(pw.cells[i][j] as PairCell)} />
                    )
                  ) : (
                    <VerdictCell key={o.key} cell={pw.cells[j][i] as PairCell} dark={dark} label={pairLabel(pw.cells[j][i] as PairCell)} />
                  ),
                )}
              </div>
            ))}
          </div>
        </div>
      )}
      {M >= 2 && <VerdictKey dark={dark} />}
    </section>
  );
}
