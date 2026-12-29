import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { BoundVersion, exportApplication, fundingTotals, previewApplication, previewImport, recordSubmission, recordWork, saveOffer, startWork, submissionState, submissionView, verifyApplicationFile,
  type Application, type FundingOffer, type SubmissionEvent, type WorkLog } from "./funding-workflow";

const hash = (c: string) => c.repeat(64);
const bounty = (change = {}): FundingOffer => ({ id: "offer-1", type: "task_bounty", claimRule: "exclusive", projectId: "project-1", revision: 1, origin: "entered", sponsorId: "sponsor", purpose: "Fictional calibration check", deliverables: ["A tested reader"], rights: "Sponsor may use; author keeps copyright",
  amount: { currency: "USD", minor: "500000" }, minorDigits: 2, evaluationRules: "Matches the held-out key", milestones: [{ id: "m1", dueOn: "2027-04-01" }], reviewerId: "reviewer", maintenanceOwnerId: "maintainer", withdrawalTerms: "Before a claim", disputeTerms: "Second reviewer", invitedContributorIds: ["dev-1", "dev-2"], ...change }) as FundingOffer;

describe("offers", () => {
  const request = { projectId: "project-1", expectedRevision: 0, editableProjectIds: ["project-1", "project-1-copy"] };
  it("saves only the previewed terms to the chosen project", async () => {
    const { previewDigest } = await previewImport(bounty());
    const saved = await saveOffer(null, bounty(), { ...request, previewDigest });
    const refuse = async (input: FundingOffer, change: object, message: string, current: typeof saved | null = null) =>
      expect(saveOffer(current, input, { ...request, previewDigest: (await previewImport(input)).previewDigest, ...change })).rejects.toThrow(message);
    await refuse(bounty(), { previewDigest: hash("0") }, "preview_changed");
    await refuse(bounty(), { projectId: "project-1-copy" }, "project_mismatch");
    await refuse(bounty(), { editableProjectIds: [] }, "not_found");
    await refuse(bounty({ purpose: "Second editor" }), {}, "revision_conflict", saved);
    await refuse(bounty({ revision: 2, id: "offer-2" }), { expectedRevision: 1 }, "offer_mismatch", saved);
    const next = bounty({ revision: 2, purpose: "Clearer" });
    const second = await saveOffer(saved, next, { ...request, expectedRevision: 1, previewDigest: (await previewImport(next)).previewDigest });
    expect(second.history.map(o => o.purpose)).toEqual(["Fictional calibration check", "Clearer"]);
  });

  it("never imports a fixture and keeps roles apart", async () => {
    await expect(previewImport(bounty({ origin: "fixture" }))).rejects.toThrow("fixture_not_importable");
    for (const change of [{ reviewerId: "sponsor" }, { reviewerId: "dev-1" }, { sponsorId: "dev-1" }, { type: "research_sponsorship" }]) await expect(previewImport(bounty(change))).rejects.toThrow();
  });
});

