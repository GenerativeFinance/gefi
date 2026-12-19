/**
 * GF-M80 (#192) disclosure drafter: who an export may be prepared for, and refusal of risk statements that no
 * redline cites.
 *
 * Complements disclosure.test.ts (policy) and the open jurisdiction-scope test (#1401). Public synthetic sources
 * only; no provider, no filing and no distribution. Exports here report `distribution: not_performed`; nothing is
 * sent anywhere and no draft is claimed to be reviewed by a person.
 */
import { describe, expect, it } from "vitest";
import { createMemoryStore, memoryRepository } from "@gefi/db";
import type { Principal } from "../authorization.js";
import { disclosurePolicyFor, paragraphDigest } from "./disclosure.js";
import type { CitationPlan, GroundingPayload, SourceBundle } from "./grounding.js";
import { groundedDraftService, type GenerateInput } from "./service.js";
import { payload, period, sourceBundle } from "./test-support.js";

const tenant = "recipient-risk-tenant";
const project = "project-a";
const modelId = "00000000-0000-4000-8000-000000000180";
const priorPeriod = { start: "2025-01-01", end: "2025-12-31" };
const read = ["runs:read", "evidence:read", "drafts:read", "disclosures:CH:read"];
const financials = { sourceId: "financials", factId: "cash", unit: "USD", currency: "USD" };
const riskFact = (sourceId: string) => ({ sourceId, factId: "cash", unit: "USD", currency: "USD" });
type Blocked = { approvalBlockedReasons: string[]; missingInformation: { role: string; status: string }[] };

async function setup(options: { riskSources?: string[]; redlineCitations?: CitationPlan["citations"]; plan?: CitationPlan } = {}) {
  const riskSources = options.riskSources ?? ["risk"];
  const redlineCitations = options.redlineCitations ?? [financials, ...riskSources.map(riskFact)];
  const plan = options.plan ?? { citations: redlineCitations, quotes: [] };
  const state = createMemoryStore(), createdAt = new Date("2026-12-01T00:00:00Z"), users: Record<string, Principal> = {};
  const people: [string, string, string][] = [["author", "analyst", tenant], ["reviewer", "reviewer", tenant],
    ["recipient", "viewer", tenant], ["outsider", "viewer", "another-tenant"], ["disabled", "viewer", tenant]];
  for (const [name, role, organizationId] of people) {
    const user: Principal = { userId: "rr-" + name, organizationId, subject: "rr|" + name, email: name + "@example.invalid", role };
    users[name] = user;
    state.users.push({ id: user.userId, email: user.email, displayName: user.userId, identitySubject: user.subject,
      disabledAt: name === "disabled" ? createdAt : null, createdAt });
    state.memberships.push({ id: "membership-" + user.userId, organizationId, userId: user.userId, role, createdAt });
  }
  state.models.push({ id: modelId, projectId: project, organizationId: tenant, name: "Public synthetic disclosure",
    version: 1, status: "draft", contentHash: null, createdAt, updatedAt: createdAt });
  const adapter = memoryRepository(state);
  const repository: typeof adapter = { ...adapter, transaction: (_tenantId, work) => adapter.transaction(null, work) };
  const sources = new Map<string, SourceBundle>();
  for (const role of ["prior_filing", "requirements", "financials", ...riskSources]) {
    const body: GroundingPayload = payload();
    if (role === "prior_filing") body.period = priorPeriod;
    if (riskSources.includes(role)) body.paragraphs = [{ id: "risk-statement", text: "Synthetic risk statement: liquidity may tighten." }];
    sources.set(role, await sourceBundle(tenant, project, role, body, { evidenceRole: riskSources.includes(role) ? "risk" : role,
      jurisdiction: "CH", filingType: "annual", requirementsVersion: "req-v1", effectiveFrom: "2026-01-01", effectiveUntil: "2027-01-01", reviewed: true }));
  }
  const permissions = new Map<string, string[]>([
    [users.author.userId, [...read, "drafts:write", "drafts:export"]], [users.reviewer.userId, [...read, "drafts:review"]],
    [users.recipient.userId, [...read]], [users.outsider.userId, [...read]], [users.disabled.userId, [...read]]]);
  const projects = new Map<string, string[]>();
  const withheld = new Set<string>();
  const service = groundedDraftService(repository, tenant, {
    sourceRevision: "e".repeat(40),
    resolveAdmission: (_s, actor) => ({ subjectId: actor.userId, tenantId: tenant, projectIds: projects.get(actor.userId) ?? [project],
      permissions: [...(permissions.get(actor.userId) ?? [])] }),
    loadSource: (_s, a, id) => withheld.has(a.subjectId + ":" + id) ? undefined : sources.get(id),
    policies: { "disclosure-drafter": disclosurePolicyFor(() => new Date("2026-12-01T12:00:00Z")) },
    planner: async () => plan,
  });
  const input: GenerateInput = { capability: "disclosure-drafter", question: "Prepare the synthetic paragraph for independent review.",
    proofRequired: false, parentAttemptId: null,
    context: { modelId, projectId: project, period, units: ["USD", "breach"], sourceIds: [...sources.keys()],
      configuration: { filingType: "annual", jurisdiction: "CH", requirementsVersion: "req-v1", priorFilingSourceId: "prior_filing", priorPeriod,
        redlines: [{ paragraphId: "document", beforeDigest: paragraphDigest(payload().paragraphs[0].text), citations: redlineCitations }] } } };
  const draft = async () => {
    const generated = await service.generate(users.author, input);
    expect(generated.draftId).toEqual(expect.any(String));
    return generated.draftId!;
  };
  const records = () => state.groundedRecords.length;
  return { state, users, permissions, projects, withheld, service, input, draft, records };
}
type Fixture = Awaited<ReturnType<typeof setup>>;

