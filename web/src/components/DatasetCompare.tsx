import { Fragment, useMemo, useState, type MouseEvent, type ReactNode } from "react";
import type { DataConfig } from "../data/config";
import {
  HEALTH_CHECKS,
  ICD_GROUP,
  codeTailPoints,
  datasetTitle,
  healthCheck,
  heatStep,
  orderEntries,
  vocabularyTable,
  type CheckCell,
  type ShareBounds,
} from "../data/datasetCompare";
import { LOCATIONS_FILE_URL, countryName, mapPins, placeOf, type DatasetLocations } from "../data/datasetPlaces";
import { MEDS_DATASETS_PAGE, datasetLinks, datasetsByEntry, statsFileUrl, type DatasetStatsData, type EtlStatsEntry } from "../data/datasetStats";
import { formatCount } from "../data/overview";
import { formatCompact, formatShare, logTicks } from "../data/statsFormat";
import type { Registry } from "../data/types";
import { useQueryState } from "../queryState";
import { DistributionChart, MEASURES, distribution, share, useDatasetPlaces, useDatasetStats, type MeasureKey } from "./DatasetStats";
import { WorldMap } from "./WorldMap";

const HI = "var(--chart-hi)";
const HI_DARK = "var(--chart-hi-strong)";
const OTHER = "var(--chart-other)";
const OTHER_DARK = "var(--chart-other-strong)";
const host = (url: string) => new URL(url).hostname.replace(/^www\./, "");
const median = (e: EtlStatsEntry, key: MeasureKey) => {
  const d = distribution(e, key);
  return d && !d.suppressed ? d.p50 : null;
};
const ext = { target: "_blank", rel: "noreferrer" };

// ---- Small charts ----------------------------------------------------------------------------------------------

interface Tip {
  x: number;
  y: number;
  body: ReactNode;
}
function Tooltip({ tip }: { tip: Tip | null }) {
  return tip ? (
    <div className="tooltip" style={{ left: tip.x + 14, top: tip.y + 14 }} role="tooltip">
      {tip.body}
    </div>
  ) : null;
}
const log10 = (v: number) => Math.log10(v);
/** Powers of ten from below `min` to above `max`. */
const decades = (min: number, max: number) => logTicks(Math.max(1, min), max).filter((t) => t >= 10 ** Math.floor(log10(Math.max(1, min))));

/**
 * Depth against breadth, as on the MEDS website: one bubble per dataset, across its number of subjects or of unique
 * codes, up its median number of events per subject, its area the number of unique codes or of subjects. Both axes
 * are logarithmic.
 */
