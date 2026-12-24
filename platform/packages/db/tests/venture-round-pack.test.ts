import { execFile } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { admissionBundleOptionsFromEnvironment } from "../../../apps/api/src/admission-bundle-runtime.js";
import type { ApiSecurity } from "../../../apps/api/src/authorization.js";
import { createApp } from "../../../apps/api/src/index.js";
import { resolveProjectGrants } from "../../../apps/api/src/project-admission.js";
import { createRegistryModelVersions } from "../../../apps/api/src/registry-model-versions.js";
import { valuationOptionsFromEnvironment } from "../../../apps/api/src/valuation-producer.js";
import { evidenceBundleFile } from "../../../scripts/evidence-reproduce.mjs";
import catalogue from "../../schemas/src/domain/catalogue.v1.json" with { type: "json" };
import { canonical } from "../../schemas/src/domain/common.js";
import { validateRegistry } from "../../schemas/src/domain/models.js";
import { postgresRepository } from "../src/repository.js";
import frozen from "./fixtures/venture-round-pack.json" with { type: "json" };

// The venture round pack (#1279): GF-M31, GF-M32 and GF-M38 run on frozen synthetic inputs through the authenticated
// project API. Each run is then read back from PostgreSQL, stored as an evidence bundle file (#1262) and reproduced by
// `pnpm evidence:reproduce` (#1265) in a separate process. scripts/test-venture-round-pack.sh starts the database.
const root = fileURLToPath(new URL("../../../", import.meta.url));
const read = (path: string) => readFileSync(join(root, path));
const json = (path: string) => JSON.parse(read(path).toString("utf8"));
const hash = (bytes: Uint8Array | string) => createHash("sha256").update(bytes).digest("hex");
const PACK = [
  { experiment: "GF-M31", versionId: "startup-1_0_0", declaration: "startup-1.0.0" },
  { experiment: "GF-M32", versionId: "vc-valuation-1_0_0", declaration: "vc-valuation-1.0.0" },
  { experiment: "GF-M38", versionId: "runway-1_0_0", declaration: "runway-1.0.0" },
] as const;
type Member = (typeof PACK)[number];

const frozenInput = ({ experiment }: Member) => {
  const { input, case: id } = frozen[experiment];
  const file = json(input);
  return id === null ? file.input : file.cases.find((entry: { id: string }) => entry.id === id).input;
};
/** The model's row in the drift-checked evidence register (#1277). */
const registered = ({ experiment, declaration }: Member) => {
  const row = json("docs/financial/model-evidence-register.json").models.find((entry: { experimentId: string }) => entry.experimentId === experiment);
  return { admission: row.experiment.status, replay: row.experiment.replay,
    declarationSha256: row.declaredVersions.find((entry: { version: string }) => entry.version === declaration).sha256 };
};
function verifyFrozenPack() {
  for (const member of PACK) {
    expect(hash(canonical(frozenInput(member))), member.experiment).toBe(frozen[member.experiment].inputSha256);
    const { admission, declarationSha256 } = registered(member);
    expect({ admission, declarationSha256 }, member.experiment).toEqual({ admission: "passed",
      declarationSha256: hash(read(`services/quant-engine/declarations/${member.declaration}.json`)) });
  }
}

const org = "e1279000-0000-4000-8000-000000000001";
const owner = "e1279000-0000-4000-8000-000000000002";
const model = "e1279000-0000-4000-8000-000000000003";
const projectId = "venture-round-pack-fixture";
const scope = { tenantId: org, projectId };
const token = "Bearer gho_ventureRoundPackOwner", subject = "github|12791";
const headers = { Authorization: token, "Content-Type": "application/json" };
const permissions = ["models:read", "models:write", "models:activate", "runs:read", "runs:write", "evidence:read", "evidence:write"];
const database = process.env.TEST_VENTURE_ROUND_PACK_DATABASE_URL;

/** `pnpm evidence:reproduce`, as a second engineer runs it. It exits non-zero for anything but `identical`. */
const reproduce = (path: string, python: string) => new Promise<{ exitCode: number | string; result: Record<string, unknown> }>((done, reject) => {
  execFile("pnpm", ["-s", "evidence:reproduce", path, "--python", python], { cwd: root, timeout: 60_000 }, (error, stdout, stderr) => {
    try {
      done({ exitCode: error ? error.code ?? "killed" : 0, result: JSON.parse(stdout) });
    } catch {
      reject(new Error(`evidence:reproduce printed no result: ${stderr.slice(-2000)}`));
    }
  });
});

