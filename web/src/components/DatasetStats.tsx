import { useEffect, useState, type MouseEvent } from "react";
import type { DataConfig } from "../data/config";
import { loadDatasetPlaces, type DatasetPlaces } from "../data/datasetPlaces";
import { loadDatasetStats, type DatasetStatsData, type EtlStatsEntry } from "../data/datasetStats";
import { fixtureFetcher, fixturePlacesFetcher } from "../data/fixtures";
import { httpFetcher } from "../data/sources";
import { httpTextFetcher } from "../data/tasks";
import { formatCompact, formatShare, logTicks, symlog } from "../data/statsFormat";
import type { Distribution } from "../data/summaryStats/types";

// ---- Loading -------------------------------------------------------------------------------------------------

type StatsState = { state: "loading" } | { state: "ok"; data: DatasetStatsData } | { state: "error"; error: string };

// One load per page view, shared by the Datasets page and every dataset page.
const cache = new Map<string, Promise<DatasetStatsData>>();

/** The datasets' summary statistics (data/datasetStats.ts), loaded once when first needed. */
export function useDatasetStats(cfg: DataConfig): StatsState {
  const key = `${cfg.fixtures}|${cfg.statsSnapshotUrl}|${cfg.statsLive}`;
  const [st, setSt] = useState<StatsState>({ state: "loading" });
  useEffect(() => {
    let alive = true;
    if (!cache.has(key)) {
      const fetcher = cfg.fixtures ? fixtureFetcher(cfg, 150) : httpFetcher;
      const p = loadDatasetStats({ snapshotUrl: cfg.statsSnapshotUrl, live: cfg.statsLive, fetchJson: (url) => fetcher(url) });
      p.catch(() => cache.delete(key)); // a failed load is retried on the next visit
      cache.set(key, p);
    }
    cache.get(key)!.then(
      (data) => alive && setSt({ state: "ok", data }),
      (e: Error) => alive && setSt({ state: "error", error: e.message }),
    );
    return () => {
      alive = false;
    };
  }, [key, cfg]);
  return st;
}

const placesCache = new Map<string, Promise<DatasetPlaces>>();

/**
 * Where the datasets come from and the map's outline (data/datasetPlaces.ts), loaded once when first needed. Null
 * while loading; a file that can't be loaded is null in the result, and the pages leave out what needs it.
 */
export function useDatasetPlaces(cfg: DataConfig): DatasetPlaces | null {
  const key = `${cfg.fixtures}|${cfg.locationsUrl}|${cfg.worldOutlineUrl}`;
  const [places, setPlaces] = useState<DatasetPlaces | null>(null);
  useEffect(() => {
    let alive = true;
    if (!placesCache.has(key)) {
      const fetchText = cfg.fixtures ? fixturePlacesFetcher(cfg, 150) : httpTextFetcher;
      placesCache.set(key, loadDatasetPlaces({ locationsUrl: cfg.locationsUrl, outlineUrl: cfg.worldOutlineUrl, fetchText }));
    }
    placesCache.get(key)!.then((p) => alive && setPlaces(p));
    return () => {
      alive = false;
    };
  }, [key, cfg]);
  return places;
}

// ---- Per-subject measures --------------------------------------------------------------------------------------

export type MeasureKey = "events" | "uniqueCodes" | "spanDays" | "eventsPerDay" | "followUpDays" | "ageYears";

export const MEASURES: { key: MeasureKey; label: string; unit: string; log: boolean; note?: string }[] = [
  { key: "events", label: "Events", unit: "events", log: true },
  { key: "uniqueCodes", label: "Unique codes", unit: "codes", log: true },
  { key: "spanDays", label: "Record span", unit: "days", log: true, note: "Days from a subject's first to last event." },
  { key: "eventsPerDay", label: "Events per day", unit: "events a day", log: true, note: "Events per day of follow-up, for subjects with two or more timestamps." },
  { key: "followUpDays", label: "Follow-up", unit: "days", log: true, note: "Days from the first to the last timed event, leaving out birth and death." },
  { key: "ageYears", label: "Age", unit: "years", log: false, note: "Age at the middle of follow-up; 90 means 90 or older." },
];

type Box = Extract<Distribution, { suppressed: false }>;
export const distribution = (e: EtlStatsEntry, key: MeasureKey): Distribution | null => e.stats?.perSubject[key] ?? null;
const box = (e: EtlStatsEntry, key: MeasureKey): Box | null => {
  const d = distribution(e, key);
  return d && !d.suppressed ? d : null;
};

