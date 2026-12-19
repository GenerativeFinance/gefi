import assert from "node:assert/strict";
import test from "node:test";
import {
  EXAMPLE_REQUESTS,
  boardHref,
  boardScreen,
  boardState,
  evaluatePledge,
  fundingOverview,
  myPledges,
  parseSubject,
  replayToReview,
  changeRequestsUsed,
  requestRow,
  requestsView,
  searchBounties,
  share,
  sponsorshipStages,
  stateParam,
  fundingStates,
  stillUncommitted,
} from "./g09-decisions.ts";
import { BOUNTIES, SPONSORSHIP, act, startJourney } from "./funding-programme.ts";
import { formatUsdCents } from "./funding-brief.ts";

test("every board screen has its states, and every held screen has a gate with options and an action", () => {
  const counts = { hub: 5, brief: 8, mine: 8, sponsorship: 8, bounties: 6, claim: 10, review: 12, settle: 4, payout: 4, invest: 4, learn: 8, paths: 10, certs: 4, community: 6 };
  for (const [key, n] of Object.entries(counts)) assert.equal(boardScreen(key).states.length, n, key);
  for (const key of ["settle", "payout", "invest", "certs", "community"]) {
    const gate = boardScreen(key).gate;
    assert.ok(gate.owner && gate.needs && gate.until && gate.cta, key);
    assert.equal(gate.options.length, 3, key);
  }
});

test("state params accept only known keys for the screen", () => {
  assert.equal(boardState("mine", "posted").title, "Posted as REQ-0012");
  assert.equal(boardState("mine", "nonsense"), null);
  assert.equal(boardState("mine", null), null);
  assert.equal(stateParam({ state: "posted" }), "posted");
  assert.equal(stateParam({ state: ["a", "b"] }), null);
  assert.equal(stateParam({ state: "<script>" }), null);
  assert.equal(stateParam({ state: "sponsorship.recorded" }), "sponsorship.recorded");
  assert.equal(fundingStates("sponsorship.recorded").sponsorship.title, "Pledge recorded as PLG-05");
  assert.deepEqual(fundingStates("paths.saved"), {});
  assert.deepEqual(fundingStates("sponsorship.nonsense"), {});
});

test("board links resolve to product routes, keeping a state when one is named", () => {
  assert.equal(boardHref("mine"), "/funding/requests");
  assert.equal(boardHref("settle"), "/funding/collection");
  assert.equal(boardHref("sponsorship"), "/funding?instrument=rd_sponsorship#fp-sp");
  assert.equal(boardHref("review", "second"), "/funding?bounty=BNT-0007&step=review&state=review.second#fp-review");
  assert.equal(boardHref("mine", "posted"), "/funding/requests?state=posted");
  assert.equal(boardHref("certs"), "/learn/certificates");
});

test("overview tiles are derived from the fixtures", () => {
  const o = fundingOverview();
  assert.equal(o.committed, 1_250_000);
  assert.equal(o.target, 3_000_000);
  assert.equal(o.share, 42);
  assert.equal(o.liveCount, 3);
  assert.equal(o.livePledged, 900_000);
  assert.equal(o.tiles[0][1], "USD 12,500.00 committed of USD 30,000.00 target (42%)");
  assert.equal(o.tiles[1][1], "5 · 3 open, claimed or in review · USD 9,000.00 in demo pledges");
});

test("three example briefs request 17,000.00 in total; search counts and the empty states differ", () => {
  const rows = EXAMPLE_REQUESTS.map((p, i) => requestRow(`LOCAL-DRAFT-${i + 1}`, p));
  const all = requestsView(rows, "");
  assert.equal(all.state, "local");
  assert.equal(formatUsdCents(all.totalCents), "USD 17,000.00");
  assert.equal(all.count, "3 of 3 requests");
  assert.equal(rows[2].type, "Task bounty · a paper bot or strategy code");
  const none = requestsView(rows, "derivatives");
  assert.equal(none.state, "nomatch");
  assert.equal(none.count, "0 of 3 requests");
  assert.equal(none.hidden, 3);
  assert.equal(formatUsdCents(none.totalCents), "USD 17,000.00", "the total is over every brief, not the search");
  assert.equal(requestsView(rows, "bot").shown.length, 1);
  assert.equal(requestsView([], "").state, "none");
});

test("my pledges are PLG-01 only", () => {
  assert.deepEqual(myPledges().map((p) => p.id), ["PLG-01"]);
});

