import { useEffect, useState } from "react";
import { DEFAULT_TIMEOUT_MS } from "../data/sources";
import type { SourceStatus } from "../data/types";

const ICON = { idle: "○", loading: "…", ok: "✓", error: "✕", skipped: "–" } as const;

/**
 * Shown until the first load finishes: each source with its state and time, so a slow or stuck
 * request is visible (and which one it is) instead of an unexplained "Loading". Every source gives up
 * after DEFAULT_TIMEOUT_MS; a crash of the loader itself is shown with its message.
 */
export function LoadingScreen({ statuses, error, onRetry }: { statuses: SourceStatus[]; error: Error | null; onRetry: () => void }) {
  const [elapsed, setElapsed] = useState(0);
  useEffect(() => {
    const t0 = Date.now();
    const timer = setInterval(() => setElapsed(Math.round((Date.now() - t0) / 1000)), 500);
    return () => clearInterval(timer);
  }, []);

  return (
    <div className="container margin-vert--xl loading-screen" aria-live="polite">
      {error ? (
        <div className="alert alert--danger">
          <h3>Loading MEDS-DEV failed</h3>
          <p>
            <code>{error.message}</code>
          </p>
          <p className="margin-bottom--none">
            The browser console has the stack trace.{" "}
            <button className="button button--sm button--danger" onClick={onRetry}>
              Try again
            </button>
          </p>
        </div>
      ) : (
        <>
          <h2>Loading MEDS-DEV…</h2>
          <p className="muted">
            {elapsed} s. Each source gives up after {DEFAULT_TIMEOUT_MS / 1000} s; the page then opens with what did load.
          </p>
        </>
      )}
      <ul className="loading-list">
        {statuses.map((s) => (
          <li key={s.key} className={`loading-list__item loading-list__item--${s.state}`}>
            <span className="loading-list__icon" aria-hidden>
              {ICON[s.state]}
            </span>
            <span className="loading-list__label">{s.label}</span>
            <span className="muted">
              {s.state === "loading" ? `waiting ${elapsed} s` : s.ms !== undefined ? `${s.ms} ms` : s.state}
              {s.error && ` · ${s.error}`}
            </span>
            <code className="loading-list__url">{s.url}</code>
          </li>
        ))}
      </ul>
    </div>
  );
}
