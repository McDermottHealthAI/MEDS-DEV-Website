import { useState } from "react";
import { metricLabel, metricName, weightingLabel } from "../data/metrics";
import type { ResultRow } from "../data/types";
import { RowBadges, fmt } from "./Badges";
import { useModelLabel } from "./ModelPill";

/** Everything about one result: where it came from, all metrics, problems, and the raw JSON. */
export function ResultDrawer({
  row,
  repo,
  onClose,
  onOpenTask,
}: {
  row: ResultRow;
  repo: string;
  onClose: () => void;
  /** Opens the task's own page. */
  onOpenTask?: (task: string) => void;
}) {
  const [copied, setCopied] = useState(false);
  const modelLabel = useModelLabel()(row.model);
  const metrics = [...new Set(Object.values(row.metrics).flatMap((m) => Object.keys(m)))].sort();
  const weightings = Object.keys(row.metrics);
  const raw = JSON.stringify(row.raw, null, 2);

  return (
    <aside className="drawer" aria-label="Result details">
      <div className="drawer-head">
        <h2>
          Result {row.issue !== undefined ? `#${row.issue}` : row.id}
          {row.batchEntry !== undefined && `, entry ${row.batchEntry}`}
        </h2>
        <button onClick={onClose} aria-label="Close (Esc)">
          ✕
        </button>
      </div>
      <div className="drawer-badges">
        <RowBadges row={row} />
      </div>
      <dl className="kv">
        <dt>Dataset</dt>
        <dd>
          <code>{row.dataset}</code>
        </dd>
        <dt>Task</dt>
        <dd>
          {onOpenTask ? (
            <button className="link-button" title="Open the task's page" onClick={() => onOpenTask(row.task)}>
              <code>{row.task}</code>
            </button>
          ) : (
            <code>{row.task}</code>
          )}
        </dd>
        <dt>Model</dt>
        <dd>
          {/* The display name, and the key that MEDS-DEV's commands and the result's JSON use. */}
          {modelLabel !== row.model && <>{modelLabel} </>}
          <code>{row.model}</code>
        </dd>
        <dt>Version</dt>
        <dd>
          <code>{row.version}</code>
        </dd>
        <dt>Timestamp</dt>
        <dd>{row.timestamp}</dd>
        <dt>Source</dt>
        <dd>
          {row.source}
          {row.submitter && `, submitted by @${row.submitter}`}
        </dd>
        {row.issueUrl && (
          <>
            <dt>Issue</dt>
            <dd>
              <a href={row.issueUrl} target="_blank" rel="noreferrer">
                {row.issueUrl.replace("https://github.com/", "")}
              </a>
            </dd>
          </>
        )}
        <dt>Loaded from</dt>
        <dd className="break">
          {row.sourceRef.startsWith("http") ? (
            <a href={row.sourceRef.split(" ")[0]} target="_blank" rel="noreferrer">
              {row.sourceRef}
            </a>
          ) : (
            <code>{row.sourceRef}</code>
          )}
        </dd>
        {row.resultPath !== undefined && (
          <>
            <dt>Stored at</dt>
            <dd className="break">
              <a href={`https://github.com/${repo}/blob/_results/${row.resultPath}`} target="_blank" rel="noreferrer">
                {row.resultPath}
              </a>
            </dd>
          </>
        )}
      </dl>

      {row.problems.length > 0 && (
        <div className="problems">
          <h3>Problems</h3>
          <ul>
            {row.problems.map((p) => (
              <li key={p}>{p}</li>
            ))}
          </ul>
        </div>
      )}
      {row.unregistered.length > 0 && (
        <p className="note">
          MEDS-DEV's current entity registry does not list this result's {row.unregistered.join(", ")}. MEDS-DEV accepts
          such results (it only validates names for results made with its current release), so they are shown, flagged.
        </p>
      )}

      <h3>Metrics</h3>
      <table className="metrics">
        <thead>
          <tr>
            <th>Metric</th>
            {weightings.map((w) => (
              <th key={w}>{weightingLabel(w)}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {metrics.map((m) => (
            <tr key={m}>
              <td title={metricName(m)}>
                {metricLabel(m)} <code className="muted">{m}</code>
              </td>
              {weightings.map((w) => (
                <td key={w} className="num">
                  {fmt(row.metrics[w]?.[m], 4)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>

      <div className="raw-head">
        <h3>Raw JSON</h3>
        <button
          onClick={() => {
            void navigator.clipboard.writeText(raw);
            setCopied(true);
            setTimeout(() => setCopied(false), 1500);
          }}
        >
          {copied ? "Copied" : "Copy"}
        </button>
      </div>
      <pre className="raw">{raw}</pre>
    </aside>
  );
}
