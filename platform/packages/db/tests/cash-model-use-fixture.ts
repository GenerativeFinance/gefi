// #2308: cash versions that the model-use register can stop. Synthetic people, models, data and producer; nothing is measured.
import { randomUUID } from "node:crypto";
import type postgres from "postgres";
import { createRequestQuota } from "../../../apps/api/src/request-quota.js";
import type { ApiSecurity } from "../../../apps/api/src/authorization.js";
import type { CashProducer } from "../../../apps/api/src/cash-producer.js";
import type { CashRunOptions } from "../../../apps/api/src/cash-runs.js";
import { createApp } from "../../../apps/api/src/index.js";
import { createProvisionedDatasetRepository, resolveCashPolicy, resolveProjectGrants } from "../../../apps/api/src/project-admission.js";
import { digest } from "../../schemas/src/domain/common.js";
import type { Repository } from "../src/index.js";
import { TEST_SOURCES, testSource } from "./fixtures/dataset-sources.js";
import { admitVersion, hash, LENDER, observation, personId, principal, PROJECT, reconciliationThresholds, scopeOf, useRequest, usesAs, type Person,
  type TestClock } from "./model-use-fixture.js";

export const OTHER = "second-project";
export const USE = "Plan synthetic cash";
export const ROUTES = ["/v1/financial/cash-runs", "/v1/ai/tools/project_cash"] as const;
export const cashInput = { currency: "USD", minorDigits: 2, startDate: "2026-01-01", horizonMonths: 1, openingCashMinor: "1000", thresholdMinor: "0",
  monthlyReceiptsMinor: "100", monthlyPaymentsMinor: "103", growthPpm: 0, collectionDelayDays: 0, events: [] };

/** A producer that counts its calls and, once per `pause`, waits until the test lets it go on. */
export function pausableProducer() {
  let waiting: { arrived: () => void; released: Promise<void> } | undefined;
  const engineDigest = hash("synthetic cash engine");
  const producer: CashProducer = {
    sourceRevision: "b".repeat(40), engineDigest, engineBytes: 21, environmentDigest: hash("synthetic cash environment"),
    runtimeProfile: { interpreter: "Python 3.0.0", executableSha256: hash("synthetic interpreter"), arch: "x64", platform: "linux", imageDigest: null },
    dependencies: { kind: "stdlib_only", modules: [{ name: "synthetic_cash", sha256: engineDigest }] },
    async produce(input, { scope, ...bindings }) {
      state.calls += 1;
      const gate = waiting;
      waiting = undefined;
      gate?.arrived();
      await gate?.released;
      const flow = { openingMinor: input.openingCashMinor, inflowsMinor: input.monthlyReceiptsMinor, outflowsMinor: input.monthlyPaymentsMinor,
        closingMinor: String(BigInt(input.openingCashMinor) + BigInt(input.monthlyReceiptsMinor) - BigInt(input.monthlyPaymentsMinor)) };
      const none = { status: "not_reached", date: null, pointIndex: null };
      return { exitCode: 0, artifact: { schemaVersion: "gefi.financial-result.v1", scope, ...bindings, input, result: {
        numericsVersion: "cashflow-1.0.0", method: "deterministic_calendar_cash", currency: input.currency, minorDigits: input.minorDigits,
        startDate: "2026-01-01", endExclusive: "2026-02-01", currentNetBurnMinor: "3",
        staticRunway: { status: "finite", numerator: "1000", denominator: "3", unit: "months" }, thresholdCrossing: none, zeroCashCrossing: none,
        points: [{ date: "2026-01-01", kind: "opening", openingMinor: input.openingCashMinor, inflowsMinor: "0", outflowsMinor: "0", closingMinor: input.openingCashMinor },
          { date: "2026-01-31", kind: "posting", ...flow }],
        periods: [{ startDate: "2026-01-01", endExclusive: "2026-02-01", ...flow }], pendingReceiptsMinor: "0", reconciliationResidualMinor: "0" } } };
    },
  };
  const state = { producer, calls: 0,
    /** Stops the next calculation. `reached` settles once it has started, `release` lets it finish. */
    pause() {
      let arrived!: () => void, release!: () => void;
      const reached = new Promise<void>(resolve => { arrived = resolve; });
      waiting = { arrived, released: new Promise<void>(resolve => { release = resolve; }) };
      return { reached, release };
    } };
  return state;
}

