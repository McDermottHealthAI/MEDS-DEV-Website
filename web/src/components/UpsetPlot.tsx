import { useMemo, useState, type FocusEvent, type MouseEvent } from "react";
import { COUNT_OPTIONS, DEFAULT_UPSET, DIM_LABEL, categoryOf, computeUpset, type Dim, type Intersection, type UpsetOptions } from "../data/upset";
import type { ResultRow, SourceKind } from "../data/types";
import { categoryLabel } from "../data/overview";
import { useQueryState } from "../queryState";
import { useModelLabel } from "./ModelPill";

const SOURCE_OPTIONS: { value: string; label: string }[] = [
  { value: "accepted", label: "Accepted only" },
  { value: "accepted,pending", label: "Accepted + pending" },
  { value: "accepted,pending,local", label: "Accepted + pending + local" },
];
const SORT_LABEL: Record<UpsetOptions["sort"], string> = {
  size: "Largest first",
  degree: "Fewest sets first",
  sets: "By set order",
};
const CAP = (n: number) => (Number.isFinite(n) ? String(n) : "all");
const parseCap = (v: string, dflt: number) => (v === "all" ? Infinity : Number(v) || dflt);

// Geometry (px).
const COL = 26; // column pitch; bars are 16px wide, leaving air between them
const BAR_W = 16;
const ROW = 24;
const BAR_H = 150;
const TOP = 18; // room for the cap labels
const SET_W = 120;
const DOT_R = 5;
// Colors live in styles.css, so they follow the color scheme and the chart color (style panel).
const INK = "var(--chart-ink)";
const EMPTY_DOT = "var(--chart-rule)";
const BAR = "var(--chart-hi)";
const BAR_HI = "var(--chart-hi-strong)";

/** A column (vertical bar) with a 4px rounded data end at the top and a square baseline. */
function columnPath(x: number, y: number, w: number, h: number) {
  const r = Math.min(4, h, w / 2);
  return `M${x},${y + h}V${y + r}Q${x},${y} ${x + r},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${y + h}Z`;
}
/** A bar growing leftwards from `xRight`, rounded at its left (data) end. */
function leftBarPath(xRight: number, y: number, len: number, h: number) {
  const r = Math.min(4, len, h / 2);
  const x = xRight - len;
  return `M${xRight},${y}H${x + r}Q${x},${y} ${x},${y + r}V${y + h - r}Q${x},${y + h} ${x + r},${y + h}H${xRight}Z`;
}
/** Shortens from the middle, keeping the start (e.g. a task's category) and the end. */
const fit = (s: string, chars: number) => {
  if (s.length <= chars) return s;
  const head = Math.ceil((chars - 1) * 0.4);
  return `${s.slice(0, head)}…${s.slice(s.length - (chars - 1 - head))}`;
};
const plural = (n: number, one: string, many: string) => `${n.toLocaleString()} ${n === 1 ? one : many}`;

interface Tip {
  x: number;
  y: number;
  i: number;
}

/**
 * An interactive UpSet plot of the results: rows are sets (datasets, models, tasks or task
 * categories), columns are the combinations of sets that share results, bars count the shared
 * elements. Every setting is a dropdown and lives in the query string (`u_*`).
 */
