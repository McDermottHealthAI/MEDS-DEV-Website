import { useEffect, useMemo, useRef, useState } from "react";
import { categoryLabel } from "../data/overview";
import { taskLabel } from "../data/tasks";

/** A checkbox that can show "some of these" (indeterminate), which only the DOM property can set. */
function GroupBox({ checked, mixed, onChange, label }: { checked: boolean; mixed: boolean; onChange: (on: boolean) => void; label: string }) {
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (ref.current) ref.current.indeterminate = mixed;
  }, [mixed]);
  return <input ref={ref} type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} aria-label={label} />;
}

/**
 * A fold-out list of tasks to rank on, grouped by category, each with its number of results; a category's box
 * picks all of its tasks. `chosen` is the picked tasks (all of `tasks` when none were picked).
 */
export function TaskPicker({
  tasks,
  counts,
  chosen,
  onChange,
  purpose = "rank on",
}: {
  /** What the chosen tasks are for, in the summary line: "rank on" (default), "compare over". */
  purpose?: string;
  tasks: string[];
  counts: Map<string, number>;
  chosen: string[];
  onChange: (chosen: string[]) => void;
}) {
  const [filter, setFilter] = useState("");
  const picked = new Set(chosen);
  const groups = useMemo(() => {
    const m = new Map<string, string[]>();
    for (const t of tasks) {
      const c = t.split("/")[0];
      m.set(c, [...(m.get(c) ?? []), t]);
    }
    return [...m];
  }, [tasks]);
  const q = filter.trim().toLowerCase();
  const shown = (t: string) => !q || t.toLowerCase().includes(q) || taskLabel(t).toLowerCase().includes(q);
  const set = (ts: string[], on: boolean) => {
    const next = new Set(picked);
    for (const t of ts) {
      if (on) next.add(t);
      else next.delete(t);
    }
    onChange(tasks.filter((t) => next.has(t)));
  };
  const all = chosen.length === tasks.length;
  return (
    <details className="lb-taskpick">
      <summary>
        Tasks:{" "}
        <strong>
          {all ? `all ${tasks.length}` : `${chosen.length} of ${tasks.length}`}
        </strong>
        <span className="muted"> · {purpose} a chosen set of tasks, across the chosen datasets</span>
      </summary>
      <div className="lb-taskpick__body">
        <div className="lb-taskpick__tools">
          <input type="search" placeholder="Filter tasks" value={filter} onChange={(e) => setFilter(e.target.value)} aria-label="Filter tasks" />
          <button className="button button--sm button--secondary" onClick={() => onChange(tasks)} disabled={all}>
            All
          </button>
          <button className="button button--sm button--secondary" onClick={() => onChange([])} disabled={chosen.length === 0}>
            None
          </button>
          {q && (
            <button className="button button--sm button--secondary" onClick={() => set(tasks.filter(shown), true)}>
              Add the matching
            </button>
          )}
        </div>
        {groups.map(([cat, ts]) => {
          const visible = ts.filter(shown);
          if (!visible.length) return null;
          const n = ts.filter((t) => picked.has(t)).length;
          return (
            <details key={cat} className="lb-taskpick__group" open={!!q || undefined}>
              <summary>
                <GroupBox checked={n === ts.length} mixed={n > 0 && n < ts.length} onChange={(on) => set(ts, on)} label={`All ${categoryLabel(cat)} tasks`} />{" "}
                <strong>{categoryLabel(cat)}</strong> <span className="muted">{n === ts.length ? ts.length : `${n} of ${ts.length}`}</span>
              </summary>
              <ul>
                {visible.map((t) => (
                  <li key={t}>
                    <label title={t}>
                      <input type="checkbox" checked={picked.has(t)} onChange={(e) => set([t], e.target.checked)} /> {taskLabel(t)}{" "}
                      <span className="muted">{counts.get(t) ?? 0}</span>
                    </label>
                  </li>
                ))}
              </ul>
            </details>
          );
        })}
      </div>
    </details>
  );
}
