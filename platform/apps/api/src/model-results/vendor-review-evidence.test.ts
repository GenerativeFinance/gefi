import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";
import { authorize, bytesDigest, canonical, digest, DOMAIN_VERSION, type Admission } from "@gefi/schemas/domain/common";
import { DatasetRepository, type DataPolicy } from "@gefi/schemas/domain/datasets";
import { EvidenceRepository, type ExperimentPlan, type ExperimentResult } from "@gefi/schemas/domain/evidence";
import { buildManifest, ManifestRepository, type RunManifest, type OutputReceipt } from "@gefi/schemas/domain/manifests";

const platform = new URL("../../../../", import.meta.url);
const evaluation = new URL("evaluation/", platform);
const protocolBytes = readFileSync(new URL("protocols/gfm09-reviewer-case-v1.json", evaluation));
const protocol = JSON.parse(protocolBytes.toString("utf8"));
const raw = readFileSync(new URL(protocol.population.fixture, evaluation));
const expected = JSON.parse(readFileSync(new URL("results/gfm09-reviewer-case/attempt-1.json", evaluation), "utf8"));
const fixtureSources = JSON.parse(raw.toString("utf8")).sources as Record<string, { observedOn: string; availableOn: string; sourceVersion: string }>;
const scope = { tenantId: "synthetic-vendor-tenant", projectId: "synthetic-vendor-review" };
const provider: Admission = { ...scope, subjectId: "synthetic-vendor-provider", projectIds: [scope.projectId],
  permissions: ["datasets:read", "datasets:write", "runs:read", "runs:write", "evidence:read", "evidence:write"] };
const reviewer: Admission = { ...provider, subjectId: "synthetic-vendor-reviewer",
  permissions: ["datasets:read", "runs:read", "evidence:read"] };
const now = "2026-12-08T00:00:00Z";
const snapshotId = "gfm09-reviewer-fixture-v1";
const role = "vendor-reviewer-case-evidence";

async function scopedFixture() {
  const datasets = new DatasetRepository();
  const dataset = datasets.register(provider, { schemaVersion: DOMAIN_VERSION, id: "gfm09-reviewer-fixtures", scope,
    providerId: "synthetic-vendor-provider", name: "Public synthetic vendor case evidence", storageBoundary: "tenant",
    fields: [{ name: "fixture-record", type: "string", unit: "versioned synthetic JSON record" }] });
  const policy: DataPolicy = { schemaVersion: DOMAIN_VERSION, id: "gfm09-fixture-policy", datasetId: dataset.id, scope,
    providerId: dataset.providerId, version: 1, validFrom: "2026-08-01T00:00:00Z", expiresAt: "2027-01-01T00:00:00Z",
    retentionUntil: "2027-02-01T00:00:00Z", revoked: false, permittedUses: ["evaluation", "derived_artifact"],
    permittedOutputs: ["raw_records", "derived_artifact"], existingArtifactAction: "quarantine" };
  const policyDigest = await datasets.policy(provider, policy);
  const contentDigest = await bytesDigest(raw);
  const schemaDigest = await digest("data-schema", dataset.fields);
  const snapshot = await datasets.snapshot(provider, { schemaVersion: DOMAIN_VERSION, id: snapshotId, datasetId: dataset.id, scope,
    providerId: dataset.providerId, asOf: "2026-11-22T23:59:59Z", interval: { start: "2026-08-01T00:00:00Z", end: "2026-11-23T00:00:00Z" },
    records: Object.entries(fixtureSources).map(([id, item]) => ({ id, eventTime: item.observedOn + "T00:00:00Z",
      availableAt: item.availableOn + "T00:00:00Z", vintageId: item.sourceVersion })),
    contentDigest, schemaDigest, policyDigest, parentSnapshotId: null, correctionReason: null,
    quality: [{ checkId: "frozen-synthetic-fixture", status: "passed", limitation: "Public synthetic inputs and fixed, authored labels." }] });
  async function use(context: Admission, output: "raw_records" | "derived_artifact"): Promise<RunManifest["body"]["datasets"][number]> {
    const decision = await datasets.admitUse(context, snapshotId, output === "raw_records" ? "evaluation" : "derived_artifact", output, now);
    if (decision.status !== "permitted" || decision.boundary !== "tenant") throw new Error("fixture_use_denied");
    const bound = datasets.resolve(context, snapshotId);
    if (bound.snapshotDigest !== decision.snapshotDigest || bound.body.contentDigest !== await bytesDigest(raw)
        || bound.body.contentDigest !== protocol.population.sha256) throw new Error("fixture_snapshot_mismatch");
    return { datasetId: bound.body.datasetId, snapshotId, snapshotDigest: bound.snapshotDigest,
      schemaDigest: bound.body.schemaDigest, policyDigest: decision.currentPolicyDigest };
  }
  return { use, snapshot, revoke: () => datasets.policy(provider, { ...policy, version: 2, revoked: true }) };
}

