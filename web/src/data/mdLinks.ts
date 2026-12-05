/**
 * Where a link in MEDS-DEV's Markdown should go on this site.
 *
 * MEDS-DEV's READMEs and docs link to each other with paths relative to their own file, as GitHub
 * renders them. Shown here, each relative link is resolved against its file's path in the repository and
 * then sent to the page that shows that file on this site: an entity's README to the entity's page, a
 * docs.json page to the Docs view, and anything else to the file on GitHub. Relative images load from
 * raw.githubusercontent.com. Absolute links and in-page anchors stay as they are.
 */
import type { Registry } from "./types";

export const MEDS_DEV_SRC = "src/MEDS_DEV";
/** Links resolve to files on MEDS-DEV's default branch, as on GitHub. */
export const LINK_REF = "main";

export type EntityFolder = "datasets" | "tasks" | "models";

export interface LinkIndex {
  repo: string;
  /** Entity-manifest keys per kind: `true` for an entity, `false` for a category folder. */
  entities: Record<EntityFolder, Map<string, boolean>>;
  /** Repository paths of the pages in `entities/docs.json`. */
  docs: Set<string>;
}

const rec = (x: unknown): Record<string, unknown> =>
  typeof x === "object" && x !== null && !Array.isArray(x) ? (x as Record<string, unknown>) : {};

const keysOf = (manifest: unknown) =>
  new Map(Object.entries(rec(manifest)).map(([k, v]) => [k, "entity" in rec(rec(v).data)] as [string, boolean]));

/** The index from the entity manifests (`registry.raw`) and the docs.json keys; both may be missing. */
export function linkIndex(repo: string, raw?: Registry["raw"], docs: Iterable<string> = []): LinkIndex {
  return {
    repo,
    entities: { datasets: keysOf(raw?.datasets), tasks: keysOf(raw?.tasks), models: keysOf(raw?.models) },
    docs: new Set(docs),
  };
}

/**
 * `target` resolved against the file `from` (both repository paths), normalized; a leading `/` means the
 * repository root, as on GitHub. A trailing slash is kept. Paths cannot climb above the root.
 */
export function resolveRepoPath(from: string, target: string): string {
  const base = target.startsWith("/") ? [] : from.split("/").slice(0, -1);
  const out = [...base];
  const parts = target.replace(/^\/+/, "").split("/");
  parts.forEach((p, i) => {
    if (p === "..") out.pop();
    else if (p === "." || (p === "" && i < parts.length - 1)) return;
    else out.push(p);
  });
  return out.join("/");
}

export interface ResolvedLink {
  href: string;
  /** Leaves the site (opens in a new tab). */
  external: boolean;
}

const q = encodeURIComponent;
const isDirLike = (path: string) => path === "" || path.endsWith("/") || !/\.[^/]*$/.test(path);
const strip = (path: string) => path.replace(/\/+$/, "");

/** This site's page for a repository path, if it shows that file; `frag` is `#...` or "". */
function sitePage(path: string, frag: string, index: LinkIndex): string | undefined {
  const dir = isDirLike(path);
  const clean = strip(path);
  if (index.docs.has(clean)) return `?view=docs&page=${q(clean)}${frag}`;
  if (dir && index.docs.has(clean ? `${clean}/README.md` : "README.md")) return `?view=docs&page=${q(clean ? `${clean}/README.md` : "README.md")}${frag}`;

  const m = /^src\/MEDS_DEV\/(datasets|tasks|models)(?:\/(.*))?$/.exec(clean);
  if (!m) return undefined;
  const kind = m[1] as EntityFolder;
  const rest = m[2] ?? "";
  const keys = index.entities[kind];
  if (!keys.size) return undefined;

  let key: string;
  if (dir) key = rest;
  else if (/(^|\/)README\.md$/i.test(rest)) key = rest.replace(/\/?README\.md$/i, "");
  else if (kind === "tasks" && rest.endsWith(".yaml") && keys.get(rest.slice(0, -5))) return `?view=task&task=${q(rest.slice(0, -5))}`;
  else return undefined;

  if (key === "") return `?view=${kind}`;
  if (!keys.has(key)) return undefined;
  const isEntity = keys.get(key);
  switch (kind) {
    case "datasets":
      return `?view=dataset&dataset=${q(key)}${frag}`;
    case "tasks": {
      // Task folders are categories; the Tasks view opens the top-level one.
      if (isEntity) return `?view=task&task=${q(key)}`;
      const cat = key.split("/")[0];
      return `?view=tasks&cat=${q(cat)}#category-${cat}`;
    }
    case "models":
      // Models have no page of their own: their cards on the Models view carry these anchors.
      return `?view=models#model-${key}`;
  }
}

/** Where `href`, written in the Markdown file `from` (a repository path), should point on this site. */
export function resolveLink(href: string, from: string, index: LinkIndex, kind: "link" | "image" = "link"): ResolvedLink {
  const h = href.trim();
  if (h === "" || h.startsWith("#")) return { href: h, external: false };
  if (h.startsWith("//") || /^https?:/i.test(h)) return { href: h, external: kind === "link" };
  if (/^[a-z][a-z0-9+.-]*:/i.test(h)) return { href: h, external: false };

  const cut = h.search(/[?#]/);
  const pathPart = cut < 0 ? h : h.slice(0, cut);
  const suffix = cut < 0 ? "" : h.slice(cut);
  const path = resolveRepoPath(from, pathPart);

  if (kind === "image") return { href: `https://raw.githubusercontent.com/${index.repo}/${LINK_REF}/${strip(path)}${suffix}`, external: false };

  const frag = suffix.includes("#") ? suffix.slice(suffix.indexOf("#")) : "";
  const page = sitePage(path, frag, index);
  if (page) return { href: page, external: false };
  const mode = isDirLike(path) ? "tree" : "blob";
  return { href: `https://github.com/${index.repo}/${mode}/${LINK_REF}/${strip(path)}${suffix}`, external: true };
}

/** GitHub's anchor for a heading: lower case, punctuation dropped, spaces to hyphens. */
export function githubSlug(text: string): string {
  return text
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}\p{Pc}\- ]/gu, "")
    .replace(/ /g, "-");
}
