import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { loadProtocols, producerIdentity } from "../gfm-experiment-admission.mts";
import { checkModelDeclarations, type AdmittedProducer } from "../model-declarations.mts";

const platform = fileURLToPath(new URL("../..", import.meta.url));
const sha = (text: string | Buffer) => createHash("sha256").update(text).digest("hex");
const closure = (producerRoot: string) => (paths: string[]) =>
  JSON.parse(execFileSync(process.env.GEFI_PYTHON ?? "python3", [join(platform, "ci/import_closure.py"), producerRoot, ...paths], { encoding: "utf8" }));

const SOURCES = { "__init__.py": "", "model.py": "from .cash import x\n", "cash.py": "x = 1\n" };
const PROTOCOL = '{"experimentId":"GF-X1"}\n';

/** A temporary platform/ with one producer, one protocol and the given declarations. */
function fixture(declarations: Record<string, unknown>, sources: Record<string, string> = SOURCES) {
  const root = mkdtempSync(join(tmpdir(), "gefi-declarations-"));
  const producerRoot = join(root, "services/quant-engine");
  mkdirSync(join(producerRoot, "gefi_quant"), { recursive: true });
  mkdirSync(join(producerRoot, "declarations"));
  mkdirSync(join(root, "evaluation/gfm_protocols"), { recursive: true });
  for (const [name, text] of Object.entries(sources)) writeFileSync(join(producerRoot, "gefi_quant", name), text);
  writeFileSync(join(root, "evaluation/gfm_protocols/GF-X1.json"), PROTOCOL);
  for (const [name, body] of Object.entries(declarations)) {
    writeFileSync(join(producerRoot, "declarations", name), typeof body === "string" ? body : JSON.stringify(body, null, 1));
  }
  return { root, producerRoot };
}

const pinned = (path: string, sources = SOURCES) => ({ path: `services/quant-engine/gefi_quant/${path}`, sha256: sha(sources[path as keyof typeof SOURCES]) });
const declaration = (version: string, extra: Record<string, unknown> = {}, producer: Record<string, unknown> = {}) => ({
  declaration: "model-version-declaration", modelDefinitionId: "model-x", experimentId: "GF-X1",
  producer: { version, modelVersionId: version.replace(/\./g, "_"), module: "gefi_quant.model", entry: "gefi_quant.model.run",
    ...pinned("model.py"), dependencies: [pinned("cash.py"), pinned("__init__.py")], ...producer },
  evidence: { protocol: "evaluation/gfm_protocols/GF-X1.json", protocolSha256: sha(PROTOCOL) },
  ...extra,
});
const ADMITTED: AdmittedProducer = { experimentId: "GF-X1", modelDefinitionId: "model-x", modelVersionId: "x-1_0_0",
  module: "gefi_quant.model", version: "x-1.0.0", engineSha256: sha(SOURCES["model.py"]) };

