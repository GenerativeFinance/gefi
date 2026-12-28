// Synthetic model-use fixture (#1543): two institutions, one build. Every person, version, metric and receipt is made up.
import { createHash } from "node:crypto";
import type postgres from "postgres";
import { createExperimentEvidenceRepository } from "../../../apps/api/src/experiment-evidence.js";
import { createModelActivations } from "../../../apps/api/src/model-activations.js";
import { createModelUses, type UseRequest } from "../../../apps/api/src/model-use.js";
import { resolveProjectGrants } from "../../../apps/api/src/project-admission.js";
import { createRegistryModelVersions } from "../../../apps/api/src/registry-model-versions.js";
import { createRunManifestRepository } from "../../../apps/api/src/run-manifests.js";
import catalogue from "../../schemas/src/domain/catalogue.v1.json" with { type: "json" };
import { canonical, digest } from "../../schemas/src/domain/common.js";
import { buildManifest } from "../../schemas/src/domain/manifests.js";
import { validateRegistry } from "../../schemas/src/domain/models.js";
import type { z } from "zod";
import type { Repository } from "../src/index.js";

const definitions = validateRegistry(catalogue);
const definition = definitions[0]!;
const resolveDefinition = (id: string) => definitions.find(row => row.id === id);
export const definitionOf = resolveDefinition;
export const hash = (value: string) => createHash("sha256").update(value).digest("hex");
export const HOUR = 3_600_000;

export const PROJECT = "model-use-project";
export const LENDER = "15430000-0000-4000-8000-00000000000a", INSURER = "15430000-0000-4000-8000-00000000000b";
export const PEOPLE = ["admin", "developer", "owner", "validator", "risk", "monitor", "second", "viewer"] as const;
export type Person = typeof PEOPLE[number];
export const personId = (organizationId: string, person: Person) =>
  `15430000-0000-4000-8000-0000000${organizationId.at(-1)}00${(PEOPLE.indexOf(person) + 1).toString(16).padStart(2, "0")}`;
const subject = (organizationId: string, person: Person) => `github|1543${organizationId === LENDER ? 1 : 2}${PEOPLE.indexOf(person) + 1}`;
const PERMISSIONS: Record<Person, string[]> = {
  admin: ["models:read", "models:write", "models:activate", "runs:read", "runs:write", "evidence:read", "evidence:write", "evidence:publish"],
  developer: ["models:read", "models:write", "evidence:read", "results:review"], owner: ["models:read", "evidence:read", "results:review"],
  validator: ["models:read", "evidence:read", "results:review"], second: ["models:read", "evidence:read", "results:review"],
  risk: ["models:read", "models:write", "evidence:read", "results:review"], monitor: ["models:read", "evidence:read", "evidence:write", "results:review"],
  viewer: ["models:read"],
};

export async function provision(admin: postgres.Sql) {
  for (const [organizationId, name] of [[LENDER, "synthetic-lender"], [INSURER, "synthetic-insurer"]] as const) {
    await admin`insert into organizations(id, name, slug) values (${organizationId}, ${name}, ${name})`;
    await admin`insert into domain_projects(organization_id, id) values (${organizationId}, ${PROJECT})`;
    for (const person of PEOPLE) {
      const id = personId(organizationId, person);
      await admin`insert into users(id, email, display_name, identity_subject) values (${id}, ${`${person}@${name}.example.test`}, ${person}, ${subject(organizationId, person)})`;
      await admin`insert into memberships(organization_id, user_id, role) values (${organizationId}, ${id}, ${person === "admin" ? "admin" : "analyst"})`;
      await admin`insert into domain_project_grants(organization_id, project_id, user_id, permissions) values (${organizationId}, ${PROJECT}, ${id}, ${PERMISSIONS[person]})`;
    }
  }
}

export const principal = (organizationId: string, person: Person) => ({ organizationId, subject: subject(organizationId, person) });
export const scopeOf = (organizationId: string, projectId = PROJECT) => ({ tenantId: organizationId, projectId });

/** The test's clock runs ahead of the database's by what the test has advanced, so nothing waits. */
export function testClock(aheadMs = 0) {
  let last = 0;
  const clock = {
    aheadMs,
    advance(hours: number) { clock.aheadMs += hours * HOUR; },
    now() { last = Math.max(last + 1, Date.now() + clock.aheadMs); return new Date(last); },
    at(hours: number) { return new Date(Date.now() + clock.aheadMs + hours * HOUR).toISOString(); },
  };
  return clock;
}
export type TestClock = ReturnType<typeof testClock>;

