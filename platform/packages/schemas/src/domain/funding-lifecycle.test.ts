import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { checkObligations, fundingStage, gapCoverage, obligationStates, recordObligation, type AwardObligation, type ObligationEvent } from "./funding-lifecycle";
import type { SubmissionView } from "./funding-workflow";

const hash = (c: string) => c.repeat(64);
const gap = JSON.parse(readFileSync(new URL("../../../../services/quant-engine/tests/fixtures/project-funding-gap.expected.json", import.meta.url), "utf8"));
const view = (state: SubmissionView["state"]): SubmissionView => ({ submissionId: "s1", state, portalVisited: false, lateReceipt: false, award: null, next: "none", cashAvailableChangeMinor: "0" });

describe("coverage", () => {
  it("covers USD 45,000 only in full and before the breach day", () => {
    const cover = (minor: string, on: string | null) => { const c = gapCoverage(gap, minor, on); return [c.timing, c.remainingMinor]; };
    expect(gapCoverage(gap, "4500000", "2027-01-31")).toEqual({ needMinor: "4500000", firstBreachOn: "2027-02-01", timing: "before_breach", remainingMinor: "0" });
    expect([cover("4500001", "2027-01-31"), cover("4499999", "2027-01-31"), cover("4500000", "2027-02-01"), cover("99999999", "2027-02-02"), cover("4500000", null)]).toEqual([["before_breach", "0"], ["before_breach", "1"], ["after_breach", "4500000"], ["after_breach", "4500000"], ["unknown", "4500000"]]);
    expect(gapCoverage({ ...gap, base: { ...gap.base, firstReserveBreach: null, minimumTimelyContributionMinor: "0" } }, "1", "2027-01-31")).toMatchObject({ timing: "no_gap", remainingMinor: "0" });
  });
});

describe("stage", () => {
  const stage = (state: SubmissionView["state"] | null, approvalReasons: string[] = [], withdrawnAt: string | null = null) => { const s = fundingStage({ approvalReasons, withdrawnAt, submission: state && view(state) }); return `${s.stage}:${s.detail}`; };
  it("keeps draft, approved, submitted, awarded, rejected and withdrawn apart", () => {
    expect([stage(null, ["not_approved"]), stage(null), stage("none"), stage("submission_stated"), stage("discrepancy"), stage("acknowledged"), stage("returned_for_changes"), stage("conditional_award"), stage("confirmed_award"), stage("award_disputed"), stage("declined"), stage("withdrawn")]).toEqual([
      "draft:not_approved", "approved:ready_for_a_person_to_submit", "approved:ready_for_a_person_to_submit", "submitted:submission_stated", "submitted:discrepancy", "submitted:acknowledged", "draft:returned_by_funder",
      "awarded:conditional_award", "awarded:confirmed_award", "awarded:award_disputed", "rejected:declined_by_funder", "withdrawn:withdrawn_after_submission"]);
  });
  it("does not let a lapsed approval or an internal decision hide a submission", () => {
    expect([stage("submission_stated", ["deadline_passed"]), stage("submission_stated", [], "2027-03-01T00:00:00Z"), stage(null, [], "2027-03-01T00:00:00Z"), stage(null, ["gap_changed"])]).toEqual(["submitted:submission_stated", "submitted:submission_stated", "withdrawn:withdrawn_before_submission", "draft:gap_changed"]);
  });
});

