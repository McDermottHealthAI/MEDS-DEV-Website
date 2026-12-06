import { useEffect, useMemo, useState } from "react";
import { ASK_MEDS } from "../content/links";
import type { DataConfig } from "../data/config";
import { HEALTH_CHECKS, datasetTitle, healthCheck } from "../data/datasetCompare";
import { LOCATIONS_FILE_URL, mapPins, placeOf } from "../data/datasetPlaces";
import { MEDS_DATASETS_PAGE, datasetLinks, medsLabelForDataset, rankBy, statsFileUrl, statsForDataset, type DatasetStatsData, type EtlStatsEntry } from "../data/datasetStats";
import { formatCount } from "../data/overview";
import { formatCompact, formatShare } from "../data/statsFormat";
import { entityReadme } from "../data/tasks";
import type { Registry, ResultRow } from "../data/types";
import { AskMedsLink } from "./AskMedsLink";
import { CheckValue, CodeTailChart, DepthBreadthChart, PlaceLine } from "./DatasetCompare";
import { DistributionChart, MEASURES, Meter, QuantileTable, distribution, formatValue, share, useDatasetPlaces, useDatasetStats, type MeasureKey } from "./DatasetStats";
import { Refs, plain, useEntities, type OpenTask } from "./EntityPages";
import { EditLink, ViewLink } from "./FileLinks";
import { Markdown } from "./Markdown";
import { ModelPill } from "./ModelPill";
import { TaskGroups } from "./TaskGroups";
import { WorldMap } from "./WorldMap";
import { navigateTo } from "../queryState";

const sourceUrl = (repo: string, name: string) => `https://github.com/${repo}/tree/main/src/MEDS_DEV/datasets/${name}`;
const median = (e: EtlStatsEntry, key: MeasureKey) => {
  const d = distribution(e, key);
  return d && !d.suppressed ? d.p50 : null;
};

function Tile({ value, label, sub, title }: { value: string; label: string; sub?: string; title?: string }) {
  return (
    <div className="ds-tile" title={title}>
      <div className="ds-tile__value">{value}</div>
      <div className="ds-tile__label">{label}</div>
      {sub && <div className="ds-tile__sub">{sub}</div>}
    </div>
  );
}

