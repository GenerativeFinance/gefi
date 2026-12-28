// Where a model can run: every recorded word against its file, the plain sentences for all 92 models, and controls that
// show that a changed file, a missing file and an unknown field are found.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { test } from "node:test";
import { loadPhrases, scanText } from "../../../scripts/claims-scan.mjs";
import { RUN_FACTS_PATH, RUN_SOURCES, buildRunFacts, runFactTotals, runFactsText } from "../../../scripts/build-model-run-facts.mjs";
import { INVENTORY } from "./inventory.ts";
import { NOT_DEPLOYED, RUN_FACTS, RUN_FACTS_SCHEMA, modelRunState, parseRunFacts, runEvidenceHref, runGlance } from "./model-run-state.ts";
import { CURRENT_MODEL_VERSION } from "./runway-keep.ts";

const repository = new URL("../../../../../../", import.meta.url);
const read = (path) => readFileSync(new URL(path, repository), "utf8");
const committed = read(RUN_FACTS_PATH);
const facts = JSON.parse(committed);
const register = JSON.parse(read("platform/docs/financial/model-evidence-register.json"));
const copy = () => JSON.parse(committed);

/** Every recorded text in a value, with the way to it. */
const recordedIn = (value, way = "") => value === null || typeof value !== "object" ? []
  : Object.hasOwn(value, "source") && Object.hasOwn(value, "place") ? [{ ...value, way }]
    : Object.entries(value).flatMap(([key, item]) => recordedIn(item, `${way}.${key}`));
/** Every visible sentence, title and name in the state of a model. */
const sentencesIn = (value) => typeof value === "string" ? [value] : value === null || typeof value !== "object" ? []
  : Object.entries(value).flatMap(([key, item]) => ["path", "sha256", "place", "href"].includes(key) ? [] : sentencesIn(item));
/** Builds the facts from the committed files, with some of them changed. `null` stands for a file that is not there. */
const buildWith = (changes) => buildRunFacts({ read: (path) => {
  if (!Object.hasOwn(changes, path)) return read(path);
  if (changes[path] === null) throw new Error("not there");
  const changed = changes[path](read(path));
  assert.notEqual(changed, read(path), `the control changes nothing in ${path}`);
  return changed;
} });

test("every recorded text stands at its place in its file, and every file has the recorded hash", () => {
  const all = recordedIn(facts);
  assert.ok(all.length > 40);
  for (const { text, source, place, way } of all) {
    const { path } = facts.sources[source];
    const line = /^line (\d+)$/.exec(place);
    if (line) {
      const lines = read(path).split("\n");
      const from = lines.slice(Number(line[1]) - 1);
      assert.ok(from.slice(0, 3).join(" ").replace(/\s+/g, " ").includes(text), `${way}: ${text}`);
      // The words begin on that line, not on a later one.
      assert.ok(from[0].includes(text.split(" ")[0]), `${way}: begins elsewhere`);
    } else {
      const names = [...place.matchAll(/\["([^"]+)"\]|\[(\d+)\]|([A-Za-z_]\w*)/g)].map(([, quoted, index, name]) => quoted ?? index ?? name);
      assert.equal(names.reduce((value, name) => value?.[name], JSON.parse(read(path))), text, way);
    }
  }
  for (const { path, sha256 } of facts.sources) assert.equal(createHash("sha256").update(readFileSync(new URL(path, repository))).digest("hex"), sha256, path);
});

test("the committed facts equal a fresh build, and a second build gives the same bytes", () => {
  const built = buildRunFacts();
  assert.equal(committed, runFactsText(built), "A source changed. Read the sentences in model-run-state.ts again, then run node scripts/build-model-run-facts.mjs.");
  assert.equal(runFactsText(buildRunFacts()), runFactsText(built));
  assert.deepEqual(parseRunFacts(built), RUN_FACTS);
  assert.equal(facts.schema, RUN_FACTS_SCHEMA);
});

test("a changed file is found, also when no quoted word changed", () => {
  for (const path of facts.sources.map((source) => source.path)) {
    const changed = runFactsText(buildWith({ [path]: (text) => path.endsWith(".json") ? text.replace(/\}\s*$/, "} \n\n") : `${text}\n` }));
    assert.notEqual(changed, committed, path);
  }
});

