import { execFile } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { admissionBundleOptionsFromEnvironment } from "../../../apps/api/src/admission-bundle-runtime.js";
import type { ApiSecurity } from "../../../apps/api/src/authorization.js";
import { createApp } from "../../../apps/api/src/index.js";
import { valuationOptionsFromEnvironment } from "../../../apps/api/src/valuation-producer.js";
import { evidenceBundleFile } from "../../../scripts/evidence-reproduce.mjs";
import { canonical } from "../../schemas/src/domain/common.js";
import { modelContract, MODEL_RUN_ERRORS, resultSeries } from "../../schemas/src/domain/model-contract.js";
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
const analyst = "e1279000-0000-4000-8000-000000000004";
const token = "Bearer gho_ventureRoundPackOwner", subject = "github|12791";
const headers = { Authorization: token, "Content-Type": "application/json" };
const analystHeaders = { ...headers, Authorization: "Bearer gho_ventureRoundPackAnalyst" };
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
    let app: ReturnType<typeof createApp>, unconfigured: ReturnType<typeof createApp>, projectId: string;
    let producers: NonNullable<Awaited<ReturnType<typeof valuationOptionsFromEnvironment>>>;
    const post = (path: string, key: string, body: unknown, as: Record<string, string> = headers) =>
      app.request(path, { method: "POST", headers: { ...as, "Idempotency-Key": key }, body: JSON.stringify(body) });

    beforeAll(async () => {
      if (!python || !bundles) throw new Error("TEST_VENTURE_ROUND_PACK_PYTHON and TEST_VENTURE_ROUND_PACK_BUNDLES are required");
      producers = (await valuationOptionsFromEnvironment({ GEFI_VALUATION_PYTHON: python }))!;
      const security: ApiSecurity = {
        mode: "authenticated", identityEnvironment: "dev", audience: "venture-round-pack-test",
        verifyIdentity: async req => [token, analystHeaders.Authorization].includes(req.headers.get("authorization")!)
          ? { active: true, credential_type: "user", claims: { iss: "https://github.com", sub: req.headers.get("authorization") === token ? subject : "github|12792", aud: "venture-round-pack-test",
            iat: Math.floor(Date.now() / 1000) - 1, exp: Math.floor(Date.now() / 1000) + 60 } }
          : { active: false },
      };
      const admission = await admissionBundleOptionsFromEnvironment({ GEFI_SOURCE_ROOT: root });
      app = createApp(repo, org, security, undefined, undefined, undefined, undefined, undefined, admission, undefined, producers);
      unconfigured = createApp(repo, org, security, undefined, undefined, undefined, undefined, undefined, admission);
      await migrate(drizzle(sql), { migrationsFolder: join(root, "packages/db/drizzle") });
      await sql`insert into organizations(id,name,slug) values (${org},'Venture round pack','venture-round-pack')`;
      await sql`insert into users(id,email,display_name,identity_subject) values (${owner},'venture-round-pack@example.test','Owner',${subject})`;
      await sql`insert into users(id,email,display_name,identity_subject) values (${analyst},'venture-round-pack-analyst@example.test','Analyst','github|12792')`;
      await sql`insert into memberships(organization_id,user_id,role) values (${org},${owner},'owner'),(${org},${analyst},'analyst')`;
      const project = await post("/v1/projects", "venture-round-pack", { name: "Venture round pack" });
      expect(project.status).toBe(201);
      ({ projectId } = await project.json());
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

    /** Adopts the admission bundle, adds the approved version and activates it, as the owner of a project does. */
    async function activate({ experiment, versionId }: Member) {
      const producer = producers.get(versionId)!;
      const admission = read(`ci/fixtures/gfm-admission-${experiment}.json`);
      const adoption = await app.request(`/v1/projects/${projectId}/model-evidence/admission-bundles`, {
        method: "POST", headers: { ...headers, "X-Content-SHA256": hash(admission) }, body: new Uint8Array(admission) });
      expect({ status: adoption.status, body: await adoption.clone().json() }).toMatchObject({ status: 201, body: { version: { id: versionId } } });
      const { resultId } = await adoption.json();
      const path = `/v1/projects/${projectId}/model-registry/${versionId}`, body = { experimentResultId: resultId };
      const added = await post(path, "", body);
      expect({ status: added.status, body: await added.clone().json() }).toMatchObject({ status: 201, body: { id: versionId, engine: producer.engine,
        configuration: producer.configuration, capabilities: ["deterministic"], acceptedEvidenceIds: [resultId] } });
      // The same request again changes nothing. Evidence that the project does not hold is refused.
      expect((await post(path, "", body)).status).toBe(200);
      expect((await post(path, "", { experimentResultId: "not-adopted" })).status).toBe(409);
      expect(await sql`select actor_id, payload from audit_events where kind='models.version.added' and subject_id=${`${projectId}:${versionId}`}`)
        .toEqual([{ actor_id: owner, payload: { projectId, definitionId: producer.definitionId, version: producer.tag, experimentResultId: resultId } }]);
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

    /** The version's contract is its published declaration, and it finds the chart rows of the stored result. */
    async function contractDescribes({ versionId, declaration }: Member, output: Record<string, unknown>) {
      const path = `/v1/projects/${projectId}/model-registry/${versionId}/contract`;
      const response = await app.request(path, { headers });
      expect(response.status).toBe(200);
      const body = await response.json();
      const published = modelContract(json(`services/quant-engine/declarations/${declaration}.json`), producers.get(versionId)!.dataRequirement);
      expect(body).toMatchObject({ id: versionId, version: declaration, evidenceStatus: "bound", execution: { status: "available" }, contract: published,
        run: { path: path.replace(/contract$/, "runs"), idempotencyKeyRequired: true, errors: MODEL_RUN_ERRORS } });
      const drawn = published.result.tables.filter(table => table.axis).flatMap(table => resultSeries(table, output));
      expect(drawn.flatMap(series => series.points).filter(point => point.exact !== null).length, declaration).toBeGreaterThan(0);
      const refused = async (target: string, as: Record<string, string> = headers, on = app) => {
        const answer = await on.request(target, { headers: as });
        return { status: answer.status, error: (await answer.json()).error };
      };
      expect((await app.request(path)).status).toBe(401);
      expect(await refused(path, headers, unconfigured)).toEqual({ status: 503, error: "valuation_runtime_unavailable" });
      expect(await refused(path.replace(versionId, "not-in-project"))).toEqual({ status: 404, error: "not_found" });
      expect(await refused(path.replace(projectId, "unknown-project"))).toEqual({ status: 404, error: "not_found" });
    }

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
      const output = JSON.parse(new TextDecoder().decode(artifact)).output;
      const outputSha256 = hash(canonical(output));
      await contractDescribes(member, output);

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
    it("lets owners and admins add only the versions this release has approved", async () => {
      const list = `/v1/projects/${projectId}/approved-model-versions`, add = `/v1/projects/${projectId}/model-registry`;
      const get = (path: string, as = headers, target = app) => target.request(path, { headers: as });
      const { items } = await (await get(list)).json();
      expect(items.map((item: { id: string }) => item.id)).toEqual([...producers.keys()]);
      expect(items.find((item: { id: string }) => item.id === "runway-1_0_0")).toEqual({ id: "runway-1_0_0", definitionId: "model-startup-runway-tracker",
        name: "Startup Runway Tracker", version: "runway-1.0.0", inProject: false });
      const body = { experimentResultId: "any-result" };
      const refused = async (response: Response) => ({ status: response.status, error: (await response.json()).error });
      // Any declared version that this release has not approved, so that approving one more does not break this test.
      const other = readdirSync(join(root, "services/quant-engine/declarations")).map(file => file.replace(/\.json$/, "").replaceAll(".", "_")).find(id => /-\d+_\d+_\d+$/.test(id) && !producers.has(id));
      expect(other).toBeDefined();
      expect(await refused(await post(`${add}/${other}`, "", body))).toEqual({ status: 409, error: "model_version_not_approved" });
      expect(await refused(await post(`${add}/runway-1_0_0`, "", body))).toEqual({ status: 409, error: "model_version_evidence_unavailable" });
      // The caller cannot state an engine, a configuration or a capability.
      expect(await refused(await post(`${add}/runway-1_0_0`, "", { ...body, engine: producers.get("runway-1_0_0")!.engine }))).toEqual({ status: 400, error: "validation_failed" });
      expect(await refused(await post("/v1/projects/unknown-project/model-registry/runway-1_0_0", "", body))).toEqual({ status: 404, error: "not_found" });
      expect(await refused(await get(list, headers, unconfigured))).toEqual({ status: 503, error: "valuation_runtime_unavailable" });
      // An analyst is refused with a full grant, and an owner without models:write as well.
      const grant = await app.request(`/v1/projects/${projectId}/grants/${analyst}`, { method: "PUT", headers, body: JSON.stringify({ permissions: ["models:read", "models:write"] }) });
      expect(grant.status).toBe(201);
      expect(await refused(await get(list, analystHeaders))).toEqual({ status: 403, error: "permission_denied" });
      expect(await refused(await post(`${add}/runway-1_0_0`, "", body, analystHeaders))).toEqual({ status: 403, error: "permission_denied" });
      await sql`update memberships set role='admin' where user_id=${analyst}`;
      await sql`update domain_project_grants set permissions='{models:read}' where user_id=${analyst}`;
      expect(await refused(await post(`${add}/runway-1_0_0`, "", body, analystHeaders))).toEqual({ status: 403, error: "permission_denied" });
      expect((await sql`select count(*)::int as n from domain_model_versions`)[0]!.n).toBe(0);
    });
    // Literal titles: ci/run.py's POSTGRES_LIVE_CASES names them, and the registry checks that they exist here.
    const [startup, venture, runway] = PACK;
    it("GF-M31 runs through the project API and reproduces identically from its stored bundle", () => runAndReproduce(startup), 120_000);
    it("GF-M32 runs through the project API and reproduces identically from its stored bundle", () => runAndReproduce(venture), 120_000);
    it("GF-M38 runs through the project API and reproduces identically from its stored bundle", () => runAndReproduce(runway), 120_000);
  });
}
