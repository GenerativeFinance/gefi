import { describe, expect, it } from "vitest";
import { advanceCase, controlMatrix, controlState, evidenceIndex, openCase, type Control, type Obligation } from "./control-register";

const hash = "a".repeat(64), today = "2027-02-10";
const obligation = (change: Partial<Obligation> = {}): Obligation => ({ id: "model-risk", entityId: "bank-a", activity: "model-use", region: "CA", framework: "fictional-model-policy", version: "v1", effectiveFrom: "2027-01-01",
  reference: "https://example.invalid/policy", applicability: "in_scope", rationale: "Models inform credit decisions", reviewerId: "counsel", nextReviewOn: "2027-12-31", ...change });
const evidence = (id: string, change = {}) => ({ id, version: "v1", sha256: hash, collectedOn: "2027-01-15", validUntil: "2027-07-01", ...change });
/** An independent model challenge with both pieces of evidence. */
const challenge = (change: Partial<Control> = {}): Control => ({ id: "challenge", obligationIds: ["model-risk"], ownerId: "model-owner", procedure: "Independent challenge", population: "All material models", dueOn: "2027-03-31",
  requiredEvidence: ["challenge-report", "limits"], evidence: [evidence("limits"), evidence("challenge-report", { collectedOn: "2027-01-10" })], test: { on: "2027-02-01", testerId: "validator", result: "passed", sampled: 5, exceptions: 0 }, exception: null, ...change });
/** A third-party continuity review with partial evidence. */
const continuity = challenge({ id: "continuity", obligationIds: ["third-party"], requiredEvidence: ["plan", "drill"], evidence: [evidence("plan")], test: null });
const obligations = [obligation(), obligation({ id: "third-party", entityId: "bank-b" })];
const both = { entityIds: ["bank-a", "bank-b"], revokedOn: null };
const failed = challenge({ test: { on: "2027-02-01", testerId: "validator", result: "failed", sampled: 5, exceptions: 1 } });

describe("control state", () => {
  it("keeps partial, expired and future evidence unresolved", () => {
    expect(controlState(challenge(), today)).toMatchObject({ state: "supported", gaps: [] });
    expect(controlState(continuity, today)).toMatchObject({ state: "unresolved", gaps: ["evidence_missing:drill", "test_not_done"] });
    expect(controlState(continuity, "2027-04-01").gaps).toContain("test_overdue");
    expect(controlState(challenge(), "2027-07-01").gaps).toEqual(["evidence_expired:challenge-report", "evidence_expired:limits"]);
    expect(controlState(challenge(), "2027-01-12").gaps).toEqual(["evidence_missing:limits", "test_in_future"]);
  });

  it("shows an exception as an exception until it expires", () => {
    const excepted = { ...failed, exception: { reason: "Replacement model due", approverId: "risk-head", expiresOn: "2027-03-01" } };
    expect(controlState(excepted, "2027-02-28")).toMatchObject({ state: "excepted", gaps: ["test_failed"] });
    expect(controlState(excepted, "2027-03-01")).toMatchObject({ state: "failed", gaps: ["exception_expired", "test_failed"] });
  });

  it.each([{ exception: { reason: "x", approverId: "model-owner", expiresOn: "2027-03-01" } }, { test: { on: today, testerId: "model-owner", result: "passed", sampled: 1, exceptions: 0 } },
    { test: { on: today, testerId: "validator", result: "passed", sampled: 5, exceptions: 1 } }, { test: { on: today, testerId: "validator", result: "failed", sampled: 1, exceptions: 2 } }] as Partial<Control>[])("refuses %o", change => {
    expect(() => controlState(challenge(change), today)).toThrow();
  });
});

describe("matrix", () => {
  const status = (list: Obligation[], controls: Control[] = [], day = today) => controlMatrix(list, controls, day, both).map(r => r.status);
  it("separates unknown, excluded, future and uncontrolled obligations", () => {
    expect(controlMatrix(obligations, [challenge(), continuity], today, both).map(r => r.status)).toEqual(["evidence_complete", "gap"]);
    expect(status([obligation({ applicability: "unknown", rationale: null, reviewerId: null, nextReviewOn: null })])).toEqual(["applicability_open"]);
    expect(status([obligation({ applicability: "excluded" })])).toEqual(["excluded"]);
    expect(status([obligation({ applicability: "excluded" })], [], "2027-12-31")).toEqual(["applicability_open"]);
    expect(status([obligation({ effectiveFrom: "2027-03-01" })])).toEqual(["not_yet_effective"]);
    expect(status([obligation()])).toEqual(["no_control"]);
    expect(() => status([obligation({ rationale: null })])).toThrow();
    expect(() => status([obligation()], [continuity])).toThrow("obligation_unknown");
    expect(() => status([obligation(), obligation()])).toThrow("identity_duplicate");
  });

  it("limits a restricted auditor and refuses a revoked one", () => {
    const one = { entityIds: ["bank-a"], revokedOn: "2027-02-11" };
    expect(JSON.stringify(controlMatrix(obligations, [challenge(), continuity], today, one))).not.toMatch(/bank-b|continuity|third-party/);
    expect(evidenceIndex(obligations, [challenge(), continuity], today, one).map(e => e.id)).toEqual(["challenge-report", "limits"]);
    expect(() => controlMatrix(obligations, [], "2027-02-11", one)).toThrow("not_found");
    expect(JSON.stringify(controlMatrix(obligations, [challenge()], today, both))).not.toMatch(/certif|compliant/i);
  });
});

describe("remediation", () => {
  const start = () => openCase(failed, { id: "case-1", policyRevision: "p1", materiality: "high", dueOn: "2027-03-31" });
  const steps = [{ kind: "contain", on: "2027-02-02", actorId: "model-owner", interimLimit: "No new use" }, { kind: "remediate", on: "2027-02-05", actorId: "model-owner", evidenceSha256: hash },
    { kind: "retest", on: "2027-02-08", actorId: "validator", result: "passed" }, { kind: "close", on: "2027-02-09", actorId: "risk-head", rationale: "Retest passed" }];
  it("closes only through containment, remediation and an independent retest", () => {
    const closed = steps.reduce(advanceCase, start());
    expect(closed).toMatchObject({ state: "closed", ownerId: "model-owner" });
    expect(() => advanceCase(start(), steps[3])).toThrow("not_allowed_from_open");
    const remediated = steps.slice(0, 2).reduce(advanceCase, start());
    expect(() => advanceCase(remediated, { ...steps[2], actorId: "model-owner" })).toThrow("independence_required");
    expect(advanceCase(remediated, { ...steps[2], result: "failed" }).state).toBe("contained");
    expect(() => advanceCase(remediated, { ...steps[2], on: "2027-02-04" })).toThrow("event_out_of_order");
    expect(() => advanceCase(start(), { ...steps[0], actorId: "validator" })).toThrow("owner_required");
    expect(() => openCase(challenge(), { id: "c", policyRevision: "p1", materiality: "low", dueOn: today })).toThrow("no_failed_test");
  });

  it("reopens on a policy revision and keeps the earlier closure", () => {
    const closed = steps.reduce(advanceCase, start());
    const revised = { kind: "policy_revised", on: "2027-02-10", actorId: "risk-head", policyRevision: "p2" };
    const reopened = advanceCase(closed, revised);
    expect(reopened).toMatchObject({ state: "open", policyRevision: "p2" });
    expect(reopened.events.map(e => e.kind)).toEqual(["contain", "remediate", "retest", "close", "policy_revised"]);
    expect(() => advanceCase(closed, { ...revised, policyRevision: "p1" })).toThrow("policy_unchanged");
  });
});