function runWithFixture() {
  return JSON.parse(execFileSync(process.env.GEFI_TEST_PYTHON ?? "python3", [
    "-B", fileURLToPath(new URL("gfm09_reviewer_case_evidence.py", evaluation)), "--fixture-stdin",
  ], { input: raw, encoding: "utf8", timeout: 15000, maxBuffer: 2 * 1024 * 1024 }));
}

it("reopens exact authorized Vendor Risk case evidence and preserves a failed fixture criterion", async () => {
  const fixture = await scopedFixture();
  const binding = await fixture.use(provider, "raw_records");
  const startedAt = new Date().toISOString();
  const report = runWithFixture();
  expect(await fixture.use(provider, "derived_artifact")).toEqual(binding);
  const completedAt = new Date().toISOString();
  const { environment, ...deterministic } = report;
  const { environment: _priorEnvironment, ...retained } = expected;
  expect(deterministic).toEqual(retained);
  expect(report.status).toBe("failed");
  expect(report.observation.historical.status).toBe("inconclusive");

  const sourceRevision = protocol.dependencyHead as string;
  const implementation = readFileSync(new URL("services/quant-engine/gefi_quant/vendor_identity_review.py", platform));
  const configuration = { id: protocol.protocol, sha256: await bytesDigest(protocolBytes), bytes: protocolBytes.length, mediaType: "application/json" };
  const parameters = { configuration, fixtureSha256: report.fixtureSha256, purpose: "public_synthetic_reviewer_case_conformance",
    producerVersions: report.observation.producerOutputs };
  const runs = new ManifestRepository();
  const evidence = new EvidenceRepository(runs);
  const manifest = await buildManifest({ schemaVersion: DOMAIN_VERSION, scope, modelDefinitionId: "model-vendor-risk-aiops",
    modelVersionId: "vendor-identity-review-1_0_0", numericalSemanticsId: "gfm09-reviewer-case-v1",
    sourceRevision, sourceDigest: await digest("gfm09-review-source-set", protocol.sources),
    environmentDigest: await digest("environment", { ...environment, node: process.version }),
    engine: { id: "gefi_quant-vendor_identity_review", sha256: await bytesDigest(implementation), bytes: implementation.length, mediaType: "text/x-python" },
    datasets: [binding], transforms: [], parameters, policies: [binding.policyDigest],
    ceilings: { cpuSeconds: 15, wallSeconds: 15, memoryBytes: 268435456, artifactBytes: 2097152, gpuCount: 0, spendingMicros: "0" },
    requestedAssurance: "none" });
  await runs.admit(provider, manifest);
  const attempt = runs.attempt(provider, { id: "synthetic-vendor-review-attempt-1", runId: "synthetic-vendor-review-run",
    manifestId: manifest.manifestId, parentAttemptId: null, createdAt: startedAt });
  const bytes = Buffer.from(canonical({ report, runId: attempt.runId, attemptId: attempt.id, manifestId: manifest.manifestId }));
  const receipt: OutputReceipt = { id: "synthetic-vendor-review-receipt", scope, runId: attempt.runId, attemptId: attempt.id,
    manifestId: manifest.manifestId, modelVersionId: manifest.body.modelVersionId, createdAt: completedAt,
    artifact: { id: "synthetic-vendor-review-artifact", mediaType: "application/json", bytes: bytes.length, sha256: await bytesDigest(bytes) } };
  await runs.recordOutput(provider, receipt, bytes);
  const plan: ExperimentPlan = { schemaVersion: DOMAIN_VERSION, scope, id: "gfm09-reviewer-case-conformance", version: "v1",
    manifestId: manifest.manifestId, requiredSuite: false, requiredArtifactRoles: [role],
    criteria: [{ id: "frozen-case-oracle", metricId: protocol.scoring.metric, unit: "checks", operator: "eq", threshold: protocol.scoring.threshold,
      description: "Exact conformance to the independently authored reviewer case oracle." }] };
  const result: ExperimentResult = { schemaVersion: DOMAIN_VERSION, id: "synthetic-vendor-review-evidence", scope,
    experimentId: plan.id, experimentVersion: plan.version, attemptId: attempt.id, parentAttemptId: null, manifestId: manifest.manifestId,
    wire: { schemaVersion: "gefi.contracts.v1", runId: attempt.runId, status: report.status, sourceRevision },
    environmentDigest: manifest.body.environmentDigest, configurationDigest: await digest("configuration", parameters),
    criteriaDigest: await evidence.registerPlan(provider, plan), dataVersions: [snapshotId],
    metrics: [{ id: protocol.scoring.metric, value: report.checksMatched, unit: "checks", denominator: report.checksScored, interval: null }],
    artifacts: [{ role, receiptId: receipt.id }], suite: null, processExitCode: 0, startedAt, completedAt,
    states: { computation: "passed", proof: "not_run", privacy: "not_run", review: "unreviewed" },
    limitations: ["Synthetic conformance fixture only. Named source metadata is caller-declared and reviewer outcomes remain unmeasured."] };
  await evidence.ingest(provider, result);

  async function reopen(context: Admission) {
    authorize(context, scope, "evidence:read");
    const currentBinding = await fixture.use(context, "derived_artifact");
    const reopened = evidence.get(context, result.id);
    const bound = runs.get(context, reopened.manifestId);
    const [lineage] = runs.lineage(context, bound.manifestId);
    const openedReceipt = runs.receipt(context, reopened.artifacts[0].receiptId);
    expect(bound.body.datasets).toEqual([currentBinding]);
    expect(lineage).toEqual(attempt);
    expect(openedReceipt).toEqual(receipt);
    expect(await bytesDigest(bytes)).toBe(openedReceipt.artifact.sha256);
    return { reopened, report: JSON.parse(bytes.toString("utf8")).report };
  }

  const readback = await reopen(reviewer);
  expect(readback.report.observation).toEqual(report.observation);
  expect(readback.reopened.wire.status).toBe("failed");
  expect(readback.reopened.dataVersions).toEqual([snapshotId]);
  await expect(reopen({ ...reviewer, tenantId: "unrelated-tenant" })).rejects.toThrow("not_found");
  await expect(reopen({ ...reviewer, permissions: ["runs:read", "evidence:read"] })).rejects.toThrow("not_found");
  await fixture.revoke();
  await expect(reopen(reviewer)).rejects.toThrow("fixture_use_denied");
  expect(evidence.get(reviewer, result.id)).toEqual(readback.reopened);

  if (process.env.TEST_VENDOR_REVIEW_EVIDENCE) {
    writeFileSync(process.env.TEST_VENDOR_REVIEW_EVIDENCE, JSON.stringify({
      fixtureAuthority: "in_memory_reference_repositories", manifest, attempt, receipt, result,
      observationSha256: await bytesDigest(Buffer.from(canonical(readback.report.observation))),
      originalIncident: report.observation.historical, authorizedReadback: "passed",
      wrongTenant: "denied", missingDatasetGrant: "denied", revokedArtifact: "denied", retainedMetadataAfterRevocation: "unchanged",
    }, null, 2) + "\n", { flag: "wx" });
  }
}, 20000);
