import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { scrollToHash, useQueryState, writeParams } from "./queryState";
import { ApiView } from "./components/ApiView";
import { DocsView } from "./components/DocsView";
import { MarkdownContext } from "./components/Markdown";
import { DebugPanel } from "./components/DebugPanel";
import { DropZone, readDropped, type DroppedFile } from "./components/DropZone";
import { DatasetsPage, ModelsPage, TasksPage } from "./components/EntityPages";
import { LoadingScreen } from "./components/LoadingScreen";
import { HomePage } from "./components/HomePage";
import { Footer, Navbar, PAGES, type Page } from "./components/Layout";
import { Leaderboard } from "./components/Leaderboard";
import { PapersView } from "./components/PapersView";
import { LiteratureProvider } from "./components/Literature";
import { ResultDrawer } from "./components/ResultDrawer";
import { ResultsTable } from "./components/ResultsTable";
import { TaskPage } from "./components/TaskPage";
import { StylePanel } from "./components/StylePanel";
import { useStyle } from "./styleOptions";
import { DatasetPage } from "./components/DatasetPage";
import benchmarksYaml from "./content/benchmarks.yaml?raw";
import { resolveConfig } from "./data/config";
import { fixtureFetcher } from "./data/fixtures";
import * as leaderboard from "./data/leaderboard";
import { DEFAULT_METRIC, DEFAULT_WEIGHTING, buildMatrix, datasetsOf, metricCatalog } from "./data/leaderboard";
import * as normalize from "./data/normalize";
import { buildOverview, modelColors } from "./data/overview";
import { checkBenchmarkTags, checkCuratedNames, parseCurated } from "./data/papers";
import { httpFetcher, loadAll, withApiCache, type LoadResult } from "./data/sources";
import type { ResultRow, SourceKind, SourceStatus } from "./data/types";

const ALL_SOURCES: SourceKind[] = ["accepted", "pending", "local"];
const SOURCE_HELP: Record<SourceKind, string> = {
  accepted: "Validated and stored by MEDS-DEV's submission workflow",
  pending: "Open submission issues on MEDS-DEV, not yet accepted",
  local: "Files in web/local-results/ (dev server) or dropped on this page; not submitted",
};
/** Parsed once: the file is bundled at build time. */
const CURATED = parseCurated(benchmarksYaml);

