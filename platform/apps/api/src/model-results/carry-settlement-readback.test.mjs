import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { beforeAll, test } from "vitest";
import { DOMAIN_VERSION, authorize, bytesDigest, canonical, digest } from "@gefi/schemas/domain/common";
import { ManifestRepository, buildManifest } from "@gefi/schemas/domain/manifests";
import { EvidenceRepository } from "@gefi/schemas/domain/evidence";
import { checkExperimentReceipt } from "../../../web/src/lib/m8/experiment-receipt.ts";
import { CARRY_SETTLEMENT_ROLE, CARRY_PRODUCER_SHA256, readCarrySettlement } from "./carry-settlement-readback.ts";

const root = new URL("../../../../", import.meta.url);
const producer = readFileSync(new URL("services/quant-engine/gefi_quant/carry_trade.py", root));
let exported, execution;
beforeAll(() => {
  const run = JSON.parse(execFileSync(process.env.TEST_CARRY_SETTLEMENT_PYTHON ?? "python3", ["-B",
    new URL("evaluation/gfm56_settlement_readback.py", root).pathname], { encoding: "utf8", timeout: 15000,
    maxBuffer: 2 * 1024 * 1024, env: { ...process.env, PYTHONPATH: new URL("services/quant-engine", root).pathname } }));
  exported = run.result; execution = run.execution;
});
const scope = { tenantId: "synthetic-carry-tenant", projectId: "synthetic-settlement-project" };
const admission = { subjectId: "synthetic-settlement-reader", tenantId: scope.tenantId, projectIds: [scope.projectId],
  permissions: ["runs:read", "runs:write", "evidence:read", "evidence:write"] };
const clone = v => JSON.parse(JSON.stringify(v));
const hash = v => bytesDigest(new TextEncoder().encode(canonical(v)));

/** Actual shared admission, immutable history and byte verification. These
 * reference repositories/identities are synthetic, not durable production. */
