/**
 * GF-M80 (#192) service-level evidence for the existing jurisdiction-scoped disclosure policy.
 *
 * Policy-neutral: this file asserts the behaviour already on main (disclosure.ts `authorize`, service.ts
 * `status`/`export`). It builds its own in-process service so the shared fixture behind the frozen
 * gfm80-deterministic-review evaluator stays untouched. Public synthetic sources only; no provider, no
 * filing, no distribution.
 */
import { describe, expect, it } from "vitest";
import { createMemoryStore, memoryRepository } from "@gefi/db";
import { AccessError, type Principal } from "../authorization.js";
import { disclosurePolicyFor, paragraphDigest } from "./disclosure.js";
import type { CitationPlan, GroundingPayload, SourceBundle } from "./grounding.js";
import { groundedDraftService, type GenerateInput } from "./service.js";
import { payload, period, sourceBundle } from "./test-support.js";

const tenant = "jurisdiction-scope-tenant";
const project = "project-a";
const modelId = "00000000-0000-4000-8000-000000000080";
const sourceRevision = "c".repeat(40);
const priorPeriod = { start: "2025-01-01", end: "2025-12-31" };
const scope = "disclosures:CH:read";
const base = ["runs:read", "evidence:read", "drafts:read"];
const defaults: Record<string, string[]> = {
  author: [...base, "drafts:write", "drafts:export", scope],
  reviewer: [...base, "drafts:review", scope],
  recipient: [...base, scope],
};
// Every variant except the control lacks the exact `disclosures:CH:read` grant.
const refusedVariants: [string, string[]][] = [
  ["no disclosure scope", []],
  ["another jurisdiction", ["disclosures:DE:read"]],
  ["case-variant jurisdiction", ["disclosures:ch:read"]],
  ["write instead of read", ["disclosures:CH:write"]],
];
const riskCitedPlan: CitationPlan = {
  citations: [
    { sourceId: "financials", factId: "cash", unit: "USD", currency: "USD" },
    { sourceId: "risk", factId: "cash", unit: "USD", currency: "USD" },
  ],
  quotes: [],
};

async function setup() {
  const state = createMemoryStore();
  const createdAt = new Date("2026-12-01T00:00:00Z");
  const users: Record<string, Principal> = {};
  for (const name of Object.keys(defaults)) {
    const user: Principal = { userId: "scope-" + name, organizationId: tenant, subject: "scope|" + name,
      email: name + "@example.invalid", role: name === "author" ? "analyst" : name === "reviewer" ? "reviewer" : "viewer" };
    users[name] = user;
    state.users.push({ id: user.userId, email: user.email, displayName: user.userId, identitySubject: user.subject,
      disabledAt: null, createdAt });
    state.memberships.push({ id: "membership-" + user.userId, organizationId: tenant, userId: user.userId,
      role: user.role, createdAt });
  }
  state.models.push({ id: modelId, projectId: project, organizationId: tenant, name: "Public synthetic disclosure",
    version: 1, status: "draft", contentHash: null, createdAt, updatedAt: createdAt });
  const adapter = memoryRepository(state);
  const repository: typeof adapter = {
    ...adapter,
    transaction: (tenantId, work) => {
      if (tenantId !== tenant) throw new Error("fixture_tenant_mismatch");
      return adapter.transaction(null, work);
    },
  };
  const sources = new Map<string, SourceBundle>();
  for (const role of ["prior_filing", "requirements", "financials", "risk"]) {
    const body: GroundingPayload = payload();
    if (role === "prior_filing") body.period = priorPeriod;
    sources.set(role, await sourceBundle(tenant, project, role, body, { evidenceRole: role, jurisdiction: "CH",
      filingType: "annual", requirementsVersion: "req-v1", effectiveFrom: "2026-01-01", effectiveUntil: "2027-01-01",
      reviewed: true }));
  }
  const permissions = new Map(Object.entries(defaults).map(([name, granted]) => [users[name].userId, [...granted]]));
  const grant = (name: string, granted: string[]) => permissions.set(users[name].userId, granted);
  const service = groundedDraftService(repository, tenant, {
    sourceRevision,
    resolveAdmission: (_state, principal) => ({ subjectId: principal.userId, tenantId: tenant, projectIds: [project],
      permissions: [...(permissions.get(principal.userId) ?? [])] }),
    loadSource: (_state, _admission, id) => sources.get(id),
    policies: { "disclosure-drafter": disclosurePolicyFor(() => new Date("2026-12-01T12:00:00Z")) },
    planner: async () => riskCitedPlan,
  });
  const input = (jurisdiction = "CH"): GenerateInput => ({
    capability: "disclosure-drafter", question: "Prepare the synthetic paragraph for independent review.",
    proofRequired: false, parentAttemptId: null,
    context: { modelId, projectId: project, period, units: ["USD", "breach"], sourceIds: [...sources.keys()],
      configuration: { filingType: "annual", jurisdiction, requirementsVersion: "req-v1",
        priorFilingSourceId: "prior_filing", priorPeriod, redlines: [{ paragraphId: "document",
          beforeDigest: paragraphDigest(payload().paragraphs[0].text), citations: riskCitedPlan.citations }] } },
  });
  async function draft() {
    const generated = await service.generate(users.author, input());
    expect(generated.draftId).toEqual(expect.any(String));
    return generated.draftId!;
  }
  return { state, users, grant, service, input, draft, records: () => state.groundedRecords.length };
}