function check(declarations: Record<string, unknown>, admitted: AdmittedProducer[] = [ADMITTED], sources = SOURCES) {
  const { root, producerRoot } = fixture(declarations, sources);
  try {
    return checkModelDeclarations({ root, producerRoot, declarations: join(producerRoot, "declarations"),
      protocols: { "GF-X1": { modelDefinitionId: "model-x" } }, admitted, closure: closure(producerRoot) });
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

test("classifies a declaration of the admitted version, a revision, a separate producer and an unregistered experiment", () => {
  const result = check({
    "x-1.0.0.json": declaration("x-1.0.0"),
    "x-1.0.0-example.json": { input: {}, output: {} },
    "x-1.1.0.json": declaration("x-1.1.0", { evidence: { historical: { version: "x-1.0.0" }, revised: { experimentStatus: "not_run" } } }),
    "y-1.0.0.json": declaration("y-1.0.0", {}, { module: "gefi_quant.cash", entry: "gefi_quant.cash.x", ...pinned("cash.py"), dependencies: [pinned("__init__.py")] }),
    "z-1.0.0.json": declaration("z-1.0.0", { experimentId: "GF-M06" }),
  });
  assert.deepEqual(result.declarations.map(d => [d.file, d.relation, d.admittedModelVersionId]), [
    ["x-1.0.0.json", "admitted_version", "x-1_0_0"], ["x-1.1.0.json", "revision_of_admitted", "x-1_0_0"],
    ["y-1.0.0.json", "separate_producer", "x-1_0_0"], ["z-1.0.0.json", "no_registered_experiment", null]]);
  assert.deepEqual(result.declarations[1].revision, { historicalVersion: "x-1.0.0", revisedExperimentStatus: "not_run" });
  assert.deepEqual(result.examples, ["x-1.0.0-example.json"]);
  assert.deepEqual(result.declarations[0].closure, { complete: true, missing: [], extra: [] });
  assert.equal(result.declarations[0].verifiedFiles, 4);
  assert.deepEqual(result.totals, { declarations: 4, examples: 1, admittedVersion: 1, revisionOfAdmitted: 1, separateProducer: 1,
    noRegisteredExperiment: 1, externallyPinned: 0, closureComplete: 4, closureIncomplete: 0 });
});

test("reports, without failing, a pinned producer whose declared dependencies differ from its imports", () => {
  const result = check({
    "x-1.0.0.json": declaration("x-1.0.0", {}, { dependencies: [pinned("__init__.py")] }),
    "x-0.9.0.json": declaration("x-0.9.0", { experimentId: "GF-M06" }, { dependencies: [pinned("cash.py"), pinned("__init__.py"), pinned("model.py")] }),
  });
  assert.deepEqual(result.declarations.map(d => [d.file, d.closure]), [
    ["x-0.9.0.json", { complete: true, missing: [], extra: ["services/quant-engine/gefi_quant/model.py"] }],
    ["x-1.0.0.json", { complete: false, missing: ["services/quant-engine/gefi_quant/cash.py"], extra: [] }]]);
  // A declaration that pins no producer bytes is reported as externally pinned, with no closure.
  const external = check({ "x-1.0.0.json": declaration("x-1.0.0", {}, { sha256: undefined, dependencies: undefined }) });
  assert.deepEqual([external.declarations[0].producer.pin, external.declarations[0].closure, external.totals.externallyPinned], ["external", null, 1]);
});

test("fails on drifted, missing or malformed pins and on mismatched identity", () => {
  const cases: [string, Record<string, unknown>, RegExp][] = [
    ["changed producer bytes", declaration("x-1.0.0", {}, { sha256: "0".repeat(64) }), /declaration_pin_mismatch:x\.json:services\/quant-engine\/gefi_quant\/model\.py/],
    ["changed dependency", declaration("x-1.0.0", {}, { dependencies: [{ ...pinned("cash.py"), sha256: "1".repeat(64) }] }), /declaration_pin_mismatch:x\.json:.*cash\.py/],
    ["changed protocol", declaration("x-1.0.0", { evidence: { protocol: "evaluation/gfm_protocols/GF-X1.json", protocolSha256: "2".repeat(64) } }), /declaration_pin_mismatch:x\.json:evaluation/],
    ["missing file", declaration("x-1.0.0", { evidence: { inputs: { path: "services/quant-engine/tests/none.json", sha256: "3".repeat(64) } } }), /declaration_pin_missing/],
    ["escaping path", declaration("x-1.0.0", { evidence: { inputs: { path: "../outside.json", sha256: "3".repeat(64) } } }), /declaration_pin_missing/],
    ["malformed digest", declaration("x-1.0.0", { evidence: { inputs: { path: "evaluation/gfm_protocols/GF-X1.json", sha256: "abc" } } }), /declaration_pin_invalid/],
    ["version id", declaration("x-1.0.0", {}, { modelVersionId: "x-1_0_1" }), /declaration_version_id_mismatch:x\.json:x-1\.0\.0:x-1_0_1/],
    ["definition", declaration("x-1.0.0", { modelDefinitionId: "model-other" }), /declaration_definition_mismatch:x\.json:GF-X1/],
    ["module path", declaration("x-1.0.0", {}, { path: "services/quant-engine/gefi_quant/cash.py", sha256: sha(SOURCES["cash.py"]) }), /declaration_invalid:x\.json:path/],
    ["kind", { ...declaration("x-1.0.0"), declaration: "something-else" }, /declaration_invalid:x\.json:kind/],
    ["revision without its history", declaration("x-1.1.0"), /declaration_revision_unlinked:x\.json:GF-X1:x-1\.0\.0/],
  ];
  for (const [label, body, error] of cases) assert.throws(() => check({ "x.json": body }), error, label);
  assert.throws(() => check({ "x.json": "{not json" }), /declaration_invalid:x\.json/);
  assert.throws(() => check({ "x-example.json": { input: {} } }), /declaration_example_orphaned/);
  // The admitted version must have the admitted engine bytes and id: a declaration cannot claim another engine's result.
  assert.throws(() => check({ "x.json": declaration("x-1.0.0") }, [{ ...ADMITTED, engineSha256: "4".repeat(64) }]), /declaration_engine_mismatch:x\.json:GF-X1/);
  assert.throws(() => check({ "x.json": declaration("x-1.0.0") }, []), /declaration_admission_missing:x\.json:GF-X1/);
});

test("every declaration in the repository holds against the producers that GF-M admission binds", async () => {
  const producerRoot = join(platform, "services/quant-engine");
  const protocols = loadProtocols(join(platform, "evaluation/gfm_protocols")).map(({ protocol }) => protocol);
  const plans = JSON.parse(readFileSync(join(platform, "ci/financial-owner-reference-plans.json"), "utf8"));
  const admitted = await Promise.all(protocols.map(async protocol => {
    const identity = await producerIdentity(protocol, plans, producerRoot);
    return { experimentId: protocol.experimentId, modelDefinitionId: protocol.modelDefinitionId, modelVersionId: identity.modelVersionId,
      module: identity.producer.module, version: identity.producer.version, engineSha256: identity.engine.sha256 };
  }));
  const result = checkModelDeclarations({ root: platform, producerRoot, declarations: join(producerRoot, "declarations"),
    protocols: Object.fromEntries(protocols.map(p => [p.experimentId, { modelDefinitionId: p.modelDefinitionId }])), admitted,
    closure: closure(producerRoot) });
  const files = readdirSync(join(producerRoot, "declarations")).filter(name => name.endsWith(".json"));
  assert.equal(result.totals.declarations + result.totals.examples, files.length);
  // Every revision of an admitted producer names the admitted version as its history and has not run its own experiment.
  for (const d of result.declarations.filter(d => d.relation === "revision_of_admitted")) {
    assert.equal(d.revision?.historicalVersion.replace(/\./g, "_"), d.admittedModelVersionId, d.file);
  }
});
