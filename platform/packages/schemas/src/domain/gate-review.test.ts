import { describe, expect, it } from "vitest";
import packet from "../../../../docs/security/gate-reviews/packet-2026-12-14-no-candidate.json";
import { assessGateReview, GATE_REVIEW_SCHEMA, P0_GATE_ROWS, type GateReviewRecord } from "./gate-review.js";

const revision = "a".repeat(40);
const TODAY = "2027-05-01";

// Synthetic, fully passing record: exists only to show what "go" requires. Nothing here is real evidence.
function complete(): GateReviewRecord {
  return {
    schema: GATE_REVIEW_SCHEMA,
    reviewDate: "2027-05-01",
    candidate: { sourceRevision: revision, releaseManifestDigest: "b".repeat(64),
      images: [{ component: "api", image: `registry.example.invalid/gefi-api@sha256:${"c".repeat(64)}` }] },
    rows: P0_GATE_ROWS.map((row) => ({ id: row.id, result: "passed" as const, evidence: ["https://example.invalid/evidence"],
      candidateRevision: revision, checkedAt: "2027-04-30T12:00:00Z" })),
    externalTest: { findings: [{ id: "F1", severity: "medium", disposition: "fixed", link: "https://example.invalid/fix" }] },
    requiredApproverRoles: ["founder", "external security reviewer"],
    approvals: [{ role: "founder", decision: "go", date: "2027-05-01" }, { role: "external security reviewer", decision: "go", date: "2027-05-01", findings: "https://example.invalid/findings" }],
  };
}

describe("P0 gate review (#1287)", () => {
  it("lists eleven rows: the ten research P0 gates and the external test", () => {
    expect(P0_GATE_ROWS).toHaveLength(11);
    expect(new Set(P0_GATE_ROWS.map((row) => row.id)).size).toBe(11);
  });

  it("reads the committed 14 December packet as no-go with every row unmet and nothing lifted", () => {
    const result = assessGateReview(packet, "2026-12-14");
    expect(result.decision).toBe("no-go");
    expect(result.productionRefusalLifted).toBe(false);
    expect(result.rows.every((row) => row.result === "not_run" || row.result === "blocked")).toBe(true);
    expect(result.rows.map((row) => row.id)).toEqual(P0_GATE_ROWS.map((row) => row.id));
    expect(result.reasons).toEqual(expect.arrayContaining(["candidate_absent:#1284", "approvers_undecided:#1258", "review_not_held",
      "row_not_passed:external_test:not_run", "row_not_passed:identity:blocked"]));
    expect(result.reasons.some((reason) => reason.startsWith("row_reason_missing"))).toBe(false);
  });

  it("reaches go only when every row, binding, finding and approval is in order, and still lifts nothing", () => {
    expect(assessGateReview(complete(), TODAY)).toEqual({ decision: "go", reasons: [], productionRefusalLifted: false,
      rows: P0_GATE_ROWS.map((row) => ({ id: row.id, result: "passed" })) });
  });

  it.each([
    ["one row inconclusive", (r: GateReviewRecord) => { r.rows[3]!.result = "inconclusive"; r.rows[3]!.reason = "x"; }, "row_not_passed:encryption_secrets:inconclusive"],
    ["unmet row without a reason", (r: GateReviewRecord) => { r.rows[0]!.result = "failed"; }, "row_reason_missing:identity"],
    ["row missing", (r: GateReviewRecord) => { r.rows.pop(); }, "row_missing:external_test"],
    ["row duplicated", (r: GateReviewRecord) => { r.rows.push({ ...r.rows[0]! }); }, "row_duplicated:identity"],
    ["passed row without evidence", (r: GateReviewRecord) => { r.rows[1]!.evidence = []; }, "row_evidence_missing:tenant_isolation"],
    ["passed row from another commit", (r: GateReviewRecord) => { r.rows[2]!.candidateRevision = "d".repeat(40); }, "row_not_bound_to_candidate:durable_postgres"],
    ["candidate without images", (r: GateReviewRecord) => { r.candidate.images = []; }, "candidate_absent:#1284"],
    ["open finding", (r: GateReviewRecord) => { r.externalTest.findings[0]!.disposition = "open"; }, "finding_open:F1"],
    ["accepted finding with no owner", (r: GateReviewRecord) => { r.externalTest.findings[0]! = { id: "F1", severity: "low", disposition: "accepted", expires: "2027-12-01" }; }, "finding_acceptance_incomplete:F1"],
    ["expired acceptance", (r: GateReviewRecord) => { r.externalTest.findings[0]! = { id: "F1", severity: "low", disposition: "accepted", ownerRole: "founder", expires: "2027-04-01" }; }, "finding_acceptance_expired:F1"],
    ["approver roles undecided", (r: GateReviewRecord) => { r.requiredApproverRoles = []; r.approvals = []; }, "approvers_undecided:#1258"],
    ["the founder alone", (r: GateReviewRecord) => { r.requiredApproverRoles.pop(); r.approvals.pop(); }, "approver_role_missing:external security reviewer"],
    ["the reviewer alone", (r: GateReviewRecord) => { r.requiredApproverRoles.shift(); r.approvals.shift(); }, "approver_role_missing:founder"],
    ["another role in the reviewer's place", (r: GateReviewRecord) => { r.requiredApproverRoles[1] = r.approvals[1]!.role = "second engineer"; }, "approver_role_missing:external security reviewer"],
    ["no written findings from the reviewer", (r: GateReviewRecord) => { delete r.approvals[1]!.findings; }, "reviewer_findings_missing"],
    ["findings attached by the founder only", (r: GateReviewRecord) => { delete r.approvals[1]!.findings; r.approvals[0]!.findings = "https://example.invalid/findings"; }, "reviewer_findings_missing"],
    ["one approver missing", (r: GateReviewRecord) => { r.approvals.pop(); }, "approval_missing:external security reviewer"],
    ["one approver says no-go", (r: GateReviewRecord) => { r.approvals[1]!.decision = "no-go"; }, "approver_no_go:external security reviewer"],
    ["review not held", (r: GateReviewRecord) => { r.reviewDate = null; }, "review_not_held"],
  ])("keeps no-go: %s", (_name, mutate, reason) => {
    const record = complete();
    mutate(record);
    const result = assessGateReview(record, TODAY);
    expect(result.decision).toBe("no-go");
    expect(result.reasons).toContain(reason);
    expect(result.productionRefusalLifted).toBe(false);
  });

  it("refuses a malformed record or an unknown row as no-go", () => {
    expect(assessGateReview({ ...complete(), rows: [{ id: "headers", result: "passed" }] }, TODAY).reasons).toEqual(["record_malformed"]);
    expect(assessGateReview(null, TODAY).decision).toBe("no-go");
  });
});
