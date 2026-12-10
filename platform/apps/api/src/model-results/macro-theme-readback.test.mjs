import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { beforeAll, test } from "vitest";
import { DOMAIN_VERSION, authorize, bytesDigest, canonical, digest } from "@gefi/schemas/domain/common";
import { ManifestRepository, buildManifest } from "@gefi/schemas/domain/manifests";
import { EvidenceRepository } from "@gefi/schemas/domain/evidence";
import { checkExperimentReceipt } from "../../../web/src/lib/m8/experiment-receipt.ts";
import { MACRO_THEME_ROLE, MACRO_PRODUCER_SHA256, readMacroThemeExposure } from "./macro-theme-readback.ts";

const root = new URL("../../../../", import.meta.url);
const producer = readFileSync(new URL("services/quant-engine/gefi_quant/macro_signal.py", root));
let exported, execution;
beforeAll(() => {
  const run = JSON.parse(execFileSync(process.env.TEST_MACRO_THEME_PYTHON ?? "python3", ["-B",
    new URL("evaluation/gfm55_theme_exposure.py", root).pathname], { encoding: "utf8", timeout: 15000,
    maxBuffer: 2 * 1024 * 1024, env: { ...process.env, PYTHONPATH: new URL("services/quant-engine", root).pathname } }));
  exported = run.result; execution = run.execution;
});
const scope = { tenantId: "synthetic-macro-tenant", projectId: "synthetic-theme-project" };
const admission = { subjectId: "synthetic-theme-reader", tenantId: scope.tenantId, projectIds: [scope.projectId],
  permissions: ["runs:read", "runs:write", "evidence:read", "evidence:write"] };
const clone = v => JSON.parse(JSON.stringify(v));
const hash = v => bytesDigest(new TextEncoder().encode(canonical(v)));
const sample = id => exported.cases.find(c => c.id === id);
const metric = (bundle, id) => bundle.result.metrics.find(m => m.id === id);

/** Actual shared admission, immutable history and byte verification. These
 * reference repositories/identities are synthetic, not durable production. */
