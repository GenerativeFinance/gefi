import { createHash, randomUUID } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";
import { expect, it } from "vitest";
import { admissionBundleOptionsFromEnvironment } from "../../../apps/api/src/admission-bundle-runtime.js";
import type { ApiSecurity } from "../../../apps/api/src/authorization.js";
import { createApp } from "../../../apps/api/src/index.js";
import { resolveProjectGrants } from "../../../apps/api/src/project-admission.js";
import { createRegistryModelVersions } from "../../../apps/api/src/registry-model-versions.js";
import { valuationOptionsFromEnvironment } from "../../../apps/api/src/valuation-producer.js";
import catalogue from "../../schemas/src/domain/catalogue.v1.json" with { type: "json" };
import { Attempt, OutputReceipt, verifyManifest } from "../../schemas/src/domain/manifests.js";
import { validateRegistry } from "../../schemas/src/domain/models.js";
import { postgresRepository } from "../src/repository.js";

// GF-M27 (#140): an authorized project carries approved debt and equity
// assumptions into one dated recapitalization comparison through the
// existing valuation-run entry point. Writer and reader phases run in
// separate processes around a PostgreSQL restart (scripts/test-recap-runs.sh).
const root = fileURLToPath(new URL("../../../", import.meta.url));
const org = "e1400000-0000-4000-8000-000000000001";
const owner = "e1400000-0000-4000-8000-000000000002";
const viewer = "e1400000-0000-4000-8000-000000000004";
const model = "e1400000-0000-4000-8000-000000000003";
const projectId = "recap-execution-fixture";
const otherProject = "recap-unrelated-fixture";
const scope = { tenantId: org, projectId };
const versionId = "recapitalization-1_0_0";
const base = `/v1/projects/${projectId}/model-registry/${versionId}`;
const ownerToken = "Bearer gho_recapOwner", viewerToken = "Bearer gho_recapViewer";
const subjects: Record<string, string> = { [ownerToken]: "github|14001", [viewerToken]: "github|14002" };
const hash = (bytes: Buffer | string) => createHash("sha256").update(bytes).digest("hex");
const permissions = ["models:read", "models:write", "models:activate", "runs:read", "runs:write", "evidence:read", "evidence:write"];
const study = JSON.parse(readFileSync(join(root, "services/quant-engine/tests/reference_studies/recapitalization-2026-12-04-observed.json"), "utf8"));
const frozen = (id: string) => study.cases.find((entry: { id: string }) => entry.id === id);
const approved = frozen("reference-full-refinance");
const request = (input: unknown, proofRequired = false) => ({ modelId: model, modelVersion: 1, input, proofRequired });
const database = process.env.TEST_RECAP_DATABASE_URL;
const reader = process.env.TEST_RECAP_PHASE === "read";

function verifyPinnedContract() {
  const declaration = readFileSync(join(root, "services/quant-engine/declarations/recapitalization-1.0.0.json"));
  expect(hash(declaration)).toBe("89ebe4b7c47ddbfca5d9c8d940134fe79850358634224356017b640ee34445e8");
  expect(approved.observed).toMatchObject({ model: "GF-M27", modelVersion: "recapitalization-1.0.0", computationStatus: "computed",
    experimentStatus: "not_run", assurance: "unsupported_complete_workload", currency: "USD", minorDigits: 2 });
}

