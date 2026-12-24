/** GF-M77 to GF-M80: a draft whose sources contradict each other is readable and never approved. Invented sources, no language model. */
import { describe, expect, it } from "vitest";
import { createMemoryStore, memoryRepository } from "@gefi/db";
import type { Principal } from "../authorization.js";
import { disclosurePolicyFor, paragraphDigest } from "./disclosure.js";
import { sameQuantity, type GroundingPayload, type SourceBundle } from "./grounding.js";
import { contradictoryEvidence, groundedDraftService, type GenerateInput } from "./service.js";
import { payload, period, sourceBundle } from "./test-support.js";

const tenant = "tenant-contradiction", project = "project-a", modelId = "00000000-0000-4000-8000-000000000189", at = new Date("2026-12-01T00:00:00Z");
const cash = (sourceId: string) => ({ sourceId, factId: "cash", unit: "USD", currency: "USD" });
type Case = { capability: string; roles: string[]; from: string; conflicting: string; parameters?: Record<string, unknown>; configuration: Record<string, unknown> };
const priorPeriod = { start: "2025-01-01", end: "2025-12-31" };
const CASES: Case[] = [
  { capability: "ic-credit-memo-generator", roles: ["template", "deal_file", "financials", "valuation", "risk"], from: "financials", conflicting: "deal_file",
    parameters: { templateId: "credit-template", templateVersion: "v1" }, configuration: { templateId: "credit-template", templateVersion: "v1" } },
  { capability: "disclosure-drafter", roles: ["prior_filing", "requirements", "financials", "risk"], from: "financials", conflicting: "risk",
    parameters: { jurisdiction: "CH", filingType: "annual", requirementsVersion: "req-v1", effectiveFrom: "2026-01-01", effectiveUntil: "2027-01-01" },
    configuration: { filingType: "annual", jurisdiction: "CH", requirementsVersion: "req-v1", priorFilingSourceId: "prior_filing", priorPeriod,
      redlines: [{ paragraphId: "document", beforeDigest: paragraphDigest(payload().paragraphs[0]!.text), citations: [cash("financials"), cash("risk")] }] } },
];

async function setup({ capability, roles, conflicting, parameters, configuration }: Case, value: string | null) {
  const state = createMemoryStore(), users = Object.fromEntries((["analyst", "reviewer", "viewer"] as const).map(role => {
    const user: Principal = { userId: `u-${role}`, organizationId: tenant, subject: `contradiction|${role}`, email: `${role}@example.invalid`, role };
    state.users.push({ id: user.userId, email: user.email, displayName: role, identitySubject: user.subject, disabledAt: null, createdAt: at });
    state.memberships.push({ id: `m-${role}`, organizationId: tenant, userId: user.userId, role, createdAt: at });
    return [role, user];
  })) as Record<"analyst" | "reviewer" | "viewer", Principal>;
  state.models.push({ id: modelId, projectId: project, organizationId: tenant, name: "Invented", version: 1, status: "draft", contentHash: null, createdAt: at, updatedAt: at });
  const adapter = memoryRepository(state), repository: typeof adapter = { ...adapter, transaction: (_tenant, work) => adapter.transaction(null, work) };
  const sources = new Map<string, SourceBundle>();
  for (const role of roles) {
    const body: GroundingPayload = payload();
    if (role === "prior_filing") body.period = priorPeriod;
    if (role === "valuation") body.facts[0]!.basis = "forecast";
    if (role === "financials") body.facts.push({ ...body.facts[0]!, id: "residual", metric: "reconciliation_residual", value: "0" });
    if (role === conflicting) Object.assign(body.facts[0]!, { value, missingReason: value === null ? "not supplied" : null });
    sources.set(role, await sourceBundle(tenant, project, role, body, { evidenceRole: role, reviewed: true, ...parameters }));
  }
  const service = groundedDraftService(repository, tenant, {
    sourceRevision: "c".repeat(40), loadSource: (_state, _admission, id) => sources.get(id),
    resolveAdmission: (_state, principal) => ({ subjectId: principal.userId, tenantId: tenant, projectIds: [project],
      permissions: ["runs:read", "evidence:read", "drafts:read", "drafts:write", "drafts:review", "drafts:export", "disclosures:CH:read"] }),
    ...(capability === "disclosure-drafter" ? { policies: { "disclosure-drafter": disclosurePolicyFor(() => at) } } : {}),
    planner: async () => ({ citations: [cash("financials"), ...(capability === "disclosure-drafter" ? [cash("risk")] : [])], quotes: [] }),
  });
  const input: GenerateInput = { capability, question: "Prepare the invented draft.", proofRequired: false, parentAttemptId: null,
    context: { modelId, projectId: project, period, units: ["USD", "breach"], sourceIds: roles, configuration: configuration as GenerateInput["context"]["configuration"] } };
  const generated = await service.generate(users.analyst, input);
  expect(generated.draftId, generated.wire.reason ?? "").toEqual(expect.any(String));
  const approve = () => service.review(users.reviewer, generated.draftId!, { decision: "approve", reason: "Independent check." });
  return { state, users, service, id: generated.draftId!, approve };
}

