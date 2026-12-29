// Synthetic organization for stored reports (#1551-#1553, #1556). Every person and amount is fictional; the runs are real calculations.
import { fileURLToPath } from "node:url";
import type postgres from "postgres";
import { createApp } from "../../../apps/api/src/index.js";
import type { ApiSecurity } from "../../../apps/api/src/authorization.js";
import { cashOptionsFromEnvironment, createProvisionedDatasetRepository } from "../../../apps/api/src/project-admission.js";
import { digest } from "../../schemas/src/domain/common.js";
import type { Repository } from "../src/index.js";
import type { CashProducer } from "../../../apps/api/src/cash-producer.js";
import { admitJourneyVersion, journey, scenarioInputs, seedJourneyModel, type JourneyIds } from "./cash-journey-fixture.js";
import { TEST_SOURCES, testSource } from "./fixtures/dataset-sources.js";

export const ORG = "15510000-0000-4000-8000-00000000000a", OTHER = "15510000-0000-4000-8000-00000000000b", PROJECT = "treasury";
/** Its data provider permits calculation and nothing else. */
export const INTERNAL = "treasury-internal";
const READ = ["runs:read", "evidence:read", "models:read"], REVIEW = [...READ, "results:review"];
/** `board` and `bank` belong to the organization and have no access to the project. */
const PEOPLE = {
  finance: { role: "owner", grants: [...READ, "runs:write", "models:write", "evidence:write", "evidence:publish", "datasets:read", "datasets:write", "replay:read", "replay:run"] },
  chair: { role: "reviewer", grants: REVIEW }, risk: { role: "analyst", grants: REVIEW }, audit: { role: "analyst", grants: [...REVIEW, "evidence:write"] },
  reader: { role: "viewer", grants: READ }, board: { role: "viewer", grants: [] }, bank: { role: "viewer", grants: [] }, outsider: { role: "owner", grants: [] },
} as const;
export type Person = keyof typeof PEOPLE;
const names = Object.keys(PEOPLE) as Person[];
export const id = (person: Person) => `15510000-0000-4000-8000-0000000000${(names.indexOf(person) + 16).toString(16)}`;
export const subject = (person: Person) => `github|${7000 + names.indexOf(person)}`;
type SignedIn = Extract<ApiSecurity, { mode: "authenticated" }>;
const security: SignedIn = { mode: "authenticated", identityEnvironment: "dev", audience: "report-fixture", verifyIdentity: async request => {
  const person = names.find(name => request.headers.get("authorization") === `Bearer gho_${name}`), iat = Math.floor(Date.now() / 1000);
  return person ? { active: true, credential_type: "user", claims: { iss: "https://github.com", sub: subject(person), aud: "report-fixture", iat, exp: iat + 60 } } : { active: false };
} };

/** `cashOff` leaves the calculation service out, as an operator does to switch it off. */
export async function openApp(repository: Repository, with_: { tenant?: string; quota?: SignedIn["quota"]; produce?: CashProducer["produce"]; cashOff?: boolean } = {}) {
  const cash = await cashOptionsFromEnvironment({ GEFI_CASH_PYTHON: process.env.TEST_REPORT_PYTHON, GEFI_SOURCE_ROOT: fileURLToPath(new URL("../../../", import.meta.url)) } as NodeJS.ProcessEnv);
  if (!cash) throw new Error("report_fixture_python_required");
  const options = with_.produce ? { ...cash, producer: { ...cash.producer, produce: with_.produce } } : cash;
  const app = createApp(repository, with_.tenant ?? ORG, with_.quota ? { ...security, quota: with_.quota } : security, undefined, undefined, undefined, undefined, with_.cashOff ? undefined : options);
  const call = async (person: Person, method: "GET" | "POST" | "PUT", path: string, body?: unknown, key: string = crypto.randomUUID()) => {
    const response = await app.request(path, { method, headers: { authorization: `Bearer gho_${person}`, "content-type": body instanceof Uint8Array ? "application/octet-stream" : "application/json", "Idempotency-Key": key }, ...(body === undefined ? {} : { body: body instanceof Uint8Array ? Buffer.from(body) : JSON.stringify(body) }) });
    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- a test reads arbitrary response fields
    return { status: response.status, body: await response.json() as any };
  };
  return { app, producer: cash.producer, call };
}
export type Call = Awaited<ReturnType<typeof openApp>>["call"];