test("stage chart values come from the sponsorship and every pledge is counted once", () => {
  const stages = sponsorshipStages();
  assert.deepEqual(stages.map((s) => [s.label, s.cents]), [
    ["Target", 3_000_000], ["All pledges", 2_000_000], ["Committed", 1_250_000], ["Available", 0], ["Paid", 0],
  ]);
  assert.equal(1_250_000 + 750_000, stages[1].cents);
  assert.equal(stillUncommitted(), 1_750_000);
});

test("a draft pledge previews 50% and a pledge above the room left is refused with the arithmetic", () => {
  const ok = evaluatePledge({ sponsor: "Northwind Analytics (demo)", amount: "2500", agreement: "draft" });
  assert.equal(ok.kind, "draft");
  assert.equal(ok.committedAfter, 1_500_000);
  assert.equal(ok.shareAfter, 50);
  assert.match(ok.message, /committed would be USD 15,000\.00 \(50% of target\)/);
  assert.equal(SPONSORSHIP.pledges.length, 4, "nothing was recorded");

  const refused = evaluatePledge({ sponsor: "Northwind Analytics (demo)", amount: "20,000", agreement: "draft" });
  assert.equal(refused.kind, "refused");
  assert.match(refused.message, /USD 32,500\.00, above the USD 30,000\.00 target\. The most that can still be committed is USD 17,500\.00/);

  assert.equal(evaluatePledge({ sponsor: "Northwind Analytics (demo)", amount: "17,500", agreement: "draft" }).kind, "draft");
  const bad = evaluatePledge({ sponsor: "", amount: "-5", agreement: "" });
  assert.equal(bad.kind, "invalid");
  assert.deepEqual(Object.keys(bad.errors).sort(), ["agreement", "pamount", "sponsor"]);
  assert.match(bad.errors.pamount, /at most USD 17,500\.00/);
  const uncounted = evaluatePledge({ sponsor: "Individual sponsor (demo)", amount: "1000", agreement: "none" });
  assert.equal(uncounted.counted, false);
  assert.equal(uncounted.committedAfter, 1_250_000);
});

test("bounty search narrows the list without changing the platform count", () => {
  assert.deepEqual(searchBounties(BOUNTIES, "receivables").map((b) => b.id), ["BNT-0007"]);
  assert.deepEqual(searchBounties(BOUNTIES, "priya").map((b) => b.id), ["BNT-0008"]);
  assert.equal(searchBounties(BOUNTIES, "").length, 5);
  assert.equal(searchBounties(BOUNTIES, "zzz").length, 0);
});

test("the BNT-0007 journey gives 10 log steps, 8 done and 2 refused, and never says paid", () => {
  let j = startJourney(BOUNTIES.find((b) => b.id === "BNT-0007"), "draft");
  j = act(j, "sponsor", { type: "post" });
  j = act(j, "mateo", { type: "claim" });
  j = act(j, "mateo", { type: "submit", artifact: "pr-unreachable" });
  j = act(j, "mateo", { type: "submit", artifact: "pr-reachable" });
  j = act(j, "tomas", { type: "request_changes" });
  j = act(j, "mateo", { type: "submit", artifact: "pr-reachable" });
  j = act(j, "tomas", { type: "reject" });
  j = act(j, "mateo", { type: "dispute" });
  j = act(j, "tomas", { type: "uphold" });
  j = act(j, "second", { type: "uphold" });
  assert.equal(j.log.length, 10);
  assert.deepEqual(j.log.filter((e) => e.outcome !== "done").map((e) => e.seq), [3, 9]);
  assert.equal(j.status, "accepted");
  assert.ok(j.log.every((e) => !/\bpaid\b/i.test(e.message.replace("Nothing was escrowed or paid", ""))));
});

test("subjects and shares", () => {
  assert.equal(parseSubject("bot"), "bot");
  assert.equal(parseSubject("investment"), null);
  assert.equal(share(2, 3), 67);
  assert.equal(share(0, 0), null, "an empty denominator is unavailable, never 0% or NaN");
});

test("opening the review replays to submission 1 with one refused step, and nothing else changes", () => {
  const j = replayToReview(BOUNTIES.find((b) => b.id === "BNT-0007"));
  assert.equal(j.status, "submitted");
  assert.equal(j.log.length, 4);
  assert.deepEqual(j.log.map((e) => e.outcome), ["done", "done", "submission_failed", "done"]);
  assert.match(j.log[3].message, /Submission 1 linked to PR #212 @ 5be0d14 · MDL-0007 v1.4-draft · RUN-2296\. Waiting for review\./);
  assert.equal(changeRequestsUsed(j), 0);
  const changed = act(j, "tomas", { type: "request_changes" });
  assert.equal(changeRequestsUsed(changed), 1);
});
