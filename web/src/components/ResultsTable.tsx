import { useMemo, useState } from "react";
import { metricLabel } from "../data/metrics";
import { metricValue } from "../data/leaderboard";
import type { ResultRow } from "../data/types";
import { RowBadges, fmt } from "./Badges";
import { ModelPill, useModelLabel } from "./ModelPill";

type Col = "issue" | "dataset" | "task" | "model" | "value" | "version" | "timestamp";

/** Every result behind the heatmap, one per line; with `showDataset`, a Dataset column (several datasets). */
export function ResultsTable({
  rows,
  weighting,
  metric,
  colors,
  showDataset = false,
  onSelect,
}: {
  rows: ResultRow[];
  weighting: string;
  metric: string;
  colors: Map<string, string>;
  showDataset?: boolean;
  onSelect: (row: ResultRow) => void;
}) {
  const [sort, setSort] = useState<{ col: Col; desc: boolean }>({ col: "timestamp", desc: true });
  const [q, setQ] = useState("");
  const modelLabel = useModelLabel();

  const shown = useMemo(() => {
    const needle = q.toLowerCase();
    const key = (r: ResultRow): string | number => {
      if (sort.col === "value") return metricValue(r, weighting, metric) ?? -Infinity;
      if (sort.col === "issue") return r.issue ?? -1;
      if (sort.col === "timestamp") return Date.parse(r.timestamp) || 0;
      return r[sort.col];
    };
    return rows
      .filter((r) => !needle || JSON.stringify([...(showDataset ? [r.dataset] : []), r.task, r.model, modelLabel(r.model), r.version, r.source, r.issue, r.askMeds ? "ask-meds" : ""]).toLowerCase().includes(needle))
      .sort((a, b) => {
        const [x, y] = [key(a), key(b)];
        const c = typeof x === "number" && typeof y === "number" ? x - y : String(x).localeCompare(String(y));
        return sort.desc ? -c : c;
      });
  }, [rows, q, sort, weighting, metric, showDataset, modelLabel]);

  const H = ({ col, children }: { col: Col; children: React.ReactNode }) => (
    <th aria-sort={sort.col === col ? (sort.desc ? "descending" : "ascending") : "none"}>
      <button className="th-btn" onClick={() => setSort({ col, desc: sort.col === col ? !sort.desc : !["dataset", "task", "model"].includes(col) })}>
        {children} {sort.col === col ? (sort.desc ? "▼" : "▲") : ""}
      </button>
    </th>
  );

  return (
    <section className="card">
      <div className="card-head">
        <h2>
          All results <span className="muted">{shown.length} of {rows.length}</span>
        </h2>
        <input className="search" placeholder={`Filter: ${showDataset ? "dataset, " : ""}task, model, version, ask-meds, pending…`} value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      <div className="table-scroll">
        <table className="results">
          <thead>
            <tr>
              <H col="issue">Issue</H>
              {showDataset && <H col="dataset">Dataset</H>}
              <H col="task">Task</H>
              <H col="model">Model</H>
              <H col="value">{metricLabel(metric)}</H>
              <H col="version">Version</H>
              <H col="timestamp">Timestamp</H>
              <th>Flags</th>
            </tr>
          </thead>
          <tbody>
            {shown.map((r) => (
              <tr key={r.id} onClick={() => onSelect(r)} className="clickable">
                <td>{r.issue === undefined ? <span className="muted">{r.source}</span> : `#${r.issue}`}</td>
                {showDataset && <td>{r.dataset}</td>}
                <td>
                  <code>{r.task}</code>
                </td>
                <td>
                  <ModelPill name={r.model} color={colors.get(r.model)} />
                </td>
                <td className="num">{fmt(metricValue(r, weighting, metric), 4)}</td>
                <td>
                  <code className="muted">{r.version}</code>
                </td>
                <td className="muted">{r.timestamp.slice(0, 16).replace("T", " ")}</td>
                <td>
                  <RowBadges row={r} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
