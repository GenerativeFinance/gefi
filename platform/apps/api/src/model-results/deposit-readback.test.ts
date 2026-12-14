import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { beforeAll, expect, it } from "vitest";
import { DOMAIN_VERSION, authorize, bytesDigest, canonical, digest, type Admission } from "@gefi/schemas/domain/common";
import { EvidenceRepository, type ExperimentPlan, type ExperimentResult } from "@gefi/schemas/domain/evidence";
import { ManifestRepository, buildManifest, type OutputReceipt } from "@gefi/schemas/domain/manifests";
import { DEPOSIT_ARTIFACT_ROLE, readDepositResult, type DepositModelVersionId, type DepositReadPorts } from "./deposit-readback.js";

// Uses the actual shared manifest/evidence validators with in-memory stores.
// The PostgreSQL restart and revocation path is packages/db/tests/deposit-retention-evidence.test.ts.
const quant = new URL("../../../../services/quant-engine/", import.meta.url);
const declarations = Object.fromEntries((["deposit-retention-grouped-1.0.0", "deposit-behavior-1.0.0"] as const).map(name => {
  const bytes = readFileSync(new URL(`declarations/${name}.json`, quant));
  return [name, { bytes, declaration: JSON.parse(bytes.toString("utf8")) }];
}));
const retention = declarations["deposit-retention-grouped-1.0.0"], behaviour = declarations["deposit-behavior-1.0.0"];
const example = JSON.parse(readFileSync(new URL("declarations/deposit-retention-grouped-1.0.0-example.json", quant), "utf8"));
const balanceInput = JSON.parse(readFileSync(new URL("tests/reference_studies/deposit-behavior-2026-12-04-inputs.json", quant), "utf8"))
  .cases.find((row: { id: string }) => row.id === "reference-beta-km-balances").input;
const scope = { tenantId: "synthetic-deposit-tenant", projectId: "synthetic-deposit-project" };
const context: Admission = { subjectId: "synthetic-deposit-reader", tenantId: scope.tenantId, projectIds: [scope.projectId],
  permissions: ["runs:read", "runs:write", "evidence:read", "evidence:write"] };
const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value));
const outputs: Record<string, Uint8Array> = {};

function produce(entry: string, input: unknown) {
  const cut = entry.lastIndexOf(".");
  return new Uint8Array(execFileSync(process.env.TEST_DEPOSIT_PYTHON ?? "python3", ["-B", "-c", [
    "import importlib, json, sys",
    `r = getattr(importlib.import_module(${JSON.stringify(entry.slice(0, cut))}), ${JSON.stringify(entry.slice(cut + 1))})(json.load(sys.stdin))`,
    "json.dump(r, sys.stdout, sort_keys=True, separators=(',', ':'), allow_nan=False)",
  ].join("\n")], { cwd: fileURLToPath(quant), input: JSON.stringify(input), timeout: 15_000,
    env: { ...process.env, PYTHONDONTWRITEBYTECODE: "1", PYTHONPATH: "." } }));
}
beforeAll(() => {
  outputs.retention = produce(retention.declaration.producer.entry, example.input);
  outputs.balance = produce(behaviour.declaration.producer.entry, balanceInput);
});

