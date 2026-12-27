// Synthetic funding fixture (#1569-#1573). Every person, funder, notice and amount is fictional.
import { readFileSync } from "node:fs";
import type postgres from "postgres";
import { createFundingRecords } from "../../../apps/api/src/funding-records.js";
import { digest } from "../../schemas/src/domain/common.js";
import { buildManifest } from "../../schemas/src/domain/manifests.js";
import type { Repository } from "../src/index.js";

export const gap = JSON.parse(readFileSync(new URL("../../../services/quant-engine/tests/fixtures/project-funding-gap.expected.json", import.meta.url), "utf8"));
export const PROJECT: string = gap.sources.dated.projectId;
export const ORG = "15690000-0000-4000-8000-00000000000a", OTHER = "15690000-0000-4000-8000-00000000000b";
export const PEOPLE = ["preparer", "reviewer", "cash", "finance", "viewer", "outsider"] as const;
export type Person = typeof PEOPLE[number];
export const personId = (org: string, person: Person) => `15690000-0000-4000-8000-0000000${org.at(-1)}00${(PEOPLE.indexOf(person) + 1).toString().padStart(2, "0")}`;
export const subject = (org: string, person: Person) => `synthetic|funding|${org.at(-1)}|${person}`;
const PERMISSIONS: Record<Person, string[]> = {
  preparer: ["runs:read", "evidence:read", "evidence:write", "results:review"], reviewer: ["runs:read", "evidence:read", "results:review"], cash: ["runs:read", "evidence:read", "models:read", "results:review"],
  finance: ["runs:read", "evidence:read", "evidence:write"], viewer: ["runs:read", "evidence:read"], outsider: [],
};
export const hash = (c: string) => c.repeat(64);

export async function provision(admin: postgres.Sql) {
  for (const org of [ORG, OTHER]) {
    const name = `funding-${org.at(-1)}`;
    await admin`insert into organizations(id, name, slug) values (${org}, ${name}, ${name})`;
    await admin`insert into domain_projects(organization_id, id) values (${org}, ${PROJECT})`;
    for (const person of PEOPLE) {
      const id = personId(org, person);
      await admin`insert into users(id, email, display_name, identity_subject) values (${id}, ${`${person}@${name}.example.test`}, ${person}, ${subject(org, person)})`;
      await admin`insert into memberships(organization_id, user_id, role) values (${org}, ${id}, 'analyst')`;
      if (PERMISSIONS[person].length) await admin`insert into domain_project_grants(organization_id, project_id, user_id, permissions) values (${org}, ${PROJECT}, ${id}, ${PERMISSIONS[person]})`;
    }
  }
  await approveCash(admin, [gap.sources.dated.artifactSha256, gap.sources.monthly.artifactSha256]);
  await storeGap(admin, gap);
}

/** The committed calculation as a stored one, without the real runs behind it. funding-gaps.test.ts covers the calculation from real runs. */
export async function storeGap(admin: postgres.Sql, result: { calculationSha256: string }, projectId = PROJECT) {
  await admin.begin(async sql => {
    await sql`set local session_replication_role = replica`;
    await sql`insert into domain_funding_gaps(id, organization_id, project_id, calculation_sha256, dated_run_id, plan_run_id, request, result, actor_id, idempotency_key, input_hash, created_at)
      values (gen_random_uuid(), ${ORG}, ${projectId}, ${result.calculationSha256}, gen_random_uuid(), gen_random_uuid(), '{}', ${JSON.stringify(result)}::text::jsonb, ${personId(ORG, "finance")}, ${`gap-${projectId}`}, ${hash("c")}, now())`;
  });
}

/** Approved cash reviews with only the policy, run and manifest rows behind them: foreign keys are off for these rows only.
 * institutional-journey.test.ts covers real runs. */