async function admitted(mutate) {
  const runs = new ManifestRepository(), evidence = new EvidenceRepository(runs), fixtures = new Map();
  let access = admission;
  assert.equal(await bytesDigest(producer), MACRO_PRODUCER_SHA256);
  for (const original of exported.cases) {
    const s = clone(original); mutate?.(s);
    const manifest = await buildManifest({ schemaVersion: DOMAIN_VERSION, scope,
      modelDefinitionId: "model-global-macro-signal-engine", modelVersionId: "macro-signal-1_0_0",
      sourceRevision: execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim(),
      sourceDigest: MACRO_PRODUCER_SHA256,
      environmentDigest: await digest("environment", { python: execution.python, platform: execution.platform, node: process.version }),
      engine: { id: "macro-signal-reference", sha256: MACRO_PRODUCER_SHA256, bytes: producer.length, mediaType: "text/x-python" },
      datasets: [], transforms: [], numericalSemanticsId: "gfm55-theme-exposure-v1",
      parameters: { scope: "synthetic_macro_theme_exposure_readback", input: s.input, definition: s.definition },
      policies: [await hash(s.definition)], requestedAssurance: "none",
      ceilings: { cpuSeconds: 10, memoryBytes: 268435456, wallSeconds: 15, artifactBytes: 1048576, gpuCount: 0, spendingMicros: "0" } });
    await runs.admit(admission, clone(manifest));
    const attempt = { id: "theme-attempt-" + s.id, runId: "theme-run-" + s.id, manifestId: manifest.manifestId,
      parentAttemptId: null, createdAt: execution.startedAt };
    runs.attempt(admission, clone(attempt));
    const bytes = new TextEncoder().encode(canonical({ runId: attempt.runId, attemptId: attempt.id,
      manifestId: manifest.manifestId, modelVersionId: manifest.body.modelVersionId, output: s.artifact }));
    const receipt = { id: "theme-receipt-" + s.id, scope, runId: attempt.runId, attemptId: attempt.id,
      manifestId: manifest.manifestId, modelVersionId: manifest.body.modelVersionId, createdAt: execution.completedAt,
      artifact: { id: "theme-artifact-" + s.id, sha256: await bytesDigest(bytes), bytes: bytes.length, mediaType: "application/json" } };
    await runs.recordOutput(admission, clone(receipt), bytes);
    const plan = { schemaVersion: DOMAIN_VERSION, id: "GF-M55-THEME-READBACK", version: s.id, scope, manifestId: manifest.manifestId,
      criteria: [{ id: "full-lookthrough", metricId: "full-lookthrough-ready", unit: "indicator", operator: "eq", threshold: 1,
        description: "All active constituent identities/loadings resolved for this synthetic exposure, not market/model acceptance." }],
      requiredArtifactRoles: [MACRO_THEME_ROLE], requiredSuite: false };
    const criteriaDigest = await evidence.registerPlan(admission, clone(plan));
    const result = { schemaVersion: DOMAIN_VERSION, id: "theme-result-" + s.id, experimentId: plan.id, experimentVersion: plan.version,
      scope, manifestId: manifest.manifestId, attemptId: attempt.id, parentAttemptId: null,
      wire: { schemaVersion: "gefi.contracts.v1", runId: attempt.runId, sourceRevision: manifest.body.sourceRevision, status: s.status,
        reason: "Synthetic exposure readback; " + s.artifact.projection.availability + ". No policy/empirical/execution acceptance." },
      environmentDigest: manifest.body.environmentDigest, dataVersions: [], configurationDigest: await digest("configuration", manifest.body.parameters), criteriaDigest,
      metrics: s.metrics, artifacts: [{ role: MACRO_THEME_ROLE, receiptId: receipt.id }], suite: null, processExitCode: 0,
      startedAt: execution.startedAt, completedAt: execution.completedAt,
      states: { computation: s.status, proof: "not_run", privacy: "not_run", review: "unreviewed" },
      limitations: ["Authored synthetic constituent/issuer/country labels and in-memory admission only; no durable activation, source permission or current-use grant.",
        "Consumes the unchanged kernel's selected source identities; does not replace the vintage replay or reference-admission lanes.",
        "Country/issuer values are known allocation, not a claim about unresolved constituents. Full and known-partial theme exposures remain separate."] };
    await evidence.ingest(admission, clone(result));
    const bundle = { manifest, plan, result, attempt, receipts: [receipt] };
    const ports = {
      getResult: async (requested, id) => { authorize(access, requested, "evidence:read"); return evidence.get(access, id); },
      getRun: async (requested, id) => {
        authorize(access, requested, "runs:read"); if (id !== attempt.runId) throw new Error("not_found");
        return { manifest: runs.get(access, manifest.manifestId), attempts: runs.lineage(access, manifest.manifestId) };
      },
      retrieveArtifact: async (requested, id, role) => {
        authorize(access, requested, "evidence:read"); const ref = evidence.get(access, id).artifacts.find(v => v.role === role);
        if (!ref) throw new Error("not_found"); return { receipt: runs.receipt(access, ref.receiptId), bytes };
      },
    };
    fixtures.set(s.id, { sample: s, bundle, ports, bytes, receipt, selection: { scope, resultId: result.id,
      definitionId: s.definition.id, definitionVersion: s.definition.version, definitionSha256: await hash(s.definition),
      signalOn: s.input.events[0].signalOn } });
  }
  return { fixtures, runs, evidence, revoke: () => { access = { ...admission, permissions: [] }; } };
}