async function admitted(which: typeof retention, input: unknown, bytes: Uint8Array, key: string) {
  const { declaration } = which;
  const producer = readFileSync(new URL(declaration.producer.path.replace("services/quant-engine/", ""), quant));
  const configuration = { id: `${declaration.producer.modelVersionId}-declaration`, sha256: await bytesDigest(which.bytes),
    bytes: which.bytes.length, mediaType: "application/json" };
  const manifest = await buildManifest({ schemaVersion: DOMAIN_VERSION, scope, modelDefinitionId: declaration.modelDefinitionId,
    modelVersionId: declaration.producer.modelVersionId, sourceRevision: "0".repeat(40),
    sourceDigest: await digest("deposit-source-pins", { producer: declaration.producer.sha256 }),
    environmentDigest: await digest("environment", { python: "synthetic" }),
    engine: { id: declaration.producer.module.replaceAll(".", "-"), sha256: await bytesDigest(producer), bytes: producer.length, mediaType: "text/x-python" },
    datasets: [], transforms: [], numericalSemanticsId: declaration.producer.modelVersionId, parameters: { input, configuration },
    policies: [configuration.sha256], ceilings: { cpuSeconds: 10, memoryBytes: 268435456, wallSeconds: 15, artifactBytes: 1048576,
      gpuCount: 0, spendingMicros: "0" }, requestedAssurance: "none" });
  const runs = new ManifestRepository(), evidence = new EvidenceRepository(runs);
  await runs.admit(context, clone(manifest));
  const attempt = { id: `attempt-${key}`, runId: `run-${key}`, manifestId: manifest.manifestId, parentAttemptId: null,
    createdAt: "2026-12-09T00:00:00.000Z" };
  runs.attempt(context, clone(attempt));
  const receipt: OutputReceipt = { id: `receipt-${key}`, scope, runId: attempt.runId, attemptId: attempt.id,
    manifestId: manifest.manifestId, modelVersionId: manifest.body.modelVersionId,
    artifact: { id: `artifact-${key}`, sha256: await bytesDigest(bytes), bytes: bytes.length, mediaType: "application/json" },
    createdAt: "2026-12-09T00:00:01.000Z" };
  await runs.recordOutput(context, clone(receipt), bytes);
  const plan: ExperimentPlan = { schemaVersion: DOMAIN_VERSION, id: `deposit-readback-${key}`, version: "v1", scope,
    manifestId: manifest.manifestId, criteria: [{ id: "producer-output", metricId: "producer-output", unit: "outputs",
      operator: "eq", threshold: 1, description: "A serialized producer output, not GF-M83 acceptance." }],
    requiredArtifactRoles: [DEPOSIT_ARTIFACT_ROLE], requiredSuite: false };
  const criteriaDigest = await evidence.registerPlan(context, clone(plan));
  const result: ExperimentResult = { schemaVersion: DOMAIN_VERSION, id: `result-${key}`, experimentId: plan.id,
    experimentVersion: plan.version, scope,
    wire: { schemaVersion: "gefi.contracts.v1", runId: attempt.runId, status: "passed", sourceRevision: manifest.body.sourceRevision },
    attemptId: attempt.id, parentAttemptId: null, manifestId: manifest.manifestId, environmentDigest: manifest.body.environmentDigest,
    dataVersions: [], configurationDigest: await digest("configuration", manifest.body.parameters), criteriaDigest,
    metrics: [{ id: "producer-output", value: 1, unit: "outputs", denominator: 1, interval: null }],
    artifacts: [{ role: DEPOSIT_ARTIFACT_ROLE, receiptId: receipt.id }], suite: null, processExitCode: 0,
    startedAt: attempt.createdAt, completedAt: receipt.createdAt,
    states: { computation: "passed", proof: "not_run", privacy: "not_run", review: "unreviewed" },
    limitations: ["Synthetic consumer-test attempt; not GF-M83's registered experiment or a forecast."] };
  await evidence.ingest(context, clone(result));
  let access = context;
  const ports: DepositReadPorts = {
    getResult: async (s, id) => { authorize(access, s, "evidence:read"); return evidence.get(access, id); },
    getRun: async (s, runId) => {
      authorize(access, s, "runs:read");
      if (runId !== attempt.runId) throw new Error("not_found");
      return { manifest: runs.get(access, manifest.manifestId), attempts: runs.lineage(access, manifest.manifestId) };
    },
    retrieveReceipt: async (s, id) => { authorize(access, s, "evidence:read"); return { receipt: runs.receipt(access, id), bytes }; },
  };
  return { ports, resultId: result.id, receipt, setAccess: (value: Admission) => { access = value; } };
}
const select = (resultId: string, modelVersionId: DepositModelVersionId) => ({ scope, resultId, modelVersionId });

