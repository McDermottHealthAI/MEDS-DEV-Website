/**
 * Models' display names: the optional `metadata.display_name` of each `model.yaml` in MEDS-DEV (e.g.
 * "MEDS-Tab (tiny)" for `meds_tab/tiny`), read from `_web/entities/models.json`. They change only what is
 * shown: URLs (`?model=`), colors, sorting and the data stay keyed by the model's key, which is also what
 * MEDS-DEV's commands take. A model without a display name (or not registered at all) shows its key.
 */

const rec = (x: unknown): Record<string, unknown> =>
  typeof x === "object" && x !== null && !Array.isArray(x) ? (x as Record<string, unknown>) : {};

/** `{key: display name}` for every model in a models manifest whose `display_name` is a non-blank string. */
export function modelDisplayNames(manifest: unknown): Map<string, string> {
  const out = new Map<string, string>();
  for (const [key, node] of Object.entries(rec(manifest))) {
    const name = rec(rec(rec(rec(node).data).entity).metadata).display_name;
    if (typeof name === "string" && name.trim()) out.set(key, name.trim());
  }
  return out;
}

/** A function from a model's key to what is shown for it: its display name, else the key itself. */
export function modelLabeler(manifest: unknown): (key: string) => string {
  const names = modelDisplayNames(manifest);
  return (key) => names.get(key) ?? key;
}