describe("work", () => {
  let log: WorkLog;
  const send = (kind: string, actorId: string, change: object = {}) => { const next = recordWork(log, { id: `${kind}-${actorId}-${log.events.length}`, kind, actorId, ...change }); log = next.log; return next.result; };
  const submit = (actorId: string, id: string) => send("submit", actorId, { id, artifactDigest: hash("a"), testEvidenceDigest: hash("b"), ownershipTerms: "Author keeps copyright", bound: { kind: "model_version", id: "m", version: "1", digest: hash("c") } });
  const decide = (submissionId: string, decision = "accept", change = {}) => send("decide", "reviewer", { submissionId, decision, rationale: "Checked", conflict: null, ...change });

  it("gives an exclusive task to one of two concurrent claims", () => {
    log = startWork(bounty());
    expect([send("claim", "stranger"), send("claim", "dev-1"), send("claim", "dev-2"), submit("dev-2", "s2")]).toEqual(["not_invited", "recorded", "claimed_by_another", "not_claimed"]);
    expect([send("release", "dev-1"), send("claim", "dev-2")]).toEqual(["recorded", "recorded"]);
    log = startWork(bounty({ claimRule: "competition" }));
    expect([send("claim", "dev-1"), send("claim", "dev-2"), submit("dev-1", "s1"), submit("dev-2", "s2"), decide("s1"), decide("s2")]).toEqual(["recorded", "recorded", "recorded", "recorded", "recorded", "already_accepted"]);
  });

  it("keeps the submission through rejection, dispute and acceptance", () => {
    log = startWork(bounty()); send("claim", "dev-1"); submit("dev-1", "s1");
    expect(send("decide", "sponsor", { submissionId: "s1", decision: "accept", rationale: "x", conflict: null })).toBe("not_permitted");
    expect(decide("s1", "accept", { conflict: "Co-author" })).toBe("reviewer_conflicted");
    expect(send("dispute", "dev-1", { submissionId: "s1", ground: "decision", rationale: "x" })).toBe("nothing_to_dispute");
    expect([decide("s1", "reject"), decide("s1")]).toEqual(["recorded", "already_decided"]);
    expect(send("dispute", "dev-2", { submissionId: "s1", ground: "decision", rationale: "x" })).toBe("not_permitted");
    expect(send("dispute", "dev-1", { submissionId: "s1", ground: "decision", rationale: "Wrong key used" })).toBe("recorded");
    expect(submissionState(log, "s1")).toBe("disputed");
    expect(decide("s1")).toBe("other_reviewer_required");
    expect(send("name_reviewer", "sponsor", { reviewerId: "second", reason: "The dispute" })).toBe("recorded");
    expect(decide("s1")).toBe("not_permitted");
    expect(send("decide", "second", { submissionId: "s1", decision: "accept", rationale: "The key was right", conflict: null })).toBe("recorded");
    expect(send("dispute", "dev-2", { submissionId: "s1", ground: "rights", rationale: "Contains my code" })).toBe("recorded");
    expect(submissionState(log, "s1")).toBe("disputed");
    expect(log.events.find(e => e.kind === "submit")).toMatchObject({ artifactDigest: hash("a") });
    expect(send("hand_over", "sponsor", { successorId: "next", reason: "Leaving" })).toBe("not_permitted");
    expect(send("hand_over", "maintainer", { successorId: "next", reason: "Leaving" })).toBe("recorded");
    expect(log.maintenanceOwnerId).toBe("next");
    const forLost = (lost: string[]) => recordWork(log, { id: "left", kind: "hand_over", actorId: "sponsor", successorId: "third", reason: "Left" }, new Set(lost)).result;
    expect([forLost(["maintainer"]), forLost(["next"])]).toEqual(["not_permitted", "recorded"]);
  });

  it("replaces a reviewer only for a reason, and frees a claim only of somebody who left", () => {
    log = startWork(bounty()); send("claim", "dev-1"); submit("dev-1", "s1");
    const name = (reviewerId: string, lost: string[] = []) => { const next = recordWork(log, { id: `n-${log.events.length}`, kind: "name_reviewer", actorId: "sponsor", reviewerId, reason: "x" }, new Set(lost)); log = next.log; return next.result; };
    expect([name("second"), name("dev-2"), name("sponsor"), name("reviewer")]).toEqual(["reviewer_stays", "reviewer_not_independent", "reviewer_not_independent", "reviewer_not_independent"]);
    expect([send("declare_conflict", "dev-1", { reason: "x" }), send("declare_conflict", "reviewer", { reason: "Worked with the author" }), decide("s1")]).toEqual(["not_permitted", "recorded", "reviewer_conflicted"]);
    expect([name("second"), name("reviewer", ["second"]), name("third", ["second"])]).toEqual(["recorded", "reviewer_conflicted", "recorded"]);
    const free = (lost: string[]) => recordWork(log, { id: "free", kind: "free_claim", actorId: "sponsor", holderId: "dev-1", reason: "Left" }, new Set(lost));
    expect([free([]).result, free(["dev-1"]).result]).toEqual(["holder_still_works", "recorded"]);
    log = free(["dev-1"]).log; expect(send("claim", "dev-2")).toBe("recorded");
  });

  it("lets a sponsor withdraw an offer only while nobody works on it", () => {
    log = startWork(bounty()); send("claim", "dev-1");
    expect([send("withdraw", "dev-1", { reason: "x" }), send("withdraw", "sponsor", { reason: "x" }), send("release", "dev-1"), send("withdraw", "sponsor", { reason: "No budget" }), send("claim", "dev-2")]).toEqual(["not_permitted", "work_in_progress", "recorded", "recorded", "offer_withdrawn"]);
  });

  it("keeps requested, documented and received amounts apart", () => {
    const row = (kind: string, id: string, minor: string, change = {}) => ({ kind, id, currency: "USD", minor, ...change });
    const records = [row("requested", "r1", "500000"), row("commitment", "c1", "300000", { documentDigest: hash("d") }), row("requested", "r2", "100", { currency: "CAD" })];
    expect(fundingTotals(records)).toEqual([{ currency: "CAD", requestedMinor: "100", documentedCommitmentMinor: "0", evidencedReceiptMinor: "0" }, { currency: "USD", requestedMinor: "500000", documentedCommitmentMinor: "300000", evidencedReceiptMinor: "0" }]);
    expect(() => fundingTotals([row("receipt", "x", "1")])).toThrow();
    expect(() => fundingTotals([records[0], records[0]])).toThrow("record_duplicate");
  });
});

