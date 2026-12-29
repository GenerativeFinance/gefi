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
import { createEvidenceReviews } from "../../../apps/api/src/evidence-reviews.js";
import { createExperimentEvidenceRepository } from "../../../apps/api/src/experiment-evidence.js";
import { createApp } from "../../../apps/api/src/index.js";
import { reconcileValuationScenario, type ValuationScenarioPorts } from "../../../apps/api/src/model-results/valuation-scenario-reconciliation.js";
import { projectEvidenceServices } from "../../../apps/api/src/project-evidence-routes.js";
import { resolveProjectGrants } from "../../../apps/api/src/project-admission.js";
import { createRegistryModelVersions } from "../../../apps/api/src/registry-model-versions.js";
import { createRunManifestRepository } from "../../../apps/api/src/run-manifests.js";
import { valuationOptionsFromEnvironment } from "../../../apps/api/src/valuation-producer.js";
import catalogue from "../../schemas/src/domain/catalogue.v1.json" with { type: "json" };
import { Attempt, OutputReceipt, verifyManifest } from "../../schemas/src/domain/manifests.js";
import { validateRegistry } from "../../schemas/src/domain/models.js";
import { postgresRepository } from "../src/repository.js";
import { readReviews, writeReviews } from "./evidence-review-journey.js";

// GF-M31 (#144): the admitted startup financial model runs only through the
// authorized valuation-run entry point. Funding comparisons are separate,
// reproducible attempts on one operating scenario, and the output keeps its
// GF-M31 identity (never GF-M38 runway). Writer and reader phases run in
// separate processes around a PostgreSQL restart (scripts/test-startup-runs.sh).
const root = fileURLToPath(new URL("../../../", import.meta.url));
const org = "e1440000-0000-4000-8000-000000000001";
const owner = "e1440000-0000-4000-8000-000000000002";
const viewer = "e1440000-0000-4000-8000-000000000004";
const model = "e1440000-0000-4000-8000-000000000003";
const projectId = "startup-execution-fixture";
const otherProject = "startup-unrelated-fixture";
const scope = { tenantId: org, projectId };
const versionId = "startup-1_0_0";
const base = `/v1/projects/${projectId}/model-registry/${versionId}`;
const ownerToken = "Bearer gho_startupOwner", viewerToken = "Bearer gho_startupViewer";
const subjects: Record<string, string> = { [ownerToken]: "github|14401", [viewerToken]: "github|14402" };
const hash = (bytes: Buffer | string) => createHash("sha256").update(bytes).digest("hex");
const permissions = ["models:read", "models:write", "models:activate", "runs:read", "runs:write", "evidence:read", "evidence:write"];
const study = JSON.parse(readFileSync(join(root, "services/quant-engine/tests/reference_studies/startup-2026-12-04-observed.json"), "utf8"));
const frozen = (id: string) => study.cases.find((entry: { id: string }) => entry.id === id);
const approved = frozen("reference-cohorts-hire-equity");
const request = (input: unknown, proofRequired = false) => ({ modelId: model, modelVersion: 1, input, proofRequired });
const database = process.env.TEST_STARTUP_DATABASE_URL;
const reader = process.env.TEST_STARTUP_PHASE === "read";

const inputsPath = join(root, "services/quant-engine/tests/reference_studies/startup-2026-12-04-inputs.json");
const declarationPath = join(root, "services/quant-engine/declarations/startup-1.0.0.json");

function verifyPinnedContract() {
  const declaration = readFileSync(declarationPath);
  expect(hash(declaration)).toBe("639029ea95adcfdc901e502ac88d9d4c7833c2fe0b9b2a60abd6c49dfe728b1c");
  const inputs = readFileSync(inputsPath);
  const declared = JSON.parse(declaration.toString("utf8")).evidence;
  expect({ declared: declared.referenceStudyInputSha256, study: study.inputSha256 }).toEqual({ declared: hash(inputs), study: hash(inputs) });
  expect(approved.observed).toMatchObject({ model: "GF-M31", modelVersion: "startup-1.0.0", experimentStatus: "not_run",
    assurance: "unsupported_complete_workload", currency: "USD", minorDigits: 2, scenarioId: approved.input.scenarioId });
  expect(approved.input.funding).toEqual([{ id: "round", date: "2026-01-15", amountMinor: "500" }]);
}

