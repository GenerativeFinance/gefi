import { describe, expect, it } from "vitest";
import { assessCall, callOrder, changedFields, findCalls, gapFit, GrantCall, GrantProfile, prepareProblem } from "./grant-shortlist";

const now = new Date("2027-01-10T12:00:00Z"), checked = new Date("2027-01-09T12:00:00Z");
const profile = (change: object = {}) => GrantProfile.parse({ place: "CH", legalForm: "company", sector: "energy", role: "lead", startsOn: "2027-06-01", currency: "USD", minorDigits: 2, budgetMinor: "100000", matchingMinor: "25000", ...change });
const call = (change: object = {}) => GrantCall.parse({ id: "call-1", revision: "r1", title: "Pilots", programme: "Pilots 2027", instrument: "grant", funderId: "fictional-fund", status: "open", opensAt: "2027-01-01T00:00:00Z", deadline: "2027-03-01T17:00:00Z",
  places: ["CH", "US"], legalForms: ["company"], sectors: "any", roles: "any", start: { from: "2027-04-01", until: null }, currency: "USD", minorDigits: 2, minimumMinor: "50000", maximumMinor: "150000", matchingBps: 2500, paidOn: "2027-02-01", clauses: { matching: "Applicants pay a quarter." }, sourceSha256: "a".repeat(64), ...change });
const one = (id: string, change: object, facts: object = {}) => { const row = assessCall(call(change), checked, profile(facts), now).conditions.find(item => item.id === id)!; return [row.outcome, row.reason]; };

describe("which conditions of a call a project meets", () => {
  it("answers each condition on its own, with the words of the notice", () => {
    const all = assessCall(call(), checked, profile(), now);
    expect(all).toMatchObject({ state: "open", outcome: "met" });
    expect(all.conditions.map(row => row.id)).toEqual(["place", "legalForm", "sector", "role", "start", "currency", "matching"]);
    expect(all.conditions.at(-1)).toEqual({ id: "matching", outcome: "met", reason: "enough", clause: "Applicants pay a quarter." });
    expect(one("place", {}, { place: "FR" })).toEqual(["unmet", "not_listed"]);
    expect(one("start", {}, { startsOn: "2027-03-31" })).toEqual(["unmet", "outside_days"]);
    expect(one("start", { start: { from: null, until: "2027-05-31" } })).toEqual(["unmet", "outside_days"]);
    expect(one("start", { start: "any" }, { startsOn: null })).toEqual(["met", "no_limit"]);
    expect(one("matching", {}, { matchingMinor: "24999" })).toEqual(["unmet", "too_little"]);
  });

  it("never lets something unknown pass", () => {
    for (const [id, change, facts, reason] of [["place", { places: null }, {}, "call_silent"], ["place", {}, { place: null }, "project_silent"], ["start", { start: null }, {}, "call_silent"], ["start", {}, { startsOn: null }, "project_silent"],
      ["currency", { currency: "EUR" }, {}, "other_currency"], ["matching", { currency: "EUR" }, {}, "other_currency"], ["matching", { matchingBps: null }, {}, "call_silent"], ["matching", {}, { matchingMinor: null }, "project_silent"],
      ["matching", {}, { budgetMinor: "0" }, "project_silent"], ["matching", {}, { matchingMinor: "100001" }, "more_than_budget"]] as const) {
      expect(one(id, change, facts), `${id} ${reason}`).toEqual(["unknown", reason]);
      expect(assessCall(call(change), checked, profile(facts), now).outcome).toBe("unknown");
    }
    expect(assessCall(call({ places: null }), checked, profile({ legalForm: "charity" }), now).outcome).toBe("unmet");
  });

  it("assesses nothing unless the call is open and was looked at recently", () => {
    for (const [change, at, state] of [[{ status: "withdrawn" }, checked, "withdrawn"], [{ status: "closed" }, checked, "closed"], [{ status: "forecast" }, checked, "forecast"], [{}, new Date("2027-01-03T11:59:59Z"), "check_too_old"], [{ deadline: null }, checked, "dates_unknown"],
      [{ opensAt: "2027-03-01T17:00:00Z" }, checked, "dates_invalid"], [{ opensAt: "2027-02-01T00:00:00Z" }, checked, "before_open"], [{ deadline: "2027-01-10T12:00:00Z" }, checked, "deadline_passed"]] as const)
      expect(assessCall(call(change), at, profile(), now), state).toEqual({ state, outcome: "unknown", conditions: [] });
    expect(assessCall(call(), new Date("2027-01-03T12:00:00Z"), profile(), now).state).toBe("open");
  });

  it("lets a person prepare only for an open call without an unmet condition, and asks who answers an open point", () => {
    const at = (change: object, facts: object = {}) => assessCall(call(change), checked, profile(facts), now);
    expect(prepareProblem(at({}), null)).toBeNull();
    expect(prepareProblem(at({ matchingBps: null }), null)).toBe("grant_question_required");
    expect(prepareProblem(at({ matchingBps: null }), "Ask finance")).toBeNull();
    expect(prepareProblem(at({}, { place: "FR" }), "Ask anyway")).toBe("grant_condition_unmet");
    expect(prepareProblem(at({ status: "withdrawn" }), "Ask")).toBe("grant_call_not_open");
  });
});