/** What the Python reference returned for its own fictional project. Its test keeps this file current. */
const gap = JSON.parse(readFileSync(new URL("../../../../services/quant-engine/tests/fixtures/project-funding-gap.expected.json", import.meta.url), "utf8"));
const application = (change: Partial<Application> = {}): Application => ({ id: "app-1", projectId: gap.sources.dated.projectId, applicantId: "institute", preparedBy: "preparer", audienceId: "fictional-agency", notice: { id: "notice-1", revision: "r1" }, fundingGapRunDigest: gap.calculationSha256, requested: { currency: "USD", minor: "10000000" }, matchMinor: "2500000",
  budget: [{ id: "staff", label: "Research staff", minor: "7000000", funding: "requested", confidential: false }, { id: "vendor-a", label: "RESTRICTED vendor A", minor: "2000000", funding: "requested", confidential: true }, { id: "vendor-b", label: "RESTRICTED vendor B", minor: "1000000", funding: "requested", confidential: true }, { id: "lab", label: "Laboratory time", minor: "2500000", funding: "match", confidential: false }],
  milestones: [{ id: "m1", dueOn: "2027-09-01" }], claims: [{ id: "c1", text: "The funding gap opens in June.", sourceDigest: hash("2"), ownerId: "finance", disclosure: "permitted", generated: true, reviewed: true }, { id: "c2", text: "RESTRICTED licence text", sourceDigest: hash("3"), ownerId: "finance", disclosure: "unlicensed", generated: false, reviewed: true }],
  attachments: [{ id: "plan", sha256: hash("4"), disclosure: "permitted" }, { id: "RESTRICTED-payroll", sha256: hash("5"), disclosure: "confidential" }], requiredAttachmentIds: ["plan"], ...change });
const now = "2027-03-01T00:00:00Z", context = { now, readableProjectIds: [gap.sources.dated.projectId as string], fundingGap: gap as unknown, currentRunDigests: [gap.sources.dated.artifactSha256, gap.sources.monthly.artifactSha256] as string[] };
const notice = (change = {}) => ({ id: "notice-1", revision: "r1", state: "open", deadline: "2027-03-15T17:00:00Z", currency: "USD", ceilingMinor: "10000000", ...change });
const approve = async (a = application(), change = {}) => ({ packageDigest: (await previewApplication(a)).packageDigest, reviewerId: "reviewer", grantFrom: "2027-01-01T00:00:00Z", grantUntil: "2027-04-01T00:00:00Z", decision: "approve", conditions: [], dissent: ["Timeline is tight"], at: "2027-02-20T00:00:00Z", ...change });

