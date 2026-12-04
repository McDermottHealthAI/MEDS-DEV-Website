import { useCallback, useEffect, useMemo, useState } from "react";
import { DebugPanel } from "./components/DebugPanel";
import { DropZone, readDropped, type DroppedFile } from "./components/DropZone";
import { PapersView } from "./components/PapersView";
import benchmarksYaml from "./content/benchmarks.yaml?raw";
import { Leaderboard } from "./components/Leaderboard";
import { ResultDrawer } from "./components/ResultDrawer";
import { ResultsTable } from "./components/ResultsTable";
import { StatusBar } from "./components/StatusBar";
import { newResultIssueUrl, resolveConfig } from "./data/config";
import { fixtureFetcher } from "./data/fixtures";
import * as leaderboard from "./data/leaderboard";
import { DEFAULT_METRIC, DEFAULT_WEIGHTING, buildMatrix, datasetsOf, metricCatalog } from "./data/leaderboard";
import * as normalize from "./data/normalize";
import { checkCuratedNames, parseCurated } from "./data/papers";
import { httpFetcher, loadAll, withApiCache, type LoadResult } from "./data/sources";
import type { ResultRow, SourceKind } from "./data/types";

const ALL_SOURCES: SourceKind[] = ["accepted", "pending", "local"];
/** Parsed once: the file is bundled at build time. */
const CURATED = parseCurated(benchmarksYaml);

/** View state lives in the query string, so a link reproduces exactly what you were looking at. */
function useQueryState(name: string, initial: string): [string, (v: string) => void] {
  const [value, setValue] = useState(() => new URLSearchParams(location.search).get(name) ?? initial);
  const set = useCallback(
    (v: string) => {
      setValue(v);
      const q = new URLSearchParams(location.search);
      if (v === initial) q.delete(name);
      else q.set(name, v);
      const s = q.toString();
      history.replaceState(null, "", `${location.pathname}${s ? `?${s}` : ""}${location.hash}`);
    },
    [name, initial],
  );
  return [value, set];
}

