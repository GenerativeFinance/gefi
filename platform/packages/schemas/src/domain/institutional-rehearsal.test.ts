/** One fictional case through the Session 10 references, for #1513. It shows that the slices fit together. It uses no
 * service, database, identity provider, institution or real person, so it is not evidence for closing the roadmap. */
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { authorize, bytesDigest, digest } from "./common";
import { freezeExport, verifyExport, type ChainedEvent } from "./audit-export";
import { assessError, closureGaps, currentAccess, issueCorrection, noticeStatus, type DependencyNode } from "./error-corrections";
import { checkObligations, fundingStage, gapCoverage, obligationStates, recordObligation, type AwardObligation } from "./funding-lifecycle";
import { exportApplication, previewApplication, recordSubmission, submissionView, verifyApplicationFile, type Application, type SubmissionEvent } from "./funding-workflow";
import { approvalBlockers, emptyHandoffs, recordHandoff } from "./project-handoffs";
import { approveIssue, correctIssue, deliver, emptyLedger, generate, openCopy, withdrawApproval, type ReportSchedule } from "./report-schedules";
import { admitData, applyRetention, openVault, ownerRetentionPolicy, planRetention, readRecord, restoreBackup } from "./retention-deletion";
import { openReview, recordReview, type ReviewRecord } from "./review-decisions";
import { buildProjection, correctionRecipients, grantCopy, prepareCopy, readCopy, renderPackage, verifyPackage, type Figure, type ReportDefinition } from "./reviewed-reports";
import { decidePermission, issuePermission, recheckPermission, type PermissionRequest, type ProviderTerms } from "./source-permissions";

const upload = JSON.parse(readFileSync(new URL("../../../../evaluation/fixtures/upload-quarantine/cases.v1.json", import.meta.url), "utf8")).cases[0];
/** Output of `evaluation/institutional_rehearsal_runs.py`. A Python test reproduces this file from the upload fixture. */
const runs = JSON.parse(readFileSync(new URL("../../../../evaluation/fixtures/institutional-rehearsal/runs.v1.json", import.meta.url), "utf8"));
type Run = { cashRun: Record<"runSha256" | "openingMinor" | "receiptsMinor" | "disbursementsMinor" | "closingMinor", string>; fundingGap: { calculationSha256: string; sources: Record<"dated" | "monthly", { artifactSha256: string }> } };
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
/** The figures of one cash run. The report checks for itself that they add up. */
function figuresOf({ cashRun: c }: Run): Figure[] {
  const figure = (id: string, minor: string, contributors: number, components: string[] = []): Figure => ({ id, label: `RESTRICTED-${id}`, runDigest: c.runSha256, assumptionsDigest: hash("b"), sourceField: `f-${id}`, formula: "sum", currency: "USD", minor, omission: null, contributors, components, caveats: [] });
  return [figure("opening", c.openingMinor, 1), figure("receipts", c.receiptsMinor, 10), figure("rent", c.disbursementsMinor, 1), { ...figure("closing", c.closingMinor, 12, ["opening", "receipts", "rent"]), label: "Closing cash" }];
}

