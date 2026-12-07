import { useCallback, useEffect, useState } from "react";
import { CONFIG_PARAMS } from "./data/config";

export function readParam(name: string): string | null {
  return new URLSearchParams(location.search).get(name);
}

export function writeParams(update: Record<string, string | null>) {
  const q = new URLSearchParams(location.search);
  for (const [k, v] of Object.entries(update)) {
    if (v === null) q.delete(k);
    else q.set(k, v);
  }
  const s = q.toString();
  history.replaceState(null, "", `${location.pathname}${s ? `?${s}` : ""}${location.hash}`);
}

/** Fired after `navigateTo` changes the URL, so every `useQueryState` reads it again. */
const NAVIGATE = "meds-dev:navigate";

/** View state lives in the query string, so a link reproduces exactly what you were looking at. */
export function useQueryState(name: string, initial: string): [string, (v: string) => void] {
  const [value, setValue] = useState(() => readParam(name) ?? initial);
  // A link inside the page (`navigateTo`) or the browser's back and forward buttons change the URL.
  useEffect(() => {
    const sync = () => setValue(readParam(name) ?? initial);
    window.addEventListener(NAVIGATE, sync);
    window.addEventListener("popstate", sync);
    return () => {
      window.removeEventListener(NAVIGATE, sync);
      window.removeEventListener("popstate", sync);
    };
  }, [name, initial]);
  const set = useCallback(
    (v: string) => {
      setValue(v);
      writeParams({ [name]: v === initial ? null : v });
    },
    [name, initial],
  );
  return [value, set];
}

/**
 * Opens a link to this site (`?view=docs&page=...#anchor`) without reloading the page: the URL is pushed
 * to the history (the back button returns), every `useQueryState` rereads it, and the page scrolls to the
 * anchor, or to the top without one. Data parameters (`?data=fixtures`, `?ref=...`) are kept.
 */
export function navigateTo(href: string) {
  const url = new URL(href, location.href);
  const current = new URLSearchParams(location.search);
  for (const k of CONFIG_PARAMS) {
    const v = current.get(k);
    if (v !== null && !url.searchParams.has(k)) url.searchParams.set(k, v);
  }
  history.pushState(null, "", `${url.pathname}${url.search}${url.hash}`);
  window.dispatchEvent(new Event(NAVIGATE));
  if (url.hash) scrollToHash(url.hash);
  else window.scrollTo({ top: 0 });
}

/** A view's parameters, e.g. `{ view: "task", task: "mortality/..." }`; empty values are left out. */
export type ViewParams = Record<string, string | undefined>;

/**
 * The query string for another view: only the data parameters (`?data=fixtures`, `?ref=...`) of
 * `current` survive, so the previous view's settings (leaderboard view, filters, ...) do not leak into
 * the new view's address.
 */
export function viewSearch(current: string, params: ViewParams): string {
  const from = new URLSearchParams(current);
  const q = new URLSearchParams();
  for (const k of CONFIG_PARAMS) {
    const v = from.get(k);
    if (v !== null) q.set(k, v);
  }
  for (const [k, v] of Object.entries(params)) if (v) q.set(k, v);
  const s = q.toString();
  return s ? `?${s}` : "";
}

/** A link to another view of this site that keeps the data parameters (for new tabs and copying). */
export function viewHref(params: ViewParams): string {
  return `${location.pathname}${viewSearch(location.search, params)}`;
}

/**
 * Opens another view in place: a clean address (see `viewSearch`) pushed to the history, so the
 * back button returns; every `useQueryState` rereads it.
 */
export function openView(params: ViewParams) {
  history.pushState(null, "", viewHref(params));
  window.dispatchEvent(new Event(NAVIGATE));
  window.scrollTo({ top: 0 });
}

/**
 * Scrolls to the element a `#hash` names, waiting up to `timeoutMs` for it to appear (views load their
 * content after they open). Headings in rendered Markdown carry GitHub's `user-content-` prefix.
 */
export function scrollToHash(hash = location.hash, timeoutMs = 4000) {
  let id = hash.replace(/^#/, "");
  try {
    id = decodeURIComponent(id);
  } catch {
    /* not percent-encoded */
  }
  if (!id) return;
  const t0 = performance.now();
  const tick = () => {
    const el = document.getElementById(id) ?? document.getElementById(`user-content-${id}`);
    if (el) el.scrollIntoView();
    else if (performance.now() - t0 < timeoutMs) requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}