test("words that no longer stand in their file stop the build", () => {
  const { demo, runner, entries, hosting, limits, start, gate, routes, calculator, calculatorTest } = RUN_SOURCES;
  const controls = [
    [{ [hosting]: (text) => text.replace("which one that is has not been recorded", "it is Switzerland") }, /text_missing:.*ADR-0002.*which one that is has not been recorded/],
    [{ [hosting]: (text) => text.replace("none in production; local and container builds", "one managed region") }, /text_missing:.*Control API/],
    [{ [limits]: (text) => text.replace("Staging has not been deployed anywhere", "Staging runs in one region") }, /text_missing:.*limitations.*Staging has not been deployed/],
    [{ [limits]: (text) => `${text}\nStaging has not been deployed anywhere (#1284).` }, /text_not_unique:.*Staging has not been deployed/],
    [{ [start]: (text) => text.replace("PRODUCTION_GATE_RECORD: string | null = null", "PRODUCTION_GATE_RECORD: string | null = \"2027-05-01-p0.md\"") }, /text_missing:.*PRODUCTION_GATE_RECORD/],
    [{ [runner]: (text) => text.replace("and no deployment does", "and staging does") }, /text_missing:.*isolated-calculation.*no deployment does/],
    [{ [gate]: (text) => text.replace("Owner issue: #1287.", "Owner issue: none.") }, /text_missing:.*Owner issue/],
    [{ [demo]: (text) => text.replace("\n  web:\n", "\n  cache:\n    image: cache\n\n  web:\n") }, /demo_service_without_name:cache/],
    [{ [demo]: (text) => text.replace("127.0.0.1:${GEFI_API_PORT", "0.0.0.0:${GEFI_API_PORT") }, /demo_service_open_to_a_network:api/],
    [{ [demo]: (text) => text.replace("\nservices:\n", "\nparts:\n") }, /demo_has_no_services/],
    [{ [routes]: (text) => text.replace("definitionId: \"model-liquidation-valuation\"", "definitionId: \"model-not-there\"") }, /api_version_of_unknown_model:liquidation-1_0_0/],
    [{ [calculator]: (text) => text.replace("export const CURRENT_MODEL_VERSION", "export const LAST_MODEL_VERSION") }, /text_missing:.*CURRENT_MODEL_VERSION/],
    [{ [calculatorTest]: (text) => text.replace(/"engine":\s*"[^"]+",/, "") }, /text_missing:.*GF-M38\.json:engine/],
    [{ [entries]: null }, /source_missing:.*entries\.json/],
    [{ [demo]: null }, /source_missing:.*docker-compose\.yml/],
  ];
  for (const [changes, reason] of controls) assert.throws(() => buildWith(changes), reason);
  // A calculation that joins the runner's list changes the facts, although every quoted word is still there.
  const longer = buildWith({ [entries]: (text) => text.replace("\"entries\": {", "\"entries\": {\n  \"irrbb\": { \"version\": \"irrbb-1.0.0\" },") });
  assert.equal(longer.runner.entries.find((entry) => entry.name === "irrbb").model.text, "GF-M82");
  assert.notEqual(runFactsText(longer), committed);
});

test("facts of another shape are refused with the model or the part and the reason", () => {
  const broken = (change) => { const value = copy(); change(value); return () => parseRunFacts(value); };
  assert.doesNotThrow(broken(() => {}));
  assert.throws(broken((value) => { value.price = "none"; }), /model_run_facts_shape:.*price/i);
  assert.throws(broken((value) => { value.api[0].owner = "x"; }), /model_run_facts_shape:GF-M02:api\.0/);
  assert.throws(broken((value) => { delete value.api[1].version.place; }), /model_run_facts_shape:GF-M03:api\.1\.version\.place/);
  assert.throws(broken((value) => { value.sources[0].sha256 = "abc"; }), /model_run_facts_shape:sources\.0\.sha256/);
  assert.throws(broken((value) => { value.environments.staging.text = " "; }), /model_run_facts_shape:environments\.staging\.text/);
  assert.throws(broken((value) => { value.environments.staging.source = 99; }), /model_run_facts_rule:source 99:source_unknown/);
  assert.throws(broken((value) => { value.sources.push({ path: "platform/extra.md", sha256: "0".repeat(64) }); }), /model_run_facts_rule:platform\/extra\.md:source_not_used/);
  assert.throws(broken((value) => { value.environments.record.text = "2027-05-01-p0.md"; }), /model_run_facts_rule:environments:a_review_record_is_named/);
  assert.throws(broken((value) => { value.demo.services[0].name.text = "cache"; }), /model_run_facts_rule:cache:service_without_name/);
  assert.throws(broken((value) => { value.demo.services[3].opens.text = "0.0.0.0"; }), /model_run_facts_rule:api:service_open_to_a_network/);
  assert.throws(broken((value) => { value.api[0].model = "GF-M99"; }), /model_run_facts_rule:GF-M99:model_not_in_catalogue/);
  assert.throws(broken((value) => { value.api.push({ ...value.api[0], model: "GF-M01" }); }), /model_run_facts_rule:GF-M02:api_version_repeats:portfolio-optimiser-1_0_0/);
  assert.throws(() => modelRunState("not-a-model"), /model_run_state_model_unknown:not-a-model/);
});

test("the versions in the code of the API are the ones that the evidence register reads there", () => {
  const listed = new Map(register.models.map((row) => [row.experimentId, row.routedApiVersions]));
  assert.equal(listed.size, 92);
  for (const [model, versions] of listed)
    assert.deepEqual(modelRunState(model).api.versions.map((item) => item.id).sort(), [...versions].sort(), model);
  // Each version that the API names is also a declared version of the same model.
  for (const { model, version } of facts.api)
    assert.ok(register.models.find((row) => row.experimentId === model).declaredVersions.some((item) => item.version === version.text), `${model}:${version.text}`);
});

test("the services of the demo are the ones in its file, and no setting of its database is copied", () => {
  // A second, simpler reading: the names that stand two spaces in, between `services:` and the next line at the margin.
  const lines = read(RUN_SOURCES.demo).split("\n");
  const start = lines.indexOf("services:") + 1;
  const end = lines.findIndex((line, index) => index > start && /^\S/.test(line));
  const names = lines.slice(start, end).filter((line) => /^ {2}\S.*:$/.test(line)).map((line) => line.trim().slice(0, -1));
  assert.deepEqual(facts.demo.services.map((service) => service.name.text), names);
  const { demo } = modelRunState("GF-M01");
  assert.deepEqual(demo.services.map((service) => service.runsAs), names);
  assert.ok(demo.text.includes(`${names.length} services`));
  assert.deepEqual(demo.services.filter((service) => service.hosted).map((service) => service.label), ["Web app"]);
  for (const service of demo.services) assert.equal(service.text.startsWith("Not hosted."), !service.hosted, service.label);
  const secret = /POSTGRES_PASSWORD:\s*(\S+)/.exec(read(RUN_SOURCES.demo))[1];
  assert.ok(secret.length > 4 && !committed.includes(secret));
  assert.doesNotMatch(committed, /password|postgres(?:ql)?:\/\/|DATABASE_URL/i);
});

test("nothing that is deployed switches the closed runner on", () => {
  const skipped = new Set(["node_modules", ".next", ".open-next", ".pages", ".wrangler", "dist", "target", "__pycache__", ".venv", "coverage", "test-results"]);
  const code = /\.(?:[cm]?[jt]sx?|py|rs|toml|ya?ml|json|sh)$|(?:^|\/)Dockerfile[^/]*$/;
  const files = (folder) => readdirSync(new URL(`${folder}/`, repository), { withFileTypes: true }).flatMap((item) =>
    item.isDirectory() ? skipped.has(item.name) ? [] : files(`${folder}/${item.name}`) : code.test(item.name) ? [`${folder}/${item.name}`] : []);
  const searched = ["platform/apps", "platform/packages", "platform/services", "platform/infra", "infrastructure"].flatMap(files);
  assert.ok(searched.length > 1000, "the search reads the code");
  const naming = searched.filter((path) => /calculation[-_]supervisor|Dockerfile\.calculation/i.test(read(path)));
  // The runner's own folder and its image. The other files hold and check this page's statement, or test the runner with the API.
  const own = naming.filter((path) => path.startsWith("platform/services/calculation-supervisor/") || path === "platform/infra/docker/Dockerfile.calculation");
  const statement = ["platform/apps/web/scripts/build-model-run-facts.mjs", RUN_FACTS_PATH, "platform/apps/web/src/lib/site/model-run-state.test.mjs", "platform/packages/db/tests/calculation-jobs.test.ts"];
  assert.ok(own.length > 1, "the search finds the runner itself");
  assert.deepEqual(naming.filter((path) => !own.includes(path) && !statement.includes(path)), []);
  // The API reads the two switches. No other code, compose file, deployment file or workflow names them.
  const switches = [...searched, ...files(".github")].filter((path) => /GEFI_CALCULATION(?:S|_WORKERS)\b/.test(read(path)));
  assert.deepEqual(switches.filter((path) => !statement.includes(path)), ["platform/apps/api/src/calculation-jobs.ts"]);
});

/** The model that each calculation version names in the results of the recorded tests, read from every result file. */
function modelsInTestResults() {
  const folder = "platform/services/quant-engine/tests/reference_studies";
  const found = new Map();
  for (const name of readdirSync(new URL(`${folder}/`, repository)).filter((item) => item.endsWith("-observed.json"))) {
    for (const { observed } of JSON.parse(read(`${folder}/${name}`)).cases ?? []) {
      if (typeof observed?.modelVersion !== "string" || typeof observed.model !== "string") continue;
      found.set(observed.modelVersion, (found.get(observed.modelVersion) ?? new Set()).add(observed.model));
    }
  }
  return found;
}

test("a calculation on the closed runner's list stands with the model that declares it, or with the model whose test ran it", () => {
  const entries = Object.values(JSON.parse(read(RUN_SOURCES.entries)).entries).map((entry) => entry.version);
  const declaring = (version) => register.models.filter((row) => row.declaredVersions.some((item) => item.version === version)).map((row) => row.experimentId);
  const inTests = modelsInTestResults();
  assert.ok(inTests.size > 30, "the search reads the test results");
  assert.deepEqual(facts.runner.entries.map((entry) => entry.version.text), entries);
  for (const { version, model, tested } of facts.runner.entries) {
    assert.deepEqual(model ? [model.text] : [], declaring(version.text), version.text);
    // Without a version file, the recorded test results name the model. A calculation that a test ran is never called unknown.
    if (!model) assert.deepEqual(tested ? [tested.text] : [], [...inTests.get(version.text) ?? []], version.text);
  }
  for (const { experimentId: model } of register.models) {
    const { runner } = modelRunState(model);
    const declared = entries.filter((version) => declaring(version).includes(model));
    const own = entries.filter((version) => declared.includes(version) || declaring(version).length === 0 && inTests.get(version)?.has(model));
    assert.deepEqual(runner.versions, own, model);
    if (own.length === 0) assert.equal(runner.own.text, "It lists no version of this model.", model);
    for (const version of own) {
      assert.ok(runner.own.text.includes(declared.includes(version) ? `It can start ${version}, a version of this model.`
        : `It can start ${version}. A recorded test of this model ran that calculation, but this model has no version file with that name.`), model);
    }
    assert.deepEqual(runner.calculations.map((item) => item.version), entries);
    for (const { version, model: of, declared: withFile, text } of runner.calculations) {
      assert.equal(withFile, declaring(version).length > 0, version);
      assert.equal(of, declaring(version)[0] ?? [...inTests.get(version) ?? []][0] ?? null, version);
      assert.ok(of === null || text.includes(`(${of})`), text);
    }
    assert.match(runner.text, /only after an operator switches that on, and no deployment does\.$/);
  }
  const withOwn = register.models.filter((row) => modelRunState(row.experimentId).runner.versions.length > 0).map((row) => row.experimentId);
  assert.deepEqual(withOwn, ["GF-M38", "GF-M57", "GF-M88"]);
  // Controls: a calculation that no record ties to a model is called that, and a test result that names another version stops the build.
  const unknown = buildWith({ [RUN_SOURCES.entries]: (text) => text.replace("\"version\": \"monte-carlo-1.0.0\"", "\"version\": \"other-9.0.0\"") });
  const { calculations, own } = modelRunState("GF-M88", parseRunFacts(unknown)).runner;
  assert.equal(calculations.find((item) => item.version === "other-9.0.0").text, "No version file and no recorded test ties other-9.0.0 to a model.");
  assert.equal(own.text, "It lists no version of this model.");
  const result = "platform/services/quant-engine/tests/reference_studies/monte-carlo-2026-12-04-observed.json";
  assert.throws(() => buildWith({ [result]: (text) => text.replaceAll("\"monte-carlo-1.0.0\"", "\"monte-carlo-2.0.0\"") }), /runner_test_ran_another_version:monte-carlo-2026-12-04:monte-carlo-1\.0\.0/);
});

test("a known fault of a calculation on the runner's list stands beside it, for its own model and in the whole list", () => {
  const handoff = "platform/services/quant-engine/STAT-ARB-CAUSAL-HANDOFF.md";
  assert.match(read(handoff), /## Confirmed defect and version boundary[\s\S]*`stat-arb-1\.0\.0` selects its fitted universe using availability through the\s+first held-out close/);
  const { own, calculations } = modelRunState("GF-M57").runner;
  const listed = modelRunState("GF-M01").runner.calculations.filter((item) => /found a fault/.test(item.text));
  assert.deepEqual(listed.map((item) => item.version), ["stat-arb-1.0.0"]);
  for (const statement of [own, ...listed, ...calculations.filter((item) => item.model === "GF-M57")]) {
    assert.match(statement.text, /A later review found a fault in it: it chooses its shares with knowledge from after the training period\.$/);
    assert.ok(statement.evidence.some((item) => item.path === handoff));
  }
  const broken = (change) => { const value = copy(); change(...value.runner.entries); return () => parseRunFacts(value); };
  assert.throws(broken((runway, pairs, simulation) => { simulation.fault = pairs.fault; pairs.fault = null; }), /model_run_facts_rule:stat-arb-1\.0\.0:fault_without_record/);
  assert.throws(broken((runway, pairs) => { runway.fault = pairs.fault; }), /model_run_facts_rule:runway-1\.0\.0:fault_without_sentence/);
  assert.throws(broken((runway, pairs) => { pairs.model = pairs.tested; }), /model_run_facts_rule:stat-arb-1\.0\.0:model_named_twice/);
  assert.throws(broken((runway, pairs) => { pairs.tested.text = "GF-M99"; }), /model_run_facts_rule:GF-M99:model_not_in_catalogue/);
  assert.throws(() => buildWith({ [handoff]: (text) => text.replace("selects its fitted universe", "selects its universe") }), /text_missing:.*STAT-ARB-CAUSAL-HANDOFF/);
});

test("every one of the 92 models reads 'Not deployed', and a version in the API's code is never called usable", () => {
  assert.equal(INVENTORY.length, 92);
  let withVersion = 0;
  for (const { slug, sourceSlug } of INVENTORY) {
    const state = modelRunState(slug);
    assert.deepEqual(modelRunState(sourceSlug), state);
    assert.deepEqual(modelRunState(state.model), state);
    assert.equal(state.deployed, false);
    assert.equal(state.sentence, NOT_DEPLOYED);
    assert.equal(NOT_DEPLOYED, "Not deployed. No environment exists for this model.");
    assert.ok(runGlance(state).startsWith("Not deployed."));
    assert.deepEqual(state.environments.map((item) => [item.id, item.state]), [["local_demo", "Exists as code"], ["staging", "Does not exist"], ["real_use", "Refused by the code"]]);
    if (state.api.versions.length > 0) {
      withVersion += 1;
      assert.match(state.api.text, /That API is not hosted, so no visitor can use it\.$/, slug);
      assert.match(runGlance(state), /that API is not hosted\.$/, slug);
      assert.ok(state.api.evidence.some((item) => item.text === "local and container builds"), slug);
    } else {
      assert.equal(state.api.text, "The code of the API lists no version of this model.", slug);
      assert.equal(state.api.searched.path, RUN_SOURCES.routes, slug);
    }
    assert.deepEqual(state.first.map((item) => [item.id, item.issue]), [["hosting", "1256"], ["real_use", "1287"]]);
    assert.equal(state.calculator !== null, slug === "cash-flow-runway", slug);
  }
  assert.equal(withVersion, register.models.filter((row) => row.routedApiVersions.length > 0).length);
  assert.equal(withVersion, runFactTotals(facts).modelsWithApiVersion);
});

test("every sentence has its recorded words, and a sentence about nothing found names the file that was read", () => {
  const statements = (value) => value === null || typeof value !== "object" ? []
    : [...(Object.hasOwn(value, "searched") ? [value] : []), ...Object.values(value).flatMap(statements)];
  for (const { slug } of INVENTORY) {
    const all = statements(modelRunState(slug));
    assert.ok(all.length > 12, slug);
    for (const { text, evidence, searched } of all) {
      assert.equal(evidence.length === 0, searched !== null, `${slug}: ${text}`);
      for (const item of evidence) {
        assert.ok(facts.sources.some((source) => source.path === item.path && source.sha256 === item.sha256), slug);
        assert.match(runEvidenceHref(item), /^https:\/\/github\.com\/GenerativeFinance\/gefi\/blob\/main\/platform\/[^#]+(?:#L\d+)?$/);
      }
    }
  }
  assert.ok(runEvidenceHref({ path: "platform/a.md", place: "line 12" }).endsWith("/platform/a.md#L12"));
  assert.ok(runEvidenceHref({ path: "platform/a.json", place: "entries.runway" }).endsWith("/platform/a.json"));
});

test("the public calculator is kept apart from the tested version", () => {
  const { calculator } = modelRunState("cash-flow-runway");
  assert.ok(calculator.text.includes(`MDL-0007, version ${CURRENT_MODEL_VERSION}`));
  assert.match(calculator.text, /They did not measure the calculator\.$/);
  // Every test plan of this model names the calculation of the version file, never the calculator.
  const plans = [RUN_SOURCES.calculatorTest, RUN_SOURCES.calculatorStudy].map(read);
  for (const plan of plans) { assert.match(plan, /gefi_quant\.runway/); assert.doesNotMatch(plan, /MDL-0007/); }
  const row = register.models.find((item) => item.experimentId === "GF-M38");
  assert.equal(row.registeredStudies.length + (row.experiment ? 1 : 0), plans.length, "every registered test of this model is covered");
  assert.ok(row.declaredVersions.some((version) => calculator.text.includes(`ran ${version.version}.`)));
});

test("the words are plain, offer nothing and make no claim that the platform cannot support", () => {
  const phrases = loadPhrases("served");
  const words = new Set(INVENTORY.flatMap(({ slug }) => sentencesIn(modelRunState(slug)).concat(runGlance(modelRunState(slug)))));
  for (const text of words) assert.deepEqual(scanText(text, "visible.json", phrases).map((hit) => hit.phrase), [], text);
  const own = [...words].filter((text) => !recordedIn(facts).some((item) => item.text === text));
  assert.ok(own.length > 20);
  const offer = /\b(?:request|contact|buy|price|cost|fee|sign up|book|order|soon|ready|approved)\b|[$€£]/i;
  // A recorded version name is quoted as it is: "lease-buy-1.0.0" is not an offer. The words around it still count.
  const versions = facts.api.flatMap((row) => [row.id.text, row.version.text]);
  const unquoted = (text) => versions.reduce((rest, version) => rest.replaceAll(version, ""), text);
  for (const text of own) assert.doesNotMatch(unquoted(text), offer, text);
  assert.match(unquoted("Buy lease-buy-1.0.0 today"), offer);
  // Controls: the same scan finds a claim, and the word list finds an offer.
  assert.notEqual(scanText("Live in production", "visible.json", phrases).length, 0);
  assert.match("Request an environment", offer);
  assert.match("starts one approved calculation", offer);
});

test("the module needs no file system and does not load the evidence register", () => {
  const source = read("platform/apps/web/src/lib/site/model-run-state.ts");
  assert.doesNotMatch(source, /from "node:|readFile|model-evidence|fetch\(/);
});