if (!database) {
  it("pins the declared GF-M27 version the valuation entry dispatches", verifyPinnedContract);
} else {
  const runFixture = async () => {
    const evidencePath = process.env.TEST_RECAP_EVIDENCE;
    if (!evidencePath || !process.env.TEST_RECAP_PYTHON) throw new Error("TEST_RECAP_EVIDENCE and TEST_RECAP_PYTHON are required");
    const sql = postgres(database);
    const repo = postgresRepository(database);
    try {
      const producers = await valuationOptionsFromEnvironment({ GEFI_VALUATION_PYTHON: process.env.TEST_RECAP_PYTHON });
      const producer = producers?.get(versionId);
      if (!producer) throw new Error("recapitalization producer missing");
      const bundles = await admissionBundleOptionsFromEnvironment({ GEFI_SOURCE_ROOT: root });
      const security: ApiSecurity = {
        mode: "authenticated", identityEnvironment: "dev", audience: "recap-test",
        verifyIdentity: async req => {
          const subject = subjects[req.headers.get("authorization") ?? ""];
          return subject ? { active: true, credential_type: "user", claims: { iss: "https://github.com", sub: subject, aud: "recap-test",
            iat: Math.floor(Date.now() / 1000) - 1, exp: Math.floor(Date.now() / 1000) + 60 } } : { active: false };
        },
      };
      const app = createApp(repo, org, security, undefined, undefined, undefined, undefined, undefined, bundles, undefined, producers);
      const as = (token: string) => ({ Authorization: token, "Content-Type": "application/json" });
      const run = (key: string, value: unknown, token = ownerToken, path = base) => app.request(`${path}/runs`, {
        method: "POST", headers: { ...as(token), "Idempotency-Key": key }, body: JSON.stringify(value),
      });
      const counts = async () => (await sql`select
        (select count(*)::int from domain_run_attempts where organization_id=${org}) as attempts,
        (select count(*)::int from domain_run_outputs where organization_id=${org}) as receipts`)[0];
      async function verifiedBytes(uri: string, receipt: OutputReceipt, token = ownerToken) {
        const res = await app.request(uri, { headers: as(token) });
        expect(res.status).toBe(200);
        expect(res.headers.get("x-content-sha256")).toBe(receipt.artifact.sha256);
        const bytes = Buffer.from(await res.arrayBuffer());
        expect(hash(bytes)).toBe(receipt.artifact.sha256);
        return bytes;
      }

      if (reader) {
        const prior = JSON.parse(readFileSync(evidencePath, "utf8"));
        expect(process.pid).not.toBe(prior.writerPid);
        const receipt = OutputReceipt.parse(prior.receipt);
        const downloaded = await verifiedBytes(prior.artifactUri, receipt);
        expect(downloaded.equals(readFileSync(evidencePath + ".artifact.json"))).toBe(true);
        const before = await counts();
        const replay = await run("approved-assumptions", request(approved.input));
        expect(replay.status).toBe(200);
        expect(await replay.json()).toMatchObject({ replayed: true, receipt, attempt: { id: receipt.attemptId } });
        expect((await app.request(prior.artifactUri.replace(`/${projectId}/`, `/${otherProject}/`), { headers: as(ownerToken) })).status).toBe(404);
        await sql`update domain_project_grants set permissions=ARRAY['runs:read'] where organization_id=${org} and project_id=${projectId} and user_id=${owner}`;
        try {
          expect((await app.request(prior.artifactUri, { headers: as(ownerToken) })).status).toBe(403);
          expect((await run("after-downgrade", request(approved.input))).status).toBe(404);
        } finally {
          await sql`update domain_project_grants set permissions=${permissions} where organization_id=${org} and project_id=${projectId} and user_id=${owner}`;
        }
        expect(await counts()).toEqual(before);
        expect(await verifiedBytes(prior.artifactUri, receipt)).toEqual(downloaded);
        writeFileSync(evidencePath + ".readback.json", JSON.stringify({ readerPid: process.pid, writerPid: prior.writerPid,
          receiptId: receipt.id, artifact: receipt.artifact, bytesEqual: true, replayStatus: 200, wrongProjectReadStatus: 404,
          downgradedReadStatus: 403, downgradedRunStatus: 404, deniedCountsUnchanged: true }, null, 2) + "\n");
        return;
      }

      verifyPinnedContract();
      await migrate(drizzle(sql), { migrationsFolder: join(root, "packages/db/drizzle") });
      await sql`insert into organizations(id,name,slug) values (${org},'Recap execution','recap-execution')`;
      await sql`insert into users(id,email,display_name,identity_subject) values
        (${owner},'recap-owner@example.test','Owner',${subjects[ownerToken]}),
        (${viewer},'recap-viewer@example.test','Viewer',${subjects[viewerToken]})`;
      await sql`insert into memberships(organization_id,user_id,role) values (${org},${owner},'owner'), (${org},${viewer},'viewer')`;
      await sql`insert into domain_projects(organization_id,id) values (${org},${projectId}), (${org},${otherProject})`;
      await sql`insert into domain_project_grants(organization_id,project_id,user_id,permissions) values
        (${org},${projectId},${owner},${permissions}), (${org},${otherProject},${owner},${permissions}),
        (${org},${projectId},${viewer},${["models:read", "runs:read", "evidence:read"]})`;
      await repo.transaction(org, async state => {
        const content = '{"fixture":"recapitalization"}';
        const sha = hash(content), artifact = randomUUID(), stamp = new Date();
        state.models.push({ id: model, organizationId: org, projectId, name: "Recapitalization fixture", version: 1, status: "draft",
          contentHash: sha, createdAt: stamp, updatedAt: stamp });
        state.artifacts.push({ id: artifact, organizationId: org, modelId: model, modelVersion: 1, kind: "version_snapshot", content,
          sha256: sha, mediaType: "application/json", createdBy: owner, createdAt: stamp });
        state.modelVersions.push({ id: randomUUID(), modelId: model, version: 1, contentHash: sha, artifactUri: `/v1/artifacts/${artifact}`, createdAt: stamp });
      });

      // Unknown version: refused before any admission exists.
      expect((await run("before-admission", request(approved.input))).status).toBe(404);
      const bundle = readFileSync(process.env.TEST_GFM27_BUNDLE ?? join(root, "ci/fixtures/gfm-admission-GF-M27.json"));
      const adoption = await app.request(`/v1/projects/${projectId}/model-evidence/admission-bundles`, {
        method: "POST", headers: { ...as(ownerToken), "X-Content-SHA256": hash(bundle) }, body: new Uint8Array(bundle),
      });
      expect({ status: adoption.status, body: await adoption.clone().json() }).toMatchObject({ status: 201, body: { version: { id: versionId } } });
      const admitted = await adoption.json();
      const definitions = validateRegistry(catalogue);
      const registry = createRegistryModelVersions(repo, { organizationId: org, subject: subjects[ownerToken] }, {
        resolveGrants: resolveProjectGrants, resolveDefinition: id => definitions.find(row => row.id === id), approveImplementation: () => false,
      });
      await registry.append(scope, { schemaVersion: "gefi.domain.v1", id: versionId, definitionId: producer.definitionId,
        version: producer.tag, engine: producer.engine, configuration: producer.configuration,
        environment: { id: "recap-reference-environment", sha256: admitted.version.environmentDigest, bytes: 0, mediaType: "application/json" },
        acceptedEvidenceIds: [admitted.resultId], capabilities: ["deterministic"] });

      // Missing approval policy: an admitted version without an activation does not run.
      const before = await counts();
      const blocked = await run("before-activation", request(approved.input));
      expect({ status: blocked.status, body: await blocked.json() }).toMatchObject({ status: 409, body: { error: "valuation_activation_unavailable" } });
      expect(await (await app.request(base, { headers: as(ownerToken) })).json()).toMatchObject({
        execution: { status: "blocked", reason: "valuation_activation_unavailable" } });
      // A viewer cannot approve.
      const viewerActivation = await app.request(`${base}/activations`, { method: "POST",
        headers: { ...as(viewerToken), "Idempotency-Key": "viewer-activation" }, body: JSON.stringify({ capability: "deterministic",
          experimentResultId: admitted.resultId, permittedUse: ["x"], limitations: [], reason: "x" }) });
      expect(viewerActivation.status).not.toBe(201);
      expect(await counts()).toEqual(before);

      const activation = await app.request(`${base}/activations`, {
        method: "POST", headers: { ...as(ownerToken), "Idempotency-Key": "recap-activation" },
        body: JSON.stringify({ capability: "deterministic", experimentResultId: admitted.resultId,
          permittedUse: ["Compare supplied debt and equity assumptions at one closing date"],
          limitations: ["No lender approval, legal covenant interpretation or live transfer"], reason: "Registered GF-M27 reference evidence" }),
      });
      expect({ status: activation.status, body: await activation.clone().json() }).toMatchObject({ status: 201 });
      const active = await activation.json();
      expect(await (await app.request(base, { headers: as(ownerToken) })).json()).toMatchObject({
        execution: { status: "available", activationId: active.activationId, configuration: producer.configuration } });

      // A viewer can read the version but cannot run it.
      const viewerRun = await run("viewer-run", request(approved.input), viewerToken);
      expect({ status: viewerRun.status, body: await viewerRun.json() }).toMatchObject({ status: 403 });
      expect((await run("wrong-project", request(approved.input), ownerToken, base.replace(`/${projectId}/`, `/${otherProject}/`))).status).toBe(404);
      expect(await counts()).toEqual(before);

      // Approved assumptions: one dated old-versus-new comparison, receipt-bearing.
      const response = await run("approved-assumptions", request(approved.input));
      expect({ status: response.status, body: await response.clone().json() }).toMatchObject({
        status: 201, body: { replayed: false, result: { wire: { status: "passed", reason: "valuation_output_recorded" }, processExitCode: 0 } } });
      const created = await response.json();
      const manifest = await verifyManifest(created.manifest);
      const attempt = Attempt.parse(created.attempt);
      const receipt = OutputReceipt.parse(created.receipt);
      expect(manifest.body).toMatchObject({ modelVersionId: versionId, modelDefinitionId: "model-recapitalization-model", scope,
        sourceRevision: producer.sourceRevision, engine: producer.engine,
        parameters: { activationId: active.activationId, configuration: producer.configuration, input: approved.input } });
      const bytes = await verifiedBytes(created.artifact.uri, receipt);
      const envelope = JSON.parse(bytes.toString("utf8"));
      expect(envelope).toEqual({ runId: attempt.runId, attemptId: attempt.id, manifestId: manifest.manifestId,
        modelVersionId: versionId, output: approved.observed });
      const output = envelope.output;
      expect({ closing: approved.input.closingDate, old: output.oldPrincipalMinor, new: output.newPrincipalMinor,
        residual: output.closingResidualMinor, schedule: output.debtSchedule.fundingStatus })
        .toEqual({ closing: approved.input.closingDate, old: "100", new: "200", residual: "0", schedule: "covered" });
      // The sources-and-uses bridge reconciles exactly in minor units.
      expect(BigInt(output.sourcesMinor) + BigInt(output.fundingGapMinor)).toBe(BigInt(output.payoffMinor)
        + BigInt(output.transactionFeesMinor) + BigInt(output.distributionMinor) + BigInt(output.retainedCashMinor) + BigInt(output.closingResidualMinor));

      // Missing covenant inputs are unavailable, not zero: nonpositive EBITDA leaves leverage and headroom null.
      const undefinedLeverage = await (await run("nonpositive-ebitda", request(frozen("nonpositive-ebitda").input))).json();
      expect(undefinedLeverage).toMatchObject({ result: { wire: { status: "passed" } } });
      const leverageBytes = await verifiedBytes(undefinedLeverage.artifact.uri, OutputReceipt.parse(undefinedLeverage.receipt));
      expect(JSON.parse(leverageBytes.toString("utf8")).output).toMatchObject({ netLeverage: null, suppliedCovenantHeadroom: null,
        netLeverageStatus: "undefined_nonpositive_ebitda" });
      // Insufficient refinancing is a blocked outcome with a diagnostic receipt, never a passed result.
      const gap = await (await run("insufficient-refinancing", request(frozen("insufficient-refinancing").input))).json();
      expect(gap).toMatchObject({ result: { wire: { status: "blocked", reason: "blocked_insufficient_refinancing" },
        artifacts: [{ role: "valuation_diagnostic" }], states: { computation: "blocked" } } });
      const gapBytes = await verifiedBytes(gap.artifact.uri, OutputReceipt.parse(gap.receipt));
      expect(JSON.parse(gapBytes.toString("utf8")).output).toEqual(frozen("insufficient-refinancing").observed);
      // Contradictory terms fail with the producer's controlled code and no artifact.
      expect(await (await run("duplicate-payoff", request(frozen("duplicate-payoff").input))).json()).toMatchObject({
        result: { wire: { status: "failed", reason: "DUPLICATE_PAYOFF" } }, receipt: null });
      expect(await (await run("proof-required", request(approved.input, true))).json()).toMatchObject({
        result: { wire: { status: "blocked", reason: "UNSUPPORTED_CAPABILITY" } }, receipt: null });
      expect((await run("approved-assumptions", request(approved.input, true))).status).toBe(409);

      // A viewer reads the run but the artifact still needs evidence access through the scoped route.
      expect((await app.request(created.artifact.uri, { headers: as(viewerToken) })).status).toBe(200);

      // Revoking the approval stops new runs; the retained receipt stays readable.
      const revoked = await app.request(`${base}/activations/${active.activationId}/revocations`, {
        method: "POST", headers: { ...as(ownerToken), "Idempotency-Key": "recap-revoke" }, body: JSON.stringify({ reason: "Fixture revocation" }) });
      expect(revoked.status).toBe(200);
      const afterRevoke = await counts();
      const refused = await run("after-revocation", request(approved.input));
      expect({ status: refused.status, body: await refused.json() }).toMatchObject({ status: 409, body: { error: "valuation_activation_unavailable" } });
      expect(await counts()).toEqual(afterRevoke);
      expect(await verifiedBytes(created.artifact.uri, receipt)).toEqual(bytes);
      // Restore an approval so the reader phase can replay the same request idempotently.
      const reactivated = await app.request(`${base}/activations`, {
        method: "POST", headers: { ...as(ownerToken), "Idempotency-Key": "recap-reactivation" },
        body: JSON.stringify({ capability: "deterministic", experimentResultId: admitted.resultId,
          permittedUse: ["Compare supplied debt and equity assumptions at one closing date"],
          limitations: ["No lender approval, legal covenant interpretation or live transfer"], reason: "Restored for readback" }),
      });
      expect(reactivated.status).toBe(201);

      writeFileSync(evidencePath + ".artifact.json", bytes);
      writeFileSync(evidencePath, JSON.stringify({ writerPid: process.pid, artifactUri: created.artifact.uri,
        evidenceBundleSha256: hash(bundle), manifest, attempt, receipt }, null, 2) + "\n");
    } finally {
      await Promise.all([repo.close(), sql.end()]);
    }
  };
  it.skipIf(reader)("runs approved GF-M27 assumptions only under a current activation and records scoped receipts", runFixture, 60_000);
  it.skipIf(!reader)("reopens the exact GF-M27 receipt in a fresh process after restart and enforces current grants", runFixture, 60_000);
}
