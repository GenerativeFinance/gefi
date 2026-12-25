import { execFileSync, spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";
import { expect, it } from "vitest";
import type { ApiSecurity } from "../../../apps/api/src/authorization.js";
import { scopedDomainId } from "../../../apps/api/src/domain-access.js";
import { createExperimentEvidenceRepository } from "../../../apps/api/src/experiment-evidence.js";
import { createApp } from "../../../apps/api/src/index.js";
import { resolveProjectGrants } from "../../../apps/api/src/project-admission.js";
import { createRunManifestRepository, type RunManifestServices } from "../../../apps/api/src/run-manifests.js";
import { supportsValuationVersion } from "../../../apps/api/src/valuation-producer.js";
import { DOMAIN_VERSION, bytesDigest, canonical, digest } from "../../schemas/src/domain/common.js";
import { ExperimentResult } from "../../schemas/src/domain/evidence.js";
import { buildManifest, OutputReceipt } from "../../schemas/src/domain/manifests.js";
import { postgresRepository } from "../src/repository.js";

type JsonObject = Record<string, unknown>;
type CreditCase = {
  id: string;
  input: { scorecard: JsonObject; policy: JsonObject };
  score: JsonObject & { scorecard: JsonObject; missingRequired: string[] };
  validation: {
    version: string;
    validationStatus: string;
    review: {
      scorecardSha256: string;
      policySha256: string;
      scoreArtifactSha256: string;
      reviewerDecision: JsonObject;
    };
  };
};

const platform = new URL("../../../", import.meta.url);
const retainedBytes = readFileSync(new URL("evaluation/results/credit-decision-review/v1-attempt-2.json", platform));
const historicalBytes = readFileSync(new URL("evaluation/results/gfm06-credit-calibration/final-attempt-1.json", platform));
const quantEngine = new URL("services/quant-engine/", platform);
const declarationBytes = readFileSync(new URL("declarations/credit-oracle-1.0.0.json", quantEngine));
const retained = JSON.parse(retainedBytes.toString("utf8")) as {
  cases: CreditCase[]; sourceRevision: string;
};
const versionId = "credit-oracle-1_0_0";
const modelId = "model-credit-oracle";
const role = "retained_credit_decision";
const cases = ["authored-imputed-tradelines", "missing-required-dti"].map(id => {
  const row = retained.cases.find(candidate => candidate.id === id);
  if (!row) throw new Error(`Missing retained case ${id}`);
  return row;
});

it("verifies the retained scorer, scorecard, content-addressed policy and both distinct outcomes", async () => {
  expect(await bytesDigest(retainedBytes)).toBe("33986d3cd77bf01ae0f4e7e1eed2c503fedb2e5a3e479a880cb39ad2b058b598");
  expect(await bytesDigest(historicalBytes)).toBe("ceab0b7fb1afd20da939054944e6eb0287ba44d39cf5bd957106c82a138dad59");
  expect(JSON.parse(declarationBytes.toString("utf8"))).toMatchObject({
    modelDefinitionId: modelId, producer: { modelVersionId: versionId, version: "credit-oracle-1.0.0" },
    evidence: { finalOutcome: "inconclusive" },
  });
  for (const row of cases) {
    expect(row.score).toMatchObject({
      modelVersion: "credit-oracle-1.0.0", scorecard: { id: "retail-pd", version: "1.0.0", horizonMonths: 12 },
      experimentStatus: "not_run", policyCandidate: "manual_escalation",
    });
    expect(row.input.policy).toEqual({ approveBelowPd: "0.05", declineAtOrAbovePd: "0.3", thinFileFeature: "tradelines", thinFileMinimum: "3" });
    expect(row.validation).toMatchObject({ version: "credit-decision-review-1.0.0", validationStatus: "passed",
      review: { policySha256: "fbb364fc6b4046e1316c94ca74356e795b5b064c921ee5814d1d32c473867fd3",
        scorecardSha256: "8723616c05023915c9564f436c679239c4151b8f671302425ece5f23566f9234",
        reviewerDecision: { status: "required_not_recorded", approved: null } } });
    expect(await bytesDigest(Buffer.from(canonical(row.input.policy)))).toBe(row.validation.review.policySha256);
    expect(await bytesDigest(Buffer.from(canonical(row.input.scorecard)))).toBe(row.validation.review.scorecardSha256);
    expect(await bytesDigest(Buffer.from(canonical(row.score)))).toBe(row.validation.review.scoreArtifactSha256);
  }
  expect(cases.map(row => row.score)).toMatchObject([
    { computationStatus: "completed", probabilityOfDefault: "0.119202922022", expectedLossMinor: "53641", missingRequired: [] },
    { computationStatus: "unavailable", probabilityOfDefault: null, expectedLossMinor: null, missingRequired: ["dti"] },
  ]);
  expect(cases[0]!.validation.review.scoreArtifactSha256).not.toBe(cases[1]!.validation.review.scoreArtifactSha256);
  expect(supportsValuationVersion(versionId)).toBe(false);
});

const database = process.env.TEST_CREDIT_PROJECT_EVIDENCE_URL;
if (database) it("reopens both retained outcomes through authenticated project evidence and receipt routes", async () => {
  const url = new URL(database);
  if (url.hostname !== "127.0.0.1" || url.pathname !== "/gefi_credit_project_evidence_test") {
    throw new Error("Use the dedicated loopback credit project evidence database");
  }
  const org = randomUUID();
  const user = randomUUID();
  const subject = `github|${Number.parseInt(user.slice(0, 8), 16) + 1}`;
  const scope = { tenantId: org, projectId: "credit-readback-fixture" };
  const headers = { authorization: "Bearer gho_creditfixture" };
  const principal = { organizationId: org, subject };
  const security: ApiSecurity = {
    mode: "authenticated", identityEnvironment: "dev", audience: "credit-readback-fixture",
    async verifyIdentity(request) {
      if (request.headers.get("authorization") !== headers.authorization) return { active: false };
      const now = Math.floor(Date.now() / 1000);
      return { active: true, credential_type: "user", claims: {
        iss: "https://github.com", sub: subject, aud: "credit-readback-fixture", iat: now, exp: now + 60,
      } };
    },
  };

  const sql = postgres(database);
  const writer = postgresRepository(database);
  const reader = postgresRepository(database);
  try {
    await migrate(drizzle(sql), { migrationsFolder: fileURLToPath(new URL("../drizzle", import.meta.url)) });
    await sql`insert into organizations (id, name, slug) values (${org}, 'Synthetic credit readback', ${org})`;
    await sql`insert into users (id, email, display_name, identity_subject) values
      (${user}, ${user + "@example.test"}, 'Fixture operator', ${subject})`;
    await sql`insert into memberships (organization_id, user_id, role) values (${org}, ${user}, 'owner')`;
    await sql`insert into domain_projects (organization_id, id) values (${org}, ${scope.projectId}), (${org}, 'other-project')`;
    const permissions = ["models:read", "runs:read", "runs:write", "evidence:read", "evidence:write"];
    await sql`insert into domain_project_grants (organization_id, project_id, user_id, permissions)
      values (${org}, ${scope.projectId}, ${user}, ${permissions}), (${org}, 'other-project', ${user}, ${permissions})`;

    const app = createApp(reader, org, security);
    const base = `/v1/projects/${scope.projectId}`;
    const get = (path: string) => app.request(base + path, { headers });
    const registry = await get(`/model-registry?definitionId=${modelId}`);
    expect(registry.status).toBe(200);
    expect(await registry.json()).toMatchObject({
      definitions: [{ id: modelId, projectAvailability: "planned", activeCapabilities: [] }], versions: [], activations: [],
    });
    expect((await get(`/model-registry/${versionId}`)).status).toBe(404);

    const sourceRevision = execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim();
    const retainedSource = { revision: retained.sourceRevision, sha256: await bytesDigest(retainedBytes) };
    const readerBytes = readFileSync(new URL("gefi_quant/credit_decision_review.py", quantEngine));
    const sourceDigest = await bytesDigest(readerBytes);
    const configurationSha256 = await bytesDigest(declarationBytes);
    const observations = [];
    for (const row of cases) {
      const { scorecardSha256, policySha256, scoreArtifactSha256 } = row.validation.review;
      const startedAt = new Date().toISOString();
      const replay = spawnSync(process.env.TEST_CREDIT_PYTHON ?? "python3", ["-B", "-c", `
import json, platform, sys
from gefi_quant.credit_decision_review import build_credit_review
case = json.load(sys.stdin)
json.dump({"validation": build_credit_review(case["input"], case["score"]),
           "environment": {"python": platform.python_version(), "platform": platform.platform()}}, sys.stdout)
`], { cwd: fileURLToPath(quantEngine), input: JSON.stringify(row), encoding: "utf8", timeout: 5000, maxBuffer: 65536 });
      const completedAt = new Date().toISOString();
      expect(replay.error).toBeUndefined();
      expect(replay.status, replay.stderr).toBe(0);
      const observed = JSON.parse(replay.stdout);
      expect(observed.validation).toEqual(row.validation);
      const environmentDigest = await digest("environment", observed.environment);
      const parameters = { retainedSource, purpose: "synthetic_retained_credit_readback", caseId: row.id, configurationSha256,
        scorecardSha256, policySha256, scoreArtifactSha256 };
      const manifest = await buildManifest({ schemaVersion: DOMAIN_VERSION, scope, modelDefinitionId: modelId, modelVersionId: versionId,
        sourceRevision, sourceDigest, environmentDigest,
        engine: { id: "credit-decision-review-reader", sha256: sourceDigest, bytes: readerBytes.length, mediaType: "text/x-python" },
        datasets: [], transforms: [], numericalSemanticsId: versionId, parameters, policies: [policySha256],
        ceilings: { cpuSeconds: 1, wallSeconds: 1, memoryBytes: 1048576, gpuCount: 0, artifactBytes: 65536, spendingMicros: "0" },
        requestedAssurance: "none" });
      const content = canonical({ caseId: row.id, score: row.score, review: row.validation.review });
      const bytes = Buffer.from(content);
      const attempt = { id: `attempt-${row.id}`, runId: `run-${row.id}`, manifestId: manifest.manifestId,
        parentAttemptId: null, createdAt: startedAt };
      const receipt = { id: `receipt-${row.id}`, scope, runId: attempt.runId, attemptId: attempt.id, manifestId: manifest.manifestId,
        modelVersionId: versionId, artifact: { id: `credit-${row.id}`, sha256: await bytesDigest(bytes), bytes: bytes.length,
          mediaType: "application/json" }, createdAt: completedAt };

      // Permit only these exact inputs for the disposable fixture. This does not enable any application route.
      const services: RunManifestServices = { resolveGrants: resolveProjectGrants,
        checkBindings: (_state, _actor, candidate) => candidate.manifestId === manifest.manifestId,
        readPermittedArtifact: (requestedScope, artifact) => {
          if (canonical(requestedScope) !== canonical(scope) || canonical(artifact) !== canonical(receipt.artifact))
            throw new Error("fixture_artifact_unavailable");
          return Promise.resolve(bytes);
        } };
      const runs = createRunManifestRepository(writer, principal, services);
      const evidence = createExperimentEvidenceRepository(writer, principal, services);
      await runs.admit(manifest);
      await runs.attempt(attempt);
      await runs.recordOutput(receipt);
      await writer.transaction(org, async state => { state.runOutputArtifacts.push({
        id: scopedDomainId(scope.projectId, receipt.id), organizationId: org, projectId: scope.projectId,
        artifactId: receipt.artifact.id, content, createdAt: new Date(receipt.createdAt),
      }); });
      const experimentId = `credit-project-readback-${row.id}`;
      const criteriaDigest = await evidence.registerPlan({ schemaVersion: DOMAIN_VERSION, id: experimentId, version: "v1",
        scope, manifestId: manifest.manifestId, criteria: [{ id: "score-available", metricId: "score-available", unit: "boolean",
          operator: "eq", threshold: 1, description: "A retained score was available for this readback fixture." }],
        requiredArtifactRoles: [role], requiredSuite: false });
      const scored = row.score.computationStatus === "completed";
      const status = scored ? "passed" : "blocked";
      const result = await evidence.ingest({
        schemaVersion: DOMAIN_VERSION, id: `evidence-${row.id}`, experimentId, experimentVersion: "v1", scope,
        wire: { schemaVersion: "gefi.contracts.v1", runId: attempt.runId, status, sourceRevision,
          reason: scored ? "retained_score_available" : "missing_required_input" },
        attemptId: attempt.id, parentAttemptId: null, manifestId: manifest.manifestId, environmentDigest,
        dataVersions: [], configurationDigest: await digest("configuration", parameters), criteriaDigest,
        metrics: [{ id: "score-available", value: Number(scored), unit: "boolean", denominator: 1, interval: null }],
        artifacts: [{ role, receiptId: receipt.id }], suite: null, processExitCode: replay.status,
        startedAt: attempt.createdAt, completedAt: receipt.createdAt,
        states: { computation: status, proof: "not_run", privacy: "not_run", review: "unreviewed" },
        limitations: ["Disposable synthetic readback. The GF-M06 historical experiment and approval are separate."],
      });
      for (const field of ["policySha256", "scoreArtifactSha256"] as const) {
        const wrongConfiguration = await digest("configuration", { ...parameters, [field]: "f".repeat(64) });
        await expect(evidence.ingest({ ...result, configurationDigest: wrongConfiguration }))
          .rejects.toThrow("stale_result_identity");
      }
      const evidencePath = `/evidence/${result.id}`;
      const evidenceResponse = await get(evidencePath);
      expect(evidenceResponse.status).toBe(200);
      const read = ExperimentResult.parse(await evidenceResponse.json());
      expect(read.configurationDigest).toBe(await digest("configuration", parameters));
      expect(read.artifacts).toEqual([{ role, receiptId: receipt.id }]);
      const storedReceipt = await get(`/receipts/${receipt.id}`);
      expect(storedReceipt.status).toBe(200);
      expect(OutputReceipt.parse(await storedReceipt.json())).toEqual(receipt);
      const artifact = await get(`/receipts/${receipt.id}/artifact`);
      expect(artifact.status).toBe(200);
      expect(artifact.headers.get("X-Content-SHA256")).toBe(receipt.artifact.sha256);
      expect(await artifact.text()).toBe(content);
      expect((await app.request("/v1/projects/other-project" + evidencePath, { headers })).status).toBe(404);
      observations.push([read.wire.status, read.wire.reason, read.metrics[0]?.value, read.configurationDigest]);
    }
    expect(observations.map(row => row.slice(0, 3))).toEqual([
      ["passed", "retained_score_available", 1], ["blocked", "missing_required_input", 0],
    ]);
    expect(observations[0]?.[3]).not.toBe(observations[1]?.[3]);
    await sql`delete from domain_project_grants where organization_id = ${org} and project_id = ${scope.projectId}`;
    expect((await get(`/evidence/evidence-${cases[0]!.id}`)).status).toBe(404);
    expect((await get(`/receipts/receipt-${cases[0]!.id}/artifact`)).status).toBe(404);
  } finally {
    await Promise.all([reader.close(), writer.close(), sql.end()]);
  }
}, 45_000);
