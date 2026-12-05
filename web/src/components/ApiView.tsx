import { useEffect, useMemo, useState } from "react";
import { apiSourceUrl, filterApi, parseApi, sectionTable, sectionTitle, type ApiDocstring, type ApiMember, type ApiModule, type ApiSection } from "../data/api";
import type { DataConfig } from "../data/config";
import { repoFile } from "../data/tasks";
import { useQueryState } from "../queryState";
import { WebFileMissing } from "./DocsView";
import { Markdown } from "./Markdown";
import { useWebJson } from "./useWebJson";

function Section({ section, file }: { section: ApiSection; file: string }) {
  if (section.kind === "text") return <Markdown text={section.text} source={file} className="md--api" />;
  if (section.kind === "admonition")
    return (
      <div className="alert alert--info api-admonition" role="note">
        <strong>{section.title}</strong>
        <Markdown text={section.text} source={file} className="md--api" />
      </div>
    );
  if (section.kind === "examples")
    return (
      <div className="api-section">
        <h5>{sectionTitle("examples")}</h5>
        {section.items.map((it, i) =>
          it.kind === "code" ? (
            <pre key={i} className="api-code">
              <code>{it.text}</code>
            </pre>
          ) : (
            <Markdown key={i} text={it.text} source={file} className="md--api" />
          ),
        )}
      </div>
    );
  const table = sectionTable(section);
  if (!table) return null;
  return (
    <div className="api-section">
      <h5>{sectionTitle(section.kind)}</h5>
      <table className="api-table">
        <thead>
          <tr>
            {table.columns.map((c) => (
              <th key={c}>{c}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {table.rows.map((r, i) => (
            <tr key={i}>
              {r.map((cell, j) =>
                j === r.length - 1 ? (
                  <td key={j}>
                    <Markdown text={cell} source={file} className="md--api md--cell" />
                  </td>
                ) : (
                  <td key={j}>
                    <code>{cell}</code>
                  </td>
                ),
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Docstring({ doc, file }: { doc: ApiDocstring | null; file: string }) {
  if (!doc?.sections?.length) return null;
  return (
    <>
      {doc.sections.map((s, i) => (
        <Section key={i} section={s} file={file} />
      ))}
    </>
  );
}

function Member({ m, file, repo, depth }: { m: ApiMember; file: string; repo: string; depth: number }) {
  const Heading = depth === 0 ? "h3" : "h4";
  return (
    <section className={`api-member api-member--${m.kind}`} id={m.path}>
      <Heading className="api-member__head">
        <span className={`badge api-kind api-kind--${m.kind}`}>{m.kind}</span>
        <code>{m.name}</code>
        <a className="api-anchor" href={`#${m.path}`} aria-label={`Link to ${m.path}`} title={m.path}>
          #
        </a>
        <a className="api-source" href={apiSourceUrl(repo, file, m.lineno, m.endlineno)} target="_blank" rel="noreferrer">
          source
        </a>
      </Heading>
      {m.signature && (
        <pre className="api-signature">
          <code>{m.signature}</code>
        </pre>
      )}
      <Docstring doc={m.docstring} file={file} />
      {m.members?.length > 0 && (
        <div className="api-members">
          {m.members.map((c) => (
            <Member key={c.path} m={c} file={file} repo={repo} depth={depth + 1} />
          ))}
        </div>
      )}
    </section>
  );
}

function ModulePage({ mod, repo }: { mod: ApiModule; repo: string }) {
  const file = repoFile(repo, mod.file);
  return (
    <article>
      <h1 className="api-module-title">
        <code>{mod.path}</code>
      </h1>
      <p className="muted small">
        <a href={file.blob} target="_blank" rel="noreferrer">
          {mod.file}
        </a>
      </p>
      <Docstring doc={mod.docstring} file={mod.file} />
      {mod.members.length > 0 ? (
        <>
          <h2 className="api-members-title">Members</h2>
          {mod.members.map((m) => (
            <Member key={m.path} m={m} file={mod.file} repo={repo} depth={0} />
          ))}
        </>
      ) : (
        <p className="muted">No public members.</p>
      )}
    </article>
  );
}

/** MEDS-DEV's Python API (`?view=api&module=<dotted path>`), from `_web/entities/api.json`. */
export function ApiView({ cfg }: { cfg: DataConfig }) {
  const api = useWebJson(cfg, cfg.apiUrl, parseApi);
  const pkg = api.state === "ok" ? api.data : null;
  const [moduleParam, setModule] = useQueryState("module", "");
  const [query, setQuery] = useState("");
  const matches = useMemo(() => (pkg ? filterApi(pkg.modules, query) : []), [pkg, query]);
  const mod = pkg ? (pkg.modules.find((m) => m.path === moduleParam) ?? (moduleParam ? undefined : pkg.modules[0])) : undefined;

  useEffect(() => {
    document.title = mod ? `${mod.path} · MEDS-DEV API` : "MEDS-DEV API";
    return () => {
      document.title = "MEDS-DEV";
    };
  }, [mod]);

  const open = (path: string, anchor?: string) => {
    setModule(path);
    history.replaceState(null, "", `${location.pathname}${location.search}${anchor ? `#${anchor}` : ""}`);
    if (anchor) requestAnimationFrame(() => document.getElementById(anchor)?.scrollIntoView());
    else window.scrollTo({ top: 0 });
  };

  return (
    <main className="container margin-vert--lg">
      <div className="row">
        <aside className="col col--3 docs-sidebar">
          <input
            className="search api-filter"
            type="search"
            placeholder="Filter modules and members"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            aria-label="Filter modules and members"
          />
          <nav className="menu" aria-label="API modules">
            <ul className="menu__list">
              {matches.map(({ module: m, members }) => (
                <li key={m.path} className="menu__list-item">
                  <a
                    className={`menu__link api-menu__module${m === mod ? " menu__link--active" : ""}`}
                    href={`?view=api&module=${encodeURIComponent(m.path)}`}
                    onClick={(e) => {
                      e.preventDefault();
                      open(m.path);
                    }}
                  >
                    {m.path}
                  </a>
                  {members.length > 0 && (
                    <ul className="menu__list">
                      {members.map((x) => (
                        <li key={x.path} className="menu__list-item">
                          <a
                            className="menu__link api-menu__member"
                            href={`?view=api&module=${encodeURIComponent(m.path)}#${x.path}`}
                            onClick={(e) => {
                              e.preventDefault();
                              open(m.path, x.path);
                            }}
                          >
                            {x.path.slice(m.path.length + 1)}
                          </a>
                        </li>
                      ))}
                    </ul>
                  )}
                </li>
              ))}
              {pkg && matches.length === 0 && <li className="muted small">Nothing matches.</li>}
            </ul>
          </nav>
        </aside>
        <div className="col col--9">
          {api.state === "loading" && <p className="muted">Loading MEDS-DEV&rsquo;s API reference…</p>}
          {api.state === "error" && <WebFileMissing cfg={cfg} file="api.json" error={api.error} />}
          {pkg && !mod && (
            <div className="alert alert--warning">
              No module <code>{moduleParam}</code> in the API reference.
            </div>
          )}
          {mod && <ModulePage mod={mod} repo={cfg.repo} />}
        </div>
      </div>
    </main>
  );
}