export function App() {
  const cfg = useMemo(() => resolveConfig(location.search, import.meta.env.BASE_URL), []);
  const [data, setData] = useState<LoadResult | null>(null);
  const [loading, setLoading] = useState(false);
  /** Live per-source status while loading (the loading screen), and a crash of the loader itself. */
  const [progress, setProgress] = useState<SourceStatus[]>([]);
  const [loadError, setLoadError] = useState<Error | null>(null);
  const loadId = useRef(0);
  const [dropped, setDropped] = useState<DroppedFile[]>(readDropped);
  const [debugOpen, setDebugOpen] = useState(cfg.debug);
  const [selected, setSelected] = useState<ResultRow | null>(null);

  const [viewParam, setView] = useQueryState("view", "home");
  // A task's own page (`?view=task&task=<name>`) is not a navbar tab: the Tasks tab stays highlighted.
  const [taskParam, setTaskParam] = useQueryState("task", "");
  const taskPage = viewParam === "task" && taskParam ? taskParam : null;
  const [dataset, setDataset] = useQueryState("dataset", "");
  // A dataset's own page (`?view=dataset&dataset=<name>`); the Datasets tab stays highlighted.
  const datasetPage = viewParam === "dataset" && dataset ? dataset : null;
  const page: Page = taskPage ? "tasks" : datasetPage ? "datasets" : PAGES.some(([p]) => p === viewParam) ? (viewParam as Page) : "home";
  const [weighting, setWeighting] = useQueryState("weighting", DEFAULT_WEIGHTING);
  const [metric, setMetric] = useQueryState("metric", DEFAULT_METRIC);
  const [sourcesParam, setSourcesParam] = useQueryState("sources", ALL_SOURCES.join(","));
  const sources = useMemo(() => new Set(sourcesParam.split(",") as SourceKind[]), [sourcesParam]);

  const reload = useCallback(
    async (force = false) => {
      // Only the newest load may update the page: an older one finishing late (React StrictMode runs
      // effects twice in dev; "Reload data" can overlap a load) must not overwrite it.
      const id = ++loadId.current;
      setLoading(true);
      setLoadError(null);
      try {
        const fetcher = cfg.fixtures ? fixtureFetcher(cfg, 150) : withApiCache(httpFetcher, sessionStorage, { force });
        const res = await loadAll(cfg, {
          fetcher,
          dropped,
          devServer: import.meta.env.DEV,
          onProgress: (st) => id === loadId.current && setProgress(st),
        });
        if (id !== loadId.current) return;
        setData(res);
        console.info(`[meds-dev] loaded ${res.rows.length} results`, res.statuses);
      } catch (e) {
        // A bug in the loader itself (not a failing source; those are caught per source): show it
        // instead of an endless "Loading".
        console.error("[meds-dev] loading failed:", e);
        if (id === loadId.current) setLoadError(e as Error);
      } finally {
        if (id === loadId.current) setLoading(false);
      }
    },
    [cfg, dropped],
  );

  useEffect(() => {
    void reload();
  }, [reload]);

  // A link with an anchor (`?view=api&module=...#member`) scrolls to it once the page has content.
  const hasData = Boolean(data);
  useEffect(() => {
    if (hasData && location.hash) scrollToHash();
  }, [hasData]);
  const markdownSite = useMemo(() => ({ cfg, raw: data?.registry.raw }), [cfg, data]);

  // `d` toggles the debug panel (when not typing in a field); Escape closes the result drawer.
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

  const navigate = useCallback(
    (p: Page, ds?: string) => {
      setView(p);
      setTaskParam("");
      writeParams({ page: null, module: null });
      if (ds) setDataset(ds);
      window.scrollTo({ top: 0 });
    },
    [setView, setTaskParam, setDataset],
  );
  const openDataset = useCallback(
    (name: string) => {
      setView("dataset");
      setTaskParam("");
      setDataset(name);
      setSelected(null);
      window.scrollTo({ top: 0 });
    },
    [setView, setTaskParam, setDataset],
  );
  const openTask = useCallback(
    (task: string) => {
      setView("task");
      setTaskParam(task);
      setSelected(null);
      window.scrollTo({ top: 0 });
    },
    [setView, setTaskParam],
  );

  const rows = useMemo(() => (data?.rows ?? []).filter((r) => sources.has(r.source)), [data, sources]);
  const datasets = useMemo(() => datasetsOf(rows), [rows]);
  const activeDataset = datasets.includes(dataset) ? dataset : (datasets.find((d) => d === "MIMIC-IV") ?? datasets[0] ?? "");
  const datasetRows = useMemo(() => rows.filter((r) => r.dataset === activeDataset), [rows, activeDataset]);
  const catalog = useMemo(() => metricCatalog(datasetRows), [datasetRows]);
  const matrix = useMemo(() => buildMatrix(datasetRows, weighting, metric), [datasetRows, weighting, metric]);
  // One color per model across every page: registered models plus any model seen in any source
  // (an Ask-MEDS model with only pending or local results still gets its own color).
  const { dark } = useStyle(); // model colors are stepped for the background
  const colors = useMemo(() => {
    if (!data) return new Map<string, string>();
    // Any result counts (accepted, pending or local): a model without one stays grey.
    const n = new Map<string, number>();
    for (const r of data.rows) n.set(r.model, (n.get(r.model) ?? 0) + 1);
    const known = buildOverview(data.registry, data.rows).models.map((m) => ({ ...m, results: n.get(m.name) ?? 0 }));
    const extra = [...n.keys()]
      .filter((m) => !known.some((k) => k.name === m))
      .map((name) => ({ name, registered: false, results: n.get(name) ?? 0 }));
    return modelColors([...known, ...extra], { dark });
  }, [data, dark]);
  const contentProblems = useMemo(
    () => [
      ...CURATED.problems,
      ...(data ? [...checkCuratedNames(CURATED.curated, data.registry), ...checkBenchmarkTags(CURATED.curated, data.registry)] : []),
    ],
    [data],
  );

  // Everything in one place for the browser console: `__MEDS_DEV__.data.rows`, `__MEDS_DEV__.reload()`, ...
  useEffect(() => {
    Object.assign(window, {
      __MEDS_DEV__: {
        config: cfg,
        data,
        matrix,
        curated: CURATED.curated,
        contentProblems,
        view: { page, dataset: activeDataset, weighting, metric, sources: [...sources] },
        reload,
        normalize,
        leaderboard,
        build: __BUILD_INFO__,
      },
    });
  }, [cfg, data, matrix, contentProblems, page, activeDataset, weighting, metric, sources, reload]);

  const toggleSource = (s: SourceKind) => {
    const next = new Set(sources);
    if (next.has(s)) next.delete(s);
    else next.add(s);
    setSourcesParam(ALL_SOURCES.filter((x) => next.has(x)).join(","));
  };
  const counts = (s: SourceKind) => data?.rows.filter((r) => r.source === s).length ?? 0;
  const modelsShown = new Set(datasetRows.map((r) => r.model)).size;
  const tasksShown = new Set(datasetRows.map((r) => r.task)).size;

  const debug = debugOpen && data && (
    <div className="container margin-vert--md">
      <DebugPanel
        cfg={cfg}
        data={data}
        dropped={dropped}
        contentProblems={contentProblems}
        loading={loading}
        onReload={() => void reload(true)}
        onClearDropped={() => {
          localStorage.removeItem("meds-dev:dropped");
          setDropped([]);
        }}
        onClose={() => setDebugOpen(false)}
        onSelect={setSelected}
      />
    </div>
  );

  return (
    <div className="site">
      <Navbar page={page} onNavigate={navigate} statuses={data?.statuses ?? []} onOpenDebug={() => setDebugOpen(true)} repo={cfg.repo} />

      {cfg.fixtures && (
        <div className="announcement">
          Fixture mode (<code>?data=fixtures</code>): offline sample data; pending and local Ask-MEDS results are synthetic.
        </div>
      )}

      <MarkdownContext.Provider value={markdownSite}>
      <LiteratureProvider registry={data?.registry} curated={CURATED.curated} live={cfg.literatureLive}>
      <div className="site-main">
        {debug}

        {!data && <LoadingScreen statuses={progress} error={loadError} onRetry={() => void reload(true)} />}

        {page === "home" && data && (
          <HomePage registry={data.registry} rows={data.rows} repo={cfg.repo} colors={colors} onNavigate={navigate} onOpenDataset={openDataset} />
        )}

        {page === "datasets" && !datasetPage && data && (
          <DatasetsPage registry={data.registry} rows={data.rows} cfg={cfg} onNavigate={navigate} onOpenTask={openTask} onOpenDataset={openDataset} />
        )}
        {page === "tasks" && !taskPage && data && (
          <TasksPage registry={data.registry} rows={data.rows} repo={cfg.repo} curated={CURATED.curated} onNavigate={navigate} onOpenTask={openTask} />
        )}
        {datasetPage && data && (
          <DatasetPage
            name={datasetPage}
            registry={data.registry}
            rows={data.rows}
            cfg={cfg}
            colors={colors}
            onBack={() => navigate("datasets")}
            onLeaderboard={(d) => navigate("leaderboard", d)}
            onOpenTask={openTask}
          />
        )}
        {taskPage && data && (
          <TaskPage
            task={taskPage}
            registry={data.registry}
            rows={data.rows}
            cfg={cfg}
            colors={colors}
            onBack={() => navigate("tasks")}
            onLeaderboard={(ds) => navigate("leaderboard", ds)}
            onOpenDataset={openDataset}
          />
        )}
        {page === "models" && data && (
          <ModelsPage registry={data.registry} rows={data.rows} repo={cfg.repo} colors={colors} onNavigate={navigate} />
        )}

        {page === "leaderboard" && data && (
          <main className="container margin-vert--lg">
            <h1>Leaderboard</h1>
            <div className="alert alert--warning margin-bottom--md" role="note">
              <strong>Work in progress.</strong> MEDS-DEV results, while in principle reproducible, are not yet finalized.
            </div>
            <p>
              {datasetRows.length} results from {modelsShown} models on {tasksShown} tasks in <strong>{activeDataset || "…"}</strong>.
              Pending and local results get their own rows and are marked.
            </p>

            <ul className="tabs dataset-tabs" role="tablist" aria-label="Dataset">
              {datasets.map((d) => (
                <li
                  key={d}
                  role="tab"
                  tabIndex={0}
                  aria-selected={d === activeDataset}
                  className={`tabs__item${d === activeDataset ? " tabs__item--active" : ""}`}
                  onClick={() => setDataset(d)}
                  onKeyDown={(e) => e.key === "Enter" && setDataset(d)}
                >
                  {d}
                  {normalize.isDemoDataset(d) && <span className="badge badge--demo">demo</span>}
                  {data?.registry.loaded && !data.registry.datasets.has(d) && <span className="badge badge--unregistered">unregistered</span>}
                </li>
              ))}
            </ul>

            <div className="filters">
              <label className="field">
                <span className="field__label">Metric</span>
                <select value={metric} onChange={(e) => setMetric(e.target.value)}>
                  {[...new Set([...(catalog.get(weighting) ?? []), metric])].map((m) => (
                    <option key={m} value={m}>
                      {m} {leaderboard.higherIsBetter(m) ? "↑" : "↓"}
                    </option>
                  ))}
                </select>
              </label>
              <label className="field">
                <span className="field__label">Weighting</span>
                <select value={weighting} onChange={(e) => setWeighting(e.target.value)}>
                  {[...new Set([...catalog.keys(), weighting])].map((w) => (
                    <option key={w} value={w}>
                      {w}
                    </option>
                  ))}
                </select>
              </label>
              <div className="field">
                <span className="field__label">Results</span>
                <ul className="pills">
                  {ALL_SOURCES.map((s) => (
                    <li
                      key={s}
                      className={`pills__item${sources.has(s) ? " pills__item--active" : ""}`}
                      title={SOURCE_HELP[s]}
                      role="checkbox"
                      aria-checked={sources.has(s)}
                      tabIndex={0}
                      onClick={() => toggleSource(s)}
                      onKeyDown={(e) => e.key === "Enter" && toggleSource(s)}
                    >
                      {s} ({counts(s)})
                    </li>
                  ))}
                </ul>
              </div>
              <div className="field field--end">
                <DropZone
                  onAdd={(files) => {
                    const next = [...dropped.filter((d) => !files.some((f) => f.name === d.name)), ...files];
                    localStorage.setItem("meds-dev:dropped", JSON.stringify(next));
                    setDropped(next);
                  }}
                />
              </div>
            </div>

            {!data ? (
              <p className="muted">Loading…</p>
            ) : datasetRows.length === 0 ? (
              <div className="alert alert--info">No results for the selected sources. The navbar status dot and the debug panel (d) say what loaded.</div>
            ) : (
              <>
                <Leaderboard matrix={matrix} metric={metric} weighting={weighting} colors={colors} onSelect={setSelected} />
                <ResultsTable rows={datasetRows} weighting={weighting} metric={metric} colors={colors} onSelect={setSelected} />
              </>
            )}
          </main>
        )}

        {page === "docs" && data && <DocsView cfg={cfg} />}
        {page === "api" && data && <ApiView cfg={cfg} />}

        {page === "papers" && data && (
          <main className="container margin-vert--lg">
            <h1>Benchmarks &amp; papers</h1>
            <p>
              Published benchmarks that MEDS-DEV's tasks cover, and every paper, dataset and code repository its tasks, datasets and
              models cite.
            </p>
            {data ? (
              <PapersView
                curated={CURATED.curated}
                registry={data.registry}
                rows={data.rows}
                onOpenTask={openTask}
                onOpenDataset={openDataset}
              />
            ) : (
              <p className="muted">Loading…</p>
            )}
          </main>
        )}
      </div>
      </LiteratureProvider>
      </MarkdownContext.Provider>

      {selected && <ResultDrawer row={selected} repo={cfg.repo} onClose={() => setSelected(null)} onOpenTask={openTask} />}

      <StylePanel />
      <Footer repo={cfg.repo} webRef={cfg.webRef} loadedAt={data?.loadedAt} onOpenDebug={() => setDebugOpen(true)} />
    </div>
  );
}
