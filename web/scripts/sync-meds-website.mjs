#!/usr/bin/env node
// Mirrors the MEDS website's stats code into src/data/summaryStats/ (the files that upstream.json there lists),
// unchanged, and records the commit and each file's hash, which src/data/summaryStats/upstream.test.ts checks.
//
//   node scripts/sync-meds-website.mjs           # sync to the MEDS website's main branch
//   node scripts/sync-meds-website.mjs <sha>     # ... or to a given commit
//   node scripts/sync-meds-website.mjs --check   # only report whether main has changed the mirrored files
//
// Once the MEDS website publishes this code as a package, this script and the mirror go (see the README).
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const dir = resolve(dirname(fileURLToPath(import.meta.url)), "../src/data/summaryStats");
const manifestPath = resolve(dir, "upstream.json");
const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
const args = process.argv.slice(2);
const check = args.includes("--check");
const ref = args.find((a) => !a.startsWith("--")) ?? "main";

const get = async (url, accept) => {
  const res = await fetch(url, { headers: accept ? { Accept: accept } : {} });
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  return res;
};
const commit = (await (await get(`https://api.github.com/repos/${manifest.repo}/commits/${ref}`, "application/vnd.github+json")).json()).sha;
const sha256 = (text) => createHash("sha256").update(text).digest("hex");

let changed = 0;
for (const [file, entry] of Object.entries(manifest.files)) {
  const text = await (await get(`https://raw.githubusercontent.com/${manifest.repo}/${commit}/${entry.from}`)).text();
  const hash = sha256(text);
  if (hash === entry.sha256) continue;
  changed++;
  console.log(`${file}: ${entry.from} has changed since ${manifest.commit.slice(0, 7)}`);
  if (!check) {
    writeFileSync(resolve(dir, file), text);
    entry.sha256 = hash;
  }
}
if (check) {
  console.log(changed ? `${changed} mirrored file(s) differ from ${ref} (${commit.slice(0, 7)}).` : `Up to date with ${ref} (${commit.slice(0, 7)}).`);
  process.exit(changed ? 1 : 0);
}
manifest.commit = commit;
writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
console.log(`Synced to ${commit.slice(0, 7)}; ${changed} file(s) updated. Run the tests and type check.`);