export const usesAs = (repository: Repository, clock: TestClock, organizationId: string, person: Person) =>
  createModelUses(repository, principal(organizationId, person), { resolveGrants: resolveProjectGrants, resolveDefinition, now: clock.now });
export const activationsAs = (repository: Repository, organizationId: string) =>
  createModelActivations(repository, principal(organizationId, "admin"), { resolveGrants: resolveProjectGrants, resolveDefinition });

type Identity = { id: string; sha256: string; bytes: number; mediaType: string };
export type Build = { environmentDigest: string; sourceRevision: string; sourceDigest: string; engine: Identity; configuration: Identity };
const syntheticBuild: Build = {
  environmentDigest: hash("synthetic environment"), sourceRevision: "a".repeat(40), sourceDigest: hash("synthetic source"),
  engine: { id: "synthetic-engine", sha256: hash("synthetic build"), bytes: 15, mediaType: "application/x-python" },
  configuration: { id: "synthetic-configuration", sha256: hash("synthetic configuration"), bytes: 0, mediaType: "application/json" },
};

/** One admitted and activated version. The build (engine, environment, source) is the same for every caller. */
export async function admitVersion(repository: Repository, organizationId: string, versionId: string, permittedUse: string[],
  capability: "prediction" | "deterministic" = "prediction", { projectId, build }: { projectId?: string; build?: Build } = {}) {
  const scope = scopeOf(organizationId, projectId), who = principal(organizationId, "admin"), stamp = new Date().toISOString();
  const { environmentDigest, sourceRevision, sourceDigest, engine, configuration } = build ?? syntheticBuild;
  const parameters = { fixture: "model-use", version: versionId };
  const manifest = await buildManifest({ schemaVersion: "gefi.domain.v1", scope, modelDefinitionId: definition.id, modelVersionId: versionId,
    sourceRevision, sourceDigest, environmentDigest, engine, datasets: [], transforms: [], numericalSemanticsId: definition.experimentId,
    parameters, policies: ["d".repeat(64)], requestedAssurance: "none",
    ceilings: { cpuSeconds: 10, wallSeconds: 10, memoryBytes: 1_048_576, artifactBytes: 1_048_576, gpuCount: 0, spendingMicros: "0" } });
  const report = canonical({ versionId, fixture: "synthetic report" });
  const services = { resolveGrants: resolveProjectGrants, checkBindings: () => true, readPermittedArtifact: async () => Buffer.from(report) };
  const runs = createRunManifestRepository(repository, who, services), evidence = createExperimentEvidenceRepository(repository, who, services);
  await runs.admit(manifest);
  const attempt = { id: `${versionId}-attempt`, runId: `${versionId}-run`, manifestId: manifest.manifestId, parentAttemptId: null, createdAt: stamp };
  await runs.attempt(attempt);
  const receipt = await runs.recordOutput({ id: `${versionId}-receipt`, scope, modelVersionId: versionId, runId: attempt.runId, attemptId: attempt.id,
    manifestId: manifest.manifestId, createdAt: stamp,
    artifact: { id: `${versionId}-report`, sha256: hash(report), bytes: Buffer.byteLength(report), mediaType: "application/json" } });
  const criteriaDigest = await evidence.registerPlan({ schemaVersion: "gefi.domain.v1", id: definition.experimentId, version: versionId, scope,
    manifestId: manifest.manifestId, requiredArtifactRoles: ["report"], requiredSuite: false,
    criteria: [{ id: "valid", metricId: "valid", unit: "boolean", operator: "eq", threshold: 1, description: "Synthetic check" }] });
  const result = await evidence.ingest({ schemaVersion: "gefi.domain.v1", id: `${versionId}-result`, experimentId: definition.experimentId,
    experimentVersion: versionId, scope, wire: { schemaVersion: "gefi.contracts.v1", runId: attempt.runId, status: "passed", sourceRevision },
    attemptId: attempt.id, parentAttemptId: null, manifestId: manifest.manifestId, criteriaDigest, environmentDigest, dataVersions: [],
    configurationDigest: await digest("configuration", parameters), metrics: [{ id: "valid", value: 1, unit: "boolean", denominator: null, interval: null }],
    artifacts: [{ role: "report", receiptId: receipt.id }], suite: null, processExitCode: 0, startedAt: stamp, completedAt: stamp,
    states: { computation: "passed", proof: "not_run", privacy: "not_run", review: "unreviewed" }, limitations: ["Synthetic fixture; measures nothing."] });
  await createRegistryModelVersions(repository, who, { resolveGrants: resolveProjectGrants, resolveDefinition, approveImplementation: () => false })
    .append(scope, { schemaVersion: "gefi.domain.v1", id: versionId, definitionId: definition.id, version: versionId, engine,
      configuration,
      environment: { id: "synthetic-environment", sha256: environmentDigest, bytes: 0, mediaType: "application/json" },
      capabilities: [capability], acceptedEvidenceIds: [result.id] });
  const activate = (key: string) => activationsAs(repository, organizationId).activate(scope, versionId, key,
    { capability, experimentResultId: result.id, permittedUse, limitations: [], reason: "Synthetic activation" });
  return { versionId, receiptId: receipt.id, activate, activation: await activate(`${scope.projectId}-${versionId}-activation`) };
}

