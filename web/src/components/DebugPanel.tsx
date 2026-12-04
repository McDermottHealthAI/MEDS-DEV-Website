import type { DataConfig } from "../data/config";
import type { LoadResult } from "../data/sources";
import type { ResultRow } from "../data/types";
import type { DroppedFile } from "./DropZone";

const PARAMS: [string, string][] = [
  ["?data=fixtures", "offline sample data (no network)"],
  ["?ref=<branch>", "read results/entities from another branch than _web"],
  ["?repo=<owner/name>", "read from a fork of MEDS-DEV"],
  ["?results=<url>", "load all_results.json from any URL (e.g. a local http.server)"],
  ["?issues=<url>", "load the pending-issue list from any URL"],
  ["?pending=0", "skip the GitHub API (rate limit: 60 requests/hour)"],
  ["?debug=1", "open this panel on load (or press d)"],
];

const countBy = (rows: ResultRow[], f: (r: ResultRow) => string) =>
  Object.entries(rows.reduce<Record<string, number>>((acc, r) => ({ ...acc, [f(r)]: (acc[f(r)] ?? 0) + 1 }), {})).sort(
    (a, b) => b[1] - a[1],
  );

/** What was loaded from where, what went wrong, and how to point the page at other data. */
export function DebugPanel({
  cfg,
  data,
  dropped,
  contentProblems,
  loading,
  onReload,
  onClearDropped,
  onClose,
  onSelect,
}: {
  cfg: DataConfig;
  data: LoadResult;
  dropped: DroppedFile[];
  /** Problems in src/content/benchmarks.yaml (parse errors, unknown MEDS-DEV names). */
  contentProblems: string[];
  loading: boolean;
  onReload: () => void;
  onClearDropped: () => void;
  onClose: () => void;
  onSelect: (r: ResultRow) => void;
}) {
  const withProblems = data.rows.filter((r) => r.problems.length);
  const unregistered = data.rows.filter((r) => r.unregistered.length);
  const diagnostics = {
    build: __BUILD_INFO__,
    mode: import.meta.env.MODE,
    base: import.meta.env.BASE_URL,
    page: location.href,
    config: cfg,
    loadedAt: data.loadedAt,
    statuses: data.statuses,
    rejected: data.rejected,
    counts: { bySource: countBy(data.rows, (r) => r.source), byDataset: countBy(data.rows, (r) => r.dataset) },
    problems: withProblems.map((r) => ({ id: r.id, problems: r.problems })),
    contentProblems,
  };

  return (
    <section className="card debug" aria-label="Debug panel">
      <div className="card-head">
        <h2>Debug</h2>
        <div className="header-actions">
          <button className="button button--sm button--primary" onClick={onReload} disabled={loading} title="Refetch every source, bypassing the GitHub API cache">
            {loading ? "Loading…" : "Reload data"}
          </button>
          <button className="button button--sm button--secondary" onClick={() => void navigator.clipboard.writeText(JSON.stringify(diagnostics, null, 2))}>
            Copy diagnostics
          </button>
          <button className="button button--sm button--secondary" onClick={onClose}>
            Close
          </button>
        </div>
      </div>
      <p className="muted">
        In the browser console, <code>__MEDS_DEV__</code> holds the config, every loaded row, the current matrix and{" "}
        <code>reload()</code>. Build <code>{__BUILD_INFO__.sha.slice(0, 12)}</code> ({__BUILD_INFO__.builtAt}), mode{" "}
        <code>{import.meta.env.MODE}</code>.
      </p>

      <h3>Sources</h3>
      <table className="results">
        <thead>
          <tr>
            <th>Source</th>
            <th>State</th>
            <th>Rows</th>
            <th>Time</th>
            <th>URL</th>
            <th>Details</th>
          </tr>
        </thead>
        <tbody>
          {data.statuses.map((s) => (
            <tr key={s.key}>
              <td>{s.label}</td>
              <td className={`state ${s.state}`}>{s.state}</td>
              <td className="num">{s.count ?? "–"}</td>
              <td className="num">{s.ms !== undefined ? `${s.ms} ms` : "–"}</td>
              <td className="break">
                {s.url.startsWith("http") ? (
                  <a href={s.url} target="_blank" rel="noreferrer">
                    {s.url}
                  </a>
                ) : (
                  <code>{s.url}</code>
                )}
              </td>
              <td>
                {s.error && <div className="error">{s.error}</div>}
                {s.warnings?.map((w) => (
                  <div key={w} className="warning">
                    ⚠ {w}
                  </div>
                ))}
                {s.info?.map((m) => (
                  <div key={m} className="muted">
                    {m}
                  </div>
                ))}
                {s.note && <div className="muted">{s.note}</div>}
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      <div className="debug-grid">
        <div>
          <h3>Rows by source</h3>
          <ul>
            {diagnostics.counts.bySource.map(([k, n]) => (
              <li key={k}>
                {k}: {n}
              </li>
            ))}
          </ul>
          <h3>Rows by dataset</h3>
          <ul>
            {diagnostics.counts.byDataset.map(([k, n]) => (
              <li key={k}>
                {k}: {n}
              </li>
            ))}
          </ul>
          <h3>Dropped files ({dropped.length})</h3>
          {dropped.length ? (
            <>
              <ul>
                {dropped.map((f) => (
                  <li key={f.name}>
                    <code>{f.name}</code> {f.error && <span className="error">{f.error}</span>}
                  </li>
                ))}
              </ul>
              <button onClick={onClearDropped}>Clear dropped files</button>
            </>
          ) : (
            <p className="muted">None. Drag a result JSON onto the page to preview it.</p>
          )}
        </div>

        <div>
          <h3>Not loaded ({data.rejected.length})</h3>
          {data.rejected.length ? (
            <ul>
              {data.rejected.map((r) => (
                <li key={r.source + r.ref}>
                  {r.url ? (
                    <a href={r.url} target="_blank" rel="noreferrer">
                      {r.ref}
                    </a>
                  ) : (
                    <code>{r.ref}</code>
                  )}
                  : {r.reason}
                </li>
              ))}
            </ul>
          ) : (
            <p className="muted">Nothing skipped.</p>
          )}
          <h3>Rows with problems ({withProblems.length})</h3>
          <ul>
            {withProblems.map((r) => (
              <li key={r.id}>
                <button className="link" onClick={() => onSelect(r)}>
                  {r.id}
                </button>
                : {r.problems.join("; ")}
              </li>
            ))}
          </ul>
          <h3>benchmarks.yaml problems ({contentProblems.length})</h3>
          {contentProblems.length ? (
            <ul>
              {contentProblems.map((p) => (
                <li key={p} className="warning">
                  {p}
                </li>
              ))}
            </ul>
          ) : (
            <p className="muted">None.</p>
          )}
          <h3>Unregistered names ({unregistered.length} rows)</h3>
          <ul>
            {countBy(unregistered, (r) => r.unregistered.map((k) => `${k} ${r[k]}`).join(", ")).map(([k, n]) => (
              <li key={k}>
                {k}: {n} row(s)
              </li>
            ))}
          </ul>
        </div>

        <div>
          <h3>URL parameters</h3>
          <table className="params">
            <tbody>
              {PARAMS.map(([p, d]) => (
                <tr key={p}>
                  <td>
                    <code>{p}</code>
                  </td>
                  <td>{d}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <h3>Resolved config</h3>
          <pre className="raw small">{JSON.stringify(cfg, null, 2)}</pre>
        </div>
      </div>
    </section>
  );
}
