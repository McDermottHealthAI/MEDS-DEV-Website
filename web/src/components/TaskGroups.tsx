import { useState } from "react";
import { categoryLabel, formatCount, groupByCategory } from "../data/overview";
import { taskLabel } from "../data/tasks";

export { taskLabel };

/**
 * A list of tasks that stays small: up to `inline` tasks are shown as chips; more are folded into
 * one chip per category (with its count) that opens that category's tasks below.
 */
export function TaskGroups({
  tasks,
  onOpenTask,
  inline = 8,
}: {
  tasks: string[];
  onOpenTask: (task: string) => void;
  inline?: number;
}) {
  const [open, setOpen] = useState<Set<string>>(new Set());
  const chip = (t: string) => (
    <button key={t} className="chip chip--link" title={t} onClick={() => onOpenTask(t)}>
      {taskLabel(t)}
    </button>
  );
  if (tasks.length <= inline) return <span className="chips">{tasks.map(chip)}</span>;

  const groups = groupByCategory(tasks);
  const toggle = (c: string) =>
    setOpen((s) => {
      const n = new Set(s);
      if (n.has(c)) n.delete(c);
      else n.add(c);
      return n;
    });
  const allOpen = groups.every((g) => open.has(g.category));
  return (
    <div className="task-groups">
      <div className="chips task-groups__summary">
        {groups.map((g) => (
          <button
            key={g.category}
            className={`chip chip--toggle${open.has(g.category) ? " chip--on" : ""}`}
            aria-expanded={open.has(g.category)}
            onClick={() => toggle(g.category)}
          >
            {categoryLabel(g.category)} <span className="chip__count">{formatCount(g.items.length)}</span>
          </button>
        ))}
        <button className="link-button task-groups__all" onClick={() => setOpen(allOpen ? new Set() : new Set(groups.map((g) => g.category)))}>
          {allOpen ? "Hide all" : "Show all"}
        </button>
      </div>
      {groups
        .filter((g) => open.has(g.category))
        .map((g) => (
          <div key={g.category} className="task-groups__open">
            <div className="task-groups__title">{categoryLabel(g.category)}</div>
            <span className="chips">{g.items.map(chip)}</span>
          </div>
        ))}
    </div>
  );
}