describe.each(CASES)("$capability", testCase => {
  it("cannot be approved or exported as reviewed while two sources disagree", async () => {
    const f = await setup(testCase, "13"), before = f.state.groundedRecords.length;
    await expect(f.approve()).rejects.toThrow("contradictory_evidence");
    expect(f.state.groundedRecords).toHaveLength(before);
    await expect(f.service.export(f.users.analyst, f.id, f.users.viewer.subject)).rejects.toThrow("approved_revision_required");
    // The person can still see the draft, both figures and where they differ, and can reject it.
    expect(await f.service.export(f.users.analyst, f.id, f.users.viewer.subject, false)).toMatchObject({ watermark: "DRAFT", draft: { conflicts: expect.arrayContaining([expect.objectContaining({ metric: "cash", reason: "contradictory_source_values" })]) } });
    expect(await f.service.review(f.users.reviewer, f.id, { decision: "reject", reason: "Sources disagree." })).toMatchObject({ status: "rejected" });
  });
  it.each([["the same value", "12"], ["the same value with more decimals", "12.00"], ["no value, with its reason", null]])("can be approved when the other source gives %s", async (_name, value) => {
    const f = await setup(testCase, value);
    expect(await f.approve()).toMatchObject({ status: "approved" });
    expect(await f.service.export(f.users.analyst, f.id, f.users.viewer.subject)).toMatchObject({ watermark: "REVIEWED" });
  });
});

it("a repeated or redundant qualifier does not hide a contradiction, and a different quantity is not one", () => {
  const facts = (qualifiers: string[], value: string) => ({ ...payload().facts[0]!, value, qualifiers });
  for (const [left, right] of [[["gross"], ["gross", "current_period"]], [["gross", "gross"], ["gross"]], [["current_period"], ["current_period", "current_period"]]]) expect(sameQuantity(facts(left!, "12"), facts(right!, "13")), `${left} ${right}`).toBe(true);
  for (const [left, right] of [[["current_period"], ["comparative_prior_period"]], [["gross", "current_period"], ["gross", "comparative_prior_period"]], [["gross", "current_period"], ["net"]], [["net"], ["net", "realised"]]]) expect(sameQuantity(facts(left!, "12"), facts(right!, "13")), `${left} ${right}`).toBe(false);
});

it("an approval recorded before this rule stays on file and no longer counts", async () => {
  const f = await setup(CASES[0]!, "13"), draft = f.state.groundedRecords.find(row => row.id === f.id)!;
  // The same record that `review` writes, taken from a draft it does accept.
  const accepted = await setup(CASES[0]!, "12");
  await accepted.approve();
  const review = structuredClone(accepted.state.groundedRecords.find(row => row.kind === "review")!);
  const { hash } = await import("./grounding.js");
  review.body = { ...review.body, draftId: draft.id, draftDigest: draft.sha256 };
  review.sha256 = hash(review.body);
  f.state.groundedRecords.push(review);
  expect((await f.service.read(f.users.analyst, f.id)).status).toBe("draft");
  expect(f.state.groundedRecords.filter(row => row.kind === "review")).toEqual([review]);
});

it("compares decimals, not their spelling", async () => {
  const conflict = (a: string | null, b: string | null) => contradictoryEvidence({
    sources: [["a", a], ["b", b]].map(([sourceId, value]) => ({ sourceId, payload: { facts: [{ id: "cash", value }] } })),
    draft: { conflicts: [{ left: { sourceId: "a", factId: "cash" }, right: { sourceId: "b", factId: "cash" } }] },
  } as unknown as Parameters<typeof contradictoryEvidence>[0]);
  for (const [a, b] of [["100", "100.0"], ["0", "-0.00"], ["1.50", "1.5"], [null, "1"]] as const) expect(conflict(a, b), `${a} ${b}`).toBe(false);
  for (const [a, b] of [["100", "1"], ["10", "100"], ["1.05", "1.5"], ["-1", "1"], ["0.0001", "0"]] as const) expect(conflict(a, b), `${a} ${b}`).toBe(true);
});