export async function approveCash(admin: postgres.Sql, digests: string[]) {
  await admin.begin(async sql => {
    await sql`set local session_replication_role = replica`;
    for (const sha of digests) {
      const artifact = { id: "engine", sha256: hash("a"), mediaType: "application/octet-stream", bytes: 1 };
      const policyId = crypto.randomUUID(), identity = { projectId: PROJECT, modelId: crypto.randomUUID(), scenarioId: crypto.randomUUID(), modelVersion: 1 }, terms = { currency: "USD", minorDigits: 2, datasets: [] };
      await sql`insert into domain_cash_policies(id, organization_id, project_id, model_id, scenario_id, model_version, currency, minor_digits, snapshot_ids) values (${policyId}, ${ORG}, ${PROJECT}, ${identity.modelId}, ${identity.scenarioId}, 1, 'USD', 2, '{}')`;
      const policyIdentity = await digest("cash-policy-v1", { ...terms, policyDigest: await digest("cash-project-policy", { id: policyId, identity, ...terms }) });
      const manifest = await buildManifest({ schemaVersion: "gefi.domain.v1", scope: { tenantId: ORG, projectId: PROJECT }, modelDefinitionId: "cash", modelVersionId: "cash-1", sourceRevision: "a".repeat(40), sourceDigest: hash("a"), environmentDigest: hash("a"),
        engine: artifact, datasets: [], transforms: [], numericalSemanticsId: "cashflow-1-0-0", parameters: { result: sha, modelVersion: 1, policyIdentity }, policies: [hash("a")], ceilings: { cpuSeconds: 1, memoryBytes: 1, wallSeconds: 1, artifactBytes: 1, gpuCount: 0, spendingMicros: "0" }, requestedAssurance: "none" });
      const runId = crypto.randomUUID();
      await sql`insert into domain_run_manifests(id, organization_id, project_id, manifest) values (${manifest.manifestId}, ${ORG}, ${PROJECT}, ${JSON.stringify(manifest)}::text::jsonb)`;
      await sql`insert into domain_cash_runs(id, organization_id, project_id, model_id, scenario_id, registry_version_id, manifest_id, attempt_id, result_id, receipt_id, idempotency_key, input_hash, created_by, created_at)
        values (${runId}, ${ORG}, ${PROJECT}, ${identity.modelId}, ${identity.scenarioId}, 'v', ${manifest.manifestId}, 'a', 'r', 'o', ${`run-${sha}`}, ${hash("c")}, ${personId(ORG, "finance")}, now())`;
      const [row] = await sql`insert into domain_cash_reviews(id, organization_id, project_id, run_id, manifest_id, attempt_id, result_id, receipt_id, artifact_sha256, binding_digest, requested_by, reviewer_ids, reason, idempotency_key, input_hash, created_at)
        values (gen_random_uuid(), ${ORG}, ${PROJECT}, ${runId}, ${manifest.manifestId}, 'a', 'r', 'o', ${sha}, ${hash("b")}, ${personId(ORG, "finance")}, ${[personId(ORG, "cash")]}, 'Synthetic', ${`k-${sha}`}, ${hash("c")}, now()) returning id`;
      await sql`insert into domain_cash_review_decisions(id, organization_id, project_id, review_id, actor_id, decision, reason, created_at)
        values (gen_random_uuid(), ${ORG}, ${PROJECT}, ${row!.id}, ${personId(ORG, "cash")}, 'approve', 'Synthetic', now())`;
    }
  });
}

export const NOW = "2027-01-05T09:00:00.000Z";
export const fundingAs = (repository: Repository, person: Person, org = ORG, now = () => new Date(NOW)) => createFundingRecords(repository, { organizationId: org, subject: subject(org, person) }, now);
export const fundingPackage = (id: string, change: object = {}, org = ORG) => ({ fundingGap: gap, application: {
  id, projectId: PROJECT, applicantId: "applicant", preparedBy: personId(org, "preparer"), audienceId: "fictional-funder", notice: { id: "call-1", revision: "r1" }, fundingGapRunDigest: gap.calculationSha256,
  requested: { currency: gap.sources.dated.currency, minor: "4500000" }, matchMinor: "0", budget: [{ id: "b1", label: "Pilot", minor: "4500000", funding: "requested", confidential: false }], milestones: [{ id: "m1", dueOn: "2027-09-01" }],
  claims: [{ id: "c1", text: "The reserve falls short on 1 February 2027", sourceDigest: gap.calculationSha256, ownerId: "finance", disclosure: "permitted", generated: false, reviewed: true }], attachments: [], requiredAttachmentIds: [], ...change } });
export const notice = (change: object = {}) => ({ notice: { id: "call-1", revision: "r1", state: "open", deadline: "2027-01-20T12:00:00Z", currency: gap.sources.dated.currency, ceilingMinor: "5000000", ...change }, sourceDigest: hash("d") });
export const approval = (packageDigest: string, change: object = {}) => ({ packageDigest, decision: "approve", reason: "Reconciled to the approved calculation", conditions: [], dissent: ["The timing leaves no slack"], ...change });
export const external = { externalReference: "REF-1", evidenceDigest: hash("e"), occurredAt: NOW, sourceTimeZone: "America/New_York" };