export function DepthBreadthChart({ entries, inColor, highlight }: { entries: EtlStatsEntry[]; inColor?: (e: EtlStatsEntry) => boolean; highlight?: EtlStatsEntry }) {
  const [across, setAcross] = useState<"subjects" | "uniqueCodes">("subjects");
  const [tip, setTip] = useState<Tip | null>(null);
  const area = across === "subjects" ? "uniqueCodes" : "subjects";
  const noun = { subjects: "subjects", uniqueCodes: "unique codes" };
  const points = entries
    .map((e) => ({ e, x: e.stats?.counts[across] ?? null, y: median(e, "events"), s: e.stats?.counts[area] ?? null }))
    .filter((p): p is { e: EtlStatsEntry; x: number; y: number; s: number } => !!p.x && !!p.y && p.s !== null);
  if (!points.length) return <p className="muted">No dataset publishes these numbers.</p>;
  const [W, H, L, B, T, R] = [900, 400, 56, 40, 28, 130];
  const xt = decades(Math.min(...points.map((p) => p.x)), Math.max(...points.map((p) => p.x)));
  const yt = decades(Math.min(...points.map((p) => p.y)), Math.max(...points.map((p) => p.y)));
  const x = (v: number) => L + ((log10(v) - log10(xt[0])) / (log10(xt.at(-1)!) - log10(xt[0]) || 1)) * (W - L - R);
  const y = (v: number) => H - B - ((log10(v) - log10(yt[0])) / (log10(yt.at(-1)!) - log10(yt[0]) || 1)) * (H - B - T);
  const maxS = Math.max(...points.map((p) => p.s));
  const rad = (s: number) => Math.max(3, 22 * Math.sqrt(s / maxS));
  const sorted = [...points].sort((a, b) => b.s - a.s); // small bubbles on top
  const labels = placeLabels(points.map((p) => ({ id: p.e.id, x: x(p.x), y: y(p.y), r: rad(p.s), text: p.e.label })), W);
  return (
    <div className="dist">
      <div className="pills ds-measures" role="tablist" aria-label="Breadth">
        <span className="muted small ds-measures__label">Across:</span>
        {(["subjects", "uniqueCodes"] as const).map((k) => (
          <button key={k} role="tab" aria-selected={across === k} className={`pills__item${across === k ? " pills__item--active" : ""}`} onClick={() => setAcross(k)}>
            {k === "subjects" ? "Subjects" : "Unique codes"}
          </button>
        ))}
      </div>
      <div className="table-scroll">
        <svg width={W} height={H} className="dist__svg" role="img" aria-label={`${noun[across]} against median events per subject, one bubble per dataset, sized by ${noun[area]}`}>
          {xt.map((t) => (
            <g key={`x${t}`}>
              <line x1={x(t)} x2={x(t)} y1={T} y2={H - B} style={{ stroke: "var(--chart-grid)" }} />
              <text x={x(t)} y={H - B + 16} textAnchor="middle" className="dist__tick">
                {formatCompact(t)}
              </text>
            </g>
          ))}
          {yt.map((t) => (
            <g key={`y${t}`}>
              <line x1={L} x2={W - R} y1={y(t)} y2={y(t)} style={{ stroke: "var(--chart-grid)" }} />
              <text x={L - 8} y={y(t)} dy="0.35em" textAnchor="end" className="dist__tick">
                {formatCompact(t)}
              </text>
            </g>
          ))}
          <text x={W - R} y={H - 4} textAnchor="end" className="dist__tick">
            {noun[across]} (log scale) →
          </text>
          <text x={L} y={12} dx={-8} className="dist__tick">
            ↑ median events per subject (log scale)
          </text>
          {sorted.map((p) => {
            const on = highlight ? p.e.id === highlight.id : (inColor?.(p.e) ?? true);
            return (
              <g
                key={p.e.id}
                onMouseMove={(ev: MouseEvent) =>
                  setTip({
                    x: ev.clientX,
                    y: ev.clientY,
                    body: (
                      <>
                        <div className="tt-title">{p.e.label}</div>
                        <div>
                          {formatCompact(p.e.stats!.counts.subjects ?? 0)} subjects, {formatCompact(p.e.stats!.counts.uniqueCodes ?? 0)} unique codes
                        </div>
                        <div className="muted">Median {formatCompact(p.y)} events per subject</div>
                      </>
                    ),
                  })
                }
                onMouseLeave={() => setTip(null)}
              >
                <circle cx={x(p.x)} cy={y(p.y)} r={rad(p.s)} style={{ fill: on ? HI : OTHER, fillOpacity: 0.55, stroke: on ? HI_DARK : OTHER_DARK }} />
                <text {...labels.get(p.e.id)} dy="0.35em" className={`dist__label${highlight && on ? " dist__label--me" : ""}`}>
                  {p.e.label}
                </text>
              </g>
            );
          })}
        </svg>
      </div>
      <p className="muted small">
        Further right is broader, higher up is deeper. A bubble&rsquo;s area is the dataset&rsquo;s number of {noun[area]}.
        {!highlight && inColor && " Datasets in MEDS-DEV are in color, the others grey."}
      </p>
      <Tooltip tip={tip} />
    </div>
  );
}

/**
 * Where each bubble's label goes: right of the bubble, else left of it, else shifted up or down, whichever first
 * overlaps no label placed before it (larger bubbles' labels first). Label widths are estimated from their length.
 */
function placeLabels(points: { id: string; x: number; y: number; r: number; text: string }[], width: number) {
  const placed: { x0: number; x1: number; y0: number; y1: number }[] = [];
  const out = new Map<string, { x: number; y: number; textAnchor: "start" | "end" }>();
  const clash = (b: (typeof placed)[number]) => placed.some((o) => b.x0 < o.x1 && b.x1 > o.x0 && b.y0 < o.y1 && b.y1 > o.y0);
  for (const p of [...points].sort((a, b) => b.r - a.r)) {
    const w = p.text.length * 6.6;
    const tries = [0, -13, 13, -26, 26].flatMap((dy) => [
      { x: p.x + p.r + 3, y: p.y + dy, textAnchor: "start" as const },
      { x: p.x - p.r - 3, y: p.y + dy, textAnchor: "end" as const },
    ]);
    const box = (t: (typeof tries)[number]) => ({ x0: t.textAnchor === "start" ? t.x : t.x - w, x1: t.textAnchor === "start" ? t.x + w : t.x, y0: t.y - 6, y1: t.y + 6 });
    const fits = tries.filter((t) => box(t).x0 >= 0 && box(t).x1 <= width);
    const pick = fits.find((t) => !clash(box(t))) ?? fits[0] ?? tries[0];
    placed.push(box(pick));
    out.set(p.id, pick);
  }
  return out;
}

