import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { metricLabel, metricName, weightingLabel } from "./data/metrics";
import { openView, scrollToHash, useQueryState } from "./queryState";
import { ApiView } from "./components/ApiView";
import { DocsView } from "./components/DocsView";
import { MarkdownContext } from "./components/Markdown";
import { DebugPanel } from "./components/DebugPanel";
import { DropZone, readDropped, type DroppedFile } from "./components/DropZone";
import { DatasetsPage, ModelsPage, TasksPage } from "./components/EntityPages";
import { LoadingScreen } from "./components/LoadingScreen";
import { HomePage } from "./components/HomePage";
import { Footer, Navbar, PAGES, type Page } from "./components/Layout";
import { ModelPage } from "./components/ModelPage";
import { ModelLabelContext, ModelLinkContext } from "./components/ModelPill";
import { DEFAULT_DECIMALS, Leaderboard, type ColorBy, type SpreadKind } from "./components/Leaderboard";
import { ModelRanking } from "./components/ModelRanking";
import { PairwiseView } from "./components/PairwiseView";
import { CostView } from "./components/CostView";
import { TaskPicker } from "./components/TaskPicker";
import { PapersView } from "./components/PapersView";
import { LiteratureProvider } from "./components/Literature";
import { ResultDrawer } from "./components/ResultDrawer";
import { TaskPage } from "./components/TaskPage";
import { StylePanel } from "./components/StylePanel";
import { useStyle } from "./styleOptions";
import { DatasetPage } from "./components/DatasetPage";
import { Explorer } from "./components/Explorer";
import { MinCoverageField, useMinCoverage } from "./components/MinCoverage";
import { coverage, filterByCoverage, hasValue } from "./data/coverage";
import benchmarksYaml from "./content/benchmarks.yaml?raw";
import { resolveConfig } from "./data/config";
import { fixtureFetcher } from "./data/fixtures";
import * as leaderboard from "./data/leaderboard";
import {
  DATASET_ROWS,
  DEFAULT_METRIC,
  DEFAULT_WEIGHTING,
  TASK_ROWS,
  buildMatrix,
  datasetsOf,
  decodeDatasets,
  encodeDatasets,
  metricCatalog,
  rankModels,
  withBaseRanks,
} from "./data/leaderboard";
import * as normalize from "./data/normalize";
import { buildOverview, modelColors } from "./data/overview";
import { modelLabeler } from "./data/modelNames";
import { checkBenchmarkTags, checkCuratedNames, parseCurated } from "./data/papers";
import { httpFetcher, loadAll, withApiCache, type LoadResult } from "./data/sources";
import type { ResultRow, SourceKind, SourceStatus } from "./data/types";

const ALL_SOURCES: SourceKind[] = ["accepted", "pending", "local"];
type LeaderboardView = "overall" | "dataset" | "across" | "pooled" | "pairwise" | "cost";

