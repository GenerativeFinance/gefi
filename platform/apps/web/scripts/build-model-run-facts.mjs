/**
 * Builds the facts about where a model can run, from committed files only.
 *
 *   node scripts/build-model-run-facts.mjs           writes `model-runs/facts.json` and prints the totals
 *   node scripts/build-model-run-facts.mjs --check   fails when the committed file differs from its sources
 *
 * Every fact is a recorded text with its file, that file's sha256 and the place inside it: a line, or a place in a JSON
 * file. The plain sentences stand in `model-run-state.ts`. A text that no longer stands in its file stops the build,
 * because the sentence beside it may then be wrong and has to be read again.
 *
 * The file of the local demo also holds settings of a test database. Only the name of the demo, its services, their
 * run mode and the addresses that they open are read from it.
 */
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const repository = fileURLToPath(new URL("../../../../", import.meta.url));
export const RUN_FACTS_PATH = "platform/apps/web/src/lib/site/model-runs/facts.json";
export const RUN_FACTS_SCHEMA = "gefi.web.model-run-facts.v1";
const CATALOGUE = "platform/apps/web/src/lib/m8/catalogue-definitions.json";
const DECLARATIONS = "platform/services/quant-engine/declarations";
const TEST_PLANS = "platform/ci/financial-owner-reference-plans.json";
const TEST_RESULTS = "platform/services/quant-engine/tests/reference_studies";
export const RUN_SOURCES = Object.freeze({
  demo: "platform/infra/docker/docker-compose.yml",
  runner: "platform/docs/operations/isolated-calculation.md",
  entries: "platform/services/calculation-supervisor/entries.json",
  hosting: "platform/docs/architecture/ADR-0002-deployment-and-identity.md",
  limits: "platform/docs/limitations.md",
  start: "platform/apps/api/src/runtime-config.ts",
  gate: "platform/docs/security/gate-reviews/README.md",
  routes: "platform/apps/api/src/valuation-producer.ts",
  calculator: "platform/apps/web/src/lib/site/runway-keep.ts",
  calculatorTest: "platform/evaluation/gfm_protocols/GF-M38.json",
  calculatorStudy: "platform/evaluation/protocols/gfm38-receipt-timing-v1.json",
});

/**
 * The services of the local demo with their row in the table "Hosting today" of the decision record. `cell` is the whole
 * text of that cell when the sentences were written, and `words` is the part to quote.
 */
const SERVICES = Object.freeze({
  postgres: { row: "Database", cell: "none in production", words: "none" },
  quant: { row: "Quant demo service", cell: "demo only (`GEFI_MODE=demo`); #1258 row 6", words: "demo only" },
  verifier: { row: "Verifier", cell: "container image only", words: "container image only" },
  api: { row: "Control API", cell: "none in production; local and container builds", words: "local and container builds" },
  web: { row: "Web app", cell: "Cloudflare Pages project `gefi`", words: "Cloudflare Pages project" },
});

/** Words on a fault that a later review found in a calculation on the runner's list. The sentence stands in `model-run-state.ts`. */
const RUNNER_FAULTS = Object.freeze({
  "stat-arb-1.0.0": {
    path: "platform/services/quant-engine/STAT-ARB-CAUSAL-HANDOFF.md",
    words: "`stat-arb-1.0.0` selects its fitted universe using availability through the first held-out close.",
  },
});

const readCommitted = (path) => readFileSync(join(repository, path), "utf8");
const escaped = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const refuse = (reason) => { throw new Error(`model_run_facts:${reason}`); };