if (!database) {
  it("pins the admitted GF-M31 startup version the valuation entry dispatches", verifyPinnedContract);
} else {
  const runFixture = async () => {
    const evidencePath = process.env.TEST_STARTUP_EVIDENCE;
    if (!evidencePath || !process.env.TEST_STARTUP_PYTHON) throw new Error("TEST_STARTUP_EVIDENCE and TEST_STARTUP_PYTHON are required");
    const sql = postgres(database);
    const repo = postgresRepository(database);
    try {
      const producers = await valuationOptionsFromEnvironment({ GEFI_VALUATION_PYTHON: process.env.TEST_STARTUP_PYTHON });
      const producer = producers?.get(versionId);
      if (!producer) throw new Error("startup producer missing");
      const bundles = await admissionBundleOptionsFromEnvironment({ GEFI_SOURCE_ROOT: root });
      const security: ApiSecurity = {
        mode: "authenticated", identityEnvironment: "dev", audience: "startup-test",
        verifyIdentity: async req => {
          const subject = subjects[req.headers.get("authorization") ?? ""];
          return subject ? { active: true, credential_type: "user", claims: { iss: "https://github.com", sub: subject, aud: "startup-test",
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
      // One attempt's chain: stored input (scenario and funding) -> reviewed engine and declaration -> receipt -> exact bytes.
      async function attemptChain(created: { manifest: unknown; attempt: unknown; receipt: unknown; artifact: { uri: string };
        result: { id: string } }, input: unknown) {
        const manifest = await verifyManifest(created.manifest as never);
        const attempt = Attempt.parse(created.attempt);
        const receipt = OutputReceipt.parse(created.receipt);
        expect(manifest.body).toMatchObject({ modelVersionId: versionId, modelDefinitionId: "model-startup-financial-model", scope,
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
        let warningsSeen = 0;
        for (const kept of prior.attempts) {
          const receipt = OutputReceipt.parse(kept.receipt);
          const downloaded = await verifiedBytes(kept.artifactUri, receipt);
          expect(downloaded.equals(readFileSync(`${evidencePath}.${kept.key}.json`))).toBe(true);
          // #82: the producer's warnings reach the API result envelope after restart, bound to this receipt.
          const warningsRes = await app.request(kept.artifactUri.replace(/\/artifact$/, "/warnings"), { headers: as(ownerToken) });
          expect(warningsRes.status).toBe(200);
          const produced = JSON.parse(downloaded.toString("utf8")).output.warnings;
          expect(Array.isArray(produced)).toBe(true);
          warningsSeen += produced.length;
          expect(await warningsRes.json()).toEqual({ receiptId: receipt.id, runId: receipt.runId, attemptId: receipt.attemptId,
            manifestId: receipt.manifestId, modelVersionId: receipt.modelVersionId, artifactSha256: receipt.artifact.sha256, warningsStatus: produced.length ? "reported" : "none_reported", warnings: produced });
          const replay = await run(kept.key, request(kept.input));
          expect(replay.status).toBe(200);
          expect(await replay.json()).toMatchObject({ replayed: true, receipt, attempt: { id: receipt.attemptId },
            manifest: { body: { engine: producer.engine, parameters: { input: kept.input, configuration: producer.configuration } } } });
        }
        console.info(`startup warnings view: ${prior.attempts.length} receipts, ${warningsSeen} producer warnings`);
        expect(new Set(prior.attempts.map((kept: { receipt: { id: string } }) => kept.receipt.id)).size).toBe(prior.attempts.length);
        expect(await counts()).toEqual(before);
        const first = prior.attempts[0];
        expect((await app.request(first.artifactUri.replace(`/${projectId}/`, `/${otherProject}/`), { headers: as(ownerToken) })).status).toBe(404);
        await sql`update domain_project_grants set permissions=ARRAY['runs:read'] where organization_id=${org} and project_id=${projectId} and user_id=${owner}`;
        try {
          expect((await app.request(first.artifactUri, { headers: as(ownerToken) })).status).toBe(403);
          expect((await app.request(first.artifactUri.replace(/\/artifact$/, "/warnings"), { headers: as(ownerToken) })).status).toBe(403);
          expect((await run("after-downgrade", request(approved.input))).status).toBe(404);
        } finally {
          await sql`update domain_project_grants set permissions=${permissions} where organization_id=${org} and project_id=${projectId} and user_id=${owner}`;
        }
        expect(await counts()).toEqual(before);

        // The shared server-side reader returns each retained result bound to its own funding input, the reviewed
        // engine and declaration, its receipt and the exact retained output.
        const principal = { subject: subjects[ownerToken], organizationId: org };
        const services = { ...projectEvidenceServices(repo), checkBindings: () => true };
        const runStore = createRunManifestRepository(repo, principal, services);
        const evidenceStore = createExperimentEvidenceRepository(repo, principal, services);
        const ports: ValuationScenarioPorts = { getResult: (s, id) => evidenceStore.get(s, id), getRun: (s, id) => runStore.run(s, id),
          retrieveArtifact: (s, id, role) => evidenceStore.retrieveArtifact(s, id, role) };
        type Kept = { key: string; input: Record<string, unknown>; receipt: OutputReceipt; manifestId: string; resultId: string };
        const keptBy = (key: string) => prior.attempts.find((kept: Kept) => kept.key === key) as Kept;
        const reconcile = (kept: Kept, historicalInput: Record<string, unknown>, modelVersionId = versionId) =>
          reconcileValuationScenario(ports, { scope, resultId: kept.resultId, modelVersionId, historicalInput });
        const retainedOutput = (kept: Kept) => JSON.parse(readFileSync(`${evidencePath}.${kept.key}.json`, "utf8")).output;
        for (const kept of prior.attempts as Kept[]) {
          const read = await reconcile(kept, kept.input);
          expect(read).toMatchObject({ resultId: kept.resultId, manifestId: kept.manifestId, attemptId: kept.receipt.attemptId,
            runId: kept.receipt.runId, modelVersionId: versionId, sourceRevision: producer.sourceRevision,
            engineSha256: producer.engine.sha256, declarationSha256: producer.configuration.sha256, status: "passed",
            input: { match: "exact", differences: [] },
            output: { availability: "available", receiptId: kept.receipt.id, artifactSha256: kept.receipt.artifact.sha256 } });
          expect(read.output.value).toEqual(retainedOutput(kept));
        }
        // Two distinct financing assumptions stay distinct: each result reports the other's funding as a difference.
        const [committedRound, withoutRound, conditionalRound] = ["committed-round", "without-round", "with-conditional-round"].map(keptBy);
        expect((await reconcile(committedRound, withoutRound.input)).input.differences).toEqual([
          { path: "$.funding[0]", kind: "absent_in_history", historical: undefined, recorded: approved.input.funding[0] }]);
        expect((await reconcile(conditionalRound, committedRound.input)).input.differences).toEqual([
          { path: "$.funding[1]", kind: "absent_in_history", historical: undefined, recorded: (conditionalRound.input.funding as unknown[])[1] }]);
        expect(retainedOutput(committedRound)).not.toEqual(retainedOutput(withoutRound));
        // A result is never read as another model version.
        await expect(reconcile(committedRound, committedRound.input, "runway-1_0_0")).rejects.toThrow("valuation_scenario_model_identity");

        // Reproducibility after the restart: each financing assumption re-runs as a new attempt with identical output.
        for (const kept of [committedRound, withoutRound, conditionalRound]) {
          const rerun = await run(`after-restart-${kept.key}`, request(kept.input));
          expect(rerun.status).toBe(201);
          const chain = await attemptChain(await rerun.json(), kept.input);
          expect(chain.attempt.id).not.toBe(kept.receipt.attemptId);
          expect(chain.receipt.id).not.toBe(kept.receipt.id);
          expect(chain.output).toEqual(retainedOutput(kept));
          expect((await reconcile({ ...kept, resultId: chain.resultId }, kept.input)).output.value).toEqual(retainedOutput(kept));
        }
        // A changed input under a retained key, or a changed engine or declaration binding, is refused with no new attempt.
        const settled = await counts();
        expect((await run(withoutRound.key, request(committedRound.input))).status).toBe(409);
        for (const changed of [{ ...producer, engine: { ...producer.engine, sha256: "0".repeat(64) } },
          { ...producer, configuration: { ...producer.configuration, sha256: "0".repeat(64) } }]) {
          const rebound = new Map(producers);
          rebound.set(versionId, changed);
          const reboundApp = createApp(repo, org, security, undefined, undefined, undefined, undefined, undefined, bundles, undefined, rebound);
          const refusedRun = await reboundApp.request(`${base}/runs`, { method: "POST",
            headers: { ...as(ownerToken), "Idempotency-Key": "changed-binding" }, body: JSON.stringify(request(approved.input)) });
          expect({ status: refusedRun.status, body: await refusedRun.json() })
            .toEqual({ status: 409, body: { error: "valuation_version_binding_mismatch" } });
        }
        expect(await counts()).toEqual(settled);
        writeFileSync(evidencePath + ".readback.json", JSON.stringify({ readerPid: process.pid, writerPid: prior.writerPid,
          receipts: prior.attempts.map((kept: { key: string; receipt: { id: string; artifact: unknown } }) => ({ key: kept.key, id: kept.receipt.id, artifact: kept.receipt.artifact })),
          bytesEqual: true, replayStatus: 200, wrongProjectReadStatus: 404, downgradedReadStatus: 403, downgradedRunStatus: 404,
          deniedCountsUnchanged: true }, null, 2) + "\n");
        return;
      }

      verifyPinnedContract();
      await migrate(drizzle(sql), { migrationsFolder: join(root, "packages/db/drizzle") });
      await sql`insert into organizations(id,name,slug) values (${org},'Startup execution','startup-execution')`;
      await sql`insert into users(id,email,display_name,identity_subject) values
        (${owner},'startup-owner@example.test','Owner',${subjects[ownerToken]}),
        (${viewer},'startup-viewer@example.test','Viewer',${subjects[viewerToken]})`;
      await sql`insert into memberships(organization_id,user_id,role) values (${org},${owner},'owner'), (${org},${viewer},'viewer')`;
      await sql`insert into domain_projects(organization_id,id) values (${org},${projectId}), (${org},${otherProject})`;
      await sql`insert into domain_project_grants(organization_id,project_id,user_id,permissions) values
        (${org},${projectId},${owner},${permissions}), (${org},${otherProject},${owner},${permissions}),
        (${org},${projectId},${viewer},${["models:read", "runs:read", "evidence:read"]})`;
      await repo.transaction(org, async state => {
        const content = '{"fixture":"startup"}';
        const sha = hash(content), artifact = randomUUID(), stamp = new Date();
        state.models.push({ id: model, organizationId: org, projectId, name: "Startup fixture", version: 1, status: "draft",
          contentHash: sha, createdAt: stamp, updatedAt: stamp });
        state.artifacts.push({ id: artifact, organizationId: org, modelId: model, modelVersion: 1, kind: "version_snapshot", content,
          sha256: sha, mediaType: "application/json", createdBy: owner, createdAt: stamp });
        state.modelVersions.push({ id: randomUUID(), modelId: model, version: 1, contentHash: sha, artifactUri: `/v1/artifacts/${artifact}`, createdAt: stamp });
      });

      expect((await run("before-admission", request(approved.input))).status).toBe(404);
      const bundle = readFileSync(process.env.TEST_GFM31_BUNDLE ?? join(root, "ci/fixtures/gfm-admission-GF-M31.json"));
      // The admitted evidence names the same input population and producer bytes this entry dispatches.
      const bundleText = bundle.toString("utf8");
      expect(bundleText).toContain(hash(readFileSync(inputsPath)));
      expect(JSON.parse(bundleText).producer).toMatchObject({ version: "startup-1.0.0", entry: "gefi_quant.startup.startup_model", engine: { id: producer.engine.id } });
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
        environment: { id: "startup-reference-environment", sha256: admitted.version.environmentDigest, bytes: 0, mediaType: "application/json" },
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
        permittedUse: ["Compare supplied startup operating and equity funding scenarios"],
        limitations: ["Equity-only policy; no forecast-error evidence, debt, or live fundraising"] };
      const activation = await app.request(`${base}/activations`, {
        method: "POST", headers: { ...as(ownerToken), "Idempotency-Key": "startup-activation" },
        body: JSON.stringify({ ...activationBody, reason: "Registered GF-M31 reference evidence" }),
      });
      expect({ status: activation.status, body: await activation.clone().json() }).toMatchObject({ status: 201 });
      const active = await activation.json();
      expect(await (await app.request(base, { headers: as(ownerToken) })).json()).toMatchObject({
        execution: { status: "available", activationId: active.activationId, configuration: producer.configuration } });

      const viewerRun = await run("viewer-run", request(approved.input), viewerToken);
      expect(viewerRun.status).toBe(403);
      expect((await run("wrong-project", request(approved.input), ownerToken, base.replace(`/${projectId}/`, `/${otherProject}/`))).status).toBe(404);
      expect(await counts()).toEqual(before);

      // Attempt 1: the admitted scenario with its committed equity round reproduces the frozen GF-M31 observation.
      const first = await run("committed-round", request(approved.input));
      expect({ status: first.status, body: await first.clone().json() }).toMatchObject({
        status: 201, body: { replayed: false, result: { wire: { status: "passed", reason: "valuation_output_recorded" }, processExitCode: 0 } } });
      const one = await attemptChain(await first.json(), approved.input);
      expect(one.manifest.body.parameters).toMatchObject({ activationId: active.activationId });
      expect(one.output).toEqual(approved.observed);
      expect(one.output).toMatchObject({ model: "GF-M31", modelVersion: "startup-1.0.0", scenarioId: approved.input.scenarioId });

      // Attempt 2: the same request under a new key is a new attempt with byte-identical output (reproducible); attempt 1 is retained.
      const retry = await run("committed-round-retry", request(approved.input));
      expect(retry.status).toBe(201);
      const two = await attemptChain(await retry.json(), approved.input);
      expect(two.attempt.id).not.toBe(one.attempt.id);
      expect(two.receipt.id).not.toBe(one.receipt.id);
      expect(two.output).toEqual(one.output);

      // Attempts 3 and 4: the same operating scenario without the round, and with an added conditional round.
      // Each funding assumption is its own recorded input; the comparison reconciles exactly in minor units.
      const unfunded = { ...approved.input, funding: [] };
      const conditional = { ...approved.input, funding: [...approved.input.funding, { id: "conditional", date: "2026-02-15", amountMinor: "300" }] };
      const third = await run("without-round", request(unfunded));
      const fourth = await run("with-conditional-round", request(conditional));
      expect([third.status, fourth.status]).toEqual([201, 201]);
      const three = await attemptChain(await third.json(), unfunded);
      const four = await attemptChain(await fourth.json(), conditional);
      const closingByDate = (output: { projection: { points: { date: string; closingMinor: string }[] } }) => {
        const rows = new Map<string, bigint>();
        for (const point of output.projection.points) rows.set(point.date, BigInt(point.closingMinor));
        return rows;
      };
      const committed = closingByDate(one.output), none = closingByDate(three.output), extra = closingByDate(four.output);
      const monthEnds = [...committed.keys()].filter(date => none.has(date) && extra.has(date) && date !== approved.input.startDate);
      expect(monthEnds.length).toBeGreaterThan(0);
      for (const date of monthEnds) {
        expect(committed.get(date)! - none.get(date)!).toBe(500n);
        expect(extra.get(date)! - committed.get(date)!).toBe(date >= "2026-02-15" ? 300n : 0n);
      }
      // Additional funding to the threshold is derived from each projection's own minimum, never assumed zero.
      for (const chain of [one, three, four]) {
        const minimum = [...closingByDate(chain.output).values()].reduce((low, value) => (value < low ? value : low));
        const needed = BigInt(approved.input.thresholdMinor) - minimum;
        expect(chain.output.additionalFundingToThresholdMinor).toBe(String(needed > 0n ? needed : 0n));
      }
      expect(new Set([one, three, four].map(chain => chain.manifest.body.parameters.requestDigest)).size).toBe(3);
      expect(await verifiedBytes(one.uri, one.receipt)).toEqual(one.bytes);
      expect((await run("committed-round", request(unfunded))).status).toBe(409);

      // Identity: a producer that answered with GF-M38 runway output for this version is rejected without a receipt.
      const crossed = new Map(producers);
      crossed.set(versionId, { ...producer, produce: async () => ({ exitCode: 0 as const,
        output: { ...one.output, model: "GF-M38", alertDeliveryStatus: "not_measured" } }) });
      const crossedApp = createApp(repo, org, security, undefined, undefined, undefined, undefined, undefined, bundles, undefined, crossed);
      const crossedRun = await crossedApp.request(`${base}/runs`, { method: "POST",
        headers: { ...as(ownerToken), "Idempotency-Key": "crossed-identity" }, body: JSON.stringify(request(approved.input)) });
      expect(await crossedRun.json()).toMatchObject({ result: { wire: { status: "failed",
        reason: "valuation_producer_or_artifact_validation_failed" } }, receipt: null });

      // Refusals: stale source data and an unsupported financing policy fail with the producer's code and no receipt;
      // proof-required is blocked.
      for (const id of ["stale-source-blocked", "debt-policy-unsupported"]) {
        const refusedCase = frozen(id);
        expect(await (await run(id, request(refusedCase.input))).json()).toMatchObject({
          result: { wire: { status: "failed", reason: refusedCase.observed.errorCode } }, receipt: null });
      }
      expect(await (await run("proof-required", request(approved.input, true))).json()).toMatchObject({
        result: { wire: { status: "blocked", reason: "UNSUPPORTED_CAPABILITY" } }, receipt: null });

      // #82: the same stale source under allow_with_warning computes, and the producer's warning reaches the
      // API result envelope through the receipt-bound warnings view; the committed run reports none.
      const staleAllowed = { ...frozen("stale-source-blocked").input, stalePolicy: "allow_with_warning" };
      const warned = await run("stale-source-allowed", request(staleAllowed));
      expect(warned.status).toBe(201);
      const warnedChain = await attemptChain(await warned.json(), staleAllowed);
      expect(warnedChain.output.warnings).toEqual(["stale_source_observation"]);
      const warningsOf = async (uri: string) => (await app.request(uri.replace(/\/artifact$/, "/warnings"), { headers: as(ownerToken) })).json();
      expect(await warningsOf(warnedChain.uri)).toEqual({ receiptId: warnedChain.receipt.id, runId: warnedChain.attempt.runId,
        attemptId: warnedChain.attempt.id, manifestId: warnedChain.manifest.manifestId, modelVersionId: versionId,
        artifactSha256: warnedChain.receipt.artifact.sha256,
        warningsStatus: "reported", warnings: ["stale_source_observation"] });
      expect(await warningsOf(one.uri)).toMatchObject({ receiptId: one.receipt.id, manifestId: one.manifest.manifestId, modelVersionId: versionId,
        warningsStatus: "none_reported", warnings: [] });
      // Access follows the artifact read exactly, for each caller.
      for (const token of [ownerToken, viewerToken, "Bearer gho_unknown"])
        expect((await app.request(warnedChain.uri.replace(/\/artifact$/, "/warnings"), { headers: as(token) })).status)
          .toBe((await app.request(warnedChain.uri, { headers: as(token) })).status);

      // Revocation stops new attempts without touching retained ones.
      const revoked = await app.request(`${base}/activations/${active.activationId}/revocations`, {
        method: "POST", headers: { ...as(ownerToken), "Idempotency-Key": "startup-revoke" }, body: JSON.stringify({ reason: "Fixture revocation" }) });
      expect(revoked.status).toBe(200);
      const afterRevoke = await counts();
      const refused = await run("after-revocation", request(approved.input));
      expect({ status: refused.status, body: await refused.json() }).toMatchObject({ status: 409, body: { error: "valuation_activation_unavailable" } });
      expect(await counts()).toEqual(afterRevoke);
      for (const chain of [one, two, three, four]) expect(await verifiedBytes(chain.uri, chain.receipt)).toEqual(chain.bytes);
      const reactivated = await app.request(`${base}/activations`, {
        method: "POST", headers: { ...as(ownerToken), "Idempotency-Key": "startup-reactivation" },
        body: JSON.stringify({ ...activationBody, reason: "Restored for readback" }),
      });
      expect(reactivated.status).toBe(201);

      const kept = [["committed-round", one, approved.input], ["committed-round-retry", two, approved.input], ["without-round", three, unfunded],
        ["with-conditional-round", four, conditional]] as const;
      for (const [key, chain] of kept) writeFileSync(`${evidencePath}.${key}.json`, chain.bytes);
      writeFileSync(evidencePath, JSON.stringify({ writerPid: process.pid, evidenceBundleSha256: hash(bundle),
        attempts: kept.map(([key, chain, input]) => ({ key, input, artifactUri: chain.uri, receipt: chain.receipt,
          manifestId: chain.manifest.manifestId, resultId: chain.resultId })),
      }, null, 2) + "\n");
    } finally {
      await Promise.all([repo.close(), sql.end()]);
    }
  };
  // #1264: the admitted GF-M31 result itself, reviewed with the protocol file it was registered under.
  const reviewFixture = async () => {
    const repo = postgresRepository(database);
    const sql = postgres(database);
    try {
      const [row] = await sql`select result->>'id' as id from domain_experiment_results where organization_id=${org} and project_id=${projectId} and result->>'experimentId'='GF-M31'`;
      const all = (await admissionBundleOptionsFromEnvironment({ GEFI_SOURCE_ROOT: root }))!;
      const fixture = { url: database, repo, org, project: projectId, subject: { kind: "gfm_experiment" as const, id: row!.id as string }, creator: owner };
      if (!reader) {
        // Without the registered protocol, or with another version of it, there is no evidence to review.
        const reviews = (readProtocol?: () => Promise<Uint8Array | undefined>) => createEvidenceReviews(repo, { organizationId: org, subject: subjects[viewerToken]! }, scope, readProtocol);
        await expect(reviews().read(fixture.subject)).rejects.toThrow("evidence_protocol_unavailable");
        await expect(reviews(async () => new TextEncoder().encode("{}")).read(fixture.subject)).rejects.toThrow("evidence_protocol_unavailable");
      }
      // After the restart the protocol kept with the review is enough: the checkout is not read.
      await (reader ? readReviews({ ...fixture, bundles: { ...all, readProtocol: undefined } }) : writeReviews({ ...fixture, bundles: all }));
    } finally {
      await Promise.all([repo.close(), sql.end()]);
    }
  };
  it.skipIf(reader)("runs admitted GF-M31 funding comparisons only under a current activation and keeps GF-M31 identity", runFixture, 60_000);
  it.skipIf(!reader)("reopens every retained GF-M31 attempt after restart and enforces current grants", runFixture, 60_000);
  it.skipIf(reader)("reviews the evidence of the admitted GF-M31 result (#1264)", reviewFixture, 60_000);
  it.skipIf(!reader)("reads the GF-M31 result's reviews after a restart (#1264)", reviewFixture, 60_000);
}