describe("application package", () => {
  it("reconciles redacted totals and carries no restricted text", async () => {
    const result = await exportApplication(application(), await approve(), notice(), context);
    if (!result.exported) throw new Error(result.reasons.join());
    expect(result.bytes).not.toContain("RESTRICTED");
    const file = JSON.parse(result.bytes);
    expect(file.budget).toEqual([{ label: "Research staff", minor: "7000000", funding: "requested" }, { label: "Other project costs", minor: "3000000", funding: "requested" }, { label: "Laboratory time", minor: "2500000", funding: "match" }]);
    expect(result.dissent).toEqual(["Timeline is tight"]);
    expect(await verifyApplicationFile(result.bytes, result.packageDigest)).toBe(true);
    for (const bytes of [result.bytes.replace("7000000", "7000001"), `${result.bytes} `, "{"]) expect(await verifyApplicationFile(bytes, result.packageDigest)).toBe(false);
    expect(JSON.stringify(result)).not.toMatch(/submitted/);
  });

  it.each([
    [{ requested: { currency: "USD", minor: "10000001" } }, "budget_does_not_match_request"], [{ matchMinor: "1" }, "budget_does_not_match_contribution"], [{ attachments: [] }, "attachment_missing:plan"],
    [{ claims: [{ ...application().claims[0]!, sourceDigest: null }] }, "claim_unsupported:c1"], [{ claims: [{ ...application().claims[0]!, reviewed: false }] }, "claim_unreviewed_draft:c1"],
    [{ budget: application().budget.map(b => b.id === "vendor-b" ? { ...b, confidential: false } : b) }, "confidential_line_exposed:vendor-a"],
  ] as [Partial<Application>, string][])("reports %o", async (change, problem) => {
    expect((await previewApplication(application(change))).problems).toEqual([problem]);
    expect(await exportApplication(application(change), await approve(application(change)), notice({ ceilingMinor: "99999999" }), context)).toEqual({ exported: false, reasons: [problem] });
  });

  it.each([
    [{}, { ceilingMinor: "9999999" }, "above_notice_ceiling"], [{}, { revision: "r2" }, "notice_changed"], [{}, { state: "closed" }, "notice_not_open"], [{}, { deadline: now }, "deadline_passed"], [{}, { currency: "EUR" }, "notice_currency_mismatch"],
    [{ grantUntil: now }, {}, "reviewer_grant_inactive"], [{ at: "2027-03-01T00:00:01Z" }, {}, "reviewer_grant_inactive"], [{ grantFrom: "2027-02-20T00:00:01Z" }, {}, "reviewer_grant_inactive"], [{ reviewerId: "preparer" }, {}, "approval_not_independent"], [{ decision: "reject" }, {}, "not_approved"], [{ conditions: [{ id: "k", dueAt: now, met: false }] }, {}, "condition_outstanding"], [{ packageDigest: hash("0") }, {}, "approval_for_another_package"],
  ])("refuses export with approval %o and notice %o", async (approval, n, reason) => {
    expect(await exportApplication(application(), await approve(application(), approval), notice(n), context)).toEqual({ exported: false, reasons: [reason] });
  });

  it("refuses two parts with the same id", async () => {
    const a = application();
    for (const twice of [{ milestones: [...a.milestones, ...a.milestones] }, { budget: [...a.budget, a.budget[0]!] }, { claims: [...a.claims, a.claims[0]!] }, { attachments: [...a.attachments, a.attachments[0]!] }])
      await expect(previewApplication({ ...a, ...twice })).rejects.toThrow("ids must be unique");
  });

  it("invalidates the approval when any reviewed part changes and hides a project that was lost", async () => {
    const approval = await approve(), a = application();
    for (const change of [{ audienceId: "other" }, { milestones: [{ id: "m1", dueOn: "2027-10-01" }] }, { attachments: [{ ...a.attachments[0]!, sha256: hash("9") }] }])
      expect(await exportApplication({ ...a, ...change }, approval, notice(), context)).toEqual({ exported: false, reasons: ["approval_for_another_package"] });
    expect(await exportApplication(a, approval, notice(), { ...context, readableProjectIds: [] })).toEqual({ exported: false, reasons: ["not_found"] });
  });
});