it("reads a retained cohort only as the grouped-retention version, with its exact bytes and receipt", async () => {
  const f = await admitted(retention, example.input, outputs.retention, "cohort");
  const read = await readDepositResult(f.ports, select(f.resultId, "deposit-retention-grouped-1_0_0"));
  expect(read).toMatchObject({ receiptId: f.receipt.id, artifactSha256: f.receipt.artifact.sha256, cohortId: "synthetic-cohort",
    modelVersion: "deposit-retention-grouped-1.0.0", target: "account_count_retention_not_balance_runoff" });
  expect(canonical(read.output)).toBe(canonical(example.output));
  expect(read.output).not.toHaveProperty("currency");
  await expect(readDepositResult(f.ports, select(f.resultId, "deposit-behavior-1_0_0"))).rejects.toThrow("deposit_model_identity");
  f.setAccess({ ...context, permissions: ["runs:read"] });
  await expect(readDepositResult(f.ports, select(f.resultId, "deposit-retention-grouped-1_0_0"))).rejects.toThrow();
});

it("keeps the balance forecast a separate version", async () => {
  const f = await admitted(behaviour, balanceInput, outputs.balance, "balance");
  const read = await readDepositResult(f.ports, select(f.resultId, "deposit-behavior-1_0_0"));
  expect(read).toMatchObject({ cohortId: null, modelVersion: "deposit-behavior-1.0.0", target: "balance_and_rate_forecast",
    output: { currency: "EUR", minorDigits: 2 } });
  await expect(readDepositResult(f.ports, select(f.resultId, "deposit-retention-grouped-1_0_0"))).rejects.toThrow("deposit_model_identity");
});

it("refuses digest-valid bytes that are another version's or another cohort's output", async () => {
  const crossed = await admitted(behaviour, balanceInput, outputs.retention, "crossed");
  await expect(readDepositResult(crossed.ports, select(crossed.resultId, "deposit-behavior-1_0_0"))).rejects.toThrow("deposit_output_version");
  const otherCohort = { ...example.input, cohortId: "synthetic-cohort-b" };
  const relabelled = await admitted(retention, otherCohort, outputs.retention, "relabelled");
  await expect(readDepositResult(relabelled.ports, select(relabelled.resultId, "deposit-retention-grouped-1_0_0")))
    .rejects.toThrow("deposit_configuration_mismatch");
  const money = JSON.parse(new TextDecoder().decode(outputs.retention));
  const withMoney = new TextEncoder().encode(JSON.stringify({ ...money, currency: "EUR" }));
  const tampered = await admitted(retention, example.input, withMoney, "money");
  await expect(readDepositResult(tampered.ports, select(tampered.resultId, "deposit-retention-grouped-1_0_0")))
    .rejects.toThrow("deposit_retention_carries_money");
});

it("returns a retained cohort only when it is the cohort the caller selected", async () => {
  const f = await admitted(retention, example.input, outputs.retention, "selected");
  const pick = (cohortId: string, modelVersionId: DepositModelVersionId = "deposit-retention-grouped-1_0_0") =>
    readDepositResult(f.ports, { ...select(f.resultId, modelVersionId), cohortId });
  expect(await pick("synthetic-cohort")).toMatchObject({ cohortId: "synthetic-cohort", receiptId: f.receipt.id });
  await expect(pick("synthetic-cohort-b")).rejects.toThrow("deposit_cohort_selection");
  const balance = await admitted(behaviour, balanceInput, outputs.balance, "balance-cohort");
  await expect(readDepositResult(balance.ports, { ...select(balance.resultId, "deposit-behavior-1_0_0"), cohortId: "synthetic-cohort" }))
    .rejects.toThrow("deposit_cohort_selection");
});

