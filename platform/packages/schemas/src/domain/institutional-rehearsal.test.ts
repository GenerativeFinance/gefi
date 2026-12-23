/** One fictional case through the Session 10 references, for #1513. It shows that the slices fit together. It uses no
 * service, database, identity provider, institution or real person, so it is not evidence for closing the roadmap. */
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { bytesDigest, digest } from "./common";
import { freezeExport, verifyExport, type ChainedEvent } from "./audit-export";
import { assessError, closureGaps, currentAccess, issueCorrection, noticeStatus, type DependencyNode } from "./error-corrections";
import { exportApplication, previewApplication, recordSubmission, submissionView, verifyApplicationFile, type Application, type SubmissionEvent } from "./funding-workflow";
import { approvalBlockers, emptyHandoffs, recordHandoff } from "./project-handoffs";
import { deliver, emptyLedger, generate, openCopy, type ReportSchedule } from "./report-schedules";
import { applyRetention, openVault, planRetention, readRecord } from "./retention-deletion";
import { openReview, recordReview, type ReviewRecord } from "./review-decisions";
import { buildProjection, correctionRecipients, grantCopy, prepareCopy, readCopy, renderPackage, verifyPackage, type Figure, type ReportDefinition } from "./reviewed-reports";
import { decidePermission, type PermissionRequest, type ProviderTerms } from "./source-permissions";

const upload = JSON.parse(readFileSync(new URL("../../../../evaluation/fixtures/upload-quarantine/cases.v1.json", import.meta.url), "utf8")).cases[0];
const hash = (c: string) => c.repeat(64);
const day = (d: string, h = "12") => `2027-02-${d}T${h}:00:00Z`;

const grant = (change = {}) => ({ state: "permitted" as const, roles: ["analyst"], purposes: ["cash-review"], recipients: [], transformations: [], ...change });
const terms: ProviderTerms = { sourceId: "ledger", sourceVersion: "v1", organizationId: "org-1", revision: 1, recordedAt: day("01"), effectiveFrom: day("01"), effectiveUntil: "2027-12-31T00:00:00Z",
  seller: "private:s", rightsOwner: "private:o", signedTerms: null, basis: "synthetic_fixture", territories: ["CA"], requiredNotices: [], gaps: [], reviewOwner: "steward", onLapse: "hold", retainEvidenceDigest: true,
  grants: { compute: grant(), derived_statistics: grant(), external_reporting: grant({ recipients: ["bank-1"], transformations: ["period_total"] }) } };
const ask = (change: Partial<PermissionRequest> = {}): PermissionRequest => ({ organizationId: "org-1", projectId: "project-1", subjectId: "analyst", role: "analyst", purpose: "cash-review", operation: "compute", territory: "CA", evaluatedAt: day("02"), recipientId: null,
  outputs: ["closing"], fields: [{ name: "entry", sourceId: "ledger", sourceVersion: "v1" }, { name: "closing", from: ["entry"], transformation: "period_total" }], ...change });

async function review(runDigest: string, at: string): Promise<ReviewRecord> {
  const opened = await openReview({ subject: { runDigest, assumptionsDigest: hash("b"), evidenceDigest: hash("c"), attachments: [], requiredAttachments: [], scope: "committee", preparerIds: ["analyst"], revision: 1 }, administrators: ["admin"],
    policy: { revision: "p1", approvalsRequired: 1, dissent: "blocks" }, reviewers: [{ grantId: "g1", reviewerId: "controller", scope: "committee", from: day("01"), until: "2027-12-31T00:00:00Z", conflict: null }] });
  return recordReview(opened, { id: "d1", kind: "decide", at, actorId: "controller", grantId: "g1", subjectDigest: opened.subjectDigest, decision: "approve", rationaleRef: "n1", conditions: [] }).record;
}
const definition: ReportDefinition = { id: "cash", institutionId: "inst-1", entityId: "entity-1", audience: "board", templateRevision: "t1", periodFrom: "2027-01-01", periodTo: "2027-01-31", cutoff: day("01"), currency: "USD", minorDigits: 2, sections: [{ id: "cash", title: "Closing cash", figureIds: ["closing"], showTotal: true }, { id: "detail", title: "Movements", figureIds: ["opening", "receipts", "rent"], showTotal: true }] };
/** The movements of the predeclared upload, scaled only to simulate a source error. */
function ledger(runDigest: string, scale = 1n): Figure[] {
  const cents = (text: string) => BigInt(text.replace(/[,.]/g, "")) * scale;
  const rows: string[][] = upload.rows, total = (type: string) => rows.filter(r => r[1] === type).map(r => cents(r[6]!)).reduce((a, b) => a + b, 0n);
  const opening = BigInt(upload.control.currencies.USD.opening_cash), receipts = total("receipt"), rent = -total("disbursement");
  const figure = (id: string, minor: bigint, contributors: number, components: string[] = []): Figure => ({ id, label: `RESTRICTED-${id}`, runDigest, assumptionsDigest: hash("b"), sourceField: `f-${id}`, formula: "sum", currency: "USD", minor: minor.toString(), omission: null, contributors, components, caveats: [] });
  return [figure("opening", opening, 1), figure("receipts", receipts, 1), figure("rent", rent, 1), { ...figure("closing", opening + receipts + rent, 12, ["opening", "receipts", "rent"]), label: "Closing cash" }];
}

