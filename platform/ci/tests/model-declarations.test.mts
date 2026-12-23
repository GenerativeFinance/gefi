import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { cpSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { loadProtocols, producerIdentity } from "../gfm-experiment-admission.mts";
import { firstViolation } from "../declaration-schema.mts";
import { checkModelDeclarations, type AdmittedProducer } from "../model-declarations.mts";

const platform = fileURLToPath(new URL("../..", import.meta.url));
const sha = (text: string | Buffer) => createHash("sha256").update(text).digest("hex");
const closure = (producerRoot: string) => (paths: string[]) =>
  JSON.parse(execFileSync(process.env.GEFI_PYTHON ?? "python3", [join(platform, "ci/import_closure.py"), producerRoot, ...paths], { encoding: "utf8" }));

const SOURCES = { "__init__.py": "", "model.py": "from .cash import x\n", "cash.py": "x = 1\n" };
const PROTOCOL = '{"experimentId":"GF-M901"}\n';

/** A temporary platform/ with one producer, one protocol and the given declarations. */
const SCHEMA = "packages/schemas/src/domain/model-declaration.schema.json";
function fixture(declarations: Record<string, unknown>, sources: Record<string, string> = SOURCES) {
  const root = mkdtempSync(join(tmpdir(), "gefi-declarations-"));
  const producerRoot = join(root, "services/quant-engine");
  mkdirSync(join(producerRoot, "gefi_quant"), { recursive: true });
  mkdirSync(join(producerRoot, "declarations"));
  mkdirSync(join(root, "evaluation/gfm_protocols"), { recursive: true });
  for (const [name, text] of Object.entries(sources)) writeFileSync(join(producerRoot, "gefi_quant", name), text);
  cpSync(join(platform, SCHEMA), join(root, SCHEMA));
  mkdirSync(join(producerRoot, "declarations/accountability"));
  writeFileSync(join(root, "evaluation/gfm_protocols/GF-M901.json"), PROTOCOL);
  for (const [name, body] of Object.entries(declarations)) {
    mkdirSync(join(producerRoot, "declarations", name, ".."), { recursive: true });
    writeFileSync(join(producerRoot, "declarations", name), typeof body === "string" ? body : JSON.stringify(body, null, 1));
  }
  return { root, producerRoot };
}

const pinned = (path: string, sources = SOURCES) => ({ path: `services/quant-engine/gefi_quant/${path}`, sha256: sha(sources[path as keyof typeof SOURCES]) });
const ACCOUNTABLE = { owner: "Fixture owner (role)", prohibitedUses: ["live decisions"], dataRequirement: "none" };
const declaration = (version: string, extra: Record<string, unknown> = {}, producer: Record<string, unknown> = {}) => ({
  declaration: "model-version-declaration", modelDefinitionId: "model-x", experimentId: "GF-M901",
  producer: { version, modelVersionId: version.replace(/\./g, "_"), module: "gefi_quant.model", entry: "gefi_quant.model.run",
    ...pinned("model.py"), dependencies: [pinned("cash.py"), pinned("__init__.py")], ...producer },
  evidence: { protocol: "evaluation/gfm_protocols/GF-M901.json", protocolSha256: sha(PROTOCOL) },
  // The 14 universal fields (#1278), and inline accountability, as a declaration added after #1278 carries it.
  issue: 1, capability: "deterministic", units: "USD", horizon: "one period", rounding: "none", missingValues: "refused",
  permittedUse: ["synthetic test fixture"], limitations: [], inputSchema: {}, outputSchema: {},
  ...ACCOUNTABLE,
  ...extra,
});
const ADMITTED: AdmittedProducer = { experimentId: "GF-M901", modelDefinitionId: "model-x", modelVersionId: "x-1_0_0",
  module: "gefi_quant.model", version: "x-1.0.0", engineSha256: sha(SOURCES["model.py"]) };

function check(declarations: Record<string, unknown>, admitted: AdmittedProducer[] = [ADMITTED], sources = SOURCES) {
  const { root, producerRoot } = fixture(declarations, sources);
  try {
    return checkModelDeclarations({ root, producerRoot, declarations: join(producerRoot, "declarations"),
      protocols: { "GF-M901": { modelDefinitionId: "model-x" } }, admitted, closure: closure(producerRoot) });
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

/** #1278: the 110 declarations the pending list started with (".json" omitted). The list may lose entries, never gain them. */
const PENDING_CEILING = new Set(`
avellaneda-stoikov-replay-1.0.0 basel-rwa-1.0.0 basel-rwa-1.0.1 basel-rwa-controls-1.0.0
black76-forward-greeks-1.0.0 breakout-1.0.0 carry-trade-1.0.0 carve-out-1.0.0 carve-out-1.1.0
carve-out-intercompany-1.0.0 claim-anomaly-1.0.0 claim-anomaly-1.1.0 commodity-flow-interface-1.0.0
convertible-arb-1.0.0 credit-memo-facts-1.1.0 credit-oracle-1.0.0 credit-oracle-missing-1.0.0
cross-sectional-reversion-1.0.0 debt-1.0.0 deposit-behavior-1.0.0 deposit-retention-grouped-1.0.0
disclosure-facts-1.1.0 ecl-1.0.0 execution-completion-policy-1.0.0 filing-sentiment-1.0.0
financed-startup-1.0.0 fixed-income-arb-1.0.0 fraud-graph-1.0.0 fraud-graph-transaction-1.0.0
fund-cash-dispersion-1.0.0 fund-cash-dispersion-1.1.0 futures-calendar-marks-1.0.0 fx-triangular-cycle-1.0.0
growth-equity-1.0.0 growth-equity-exit-1.0.0 infrastructure-1.0.0 infrastructure-indexed-tariffs-1.0.0
ipo-1.0.0 ipo-comparables-1.0.0 irrbb-1.0.0 irrbb-gap-ledger-1.0.0 kyb-graph-1.0.0 kyb-graph-1.1.0
l2-replay-exact-clock-1.0.0 lease-buy-1.0.0 liquidation-1.0.0 liquidity-stress-1.0.0 lp-report-facts-1.0.0
lp-treasury-1.0.0 macro-factor-bridge-1.0.0 macro-signal-1.0.0 mbo-1.1.0 merger-arbitrage-spread-1.0.0
momentum-pit-availability-1.0.0 momentum-screener-1.0.0 monte-carlo-run-1.0.0 mortgage-hazard-1.0.0
multifactor-ranking-1.0.0 pairs-financing-ledger-1.0.0 paper-book-execution-1.0.0 payment-router-1.0.0
portfolio-optimiser-1.0.0 project-finance-1.0.0 project-finance-joint-stress-1.0.0
project-finance-sensitivity-1.0.0 purchase-allocation-1.0.0 purchase-allocation-stepup-1.0.0
purchase-policy-journals-1.0.0 re-development-1.0.0 re-development-appraisal-1.0.0
re-development-phase-stress-1.0.0 re-underwriting-1.0.0 re-underwriting-comparables-1.0.0
re-underwriting-comparables-1.1.0 real-options-1.0.0 recapitalization-1.0.0 recapitalization-1.1.0
recapitalization-equity-rounds-1.0.0 renewable-1.1.0 renewable-ppa-project-1.0.0 reserving-intervals-1.0.0
reversal-detector-1.0.0 runway-1.0.0 scenario-comparison-1.0.0 scenario-comparison-1.1.0
securitization-stress-1.1.0 securitization-waterfall-1.1.0 signal-composition-1.0.0 spin-off-1.0.0
spin-off-1.1.0 startup-1.0.0 startup-unit-economics-1.0.0 stat-arb-causal-1.0.0 strategy-joint-lots-1.0.0
strategy-nonlinear-costs-1.0.0 tax-residency-1.0.0 tax-residency-1.1.0 tm-explainer-claim-review-1.0.0
trade-doc-ocr-recovery-1.0.0 trade-document-review-1.0.0 trend-following-1.0.0 underwriting-pricing-1.0.0
vc-valuation-1.0.0 vendor-identity-review-1.0.0 vendor-risk-1.0.0 vol-arb-black76-residual-1.0.0
vol-arb-black76-residual-1.1.0 working-capital-accounting-1.0.0 working-capital-schedule-1.0.0
yield-curve-1.0.0
`.trim().split(/\s+/).map(name => `${name}.json`));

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
    noRegisteredExperiment: 1, externallyPinned: 0, closureComplete: 4, closureIncomplete: 0, schemaValidated: 4,
    accountabilityInline: 4, accountabilityCompanion: 0, accountabilityPending: 0, pendingListed: 0 });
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
    ["changed protocol", declaration("x-1.0.0", { evidence: { protocol: "evaluation/gfm_protocols/GF-M901.json", protocolSha256: "2".repeat(64) } }), /declaration_pin_mismatch:x\.json:evaluation/],
    ["missing file", declaration("x-1.0.0", { evidence: { inputs: { path: "services/quant-engine/tests/none.json", sha256: "3".repeat(64) } } }), /declaration_pin_missing/],
    ["escaping path", declaration("x-1.0.0", { evidence: { inputs: { path: "../outside.json", sha256: "3".repeat(64) } } }), /declaration_pin_missing/],
    ["malformed digest", declaration("x-1.0.0", { evidence: { inputs: { path: "evaluation/gfm_protocols/GF-M901.json", sha256: "abc" } } }), /declaration_pin_invalid/],
    ["version id", declaration("x-1.0.0", {}, { modelVersionId: "x-1_0_1" }), /declaration_version_id_mismatch:x\.json:x-1\.0\.0:x-1_0_1/],
    ["definition", declaration("x-1.0.0", { modelDefinitionId: "model-other" }), /declaration_definition_mismatch:x\.json:GF-M901/],
    ["module path", declaration("x-1.0.0", {}, { path: "services/quant-engine/gefi_quant/cash.py", sha256: sha(SOURCES["cash.py"]) }), /declaration_invalid:x\.json:path/],
    ["kind", { ...declaration("x-1.0.0"), declaration: "something-else" }, /declaration_invalid:x\.json:kind/],
    ["revision without its history", declaration("x-1.1.0"), /declaration_revision_unlinked:x\.json:GF-M901:x-1\.0\.0/],
  ];
  for (const [label, body, error] of cases) assert.throws(() => check({ "x.json": body }), error, label);
  assert.throws(() => check({ "x.json": "{not json" }), /declaration_invalid:x\.json/);
  assert.throws(() => check({ "x-example.json": { input: {} } }), /declaration_example_orphaned/);
  // The admitted version must have the admitted engine bytes and id: a declaration cannot claim another engine's result.
  assert.throws(() => check({ "x.json": declaration("x-1.0.0") }, [{ ...ADMITTED, engineSha256: "4".repeat(64) }]), /declaration_engine_mismatch:x\.json:GF-M901/);
  assert.throws(() => check({ "x.json": declaration("x-1.0.0") }, []), /declaration_admission_missing:x\.json:GF-M901/);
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
  // #1278: every declaration validates; the pending list only shrinks from the 110 entries it started with (104 on main
  // at 7ea8ec55 and 6 that open PRs add), and an entry for a file not on main must name its PR.
  assert.equal(result.totals.schemaValidated, result.totals.declarations);
  const pending = JSON.parse(readFileSync(join(producerRoot, "declarations/accountability/pending.json"), "utf8")).files as { file: string; pr?: number }[];
  assert.equal(PENDING_CEILING.size, 110);
  assert.deepEqual(pending.filter(e => !PENDING_CEILING.has(e.file)).map(e => e.file), [], "pending list may only shrink");
  assert.deepEqual(pending.map(e => e.file), pending.map(e => e.file).sort(), "pending list sorted");
  for (const entry of pending) assert.ok(files.includes(entry.file) || entry.pr !== undefined, entry.file);
  // Every revision of an admitted producer names the admitted version as its history and has not run its own experiment.
  for (const d of result.declarations.filter(d => d.relation === "revision_of_admitted")) {
    assert.equal(d.revision?.historicalVersion.replace(/\./g, "_"), d.admittedModelVersionId, d.file);
  }
});