// Queue check for #195 (Session 02): stored bytes are what the receipt binds, not a recomputation.
it("queue 02-075 returns stored receipt-bound bytes and refuses recomputed/altered bytes that do not match the receipt", async () => {
  const f = await admitted(retention, example.input, outputs.retention, "stored");
  const read = await readDepositResult(f.ports, select(f.resultId, "deposit-retention-grouped-1_0_0"));
  // Stored provenance is carried on every read.
  expect(read).toMatchObject({ receiptId: f.receipt.id, artifactSha256: f.receipt.artifact.sha256,
    scope: "retained_research_output_not_forecast_validation" });
  // A recomputation from the same pinned producer equals the stored bytes ...
  const recomputed = produce(retention.declaration.producer.entry, example.input);
  expect(Buffer.from(recomputed).equals(Buffer.from(outputs.retention))).toBe(true);
  // ... but any byte that differs from the stored receipt (e.g. a recomputation with other formatting) is refused.
  const reformatted = new TextEncoder().encode(JSON.stringify(JSON.parse(new TextDecoder().decode(recomputed)), null, 1));
  const swapped: DepositReadPorts = { ...f.ports,
    retrieveReceipt: async (s, id) => ({ ...(await f.ports.retrieveReceipt(s, id)), bytes: reformatted }) };
  await expect(readDepositResult(swapped, select(f.resultId, "deposit-retention-grouped-1_0_0"))).rejects.toThrow("deposit_artifact_identity");
});

it("refuses horizon tables and balance dates that are not the manifest's (#195)", async () => {
  const read = async (which: typeof retention, input: unknown, payload: unknown, key: string, id: DepositModelVersionId) => {
    const f = await admitted(which, input, new TextEncoder().encode(JSON.stringify(payload)), key);
    return readDepositResult(f.ports, select(f.resultId, id));
  };
  const cohort = JSON.parse(new TextDecoder().decode(outputs.retention));
  const balance = JSON.parse(new TextDecoder().decode(outputs.balance));
  // Unchanged bytes read back, with every horizon table listing exactly the declared horizons.
  for (const segment of cohort.segments) for (const table of [segment.customerRetention.atHorizons, segment.migrationAsExitSensitivity.atHorizons])
    if (table.length) expect(table.map((h: { day: number }) => h.day)).toEqual(example.input.retentionHorizonsDays);
  await expect(read(retention, example.input, cohort, "horizons-ok", "deposit-retention-grouped-1_0_0")).resolves.toBeTruthy();
  const shifted = clone(cohort);
  shifted.segments[0].customerRetention.atHorizons[1].day += 1;
  await expect(read(retention, example.input, shifted, "horizons-shifted", "deposit-retention-grouped-1_0_0")).rejects.toThrow("deposit_horizon_identity");
  const dropped = clone(cohort);
  dropped.segments[0].migrationAsExitSensitivity.atHorizons.pop();
  await expect(read(retention, example.input, dropped, "horizons-dropped", "deposit-retention-grouped-1_0_0")).rejects.toThrow("deposit_horizon_identity");
  const redated = clone(balance);
  redated.segments.find((s: { balances?: unknown }) => s.balances).balances.referenceDate = "1999-01-01";
  await expect(read(behaviour, balanceInput, redated, "balance-redated", "deposit-behavior-1_0_0")).rejects.toThrow("deposit_horizon_identity");
  const horizonless = clone(balance);
  horizonless.segments.find((s: { retention?: { atHorizons: unknown[] } }) => s.retention?.atHorizons.length).retention.atHorizons.reverse();
  await expect(read(behaviour, balanceInput, horizonless, "balance-reordered", "deposit-behavior-1_0_0")).rejects.toThrow("deposit_horizon_identity");
});

