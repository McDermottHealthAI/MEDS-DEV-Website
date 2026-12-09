import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode } from "react";
import {
  NO_SELECTION,
  connected,
  decodeSet,
  edges,
  encodeSet,
  explorerColumns,
  filterRows,
  floatTiming,
  hasSelection,
  nodeId,
  toggleSelection,
  type Column,
  type Edge,
  type ExplorerLayout,
  type Selection,
} from "../data/explorer";
import { isDemoDataset } from "../data/normalize";
import { categoryLabel } from "../data/overview";
import { taskLabel } from "../data/tasks";
import type { ResultRow } from "../data/types";
import { useQueryState, viewHref } from "../queryState";
import { useModelLabel } from "./ModelPill";
import { ResultsTable } from "./ResultsTable";

const TITLES: Record<Column, string> = { dataset: "Datasets", task: "Tasks", model: "Models" };
const NOUN: Record<Column, string> = { dataset: "dataset", task: "task", model: "model" };
/** How long folding or unfolding a column or category takes; keep in step with `explorer-unfold` in styles.css. */
const FOLD_MS = 280;
const reducedMotion = () => window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;

/** Content that unfolds when it appears and folds away (`closing`) before it is removed. */
function Unfold({ moving, closing, children }: { moving: boolean; closing: boolean; children: ReactNode }) {
  return (
    <div className={`explorer__unfold${moving ? " explorer__unfold--moving" : ""}${closing ? " explorer__unfold--closing" : ""}`}>
      <div className="explorer__unfold-inner">{children}</div>
    </div>
  );
}

/** The ↗ link to an item's own page, in a new tab. */
function NewTab({ href, label }: { href: string; label: string }) {
  return (
    <a className="explorer__newtab" href={href} target="_blank" rel="noopener" title={`Open ${label} in a new tab`} aria-label={`Open ${label} in a new tab`}>
      <svg width="12" height="12" viewBox="0 0 24 24" aria-hidden>
        <path
          fill="currentColor"
          d="M21 13v10h-21v-19h12v2h-10v15h17v-8h2zm3-12h-10.988l4.035 4-6.977 7.07 2.828 2.828 6.977-7.07 4.125 4.172v-11z"
        />
      </svg>
    </a>
  );
}

interface ItemProps {
  node: string;
  column: Column;
  name: string;
  label: ReactNode;
  title?: string;
  count: number;
  selected: boolean;
  dim: boolean;
  href?: string;
  color?: string;
  caret?: { open: boolean; onToggle: () => void };
  onClick: () => void;
  onHover: (h: { column: Column; name: string } | null) => void;
  className?: string;
}

/** One row in a column: a button that selects it, its result count and the link to its page. */
function Item({ node, column, name, label, title, count, selected, dim, href, color, caret, onClick, onHover, className = "" }: ItemProps) {
  return (
    <div
      className={`explorer__item${selected ? " explorer__item--selected" : ""}${dim ? " explorer__item--dim" : ""} ${className}`}
      data-node={node}
      style={color ? ({ "--model": color } as CSSProperties) : undefined}
      onMouseEnter={() => onHover({ column, name })}
      onMouseLeave={() => onHover(null)}
    >
      {caret && (
        <button className="explorer__caret" onClick={caret.onToggle} aria-expanded={caret.open} title={caret.open ? "Fold" : "Unfold"}>
          {caret.open ? "▾" : "▸"}
        </button>
      )}
      <button className="explorer__select" data-column={column} aria-pressed={selected} onClick={onClick} title={title ?? name} onFocus={() => onHover({ column, name })} onBlur={() => onHover(null)}>
        {color && <span className="explorer__dot" aria-hidden />}
        <span className="explorer__label">{label}</span>
        <span className="explorer__count">{count}</span>
      </button>
      {href && <NewTab href={href} label={name} />}
    </div>
  );
}

interface Point {
  x0: number;
  x1: number;
  y: number;
  /** The node's column (0 datasets, 1 tasks, 2 models), which floats as a whole. */
  col: number;
  /** Scrolled (or folded) out of sight: its lines end at the edge it went past, and are drawn faint. */
  hidden?: boolean;
}

/**
 * A horizontal S-curve from the right edge of node `a` to the left edge of node `b`, with each end moved by its
 * column's current float (`lift`, in pixels per column).
 */
