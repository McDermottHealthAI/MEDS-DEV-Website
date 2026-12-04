import { useState } from "react";
import { formatCount, groupByCategory } from "../data/overview";

/** `abnormal_lab/cbc/anemia/first_24h` -> `cbc → anemia (first 24h)`. */
export const taskLabel = (task: string) => {
  const parts = task.split("/").slice(1);
  if (parts.length < 2) return task.replace(/_/g, " ");
  return `${parts.slice(0, -1).join(" → ")} (${parts.at(-1)})`.replace(/_/g, " ");
};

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
    <button key={t} className="chip chip--link" title={`${t}: open the task's page`} onClick={() => onOpenTask(t)}>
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
            {g.category.replace(/_/g, " ")} <span className="chip__count">{formatCount(g.items.length)}</span>
          </button>
        ))}
        <button className="link-button task-groups__all" onClick={() => setOpen(allOpen ? new Set() : new Set(groups.map((g) => g.category)))}>
          {allOpen ? "hide all" : "show all"}
        </button>
      </div>
      {groups
        .filter((g) => open.has(g.category))
        .map((g) => (
          <div key={g.category} className="task-groups__open">
            <div className="task-groups__title">{g.category.replace(/_/g, " ")}</div>
            <span className="chips">{g.items.map(chip)}</span>
          </div>
        ))}
    </div>
  );
}
