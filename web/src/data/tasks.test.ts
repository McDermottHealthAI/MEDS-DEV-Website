import { describe, expect, it } from "vitest";
import { resolveConfig } from "./config";
import { fixtureFetcher, fixtureTextFetcher } from "./fixtures";
import { loadAll } from "./sources";
import {
  embeddedConfigYaml,
  entityReadme,
  fetchText,
  newTaskUrl,
  parseMarkdownTable,
  taskFigureUrls,
  taskFiles,
  taskReadmes,
  taskContacts,
  taskLabel,
  taskResultSummary,
} from "./tasks";
import type { ResultRow } from "./types";

const REPO = "Medical-Event-Data-Standard/MEDS-DEV";
const TASK = "mortality/in_icu/first_24h";

describe("taskFiles", () => {
  it("derives the config's path, raw, GitHub and edit URLs on main", () => {
    expect(taskFiles(REPO, TASK)).toEqual({
      path: "src/MEDS_DEV/tasks/mortality/in_icu/first_24h.yaml",
      raw: `https://raw.githubusercontent.com/${REPO}/main/src/MEDS_DEV/tasks/mortality/in_icu/first_24h.yaml`,
      blob: `https://github.com/${REPO}/blob/main/src/MEDS_DEV/tasks/mortality/in_icu/first_24h.yaml`,
      edit: `https://github.com/${REPO}/edit/main/src/MEDS_DEV/tasks/mortality/in_icu/first_24h.yaml`,
    });
  });
});

describe("taskFigureUrls", () => {
  it("points at Taskviz's output on the _web branch (task_figures/<task>/...)", () => {
    const u = taskFigureUrls(resolveConfig(""), TASK);
    const base = `https://raw.githubusercontent.com/${REPO}/_web/task_figures/${TASK}`;
    expect(u).toEqual({
      figure: `${base}/figure-light.svg`,
      windows: `${base}/windows.md`,
      predicates: `${base}/predicates.md`,
      script: {
        path: "src/MEDS_DEV/web/task_figures.py",
        raw: `https://raw.githubusercontent.com/${REPO}/main/src/MEDS_DEV/web/task_figures.py`,
        blob: `https://github.com/${REPO}/blob/main/src/MEDS_DEV/web/task_figures.py`,
        edit: `https://github.com/${REPO}/edit/main/src/MEDS_DEV/web/task_figures.py`,
      },
    });
  });
  it("follows ?ref= and ?repo= like the other _web files", () => {
    expect(taskFigureUrls(resolveConfig("?repo=me/fork&ref=preview"), TASK).figure).toBe(
      `https://raw.githubusercontent.com/me/fork/preview/task_figures/${TASK}/figure-light.svg`,
    );
  });
});

describe("taskReadmes", () => {
  const manifest = {
    mortality: { name: "mortality", children: [], data: { type: "task", readme: "# Mortality\n" } },
    "mortality/in_icu": { name: "mortality/in_icu", children: [TASK], data: { type: "task" } },
    [TASK]: { name: TASK, children: [], data: { type: "task", entity: { metadata: {} } } },
  };
  it("lists the READMEs of the task's folders that have one, nearest first, with edit links", () => {
    expect(taskReadmes(manifest, REPO, TASK)).toEqual([
      {
        folder: "mortality",
        text: "# Mortality\n",
        path: "src/MEDS_DEV/tasks/mortality/README.md",
        raw: `https://raw.githubusercontent.com/${REPO}/main/src/MEDS_DEV/tasks/mortality/README.md`,
        blob: `https://github.com/${REPO}/blob/main/src/MEDS_DEV/tasks/mortality/README.md`,
        edit: `https://github.com/${REPO}/edit/main/src/MEDS_DEV/tasks/mortality/README.md`,
      },
    ]);
  });
  it("is empty for an unknown task or a missing manifest", () => {
    expect(taskReadmes(manifest, REPO, "nope/x")).toEqual([]);
    expect(taskReadmes(undefined, REPO, TASK)).toEqual([]);
  });
});

describe("embeddedConfigYaml", () => {
  it("serializes the config the entity manifest embeds", () => {
    const manifest = { [TASK]: { data: { entity: { trigger: "icu_admission", predicates: { death: { code: "MEDS_DEATH" } } } } } };
    expect(embeddedConfigYaml(manifest, TASK)).toBe("trigger: icu_admission\npredicates:\n  death:\n    code: MEDS_DEATH\n");
  });
  it("is undefined when the manifest has no entity for the task", () => {
    expect(embeddedConfigYaml({}, TASK)).toBeUndefined();
    expect(embeddedConfigYaml(undefined, TASK)).toBeUndefined();
  });
});

describe("taskContacts", () => {
  it("reads metadata.contacts, skipping entries without a name or username", () => {
    const manifest = {
      [TASK]: { data: { entity: { metadata: { contacts: [{ name: "A", github_username: "a" }, { github_username: "b" }, {}, "x"] } } } },
    };
    expect(taskContacts(manifest, TASK)).toEqual([
      { name: "A", github_username: "a" },
      { name: undefined, github_username: "b" },
    ]);
    expect(taskContacts({}, TASK)).toEqual([]);
  });
});

describe("newTaskUrl", () => {
  it("opens GitHub's new-file page in the tasks folder with a template", () => {
    const u = new URL(newTaskUrl(REPO, "mortality"));
    expect(`${u.origin}${u.pathname}`).toBe(`https://github.com/${REPO}/new/main/src/MEDS_DEV/tasks`);
    expect(u.searchParams.get("filename")).toBe("mortality/my_new_task.yaml");
    const value = u.searchParams.get("value") ?? "";
    expect(value).toMatch(/^metadata:/);
    expect(value).toMatch(/supported_datasets:/);
    expect(value).toMatch(/windows:/);
  });
  it("starts a new category folder without one", () => {
    expect(new URL(newTaskUrl(REPO)).searchParams.get("filename")).toBe("my_category/my_new_task.yaml");
  });
});