const curve = (a: Point, b: Point, lift: readonly number[] = NO_LIFT) => {
  const [x0, x1] = [a.x1, b.x0];
  const [y0, y1] = [a.y + (lift[a.col] ?? 0), b.y + (lift[b.col] ?? 0)];
  const dx = (x1 - x0) / 2;
  return `M${x0},${y0} C${x0 + dx},${y0} ${x1 - dx},${y1} ${x1},${y1}`;
};
const NO_LIFT = [0, 0, 0] as const;
/** How far (px) each column drifts up and down, and the column names its period and phase come from. */
const FLOAT_PX = 4;
const FLOAT_KEYS = ["datasets", "tasks", "models"];

/** A line lighting up for a moment: `key` is the edge (`from>to`), `n` makes each run unique. */
interface Glint {
  key: string;
  n: number;
  delay: number;
}

/** Glints running along lines: a bright segment travels from one end to the other, then fades. */
function Glints({ glints, pos, color }: { glints: Glint[]; pos: Map<string, Point>; color: (key: string) => string | undefined }) {
  return (
    <>
      {glints.map((g) => {
        const [from, to] = g.key.split(">");
        const a = pos.get(from);
        const b = pos.get(to);
        if (!a || !b) return null;
        const d = curve(a, b);
        const style = { color: color(g.key), animationDelay: `${g.delay}ms` } as CSSProperties;
        return (
          <g key={g.n} className="explorer__glint" style={style}>
            <path d={d} data-a={from} data-b={to} className="explorer__glint-base" pathLength={1} style={{ animationDelay: `${g.delay}ms` }} />
            <path d={d} data-a={from} data-b={to} className="explorer__glint-spark" pathLength={1} style={{ animationDelay: `${g.delay}ms` }} />
          </g>
        );
      })}
    </>
  );
}

/** The lines between two columns, as horizontal S-curves from the right edge of one node to the left edge of the next. */
function Lines({ edges: es, pos, lit, color }: { edges: Edge[]; pos: Map<string, Point>; lit: boolean; color?: (to: string) => string | undefined }) {
  // Matching lines are drawn last, so they are on top.
  const sorted = [...es].sort((a, b) => Number(a.matching > 0) - Number(b.matching > 0));
  return (
    <>
      {sorted.map((e) => {
        const a = pos.get(e.from);
        const b = pos.get(e.to);
        if (!a || !b) return null;
        const on = lit && e.matching > 0;
        const faint = a.hidden || b.hidden;
        const w = Math.min(4, 0.8 + Math.log2(1 + (lit ? e.matching : e.results)) * 0.55);
        const stroke = color?.(e.to);
        return (
          <path
            key={`${e.from}>${e.to}`}
            d={curve(a, b)}
            data-a={e.from}
            data-b={e.to}
            className={`explorer__edge${on ? " explorer__edge--on" : lit ? " explorer__edge--off" : ""}${stroke ? " explorer__edge--model" : ""}${faint ? " explorer__edge--hidden" : ""}`}
            style={{ strokeWidth: w, ...(stroke ? { stroke } : {}) }}
          >
            <title>{`${e.from.slice(2)} — ${e.to.slice(2)}: ${e.results} result${e.results === 1 ? "" : "s"}${lit ? `, ${e.matching} selected` : ""}`}</title>
          </path>
        );
      })}
    </>
  );
}

/**
 * The explorer (`?view=explore`, not in the navbar): a large band with datasets, tasks (by category) and
 * models in three columns, lines joining those that share results. Clicking items selects them; the
 * selections of different columns combine, and the matching results are listed under the band. Every item
 * links to its own page in a new tab. Selection, unfolded categories and collapsed columns are in the URL.
 */
