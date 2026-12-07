import { useCallback, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode } from "react";
import {
  NO_SELECTION,
  connected,
  decodeSet,
  edges,
  encodeSet,
  explorerColumns,
  filterRows,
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
import { ResultsTable } from "./ResultsTable";

const TITLES: Record<Column, string> = { dataset: "Datasets", task: "Tasks", model: "Models" };
const NOUN: Record<Column, string> = { dataset: "dataset", task: "task", model: "model" };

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
        const [x0, x1] = [a.x1, b.x0];
        const dx = (x1 - x0) / 2;
        const on = lit && e.matching > 0;
        const w = Math.min(4, 0.8 + Math.log2(1 + (lit ? e.matching : e.results)) * 0.55);
        const stroke = color?.(e.to);
        return (
          <path
            key={`${e.from}>${e.to}`}
            d={`M${x0},${a.y} C${x0 + dx},${a.y} ${x1 - dx},${b.y} ${x1},${b.y}`}
            className={`explorer__edge${on ? " explorer__edge--on" : lit ? " explorer__edge--off" : ""}${stroke ? " explorer__edge--model" : ""}`}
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
export function Explorer({
  rows,
  weighting,
  metric,
  colors,
  onSelect,
}: {
  rows: ResultRow[];
  weighting: string;
  metric: string;
  colors: Map<string, string>;
  onSelect: (row: ResultRow) => void;
}) {
  const [ds, setDs] = useQueryState("x_ds", "");
  const [task, setTask] = useQueryState("x_task", "");
  const [model, setModel] = useQueryState("x_model", "");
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

  const toggleColumn = (c: Column) => {
    const next = new Set(layout.collapsed);
    if (next.has(c)) next.delete(c);
    else next.add(c);
    setFoldParam(encodeSet(next));
  };
  const toggleCategory = (cat: string) => {
    const next = new Set(layout.openCategories);
    if (next.has(cat)) next.delete(cat);
    else next.add(cat);
    setOpenParam(encodeSet(next));
  };
  const allOpen = cols.groups.every((g) => layout.openCategories.has(g.category));
  const pick = (column: Column, name: string) => setSel(toggleSelection(rows, sel, column, name));

  // Line ends: each node's left and right edge and vertical middle, relative to the grid; measured after
  // every render that can move them, and when the grid resizes.
  const grid = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<Map<string, Point>>(new Map());
  const [size, setSize] = useState({ w: 0, h: 0 });
  const measure = useCallback(() => {
    const g = grid.current;
    if (!g) return;
    const box = g.getBoundingClientRect();
    const next = new Map<string, Point>();
    g.querySelectorAll<HTMLElement>("[data-node]").forEach((el) => {
      const r = el.getBoundingClientRect();
      next.set(el.dataset.node!, { x0: r.left - box.left, x1: r.right - box.left, y: r.top - box.top + r.height / 2 });
    });
    setPos(next);
    setSize({ w: box.width, h: box.height });
  }, []);
  useLayoutEffect(measure, [measure, cols, layout, reach]);
  useLayoutEffect(() => {
    const g = grid.current;
    if (!g) return;
    const ro = new ResizeObserver(measure);
    ro.observe(g);
    // Web fonts change label widths once they load.
    void document.fonts?.ready.then(measure);
    return () => ro.disconnect();
  }, [measure]);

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
          {sel[c] ? (c === "task" ? (sel.task.includes("/") ? taskLabel(sel.task) : categoryLabel(sel.task)) : sel[c]) : `All ${n} ${NOUN[c]}s`}
        </span>
      </button>
    </div>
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
            <span className="explorer__badge badge">Prototype</span>
          </div>
          <div className="explorer__grid" ref={grid} onKeyDown={onKeyDown}>
            <svg className="explorer__lines" width={size.w} height={size.h} aria-hidden>
              <Lines edges={lines.left} pos={pos} lit={lit} />
              <Lines edges={lines.right} pos={pos} lit={lit} color={(to) => (to === "m:*" ? undefined : colors.get(to.slice(2)))} />
            </svg>

            <div className="explorer__col" role="group" aria-label="Datasets">
              {head("dataset", cols.datasets.length)}
              {layout.collapsed.has("dataset")
                ? folded("dataset", cols.datasets.length)
                : cols.datasets.map((d) => (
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
                  ))}
            </div>

            <div className="explorer__col explorer__col--tasks" role="group" aria-label="Tasks">
              {head(
                "task",
                cols.groups.reduce((n, g) => n + g.tasks.length, 0),
                !layout.collapsed.has("task") && (
                  <button
                    className="explorer__fold explorer__fold--all"
                    onClick={() => setOpenParam(allOpen ? "" : encodeSet(new Set(cols.groups.map((g) => g.category))))}
                  >
                    {allOpen ? "Fold all" : "Unfold all"}
                  </button>
                ),
              )}
              {layout.collapsed.has("task")
                ? folded("task", cols.groups.reduce((n, g) => n + g.tasks.length, 0))
                : cols.groups.map((g) => {
                    const open = layout.openCategories.has(g.category);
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
                        {open &&
                          g.tasks.map((t) => (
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
                      </div>
                    );
                  })}
            </div>

            <div className="explorer__col" role="group" aria-label="Models">
              {head("model", cols.models.length)}
              {layout.collapsed.has("model")
                ? folded("model", cols.models.length)
                : cols.models.map((m) => (
                    <Item
                      key={m.name}
                      node={nodeId("model", m.name, layout)}
                      column="model"
                      name={m.name}
                      label={m.name}
                      color={colors.get(m.name) ?? "#8a8a8a"}
                      count={count(reach.model, m.name, m.results)}
                      selected={sel.model === m.name}
                      dim={dim(reach.model, m.name)}
                      href={viewHref({ view: "model", model: m.name })}
                      onClick={() => pick("model", m.name)}
                      onHover={setHover}
                    />
                  ))}
            </div>
          </div>
        </div>
      </section>

      <div className="container margin-vert--lg explorer__results">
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
                    <span className="muted">{NOUN[c]}</span> {c === "task" && !sel.task.includes("/") ? `${categoryLabel(sel.task)} (all)` : sel[c]} <span aria-hidden>×</span>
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
      </div>
    </main>
  );
}
