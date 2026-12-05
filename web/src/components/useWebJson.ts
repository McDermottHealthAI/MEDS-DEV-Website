import { useEffect, useMemo, useState } from "react";
import type { DataConfig } from "../data/config";
import { loadOnce } from "../data/docs";
import { fixtureFetcher } from "../data/fixtures";
import { httpFetcher } from "../data/sources";

export type WebJson<T> = { state: "loading" } | { state: "ok"; data: T } | { state: "error"; error: Error };

/**
 * A `_web` file that only one view needs (docs.json, api.json), fetched once per page load when the view
 * first asks for it, through the same fetcher as the other sources (the fixtures with `?data=fixtures`).
 * `parse` turns the JSON into what the view uses; a parse error is reported like a failed fetch. Without a
 * `cfg` or `url` nothing is fetched (it stays "loading").
 */
export function useWebJson<T>(cfg: DataConfig | null, url: string | null, parse: (json: unknown) => T): WebJson<T> {
  const [res, setRes] = useState<{ url: string; json: unknown } | { url: string; error: Error } | null>(null);
  useEffect(() => {
    if (!cfg || !url) return;
    let live = true;
    const fetcher = cfg.fixtures ? fixtureFetcher(cfg, 150) : httpFetcher;
    loadOnce(url, fetcher).then(
      (json) => live && setRes({ url, json }),
      (error: Error) => {
        console.warn(`[meds-dev] loading ${url} failed:`, error);
        if (live) setRes({ url, error });
      },
    );
    return () => {
      live = false;
    };
  }, [cfg, url]);
  return useMemo((): WebJson<T> => {
    if (!res || res.url !== url) return { state: "loading" };
    if ("error" in res) return { state: "error", error: res.error };
    try {
      return { state: "ok", data: parse(res.json) };
    } catch (e) {
      return { state: "error", error: e as Error };
    }
  }, [res, url, parse]);
}
