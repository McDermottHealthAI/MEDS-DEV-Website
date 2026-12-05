/**
 * MEDS-DEV's documentation pages, from `_web/entities/docs.json`: the root README and CONTRIBUTORS,
 * `templates/*.md` and the READMEs under `src/MEDS_DEV/` other than the datasets', tasks' and models'
 * (those come with the entity manifests). The file is an object keyed by repository path:
 *
 *   {"README.md": {"path": "README.md", "title": "...", "markdown": "..."}, ...}
 *
 * The Docs and API views load their file only when they open (`loadOnce`), so the rest of the site never
 * waits for them, and a file MEDS-DEV has not published yet (HTTP 404) only affects its own view.
 */
import type { Fetcher } from "./sources";

export interface DocPage {
  /** Path in the MEDS-DEV repository, e.g. `templates/dataset.md`. */
  path: string;
  title: string;
  markdown: string;
}

export const DEFAULT_DOC = "README.md";

const rec = (x: unknown): Record<string, unknown> =>
  typeof x === "object" && x !== null && !Array.isArray(x) ? (x as Record<string, unknown>) : {};

const firstHeading = (md: string) => /^#{1,6}\s+(.+?)\s*#*\s*$/m.exec(md)?.[1];

/** The pages in docs.json by path; entries without Markdown are skipped. */
export function parseDocs(json: unknown): Map<string, DocPage> {
  if (typeof json !== "object" || json === null || Array.isArray(json)) throw new Error("docs.json is not an object keyed by path");
  const pages = new Map<string, DocPage>();
  for (const [key, v] of Object.entries(json)) {
    const e = rec(v);
    if (typeof e.markdown !== "string") continue;
    const title = typeof e.title === "string" && e.title.trim() ? e.title : (firstHeading(e.markdown) ?? key);
    pages.set(key, { path: key, title, markdown: e.markdown });
  }
  return pages;
}

/**
 * A title as plain text. docs.json's titles are the raw heading text, so they may hold Markdown escapes
 * and emphasis (`[New dataset] \\*\\*Add your dataset name here\\*\\*`).
 */
export function plainTitle(title: string): string {
  return title
    .replace(/\\([!-/:-@[-`{-~])/g, "$1")
    .replace(/(\*\*|__)(.+?)\1/g, "$2")
    .replace(/(^|\W)[*_](\S(?:.*?\S)?)[*_](?=\W|$)/g, "$1$2")
    .replace(/`([^`]*)`/g, "$1")
    .trim();
}

export interface DocGroup {
  label: string;
  pages: DocPage[];
}

const words = (s: string) => s.replace(/[_-]+/g, " ").replace(/^./, (c) => c.toUpperCase());

/** Sidebar groups: Home, Contributing, Templates, MEDS-DEV's packages, other folders, then Other. */
export function groupDocs(pages: DocPage[]): DocGroup[] {
  const groups = new Map<string, { rank: number; pages: DocPage[] }>();
  const add = (label: string, rank: number, p: DocPage) => {
    const g = groups.get(label) ?? { rank, pages: [] };
    g.pages.push(p);
    groups.set(label, g);
  };
  for (const p of pages) {
    const pkg = /^src\/MEDS_DEV\/([^/]+)\//.exec(p.path);
    if (p.path === DEFAULT_DOC) add("Home", 0, p);
    else if (p.path === "CONTRIBUTORS.md") add("Contributing", 1, p);
    else if (p.path.startsWith("templates/")) add("Templates", 2, p);
    else if (pkg) add(words(pkg[1]), 3, p);
    else if (p.path.includes("/")) add(words(p.path.split("/")[0]), 4, p);
    else add("Other", 5, p);
  }
  // Within a group, a folder's README comes first, then the other pages by path.
  const order = (p: DocPage) => [/(^|\/)README\.md$/i.test(p.path) ? 0 : 1, p.path] as const;
  return [...groups]
    .sort(([la, a], [lb, b]) => a.rank - b.rank || la.localeCompare(lb))
    .map(([label, g]) => ({
      label,
      pages: g.pages.sort((a, b) => {
        const [ra, pa] = order(a);
        const [rb, pb] = order(b);
        return ra - rb || pa.localeCompare(pb);
      }),
    }));
}

/** Files fetched for the Docs and API views: each URL once per page load (a failure is retried). */
const loaded = new Map<string, Promise<unknown>>();

export function loadOnce(url: string, fetcher: Fetcher, cache: Map<string, Promise<unknown>> = loaded): Promise<unknown> {
  let p = cache.get(url);
  if (!p) {
    p = fetcher(url).catch((e: unknown) => {
      cache.delete(url);
      throw e;
    });
    cache.set(url, p);
  }
  return p;
}

/** The file is not on `_web` (yet): MEDS-DEV publishes it once its generator is merged. */
export const isMissing = (e: Error) => /\bHTTP 404\b/.test(e.message);
