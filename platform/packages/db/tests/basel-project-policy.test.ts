import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";
import { expect, it } from "vitest";
import type { ApiSecurity } from "../../../apps/api/src/authorization.js";
import { matchesCurrentDatasetBindings } from "../../../apps/api/src/dataset-rights.js";
import { scopedDomainId } from "../../../apps/api/src/domain-access.js";
import { createExperimentEvidenceRepository } from "../../../apps/api/src/experiment-evidence.js";
import { createApp } from "../../../apps/api/src/index.js";
import { createProvisionedDatasetRepository, resolveProjectGrants } from "../../../apps/api/src/project-admission.js";
import { projectEvidenceServices } from "../../../apps/api/src/project-evidence-routes.js";
import { createRunManifestRepository, type RunManifestServices } from "../../../apps/api/src/run-manifests.js";
import { supportsValuationVersion } from "../../../apps/api/src/valuation-producer.js";
import { bytesDigest, canonical, digest, DOMAIN_VERSION } from "../../schemas/src/domain/common.js";
import type { DataPolicy, Dataset } from "../../schemas/src/domain/datasets.js";
import { buildManifest, DatasetBinding, OutputReceipt } from "../../schemas/src/domain/manifests.js";
import { postgresRepository } from "../src/repository.js";
import { TEST_SOURCES, testSource } from "./fixtures/dataset-sources.js";

const platform = new URL("../../../", import.meta.url);
const read = (path: string) => readFileSync(new URL(path, platform));
const definitionId = "model-basel-rwa-capital-calculator";
const modelVersionId = "basel-rwa-controls-1_0_0";
const declarationFile = "services/quant-engine/declarations/basel-rwa-controls-1.0.0.json";
const declarationBytes = read(declarationFile);
const declaration = JSON.parse(declarationBytes.toString("utf8"));
const exampleBytes = read(declarationFile.replace(".json", "-example.json"));
const { input, output: expected } = JSON.parse(exampleBytes.toString("utf8"));
const python = process.env.TEST_BASEL_PROJECT_PYTHON ?? "python3";
const outputRole = "basel_controls_fixture_result";
const policySourceBytes = Buffer.from(canonical(input.rulePack));

function calculate(value: unknown) {
  const quant = fileURLToPath(new URL("services/quant-engine/", platform));
  return JSON.parse(execFileSync(python, ["-B", "-c", `
import json, platform, sys
from gefi_quant.basel_rwa_controls import basel_rwa_controls
from gefi_quant.cash import NumericalError
try:
    result = basel_rwa_controls(json.load(sys.stdin))
except NumericalError as error:
    print(json.dumps({"error": error.code, "field": error.field}))
else:
    print(json.dumps({"output": result, "runtime": {"python": platform.python_version(), "platform": platform.platform()}}))
`], { cwd: quant, input: JSON.stringify(value), encoding: "utf8", timeout: 5000, maxBuffer: 65536 }));
}

it("pins the separate Basel controls producer and rejects an unavailable rule pack", async () => {
  expect(await bytesDigest(exampleBytes)).toBe("ed759516e5bbba6831f21c9329291b5b124e97f3e26e94c9d91e2a01d02f5b91");
  expect(await bytesDigest(declarationBytes)).toBe("ca14e327171341ca4c48cdaf5f63c7a12b20a4bffdca85826fe8af96783371e6");
  expect(declaration).toMatchObject({ modelDefinitionId: definitionId, experimentId: "GF-M84",
    producer: { modelVersionId, version: "basel-rwa-controls-1.0.0" } });
  for (const source of [declaration.producer, ...declaration.producer.dependencies]) {
    expect(await bytesDigest(read(source.path))).toBe(source.sha256);
  }
  expect(calculate(input).output).toEqual(expected);
  expect(expected).toMatchObject({ modelVersion: declaration.producer.version, currency: "EUR", minorDigits: 2,
    rulePack: { id: "synthetic-controls-pack", version: "research-1", sha256: await bytesDigest(policySourceBytes) },
    totalRwaMinor: "78", capitalBridgeMinor: { cet1: "19", tier1: "22", total: "24" },
    experimentStatus: "not_run", regulatoryStatus: "rule_pack_supplied_not_reviewed" });
  expect(calculate({ ...input, rulePack: null })).toEqual({ error: "INPUT_FIELDS", field: "rulePack" });
  expect(supportsValuationVersion(modelVersionId)).toBe(false);
});

