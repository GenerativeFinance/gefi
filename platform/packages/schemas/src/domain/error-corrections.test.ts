import { describe, expect, it } from "vitest";
import { affectedBy, assessError, closureGaps, currentAccess, issueCorrection, noticeStatus, type DependencyNode, type ErrorCase } from "./error-corrections";

const hash = (c: string) => c.repeat(64);
const node = (id: string, kind: DependencyNode["kind"], dependsOn: string[] = [], projectId = "p1"): DependencyNode => ({ id, kind, projectId, artifactDigest: hash("a"), dependsOn });
/** One source behind two reports and one funding package, with a control project on another source. */
const nodes = [node("feed", "source"), node("model", "model"), node("run-1", "run", ["feed", "model"]), node("review-1", "review", ["run-1"]),
  node("report-1", "report", ["review-1"]), node("report-2", "report", ["run-1"]), node("package-1", "application", ["report-1"]), node("monthly", "schedule", ["report-2"]), node("copy-1", "recipient_copy", ["report-1"]),
  node("feed-2", "source", [], "control"), node("run-2", "run", ["feed-2", "model"], "control"), node("report-3", "report", ["run-2"], "control")];
const error: ErrorCase = { id: "case-1", originId: "feed", cause: "source_error", occurredAt: "2027-01-05T00:00:00Z", discoveredAt: "2027-02-01T09:00:00Z", containedAt: "2027-02-01T09:45:30Z",
  materiality: "material", authorityId: "controller", notify: true, notifyReason: "Two reports overstate cash" };
const { holds } = assessError(error, nodes);
const affected = ["copy-1", "monthly", "package-1", "report-1", "report-2", "review-1", "run-1"];
const correction = (nodeId: string, change = {}) => ({ caseId: "case-1", nodeId, originalDigest: hash("a"), revisedDigest: hash("b"), reason: "Source reported thousands as units", preparedBy: "analyst", approvedBy: "controller",
  approvedAt: "2027-02-02T00:00:00Z", changes: [{ figureId: "cash", currency: "USD", originalMinor: "125000000", revisedMinor: "125000" }], originalDecision: "Defer the bridge", revisedDecision: "Reopen the bridge decision", ...change });

describe("affected set", () => {
  it("matches the worked example exactly and leaves the control alone", () => {
    expect(holds.map(h => h.nodeId)).toEqual(["feed", ...affected]);
    expect(holds.every(h => h.action === "hold" && h.projectId === "p1")).toBe(true);
    expect(assessError(error, nodes).minutesToContainment).toBe(45);
    expect(affectedBy(nodes, "model").map(n => n.id)).toContain("report-3");
  });

  it("holds the wrong artifact itself, so it is not served and can be corrected", async () => {
    const wrongRun = assessError({ ...error, originId: "run-1", cause: "arithmetic_defect" }, nodes).holds;
    expect(currentAccess(wrongRun, [], "run-1", hash("a"))).toEqual({ status: "held", serve: null });
    expect(currentAccess(wrongRun, [await issueCorrection(correction("run-1"), wrongRun)], "run-1", hash("b")).status).toBe("corrected");
    expect(assessError({ ...error, originId: "copy-1" }, nodes).holds.map(h => h.nodeId)).toEqual(["copy-1"]);
  });

  it("follows a very long chain", () => {
    const chain = Array.from({ length: 20_000 }, (_, i) => node(`n${i}`, "run", i ? [`n${i - 1}`] : [])).reverse();
    expect(affectedBy(chain, "n0")).toHaveLength(19_999);
  });

  it("does not depend on the order of the index", () => {
    expect(affectedBy([...nodes].reverse(), "feed").map(n => n.id)).toEqual(affected);
  });

  it("does not recall a figure that was right for what was known", () => {
    const later = assessError({ ...error, cause: "later_revision" }, nodes);
    expect(later.recall).toBe(false);
    expect(later.holds.every(h => h.action === "keep")).toBe(true);
    expect(currentAccess(later.holds, [], "report-1", hash("a"))).toEqual({ status: "current", serve: hash("a") });
  });

  it("refuses an incomplete, circular or ambiguous index and reversed times", () => {
    expect(() => affectedBy(nodes.filter(n => n.id !== "model"), "feed")).toThrow("dependency_missing");
    expect(() => affectedBy([node("a", "run", ["b"]), node("b", "run", ["a"])], "a")).toThrow("dependency_cycle");
    expect(() => affectedBy([...nodes, node("self", "run", ["self"])], "feed")).toThrow("dependency_cycle");
    expect(() => assessError({ ...error, occurredAt: "2027-02-01T09:00:01Z" }, nodes)).toThrow("times are out of order");
    expect(() => affectedBy([...nodes, nodes[0]!], "feed")).toThrow("node_duplicate");
    expect(() => affectedBy(nodes, "absent")).toThrow("origin_unknown");
    expect(() => assessError({ ...error, containedAt: "2027-01-31T00:00:00Z" }, nodes)).toThrow();
  });
});

