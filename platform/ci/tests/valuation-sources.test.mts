import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { valuationSources } from "../../apps/api/src/valuation-producer.ts";

// #2323: a run stores the commit that its route names. If that commit does not hold the declaration and the modules, nobody
// can rebuild the run from it. File ids are compared, not contents, so a partial clone needs no old file.
// It runs in the financial lane, because that job has the full history. Other jobs run the API tests on one commit only.
const quant = new URL("../../services/quant-engine/", import.meta.url);
const git = (...args: string[]) => execFileSync("git", ["-C", fileURLToPath(quant), ...args], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 }).trim();
if (git("rev-parse", "--is-shallow-repository") !== "false") throw new Error("This test reads old commits. Fetch the full history (fetch-depth: 0).");
const history = new Set(git("rev-list", "HEAD").split("\n"));
const trees = new Map<string, Map<string, string>>();
function filesAt(revision: string) {
  if (!trees.has(revision)) trees.set(revision, new Map(git("ls-tree", "-r", revision, "--", "declarations", "gefi_quant").split("\n")
    .map(line => [line.split("\t")[1]!, line.split(/\s/)[2]!])));
  return trees.get(revision)!;
}

type Source = ReturnType<typeof valuationSources>[number];
/** What stands between a route and its source commit. An empty list is good. */
function problems({ sourceRevision, files }: Source) {
  if (!history.has(sourceRevision)) return ["commit_not_in_history"];
  return files.flatMap(({ path, sha256 }) => {
    const bytes = readFileSync(new URL(path, quant)), then = filesAt(sourceRevision).get(path);
    if (createHash("sha256").update(bytes).digest("hex") !== sha256) return [`digest_differs:${path}`];
    if (!then) return [`missing_at_source:${path}`];
    return then === createHash("sha1").update(`blob ${bytes.length}\0`).update(bytes).digest("hex") ? [] : [`other_bytes_at_source:${path}`];
  });
}

/** Modules that a loaded module imports and the route does not load. The calculation would stop at that import. */
function notLoaded({ files }: Source) {
  const loaded = new Set(files.map(({ path }) => path));
  const imported = [...loaded].filter(path => path.endsWith(".py")).flatMap(path => [...readFileSync(new URL(path, quant), "utf8")
    .matchAll(/^\s*(?:from (?:gefi_quant)?\.(\w+) import |from (?:\.|gefi_quant) import (.+)$|import gefi_quant\.(\w+))/gm)]
    .flatMap(([, one, several, whole]) => several ? several.replace(/[()#].*/, "").split(",").map(name => name.trim().split(" ")[0]!) : [one ?? whole!]));
  return [...new Set(imported)].map(name => `gefi_quant/${name}.py`).filter(path => !loaded.has(path)).sort();
}

describe("the source commit of each valuation route", () => {
  const sources = valuationSources(), old = "61d787a315a1883012273075efe56de12951be94";
  const route = (id: string) => sources.find(source => source.id === id)!;
  const merger = route("merger-1_0_0"), [declaration, ...modules] = merger.files;

  it("holds the declaration and every module that the route loads", () => {
    assert.ok(sources.length >= 58);
    assert.deepEqual(sources.map(source => [source.id, problems(source)]).filter(([, found]) => found!.length), []);
  });

  it("loads every module that a loaded module imports", () => {
    assert.deepEqual(sources.map(source => [source.id, notLoaded(source)]).filter(([, found]) => found!.length), []);
    // The declaration of GF-M24 forgot one (#137). A list without it is found.
    const buyout = route("mbo-1_1_0");
    assert.deepEqual(notLoaded({ ...buyout, files: buyout.files.filter(({ path }) => !path.endsWith("/cap_table.py")) }), ["gefi_quant/cap_table.py"]);
  });

  const mistakes: [string, Source, string[]][] = [
    ["an old commit with the same module and no declaration", { ...merger, sourceRevision: old }, ["missing_at_source:declarations/merger-1.0.0.json"]],
    ["an old commit with another declaration", { ...route("fund-performance-1_0_1"), sourceRevision: old },
      ["other_bytes_at_source:declarations/fund-performance-1.0.1.json"]],
    ["an old commit without a further module", { ...route("macro-signal-1_2_0"), sourceRevision: old },
      ["missing_at_source:declarations/macro-signal-1.2.0.json", "missing_at_source:gefi_quant/macro_signal_120.py"]],
    ["a commit outside the history", { ...merger, sourceRevision: "0".repeat(40) }, ["commit_not_in_history"]],
    ["the declaration of another version", { ...merger, files: [{ ...declaration!, path: "declarations/lbo-1.0.0.json" }, ...modules] },
      ["digest_differs:declarations/lbo-1.0.0.json"]],
    ["a wrong digest", { ...merger, files: [{ ...declaration!, sha256: "0".repeat(64) }, ...modules] }, ["digest_differs:declarations/merger-1.0.0.json"]],
  ];
  for (const [name, source, expected] of mistakes) it(`finds ${name}`, () => { assert.deepEqual(problems(source), expected); });
});