/**
 * The tail of codes, as on the MEDS website: for each dataset, the share of its events whose code is not among its N
 * most frequent codes, against N, both on log scales. A curve that falls steeply thins out fast. Hover over a curve,
 * or pick a dataset, to pick it out.
 */
export function CodeTailChart({ entries, highlight }: { entries: EtlStatsEntry[]; highlight?: EtlStatsEntry }) {
  const [picked, setPicked] = useState<string>("");
  const [hover, setHover] = useState<string | null>(null);
  const [tip, setTip] = useState<Tip | null>(null);
  const curves = entries
    .filter((e) => e.stats?.concentration)
    .map((e) => ({ e, pts: codeTailPoints(e.stats!.concentration!, e.stats!.counts.uniqueCodes) }))
    .filter((c) => c.pts.length > 0);
  if (!curves.length) return <p className="muted">No dataset publishes how its events spread over its codes.</p>;
  const lit = hover ?? (picked || highlight?.label || null);
  const [W, H, L, B, T, R] = [900, 380, 56, 40, 28, 110];
  const xs = curves.flatMap((c) => c.pts.map((p) => p.codes));
  const xt = decades(Math.min(...xs), Math.max(...xs));
  const ymin = Math.min(...curves.flatMap((c) => c.pts.map((p) => p.remaining)));
  const yt = [0.001, 0.01, 0.1, 1].filter((t) => t >= 10 ** Math.floor(log10(ymin)));
  const x = (v: number) => L + ((log10(v) - log10(xt[0])) / (log10(xt.at(-1)!) - log10(xt[0]) || 1)) * (W - L - R);
  const y = (v: number) => H - B - ((log10(v) - log10(yt[0])) / (log10(yt.at(-1)!) - log10(yt[0]) || 1)) * (H - B - T);
  const ordered = [...curves].sort((a, b) => Number(a.e.label === lit) - Number(b.e.label === lit));
  return (
    <div className="dist">
      <label className="small ds-pick">
        Pick out{" "}
        <select value={picked} onChange={(e) => setPicked(e.target.value)}>
          <option value="">{highlight ? highlight.label : "no dataset"}</option>
          {curves
            .filter((c) => c.e.id !== highlight?.id)
            .map((c) => (
              <option key={c.e.id} value={c.e.label}>
                {c.e.label}
              </option>
            ))}
        </select>
      </label>
      <div className="table-scroll">
        <svg width={W} height={H} className="dist__svg" role="img" aria-label="Share of events outside the N most frequent codes, against N, one curve per dataset">
          {xt.map((t) => (
            <g key={`x${t}`}>
              <line x1={x(t)} x2={x(t)} y1={T} y2={H - B} style={{ stroke: "var(--chart-grid)" }} />
              <text x={x(t)} y={H - B + 16} textAnchor="middle" className="dist__tick">
                {formatCompact(t)}
              </text>
            </g>
          ))}
          {yt.map((t) => (
            <g key={`y${t}`}>
              <line x1={L} x2={W - R} y1={y(t)} y2={y(t)} style={{ stroke: "var(--chart-grid)" }} />
              <text x={L - 8} y={y(t)} dy="0.35em" textAnchor="end" className="dist__tick">
                {formatShare(t)}
              </text>
            </g>
          ))}
          <text x={W - R} y={H - 4} textAnchor="end" className="dist__tick">
            N most frequent codes (log scale) →
          </text>
          <text x={L} y={12} dx={-8} className="dist__tick">
            ↑ share of events outside them (log scale)
          </text>
          {ordered.map(({ e, pts }) => {
            const on = e.label === lit;
            const color = on ? HI_DARK : lit ? OTHER : OTHER_DARK;
            return (
              <g key={e.id} onMouseEnter={() => setHover(e.label)} onMouseLeave={() => (setHover(null), setTip(null))} className="tail__curve">
                <polyline points={pts.map((p) => `${x(p.codes)},${y(p.remaining)}`).join(" ")} style={{ fill: "none", stroke: color, strokeWidth: on ? 2.5 : 1.25 }} />
                <polyline points={pts.map((p) => `${x(p.codes)},${y(p.remaining)}`).join(" ")} style={{ fill: "none", stroke: "transparent", strokeWidth: 10 }} />
                {pts.map((p, i) => (
                  <circle
                    key={i}
                    cx={x(p.codes)}
                    cy={y(p.remaining)}
                    r={on ? 3.5 : 2.5}
                    style={{ fill: color }}
                    onMouseMove={(ev) =>
                      setTip({
                        x: ev.clientX,
                        y: ev.clientY,
                        body: (
                          <>
                            <div className="tt-title">{e.label}</div>
                            <div>
                              {formatShare(p.remaining)} of events fall outside the {formatCount(p.codes)} most frequent codes
                            </div>
                          </>
                        ),
                      })
                    }
                  />
                ))}
                {on && (
                  <text x={x(pts.at(-1)!.codes) + 6} y={y(pts.at(-1)!.remaining)} dy="0.35em" className="dist__label dist__label--me">
                    {e.label}
                  </text>
                )}
              </g>
            );
          })}
        </svg>
      </div>
      <p className="muted small">Hover over a curve, or pick a dataset above, to pick it out; the numbers are in each dataset&rsquo;s page.</p>
      <Tooltip tip={tip} />
    </div>
  );
}