const criterion = (metricId: string, dimension: string, operator: string, limit: string, unit = "ratio") => ({ metricId, dimension, operator, limit, unit });
export const predictiveThresholds = {
  modelClass: "predictive_evaluation", rationale: "Synthetic limits set before any observation",
  baseline: { id: "last-value", statement: "Relative error against the last observed value" },
  sourceMaxAgeHours: 48, minimumSample: 100, labels: { required: true, minimum: 50, maxDelayHours: 72 },
  criteria: [criterion("relative-error", "performance", "at_most", "0.9"), criterion("coverage-gap", "calibration", "at_most", "0.05"),
    criterion("population-shift", "drift", "at_most", "0.2"), criterion("override-rate", "override", "at_most", "0.1"),
    criterion("interval-width", "uncertainty", "at_most", "0.5")],
  notApplicable: [],
};
export const strategyThresholds = { ...predictiveThresholds, modelClass: "strategy_backtesting",
  criteria: [...predictiveThresholds.criteria, criterion("realized-loss", "loss_limit", "at_most", "1000000", "usd_minor")] };
export const reconciliationThresholds = { ...predictiveThresholds, modelClass: "financial_reconciliation", labels: { required: false, reason: "Arithmetic has no outcome to wait for" },
  criteria: [criterion("residual", "reconciliation", "at_most", "0", "usd_minor")],
  notApplicable: ["performance", "calibration", "drift", "override", "uncertainty"].map(dimension => ({ dimension, reason: "An identity is checked, nothing is predicted" })) };

export const useRequest = (organizationId: string, versionId: string, thresholdSetId: string, approvedUses: string[],
  overrides: Partial<z.infer<typeof UseRequest>> = {}) => ({
  versionId, capability: "prediction", thresholdSetId, claim: "predictive", approvedUses, materiality: { level: "high", rationale: "Synthetic material use" },
  restrictions: [{ id: "no-retail", statement: "RESTRICTED: never for retail pricing" }],
  decisionOwner: personId(organizationId, "owner"), developer: personId(organizationId, "developer"), validator: personId(organizationId, "validator"),
  exceptions: [], dependencies: { upstreamUseIds: [], downstream: [{ kind: "report", reference: "Synthetic weekly report" }] },
  sources: [{ id: "feed", sha256: hash("baseline feed") }], fallbackUseId: null, ...overrides });

export type Overrides = { sampleSize?: number; labelCount?: number; asOf?: string; baselineSha256?: string; metrics?: Record<string, string | undefined> };
/** A two-hour window ending now, inside every threshold unless overridden. */
export function observation(clock: TestClock, { sampleSize = 500, labelCount = 200, asOf, baselineSha256 = hash("baseline feed"), metrics = {} }: Overrides = {}) {
  const values: Record<string, string | undefined> = { "relative-error": "0.8", "coverage-gap": "0.02", "population-shift": "0.1", "override-rate": "0.05",
    "interval-width": "0.3", "realized-loss": "999999", ...metrics };
  return { window: { from: clock.at(-2), to: clock.at(0) }, sampleSize, labelCount, sources: [{ id: "feed", asOf: asOf ?? clock.at(-1), baselineSha256 }],
    metrics: Object.entries(values).flatMap(([id, value]) => value === undefined ? [] :
      [{ id, unit: ["realized-loss", "residual"].includes(id) ? "usd_minor" : "ratio", value, interval: null }]) };
}