it("carries one fictional case from source rights to a corrected report", async () => {
  // 1. Rights: internal work and one named recipient are permitted, another recipient is not.
  expect(decidePermission(ask(), [terms]).outcome).toBe("permitted");
  const reporting = (recipientId: string) => decidePermission(ask({ operation: "external_reporting", recipientId }), [terms]).outcome;
  expect([reporting("bank-1"), reporting("bank-2")]).toEqual(["permitted", "denied"]);

  // 2. The wrong run: the source reported receipts and payments ten times too large. Nobody has noticed yet.
  const wrongRun = await digest("rehearsal-run", { scale: 10 }), wrong = ledger(wrongRun, 10n), wrongReview = await review(wrongRun, day("03"));
  const artifact = { projectId: "project-1", artifactId: "cash", revision: 1, sha256: wrongRun }, members = [{ subjectId: "analyst", projectId: "project-1", roles: ["analyst"] }, { subjectId: "controller", projectId: "project-1", roles: ["reviewer"] }];
  const asked = recordHandoff(emptyHandoffs, { id: "h1", at: day("02"), actorId: "analyst", kind: "open", threadId: "t1", artifact, target: null, question: "Is the ledger complete?", material: true, assigneeId: "controller", role: "reviewer", dueAt: day("05") }, members).log;
  expect(approvalBlockers(asked, artifact, members)).toHaveLength(1);
  const answered = recordHandoff(asked, { id: "h2", at: day("03"), actorId: "controller", kind: "resolve", threadId: "t1", revision: 1, rationale: "Seen", evidenceSha256: hash("e") }, members).log;
  expect(approvalBlockers(answered, artifact, members)).toEqual([]);
  const report = buildProjection(definition, wrong, [wrongReview], day("04"));
  expect(report).toMatchObject({ label: "REVIEWED", sections: [{ total: "1049900" }, { total: "1049900" }] });

  // 3. A copy for one bank shows closing cash and withholds the movements.
  const policy = { revision: "d1", recipientId: "bank-1", audience: "board", purpose: "credit-review", expiresAt: "2027-06-01T00:00:00Z", allowedFigureIds: ["closing"], minimumContributors: 5 };
  const copy = await prepareCopy(report, wrong, policy, day("04"));
  if (copy.status !== "prepared") throw new Error(copy.reason);
  expect(copy.package.files.map(f => new TextDecoder().decode(f.bytes)).join()).not.toContain("RESTRICTED");
  // Even when a policy names a movement, too few contributors keep it out.
  const wider = await prepareCopy(report, wrong, { ...policy, allowedFigureIds: ["closing", "rent"] }, day("04"));
  if (wider.status === "prepared") expect(wider.package.files.map(f => new TextDecoder().decode(f.bytes)).join()).not.toContain("RESTRICTED");
  expect(wider.status).toBe("prepared");
  const copyReview = await review(copy.copyDigest, day("04")), bank = grantCopy(copy, copyReview, "grant-1", day("05")), request = { recipientId: "bank-1", purpose: "credit-review", now: day("05") };
  const read = readCopy(copy, bank, request, { copyReview, sourceReviews: [wrongReview], sourcePermitted: reporting("bank-1") === "permitted" });
  expect(read.log.outcome).toBe("served");
  expect(await verifyPackage(read.files!, { manifestDigest: copy.package.manifestDigest, audience: "board" })).toEqual([]);

  // 4. The month-end schedule issues one copy, however often it is triggered.
  const schedule: ReportSchedule = { id: "monthly", revision: 1, definitionDigest: await digest("report", definition), cadence: "month_end_business_day", timeZone: "America/Toronto", localTime: "09:00", calendarId: "c", holidays: [], skippedTime: "shift_forward", repeatedTime: "first", maximumSnapshotAgeHours: 1000, maximumAttempts: 3, usageCap: 2, approvalRequired: false, recipientIds: ["cfo"], paused: false };
  const facts = { attemptId: "a1", now: day("26", "15"), snapshotDigest: hash("a"), snapshotAt: day("20"), rowCount: 4, outputDigest: copy.package.manifestDigest, sourcePermittedAtStart: true, sourcePermittedAtEnd: true };
  const issued = (await generate(emptyLedger, schedule, "2027-02", facts)).ledger, again = await generate(issued, schedule, "2027-02", { ...facts, attemptId: "a2" });
  expect([again.result, again.ledger.issues[0]!.usageEntries]).toEqual(["already_issued", 1]);
  const key = issued.issues[0]!.key, sent = deliver(issued, schedule, key, 1, day("26", "16"), [{ recipientId: "cfo", permitted: true, queued: true }], true).ledger;
  expect(openCopy(sent, key, 1, "cfo", day("26", "17"), true).result).toBe("opened");

  // 5. A funding application rests on the same run. A person submits it elsewhere, and an award adds no cash.
  const application: Application = { id: "app-1", projectId: "project-1", applicantId: "inst-1", preparedBy: "analyst", audienceId: "agency", notice: { id: "n1", revision: "r1" }, fundingGapRunDigest: wrongRun, requested: { currency: "USD", minor: "500000" }, matchMinor: "0", budget: [{ id: "staff", label: "Staff", minor: "500000", funding: "requested", confidential: false }],
    milestones: [{ id: "m1", dueOn: "2027-09-01" }], claims: [], attachments: [], requiredAttachmentIds: [] };
  const { packageDigest } = await previewApplication(application);
  const approval = { packageDigest, reviewerId: "controller", grantFrom: day("01"), grantUntil: "2027-04-01T00:00:00Z", decision: "approve", conditions: [], dissent: [], at: day("06") }, notice = { id: "n1", revision: "r1", state: "open", deadline: "2027-03-15T00:00:00Z", currency: "USD", ceilingMinor: "500000" };
  const file = await exportApplication(application, approval, notice, { now: day("07"), readableProjectIds: ["project-1"] });
  if (!file.exported) throw new Error(file.reasons.join());
  expect(await verifyApplicationFile(file.bytes, packageDigest)).toBe(true);
  let submissions: readonly SubmissionEvent[] = [];
  const note = (event: object) => { const next = recordSubmission(submissions, { submissionId: "s1", externalReference: "REF-1", evidenceDigest: hash("e"), occurredAt: day("08"), sourceTimeZone: "UTC", recordedAt: day("09"), ...event }, [{ packageDigest, noticeRevision: "r1" }], []); submissions = next.events; return next.result; };
  expect([note({ id: "s-1", kind: "submission_stated", actorId: "analyst", packageDigest, noticeRevision: "r1", replaces: null }), note({ id: "s-2", kind: "acknowledgment_checked", actorId: "controller", packageDigest, matches: true, discrepancy: null }),
    note({ id: "s-3", kind: "award_recorded", actorId: "analyst", amount: { currency: "USD", minor: "400000" }, restrictions: [], outstandingConditions: ["Terms"], acceptedTermsDigest: null })]).toEqual(["recorded", "recorded", "recorded"]);
  expect(submissionView(submissions, "s1")).toMatchObject({ state: "conditional_award", cashAvailableChangeMinor: "0" });

  // 6. The scale error is found. Everything built on it is held, and the control project is not.
  const reportDigest = (await renderPackage(report)).manifestDigest;
  const node = (id: string, kind: DependencyNode["kind"], artifactDigest: string, dependsOn: string[] = [], projectId = "project-1"): DependencyNode => ({ id, kind, projectId, artifactDigest, dependsOn });
  const nodes = [node("ledger", "source", hash("1")), node("run", "run", wrongRun, ["ledger"]), node("report", "report", reportDigest, ["run"]), node("bank-copy", "recipient_copy", copy.copyDigest, ["report"]), node("monthly", "schedule", key, ["report"]), node("application", "application", packageDigest, ["run"]),
    node("ledger-2", "source", hash("2"), [], "control"), node("run-2", "run", hash("3"), ["ledger-2"], "control")];
  const error = { id: "case-1", originId: "ledger", cause: "source_error" as const, occurredAt: day("02"), discoveredAt: day("27"), containedAt: day("27", "13"), materiality: "material" as const, authorityId: "controller", notify: true, notifyReason: "Closing cash was overstated" };
  const { holds, minutesToContainment } = assessError(error, nodes);
  expect([holds.map(h => h.nodeId), minutesToContainment]).toEqual([["application", "bank-copy", "monthly", "report", "run"], 60]);

  // 7. The corrected run matches the total stated before the upload was ever parsed.
  const rightRun = await digest("rehearsal-run", { scale: 1 }), right = ledger(rightRun), fixed = buildProjection(definition, right, [await review(rightRun, day("28"))], day("28", "13")), fixedDigest = (await renderPackage(fixed)).manifestDigest;
  expect(fixed.sections[0]!.total).toBe(String(upload.expected.totals.USD.closing_cash));
  const correct = (nodeId: string, originalDigest: string, revisedDigest: string) => issueCorrection({ caseId: "case-1", nodeId, originalDigest, revisedDigest, reason: "Source scale error", preparedBy: "analyst", approvedBy: "controller", approvedAt: day("28", "14"), changes: [{ figureId: "closing", currency: "USD", originalMinor: report.sections[0]!.total!, revisedMinor: fixed.sections[0]!.total! }], originalDecision: "Defer borrowing", revisedDecision: "Reopen the decision" }, holds);
  const corrections = [await correct("run", wrongRun, rightRun), await correct("report", reportDigest, fixedDigest)];
  expect(corrections[1]!.deltas).toEqual([{ figureId: "closing", currency: "USD", deltaMinor: "-854910" }]);
  expect([currentAccess(holds, corrections, "report", reportDigest).status, currentAccess(holds, corrections, "report", fixedDigest).status, currentAccess(holds, corrections, "monthly", key).status, currentAccess(holds, corrections, "run-2", hash("3")).status]).toEqual(["superseded", "corrected", "held", "current"]);

  // 8. The bank's copy stops, and the bank must be told, because it already holds a file.
  const stopped = readCopy(copy, { ...bank, supersededAt: day("28") }, { ...request, now: day("28") }, { copyReview, sourceReviews: [wrongReview], sourcePermitted: true });
  expect([stopped.files, stopped.log.outcome]).toEqual([null, "superseded"]);
  expect(correctionRecipients([bank], [read.log, stopped.log], copy.copyDigest)).toEqual([{ recipientId: "bank-1", copiesOutsideControl: 1, firstServedAt: day("05") }]);
  const notices = (...events: string[]) => noticeStatus(events.map((event, i) => ({ noticeId: `n${i}`, recipientRef: "bank-1", at: day("28", String(15 + i)), event })), ["bank-1"]);
  const closure = { ledgerDifferenceMinor: "0", outstandingOwners: [], impactReportDigest: hash("d"), regressionCaseId: "scale-check", classifications: holds.map(h => ({ nodeId: h.nodeId, reviewerId: "controller", usedWrongFigure: true })), applicationResponses: [{ nodeId: "application", response: "amend", decidedBy: "controller" }] };
  expect(closureGaps(error, holds, corrections, notices("queued"), closure)).toEqual(["notice_open:bank-1"]);
  expect(closureGaps(error, holds, corrections, notices("queued", "acknowledged"), closure)).toEqual([]);

  // 9. An auditor can check the trail offline, and a deletion later leaves the digests in place.
  const events: ChainedEvent[] = [];
  let previousHash = "0".repeat(64);
  for (const [i, kind] of ["run.created", "review.approved", "report.issued", "error.contained", "report.corrected"].entries()) {
    const own = await bytesDigest(new TextEncoder().encode(`${previousHash}${kind}`));
    events.push({ sequence: i + 1, previousHash, hash: own, organizationId: "org-1", actorId: "controller", actorRole: "reviewer", kind, subjectType: "report", subjectId: "cash", result: "ok", createdAt: day(String(20 + i)), payload: {} });
    previousHash = own;
  }
  const trail = await freezeExport(events, { exportId: "x1", organizationId: "org-1", auditorId: "auditor", now: day("28"), protectedSubjectIds: [], filter: { from: null, until: null, actorRoles: null, kinds: null, subjectTypes: null, results: null },
    grant: { grantId: "g", auditorId: "auditor", organizationId: "org-1", policyRevision: "p1", from: day("01"), until: "2027-12-31T00:00:00Z", revokedAt: null, subjectTypes: ["report"], pageLimit: 100 } });
  expect(await verifyExport(trail.manifest, trail.rows, trail.manifestDigest)).toEqual({ ok: true, problems: [], coverage: "full_history" });
  const vault = openVault([{ id: "upload", tenantId: "org-1", classId: "customer", createdAt: day("01"), contentDigest: hash("a"), content: "PRIVATE", derivedFrom: [] }, { id: "report", tenantId: "org-1", classId: "customer", createdAt: day("04"), contentDigest: reportDigest, content: "PRIVATE", derivedFrom: ["upload"] }]);
  const plan = planRetention(vault, { revision: "p1", legalReviewRef: null, rules: [{ classId: "customer", retentionDays: 365, atEnd: "delete", allowedUses: ["compute"] }] }, [], [{ id: "q1", tenantId: "org-1", recordId: "upload", requestedBy: "owner", at: day("28") }], "2027-03-01T00:00:00Z");
  expect(readRecord(applyRetention(vault, plan), "org-1", "report")).toEqual({ status: "record_deleted", contentDigest: reportDigest });
});
