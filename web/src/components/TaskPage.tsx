import { useEffect, useMemo, useState, type ReactNode, type SyntheticEvent } from "react";
import { ASK_MEDS } from "../content/links";
import { newResultIssueUrl, type DataConfig } from "../data/config";
import { fixtureFigureUrl, fixtureTextFetcher } from "../data/fixtures";
import {
  TASKVIZ_REPO,
  embeddedConfigYaml,
  httpTextFetcher,
  parseMarkdownTable,
  taskFigureUrls,
  taskFiles,
  taskReadmes,
  taskContacts,
  taskResultSummary,
  type RepoFile,
  type TextFetcher,
} from "../data/tasks";
import type { Registry, ResultRow } from "../data/types";
import { AskMedsLink } from "./AskMedsLink";
import { Refs, plain, taskLabel, useEntities } from "./EntityPages";
import { ModelPill } from "./ModelPill";

type Loaded = { state: "idle" | "loading" } | { state: "ok"; text: string } | { state: "error"; error: string };

/** Fetches `url` as text once `enabled` turns true (a disclosure was opened). */
function useText(fetchText: TextFetcher, url: string, enabled: boolean): Loaded {
  const [res, setRes] = useState<Loaded>({ state: "idle" });
  useEffect(() => {
    if (!enabled) return;
    let live = true;
    setRes({ state: "loading" });
    fetchText(url).then(
      (text) => live && setRes({ state: "ok", text }),
      (e: Error) => {
        console.warn(`[meds-dev] fetching ${url} failed:`, e);
        if (live) setRes({ state: "error", error: e.message });
      },
    );
    return () => {
      live = false;
    };
  }, [fetchText, url, enabled]);
  return res;
}

/** `[opened, onToggle]` for a `<details>`: opened stays true once it was opened, so closing keeps the content. */
function useOpened(): [boolean, (e: SyntheticEvent<HTMLDetailsElement>) => void] {
  const [opened, setOpened] = useState(false);
  return [opened, (e) => e.currentTarget.open && setOpened(true)];
}

function EditLink({ file, children = "Edit on GitHub — opens a pull request" }: { file: RepoFile; children?: ReactNode }) {
  return (
    <a
      className="button button--sm button--outline button--primary"
      href={file.edit}
      target="_blank"
      rel="noreferrer"
      title={`Opens ${file.path} in GitHub's editor. Without write access, GitHub forks MEDS-DEV and opens a pull request with your change.`}
    >
      ✎ {children}
    </a>
  );
}

function ViewLink({ file }: { file: RepoFile }) {
  return (
    <a className="button button--sm button--secondary" href={file.blob} target="_blank" rel="noreferrer">
      View on GitHub
    </a>
  );
}

/** Monospace text with line numbers. */
function CodeBlock({ text, label }: { text: string; label: string }) {
  const lines = text.replace(/\n$/, "").split("\n");
  return (
    <pre className="code-block" aria-label={label}>
      <code>
        {lines.map((l, i) => (
          <span key={i} className="code-line">
            {l || " "}
          </span>
        ))}
      </code>
    </pre>
  );
}