/** The funding routes, called as one person. A refusal throws its error code, as the service would, so a case reads the same either way. */
export function fundingOver(api: Call, person: Person) {
  const at = (projectId: string, applicationId?: string) => `/v1/projects/${projectId}/funding${applicationId === undefined ? "" : `/applications/${applicationId}`}`;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- a test reads arbitrary response fields
  const send = async (method: "GET" | "POST" | "PUT", path: string, body?: unknown, key?: string): Promise<any> => {
    const got = await api(person, method, path, body, key);
    if (got.status >= 300) throw new Error(got.body.error);
    return got.body;
  };
  return {
    inspect: (projectId: string, applicationId: string) => send("GET", at(projectId, applicationId)),
    auditTrail: (projectId: string, applicationId: string) => send("GET", `${at(projectId, applicationId)}/audit`),
    prepare: (projectId: string, key: string, body: unknown) => send("POST", `${at(projectId)}/applications`, body, key),
    checkNotice: (projectId: string, applicationId: string, key: string, body: unknown) => send("POST", `${at(projectId, applicationId)}/notices`, body, key),
    review: (projectId: string, applicationId: string, key: string, body: unknown) => send("POST", `${at(projectId, applicationId)}/reviews`, body, key),
    exportPackage: (projectId: string, applicationId: string, key: string) => send("POST", `${at(projectId, applicationId)}/exports`, undefined, key),
    withdraw: (projectId: string, applicationId: string, key: string, body: unknown) => send("POST", `${at(projectId, applicationId)}/withdrawal`, body, key),
    recordSubmission: (projectId: string, applicationId: string, key: string, body: unknown) => send("POST", `${at(projectId, applicationId)}/submissions`, body, key),
    setObligations: (projectId: string, applicationId: string, key: string, body: unknown) => send("POST", `${at(projectId, applicationId)}/obligations`, body, key),
    recordObligation: (projectId: string, applicationId: string, key: string, body: unknown) => send("POST", `${at(projectId, applicationId)}/obligation-events`, body, key),
  };
}

export async function provision(admin: postgres.Sql, repository: Repository, producer: Awaited<ReturnType<typeof openApp>>["producer"]) {
  await admin`insert into organizations(id, name, slug) values (${ORG}, 'Report fixture', 'report-fixture'), (${OTHER}, 'Other fixture', 'other-fixture')`;
  await admin`insert into domain_projects(organization_id, id) values (${ORG}, ${PROJECT}), (${ORG}, ${INTERNAL}), (${ORG}, 'elsewhere')`;
  for (const person of names) {
    const { role, grants } = PEOPLE[person];
    await admin`insert into users(id, email, display_name, identity_subject) values (${id(person)}, ${`${person}@report.example.test`}, ${person}, ${subject(person)})`;
    await admin`insert into memberships(organization_id, user_id, role) values (${person === "outsider" ? OTHER : ORG}, ${id(person)}, ${role})`;
    for (const project of grants.length ? [PROJECT, INTERNAL] : [])
      await admin`insert into domain_project_grants(organization_id, project_id, user_id, permissions) values (${ORG}, ${project}, ${id(person)}, ${[...grants]})`;
  }
  await admin`insert into domain_dataset_provider_grants(organization_id, project_id, user_id, provider_id) values (${ORG}, ${PROJECT}, ${id("finance")}, 'fixture'), (${ORG}, ${INTERNAL}, ${id("finance")}, 'fixture')`;
  await ledger(repository, PROJECT, true); await ledger(repository, INTERNAL, false);
  const target = { organizationId: ORG, subject: subject("finance"), createdBy: id("finance") };
  await seedJourneyModel(repository, admin, producer, { ...target, projectId: PROJECT });
  await admitJourneyVersion(repository, admin, producer, { ...target, projectId: INTERNAL }, 1, ["base"]);
}
/** The other institution, with a model of its own and three people who also work for the first one. */
export const OTHER_MODEL: JourneyIds = { model: "c1c1c1c1-c1c1-4c1c-8c1c-c1c1c1c1c1c1", snapshot: "c3c3c3c3-c3c3-4c3c-8c3c-c3c3c3c3c3c3", name: "Other plan",
  scenarios: { base: { id: "c2c2c2c2-c2c2-4c2c-8c2c-c2c2c2c2c2c2", name: "Base" }, downside: { id: "c6c6c6c6-c6c6-4c6c-8c6c-c6c6c6c6c6c6", name: "Downside" }, upside: { id: "c7c7c7c7-c7c7-4c7c-8c7c-c7c7c7c7c7c7", name: "Upside" } } };
