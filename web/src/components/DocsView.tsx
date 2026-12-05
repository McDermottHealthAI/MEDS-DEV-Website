import { useEffect, useMemo } from "react";
import type { DataConfig } from "../data/config";
import { DEFAULT_DOC, groupDocs, isMissing, parseDocs, plainTitle } from "../data/docs";
import { repoFile } from "../data/tasks";
import { useQueryState } from "../queryState";
import { EditLink, ViewLink } from "./FileLinks";
import { Markdown } from "./Markdown";
import { useWebJson } from "./useWebJson";

/** One line for a `_web` file that did not load: not published yet (404), or another failure. */
export function WebFileMissing({ cfg, file, error }: { cfg: DataConfig; file: string; error: Error }) {
  return (
    <div className="alert alert--secondary" role="note">
      {isMissing(error) ? (
        <>
          MEDS-DEV has not published <code>entities/{file}</code> on <code>{cfg.webRef}</code> yet.
        </>
      ) : (
        <>
          Could not load <code>entities/{file}</code> ({error.message}).
        </>
      )}
    </div>
  );
}

/** MEDS-DEV's markdown pages (`?view=docs&page=<repository path>`), from `_web/entities/docs.json`. */
export function DocsView({ cfg }: { cfg: DataConfig }) {
  const docs = useWebJson(cfg, cfg.docsUrl, parseDocs);
  const [path, setPath] = useQueryState("page", DEFAULT_DOC);
  const pages = docs.state === "ok" ? docs.data : null;
  const groups = useMemo(() => (pages ? groupDocs([...pages.values()]) : []), [pages]);
  const page = pages?.get(path);
  const file = repoFile(cfg.repo, path);

  useEffect(() => {
    document.title = page ? `${plainTitle(page.title)} · MEDS-DEV docs` : "MEDS-DEV docs";
    return () => {
      document.title = "MEDS-DEV";
    };
  }, [page]);

  return (
    <main className="container margin-vert--lg">
      <div className="row">
        <aside className="col col--3 docs-sidebar">
          <nav className="menu" aria-label="Docs">
            <ul className="menu__list">
              {groups.map((g) => (
                <li key={g.label} className="menu__list-item">
                  <div className="docs-sidebar__group">{g.label}</div>
                  <ul className="menu__list">
                    {g.pages.map((p) => (
                      <li key={p.path} className="menu__list-item">
                        <a
                          className={`menu__link${p.path === path ? " menu__link--active" : ""}`}
                          href={`?view=docs&page=${encodeURIComponent(p.path)}`}
                          title={p.path}
                          aria-current={p.path === path ? "page" : undefined}
                          onClick={(e) => {
                            e.preventDefault();
                            setPath(p.path);
                            window.scrollTo({ top: 0 });
                          }}
                        >
                          {plainTitle(p.title)}
                        </a>
                      </li>
                    ))}
                  </ul>
                </li>
              ))}
            </ul>
          </nav>
        </aside>
        <div className="col col--9">
          {docs.state === "loading" && <p className="muted">Loading MEDS-DEV&rsquo;s docs…</p>}
          {docs.state === "error" && <WebFileMissing cfg={cfg} file="docs.json" error={docs.error} />}
          {pages && !page && (
            <div className="alert alert--warning">
              No docs page <code>{path}</code>.{" "}
              <a href={file.blob} target="_blank" rel="noreferrer">
                Look for it on GitHub
              </a>
              .
            </div>
          )}
          {page && (
            <article>
              <div className="file-actions docs-actions">
                <code className="muted small">{page.path}</code>
                <ViewLink file={file} />
                <EditLink file={file} />
              </div>
              <Markdown text={page.markdown} source={page.path} />
            </article>
          )}
        </div>
      </div>
    </main>
  );
}
