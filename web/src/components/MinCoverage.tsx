import { MIN_COVERAGE_OPTIONS, parseMinCoverage } from "../data/coverage";
import { useQueryState } from "../queryState";
import { useModelLabel } from "./ModelPill";

/**
 * The minimum model coverage, in percent, from the URL (`mincov`; default 5). Each call keeps its own
 * copy, so the component that filters with it must own it and hand it to `MinCoverageField`.
 */
export function useMinCoverage(): [number, (percent: number) => void] {
  const [param, setParam] = useQueryState("mincov", "");
  return [parseMinCoverage(param), (p) => setParam(String(p))];
}

/**
 * The "Min. coverage" picker: hides models with results on fewer than this share of the (dataset, task)
 * pairs in view, and says which ones are hidden.
 */
export function MinCoverageField({
  value: minCov,
  onChange: setMinCov,
  hidden,
  totalPairs,
}: {
  /** The threshold in percent; owned by the page that filters with it (see `useMinCoverage`). */
  value: number;
  onChange: (percent: number) => void;
  hidden: string[];
  totalPairs: number;
}) {
  const label = useModelLabel();
  const options = [...new Set([...MIN_COVERAGE_OPTIONS, minCov])].sort((a, b) => a - b);
  const need = Math.ceil((minCov / 100) * totalPairs - 1e-9);
  return (
    <label
      className="field field--narrow"
      title={`Show only models with a result (a value for this metric, not a failed run) on at least this share of the ${totalPairs} (dataset, task) pairs in view${
        minCov > 0 ? ` (here, ${need} pair${need === 1 ? "" : "s"})` : ""
      }${hidden.length ? `. Hidden: ${hidden.map(label).join(", ")}` : ""}`}
    >
      <span className="field__label">
        Min. coverage{hidden.length > 0 && <span className="muted"> ({hidden.length} hidden)</span>}
      </span>
      <select value={minCov} onChange={(e) => setMinCov(Number(e.target.value))}>
        {options.map((p) => (
          <option key={p} value={p}>
            {p === 0 ? "All models" : `≥ ${p}% of pairs`}
          </option>
        ))}
      </select>
    </label>
  );
}