async function refusal(operation: () => Promise<unknown>) {
  const error = await operation().then(() => null, (caught: unknown) => caught);
  expect(error).toBeInstanceOf(AccessError);
  return { status: (error as AccessError).status, message: (error as AccessError).message };
}
const scoped = { status: 403, message: "disclosure_jurisdiction_scope_required" };
type Fixture = Awaited<ReturnType<typeof setup>>;
// Each purpose: who is varied, what must exist first, and the call under test.
const purposes: [string, string, (f: Fixture) => Promise<string | null>, (f: Fixture, draftId: string | null) => Promise<unknown>][] = [
  ["draft generation", "author", async () => null, (f) => f.service.generate(f.users.author, f.input())],
  ["author read", "author", (f) => f.draft(), (f, id) => f.service.read(f.users.author, id!)],
  ["review", "reviewer", (f) => f.draft(),
    (f, id) => f.service.review(f.users.reviewer, id!, { decision: "approve", reason: "Synthetic independent check." })],
  ["author export", "author", (f) => f.draft(),
    (f, id) => f.service.export(f.users.author, id!, f.users.recipient.subject, false)],
  ["recipient export", "recipient", (f) => f.draft(),
    (f, id) => f.service.export(f.users.author, id!, f.users.recipient.subject, false)],
];

describe("GF-M80 jurisdiction scope is enforced at every service purpose", () => {
  const cases = purposes.flatMap(([purpose, who, prepare, call]) =>
    refusedVariants.map(([variant, extra]) => ({ purpose, who, prepare, call, variant, extra })));
  it.each(cases)("$purpose refuses the $who with $variant and writes no record",
    async ({ who, prepare, call, extra }) => {
      const f = await setup();
      const draftId = await prepare(f);
      const before = f.records();
      f.grant(who, [...defaults[who].filter((p) => p !== scope), ...extra]);
      expect(await refusal(() => call(f, draftId))).toEqual(scoped);
      expect(f.records()).toBe(before);
      if (!draftId) expect(f.state.groundedRecords).toEqual([]);
    });

  it.each(purposes.map(([purpose, who, prepare, call]) => ({ purpose, who, prepare, call })))(
    "$purpose succeeds for the $who holding exactly disclosures:CH:read (control)", async ({ prepare, call }) => {
      const f = await setup();
      const draftId = await prepare(f);
      await expect(call(f, draftId)).resolves.toBeDefined();
    });

  it("an export recipient without drafts:read is refused before the jurisdiction check", async () => {
    const f = await setup();
    const draftId = await f.draft();
    f.grant("recipient", ["runs:read", "evidence:read", scope]);
    expect(await refusal(() => f.service.export(f.users.author, draftId, f.users.recipient.subject, false)))
      .toEqual({ status: 403, message: "recipient_access_required" });
  });

  it("relabelling the configuration to the held jurisdiction yields no draft against CH requirements", async () => {
    const f = await setup();
    f.grant("author", [...defaults.author.filter((p) => p !== scope), "disclosures:DE:read"]);
    const generated = await f.service.generate(f.users.author, f.input("DE"));
    expect(generated).toMatchObject({ draftId: null, draftDigest: null,
      wire: { status: "blocked", reason: "invalid_grounded_proposal" } });
    expect(f.state.groundedRecords.map((r) => r.kind)).toEqual(["attempt"]);
  });
});

describe("GF-M80 approval counts only while the reviewer keeps the jurisdiction scope", () => {
  it("withdrawn reviewer scope demotes the approval; re-granting it restores the REVIEWED export", async () => {
    const f = await setup();
    const draftId = await f.draft();
    expect(await f.service.review(f.users.reviewer, draftId, { decision: "approve", reason: "Synthetic independent check." }))
      .toEqual({ id: draftId, status: "approved" });
    const reviewed = await f.service.export(f.users.author, draftId, f.users.recipient.subject);
    expect(reviewed).toMatchObject({ status: "approved", watermark: "REVIEWED", distribution: "not_performed",
      specific: { approvalBlockedReasons: [], legalApplicability: "professional_review_required", submission: "not_performed" } });
    const recordsAfterApproval = f.records();

    f.grant("reviewer", defaults.reviewer.filter((p) => p !== scope));
    expect((await f.service.read(f.users.author, draftId)).status).toBe("draft");
    await expect(f.service.export(f.users.author, draftId, f.users.recipient.subject))
      .rejects.toThrow("approved_revision_required");
    const watermarked = await f.service.export(f.users.author, draftId, f.users.recipient.subject, false);
    expect(watermarked).toMatchObject({ status: "draft", watermark: "DRAFT", distribution: "not_performed",
      exportScope: { tenantId: tenant, projectId: project, modelId, recipientSubject: f.users.recipient.subject } });
    // A case-variant or other-jurisdiction grant does not revive the approval.
    for (const variant of ["disclosures:ch:read", "disclosures:DE:read"]) {
      f.grant("reviewer", [...defaults.reviewer.filter((p) => p !== scope), variant]);
      expect((await f.service.read(f.users.author, draftId)).status).toBe("draft");
    }
    // The retained review record is untouched; only its current effect changed.
    expect(f.records()).toBe(recordsAfterApproval);
    expect(f.state.groundedRecords.filter((r) => r.kind === "review").map((r) => r.body.decision)).toEqual(["approve"]);

    f.grant("reviewer", [...defaults.reviewer]);
    expect((await f.service.read(f.users.author, draftId)).status).toBe("approved");
    expect(await f.service.export(f.users.author, draftId, f.users.recipient.subject))
      .toMatchObject({ status: "approved", watermark: "REVIEWED", distribution: "not_performed" });
  });
});