/** The leaderboard's views: URL value, label, tooltip. */
const LB_VIEWS: [LeaderboardView, string, string][] = [
  ["overall", "Overall ranking", "Every model ranked head to head over every dataset and task with results"],
  ["dataset", "One dataset", "Every task in one dataset"],
  ["across", "Across datasets", "Each task averaged over the datasets you choose, with SD or 95% CI"],
  ["pooled", "All tasks per dataset", "Each dataset's tasks averaged into one score per model, with SD or 95% CI"],
  ["pairwise", "Pairwise uncertainty", "Every pair of models: the bootstrap distribution of their difference, how sure we are which is better, and each model's rank distribution"],
  ["cost", "Performance vs cost", "Each model's performance against its compute cost (wall time or peak memory, from scheduler accounting), with the Pareto frontier and a per-model table"],
];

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

  const [viewParam] = useQueryState("view", "home");
  // A task's own page (`?view=task&task=<name>`) is not a navbar tab: the Tasks tab stays highlighted.
  const [taskParam] = useQueryState("task", "");
  const taskPage = viewParam === "task" && taskParam ? taskParam : null;
  const [dataset, setDataset] = useQueryState("dataset", "");
  // A dataset's own page (`?view=dataset&dataset=<name>`); the Datasets tab stays highlighted.
  const datasetPage = viewParam === "dataset" && dataset ? dataset : null;
  // A model's own page (`?view=model&model=<name>`); the Models tab stays highlighted.
  const [modelParam] = useQueryState("model", "");
  const modelPage = viewParam === "model" && modelParam ? modelParam : null;
  const page: Page = taskPage ? "tasks" : datasetPage ? "datasets" : modelPage ? "models" : viewParam === "explore" || PAGES.some(([p]) => p === viewParam) ? (viewParam as Page) : "home";
  const [weighting, setWeighting] = useQueryState("weighting", DEFAULT_WEIGHTING);
  const [metric, setMetric] = useQueryState("metric", DEFAULT_METRIC);
  const [sourcesParam, setSourcesParam] = useQueryState("sources", ALL_SOURCES.join(","));
  const sources = useMemo(() => new Set(sourcesParam.split(",") as SourceKind[]), [sourcesParam]);
  // Leaderboard view: the overall ranking, one dataset, tasks averaged across the chosen datasets, or
  // each dataset's tasks pooled. Without `lb`, the overall ranking; but an older link that names a
  // dataset (`?view=leaderboard&dataset=X`, from before the overall ranking) still opens that dataset.
  const [lbParam, setLbView] = useQueryState("lb", "");
  const lbView: LeaderboardView = LB_VIEWS.some(([v]) => v === lbParam)
    ? (lbParam as LeaderboardView)
    : lbParam === "" && dataset
      ? "dataset"
      : "overall";
  // Decimal places shown in the leaderboard; hovering a value shows one more.
  const [decimalsParam, setDecimals] = useQueryState("decimals", String(DEFAULT_DECIMALS));
  const decimals = [1, 2, 3, 4].includes(Number(decimalsParam)) ? Number(decimalsParam) : DEFAULT_DECIMALS;
  const [datasetsParam, setDatasetsParam] = useQueryState("datasets", "");
  // The overall ranking's tasks: absent = all of them; `-` = none.
  const [lbTasksParam, setLbTasksParam] = useQueryState("lbtasks", "");
  const [spreadParam, setSpread] = useQueryState("spread", "sd");
  // Average only over the datasets (or tasks) every model in a row has, so a row compares like with like.
  const [matchParam, setMatch] = useQueryState("match", "0");
  const spread: SpreadKind = spreadParam === "ci" ? "ci" : "sd";
  const [colorParam, setColorBy] = useQueryState("color", "value");
  // Hide models with results on fewer than this share (%) of the (dataset, task) pairs in view.
  const [minCov, setMinCov] = useMinCoverage();
  const colorBy: ColorBy = colorParam === "rank" ? "rank" : "value";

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

  // Opening another view starts from a clean address: the previous view's settings do not carry over.
  const navigate = useCallback((p: Page, ds?: string) => {
    setSelected(null);
    // A dataset's leaderboard opens on the one-dataset view.
    openView({ view: p === "home" ? undefined : p, dataset: ds, lb: p === "leaderboard" && ds ? "dataset" : undefined });
  }, []);
  const openDataset = useCallback((name: string) => {
    setSelected(null);
    openView({ view: "dataset", dataset: name });
  }, []);
  const openTask = useCallback((task: string) => {
    setSelected(null);
    openView({ view: "task", task });
  }, []);
  const openModel = useCallback((model: string) => {
    setSelected(null);
    openView({ view: "model", model });
  }, []);
  // Each model's display name from MEDS-DEV (its key until the manifest loads, or when it has none).
  const modelLabel = useMemo(() => modelLabeler(data?.registry.raw?.models), [data]);

  const rows = useMemo(() => (data?.rows ?? []).filter((r) => sources.has(r.source)), [data, sources]);
  const datasets = useMemo(() => datasetsOf(rows), [rows]);
  const activeDataset = datasets.includes(dataset) ? dataset : (datasets.find((d) => d === "MIMIC-IV") ?? datasets[0] ?? "");
  // Demo datasets are never ranked against full ones, so the cross-dataset views leave them out.
  const fullDatasets = useMemo(() => datasets.filter((d) => !normalize.isDemoDataset(d)), [datasets]);
  const chosenDatasets = useMemo(() => decodeDatasets(datasetsParam, fullDatasets), [datasetsParam, fullDatasets]);
  const multi = lbView !== "dataset";
  const datasetRows = useMemo(() => {
    const keep = multi ? new Set(chosenDatasets) : new Set([activeDataset]);
    return rows.filter((r) => keep.has(r.dataset));
  }, [rows, multi, chosenDatasets, activeDataset]);
  // Coverage counts the pairs of the view's datasets (all tasks, every model), then drops the models below it.
  // Only results with a value for the selected weighting and metric count: a failed run is not coverage.
  const counted = useMemo(() => hasValue(weighting, metric), [weighting, metric]);
  const lbTotalPairs = useMemo(() => coverage(datasetRows, counted).totalPairs, [datasetRows, counted]);
  const lbCovered = useMemo(() => filterByCoverage(datasetRows, minCov, counted), [datasetRows, minCov, counted]);
  const lbRows = lbCovered.rows;
  const exploreCovered = useMemo(() => filterByCoverage(rows, minCov, counted), [rows, minCov, counted]);
  const exploreTotalPairs = useMemo(() => coverage(rows, counted).totalPairs, [rows, counted]);
  const catalog = useMemo(() => metricCatalog(lbRows), [lbRows]);
  const taskCounts = useMemo(() => {
    const m = new Map<string, number>();
    for (const r of lbRows) m.set(r.task, (m.get(r.task) ?? 0) + 1);
    return m;
  }, [lbRows]);
  const taskOptions = useMemo(() => [...taskCounts.keys()].sort(), [taskCounts]);
  const chosenTasks = useMemo(() => decodeDatasets(lbTasksParam, taskOptions), [lbTasksParam, taskOptions]);
  const taskSubset = chosenTasks.length < taskOptions.length;
  const ranking = useMemo(() => {
    if (lbView !== "overall" && lbView !== "pairwise") return [];
    const all = rankModels(lbRows, weighting, metric);
    return taskSubset ? withBaseRanks(rankModels(lbRows, weighting, metric, new Set(chosenTasks)), all) : all;
  }, [lbRows, weighting, metric, lbView, taskSubset, chosenTasks]);
  const pairwiseOrder = useMemo(() => ranking.map((m) => m.key), [ranking]);
  const pairwiseTasks = useMemo(() => (taskSubset ? new Set(chosenTasks) : undefined), [taskSubset, chosenTasks]);
  // Views that take a chosen set of tasks (the fold-out task list).
  const taskView = lbView === "overall" || lbView === "pairwise" || lbView === "cost";
  const matrix = useMemo(
    () =>
      buildMatrix(lbRows, weighting, metric, {
        ...(lbView === "pooled" ? DATASET_ROWS : TASK_ROWS),
        matched: (lbView === "across" || lbView === "pooled") && matchParam === "1",
      }),
    [lbRows, weighting, metric, lbView, matchParam],
  );
  const toggleDataset = (d: string) =>
    setDatasetsParam(
      encodeDatasets(chosenDatasets.includes(d) ? chosenDatasets.filter((x) => x !== d) : [...chosenDatasets, d], fullDatasets),
    );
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
        view: { page, dataset: activeDataset, leaderboard: lbView, datasets: chosenDatasets, weighting, metric, sources: [...sources] },
        reload,
        normalize,
        leaderboard,
        build: __BUILD_INFO__,
      },
    });
  }, [cfg, data, matrix, contentProblems, page, activeDataset, lbView, chosenDatasets, weighting, metric, sources, reload]);

  const toggleSource = (s: SourceKind) => {
    const next = new Set(sources);
    if (next.has(s)) next.delete(s);
    else next.add(s);
    setSourcesParam(ALL_SOURCES.filter((x) => next.has(x)).join(","));
  };
  const counts = (s: SourceKind) => data?.rows.filter((r) => r.source === s).length ?? 0;
  const modelsShown = new Set(lbRows.map((r) => r.model)).size;
  const tasksShown = new Set(lbRows.map((r) => r.task)).size;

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
      <ModelLabelContext.Provider value={modelLabel}>
      <Navbar page={page} onNavigate={navigate} statuses={data?.statuses ?? []} onOpenDebug={() => setDebugOpen(true)} repo={cfg.repo} />

      {cfg.fixtures && (
        <div className="announcement">
          Fixture mode (<code>?data=fixtures</code>): offline sample data; pending and local Ask-MEDS results are synthetic.
        </div>
      )}

      <ModelLinkContext.Provider value={openModel}>
      <MarkdownContext.Provider value={markdownSite}>
      <LiteratureProvider registry={data?.registry} curated={CURATED.curated} live={cfg.literatureLive}>
      <div className="site-main">
        {debug}

        {!data && <LoadingScreen statuses={progress} error={loadError} onRetry={() => void reload(true)} />}

        {page === "home" && data && (
          <HomePage registry={data.registry} rows={data.rows} repo={cfg.repo} colors={colors} onNavigate={navigate} onOpenDataset={openDataset} onSelect={setSelected} />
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
        {modelPage && data && (
          <ModelPage
            model={modelPage}
            registry={data.registry}
            rows={data.rows}
            cfg={cfg}
            colors={colors}
            onBack={() => navigate("models")}
            onLeaderboard={(ds) => navigate("leaderboard", ds)}
            onOpenDataset={openDataset}
            onOpenTask={openTask}
            onSelect={setSelected}
          />
        )}
        {page === "models" && !modelPage && data && (
          <ModelsPage registry={data.registry} rows={data.rows} repo={cfg.repo} colors={colors} onNavigate={navigate} />
        )}

        {page === "leaderboard" && data && (
          <main className="container container--fluid lb-page margin-vert--lg">
            <h1>Leaderboard</h1>
            <div className="alert alert--warning margin-bottom--md" role="note">
              <strong>Work in progress.</strong> MEDS-DEV results, while in principle reproducible, are not yet finalized.
            </div>
            <ul className="pills lb-views" role="radiogroup" aria-label="Leaderboard view">
              {LB_VIEWS.map(([v, label, help]) => (
                <li
                  key={v}
                  role="radio"
                  aria-checked={v === lbView}
                  tabIndex={0}
                  title={help}
                  className={`pills__item${v === lbView ? " pills__item--active" : ""}`}
                  onClick={() => setLbView(v)}
                  onKeyDown={(e) => e.key === "Enter" && setLbView(v)}
                >
                  {label}
                </li>
              ))}
            </ul>

            <p>
              {lbRows.length} results from {modelsShown} models on {tasksShown} tasks in{" "}
              {multi ? (
                <strong>
                  {chosenDatasets.length} of {fullDatasets.length} datasets
                </strong>
              ) : (
                <strong>{activeDataset || "…"}</strong>
              )}
              .{" "}
              {lbCovered.hidden.length > 0 && (
                <>
                  {lbCovered.hidden.length} model{lbCovered.hidden.length === 1 ? " is" : "s are"} hidden: with a {metricLabel(metric)} value on fewer than{" "}
                  {minCov}% of the {lbTotalPairs} (dataset, task) pairs here (see Min. coverage).{" "}
                </>
              )}
              {taskView && taskSubset && (
                <>
                  {lbView === "cost" ? "Over" : "Ranked on"}{" "}
                  <strong>
                    {chosenTasks.length} of {taskOptions.length} tasks
                  </strong>{" "}
                  only{lbView === "cost" ? "" : "; the arrow beside a rank is its change from the ranking over all tasks"}.{" "}
                </>
              )}
              {lbView === "overall" &&
                "Models are ranked head to head: each pair is compared on every (dataset, task) both have a result for, and the pair goes to whoever wins more of them. A model ranks by head-to-heads won minus lost, then by its mean share of shared pairs won. A high score on an easy dataset only counts against models evaluated there too. The mean is shown for reference; it does not rank, since models cover different pairs. "}
              {lbView === "pairwise" &&
                "How sure we are of each comparison, not just the ranking: every pair of models is compared on the (dataset, task) pairs both have, and bootstrap draws show how much the verdict depends on which tasks (and, where results carry draws, which test patients) happen to be in the benchmark. "}
              {lbView === "cost" &&
                "Each model's performance against what its results cost to compute, over the chosen datasets and tasks (newest result per dataset and task). "}
              {lbView === "across" &&
                "Each cell is a model's mean on a task over the chosen datasets with a result for it (newest result per dataset), with the spread across those datasets. "}
              {lbView === "pooled" &&
                "Each cell is a model's mean over a dataset's tasks (newest result per task), with the spread across those tasks. "}
              {(lbView === "across" || lbView === "pooled") &&
                "★ marks the best model in a row by head-to-head comparisons on the datasets (or tasks) both models have, not by the mean; open a row (▸) to see each of them. "}
              {(lbView === "across" || lbView === "pooled") &&
                (matchParam === "1"
                  ? `Only ${lbView === "pooled" ? "tasks" : "datasets"} that every model in a row has a result for are averaged, so each row compares like with like. `
                  : `Models in a row may be averaged over different ${lbView === "pooled" ? "tasks" : "datasets"} (see n), so their ranking is not like for like; tick "Same ${lbView === "pooled" ? "tasks" : "datasets"} only" to compare on shared ones. `)}
              Pending and local results get their own {lbView === "overall" ? "rows" : lbView === "pairwise" ? "rows and columns" : lbView === "cost" ? "points and rows" : "columns"} and are marked.
            </p>

            {multi ? (
              <div className="lb-datasets" role="group" aria-label="Datasets to include">
                <ul className="pills">
                  {fullDatasets.map((d) => {
                    const on = chosenDatasets.includes(d);
                    return (
                      <li
                        key={d}
                        role="checkbox"
                        aria-checked={on}
                        tabIndex={0}
                        className={`pills__item${on ? " pills__item--active" : ""}`}
                        onClick={() => toggleDataset(d)}
                        onKeyDown={(e) => e.key === "Enter" && toggleDataset(d)}
                      >
                        {d}
                        {data?.registry.loaded && !data.registry.datasets.has(d) && <span className="badge badge--unregistered">unregistered</span>}
                      </li>
                    );
                  })}
                </ul>
                <button className="button button--sm button--secondary" onClick={() => setDatasetsParam("")} disabled={chosenDatasets.length === fullDatasets.length}>
                  All
                </button>
                <button className="button button--sm button--secondary" onClick={() => setDatasetsParam("-")} disabled={chosenDatasets.length === 0}>
                  None
                </button>
                {(lbView === "across" || lbView === "pooled") && (
                  <label className="lb-match" title="Average each row only over what every model in it has a result for">
                    <input type="checkbox" checked={matchParam === "1"} onChange={(e) => setMatch(e.target.checked ? "1" : "0")} /> Same{" "}
                    {lbView === "pooled" ? "tasks" : "datasets"} only
                  </label>
                )}
                {datasets.length > fullDatasets.length && <span className="muted lb-datasets__note">Demo datasets are left out of these views.</span>}
              </div>
            ) : (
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
            )}
            {taskView && taskOptions.length > 0 && (
              <TaskPicker
                purpose={lbView === "cost" ? "compare over" : "rank on"}
                tasks={taskOptions}
                counts={taskCounts}
                chosen={chosenTasks}
                onChange={(ts) => setLbTasksParam(ts.length === taskOptions.length ? "" : ts.length === 0 ? "-" : ts.join(","))}
              />
            )}

            <div className="filters">
              <label className="field">
                <span className="field__label">Metric</span>
                <select value={metric} onChange={(e) => setMetric(e.target.value)}>
                  {[...new Set([...(catalog.get(weighting) ?? []), metric])].map((m) => (
                    <option key={m} value={m} title={metricName(m)}>
                      {metricLabel(m)} {leaderboard.higherIsBetter(m) ? "↑" : "↓"}
                    </option>
                  ))}
                </select>
              </label>
              {(lbView === "dataset" || lbView === "across" || lbView === "pooled") && (
                <label className="field" title="Heatmap shading: the value on one scale for the whole table, or the rank within each row">
                  <span className="field__label">Color</span>
                  <select value={colorBy} onChange={(e) => setColorBy(e.target.value)}>
                    <option value="value">By value, one scale</option>
                    <option value="rank">By rank within each {lbView === "pooled" ? "dataset" : "task"}</option>
                  </select>
                </label>
              )}
              {lbView !== "pairwise" && lbView !== "cost" && (
                <>
                <label className="field" title="How a mean of several results shows their spread">
                  <span className="field__label">Spread</span>
                  <select value={spread} onChange={(e) => setSpread(e.target.value)}>
                    <option value="sd">± standard deviation</option>
                    <option value="ci">95% confidence interval</option>
                  </select>
                </label>
                <label className="field field--narrow" title="Decimal places shown; hover a value to see one more">
                  <span className="field__label">Decimals</span>
                  <select value={decimals} onChange={(e) => setDecimals(e.target.value)}>
                    {[1, 2, 3, 4].map((d) => (
                      <option key={d} value={d}>
                        {d}
                      </option>
                    ))}
                  </select>
                </label>
                </>
              )}
              <MinCoverageField value={minCov} onChange={setMinCov} hidden={lbCovered.hidden} totalPairs={lbTotalPairs} />
              <label className="field">
                <span className="field__label">Weighting</span>
                <select value={weighting} onChange={(e) => setWeighting(e.target.value)}>
                  {[...new Set([...catalog.keys(), weighting])].map((w) => (
                    <option key={w} value={w}>
                      {weightingLabel(w)}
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
            ) : lbRows.length === 0 ? (
              <div className="alert alert--info">
                {multi && chosenDatasets.length === 0
                  ? "Choose at least one dataset."
                  : "No results for the selected sources. The navbar status dot and the debug panel (d) say what loaded."}
              </div>
            ) : lbView === "cost" ? (
              <CostView rows={lbRows} weighting={weighting} metric={metric} tasks={pairwiseTasks} colors={colors} />
            ) : lbView === "pairwise" ? (
              <PairwiseView
                rows={lbRows}
                weighting={weighting}
                metric={metric}
                order={pairwiseOrder}
                tasks={pairwiseTasks}
                colors={colors}
              />
            ) : lbView === "overall" ? (
              <ModelRanking ranking={ranking} metric={metric} weighting={weighting} colors={colors} spread={spread} decimals={decimals} />
            ) : (
              <Leaderboard
                matrix={matrix}
                metric={metric}
                weighting={weighting}
                colors={colors}
                spread={spread}
                colorBy={colorBy}
                decimals={decimals}
                onSelect={setSelected}
                onOpenTask={openTask}
                onOpenDataset={openDataset}
              />
            )}
          </main>
        )}

        {page === "explore" && data && (
          <Explorer
            rows={exploreCovered.rows}
            weighting={weighting}
            metric={metric}
            colors={colors}
            onSelect={setSelected}
            controls={<MinCoverageField value={minCov} onChange={setMinCov} hidden={exploreCovered.hidden} totalPairs={exploreTotalPairs} />}
          />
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
      </ModelLinkContext.Provider>

      {selected && <ResultDrawer row={selected} repo={cfg.repo} onClose={() => setSelected(null)} onOpenTask={openTask} />}

      <StylePanel />
      <Footer repo={cfg.repo} webRef={cfg.webRef} loadedAt={data?.loadedAt} onOpenDebug={() => setDebugOpen(true)} />
      </ModelLabelContext.Provider>
    </div>
  );
}
