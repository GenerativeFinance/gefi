import assert from "node:assert/strict";
import { execFile, execFileSync, spawnSync } from "node:child_process";
import { cpSync, mkdtempSync, readFileSync, renameSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import test, { after } from "node:test";
import { fileURLToPath } from "node:url";
import { pinnedCashProducer } from "../../apps/api/src/cash-producer.ts";
import { valuationOptionsFromEnvironment } from "../../apps/api/src/valuation-producer.ts";
import { bytesDigest, canonical, digest } from "../../packages/schemas/src/domain/common.ts";
import type { EvidenceRecords } from "../../packages/schemas/src/domain/evidence-bundle.ts";
import { buildEvidencePack } from "../../packages/schemas/src/domain/evidence-pack.ts";
import { createdAt, manifestBody } from "../../packages/schemas/src/domain/fixtures.ts";
import { buildManifest, type RunManifest } from "../../packages/schemas/src/domain/manifests.ts";
import { CashFlowArtifactV1 } from "../../packages/schemas/src/financial-cash-v1.ts";
import { CONTRACT_VERSION } from "../../packages/schemas/src/service-contracts.ts";
import { evidenceBundleFile, reproduce, runAddress } from "../../scripts/evidence-reproduce.mts";
import { environmentIdentity, sourceIdentity } from "../financial-identity.mts";

// Synthetic runs made here with the pinned producers, as the API and the financial lane make them, then reproduced.
const root = fileURLToPath(new URL("../..", import.meta.url));
const python = process.env.GEFI_PYTHON ?? "python3";
const executable = execFileSync(python, ["-c", "import sys; print(sys.executable)"], { encoding: "utf8" }).trim();
const json = (path: string) => JSON.parse(readFileSync(join(root, path), "utf8"));
const encode = (text: string) => new TextEncoder().encode(text);
const scope = manifestBody.scope;
const temporary = mkdtempSync(join(tmpdir(), "gefi-reproduce-test-"));
after(() => rmSync(temporary, { recursive: true, force: true }));

type JsonValue = string | number | boolean | null | JsonValue[] | { [key: string]: JsonValue };
type Changes = { environmentDigest?: string; parameters?: Record<string, unknown>; replayClass?: "exact_replay" | "approximate_rerun" | null };
type Body = Partial<RunManifest["body"]>;

/** The records of one passed run whose output `produce` returns for its manifest. */
async function records(kind: "cash_run" | "valuation_run", body: Body, produce: (manifest: RunManifest) => Promise<Uint8Array>, changes: Changes): Promise<EvidenceRecords> {
  const manifest = await buildManifest({ ...manifestBody, datasets: [], transforms: [], ...body, ...(changes.environmentDigest && { environmentDigest: changes.environmentDigest }),
    parameters: JSON.parse(JSON.stringify({ ...body.parameters, ...changes.parameters })), ceilings: { ...manifestBody.ceilings, artifactBytes: 4_194_304 } });
  const { manifestId, body: { modelVersionId, sourceRevision, environmentDigest, parameters } } = manifest;
  const output = await produce(manifest);
  const plan = { schemaVersion: "gefi.domain.v1", id: "run-1", version: "v1", scope, manifestId, requiredArtifactRoles: ["result"], requiredSuite: false,
    criteria: [{ id: "valid", metricId: "valid", unit: "boolean", operator: "eq", threshold: 1, description: "Typed output matched" }] };
  const attempt = { id: "attempt-1", runId: "run-1", manifestId, parentAttemptId: null, createdAt };
  const receipt = { id: "receipt-1", scope, runId: "run-1", attemptId: "attempt-1", manifestId, modelVersionId, createdAt,
    artifact: { id: "artifact-1", sha256: await bytesDigest(output), bytes: output.length, mediaType: "application/json" } };
  const result = { schemaVersion: "gefi.domain.v1", id: "result-1", experimentId: "run-1", experimentVersion: "v1", scope,
    wire: { schemaVersion: CONTRACT_VERSION, runId: "run-1", status: "passed", sourceRevision }, attemptId: "attempt-1", parentAttemptId: null, manifestId,
    environmentDigest, dataVersions: [], configurationDigest: await digest("configuration", parameters), criteriaDigest: await digest("criteria", plan.criteria),
    metrics: [{ id: "valid", value: 1, unit: "boolean", denominator: null, interval: null }], artifacts: [{ role: "result", receiptId: "receipt-1" }],
    suite: null, processExitCode: 0, startedAt: createdAt, completedAt: createdAt,
    states: { computation: "passed", proof: "not_run", privacy: "not_run", review: "unreviewed" }, limitations: ["Synthetic fixture only"] };
  const replayClass = changes.replayClass === undefined ? "exact_replay" : changes.replayClass;
  return { kind, createdBy: "creator", manifest, plan, attempt, result, receipt, artifact: output, protocol: null,
    reproduction: replayClass && { replayClass, command: "pnpm evidence:reproduce run-1.json" }, reviews: [], replays: [] };
}

const cash = await pinnedCashProducer(executable);
const cashInput = json("packages/calc/fixtures/cash-flow-v1.json").cases[0].input;
const cashRun = (changes: Changes = {}) => records("cash_run", { modelDefinitionId: "model-cash", modelVersionId: "cashflow-1_0_0",
  sourceRevision: cash.sourceRevision, sourceDigest: cash.engineDigest, environmentDigest: cash.environmentDigest,
  engine: { id: "cashflow-1-0-0", sha256: cash.engineDigest, bytes: cash.engineBytes, mediaType: "application/x-python" }, parameters: { input: cashInput } },
async ({ manifestId, body }) => {
  const outcome = await cash.produce(cashInput, { scope, runId: "run-1", attemptId: "attempt-1", manifestId, sourceRevision: cash.sourceRevision,
    engineDigest: cash.engineDigest, environmentDigest: body.environmentDigest });
  assert.ok("artifact" in outcome);
  return encode(canonical(CashFlowArtifactV1.parse(outcome.artifact)));
}, changes);

const producers = (await valuationOptionsFromEnvironment({ GEFI_VALUATION_PYTHON: executable }))!;
const valuationInputs: Record<string, Record<string, JsonValue>> = {
  "startup-1_0_0": json("services/quant-engine/tests/reference_studies/startup-2026-12-04-inputs.json").cases[0].input,
  "vc-valuation-1_0_0": json("docs/financial/examples/valuation-api/GF-M32-request.json").input,
};
const valuationRun = (version = "startup-1_0_0", changes: Changes = {}) => {
  const producer = producers.get(version)!;
  return records("valuation_run", { modelDefinitionId: producer.definitionId, modelVersionId: version, sourceRevision: producer.sourceRevision,
    sourceDigest: producer.sourceDigest, environmentDigest: producer.environmentDigest, engine: producer.engine,
    parameters: { input: valuationInputs[version]!, configuration: producer.configuration } },
  async ({ manifestId }) => {
    const outcome = await producer.produce(valuationInputs[version]!);
    assert.ok("output" in outcome);
    return encode(canonical({ runId: "run-1", attemptId: "attempt-1", manifestId, modelVersionId: version, output: outcome.output }));
  }, changes);
};

/** An admitted GF-M fixture bundle: made at another revision, and possibly on another interpreter. */
function gfmFixture(experimentId = "GF-M31", path = `ci/fixtures/gfm-admission-${experimentId}.json`): EvidenceRecords {
  const { manifest, plan, attempt, result, receipt, report } = json(path);
  return { kind: "gfm_experiment", createdBy: "financial-conformance", manifest, plan, attempt, result, receipt, artifact: encode(report.content),
    protocol: new Uint8Array(readFileSync(join(root, `evaluation/gfm_protocols/${experimentId}.json`))),
    reproduction: { replayClass: "exact_replay", command: `pnpm evidence:reproduce ${experimentId}.json` }, reviews: [], replays: [] };
}

/** An experiment admitted from this checkout: the fixture's records for the identity and report measured now. */
async function gfmHere(selection = "GF-M31", path?: string): Promise<EvidenceRecords> {
  const [experimentId] = selection.split("@");
  const fixture = gfmFixture(experimentId, path) as EvidenceRecords & { manifest: RunManifest; plan: object; attempt: object; result: object; receipt: { artifact: object } };
  execFileSync(executable, [join(root, "evaluation/gfm_protocol_versions.py"), temporary, selection], { cwd: root, env: { ...process.env, PYTHONPATH: join(root, "services/quant-engine"), PYTHONDONTWRITEBYTECODE: "1" } });
  const report = new Uint8Array(readFileSync(join(temporary, `${experimentId}.json`)));
  const [source, environment] = [await sourceIdentity(root), await environmentIdentity(root, executable)];
  const { measurement } = JSON.parse(new TextDecoder().decode(report));
  const manifest = await buildManifest({ ...fixture.manifest.body, sourceRevision: source.revision, sourceDigest: source.sourceDigest,
    environmentDigest: environment.environmentDigest, parameters: { ...fixture.manifest.body.parameters, measurement } });
  const { manifestId } = manifest;
  const result = fixture.result as { wire: object };
  return { ...fixture, manifest, plan: { ...fixture.plan, manifestId }, attempt: { ...fixture.attempt, manifestId }, artifact: report,
    receipt: { ...fixture.receipt, manifestId, artifact: { ...fixture.receipt.artifact, sha256: await bytesDigest(report), bytes: report.length } },
    result: { ...result, manifestId, environmentDigest: environment.environmentDigest, wire: { ...result.wire, sourceRevision: source.revision },
      configurationDigest: await digest("configuration", manifest.body.parameters) } };
}

type File = Awaited<ReturnType<typeof evidenceBundleFile>>;
const stored = async (run: EvidenceRecords) => JSON.parse(JSON.stringify(await evidenceBundleFile(run))) as File;
const run = (file: unknown, allowEnvironmentDifference = false) => reproduce(file, { python, allowEnvironmentDifference });
const other = "0".repeat(64);

test("cash and valuation bundles made here reproduce identically", async () => {
  for (const records of [await cashRun(), await valuationRun(), await valuationRun("vc-valuation-1_0_0")]) {
    const file = await stored(records);
    const result = await run(file);
    assert.equal(result.outcome, "identical", JSON.stringify(result));
    assert.equal(result.observedOutput, (records.receipt as { artifact: { sha256: string } }).artifact.sha256);
    assert.equal(result.bundleDigest, file.bundle.bundleDigest);
  }
});

test("a bundle reproduces without the output bytes", async () => {
  assert.equal((await run(await stored({ ...await cashRun(), artifact: undefined }))).outcome, "identical");
});

test("the first differing item is named when a record or a reference changes", async () => {
  const cases: [string, (file: File) => void][] = [
    // Records that still agree with each other: the rebuilt bundle is compared with the given one.
    ["reproduction", f => { f.records.reproduction!.command = "another command"; }],
    ["outcome", f => { (f.records.result as { limitations: string[] }).limitations = ["Another limitation"]; }],
    ["runtime", f => { (f.bundle.items.runtime as { bound: { sha256: string }[] }).bound[1]!.sha256 = other; }],
    ["bundle", f => { f.bundle.bundleDigest = other; }],
    ["replays", f => { f.bundle.replays.push({ kind: "replay", id: "replay-1", sha256: other }); }],
    // Records that no longer belong together.
    ["configuration", f => { (f.records.manifest as RunManifest).body.parameters.input = {}; }],
    ["validation", f => { (f.records.attempt as { id: string }).id = "attempt-2"; }],
    ["validation", f => { f.records.artifact = Buffer.from("another output").toString("base64"); }],
  ];
  for (const [item, change] of cases) {
    const file = await stored(await cashRun());
    change(file);
    const result = await run(file);
    // A changed limitation changes the result record too, and `validation` comes before `outcome`.
    assert.deepEqual([result.outcome, result.item, result.reason], ["different", item === "outcome" ? "validation" : item, "record_digest_mismatch"], item);
  }
});

test("an output the producer does not return is different, even when every digest agrees", async () => {
  const original = await valuationRun();
  const output = encode(new TextDecoder().decode(original.artifact).replace("GF-M31", "GF-M32"));
  const receipt = original.receipt as { artifact: object };
  const forged = { ...original, artifact: output, receipt: { ...receipt, artifact: { ...receipt.artifact, sha256: await bytesDigest(output), bytes: output.length } } };
  const result = await run(await stored(forged));
  assert.deepEqual([result.outcome, result.item, result.reason, result.outputMatch], ["different", "validation", "output_digest_mismatch", false]);

  const refused = await valuationRun("startup-1_0_0", { parameters: { input: { ...valuationInputs["startup-1_0_0"], openingCashMinor: "x" } } });
  assert.deepEqual([(await run(await stored(refused))).reason, (await run(await stored(refused))).outcome], ["producer_refused_input", "different"]);
});

test("a bundle that cannot be executed here says why", async () => {
  const manifest = async (change: (body: RunManifest["body"]) => object) => {
    // Every record names the manifest, so the run is rebuilt around the changed one.
    const base = (await valuationRun()).manifest as RunManifest;
    return records("valuation_run", { ...base.body, ...change(base.body) }, async () => encode("{}"), {});
  };
  const cases: [string, string | undefined, EvidenceRecords][] = [
    ["no_replay_class", undefined, await cashRun({ replayClass: null })],
    ["input_not_in_bundle", undefined, await valuationRun("startup-1_0_0", { parameters: { input: undefined, inputSha256: other } })],
    ["environment_differs", undefined, await cashRun({ environmentDigest: other })],
    ["producer_differs", "engine", await manifest(body => ({ engine: { ...body.engine, sha256: other } }))],
    ["producer_unavailable", "valuation_version_unsupported", await manifest(() => ({ modelVersionId: "startup-9_9_9" }))],
  ];
  for (const [reason, detail, records] of cases) {
    const result = await run(await stored(records));
    assert.deepEqual([result.outcome, result.reason, result.detail], ["not_reproducible", reason, detail]);
  }
  for (const file of [null, {}, { version: "gefi.evidence-bundle-file.v1", bundle: {}, records: {} }, { ...await stored(await cashRun()), version: "v2" }]) {
    assert.deepEqual([(await run(file)).outcome, (await run(file)).reason], ["not_reproducible", "bundle_file_invalid"]);
  }
  assert.equal((await reproduce(await stored(await cashRun()), { python: "/no/such/python" })).reason, "python_unavailable");
});

test("an approximate rerun is inconclusive, never identical, though its output matches", async () => {
  for (const records of [await cashRun({ environmentDigest: other }), await valuationRun("startup-1_0_0", { environmentDigest: other })]) {
    const result = await run(await stored(records), true);
    assert.deepEqual([result.outcome, result.reason, result.outputMatch, result.runnerDifferences], ["inconclusive", "approximate_rerun_runner_differs", true, ["environment"]]);
  }
  const declared = await run(await stored(await cashRun({ replayClass: "approximate_rerun" })), true);
  assert.deepEqual([declared.outcome, declared.reason, declared.outputMatch], ["inconclusive", "approximate_rerun", true]);
  // The option does not weaken an exact replay on the original environment, or excuse a changed record.
  assert.equal((await run(await stored(await cashRun()), true)).outcome, "identical");
  const changed = await stored(await cashRun({ environmentDigest: other }));
  changed.bundle.bundleDigest = other;
  assert.equal((await run(changed, true)).outcome, "different");
});

/** The recorded GF-M32 API run. Its response omits the plan, whose criteria digest the result binds. */
function recordedValuation(): EvidenceRecords {
  const { manifest, attempt, result, receipt } = json("docs/financial/examples/valuation-api/GF-M32-response.json");
  const plan = { schemaVersion: "gefi.domain.v1", id: result.experimentId, version: result.experimentVersion, scope: result.scope, manifestId: manifest.manifestId,
    requiredArtifactRoles: ["valuation_result"], requiredSuite: false, criteria: [{ id: "valuation_artifact", metricId: "artifact_valid", unit: "boolean",
      operator: "eq", threshold: 1, description: "The pinned producer returned a bounded artifact with matching model and money context." }] };
  return { kind: "valuation_run", createdBy: "creator", manifest, plan, attempt, result, receipt, protocol: null,
    reproduction: { replayClass: "exact_replay", command: "pnpm evidence:reproduce GF-M32.json" }, reviews: [], replays: [] };
}

test("the recorded GF-M31, GF-M38 and GF-M32 runs report their other runner as found", async () => {
  for (const records of [gfmFixture("GF-M31"), gfmFixture("GF-M38"), recordedValuation()]) {
    const file = await stored(records);
    const found = await run(file);
    assert.equal(found.outcome, "not_reproducible", JSON.stringify(found));
    assert.ok(found.runnerDifferences!.includes(records.kind === "gfm_experiment" ? "source" : "environment"), JSON.stringify(found));
    const rerun = await run(file, true);
    assert.deepEqual([rerun.outcome, rerun.reason], ["inconclusive", "approximate_rerun_runner_differs"]);
    // The API run's output holds no environment, so another interpreter returns the bytes recorded on 7 December.
    if (records.kind === "valuation_run") assert.equal(rerun.outputMatch, true);
  }
});

test("a GF-M result admitted from this checkout reproduces through the replay lifecycle", async () => {
  const result = await run(await stored(await gfmHere()));
  const dirty = execFileSync("git", ["status", "--porcelain", "--", "."], { cwd: root, encoding: "utf8" }).trim() !== "";
  // Uncommitted changes are a source difference; CI always runs from a clean checkout.
  if (dirty && !process.env.CI) assert.deepEqual([result.reason, result.runnerDifferences], ["source_differs", ["source"]]);
  else assert.equal(result.outcome, "identical", JSON.stringify(result));
});

test("the retained GF-M88 v1 bundle is still accepted for reproduction here (#1835)", async () => {
  // Its protocol, producer and measurement code are compared with this checkout's before anything runs; an edit to
  // gfm_experiments.py, or losing v1, would answer `producer_differs`.
  const retained = gfmFixture("GF-M88", "ci/intelligence/fixtures/financial/cases/passed/gfm-admissions/GF-M88.json");
  const result = await run(await stored(retained), true);
  assert.deepEqual([result.outcome, result.reason], ["inconclusive", "approximate_rerun_runner_differs"], JSON.stringify(result));
});

test("a GF-M88 result made under protocol v1 still reproduces under v1, though a later version now runs (#1835)", async () => {
  const records = await gfmHere("GF-M88@v1", "ci/intelligence/fixtures/financial/cases/passed/gfm-admissions/GF-M88.json");
  const report = JSON.parse(new TextDecoder().decode(records.artifact!)) as { experimentVersion: string; protocolSha256: string };
  const { parameters } = (records.manifest as RunManifest).body;
  assert.deepEqual([report.experimentVersion, report.protocolSha256], ["v1", parameters.protocolSha256]);
  const result = await run(await stored(records));
  const dirty = execFileSync("git", ["status", "--porcelain", "--", "."], { cwd: root, encoding: "utf8" }).trim() !== "";
  if (dirty && !process.env.CI) assert.deepEqual([result.reason, result.runnerDifferences], ["source_differs", ["source"]]);
  // A protocol mismatch would be `producer_differs`. It ran, and its declared wall-clock value keeps it from being exact.
  else assert.deepEqual([result.outcome, result.reason], ["inconclusive", "approximate_rerun_wall_clock_metric"], JSON.stringify(result));
});

test("the command prints one JSON result and exits 0, 1 or 2", async () => {
  const path = join(temporary, "bundle.json");
  const command = (file: unknown, ...options: string[]) => {
    writeFileSync(path, JSON.stringify(file));
    // Started from another folder with a relative path, as a caller would.
    const { status, stdout } = spawnSync("pnpm", ["-s", "evidence:reproduce", relative(root, path), "--python", executable, ...options], { cwd: root, encoding: "utf8",
      env: { ...process.env, INIT_CWD: undefined } });
    return [status, JSON.parse(stdout).outcome];
  };
  const file = await stored(await cashRun());
  assert.deepEqual(command(file), [0, "identical"]);
  assert.deepEqual(command({ ...file, bundle: { ...file.bundle, bundleDigest: other } }), [1, "different"]);
  assert.deepEqual(command({}), [2, "not_reproducible"]);
  assert.deepEqual(command(await stored(await cashRun({ environmentDigest: other })), "--allow-environment-difference"), [2, "inconclusive"]);
});

test("a missing dependency is refused by name, for each producer (#1565)", async () => {
  // On a copy of the files the command reads, so that the checkout is not touched.
  const copy = join(temporary, "platform");
  for (const path of ["apps/api/src", "packages/schemas/src", "packages/schemas/package.json", "contracts", "scripts", "evaluation/gfm-expected-inventory.v1.json", "services/quant-engine/gefi_quant", "services/quant-engine/declarations", "package.json"]) {
    cpSync(join(root, path), join(copy, path), { recursive: true });
  }
  cpSync(join(root, "ci"), join(copy, "ci"), { recursive: true, filter: path => path === join(root, "ci") || (statSync(path).isFile() && /\.(?:mts|json)$/.test(path)) });
  for (const path of ["apps/api/node_modules", "packages/schemas/node_modules"]) symlinkSync(join(root, path), join(copy, path));
  const path = join(temporary, "dependency.json");
  const command = () => { const r = spawnSync(process.execPath, ["--import", join(root, "apps/api/node_modules/tsx/dist/loader.mjs"), "scripts/evidence-reproduce.mts", path, "--python", executable], { cwd: copy, encoding: "utf8" }); if (!r.stdout) throw new Error(r.stderr.slice(0, 1500)); return JSON.parse(r.stdout); };
  for (const [records, missing] of [[await cashRun(), "gefi_quant/cash.py"], [await valuationRun("startup-1_0_0"), "gefi_quant/startup.py"], [await valuationRun("startup-1_0_0"), "declarations/startup-1.0.0.json"]] as const) {
    writeFileSync(path, JSON.stringify(await stored(records)));
    assert.equal(command().outcome, "identical");
    const file = join(copy, "services/quant-engine", missing);
    renameSync(file, `${file}.away`);
    const { outcome, reason, detail } = command();
    assert.deepEqual([outcome, reason, detail], ["not_reproducible", "producer_unavailable", `missing:services/quant-engine/${missing}`]);
    renameSync(`${file}.away`, file);
  }
});

/** A cash run with the approving review that an export needs. */
async function approvedCashRun() {
  const run = await cashRun(), { bundle: { subjectDigest } } = await evidenceBundleFile(run);
  return { ...run, reviews: [{ id: "review-a", scope: "numerical_validation", decision: "approve", reason: "Synthetic", reviewerId: "reviewer",
    requestedBy: "requester", subjectDigest, decidedAt: "2026-12-23T10:00:00Z" }] };
}

test("the command reproduces an export archive and refuses an altered one", async () => {
  const path = join(temporary, "export.tar");
  const states = { numerical_validation: "approved", scientific_evaluation: "none", research_use: "none", paper_use: "none" };
  const command = (archive: Uint8Array) => {
    writeFileSync(path, archive);
    const { status, stdout } = spawnSync("pnpm", ["-s", "evidence:reproduce", path, "--python", executable], { cwd: root, encoding: "utf8" });
    const { outcome, reason } = JSON.parse(stdout);
    return [status, outcome, reason];
  };
  for (const withheld of [null, { snapshotId: "snapshot-a", reason: "rights_expired" }]) {
    const records = await approvedCashRun();
    const { bundle } = await evidenceBundleFile(records);
    const { archive } = await buildEvidencePack({ bundle, records, scope: "numerical_validation", states, registerRow: null, withheld });
    assert.deepEqual(command(archive), [0, "identical", undefined]);
    const altered = Uint8Array.from(archive);
    altered[600]! ^= 1;
    assert.deepEqual(command(altered), [2, "not_reproducible", "bundle_file_invalid"]);
  }
});

test("the command reproduces a run by its id, read from the project API (#1265)", async () => {
  const records = await approvedCashRun();
  const { bundle } = await evidenceBundleFile(records);
  const states = { numerical_validation: "approved", scientific_evaluation: "none", research_use: "none", paper_use: "none" };
  const { archive, sha256 } = await buildEvidencePack({ bundle, records, scope: "numerical_validation", states, registerRow: null, withheld: null });
  const requests: (string | undefined)[][] = [];
  let answer: { status: number; body: Uint8Array | string; headers?: Record<string, string> } = { status: 200, body: archive, headers: { "x-content-sha256": sha256 } };
  const server = createServer((request, response) => {
    requests.push([request.method, request.url, request.headers.authorization]);
    response.writeHead(answer.status, answer.headers).end(answer.body);
  });
  await new Promise<void>(done => { server.listen(0, "127.0.0.1", done); });
  const api = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const command = (token: string | undefined, ...args: string[]) => new Promise<{ status: unknown; stdout: string; stderr: string }>(done => {
    execFile("pnpm", ["-s", "evidence:reproduce", ...args, "--python", executable], { cwd: root, encoding: "utf8", env: { ...process.env, GEFI_API_TOKEN: token } },
      (error, stdout, stderr) => { done({ status: error ? error.code : 0, stdout, stderr }); });
  });
  const flags = ["--project", "project-a", "--kind", "cash_run", "--scope", "numerical_validation"];
  try {
    const read = async () => {
      const { status, stdout, stderr } = await command("gho_secret", "run-1", "--api", api, ...flags);
      assert.ok(!`${stdout}${stderr}`.includes("gho_secret"), "the token is never printed");
      const { outcome, reason, detail } = JSON.parse(stdout);
      return [status, outcome, reason, detail];
    };
    assert.deepEqual(await read(), [0, "identical", undefined, undefined]);
    assert.deepEqual(requests, [["GET", "/v1/projects/project-a/evidence-exports/cash_run/run-1?scope=numerical_validation", "Bearer gho_secret"]]);
    answer = { status: 403, body: JSON.stringify({ error: "evidence_export_review_missing" }) };
    assert.deepEqual(await read(), [2, "not_reproducible", "run_unavailable", "403:evidence_export_review_missing"]);
    answer = { status: 502, body: "<html>Private text</html>" };
    assert.deepEqual(await read(), [2, "not_reproducible", "run_unavailable", "502"]);
    answer = { status: 500, body: JSON.stringify({ error: "Private text" }) };
    assert.deepEqual(await read(), [2, "not_reproducible", "run_unavailable", "500"]);
    answer = { status: 200, body: archive, headers: { "x-content-sha256": other } };
    assert.deepEqual(await read(), [2, "not_reproducible", "run_unavailable", "archive_digest_mismatch"]);
    // A redirect could send the token elsewhere, so it is not followed.
    answer = { status: 302, body: "", headers: { location: `${api}/elsewhere` } };
    requests.length = 0;
    assert.deepEqual(await read(), [2, "not_reproducible", "run_unavailable", "api_unreachable"]);
    assert.equal(requests.length, 1);

    requests.length = 0;
    for (const [token, ...args] of [[undefined, "run-1", "--api", api, ...flags], ["gho_secret", "run-1", "--api", "http://api.example.test", ...flags], ["gho_secret", "run-1", "--api", api], ["gho_secret", "run-1", ...flags]] as [string | undefined, ...string[]][]) {
      const { status, stdout } = await command(token, ...args);
      assert.deepEqual([status, stdout], [2, ""]);
    }
    assert.deepEqual(requests, []);
  } finally {
    server.closeAllConnections();
    server.close();
  }
  const source = { api: "https://api.example.test", project: "a/b", kind: "valuation_run", scope: "paper_use", id: "../x" };
  assert.equal(runAddress(source), "https://api.example.test/v1/projects/a%2Fb/evidence-exports/valuation_run/..%2Fx?scope=paper_use");
  for (const change of [{ api: "ftp://api.example.test" }, { api: "https://user@api.example.test" }, { api: "https://:pass@api.example.test" }, { api: "https://api.example.test/v2" }, { kind: "other" }]) {
    assert.throws(() => runAddress({ ...source, ...change }));
  }
});