/** A dataset's own page (`?view=dataset&dataset=<name>`): MEDS-DEV's view of it and its summary statistics. */
export function DatasetPage({
  name,
  registry,
  rows,
  cfg,
  colors,
  onBack,
  onLeaderboard,
  onOpenTask,
}: {
  name: string;
  registry: Registry;
  rows: ResultRow[];
  cfg: DataConfig;
  colors: Map<string, string>;
  onBack: () => void;
  onLeaderboard: (dataset: string) => void;
  onOpenTask: OpenTask;
}) {
  const { repo } = cfg;
  const { o, papers } = useEntities(registry, rows, repo);
  const info = o.datasets.find((d) => d.name === name);
  const stats = useDatasetStats(cfg);
  const places = useDatasetPlaces(cfg);
  const [measure, setMeasure] = useState<MeasureKey>("events");
  const links = useMemo(() => datasetLinks(registry.raw?.datasets, name), [registry, name]);
  const readme = useMemo(() => entityReadme(registry.raw?.datasets, "datasets", repo, name), [registry, repo, name]);
  const tasks = o.tasks.filter((t) => t.supportedDatasets.includes(name)).map((t) => t.name);
  const results = rows.filter((r) => r.dataset === name);
  const byModel = [...results.reduce((m, r) => m.set(r.model, (m.get(r.model) ?? 0) + 1), new Map<string, number>())].sort((a, b) => b[1] - a[1]);

  useEffect(() => {
    document.title = `${name} · MEDS-DEV datasets`;
    return () => {
      document.title = "MEDS-DEV";
    };
  }, [name]);

  const back = (
    <a
      href="?view=datasets"
      className="task-back"
      onClick={(e) => {
        e.preventDefault();
        onBack();
      }}
    >
      ← All datasets
    </a>
  );
  if (!info)
    return (
      <main className="container margin-vert--lg">
        {back}
        <h1>Unknown dataset</h1>
        <div className="alert alert--warning">
          MEDS-DEV has no dataset <code>{name}</code> and no results name it.
        </div>
      </main>
    );

  const entries = stats.state === "ok" ? stats.data.entries : [];
  const { full, demo } = stats.state === "ok" ? statsForDataset(entries, { name, links }) : {};
  const s = full?.stats ?? null;
  const ds = full ? { ...full.dataset, ...(full.datasetOverride ?? {}) } : null;
  const medsLabel = stats.state === "ok" ? medsLabelForDataset(entries, { name, links }) : null;
  const place = places?.locations ? placeOf(places.locations, medsLabel) : null;
  // Another MEDS-DEV dataset whose stats file has this dataset's MEDS label (e.g. EHRShot-OMOP for EHRShot).
  const sibling = !full && medsLabel ? o.datasets.map((d) => d.name).find((d) => d !== name && statsForDataset(entries, { name: d, links: datasetLinks(registry.raw?.datasets, d) }).full?.label === medsLabel) : undefined;

  return (
    <main className="container margin-vert--lg dataset-page">
      {back}
      <p className="task-eyebrow">Dataset</p>
      <h1 className="task-title">{name}</h1>
      <p className="task-subtitle">
        {ds?.name && (
          <span>
            {ds.name}
            {ds.version && ` ${ds.version}`}
            {ds.etlName && `, converted with ${ds.etlName}${ds.etlVersion ? ` ${ds.etlVersion}` : ""}`}
          </span>
        )}
        {info.accessPolicy && <span className="badge badge--policy">{info.accessPolicy.replace(/_/g, " ")}</span>}
        {!info.registered && <span className="badge badge--unregistered">not registered</span>}
      </p>
      {info.description ? <p className="dataset-desc">{plain(info.description)}</p> : <p className="muted">No description in MEDS-DEV yet.</p>}

      {stats.state === "loading" && <p className="muted">Loading summary statistics…</p>}
      {stats.state === "error" && <div className="alert alert--warning">Summary statistics did not load: {stats.error}</div>}
      {s && full && (
        <div className="ds-tiles">
          <Tile
            value={s.counts.subjects === null ? "–" : formatCompact(s.counts.subjects)}
            label="Subjects"
            sub={rankSub(entries, full, (e) => e.stats?.counts.subjects ?? null, "subjects")}
            title={s.counts.subjects === null ? undefined : formatCount(s.counts.subjects)}
          />
          <Tile
            value={s.counts.events === null ? "–" : formatCompact(s.counts.events)}
            label="Events"
            sub={rankSub(entries, full, (e) => e.stats?.counts.events ?? null, "events")}
            title={s.counts.events === null ? undefined : `${formatCount(s.counts.events)} rows`}
          />
          <Tile
            value={s.counts.uniqueCodes === null ? "–" : formatCompact(s.counts.uniqueCodes)}
            label="Unique codes"
            sub={rankSub(entries, full, (e) => e.stats?.counts.uniqueCodes ?? null, "codes")}
          />
          <Tile value={formatValue(median(full, "events"), "events")} label="Events per subject" sub="median" />
          <Tile value={formatValue(median(full, "followUpDays") ?? median(full, "spanDays"), "")} label={median(full, "followUpDays") !== null ? "Days of follow-up" : "Days of record"} sub="median" />
          <Tile value={formatValue(median(full, "ageYears"), "years")} label="Age" sub="median, years" />
        </div>
      )}

      <section className="task-section">
        <h2>In MEDS-DEV</h2>
        <div className="entity-meta">
          <strong>{formatCount(tasks.length)}</strong> supported task{tasks.length === 1 ? "" : "s"}
          {tasks.length > 0 && <TaskGroups tasks={tasks} onOpenTask={onOpenTask} />}
        </div>
        <div className="entity-meta">
          {results.length ? (
            <>
              <strong>{formatCount(results.length)}</strong> result{results.length === 1 ? "" : "s"} from{" "}
              <span className="task-models">
                {byModel.map(([m, n]) => (
                  <span key={m}>
                    <ModelPill name={m} color={colors.get(m)} /> <span className="muted small">{n}</span>
                  </span>
                ))}
              </span>
            </>
          ) : (
            <span className="muted">No results on this dataset yet.</span>
          )}
        </div>
        <div className="file-actions">
          {results.length > 0 && (
            <button className="button button--sm button--primary" onClick={() => onLeaderboard(name)}>
              Leaderboard
            </button>
          )}
          {info.registered && (
            <a className="button button--sm button--outline button--primary" href={sourceUrl(repo, name)} target="_blank" rel="noreferrer">
              MEDS-DEV source
            </a>
          )}
          <AskMedsLink href={ASK_MEDS.openDataset(name)} className="button button--sm button--outline button--secondary">
            Open in Ask-MEDS
          </AskMedsLink>
        </div>
        <Refs papers={papers.get(`dataset:${name}`)} />
      </section>

      {place && places?.locations && (
        <section className="task-section">
          <h2>Where it comes from</h2>
          <p className="small">
            <PlaceLine locations={places.locations} label={medsLabel} />
          </p>
          {place.kind === "located" && (
            <WorldMap
              outline={places.outline}
              pins={mapPins(
                places.locations,
                places.locations.locations.flatMap((l) => l.datasets.map((d) => d.label)),
              )}
              highlight={(l) => l === medsLabel}
              label={`Map of where ${name} comes from, among the other MEDS datasets`}
              compact
            />
          )}
          <p className="muted small">
            The institution that the dataset&rsquo;s own documentation names as the source of its records, from the MEDS website&rsquo;s{" "}
            <a href={LOCATIONS_FILE_URL} target="_blank" rel="noreferrer">
              <code>dataset_locations.yaml</code>
            </a>
            {place.kind === "located" && "; the other MEDS datasets' institutions are in grey"}.
          </p>
        </section>
      )}

      {stats.state === "ok" && !full && (
        <section className="task-section">
          <h2>Summary statistics</h2>
          <div className="alert alert--secondary">
            No <code>meds_summary_stats</code> file is published for {name} yet. Its ETL can add one by running{" "}
            <code>uvx --from meds_summary_stats extract_MEDS_summary_stats</code> on the MEDS dataset and committing the
            output; the{" "}
            <a href={MEDS_DATASETS_PAGE} target="_blank" rel="noreferrer">
              MEDS website&rsquo;s Datasets page
            </a>{" "}
            explains how.
            {sibling && (
              <>
                {" "}
                The MEDS website&rsquo;s statistics for {medsLabel} come from another build of the same data, which MEDS-DEV has as{" "}
                <a
                  href={`?view=dataset&dataset=${encodeURIComponent(sibling)}`}
                  onClick={(e) => {
                    e.preventDefault();
                    navigateTo(`?view=dataset&dataset=${encodeURIComponent(sibling)}`);
                  }}
                >
                  {sibling}
                </a>
                .
              </>
            )}
          </div>
        </section>
      )}

      {full && !s && (
        <div className="alert alert--warning margin-top--md">This dataset&rsquo;s stats file could not be read: {full.problem}</div>
      )}

      {s && full && (
        <>
          <section className="task-section">
            <h2>Per subject</h2>
            <p className="muted small">
              {name} in color among the {entries.filter((e) => e.variant === "full" && e.stats).length} MEDS datasets that
              publish statistics. Boxes span the middle half of subjects, whiskers the 5th to 95th percentile, and the line
              marks the median.
            </p>
            <div className="pills ds-measures" role="tablist" aria-label="Measure">
              {MEASURES.map((m) => (
                <button
                  key={m.key}
                  role="tab"
                  aria-selected={measure === m.key}
                  className={`pills__item${measure === m.key ? " pills__item--active" : ""}`}
                  onClick={() => setMeasure(m.key)}
                >
                  {m.label}
                </button>
              ))}
            </div>
            {MEASURES.find((m) => m.key === measure)?.note && <p className="small">{MEASURES.find((m) => m.key === measure)!.note}</p>}
            <DistributionChart entries={entries} highlight={full} measure={measure} />
            <details className="fold">
              <summary>{name}&rsquo;s numbers</summary>
              <QuantileTable entry={full} />
            </details>
          </section>

          <section className="task-section">
            <h2>Depth vs. breadth</h2>
            <p className="muted small">
              {name} in color among the MEDS datasets that publish statistics: across, how many subjects or codes a dataset has; up, how many events its
              typical subject has.
            </p>
            <DepthBreadthChart entries={entries.filter((e) => e.variant === "full" && e.stats)} highlight={full} />
          </section>

          <section className="task-section">
            <h2>Record coverage</h2>
            <div className="meters">
              <Meter label="Subjects with a birth date" value={share(s.counts.subjectsWithBirth, s.counts.subjects)} />
              <Meter label="Subjects with a death" value={share(s.counts.subjectsWithDeath, s.counts.subjects)} />
              <Meter label="Subjects with static data" value={share(s.counts.subjectsWithStatic, s.counts.subjects)} title="Events without a time, such as sex" />
              <Meter label="Events with a numeric value" value={share(s.counts.numericValues, s.counts.events)} />
            </div>
          </section>

          {s.concentration && (
            <section className="task-section">
              <h2>Codes</h2>
              <div className="ds-columns">
                <div className="meters">
                  <Meter label="Events with one of the 10 most frequent codes" value={s.concentration.top10} />
                  <Meter label="… the 100 most frequent" value={s.concentration.top100} />
                  <Meter label="… the 1,000 most frequent" value={s.concentration.top1000} />
                </div>
                <table className="stats-table">
                  <tbody>
                    <tr>
                      <td>Codes that cover half of all events</td>
                      <td className="num">{s.concentration.codesFor50 === null ? "–" : formatCount(s.concentration.codesFor50)}</td>
                    </tr>
                    <tr>
                      <td>… 90% of events</td>
                      <td className="num">{s.concentration.codesFor90 === null ? "–" : formatCount(s.concentration.codesFor90)}</td>
                    </tr>
                    <tr>
                      <td>… 99% of events</td>
                      <td className="num">{s.concentration.codesFor99 === null ? "–" : formatCount(s.concentration.codesFor99)}</td>
                    </tr>
                    <tr>
                      <td>Unique codes</td>
                      <td className="num">{s.counts.uniqueCodes === null ? "–" : formatCount(s.counts.uniqueCodes)}</td>
                    </tr>
                  </tbody>
                </table>
              </div>
              <h3 className="ds-subhead">The tail of codes</h3>
              <p className="muted small">
                The share of events whose code is not among the N most frequent codes, {name} in color among the other MEDS datasets. The steeper a curve falls,
                the faster its tail thins out.
              </p>
              <CodeTailChart entries={entries.filter((e) => e.variant === "full" && e.stats)} highlight={full} />
            </section>
          )}

          {s.ontology && (
            <section className="task-section">
              <h2>Mapping to vocabularies</h2>
              <div className="meters">
                <Meter label="Events whose code maps to a vocabulary" value={s.ontology.eventsMapped} />
                <Meter label="Codes with a parent code" value={s.ontology.codesWithParents} />
              </div>
              {s.ontology.vocabularies.length > 0 && (
                <div className="table-scroll">
                  <table className="stats-table">
                    <thead>
                      <tr>
                        <th>Vocabulary</th>
                        <th className="num">Events</th>
                        <th>Share of events</th>
                      </tr>
                    </thead>
                    <tbody>
                      {[...s.ontology.vocabularies]
                        .sort((a, b) => (b.events ?? 0) - (a.events ?? 0))
                        .map((v) => {
                          const sh = share(v.events, s.counts.events);
                          return (
                            <tr key={v.name}>
                              <td>
                                {v.name}
                                {v.recognized === false && <span className="muted small"> (not an OMOP vocabulary)</span>}
                              </td>
                              <td className="num">{v.events === null ? "–" : formatCompact(v.events)}</td>
                              <td>
                                <div className="vocab-share">
                                  <span className="vocab-share__bar" style={{ width: `${(sh ?? 0) * 100}%` }} />
                                  <span className="muted small">{formatShare(sh)}</span>
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                    </tbody>
                  </table>
                </div>
              )}
              {s.ontology.suppressed?.cells ? (
                <p className="muted small">
                  {formatCount(s.ontology.suppressed.cells)} more vocabular{s.ontology.suppressed.cells === 1 ? "y is" : "ies are"} withheld
                  because too few subjects reach each.
                </p>
              ) : null}
            </section>
          )}

          <section className="task-section">
            <h2>Health check</h2>
            <table className="stats-table">
              <tbody>
                {HEALTH_CHECKS.map((c) => (
                  <tr key={c.key}>
                    <td>
                      {c.label}
                      <div className="muted small">{c.help}</div>
                    </td>
                    <td className="check-cell">
                      <CheckValue cell={healthCheck(full)[c.key]} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>

          <section className="task-section">
            <h2>About these numbers</h2>
            <p className="small">
              From{" "}
              <a href={statsFileUrl(full)} target="_blank" rel="noreferrer">
                {full.path.split("/").at(-1)}
              </a>{" "}
              in <code>{full.githubRepo}</code>
              {full.extractedAt && `, extracted ${full.extractedAt.slice(0, 10)}`}
              {full.toolVersion && ` by meds_summary_stats ${full.toolVersion}`}
              {full.schemaVersion !== null && ` (stats schema ${full.schemaVersion})`}.
              {ds?.medsVersion && ` MEDS ${ds.medsVersion}.`}
              {full.minCellSize !== null && ` Counts backed by fewer than ${full.minCellSize} subjects are withheld.`}
              {datasetTitle(full).overridden && ` The dataset's name and version (${datasetTitle(full).text}) are set in the MEDS website's configuration rather than taken from the stats file.`}
              {demo && (
                <>
                  {" "}
                  Its demo, {demo.label}, has its own{" "}
                  <a href={statsFileUrl(demo)} target="_blank" rel="noreferrer">
                    stats file
                  </a>
                  {demo.stats &&
                    `: ${formatCompact(demo.stats.counts.subjects ?? 0)} subjects, ${formatCompact(demo.stats.counts.events ?? 0)} events and ${formatCompact(demo.stats.counts.uniqueCodes ?? 0)} unique codes`}
                  .
                </>
              )}
            </p>
            {full.caveat && <p className="small">{full.caveat}</p>}
            {stats.state === "ok" && (
              <p className="muted small">
                {provenance(full, stats.data)} The{" "}
                <a href={MEDS_DATASETS_PAGE} target="_blank" rel="noreferrer">
                  MEDS website&rsquo;s Datasets page
                </a>{" "}
                compares all datasets, as does this site&rsquo;s{" "}
                <a
                  href="?view=datasets"
                  onClick={(e) => {
                    e.preventDefault();
                    onBack();
                  }}
                >
                  Datasets page
                </a>
                .
              </p>
            )}
          </section>
        </>
      )}
      {readme && (
        <section className="task-section dataset-readme">
          <h2>README</h2>
          <div className="file-actions">
            <code className="muted small">{readme.path}</code>
            <ViewLink file={readme} />
            <EditLink file={readme} />
          </div>
          <Markdown text={readme.text} source={readme.path} className="md--embedded" />
        </section>
      )}
    </main>
  );
}

function rankSub(entries: EtlStatsEntry[], e: EtlStatsEntry, value: (e: EtlStatsEntry) => number | null, what: string) {
  const r = rankBy(entries, e, value);
  if (!r || r.of < 2) return undefined;
  return `#${r.rank} of ${r.of} by ${what}`;
}

/** Where the numbers on the page were loaded from. */
function provenance(e: EtlStatsEntry, data: DatasetStatsData): string {
  const collected = `the MEDS website's collection of ${data.updatedAt ? data.updatedAt.slice(0, 10) : "an unknown date"}`;
  if (!data.live.checked || e.host !== "etl") return `From ${collected}.`;
  if (data.live.failed.includes(e.label)) return `The ETL's repository could not be reached, so these are from ${collected}.`;
  return "Loaded from the ETL's repository just now.";
}
