import { describe, expect, it } from "vitest";
import { DOMAIN_VERSION, digest, type Admission } from "./common";
import { DecisionInput, HoldInput, PROXY_ALLOCATION_METHODS, RewardDecisionRepository, RewardRecord, type ValueEvidence } from "./rewards";

// #90: evaluation, approval and dispatch are three separate authorities, and a proxy score is never presented as measured
// value. Synthetic identities and amounts only; nothing here is a payment or a measured financial value. Dispatch stays
// held (#1257): the reference has no dispatch operation, so no permission set can reach a dispatched state.
const scope = { tenantId: "tenant-a", projectId: "project-a" };
const ctx = (subjectId: string, permissions: string[]): Admission =>
  ({ subjectId, tenantId: scope.tenantId, projectIds: [scope.projectId], permissions });
const ALL = ["rewards:evaluate", "rewards:approve", "rewards:dispute", "rewards:read", "rewards:dispatch", "rewards:pay", "admin"];
const measured: ValueEvidence = { status: "measured", method: "exact-uniform-fixed-predictor-coalition-shapley", methodVersion: "v1",
  measures: "declared_evaluation_payoff", payoffDefinition: "zero-baseline MSE minus uniform coalition MSE", unit: "synthetic_target^2",
  evaluation: { resultId: "result-1", manifestId: "a".repeat(64), attemptId: "attempt-1", reportReceiptId: "receipt-1", reportSha256: "b".repeat(64),
    reviewPolicyDigest: "c".repeat(64), protocolDigest: "d".repeat(64), evaluationSnapshotDigest: "e".repeat(64),
    datasetRights: { policyDigest: "9".repeat(64), use: "evaluation" } } };
const record = (change: Partial<RewardRecord> = {}): RewardRecord => ({ schemaVersion: DOMAIN_VERSION, id: "reward-1", scope, roundId: "round-1",
  policy: { id: "reward-policy", version: 1, digest: "f".repeat(64) }, allocationMethod: "exact-uniform-fixed-predictor-coalition-shapley",
  valueEvidence: measured, currency: "USD", minorDigits: 2, recipients: [{ participantId: "participant-1", amountMinor: "1250" }], ...change });
const approval = async (r: RewardRecord) => ({ recordDigest: await digest("reward-record", r), outcome: "approved", reason: "Reviewed synthetic case",
  decidedAt: "2026-12-15T12:00:00Z" });
const MALFORMED: unknown[] = [null, undefined, [], false, 0, 42, "reward", { }];

describe("evaluation, approval and dispatch are separate authorities", () => {
  it("each authority needs its own permission: evaluate cannot approve, approve cannot evaluate, neither disputes", async () => {
    const repo = new RewardDecisionRepository(); const r = record();
    await expect(repo.recordEvaluation(ctx("approver", ["rewards:approve", "rewards:read"]), r)).rejects.toThrow("not_found");
    await repo.recordEvaluation(ctx("scorer", ["rewards:evaluate", "rewards:read"]), r);
    await expect(repo.decide(ctx("evaluator-2", ["rewards:evaluate", "rewards:read"]), r.id, await approval(r))).rejects.toThrow("not_found");
    for (const [kind, holder] of [["dispute", "rewards:approve"], ["dispute", "rewards:evaluate"], ["revocation", "rewards:evaluate"],
      ["revocation", "rewards:dispute"], ["evidence_withdrawn", "rewards:approve"], ["evidence_withdrawn", "rewards:dispute"]] as const)
      expect(() => repo.hold(ctx("someone", [holder, "rewards:read"]), r.id, { kind, reason: "x", at: "2026-12-15T12:00:00Z" }), `${kind} by ${holder}`).toThrow("not_found");
    expect(repo.receipt(ctx("auditor", ["rewards:read"]), r.id).events.map((e) => e.kind)).toEqual(["evaluation_recorded"]);
  });

  it("the evaluator cannot become the approver, even when it holds every permission", async () => {
    const repo = new RewardDecisionRepository(); const r = record(); const both = ctx("scorer", ALL);
    await repo.recordEvaluation(both, r);
    await expect(repo.decide(both, r.id, await approval(r))).rejects.toThrow("reward_approver_must_differ_from_producer");
    expect(repo.receipt(both, r.id).payoutAuthorization).toEqual({ status: "not_authorized", reason: "independent_approval_required" });
  });

  it("dispatch is a third authority that the reference never grants: approval stops at approved_not_dispatched", async () => {
    const repo = new RewardDecisionRepository(); const r = record();
    await repo.recordEvaluation(ctx("scorer", ["rewards:evaluate", "rewards:read"]), r);
    const approver = ctx("reviewer", ALL);
    const receipt = await repo.decide(approver, r.id, await approval(r));
    expect(receipt.payoutAuthorization).toEqual({ status: "approved_not_dispatched", reason: "no_payment_operation_in_reference" });
    // No method dispatches, pays or transfers; adding one must come with its own authority and the #1257 decision.
    const methods = Object.getOwnPropertyNames(RewardDecisionRepository.prototype).filter((n) => n !== "constructor").sort();
    expect(methods).toEqual(["decide", "entry", "held", "hold", "receipt", "recordEvaluation"]);
    expect(JSON.stringify(repo.receipt(approver, r.id, "2026-12-15T13:00:00Z"))).not.toMatch(/"(dispatched|paid|confirmed|submitted)"/);
    // The evaluation receipt is unchanged by the approval: the two states are recorded side by side, not merged.
    expect(receipt.events.map((e) => [e.kind, e.subjectId])).toEqual([["evaluation_recorded", "scorer"], ["approved", "reviewer"]]);
  });
});