export async function provisionOther(admin: postgres.Sql, repository: Repository, producer: CashProducer) {
  await admin`insert into domain_projects(organization_id, id) values (${OTHER}, ${PROJECT})`;
  for (const person of ["finance", "chair", "risk"] as const) {
    await admin`insert into memberships(organization_id, user_id, role) values (${OTHER}, ${id(person)}, ${PEOPLE[person].role})`;
    await admin`insert into domain_project_grants(organization_id, project_id, user_id, permissions) values (${OTHER}, ${PROJECT}, ${id(person)}, ${[...PEOPLE[person].grants]})`;
  }
  await admin`insert into domain_dataset_provider_grants(organization_id, project_id, user_id, provider_id) values (${OTHER}, ${PROJECT}, ${id("finance")}, 'fixture')`;
  await ledger(repository, PROJECT, true, OTHER);
  await seedJourneyModel(repository, admin, producer, { organizationId: OTHER, subject: subject("finance"), createdBy: id("finance"), projectId: PROJECT }, OTHER_MODEL);
}
async function ledger(repository: Repository, projectId: string, share: boolean, tenantId = ORG) {
  const scope = { tenantId, projectId }, fields = [{ name: "provenance", type: "string", unit: "commitment" }];
  const datasets = createProvisionedDatasetRepository(repository, { organizationId: tenantId, subject: subject("finance") }, undefined, TEST_SOURCES);
  await datasets.register({ schemaVersion: "gefi.domain.v1", id: "ledger", scope, providerId: "fixture", name: "Synthetic ledger", storageBoundary: "participant_local", fields });
  const policyDigest = await datasets.policy(ledgerPolicy(projectId, 1, { share, tenantId }));
  await datasets.snapshot({ schemaVersion: "gefi.domain.v1", id: "snapshot-1", datasetId: "ledger", scope, providerId: "fixture", contentDigest: "b".repeat(64), schemaDigest: await digest("data-schema", fields), policyDigest,
    asOf: "2026-01-05T00:00:00Z", interval: { start: "2026-01-01T00:00:00Z", end: "2026-01-04T00:00:00Z" }, records: [{ id: "commitment-1", eventTime: "2026-01-02T00:00:00Z", availableAt: "2026-01-03T00:00:00Z", vintageId: "v1" }],
    parentSnapshotId: null, correctionReason: null, quality: [{ checkId: "timestamps", status: "passed", limitation: "Synthetic" }] }, testSource());
}
const ledgerPolicy = (projectId: string, version: number, { share = true, revoked = false, tenantId = ORG }) => ({ schemaVersion: "gefi.domain.v1", id: `ledger-policy-${version}`, datasetId: "ledger", scope: { tenantId, projectId }, providerId: "fixture", version,
  validFrom: "2000-01-01T00:00:00Z", expiresAt: "2099-01-01T00:00:00Z", retentionUntil: "2099-01-01T00:00:00Z", revoked, permittedUses: ["derived_artifact", ...(share ? ["marketplace_redistribution"] : [])], permittedOutputs: ["derived_artifact", ...(share ? ["aggregate_metrics"] : [])], existingArtifactAction: "quarantine" });
/** The provider withdraws its permission: the last step of the journey, because nothing in this project works afterwards. */
export const withdrawLedger = (repository: Repository) => createProvisionedDatasetRepository(repository, { organizationId: ORG, subject: subject("finance") }, undefined, TEST_SOURCES).policy(ledgerPolicy(PROJECT, 2, { revoked: true }));

/** Calculate one scenario and have both cash reviewers approve its exact output. */
export async function approvedRun(call: Call, scenario: keyof typeof journey.scenarios, key: string, decide = true, projectId = PROJECT, startDate = scenarioInputs[scenario]!.startDate, at: JourneyIds = journey) {
  const run = await call("finance", "POST", "/v1/financial/cash-runs", { modelId: at.model, modelVersion: 1, scenarioId: at.scenarios[scenario].id, projectId, proofRequired: false, input: { ...scenarioInputs[scenario], startDate } }, key);
  if (run.status !== 200) throw new Error(`fixture_run_${run.status}_${JSON.stringify(run.body)}`);
  const path = `/v1/financial/cash-runs/${run.body.runId}/reviews`, review = await call("finance", "POST", path, { reviewerIds: [id("chair"), id("risk")], reason: "Synthetic review" }, `${key}-review`);
  if (decide) for (const person of ["chair", "risk"] as const) await call(person, "POST", `${path}/${review.body.reviewId}/decisions`, { decision: "approve", reason: "Recomputed" });
  return { runId: run.body.runId as string, cashReviewId: review.body.reviewId as string, sha256: run.body.receipt.artifact.sha256 as string };
}