describe("GF-M80 export is prepared only for a current, entitled recipient", () => {
  it("control: an entitled recipient receives an unreviewed DRAFT scoped to them, and nothing is distributed", async () => {
    const f = await setup(), draftId = await f.draft(), before = f.records();
    const exported = await f.service.export(f.users.author, draftId, f.users.recipient.subject, false);
    expect(exported).toMatchObject({ status: "draft", watermark: "DRAFT", distribution: "not_performed",
      exportScope: { tenantId: tenant, projectId: project, modelId, recipientSubject: f.users.recipient.subject },
      specific: { submission: "not_performed", legalApplicability: "professional_review_required" } });
    expect(f.records()).toBe(before);
  });

  const refusals: [string, (f: Fixture) => string, string][] = [
    ["an unknown subject", () => "rr|nobody", "membership_required"],
    ["a member of another organisation", f => f.users.outsider.subject, "membership_required"],
    ["a disabled user", f => f.users.disabled.subject, "membership_required"],
    ["a recipient admitted to another project only", f => { f.projects.set(f.users.recipient.userId, ["project-b"]); return f.users.recipient.subject; }, "recipient_access_required"],
    ["a recipient without runs:read", f => { f.permissions.set(f.users.recipient.userId, read.filter(p => p !== "runs:read")); return f.users.recipient.subject; }, "not_found"],
    ["a recipient without evidence:read", f => { f.permissions.set(f.users.recipient.userId, read.filter(p => p !== "evidence:read")); return f.users.recipient.subject; }, "not_found"],
    ["a recipient whose data rights exclude the risk source", f => { f.withheld.add(f.users.recipient.userId + ":risk"); return f.users.recipient.subject; }, "source_not_authorized"],
  ];
  it.each(refusals)("refuses %s and records nothing", async (_label, recipient, message) => {
    const f = await setup(), draftId = await f.draft(), before = f.records();
    const subject = recipient(f);
    await expect(f.service.export(f.users.author, draftId, subject, false)).rejects.toThrow(message);
    expect(f.records()).toBe(before);
  });

  it("the author's own rights do not stand in for the recipient's", async () => {
    const f = await setup(), draftId = await f.draft();
    f.withheld.add(f.users.recipient.userId + ":financials");
    await expect(f.service.export(f.users.author, draftId, f.users.recipient.subject, false)).rejects.toThrow("source_not_authorized");
    await expect(f.service.export(f.users.author, draftId, f.users.author.subject, false)).resolves.toMatchObject({ watermark: "DRAFT" });
  });

  it("an author without drafts:export cannot prepare an export for anyone", async () => {
    const f = await setup(), draftId = await f.draft();
    f.permissions.set(f.users.author.userId, [...read, "drafts:write"]);
    await expect(f.service.export(f.users.author, draftId, f.users.recipient.subject, false)).rejects.toThrow("project_permission_required");
  });
});