describe("a call beside the funding gap", () => {
  const gap = { version: "project-funding-gap-reference-1.0.0", calculationSha256: "b".repeat(64), sources: { dated: source(), monthly: source() }, base: { minimumTimelyContributionMinor: "140000", firstReserveBreach: { date: "2027-02-15", shortfallMinor: "140000" } } };
  function source() { return { projectId: "p", currency: "USD", minorDigits: 2, runId: "r", artifactSha256: "c".repeat(64) }; }
  it("leaves the whole gap when the money arrives on the day of the shortfall or later, or on an unknown day", () => {
    expect(gapFit(call(), gap)).toEqual({ fit: "known", needMinor: "140000", firstBreachOn: "2027-02-15", timing: "before_breach", leftWithSmallestMinor: "90000", leftWithLargestMinor: "0" });
    for (const [paidOn, timing] of [["2027-02-15", "after_breach"], ["2027-05-01", "after_breach"], [null, "unknown"]] as const)
      expect(gapFit(call({ paidOn }), gap)).toMatchObject({ timing, leftWithSmallestMinor: "140000", leftWithLargestMinor: "140000" });
  });
  it("compares nothing in another currency or without an amount", () => {
    expect(gapFit(call({ currency: "EUR" }), gap)).toEqual({ fit: "unknown", reason: "other_currency" });
    expect(gapFit(call({ minorDigits: 0 }), gap)).toEqual({ fit: "unknown", reason: "other_currency" });
    expect(gapFit(call({ minimumMinor: null, maximumMinor: null }), gap)).toEqual({ fit: "unknown", reason: "no_amount" });
    expect(gapFit(call({ minimumMinor: null }), gap)).toMatchObject({ leftWithSmallestMinor: null, leftWithLargestMinor: "0" });
  });
});

describe("finding and ordering calls", () => {
  it("orders by deadline, funder and name, whatever the title or amount says", () => {
    const calls = [call({ id: "z", deadline: null }), call({ id: "b", title: "AAA sponsor", maximumMinor: "900000" }), call({ id: "a" }), call({ id: "c", deadline: "2027-02-01T00:00:00Z" }), call({ id: "d", funderId: "fictional-a" })];
    expect([...calls].sort(callOrder).map(row => row.id)).toEqual(["c", "d", "a", "b", "z"]);
    expect([...calls].reverse().sort(callOrder).map(row => row.id)).toEqual(["c", "d", "a", "b", "z"]);
  });
  it("finds by place, programme, instrument and deadline, and finds nothing it cannot confirm", () => {
    const rows = [{ call: call() }, { call: call({ id: "open-place", places: "any" }) }, { call: call({ id: "silent", places: null, deadline: null }) }], none = { place: null, programme: null, instrument: null, closesBefore: null };
    const ids = (search: object) => findCalls(rows, { ...none, ...search }).map(row => row.call.id);
    expect(ids({})).toHaveLength(3); expect(ids({ place: "CH" })).toEqual(["call-1", "open-place"]); expect(ids({ place: "FR" })).toEqual(["open-place"]);
    expect(ids({ closesBefore: "2027-03-01" })).toEqual([]); expect(ids({ closesBefore: "2027-03-02" })).toEqual(["call-1", "open-place"]); expect(ids({ programme: "Other" })).toEqual([]); expect(ids({ instrument: "loan" })).toEqual([]);
  });
  it("names what changed between two versions, and refuses a call that contradicts itself", () => {
    expect(changedFields(call(), call({ revision: "r2", deadline: "2027-04-01T00:00:00Z" }))).toEqual(["deadline", "revision"]);
    for (const bad of [{ minimumMinor: "2", maximumMinor: "1" }, { currency: null }, { start: { from: "2027-02-02", until: "2027-02-01" } }, { start: { from: null, until: null } }, { places: [] }, { matchingBps: 10_001 }]) expect(GrantCall.safeParse({ ...call(), ...bad }).success).toBe(false);
  });
});