it("carries one fictional case from an authorized project to audit evidence", async () => {
  // 0. The project is authorized for this person, and fictional data may be held although the gate is not decided.
  const admission = { subjectId: "analyst", tenantId: "org-1", projectIds: ["project-1"], permissions: ["runs:write"] };
  expect(() => authorize(admission, { tenantId: "org-1", projectId: "project-1" }, "runs:write")).not.toThrow();
  for (const scope of [{ tenantId: "org-1", projectId: "control" }, { tenantId: "org-2", projectId: "project-1" }]) expect(() => authorize(admission, scope, "runs:write")).toThrow("not_found");
  const offered = (origin: string) => admitData({ classId: "confidential_financial", origin }, { state: "not_decided" }, null, day("01"));
  expect([offered("fictional"), offered("customer")]).toEqual(["admitted", "gate_not_passed"]);

  // 1. Rights: internal work and one named recipient are permitted, another recipient is not.
  expect(decidePermission(ask(), [terms]).outcome).toBe("permitted");
  const reporting = (recipientId: string) => decidePermission(ask({ operation: "external_reporting", recipientId }), [terms]).outcome;
  expect([reporting("bank-1"), reporting("bank-2")]).toEqual(["permitted", "denied"]);

  // 2. The wrong run, calculated by the Python references: the source reported receipts and payments ten times too large. Nobody has noticed yet.
  const wrongRun: string = runs.asSupplied.cashRun.runSha256, wrong = figuresOf(runs.asSupplied), wrongReview = await review(wrongRun, day("03"));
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
  const schedule: ReportSchedule = { id: "monthly", revision: 1, definitionDigest: await digest("report", definition), cadence: "month_end_business_day", timeZone: "America/Toronto", localTime: "09:00", calendarId: "c", holidays: [], skippedTime: "shift_forward", repeatedTime: "first", maximumSnapshotAgeHours: 1000, maximumAttempts: 3, usageCap: 2, approvalRequired: true, recipientIds: ["cfo"], paused: false };
  const facts = { attemptId: "a1", now: day("26", "15"), snapshotDigest: hash("a"), snapshotAt: day("20"), rowCount: 4, outputDigest: copy.package.manifestDigest, sourcePermittedAtStart: true, sourcePermittedAtEnd: true };
  const issued = (await generate(emptyLedger, schedule, "2027-02", facts)).ledger, again = await generate(issued, schedule, "2027-02", { ...facts, attemptId: "a2" });
  expect([again.result, again.ledger.issues[0]!.usageEntries]).toEqual(["already_issued", 1]);
  const key = issued.issues[0]!.key, cfo = [{ recipientId: "cfo", permitted: true, queued: true }];
  expect(deliver(issued, schedule, key, 1, day("26", "16"), cfo, true).result).toBe("approval_required");
  const sent = deliver(approveIssue(issued, key, 1, copy.package.manifestDigest).ledger, schedule, key, 1, day("26", "16"), cfo, true).ledger;
  expect(openCopy(sent, key, 1, "cfo", day("26", "17"), true).result).toBe("opened");

  // 5. A funding application rests on a gap calculated from the same run. A person submits it elsewhere, and an award adds no cash.
  const { fundingGap: wrongGap } = runs.asSupplied as Run, planRun = wrongGap.sources.monthly.artifactSha256, live = [wrongRun, planRun];
  expect(wrongGap.sources.dated.artifactSha256).toBe(wrongRun);
  expect(gapCoverage(wrongGap, "500000", "2027-02-20")).toEqual({ needMinor: "150100", firstBreachOn: "2027-02-26", timing: "before_breach", remainingMinor: "0" });
  const application: Application = { id: "app-1", projectId: "project-1", applicantId: "inst-1", preparedBy: "analyst", audienceId: "agency", notice: { id: "n1", revision: "r1" }, fundingGapRunDigest: wrongGap.calculationSha256, requested: { currency: "USD", minor: "500000" }, matchMinor: "0", budget: [{ id: "staff", label: "Staff", minor: "500000", funding: "requested", confidential: false }],
    milestones: [{ id: "m1", dueOn: "2027-09-01" }], claims: [], attachments: [], requiredAttachmentIds: [] };
  const { packageDigest } = await previewApplication(application);
  const approval = { packageDigest, reviewerId: "controller", grantFrom: day("01"), grantUntil: "2027-04-01T00:00:00Z", decision: "approve", conditions: [], dissent: [], at: day("06") }, notice = { id: "n1", revision: "r1", state: "open", deadline: "2027-03-15T00:00:00Z", currency: "USD", ceilingMinor: "500000" };
  const file = await exportApplication(application, approval, notice, { now: day("07"), readableProjectIds: ["project-1"], fundingGap: wrongGap, currentRunDigests: live });
  if (!file.exported) throw new Error(file.reasons.join());
  expect(await verifyApplicationFile(file.bytes, packageDigest)).toBe(true);
  const unsent = await exportApplication(application, { ...approval, decision: "reject" }, notice, { now: day("07"), readableProjectIds: ["project-1"], fundingGap: wrongGap, currentRunDigests: live });
  const stage = (approvalReasons: string[] = []) => fundingStage({ approvalReasons, withdrawnAt: null, submission: submissionView(submissions, "s1") }).stage;
  let submissions: readonly SubmissionEvent[] = [];
  expect([stage(unsent.exported ? [] : unsent.reasons), stage()]).toEqual(["draft", "approved"]);
  const note = (event: object) => { const next = recordSubmission(submissions, { submissionId: "s1", externalReference: "REF-1", evidenceDigest: hash("e"), occurredAt: day("08"), sourceTimeZone: "UTC", recordedAt: day("09"), ...event }, [{ packageDigest, noticeRevision: "r1", exportedAt: day("07") }], []); submissions = next.events; return next.result; };
  expect([note({ id: "s-1", kind: "submission_stated", actorId: "analyst", packageDigest, noticeRevision: "r1", replaces: null }), note({ id: "s-2", kind: "acknowledgment_checked", actorId: "controller", packageDigest, matches: true, discrepancy: null }),
    note({ id: "s-3", kind: "award_recorded", actorId: "analyst", amount: { currency: "USD", minor: "400000" }, restrictions: [], outstandingConditions: ["Terms"], acceptedTermsDigest: null })]).toEqual(["recorded", "recorded", "recorded"]);
  const award = submissionView(submissions, "s1");
  expect([award.state, award.cashAvailableChangeMinor, stage()]).toEqual(["conditional_award", "0", "awarded"]);
  // The award's terms bring a duty with a date, an owner and an independent reviewer.
  const duty = { id: "o1", submissionId: "s1", termsDigest: hash("f"), clause: "Deliver m1", kind: "milestone", milestoneId: "m1", dueOn: "2027-09-01", timeZone: "America/Toronto", ownerId: "analyst", reviewerId: "controller", requiredEvidence: ["study"] } as AwardObligation;
  expect([checkObligations([duty], "s1", award, null, application), checkObligations([duty], "s1", award, hash("f"), application)]).toEqual([["terms_not_accepted"], []]);
  const proven = recordObligation([duty], [], { id: "e1", obligationId: "o1", actorId: "analyst", on: "2027-08-20", kind: "evidence", evidenceId: "study", sha256: hash("8"), occurredOn: "2027-08-20" }).events;
  expect([obligationStates([duty], [], "2027-09-02T12:00:00Z")[0]!.state, obligationStates([duty], proven, "2027-09-02T12:00:00Z")[0]!.state]).toEqual(["overdue", "in_review"]);

  // 6. The scale error is found. Everything built on it is held, and the control project is not.
  const reportDigest = (await renderPackage(report)).manifestDigest;
  const node = (id: string, kind: DependencyNode["kind"], artifactDigest: string, dependsOn: string[] = [], projectId = "project-1"): DependencyNode => ({ id, kind, projectId, artifactDigest, dependsOn });
  const nodes = [node("ledger", "source", hash("1")), node("run", "run", wrongRun, ["ledger"]), node("report", "report", reportDigest, ["run"]), node("bank-copy", "recipient_copy", copy.copyDigest, ["report"]), node("monthly", "schedule", key, ["report"]), node("gap", "run", wrongGap.calculationSha256, ["run"]), node("application", "application", packageDigest, ["gap"]),
    node("ledger-2", "source", hash("2"), [], "control"), node("run-2", "run", hash("3"), ["ledger-2"], "control")];
  const error = { id: "case-1", originId: "ledger", cause: "source_error" as const, occurredAt: day("02"), discoveredAt: day("27"), containedAt: day("27", "13"), materiality: "material" as const, authorityId: "controller", notify: true, notifyReason: "Closing cash was overstated" };
  const { holds, minutesToContainment } = assessError(error, nodes);
  expect([holds.map(h => h.nodeId), minutesToContainment]).toEqual([["ledger", "application", "bank-copy", "gap", "monthly", "report", "run"], 60]);

  // 7. The corrected run matches the total stated before the upload was ever parsed.
  const rightRun: string = runs.corrected.cashRun.runSha256, right = figuresOf(runs.corrected), fixed = buildProjection(definition, right, [await review(rightRun, day("28"))], day("28", "13")), fixedDigest = (await renderPackage(fixed)).manifestDigest;
  expect(fixed.sections[0]!.total).toBe(String(upload.expected.totals.USD.closing_cash));
  const correct = (nodeId: string, originalDigest: string, revisedDigest: string) => issueCorrection({ caseId: "case-1", nodeId, originalDigest, revisedDigest, reason: "Source scale error", preparedBy: "analyst", approvedBy: "controller", approvedAt: day("28", "14"), changes: [{ figureId: "closing", currency: "USD", originalMinor: report.sections[0]!.total!, revisedMinor: fixed.sections[0]!.total! }], originalDecision: "Defer borrowing", revisedDecision: "Reopen the decision" }, holds);
  const rightGap = (runs.corrected as Run).fundingGap;
  const corrections = [await correct("run", wrongRun, rightRun), await correct("gap", wrongGap.calculationSha256, rightGap.calculationSha256), await correct("report", reportDigest, fixedDigest)];
  expect(corrections[2]!.deltas).toEqual([{ figureId: "closing", currency: "USD", deltaMinor: "-854910" }]);
  expect([currentAccess(holds, corrections, "report", reportDigest).status, currentAccess(holds, corrections, "report", fixedDigest).status, currentAccess(holds, corrections, "monthly", key).status, currentAccess(holds, corrections, "run-2", hash("3")).status]).toEqual(["superseded", "corrected", "held", "current"]);

  // The error had hidden most of the need. The old application stops, and a new one needs its own approval.
  const nowLive = [rightRun, planRun], later = { now: "2027-03-01T00:00:00Z", readableProjectIds: ["project-1"], currentRunDigests: nowLive };
  expect(gapCoverage(rightGap, "500000", "2027-02-20")).toMatchObject({ needMinor: "1005010", remainingMinor: "505010" });
  expect(await exportApplication(application, approval, notice, { ...later, fundingGap: wrongGap })).toEqual({ exported: false, reasons: ["gap_source_not_current:cash-13-week"] });
  const amended = { ...application, id: "app-2", fundingGapRunDigest: rightGap.calculationSha256 };
  expect(await exportApplication(amended, approval, notice, { ...later, fundingGap: rightGap })).toEqual({ exported: false, reasons: ["approval_for_another_package"] });
  expect((await exportApplication(amended, { ...approval, packageDigest: (await previewApplication(amended)).packageDigest, at: day("28", "15") }, notice, { ...later, fundingGap: rightGap })).exported).toBe(true);
  // The scheduled issue stops for the reader who already opened it, and its correction is a second issue.
  const recalled = withdrawApproval(sent, key, 1, day("27", "14"), "Source scale error").ledger;
  expect([openCopy(sent, key, 1, "cfo", day("27", "15"), true).result, openCopy(recalled, key, 1, "cfo", day("27", "15"), true).result]).toEqual(["opened", "approval_withdrawn"]);
  const reissued = (await generate(correctIssue(recalled, key, "Source scale error").ledger, schedule, "2027-02", { ...facts, attemptId: "a3", now: day("28", "15"), outputDigest: fixedDigest })).ledger;
  expect(deliver(reissued, schedule, key, 2, day("28", "16"), cfo, true).result).toBe("approval_required");
  expect(deliver(approveIssue(reissued, key, 2, fixedDigest).ledger, schedule, key, 2, day("28", "16"), cfo, true).ledger.issues.map(i => [i.number, i.corrects, i.deliveries[0]?.state])).toEqual([[1, null, "available"], [2, 1, "available"]]);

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

  // 10. A deletion request removes the upload and all that came from it. A hold delays it, and a restored backup does not undo it.
  const rules = ownerRetentionPolicy({ confidential_financial: ["compute"] }), projects = [{ tenantId: "org-1", id: "project-1", endedAt: null }, { tenantId: "org-1", id: "control", endedAt: "2027-01-01T00:00:00Z" }];
  const stored = (id: string, contentDigest: string, derivedFrom: string[] = [], projectId = "project-1") => ({ id, tenantId: "org-1", projectId, classId: "confidential_financial", createdAt: day("01"), contentDigest, content: `PRIVATE-${id}`, derivedFrom });
  const backup = [stored("upload", runs.asSupplied.cashRun.inputSha256), stored("run", wrongRun, ["upload"]), stored("report", reportDigest, ["run"]), stored("application", packageDigest, ["run"]), stored("run-2", hash("3"), [], "control")], vault = openVault(backup);
  const wish = [{ id: "q1", tenantId: "org-1", recordId: "upload", requestedBy: "owner", at: day("28") }], when = "2027-03-01T00:00:00Z";
  const hold = { id: "h1", tenantId: "org-1", recordId: "report", authorityId: "counsel", reason: "Open correction", placedAt: day("28"), releasedAt: null };
  expect(planRetention(vault, rules, [hold], wish, when, projects).steps.map(s => s.action)).toEqual(["blocked", "blocked", "blocked", "blocked"]);
  const after = applyRetention(vault, planRetention(vault, rules, [{ ...hold, releasedAt: when }], wish, when, projects));
  const gone = (v: typeof after) => ["upload", "run", "report", "application"].map(id => readRecord(v, "org-1", id).status);
  expect(gone(after)).toEqual(Array(4).fill("record_deleted"));
  const restored = restoreBackup(backup, after.tombstones, after.audit);
  expect([gone(restored), readRecord(restored, "org-1", "run-2").status]).toEqual([Array(4).fill("record_deleted"), "available"]);
  expect(readRecord(restored, "org-1", "report")).toEqual({ status: "record_deleted", contentDigest: reportDigest });
  expect(JSON.stringify(restored)).not.toMatch(/PRIVATE-(upload|run"|report|application)/);
  // The control project ended on 1 January, so its record goes 90 days later without a request.
  const due = (at: string) => planRetention(restored, rules, [], [], at, projects).steps.map(s => `${s.recordId}:${s.action}`);
  expect([due("2027-03-31T23:59:59Z"), due("2027-04-01T00:00:00Z")]).toEqual([[], ["run-2:delete"]]);
  // The audit file and the digest it was issued under still verify without the deleted content.
  expect((await verifyExport(trail.manifest, trail.rows, trail.manifestDigest)).ok).toBe(true);
});

it("stops the same journey when a right or a decision is withdrawn", async () => {
  const { cashRun } = runs.corrected as Run, run = cashRun.runSha256, approved = await review(run, day("03"));
  const copy = await prepareCopy(buildProjection(definition, figuresOf(runs.corrected), [approved], day("04")), figuresOf(runs.corrected), { revision: "d1", recipientId: "bank-1", audience: "board", purpose: "credit-review", expiresAt: "2027-06-01T00:00:00Z", allowedFigureIds: ["closing"], minimumContributors: 5 }, day("04"));
  if (copy.status !== "prepared") throw new Error(copy.reason);
  const copyReview = await review(copy.copyDigest, day("04")), bank = grantCopy(copy, copyReview, "grant-1", day("05"));
  const read = (now: string, change: object = {}, grantChange: object = {}) => readCopy(copy, { ...bank, ...grantChange }, { recipientId: "bank-1", purpose: "credit-review", now }, { copyReview, sourceReviews: [approved], sourcePermitted: true, ...change }).log.outcome;
  expect(read(day("06"))).toBe("served");

  // The supplier withdraws external reporting. Internal work continues, and the earlier permission is not reused.
  const permission = await issuePermission(ask({ operation: "external_reporting", recipientId: "bank-1" }), [terms]);
  const revised: ProviderTerms = { ...terms, revision: 2, recordedAt: day("07"), grants: { ...terms.grants, external_reporting: grant({ state: "denied" }) } };
  expect([recheckPermission(permission, [terms, revised], day("06")).deliver, recheckPermission(permission, [terms, revised], day("08"))]).toMatchObject([true, { deliver: false, amended: true, action: "hold", decision: { reasons: ["permission_denied:external_reporting"] } }]);
  expect(decidePermission(ask({ evaluatedAt: day("08") }), [terms, revised]).outcome).toBe("permitted");
  expect(read(day("08"), { sourcePermitted: recheckPermission(permission, [terms, revised], day("08")).deliver })).toBe("source_not_permitted");

  // The reviewer changes their mind about the run. Every later read of the copy stops, and the first approval stays in the history.
  const retracted = recordReview(approved, { id: "d2", kind: "retract", at: day("09"), actorId: "controller", grantId: "g1" }).record;
  expect([read(day("09"), { sourceReviews: [retracted] }), retracted.events.map(e => e.kind)]).toEqual(["run_approval_lapsed", ["decide", "retract"]]);
  expect(buildProjection(definition, figuresOf(runs.corrected), [retracted], day("09")).label).toBe("DRAFT");
  expect([read(day("10"), {}, { revokedAt: day("10") }), read("2027-06-01T00:00:00Z")]).toEqual(["revoked", "expired"]);
});