describe("GF-M80 a supplied risk statement that no redline cites blocks approval end to end", () => {
  async function blocked(f: Fixture) {
    const draftId = await f.draft(), saved = await f.service.read(f.users.author, draftId);
    expect(saved.specific as Blocked).toMatchObject({ approvalBlockedReasons: ["uncited_risk_evidence"],
      missingInformation: [{ role: "risk_evidence", status: "supplied_not_cited" }] });
    const before = f.records();
    await expect(f.service.review(f.users.reviewer, draftId, { decision: "approve", reason: "Synthetic check." })).rejects.toThrow("unresolved_evidence_gaps");
    expect(f.records()).toBe(before);
    await expect(f.service.export(f.users.author, draftId, f.users.recipient.subject)).rejects.toThrow("approved_revision_required");
    expect(await f.service.export(f.users.author, draftId, f.users.recipient.subject, false))
      .toMatchObject({ status: "draft", watermark: "DRAFT", specific: { approvalBlockedReasons: ["uncited_risk_evidence"] } });
    return draftId;
  }

  it("when the plan cites the risk fact but no redline does", async () => {
    await blocked(await setup({ redlineCitations: [financials], plan: { citations: [financials, riskFact("risk")], quotes: [] } }));
  });

  it("when the risk statement is only quoted, as untrusted source text", async () => {
    const f = await setup({ redlineCitations: [financials], plan: { citations: [financials], quotes: [{ sourceId: "risk", paragraphId: "risk-statement" }] } });
    const draftId = await blocked(f);
    expect((await f.service.read(f.users.author, draftId)).draft.quotes).toEqual([expect.objectContaining({ sourceId: "risk", trust: "untrusted_source_data" })]);
  });

  it("when a revision adds the risk citation to the plan but not to a redline", async () => {
    const f = await setup({ redlineCitations: [financials] }), draftId = await f.draft();
    const revised = await f.service.revise(f.users.author, draftId, { citations: [financials, riskFact("risk")], quotes: [] });
    expect(((await f.service.read(f.users.author, revised.id)).specific as Blocked).approvalBlockedReasons).toEqual(["uncited_risk_evidence"]);
    await expect(f.service.review(f.users.reviewer, revised.id, { decision: "approve", reason: "Synthetic check." })).rejects.toThrow("unresolved_evidence_gaps");
  });

  it("when one of two supplied risk sources is cited and the other is not", async () => {
    await blocked(await setup({ riskSources: ["risk", "risk-liquidity"], redlineCitations: [financials, riskFact("risk")] }));
  });

  it("control: citing every supplied risk source in a redline leaves no risk marker", async () => {
    const f = await setup({ riskSources: ["risk", "risk-liquidity"] }), draftId = await f.draft();
    expect(((await f.service.read(f.users.author, draftId)).specific as Blocked)).toMatchObject({ approvalBlockedReasons: [], missingInformation: [] });
  });

  it("a blocked draft can still be rejected, and the rejection keeps it out of an approved export", async () => {
    const f = await setup({ redlineCitations: [financials] }), draftId = await f.draft();
    expect(await f.service.review(f.users.reviewer, draftId, { decision: "reject", reason: "Risk section omitted." })).toEqual({ id: draftId, status: "rejected" });
    await expect(f.service.export(f.users.author, draftId, f.users.recipient.subject)).rejects.toThrow("approved_revision_required");
  });
});