export function UpsetPlot({
  rows,
  colors,
  onOpenDataset,
}: {
  rows: ResultRow[];
  colors: Map<string, string>;
  onOpenDataset: (dataset: string) => void;
}) {
  const [setsParam, setSets] = useQueryState("u_sets", DEFAULT_UPSET.sets);
  const [countParam, setCount] = useQueryState("u_count", DEFAULT_UPSET.count.join("+"));
  const [sourcesParam, setSources] = useQueryState("u_src", DEFAULT_UPSET.sources.join(","));
  const [category, setCategory] = useQueryState("u_cat", "");
  const [demo, setDemo] = useQueryState("u_demo", "0");
  const [mode, setMode] = useQueryState("u_mode", DEFAULT_UPSET.mode);
  const [sort, setSort] = useQueryState("u_sort", DEFAULT_UPSET.sort);
  const [maxSets, setMaxSets] = useQueryState("u_nsets", CAP(DEFAULT_UPSET.maxSets));
  const [maxInts, setMaxInts] = useQueryState("u_nint", CAP(DEFAULT_UPSET.maxIntersections));
  const [more, setMore] = useState(false);
  const modelLabel = useModelLabel();

  const sets = (Object.keys(COUNT_OPTIONS) as Dim[]).includes(setsParam as Dim) ? (setsParam as Dim) : DEFAULT_UPSET.sets;
  const countOptions = COUNT_OPTIONS[sets];
  const count = countOptions.find((c) => c.dims.join("+") === countParam) ?? countOptions[0];

  const opts: UpsetOptions = {
    sets,
    count: count.dims,
    sources: sourcesParam.split(",").filter((s): s is SourceKind => ["accepted", "pending", "local"].includes(s)),
    category,
    includeDemo: demo === "1",
    mode: mode === "inclusive" ? "inclusive" : "exclusive",
    sort: sort in SORT_LABEL ? (sort as UpsetOptions["sort"]) : "size",
    maxSets: parseCap(maxSets, DEFAULT_UPSET.maxSets),
    maxIntersections: parseCap(maxInts, DEFAULT_UPSET.maxIntersections),
  };
  const result = useMemo(() => computeUpset(rows, opts), [rows, JSON.stringify(opts)]); // eslint-disable-line react-hooks/exhaustive-deps
  const categories = useMemo(() => [...new Set(rows.map((r) => categoryOf(r.task)))].sort(), [rows]);

  const [tip, setTip] = useState<Tip | null>(null);
  const [hoverSet, setHoverSet] = useState<string | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const keyOf = (x: Intersection) => x.sets.join("\u0000");
  // What is shown for a set or element value: a model's display name, else the value itself (the key).
  const shown = (dim: Dim, v: string) => (dim === "model" ? modelLabel(v) : v);
  const setNames = (xs: string[]) => xs.map((x) => shown(sets, x));
  const selectedInt = result.intersections.find((x) => keyOf(x) === selected) ?? null;

  const countLabel = count.label.toLowerCase();
  const elementOne = count.dims.map((d) => DIM_LABEL[d].one).join(" × ");
  const setOne = DIM_LABEL[sets].one;
  const how = opts.mode === "exclusive" ? "exactly" : "at least";

  // Layout
  const n = result.intersections.length;
  const longest = Math.max(8, ...result.sets.map((s) => shown(sets, s.name).length));
  const labelW = Math.min(330, Math.round(longest * 6.6) + 16);
  const chars = Math.floor((labelW - 16) / 6.6);
  const x0 = SET_W + labelW;
  const matrixTop = TOP + BAR_H + 10;
  const width = x0 + Math.max(n, 1) * COL + 8;
  const height = matrixTop + result.sets.length * ROW + 26;
  const maxInt = Math.max(1, ...result.intersections.map((x) => x.size));
  const maxSet = Math.max(1, ...result.sets.map((s) => s.size));
  const setIndex = new Map(result.sets.map((s, i) => [s.name, i]));
  const colX = (i: number) => x0 + i * COL + COL / 2;
  const rowY = (j: number) => matrixTop + j * ROW + ROW / 2;

  const showTip = (i: number) => (e: MouseEvent | FocusEvent) => {
    if ("clientX" in e) setTip({ x: e.clientX, y: e.clientY, i });
    else {
      const r = (e.currentTarget as Element).getBoundingClientRect();
      setTip({ x: r.right, y: r.top + 40, i });
    }
  };
  const toggle = (x: Intersection) => setSelected((s) => (s === keyOf(x) ? null : keyOf(x)));
  const tipInt = tip ? result.intersections[tip.i] : null;

  const select = (label: string, value: string, onChange: (v: string) => void, options: { value: string; label: string }[]) => (
    <label className="field">
      <span className="field__label">{label}</span>
      <select value={value} onChange={(e) => onChange(e.target.value)}>
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </label>
  );

  return (
    <div className="upset">
      <div className="filters upset__filters">
        {select("Rows", sets, (v) => {
          setSets(v);
          setSelected(null);
          if (!COUNT_OPTIONS[v as Dim].some((c) => c.dims.join("+") === countParam)) setCount(COUNT_OPTIONS[v as Dim][0].dims.join("+"));
        }, (Object.keys(COUNT_OPTIONS) as Dim[]).map((d) => ({ value: d, label: DIM_LABEL[d].many })))}
        {select("Count", count.dims.join("+"), (v) => {
          setCount(v);
          setSelected(null);
        }, countOptions.map((c) => ({ value: c.dims.join("+"), label: c.label })))}
        {select("Results", sourcesParam, setSources, [...SOURCE_OPTIONS, ...(SOURCE_OPTIONS.some((o) => o.value === sourcesParam) ? [] : [{ value: sourcesParam, label: sourcesParam }])])}
        <button className="link-button upset__more" aria-expanded={more} onClick={() => setMore(!more)}>
          {more ? "Fewer options" : "More options"}
        </button>
      </div>
      {more && (
      <div className="filters upset__filters upset__filters--more">
        {select("Task category", category, setCategory, [{ value: "", label: "All categories" }, ...categories.map((c) => ({ value: c, label: categoryLabel(c) }))])}
        {select("Demo datasets", demo, setDemo, [
          { value: "0", label: "Hide" },
          { value: "1", label: "Show" },
        ])}
        {select("Combinations", opts.mode, setMode, [
          { value: "exclusive", label: "In exactly these sets" },
          { value: "inclusive", label: "In at least these sets" },
        ])}
        {select("Sort", opts.sort, setSort, (Object.keys(SORT_LABEL) as UpsetOptions["sort"][]).map((s) => ({ value: s, label: SORT_LABEL[s] })))}
        {select("Rows shown", maxSets, setMaxSets, ["10", "15", "25", "all"].map((v) => ({ value: v, label: v === "all" ? "All sets" : `Top ${v} sets` })))}
        {select("Columns shown", maxInts, setMaxInts, ["15", "30", "50", "all"].map((v) => ({ value: v, label: v === "all" ? "All combinations" : `Top ${v}` })))}
      </div>
      )}

      <p className="upset__caption">
        {result.rows ? (
          <>
            {plural(result.rows, "result", "results")}: {plural(result.elements, elementOne, countLabel)} across{" "}
            {plural(result.sets.length + result.hiddenSets, setOne, DIM_LABEL[sets].many.toLowerCase())}
            {result.hiddenSets > 0 && `, the largest ${result.sets.length} shown`}.
            {result.hiddenIntersections > 0 && ` ${plural(result.hiddenIntersections, "smaller combination", "smaller combinations")} not shown.`}
          </>
        ) : (
          "No results match these settings."
        )}
      </p>

      {n > 0 && (
        <div className="table-scroll">
          <svg className="upset__svg" width={width} height={height} role="img" aria-label={`UpSet plot of ${countLabel} per combination of ${DIM_LABEL[sets].many.toLowerCase()}`}>
            {/* Corner captions */}
            <text x={x0 - 12} y={TOP + BAR_H - 18} textAnchor="end" className="upset__axis-title">
              {count.label} in
            </text>
            <text x={x0 - 12} y={TOP + BAR_H - 4} textAnchor="end" className="upset__axis-title">
              {how} these {DIM_LABEL[sets].many.toLowerCase()}
            </text>
            <text x={SET_W - 6} y={height - 8} textAnchor="end" className="upset__axis-title">
              <title>{`${count.label} per ${setOne}`}</title>
              Set size
            </text>

            {/* Row stripes and set-size bars */}
            {result.sets.map((s, j) => {
              const y = matrixTop + j * ROW;
              const len = Math.max(2, (s.size / maxSet) * (SET_W - 40));
              const hi = hoverSet === s.name;
              const fill = sets === "model" ? (colors.get(s.name) ?? BAR) : hi ? BAR_HI : BAR;
              return (
                <g key={s.name} onMouseEnter={() => setHoverSet(s.name)} onMouseLeave={() => setHoverSet(null)}>
                  <rect x={0} y={y} width={width} height={ROW} style={{ fill: hi ? "var(--chart-tint)" : j % 2 ? "var(--surface)" : "var(--chart-stripe)" }} />
                  <path d={leftBarPath(SET_W - 6, y + 6, len, ROW - 12)} style={{ fill }} />
                  <text x={SET_W - 10 - len} y={y + ROW / 2} dy="0.35em" textAnchor="end" className="upset__value">
                    {s.size}
                  </text>
                  <text x={x0 - 8} y={y + ROW / 2} dy="0.35em" textAnchor="end" className="upset__label">
                    <title>{shown(sets, s.name) === s.name ? s.name : `${shown(sets, s.name)} (${s.name})`}</title>
                    {fit(shown(sets, s.name), chars)}
                  </text>
                </g>
              );
            })}

            {/* Intersection columns */}
            <line x1={x0} x2={width - 8} y1={TOP + BAR_H + 0.5} y2={TOP + BAR_H + 0.5} style={{ stroke: "var(--chart-rule)" }} />
            {result.intersections.map((x, i) => {
              const cx = colX(i);
              const h = Math.max(2, (x.size / maxInt) * BAR_H);
              const idx = x.sets.map((s) => setIndex.get(s)!);
              const isSel = selected === keyOf(x);
              const isTip = tip?.i === i;
              const dim = hoverSet !== null && !x.sets.includes(hoverSet);
              return (
                <g
                  key={keyOf(x)}
                  className="upset__col"
                  opacity={dim ? 0.3 : 1}
                  tabIndex={0}
                  role="button"
                  aria-pressed={isSel}
                  aria-label={`${x.size} ${countLabel} in ${how} ${setNames(x.sets).join(", ")}`}
                  onMouseMove={showTip(i)}
                  onMouseLeave={() => setTip(null)}
                  onFocus={showTip(i)}
                  onBlur={() => setTip(null)}
                  onClick={() => toggle(x)}
                  onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && (e.preventDefault(), toggle(x))}
                >
                  {/* The whole column is the hit target. */}
                  <rect x={cx - COL / 2} y={0} width={COL} height={height - 22} style={{ fill: isSel ? "var(--chart-tint-strong)" : isTip ? "var(--chart-tint)" : "transparent" }} opacity={isSel || isTip ? 0.75 : 1} />
                  <path d={columnPath(cx - BAR_W / 2, TOP + BAR_H - h, BAR_W, h)} style={{ fill: isSel || isTip ? BAR_HI : BAR }} />
                  <text x={cx} y={TOP + BAR_H - h - 4} textAnchor="middle" className="upset__value">
                    {x.size}
                  </text>
                  {idx.length > 1 && <line x1={cx} x2={cx} y1={rowY(Math.min(...idx))} y2={rowY(Math.max(...idx))} style={{ stroke: INK }} strokeWidth={2} strokeLinecap="round" />}
                  {result.sets.map((s, j) => {
                    const on = idx.includes(j);
                    return <circle key={s.name} cx={cx} cy={rowY(j)} r={DOT_R} style={{ fill: on ? INK : EMPTY_DOT, stroke: on ? "var(--surface)" : "none" }} strokeWidth={2} />;
                  })}
                </g>
              );
            })}
          </svg>
        </div>
      )}

      {tipInt && tip && (
        <div className="tooltip" style={{ left: tip.x + 14, top: tip.y + 14 }} role="tooltip">
          <div>
            <strong>{tipInt.size.toLocaleString()}</strong> {tipInt.size === 1 ? elementOne : countLabel}
          </div>
          <div className="tt-title">
            in {how}: {setNames(tipInt.sets).join(", ")}
          </div>
          <ul className="upset__tip-list">
            {tipInt.elements.slice(0, 8).map((e) => (
              <li key={e.join("\u0000")}>{e.map((v, k) => shown(count.dims[k], v)).join(", ")}</li>
            ))}
          </ul>
          {tipInt.size > 8 && <div className="muted">and {tipInt.size - 8} more</div>}
        </div>
      )}

      {selectedInt && (
        <div className="upset__detail card">
          <div className="card-head">
            <h3 className="margin-bottom--none">
              {plural(selectedInt.size, elementOne, countLabel)} in {how}{" "}
              {selectedInt.sets.length <= 2 ? setNames(selectedInt.sets).join(" and ") : `these ${selectedInt.sets.length} ${DIM_LABEL[sets].many.toLowerCase()}`}
            </h3>
            <button className="button button--sm button--secondary" onClick={() => setSelected(null)}>
              Close
            </button>
          </div>
          {selectedInt.sets.length > 2 && (
            <p className="upset__chips">
              {selectedInt.sets.map((x) => (
                <span key={x} className="badge badge--secondary">
                  {shown(sets, x)}
                </span>
              ))}
            </p>
          )}
          {sets === "dataset" && (
            <p>
              {selectedInt.sets.map((d) => (
                <button key={d} className="button button--sm button--outline button--primary margin-right--sm" onClick={() => onOpenDataset(d)}>
                  {d} leaderboard
                </button>
              ))}
            </p>
          )}
          <ul className="upset__elements">
            {selectedInt.elements.map((e) => (
              <li key={e.join("\u0000")}>
                {e.map((v, k) => (
                  <span key={k}>
                    {k > 0 && <span className="muted">, </span>}
                    {count.dims[k] === "dataset" ? (
                      <button className="link-button" onClick={() => onOpenDataset(v)} title={`Open the ${v} leaderboard`}>
                        {v}
                      </button>
                    ) : (
                      shown(count.dims[k], v)
                    )}
                  </span>
                ))}
              </li>
            ))}
          </ul>
        </div>
      )}

      <details className="upset__table">
        <summary>How to read this chart</summary>
        <p className="upset__howto">
          Each row is a set, such as a model. Each column is a combination of sets, marked by the dots below it; its bar
          counts the {countLabel} with results in {how} those sets. The bars on the left give each set&rsquo;s total.
          Select a column to list its {countLabel}.
        </p>
      </details>
      <details className="upset__table">
        <summary>Show as a table</summary>
        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <th>{DIM_LABEL[sets].many} ({how})</th>
                <th>Sets</th>
                <th>{count.label}</th>
              </tr>
            </thead>
            <tbody>
              {result.intersections.map((x) => (
                <tr key={keyOf(x)}>
                  <td>{setNames(x.sets).join(", ")}</td>
                  <td>{x.sets.length}</td>
                  <td>{x.size}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </div>
  );
}