const security: ApiSecurity = {
  mode: "authenticated", identityEnvironment: "dev", audience: "cash-model-use",
  quota: createRequestQuota({ principal: { burst: 10_000, perMinute: 10_000 }, institution: { burst: 10_000, perMinute: 10_000 } }),
  verifyIdentity: async request => {
    const number = request.headers.get("authorization")?.replace("Bearer gho_", "");
    if (!number) return { active: false };
    const iat = Math.floor(Date.now() / 1000);
    return { active: true, credential_type: "user", claims: { iss: "https://github.com", sub: `github|${number}`, aud: "cash-model-use", iat, exp: iat + 60 } };
  },
};
export const headersOf = (person: Person, organizationId = LENDER) =>
  ({ authorization: `Bearer gho_${principal(organizationId, person).subject.replace("github|", "")}`, "content-type": "application/json" });
export const cashApp = (repository: Repository, producer: CashProducer, now: () => Date) => createApp(repository, LENDER, security, undefined, undefined,
  undefined, undefined, { producer, resolveGrants: resolveProjectGrants, resolvePolicy: resolveCashPolicy, now } satisfies CashRunOptions);

/** Give the admin what a cash run and a replay need, in the first project and in a second one with the same local ids. */
export async function provisionCash(admin: postgres.Sql) {
  const permissions = ["models:read", "models:write", "models:activate", "runs:read", "runs:write", "evidence:read", "evidence:write", "evidence:publish",
    "datasets:read", "datasets:write", "replay:read", "replay:run"];
  const id = personId(LENDER, "admin");
  await admin`insert into domain_projects(organization_id, id) values (${LENDER}, ${OTHER})`;
  await admin`update domain_project_grants set permissions = ${permissions} where organization_id = ${LENDER} and user_id = ${id}`;
  await admin`insert into domain_project_grants(organization_id, project_id, user_id, permissions) values (${LENDER}, ${OTHER}, ${id}, ${permissions})`;
  for (const project of [PROJECT, OTHER]) {
    await admin`insert into domain_dataset_provider_grants(organization_id, project_id, user_id, provider_id) values (${LENDER}, ${project}, ${id}, 'fixture')`;
  }
}

const datasetsOf = (repository: Repository) => createProvisionedDatasetRepository(repository, principal(LENDER, "admin"), undefined, TEST_SOURCES);
const policyOf = (datasetId: string, projectId: string, version: number) => ({ schemaVersion: "gefi.domain.v1", id: `${datasetId}-policy-${version}`,
  datasetId, scope: scopeOf(LENDER, projectId), providerId: "fixture", version, validFrom: "2000-01-01T00:00:00Z", expiresAt: "2099-01-01T00:00:00Z",
  retentionUntil: "2099-01-01T00:00:00Z", revoked: version > 1, permittedUses: ["derived_artifact"], permittedOutputs: ["derived_artifact"],
  existingArtifactAction: "quarantine" });
/** The provider withdraws the data behind one model. */
export const withdrawData = (repository: Repository, model: CashModel) =>
  datasetsOf(repository).policy(policyOf(model.datasetId, PROJECT, 2));

export type CashModel = Awaited<ReturnType<typeof admitCashModel>>;
/**
 * A workspace model with one scenario whose cash version `<modelId>-v1` is admitted and activated in each project, as the
 * register requires before a use can be registered. The evidence is a synthetic catalogue experiment bound to that version.
 */