/** Days, with years once a span is long enough to read better that way. */
export const formatValue = (v: number | null, unit: string) => {
  if (v === null) return "–";
  if (unit === "days" && v >= 365) return `${formatCompact(v)} (${(v / 365.25).toFixed(1)} y)`;
  return formatCompact(v);
};

interface Tip {
  x: number;
  y: number;
  label: string;
  d: Box;
}

const ROW = 26;
const LABEL_W = 150;
const PLOT_W = 560;
const TOP = 8;
const AXIS_H = 30;
// Colors live in styles.css, so they follow the color scheme and the chart color (style panel).
const HI = "var(--chart-hi)"; // the dataset this page is about
const HI_DARK = "var(--chart-hi-strong)";
const OTHER = "var(--chart-other)";
const OTHER_DARK = "var(--chart-other-strong)";

/**
 * One measure's distribution per subject across the full datasets (and, with `demos`, the demo datasets), as box
 * plots sorted by median: the box spans the 25th to 75th percentile, the whiskers the 5th to 95th, the line the
 * median. `highlight` (a dataset page's own dataset) is drawn in color on a tinted row; without one, the datasets
 * that `inColor` picks are (those in MEDS-DEV, on the Datasets page).
 */
export function DistributionChart({
  entries,
  highlight,
  measure,
  inColor,
  demos = false,
}: {
  entries: EtlStatsEntry[];
  highlight?: EtlStatsEntry;
  measure: MeasureKey;
  inColor?: (e: EtlStatsEntry) => boolean;
  demos?: boolean;
}) {
  const m = MEASURES.find((x) => x.key === measure)!;
  const [tip, setTip] = useState<Tip | null>(null);
  const shown = entries.filter((e) => demos || e.variant === "full");
  const rows = shown
    .filter((e) => box(e, measure))
    .map((e) => ({ e, d: box(e, measure)! }))
    .sort((a, b) => b.d.p50 - a.d.p50);
  const withheld = shown.filter((e) => distribution(e, measure)?.suppressed).map((e) => e.label);
  const missing = shown.filter((e) => e.stats && !distribution(e, measure)).map((e) => e.label);
  if (!rows.length) return <p className="muted">No dataset publishes this distribution.</p>;

  const lo = Math.min(...rows.map((r) => r.d.p5 ?? r.d.p25));
  const hi = Math.max(...rows.map((r) => r.d.p95 ?? r.d.p75));
  const ticks = m.log ? logTicks(lo, hi) : linearTicks(lo, hi);
  const [t0, t1] = [ticks[0], ticks.at(-1)!];
  const f = m.log ? symlog : (v: number) => v;
  const x = (v: number) => LABEL_W + ((f(v) - f(t0)) / (f(t1) - f(t0) || 1)) * PLOT_W;
  const height = TOP + rows.length * ROW + AXIS_H;
  const width = LABEL_W + PLOT_W + 16;
  const onMove = (label: string, d: Box) => (ev: MouseEvent) => setTip({ x: ev.clientX, y: ev.clientY, label, d });

  return (
    <div className="dist">
      <div className="table-scroll">
        <svg width={width} height={height} className="dist__svg" role="img" aria-label={`${m.label} per subject, by dataset`}>
          {ticks.map((t) => (
            <g key={t}>
              <line x1={x(t)} x2={x(t)} y1={TOP} y2={TOP + rows.length * ROW} style={{ stroke: "var(--chart-grid)" }} />
              <text x={x(t)} y={TOP + rows.length * ROW + 16} textAnchor="middle" className="dist__tick">
                {formatCompact(t)}
              </text>
            </g>
          ))}
          <text x={LABEL_W + PLOT_W} y={height - 2} textAnchor="end" className="dist__tick">
            {m.unit}
            {m.log ? " (log scale)" : ""}
          </text>
          {rows.map(({ e, d }, i) => {
            const y = TOP + i * ROW + ROW / 2;
            const me = e.id === highlight?.id;
            const [c, cd] = me || (!highlight && inColor?.(e)) ? [HI, HI_DARK] : [OTHER, OTHER_DARK];
            return (
              <g key={e.id} onMouseMove={onMove(e.label, d)} onMouseLeave={() => setTip(null)} className="dist__row">
                <rect x={0} y={y - ROW / 2} width={width} height={ROW} style={{ fill: me ? "var(--chart-tint)" : "transparent" }} />
                <text x={LABEL_W - 10} y={y} dy="0.35em" textAnchor="end" className={me ? "dist__label dist__label--me" : "dist__label"}>
                  {e.label}
                </text>
                {d.p5 !== null && <line x1={x(d.p5)} x2={x(d.p25)} y1={y} y2={y} style={{ stroke: cd }} strokeWidth={1.5} />}
                {d.p95 !== null && <line x1={x(d.p75)} x2={x(d.p95)} y1={y} y2={y} style={{ stroke: cd }} strokeWidth={1.5} />}
                <rect x={x(d.p25)} y={y - 6} width={Math.max(2, x(d.p75) - x(d.p25))} height={12} rx={2} style={{ fill: c }} />
                <line x1={x(d.p50)} x2={x(d.p50)} y1={y - 8} y2={y + 8} style={{ stroke: cd }} strokeWidth={2.5} />
              </g>
            );
          })}
        </svg>
      </div>
      {withheld.length > 0 && <p className="muted small">Withheld for too few subjects: {withheld.join(", ")}.</p>}
      {missing.length > 0 && (
        <p className="muted small">
          Not in the stats file{missing.length === 1 ? "" : "s"} of {missing.join(", ")}, written by an older <code>meds_summary_stats</code>.
        </p>
      )}
      {tip && (
        <div className="tooltip" style={{ left: tip.x + 14, top: tip.y + 14 }} role="tooltip">
          <div className="tt-title">{tip.label}</div>
          <div>
            Median {formatValue(tip.d.p50, m.unit)} {m.unit === "days" ? "" : m.unit}
          </div>
          <div className="muted">
            Middle half {formatCompact(tip.d.p25)} to {formatCompact(tip.d.p75)}
            {tip.d.p5 !== null && tip.d.p95 !== null && `; 5th to 95th percentile ${formatCompact(tip.d.p5)} to ${formatCompact(tip.d.p95)}`}
          </div>
          <div className="muted">{formatCompact(tip.d.n)} subjects</div>
        </div>
      )}
    </div>
  );
}