it("reads an empty historical cohort as explicit no_cohort output and refuses emptied or invented horizon tables (#195)", async () => {
  // The public example's input shape with no historical accounts, through the real producer.
  const input = { ...clone(example.input), accounts: [] };
  const bytes = produce(retention.declaration.producer.entry, input);
  const empty = JSON.parse(new TextDecoder().decode(bytes));
  expect(empty.computationStatus).toBe("computed_research");
  expect(empty.segments.map((s: { cohortStatus: string }) => s.cohortStatus)).toEqual(["no_cohort"]);
  const f = await admitted(retention, input, bytes, "empty-history");
  const got = await readDepositResult(f.ports, select(f.resultId, "deposit-retention-grouped-1_0_0"));
  expect(got).toMatchObject({ cohortId: input.cohortId, receiptId: f.receipt.id, artifactSha256: f.receipt.artifact.sha256 });
  expect((got.output as typeof empty).segments[0]).toMatchObject({ cohortStatus: "no_cohort",
    customerRetention: { steps: [], atHorizons: [] }, migrationAsExitSensitivity: { steps: [], atHorizons: [] } });

  const read = async (payload: unknown, key: string, which = input) => {
    const g = await admitted(retention, which, new TextEncoder().encode(JSON.stringify(payload)), key);
    return readDepositResult(g.ports, select(g.resultId, "deposit-retention-grouped-1_0_0"));
  };
  // An observed cohort whose horizon table was emptied is not "no history".
  const emptied = JSON.parse(new TextDecoder().decode(outputs.retention));
  emptied.segments[0].customerRetention.atHorizons = [];
  await expect(read(emptied, "horizons-emptied", example.input)).rejects.toThrow("deposit_horizon_identity");
  // An empty cohort cannot carry a horizon table.
  const invented = clone(empty);
  invented.segments[0].customerRetention.atHorizons = input.retentionHorizonsDays.map((day: number) => ({ day }));
  await expect(read(invented, "horizons-invented")).rejects.toThrow("deposit_horizon_identity");
});

it("keeps unestimated behavioural assumptions explicit in a historical read and refuses them nulled or dropped (#195)", async () => {
  const read = async (payload: unknown, key: string) => {
    const f = await admitted(retention, example.input, new TextEncoder().encode(JSON.stringify(payload)), key);
    return readDepositResult(f.ports, select(f.resultId, "deposit-retention-grouped-1_0_0"));
  };
  const cohort = JSON.parse(new TextDecoder().decode(outputs.retention));
  const explicit = { censoringAssumption: "independent_noninformative_unverified", confidenceIntervals: "not_computed",
    forecastAccuracy: "not_evaluated_no_holdout", target: "account_count_retention_not_balance_runoff" };
  expect(cohort).toMatchObject(explicit);
  expect((await read(cohort, "assumptions-ok")).output).toMatchObject(explicit);
  for (const key of Object.keys(explicit)) {
    const nulled = clone(cohort); nulled[key] = null;
    await expect(read(nulled, `assumption-null-${key}`), key).rejects.toThrow("deposit_");
    const dropped = clone(cohort); delete dropped[key];
    await expect(read(dropped, `assumption-dropped-${key}`), key).rejects.toThrow("deposit_");
  }
});

it("reads a same-day open and exit back as a day-zero exit, not as a retained balance (#195, #1178)", async () => {
  // The restored balance receipt (reference-beta-km-balances) has no account that opens and exits on one day, so this
  // pins the #1178 day-zero rule through the receipt reader on the same pinned producer. Authored synthetic accounts.
  const snap = (date: string, balanceMinor: string, surgeMinor = "0") => ({ date, balanceMinor, surgeMinor });
  const input = { requestedAssurance: "none", currency: "EUR", minorDigits: 2, informationCutoff: "2026-12-31",
    balanceReferenceDate: "2026-06-30", surgeDefinitionId: "fictional-surge", retentionHorizonsDays: [180, 364, 365],
    segments: ["retail", "sme"], rateObservations: [], accounts: [
      { id: "y1", segment: "retail", openDate: "2026-06-30", exit: { date: "2026-06-30", kind: "customer_closure" }, snapshots: [snap("2026-06-30", "300", "300")] },
      { id: "y2", segment: "retail", openDate: "2026-12-31", exit: { date: "2026-12-31", kind: "internal_migration" }, snapshots: [snap("2026-12-31", "700")] },
      { id: "y3", segment: "retail", openDate: "2026-01-01", exit: null, snapshots: [snap("2026-06-30", "1000"), snap("2026-12-31", "1100")] },
      { id: "s1", segment: "sme", openDate: "2026-07-01", exit: null, snapshots: [snap("2026-12-31", "400")] }] };
  const bytes = produce(behaviour.declaration.producer.entry, input);
  const f = await admitted(behaviour, input, bytes, "same-day");
  const read = await readDepositResult(f.ports, select(f.resultId, "deposit-behavior-1_0_0"));
  expect(read).toMatchObject({ receiptId: f.receipt.id, artifactSha256: f.receipt.artifact.sha256, modelVersion: "deposit-behavior-1.0.0" });
  const retail = (read.output as any).segments[0];
  expect(retail.balances.allBalancesMinor).toEqual({ reference: "1000", cutoff: "1100", growth: { numerator: "1", denominator: "10" } });
  expect(retail.balances.excludingSurgeMinor).toMatchObject({ reference: "1000", cutoff: "1100" });
  expect(retail.accounts).toEqual({ inCohort: 3, customerClosures: 1, internalMigrations: 1, openAtCutoff: 1, withSurgeFlag: 1 });
  expect(retail.retention.steps.map((s: any) => [s.day, s.atRisk, s.events])).toEqual([[0, 3, 1]]);
  expect(retail.retention.atHorizons.map((h: any) => [h.day, h.status])).toEqual([[180, "estimated"], [364, "estimated"], [365, "beyond_follow_up"]]);
});

