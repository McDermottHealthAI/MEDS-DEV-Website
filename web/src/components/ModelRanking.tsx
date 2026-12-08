import { useState } from "react";
import { metricLabel, metricName, weightingLabel } from "../data/metrics";
import { higherIsBetter, type RankedModel } from "../data/leaderboard";
import { AskMedsBadge, SourceBadge, fmt } from "./Badges";
import { TableFlow, h2hText, spreadText, type SpreadKind } from "./Leaderboard";
import { ModelPill, useModelLabel } from "./ModelPill";

interface Hover {
  x: number;
  y: number;
  model: RankedModel;
}

const plural = (n: number, noun: string) => `${n} ${noun}${n === 1 ? "" : "s"}`;
const pct = (v: number | undefined) => (v === undefined ? "–" : `${Math.round(v * 100)}%`);

/** With a set of tasks chosen: how a model's rank there differs from its rank over all tasks. */
function RankShift({ rank, base }: { rank?: number; base?: number }) {
  if (rank === undefined || base === undefined) return null;
  const d = base - rank;
  const title = `Rank ${base} over all tasks`;
  if (d === 0)
    return (
      <span className="ranking__shift" title={title} aria-label={`${title}, unchanged`}>
        =
      </span>
    );
  return (
    <span className={`ranking__shift ranking__shift--${d > 0 ? "up" : "down"}`} title={title} aria-label={`${title}, ${d > 0 ? "up" : "down"} ${Math.abs(d)}`}>
      {d > 0 ? "↑" : "↓"}
      {Math.abs(d)}
    </span>
  );
}

/**
 * Every model ranked on all the evidence: head to head over every (dataset, task) pair with results,
 * each pair of models compared only where both have one (see `rankModels`). The mean is shown for
 * reference but does not rank: models are evaluated on different, and differently hard, pairs.
 */