async function admitted(mutate) {
  const runs = new ManifestRepository(), evidence = new EvidenceRepository(runs), fixtures = new Map();
  let access = admission;
  assert.equal(await bytesDigest(producer), CARRY_PRODUCER_SHA256);
  for (const original of exported.cases) {
    const s = clone(original); mutate?.(s);
    const manifest = await buildManifest({ schemaVersion: DOMAIN_VERSION, scope,
      modelDefinitionId: "model-carry-trade-optimizer", modelVersionId: "carry-trade-1_0_0",
      sourceRevision: execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim(),
      sourceDigest: CARRY_PRODUCER_SHA256,
      environmentDigest: await digest("environment", { python: execution.python, platform: execution.platform, node: process.version }),
      engine: { id: "carry-trade-reference", sha256: CARRY_PRODUCER_SHA256, bytes: producer.length, mediaType: "text/x-python" },
      datasets: [], transforms: [], numericalSemanticsId: "gfm56-settlement-readback-v1",
      parameters: { scope: "synthetic_settlement_readback_not_empirical_or_live_settlement", input: s.input, settlement: s.settlement },
      policies: [await hash(s.settlement)], requestedAssurance: "none",
      ceilings: { cpuSeconds: 10, memoryBytes: 268435456, wallSeconds: 15, artifactBytes: 1048576, gpuCount: 0, spendingMicros: "0" } });
    await runs.admit(admission, clone(manifest));
    const attempt = { id: "settlement-attempt-" + s.id, runId: "settlement-run-" + s.id, manifestId: manifest.manifestId,
      parentAttemptId: null, createdAt: execution.startedAt };
    runs.attempt(admission, clone(attempt));
    const bytes = new TextEncoder().encode(canonical({ runId: attempt.runId, attemptId: attempt.id,
      manifestId: manifest.manifestId, modelVersionId: manifest.body.modelVersionId, output: s.artifact }));
    const receipt = { id: "settlement-receipt-" + s.id, scope, runId: attempt.runId, attemptId: attempt.id,
      manifestId: manifest.manifestId, modelVersionId: manifest.body.modelVersionId, createdAt: execution.completedAt,
      artifact: { id: "settlement-artifact-" + s.id, sha256: await bytesDigest(bytes), bytes: bytes.length, mediaType: "application/json" } };
    await runs.recordOutput(admission, clone(receipt), bytes);
    const plan = { schemaVersion: DOMAIN_VERSION, id: "GF-M56-SETTLEMENT-READBACK", version: s.id, scope, manifestId: manifest.manifestId,
      criteria: [{ id: "settlement-ready", metricId: "settlement-ready", unit: "indicator", operator: "eq", threshold: 1,
        description: "Exact synthetic maturity cash available with explicit dated fixings; no empirical or payment approval." }],
      requiredArtifactRoles: [CARRY_SETTLEMENT_ROLE], requiredSuite: false };
    const criteriaDigest = await evidence.registerPlan(admission, clone(plan));
    const result = { schemaVersion: DOMAIN_VERSION, id: "settlement-result-" + s.id, experimentId: plan.id, experimentVersion: plan.version,
      scope, manifestId: manifest.manifestId, attemptId: attempt.id, parentAttemptId: null,
      wire: { schemaVersion: "gefi.contracts.v1", runId: attempt.runId, sourceRevision: manifest.body.sourceRevision, status: s.status,
        reason: "Synthetic settlement readback; " + s.artifact.projection.availability + ". No policy/empirical/execution acceptance." },
      environmentDigest: manifest.body.environmentDigest, dataVersions: [], configurationDigest: await digest("configuration", manifest.body.parameters), criteriaDigest,
      metrics: s.metrics, artifacts: [{ role: CARRY_SETTLEMENT_ROLE, receiptId: receipt.id }], suite: null, processExitCode: 0,
      startedAt: execution.startedAt, completedAt: execution.completedAt,
      states: { computation: s.status, proof: "not_run", privacy: "not_run", review: "unreviewed" },
      limitations: ["Synthetic fixture identities and in-memory admission; not durable activation, qualified fixing or payment.",
        "Signed exact settlement money stays strings; readiness is the only scalar metric. No crisis/funding study or final holdout rerun.",
        "Legacy hedged/risk floats retained separately; actual hedged settlement policy and source rights are unavailable."] };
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
      settlementOn: s.settlement.settlementOn, reportingCurrency: s.settlement.reportingCurrency,
      reportingMinorDigits: s.settlement.reportingMinorDigits, settlementSha256: await hash(s.settlement) } });
  }
  return { fixtures, runs, evidence, revoke: () => { access = { ...admission, permissions: [] }; } };
}