it("keeps an unavailable observation null and a zero amount \"0\" through the serialized receipt bytes (#195)", async () => {
  // Model-local: evaluation/tests/test_deposit_boundary_reference.py pins sme growth None. Here the same distinction must
  // survive the producer's JSON serializer, the receipt digest and the reader: unavailable is null or an explicit
  // status, never "0"; a zero amount is "0"; a zero growth is the ratio 0/1, never null.
  const snap = (date: string, balanceMinor: string) => ({ date, balanceMinor, surgeMinor: "0" });
  const input = { requestedAssurance: "none", currency: "EUR", minorDigits: 2, informationCutoff: "2026-12-31",
    balanceReferenceDate: "2026-06-30", surgeDefinitionId: "fictional-surge", retentionHorizonsDays: [180],
    segments: ["retail", "sme"], rateObservations: [], accounts: [
      { id: "r1", segment: "retail", openDate: "2026-01-01", exit: null, snapshots: [snap("2026-06-30", "500"), snap("2026-12-31", "500")] },
      { id: "s1", segment: "sme", openDate: "2026-07-01", exit: null, snapshots: [snap("2026-12-31", "400")] }] };
  const bytes = produce(behaviour.declaration.producer.entry, input);
  const text = new TextDecoder().decode(bytes);
  const f = await admitted(behaviour, input, bytes, "null-vs-zero");
  const read = await readDepositResult(f.ports, select(f.resultId, "deposit-behavior-1_0_0"));
  expect(canonical(read.output)).toBe(canonical(JSON.parse(text)));
  const [retail, sme] = (read.output as any).segments;
  // Unavailable: no balance at the reference date, no rate observations.
  expect(sme.balances.allBalancesMinor).toEqual({ reference: "0", cutoff: "400", growth: null });
  expect(sme.balances.excludingSurgeMinor).toEqual({ reference: "0", cutoff: "400", growth: null });
  expect(Object.hasOwn(sme.balances.allBalancesMinor, "growth")).toBe(true);
  for (const segment of [retail, sme]) {
    expect(segment.pricingBeta).toMatchObject({ status: "unavailable", reason: "fewer_than_three_rate_changes", observations: 0, cumulativeBeta: null });
    expect(segment.pricingBeta).not.toHaveProperty("beta");
  }
  // Zero: unchanged balances give growth 0/1 and zero surge "0"; neither collapses to null.
  expect(retail.balances.allBalancesMinor).toEqual({ reference: "500", cutoff: "500", growth: { numerator: "0", denominator: "1" } });
  expect(text).toContain('"growth":null');
  expect(text).toContain('"growth":{"denominator":"1","numerator":"0"}');
});
