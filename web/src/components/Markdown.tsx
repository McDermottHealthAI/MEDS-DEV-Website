import { createContext, useContext, useEffect, useMemo, useState, type MouseEvent, type ReactNode } from "react";
import { DEFAULT_REPO, type DataConfig } from "../data/config";
import { parseDocs } from "../data/docs";
import { linkIndex, type LinkIndex } from "../data/mdLinks";
import type { RepoFile } from "../data/tasks";
import type { Registry } from "../data/types";
import { navigateTo, scrollToHash } from "../queryState";
import { EditLink, ViewLink } from "./FileLinks";
import { useWebJson } from "./useWebJson";

/** What Markdown needs from the app to point links at this site: the config and the entity manifests. */
export interface MarkdownSite {
  cfg: DataConfig;
  raw?: Registry["raw"];
}

export const MarkdownContext = createContext<MarkdownSite | null>(null);

/** The renderer (marked + DOMPurify) loads with the first Markdown shown, so other pages never pay for it. */
type Renderer = typeof import("./markdownRender");
let renderer: Renderer | undefined;
let loading: Promise<Renderer> | undefined;
function useRenderer(): Renderer | undefined {
  const [mod, setMod] = useState(renderer);
  useEffect(() => {
    if (mod) return;
    let live = true;
    loading ??= import("./markdownRender").then((m) => (renderer = m));
    loading.then((m) => live && setMod(m));
    return () => {
      live = false;
    };
  }, [mod]);
  return mod;
}

/** docs.json's paths, parsed once per loaded file (every Markdown instance asks). */
const parsedKeys = new WeakMap<object, string[]>();
const docsKeys = (json: unknown) => {
  if (typeof json !== "object" || json === null) return [...parseDocs(json).keys()];
  let keys = parsedKeys.get(json);
  if (!keys) parsedKeys.set(json, (keys = [...parseDocs(json).keys()]));
  return keys;
};

/** The link index: entity manifests from the app, and docs.json's pages once loaded (else GitHub links). */
function useLinkIndex(): LinkIndex {
  const site = useContext(MarkdownContext);
  const docs = useWebJson(site?.cfg ?? null, site?.cfg.docsUrl ?? null, docsKeys);
  const keys = docs.state === "ok" ? docs.data : undefined;
  return useMemo(() => {
    // Shared by every Markdown on the page (the API view shows hundreds).
    if (!lastIndex || lastIndex.site !== site || lastIndex.keys !== keys)
      lastIndex = { site, keys, index: linkIndex(site?.cfg.repo ?? DEFAULT_REPO, site?.raw, keys ?? []) };
    return lastIndex.index;
  }, [site, keys]);
}
let lastIndex: { site: MarkdownSite | null; keys: string[] | undefined; index: LinkIndex } | undefined;

/** Rendered Markdown from the MEDS-DEV file `source`. Links to this site open without reloading it. */
export function Markdown({ text, source, className = "" }: { text: string; source: string; className?: string }) {
  const index = useLinkIndex();
  const r = useRenderer();
  const html = useMemo(() => (r ? r.renderMarkdown(text, source, index) : ""), [r, text, source, index]);
  const onClick = (e: MouseEvent<HTMLDivElement>) => {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    const a = (e.target as Element).closest("a");
    const href = a?.getAttribute("href") ?? "";
    if (href.startsWith("?")) {
      e.preventDefault();
      navigateTo(href);
    } else if (href.startsWith("#") && href.length > 1) {
      e.preventDefault();
      history.pushState(null, "", href);
      scrollToHash(href);
    }
  };
  // The HTML is sanitized by DOMPurify in renderMarkdown.
  if (!r) return <p className="muted small">Loading…</p>;
  return <div className={`markdown md ${className}`} onClick={onClick} dangerouslySetInnerHTML={{ __html: html }} />;
}

/** A README in a fold, rendered once opened, with links to read and edit it on GitHub. */
export function ReadmeDetails({ file, text, label = "README" }: { file: RepoFile; text: string; label?: ReactNode }) {
  const [opened, setOpened] = useState(false);
  return (
    <details className="disclosure" onToggle={(e) => e.currentTarget.open && setOpened(true)}>
      <summary>
        <strong>{label}</strong> <code>{file.path}</code>
      </summary>
      <div className="disclosure__body">
        <div className="file-actions">
          <ViewLink file={file} />
          <EditLink file={file} />
        </div>
        {opened && <Markdown text={text} source={file.path} className="md--embedded" />}
      </div>
    </details>
  );
}