/** Backticked spans in a Taskviz table cell as code. */
const cell = (s: string) => s.split(/(`[^`]*`)/).map((p, i) => (p.startsWith("`") && p.endsWith("`") && p.length > 1 ? <code key={i}>{p.slice(1, -1)}</code> : p));

function MarkdownTable({ md, label }: { md: string; label: string }) {
  const t = parseMarkdownTable(md);
  if (!t) return <p className="muted">No table in the file.</p>;
  return (
    <div className="table-scroll">
      <table className="taskviz-table" aria-label={label}>
        <thead>
          <tr>
            {t.header.map((h) => (
              <th key={h}>{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {t.rows.map((r, i) => (
            <tr key={i}>
              {r.map((c, j) => (
                <td key={j}>{cell(c)}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function ConfigSection({ task, repo, fetchText, embedded }: { task: string; repo: string; fetchText: TextFetcher; embedded?: string }) {
  const file = taskFiles(repo, task);
  const [open, onToggle] = useOpened();
  const res = useText(fetchText, file.raw, open);
  return (
    <details className="disclosure" onToggle={onToggle}>
      <summary>
        <strong>ACES configuration</strong> <code>{file.path}</code>
      </summary>
      <div className="disclosure__body">
        <div className="file-actions">
          <ViewLink file={file} />
          <EditLink file={file} />
        </div>
        {res.state === "loading" && <p className="muted">Loading the config from MEDS-DEV main…</p>}
        {res.state === "ok" && <CodeBlock text={res.text} label={file.path} />}
        {res.state === "error" && (
          <>
            <div className="alert alert--danger margin-bottom--sm" role="alert">
              Could not load the config from GitHub ({res.error}).{" "}
              <a href={file.blob} target="_blank" rel="noreferrer">
                Open it on GitHub
              </a>
              {embedded && " Below is the copy in the entity manifest, without comments and with keys sorted."}
            </div>
            {embedded && <CodeBlock text={embedded} label={`${file.path} (from the entity manifest)`} />}
          </>
        )}
      </div>
    </details>
  );
}

function TablesDisclosure({ urls, fetchText }: { urls: { windows: string; predicates: string }; fetchText: TextFetcher }) {
  const [open, onToggle] = useOpened();
  const windows = useText(fetchText, urls.windows, open);
  const predicates = useText(fetchText, urls.predicates, open);
  const show = (r: Loaded, label: string, url: string) =>
    r.state === "ok" ? (
      <MarkdownTable md={r.text} label={label} />
    ) : r.state === "error" ? (
      <p className="muted">
        No {label.toLowerCase()} table yet ({r.error}).{" "}
        <a href={url} target="_blank" rel="noreferrer">
          File
        </a>
      </p>
    ) : (
      <p className="muted">Loading…</p>
    );
  return (
    <details className="disclosure" onToggle={onToggle}>
      <summary>
        <strong>Windows and predicates</strong> <span className="muted">(Taskviz tables)</span>
      </summary>
      <div className="disclosure__body">
        <h4>Windows</h4>
        {show(windows, "Windows", urls.windows)}
        <h4>Predicates</h4>
        {show(predicates, "Predicates", urls.predicates)}
      </div>
    </details>
  );
}

function FigureSection({ task, cfg, fetchText, config }: { task: string; cfg: DataConfig; fetchText: TextFetcher; config: RepoFile }) {
  const urls = taskFigureUrls(cfg, task);
  const src = cfg.fixtures ? fixtureFigureUrl(task) : urls.figure;
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [src]);
  return (
    <section className="task-section">
      <h2>Task timeline</h2>
      <p className="muted small">
        Drawn by{" "}
        <a href={TASKVIZ_REPO} target="_blank" rel="noreferrer">
          Taskviz
        </a>{" "}
        from the config alone: the trigger, the windows around it, when the prediction is made and what it predicts.
      </p>
      {src && !failed ? (
        <a href={src} target="_blank" rel="noreferrer" className="task-figure" title="Open the SVG">
          <img src={src} alt={`Taskviz timeline of ${task}`} loading="lazy" onError={() => setFailed(true)} />
        </a>
      ) : (
        <div className="alert alert--secondary task-figure--missing" role="note">
          <strong>No figure for this task yet.</strong> MEDS-DEV's &ldquo;Regenerate _web Entity Manifests and Task
          Figures&rdquo; workflow renders it to <code>{cfg.webRef}/task_figures/{task}/</code> after a change to the task
          is merged; a task Taskviz cannot draw has none.
        </div>
      )}
      <TablesDisclosure urls={urls} fetchText={fetchText} />
      <div className="file-actions">
        <EditLink file={config}>Edit the config (changes the figure) — opens a pull request</EditLink>
        <EditLink file={urls.script}>Edit the figure script — opens a pull request</EditLink>
      </div>
    </section>
  );
}

export function TaskPage({
  task,
  registry,
  rows,
  cfg,
  colors,
  onBack,
  onLeaderboard,
}: {
  task: string;
  registry: Registry;
  rows: ResultRow[];
  cfg: DataConfig;
  colors: Map<string, string>;
  onBack: () => void;
  onLeaderboard: (dataset: string) => void;
}) {
  const { repo } = cfg;
  const { o, papers } = useEntities(registry, rows, repo);
  const info = o.tasks.find((t) => t.name === task);
  const fetchText = useMemo(() => (cfg.fixtures ? fixtureTextFetcher(cfg, 150) : httpTextFetcher), [cfg]);
  const manifest = registry.raw?.tasks;
  const readmes = useMemo(() => taskReadmes(manifest, repo, task), [manifest, repo, task]);
  const embedded = useMemo(() => embeddedConfigYaml(manifest, task), [manifest, task]);
  const summary = useMemo(() => taskResultSummary(rows, task), [rows, task]);
  const contacts = useMemo(() => taskContacts(manifest, task), [manifest, task]);
  const config = taskFiles(repo, task);

  useEffect(() => {
    document.title = `${task} · MEDS-DEV tasks`;
    return () => {
      document.title = "MEDS-DEV";
    };
  }, [task]);

  const back = (
    <a
      href="?view=tasks"
      className="task-back"
      onClick={(e) => {
        e.preventDefault();
        onBack();
      }}
    >
      ← All tasks
    </a>
  );

  if (!info)
    return (
      <main className="container margin-vert--lg">
        {back}
        <h1>Unknown task</h1>
        <div className="alert alert--warning">
          MEDS-DEV has no task <code>{task}</code> and no results name it.{" "}
          <a href={config.blob} target="_blank" rel="noreferrer">
            Look for it on GitHub
          </a>
          .
        </div>
      </main>
    );

  return (
    <main className="container margin-vert--lg task-page">
      {back}
      <h1 className="task-title">
        <code>{task}</code>
      </h1>
      <p className="task-subtitle">
        <span className="badge badge--secondary">{info.category.replace(/_/g, " ")}</span> {taskLabel(task)}
        {!info.registered && <span className="badge badge--unregistered">removed from MEDS-DEV</span>}
      </p>

      {info.description ? <p>{plain(info.description)}</p> : <p className="muted">No description in MEDS-DEV yet.</p>}

      <div className="entity-meta">
        <strong>{info.supportedDatasets.length}</strong> supported dataset{info.supportedDatasets.length === 1 ? "" : "s"}
        <span className="chips">
          {info.supportedDatasets.map((d) => (
            <span key={d} className="chip">
              {d}
            </span>
          ))}
        </span>
      </div>
      {contacts.length > 0 && (
        <div className="entity-meta">
          Contact{contacts.length === 1 ? "" : "s"}:{" "}
          {contacts.map((c, i) => (
            <span key={i}>
              {i > 0 && ", "}
              {c.name ?? ""}
              {c.github_username && (
                <>
                  {" "}
                  (
                  <a href={`https://github.com/${c.github_username}`} target="_blank" rel="noreferrer">
                    @{c.github_username}
                  </a>
                  )
                </>
              )}
            </span>
          ))}
        </div>
      )}
      <Refs papers={papers.get(`task:${task}`)} />

      <div className="file-actions margin-vert--md">
        {info.registered && <EditLink file={config}>Edit this task on GitHub — opens a pull request</EditLink>}
        <AskMedsLink href={ASK_MEDS.runTask(task)} className="button button--sm button--outline button--secondary">
          Run in Ask-MEDS
        </AskMedsLink>
      </div>

      <section className="task-section">
        <h2>Results</h2>
        {summary.length === 0 ? (
          <p className="muted">
            No results for this task yet.{" "}
            <a href={newResultIssueUrl(repo)} target="_blank" rel="noreferrer">
              Submit one
            </a>
            .
          </p>
        ) : (
          <div className="table-scroll">
            <table className="task-results">
              <thead>
                <tr>
                  <th>Dataset</th>
                  <th className="num">Accepted</th>
                  <th className="num" title="Open submissions and local files, not ranked">
                    Pending / local
                  </th>
                  <th>Models (results)</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {summary.map((d) => (
                  <tr key={d.dataset}>
                    <td>
                      <strong>{d.dataset}</strong>
                    </td>
                    <td className="num">{d.accepted}</td>
                    <td className="num">{d.pending + d.local || ""}</td>
                    <td>
                      <span className="task-models">
                        {d.models.map((m) => (
                          <span key={m.model}>
                            <ModelPill name={m.model} color={colors.get(m.model)} /> <span className="muted small">{m.n}</span>
                          </span>
                        ))}
                      </span>
                    </td>
                    <td>
                      <button className="button button--sm button--primary" onClick={() => onLeaderboard(d.dataset)}>
                        Leaderboard
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {info.registered && <FigureSection task={task} cfg={cfg} fetchText={fetchText} config={config} />}

      <section className="task-section">
        <h2>Source files</h2>
        <p className="muted small">
          Read live from MEDS-DEV&rsquo;s <code>main</code> branch. Edits open GitHub&rsquo;s editor: without write access
          it forks MEDS-DEV and opens a pull request for review.
        </p>
        {info.registered ? (
          <ConfigSection task={task} repo={repo} fetchText={fetchText} embedded={embedded} />
        ) : (
          <p className="muted">This task is no longer in MEDS-DEV, so it has no config on main.</p>
        )}
        {readmes.map((r) => (
          <details key={r.folder} className="disclosure">
            <summary>
              <strong>README</strong> <code>{r.path}</code>
            </summary>
            <div className="disclosure__body">
              <div className="file-actions">
                <ViewLink file={r} />
                <EditLink file={r} />
              </div>
              <pre className="readme-text">{r.text}</pre>
            </div>
          </details>
        ))}
      </section>
    </main>
  );
}
