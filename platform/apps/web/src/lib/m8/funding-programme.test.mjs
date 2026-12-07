import assert from "node:assert/strict";
import test from "node:test";
import {
  BOUNTIES,
  SPONSORSHIP,
  act,
  availableActions,
  bountyTotals,
  rewardState,
  sponsorshipAmounts,
  startJourney,
} from "./funding-programme.ts";

const bounty = (id) => BOUNTIES.find((b) => b.id === id);

test("sponsorship amounts are derived from milestones and pledges, and the identities hold", () => {
  const { rows, checks, committedShare, excluded } = sponsorshipAmounts(SPONSORSHIP);
  const cents = Object.fromEntries(rows.map((r) => [r.key, r.cents]));
  assert.deepEqual(cents, { target: 3_000_000, committed: 1_250_000, available: 0, paid: 0 });
  assert.equal(committedShare, 42);
  assert.deepEqual(excluded.map((p) => p.id), ["PLG-04"]);
  assert.ok(checks.every((c) => c.holds), JSON.stringify(checks));
});

test("an identity fails when a fixture claims more paid than committed", () => {
  const broken = { ...SPONSORSHIP, collectedCents: 2_000_000, paidCents: 1_500_000 };
  const { checks } = sponsorshipAmounts(broken);
  const failing = checks.filter((c) => !c.holds).map((c) => c.label);
  assert.ok(failing.some((l) => l.startsWith("Available plus paid")));
  assert.ok(failing.some((l) => l.startsWith("Nothing is available or paid")));
});

test("a repeated pledge identity cannot pass the counted-once check even if its arithmetic reconciles", () => {
  for (const repeated of [SPONSORSHIP.pledges[0], { ...SPONSORSHIP.pledges[0], amountCents: 1 }]) {
    const invalid = { ...SPONSORSHIP, pledges: [...SPONSORSHIP.pledges, repeated] };
    const before = structuredClone(invalid);
    assert.equal(sponsorshipAmounts(invalid).checks[0].holds, false);
    assert.deepEqual(invalid, before);
  }
  assert.ok(sponsorshipAmounts(SPONSORSHIP).checks.every(check => check.holds));
});

test("platform totals ignore the filter; a filtered empty list still reports the platform count", () => {
  const all = bountyTotals(BOUNTIES, "all");
  assert.equal(all.platformCount, 5);
  assert.equal(all.liveCount, 3);
  assert.equal(all.livePledgedCents, 400_000 + 300_000 + 200_000);
  const disputed = bountyTotals(BOUNTIES, "disputed");
  assert.equal(disputed.shown.length, 0);
  assert.equal(disputed.hiddenCount, 5);
  assert.equal(disputed.livePledgedCents, all.livePledgedCents);
  assert.deepEqual(bountyTotals(BOUNTIES, "closed").shown.map((b) => b.id), ["BNT-0004", "BNT-0005"]);
});

test("sponsor → contributor → reviewer with a change request ends accepted, never paid", () => {
  let j = startJourney(bounty("BNT-0009"), "draft");
  j = act(j, "sponsor", { type: "post" });
  j = act(j, "mateo", { type: "claim" });
  j = act(j, "mateo", { type: "submit", artifact: "pr-reachable" });
  j = act(j, "tomas", { type: "request_changes" });
  assert.equal(j.status, "changes_requested");
  assert.equal(rewardState(j), null);
  j = act(j, "mateo", { type: "submit", artifact: "pr-reachable" });
  j = act(j, "tomas", { type: "accept" });
  assert.equal(j.status, "accepted");
  assert.deepEqual(j.log.map((e) => e.outcome), Array(6).fill("done"));
  assert.equal(j.submissions.length, 2);
  assert.match(rewardState(j), /USD 2,000\.00: payment integration unavailable/);
  assert.doesNotMatch(rewardState(j), /\bPaid\b|\bwas paid\b/);
  assert.deepEqual(availableActions(j), []);
});