describe("corrections", () => {
  it("records exact deltas and replaces current access with a notice", async () => {
    const fixed = await issueCorrection(correction("report-1"), holds);
    expect(fixed.deltas).toEqual([{ figureId: "cash", currency: "USD", deltaMinor: "-124875000" }]);
    expect(currentAccess(holds, [fixed], "report-1", hash("a"))).toEqual({ status: "superseded", serve: null, replacedBy: hash("b"), reason: "Source reported thousands as units" });
    expect(currentAccess(holds, [fixed], "report-1", hash("b"))).toEqual({ status: "corrected", serve: hash("b") });
    expect(currentAccess(holds, [fixed], "report-1", hash("c")).status).toBe("held");
    expect(currentAccess(holds, [fixed], "monthly", hash("a"))).toEqual({ status: "held", serve: null });
    expect(currentAccess(holds, [fixed], "report-3", hash("a")).status).toBe("current");
  });

  it("holds a corrected artifact that is found wrong again", async () => {
    const first = await issueCorrection(correction("report-1"), holds);
    const again = assessError({ ...error, id: "case-2" }, nodes.map(n => n.id === "report-1" ? { ...n, artifactDigest: hash("b") } : n)).holds;
    expect(currentAccess(again, [first], "report-1", hash("b"))).toEqual({ status: "held", serve: null });
    const second = await issueCorrection(correction("report-1", { caseId: "case-2", originalDigest: hash("b"), revisedDigest: hash("c") }), again);
    expect(currentAccess(again, [first, second], "report-1", hash("b"))).toMatchObject({ status: "superseded", replacedBy: hash("c") });
  });

  it.each([[{ approvedBy: "analyst" }, "approval_not_independent"], [{ originalDigest: hash("c") }, "original_mismatch"], [{ revisedDigest: hash("a") }, "nothing_changed"],
    [{ nodeId: "report-3" }, "not_held"], [{ changes: [1, 2].map(n => ({ figureId: "cash", currency: "USD", originalMinor: "5", revisedMinor: String(n) })) }, "figure_duplicate"], [{ changes: [{ figureId: "cash", currency: "USD", originalMinor: "5", revisedMinor: "5" }] }, "nothing_changed"]])("refuses %o", async (change, message) => {
    await expect(issueCorrection(correction("report-1", change), holds)).rejects.toThrow(message);
  });
});

describe("notices and closure", () => {
  const at = (n: number) => `2027-02-03T0${n}:00:00Z`;
  const events = [{ noticeId: "n1", recipientRef: "r1", at: at(1), event: "queued" }, { noticeId: "n1", recipientRef: "r1", at: at(2), event: "acknowledged" }, { noticeId: "n2", recipientRef: "r2", at: at(1), event: "queued" },
    { noticeId: "n2", recipientRef: "r2", at: at(2), event: "offline_copy_reported" }, { noticeId: "n3", recipientRef: "r3", at: at(1), event: "delivery_failed" }, { noticeId: "n3", recipientRef: "r3", at: at(3), event: "unreachable" }];

  it("never reads a delivery attempt as an acknowledgment", () => {
    expect(noticeStatus(events, ["r1", "r2", "r3", "r4"])).toEqual([{ recipientRef: "r1", state: "acknowledged", offlineCopy: false }, { recipientRef: "r2", state: "queued", offlineCopy: true },
      { recipientRef: "r3", state: "unreachable", offlineCopy: false }, { recipientRef: "r4", state: "not_notified", offlineCopy: false }]);
    const second = { noticeId: "n4", recipientRef: "r1", at: at(4), event: "delivery_failed" };
    expect(noticeStatus([second, events[0], events[1]], ["r1"])).toEqual([{ recipientRef: "r1", state: "delivery_failed", offlineCopy: false }]);
    expect(noticeStatus([events[0], second, { ...events[1], at: at(5) }], ["r1"])[0]!.state).toBe("delivery_failed");
    expect(() => noticeStatus(events, ["r1"])).toThrow("recipient_unknown");
    expect(() => noticeStatus([{ ...events[0], email: "x@example.invalid" }], ["r1"])).toThrow();
  });

  it("closes only when every item is resolved", async () => {
    const corrections = await Promise.all(["run-1", "report-1", "report-2"].map(id => issueCorrection(correction(id), holds)));
    const closure = { ledgerDifferenceMinor: "0", outstandingOwners: [] as string[], impactReportDigest: hash("d"), regressionCaseId: "scale-check",
      classifications: ["feed", ...affected].map(nodeId => ({ nodeId, reviewerId: "controller", usedWrongFigure: true })), applicationResponses: [{ nodeId: "package-1", response: "amend", decidedBy: "controller" }] };
    const done = noticeStatus([events[0], events[1]], ["r1"]);
    expect(closureGaps(error, holds, corrections, done, closure)).toEqual([]);
    expect(closureGaps(error, holds, corrections, [], closure)).toEqual(["notices_missing"]);
    expect(closureGaps({ ...error, notify: false }, holds, corrections, [], closure)).toEqual([]);
    expect(closureGaps({ ...error, id: "case-9" }, holds, corrections, done, closure)).toEqual(["uncorrected:report-1", "uncorrected:report-2", "uncorrected:run-1"]);
    expect(closureGaps(error, holds, corrections, done, { ...closure, classifications: [...closure.classifications, closure.classifications[0]] })).toEqual(["unclassified:feed"]);
    expect(closureGaps({ ...error, containedAt: null, materiality: "undetermined" }, holds, corrections.slice(1), noticeStatus(events, ["r1", "r2", "r3"]),
      { ...closure, ledgerDifferenceMinor: "1", outstandingOwners: ["treasury"], impactReportDigest: null, regressionCaseId: null, classifications: closure.classifications.filter(c => c.nodeId !== "copy-1"), applicationResponses: [] })).toEqual([
      "application_response_missing:package-1", "impact_report_missing", "ledger_not_reconciled", "materiality_undetermined", "not_contained", "notice_open:r2", "owner_outstanding:treasury", "regression_case_missing", "unclassified:copy-1", "uncorrected:run-1"]);
  });
});