if (!database) {
  it("pins the venture round pack inputs and declarations", verifyFrozenPack);
} else {
  describe("venture round pack", () => {
    const python = process.env.TEST_VENTURE_ROUND_PACK_PYTHON!, bundles = process.env.TEST_VENTURE_ROUND_PACK_BUNDLES!;
    const sql = postgres(database), repo = postgresRepository(database);
    let app: ReturnType<typeof createApp>;
    let producers: NonNullable<Awaited<ReturnType<typeof valuationOptionsFromEnvironment>>>;
    const post = (path: string, key: string, body: unknown, as: Record<string, string> = headers) =>
      app.request(path, { method: "POST", headers: { ...as, "Idempotency-Key": key }, body: JSON.stringify(body) });

    beforeAll(async () => {
      if (!python || !bundles) throw new Error("TEST_VENTURE_ROUND_PACK_PYTHON and TEST_VENTURE_ROUND_PACK_BUNDLES are required");
      producers = (await valuationOptionsFromEnvironment({ GEFI_VALUATION_PYTHON: python }))!;
      const security: ApiSecurity = {
        mode: "authenticated", identityEnvironment: "dev", audience: "venture-round-pack-test",
        verifyIdentity: async req => req.headers.get("authorization") === token
          ? { active: true, credential_type: "user", claims: { iss: "https://github.com", sub: subject, aud: "venture-round-pack-test",
            iat: Math.floor(Date.now() / 1000) - 1, exp: Math.floor(Date.now() / 1000) + 60 } }
          : { active: false },
      };
      const admission = await admissionBundleOptionsFromEnvironment({ GEFI_SOURCE_ROOT: root });
      app = createApp(repo, org, security, undefined, undefined, undefined, undefined, undefined, admission, undefined, producers);
      // The API has no project-create route (#1276), so the project is seeded here.
      await migrate(drizzle(sql), { migrationsFolder: join(root, "packages/db/drizzle") });
      await sql`insert into organizations(id,name,slug) values (${org},'Venture round pack','venture-round-pack')`;
      await sql`insert into users(id,email,display_name,identity_subject) values (${owner},'venture-round-pack@example.test','Owner',${subject})`;
      await sql`insert into memberships(organization_id,user_id,role) values (${org},${owner},'owner')`;
      await sql`insert into domain_projects(organization_id,id) values (${org},${projectId})`;
      await sql`insert into domain_project_grants(organization_id,project_id,user_id,permissions) values (${org},${projectId},${owner},${permissions})`;
      await repo.transaction(org, async state => {
        const content = '{"fixture":"venture-round-pack"}', sha = hash(content), artifact = randomUUID(), stamp = new Date();
        state.models.push({ id: model, organizationId: org, projectId, name: "Venture round pack fixture", version: 1, status: "draft",
          contentHash: sha, createdAt: stamp, updatedAt: stamp });
        state.artifacts.push({ id: artifact, organizationId: org, modelId: model, modelVersion: 1, kind: "version_snapshot", content,
          sha256: sha, mediaType: "application/json", createdBy: owner, createdAt: stamp });
        state.modelVersions.push({ id: randomUUID(), modelId: model, version: 1, contentHash: sha, artifactUri: `/v1/artifacts/${artifact}`, createdAt: stamp });
      });
    }, 60_000);
    afterAll(async () => { await Promise.all([repo.close(), sql.end()]); });

    it("pins the frozen inputs and declarations", verifyFrozenPack);

    /** Adopts the admission bundle and activates the version, as the owner of a project does. */
    async function activate({ experiment, versionId }: Member) {
      const producer = producers.get(versionId)!;
      const admission = read(`ci/fixtures/gfm-admission-${experiment}.json`);
      const adoption = await app.request(`/v1/projects/${projectId}/model-evidence/admission-bundles`, {
        method: "POST", headers: { ...headers, "X-Content-SHA256": hash(admission) }, body: new Uint8Array(admission) });
      expect({ status: adoption.status, body: await adoption.clone().json() }).toMatchObject({ status: 201, body: { version: { id: versionId } } });
      const { resultId, version } = await adoption.json();
      const definitions = validateRegistry(catalogue);
      await createRegistryModelVersions(repo, { organizationId: org, subject }, {
        resolveGrants: resolveProjectGrants, resolveDefinition: id => definitions.find(row => row.id === id), approveImplementation: () => false,
      }).append(scope, { schemaVersion: "gefi.domain.v1", id: versionId, definitionId: producer.definitionId, version: producer.tag,
        engine: producer.engine, configuration: producer.configuration, acceptedEvidenceIds: [resultId], capabilities: ["deterministic"],
        environment: { id: "venture-round-pack-environment", sha256: version.environmentDigest, bytes: 0, mediaType: "application/json" } });
      const activation = await post(`/v1/projects/${projectId}/model-registry/${versionId}/activations`, `${experiment}-activation`, {
        capability: "deterministic", experimentResultId: resultId, permittedUse: ["Reproduce the venture round pack fixture"],
        limitations: ["Synthetic inputs; no forecast-error evidence"], reason: "Registered reference evidence" });
      expect({ status: activation.status, body: await activation.clone().json() }).toMatchObject({ status: 201 });
    }

    /** The run's records as PostgreSQL holds them, not as the run route returned them. */
    const storedRecords = (runId: string) => repo.transaction(org, async state => {
      const result = state.experimentResults.find(row => row.runId === runId)!;
      const receipt = state.runOutputs.find(row => row.runId === runId)!;
      return { result: result.result, receipt: receipt.receipt,
        manifest: state.runManifests.find(row => row.id === result.manifestId)!.manifest,
        plan: state.experimentPlans.find(row => row.id === result.planId)!.plan,
        attempt: state.runAttempts.find(row => row.id === result.attemptId)!.attempt };
    });

    async function runAndReproduce(member: Member) {
      const { experiment, versionId } = member;
      await activate(member);
      const input = frozenInput(member), request = { modelId: model, modelVersion: 1, input, proofRequired: false };
      const runs = `/v1/projects/${projectId}/model-registry/${versionId}/runs`;
      expect((await post(runs, `${experiment}-anonymous`, request, { "Content-Type": "application/json" })).status).toBe(401);
      const response = await post(runs, `${experiment}-run`, request);
      expect({ status: response.status, body: await response.clone().json() }).toMatchObject({ status: 201,
        body: { replayed: false, result: { wire: { status: "passed" }, processExitCode: 0 } } });
      const created = await response.json();
      const download = await app.request(created.artifact.uri, { headers });
      expect(download.status).toBe(200);
      const artifact = new Uint8Array(await download.arrayBuffer());
      // The artifact names its run, so its digest differs on every run. The committed digest is of the model's output.
      const outputSha256 = hash(canonical(JSON.parse(new TextDecoder().decode(artifact)).output));

      const records = await storedRecords(created.runId);
      const { declarationSha256, admission, replay } = registered(member);
      expect(records.manifest).toMatchObject({ manifestId: created.manifest.manifestId,
        body: { modelVersionId: versionId, parameters: { input, configuration: { sha256: declarationSha256 } } } });
      const path = join(bundles, `${experiment}.json`);
      const file = await evidenceBundleFile({ kind: "valuation_run", createdBy: owner, ...records, artifact, protocol: null,
        reproduction: { replayClass: "exact_replay", command: `pnpm evidence:reproduce ${experiment}.json` }, reviews: [], replays: [] });
      writeFileSync(path, JSON.stringify(file));
      const reproduced = await reproduce(path, python);
      // The script prints these records, so the lane's log keeps them.
      writeFileSync(join(bundles, `${experiment}.record.json`), JSON.stringify({ experiment, declarationSha256, admission, replay, outputSha256,
        bundleDigest: file.bundle.bundleDigest, artifactSha256: created.receipt.artifact.sha256,
        reproduced: reproduced.result.outcome, reproducedArtifactSha256: reproduced.result.observedOutput }) + "\n");
      expect(outputSha256, `${experiment} output digest`).toBe(frozen[experiment].outputSha256);
      expect(reproduced).toMatchObject({ exitCode: 0, result: { outcome: "identical", bundleDigest: file.bundle.bundleDigest,
        expectedOutput: created.receipt.artifact.sha256, observedOutput: hash(artifact) } });
    }
    // Literal titles: ci/run.py's POSTGRES_LIVE_CASES names them, and the registry checks that they exist here.
    const [startup, venture, runway] = PACK;
    it("GF-M31 runs through the project API and reproduces identically from its stored bundle", () => runAndReproduce(startup), 120_000);
    it("GF-M32 runs through the project API and reproduces identically from its stored bundle", () => runAndReproduce(venture), 120_000);
    it("GF-M38 runs through the project API and reproduces identically from its stored bundle", () => runAndReproduce(runway), 120_000);
  });
}
