/**
 * MEDS-DEV's Python API reference, from `_web/entities/api.json`:
 *
 *   {"package": "MEDS_DEV", "modules": [Module, ...]}            modules sorted by path
 *   Module    = {kind: "module", path, file, docstring, members}
 *   Member    = {kind: "class" | "function" | "attribute", name, path, lineno, endlineno, signature,
 *                docstring, members}                              members: a class's; [] otherwise
 *   Docstring = {sections: Section[]}                             text and descriptions are Markdown
 */
import { LINK_REF } from "./mdLinks";

export interface ApiItem {
  name: string | null;
  annotation: string | null;
  description: string;
}

export type ApiTableKind = "parameters" | "other_parameters" | "attributes" | "raises" | "returns" | "yields" | "receives" | "warns";

export type ApiSection =
  | { kind: "text"; text: string }
  | { kind: ApiTableKind; items: ApiItem[] }
  | { kind: "examples"; items: { kind: "text" | "code"; text: string }[] }
  | { kind: "admonition"; title: string; text: string };

export interface ApiDocstring {
  sections: ApiSection[];
}

export interface ApiMember {
  kind: "class" | "function" | "attribute";
  name: string;
  path: string;
  lineno: number | null;
  endlineno: number | null;
  signature: string;
  docstring: ApiDocstring | null;
  members: ApiMember[];
}

export interface ApiModule {
  kind: "module";
  path: string;
  file: string;
  docstring: ApiDocstring | null;
  members: ApiMember[];
}

export interface ApiPackage {
  package: string;
  modules: ApiModule[];
}

/** api.json, checked only as far as the page relies on it (a `modules` list, sorted by path here). */
export function parseApi(json: unknown): ApiPackage {
  const o = (typeof json === "object" && json !== null ? json : {}) as Partial<ApiPackage>;
  if (!Array.isArray(o.modules)) throw new Error("api.json has no modules list");
  const modules = o.modules
    .filter((m): m is ApiModule => typeof m?.path === "string")
    .map((m) => ({ ...m, members: Array.isArray(m.members) ? m.members : [] }))
    .sort((a, b) => a.path.localeCompare(b.path));
  return { package: typeof o.package === "string" ? o.package : "", modules };
}

/** Every member of a module, class members after their class, depth first. */
export function allMembers(members: ApiMember[]): ApiMember[] {
  return members.flatMap((m) => [m, ...allMembers(m.members ?? [])]);
}

export function findMember(api: ApiPackage, path: string): ApiMember | undefined {
  for (const mod of api.modules) {
    const hit = allMembers(mod.members).find((m) => m.path === path);
    if (hit) return hit;
  }
  return undefined;
}

const TITLES: Record<string, string> = { other_parameters: "Other parameters" };

export const sectionTitle = (kind: string) => TITLES[kind] ?? kind.replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase());

export interface SectionTable {
  columns: string[];
  rows: string[][];
}

/** A parameters-like section as a table, without a name or type column that no item fills. */
export function sectionTable(section: ApiSection): SectionTable | undefined {
  if (section.kind === "text" || section.kind === "examples" || section.kind === "admonition" || !Array.isArray(section.items)) return undefined;
  const items = section.items;
  const hasName = items.some((i) => i.name);
  const hasType = items.some((i) => i.annotation);
  const typeLabel = section.kind === "raises" || section.kind === "warns" ? (section.kind === "raises" ? "Exception" : "Warning") : "Type";
  const columns = [...(hasName ? ["Name"] : []), ...(hasType ? [typeLabel] : []), "Description"];
  const rows = items.map((i) => [...(hasName ? [i.name ?? ""] : []), ...(hasType ? [i.annotation ?? ""] : []), i.description ?? ""]);
  return { columns, rows };
}

/** The member's lines in its file on GitHub (MEDS-DEV's default branch). */
export function apiSourceUrl(repo: string, file: string, lineno: number | null, endlineno: number | null): string {
  const base = `https://github.com/${repo}/blob/${LINK_REF}/${file}`;
  if (!lineno) return base;
  return endlineno && endlineno !== lineno ? `${base}#L${lineno}-L${endlineno}` : `${base}#L${lineno}`;
}

export interface ApiMatch {
  module: ApiModule;
  /** Members whose name matches the query (none without a query). */
  members: ApiMember[];
}

/** Modules whose path, or one of whose members' names, contains `query` (case ignored). */
export function filterApi(modules: ApiModule[], query: string): ApiMatch[] {
  const q = query.trim().toLowerCase();
  if (!q) return modules.map((module) => ({ module, members: [] }));
  return modules.flatMap((module) => {
    const members = allMembers(module.members).filter((m) => m.name.toLowerCase().includes(q));
    return module.path.toLowerCase().includes(q) || members.length ? [{ module, members }] : [];
  });
}