/** Reads the files, numbers them in the order in which they are first cited, and finds each text in them. */
function records(read) {
  const texts = new Map();
  const sources = [];
  const text = (path) => {
    if (!texts.has(path)) {
      try { texts.set(path, read(path)); } catch { refuse(`source_missing:${path}`); }
    }
    return texts.get(path);
  };
  const cite = (path) => {
    const index = sources.findIndex((source) => source.path === path);
    return index >= 0 ? index : sources.push({ path, sha256: createHash("sha256").update(text(path)).digest("hex") }) - 1;
  };
  /** A text at an offset of a file. */
  const at = (path, words, index) => ({ text: words, source: cite(path), place: `line ${text(path).slice(0, index).split("\n").length}` });
  /** The first group of a pattern that must stand in the file exactly once. */
  const only = (path, pattern, what) => {
    const found = [...text(path).matchAll(new RegExp(pattern.source, `${pattern.flags}g`))];
    if (found.length !== 1) refuse(`${found.length === 0 ? "text_missing" : "text_not_unique"}:${path}:${what}`);
    const [whole, group = whole] = found[0];
    return at(path, group.replace(/\s+/g, " "), found[0].index + whole.lastIndexOf(group));
  };
  /** Words that must stand in the file exactly once. They may run over a line end. */
  const quote = (path, words) => only(path, new RegExp(words.split(" ").map(escaped).join("\\s+")), words);
  /** A text field at the top of a JSON file. */
  const field = (path, key) => {
    const value = JSON.parse(text(path))[key];
    if (typeof value !== "string" || value === "") refuse(`text_missing:${path}:${key}`);
    return { text: value, source: cite(path), place: key };
  };
  return { text, cite, at, only, quote, field, sources };
}

