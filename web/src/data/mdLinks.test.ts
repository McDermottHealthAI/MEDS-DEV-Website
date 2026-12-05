import { describe, expect, it } from "vitest";
import datasets from "../fixtures/entities_datasets.json";
import models from "../fixtures/entities_models.json";
import tasks from "../fixtures/entities_tasks.json";
import { githubSlug, linkIndex, resolveLink, resolveRepoPath } from "./mdLinks";

const REPO = "Medical-Event-Data-Standard/MEDS-DEV";
const GH = `https://github.com/${REPO}`;
const RAW = `https://raw.githubusercontent.com/${REPO}/main`;
const DOCS = ["README.md", "CONTRIBUTORS.md", "templates/dataset.md", "src/MEDS_DEV/evaluation/README.md"];
const index = linkIndex(REPO, { datasets, tasks, models }, DOCS);

const DS = "src/MEDS_DEV/datasets/EHRShot/README.md";
const TASK_README = "src/MEDS_DEV/tasks/mortality/in_icu/README.md";
const MODEL = "src/MEDS_DEV/models/meds_tab/tiny/README.md";
const MODEL_CAT = "src/MEDS_DEV/models/meds_tab/README.md";

describe("resolveRepoPath", () => {
  it.each([
    ["README.md", "CONTRIBUTORS.md", "CONTRIBUTORS.md"],
    ["README.md", "./src/MEDS_DEV/", "src/MEDS_DEV/"],
    [DS, "../MIMIC-IV/README.md", "src/MEDS_DEV/datasets/MIMIC-IV/README.md"],
    [MODEL_CAT, "tiny/", "src/MEDS_DEV/models/meds_tab/tiny/"],
    [DS, "/CONTRIBUTORS.md", "CONTRIBUTORS.md"],
    ["README.md", "../../outside.md", "outside.md"],
  ])("from %s, %s -> %s", (from, target, out) => {
    expect(resolveRepoPath(from, target)).toBe(out);
  });
});

describe("resolveLink", () => {
  // [case, source file, href, expected href, opens in a new tab]
  const cases: [string, string, string, string, boolean][] = [
    // Left alone.
    ["an anchor", DS, "#access-requirements", "#access-requirements", false],
    ["an https link", DS, "https://physionet.org/x", "https://physionet.org/x", true],
    ["a protocol-relative link", DS, "//example.org/x", "//example.org/x", true],
    ["a mailto link", "README.md", "mailto:a@b.org", "mailto:a@b.org", false],
    // Entity READMEs and folders -> the entity's page on this site.
    ["a dataset README", DS, "../MIMIC-IV/README.md", "?view=dataset&dataset=MIMIC-IV", false],
    ["a dataset README with an anchor", DS, "../MIMIC-IV/README.md#access", "?view=dataset&dataset=MIMIC-IV#access", false],
    ["a dataset folder", "README.md", "src/MEDS_DEV/datasets/eICU/", "?view=dataset&dataset=eICU", false],
    ["a dataset folder without a slash", "README.md", "src/MEDS_DEV/datasets/eICU", "?view=dataset&dataset=eICU", false],
    ["the datasets folder", "README.md", "src/MEDS_DEV/datasets/", "?view=datasets", false],
    ["a task config", TASK_README, "first_24h.yaml", "?view=task&task=mortality%2Fin_icu%2Ffirst_24h", false],
    ["a task category README", TASK_README, "../README.md", "?view=tasks&cat=mortality#category-mortality", false],
    ["a task sub-category folder", "README.md", "src/MEDS_DEV/tasks/mortality/in_icu/", "?view=tasks&cat=mortality#category-mortality", false],
    ["the tasks README", "README.md", "src/MEDS_DEV/tasks/README.md", "?view=tasks", false],
    ["a model README", MODEL_CAT, "tiny/README.md", "?view=models#model-meds_tab/tiny", false],
    ["a model folder", MODEL_CAT, "tiny/", "?view=models#model-meds_tab/tiny", false],
    ["a model category README", MODEL, "../README.md", "?view=models#model-meds_tab", false],
    // docs.json pages -> the Docs view.
    ["a doc", DS, "../../../../CONTRIBUTORS.md", "?view=docs&page=CONTRIBUTORS.md", false],
    ["a doc with an anchor", "README.md", "./CONTRIBUTORS.md#testing", "?view=docs&page=CONTRIBUTORS.md#testing", false],
    ["a template", "CONTRIBUTORS.md", "templates/dataset.md", "?view=docs&page=templates%2Fdataset.md", false],
    ["a doc's folder", "README.md", "src/MEDS_DEV/evaluation/", "?view=docs&page=src%2FMEDS_DEV%2Fevaluation%2FREADME.md", false],
    ["a root-relative doc", MODEL, "/README.md", "?view=docs&page=README.md", false],
    // Anything else -> the file on GitHub (main).
    ["another file", MODEL_CAT, "../../utils.py", `${GH}/blob/main/src/MEDS_DEV/utils.py`, true],
    ["a file with a line anchor", "README.md", "src/MEDS_DEV/utils.py#L10", `${GH}/blob/main/src/MEDS_DEV/utils.py#L10`, true],
    ["a file in an entity folder", DS, "predicates.yaml", `${GH}/blob/main/src/MEDS_DEV/datasets/EHRShot/predicates.yaml`, true],
    ["another folder", "README.md", "src/MEDS_DEV/results/", `${GH}/tree/main/src/MEDS_DEV/results`, true],
    ["an unknown dataset", "README.md", "src/MEDS_DEV/datasets/Nope/README.md", `${GH}/blob/main/src/MEDS_DEV/datasets/Nope/README.md`, true],
    ["an unpublished doc", "README.md", "templates/model.md", `${GH}/blob/main/templates/model.md`, true],
  ];
  it.each(cases)("%s", (_, from, href, out, external) => {
    expect(resolveLink(href, from, index)).toEqual({ href: out, external });
  });

  it("sends relative images to raw.githubusercontent.com, even in entity folders", () => {
    expect(resolveLink("figure.png", DS, index, "image")).toEqual({ href: `${RAW}/src/MEDS_DEV/datasets/EHRShot/figure.png`, external: false });
    expect(resolveLink("./docs/x.svg?raw=true", "README.md", index, "image").href).toBe(`${RAW}/docs/x.svg?raw=true`);
    expect(resolveLink("https://img.shields.io/badge.svg", "README.md", index, "image").href).toBe("https://img.shields.io/badge.svg");
  });

  it("falls back to GitHub for entity links before the manifests load", () => {
    const bare = linkIndex(REPO);
    expect(resolveLink("../MIMIC-IV/README.md", DS, bare).href).toBe(`${GH}/blob/main/src/MEDS_DEV/datasets/MIMIC-IV/README.md`);
    expect(resolveLink("CONTRIBUTORS.md", "README.md", bare).href).toBe(`${GH}/blob/main/CONTRIBUTORS.md`);
  });

  it("uses the configured repository (a fork)", () => {
    expect(resolveLink("x.py", "README.md", linkIndex("me/fork")).href).toBe("https://github.com/me/fork/blob/main/x.py");
  });
});

describe("githubSlug", () => {
  it.each([
    ["Access requirements", "access-requirements"],
    ["Changes from OMOP_MEDS 0.6.0", "changes-from-omop_meds-060"],
    ["  `meds-dev-task`: Extract labels!", "meds-dev-task-extract-labels"],
    ["Café & co", "café--co"],
  ])("%s -> %s", (text, slug) => {
    expect(githubSlug(text)).toBe(slug);
  });
});