const database = process.env.TEST_BASEL_PROJECT_POLICY_URL;
if (database) it("binds the computed model, permitted pack snapshot and currency in a scoped result, then enforces revocation", async () => {
  const url = new URL(database);
  if (url.hostname !== "127.0.0.1" || url.pathname !== "/gefi_basel_project_policy_test") {
    throw new Error("Use the dedicated loopback Basel project policy database");
  }
  const org = randomUUID(), operator = randomUUID();
  const scope = { tenantId: org, projectId: "basel-policy-fixture" };
  const subject = `github|${Number.parseInt(operator.slice(0, 8), 16) + 1}`;
  const principal = { organizationId: org, subject };
  const dataset: Dataset = { schemaVersion: DOMAIN_VERSION, id: "synthetic-rule-pack", scope, providerId: "synthetic-provider",
    name: "Accepted synthetic Basel controls example rule pack", storageBoundary: "tenant",
    fields: [{ name: "rulePack", type: "string", unit: "canonical JSON" }] };
  const policy: DataPolicy = { schemaVersion: DOMAIN_VERSION, id: "research-fixture-use", datasetId: dataset.id,
    scope, providerId: dataset.providerId, version: 1, validFrom: "2026-01-01T00:00:00Z", expiresAt: "2099-01-01T00:00:00Z",
    retentionUntil: "2099-01-01T00:00:00Z", revoked: false,
    permittedUses: ["derived_artifact"], permittedOutputs: ["derived_artifact"], existingArtifactAction: "quarantine" };
  const headers = { Authorization: "Bearer gho_baselfixture" };
  const security: ApiSecurity = {
    mode: "authenticated", identityEnvironment: "dev", audience: scope.projectId,
    async verifyIdentity(request) {
      if (request.headers.get("authorization") !== headers.Authorization) return { active: false };
      const now = Math.floor(Date.now() / 1000);
      return { active: true, credential_type: "user", claims: {
        iss: "https://github.com", sub: subject, aud: scope.projectId, iat: now, exp: now + 60,
      } };
    },
  };
  const sql = postgres(database), writer = postgresRepository(database), reader = postgresRepository(database);
  try {
    await migrate(drizzle(sql), { migrationsFolder: fileURLToPath(new URL("../drizzle", import.meta.url)) });
    await sql`insert into organizations (id,name,slug) values (${org},'Synthetic Basel research',${org})`;
    await sql`insert into users (id,email,display_name,identity_subject)
      values (${operator},${operator + "@example.test"},'Fixture provider',${subject})`;
    await sql`insert into memberships (organization_id,user_id,role) values (${org},${operator},'owner')`;
    await sql`insert into domain_projects (organization_id,id) values (${org},${scope.projectId})`;
    await sql`insert into domain_project_grants (organization_id,project_id,user_id,permissions)
      values (${org},${scope.projectId},${operator},ARRAY['datasets:read','datasets:write','models:read','runs:read','runs:write','evidence:read','evidence:write'])`;
    await sql`insert into domain_dataset_provider_grants (organization_id,project_id,user_id,provider_id)
      values (${org},${scope.projectId},${operator},${dataset.providerId})`;

    const datasets = createProvisionedDatasetRepository(writer, principal, undefined, TEST_SOURCES);
    await datasets.register(dataset);
    const policyDigest = await datasets.policy(policy);
    const rulePackSha256 = await bytesDigest(policySourceBytes);
    const date = `${input.reportingDate}T00:00:00Z`;
    const snapshot = await datasets.snapshot({ schemaVersion: DOMAIN_VERSION, id: "research-1-pack", datasetId: dataset.id,
      scope, providerId: dataset.providerId, contentDigest: rulePackSha256, schemaDigest: await digest("data-schema", dataset.fields),
      policyDigest, asOf: date, interval: { start: "2026-01-01T00:00:00Z", end: "2027-01-01T00:00:00Z" },
      records: [{ id: input.rulePack.id, eventTime: date, availableAt: date, vintageId: input.rulePack.version }],
      quality: [{ checkId: "synthetic-pack-identity", status: "passed", limitation: "Identity of the merged public synthetic fixture only" }],
      parentSnapshotId: null, correctionReason: null }, testSource());

    const app = createApp(reader, org, security);
    const base = `/v1/projects/${scope.projectId}`;
    const get = (path: string) => app.request(base + path, { headers });
    expect(await (await get(`/model-registry?definitionId=${definitionId}`)).json()).toMatchObject({
      definitions: [{ id: definitionId, projectAvailability: "planned", activeCapabilities: [] }], versions: [], activations: [],
    });
    expect((await get(`/model-registry/${modelVersionId}`)).status).toBe(404);

    const selection = `/datasets/${dataset.id}?snapshotId=${snapshot.body.id}&use=derived_artifact&output=derived_artifact`;
    const decision = await get(selection);
    expect(decision.status).toBe(200);
    const permitted = await decision.json();
    expect(permitted.decision).toMatchObject({ status: "permitted", binding: { snapshotDigest: snapshot.snapshotDigest, policyDigest } });
    const binding = DatasetBinding.parse(permitted.decision.binding);
    const startedAt = new Date().toISOString();
    const { output, runtime } = calculate(input);
    const completedAt = new Date().toISOString();
    expect(output).toEqual(expected);
    expect(output.rulePack.sha256).toBe(snapshot.body.contentDigest);
    const parameters = { scope: "synthetic_basel_project_policy_fixture", input,
      rulePack: output.rulePack, currency: output.currency, minorDigits: output.minorDigits, reportingDate: input.reportingDate,
      configuration: { id: "basel-controls-declaration", sha256: await bytesDigest(declarationBytes),
        bytes: declarationBytes.length, mediaType: "application/json" } };
    const manifest = await buildManifest({ schemaVersion: DOMAIN_VERSION, scope, modelDefinitionId: definitionId, modelVersionId,
      sourceRevision: execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim(),
      sourceDigest: await digest("fixture-source", declaration.producer), environmentDigest: await digest("environment", runtime),
      engine: { id: "gefi_quant-basel-rwa-controls", sha256: declaration.producer.sha256, bytes: read(declaration.producer.path).length,
        mediaType: "text/x-python" }, datasets: [binding], transforms: [], numericalSemanticsId: modelVersionId,
      parameters, policies: [rulePackSha256, policyDigest], requestedAssurance: "none",
      ceilings: { cpuSeconds: 5, wallSeconds: 5, artifactBytes: 65536, memoryBytes: 268435456, gpuCount: 0, spendingMicros: "0" } });
    const attempt = { id: "basel-controls-attempt", runId: "basel-controls-run", manifestId: manifest.manifestId,
      parentAttemptId: null, createdAt: startedAt };
    const content = canonical({ runId: attempt.runId, attemptId: attempt.id, manifestId: manifest.manifestId, modelVersionId, output });
    const bytes = Buffer.from(content);
    const receipt = { id: "basel-controls-receipt", scope, runId: attempt.runId, attemptId: attempt.id,
      manifestId: manifest.manifestId, modelVersionId, createdAt: completedAt,
      artifact: { id: "basel-controls-output", sha256: await bytesDigest(bytes), bytes: bytes.length, mediaType: "application/json" } };
    const services: RunManifestServices = {
      resolveGrants: resolveProjectGrants,
      checkBindings: (state, _actor, candidate) => candidate.manifestId === manifest.manifestId &&
        matchesCurrentDatasetBindings(state, scope, candidate.body.datasets, "derived_artifact", "derived_artifact", new Date()),
      async readPermittedArtifact(requestedScope, artifact) {
        if (canonical(requestedScope) !== canonical(scope) || canonical(artifact) !== canonical(receipt.artifact)) {
          throw new Error("fixture_artifact_unavailable");
        }
        return bytes;
      },
    };
    const runs = createRunManifestRepository(writer, principal, services);
    const evidence = createExperimentEvidenceRepository(writer, principal, services);
    await runs.admit(manifest);
    await runs.attempt(attempt);
    await runs.recordOutput(receipt);
    await writer.transaction(org, async state => { state.runOutputArtifacts.push({
      id: scopedDomainId(scope.projectId, receipt.id), organizationId: org, projectId: scope.projectId,
      artifactId: receipt.artifact.id, content, createdAt: new Date(completedAt),
    }); });
    const experimentId = "basel-controls-project-policy-fixture";
    const criteriaDigest = await evidence.registerPlan({ schemaVersion: DOMAIN_VERSION, id: experimentId, version: "v1",
      scope, manifestId: manifest.manifestId, requiredSuite: false, requiredArtifactRoles: [outputRole],
      criteria: [{ id: "computed-output", metricId: "computed-output", operator: "eq", threshold: 1, unit: "outputs",
        description: "One computed result using the accepted synthetic pack" }] });
    const result = await evidence.ingest({ schemaVersion: DOMAIN_VERSION, id: "basel-controls-result", experimentId, experimentVersion: "v1",
      scope, manifestId: manifest.manifestId, configurationDigest: await digest("configuration", parameters), criteriaDigest,
      attemptId: attempt.id, parentAttemptId: null, dataVersions: [binding.snapshotId], environmentDigest: manifest.body.environmentDigest,
      wire: { schemaVersion: "gefi.contracts.v1", runId: attempt.runId, status: "passed", sourceRevision: manifest.body.sourceRevision },
      metrics: [{ id: "computed-output", value: 1, unit: "outputs", denominator: 1, interval: null }],
      artifacts: [{ role: outputRole, receiptId: receipt.id }], suite: null, processExitCode: 0, startedAt, completedAt,
      states: { computation: "passed", proof: "not_run", privacy: "not_run", review: "unreviewed" },
      limitations: ["Synthetic project fixture, separate from the registered GF-M84 study and release approval."],
    });

    const reopened = await createRunManifestRepository(reader, principal, projectEvidenceServices(reader)).run(scope, attempt.runId);
    expect(reopened.manifest.body).toMatchObject({ modelVersionId, policies: [rulePackSha256, policyDigest],
      datasets: [binding], parameters: { currency: "EUR", minorDigits: 2, reportingDate: input.reportingDate, rulePack: output.rulePack } });
    const resultPath = `/evidence/${result.id}`, receiptPath = `/receipts/${receipt.id}`;
    expect(await (await get(resultPath)).json()).toEqual(result);
    expect(OutputReceipt.parse(await (await get(receiptPath)).json())).toEqual(receipt);
    const artifact = await get(`${receiptPath}/artifact`);
    expect(artifact.status).toBe(200);
    expect(artifact.headers.get("X-Content-SHA256")).toBe(receipt.artifact.sha256);
    expect(await artifact.text()).toBe(content);

    // #196: a newer rule-pack version on the same dataset leaves the authorised historical read pinned.
    const newerPack = { ...input.rulePack, version: "research-2" };
    const newerPackSha256 = await bytesDigest(Buffer.from(canonical(newerPack)));
    expect(newerPackSha256).not.toBe(rulePackSha256);
    const newer = await datasets.snapshot({ ...snapshot.body, id: "research-2-pack", contentDigest: newerPackSha256,
      asOf: new Date(Date.parse(date) + 86_400_000).toISOString(),
      records: [{ id: newerPack.id, eventTime: date, availableAt: date, vintageId: newerPack.version }],
      parentSnapshotId: snapshot.body.id, correctionReason: "Newer synthetic rule-pack version" }, testSource());
    expect(newer.snapshotDigest).not.toBe(snapshot.snapshotDigest);
    const pinned = await createRunManifestRepository(reader, principal, projectEvidenceServices(reader)).run(scope, attempt.runId);
    expect(pinned.manifest).toEqual(reopened.manifest);
    expect(pinned.manifest.body.datasets).toEqual([binding]);
    expect(pinned.manifest.body.policies).toEqual([rulePackSha256, policyDigest]);
    expect(await (await get(resultPath)).json()).toEqual(result);
    expect(OutputReceipt.parse(await (await get(receiptPath)).json())).toEqual(receipt);
    const historical = await get(`${receiptPath}/artifact`);
    expect(historical.headers.get("X-Content-SHA256")).toBe(receipt.artifact.sha256);
    const served = JSON.parse(await historical.text());
    expect(served.output.rulePack).toEqual(expected.rulePack);
    // Exact aggregate reconciliation of the prescribed synthetic sample, and incomplete disclosures kept as served.
    const sum = (values: string[]) => values.reduce((total, value) => total + BigInt(value), 0n).toString();
    expect(sum(served.output.exposures.map((row: { rwaMinor: string }) => row.rwaMinor))).toBe(served.output.totalRwaMinor);
    expect(sum(Object.values(served.output.rwaByClassMinor) as string[])).toBe(served.output.totalRwaMinor);
    expect(served.output).toMatchObject({ currency: "EUR", minorDigits: 2, allocationResidualMinor: "0",
      eligibilityStatus: "not_assessed", sourceIdentityStatus: "caller_declared_not_registry_verified",
      sourceReferences: { completeness: { numerator: "0", denominator: "1" }, missing: expected.sourceReferences.missing } });
    expect(served.output.sourceReferences.missing.length).toBeGreaterThan(0);
    expect(input.reportingDate).toBe(parameters.reportingDate);

    // #196: a new non-revoked policy revision changes the current binding digest; the admitted version provenance stays pinned.
    const revisedPolicyDigest = await datasets.policy({ ...policy, version: 2, retentionUntil: "2098-01-01T00:00:00Z" });
    expect(revisedPolicyDigest).not.toBe(policyDigest);
    const revised = await (await get(selection)).json();
    expect(revised.decision).toMatchObject({ status: "permitted", binding: { snapshotDigest: snapshot.snapshotDigest, policyDigest: revisedPolicyDigest } });
    const afterRevision = await createRunManifestRepository(reader, principal, projectEvidenceServices(reader)).run(scope, attempt.runId);
    expect(afterRevision.manifest).toEqual(reopened.manifest);
    expect(afterRevision.manifest.body.policies).toEqual([rulePackSha256, policyDigest]);
    expect(afterRevision.manifest.body.parameters).toMatchObject({ rulePack: expected.rulePack, currency: "EUR", minorDigits: 2 });
    expect(afterRevision.attempts).toEqual([attempt]);
    expect(await (await get(resultPath)).json()).toEqual(result);
    expect(OutputReceipt.parse(await (await get(receiptPath)).json())).toEqual(receipt);
    // Artifact bytes are released only under the exact admitted policy digest, so even a benign revision withholds them (fail closed).
    expect((await get(`${receiptPath}/artifact`)).status).toBe(403);
    await expect(runs.attempt({ ...attempt, id: "revised-retry", parentAttemptId: attempt.id, createdAt: new Date().toISOString() }))
      .rejects.toThrow("run_binding_unavailable");

    await datasets.policy({ ...policy, version: 3, revoked: true });
    expect(await (await get(selection)).json()).toMatchObject({
      decision: { status: "blocked", reason: "rights_expired_revoked_or_incompatible", existingArtifactAction: "quarantine" },
    });
    await expect(runs.attempt({ ...attempt, id: "blocked-retry", parentAttemptId: attempt.id, createdAt: new Date().toISOString() }))
      .rejects.toThrow("run_binding_unavailable");
    expect((await get(`${receiptPath}/artifact`)).status).toBe(403);
    expect(await (await get(receiptPath)).json()).toEqual(receipt);
    expect(await (await get(resultPath)).json()).toEqual(result);
    expect((await runs.run(scope, attempt.runId)).attempts).toEqual([attempt]);
  } finally {
    await Promise.all([sql.end(), writer.close(), reader.close()]);
  }
}, 45_000);