describe("source evidence", () => {
  const refused = async (change: object, a = application()) => { const r = await exportApplication(a, await approve(a), notice(), { ...context, ...change }); return r.exported ? [] : r.reasons; };
  it("needs the exact calculation, for this project and currency", async () => {
    expect(await refused({ fundingGap: null })).toEqual(["gap_missing"]);
    expect(await refused({ fundingGap: { ...gap, reserveMinor: "1" } })).toEqual(["gap_changed"]);
    expect(await refused({}, application({ fundingGapRunDigest: hash("9") }))).toEqual(["gap_for_another_calculation"]);
    expect(await refused({ readableProjectIds: ["project-2"] }, application({ projectId: "project-2" }))).toEqual(["gap_for_another_project"]);
    expect(await refused({}, application({ requested: { currency: "CAD", minor: "10000000" } }))).toEqual(["gap_currency_mismatch", "notice_currency_mismatch"]);
  });
  it("stops when either source run is corrected or its approval is withdrawn", async () => {
    expect(await refused({ currentRunDigests: [gap.sources.dated.artifactSha256] })).toEqual(["gap_source_not_current:synthetic-24-month"]);
    expect(await refused({ currentRunDigests: [] })).toEqual(["gap_source_not_current:synthetic-13-week", "gap_source_not_current:synthetic-24-month"]);
  });
});