test("ten real versioned carry outputs traverse shared admission, the existing reader and exact cash readback", async () => {
  const { fixtures } = await admitted();
  assert.equal(fixtures.size, 10);
  for (const f of fixtures.values()) {
    const generic = await checkExperimentReceipt(clone(f.bundle));
    const exact = await readCarrySettlement(f.ports, f.selection);
    assert.deepEqual(generic.result.metrics, f.sample.metrics);
    assert.equal(generic.result.wire.status, f.sample.status);
    assert.deepEqual(exact.projection, f.sample.artifact.projection);
    assert.equal(exact.artifactSha256, await bytesDigest(f.bytes));
    if (process.env.TEST_CARRY_SETTLEMENT_EVIDENCE_DIR) {
      mkdirSync(process.env.TEST_CARRY_SETTLEMENT_EVIDENCE_DIR, { recursive: true });
      writeFileSync(join(process.env.TEST_CARRY_SETTLEMENT_EVIDENCE_DIR, f.sample.id + ".json"), JSON.stringify({
        bundle: generic, artifactContent: new TextDecoder().decode(f.bytes), readback: exact }, null, 2) + "\n", { flag: "wx" });
    }
  }
});
test("positive, negative and zero rate differential preserve gross converted cash, funding and fees", async () => {
  const { fixtures } = await admitted();
  for (const [id, converted, net] of [["positive", "102400000", "1100000"], ["negative", "100600000", "-700000"], ["zero", "101200000", "-100000"]]) {
    const f = fixtures.get(id), p = (await readCarrySettlement(f.ports, f.selection)).projection;
    assert.equal(p.convertedDepositQuote, converted); assert.equal(p.netQuote, net);
    assert.equal(p.loanRepaymentQuote, "101200000"); assert.equal(p.fundingQuote, "1200000");
    assert.equal(p.entryCostQuote, "50000"); assert.equal(p.exitCostQuote, "50000");
    assert.equal(p.cashBridgeResidual, "0"); assert.equal(p.convertedInterestResidual, "0");
  }
});
test("negative funding is a credit and appreciation includes principal and accrued-interest FX", async () => {
  const { fixtures } = await admitted();
  const n = fixtures.get("negative-rates"), p = (await readCarrySettlement(n.ports, n.selection)).projection;
  assert.equal(p.fundingQuote, "-1200000"); assert.equal(p.netQuote, "500000");
  const a = fixtures.get("appreciated"), v = (await readCarrySettlement(a.ports, a.selection)).projection;
  assert.equal(v.principalFxQuote, "5000000"); assert.equal(v.interestAtSettlementQuote, "2520000");
  assert.equal(v.netQuote, "6217500");
});
test("reporting conversion retains dated direction, currency and declared minor digits", async () => {
  const { fixtures } = await admitted(), f = fixtures.get("usd-reporting");
  const p = (await readCarrySettlement(f.ports, f.selection)).projection;
  assert.equal(p.reportingCurrency, "USD"); assert.equal(p.reportingMinorDigits, 2);
  assert.equal(p.reporting.net, "11000"); assert.equal(p.reporting.loanRepayment, "1012000");
  assert.equal(p.reporting.funding, "12000"); assert.equal(p.netReportingMinor, "1100000");
  assert.equal(p.reportingFixing.date, "2028-12-26"); assert.equal(p.reportingFixing.fromCurrency, "JPY");
  await assert.rejects(() => readCarrySettlement(f.ports, { ...f.selection, reportingCurrency: "JPY" }), /selected_settlement/);
  await assert.rejects(() => readCarrySettlement(f.ports, { ...f.selection, reportingMinorDigits: 0 }), /selected_settlement/);
  await assert.rejects(() => readCarrySettlement(f.ports, { ...f.selection, settlementOn: "2028-12-25" }), /selected_settlement/);
});
test("a missing required fixing never falls back to last mark or becomes zero", async () => {
  const { fixtures } = await admitted();
  for (const [id, availability] of [["missing-settlement-fixing", "unavailable_missing_settlement_fixing"], ["missing-reporting-fixing", "unavailable_missing_reporting_fixing"]]) {
    const f = fixtures.get(id), generic = await checkExperimentReceipt(clone(f.bundle)), p = (await readCarrySettlement(f.ports, f.selection)).projection;
    assert.equal(generic.result.wire.status, "inconclusive"); assert.equal(generic.result.metrics[0].value, null);
    assert.equal(p.availability, availability); assert.equal(p.netQuote, null); assert.equal(p.convertedDepositQuote, null);
    assert.equal(p.netReportingMinor, null); assert.equal(p.reporting, null);
    assert.equal(f.sample.artifact.nativeOutput.realised.totalNetPnlMinor, "1100000"); // retained, not settled cash
  }
});
test("truncated accrual is not projected to maturity and wide exact cash is never coerced to Number", async () => {
  const { fixtures } = await admitted(), t = fixtures.get("truncated"), w = fixtures.get("wide");
  const p = (await readCarrySettlement(t.ports, t.selection)).projection;
  assert.equal(p.observedThrough, "2028-09-27"); assert.equal(p.fundingQuote, "900000");
  assert.equal(p.depositInterestBase, "18000"); assert.equal(p.availability, "unavailable_incomplete_maturity"); assert.equal(p.netQuote, null);
  const exact = (await readCarrySettlement(w.ports, w.selection)).projection;
  assert.equal(exact.quotePrincipal, "10000000000000001");
  assert.equal(exact.netQuote, "110000000000000011/1000");
  assert.equal(exact.netReportingMinor, "11000000000000001");
  assert.notEqual(BigInt(Number(exact.netReportingMinor)), BigInt(exact.netReportingMinor));
});
test("transport-correct rehashed cash or native posting cannot bypass independent reconciliation", async () => {
  for (const change of [s => { s.artifact.projection.fundingQuote = "0"; }, s => { s.artifact.projection.netQuote = "1100001"; },
    s => { s.artifact.nativeOutput.realised.totalNetPnlMinor = "0"; }, s => { s.metrics[0].value = null; s.status = "inconclusive"; }]) {
    const { fixtures } = await admitted(s => { if (s.id === "positive") change(s); }), f = fixtures.get("positive");
    await checkExperimentReceipt(clone(f.bundle)); // metadata transport alone is insufficient
    await assert.rejects(() => readCarrySettlement(f.ports, f.selection), /cash_reconciliation|reported_metrics/);
  }
});
test("wrong fixing date, currency direction, zero/negative rate or same-currency precision is refused", async () => {
  for (const change of [s => { s.settlement.settlementFixing.date = "2028-12-25"; }, s => { s.settlement.settlementFixing.fromCurrency = "JPY"; },
    s => { s.settlement.settlementFixing.rate = "0"; }, s => { s.settlement.settlementFixing.rate = "-100"; },
    s => { s.settlement.settlementFixing.rate = "101"; }, s => { s.settlement.reportingMinorDigits = 2; }]) {
    const { fixtures } = await admitted(s => { if (s.id === "positive") change(s); }), f = fixtures.get("positive");
    await assert.rejects(() => readCarrySettlement(f.ports, f.selection), /fixing|reporting_policy/);
  }
});
test("missing provenance, mismatched producer version or native currency cannot be read as exact settlement", async () => {
  for (const change of [s => { delete s.settlement.settlementFixing.sourceVersion; }, s => { s.artifact.nativeOutput.modelVersion = "carry-trade-2.0.0"; },
    s => { s.artifact.nativeOutput.units.amounts = "USD"; }, s => { s.artifact.nativeOutput.horizon.end = "2028-12-25"; }]) {
    const { fixtures } = await admitted(s => { if (s.id === "positive") change(s); }), f = fixtures.get("positive");
    await assert.rejects(() => readCarrySettlement(f.ports, f.selection));
  }
});
test("historical receipts survive later currency selections; attempts and outputs cannot be overwritten", async () => {
  const f = await admitted(), old = f.fixtures.get("positive"), usd = f.fixtures.get("usd-reporting");
  const first = await readCarrySettlement(old.ports, old.selection);
  await readCarrySettlement(usd.ports, usd.selection);
  assert.deepEqual(await readCarrySettlement(old.ports, old.selection), first);
  assert.notEqual(old.bundle.manifest.manifestId, usd.bundle.manifest.manifestId);
  await assert.rejects(() => f.evidence.ingest(admission, old.bundle.result), /attempt_result_exists/);
  await assert.rejects(() => f.runs.recordOutput(admission, old.receipt, old.bytes), /receipt_exists/);
});
test("wrong result/receipt/bytes and forged availability are refused", async () => {
  const { fixtures } = await admitted(), f = fixtures.get("positive"), missing = fixtures.get("missing-settlement-fixing");
  await assert.rejects(() => readCarrySettlement({ ...f.ports, getResult: async () => missing.bundle.result }, f.selection), /result_identity/);
  for (const patch of [{ bytes: new TextEncoder().encode("{}") }, { receipt: { ...f.receipt, attemptId: "foreign-attempt" } }]) {
    await assert.rejects(() => readCarrySettlement({ ...f.ports, retrieveArtifact: async () => ({ receipt: f.receipt, bytes: f.bytes, ...patch }) }, f.selection));
  }
  const forged = clone(missing.bundle); forged.result.wire.status = "passed"; forged.result.states.computation = "passed";
  await assert.rejects(() => checkExperimentReceipt(forged), /outcome disagrees/);
  await assert.rejects(() => readCarrySettlement({ ...missing.ports, getResult: async () => forged.result }, missing.selection), /availability_status/);
});
test("current project denial and permission loss during delayed bytes refuse retained cash", async () => {
  const f = await admitted(), old = f.fixtures.get("positive");
  await assert.rejects(() => readCarrySettlement(old.ports, { ...old.selection, scope: { ...scope, projectId: "foreign" } }), /not_found/);
  const ports = { ...old.ports, retrieveArtifact: async (...args) => { const value = await old.ports.retrieveArtifact(...args); f.revoke(); return value; } };
  await assert.rejects(() => readCarrySettlement(ports, old.selection), /not_found/);
});