test("refusals keep the status and say why: wrong role, ineligible, already claimed, deadline, unreachable artifact", () => {
  let j = act(startJourney(bounty("BNT-0009"), "draft"), "mateo", { type: "post" });
  assert.equal(j.status, "draft");
  assert.equal(j.log.at(-1).outcome, "no_permission");
  j = act(j, "sponsor", { type: "post" });
  j = act(j, "lena", { type: "claim" });
  assert.equal(j.log.at(-1).outcome, "ineligible");
  assert.equal(j.status, "open");
  j = act(j, "mateo", { type: "claim" });
  j = act(j, "lena", { type: "claim" });
  assert.equal(j.log.at(-1).outcome, "already_claimed");
  j = act(j, "mateo", { type: "submit", artifact: "pr-unreachable" });
  assert.equal(j.log.at(-1).outcome, "submission_failed");
  assert.equal(j.status, "claimed");
  assert.equal(j.claimant, "Mateo Silva (demo)");
  j = act(j, "mateo", { type: "submit", artifact: "pr-reachable" });
  assert.equal(j.status, "submitted");
  j = act(j, "mateo", { type: "accept" });
  assert.equal(j.log.at(-1).outcome, "no_permission");

  const late = act(startJourney(bounty("BNT-0004"), "open"), "mateo", { type: "claim" });
  assert.equal(late.log.at(-1).outcome, "deadline_passed");
  assert.equal(late.status, "open");
});

test("a dispute needs a different reviewer, and only the claimant may submit or dispute", () => {
  let j = startJourney(bounty("BNT-0009"), "open");
  j = act(j, "mateo", { type: "claim" });
  j = act(j, "lena", { type: "submit", artifact: "pr-reachable" });
  assert.equal(j.log.at(-1).outcome, "no_permission");
  j = act(j, "mateo", { type: "submit", artifact: "pr-reachable" });
  j = act(j, "tomas", { type: "reject" });
  j = act(j, "mateo", { type: "dispute" });
  assert.equal(j.status, "disputed");
  j = act(j, "tomas", { type: "uphold" });
  assert.equal(j.log.at(-1).outcome, "no_permission");
  j = act(j, "second", { type: "uphold" });
  assert.equal(j.status, "accepted");
  assert.equal(j.reviewer, "Second reviewer (demo)");
});

test("withdrawn and deadline-passed fixtures expose no actions", () => {
  assert.deepEqual(availableActions(startJourney(bounty("BNT-0005"))), []);
  assert.deepEqual(availableActions(startJourney(bounty("BNT-0004"))), []);
});

test("change requests name the selected bounty's actual acceptance, not another task", () => {
  for (const id of ["BNT-0007", "BNT-0009"]) {
    const selected = bounty(id);
    const before = startJourney(selected, "submitted");
    const retained = structuredClone(before);
    const changed = act(before, "tomas", { type: "request_changes" });
    assert.equal(changed.status, "changes_requested");
    assert.ok(changed.log.at(-1).message.includes(id));
    assert.ok(changed.log.at(-1).message.includes(selected.acceptance));
    assert.doesNotMatch(changed.log.at(-1).message, /days-sales-outstanding/);
    assert.deepEqual(before, retained);
  }
});

test("the declared one-request limit refuses another request without losing submissions or preventing dispute recovery", () => {
  let j = startJourney(bounty("BNT-0009"), "open");
  j = act(j, "mateo", { type: "claim" });
  j = act(j, "mateo", { type: "submit", artifact: "pr-reachable" });
  j = act(j, "mateo", { type: "request_changes" }); // A role refusal consumes no allowance.
  assert.equal(j.log.at(-1).outcome, "no_permission");
  j = act(j, "tomas", { type: "request_changes" });
  assert.equal(j.log.at(-1).outcome, "done");
  j = act(j, "mateo", { type: "submit", artifact: "pr-reachable" });
  const retained = structuredClone(j);
  const refused = act(j, "tomas", { type: "request_changes" });
  assert.equal(refused.status, "submitted");
  assert.equal(refused.log.at(-1).outcome, "not_now");
  assert.match(refused.log.at(-1).message, /one change request.*used/);
  assert.deepEqual(refused.submissions, retained.submissions);
  assert.equal(refused.claimant, retained.claimant);
  assert.deepEqual(j, retained);
  assert.equal(rewardState(refused), null);
  j = act(refused, "tomas", { type: "reject" });
  j = act(j, "mateo", { type: "dispute" });
  const sameReviewer = act(j, "tomas", { type: "uphold" });
  assert.equal(sameReviewer.status, "disputed");
  assert.equal(sameReviewer.log.at(-1).outcome, "no_permission");
  j = act(sameReviewer, "second", { type: "uphold" });
  assert.equal(j.status, "accepted");
  assert.match(rewardState(j), /payment integration unavailable/);
});