describe("obligations", () => {
  const terms = hash("f"), preview = { milestones: [{ id: "m1", dueOn: "2027-09-01" }] };
  const milestone = { id: "o1", submissionId: "s1", termsDigest: terms, clause: "Deliver the pilot study", kind: "milestone", milestoneId: "m1", dueOn: "2027-09-01", timeZone: "America/New_York", ownerId: "owner", reviewerId: "reviewer", requiredEvidence: ["report", "data"] } as AwardObligation;
  const report = { ...milestone, id: "o2", kind: "report", milestoneId: null, clause: "Financial report", dueOn: "2027-08-01", requiredEvidence: ["statement"] } as AwardObligation;
  const all = [milestone, report], check = (rows: object[], award = view("confirmed_award"), accepted: string | null = terms, id = "s1") => checkObligations(rows, id, award, accepted, preview);

  it("belongs to the recorded award, its accepted terms and every promised milestone", () => {
    expect(check(all)).toEqual([]);
    expect([check(all, view("acknowledged")), check(all, view("award_disputed")), check(all, view("confirmed_award"), terms, "s2")]).toEqual([["award_not_on_record"], ["award_not_on_record"], ["award_not_on_record"]]);
    expect(check(all, view("conditional_award"), null)).toEqual(["terms_not_accepted"]);
    expect(check([report])).toEqual(["milestone_untracked:m1"]);
    expect([check([{ ...milestone, dueOn: "2027-09-02" }]), check([{ ...milestone, dueOn: "2027-08-31" }])]).toEqual([["later_than_promised:o1"], []]);
    expect(check([{ ...milestone, termsDigest: hash("0") }, { ...milestone, submissionId: "s9", milestoneId: "m9" }])).toEqual(["milestone_unknown:o1", "obligation_duplicate", "obligation_for_another_award:o1", "terms_changed:o1"]);
    for (const wrong of [{ reviewerId: "owner" }, { milestoneId: null }, { requiredEvidence: ["a", "a"] }, { timeZone: "Not/AZone" }]) expect(() => check([{ ...milestone, ...wrong }])).toThrow();
  });

  let events: readonly ObligationEvent[] = [], n = 0;
  const send = (kind: string, on: string, change: object = {}) => { const next = recordObligation(all, events, { id: `e${++n}`, obligationId: "o1", actorId: kind === "review" ? "reviewer" : "owner", on, kind, ...change }); events = next.events; return next.result; };
  const add = (evidenceId: string, on: string, change: object = {}) => send("evidence", on, { evidenceId, sha256: hash("a"), occurredOn: on, ...change });
  const decide = (on: string, decision = "accept", change: object = {}) => send("review", on, { decision, reason: "Read", ...change });
  const states = (today: string) => Object.fromEntries(obligationStates(all, events, `${today}T17:00:00Z`).map(s => [s.obligationId, s.state]));

  it("is met only by complete evidence that somebody else accepted", () => {
    events = [];
    expect([decide("2027-08-01"), add("report", "2027-08-10"), decide("2027-08-11"), add("extra", "2027-08-11"), add("data", "2027-08-12", { occurredOn: "2027-08-13" }), add("data", "2027-08-12", { actorId: "stranger" }), add("data", "2027-08-12")])
      .toEqual(["evidence_missing", "recorded", "evidence_missing", "evidence_not_required", "evidence_in_future", "owner_required", "recorded"]);
    expect(states("2027-10-01")).toEqual({ o1: "in_review", o2: "overdue" });
    expect([decide("2027-08-20", "accept", { actorId: "owner" }), decide("2027-08-20", "accept", { actorId: "stranger" }), decide("2027-08-20"), decide("2027-08-21")]).toEqual(["review_not_independent", "review_not_independent", "recorded", "already_reviewed"]);
    expect(states("2027-10-01").o1).toBe("met");
  });

  it("reopens when evidence is corrected or withdrawn after acceptance", () => {
    expect(add("data", "2027-08-25", { sha256: hash("b") })).toBe("recorded");
    expect(states("2027-08-26").o1).toBe("in_review");
    expect([decide("2027-08-27"), send("evidence_withdrawn", "2027-08-28", { evidenceId: "report", reason: "Wrong file" }), send("evidence_withdrawn", "2027-08-28", { evidenceId: "report", reason: "Again" })]).toEqual(["recorded", "recorded", "evidence_unknown"]);
    expect(obligationStates(all, events, "2027-08-29T17:00:00Z").find(s => s.obligationId === "o1")).toMatchObject({ state: "open", missing: ["report"] });
    expect(events.filter(e => e.kind === "review")).toHaveLength(2);
    expect([add("report", "2027-09-05"), decide("2027-09-06"), states("2027-09-07").o1]).toEqual(["recorded", "recorded", "met_late"]);
  });

  it("keeps accepted late evidence late, unless the funder extends the date", () => {
    expect([add("report", "2027-09-08", { occurredOn: "2027-08-30" }), decide("2027-09-09"), states("2027-09-10").o1]).toEqual(["recorded", "recorded", "met_late"]);
    expect([send("extension", "2027-09-10", { dueOn: "2027-09-05", funderEvidenceDigest: hash("d") }), states("2027-09-10").o1]).toEqual(["recorded", "met"]);
  });

  it("counts the due day where the obligation says", () => {
    const at = (timeZone: string, now: string) => obligationStates([{ ...report, timeZone }], [], now)[0]!.state;
    // 1 August, 21:00 in New York is already 2 August in UTC. 2 August, 08:00 in Auckland is still 1 August in UTC.
    expect([at("America/New_York", "2027-08-02T01:00:00Z"), at("UTC", "2027-08-02T01:00:00Z"), at("Pacific/Auckland", "2027-08-01T20:00:00Z"), at("UTC", "2027-08-01T20:00:00Z")]).toEqual(["open", "overdue", "overdue", "open"]);
  });

  it("does not let a person who supplied evidence review it", () => {
    const handedOver = [{ ...report, reviewerId: "owner", ownerId: "successor" }], one = recordObligation([report], [], { id: "x1", obligationId: "o2", actorId: "owner", on: "2027-07-01", kind: "evidence", evidenceId: "statement", sha256: hash("a"), occurredOn: "2027-07-01" });
    expect(recordObligation(handedOver, one.events, { id: "x2", obligationId: "o2", actorId: "owner", on: "2027-07-02", kind: "review", decision: "accept", reason: "Read" }).result).toBe("review_not_independent");
  });

  it("moves a date or waives a duty only with the funder's document, and keeps retries single", () => {
    events = [];
    const document = { funderEvidenceDigest: hash("d") };
    expect(() => send("extension", "2027-08-01", { dueOn: "2027-10-01" })).toThrow();
    expect([send("extension", "2027-08-01", { dueOn: "2027-09-01", ...document }), send("extension", "2027-08-01", { dueOn: "2027-10-01", ...document }), add("report", "2027-07-01")]).toEqual(["extension_not_later", "recorded", "event_out_of_order"]);
    expect([states("2027-10-01").o1, states("2027-10-02").o1]).toEqual(["open", "overdue"]);
    const first = events[0]!;
    expect([recordObligation(all, events, first).result, recordObligation(all, events, { ...first, on: "2027-08-02" }).result, send("waiver", "2027-08-02", { obligationId: "o9", ...document })]).toEqual(["duplicate", "event_id_conflict", "obligation_unknown"]);
    expect([send("waiver", "2027-08-02", { obligationId: "o2", ...document }), add("statement", "2027-08-03", { obligationId: "o2" }), states("2027-12-01").o2]).toEqual(["recorded", "obligation_waived", "waived"]);
    expect([add("report", "2027-08-05"), add("data", "2027-08-05"), decide("2027-08-06", "return"), states("2027-08-07").o1, states("2027-10-02").o1]).toEqual(["recorded", "recorded", "recorded", "returned", "overdue"]);
    // A decision covers what the reviewer saw. Once part of that is withdrawn, the duty is open again.
    expect([send("evidence_withdrawn", "2027-08-08", { evidenceId: "data", reason: "Wrong file" }), states("2027-08-09").o1]).toEqual(["recorded", "open"]);
  });
});
