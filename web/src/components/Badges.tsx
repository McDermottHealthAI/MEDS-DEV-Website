import type { ResultRow, SourceKind } from "../data/types";

/** Text badges: identity is never carried by color alone. */
export function SourceBadge({ source }: { source: SourceKind }) {
  if (source === "accepted") return null;
  const title =
    source === "pending"
      ? "Open submission issue on MEDS-DEV, not yet accepted by its workflow"
      : "Local file (web/local-results/ or dropped on the page); not submitted";
  return (
    <span className={`badge ${source}`} title={title}>
      {source}
    </span>
  );
}

export function AskMedsBadge() {
  return (
    <span className="badge askmeds" title="Submitted from Ask-MEDS (version unearth-ai-* or model meds_tab/medsboost)">
      Ask-MEDS
    </span>
  );
}

export function UnregisteredBadge({ kinds }: { kinds: string[] }) {
  if (!kinds.length) return null;
  return (
    <span className="badge unregistered" title={`Not registered in MEDS-DEV's current entities: ${kinds.join(", ")}`}>
      unregistered {kinds.join("/")}
    </span>
  );
}

export function ProblemBadge({ problems }: { problems: string[] }) {
  if (!problems.length) return null;
  return (
    <span className="badge problem" title={problems.join("\n")}>
      ⚠ {problems.length} problem{problems.length > 1 ? "s" : ""}
    </span>
  );
}

export function RowBadges({ row }: { row: ResultRow }) {
  return (
    <>
      <SourceBadge source={row.source} />
      {row.askMeds && <AskMedsBadge />}
      <UnregisteredBadge kinds={row.unregistered} />
      <ProblemBadge problems={row.problems} />
    </>
  );
}

export const fmt = (v: number | null | undefined, digits = 3) =>
  v === undefined ? "–" : v === null ? "NaN" : v.toFixed(digits);