describe("a proxy score is never presented as measured value", () => {
  it("every known proxy method is refused as measured evidence, and the reviewed method is the control", () => {
    expect(PROXY_ALLOCATION_METHODS.length).toBeGreaterThan(0);
    for (const method of PROXY_ALLOCATION_METHODS) {
      const asMeasured = record({ allocationMethod: method, valueEvidence: { ...measured, method } as ValueEvidence });
      expect(RewardRecord.safeParse(asMeasured).success, method).toBe(false);
      const honest = record({ allocationMethod: method, valueEvidence: { status: "not_measured", method, methodVersion: null, reason: "allocation_proxy_only" } });
      expect(RewardRecord.safeParse(honest).success, `${method} as not_measured`).toBe(true);
    }
    expect(RewardRecord.safeParse(record()).success).toBe(true);
  });

  it("a proxy labelled measured is refused before any evaluation, approval or event is recorded", async () => {
    const repo = new RewardDecisionRepository(); const method = "unverified-declared-sample-weight-share";
    const forged = record({ allocationMethod: method, valueEvidence: { ...measured, method } as ValueEvidence });
    await expect(repo.recordEvaluation(ctx("scorer", ["rewards:evaluate", "rewards:read"]), forged)).rejects.toThrow();
    expect(() => repo.receipt(ctx("auditor", ["rewards:read"]), forged.id)).toThrow("not_found");
  });

  it("an honestly labelled proxy can be evaluated and rejected, but never approved", async () => {
    const repo = new RewardDecisionRepository(); const method = "legacy-worker-declared-sample-count-share";
    const r = record({ allocationMethod: method, valueEvidence: { status: "not_measured", method, methodVersion: "legacy-worker-0", reason: "allocation_proxy_only" } });
    const evaluated = await repo.recordEvaluation(ctx("scorer", ["rewards:evaluate", "rewards:read"]), r);
    expect(evaluated.modelValue).toEqual({ claim: "none", causalModelValue: "not_established", reason: "allocation_proxy_only" });
    await expect(repo.decide(ctx("reviewer", ["rewards:approve", "rewards:read"]), r.id, await approval(r))).rejects.toThrow("reward_measured_value_evidence_required");
  });
});

describe("malformed requests are refused without changing state", () => {
  it("non-object or empty evaluation, decision and hold bodies are refused at every authority", async () => {
    const repo = new RewardDecisionRepository(); const r = record(); const reader = ctx("auditor", ["rewards:read"]);
    for (const body of MALFORMED) await expect(repo.recordEvaluation(ctx("scorer", ["rewards:evaluate", "rewards:read"]), body), String(body)).rejects.toThrow();
    expect(() => repo.receipt(reader, r.id)).toThrow("not_found");
    await repo.recordEvaluation(ctx("scorer", ["rewards:evaluate", "rewards:read"]), r);
    for (const body of MALFORMED) {
      expect(DecisionInput.safeParse(body).success).toBe(false); expect(HoldInput.safeParse(body).success).toBe(false);
      await expect(repo.decide(ctx("reviewer", ["rewards:approve", "rewards:read"]), r.id, body)).rejects.toThrow();
      expect(() => repo.hold(ctx("participant-1", ["rewards:dispute", "rewards:read"]), r.id, body)).toThrow();
    }
    const after = repo.receipt(reader, r.id);
    expect(after.decision).toBeNull(); expect(after.events.map((e) => e.kind)).toEqual(["evaluation_recorded"]);
  });

  it("refuses wrong-typed fields, extra fields and a malformed read time", async () => {
    const repo = new RewardDecisionRepository(); const r = record(); const reviewer = ctx("reviewer", ["rewards:approve", "rewards:read"]);
    await repo.recordEvaluation(ctx("scorer", ["rewards:evaluate", "rewards:read"]), r);
    const good = await approval(r);
    for (const [name, body] of [
      ["numeric amount", { ...r, recipients: [{ participantId: "participant-1", amountMinor: 1250 }] }],
      ["recipients not an array", { ...r, recipients: { participantId: "participant-1", amountMinor: "1" } }],
      ["empty recipients", { ...r, recipients: [] }],
      ["null recipient", { ...r, recipients: [null] }],
      ["lower-case currency", { ...r, currency: "usd" }],
      ["extra payout field", { ...r, payoutEligible: true }],
    ] as const) expect(RewardRecord.safeParse(body).success, name).toBe(false);
    for (const [name, body] of [
      ["unknown outcome", { ...good, outcome: "dispatched" }],
      ["empty reason", { ...good, reason: "" }],
      ["bad time", { ...good, decidedAt: "yesterday" }],
      ["extra field", { ...good, dispatch: true }],
      ["expiry before decision", { ...good, expiresAt: "2026-12-14T00:00:00Z" }],
    ] as const) await expect(repo.decide(reviewer, r.id, body), name).rejects.toThrow();
    expect(() => repo.receipt(reviewer, r.id, "not-a-time")).toThrow();
    expect(repo.receipt(reviewer, r.id).decision).toBeNull();
  });
});