describe("submissions", () => {
  const exportedAt = "2027-03-02T00:00:00Z", exports = [{ packageDigest: hash("a"), noticeRevision: "r1", exportedAt }, { packageDigest: hash("b"), noticeRevision: "r1", exportedAt }], portals = ["https://portal.example.invalid/apply"];
  let events: readonly SubmissionEvent[], n = 0;
  const send = (kind: string, change: object = {}) => { const next = recordSubmission(events, { id: `e${++n}`, kind, actorId: "preparer", recordedAt: "2027-03-05T00:00:00Z", submissionId: "s1", externalReference: "REF-1", evidenceDigest: hash("e"), occurredAt: "2027-03-02T10:00:00Z", sourceTimeZone: "America/New_York", ...change }, exports, portals); events = next.events; return next.result; };
  const state = (change = {}) => send("submission_stated", { packageDigest: hash("a"), noticeRevision: "r1", replaces: null, ...change });
  const acknowledge = (change = {}) => send("acknowledgment_checked", { actorId: "reviewer", packageDigest: hash("a"), matches: true, discrepancy: null, ...change });
  const award = (change = {}) => send("award_recorded", { amount: { currency: "USD", minor: "8000000" }, restrictions: ["Research only"], outstandingConditions: ["Signed terms"], acceptedTermsDigest: null, ...change });
  const amend = (change = {}) => send("award_amended", { amount: { currency: "USD", minor: "8000000" }, outstandingConditions: [], acceptedTermsDigest: hash("f"), ...change });
  const view = (id = "s1") => submissionView(events, id);
  const start = () => { events = []; };

  it("keeps a visit, a statement and a checked acknowledgment apart", () => {
    start();
    const visit = (portalUrl: string) => { const r = recordSubmission(events, { id: `v${++n}`, kind: "portal_visited", actorId: "preparer", recordedAt: now, submissionId: "s1", portalUrl }, exports, portals); events = r.events; return r.result; };
    expect([visit(`${portals[0]}?project=1`), visit("https://other.example.invalid/"), visit(portals[0]!)]).toEqual(["portal_not_approved", "portal_not_approved", "recorded"]);
    expect(view()).toMatchObject({ state: "none", portalVisited: true, next: "preparer" });
    const tagged = `${portals[0]}?ref=gefi`;
    expect(recordSubmission(events, { id: "tagged", kind: "portal_visited", actorId: "preparer", recordedAt: now, submissionId: "s1", portalUrl: tagged }, exports, [tagged]).result).toBe("portal_not_approved");
    expect([state({ packageDigest: hash("c") }), state({ occurredAt: "2027-03-06T00:00:00Z" }), state(), state()]).toEqual(["package_not_exported", "event_in_future", "recorded", "already_submitted"]);
    expect(view()).toMatchObject({ state: "submission_stated", next: "reviewer" });
    expect(award()).toBe("not_allowed_from_submission_stated");
    expect([acknowledge({ actorId: "preparer" }), acknowledge({ externalReference: "REF-2" }), acknowledge({ externalReference: "REF-2", matches: false, discrepancy: "Reference differs" })]).toEqual(["check_not_independent", "check_inconsistent", "recorded"]);
    expect(view()).toMatchObject({ state: "discrepancy", next: "preparer" });
    expect([acknowledge(), acknowledge({ evidenceDigest: hash("7") })]).toEqual(["receipt_already_recorded", "recorded"]);
    expect(view().state).toBe("acknowledged");
    // A receipt that contradicts the acknowledged one has to be settled before an award.
    expect([acknowledge({ evidenceDigest: hash("8"), packageDigest: hash("b") }), acknowledge({ evidenceDigest: hash("8"), packageDigest: hash("b"), matches: false, discrepancy: "Another package" }), award()]).toEqual(["check_inconsistent", "recorded", "not_allowed_from_discrepancy"]);
    expect(view()).toMatchObject({ state: "discrepancy", lateReceipt: false });
  });

  it("checks when and where a submission was made", () => {
    start();
    expect([state({ occurredAt: "2027-03-01T23:59:59Z" }), state({ noticeRevision: "r2" })]).toEqual(["submitted_before_export", "package_not_exported"]);
    expect(() => state({ sourceTimeZone: "Not/AZone" })).toThrow("unknown time zone");
    expect(state({ occurredAt: exportedAt })).toBe("recorded");
  });

  it("records one award, apart from the request and from cash", () => {
    start(); state(); acknowledge();
    expect(award({ externalReference: "REF-2" })).toBe("reference_mismatch");
    expect([award(), award(), send("declined")]).toEqual(["recorded", "not_allowed_from_conditional_award", "not_allowed_from_conditional_award"]);
    expect(view()).toMatchObject({ state: "conditional_award", award: { currency: "USD", minor: "8000000", restrictions: ["Research only"] }, cashAvailableChangeMinor: "0", next: "finance_owner" });
    expect(amend()).toBe("recorded");
    expect(view()).toMatchObject({ state: "confirmed_award", cashAvailableChangeMinor: "0" });
    expect(amend({ amount: { currency: "USD", minor: "9000000" } })).toBe("recorded");
    expect(view()).toMatchObject({ state: "award_disputed", award: { minor: "8000000" }, next: "reviewer" });
    expect(amend()).toBe("not_allowed_from_award_disputed");
  });

  it("links one changed resubmission to a returned application", () => {
    start(); state(); acknowledge();
    const again = (change = {}) => state({ submissionId: "s2", packageDigest: hash("b"), replaces: "s1", ...change });
    expect(again()).toBe("resubmission_not_open");
    expect(send("returned_for_changes")).toBe("recorded");
    expect([again({ packageDigest: hash("a") }), state({ submissionId: "s2" }), again(), again({ submissionId: "s3" })]).toEqual(["resubmission_unchanged", "package_already_submitted", "recorded", "already_resubmitted"]);
    expect([view("s1").state, view("s2").state]).toEqual(["returned_for_changes", "submission_stated"]);
  });

  it("does not let a second, unlinked submission hide the first", () => {
    start(); state(); acknowledge(); award();
    expect(state({ submissionId: "s2", packageDigest: hash("b") })).toBe("earlier_submission_not_named");
    start(); state(); acknowledge(); send("returned_for_changes");
    expect(state({ submissionId: "s2", packageDigest: hash("b") })).toBe("earlier_submission_not_named");
  });

  it("keeps a late receipt from reviving a withdrawal", () => {
    start(); state();
    expect([send("withdrawn"), acknowledge(), award()]).toEqual(["recorded", "recorded", "not_allowed_from_withdrawn"]);
    expect(view()).toMatchObject({ state: "withdrawn", lateReceipt: true, award: null });
    const first = events[0]!;
    expect(recordSubmission(events, first, exports, portals).result).toBe("duplicate");
    expect(recordSubmission(events, { ...first, actorId: "other" }, exports, portals).result).toBe("event_id_conflict");
    expect(send("declined", { submissionId: "absent" })).toBe("submission_unknown");
  });
});

describe("the version a deliverable belongs to", () => {
  it("can be a dataset, whose names contain colons, and never text with a space or a line break", () => {
    const bound = { kind: "dataset_version", id: "treasury:ledger", version: "treasury:snapshot-1", digest: "a".repeat(64) };
    expect(BoundVersion.parse(bound)).toEqual(bound);
    for (const id of ["", "a b", "a\nb", "a".repeat(257)]) expect(BoundVersion.safeParse({ ...bound, id }).success, id).toBe(false);
  });
});