test("five genuine kernel outputs transfer through shared admission, the existing result reader and model-specific byte readback", async () => {
  const { fixtures } = await admitted();
  for (const f of fixtures.values()) {
    const read = await checkExperimentReceipt(clone(f.bundle));
    const exact = await readMacroThemeExposure(f.ports, f.selection);
    assert.deepEqual(read.result.metrics, f.sample.metrics);
    assert.equal(read.result.wire.status, f.sample.status);
    assert.deepEqual(exact.projection, f.sample.artifact.projection);
    assert.equal(exact.artifactSha256, await bytesDigest(f.bytes));
    if (process.env.TEST_MACRO_THEME_EVIDENCE_DIR) {
      mkdirSync(process.env.TEST_MACRO_THEME_EVIDENCE_DIR, { recursive: true });
      writeFileSync(join(process.env.TEST_MACRO_THEME_EVIDENCE_DIR, f.sample.id + ".json"), JSON.stringify({
        bundle: read, artifactContent: new TextDecoder().decode(f.bytes), readback: exact }, null, 2) + "\n", { flag: "wx" });
    }
  }
});
test("issuer/country weights and signed theme totals survive serialization", async () => {
  const { fixtures } = await admitted(), f = fixtures.get("base");
  const read = await checkExperimentReceipt(clone(f.bundle)), exact = await readMacroThemeExposure(f.ports, f.selection);
  assert.equal(metric(read, "theme-inflation-full").value, .5);
  assert.equal(metric(read, "theme-growth-full").value, .35);
  assert.equal(metric(read, "countries-US-known-net").value, .225);
  assert.equal(metric(read, "countries-DE-known-net").value, -.25);
  assert.equal(metric(read, "issuers-SYN-B-known-growth").value, .125);
  assert.equal(exact.projection.countries.knownGroups.US.themeKnownPartial.inflation, "3/16");
});
test("zero theme and zero book remain measured zero while an undefined coverage ratio is null", async () => {
  const { fixtures } = await admitted();
  const z = fixtures.get("zero-inflation"), flat = fixtures.get("zero-book");
  const read = await checkExperimentReceipt(clone(z.bundle));
  assert.equal(metric(read, "theme-inflation-full").value, 0);
  assert.equal(metric(read, "theme-growth-full").value, .15);
  const exact = await readMacroThemeExposure(flat.ports, flat.selection);
  assert.equal(exact.projection.availability, "no_active_exposure");
  assert.equal(exact.projection.gross, "0"); assert.equal(exact.projection.resolvedGrossFraction, null);
});
test("unresolved capital never becomes measured zero, full exposure or a renormalized country", async () => {
  const { fixtures } = await admitted(), f = fixtures.get("unresolved");
  const read = await checkExperimentReceipt(clone(f.bundle)), exact = await readMacroThemeExposure(f.ports, f.selection);
  assert.equal(read.result.wire.status, "inconclusive");
  assert.equal(metric(read, "theme-inflation-full").value, null);
  assert.equal(metric(read, "theme-inflation-knownPartial").value, .4375);
  assert.equal(metric(read, "native-asset-map-inflation").value, .5);
  assert.equal(exact.projection.resolvedGrossFraction, "19/24");
  assert.equal(exact.projection.countries.unresolvedNetCapital, "1/8");
  assert.equal(Object.hasOwn(exact.projection.countries.knownGroups, "CA"), false);
});
test("v2 definition and February configuration cannot relabel the retained January result", async () => {
  const f = await admitted(), old = f.fixtures.get("base"), revised = f.fixtures.get("revised");
  const first = await readMacroThemeExposure(old.ports, old.selection);
  const next = await readMacroThemeExposure(revised.ports, revised.selection);
  assert.equal(next.projection.definitionVersion, "v2"); assert.equal(next.projection.signalOn, "2026-02-14");
  assert.equal(next.projection.themes.growth.full, "-3/8");
  assert.notEqual(next.configurationSha256, first.configurationSha256);
  assert.notEqual(next.manifestId, first.manifestId);
  assert.deepEqual(await readMacroThemeExposure(old.ports, old.selection), first);
  await assert.rejects(() => readMacroThemeExposure(old.ports, { ...old.selection, definitionVersion: "v2" }), /selected_definition/);
  await assert.rejects(() => readMacroThemeExposure(old.ports, { ...old.selection, signalOn: "2026-02-14" }), /selected_definition/);
  await assert.rejects(() => f.evidence.ingest(admission, old.bundle.result), /attempt_result_exists/);
});
test("transport-correct rehashed totals or metrics are refused by the model-specific consumer", async () => {
  for (const change of [s => { s.artifact.projection.themes.inflation.full = "3/4"; },
    s => { s.artifact.projection.countries.knownGroups.US.netCapitalKnown = "1"; },
    s => { s.metrics.find(m => m.id === "theme-growth-full").value = .99; }]) {
    const { fixtures } = await admitted(s => { if (s.id === "base") change(s); }), f = fixtures.get("base");
    await checkExperimentReceipt(clone(f.bundle)); // Generic metadata validation is deliberately insufficient.
    await assert.rejects(() => readMacroThemeExposure(f.ports, f.selection), /projection_totals|reported_metrics/);
  }
});
test("negative or nonconserving weights, duplicate IDs and inconsistent loadings are refused", async () => {
  for (const change of [d => { d.constituents[0].weight = "0.6"; }, d => { d.constituents[0].weight = "-0.5"; },
    d => { d.constituents.push(clone(d.constituents[0])); }, d => { d.constituents[0].loadings.growth = "9"; }]) {
    const { fixtures } = await admitted(s => { if (s.id === "base") change(s.definition); }), f = fixtures.get("base");
    await assert.rejects(() => readMacroThemeExposure(f.ports, f.selection), /constituent/);
  }
});
test("missing provenance, wrong native version and a future-effective definition are refused", async () => {
  for (const change of [s => { delete s.definition.version; }, s => { s.artifact.nativeOutput.modelVersion = "macro-signal-2.0.0"; },
    s => { s.definition.effectiveFrom = "2026-02-01"; }]) {
    await assert.rejects(async () => {
      const { fixtures } = await admitted(s => { if (s.id === "base") change(s); }), f = fixtures.get("base");
      await readMacroThemeExposure(f.ports, f.selection);
    });
  }
});
test("promoting partial coverage to a pass is refused by both existing and model-specific readers", async () => {
  const { fixtures } = await admitted(), f = fixtures.get("unresolved"), forged = clone(f.bundle);
  forged.result.wire.status = "passed"; forged.result.states.computation = "passed";
  await assert.rejects(() => checkExperimentReceipt(forged), /outcome disagrees/);
  await assert.rejects(() => readMacroThemeExposure({ ...f.ports, getResult: async () => forged.result }, f.selection), /availability_status/);
});
test("wrong selection, receipt or byte identities cannot attach a delayed result to another configuration", async () => {
  const { fixtures } = await admitted(), old = fixtures.get("base"), revised = fixtures.get("revised");
  await assert.rejects(() => readMacroThemeExposure({ ...revised.ports, getResult: async () => old.bundle.result }, revised.selection), /result_identity/);
  await assert.rejects(() => readMacroThemeExposure(old.ports, { ...old.selection, definitionSha256: revised.selection.definitionSha256 }), /selected_definition/);
  for (const patch of [{ bytes: new TextEncoder().encode("{}") }, { receipt: { ...old.receipt, attemptId: "foreign-attempt" } }]) {
    await assert.rejects(() => readMacroThemeExposure({ ...old.ports, retrieveArtifact: async () => ({ receipt: old.receipt, bytes: old.bytes, ...patch }) }, old.selection));
  }
});
test("project denial and permission loss during byte read refuse the retained result", async () => {
  const f = await admitted(), old = f.fixtures.get("base");
  await assert.rejects(() => readMacroThemeExposure(old.ports, { ...old.selection, scope: { ...scope, projectId: "foreign" } }), /not_found/);
  const ports = { ...old.ports, retrieveArtifact: async (...args) => { const v = await old.ports.retrieveArtifact(...args); f.revoke(); return v; } };
  await assert.rejects(() => readMacroThemeExposure(ports, old.selection), /not_found/);
});
