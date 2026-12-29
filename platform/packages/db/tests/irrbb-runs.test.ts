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
import { createExperimentEvidenceRepository } from "../../../apps/api/src/experiment-evidence.js";
import { createApp } from "../../../apps/api/src/index.js";
import { readIrrbbResult, type IrrbbReadPorts } from "../../../apps/api/src/model-results/irrbb-readback.js";
import { projectEvidenceServices } from "../../../apps/api/src/project-evidence-routes.js";
import { resolveProjectGrants } from "../../../apps/api/src/project-admission.js";
import { createRegistryModelVersions } from "../../../apps/api/src/registry-model-versions.js";
import { createRunManifestRepository } from "../../../apps/api/src/run-manifests.js";
import { valuationOptionsFromEnvironment } from "../../../apps/api/src/valuation-producer.js";
import catalogue from "../../schemas/src/domain/catalogue.v1.json" with { type: "json" };
import { Attempt, OutputReceipt, verifyManifest } from "../../schemas/src/domain/manifests.js";
import { validateRegistry } from "../../schemas/src/domain/models.js";
import { postgresRepository } from "../src/repository.js";

// GF-M82 (#194): the admitted curve bytes, the reviewed model revision and each
// attempt's output stay bound through the existing valuation-run entry point.
// The admitted bundle names the study's input digest; the study holds the exact
// curve; every authorized attempt records that input, the engine and
// declaration digests, and its own receipt. Writer and reader phases run in
// separate processes around a PostgreSQL restart (scripts/test-irrbb-runs.sh).
const root = fileURLToPath(new URL("../../../", import.meta.url));
const org = "e1940000-0000-4000-8000-000000000001";
const owner = "e1940000-0000-4000-8000-000000000002";
const viewer = "e1940000-0000-4000-8000-000000000004";
const model = "e1940000-0000-4000-8000-000000000003";
const projectId = "irrbb-execution-fixture";
const otherProject = "irrbb-unrelated-fixture";
const scope = { tenantId: org, projectId };
const versionId = "irrbb-1_0_0";
const base = `/v1/projects/${projectId}/model-registry/${versionId}`;
const ownerToken = "Bearer gho_irrbbOwner", viewerToken = "Bearer gho_irrbbViewer";
const subjects: Record<string, string> = { [ownerToken]: "github|19401", [viewerToken]: "github|19402" };
const hash = (bytes: Buffer | string) => createHash("sha256").update(bytes).digest("hex");
const permissions = ["models:read", "models:write", "models:activate", "runs:read", "runs:write", "evidence:read", "evidence:write"];
const study = JSON.parse(readFileSync(join(root, "services/quant-engine/tests/reference_studies/irrbb-2026-12-04-observed.json"), "utf8"));
const frozen = (id: string) => study.cases.find((entry: { id: string }) => entry.id === id);
const approved = frozen("reference-parallel-shocks");
const request = (input: unknown, proofRequired = false) => ({ modelId: model, modelVersion: 1, input, proofRequired });
const database = process.env.TEST_IRRBB_DATABASE_URL;
const reader = process.env.TEST_IRRBB_PHASE === "read";

const inputsPath = join(root, "services/quant-engine/tests/reference_studies/irrbb-2026-12-04-inputs.json");
const declarationPath = join(root, "services/quant-engine/declarations/irrbb-1.0.0.json");

function verifyPinnedContract() {
  const declaration = readFileSync(declarationPath);
  expect(hash(declaration)).toBe("8c30a2799fe67f545da0def004f3e98a81490818414ec18c5f86488e56aa2ce7");
  // The declared evidence, the frozen study and the input bytes name one population.
  const inputs = readFileSync(inputsPath);
  const declared = JSON.parse(declaration.toString("utf8")).evidence.primary.inputs;
  expect({ declared: declared.sha256, study: study.inputSha256 }).toEqual({ declared: hash(inputs), study: hash(inputs) });
  const admittedCase = JSON.parse(inputs.toString("utf8")).cases.find((entry: { id: string }) => entry.id === approved.id);
  expect(admittedCase.input).toEqual(approved.input);
  expect(approved.observed).toMatchObject({ model: "GF-M82", modelVersion: "irrbb-1.0.0", computationStatus: "computed",
    experimentStatus: "not_run", assurance: "unsupported_complete_workload", currency: "USD", minorDigits: 2 });
}