function linearTicks(lo: number, hi: number): number[] {
  const step = [1, 2, 5, 10, 20, 25, 50, 100].find((s) => (hi - lo) / s <= 8) ?? 100;
  const out: number[] = [];
  for (let t = Math.floor(lo / step) * step; t < hi + step; t += step) out.push(t);
  return out;
}

/** This dataset's quantiles for every per-subject measure. */
export function QuantileTable({ entry }: { entry: EtlStatsEntry }) {
  return (
    <div className="table-scroll">
      <table className="stats-table">
        <thead>
          <tr>
            <th>Per subject</th>
            <th className="num">Subjects</th>
            <th className="num">5th pct.</th>
            <th className="num">25th pct.</th>
            <th className="num">Median</th>
            <th className="num">75th pct.</th>
            <th className="num">95th pct.</th>
          </tr>
        </thead>
        <tbody>
          {MEASURES.map((m) => {
            const d = distribution(entry, m.key);
            return (
              <tr key={m.key}>
                <td>
                  {m.label} <span className="muted small">({m.unit})</span>
                </td>
                {!d ? (
                  <td colSpan={6} className="muted">
                    Not in this stats file
                  </td>
                ) : d.suppressed ? (
                  <>
                    <td className="num">{formatCompact(d.n)}</td>
                    <td colSpan={5} className="muted">
                      Withheld (too few subjects)
                    </td>
                  </>
                ) : (
                  <>
                    <td className="num">{formatCompact(d.n)}</td>
                    {[d.p5, d.p25, d.p50, d.p75, d.p95].map((v, i) => (
                      <td key={i} className="num">
                        {v === null ? "–" : formatCompact(v)}
                      </td>
                    ))}
                  </>
                )}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

/** A share as a thin horizontal bar with its value; `of` says what it is a share of. */
export function Meter({ label, value, of, title }: { label: string; value: number | null; of?: string; title?: string }) {
  return (
    <div className="meter" title={title}>
      <div className="meter__head">
        <span>{label}</span>
        <span className="meter__value">{formatShare(value)}</span>
      </div>
      <div className="meter__track" aria-hidden="true">
        <div className="meter__fill" style={{ width: `${Math.max(0, Math.min(1, value ?? 0)) * 100}%` }} />
      </div>
      {of && <div className="meter__of">{of}</div>}
    </div>
  );
}

/** A share of a count, or null if either is unknown. */
export const share = (part: number | null | undefined, whole: number | null | undefined) =>
  part === null || part === undefined || !whole ? null : part / whole;