describe("parseMarkdownTable", () => {
  it("reads Taskviz's pipe tables, unescaping \\| and dropping the alignment row", () => {
    const md = [
      "| Window | From | To | Requires | Role |",
      "|:---|:---|---:|---|---|",
      "| input | start of record | trigger + 24h | | input |",
      "| gap | trigger | start + 48h | `icu_admission` \\| `death`: none | |",
      "",
    ].join("\n");
    expect(parseMarkdownTable(md)).toEqual({
      header: ["Window", "From", "To", "Requires", "Role"],
      rows: [
        ["input", "start of record", "trigger + 24h", "", "input"],
        ["gap", "trigger", "start + 48h", "`icu_admission` | `death`: none", ""],
      ],
    });
  });
  it("undoes Markdown backslash escapes (as a formatter like mdformat writes them)", () => {
    expect(parseMarkdownTable("| To |\n| --- |\n| trigger + 24h\\] |\n")?.rows).toEqual([["trigger + 24h]"]]);
  });
  it("is undefined for text without a table", () => {
    expect(parseMarkdownTable("no table here")).toBeUndefined();
    expect(parseMarkdownTable("")).toBeUndefined();
  });
});

describe("taskResultSummary", () => {
  const row = (dataset: string, model: string, source: ResultRow["source"], task = TASK) =>
    ({ dataset, model, source, task, isDemo: false }) as ResultRow;
  it("counts results per dataset and model, accepted apart from pending and local", () => {
    const rows = [
      row("MIMIC-IV", "b", "accepted"),
      row("MIMIC-IV", "a", "accepted"),
      row("MIMIC-IV", "a", "accepted"),
      row("MIMIC-IV", "c", "pending"),
      row("eICU", "a", "local"),
      row("MIMIC-IV", "a", "accepted", "other/task"),
    ];
    expect(taskResultSummary(rows, TASK)).toEqual([
      { dataset: "MIMIC-IV", accepted: 3, pending: 1, local: 0, models: [{ model: "a", n: 2 }, { model: "b", n: 1 }, { model: "c", n: 1 }] },
      { dataset: "eICU", accepted: 0, pending: 0, local: 1, models: [{ model: "a", n: 1 }] },
    ]);
  });
});

describe("fetchText", () => {
  it("returns the body of a successful response", async () => {
    const f = async () => new Response("a: 1\n");
    expect(await fetchText("u", { fetch: f })).toBe("a: 1\n");
  });
  it("says what failed: HTTP status or a timeout", async () => {
    await expect(fetchText("u", { fetch: async () => new Response("", { status: 404, statusText: "Not Found" }) })).rejects.toThrow(
      "HTTP 404 Not Found",
    );
    await expect(fetchText("u", { fetch: () => new Promise<Response>(() => {}), timeoutMs: 10 })).rejects.toThrow(/timed out/);
  });
});

describe("fixtures for the task page", () => {
  it("serve a config, figure tables and a README for mortality/in_icu/first_24h offline", async () => {
    const cfg = resolveConfig("?data=fixtures");
    const text = fixtureTextFetcher();
    const config = await text(taskFiles(cfg.repo, TASK).raw);
    expect(config).toMatch(/^# SYNTHETIC/);
    expect(config).toMatch(/trigger: icu_admission/);
    const u = taskFigureUrls(cfg, TASK);
    expect(parseMarkdownTable(await text(u.windows))?.header[0]).toBe("Window");
    expect(parseMarkdownTable(await text(u.predicates))?.header[0]).toBe("Predicate");
    await expect(text(taskFiles(cfg.repo, "abnormal_lab/cbc/anemia/first_24h").raw)).rejects.toThrow(/No fixture/);

    const { registry } = await loadAll(cfg, { fetcher: fixtureFetcher(cfg), dropped: [], devServer: true });
    expect(taskReadmes(registry.raw?.tasks, cfg.repo, TASK).map((r) => r.folder)).toEqual(["mortality/in_icu"]);
  });
});

describe("taskLabel", () => {
  it("reads a task path as words within its category, without arrows", () => {
    expect(taskLabel("abnormal_lab/cbc/anemia/first_24h")).toBe("cbc / anemia (first 24h)");
    expect(taskLabel("mortality/in_icu/first_24h")).toBe("in icu (first 24h)");
    expect(taskLabel("readmission/30d")).toBe("30d");
    expect(taskLabel("single")).toBe("single");
  });
});

describe("entityReadme", () => {
  const manifest = { "meds_tab": { data: { readme: "# MEDS-Tab" } }, "meds_tab/tiny": { data: { entity: {}, readme: "" } } };
  it("returns the embedded README with its file in MEDS-DEV", () => {
    expect(entityReadme(manifest, "models", REPO, "meds_tab")).toMatchObject({
      folder: "meds_tab",
      text: "# MEDS-Tab",
      path: "src/MEDS_DEV/models/meds_tab/README.md",
      edit: `https://github.com/${REPO}/edit/main/src/MEDS_DEV/models/meds_tab/README.md`,
    });
  });
  it("is undefined for an empty or missing README", () => {
    expect(entityReadme(manifest, "models", REPO, "meds_tab/tiny")).toBeUndefined();
    expect(entityReadme(undefined, "datasets", REPO, "MIMIC-IV")).toBeUndefined();
  });
});
