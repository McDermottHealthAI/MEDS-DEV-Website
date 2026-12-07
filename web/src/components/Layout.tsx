import type { ReactNode } from "react";
import { ASK_MEDS } from "../content/links";
import type { SourceStatus } from "../data/types";
import { navigateTo, viewHref } from "../queryState";
import { AskMedsLink } from "./AskMedsLink";

/** Links into the MEDS website's MEDS-DEV docs and into the MEDS-DEV repository. */
export const MEDS_SITE = "https://medical-event-data-standard.github.io";
export const DOCS = `${MEDS_SITE}/docs/MEDS-DEV`;

/** `explore` is a prototype reached only by its address (`?view=explore`): no navbar tab. */
export type Page = "home" | "leaderboard" | "datasets" | "tasks" | "models" | "papers" | "docs" | "api" | "explore";
export const PAGES: [Page, string][] = [
  ["home", "Overview"],
  ["leaderboard", "Leaderboard"],
  ["datasets", "Datasets"],
  ["tasks", "Tasks"],
  ["models", "Models"],
  ["papers", "Benchmarks & papers"],
  ["docs", "Docs"],
  ["api", "API"],
];

function External({ href, children, className }: { href: string; children: ReactNode; className?: string }) {
  return (
    <a href={href} target="_blank" rel="noreferrer" className={className}>
      {children}
      <svg width="13.5" height="13.5" aria-hidden viewBox="0 0 24 24" className="external-icon">
        <path
          fill="currentColor"
          d="M21 13v10h-21v-19h12v2h-10v15h17v-8h2zm3-12h-10.988l4.035 4-6.977 7.07 2.828 2.828 6.977-7.07 4.125 4.172v-11z"
        />
      </svg>
    </a>
  );
}

/** One dot for all data sources: green when everything loaded, amber with warnings, red on errors. */
function DataStatus({ statuses, onClick }: { statuses: SourceStatus[]; onClick: () => void }) {
  if (!statuses.length) return <span className="data-status muted">Loading data…</span>;
  const errors = statuses.filter((s) => s.state === "error");
  const warnings = statuses.filter((s) => s.warnings?.length);
  const level = errors.length ? "error" : warnings.length ? "warn" : "ok";
  const label = errors.length
    ? `${errors.map((s) => s.label).join(", ")} failed`
    : warnings.length
      ? "Loaded with warnings"
      : "Live data";
  const title = statuses
    .map((s) => `${s.label}: ${s.state}${s.count !== undefined ? ` (${s.count})` : ""}${s.error ? ` - ${s.error}` : ""}`)
    .join("\n");
  return (
    <button className={`data-status data-status--${level}`} onClick={onClick} title={`${title}\n\nClick for details (or press d)`}>
      <span className="data-status__dot" aria-hidden /> {label}
    </button>
  );
}

export function Navbar({
  page,
  onNavigate,
  statuses,
  onOpenDebug,
  repo,
}: {
  page: Page;
  onNavigate: (p: Page) => void;
  statuses: SourceStatus[];
  onOpenDebug: () => void;
  repo: string;
}) {
  const href = (p: Page) => viewHref({ view: p === "home" ? undefined : p });
  return (
    <nav className="navbar navbar--fixed-top shadow--lw" aria-label="Main">
      <div className="navbar__inner">
        <div className="navbar__items">
          <a
            className="navbar__brand"
            href={href("home")}
            onClick={(e) => {
              e.preventDefault();
              onNavigate("home");
            }}
          >
            <div className="navbar__logo">
              <img src={`${import.meta.env.BASE_URL}img/logo.svg`} alt="MEDS logo" />
            </div>
            <b className="navbar__title">MEDS-DEV</b>
          </a>
          {PAGES.map(([p, label]) => (
            <a
              key={p}
              href={href(p)}
              className={`navbar__item navbar__link${p === page ? " navbar__link--active" : ""}`}
              aria-current={p === page ? "page" : undefined}
              onClick={(e) => {
                e.preventDefault();
                onNavigate(p);
              }}
            >
              {label}
            </a>
          ))}
        </div>
        <div className="navbar__items navbar__items--right">
          <DataStatus statuses={statuses} onClick={onOpenDebug} />
          <AskMedsLink href={ASK_MEDS.home} className="navbar__item navbar__link">
            Ask-MEDS
          </AskMedsLink>
          <External href={`https://github.com/${repo}`} className="navbar__item navbar__link">
            GitHub
          </External>
        </div>
      </div>
    </nav>
  );
}

export function Footer({ repo, webRef, loadedAt, onOpenDebug }: { repo: string; webRef: string; loadedAt?: string; onOpenDebug: () => void }) {
  // Links starting with "?" are this site's own views; the rest open in a new tab.
  const issue = (template: string) => `https://github.com/${repo}/issues/new?template=${template}`;
  const cols: [string, [string, string][]][] = [
    [
      "MEDS-DEV",
      [
        ["Docs", "?view=docs"],
        ["Contributing", `?view=docs&page=CONTRIBUTORS.md`],
        ["Templates", `?view=docs&page=${encodeURIComponent("templates/README.md")}`],
        ["API reference", "?view=api"],
      ],
    ],
    [
      "Contribute",
      [
        ["Submit a result", issue("benchmark-result.yml")],
        ["Add a dataset", issue("add-a-dataset.md")],
        ["Add a task", issue("add-a-task.md")],
        ["Add a model", issue("add-a-model.md")],
      ],
    ],
    [
      "Ask-MEDS",
      [
        ["Open Ask-MEDS", ASK_MEDS.home ?? ""],
        ["How Ask-MEDS works", ASK_MEDS.docs ?? ""],
        ["Submit an Ask-MEDS result", ASK_MEDS.submitGuide ?? ""],
      ],
    ],
    [
      "More",
      [
        ["MEDS website", MEDS_SITE],
        ["MEDS-DEV on GitHub", `https://github.com/${repo}`],
        ["MEDS on GitHub", "https://github.com/Medical-Event-Data-Standard"],
      ],
    ],
  ];
  return (
    <footer className="footer footer--dark">
      <div className="container container-fluid">
        <div className="row footer__links">
          {cols.map(([title, links]) => (
            <div key={title} className="col footer__col">
              <div className="footer__title">{title}</div>
              <ul className="footer__items clean-list">
                {links
                  .filter(([, url]) => url)
                  .map(([label, url]) => (
                    <li key={label} className="footer__item">
                      {url.startsWith("?") ? (
                        <a
                          href={url}
                          className="footer__link-item"
                          onClick={(e) => {
                            e.preventDefault();
                            navigateTo(url);
                          }}
                        >
                          {label}
                        </a>
                      ) : (
                        <External href={url} className="footer__link-item">
                          {label}
                        </External>
                      )}
                    </li>
                  ))}
                {links.every(([, url]) => !url) && <li className="footer__item footer__soon">Coming soon</li>}
              </ul>
            </div>
          ))}
        </div>
        <div className="footer__bottom text--center">
          <div className="footer__copyright">
            Results from <code>{repo}</code> ({webRef}), loaded {loadedAt ? new Date(loadedAt).toLocaleString() : "…"}, build{" "}
            <code>{__BUILD_INFO__.sha.slice(0, 7)}</code>.{" "}
            <button className="link-button" onClick={onOpenDebug}>
              Debug panel
            </button>
          </div>
        </div>
      </div>
    </footer>
  );
}
