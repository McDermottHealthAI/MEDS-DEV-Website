import { describe, expect, it } from "vitest";
import apiJson from "../fixtures/api.json";
import docsJson from "../fixtures/docs.json";
import { apiSourceUrl, filterApi, findMember, parseApi, sectionTable, sectionTitle, type ApiSection } from "./api";
import { resolveConfig } from "./config";
import { DEFAULT_DOC, groupDocs, isMissing, loadOnce, parseDocs, plainTitle } from "./docs";
import { fixtureFetcher } from "./fixtures";

const REPO = "Medical-Event-Data-Standard/MEDS-DEV";

describe("parseDocs", () => {
  it("reads docs.json into pages keyed by repository path", () => {
    const pages = parseDocs(docsJson);
    expect(pages.get(DEFAULT_DOC)?.title).toBe("MEDS-DEV");
    expect(pages.get("templates/dataset.md")?.markdown).toMatch(/^# Dataset/);
    expect(pages.size).toBe(Object.keys(docsJson).length);
  });
  it("skips malformed entries and rejects a file that is not an object", () => {
    const pages = parseDocs({ "a.md": { path: "a.md", title: "A", markdown: "x" }, "b.md": { title: 3 } });
    expect([...pages.keys()]).toEqual(["a.md"]);
    expect(() => parseDocs([])).toThrow(/not an object/);
  });
  it("falls back to the first heading, then the file name, for a missing title", () => {
    const pages = parseDocs({ "x/y.md": { path: "x/y.md", markdown: "intro\n\n# Real title\n" }, "z.md": { path: "z.md", markdown: "" } });
    expect(pages.get("x/y.md")?.title).toBe("Real title");
    expect(pages.get("z.md")?.title).toBe("z.md");
  });
});

describe("plainTitle", () => {
  it.each([
    ["[New dataset] \\*\\*Add your dataset name here\\*\\*", "[New dataset] Add your dataset name here"],
    ["`MEDS_DEV.web` — website integration", "MEDS_DEV.web — website integration"],
    ["[New result] {task}, {dataset}, {model}", "[New result] {task}, {dataset}, {model}"],
    ["An *emphasized* and __strong__ title", "An emphasized and strong title"],
    ["snake_case_name stays", "snake_case_name stays"],
  ])("%s -> %s", (raw, plain) => {
    expect(plainTitle(raw)).toBe(plain);
  });
});

describe("groupDocs", () => {
  it("groups the sidebar: Home, Contributing, Templates, then MEDS-DEV's packages", () => {
    const groups = groupDocs([...parseDocs(docsJson).values()]);
    expect(groups.map((g) => [g.label, g.pages.map((p) => p.path)])).toEqual([
      ["Home", ["README.md"]],
      ["Contributing", ["CONTRIBUTORS.md"]],
      ["Templates", ["templates/README.md", "templates/dataset.md", "templates/model.md"]],
      ["Evaluation", ["src/MEDS_DEV/evaluation/README.md"]],
      ["Results", ["src/MEDS_DEV/results/README.md"]],
      ["Web", ["src/MEDS_DEV/web/README.md"]],
    ]);
  });
  it("puts pages it does not expect in a group by folder, or Other, at the end", () => {
    const page = (path: string) => ({ path, title: path, markdown: "" });
    const groups = groupDocs([page("docs/guide.md"), page("CHANGELOG.md"), page("src/MEDS_DEV/web/x/README.md"), page("README.md")]);
    expect(groups.map((g) => [g.label, g.pages.map((p) => p.path)])).toEqual([
      ["Home", ["README.md"]],
      ["Web", ["src/MEDS_DEV/web/x/README.md"]],
      ["Docs", ["docs/guide.md"]],
      ["Other", ["CHANGELOG.md"]],
    ]);
  });
});

describe("loadOnce and isMissing", () => {
  it("fetches a URL once, and again after a failure", async () => {
    let calls = 0;
    const fetcher = async () => {
      calls++;
      if (calls === 1) throw new Error("HTTP 404 Not Found");
      return { ok: true };
    };
    const cache = new Map<string, Promise<unknown>>();
    await expect(loadOnce("u", fetcher, cache)).rejects.toThrow("HTTP 404");
    expect(await loadOnce("u", fetcher, cache)).toEqual({ ok: true });
    expect(await loadOnce("u", fetcher, cache)).toEqual({ ok: true });
    expect(calls).toBe(2);
  });
  it("tells a file that is not published yet (404) from other failures", () => {
    expect(isMissing(new Error("HTTP 404 Not Found"))).toBe(true);
    expect(isMissing(new Error("HTTP 500 Internal Server Error"))).toBe(false);
  });
  it("serves both files from the fixtures, at URLs that follow the configured ref", async () => {
    const cfg = resolveConfig("?data=fixtures&ref=my-branch");
    expect(cfg.docsUrl).toBe(`https://raw.githubusercontent.com/${REPO}/my-branch/entities/docs.json`);
    expect(cfg.apiUrl).toBe(`https://raw.githubusercontent.com/${REPO}/my-branch/entities/api.json`);
    expect(resolveConfig("?docs=http://localhost:8000/docs.json").docsUrl).toBe("http://localhost:8000/docs.json");
    const f = fixtureFetcher(cfg);
    expect(parseDocs(await f(cfg.docsUrl)).size).toBeGreaterThan(0);
    expect(parseApi(await f(cfg.apiUrl)).modules.length).toBeGreaterThan(0);
  });
});

describe("api.json helpers", () => {
  const api = parseApi(apiJson);
  const temp = findMember(api, "MEDS_DEV.utils.temp_env")!;
  const section = (kind: string) => temp.docstring!.sections.find((s) => s.kind === kind) as ApiSection;

  it("reads modules sorted by path and rejects a file without modules", () => {
    expect(api.modules.map((m) => m.path)).toEqual(["MEDS_DEV", "MEDS_DEV.results", "MEDS_DEV.utils"]);
    expect(() => parseApi({ package: "x" })).toThrow(/modules/);
  });

  it("finds members by path, nested in classes too", () => {
    expect(findMember(api, "MEDS_DEV.results.Result.to_json")?.signature).toBe("to_json(self) -> str");
    expect(findMember(api, "MEDS_DEV.nope")).toBeUndefined();
  });

  it("titles sections", () => {
    expect(sectionTitle("parameters")).toBe("Parameters");
    expect(sectionTitle("other_parameters")).toBe("Other parameters");
    expect(sectionTitle("something_new")).toBe("Something new");
  });

  it("turns parameters into a name / type / description table", () => {
    const t = sectionTable(section("parameters"))!;
    expect(t.columns).toEqual(["Name", "Type", "Description"]);
    expect(t.rows[0]).toEqual(["cfg", "DictConfig", "The command's configuration; `do_overwrite` forces a rebuild."]);
  });

  it("drops the name column when no item has a name (returns, yields, raises)", () => {
    expect(sectionTable(section("yields"))).toEqual({
      columns: ["Type", "Description"],
      rows: [["tuple[Path, dict[str, str]]", "The environment's directory and its variables."]],
    });
    expect(sectionTable(section("raises"))?.columns).toEqual(["Exception", "Description"]);
  });

  it("drops the type column when no item has one, and is undefined for sections that are not tables", () => {
    expect(sectionTable({ kind: "parameters", items: [{ name: "x", annotation: null, description: "d" }] })?.columns).toEqual(["Name", "Description"]);
    expect(sectionTable(section("examples"))).toBeUndefined();
    expect(sectionTable(section("text"))).toBeUndefined();
  });

  it("links a member's source lines on GitHub", () => {
    expect(apiSourceUrl(REPO, "src/MEDS_DEV/utils.py", 80, 118)).toBe(`https://github.com/${REPO}/blob/main/src/MEDS_DEV/utils.py#L80-L118`);
    expect(apiSourceUrl(REPO, "src/MEDS_DEV/utils.py", 40, 40)).toBe(`https://github.com/${REPO}/blob/main/src/MEDS_DEV/utils.py#L40`);
    expect(apiSourceUrl(REPO, "src/MEDS_DEV/utils.py", null, null)).toBe(`https://github.com/${REPO}/blob/main/src/MEDS_DEV/utils.py`);
  });

  it("filters modules by module or member name, listing the matching members", () => {
    expect(filterApi(api.modules, "").map((m) => [m.module.path, m.members.length])).toEqual([
      ["MEDS_DEV", 0],
      ["MEDS_DEV.results", 0],
      ["MEDS_DEV.utils", 0],
    ]);
    expect(filterApi(api.modules, "json").map((m) => [m.module.path, m.members.map((x) => x.path)])).toEqual([
      ["MEDS_DEV.results", ["MEDS_DEV.results.Result.to_json"]],
    ]);
    expect(filterApi(api.modules, "UTILS").map((m) => m.module.path)).toEqual(["MEDS_DEV.utils"]);
  });
});