// ---- Heat tables -----------------------------------------------------------------------------------------------

/** A table cell shaded by a share, in the `--seq-*` colors of styles.css (they follow the scheme and chart color). */
function HeatCell({ value, text, log, title }: { value: number | null; text?: string; log?: boolean; title?: string }) {
  const step = heatStep(value, { log });
  return (
    <td className="num heat" title={title} style={step === null ? undefined : { background: `var(--seq-${step})`, color: `var(--seq-ink-${step})` }}>
      {text ?? formatShare(value)}
    </td>
  );
}

const boundsText = (b: ShareBounds) => (formatShare(b.low) === formatShare(b.high) ? formatShare(b.low) : `${formatShare(b.low).replace(/%$/, "")}–${formatShare(b.high)}`);

/** Record coverage: shares of subjects with a birth, a death and static data, and of events with a numeric value. */
function CoverageTable({ entries, name }: { entries: EtlStatsEntry[]; name: (e: EtlStatsEntry) => ReactNode }) {
  const cols: [string, string, (e: EtlStatsEntry) => number | null][] = [
    ["Birth", "Subjects with a birth record", (e) => share(e.stats?.counts.subjectsWithBirth, e.stats?.counts.subjects)],
    ["Death", "Subjects with a death record", (e) => share(e.stats?.counts.subjectsWithDeath, e.stats?.counts.subjects)],
    ["Static", "Subjects with static (time-less) data, such as sex", (e) => share(e.stats?.counts.subjectsWithStatic, e.stats?.counts.subjects)],
    ["Numeric", "Events that carry a numeric value", (e) => share(e.stats?.counts.numericValues, e.stats?.counts.events)],
  ];
  return (
    <>
      <div className="table-scroll">
        <table className="stats-table heat-table">
          <thead>
            <tr>
              <th>Dataset</th>
              {cols.map(([h, t]) => (
                <th key={h} className="num" title={t}>
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {entries.map((e) => (
              <tr key={e.id}>
                <td>{name(e)}</td>
                {cols.map(([h, , f]) => (
                  <HeatCell key={h} value={f(e)} />
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="muted small">
        Birth, Death and Static: the share of subjects with a birth record, a death record and static (time-less) data. Numeric: the share of events that
        carry a numeric value. Darker cells are higher shares.
      </p>
    </>
  );
}

/** Mapping to vocabularies, as the MEDS website's heatmap shows it, shaded on a log scale so that small shares show. */
function VocabularyTable({ entries, name }: { entries: EtlStatsEntry[]; name: (e: EtlStatsEntry) => ReactNode }) {
  const t = useMemo(() => vocabularyTable(entries), [entries]);
  const skipped = entries.filter((e) => e.stats && !e.stats.codeMetadata);
  return (
    <>
      <div className="table-scroll">
        <table className="stats-table heat-table vocab-table">
          <thead>
            <tr>
              <th>Dataset</th>
              <th className="num" title="Events whose code maps to any vocabulary, each counted once">
                Any vocabulary
              </th>
              <th className="num" title="Distinct codes with a parent code">
                Codes with a parent
              </th>
              {t.columns.map((c) => (
                <th key={c.name} className="num" title={c.name === ICD_GROUP ? t.icdVocabularies.join(", ") : undefined}>
                  {c.name}
                  {c.omop && "*"}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {t.rows.map((r) => {
              const o = r.entry.stats?.ontology;
              return (
                <tr key={r.entry.id}>
                  <td>
                    {name(r.entry)}
                    {r.suppressed ? <div className="muted small">+{r.suppressed} withheld</div> : null}
                  </td>
                  <HeatCell value={o?.eventsMapped ?? (r.note ? 0 : null)} log />
                  <HeatCell value={o?.codesWithParents ?? (r.note ? 0 : null)} log />
                  {r.note ? (
                    <td colSpan={t.columns.length} className="muted small">
                      {r.note}
                    </td>
                  ) : (
                    t.columns.map((c) => {
                      const b = r.cells.get(c.name);
                      return b ? <HeatCell key={c.name} value={b.low} text={boundsText(b)} log /> : <td key={c.name} className="num muted">{r.cells.has(c.name) ? "n/a" : ""}</td>;
                    })
                  )}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="muted small">
        The share of events whose code has a parent code in each vocabulary, through the datasets&rsquo; code metadata; a code can map into several, so a
        row can add up to more than its &ldquo;Any vocabulary&rdquo;. Shaded on a log scale, so that small shares show. * A standard OMOP vocabulary.{" "}
        {t.icdVocabularies.length > 0 && (
          <>
            ICD groups {t.icdVocabularies.join(", ")}: the share of events whose code has a parent in any of them, a range where the stats file only bounds it.{" "}
          </>
        )}
        &ldquo;+N withheld&rdquo;: vocabularies that too few subjects reach, withheld by <code>meds_summary_stats</code>.
        {skipped.length > 0 && ` Not shown, as their stats files don't report on code metadata: ${skipped.map((e) => e.label).join(", ")}.`}
      </p>
    </>
  );
}

// ---- Health check ----------------------------------------------------------------------------------------------

const MARK: Record<CheckCell["status"], string> = { pass: "✓ ", warn: "⚠ ", info: "", unknown: "? " };
const CLASS: Record<CheckCell["status"], string> = { pass: "check--ok", warn: "check--warn", info: "check--info", unknown: "check--unknown" };
export function CheckValue({ cell }: { cell: CheckCell }) {
  return (
    <span className={`check ${CLASS[cell.status]}`}>
      <span aria-hidden="true">{MARK[cell.status]}</span>
      {cell.text}
    </span>
  );
}

function HealthTable({ entries, name }: { entries: EtlStatsEntry[]; name: (e: EtlStatsEntry) => ReactNode }) {
  return (
    <>
      <div className="table-scroll">
        <table className="stats-table health-table">
          <thead>
            <tr>
              <th>Dataset</th>
              {HEALTH_CHECKS.map((c) => (
                <th key={c.key} title={c.help}>
                  {c.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {entries
              .filter((e) => e.stats)
              .map((e) => {
                const h = healthCheck(e);
                return (
                  <tr key={e.id}>
                    <td>{name(e)}</td>
                    {HEALTH_CHECKS.map((c) => (
                      <td key={c.key}>
                        <CheckValue cell={h[c.key]} />
                      </td>
                    ))}
                  </tr>
                );
              })}
          </tbody>
        </table>
      </div>
      <details className="fold">
        <summary>What the checks are</summary>
        <ul className="small">
          {HEALTH_CHECKS.map((c) => (
            <li key={c.key}>
              <strong>{c.label}</strong>: {c.help}
            </li>
          ))}
        </ul>
      </details>
    </>
  );
}

// ---- Where the datasets come from ------------------------------------------------------------------------------

/** One dataset's place: its institution, city and country, the caveats, and the documentation that names it. */
export function PlaceLine({ locations, label }: { locations: DatasetLocations; label: string | null }) {
  const p = placeOf(locations, label);
  if (!p) return null;
  if (p.kind === "unplaced")
    return (
      <>
        Not on the map: {p.reason} (
        <a href={p.source} {...ext}>
          {host(p.source)}
        </a>
        )
      </>
    );
  const { location: l, dataset: d } = p;
  return (
    <>
      {l.institution}, {l.city}, {countryName(l.country)} (
      <a href={d.source} {...ext}>
        {host(d.source)}
      </a>
      ){[l.caveat, d.caveat].filter(Boolean).map((c) => (
        <span key={c} className="muted">
          {" "}
          {c}
        </span>
      ))}
    </>
  );
}

function LocationsView({
  locations,
  outline,
  entries,
  name,
  inMedsDev,
}: {
  locations: DatasetLocations;
  outline: string | null;
  entries: EtlStatsEntry[];
  name: (e: EtlStatsEntry) => ReactNode;
  inMedsDev: (label: string) => boolean;
}) {
  const labels = entries.map((e) => e.label);
  const pins = mapPins(locations, labels);
  const byLabel = new Map(entries.map((e) => [e.label, e]));
  const unrecorded = entries.filter((e) => !placeOf(locations, e.label));
  return (
    <>
      <p className="small">
        The institution where each dataset&rsquo;s records were collected, as its own documentation names it, from the MEDS website&rsquo;s{" "}
        <a href={LOCATIONS_FILE_URL} {...ext}>
          <code>dataset_locations.yaml</code>
        </a>
        : {pins.reduce((a, p) => a + p.institutions.length, 0)} institutions. Datasets in MEDS-DEV are in color; a number on a pin counts its datasets.
      </p>
      <WorldMap outline={outline} pins={pins} highlight={inMedsDev} label="Map of where the datasets come from" />
      {locations.unplaced
        .map((u) => ({ ...u, datasets: u.datasets.filter((d) => byLabel.has(d)) }))
        .filter((u) => u.datasets.length)
        .map((u) => (
          <p key={u.datasets.join()} className="muted small">
            Not on the map: {u.datasets.join(", ")}. {u.reason} (
            <a href={u.source} {...ext}>
              {host(u.source)}
            </a>
            )
          </p>
        ))}
      {unrecorded.length > 0 && <p className="muted small">No location recorded for {unrecorded.map((e) => e.label).join(", ")}.</p>}
      <details className="fold">
        <summary>The institutions and their sources</summary>
        <div className="table-scroll">
          <table className="stats-table">
            <thead>
              <tr>
                <th>Dataset</th>
                <th>Institution</th>
                <th>Location</th>
                <th>Source</th>
              </tr>
            </thead>
            <tbody>
              {locations.locations.flatMap((l) =>
                l.datasets
                  .filter((d) => byLabel.has(d.label))
                  .map((d) => (
                    <tr key={d.label}>
                      <td>{name(byLabel.get(d.label)!)}</td>
                      <td>
                        {l.institution}
                        {[l.caveat, d.caveat].filter(Boolean).map((c) => (
                          <div key={c} className="muted small">
                            {c}
                          </div>
                        ))}
                      </td>
                      <td>
                        {l.city}, {countryName(l.country)}
                        {l.coordinatesSource && (
                          <div className="muted small">
                            Coordinates from{" "}
                            <a href={l.coordinatesSource} {...ext}>
                              {host(l.coordinatesSource)}
                            </a>
                          </div>
                        )}
                      </td>
                      <td>
                        <a href={d.source} {...ext}>
                          {host(d.source)}
                        </a>
                      </td>
                    </tr>
                  )),
              )}
            </tbody>
          </table>
        </div>
      </details>
    </>
  );
}

// ---- Stats files -----------------------------------------------------------------------------------------------

function FilesView({ entries, data, name }: { entries: EtlStatsEntry[]; data: DatasetStatsData; name: (e: EtlStatsEntry) => ReactNode }) {
  const missing = data.reposWithoutStats;
  const overridden = entries.some((e) => datasetTitle(e).overridden);
  return (
    <>
      <div className="table-scroll">
        <table className="stats-table">
          <thead>
            <tr>
              <th>Dataset</th>
              <th>Dataset name and version</th>
              <th>Stats file</th>
              <th>Extracted</th>
              <th>Schema (tool)</th>
            </tr>
          </thead>
          <tbody>
            {entries.map((e) => {
              const t = datasetTitle(e);
              return (
                <tr key={e.id}>
                  <td>{name(e)}</td>
                  <td>
                    {t.text}
                    {t.overridden && <span title="Set in the MEDS website's configuration rather than taken from the stats file">†</span>}
                  </td>
                  <td>
                    <a href={statsFileUrl(e)} {...ext}>
                      {e.path.split("/").at(-1)}
                    </a>
                    <div className="muted small">in {e.host === "site" ? "the MEDS website's repository" : e.githubRepo}</div>
                  </td>
                  <td className="nowrap">{e.extractedAt?.slice(0, 10) ?? "–"}</td>
                  <td className="nowrap">{e.schemaVersion === null ? "–" : `${e.schemaVersion}${e.toolVersion ? ` (${e.toolVersion})` : ""}`}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {overridden && <p className="muted small">† Set in the MEDS website&rsquo;s configuration rather than taken from the stats file.</p>}
      {entries
        .filter((e) => e.problem || e.caveat)
        .map((e) => (
          <div key={e.id} className={`alert ${e.problem ? "alert--warning" : "alert--secondary"} small margin-bottom--sm`}>
            <strong>{e.label}</strong>: {e.problem ? `${e.problem} It is listed here but left out of the charts.` : e.caveat}
          </div>
        ))}
      {missing.length > 0 && (
        <p className="muted small">
          No stats file yet in these ETL repositories from the MEDS ecosystem:{" "}
          {missing.map((r, i) => (
            <Fragment key={r.githubRepo}>
              {i > 0 && ", "}
              <a href={`https://github.com/${r.githubRepo}`} {...ext}>
                {r.name}
              </a>
            </Fragment>
          ))}
          .
        </p>
      )}
      <p className="small">
        To add a dataset, its ETL runs <code>uvx --from meds_summary_stats extract_MEDS_summary_stats</code> on the MEDS dataset and commits the output; the{" "}
        <a href={`${MEDS_DATASETS_PAGE}#add-your-dataset`} {...ext}>
          MEDS website explains how
        </a>
        .
      </p>
    </>
  );
}

// ---- Size ------------------------------------------------------------------------------------------------------

function LogBar({ value, max }: { value: number | null; max: number }) {
  if (value === null) return <span className="muted">–</span>;
  const w = max > 1 ? (Math.log10(Math.max(1, value)) / Math.log10(max)) * 100 : 0;
  return (
    <div className="size-bar">
      <span className="size-bar__fill" style={{ width: `${w}%` }} />
      <span className="size-bar__value">{formatCompact(value)}</span>
    </div>
  );
}

function SizeView({ entries, name }: { entries: EtlStatsEntry[]; name: (e: EtlStatsEntry) => ReactNode }) {
  const rows = [...entries].sort((a, b) => (b.stats?.counts.events ?? -1) - (a.stats?.counts.events ?? -1));
  const max = (f: (e: EtlStatsEntry) => number | null | undefined) => Math.max(1, ...rows.map((e) => f(e) ?? 0));
  const cols: [string, (e: EtlStatsEntry) => number | null][] = [
    ["Events", (e) => e.stats?.counts.events ?? null],
    ["Unique codes", (e) => e.stats?.counts.uniqueCodes ?? null],
    ["Subjects", (e) => e.stats?.counts.subjects ?? null],
  ];
  return (
    <>
      <div className="table-scroll">
        <table className="stats-table">
          <thead>
            <tr>
              <th>Dataset</th>
              {cols.map(([h]) => (
                <th key={h}>{h}</th>
              ))}
              <th className="num">Events per subject</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((e) => (
              <tr key={e.id}>
                <td>{name(e)}</td>
                {cols.map(([h, f]) => (
                  <td key={h}>
                    <LogBar value={f(e)} max={max(f)} />
                  </td>
                ))}
                <td className="num">{median(e, "events") === null ? "–" : formatCompact(median(e, "events")!)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="muted small">Bars on a log scale, most events first; events are rows, so rows that share a subject and time each count. Events per subject is the median.</p>
    </>
  );
}

// ---- The Datasets page's comparison ----------------------------------------------------------------------------

const VIEWS = [
  ["size", "Size"],
  ["depth", "Depth vs. breadth"],
  ["subject", "Per subject"],
  ["coverage", "Record coverage"],
  ["tail", "Code tail"],
  ["vocab", "Vocabularies"],
  ["health", "Health check"],
  ["map", "Where they come from"],
  ["files", "Stats files"],
] as const;
type ViewKey = (typeof VIEWS)[number][0];

/**
 * Every MEDS dataset whose ETL publishes summary statistics, compared as the MEDS website's Datasets page compares
 * them, from the same files: those in MEDS-DEV in color and linked to their pages.
 */
export function DatasetComparison({
  registry,
  cfg,
  datasetNames,
  onOpenDataset,
}: {
  registry: Registry;
  cfg: DataConfig;
  datasetNames: string[];
  onOpenDataset: (name: string) => void;
}) {
  const stats = useDatasetStats(cfg);
  const places = useDatasetPlaces(cfg);
  const [view, setView] = useQueryState("compare", "size");
  const [demos, setDemos] = useState(false);
  const [measure, setMeasure] = useState<MeasureKey>("events");
  const data = stats.state === "ok" ? stats.data : null;
  const all = data?.entries ?? [];
  const byEntry = useMemo(
    () => datasetsByEntry(all, datasetNames.map((name) => ({ name, links: datasetLinks(registry.raw?.datasets, name) }))),
    [all, datasetNames, registry],
  );
  const entries = useMemo(() => orderEntries(all.filter((e) => !e.problem), { demos }), [all, demos]);
  const charted = entries.filter((e) => e.stats);
  const inMedsDev = (e: EtlStatsEntry) => byEntry.has(e.id);
  const labelsInMedsDev = useMemo(() => new Set(all.filter((e) => byEntry.has(e.id)).map((e) => e.label)), [all, byEntry]);
  const name = (e: EtlStatsEntry) => {
    const ds = byEntry.get(e.id);
    if (!ds) return <span className={e.variant === "demo" ? "muted" : undefined}>{e.label}</span>;
    return (
      <a
        href={`?view=dataset&dataset=${encodeURIComponent(ds)}`}
        onClick={(ev) => {
          ev.preventDefault();
          onOpenDataset(ds);
        }}
      >
        {e.label}
        {ds !== e.label && <span className="muted small"> ({ds})</span>}
      </a>
    );
  };
  const current: ViewKey = VIEWS.some(([k]) => k === view) ? (view as ViewKey) : "size";
  const minCell = [...new Set(all.map((e) => e.minCellSize).filter((n) => n !== null))];
  const m = MEASURES.find((x) => x.key === measure)!;

  return (
    <section className="card dataset-compare">
      <div className="card-head">
        <h2>All MEDS datasets with summary statistics</h2>
        {stats.state === "loading" && <span className="muted small">Loading summary statistics…</span>}
        {stats.state === "error" && <span className="muted small">Summary statistics did not load: {stats.error}</span>}
      </div>
      {data && (
        <>
          <p className="small">
            The {all.filter((e) => e.variant === "full").length} publicly available datasets whose MEDS ETL publishes a <code>meds_summary_stats</code> file,
            compared as on the{" "}
            <a href={MEDS_DATASETS_PAGE} {...ext}>
              MEDS website&rsquo;s Datasets page
            </a>
            , from the same files. The {byEntry.size} in MEDS-DEV are in color and link to their pages. {provenance(data)} Cells backed by{" "}
            {minCell.length === 1 ? `fewer than ${minCell[0]} subjects` : "too few subjects"} are withheld by <code>meds_summary_stats</code> and shown as
            withheld, never estimated.
          </p>
          <div className="compare-controls">
            <div className="pills ds-measures" role="tablist" aria-label="Comparison">
              {VIEWS.map(([k, label]) => (
                <button key={k} role="tab" aria-selected={current === k} className={`pills__item${current === k ? " pills__item--active" : ""}`} onClick={() => setView(k)}>
                  {label}
                </button>
              ))}
            </div>
            <label className="small" hidden={current === "files"}>
              <input type="checkbox" checked={demos} onChange={(e) => setDemos(e.target.checked)} /> Demo datasets
            </label>
          </div>
          {current === "size" && <SizeView entries={charted} name={name} />}
          {current === "depth" && <DepthBreadthChart entries={charted} inColor={inMedsDev} />}
          {current === "subject" && (
            <>
              <div className="pills ds-measures" role="tablist" aria-label="Measure">
                {MEASURES.map((x) => (
                  <button key={x.key} role="tab" aria-selected={measure === x.key} className={`pills__item${measure === x.key ? " pills__item--active" : ""}`} onClick={() => setMeasure(x.key)}>
                    {x.label}
                  </button>
                ))}
              </div>
              <p className="small">
                {m.note ?? `${m.label} per subject.`} Boxes span the middle half of subjects, whiskers the 5th to 95th percentile (the files publish no minimum or
                maximum), and the line marks the median.
              </p>
              <DistributionChart entries={charted} measure={measure} inColor={inMedsDev} demos={demos} />
            </>
          )}
          {current === "coverage" && <CoverageTable entries={charted} name={name} />}
          {current === "tail" && (
            <>
              <p className="small">
                For each dataset, the share of events whose code is not among its N most frequent codes. As in a power-law plot, a curve that falls in a straight
                line means code frequencies fall off as a power of their rank; the steeper it falls, the faster its tail thins out.
              </p>
              <CodeTailChart entries={charted} />
            </>
          )}
          {current === "vocab" && <VocabularyTable entries={charted} name={name} />}
          {current === "health" && <HealthTable entries={charted} name={name} />}
          {current === "map" &&
            (places === null ? (
              <p className="muted small">Loading where the datasets come from…</p>
            ) : places.locations ? (
              <LocationsView locations={places.locations} outline={places.outline} entries={entries} name={name} inMedsDev={(l) => labelsInMedsDev.has(l)} />
            ) : (
              <p className="muted small">Where the datasets come from did not load.</p>
            ))}
          {current === "files" && <FilesView entries={orderEntries(all, { demos: true })} data={data} name={name} />}
        </>
      )}
    </section>
  );
}

/** Where the numbers were loaded from. */
export function provenance(data: DatasetStatsData): string {
  const collected = data.updatedAt ? `The MEDS website collected the files on ${data.updatedAt.slice(0, 10)}` : "From the MEDS website's collection of the files";
  if (!data.live.checked) return `${collected}.`;
  const failed = data.live.failed.length ? `; ${data.live.failed.join(", ")} could not be reloaded and keep that version` : "";
  return `${collected}; this page reloaded ${data.live.loaded} from their ETL repositories just now${failed}.`;
}