const strip = (body: Record<string, unknown>, ...keys: string[]) => Object.fromEntries(Object.entries(body).filter(([k]) => !keys.includes(k)));

test("#1514: green declaration and schema parents fail together when the added model needs an owner", () => {
  const { root, producerRoot } = fixture({ "x-1.0.0.json": declaration("x-1.0.0") });
  const declarations = join(producerRoot, "declarations");
  const addedFile = "x-1.1.0.json";
  const git = (...args: string[]) => execFileSync("git", ["-C", root, ...args],
    { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
  const commit = (label: string) => {
    git("add", ".");
    git("commit", "--quiet", "-m", label);
    return git("rev-parse", "HEAD");
  };
  const checkCandidate = () => checkModelDeclarations({ root, producerRoot, declarations,
    protocols: { "GF-M901": { modelDefinitionId: "model-x" } }, admitted: [ADMITTED], closure: closure(producerRoot) });

  try {
    git("init", "--quiet", "--initial-branch=base", "--template=");
    git("config", "user.name", "GeFi CI fixture");
    git("config", "user.email", "fixture@example.invalid");
    git("config", "commit.gpgsign", "false");
    const base = commit("Baseline declaration and schema");

    git("switch", "--quiet", "-c", "add-declaration");
    const legacy = strip(declaration("x-1.1.0", {
      evidence: { historical: { version: "x-1.0.0" }, revised: { experimentStatus: "not_run" } },
    }), "owner", "prohibitedUses", "dataRequirement");
    const declarationBytes = JSON.stringify(legacy);
    writeFileSync(join(declarations, addedFile), declarationBytes);
    // A pinned companion satisfies the original contract. The new policy requires an inline owner.
    writeFileSync(join(declarations, "accountability/x-1.1.0.json"), JSON.stringify({
      record: "model-version-accountability", version: "x-1.1.0",
      declarationSha256: sha(declarationBytes), ...ACCOUNTABLE, permittedUse: ["synthetic test fixture"],
    }));
    const additions = commit("Add declaration with companion accountability");
    assert.equal(checkCandidate().totals.accountabilityCompanion, 1);

    git("switch", "--quiet", "-c", "require-owner", base);
    const schemaPath = join(root, SCHEMA);
    const schema = JSON.parse(readFileSync(schemaPath, "utf8"));
    schema.$defs.declaration.required.push("owner");
    writeFileSync(schemaPath, JSON.stringify(schema));
    const policy = commit("Require inline model owner");
    assert.equal(checkCandidate().totals.accountabilityInline, 1);

    git("merge", "--quiet", "--no-ff", "-m", "Rehearse the combined candidate", additions);
    assert.equal(git("rev-parse", "HEAD^1"), policy);
    assert.equal(git("rev-parse", "HEAD^2"), additions);
    assert.throws(checkCandidate, (error: Error) => error.message ===
      `declaration_schema_invalid:${addedFile}:/owner`);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("#1278: a missing field, a wrong type and an unknown key each fail with the file and field", () => {
  const base = declaration("x-1.0.0");
  const cases: [string, Record<string, unknown>, string][] = [
    ["missing required field", strip(base, "capability"), "/capability"],
    ["wrong type", { ...base, issue: "1" }, "/issue"],
    ["unknown top-level key", { ...base, surprise: true }, "/surprise"],
    ["wrong producer field type", { ...base, producer: { ...(base.producer as object), version: 1 } }, "/producer/version"],
    ["partial accountability", strip(base, "prohibitedUses"), "/prohibitedUses"],
    ["dataRequirement outside its values", { ...base, dataRequirement: "sometimes" }, "/dataRequirement"],
    ["a new declaration's intended use as one string", { ...base, permittedUse: "synthetic test fixture" }, "/permittedUse"],
  ];
  for (const [label, body, pointer] of cases) {
    assert.throws(() => check({ "x.json": body }), (error: Error) => error.message === `declaration_schema_invalid:x.json:${pointer}`, label);
  }
});

test("#1278: a declaration without accountability fails unless the shrink-only pending list names it", () => {
  const bare = strip(declaration("x-1.0.0"), "owner", "prohibitedUses", "dataRequirement");
  assert.throws(() => check({ "x-1.0.0.json": bare }), /^Error: declaration_accountability_missing:x-1\.0\.0\.json$/);
  const pending = (files: object[]) => JSON.stringify({ files });
  const listed = check({ "x-1.0.0.json": bare, "accountability/pending.json": pending([{ file: "x-1.0.0.json" }, { file: "w-1.0.0.json", pr: 9999 }]) });
  assert.deepEqual([listed.declarations[0].accountability, listed.totals.accountabilityPending, listed.totals.pendingListed], ["pending", 1, 2]);
  // An entry whose declaration now carries the fields, or names neither a file nor a PR, is removed rather than kept.
  assert.throws(() => check({ "x-1.0.0.json": declaration("x-1.0.0"), "accountability/pending.json": pending([{ file: "x-1.0.0.json" }]) }),
    /declaration_pending_stale:x-1\.0\.0\.json/);
  assert.throws(() => check({ "x-1.0.0.json": declaration("x-1.0.0"), "accountability/pending.json": pending([{ file: "gone-1.0.0.json" }]) }),
    /declaration_pending_stale:gone-1\.0\.0\.json/);
});

test("#1278: a companion record binds accountability to the pinned declaration bytes", () => {
  const bare = strip(declaration("x-1.0.0"), "owner", "prohibitedUses", "dataRequirement");
  const bytes = JSON.stringify(bare, null, 1);
  const companion = (declarationSha256: string, extra: Record<string, unknown> = {}) => JSON.stringify({ record: "model-version-accountability",
    version: "x-1.0.0", declarationSha256, owner: "Fixture owner (role)", permittedUse: ["synthetic test fixture"],
    prohibitedUses: ["live decisions"], dataRequirement: "none", ...extra });
  const ok = check({ "x-1.0.0.json": bytes, "accountability/x-1.0.0.json": companion(sha(bytes)) });
  assert.deepEqual([ok.declarations[0].accountability, ok.totals.accountabilityCompanion], ["companion", 1]);
  // One changed byte of the declaration makes the companion stale; the declaration's own pins are unaffected.
  const changed = bytes.replace('"one period"', '"one periods"');
  assert.throws(() => check({ "x-1.0.0.json": changed, "accountability/x-1.0.0.json": companion(sha(bytes)) }), /^Error: declaration_accountability_stale:x-1\.0\.0$/);
  assert.throws(() => check({ "x-1.0.0.json": bytes, "accountability/x-1.0.0.json": companion(sha(bytes), { owner: "" }) }),
    /declaration_schema_invalid:accountability\/x-1\.0\.0\.json:\/owner/);
  assert.throws(() => check({ "x-1.0.0.json": bytes, "accountability/x-1.0.0.json": companion(sha(bytes), { dataRequirement: { kind: "snapshot" } }) }),
    /declaration_schema_invalid:accountability\/x-1\.0\.0\.json:\/dataRequirement/);
});

test("#1278: the schema subset refuses keywords it does not evaluate", () => {
  assert.throws(() => firstViolation({}, { type: "string", format: "date" }, "x"), /declaration_schema_keyword_unsupported:format/);
  const schema = JSON.parse(readFileSync(join(platform, SCHEMA), "utf8"));
  assert.equal(schema.$schema, "https://json-schema.org/draft/2020-12/schema");
  assert.deepEqual(schema.$defs.declaration.required, ["capability", "declaration", "experimentId", "horizon", "inputSchema", "issue",
    "limitations", "missingValues", "modelDefinitionId", "outputSchema", "permittedUse", "producer", "rounding", "units"]);
  assert.equal(schema.$defs.declaration.additionalProperties, false);
});