export async function admitCashModel(repository: Repository, admin: postgres.Sql, producer: CashProducer, projects = [PROJECT]) {
  const modelId = randomUUID(), scenarioId = randomUUID(), artifactId = randomUUID(), createdAt = new Date();
  const content = JSON.stringify({ fixture: "cash-model-use", modelId }), sha256 = hash(content), datasetId = `data-${modelId}`;
  await repository.transaction(LENDER, async state => {
    state.models.push({ id: modelId, organizationId: LENDER, name: "Synthetic cash", version: 1, status: "draft", contentHash: sha256, createdAt, updatedAt: createdAt });
    state.scenarios.push({ id: scenarioId, modelId, name: "Base", description: null, createdAt });
    state.artifacts.push({ id: artifactId, organizationId: LENDER, modelId, modelVersion: 1, kind: "version_snapshot", content, sha256,
      mediaType: "application/json", createdBy: personId(LENDER, "admin"), createdAt });
    state.modelVersions.push({ id: randomUUID(), modelId, version: 1, contentHash: sha256, artifactUri: `/v1/artifacts/${artifactId}`, createdAt });
  });
  const versionId = `${modelId}-v1`, fields = [{ name: "provenance", type: "string", unit: "commitment" }];
  for (const projectId of projects) {
    const scope = scopeOf(LENDER, projectId), datasets = datasetsOf(repository), snapshotId = `${datasetId}-1`;
    await datasets.register({ schemaVersion: "gefi.domain.v1", id: datasetId, scope, providerId: "fixture", name: "Synthetic data", storageBoundary: "participant_local", fields });
    const policyDigest = await datasets.policy(policyOf(datasetId, projectId, 1));
    await datasets.snapshot({ schemaVersion: "gefi.domain.v1", id: snapshotId, datasetId, scope, providerId: "fixture", contentDigest: "b".repeat(64),
      schemaDigest: await digest("data-schema", fields), policyDigest, asOf: "2026-01-05T00:00:00Z",
      interval: { start: "2026-01-01T00:00:00Z", end: "2026-01-04T00:00:00Z" },
      records: [{ id: "commitment-1", eventTime: "2026-01-02T00:00:00Z", availableAt: "2026-01-03T00:00:00Z", vintageId: "v1" }],
      parentSnapshotId: null, correctionReason: null, quality: [{ checkId: "timestamps", status: "passed", limitation: "Synthetic metadata only" }] }, testSource());
    await admitVersion(repository, LENDER, versionId, [USE], "deterministic", { projectId, build: { environmentDigest: producer.environmentDigest,
      sourceRevision: producer.sourceRevision, sourceDigest: producer.engineDigest,
      engine: { id: "cashflow-1-0-0", sha256: producer.engineDigest, bytes: producer.engineBytes, mediaType: "application/x-python" },
      configuration: { id: artifactId, sha256, bytes: Buffer.byteLength(content), mediaType: "application/json" } } });
    await admin`insert into domain_cash_policies(organization_id, project_id, model_id, scenario_id, model_version, currency, minor_digits, snapshot_ids)
      values (${LENDER}, ${projectId}, ${modelId}, ${scenarioId}, 1, 'USD', 2, ${[snapshotId]})`;
  }
  return { modelId, scenarioId, versionId, datasetId };
}

export const requestOf = (model: Pick<CashModel, "modelId" | "scenarioId">, projectId = PROJECT, input: object = {}) =>
  ({ modelId: model.modelId, modelVersion: 1, scenarioId: model.scenarioId, projectId, proofRequired: false, input: { ...cashInput, ...input } });

/** The register's people, acting on uses of a deterministic version. */
export function registerOf(repository: Repository, clock: TestClock) {
  const scope = scopeOf(LENDER), as = (person: Person) => usesAs(repository, clock, LENDER, person);
  const steady = { labelCount: 0, metrics: { "relative-error": undefined, "coverage-gap": undefined, "population-shift": undefined, "override-rate": undefined,
    "interval-width": undefined, "realized-loss": undefined, residual: "0" } };
  const decision = async (useId: string, days: number) => {
    clock.advance(3);
    const { observationId } = await as("monitor").observe(scope, useId, randomUUID(), observation(clock, steady));
    return { observationId, evidenceExpiresAt: clock.at(days * 48), nextReviewAt: clock.at(days * 24), statement: "Synthetic decision" };
  };
  return {
    async registerUse(versionId: string) {
      const { thresholdSetId } = await as("developer").registerThresholds(scope, reconciliationThresholds);
      return (await as("developer").register(scope, randomUUID(), useRequest(LENDER, versionId, thresholdSetId, [USE],
        { capability: "deterministic", claim: "arithmetic" }))).useId;
    },
    /** Validates a use and returns the date by which it must be reviewed. */
    async validate(useId: string, days = 30) {
      const input = await decision(useId, days);
      await as("validator").validate(scope, useId, input);
      return new Date(input.nextReviewAt);
    },
    suspend: (useId: string) => as("risk").suspend(scope, useId, { reason: "Synthetic finding" }),
    async reinstate(useId: string) {
      await as("risk").remediate(scope, useId, { statement: "Synthetic correction", sourceBaselines: [] });
      await as("second").reinstate(scope, useId, await decision(useId, 30));
    },
  };
}