if (!database) {
  it("pins the admitted GF-M82 curve population the valuation entry dispatches", verifyPinnedContract);
} else {
  const runFixture = async () => {
    const evidencePath = process.env.TEST_IRRBB_EVIDENCE;
    if (!evidencePath || !process.env.TEST_IRRBB_PYTHON) throw new Error("TEST_IRRBB_EVIDENCE and TEST_IRRBB_PYTHON are required");
    const sql = postgres(database);
    const repo = postgresRepository(database);
    try {
      const producers = await valuationOptionsFromEnvironment({ GEFI_VALUATION_PYTHON: process.env.TEST_IRRBB_PYTHON });
      const producer = producers?.get(versionId);
      if (!producer) throw new Error("irrbb producer missing");
      const bundles = await admissionBundleOptionsFromEnvironment({ GEFI_SOURCE_ROOT: root });
      const security: ApiSecurity = {
        mode: "authenticated", identityEnvironment: "dev", audience: "irrbb-test",
        verifyIdentity: async req => {
          const subject = subjects[req.headers.get("authorization") ?? ""];
          return subject ? { active: true, credential_type: "user", claims: { iss: "https://github.com", sub: subject, aud: "irrbb-test",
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
      // One attempt's chain: stored input (curve) -> reviewed engine and declaration -> receipt -> exact bytes.
      async function attemptChain(created: { manifest: unknown; attempt: unknown; receipt: unknown; artifact: { uri: string };
        result: { id: string } }, input: unknown) {
        const manifest = await verifyManifest(created.manifest as never);
        const attempt = Attempt.parse(created.attempt);
        const receipt = OutputReceipt.parse(created.receipt);
        expect(manifest.body).toMatchObject({ modelVersionId: versionId, modelDefinitionId: "model-irrbb-alm-modeler", scope,
          sourceRevision: producer!.sourceRevision, engine: producer!.engine,
          parameters: { configuration: producer!.configuration, input } });
        expect({ attemptManifest: attempt.manifestId, receiptAttempt: receipt.attemptId })
          .toEqual({ attemptManifest: manifest.manifestId, receiptAttempt: attempt.id });
        const bytes = await verifiedBytes(created.artifact.uri, receipt);
        const envelope = JSON.parse(bytes.toString("utf8"));
        expect({ runId: envelope.runId, attemptId: envelope.attemptId, manifestId: envelope.manifestId, modelVersionId: envelope.modelVersionId })
          .toEqual({ runId: attempt.runId, attemptId: attempt.id, manifestId: manifest.manifestId, modelVersionId: versionId });
        return { manifest, attempt, receipt, bytes, output: envelope.output, uri: created.artifact.uri, resultId: created.result.id };
      }

      if (reader) {
        const prior = JSON.parse(readFileSync(evidencePath, "utf8"));
        expect(process.pid).not.toBe(prior.writerPid);
        const before = await counts();
        // Every retained attempt reopens with its own receipt and exact bytes; none was overwritten.
        for (const kept of prior.attempts) {
          const receipt = OutputReceipt.parse(kept.receipt);
          const downloaded = await verifiedBytes(kept.artifactUri, receipt);
          expect(downloaded.equals(readFileSync(`${evidencePath}.${kept.key}.json`))).toBe(true);
          const replay = await run(kept.key, request(kept.input));
          expect(replay.status).toBe(200);
          expect(await replay.json()).toMatchObject({ replayed: true, receipt, attempt: { id: receipt.attemptId },
            manifest: { body: { engine: producer.engine, parameters: { input: kept.input, configuration: producer.configuration } } } });
        }
        expect(new Set(prior.attempts.map((kept: { receipt: { id: string } }) => kept.receipt.id)).size).toBe(prior.attempts.length);
        expect(await counts()).toEqual(before);
        const first = prior.attempts[0];
        expect((await app.request(first.artifactUri.replace(`/${projectId}/`, `/${otherProject}/`), { headers: as(ownerToken) })).status).toBe(404);
        await sql`update domain_project_grants set permissions=ARRAY['runs:read'] where organization_id=${org} and project_id=${projectId} and user_id=${owner}`;
        try {
          expect((await app.request(first.artifactUri, { headers: as(ownerToken) })).status).toBe(403);
          expect((await run("after-downgrade", request(approved.input))).status).toBe(404);
        } finally {
          await sql`update domain_project_grants set permissions=${permissions} where organization_id=${org} and project_id=${projectId} and user_id=${owner}`;
        }
        expect(await counts()).toEqual(before);

        // The GF-M82 result reader on the restarted authorized stores: each retained attempt reads back bound to its
        // own curve and receipt, with EVE, NII and the repricing gap reconciled and returned separately.
        const services = { ...projectEvidenceServices(repo), checkBindings: () => true };
        const principal = { subject: subjects[ownerToken], organizationId: org };
        const runStore = createRunManifestRepository(repo, principal, services);
        const evidenceStore = createExperimentEvidenceRepository(repo, principal, services);
        const ports: IrrbbReadPorts = { getResult: (s, id) => evidenceStore.get(s, id), getRun: (s, id) => runStore.run(s, id),
          retrieveArtifact: (s, id, role) => evidenceStore.retrieveArtifact(s, id, role) };
        type Kept = { key: string; input: { baseCurvePpm: number[]; shocks: { id: string }[] }; receipt: OutputReceipt; manifestId: string; resultId: string };
        const readBack = (kept: Kept) => readIrrbbResult(ports, { scope, resultId: kept.resultId, modelVersionId: versionId });
        const reads = new Map<string, Awaited<ReturnType<typeof readBack>>>();
        for (const kept of prior.attempts as Kept[]) {
          const read = await readBack(kept);
          const retained = JSON.parse(readFileSync(`${evidencePath}.${kept.key}.json`, "utf8")).output;
          expect(read).toMatchObject({ resultId: kept.resultId, manifestId: kept.manifestId, receiptId: kept.receipt.id,
            attemptId: kept.receipt.attemptId, artifactSha256: kept.receipt.artifact.sha256, engineSha256: producer.engine.sha256,
            declarationSha256: producer.configuration.sha256, baseCurvePpm: kept.input.baseCurvePpm });
          expect(read.output).toEqual(retained);
          // After restart, a replay of the same key and the reader's report name one result, and the scenario IDs agree
          // across the stored input, the retained bytes and both report sections.
          const replayed = await (await run(kept.key, request(kept.input))).json();
          expect({ result: replayed.result.id, manifest: replayed.manifest.manifestId, attempt: replayed.attempt.id, receipt: replayed.receipt.id })
            .toEqual({ result: read.resultId, manifest: read.manifestId, attempt: read.attemptId, receipt: read.receiptId });
          const scenarios = ["base", ...kept.input.shocks.map(shock => shock.id)];
          expect(retained.results.map((row: { shockId: string }) => row.shockId)).toEqual(scenarios);
          expect(read.eve.byShock.map(s => s.shockId)).toEqual(scenarios);
          expect(read.nii.byShock.map(s => s.shockId)).toEqual(scenarios);
          expect(read.behaviouralSensitivity.map(s => s.shockId)).toEqual(scenarios);
          reads.set(kept.key, read);
        }
        // The admitted curve reproduces the frozen observation per measure; a retry agrees; another curve is its own result.
        const admittedRead = reads.get("admitted-curve")!;
        expect(admittedRead.eve.byShock.map(s => s.eveMinor)).toEqual(approved.observed.results.map((r: { eveMinor: string }) => r.eveMinor));
        expect(admittedRead.nii.byShock.map(s => s.niiMinor)).toEqual(approved.observed.results.map((r: { niiMinor: string }) => r.niiMinor));
        expect(admittedRead.repricingGap).toEqual(approved.observed.repricingGap);
        expect(reads.get("admitted-curve-retry")!.eve).toEqual(admittedRead.eve);
        expect(reads.get("steeper-curve")!.eve.byShock[0]!.shockedCurvePpm).not.toEqual(admittedRead.eve.byShock[0]!.shockedCurvePpm);
        // Current rights apply to the reader too: without evidence:read the next read is refused.
        await sql`update domain_project_grants set permissions=ARRAY['runs:read'] where organization_id=${org} and project_id=${projectId} and user_id=${owner}`;
        try {
          await expect(readBack(prior.attempts[0])).rejects.toThrow("not_found");
        } finally {
          await sql`update domain_project_grants set permissions=${permissions} where organization_id=${org} and project_id=${projectId} and user_id=${owner}`;
        }
        expect(await counts()).toEqual(before);
        writeFileSync(evidencePath + ".readback.json", JSON.stringify({ readerPid: process.pid, writerPid: prior.writerPid,
          receipts: prior.attempts.map((kept: { key: string; receipt: { id: string; artifact: unknown } }) => ({ key: kept.key, id: kept.receipt.id, artifact: kept.receipt.artifact })),
          bytesEqual: true, replayStatus: 200, wrongProjectReadStatus: 404, downgradedReadStatus: 403, downgradedRunStatus: 404,
          deniedCountsUnchanged: true }, null, 2) + "\n");
        return;
      }

      verifyPinnedContract();
      await migrate(drizzle(sql), { migrationsFolder: join(root, "packages/db/drizzle") });
      await sql`insert into organizations(id,name,slug) values (${org},'IRRBB execution','irrbb-execution')`;
      await sql`insert into users(id,email,display_name,identity_subject) values
        (${owner},'irrbb-owner@example.test','Owner',${subjects[ownerToken]}),
        (${viewer},'irrbb-viewer@example.test','Viewer',${subjects[viewerToken]})`;
      await sql`insert into memberships(organization_id,user_id,role) values (${org},${owner},'owner'), (${org},${viewer},'viewer')`;
      await sql`insert into domain_projects(organization_id,id) values (${org},${projectId}), (${org},${otherProject})`;
      await sql`insert into domain_project_grants(organization_id,project_id,user_id,permissions) values
        (${org},${projectId},${owner},${permissions}), (${org},${otherProject},${owner},${permissions}),
        (${org},${projectId},${viewer},${["models:read", "runs:read", "evidence:read"]})`;
      await repo.transaction(org, async state => {
        const content = '{"fixture":"irrbb"}';
        const sha = hash(content), artifact = randomUUID(), stamp = new Date();
        state.models.push({ id: model, organizationId: org, projectId, name: "IRRBB fixture", version: 1, status: "draft",
          contentHash: sha, createdAt: stamp, updatedAt: stamp });
        state.artifacts.push({ id: artifact, organizationId: org, modelId: model, modelVersion: 1, kind: "version_snapshot", content,
          sha256: sha, mediaType: "application/json", createdBy: owner, createdAt: stamp });
        state.modelVersions.push({ id: randomUUID(), modelId: model, version: 1, contentHash: sha, artifactUri: `/v1/artifacts/${artifact}`, createdAt: stamp });
      });

      expect((await run("before-admission", request(approved.input))).status).toBe(404);
      const bundle = readFileSync(process.env.TEST_GFM82_BUNDLE ?? join(root, "ci/fixtures/gfm-admission-GF-M82.json"));
      // The admitted evidence names the same input population and producer bytes this entry dispatches.
      const bundleText = bundle.toString("utf8");
      expect(bundleText).toContain(`"populationInputSha256": "${hash(readFileSync(inputsPath))}"`);
      expect(JSON.parse(bundleText).producer).toMatchObject({ version: "irrbb-1.0.0", entry: "gefi_quant.irrbb.irrbb", engine: { id: producer.engine.id } });
      expect(bundleText).toContain(producer.engine.sha256);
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
        environment: { id: "irrbb-reference-environment", sha256: admitted.version.environmentDigest, bytes: 0, mediaType: "application/json" },
        acceptedEvidenceIds: [admitted.resultId], capabilities: ["deterministic"] });

      const before = await counts();
      const blocked = await run("before-activation", request(approved.input));
      expect({ status: blocked.status, body: await blocked.json() }).toMatchObject({ status: 409, body: { error: "valuation_activation_unavailable" } });
      const viewerActivation = await app.request(`${base}/activations`, { method: "POST",
        headers: { ...as(viewerToken), "Idempotency-Key": "viewer-activation" }, body: JSON.stringify({ capability: "deterministic",
          experimentResultId: admitted.resultId, permittedUse: ["x"], limitations: [], reason: "x" }) });
      expect(viewerActivation.status).not.toBe(201);
      expect(await counts()).toEqual(before);
      const activationBody = { capability: "deterministic", experimentResultId: admitted.resultId,
        permittedUse: ["Research EVE and NII sensitivity of supplied synthetic books to supplied curves"],
        limitations: ["Supplied behavioural assumptions; no supervisory outlier test or approved ALM policy"] };
      const activation = await app.request(`${base}/activations`, {
        method: "POST", headers: { ...as(ownerToken), "Idempotency-Key": "irrbb-activation" },
        body: JSON.stringify({ ...activationBody, reason: "Registered GF-M82 reference evidence" }),
      });
      expect({ status: activation.status, body: await activation.clone().json() }).toMatchObject({ status: 201 });
      const active = await activation.json();
      expect(await (await app.request(base, { headers: as(ownerToken) })).json()).toMatchObject({
        execution: { status: "available", activationId: active.activationId, configuration: producer.configuration } });

      const viewerRun = await run("viewer-run", request(approved.input), viewerToken);
      expect(viewerRun.status).toBe(403);
      expect((await run("wrong-project", request(approved.input), ownerToken, base.replace(`/${projectId}/`, `/${otherProject}/`))).status).toBe(404);
      expect(await counts()).toEqual(before);

      // Attempt 1: the admitted curve. The stored input is the admitted case and the output is the frozen observation.
      const first = await run("admitted-curve", request(approved.input));
      expect({ status: first.status, body: await first.clone().json() }).toMatchObject({
        status: 201, body: { replayed: false, result: { wire: { status: "passed", reason: "valuation_output_recorded" }, processExitCode: 0 } } });
      const one = await attemptChain(await first.json(), approved.input);
      expect(one.manifest.body.parameters).toMatchObject({ activationId: active.activationId });
      expect(one.output).toEqual(approved.observed);
      const up200 = one.output.results.find((row: { shockId: string }) => row.shockId === "up200");
      expect(up200.shockedCurvePpm).toEqual(approved.input.baseCurvePpm.map((ppm: number) => ppm + 20_000));

      // Attempt 2: a retry of the same curve under a new key is a separate attempt; the first is retained unchanged.
      const retry = await run("admitted-curve-retry", request(approved.input));
      expect(retry.status).toBe(201);
      const two = await attemptChain(await retry.json(), approved.input);
      expect(two.attempt.id).not.toBe(one.attempt.id);
      expect(two.receipt.id).not.toBe(one.receipt.id);
      expect(two.output).toEqual(one.output);

      // Attempt 3: a different curve is recorded as its own input and output; nothing from the admitted curve is reused.
      const steeper = { ...approved.input, baseCurvePpm: [40000, 50000, 60000] };
      const third = await run("steeper-curve", request(steeper));
      expect(third.status).toBe(201);
      const three = await attemptChain(await third.json(), steeper);
      expect(three.manifest.body.parameters.requestDigest).not.toBe(one.manifest.body.parameters.requestDigest);
      expect(three.output.results.find((row: { shockId: string }) => row.shockId === "up200").shockedCurvePpm).toEqual([60000, 70000, 80000]);
      expect(three.output.results[0].eveMinor).not.toBe(one.output.results[0].eveMinor);
      expect(await verifiedBytes(one.uri, one.receipt)).toEqual(one.bytes);

      // The same key cannot be reused for a different curve.
      expect((await run("admitted-curve", request(steeper))).status).toBe(409);

      // Refusals: an unknown balance-sheet treatment fails with the producer's code and no receipt; proof-required is blocked.
      const unknown = frozen("unknown-balance-sheet-treatment");
      expect(await (await run("unknown-treatment", request(unknown.input))).json()).toMatchObject({
        result: { wire: { status: "failed", reason: unknown.observed.errorCode } }, receipt: null });
      expect(await (await run("proof-required", request(approved.input, true))).json()).toMatchObject({
        result: { wire: { status: "blocked", reason: "UNSUPPORTED_CAPABILITY" } }, receipt: null });

      // Revocation stops new attempts without touching retained ones.
      const revoked = await app.request(`${base}/activations/${active.activationId}/revocations`, {
        method: "POST", headers: { ...as(ownerToken), "Idempotency-Key": "irrbb-revoke" }, body: JSON.stringify({ reason: "Fixture revocation" }) });
      expect(revoked.status).toBe(200);
      const afterRevoke = await counts();
      const refused = await run("after-revocation", request(approved.input));
      expect({ status: refused.status, body: await refused.json() }).toMatchObject({ status: 409, body: { error: "valuation_activation_unavailable" } });
      expect(await counts()).toEqual(afterRevoke);
      for (const chain of [one, two, three]) expect(await verifiedBytes(chain.uri, chain.receipt)).toEqual(chain.bytes);
      const reactivated = await app.request(`${base}/activations`, {
        method: "POST", headers: { ...as(ownerToken), "Idempotency-Key": "irrbb-reactivation" },
        body: JSON.stringify({ ...activationBody, reason: "Restored for readback" }),
      });
      expect(reactivated.status).toBe(201);

      const kept = [["admitted-curve", one, approved.input], ["admitted-curve-retry", two, approved.input], ["steeper-curve", three, steeper]] as const;
      for (const [key, chain] of kept) writeFileSync(`${evidencePath}.${key}.json`, chain.bytes);
      writeFileSync(evidencePath, JSON.stringify({ writerPid: process.pid, evidenceBundleSha256: hash(bundle),
        attempts: kept.map(([key, chain, input]) => ({ key, input, artifactUri: chain.uri, receipt: chain.receipt,
          manifestId: chain.manifest.manifestId, resultId: chain.resultId })),
      }, null, 2) + "\n");
    } finally {
      await Promise.all([repo.close(), sql.end()]);
    }
  };
  it.skipIf(reader)("binds admitted GF-M82 curve bytes, the reviewed revision and every attempt's receipt", runFixture, 60_000);
  it.skipIf(!reader)("reopens every retained GF-M82 attempt after restart and enforces current grants", runFixture, 60_000);
}