export function App() {
  const cfg = useMemo(() => resolveConfig(location.search, import.meta.env.BASE_URL), []);
  const [data, setData] = useState<LoadResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [dropped, setDropped] = useState<DroppedFile[]>(readDropped);
  const [debugOpen, setDebugOpen] = useState(cfg.debug);
  const [selected, setSelected] = useState<ResultRow | null>(null);

  const [view, setView] = useQueryState("view", "leaderboard");
  const [dataset, setDataset] = useQueryState("dataset", "");
  const [weighting, setWeighting] = useQueryState("weighting", DEFAULT_WEIGHTING);
  const [metric, setMetric] = useQueryState("metric", DEFAULT_METRIC);
  const [sourcesParam, setSourcesParam] = useQueryState("sources", ALL_SOURCES.join(","));
  const sources = useMemo(() => new Set(sourcesParam.split(",") as SourceKind[]), [sourcesParam]);

  const reload = useCallback(async (force = false) => {
    setLoading(true);
    const fetcher = cfg.fixtures ? fixtureFetcher(cfg, 150) : withApiCache(httpFetcher, sessionStorage, { force });
    const res = await loadAll(cfg, { fetcher, dropped, devServer: import.meta.env.DEV });
    setData(res);
    setLoading(false);
    console.info(`[meds-dev] loaded ${res.rows.length} results`, res.statuses);
  }, [cfg, dropped]);

  useEffect(() => {
    void reload();
  }, [reload]);

  // `d` toggles the debug panel (when not typing in a field).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (e.key === "d" && !e.metaKey && !e.ctrlKey && !["INPUT", "TEXTAREA", "SELECT"].includes(t.tagName))
        setDebugOpen((o) => !o);
      if (e.key === "Escape") setSelected(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const rows = useMemo(() => (data?.rows ?? []).filter((r) => sources.has(r.source)), [data, sources]);
  const datasets = useMemo(() => datasetsOf(rows), [rows]);
  const activeDataset = datasets.includes(dataset) ? dataset : (datasets.find((d) => d === "MIMIC-IV") ?? datasets[0] ?? "");
  const datasetRows = useMemo(() => rows.filter((r) => r.dataset === activeDataset), [rows, activeDataset]);
  const catalog = useMemo(() => metricCatalog(datasetRows), [datasetRows]);
  const matrix = useMemo(() => buildMatrix(datasetRows, weighting, metric), [datasetRows, weighting, metric]);
  const contentProblems = useMemo(
    () => [...CURATED.problems, ...(data ? checkCuratedNames(CURATED.curated, data.registry) : [])],
    [data],
  );

  // Everything in one place for the browser console: `__MEDS_DEV__.data.rows`, `__MEDS_DEV__.reload()`, ...
  useEffect(() => {
    Object.assign(window, {
      __MEDS_DEV__: { config: cfg, data, matrix, curated: CURATED.curated, contentProblems, view: { dataset: activeDataset, weighting, metric, sources: [...sources] }, reload, normalize, leaderboard, build: __BUILD_INFO__ },
    });
  }, [cfg, data, matrix, contentProblems, activeDataset, weighting, metric, sources, reload]);

  const toggleSource = (s: SourceKind) => {
    const next = new Set(sources);
    if (next.has(s)) next.delete(s);
    else next.add(s);
    setSourcesParam(ALL_SOURCES.filter((x) => next.has(x)).join(","));
  };
  const counts = (s: SourceKind) => data?.rows.filter((r) => r.source === s).length ?? 0;

  return (
    <div className="app">
      <header className="header">
        <div>
          <h1>MEDS-DEV Leaderboard</h1>
          <p className="subtitle">
            Results from the <a href={`https://github.com/${cfg.repo}`}>MEDS-DEV</a> benchmark, including results
            submitted from Ask-MEDS.{" "}
            <a href={newResultIssueUrl(cfg.repo)} target="_blank" rel="noreferrer">
              Submit a result
            </a>
          </p>
        </div>
        <div className="header-actions">
          <button onClick={() => void reload(true)} disabled={loading} title="Refetch everything, including the cached GitHub API response">
            {loading ? "Loading…" : "Reload data"}
          </button>
          <button className={debugOpen ? "active" : ""} onClick={() => setDebugOpen((o) => !o)} title="Toggle with the d key">
            Debug
          </button>
        </div>
      </header>

      {cfg.fixtures && (
        <div className="banner">
          Fixture mode (<code>?data=fixtures</code>): offline sample data. Pending and local Ask-MEDS results are
          synthetic.
        </div>
      )}

      <StatusBar statuses={data?.statuses ?? []} loading={loading && !data} onOpenDebug={() => setDebugOpen(true)} />

      {debugOpen && data && (
        <DebugPanel
          cfg={cfg}
          data={data}
          dropped={dropped}
          contentProblems={contentProblems}
          onClearDropped={() => {
            localStorage.removeItem("meds-dev:dropped");
            setDropped([]);
          }}
          onClose={() => setDebugOpen(false)}
          onSelect={setSelected}
        />
      )}

      <nav className="views" role="tablist" aria-label="View">
        {[
          ["leaderboard", "Leaderboard"],
          ["papers", "Benchmarks & papers"],
        ].map(([v, label]) => (
          <button key={v} role="tab" aria-selected={view === v} className={view === v ? "view-tab active" : "view-tab"} onClick={() => setView(v)}>
            {label}
          </button>
        ))}
      </nav>

      {view === "papers" ? (
        data && <PapersView curated={CURATED.curated} registry={data.registry} rows={data.rows} repo={cfg.repo} />
      ) : (
      <>
      <section className="controls" aria-label="Filters">
        <div className="tabs" role="tablist" aria-label="Dataset">
          {datasets.map((d) => (
            <button key={d} role="tab" aria-selected={d === activeDataset} className={d === activeDataset ? "tab active" : "tab"} onClick={() => setDataset(d)}>
              {d}
              {normalize.isDemoDataset(d) && <span className="badge demo">demo</span>}
              {data?.registry.loaded && !data.registry.datasets.has(d) && <span className="badge unregistered">unregistered</span>}
            </button>
          ))}
        </div>
        <div className="filter-row">
          <label>
            Metric{" "}
            <select value={metric} onChange={(e) => setMetric(e.target.value)}>
              {[...new Set([...(catalog.get(weighting) ?? []), metric])].map((m) => (
                <option key={m} value={m}>
                  {m} {leaderboard.higherIsBetter(m) ? "↑" : "↓"}
                </option>
              ))}
            </select>
          </label>
          <label>
            Weighting{" "}
            <select value={weighting} onChange={(e) => setWeighting(e.target.value)}>
              {[...new Set([...catalog.keys(), weighting])].map((w) => (
                <option key={w} value={w}>
                  {w}
                </option>
              ))}
            </select>
          </label>
          <fieldset className="sources">
            <legend>Show</legend>
            {ALL_SOURCES.map((s) => (
              <label key={s}>
                <input type="checkbox" checked={sources.has(s)} onChange={() => toggleSource(s)} /> {s} ({counts(s)})
              </label>
            ))}
          </fieldset>
          <DropZone
            onAdd={(files) => {
              const next = [...dropped.filter((d) => !files.some((f) => f.name === d.name)), ...files];
              localStorage.setItem("meds-dev:dropped", JSON.stringify(next));
              setDropped(next);
            }}
          />
        </div>
      </section>

      {!data ? null : datasetRows.length === 0 ? (
        <p className="empty">No results for the selected sources. Check the status bar above, or open the debug panel.</p>
      ) : (
        <>
          <Leaderboard matrix={matrix} metric={metric} weighting={weighting} onSelect={setSelected} />
          <ResultsTable rows={datasetRows} weighting={weighting} metric={metric} onSelect={setSelected} />
        </>
      )}
      </>
      )}

      {selected && <ResultDrawer row={selected} repo={cfg.repo} onClose={() => setSelected(null)} />}

      <footer className="footer">
        Data: <code>{cfg.repo}</code> branch <code>{cfg.webRef}</code> · loaded {data ? new Date(data.loadedAt).toLocaleTimeString() : "…"} ·
        build <code>{__BUILD_INFO__.sha.slice(0, 7)}</code> · press <kbd>d</kbd> for debug
      </footer>
    </div>
  );
}