export function ModelRanking({
  ranking,
  metric,
  weighting,
  colors,
  spread,
  decimals,
}: {
  ranking: RankedModel[];
  metric: string;
  weighting: string;
  colors: Map<string, string>;
  spread: SpreadKind;
  decimals: number;
}) {
  const [hover, setHover] = useState<Hover | null>(null);
  const byKey = new Map(ranking.map((m) => [m.key, m]));
  const modelLabel = useModelLabel();
  const maxUnits = Math.max(1, ...ranking.map((m) => m.units));
  return (
    <section className="lb-board">
      <div className="card-head">
        <h2>
          <span title={metricName(metric)}>{metricLabel(metric)}</span>{" "}
          <span className="muted">
            {higherIsBetter(metric) ? "higher is better" : "lower is better"}, {weightingLabel(weighting).toLowerCase()}
          </span>
        </h2>
      </div>
      <TableFlow>
        <table className="ranking">
          <thead>
            <tr>
              <th className="num">Rank</th>
              <th>Model</th>
              <th title="Opponents beaten: each pair of models is compared on the (dataset, task) pairs both have results for, and goes to whoever wins more of them">
                Head-to-heads won
              </th>
              <th className="num" title="Mean over opponents of the share of shared (dataset, task) pairs won; breaks ties in head-to-heads won minus lost">
                Win rate
              </th>
              <th title="(dataset, task) pairs with a result for this metric">Coverage</th>
              <th className="num" title={`Mean ${metricLabel(metric)} over the model's own (dataset, task) pairs; not used for the rank, since models cover different pairs`}>
                Mean {metricLabel(metric)}
              </th>
            </tr>
          </thead>
          <tbody>
            {ranking.map((m) => {
              const h = m.h2h;
              return (
                <tr key={m.key} className={m.best ? "ranking__best" : undefined}>
                  <td className="num ranking__rank">
                    {m.rank ?? "–"}
                    {m.best && <span aria-label="best overall"> ★</span>}
                    <RankShift rank={m.rank} base={m.baseRank} />
                  </td>
                  <td>
                    <ModelPill name={m.model} color={colors.get(m.model)} />
                    <SourceBadge source={m.source} />
                    {m.askMeds && <AskMedsBadge />}
                    {m.unregistered && (
                      <span className="badge unregistered" title="Model not registered in MEDS-DEV">
                        unregistered
                      </span>
                    )}
                  </td>
                  <td
                    className="ranking__h2h"
                    tabIndex={h ? 0 : undefined}
                    onMouseMove={h ? (ev) => setHover({ x: ev.clientX, y: ev.clientY, model: m }) : undefined}
                    onMouseLeave={() => setHover(null)}
                    onFocus={(ev) => {
                      const r = ev.currentTarget.getBoundingClientRect();
                      if (h) setHover({ x: r.right, y: r.bottom, model: m });
                    }}
                    onBlur={() => setHover(null)}
                  >
                    {h ? (
                      <>
                        <strong>
                          {h.wins} of {h.opponents}
                        </strong>{" "}
                        <span className="muted">
                          ({h.losses} lost{h.ties ? `, ${h.ties} drawn` : ""})
                        </span>
                      </>
                    ) : (
                      <span className="muted">no value</span>
                    )}
                  </td>
                  <td className="num">
                    {h?.winRate !== undefined ? (
                      <span className="ranking__bar-wrap" title={`${(h.winRate * 100).toFixed(1)}% of shared pairs won, averaged over opponents`}>
                        <span className="ranking__track">
                          <span className="ranking__bar" style={{ width: `${h.winRate * 100}%` }} />
                        </span>
                        <span>{pct(h.winRate)}</span>
                      </span>
                    ) : (
                      "–"
                    )}
                  </td>
                  <td>
                    <span className="ranking__bar-wrap" title={`${plural(m.units, "(dataset, task) pair")}: ${plural(m.tasks, "task")} in ${plural(m.datasets, "dataset")}`}>
                      <span className="ranking__track">
                        <span className="ranking__bar ranking__bar--muted" style={{ width: `${(m.units / maxUnits) * 100}%` }} />
                      </span>
                      <span>
                        {m.units} <span className="muted">· {plural(m.tasks, "task")}, {plural(m.datasets, "dataset")}</span>
                      </span>
                    </span>
                  </td>
                  <td className="num">
                    <span title={fmt(m.stats?.mean, decimals + 1)}>{fmt(m.stats?.mean, decimals)}</span>
                    {m.stats && m.stats.n > 1 && (
                      <span
                        className="muted"
                        title={`${spread === "sd" ? "Standard deviation" : "95% confidence interval of the mean"} ${spreadText(m.stats, spread, decimals + 1)} over ${m.stats.n} pairs`}
                      >
                        {" "}
                        {spreadText(m.stats, spread, decimals)}
                      </span>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </TableFlow>
      {hover?.model.h2h && (
        <div className="tooltip" style={{ left: hover.x + 14, top: hover.y + 14 }} role="tooltip">
          <div className="tt-title">{modelLabel(hover.model.model)}</div>
          <div>
            {h2hText(hover.model.h2h)}; won {hover.model.h2h.unitWins} of{" "}
            {hover.model.h2h.unitWins + hover.model.h2h.unitLosses + hover.model.h2h.unitTies} comparisons on a shared (dataset, task)
          </div>
          <ul className="tt-parts">
            {[...hover.model.h2h.vs]
              .sort(([a], [b]) => (byKey.get(a)?.rank ?? Infinity) - (byKey.get(b)?.rank ?? Infinity))
              .map(([k, r]) => (
                <li key={k}>
                  <span>
                    {r.won > r.lost ? "beats" : r.won < r.lost ? "loses to" : "draws with"} {modelLabel(byKey.get(k)?.model ?? k)}
                    {byKey.get(k)?.source !== "accepted" && byKey.get(k) ? ` [${byKey.get(k)?.source}]` : ""}
                  </span>{" "}
                  <strong>
                    {r.won}–{r.lost}
                    {r.tied ? ` (${r.tied} tied)` : ""}
                  </strong>
                </li>
              ))}
          </ul>
        </div>
      )}
    </section>
  );
}
