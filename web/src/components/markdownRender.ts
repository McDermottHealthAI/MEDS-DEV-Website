import DOMPurify from "dompurify";
import { Marked } from "marked";
import markedAlert from "marked-alert";
import { githubSlug, resolveLink, type LinkIndex } from "../data/mdLinks";

/** GitHub-flavored Markdown (tables, task lists, autolinks) plus GitHub's alerts (`> [!NOTE]`). */
const marked = new Marked({ gfm: true }, markedAlert());

/**
 * Markdown from the MEDS-DEV file at repository path `source`, as sanitized HTML: links and images are
 * pointed at this site or GitHub (`resolveLink`), links leaving the site open in a new tab, and headings
 * get GitHub's anchors (`user-content-<slug>`, so they cannot clash with the page's own ids).
 */
export function renderMarkdown(text: string, source: string, index: LinkIndex): string {
  const html = marked.parse(text, { async: false }) as string;
  const slugs = new Map<string, number>();
  DOMPurify.addHook("afterSanitizeAttributes", (node) => {
    if (!(node instanceof Element)) return;
    const tag = node.tagName;
    if (tag === "A" && node.hasAttribute("href")) {
      const r = resolveLink(node.getAttribute("href") ?? "", source, index);
      node.setAttribute("href", r.href);
      if (r.external) {
        node.setAttribute("target", "_blank");
        node.setAttribute("rel", "noreferrer");
      }
    } else if (tag === "IMG" && node.hasAttribute("src")) {
      node.setAttribute("src", resolveLink(node.getAttribute("src") ?? "", source, index, "image").href);
      node.setAttribute("loading", "lazy");
    } else if (/^H[1-6]$/.test(tag)) {
      const base = githubSlug(node.textContent ?? "");
      const n = slugs.get(base) ?? 0;
      slugs.set(base, n + 1);
      node.setAttribute("id", `user-content-${n ? `${base}-${n}` : base}`);
    }
  });
  try {
    return DOMPurify.sanitize(html);
  } finally {
    DOMPurify.removeHook("afterSanitizeAttributes");
  }
}
