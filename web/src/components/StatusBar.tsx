import type { SourceStatus } from "../data/types";

const ICON = { idle: "○", loading: "…", ok: "✓", error: "✕", skipped: "–" } as const;

/** One pill per data source: state, count, timing. Click for the debug panel. */
export function StatusBar({
  statuses,
  loading,
  onOpenDebug,
}: {
  statuses: SourceStatus[];
  loading: boolean;
  onOpenDebug: () => void;
}) {
  if (loading) return <div className="statusbar">Loading data…</div>;
  return (
    <div className="statusbar" aria-label="Data sources">
      {statuses.map((s) => {
        const warn = s.state === "ok" && s.warnings?.length;
        const cls = warn ? "warn" : s.state;
        const title = [s.url, s.error, ...(s.warnings ?? []), ...(s.info ?? []), s.note].filter(Boolean).join("\n");
        return (
          <button key={s.key} className={`pill ${cls}`} title={title} onClick={onOpenDebug}>
            <span aria-hidden>{warn ? "⚠" : ICON[s.state]}</span> {s.label}
            {s.count !== undefined && s.state !== "error" && <strong> {s.count}</strong>}
            {s.state === "error" && <span className="pill-detail"> failed</span>}
            {s.info?.length ? <span className="pill-detail"> cached</span> : s.ms !== undefined && <span className="pill-detail"> {s.ms} ms</span>}
          </button>
        );
      })}
    </div>
  );
}