/** The services of the local demo in the order of its file, each with the words on where it runs today. */
function demoServices({ text, at, only }) {
  const path = RUN_SOURCES.demo;
  const start = text(path).search(/^services:$/m);
  if (start < 0) refuse("demo_has_no_services");
  const rest = text(path).slice(start + "services:\n".length);
  const end = rest.search(/^\S/m);
  const block = end < 0 ? rest : rest.slice(0, end);
  const names = [...block.matchAll(/^ {2}([a-z][a-z0-9-]*):$/gm)];
  if (names.length === 0) refuse("demo_has_no_services");
  return names.map((found, position) => {
    const [, name] = found;
    const own = block.slice(found.index, names[position + 1]?.index ?? block.length);
    const inside = (pattern) => {
      const match = pattern.exec(own);
      return match ? at(path, match[1], start + "services:\n".length + found.index + match.index + match[0].indexOf(match[1])) : null;
    };
    for (const [, address] of own.matchAll(/^ {6}- "([^"]*):\d+"$/gm)) if (!address.startsWith("127.0.0.1:")) refuse(`demo_service_open_to_a_network:${name}`);
    const { row, cell, words } = SERVICES[name] ?? refuse(`demo_service_without_name:${name}`);
    const before = escaped(cell.slice(0, cell.indexOf(words)));
    const after = escaped(cell.slice(cell.indexOf(words) + words.length));
    return {
      name: inside(/^ {2}([a-z][a-z0-9-]*):$/m), mode: inside(/^ {6}GEFI_MODE: (\S+)$/m), opens: inside(/^ {6}- "(127\.0\.0\.1):/m),
      today: only(RUN_SOURCES.hosting, new RegExp(`^\\| ${row} \\|[^|]*\\| ${before}(${escaped(words)})${after} \\|$`, "m"), `${row}:${cell}`),
    };
  });
}

/** The model that a recorded test names for a calculation: the result of the test says which model and which version ran. Null when no test ran it. */
function testedModel({ text, cite }, version) {
  const found = JSON.parse(text(TEST_PLANS)).filter((plan) => plan.unitBinding?.algorithmVersion === version).map(({ id }) => {
    const path = `${TEST_RESULTS}/${id}-observed.json`;
    const { cases } = JSON.parse(text(path));
    const index = cases.findIndex((item) => item.observed?.modelVersion === version);
    if (index < 0) refuse(`runner_test_ran_another_version:${id}:${version}`);
    return { text: cases[index].observed.model, source: cite(path), place: `cases[${index}].observed.model` };
  });
  if (new Set(found.map((fact) => fact.text)).size > 1) refuse(`runner_version_of_several_models:${version}`);
  return found[0] ?? null;
}

/**
 * The calculations that the closed runner may start. `model` is filled when a version file has that name. Without a version
 * file, `tested` is the model whose recorded test ran the calculation. `fault` holds the words on a known fault.
 */
function runnerEntries(reader, read) {
  const { text, cite, field, quote } = reader;
  const path = RUN_SOURCES.entries;
  return Object.entries(JSON.parse(text(path)).entries).map(([name, { version }]) => {
    if (typeof version !== "string") refuse(`runner_entry_without_version:${name}`);
    const file = `${DECLARATIONS}/${version}.json`;
    let declared = true;
    try { read(file); } catch { declared = false; }
    const key = /^[A-Za-z_]\w*$/.test(name) ? `.${name}` : `[${JSON.stringify(name)}]`;
    const fault = RUNNER_FAULTS[version];
    return {
      name, version: { text: version, source: cite(path), place: `entries${key}.version` }, model: declared ? field(file, "experimentId") : null,
      tested: declared ? null : testedModel(reader, version), fault: fault ? quote(fault.path, fault.words) : null,
    };
  });
}

/** The versions that the code of the API lists, in catalogue order, with the model that each one names. */
function apiVersions({ text, at }, read) {
  const path = RUN_SOURCES.routes;
  const catalogue = JSON.parse(read(CATALOGUE));
  const found = [...text(path).matchAll(/^ {2}"([a-z0-9-]+-\d+_\d+_\d+)": \{([\s\S]*?)^ {2}\},?$/gm)].map((entry) => {
    const [whole, id, body] = entry;
    const definition = /definitionId: "([a-z0-9-]+)"/.exec(body)?.[1];
    const model = catalogue.find((item) => item.id === definition)?.experimentId ?? refuse(`api_version_of_unknown_model:${id}`);
    const version = /\btag: "([a-z0-9.-]+)"/.exec(whole) ?? refuse(`api_version_without_name:${id}`);
    return { model, id: at(path, id, entry.index), version: at(path, version[1], entry.index + version.index) };
  });
  if (found.length === 0) refuse("api_has_no_versions");
  return found.sort((a, b) => `${a.model} ${a.id.text}` < `${b.model} ${b.id.text}` ? -1 : 1);
}

/** All facts. `read` gives the text of a repository path. */
export function buildRunFacts({ read = readCommitted } = {}) {
  const reader = records(read);
  const { only, quote, field, sources } = reader;
  const { demo, runner, hosting, limits, start, gate, calculator, calculatorTest, calculatorStudy } = RUN_SOURCES;
  const facts = {
    environments: {
      demo: quote(limits, "`demo` is an explicit simulation."),
      staging: quote(limits, "Staging has not been deployed anywhere (#1284)."),
      realUse: quote(limits, "`production` is refused."),
      review: quote(limits, "The reference is `null` and no such record exists."),
      record: only(start, /^export const PRODUCTION_GATE_RECORD: string \| null = (null);$/m, "PRODUCTION_GATE_RECORD"),
      after: quote(hosting, "stays until the P0 gate review (#1287) records \"go\" and a separate change, reviewed under that gate, lifts it."),
      checked: only(limits, /the runtime-mode entries on (\d{1,2} \w+ \d{4})/, "runtime-mode entries"),
    },
    demo: {
      name: only(demo, /^name: (\S+)$/m, "name"), kind: quote(demo, "Explicit local simulation."), services: demoServices(reader),
      checked: only(hosting, /^- Drafted: (\d{1,2} \w+ \d{4}) against/m, "Drafted"),
    },
    runner: {
      what: quote(runner, "runs one approved calculation in one container that shares nothing with the host."),
      closed: quote(runner, "There is no network, credential, job or tenant name, or mounted file."),
      data: quote(runner, "It uses synthetic data only."),
      uncalled: quote(runner, "Nothing in the platform calls it yet"),
      missing: quote(runner, "A client must claim the attempt, read the input, renew the lease and pass the output to the output store of #1525. That code is not on `main` yet."),
      entries: runnerEntries(reader, read),
    },
    api: apiVersions(reader, read),
    first: [
      {
        id: "hosting", issue: only(hosting, /^- Decision issue: #(\d+)\./m, "Decision issue"),
        state: [
          quote(hosting, "Decided 23 December 2026: (a)."),
          only(hosting, /^\| \(a\) (Web on Pages; API, workers and PostgreSQL in one managed region) /m, "the decided option"),
          quote(hosting, "This authorizes no provisioning, spending, deployment or Worker deletion."),
          quote(hosting, "which one that is has not been recorded"),
        ],
      },
      {
        id: "real_use", issue: only(gate, /^Owner issue: #(\d+)\./m, "Owner issue"),
        state: [quote(gate, "No real customer financial data enters GeFi before a dated \"go\" record here, with evidence for each P0 row and an external test.")],
      },
    ],
    calculator: {
      model: field(calculatorTest, "experimentId"),
      id: only(calculator, /^ {2}modelId: "(MDL-\d{4})";$/m, "modelId"),
      version: only(calculator, /^export const CURRENT_MODEL_VERSION = "([\d.]+)";$/m, "CURRENT_MODEL_VERSION"),
      tested: [field(calculatorTest, "engine"), field(calculatorStudy, "producer")],
    },
  };
  return { schema: RUN_FACTS_SCHEMA, sources, ...facts };
}

/** JSON with one line for each fact, so that a change shows on the line of its value. */
function layout(value, indent = "") {
  const line = JSON.stringify(value);
  if (value === null || typeof value !== "object" || Object.values(value).every((item) => item === null || typeof item !== "object")) return line;
  const inner = `${indent} `;
  const rows = Array.isArray(value) ? value.map((item) => layout(item, inner)) : Object.entries(value).map(([key, item]) => `${JSON.stringify(key)}: ${layout(item, inner)}`);
  const [open, close] = Array.isArray(value) ? "[]" : "{}";
  return `${open}\n${rows.map((row) => inner + row).join(",\n")}\n${indent}${close}`;
}
export const runFactsText = (facts) => `${layout(facts)}\n`;

/** Counts for the printed totals. They are counted here and written nowhere else. */
export const runFactTotals = ({ sources, demo, runner, api, first }) => ({
  sources: sources.length, services: demo.services.length, runnerEntries: runner.entries.length,
  runnerCatalogueVersions: runner.entries.filter((entry) => entry.model !== null).length,
  runnerTestedOnly: runner.entries.filter((entry) => entry.tested !== null).length,
  apiVersions: api.length, modelsWithApiVersion: new Set(api.map((item) => item.model)).size, openDecisions: first.length,
});

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const check = process.argv.includes("--check");
  const facts = buildRunFacts();
  const text = runFactsText(facts);
  const path = join(repository, RUN_FACTS_PATH);
  if (!check) writeFileSync(path, text);
  else if (readFileSync(path, "utf8") !== text) throw new Error("model_run_facts_stale:read the sentences in model-run-state.ts again, then run node scripts/build-model-run-facts.mjs");
  const totals = runFactTotals(facts);
  console.log(`${check ? "checked" : "wrote"} ${RUN_FACTS_PATH}: ${totals.services} services of the local demo, ${totals.runnerEntries} calculations of the closed runner ` +
    `(${totals.runnerCatalogueVersions} with a version file, ${totals.runnerTestedOnly} known only from a recorded test), ${totals.apiVersions} API versions of ${totals.modelsWithApiVersion} models, ${totals.openDecisions} open decisions, ${totals.sources} source files, ${Buffer.byteLength(text)} bytes`);
}