/** A model's results in a pop-up (the banner's explorer opens it when a model is picked). */
function ModelPopup({
  model,
  rows,
  sel,
  color,
  weighting,
  metric,
  colors,
  onSelect,
  onClose,
}: {
  model: string;
  rows: ResultRow[];
  sel: Selection;
  color?: string;
  weighting: string;
  metric: string;
  colors: Map<string, string>;
  onSelect: (row: ResultRow) => void;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const label = useModelLabel()(model);
  useEffect(() => {
    const d = ref.current;
    if (d && !d.open) d.showModal?.();
  }, []);
  const scope = [sel.dataset, sel.task && (sel.task.includes("/") ? taskLabel(sel.task) : `${categoryLabel(sel.task)} tasks`)].filter(Boolean);
  return (
    <dialog
      ref={ref}
      className="explorer-popup"
      aria-labelledby="explorer-popup-title"
      onClose={onClose}
      // A click on the backdrop (the dialog itself, outside its content) closes it.
      onClick={(e) => e.target === e.currentTarget && ref.current?.close()}
    >
      <div className="explorer-popup__body">
        <div className="explorer-popup__head">
          <h2 id="explorer-popup-title" title={label === model ? undefined : model}>
            <span className="explorer__dot" style={{ "--model": color ?? "#8a8a8a" } as CSSProperties} aria-hidden /> {label}
          </h2>
          <button className="explorer-popup__close" onClick={() => ref.current?.close()} aria-label="Close">
            ×
          </button>
        </div>
        <p className="muted">
          {rows.length} result{rows.length === 1 ? "" : "s"}
          {scope.length ? ` on ${scope.join(", ")}` : ""} ·{" "}
          <a href={viewHref({ view: "model", model })} target="_blank" rel="noopener">
            Model page ↗
          </a>
        </p>
        <ResultsTable
          rows={rows}
          weighting={weighting}
          metric={metric}
          colors={colors}
          showDataset
          onSelect={(r) => {
            ref.current?.close();
            onSelect(r);
          }}
        />
      </div>
    </dialog>
  );
}

export function Explorer({
  rows,
  weighting,
  metric,
  colors,
  onSelect,
  variant = "page",
  hero,
  animate = false,
  controls,
}: {
  rows: ResultRow[];
  weighting: string;
  metric: string;
  colors: Map<string, string>;
  onSelect: (row: ResultRow) => void;
  /** `page`: the `?view=explore` page. `hero`: the home page's banner: `hero.title`, the columns, then `hero.intro`. */
  variant?: "page" | "hero";
  hero?: { background?: ReactNode; title?: ReactNode; intro: ReactNode };
  /** Let lines light up now and then while the pointer is elsewhere, and the nodes float (off for reduced motion). */
  animate?: boolean;
  /** Extra controls beside the page's title (the page variant only), e.g. the minimum model coverage. */
  controls?: ReactNode;
}) {
  const [ds, setDs] = useQueryState("x_ds", "");
  const [task, setTask] = useQueryState("x_task", "");
  const [model, setModel] = useQueryState("x_model", "");
  const modelLabel = useModelLabel();
  const [openParam, setOpenParam] = useQueryState("x_open", "");
  const [foldParam, setFoldParam] = useQueryState("x_fold", "");
  const sel: Selection = useMemo(() => ({ dataset: ds, task, model }), [ds, task, model]);
  const setSel = useCallback(
    (s: Selection) => {
      setDs(s.dataset);
      setTask(s.task);
      setModel(s.model);
    },
    [setDs, setTask, setModel],
  );
  const layout: ExplorerLayout = useMemo(
    () => ({ collapsed: decodeSet(foldParam) as Set<Column>, openCategories: decodeSet(openParam) }),
    [foldParam, openParam],
  );
  const [hover, setHover] = useState<{ column: Column; name: string } | null>(null);

  const cols = useMemo(() => explorerColumns(rows), [rows]);
  const reach = useMemo(() => connected(rows, sel), [rows, sel]);
  const shown = useMemo(() => filterRows(rows, sel), [rows, sel]);
  // Hovering (or focusing) an item previews what selecting it would add.
  const preview = useMemo(() => (hover && sel[hover.column] !== hover.name ? { ...sel, [hover.column]: hover.name } : sel), [hover, sel]);
  const lines = useMemo(() => edges(rows, preview, layout), [rows, preview, layout]);
  const lit = hasSelection(preview);
  const any = hasSelection(sel);

  // Folding animates: content that closes folds away first and only then leaves the layout; content that opens
  // unfolds as it appears. `moving` holds what is animating: `c:<column>` or `g:<category>`.
  const [moving, setMoving] = useState<Map<string, "open" | "close">>(new Map());
  const fold = (key: string, closing: boolean, commit: () => void) => {
    if (reducedMotion()) return commit();
    const set = (on: boolean) =>
      setMoving((m) => {
        const next = new Map(m);
        if (on) next.set(key, closing ? "close" : "open");
        else next.delete(key);
        return next;
      });
    set(true);
    if (!closing) commit();
    window.setTimeout(() => {
      if (closing) commit();
      set(false);
    }, FOLD_MS);
  };
  // Each commit rereads its set from the URL, so two folds that overlap in time both land.
  const flip = (param: string, set: (v: string) => void, item: string, add: boolean) => {
    const now = decodeSet(new URLSearchParams(window.location.search).get(param) ?? "");
    if (add) now.add(item);
    else now.delete(item);
    set(encodeSet(now));
  };
  const toggleColumn = (c: Column) => {
    const closing = !layout.collapsed.has(c);
    fold(`c:${c}`, closing, () => flip("x_fold", setFoldParam, c, closing));
  };
  const toggleCategory = (cat: string) => {
    const closing = layout.openCategories.has(cat);
    fold(`g:${cat}`, closing, () => flip("x_open", setOpenParam, cat, !closing));
  };
  const allOpen = cols.groups.every((g) => layout.openCategories.has(g.category));
  const pick = (column: Column, name: string) => setSel(toggleSelection(rows, sel, column, name));
  // In the banner, picking a model also opens its results in a pop-up.
  const [popup, setPopup] = useState("");
  const pickModel = (name: string) => {
    const next = toggleSelection(rows, sel, "model", name);
    setSel(next);
    if (variant === "hero" && next.model === name) setPopup(name);
  };

  // Line ends: each node's left and right edge and vertical middle, relative to the grid; measured after
  // every render that can move them, and when the grid resizes.
  const grid = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<Map<string, Point>>(new Map());
  const [size, setSize] = useState({ w: 0, h: 0 });
  // How far each column has floated just now (px); positions are kept at rest, and lines add this when drawn.
  const lift = useRef<number[]>([0, 0, 0]);
  const measure = useCallback(() => {
    const g = grid.current;
    if (!g) return;
    const box = g.getBoundingClientRect();
    const columns = [...g.querySelectorAll(":scope > .explorer__col")];
    const next = new Map<string, Point>();
    g.querySelectorAll<HTMLElement>("[data-node]").forEach((el) => {
      const r = el.getBoundingClientRect();
      const col = Math.max(0, columns.indexOf(el.closest(".explorer__col")!));
      let y = r.top + r.height / 2;
      const mid = y;
      // While a group folds or unfolds, lines to its hidden part end at its moving edge.
      const clip = el.closest(".explorer__unfold--moving")?.getBoundingClientRect();
      if (clip) y = Math.max(clip.top, Math.min(y, clip.bottom));
      // In a column that scrolls, lines to nodes scrolled out of sight end at its top or bottom edge.
      const view = el.closest(".explorer__scroll")?.getBoundingClientRect();
      if (view) y = Math.max(view.top, Math.min(y, view.bottom));
      const hidden = Math.abs(y - mid) > r.height / 2;
      next.set(el.dataset.node!, { x0: r.left - box.left, x1: r.right - box.left, y: y - box.top - lift.current[col], col, hidden });
    });
    setPos(next);
    setSize({ w: box.width, h: box.height });
  }, []);
  useLayoutEffect(measure, [measure, cols, layout, reach, moving]);
  // Lines follow the nodes frame by frame while anything folds or unfolds.
  useEffect(() => {
    if (!moving.size) return;
    let frame = requestAnimationFrame(function tick() {
      measure();
      frame = requestAnimationFrame(tick);
    });
    return () => cancelAnimationFrame(frame);
  }, [moving, measure]);
  useLayoutEffect(() => {
    const g = grid.current;
    if (!g) return;
    const ro = new ResizeObserver(measure);
    ro.observe(g);
    // A column scrolling moves its nodes; scroll events do not bubble, so listen while capturing.
    let frame = 0;
    const onScroll = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(measure);
    };
    g.addEventListener("scroll", onScroll, true);
    // Web fonts change label widths once they load.
    void document.fonts?.ready.then(measure);
    return () => {
      ro.disconnect();
      g.removeEventListener("scroll", onScroll, true);
      cancelAnimationFrame(frame);
    };
  }, [measure]);

  // Now and then, while the pointer is not over the explorer, a dataset -> task -> model path lights up.
  const [inside, setInside] = useState(false);
  const [glints, setGlints] = useState<Glint[]>([]);
  const linesRef = useRef(lines);
  linesRef.current = lines;
  useEffect(() => {
    const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
    if (!animate || inside || reduced) return;
    let n = 0;
    const timers: number[] = [];
    const fire = () => {
      if (document.hidden) return;
      const { left, right } = linesRef.current;
      if (!left.length) return;
      const first = left[Math.floor(Math.random() * left.length)];
      const next = right.filter((e) => e.from === first.to);
      const second = next[Math.floor(Math.random() * next.length)];
      const run = [{ key: `${first.from}>${first.to}`, n: ++n, delay: 0 }];
      if (second) run.push({ key: `${second.from}>${second.to}`, n: ++n, delay: 650 });
      setGlints((g) => [...g.slice(-6), ...run]);
      const ids = new Set(run.map((r) => r.n));
      timers.push(window.setTimeout(() => setGlints((g) => g.filter((x) => !ids.has(x.n))), 2600));
    };
    const id = window.setInterval(fire, 1800);
    timers.push(window.setTimeout(fire, 600));
    return () => {
      window.clearInterval(id);
      timers.forEach((t) => window.clearTimeout(t));
      setGlints([]);
    };
  }, [animate, inside]);
  // In the banner the three columns float, each on its own slow period, and every line is redrawn each frame so
  // its ends stay on their nodes. The float holds still while the pointer is over the explorer.
  const posRef = useRef(pos);
  posRef.current = pos;
  const applyLift = useCallback(() => {
    const g = grid.current;
    if (!g) return;
    g.querySelectorAll<HTMLElement>(":scope > .explorer__col").forEach((c, i) => {
      c.style.transform = lift.current[i] ? `translateY(${lift.current[i].toFixed(2)}px)` : "";
    });
    g.querySelectorAll<SVGPathElement>("path[data-a]").forEach((path) => {
      const a = posRef.current.get(path.dataset.a!);
      const b = posRef.current.get(path.dataset.b!);
      if (a && b) path.setAttribute("d", curve(a, b, lift.current));
    });
  }, []);
  // React draws lines at rest; put them back on their floating nodes before the frame is painted.
  useLayoutEffect(applyLift);
  const floating = variant === "hero" && animate;
  const paused = useRef(false);
  paused.current = inside;
  useEffect(() => {
    if (!floating || reducedMotion()) return;
    const timing = FLOAT_KEYS.map(floatTiming);
    let clock = 0;
    let last = performance.now();
    let frame = requestAnimationFrame(function tick(now) {
      if (!paused.current) clock += (now - last) / 1000;
      last = now;
      lift.current = timing.map(({ duration, delay }) => FLOAT_PX * Math.sin((2 * Math.PI * (clock - delay)) / duration));
      applyLift();
      frame = requestAnimationFrame(tick);
    });
    return () => {
      cancelAnimationFrame(frame);
      lift.current = [0, 0, 0];
      applyLift();
    };
  }, [floating, applyLift]);
  const glintColor = (key: string) => {
    const to = key.split(">")[1];
    return to.startsWith("m:") && to !== "m:*" ? colors.get(to.slice(2)) : undefined;
  };

  // Arrow keys move between items: up and down within a column, left and right to the nearest item of the next column.
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const t = e.target as HTMLElement;
    if (!t.classList.contains("explorer__select") || !["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(e.key)) return;
    const order: Column[] = ["dataset", "task", "model"];
    const col = t.dataset.column as Column;
    const inCol = (c: Column) => [...grid.current!.querySelectorAll<HTMLElement>(`.explorer__select[data-column="${c}"]`)];
    let target: HTMLElement | undefined;
    if (e.key === "ArrowUp" || e.key === "ArrowDown") {
      const xs = inCol(col);
      target = xs[xs.indexOf(t) + (e.key === "ArrowDown" ? 1 : -1)];
    } else {
      const next = order[order.indexOf(col) + (e.key === "ArrowRight" ? 1 : -1)];
      if (next) {
        const y = t.getBoundingClientRect().top;
        target = inCol(next).sort((a, b) => Math.abs(a.getBoundingClientRect().top - y) - Math.abs(b.getBoundingClientRect().top - y))[0];
      }
    }
    if (target) {
      e.preventDefault();
      target.focus();
    }
  };

  const dim = (m: Map<string, number>, name: string) => any && !m.has(name);
  const count = (m: Map<string, number>, name: string, total: number) => (any ? (m.get(name) ?? 0) : total);

  const head = (c: Column, n: number, extra?: ReactNode) => (
    <div className="explorer__head">
      <button className="explorer__fold" onClick={() => toggleColumn(c)} aria-expanded={!layout.collapsed.has(c)}>
        <span aria-hidden>{layout.collapsed.has(c) ? "▸" : "▾"}</span> {TITLES[c]} <span className="muted">{n}</span>
      </button>
      {extra}
    </div>
  );
  /** A collapsed column: one node standing for all of its items. */
  const folded = (c: Column, n: number) => (
    <div className="explorer__item explorer__item--all" data-node={nodeId(c, "", layout)}>
      <button className="explorer__select" data-column={c} onClick={() => toggleColumn(c)} title="Unfold">
        <span className="explorer__label">
          {sel[c] ? (c === "task" ? (sel.task.includes("/") ? taskLabel(sel.task) : categoryLabel(sel.task)) : c === "model" ? modelLabel(sel.model) : sel[c]) : `All ${n} ${NOUN[c]}s`}
        </span>
      </button>
    </div>
  );

  /** A column's items, or while it is folded the one node that stands for them; either side animates in. */
  const body = (c: Column, n: number, items: ReactNode) => {
    const m = moving.get(`c:${c}`);
    return layout.collapsed.has(c) ? (
      <div className={m ? "explorer__appear" : undefined}>{folded(c, n)}</div>
    ) : (
      <Unfold moving={!!m} closing={m === "close"}>
        {items}
      </Unfold>
    );
  };
  /** In the banner, each column's list scrolls within a fixed height instead of growing the banner. */
  const scroller = (content: ReactNode) => (variant === "hero" ? <div className="explorer__scroll">{content}</div> : content);
  const band = (
    <div className="explorer__grid" ref={grid} onKeyDown={onKeyDown}>
      <svg className="explorer__lines" width={size.w} height={size.h} aria-hidden>
        <Lines edges={lines.left} pos={pos} lit={lit} />
        <Lines edges={lines.right} pos={pos} lit={lit} color={(to) => (to === "m:*" ? undefined : colors.get(to.slice(2)))} />
          <Glints glints={glints} pos={pos} color={glintColor} />
      </svg>

      <div className="explorer__col" role="group" aria-label="Datasets">
        {head("dataset", cols.datasets.length)}
        {scroller(body(
          "dataset",
          cols.datasets.length,
          cols.datasets.map((d) => (
            <Item
              key={d.name}
              node={nodeId("dataset", d.name, layout)}
              column="dataset"
              name={d.name}
              label={
                <>
                  {d.name}
                  {isDemoDataset(d.name) && <span className="badge badge--demo">demo</span>}
                </>
              }
              count={count(reach.dataset, d.name, d.results)}
              selected={sel.dataset === d.name}
              dim={dim(reach.dataset, d.name)}
              href={viewHref({ view: "dataset", dataset: d.name })}
              onClick={() => pick("dataset", d.name)}
              onHover={setHover}
            />
          )),
        ))}
      </div>

      <div className="explorer__col explorer__col--tasks" role="group" aria-label="Tasks">
        {head(
          "task",
          cols.groups.reduce((n, g) => n + g.tasks.length, 0),
          !layout.collapsed.has("task") && (
            <button
              className="explorer__fold explorer__fold--all"
              onClick={() => cols.groups.forEach((g) => layout.openCategories.has(g.category) === allOpen && toggleCategory(g.category))}
            >
              {allOpen ? "Fold all" : "Unfold all"}
            </button>
          ),
        )}
        {scroller(body(
          "task",
          cols.groups.reduce((n, g) => n + g.tasks.length, 0),
          cols.groups.map((g) => {
            const open = layout.openCategories.has(g.category);
            const m = moving.get(`g:${g.category}`);
            return (
              <div key={g.category} className={`explorer__group${open ? " explorer__group--open" : ""}`}>
                <Item
                  node={open ? `g:${g.category}` : nodeId("task", `${g.category}/`, layout)}
                  column="task"
                  name={g.category}
                  label={
                    <>
                      {categoryLabel(g.category)} <span className="muted">· {g.tasks.length}</span>
                    </>
                  }
                  title={`Select every ${categoryLabel(g.category).toLowerCase()} task`}
                  count={count(reach.category, g.category, g.results)}
                  selected={sel.task === g.category}
                  dim={dim(reach.category, g.category)}
                  caret={{ open, onToggle: () => toggleCategory(g.category) }}
                  onClick={() => pick("task", g.category)}
                  onHover={setHover}
                  className="explorer__item--category"
                />
                {open && (
                  <Unfold moving={!!m} closing={m === "close"}>
                    {g.tasks.map((t) => (
                      <Item
                        key={t.name}
                        node={nodeId("task", t.name, layout)}
                        column="task"
                        name={t.name}
                        label={taskLabel(t.name)}
                        title={t.name}
                        count={count(reach.task, t.name, t.results)}
                        selected={sel.task === t.name}
                        dim={dim(reach.task, t.name)}
                        href={viewHref({ view: "task", task: t.name })}
                        onClick={() => pick("task", t.name)}
                        onHover={setHover}
                        className="explorer__item--task"
                      />
                    ))}
                  </Unfold>
                )}
              </div>
            );
          }),
        ))}
      </div>

      <div className="explorer__col" role="group" aria-label="Models">
        {head("model", cols.models.length)}
        {scroller(body(
          "model",
          cols.models.length,
          cols.models.map((m) => (
            <Item
              key={m.name}
              node={nodeId("model", m.name, layout)}
              column="model"
              name={m.name}
              label={modelLabel(m.name)}
              color={colors.get(m.name) ?? "#8a8a8a"}
              count={count(reach.model, m.name, m.results)}
              selected={sel.model === m.name}
              dim={dim(reach.model, m.name)}
              href={viewHref({ view: "model", model: m.name })}
              onClick={() => pickModel(m.name)}
              onHover={setHover}
            />
          )),
        ))}
      </div>
    </div>
  );

  const results = (
    <>
      {any ? (
        <>
          <div className="explorer__chips" aria-label="Selection">
            <strong>
              {shown.length} result{shown.length === 1 ? "" : "s"}
            </strong>{" "}
            for
            {(["dataset", "task", "model"] as Column[])
              .filter((c) => sel[c])
              .map((c) => (
                <button key={c} className="explorer__chip" onClick={() => setSel({ ...sel, [c]: "" })} title={`Clear the ${NOUN[c]}`}>
                  <span className="muted">{NOUN[c]}</span> {c === "task" && !sel.task.includes("/") ? `${categoryLabel(sel.task)} (all)` : c === "model" ? modelLabel(sel.model) : sel[c]} <span aria-hidden>×</span>
                </button>
              ))}
            <button className="button button--sm button--secondary" onClick={() => setSel(NO_SELECTION)}>
              Clear
            </button>
          </div>
          <ResultsTable rows={shown} weighting={weighting} metric={metric} colors={colors} showDataset onSelect={onSelect} />
        </>
      ) : (
        <p className="muted explorer__hint">
          {rows.length} results. Select a dataset, task (or a whole category) or model above to list its results here.
        </p>
      )}
    </>
  );

  if (variant === "hero")
    return (
      <>
        <header className="hero hero--primary hero-banner hero-banner--explorer">
          {hero?.background}
          <div className="container">
            {hero?.title}
            <div className="explorer-float">
              <section
                className="explorer explorer--hero"
                aria-label="Explore datasets, tasks and models"
                onMouseEnter={() => setInside(true)}
                onMouseLeave={() => setInside(false)}
                onFocus={() => setInside(true)}
                onBlur={() => setInside(false)}
              >
                <div className="explorer__top explorer__top--hero">
                  <a className="explorer__full" href={viewHref({ view: "explore" })}>
                    Full page
                  </a>
                </div>
                {band}
              </section>
            </div>
            {hero?.intro}
          </div>
        </header>
        {any && <div className="container margin-vert--lg explorer__results">{results}</div>}
        {popup && (
          <ModelPopup
            model={popup}
            rows={filterRows(rows, { ...sel, model: popup })}
            sel={sel}
            color={colors.get(popup)}
            weighting={weighting}
            metric={metric}
            colors={colors}
            onSelect={onSelect}
            onClose={() => setPopup("")}
          />
        )}
      </>
    );

  return (
    <main className="explorer-page">
      <section className="explorer" aria-label="Explore datasets, tasks and models">
        <div className="container">
          <div className="explorer__top">
            <div>
              <h1>Explore results</h1>
              <p className="muted">
                Lines join datasets, tasks and models that share results. Click to select (selections in different columns combine);
                <span aria-hidden> ↗</span> opens an item's page in a new tab. Arrow keys move between items.
              </p>
            </div>
            <div className="explorer__controls">
              {controls}
              <span className="explorer__badge badge">Prototype</span>
            </div>
          </div>
          {band}
        </div>
      </section>

      <div className="container margin-vert--lg explorer__results">{results}</div>
    </main>
  );
}
