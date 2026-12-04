import { useCallback, useState } from "react";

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

/** View state lives in the query string, so a link reproduces exactly what you were looking at. */
export function useQueryState(name: string, initial: string): [string, (v: string) => void] {
  const [value, setValue] = useState(() => readParam(name) ?? initial);
  const set = useCallback(
    (v: string) => {
      setValue(v);
      writeParams({ [name]: v === initial ? null : v });
    },
    [name, initial],
  );
  return [value, set];
}
